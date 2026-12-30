"""Chat and workspace AI assistant endpoints router."""

import asyncio
import json
import logging
import os
import re
import sqlite3
import threading
import time
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import aclosing
from typing import Any

import httpx2
from fastapi import APIRouter, Depends, Header, Request
from fastapi.responses import StreamingResponse

from app.auth import _ensure_authorized
from app.config import is_real_api_key, load_config, resolve_ai_credentials
from app.constants import (
    CHAT_CONTEXT_MAX_CHARS,
    DEFAULT_GEMINI_MODEL,
    MAX_NATIVE_PDF_BYTES,
    MAX_NATIVE_PDF_PAGES,
)
from app.database import DatabaseManager
from app.dependencies import get_db
from app.logger import log_event
from app.models import ChatRequest
from app.prompts import (
    build_book_chat_prompt,
    build_book_system_instruction,
    build_catalog_system_instruction,
)
from app.services.ai_service import AIService, AIServiceError
from app.services.gemini_files import is_unreachable
from app.services.session_manager import BookSession, book_session_manager

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api", tags=["chat"])

EXT_FULL_TXT = ".full.txt"
EXT_TXT = ".txt"
LOG_CAT_AI_CHAT = "ai_chat"
PROVIDER_GEMINI = "gemini"

# Chat Context Cache (Library Profile)
_chat_cache: dict[str, Any] = {"ts": 0, "data": ""}
_chat_cache_lock = asyncio.Lock()
_CHAT_CACHE_TTL = 300  # 5 minutes for stats is enough

# Guardrails for Gemini native-PDF chat mode
_GEMMA_NATIVE_PDF_MAX_CHARS = int(os.environ.get("GEMMA_NATIVE_PDF_MAX_CHARS", "600000"))
_MAX_NATIVE_PDF_BYTES = MAX_NATIVE_PDF_BYTES


