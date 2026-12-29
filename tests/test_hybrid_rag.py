"""Tests for Chunking Service and SQLite FTS5 (BM25) Search & RAG Citations."""

import pytest

from app.services.chunking_service import (
    DocumentChunker,
    _split_text_into_chunks,
    index_document_chunks,
)
from app.services.hybrid_search import (
    _clean_fts5_query,
    hybrid_search_engine,
)


class TestChunkingService:
    """Validate document text chunking and page index tracking."""

    def test_split_text_into_chunks(self):
        sample = (
            "Birinci paragraf metni burada yer almaktadır.\n\n"
            "İkinci paragraf felsefi temelleri ve mantıksal argümanları ele alır. "
            "Bu argümanlar bilginin kaynağını sorgular.\n\n"
            "Üçüncü paragraf ise metodolojik yaklaşımları özetler."
        )
        chunks = _split_text_into_chunks(sample, max_chars=120, overlap_chars=20)
        assert len(chunks) >= 2
        for c in chunks:
            assert len(c) <= 150  # Boundary buffer

    def test_chunk_txt_virtual_pages(self, tmp_path):
        txt_file = tmp_path / "deneme.txt"
        content = "Felsefe ve mantık üzerine denemeler.\n" * 150  # ~5400 chars
        txt_file.write_text(content, encoding="utf-8")

        chunks = DocumentChunker.chunk_document(
            str(txt_file), file_hash="txt_hash_1", max_chars=400
        )
        assert len(chunks) > 0
        assert all(c["dosya_hash"] == "txt_hash_1" for c in chunks)
        # Verify page progression (1, 2, 3...)
        pages = {c["sayfa_no"] for c in chunks}
        assert len(pages) >= 2

    @pytest.mark.asyncio
    async def test_index_document_chunks(self, temp_db):
        test_hash = "h" * 64
        await temp_db.add_book(
            {
                "dosya_hash": test_hash,
                "dosya_yolu": "/fake/p.pdf",
                "dosya_adi": "p.pdf",
                "kitap_adi": "Test Doküman",
                "has_cover": False,
            }
        )

        chunks = [
            {
                "dosya_hash": test_hash,
                "sayfa_no": 1,
                "chunk_index": 0,
                "metin": "Yapay zeka modelleri makine öğrenmesi algoritmalarına dayanır.",
                "char_count": 62,
            },
            {
                "dosya_hash": test_hash,
                "sayfa_no": 2,
                "chunk_index": 1,
                "metin": "Doğal dil işleme metin madenciliği ve dilbilimsel örüntüleri inceler.",
                "char_count": 69,
            },
        ]

        saved_count = await index_document_chunks(temp_db, chunks)
        assert saved_count == 2

        # Verify in SQLite tables
        cur = await temp_db.conn.execute(
            "SELECT count(*) FROM kitap_chunks WHERE dosya_hash = ?", (test_hash,)
        )
        assert (await cur.fetchone())[0] == 2

        cur_fts = await temp_db.conn.execute(
            "SELECT count(*) FROM kitap_chunks_fts WHERE dosya_hash = ?", (test_hash,)
        )
        assert (await cur_fts.fetchone())[0] == 2


