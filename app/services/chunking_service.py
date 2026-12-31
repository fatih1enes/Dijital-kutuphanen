"""Document chunking service for semantic search and page-level retrieval."""

import os
import re
from typing import Any

from app.constants import LIBRARY_ROOT
from app.logger import log_event
from app.utils import resolve_portable_book_path


def _split_text_into_chunks(text: str, max_chars: int = 600, overlap_chars: int = 100) -> list[str]:
    """Split text into coherent chunks respecting paragraph and sentence boundaries."""
    cleaned = text.strip()
    if not cleaned:
        return []
    if len(cleaned) <= max_chars:
        return [cleaned]

    # Split into paragraphs, then into sentences with fixed-width lookbehind
    raw_paragraphs = [p.strip() for p in cleaned.split("\n\n") if p.strip()]
    sentence_blocks: list[str] = []
    for p in raw_paragraphs:
        sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", p) if s.strip()]
        sentence_blocks.extend(sentences)

    chunks: list[str] = []
    current_chunk: list[str] = []
    current_len = 0

    for s in sentence_blocks:
        s_len = len(s)
        if current_len + s_len > max_chars and current_chunk:
            joined = " ".join(current_chunk)
            chunks.append(joined)
            if overlap_chars > 0 and len(joined) > overlap_chars:
                overlap_text = joined[-overlap_chars:]
                current_chunk = [overlap_text, s]
                current_len = len(overlap_text) + s_len
            else:
                current_chunk = [s]
                current_len = s_len
        else:
            current_chunk.append(s)
            current_len += s_len

    if current_chunk:
        chunks.append(" ".join(current_chunk))

    return chunks


def mark_page(page_no: int, text: str) -> str:
    """Prefix a page's text with its number so the AI can cite real pages from the full text."""
    return f"[Sayfa {page_no}]\n{text}"


