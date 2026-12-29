"""The reader must show the whole book, and search must name the page the reader shows."""

import asyncio
import os
import zipfile

import pytest

from app.constants import LIBRARY_ROOT
from app.epub import extract_structured_reader_pages
from app.epub_blocks import parse_blocks, parse_css_class_marks
from app.services import ocr_layer_service as ocr
from app.services.chunking_service import (
    DocumentChunker,
    find_books_with_outdated_index,
    mark_structured_index_current,
)
from app.tasks import active_tasks, archived_tasks

SENTENCE = "Dikkat eğitilebilir bir beceridir ve okur her gün biraz daha derine iner. "


def _blocks(html, notes=None, marks=None):
    notes = notes or {}
    return parse_blocks(html, lambda src: src, notes, set(notes), marks or {})


def _write_epub(path, chapters, css=""):
    items = "".join(
        f'<item id="c{i}" href="c{i}.xhtml" media-type="application/xhtml+xml"/>'
        for i in range(len(chapters))
    )
    spine = "".join(f'<itemref idref="c{i}"/>' for i in range(len(chapters)))
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("mimetype", "application/epub+zip")
        z.writestr(
            "META-INF/container.xml",
            '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles>'
            '<rootfile full-path="b.opf"/></rootfiles></container>',
        )
        z.writestr(
            "b.opf",
            f'<package xmlns="http://www.idpf.org/2007/opf"><manifest>{items}</manifest>'
            f"<spine>{spine}</spine></package>",
        )
        z.writestr("s.css", css)
        for i, body in enumerate(chapters):
            z.writestr(f"c{i}.xhtml", f"<html><head><title>x</title></head><body>{body}</body></html>")


def test_paragraphs_inside_wrappers_are_kept():
    html = "<div class='calibre'><div><h2>Bir</h2><p>İlk.</p></div>Sahipsiz<p>Son.</p></div>"
    assert [(b["type"], b["text"]) for b in _blocks(html)] == [
        ("h2", "Bir"),
        ("p", "İlk."),
        ("p", "Sahipsiz"),
        ("p", "Son."),
    ]


def test_inline_formatting_keeps_words_whole():
    marks = parse_css_class_marks("p.x, .egik { font-style: italic }")
    (block,) = _blocks(
        "<p><b>Ç</b>ocuk <span class='egik'>eğik</span> <a href='https://a.org'>bağ</a> sonra"
        " <a href='javascript:x()'>düz</a></p>",
        marks=marks,
    )
    assert block["text"] == "Çocuk eğik bağ sonra düz"
    assert "".join(r["t"] for r in block["runs"]) == block["text"]
    assert {"t": "eğik", "m": ["i"]} in block["runs"]
    assert {"t": "bağ", "href": "https://a.org"} in block["runs"]
    assert "javascript" not in str(block)


def test_footnote_marks_stay_in_place():
    notes = {"n1": "Notun metni."}
    html = "<p>Bir<a href='#n1'>1</a> iki. <a href='#n1'>2</a></p><aside epub:type='footnote' id='n1'>Notun metni.</aside>"
    (block,) = _blocks(html, notes)
    assert block["text"] == "Bir iki."
    assert [r.get("fn") for r in block["runs"]] == [None, 0, None, 1]
    assert [n["label"] for n in block["footnotes"]] == ["1", "2"]


def test_tables_lists_and_layout_tables():
    table, first, nested, second = _blocks(
        "<table><tr><th>Yıl</th><th>Olay</th></tr><tr><td>1923</td><td>İlan</td></tr></table>"
        "<ol start='3'><li><p>Üç</p><ul><li>alt</li></ul></li><li>Dört</li></ol>"
    )
    assert table["text"] == "Yıl\tOlay\n1923\tİlan"
    assert table["rows"][0][0]["head"] is True
    assert [(b["marker"], b["level"]) for b in (first, nested, second)] == [("3.", 1), ("•", 2), ("4.", 1)]
    # A table with one column only positions text, so its paragraphs are ordinary ones
    layout = _blocks("<table><tr><td><p>Bir.</p><p>İki.</p></td></tr></table>")
    assert [b["type"] for b in layout] == ["p", "p"]


