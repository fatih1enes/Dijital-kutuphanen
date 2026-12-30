"""Asking a book: what Gemini is sent, and what the reader sees when it does not answer.

The real google-genai library talks to a small stand-in server here, because the failures these
tests guard against happen while the library prepares and sends its requests.
"""

import json
import threading
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

from app.services.session_manager import book_session_manager

HEADERS = {"X-AI-Provider": "gemini", "X-AI-Key": "AIzaSyTestTestTestTestTestTestTestTest0"}
PAGE_TEXT = "Kapalı çevrim denetim sistemi çıkışı ölçer ve hatayı küçültür."


class StandInGemini(ThreadingHTTPServer):
    """Keeps what it was sent; can refuse files or answer every question with an error."""

    daemon_threads = True

    def __init__(self) -> None:
        super().__init__(("127.0.0.1", 0), _Handler)
        self.uploads: list[tuple[str, bytes]] = []
        self.questions: list[str] = []
        self.addresses: list[str] = []
        self.refuse_files = False
        self.fail_with: int | None = None


class _Handler(BaseHTTPRequestHandler):
    server: StandInGemini

    def _send(self, status: int, body: dict, headers: dict[str, str] | None = None) -> None:
        raw = json.dumps(body).encode()
        if "alt=sse" in self.path and status == 200:
            raw = b"data: " + raw + b"\r\n\r\n"
        self.send_response(status)
        for name, value in {"Content-Length": str(len(raw)), **(headers or {})}.items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(raw)

    def do_POST(self) -> None:
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if self.path == "/send-bytes":
            mime = self.server.uploads.pop()[0]
            self.server.uploads.append((mime, body))
            file = {"name": "files/kitap", "uri": "https://files/kitap", "mimeType": mime}
            self._send(200, {"file": file}, {"X-Goog-Upload-Status": "final"})
        elif "/files" in self.path:
            self.server.uploads.append((self.headers["X-Goog-Upload-Header-Content-Type"], b""))
            self._send(
                200,
                {},
                {"X-Goog-Upload-URL": f"http://127.0.0.1:{self.server.server_port}/send-bytes"},
            )
        else:
            question = json.dumps(json.loads(body), ensure_ascii=False)
            self.server.questions.append(question)
            self.server.addresses.append(self.path)
            if self.server.fail_with:
                status = self.server.fail_with
                self._send(status, {"error": {"code": status, "message": "stand-in error"}})
            elif self.server.refuse_files and "https://files/kitap" in question:
                self._send(400, {"error": {"code": 400, "message": "The document has no pages."}})
            else:
                content = {"role": "model", "parts": [{"text": "Hatayı küçültür."}]}
                self._send(200, {"candidates": [{"content": content, "finishReason": "STOP"}]})

    def do_DELETE(self) -> None:
        self._send(200, {})

    def log_message(self, *_args: object) -> None:
        """Keep the test output quiet."""


@pytest.fixture
def gemini(monkeypatch):
    server = StandInGemini()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setenv("GOOGLE_GEMINI_BASE_URL", f"http://127.0.0.1:{server.server_port}")
    yield server
    book_session_manager.close_all()
    server.shutdown()
    server.server_close()


async def _add_book(db, path: Path, file_hash: str) -> None:
    await db.add_book(
        {
            "dosya_hash": file_hash,
            "dosya_yolu": str(path),
            "dosya_adi": path.name,
            "kitap_adi": "Otomatik Kontrol",
            "yazar": "Deneme Yazar",
            "ozet": "Denetim sistemleri.",
        }
    )


async def _ask(client, file_hash: str, message: str = "Bu kitabı özetler misin?") -> str:
    response = await client.post(
        "/api/chat/stream",
        headers=HEADERS,
        json={"message": message, "target_book_hash": file_hash, "load_full_book": True},
    )
    assert response.status_code == 200
    return response.text


@pytest.fixture
def turkish_pdf(tmp_path, sample_pdf_bytes) -> Path:
    path = tmp_path / "Otomatik Kontrol - 6. Ünite Çalışma Föyü (ğışÇ).pdf"
    path.write_bytes(sample_pdf_bytes)
    Path(f"{path}.full.txt").write_text(f"[Sayfa 1]\n{PAGE_TEXT}", encoding="utf-8")
    return path


@pytest.mark.asyncio
async def test_a_pdf_with_turkish_letters_in_its_name_gets_an_answer(
    gemini, async_client, temp_db, turkish_pdf
):
    await _add_book(temp_db, turkish_pdf, "a1" * 32)

    first = await _ask(async_client, "a1" * 32)
    second = await _ask(async_client, "a1" * 32, "Peki ya ikinci bölüm?")

    for answer in (first, second):
        assert "Hatayı küçültür." in answer
        assert "event: error" not in answer
    assert gemini.uploads == [("application/pdf", turkish_pdf.read_bytes())]
    # The second question carries the first one, so the conversation goes on
    assert "özetler misin" in gemini.questions[1]


