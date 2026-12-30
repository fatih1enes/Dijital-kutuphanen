"""Nothing the reader typed, chose or left open may get lost along the way."""

from __future__ import annotations

import pytest

from tests.e2e.test_reader_ux import live_server_url, playwright_async  # noqa: F401

PDF = "1" * 64
EPUB = "2" * 64


async def _open(p, url: str, **view):
    browser = await p.chromium.launch(headless=True)
    context = await browser.new_context(
        viewport={"width": 1440, "height": 900}, service_workers="block", **view
    )
    page = await context.new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    await page.goto(url)
    await page.wait_for_function("() => window.allBooks?.length === 2 && window.appSettings")
    return browser, page


async def _read(page, book: str = PDF, number: int = 1) -> None:
    await page.evaluate(f"() => openWorkspaceAtPage('{book}', {number})")
    await page.wait_for_function(
        "() => pdfPageCount > 0 && !document.querySelector('.reader-wait')"
    )


async def _toast_action(page) -> None:
    await page.click(".toast-action")


@pytest.mark.asyncio
async def test_back_closes_windows_and_typed_text_is_asked_about(live_server_url: str) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser, page = await _open(p, live_server_url)
        await page.click(f".book-card[data-hash='{PDF}'] .card-cover")
        await page.wait_for_selector("#modal.open")
        await page.go_back()
        await page.wait_for_selector("#modal.open", state="hidden")
        assert page.url.rstrip("/") == live_server_url

        await page.click(f".book-card[data-hash='{PDF}'] .card-cover")
        await page.click("#detail-edit-btn")
        await page.fill(f"#edit-title-{PDF}", "Yeni Ad")
        await page.keyboard.press("Escape")
        await page.wait_for_selector("#app-confirm-modal.open")
        await page.keyboard.press("Escape")
        await page.wait_for_selector("#app-confirm-modal.open", state="hidden")
        assert await page.input_value(f"#edit-title-{PDF}") == "Yeni Ad"

        # The topic can be typed by hand; Ctrl+Enter saves from the summary box
        await page.fill(f"#edit-topic-{PDF}", "Mantık")
        await page.focus(f"#edit-summary-{PDF}")
        await page.keyboard.press("Control+Enter")
        await page.wait_for_function(
            f"() => allBooks.some(b => b.hash === '{PDF}' && b.title === 'Yeni Ad' && b.category === 'Mantık')"
        )
        assert page.errors == []
        await browser.close()


@pytest.mark.asyncio
async def test_a_drawn_line_can_be_changed_deleted_and_brought_back(live_server_url: str) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser, page = await _open(p, live_server_url)
        await _read(page)
        await page.wait_for_selector("#pdf-page-wrapper-1 .textLayer span")
        box = await page.locator("#pdf-page-wrapper-1 .textLayer span").nth(1).bounding_box()
        y = round(box["y"] + box["height"] / 2)
        await page.mouse.move(round(box["x"]) + 3, y)
        await page.mouse.down()
        await page.mouse.move(round(box["x"] + box["width"]) - 4, y, steps=6)
        await page.mouse.up()
        await page.wait_for_selector("#pdf-floating-bar.active")
        assert not await page.is_visible(".hl-delete-btn")
        await page.click("#pdf-floating-bar .yellow")
        drawn = "Object.values(pdfHighlights).flat().map(h => h.colorClass).join()"
        await page.wait_for_function(f"() => {drawn} === 'yellow'")
        await page.wait_for_selector("#pdf-floating-bar.active", state="detached")

        x = round(box["x"]) + 40
        await page.mouse.click(x, y)
        await page.click("#hl-note-btn")
        await page.fill("#pdf-note-textarea", "Bir not")
        await page.keyboard.press("Control+Enter")
        await page.wait_for_function("() => Object.values(pdfNotes).join() === 'Bir not'")
        await page.wait_for_function("() => document.activeElement?.id === 'pdf-canvas-container'")
        await page.wait_for_selector("#pdf-note-modal", state="hidden")
        await page.mouse.click(x, y)
        await page.click("#pdf-floating-bar.is-drawn .green")
        await page.wait_for_function(f"() => {drawn} === 'green'")
        await page.mouse.click(x, y)
        await page.click("#pdf-floating-bar.is-drawn .hl-delete-btn")
        await page.wait_for_function(f"() => {drawn} === ''")
        await _toast_action(page)
        await page.wait_for_function(f"() => {drawn} === 'green'")

        # Escape ends reading aloud first; the book stays open
        await page.evaluate("() => { isSpeaking = true; }")
        await page.keyboard.press("Escape")
        assert await page.evaluate("() => !isSpeaking")
        assert await page.is_visible("#workspace-reader.open")
        assert page.errors == []
        await browser.close()


