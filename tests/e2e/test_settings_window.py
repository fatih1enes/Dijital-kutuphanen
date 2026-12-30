"""Every setting must reach the server on its own and still be there after a reload."""

from __future__ import annotations

import json
import threading
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from tests.e2e.test_reader_ux import live_server_url, playwright_async  # noqa: F401


async def _open(page, url: str, tab: str) -> None:
    await page.goto(url)
    await page.wait_for_function("() => window.allBooks?.length > 0 && window.appSettings")
    await page.click("#settings-btn")
    await page.click(f"#tab-btn-{tab}")


@pytest.mark.asyncio
async def test_settings_save_themselves_and_survive_reload(live_server_url: str, tmp_path) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        page = await browser.new_page(viewport={"width": 1440, "height": 900})
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))

        async def saved(key: str, value) -> None:
            await page.wait_for_function(
                "async ([k, v]) => JSON.stringify((await (await fetch('/api/settings')).json())[k]) === JSON.stringify(v)",
                arg=[key, value],
                timeout=8000,
            )

        async def write(field: str, text: str) -> None:
            await page.fill(field, text)
            await page.press(field, "Tab")

        # Kitap ekleme: numbers, a switch, a path that is checked at once
        await _open(page, live_server_url, "analysis")
        await write("#set-watchfolder-path", str(tmp_path / "yok"))
        await page.wait_for_selector("#set-watchfolder-path-hint:has-text('böyle bir klasör yok')")
        await write("#set-watchfolder-path", f'"{tmp_path}"')  # Explorer copies paths in quotes
        await saved("watchfolder_path", str(tmp_path))
        await page.click("#set-watchfolder-enabled")
        await saved("watchfolder_enabled", True)
        await page.evaluate("() => { document.querySelectorAll('#tab-pane-analysis details').forEach(d => { d.open = true; }); }")
        for field, key, value in (
            ("#set-pages", "max_pages", 7),
            ("#set-vision-dim", "vision_max_image_dim", 1200),
            ("#set-vision-quality", "vision_jpeg_quality", 70),
            ("#set-ocr-pages", "ocr_pages", 4),
        ):
            await write(field, str(value))
            await saved(key, value)

        # Yapay zekâ: switching the service swaps the fields under it
        await _open(page, live_server_url, "ai")
        await page.click("label.service:has([value=ollama])")
        await saved("ai_provider", "ollama")
        assert await page.is_visible("#set-ai-base-url")
        assert not await page.is_visible("#set-api-key")
        await page.click("label.service:has([value=gemini])")
        await saved("ai_provider", "gemini")
        assert await page.is_visible("#set-api-key")

        # Görünüm: kept on this device
        await page.click("#tab-btn-system")
        await page.click("[data-theme-choice=dark]")
        await page.click("[data-cover-size=buyuk]")

        await _open(page, live_server_url, "analysis")
        assert await page.input_value("#set-watchfolder-path") == str(tmp_path)
        assert await page.is_checked("#set-watchfolder-enabled")
        assert await page.input_value("#set-pages") == "7"
        assert await page.evaluate("() => document.documentElement.dataset.theme") == "dark"
        assert await page.get_attribute("[data-cover-size=buyuk]", "aria-pressed") == "true"
        await page.click("#set-watchfolder-enabled")
        await saved("watchfolder_enabled", False)

        # Yedek: prepared first, then downloaded without leaving the page
        await page.click("#tab-btn-data")
        async with page.expect_download() as download:
            await page.click("#btn-backup")
        assert (await download.value).suggested_filename.endswith(".zip")

        assert errors == []
        await browser.close()


@pytest.fixture
def local_model_url() -> Iterator[str]:
    """Stand in for Ollama or LM Studio: one installed model that streams a short answer."""

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args) -> None:
            pass

        def _send(self, content_type: str, body: str) -> None:
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.end_headers()
            self.wfile.write(body.encode())

        def do_GET(self) -> None:
            self._send("application/json", json.dumps({"object": "list", "data": [{"id": "deneme", "object": "model"}]}))

        def do_POST(self) -> None:
            self.rfile.read(int(self.headers.get("Content-Length", 0)))
            chunks = [
                {
                    "id": "x",
                    "object": "chat.completion.chunk",
                    "created": 0,
                    "model": "deneme",
                    "choices": [{"index": 0, "delta": {"content": word}, "finish_reason": None}],
                }
                for word in ("Yanıt ", "bu ", "bilgisayardan ", "geldi.")
            ]
            self._send("text/event-stream", "".join(f"data: {json.dumps(c)}\n\n" for c in chunks) + "data: [DONE]\n\n")

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}/v1"
    server.shutdown()
    server.server_close()


@pytest.mark.asyncio
async def test_a_model_on_this_computer_answers_questions(live_server_url: str, local_model_url: str) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        page = await browser.new_page(viewport={"width": 1440, "height": 900})
        await _open(page, live_server_url, "ai")
        await page.click("label.service:has([value=lmstudio])")
        await page.fill("#set-ai-base-url", local_model_url)
        await page.press("#set-ai-base-url", "Tab")
        await page.wait_for_function(
            "async (url) => (await (await fetch('/api/settings')).json()).ai_base_url === url", arg=local_model_url
        )
        await page.fill("#set-ai-model-name", "deneme")
        await page.press("#set-ai-model-name", "Tab")
        await page.wait_for_function("() => window.appSettings.lmstudio_model === 'deneme'")

        await page.reload()
        await page.wait_for_function("() => window.allBooks?.length > 0 && window.appSettings?.ai_provider === 'lmstudio'")
        await page.click("#assistant-toggle")
        await page.wait_for_selector("#chat-input", state="visible")
        await page.keyboard.press("Escape")

        await page.evaluate(f"() => openWorkspaceAtPage('{'1' * 64}', 1)")
        await page.click("#btn-toggle-workspace-chat")
        await page.fill("#workspace-chat-input", "Bu kitap ne anlatıyor?")
        await page.click("#btn-workspace-send")
        await page.wait_for_selector("#workspace-chat-messages:has-text('Yanıt bu bilgisayardan geldi.')")
        await browser.close()
