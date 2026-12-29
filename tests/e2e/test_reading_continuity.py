"""Reading must not break at the seams: page changes, closing a book, reloading the page."""

from __future__ import annotations

import io
import json
import os
import re
import sqlite3
import wave

import pytest

from tests.e2e.test_reader_ux import live_server_url, playwright_async  # noqa: F401

BOOK_HASH = "7" * 64
PAGE_COUNT = 14
BLANK_PAGE = 3


def _add_long_book() -> None:
    """Add a book with a running header, page numbers, a hyphenated word and one blank page."""
    from reportlab.pdfgen import canvas

    import app.constants as constants
    import app.database as database

    path = os.path.join(constants.LIBRARY_ROOT, "uzun.pdf")
    pdf = canvas.Canvas(path, pagesize=(595, 842))
    for number in range(1, PAGE_COUNT + 1):
        if number != BLANK_PAGE:
            pdf.setFont("Helvetica", 12)
            pdf.drawString(250, 810, "UZUN ROMAN")
            pdf.drawString(72, 700, f"Sayfa metni {'abcdefghijklmnopq'[number]} burada basliyor ve kutup-")
            pdf.drawString(72, 684, "hanenin raflarinda bitiyor.")
            pdf.drawString(295, 30, str(number))
        pdf.showPage()
    pdf.save()
    conn = sqlite3.connect(database.DB_PATH)
    try:
        conn.execute(
            "INSERT INTO kitaplar (kitap_adi, yazar, kategori, dosya_adi, dosya_hash, dosya_yolu, sayfa_sayisi)"
            " VALUES ('Uzun Roman', 'Yazar', 'Roman', 'uzun.pdf', ?, ?, ?)",
            (BOOK_HASH, path, PAGE_COUNT),
        )
        conn.commit()
    finally:
        conn.close()


async def _open_book(page, url: str) -> None:
    await page.goto(url)
    await page.wait_for_function("() => window.allBooks && allBooks.length > 0")
    await page.evaluate(f"() => openWorkspace(allBooks.find(b => b.hash === '{BOOK_HASH}'))")
    await _wait_ready(page)


async def _wait_ready(page) -> None:
    await page.wait_for_function(
        "() => readingPositionReady && document.getElementById(`pdf-render-canvas-${pdfPageNum}`)",
        timeout=10000,
    )


async def _server_page(page) -> int:
    return await page.evaluate(
        f"async () => (await (await fetch('/api/books/{BOOK_HASH}')).json()).okunulan_sayfa"
    )


@pytest.mark.asyncio
async def test_fast_page_turns_are_all_counted(live_server_url: str) -> None:  # noqa: F811
    _add_long_book()
    async with playwright_async.async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        page = await browser.new_page(viewport={"width": 1440, "height": 900})
        await _open_book(page, live_server_url)
        await page.wait_for_timeout(400)
        for _ in range(9):
            await page.keyboard.press("ArrowRight")
            await page.wait_for_timeout(50)
        await page.wait_for_timeout(900)
        assert await page.evaluate("() => pdfPageNum") == 10
        # Afterwards ordinary scrolling must drive the page number again
        await page.mouse.move(400, 500)
        for _ in range(4):
            await page.mouse.wheel(0, 900)
            await page.wait_for_timeout(60)
        await page.wait_for_function("() => pdfPageNum > 10", timeout=3000)
        await browser.close()