@pytest.mark.asyncio
async def test_zoom_is_remembered_and_a_found_word_is_marked(live_server_url: str) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser, page = await _open(p, live_server_url)
        await _read(page)
        before = await page.evaluate("() => pdfScale")
        await page.keyboard.press("Control+Equal")
        await page.wait_for_function(f"() => pdfScale > {before}")
        chosen = await page.evaluate("() => pdfScale")
        await page.evaluate("() => closeWorkspace()")
        await page.wait_for_selector("#workspace-reader.open", state="hidden")
        await page.evaluate(f"() => openWorkspaceAtPage('{PDF}', 2, {{ find: ['cogito'] }})")
        await page.wait_for_selector(".pdf-search-highlight.active")
        assert await page.evaluate("() => pdfScale") == chosen
        assert await page.evaluate("() => pdfPageNum") == 2
        await browser.close()


@pytest.mark.asyncio
async def test_order_sorting_and_empty_search(live_server_url: str) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser, page = await _open(p, live_server_url)
        order = "[...document.querySelectorAll('#grid-view .book-card[data-hash]')].map(c => c.dataset.hash[0]).join('')"
        first = await page.evaluate(f"() => {order}")
        await page.wait_for_selector(".book-card[draggable=true]")
        cards = page.locator("#grid-view .book-card[data-hash]")
        await cards.nth(1).drag_to(cards.nth(0))
        await page.wait_for_function(f"() => currentSort() === 'custom' && {order} !== '{first}'")
        await _toast_action(page)
        await page.wait_for_function(f"() => currentSort() === 'recent' && {order} === '{first}'")

        await page.click("#sort-trigger")
        # The list the server sends after the first change can still arrive once; the next one corrects it
        await page.wait_for_selector("[data-sort=title_desc]")
        await page.wait_for_selector("[data-sort=custom]", state="hidden")
        await page.click("[data-sort=title_desc]")
        await page.wait_for_selector(".book-card[draggable=false]")
        await page.reload()
        await page.wait_for_function(
            "() => window.allBooks?.length === 2 && currentSort() === 'title_desc'"
        )

        # Searching inside a topic: the first way out keeps the words, the second clears them
        await page.click(".lib-topic[data-topic=Felsefe]")
        await page.fill("#search-input", "bulunmazsoz")
        await page.wait_for_selector("#empty-state-title:has-text('“bulunmazsoz” bulunamadı')")
        await page.click("#btn-empty-clear")
        assert await page.input_value("#search-input") == "bulunmazsoz"
        assert not await page.is_visible(".lib-topics-wrap")
        await page.click("#btn-empty-clear")
        assert await page.input_value("#search-input") == ""
        await page.wait_for_selector("#grid-view .book-card >> nth=1")
        assert page.errors == []
        await browser.close()