def _estimate_tokens_from_chars(char_count: int) -> int:
    """Rough token estimate used only for safety logging and guardrails."""
    return max(1, char_count // 4)


def _read_text_file(path: str) -> str:
    with open(path, encoding="utf-8") as f:
        return f.read()


def _write_text_file(path: str, content: str) -> None:
    with open(path, "w", encoding="utf-8") as f:
        f.write(content)


def _get_cached_full_text(pdf_path: str) -> str:
    """Return cached full-text content for a book if available."""
    for suffix in (EXT_FULL_TXT, EXT_TXT):
        txt_path = f"{pdf_path}{suffix}"
        if os.path.exists(txt_path):
            try:
                content = _read_text_file(txt_path)
                if content:
                    return content
            except (OSError, UnicodeDecodeError):
                continue
    return ""


def _extract_marked_full_text(book_path: str) -> str:
    """Read a whole book with [Sayfa N] marks that match the reader's page numbers."""
    from app.services.chunking_service import DocumentChunker

    return DocumentChunker.extract_chunks_and_full_text(book_path, "")[1]


def _get_cached_full_text_char_count(pdf_path: str) -> int:
    """Return cached full-text character count for a book if available."""
    return len(_get_cached_full_text(pdf_path))


def _should_upload_native_pdf(pdf_path: str, provider: str = PROVIDER_GEMINI) -> tuple[bool, str]:
    """Verify if a PDF qualifies for direct Gemini Native PDF upload without context overflow or network timeout."""
    if not os.path.exists(pdf_path):
        return False, "PDF dosyası bulunamadı."

    if not pdf_path.lower().endswith(".pdf"):
        return False, "Gemini bu dosya türünü açamıyor."

    # 1. Physical file size check
    try:
        size_bytes = os.path.getsize(pdf_path)
        if size_bytes > _MAX_NATIVE_PDF_BYTES:
            size_mb = size_bytes // (1024 * 1024)
            return (
                False,
                f"PDF boyutu ({size_mb} MB) Gemini'nin sınırını ({_MAX_NATIVE_PDF_BYTES // (1024 * 1024)} MB) aşıyor.",
            )
    except OSError as e:
        logger.debug("Could not get PDF file size for %s: %s", pdf_path, e)

    # 2. Page or text character count check
    if provider == PROVIDER_GEMINI:
        from app.pdf import get_pdf_page_count

        page_count = get_pdf_page_count(pdf_path)
        if page_count > MAX_NATIVE_PDF_PAGES:
            return (
                False,
                f"Sayfa sayısı ({page_count:,}) Gemini'nin sınırını ({MAX_NATIVE_PDF_PAGES:,}) aşıyor.",
            )
    else:
        char_count = _get_cached_full_text_char_count(pdf_path)
        if char_count > _GEMMA_NATIVE_PDF_MAX_CHARS:
            return (
                False,
                f"Kitap metin uzunluğu ({char_count:,} karakter) modelin bağlam sınırını aşıyor.",
            )

    return True, ""


def _is_key_error(exc: Exception) -> bool:
    text = str(exc).lower()
    return getattr(exc, "code", None) in (401, 403) or "api key" in text or "api_key" in text


def _explain_ai_failure(exc: Exception, provider: str) -> str:
    """Say in the reader's words why no answer came; the technical text stays in the log."""
    if isinstance(exc, AIServiceError):
        return str(exc)
    if provider != PROVIDER_GEMINI:
        name = "Ollama" if provider == "ollama" else "LM Studio"
        return f"{name} yanıt vermedi. Program açık mı, model yüklü mü?"
    text = str(exc).lower()
    if _is_key_error(exc):
        return "Google yapay zekâ anahtarını kabul etmedi. Ayarlar'dan kontrol et."
    if re.search(r"\b429\b|resource_exhausted|quota", text):
        return "Google'ın kullanım sınırına ulaştın. Biraz sonra yeniden sor; günlük sınır dolduysa yarın açılır."
    if re.search(r"\b50[034]\b|unavailable|overloaded|deadline", text):
        return "Google'ın sunucuları şu an yoğun. Birkaç dakika sonra yeniden sor."
    if isinstance(exc, (httpx2.TransportError, OSError)):
        return "Google'a ulaşılamadı. İnternet bağlantını kontrol et."
    return "Yanıt alınamadı. Nedeni Kayıtlar'da yazıyor."


async def _read_or_extract_full_text(book_path: str) -> str:
    """Return the book's whole text, extracting and keeping it the first time."""
    full_text = _get_cached_full_text(book_path)
    if full_text:
        return full_text
    full_text = await asyncio.to_thread(_extract_marked_full_text, book_path)
    for sfx in (EXT_FULL_TXT, EXT_TXT):
        try:
            await asyncio.to_thread(_write_text_file, book_path + sfx, full_text)
        except OSError as e:
            logger.debug("Could not write full text cache for %s: %s", book_path, e)
    return full_text


async def _pick_file_for_gemini(book_path: str, file_hash: str) -> str | None:
    """Choose what Gemini gets: the PDF itself, or the book's text when it cannot open the file."""
    can_upload, reason = await asyncio.to_thread(_should_upload_native_pdf, book_path)
    if can_upload:
        return book_path
    log_event(
        LOG_CAT_AI_CHAT,
        "INFO",
        f"Gemini'ye kitabın kendisi yerine metni gidecek: {reason}",
        file_hash=file_hash,
    )
    text_path = book_path + EXT_FULL_TXT
    if await _read_or_extract_full_text(book_path) and os.path.exists(text_path):
        return text_path
    return None


async def _preinit_gemini_session(
    file_hash: str,
    dosya_yolu: str,
    db: DatabaseManager,
    http_request: Request,
) -> bool:
    """Pre-initialize Gemini session if API key is present."""
    cfg = load_config()
    provider, api_key, model_name, _ = resolve_ai_credentials(
        provider=http_request.headers.get("x-ai-provider"),
        api_key=http_request.headers.get("x-ai-key"),
        model=http_request.headers.get("x-ai-model-name") or http_request.headers.get("x-ai-model"),
        base_url=http_request.headers.get("x-ai-base-url"),
        cfg=cfg,
        is_key_fn=is_real_api_key,
    )
    # A saved Google key does not mean the reader wants this book sent there
    if provider != PROVIDER_GEMINI or not api_key or not os.path.exists(dosya_yolu):
        return False

    try:
        async with book_session_manager.lock_for(file_hash):
            session = book_session_manager.get_session(file_hash)
            if not session:
                book_file = await _pick_file_for_gemini(dosya_yolu, file_hash)
                if not book_file:
                    return False
                cursor = await db.conn.execute(
                    "SELECT kitap_adi, yazar FROM kitaplar WHERE dosya_hash = ?",
                    (file_hash,),
                )
                b_info = await cursor.fetchone()
                k_name = b_info[0] if b_info else "Kitap"
                k_auth = b_info[1] if b_info else ""
                sys_inst = f"Sen, kullanıcının okumakta olduğu '{k_name}' (Yazar: {k_auth}) kitabının tüm içeriğine sahip, yardımcı ve akıllı bir yapay zeka asistanısın."
                await asyncio.to_thread(
                    book_session_manager.get_or_create_session,
                    book_hash=file_hash,
                    pdf_path=book_file,
                    model_name=model_name or DEFAULT_GEMINI_MODEL,
                    system_instruction=sys_inst,
                    api_key=api_key,
                )
        return True
    except Exception as sess_err:
        log_event(
            LOG_CAT_AI_CHAT,
            "WARNING",
            f"Workspace önceden oturum başlatma hatası: {sess_err}",
            file_hash=file_hash,
        )
        return False


@router.post("/workspace/load-book/{file_hash}")
async def workspace_load_book(
    file_hash: str, http_request: Request, db: DatabaseManager = Depends(get_db)
) -> dict:
    """Pre-load and cache the full text of a book for deep AI context."""
    _ensure_authorized(http_request)
    try:
        row = await db.get_book_path(file_hash)
        if not row:
            return {"success": False, "error": "Kitap bulunamadı."}

        dosya_yolu, _ = row
        txt_path = dosya_yolu + EXT_FULL_TXT
        full_text = ""

        if os.path.exists(txt_path):
            full_text = await asyncio.to_thread(_read_text_file, txt_path)
        elif not os.path.exists(dosya_yolu):
            return {"success": False, "error": "PDF dosyası bulunamadı."}
        else:
            full_text = await asyncio.to_thread(_extract_marked_full_text, dosya_yolu)
            if full_text:
                try:
                    await asyncio.to_thread(_write_text_file, txt_path, full_text)
                except Exception as e:
                    logger.debug("Failed to write extracted text to cache %s: %s", txt_path, e)

        if not full_text or len(full_text.strip()) < 50:
            return {"success": False, "error": "Kitaptan yeterli metin çıkarılamadı."}

        char_count = len(full_text)

        has_session = await _preinit_gemini_session(
            file_hash=file_hash,
            dosya_yolu=dosya_yolu,
            db=db,
            http_request=http_request,
        )

        log_event(
            LOG_CAT_AI_CHAT,
            "INFO",
            f"Workspace: Kitap metni önbelleğe alındı ({char_count} karakter).",
            file_hash=file_hash,
        )
        return {"success": True, "char_count": char_count, "session_ready": has_session}

    except Exception as e:
        log_event(
            LOG_CAT_AI_CHAT,
            "ERROR",
            f"Workspace kitap yükleme hatası: {e}",
            file_hash=file_hash,
        )
        return {"success": False, "error": str(e)}


@router.get("/workspace/chat-history/{file_hash}")
async def workspace_chat_history(file_hash: str, http_request: Request) -> dict:
    """Retrieve in-memory chat history for a specific book workspace."""
    _ensure_authorized(http_request)
    history = book_session_manager.get_history(file_hash)
    has_session = book_session_manager.get_session(file_hash) is not None
    return {"success": True, "history": history, "has_active_session": has_session}


@router.post("/workspace/clear-chat/{file_hash}")
async def workspace_clear_chat(file_hash: str, http_request: Request) -> dict:
    """Start a fresh conversation about a book; Gemini keeps the file it already has."""
    _ensure_authorized(http_request)
    # An answer still being written belongs to the old conversation, so wait for it to stop
    async with book_session_manager.lock_for(file_hash):
        session = book_session_manager.get_session(file_hash)
        if session:
            await asyncio.to_thread(session.start_over)
    return {"success": True}


@router.post("/workspace/restore-chat/{file_hash}")
async def workspace_restore_chat(file_hash: str, http_request: Request) -> dict:
    """Take back the last clear-chat, dropping whatever was asked since."""
    _ensure_authorized(http_request)
    async with book_session_manager.lock_for(file_hash):
        session = book_session_manager.get_session(file_hash)
        if session:
            session.undo_start_over()
    return {"success": True}


async def _resolve_agentic_intent(db: DatabaseManager, message: str) -> tuple[str | None, str]:
    """Detect agentic listing intent and retrieve corresponding database records."""
    msg_lower = message.lower()
    intent = None
    if any(
        k in msg_lower
        for k in ["tüm yazarlar", "hangi yazarlar", "yazar listesi", "bütün yazarlar"]
    ):
        intent = "list_authors"
    elif any(
        k in msg_lower
        for k in [
            "tüm kategoriler",
            "hangi kategoriler",
            "kategori listesi",
            "bütün kategoriler",
        ]
    ):
        intent = "list_categories"

    if not intent:
        return None, ""

    try:
        if intent == "list_authors":
            items = await db.get_distinct_values("yazar")
            agent_data = ", ".join(items) if items else "Hiç yazar bulunamadı."
        else:
            items = await db.get_distinct_values("kategori")
            agent_data = ", ".join(items) if items else "Hiç kategori bulunamadı."
        rag_context = (
            f"SİSTEM VERİTABANI YANITI: Kullanıcının kütüphanesindeki kayıtlı "
            f"{'yazarlar' if intent == 'list_authors' else 'kategoriler'} şunlardır: {agent_data}. "
            f"Lütfen bu veriyi kullanarak kullanıcıya doğal ve samimi bir dille yanıt ver.\n"
        )
        return intent, rag_context
    except sqlite3.Error as agent_err:
        log_event("ai_chat", "ERROR", f"Agentic Routing veritabanı sorgu hatası: {agent_err}")
    except Exception as agent_err:
        log_event(
            "ai_chat",
            "ERROR",
            f"Agentic Routing çalıştırılırken beklenmedik hata: {agent_err}",
        )
    return None, ""


async def _build_catalog_context(db: DatabaseManager) -> str:
    """Fetch all book catalog titles, authors, categories, summaries, and keywords."""
    try:
        cursor = await db.conn.execute(
            "SELECT kitap_adi, yazar, kategori, ozet, anahtar_kelimeler FROM kitaplar ORDER BY sira_numarasi ASC, id DESC LIMIT 300"
        )
        books = list(await cursor.fetchall())
        if not books:
            return "Kütüphanede henüz kayıtlı kitap bulunmamaktadır.\n\n"

        catalog_lines = ["KÜTÜPHANE KATALOĞU (Tüm Kitaplar ve Özetleri):"]
        for b_title, b_author, b_cat, b_summary, b_keys in books:
            b_str = f"• Kitap: {b_title or 'İsimsiz'} | Yazar: {b_author or 'Bilinmiyor'} | Kategori: {b_cat or 'Genel'}"
            if b_summary:
                b_str += f"\n  Özet: {b_summary.strip()}"
            if b_keys:
                b_str += f"\n  Anahtar Kelimeler: {b_keys.strip()}"
            catalog_lines.append(b_str)
        log_event(
            "ai_chat",
            "INFO",
            f"Genel sohbet: {len(books)} kitabın katalog özeti bağlama eklendi.",
        )
        return "\n".join(catalog_lines) + "\n\n"
    except Exception as cat_err:
        log_event("ai_chat", "WARNING", f"Genel katalog özeti yüklenirken hata: {cat_err}")
        return ""


async def _get_hybrid_passages_with_citations(
    db: DatabaseManager,
    target_book_hash: str,
    user_query: str,
    book_title: str = "",
) -> tuple[str, list[dict[str, Any]]]:
    """Retrieve FTS5 BM25 passages and structured citation cards for a book query."""
    if not user_query or not user_query.strip():
        return "", []
    try:
        from app.services.hybrid_search import hybrid_search_engine

        passages = await hybrid_search_engine.hybrid_search(
            db, user_query, file_hash=target_book_hash, limit=6
        )
        if not passages:
            return "", []
        lines = [
            "--- KULLANICININ SORUSUNA İLİŞKİN KİTAPTAN BULUNAN EN İLGİLİ SAYFA VE PASAJLAR ---",
            "Aşağıdaki pasajları esas alarak yanıt ver. Bilgileri aktarırken ilgili cümlenin sonuna mutlaka [Sayfa X] (örn: [Sayfa 42]) şeklinde kaynak sayfa numarasını iliştir:",
        ]
        citations: list[dict[str, Any]] = []
        for p in passages:
            page_no = int(p.get("sayfa_no") or 1)
            snippet_txt = str(p.get("metin") or "").strip()
            lines.append(f"[Sayfa {page_no}]: {snippet_txt}")
            citations.append(
                {
                    "page": page_no,
                    "snippet": snippet_txt,
                    "score": round(float(p.get("rrf_score") or 0.0), 4),
                    "book_hash": str(p.get("dosya_hash") or target_book_hash),
                    "book_title": book_title,
                }
            )
        lines.append("--- İLGİLİ PASAJLAR SONU ---\n")
        log_event(
            LOG_CAT_AI_CHAT,
            "INFO",
            f"FTS5 RAG: {len(passages)} adet ilgili sayfa pasajı bağlama eklendi.",
        )
        return "\n".join(lines) + "\n", citations
    except Exception as rag_err:
        log_event(LOG_CAT_AI_CHAT, "WARNING", f"Hibrit RAG pasaj araması uyarısı: {rag_err}")
        return "", []


async def _get_hybrid_passages(db: DatabaseManager, target_book_hash: str, user_query: str) -> str:
    """Retrieve hybrid semantic passages for a book query."""
    text_block, _ = await _get_hybrid_passages_with_citations(db, target_book_hash, user_query)
    return text_block


async def _load_book_text(book_path: str, title: str) -> str:
    """Return the book's text framed for a prompt, or an empty string when it has none."""
    full_text = await _read_or_extract_full_text(book_path)
    if not full_text:
        return ""
    loaded_len = len(full_text)
    if loaded_len > CHAT_CONTEXT_MAX_CHARS:
        full_text = (
            full_text[:CHAT_CONTEXT_MAX_CHARS]
            + f"\n\n[Sistem Notu: Kitap çok uzun olduğu için ilk {CHAT_CONTEXT_MAX_CHARS:,} karakteri bağlama alınmıştır.]"
        )
    log_event(
        LOG_CAT_AI_CHAT,
        "INFO",
        f"Tam kitap metni LLM bağlamına yüklendi ({loaded_len} karakter).",
    )
    return f"--- AŞAĞIDA '{title}' KİTABININ TAM METNİ YER ALMAKTADIR ---\n{full_text}\n--- TAM METİN SONU ---\n\n"


async def _load_book_text_or_file(
    k_yolu: str, target_book_hash: str, provider: str, k_adi: str
) -> tuple[str, str | None]:
    """Give Gemini a file to open, and every other provider the text itself."""
    if not k_yolu or not os.path.exists(k_yolu):
        return "", None
    if provider == PROVIDER_GEMINI:
        book_file = await _pick_file_for_gemini(k_yolu, target_book_hash)
        if book_file:
            return "", book_file
    return await _load_book_text(k_yolu, k_adi), None


async def _prompt_without_file(
    exc: Exception, request: ChatRequest, rag_context: str, book_meta: dict
) -> str:
    """Build the question around the book's text after Gemini failed with its file."""
    text = ""
    if not (_is_key_error(exc) or is_unreachable(exc)):
        text = await _load_book_text(str(book_meta.get("path") or ""), str(book_meta.get("title")))
    if not text:
        raise exc
    log_event(
        LOG_CAT_AI_CHAT,
        "WARNING",
        f"Gemini kitabın dosyasıyla yanıt veremedi, metniyle sürdürülüyor: {exc}",
        file_hash=request.target_book_hash,
    )
    return build_book_chat_prompt(
        user_message=request.message, rag_context=rag_context + text, is_full_text=True
    )


async def _build_target_book_context(
    db: DatabaseManager,
    target_book_hash: str,
    provider: str,
    user_query: str = "",
) -> tuple[dict, str, str | None]:
    """Retrieve metadata, full text, and notes for a specific target book."""
    book_meta: dict[str, Any] = {"title": "", "author": "", "summary": "", "path": ""}
    rag_context = ""
    pdf_to_upload = None

    try:
        cursor = await db.conn.execute(
            "SELECT kitap_adi, yazar, ozet, dosya_yolu FROM kitaplar WHERE dosya_hash = ?",
            (target_book_hash,),
        )
        book_details = await cursor.fetchone()
        if not book_details:
            return book_meta, rag_context, pdf_to_upload

        k_adi, k_yazar, k_ozet, raw_yolu = book_details
        from app.constants import LIBRARY_ROOT
        from app.utils import resolve_portable_book_path

        k_yolu = resolve_portable_book_path(raw_yolu, LIBRARY_ROOT)
        book_meta = {
            "title": k_adi or "",
            "author": k_yazar or "",
            "summary": k_ozet or "",
            "path": k_yolu or "",
            "supplemental_context": "",
            "citations": [],
        }
        rag_context += f"SİSTEM BİLGİSİ: Kullanıcı şu anda '{k_adi}' (Yazar: {k_yazar}) kitabını okuyor/inceliyor.\nKitap Özeti: {k_ozet}\n\n"

        # Hybrid RAG Semantic Retrieval for targeted query
        hybrid_passages, citations = await _get_hybrid_passages_with_citations(
            db, target_book_hash, user_query, book_title=str(k_adi or "")
        )
        book_meta["citations"] = citations
        rag_context += hybrid_passages

        text_ctx, pdf_path = await _load_book_text_or_file(
            k_yolu, target_book_hash, provider, k_adi
        )
        rag_context += text_ctx
        if pdf_path:
            pdf_to_upload = pdf_path

        user_notes_context = ""
        try:
            user_notes_context = await db.get_book_notes_for_ai(target_book_hash)
            if user_notes_context:
                rag_context += user_notes_context
                log_event(
                    LOG_CAT_AI_CHAT,
                    "INFO",
                    "Kullanıcı okuma notları ve alıntıları LLM bağlamına eklendi.",
                    file_hash=target_book_hash,
                )
        except Exception as notes_err:
            log_event(
                LOG_CAT_AI_CHAT,
                "WARNING",
                f"Kullanıcı notları bağlama eklenirken hata: {notes_err}",
            )

        supplemental_parts = [p for p in (hybrid_passages.strip(), user_notes_context.strip()) if p]
        if supplemental_parts:
            book_meta["supplemental_context"] = "\n\n".join(supplemental_parts)

    except Exception as book_err:
        log_event(LOG_CAT_AI_CHAT, "WARNING", f"Workspace kitap metni yüklenirken hata: {book_err}")

    return book_meta, rag_context, pdf_to_upload


async def _get_cached_library_stats(db: DatabaseManager) -> str:
    """Retrieve or refresh cached library profile statistics."""
    async with _chat_cache_lock:
        now = time.time()
        if now - float(_chat_cache["ts"]) > _CHAT_CACHE_TTL:
            try:
                _chat_cache["data"] = await db.get_chat_stats()
            except sqlite3.Error as db_err:
                log_event(
                    "ai_chat",
                    "ERROR",
                    f"Chat istatistik önbelleği güncellenirken veritabanı hatası oluştu: {db_err}",
                )
                _chat_cache["data"] = "Kütüphane istatistikleri şu an alınamadı."
            except Exception as e:
                log_event(
                    "ai_chat",
                    "ERROR",
                    f"Chat istatistik önbelleği güncellenirken beklenmedik hata oluştu: {e}",
                )
                _chat_cache["data"] = "Kütüphane istatistikleri şu an alınamadı."
            _chat_cache["ts"] = now
        stats: str = _chat_cache["data"]
        return stats


async def _open_book_session(
    book_hash: str,
    book_file: str,
    model_name: str | None,
    system_instruction: str,
    api_key: str,
) -> BookSession:
    """Return the book's running conversation, sending Gemini the file the first time."""
    return await asyncio.to_thread(
        book_session_manager.get_or_create_session,
        book_hash=book_hash,
        pdf_path=book_file,
        model_name=model_name or DEFAULT_GEMINI_MODEL,
        system_instruction=system_instruction,
        api_key=api_key,
    )


async def _execute_chat_llm(
    request: ChatRequest,
    provider: str,
    api_key: str,
    model_name: str | None,
    base_url: str | None,
    system_instruction: str,
    prompt: str,
    rag_context: str,
    pdf_to_upload: str | None,
    book_meta: dict,
    cfg: dict,
) -> str:
    """Generate the whole answer at once; raises when none comes."""
    if request.target_book_hash and pdf_to_upload:
        try:
            async with book_session_manager.lock_for(request.target_book_hash):
                book_session = await _open_book_session(
                    request.target_book_hash, pdf_to_upload, model_name, system_instruction, api_key
                )
                return await asyncio.to_thread(
                    book_session.send_user_message,
                    request.message,
                    str(book_meta.get("supplemental_context") or ""),
                )
        except Exception as exc:
            prompt = await _prompt_without_file(exc, request, rag_context, book_meta)

    from app.ai_router import generate_ai_response

    response_text = await asyncio.to_thread(
        generate_ai_response,
        prompt=prompt,
        provider=provider,
        api_key=api_key,
        model=model_name,
        base_url=base_url,
        system_instruction=system_instruction,
        google_search_grounding=bool(cfg.get("google_search_grounding", False)),
        pdf_path=None,
    )
    if response_text.startswith(("Error:", "Error from", "Hata:")):
        raise RuntimeError(response_text)
    return response_text


async def _stream_session_answer(
    http_request: Request, book_session: BookSession, message: str, context: str
) -> AsyncGenerator[str]:
    """Pass on the pieces of a session's answer; stops asking once the reader is gone."""
    loop = asyncio.get_running_loop()
    token_q: asyncio.Queue[tuple[str | None, Exception | None]] = asyncio.Queue()
    cancel_flag = threading.Event()

    def _pump() -> None:
        try:
            for piece in book_session.send_user_message_stream(message, context):
                if cancel_flag.is_set():
                    break
                loop.call_soon_threadsafe(token_q.put_nowait, (piece, None))
            loop.call_soon_threadsafe(token_q.put_nowait, (None, None))
        except Exception as pump_err:
            loop.call_soon_threadsafe(token_q.put_nowait, (None, pump_err))

    threading.Thread(target=_pump, daemon=True).start()
    try:
        while not await http_request.is_disconnected():
            try:
                piece, pump_err = await asyncio.wait_for(token_q.get(), timeout=0.3)
            except TimeoutError:
                continue
            if pump_err is not None:
                raise pump_err
            if piece is None:
                return
            yield piece
    finally:
        cancel_flag.set()


@router.post("/chat")
async def chat_endpoint(
    request: ChatRequest,
    http_request: Request,
    x_ai_provider: str | None = Header(None),
    x_ai_key: str | None = Header(None),
    x_ai_model: str | None = Header(None, alias="X-AI-Model"),
    x_ai_model_name: str | None = Header(None, alias="X-AI-Model-Name"),
    x_ai_base_url: str | None = Header(None, alias="X-AI-Base-Url"),
    db: DatabaseManager = Depends(get_db),
) -> dict:
    """Chat endpoint with RAG supporting multiple AI providers via headers."""
    _ensure_authorized(http_request)
    cfg = load_config()
    provider, api_key, model_name, base_url = resolve_ai_credentials(
        provider=x_ai_provider,
        api_key=x_ai_key,
        model=x_ai_model_name or x_ai_model,
        base_url=x_ai_base_url,
        cfg=cfg,
        is_key_fn=is_real_api_key,
    )

    if not api_key and provider not in ["ollama", "lmstudio"]:
        return {"response": "Soru sorabilmek için Ayarlar'da yapay zekâ anahtarını gir."}

    # 1. Check for agentic listing intents (authors, categories)
    intent, rag_context = await _resolve_agentic_intent(db, request.message)

    # 2. Assemble context based on workspace book or library catalog
    pdf_to_upload = None
    book_meta: dict[str, Any] = {}
    if not intent:
        if request.target_book_hash:
            book_meta, book_rag, pdf_to_upload = await _build_target_book_context(
                db, request.target_book_hash, provider, user_query=request.message
            )
            rag_context += book_rag
        else:
            rag_context += await _build_catalog_context(db)

    library_profile = await _get_cached_library_stats(db)

    # 3. Formulate system instruction and prompt using prompts module
    k_adi = book_meta.get("title", "")
    k_yazar = book_meta.get("author", "")

    if request.target_book_hash and k_adi:
        is_full = bool(request.load_full_book)
        system_instruction = build_book_system_instruction(k_adi, k_yazar, is_full_text=is_full)
        prompt = build_book_chat_prompt(
            user_message=request.message,
            rag_context=rag_context,
            is_native_gemini=bool(pdf_to_upload),
            is_full_text=is_full,
        )
    else:
        system_instruction = build_catalog_system_instruction()
        prompt = f"[KULLANICININ KÜTÜPHANE KATALOĞU VE ÖZETLERİ]:\n{rag_context}\n\n[KÜTÜPHANE GENEL İSTATİSTİKLERİ]:\n{library_profile}\n\nKullanıcının Sorusu / Talebi:\n{request.message}\n\nBu talebi, kütüphanenin içeriğini ve engin kitap kültürünü harmanlayarak doğrudan, samimi ve doyurucu bir şekilde yanıtla:"

    # 4. Generate AI response
    try:
        response_text = await _execute_chat_llm(
            request=request,
            provider=provider,
            api_key=api_key,
            model_name=model_name,
            base_url=base_url,
            system_instruction=system_instruction,
            prompt=prompt,
            rag_context=rag_context,
            pdf_to_upload=pdf_to_upload,
            book_meta=book_meta,
            cfg=cfg,
        )

        return {"response": response_text, "citations": book_meta.get("citations", [])}

    except Exception as e:
        log_event(LOG_CAT_AI_CHAT, "ERROR", f"AI chat hatası ({provider}): {e}")
        return {"response": _explain_ai_failure(e, provider), "citations": []}


def _sse_frame(event_name: str, data_obj: Any) -> str:
    """Serialize a structured Server-Sent Event frame."""
    return f"event: {event_name}\ndata: {json.dumps(data_obj, ensure_ascii=False)}\n\n"


@router.post("/chat/stream")
async def chat_stream_endpoint(
    request: ChatRequest,
    http_request: Request,
    x_ai_provider: str | None = Header(None),
    x_ai_key: str | None = Header(None),
    x_ai_model: str | None = Header(None, alias="X-AI-Model"),
    x_ai_model_name: str | None = Header(None, alias="X-AI-Model-Name"),
    x_ai_base_url: str | None = Header(None, alias="X-AI-Base-Url"),
    db: DatabaseManager = Depends(get_db),
) -> StreamingResponse:
    """True SSE token streaming chat endpoint with pre-emitted grounded page citations and abort support."""
    _ensure_authorized(http_request)
    cfg = load_config()
    provider, api_key, model_name, base_url = resolve_ai_credentials(
        provider=x_ai_provider,
        api_key=x_ai_key,
        model=x_ai_model_name or x_ai_model,
        base_url=x_ai_base_url,
        cfg=cfg,
        is_key_fn=is_real_api_key,
    )

    if not api_key and provider not in ["ollama", "lmstudio"]:
        async def _missing_key_stream() -> AsyncIterator[str]:
            yield _sse_frame("token", {"text": "Soru sorabilmek için Ayarlar'da yapay zekâ anahtarını gir."})
            yield _sse_frame("done", {"aborted": False})

        return StreamingResponse(
            _missing_key_stream(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    # Assemble RAG & DB context eagerly while request DB connection is active
    intent, rag_context = await _resolve_agentic_intent(db, request.message)
    pdf_to_upload: str | None = None
    book_meta: dict[str, Any] = {}
    if not intent:
        if request.target_book_hash:
            book_meta, book_rag, pdf_to_upload = await _build_target_book_context(
                db, request.target_book_hash, provider, user_query=request.message
            )
            rag_context += book_rag
        else:
            rag_context += await _build_catalog_context(db)

    library_profile = await _get_cached_library_stats(db)
    k_adi = str(book_meta.get("title") or "")
    k_yazar = str(book_meta.get("author") or "")
    citations_list: list[dict[str, Any]] = list(book_meta.get("citations") or [])

    if request.target_book_hash and k_adi:
        is_full = bool(request.load_full_book)
        system_instruction = build_book_system_instruction(k_adi, k_yazar, is_full_text=is_full)
        prompt = build_book_chat_prompt(
            user_message=request.message,
            rag_context=rag_context,
            is_native_gemini=bool(pdf_to_upload),
            is_full_text=is_full,
        )
    else:
        system_instruction = build_catalog_system_instruction()
        prompt = (
            f"[KULLANICININ KÜTÜPHANE KATALOĞU VE ÖZETLERİ]:\n{rag_context}\n\n"
            f"[KÜTÜPHANE GENEL İSTATİSTİKLERİ]:\n{library_profile}\n\n"
            f"Kullanıcının Sorusu / Talebi:\n{request.message}\n\n"
            "Bu talebi, kütüphanenin içeriğini ve engin kitap kültürünü harmanlayarak doğrudan, samimi ve doyurucu bir şekilde yanıtla:"
        )

    async def _answer_pieces() -> AsyncGenerator[str]:
        text_prompt = prompt
        if request.target_book_hash and pdf_to_upload:
            started = False
            try:
                async with book_session_manager.lock_for(request.target_book_hash):
                    book_session = await _open_book_session(
                        request.target_book_hash,
                        pdf_to_upload,
                        model_name,
                        system_instruction,
                        api_key,
                    )
                    answer = _stream_session_answer(
                        http_request,
                        book_session,
                        request.message,
                        str(book_meta.get("supplemental_context") or ""),
                    )
                    async with aclosing(answer):
                        async for piece in answer:
                            started = True
                            yield piece
                return
            except Exception as session_exc:
                if started:
                    raise
                text_prompt = await _prompt_without_file(
                    session_exc, request, rag_context, book_meta
                )

        async for piece in AIService().generate_text_stream(
            prompt=text_prompt,
            provider=provider,
            api_key=api_key,
            model=model_name,
            base_url=base_url,
            system_instruction=system_instruction,
            google_search_grounding=bool(cfg.get("google_search_grounding", False)),
        ):
            if await http_request.is_disconnected():
                return
            yield piece

    async def _event_stream() -> AsyncIterator[str]:
        if citations_list:
            yield _sse_frame("citations", {"citations": citations_list})

        started = False
        try:
            async with aclosing(_answer_pieces()) as pieces:
                async for piece in pieces:
                    if not started and request.target_book_hash:
                        yield _sse_frame("session", {"book_loaded": True})
                    started = True
                    yield _sse_frame("token", {"text": piece})
            if not started:
                yield _sse_frame("token", {"text": "Yanıt alınamadı."})
            yield _sse_frame("done", {"aborted": False})
        except asyncio.CancelledError:
            log_event(LOG_CAT_AI_CHAT, "INFO", "İstemci AI akışını durdurdu (AbortController).")
            return
        except Exception as stream_exc:
            log_event(LOG_CAT_AI_CHAT, "ERROR", f"SSE sohbet akış hatası: {stream_exc}")
            yield _sse_frame("error", {"message": _explain_ai_failure(stream_exc, provider)})

    return StreamingResponse(
        _event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