def test_long_formatted_paragraph_is_split_without_losing_anything(tmp_path):
    path = str(tmp_path / "uzun.epub")
    _write_epub(path, [f"<p>{(SENTENCE + '<i>Eğik cümle.</i> ') * 120}</p>"])
    pages = extract_structured_reader_pages(path)["pages"]
    blocks = [b for p in pages for b in p["blocks"]]
    assert len(pages) > 3
    assert " ".join(b["text"] for b in blocks) == ((SENTENCE + "Eğik cümle. ") * 120).strip()
    assert all("".join(r["t"] for r in b["runs"]) == b["text"] for b in blocks)
    assert sum(1 for b in blocks for r in b["runs"] if r.get("m") == ["i"]) == 120


def test_internal_links_and_search_use_reader_pages(tmp_path):
    path = str(tmp_path / "bag.epub")
    filler = f"<p>{SENTENCE * 8}</p>" * 12
    _write_epub(
        path,
        [f"<div><p><a href='c1.xhtml#hedef'>Git</a></p>{filler}</div>", f"<div>{filler}<h2 id='hedef'>Hedef</h2><p>Bulunacak.</p></div>"],
    )
    pages = extract_structured_reader_pages(path)["pages"]
    target = next(p["page"] for p in pages if "Bulunacak." in p["text"])
    assert pages[0]["blocks"][0]["runs"] == [{"t": "Git", "page": target}]

    chunks, full_text = DocumentChunker.extract_chunks_and_full_text(path, "h")
    assert {c["sayfa_no"] for c in chunks if "Bulunacak." in c["metin"]} == {target}
    assert full_text.index(f"[Sayfa {target}]") < full_text.index("Bulunacak.")


def test_pages_are_titled_with_their_own_chapter(tmp_path):
    path = str(tmp_path / "tek.epub")
    text = f"<p>{SENTENCE * 8}</p>" * 9
    _write_epub(path, [f"<div><h2>Bir</h2>{text}<h2>İki</h2>{text}</div>"])
    pages = extract_structured_reader_pages(path)["pages"]
    assert pages[0]["title"] == "Bir"
    assert pages[-1]["title"] == "İki"


@pytest.mark.asyncio
async def test_only_epub_and_txt_with_old_page_numbers_are_reindexed(temp_db):
    for name, digit in (("a.epub", "a"), ("b.txt", "b"), ("c.pdf", "c")):
        await temp_db.add_book(
            {"dosya_hash": digit * 64, "dosya_yolu": f"/x/{name}", "dosya_adi": name, "kitap_adi": name}
        )
    await mark_structured_index_current(temp_db, "a" * 64)
    assert [b[1] for b in await find_books_with_outdated_index(temp_db)] == ["b.txt"]


@pytest.mark.asyncio
async def test_full_book_ocr_reads_only_scanned_pages(temp_db, async_client, monkeypatch):
    from reportlab.pdfgen import canvas

    os.makedirs(LIBRARY_ROOT, exist_ok=True)
    path = os.path.join(LIBRARY_ROOT, "tarama.pdf")
    pdf = canvas.Canvas(path)
    pdf.drawString(72, 700, "Bu sayfanin metni zaten var")
    pdf.showPage()
    pdf.rect(50, 50, 300, 300)
    pdf.showPage()
    pdf.save()
    book = "d" * 64
    await temp_db.add_book(
        {"dosya_hash": book, "dosya_yolu": path, "dosya_adi": "tarama.pdf", "kitap_adi": "Tarama"}
    )
    asked = []

    def fake_ocr(_path, page_num):
        asked.append(page_num)
        return {"available": True, "img_w": 1, "img_h": 1, "words": [], "full_text": "taranan satir"}

    monkeypatch.setattr(ocr, "extract_page_ocr_boxes_sync", fake_ocr)
    try:
        response = await async_client.post(f"/api/books/{book}/ocr-index")
        assert response.status_code == 200
        task_id = response.json()["task_id"]
        for _ in range(100):
            task = active_tasks.get(task_id) or archived_tasks[task_id]
            if task["status"] != "processing":
                break
            await asyncio.sleep(0.05)
        assert task["status"] == "success", task["log_message"]
        assert asked == [2]
        texts = (await async_client.get(f"/api/books/{book}/ocr-text")).json()["pages"]
        assert texts == {"2": "taranan satir"}
        cur = await temp_db.conn.execute(
            "SELECT sayfa_no, metin FROM kitap_chunks WHERE dosya_hash = ? ORDER BY sayfa_no", (book,)
        )
        assert [tuple(r) for r in await cur.fetchall()] == [
            (1, "Bu sayfanin metni zaten var"),
            (2, "taranan satir"),
        ]
    finally:
        for leftover in (path, f"{path}.full.txt"):
            if os.path.exists(leftover):
                os.remove(leftover)