class TestHybridSearchEngine:
    """Validate FTS5 BM25 search, filtering, and passage ranking."""

    @pytest.fixture(autouse=True)
    async def populate_search_data(self, temp_db):
        self.hash_1 = "1" * 64
        self.hash_2 = "2" * 64

        await temp_db.add_book(
            {
                "dosya_hash": self.hash_1,
                "dosya_yolu": "/p1.pdf",
                "dosya_adi": "p1.pdf",
                "kitap_adi": "Yapay Zeka ve Felsefe",
                "has_cover": False,
            }
        )
        await temp_db.add_book(
            {
                "dosya_hash": self.hash_2,
                "dosya_yolu": "/p2.pdf",
                "dosya_adi": "p2.pdf",
                "kitap_adi": "Astronomi ve Uzay",
                "has_cover": False,
            }
        )

        chunks = [
            {
                "dosya_hash": self.hash_1,
                "sayfa_no": 12,
                "chunk_index": 0,
                "metin": "Turing testi, makinelerin insan düzeyinde akıllı davranış sergileme yeteneğini ölçer.",
                "char_count": 85,
            },
            {
                "dosya_hash": self.hash_1,
                "sayfa_no": 45,
                "chunk_index": 1,
                "metin": "Bilinç ve zihin felsefesi epistemolojik çıkarımlarla açıklanır.",
                "char_count": 62,
            },
            {
                "dosya_hash": self.hash_2,
                "sayfa_no": 101,
                "chunk_index": 2,
                "metin": "Güneş sistemi ve gezegenlerin yörüngeleri yerçekimi kanunlarına uyar.",
                "char_count": 67,
            },
        ]
        await index_document_chunks(temp_db, [c for c in chunks if c["dosya_hash"] == self.hash_1])
        await index_document_chunks(temp_db, [c for c in chunks if c["dosya_hash"] == self.hash_2])

    @pytest.mark.asyncio
    async def test_search_bm25(self, temp_db):
        results = await hybrid_search_engine.search_bm25(temp_db, "Turing testi", limit=5)
        assert len(results) >= 1
        assert results[0]["dosya_hash"] == self.hash_1
        assert results[0]["sayfa_no"] == 12

    @pytest.mark.asyncio
    async def test_hybrid_search_bm25_ranking(self, temp_db):
        results = await hybrid_search_engine.hybrid_search(
            temp_db, "Turing akıllı makineler", limit=5
        )
        assert len(results) >= 1
        top = results[0]
        assert top["dosya_hash"] == self.hash_1
        assert top["sayfa_no"] == 12
        assert "rrf_score" in top
        assert top["rrf_score"] > 0

    @pytest.mark.asyncio
    async def test_hybrid_search_with_file_hash_filter(self, temp_db):
        results = await hybrid_search_engine.hybrid_search(
            temp_db, "kanunları sistem", file_hash=self.hash_2, limit=5
        )
        assert len(results) >= 1
        assert all(r["dosya_hash"] == self.hash_2 for r in results)


class TestChatCitationIntegration:
    """Validate chat prompt FTS5 passage injection and citation formatting."""

    @pytest.mark.asyncio
    async def test_build_target_book_context_with_fts5_rag(self, temp_db):
        from app.routers.chat import _build_target_book_context

        test_hash = "3" * 64
        await temp_db.add_book(
            {
                "dosya_hash": test_hash,
                "dosya_yolu": "/p3.pdf",
                "dosya_adi": "p3.pdf",
                "kitap_adi": "Kritik Düşünce",
                "yazar": "Filozof",
                "ozet": "Mantık ve düşünme sanatı.",
                "has_cover": False,
            }
        )
        chunks = [
            {
                "dosya_hash": test_hash,
                "sayfa_no": 84,
                "chunk_index": 0,
                "metin": "Argüman geçerliliği öncüllerin doğru olması durumunda sonucun zorunlu çıkmasıdır.",
                "char_count": 80,
            }
        ]
        await index_document_chunks(temp_db, chunks)

        meta, rag_ctx, _pdf = await _build_target_book_context(
            temp_db, test_hash, provider="ollama", user_query="Argüman geçerliliği nedir?"
        )
        assert meta["title"] == "Kritik Düşünce"
        assert "[Sayfa 84]" in rag_ctx
        assert "Argüman geçerliliği" in rag_ctx

    def test_clean_fts5_query_sanitization(self):
        raw = 'Yapay zeka: "makine öğrenmesi" & test* ^123'
        cleaned = _clean_fts5_query(raw)
        assert '"Yapay"' in cleaned
        assert '"zeka"' in cleaned
        assert '"makine"' in cleaned
        # Special characters stripped
        assert "*" not in cleaned
        assert "^" not in cleaned


