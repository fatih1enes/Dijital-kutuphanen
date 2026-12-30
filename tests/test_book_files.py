"""Files that cannot be read, words split at a line end, and the shelf order."""

from __future__ import annotations

import pytest
from reportlab.lib.pdfencrypt import StandardEncryption
from reportlab.pdfgen import canvas

from app import task_queue
from app.database import get_db_context
from app.pdf import find_pdf_problem, join_split_words
from app.services.chunking_service import DocumentChunker


def _pdf(path, encrypt=None) -> str:
    page = canvas.Canvas(str(path), encrypt=encrypt)
    page.drawString(72, 720, "Okunabilen bir sayfa.")
    page.save()
    return str(path)


def test_only_readable_pdfs_reach_the_shelf(tmp_path):
    good = _pdf(tmp_path / "iyi.pdf")
    locked = _pdf(tmp_path / "kilitli.pdf", StandardEncryption("parola", canPrint=0))
    cut = tmp_path / "yarim.pdf"
    cut.write_bytes((tmp_path / "iyi.pdf").read_bytes()[:300])

    assert find_pdf_problem(good) is None
    assert "şifreyle" in find_pdf_problem(locked)
    assert "açılamıyor" in find_pdf_problem(str(cut))
    for path in (locked, str(cut)):
        with pytest.raises(task_queue.UnreadableBookError):
            task_queue._process_pdf_in_worker(
                "t", path, "kitap.pdf", "f" * 64, "gemini", "", {}, None, None
            )


@pytest.mark.asyncio
async def test_words_split_at_a_line_end_are_found():
    assert join_split_words("güçle\ufffenen bir beceri") == "güçlenen bir beceri"

    from app.database import _run_migrations

    book = "c" * 64
    async with get_db_context() as db:
        await db.conn.execute(
            "INSERT INTO kitaplar (kitap_adi, dosya_adi, dosya_hash) VALUES ('Bölünen', 'b.txt', ?)",
            (book,),
        )
        await db.conn.execute(
            "INSERT INTO kitap_chunks (dosya_hash, sayfa_no, chunk_index, metin, char_count) VALUES (?, 1, 0, ?, 10)",
            (book, "becer\ufffeidir, heye\u00adcanla"),
        )
        await db.conn.execute("DELETE FROM schema_migrations WHERE version IN (10, 11)")
        await _run_migrations(db.conn)
        rows = await db.conn.execute_fetchall(
            "SELECT metin FROM kitap_chunks WHERE dosya_hash = ?", (book,)
        )
        await db.conn.execute("DELETE FROM kitap_chunks WHERE dosya_hash = ?", (book,))
        await db.conn.execute("DELETE FROM kitaplar WHERE dosya_hash = ?", (book,))
        await db.conn.commit()
    assert [row[0] for row in rows] == ["beceridir, heyecanla"]


def test_hidden_hyphens_do_not_hide_words_from_search(tmp_path):
    book = tmp_path / "k.txt"
    book.write_text("Müthiş bir heye\u00adcanla titre\u00admeye başladı.", encoding="utf-8")
    chunks, full_text = DocumentChunker.extract_chunks_and_full_text(str(book), "e" * 64)
    assert "heyecanla titremeye" in chunks[0]["metin"]
    assert "heyecanla titremeye" in full_text


@pytest.mark.asyncio
async def test_own_order_can_be_removed(async_client):
    book = "d" * 64
    async with get_db_context() as db:
        await db.conn.execute(
            "INSERT INTO kitaplar (kitap_adi, dosya_adi, dosya_hash) VALUES ('Sıra', 's.txt', ?)",
            (book,),
        )
        await db.conn.commit()
    try:
        for order, expected in (([book], 0), ([], 999999)):
            response = await async_client.put("/api/books/order", json={"order": order})
            assert response.status_code == 200
            async with get_db_context() as db:
                rows = await db.conn.execute_fetchall(
                    "SELECT sira_numarasi FROM kitaplar WHERE dosya_hash = ?", (book,)
                )
            assert rows[0][0] == expected
    finally:
        async with get_db_context() as db:
            await db.conn.execute("DELETE FROM kitaplar WHERE dosya_hash = ?", (book,))
            await db.conn.commit()