class DocumentChunker:
    """Extracts page-indexed chunks and full text from PDF, EPUB, and TXT documents."""

    @staticmethod
    def extract_pdf_chunks_and_text(
        doc_path: str, file_hash: str, max_chars: int = 600
    ) -> tuple[list[dict[str, Any]], str]:
        """Extract page-indexed chunks and full document text from a PDF in a single pass."""
        import pypdfium2

        from app.pdf import PDFIUM_LOCK, join_split_words

        chunks: list[dict[str, Any]] = []
        page_texts: list[str] = []
        if not os.path.exists(doc_path):
            return chunks, ""

        try:
            with PDFIUM_LOCK:
                pdf = pypdfium2.PdfDocument(doc_path)
                try:
                    total_pages = len(pdf)
                    chunk_global_idx = 0

                    for page_idx in range(total_pages):
                        page_no = page_idx + 1
                        try:
                            page = pdf[page_idx]
                            textpage = page.get_textpage()
                            try:
                                raw_text = join_split_words(textpage.get_text_range() or "")
                            finally:
                                textpage.close()
                                page.close()
                            clean_text = raw_text.strip()
                            if not clean_text:
                                continue

                            page_texts.append(mark_page(page_no, raw_text))
                            page_chunks = _split_text_into_chunks(clean_text, max_chars=max_chars)
                            for c_text in page_chunks:
                                chunks.append(
                                    {
                                        "dosya_hash": file_hash,
                                        "sayfa_no": page_no,
                                        "chunk_index": chunk_global_idx,
                                        "metin": c_text,
                                        "char_count": len(c_text),
                                    }
                                )
                                chunk_global_idx += 1
                        except Exception as p_err:
                            log_event(
                                "pdf",
                                "DEBUG",
                                f"PDF sayfa {page_no} metin ayrıştırma notu: {p_err}",
                            )
                finally:
                    pdf.close()
            if chunks:
                return chunks, "\n".join(page_texts)
        except Exception as e:
            log_event(
                "pdf",
                "WARNING",
                f"PDF pypdfium2 chunking uyarısı, pdfplumber deneniyor ({doc_path}): {e}",
            )

        # Fallback: pdfplumber when pypdfium2 encounters malformed xref/data format or zero text
        chunks = []
        page_texts = []
        try:
            import pdfplumber

            chunk_global_idx = 0
            with pdfplumber.open(doc_path) as pl_pdf:
                for page_idx, pl_page in enumerate(pl_pdf.pages):
                    page_no = page_idx + 1
                    try:
                        clean_text = (pl_page.extract_text() or "").strip()
                        if not clean_text:
                            continue
                        page_texts.append(mark_page(page_no, clean_text))
                        for c_text in _split_text_into_chunks(clean_text, max_chars=max_chars):
                            chunks.append(
                                {
                                    "dosya_hash": file_hash,
                                    "sayfa_no": page_no,
                                    "chunk_index": chunk_global_idx,
                                    "metin": c_text,
                                    "char_count": len(c_text),
                                }
                            )
                            chunk_global_idx += 1
                    except Exception as pl_err:
                        log_event("pdf", "DEBUG", f"pdfplumber sayfa {page_no} notu: {pl_err}")
        except Exception as fb_err:
            log_event("pdf", "ERROR", f"PDF chunking fallback hatası ({doc_path}): {fb_err}")

        return chunks, "\n".join(page_texts)

    @staticmethod
    def chunk_pdf(doc_path: str, file_hash: str, max_chars: int = 600) -> list[dict[str, Any]]:
        """Extract chunks page-by-page from a PDF using pypdfium2 with pdfplumber fallback."""
        return DocumentChunker.extract_pdf_chunks_and_text(
            doc_path, file_hash, max_chars=max_chars
        )[0]

    @staticmethod
    def extract_epub_or_txt_chunks_and_text(
        doc_path: str, file_hash: str, max_chars: int = 600
    ) -> tuple[list[dict[str, Any]], str]:
        """Extract chunks and full text from EPUB or TXT documents in a single pass."""
        chunks: list[dict[str, Any]] = []
        if not os.path.exists(doc_path):
            return chunks, ""

        try:
            from app.epub import extract_structured_reader_pages

            # The reader's own pages, so a search hit or citation opens on the page it names.
            pages = extract_structured_reader_pages(doc_path)["pages"]
        except Exception as e:
            log_event("document", "ERROR", f"EPUB/TXT okuma hatası ({doc_path}): {e}")
            return chunks, ""

        page_texts: list[str] = []
        for page in pages:
            notes = [
                f"[{n['label']}] {n['content']}"
                for blk in page["blocks"]
                for n in blk.get("footnotes", [])
            ]
            # Soft hyphens only say where a word may be broken; left in, no search finds the word
            page_text = "\n\n".join([str(page["text"]), *notes]).replace("\u00ad", "").strip()
            if not page_text:
                continue
            page_texts.append(mark_page(int(page["page"]), page_text))
            for c_text in _split_text_into_chunks(page_text, max_chars=max_chars):
                chunks.append(
                    {
                        "dosya_hash": file_hash,
                        "sayfa_no": int(page["page"]),
                        "chunk_index": len(chunks),
                        "metin": c_text,
                        "char_count": len(c_text),
                    }
                )

        return chunks, "\n\n".join(page_texts)

    @staticmethod
    def chunk_epub_or_txt(
        doc_path: str, file_hash: str, max_chars: int = 600
    ) -> list[dict[str, Any]]:
        """Extract chunks from EPUB or TXT documents, numbered with the reader's pages."""
        return DocumentChunker.extract_epub_or_txt_chunks_and_text(
            doc_path, file_hash, max_chars=max_chars
        )[0]

    @classmethod
    def extract_chunks_and_full_text(
        cls, doc_path: str, file_hash: str, max_chars: int = 600
    ) -> tuple[list[dict[str, Any]], str]:
        """Dispatch single-pass chunk and full-text extraction based on extension."""
        if not doc_path or not os.path.exists(doc_path):
            return [], ""

        lower = doc_path.lower()
        if lower.endswith(".pdf"):
            return cls.extract_pdf_chunks_and_text(doc_path, file_hash, max_chars=max_chars)
        elif lower.endswith((".epub", ".txt")):
            return cls.extract_epub_or_txt_chunks_and_text(
                doc_path, file_hash, max_chars=max_chars
            )
        return [], ""

    @classmethod
    def chunk_document(
        cls, doc_path: str, file_hash: str, max_chars: int = 600
    ) -> list[dict[str, Any]]:
        """Dispatch document chunking based on extension."""
        return cls.extract_chunks_and_full_text(doc_path, file_hash, max_chars=max_chars)[0]