@pytest.mark.asyncio
async def test_an_epub_is_sent_as_text(gemini, async_client, temp_db, tmp_path):
    path = tmp_path / "Çalıkuşu.epub"
    container = '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="k.opf"/></rootfiles></container>'
    package = '<package xmlns="http://www.idpf.org/2007/opf"><manifest><item id="b" href="b.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="b"/></spine></package>'
    with zipfile.ZipFile(path, "w") as book:
        book.writestr("mimetype", "application/epub+zip")
        book.writestr("META-INF/container.xml", container)
        book.writestr("k.opf", package)
        book.writestr("b.xhtml", f"<html><body><p>{PAGE_TEXT}</p></body></html>")
    await _add_book(temp_db, path, "b2" * 32)

    answer = await _ask(async_client, "b2" * 32)

    assert "Hatayı küçültür." in answer
    [(mime, sent)] = gemini.uploads
    assert mime == "text/plain"
    assert PAGE_TEXT in sent.decode("utf-8")


@pytest.mark.asyncio
@pytest.mark.parametrize("endpoint", ["/api/chat/stream", "/api/chat"])
async def test_the_text_is_used_when_gemini_cannot_read_the_file(
    gemini, async_client, temp_db, turkish_pdf, endpoint
):
    gemini.refuse_files = True
    file_hash = "c3" * 32
    await _add_book(temp_db, turkish_pdf, file_hash)

    response = await async_client.post(
        endpoint,
        headers=HEADERS,
        json={"message": "Özetle", "target_book_hash": file_hash, "load_full_book": True},
    )

    assert "Hatayı küçültür." in response.text
    assert "event: error" not in response.text
    assert PAGE_TEXT in gemini.questions[-1]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("status", "reason"), [(429, "kullanım sınırına"), (403, "anahtarını kabul"), (503, "yoğun")]
)
async def test_the_reader_is_told_why_no_answer_came(
    gemini, async_client, temp_db, turkish_pdf, status, reason
):
    gemini.fail_with = status
    await _add_book(temp_db, turkish_pdf, "d4" * 32)

    answer = await _ask(async_client, "d4" * 32)

    assert "event: error" in answer
    assert reason in answer
    assert "stand-in error" not in answer
    # "The whole book was read" must not light up for an answer that never came
    assert "event: session" not in answer


@pytest.mark.asyncio
async def test_a_book_stays_here_when_a_local_model_is_chosen(
    gemini, async_client, temp_db, turkish_pdf
):
    book = turkish_pdf.rename(turkish_pdf.with_name("kontrol.pdf"))
    Path(f"{book}.full.txt").write_text(PAGE_TEXT, encoding="utf-8")
    await _add_book(temp_db, book, "e5" * 32)

    response = await async_client.post(
        f"/api/workspace/load-book/{'e5' * 32}", headers={**HEADERS, "X-AI-Provider": "ollama"}
    )

    assert response.json()["success"] is True
    assert gemini.uploads == []


@pytest.mark.asyncio
async def test_a_new_conversation_keeps_the_book_and_can_be_taken_back(
    gemini, async_client, temp_db, turkish_pdf
):
    file_hash = "f6" * 32
    await _add_book(temp_db, turkish_pdf, file_hash)
    await _ask(async_client, file_hash, "Birinci soru")

    await async_client.post(f"/api/workspace/clear-chat/{file_hash}")
    history = await async_client.get(f"/api/workspace/chat-history/{file_hash}")
    assert history.json() == {"success": True, "history": [], "has_active_session": True}
    await _ask(async_client, file_hash, "İkinci soru")
    assert "Birinci soru" not in gemini.questions[-1]
    assert "https://files/kitap" in gemini.questions[-1]

    await async_client.post(f"/api/workspace/restore-chat/{file_hash}")
    await _ask(async_client, file_hash, "Üçüncü soru")
    assert "Birinci soru" in gemini.questions[-1]
    assert "İkinci soru" not in gemini.questions[-1]

    assert len(gemini.uploads) == 1


@pytest.mark.asyncio
async def test_the_address_that_knows_every_model_is_used(
    gemini, async_client, temp_db, turkish_pdf
):
    """google-genai's own choice, "v1", refuses names such as "gemini-flash-latest"."""
    await _add_book(temp_db, turkish_pdf, "a8" * 32)
    await _ask(async_client, "a8" * 32)
    assert gemini.addresses and all(a.startswith("/v1beta/models/") for a in gemini.addresses)


@pytest.mark.asyncio
async def test_a_lost_connection_is_named(async_client, temp_db, turkish_pdf, monkeypatch):
    monkeypatch.setenv("GOOGLE_GEMINI_BASE_URL", "http://127.0.0.1:9")
    await _add_book(temp_db, turkish_pdf, "a9" * 32)
    assert "Google'a ulaşılamadı" in await _ask(async_client, "a9" * 32)
    book_session_manager.close_all()
