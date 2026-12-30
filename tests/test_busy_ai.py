"""When the AI service is busy or not used: try again, keep what the file itself says, keep good summaries."""

import zipfile
from types import SimpleNamespace

import pytest

from app import task_queue
from app.epub import read_epub_title_and_author

GOOD = '{"kitap_adi": "Forsa", "yazar": "Ömer Seyfettin", "kategori": "Edebiyat", "ozet": "Kısa özet."}'
BUSY = "Error: 503 UNAVAILABLE. This model is currently experiencing high demand."


def _epub(path, record: str) -> str:
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("mimetype", "application/epub+zip")
        z.writestr(
            "META-INF/container.xml",
            '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles>'
            '<rootfile full-path="k.opf"/></rootfiles></container>',
        )
        z.writestr(
            "k.opf",
            '<package xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/">'
            f'<metadata>{record}</metadata><manifest><item id="a" href="a.xhtml"/></manifest>'
            '<spine><itemref idref="a"/></spine></package>',
        )
        z.writestr("a.xhtml", "<html><body><p>Akşam oluyordu.</p></body></html>")
    return str(path)


def _answers(monkeypatch, *replies):
    left = list(replies)
    monkeypatch.setattr(task_queue.time, "sleep", lambda s: None)
    monkeypatch.setattr(
        "app.services.ai_service.AIService",
        lambda: SimpleNamespace(generate_text=lambda *a, **k: left.pop(0)),
    )
    return left


def _add(path, key):
    config = {"gemini_cascade_mode": False}
    return task_queue._process_pdf_in_worker(
        "t", path, "indirilen_17.epub", "e" * 64, "gemini", key, config, None, None
    )["data"]


def test_a_busy_service_is_asked_again(tmp_path, monkeypatch):
    left = _answers(monkeypatch, BUSY, GOOD)
    data = _add(_epub(tmp_path / "k.epub", ""), "anahtar")
    assert (data["yazar"], data["ozet"], left) == ("Ömer Seyfettin", "Kısa özet.", [])


def test_title_and_author_come_from_the_file_without_a_summary(tmp_path, monkeypatch):
    record = "<dc:title>Başını  Vermeyen Şehit / Bir Hikâye</dc:title><dc:creator>Ömer Seyfettin</dc:creator>"
    path = _epub(tmp_path / "k.epub", record)

    _answers(monkeypatch, BUSY, BUSY, BUSY)
    for key in ("anahtar", ""):
        data = _add(path, key)
        assert (data["kitap_adi"], data["yazar"]) == ("Başını Vermeyen Şehit", "Ömer Seyfettin")

    # Nothing useful in the record: the file name stays
    blank = _epub(tmp_path / "bos.epub", "<dc:title>Unknown</dc:title>")
    assert read_epub_title_and_author(blank) == ("", "")
    assert _add(blank, "")["kitap_adi"] == "İndirilen 17"


@pytest.mark.parametrize("reply", ["düz yazı, JSON değil", BUSY])
def test_every_failure_is_recognised_as_one(monkeypatch, reply):
    _answers(monkeypatch, reply, reply, reply)
    data = task_queue._analyze_pdf_standalone(
        "k.epub", "metin", "gemini", "anahtar", {"gemini_cascade_mode": False}, None, None
    )
    # The reanalyse endpoint keeps the old summary when it sees this prefix
    assert data["ozet"].startswith(task_queue.AI_FAILED_PREFIX)