class TestSinglePassAndBackgroundIndexing:
    """Validate single-pass chunk+text extraction and deletion-safe background FTS5 indexing."""

    def test_extract_chunks_and_full_text_single_pass(self, tmp_path, sample_pdf_bytes):
        pdf_file = tmp_path / "single_pass.pdf"
        pdf_file.write_bytes(sample_pdf_bytes)

        pdf_chunks, pdf_text = DocumentChunker.extract_chunks_and_full_text(
            str(pdf_file), file_hash="pdf_sp_hash"
        )
        assert len(pdf_chunks) >= 1
        assert "Test PDF" in pdf_text
        assert pdf_chunks[0]["dosya_hash"] == "pdf_sp_hash"
        assert pdf_chunks[0]["sayfa_no"] == 1

        txt_file = tmp_path / "single_pass.txt"
        txt_body = "Tek okuma optimizasyonu hem tam metni hem pasajları üretir.\n" * 60
        txt_file.write_text(txt_body, encoding="utf-8")

        txt_chunks, txt_full = DocumentChunker.extract_chunks_and_full_text(
            str(txt_file), file_hash="txt_sp_hash", max_chars=400
        )
        assert len(txt_chunks) >= 2
        # Pages are marked so the AI can cite them; the text itself is complete
        assert txt_full.startswith("[Sayfa 1]\n")
        assert txt_full.count("Tek okuma optimizasyonu") == 60
        assert all(c["dosya_hash"] == "txt_sp_hash" for c in txt_chunks)

    @pytest.mark.asyncio
    async def test_background_fts_index_populates_fts5_and_respects_deleted_book(
        self, temp_db, test_data_dir, sample_pdf_bytes
    ):
        import os

        from app.constants import LIBRARY_ROOT
        from app.task_queue import FULL_TEXT_EXT, _run_background_fts_index

        os.makedirs(LIBRARY_ROOT, exist_ok=True)

        # 1. Existing book gets .full.txt and FTS5 rows populated in background
        live_hash = "9" * 64
        live_pdf = os.path.join(LIBRARY_ROOT, "bg_live_test.pdf")
        with open(live_pdf, "wb") as f:
            f.write(sample_pdf_bytes)

        await temp_db.add_book(
            {
                "dosya_hash": live_hash,
                "dosya_yolu": live_pdf,
                "dosya_adi": "bg_live_test.pdf",
                "kitap_adi": "Arka Plan Test",
                "has_cover": False,
            }
        )

        await _run_background_fts_index(live_pdf, "bg_live_test.pdf", live_hash, task_id="t-live")

        assert os.path.exists(live_pdf + FULL_TEXT_EXT)
        with open(live_pdf + FULL_TEXT_EXT, encoding="utf-8") as f:
            assert "Test PDF" in f.read()

        cur_fts = await temp_db.conn.execute(
            "SELECT COUNT(*) FROM kitap_chunks_fts WHERE dosya_hash = ?", (live_hash,)
        )
        assert (await cur_fts.fetchone())[0] >= 1

        # 2. Deleted book (absent from kitaplar) must NOT write orphan rows into FTS5
        deleted_hash = "8" * 64
        deleted_pdf = os.path.join(LIBRARY_ROOT, "bg_deleted_test.pdf")
        with open(deleted_pdf, "wb") as f:
            f.write(sample_pdf_bytes)

        await _run_background_fts_index(
            deleted_pdf, "bg_deleted_test.pdf", deleted_hash, task_id="t-del"
        )

        cur_del_chunks = await temp_db.conn.execute(
            "SELECT COUNT(*) FROM kitap_chunks WHERE dosya_hash = ?", (deleted_hash,)
        )
        cur_del_fts = await temp_db.conn.execute(
            "SELECT COUNT(*) FROM kitap_chunks_fts WHERE dosya_hash = ?", (deleted_hash,)
        )
        assert (await cur_del_chunks.fetchone())[0] == 0
        assert (await cur_del_fts.fetchone())[0] == 0