@pytest.mark.asyncio
async def test_position_survives_close_reload_and_history(live_server_url: str) -> None:  # noqa: F811
    _add_long_book()
    async with playwright_async.async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        page = await browser.new_page(viewport={"width": 1440, "height": 900})
        await _open_book(page, live_server_url)

        # Closing right after a jump must not lose the page
        await page.evaluate("() => { jumpToPdfPage(8); closeWorkspace(); }")
        for _ in range(50):
            if await _server_page(page) == 8:
                break
            await page.wait_for_timeout(100)
        assert await _server_page(page) == 8

        # A reload keeps the book open at the same spot inside the page
        await page.evaluate(f"() => openWorkspace(allBooks.find(b => b.hash === '{BOOK_HASH}'))")
        await _wait_ready(page)
        await page.wait_for_timeout(400)
        await page.mouse.move(400, 500)
        await page.mouse.wheel(0, 230)
        await page.wait_for_timeout(100)
        where = "() => [pdfPageNum, Math.round(document.getElementById('pdf-canvas-container').scrollTop)]"
        before = await page.evaluate(where)
        await page.reload()
        await _wait_ready(page)
        after = await page.evaluate(where)
        assert after[0] == before[0]
        assert abs(after[1] - before[1]) <= 3

        # Back closes the book, Forward opens it again
        is_open = "() => document.getElementById('workspace-reader').classList.contains('open')"
        await page.go_back()
        await page.wait_for_function(f"() => !({is_open})()")
        await page.go_forward()
        await _wait_ready(page)
        assert await page.evaluate(is_open)
        assert (await page.evaluate("() => pdfPageNum")) == before[0]

        # Closed with the button, a reload stays in the library
        await page.evaluate("() => closeWorkspace()")
        await page.reload()
        await page.wait_for_function("() => window.allBooks && allBooks.length > 0")
        await page.wait_for_timeout(300)
        assert not await page.evaluate(is_open)
        await browser.close()


@pytest.mark.asyncio
async def test_link_opens_epub_missing_from_loaded_list(live_server_url: str) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        page = await browser.new_page(viewport={"width": 1440, "height": 900})

        async def empty_list(route) -> None:
            await route.fulfill(json={"items": [], "total": 0})

        await page.route(re.compile(r"/api/books\?"), empty_list)
        await page.goto(f"{live_server_url}/?open_book={'2' * 64}&page=1")
        await page.locator(".doc-sheet-body").first.wait_for(state="visible", timeout=8000)
        await browser.close()


@pytest.mark.asyncio
async def test_read_aloud_flows_across_pages_and_stops_on_close(live_server_url: str) -> None:  # noqa: F811
    _add_long_book()
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(1)
        wav.setframerate(8000)
        wav.writeframes(b"\x80" * 4000)

    async with playwright_async.async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        page = await browser.new_page(viewport={"width": 1440, "height": 900})
        spoken: list[str] = []

        async def synthesize(route) -> None:
            text = json.loads(route.request.post_data)["text"]
            spoken.append(text)
            if len(spoken) == 1:  # one hiccup of the voice service must not switch voices
                await route.fulfill(json={"available": False})
                return
            await route.fulfill(
                json={"available": True, "audio_url": f"/api/tts/audio/{'b' * 32}", "spoken_text": text, "words": []}
            )

        await page.route("**/api/tts/synthesize", synthesize)
        await page.route(
            "**/api/tts/audio/*",
            lambda route: route.fulfill(content_type="audio/wav", body=buffer.getvalue()),
        )
        await page.add_init_script(
            "window.__browserVoice = 0; speechSynthesis.speak = () => { window.__browserVoice++; };"
        )
        await _open_book(page, live_server_url)
        await page.evaluate("() => togglePdfTTS()")
        # Page 3 is blank: reading has to carry on with page 4
        await page.wait_for_function("() => _ttsActivePage >= 4 && isSpeaking", timeout=10000)
        assert await page.evaluate("() => window.__browserVoice") == 0

        text = " ".join(spoken)
        assert "kutuphanenin" in text
        assert "ROMAN" not in text
        assert not re.search(r"\d", text)

        await page.evaluate("() => closeWorkspace()")
        assert await page.evaluate("() => _ttsAudioEl.paused && !isSpeaking")
        assert await page.evaluate("() => document.getElementById('tts-mini-player').style.display") == "none"
        await browser.close()