@pytest.mark.asyncio
async def test_lost_connection_and_bad_files_are_said_plainly(
    live_server_url: str,  # noqa: F811
    tmp_path,
) -> None:
    async with playwright_async.async_playwright() as p:
        browser, page = await _open(p, live_server_url)
        bad = tmp_path / "bozuk.pdf"
        bad.write_bytes(b"bozuk")
        other = tmp_path / "odev.docx"
        other.write_bytes(b"PK")
        await page.set_input_files("#file-input", str(bad))
        await page.wait_for_selector(".is-upload-error:has-text('Bu dosya açılamıyor')")
        await page.click(".is-upload-error button:has-text('Kaldır')")
        await page.wait_for_selector(".is-upload-error", state="detached")
        await page.set_input_files("#file-input", str(other))
        await page.wait_for_selector(".toast-item:has-text('odev.docx')")

        # Nothing answers any more: one notice, and the statistics say so instead of showing empty headings
        await page.route("**/api/**", lambda route: route.abort())
        await page.route("**/health", lambda route: route.abort())
        await page.evaluate("() => noteServerLost()")
        await page.evaluate("() => noteServerLost()")
        lost = page.locator(".toast-item:has-text('Uygulamaya ulaşılamıyor')")
        assert await lost.count() == 1
        await page.click("#btn-stats")
        await page.wait_for_selector(".stats-lost", state="visible")
        assert not await page.is_visible("#stats-heat-title")
        await browser.close()


# How much of the sentence lies under its marks, and how much of the marks lies outside it
COVER = """([sentence, mark]) => {
  const sheet = [...document.querySelectorAll('.doc-reader-sheet')].find(s => s.textContent.includes(sentence));
  const wrapper = sheet.closest('.pdf-page-wrapper');
  const range = findQuoteInPage(sheet, sentence, 0);
  const lines = [...range.getClientRects()].filter(r => r.width > 3);
  const marks = [...wrapper.querySelectorAll(mark)].map(m => m.getBoundingClientRect());
  const area = r => r.width * r.height;
  const shared = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
    * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const both = lines.reduce((t, l) => t + marks.reduce((s, m) => s + shared(l, m), 0), 0);
  return [both / lines.reduce((t, l) => t + area(l), 0), both / marks.reduce((t, m) => t + area(m), 0)];
}"""


@pytest.mark.asyncio
async def test_epub_marks_stay_on_their_sentence(live_server_url: str) -> None:  # noqa: F811
    sentence = "Çağdaş düşünce tarihinde bellek ve zaman algısı"
    async with playwright_async.async_playwright() as p:
        browser, page = await _open(p, live_server_url)
        await _read(page, EPUB)

        async def on_the_sentence(mark: str, text: str) -> None:
            await page.wait_for_timeout(400)
            covered, inside = await page.evaluate(COVER, [text, mark])
            assert covered > 0.85 and inside > 0.6, (mark, covered, inside)

        # A mark saved on another screen: its stored place is wrong here, its sentence is right
        await page.evaluate(
            """sentence => {
              const sheet = [...document.querySelectorAll('.doc-reader-sheet')].find(s => s.textContent.includes(sentence));
              const n = Number(sheet.closest('.pdf-page-wrapper').id.replace('pdf-page-wrapper-', ''));
              pdfHighlights[n] = [{ id: 'cizgi', text: sentence, colorClass: 'yellow', colorHex: '#f3dc92',
                coords: [{ left: 0.1, top: 0.9, width: 0.3, height: 0.02 }] }];
              drawPageHighlightsAndNotes(n);
            }""",
            sentence,
        )
        await on_the_sentence(".rendered-highlight", sentence)
        await page.evaluate("() => { pdfZoomIn(); pdfZoomIn(); pdfZoomIn(); }")
        await on_the_sentence(".rendered-highlight", sentence)

        # Two pages side by side fit the window, and the marks follow
        await page.evaluate("() => togglePdfSpreadMode()")
        await on_the_sentence(".rendered-highlight", sentence)
        assert await page.evaluate(
            "() => { const c = document.getElementById('pdf-canvas-container'); return c.scrollWidth <= c.clientWidth; }"
        )

        hidden = await page.evaluate("() => normalizeSearchString('heye\\u00ADcanla').folded")
        assert hidden == "heyecanla"
        await page.evaluate("() => { togglePdfSearch(); onPdfSearchInput('zaman algısı'); }")
        await page.wait_for_selector(".pdf-search-highlight")
        await on_the_sentence(".pdf-search-highlight", "zaman algısı")
        await page.set_viewport_size({"width": 900, "height": 900})
        await on_the_sentence(".pdf-search-highlight", "zaman algısı")
        assert page.errors == []
        await browser.close()