async def index_document_chunks(
    db: Any,
    chunks: list[dict[str, Any]],
) -> int:
    """Store chunks into kitap_chunks and synchronize FTS5 virtual table."""
    if not chunks:
        return 0

    conn = getattr(db, "conn", db)
    file_hash = chunks[0]["dosya_hash"]

    # Clear existing chunks for this book to allow idempotent re-indexing
    await conn.execute("DELETE FROM kitap_chunks WHERE dosya_hash = ?", (file_hash,))
    await conn.execute("DELETE FROM kitap_chunks_fts WHERE dosya_hash = ?", (file_hash,))

    chunk_rows = [
        (
            str(c["dosya_hash"]),
            int(c.get("sayfa_no", 1)),
            int(c.get("chunk_index", i)),
            str(c.get("metin", "")),
            int(c.get("char_count", len(c.get("metin", "")))),
        )
        for i, c in enumerate(chunks)
    ]
    await conn.executemany(
        """
        INSERT INTO kitap_chunks (dosya_hash, sayfa_no, chunk_index, metin, char_count)
        VALUES (?, ?, ?, ?, ?)
        """,
        chunk_rows,
    )

    # Populate FTS5 table
    fts_rows = [
        (
            str(c["dosya_hash"]),
            int(c.get("sayfa_no", 1)),
            int(c.get("chunk_index", i)),
            str(c.get("metin", "")),
        )
        for i, c in enumerate(chunks)
    ]
    await conn.executemany(
        """
        INSERT INTO kitap_chunks_fts (dosya_hash, sayfa_no, chunk_index, metin)
        VALUES (?, ?, ?, ?)
        """,
        fts_rows,
    )

    await conn.commit()
    log_event(
        "database",
        "INFO",
        f"{len(chunks)} adet sayfa pasajı başarıyla indekslendi.",
        file_hash=file_hash,
    )
    return len(chunks)


# Raise this when the page numbers or text of indexed EPUB/TXT books change; older books are then
# indexed again in the background at the next start.
STRUCTURED_INDEX_VERSION = 1


async def _ensure_index_version_table(conn: Any) -> None:
    await conn.execute(
        "CREATE TABLE IF NOT EXISTS kitap_indeks_surumu "
        "(dosya_hash TEXT PRIMARY KEY, surum INTEGER NOT NULL)"
    )


async def mark_structured_index_current(db: Any, file_hash: str) -> None:
    """Record that a book's search index uses the current page numbering."""
    conn = getattr(db, "conn", db)
    await _ensure_index_version_table(conn)
    await conn.execute(
        "INSERT INTO kitap_indeks_surumu (dosya_hash, surum) VALUES (?, ?) "
        "ON CONFLICT(dosya_hash) DO UPDATE SET surum = excluded.surum",
        (file_hash, STRUCTURED_INDEX_VERSION),
    )
    await conn.commit()


async def find_books_with_outdated_index(db: Any) -> list[tuple[str, str, str]]:
    """Return (path, filename, hash) of EPUB/TXT books indexed with older page numbers."""
    conn = getattr(db, "conn", db)
    await _ensure_index_version_table(conn)
    cur = await conn.execute(
        """
        SELECT k.dosya_yolu, k.dosya_adi, k.dosya_hash
        FROM kitaplar k LEFT JOIN kitap_indeks_surumu v ON v.dosya_hash = k.dosya_hash
        WHERE COALESCE(v.surum, 0) < ?
          AND (LOWER(k.dosya_yolu) LIKE '%.epub' OR LOWER(k.dosya_yolu) LIKE '%.txt')
        """,
        (STRUCTURED_INDEX_VERSION,),
    )
    return [
        (resolve_portable_book_path(r[0], LIBRARY_ROOT), str(r[1] or ""), str(r[2]))
        for r in await cur.fetchall()
    ]
