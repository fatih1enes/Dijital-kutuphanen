"""The shelf must know every book, and a conversation must stay with its book."""

from __future__ import annotations

import asyncio
import re

import pytest

from tests.e2e.test_reader_ux import live_server_url, playwright_async  # noqa: F401

BOOK_COUNT = 620


def _row(i: int) -> dict:
    return {
        "kitap_adi": f"Deneme Kitabi {i:03d}",
        "yazar": "Yazar",
        "kategori": "Nadir" if i == BOOK_COUNT - 1 else "Roman",
        "dosya_adi": f"k{i}.txt",
        "dosya_hash": f"{i + 1:064x}",
    }


async def _serve_books(page) -> None:
    async def books(route) -> None:
        query = dict(re.findall(r"(page|limit)=(\d+)", route.request.url))
        start = (int(query["page"]) - 1) * int(query["limit"])
        items = [_row(i) for i in range(BOOK_COUNT)][start : start + int(query["limit"])]
        await route.fulfill(json={"items": items, "total": BOOK_COUNT})

    await page.route(re.compile(r"/api/books\?"), books)


@pytest.mark.asyncio
async def test_search_and_filters_see_the_whole_library(live_server_url: str) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        page = await browser.new_page(viewport={"width": 1440, "height": 900})
        await _serve_books(page)
        await page.goto(live_server_url)
        await page.wait_for_function(f"() => window.allBooks?.length === {BOOK_COUNT}")
        assert await page.inner_text("#stat-total") == str(BOOK_COUNT)
        assert await page.locator("#category-menu").evaluate("m => m.textContent.includes('Nadir')")

        # Only the first cards are drawn; scrolling brings the rest
        drawn = "() => [...document.querySelectorAll('#grid-view .book-card')].filter(c => c.offsetParent).length"
        assert await page.evaluate(drawn) == 200
        await page.evaluate("() => window.scrollTo(0, document.documentElement.scrollHeight)")
        await page.wait_for_function(f"() => ({drawn})() === 400")

        await page.fill("#search-input", f"Kitabi {BOOK_COUNT - 1}")
        await page.wait_for_function(f"() => ({drawn})() === 1")
        await browser.close()


@pytest.mark.asyncio
async def test_one_search_box_and_the_book_left_open(live_server_url: str) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        page = await browser.new_page(viewport={"width": 1440, "height": 900})
        await _serve_books(page)
        left_open = {**_row(3), "has_cover": False, "page": 40, "total_pages": 100, "eta_minutes": None}
        left_open["quote"] = {"text": "Alintilanan cumle.", "page": 12, "created_at": "2026-01-01 10:00:00"}
        await page.route(
            "**/api/analytics/continue",
            lambda route: route.fulfill(json={"book": left_open, "due_cards": 6}),
        )

        async def deep(route) -> None:
            hit = {"dosya_hash": _row(5)["dosya_hash"], "kitap_adi": "Deneme Kitabi 005", "yazar": "Yazar"}
            hit |= {"sayfa_no": 7, "snippet": '<img src=x> <mark class="deep-hl">gece</mark>'}
            await route.fulfill(json={"results": [hit, hit] if "gece" in route.request.url else []})

        await page.route(re.compile(r"/api/search/deep"), deep)
        await page.goto(live_server_url)
        await page.wait_for_function(f"() => window.allBooks?.length === {BOOK_COUNT}")

        # The band says how much is left without inventing a reading time
        await page.wait_for_selector("#continue-title:text('Deneme Kitabi 003')")
        assert await page.inner_text("#continue-progress") == "40. sayfadasın, 60 sayfa kaldı"
        assert "sayfa 12" in await page.inner_text("#continue-quote-when")
        assert await page.inner_text("#nav-due-count") == "6"

        # No title matches, but a page does: the page is listed once and its text stays text
        await page.fill("#search-input", "gece")
        await page.wait_for_selector(".page-match")
        assert await page.locator(".page-match").count() == 1
        assert await page.locator(".page-match img").count() == 0
        assert not await page.is_visible("#empty-state")

        await page.fill("#search-input", "hicbiryerde")
        await page.wait_for_selector("#empty-state", state="visible")
        await page.click("#btn-empty-clear")
        await page.wait_for_selector("#grid-view .book-card >> nth=5")

        # Sections share one menu; the band belongs to the shelf only
        await page.click("#btn-stats")
        assert not await page.is_visible("#continue-reading")
        await page.click("#btn-library")
        assert await page.is_visible("#continue-reading")
        await browser.close()


@pytest.mark.asyncio
async def test_running_answer_stays_with_its_book(live_server_url: str) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        page = await browser.new_page(viewport={"width": 1440, "height": 900})
        await page.goto(live_server_url)
        await page.wait_for_function("() => window.allBooks?.length > 0")
        # An answer that is written only when the test says so
        await page.evaluate("""() => {
          window.streams = [];
          streamChatSSE = (payload, cb) => new Promise(done => {
            cb.onSession({});
            streams.push({ token: t => cb.onToken(t), done });
          });
        }""")
        ask = """text => {
          document.getElementById('workspace-chat-input').value = text;
          return sendWorkspaceMessage() && null;
        }"""
        other = "{ hash: '9'.repeat(64), title: 'Diger Kitap', file: 'yok.pdf' }"
        shown = "() => document.getElementById('workspace-chat-messages').textContent"

        await page.evaluate("() => { openWorkspace(allBooks[0]); }")
        await page.evaluate(ask, "Birinci soru")
        await page.evaluate("() => streams[0].token('ilk parca ')")
        # Settings that arrive late must not draw the empty chat over a started one
        await page.evaluate("() => refreshSettings()")
        assert "Birinci soru" in await page.evaluate(shown)

        # The other book starts empty and can be asked at once
        await page.evaluate(f"() => {{ openWorkspace({other}); }}")
        assert "Birinci soru" not in await page.evaluate(shown)
        assert "okundu" not in await page.text_content("#banner-title")
        await page.evaluate(ask, "Ikinci soru")
        assert await page.evaluate("() => streams.length") == 2

        # The first answer went on meanwhile and is there when its book opens again
        await page.evaluate("() => { streams[0].token('son parca'); streams[0].done(); }")
        await page.wait_for_timeout(100)
        await page.evaluate("() => { openWorkspace(allBooks[0]); }")
        text = await page.evaluate(shown)
        assert "Birinci soru" in text and "ilk parca son parca" in text
        assert "Ikinci soru" not in text
        assert not await page.evaluate("() => isWorkspaceChatLoading")
        await browser.close()


@pytest.mark.asyncio
async def test_bulk_upload_shows_few_cards_and_counts_every_file(live_server_url: str) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        page = await browser.new_page(viewport={"width": 1440, "height": 900})
        running = peak = 0

        async def upload(route) -> None:
            nonlocal running, peak
            running += 1
            peak = max(peak, running)
            await asyncio.sleep(0.02)
            running -= 1
            name = re.search(rb'filename="([^"]+)"', route.request.post_data_buffer).group(1).decode()
            if name.startswith("bozuk"):
                await route.fulfill(status=400, json={"detail": "Geçersiz dosya formatı."})
            elif name.startswith("eski"):
                await route.fulfill(json={"status": "exists", "file_hash": "a" * 64})
            else:
                await route.fulfill(json={"status": "processing", "task_id": f"task-{name}"})

        await page.route("**/api/upload", upload)
        await page.route("**/api/tasks", lambda route: route.abort())
        await page.goto(live_server_url)
        await page.wait_for_function("() => window.allBooks?.length > 0")
        await page.fill("#search-input", "aranan")

        names = [f"yeni{i}.txt" for i in range(40)] + ["bozuk1.txt", "bozuk2.txt", "eski.txt"]
        await page.set_input_files(
            "#file-input",
            [{"name": n, "mimeType": "text/plain", "buffer": n.encode()} for n in names],
        )
        await page.wait_for_function("() => uploadBatch.pending.size === 40 && !sendingUploads")
        assert peak <= 3
        cards = "() => document.querySelectorAll('#grid-view [data-temp-id]:not([data-exiting])').length"
        assert await page.evaluate(cards) <= 6
        await page.wait_for_timeout(100)
        assert await page.inner_text("#upload-batch-count") == "3 / 43"

        await page.evaluate("""() => {
          for (let i = 0; i < 40; i++) {
            const id = `task-yeni${i}.txt`;
            const task = { status: 'success', percentage: 100, filename: `yeni${i}.txt`, log_message: 'Eklendi' };
            handleWsTaskMessage({ task_id: id, task });
          }
        }""")
        await page.wait_for_timeout(100)
        assert await page.inner_text("#upload-batch-count") == "43 / 43"
        assert "40 kitap eklendi · 1 kitap zaten vardı · 2 dosya eklenemedi" in await page.inner_text("#upload-batch-note")
        assert await page.locator("#upload-batch-failed-list li").count() == 2
        assert await page.input_value("#search-input") == "aranan"

        await page.click("#upload-batch-close")
        assert not await page.is_visible("#upload-batch")
        await page.wait_for_function(f"() => ({cards})() === 0")
        await browser.close()


@pytest.mark.asyncio
async def test_reader_toolbar_is_never_cut_off(live_server_url: str) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        page = await browser.new_page(viewport={"width": 1440, "height": 900})
        await page.goto(live_server_url)
        await page.wait_for_function("() => window.allBooks?.length > 0")
        await page.evaluate("() => { openWorkspace(allBooks[0]); }")
        await page.evaluate("() => { document.getElementById('pdf-ocr-status-pill').style.display = ''; }")
        await page.evaluate("""() => {
          document.getElementById('pdf-ocr-status-text').textContent = 'Taranmış kitap: aranabilir yap';
        }""")
        cut = """() => {
          const buttons = '.reader-bar button, .reader-tools button, #pdf-ocr-status-pill';
          return [...document.querySelectorAll(buttons)].filter(b => {
            const r = b.getBoundingClientRect();
            const middle = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return r.width && !b.disabled && (r.left < 0 || r.right > innerWidth || r.bottom > innerHeight
              || b.scrollWidth > b.clientWidth + 1 || !b.contains(middle));
          }).map(b => b.id || b.title);
        }"""
        for width in (1920, 1440, 1280, 1024, 900, 414, 390, 360, 320):
            await page.set_viewport_size({"width": width, "height": 900})
            await page.wait_for_timeout(250)
            assert await page.evaluate(cut) == [], width
        await browser.close()
