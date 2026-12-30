"""Dragging the mouse over a PDF selects the text between the two points, and nothing else."""

from __future__ import annotations

import io

import pytest

from tests.e2e.test_everyday_use import EPUB, PDF, _open, _read
from tests.e2e.test_reader_ux import live_server_url, playwright_async  # noqa: F401

LEFT = [f"sol{i} birinci ikinci" for i in range(1, 21)]
RIGHT = [f"sag{i} birinci ikinci" for i in range(1, 21)]


def _two_columns() -> bytes:
    """Two columns with a wide gap after every fifth line; the footer is written first.

    The footer reaches into the space between the columns, right under the last lines.
    """
    from reportlab.pdfgen import canvas

    out = io.BytesIO()
    c = canvas.Canvas(out, pagesize=(600, 800))
    for number in (1, 2):
        c.setFont("Helvetica", 12)
        c.drawString(300, 70, f"altbilgi{number}")
        for x, lines in ((60, LEFT), (330, RIGHT)):
            y = 680
            for i, line in enumerate(lines):
                # Every word is a separate piece, as in most PDFs
                at = x
                for word in line.split():
                    c.drawString(at, y, word)
                    at += c.stringWidth(word, "Helvetica", 12) + 9
                y -= 52 if i % 5 == 4 else 26
        c.showPage()
    c.save()
    return out.getvalue()


def _turned_pages() -> bytes:
    """Pages stored lying on their side or upside down, with text that reads normally on screen."""
    from reportlab.pdfgen import canvas

    out = io.BytesIO()
    c = canvas.Canvas(out)
    for turn, move in ((90, (600, 0)), (180, (800, 600)), (270, (0, 800))):
        c.setPageSize((800, 600))  # as seen on screen
        c.setPageRotation(turn)
        c.translate(*move)
        c.rotate(turn)
        c.setFont("Helvetica", 14)
        c.drawString(80, 400, f"ust{turn} satir")
        c.drawString(80, 370, f"alt{turn} satir")
        c.showPage()
    c.save()
    return out.getvalue()


async def _open_columns(p, url: str, height: int = 900):
    browser, page = await _open(p, url)
    await page.set_viewport_size({"width": 1440, "height": height})
    body = _two_columns()
    await page.route(
        f"**/api/download/{PDF}*",
        lambda route: route.fulfill(body=body, content_type="application/pdf"),
    )
    await _read(page)
    await page.wait_for_selector("#textLayer-1 .endOfContent", state="attached")
    await page.wait_for_selector("#textLayer-2 .endOfContent", state="attached")
    return browser, page


async def _word(page, text: str, number: int = 1) -> dict:
    """Bounding box of a word on a page."""
    return await page.evaluate(
        """([text, n]) => {
          const span = [...document.querySelectorAll(`#textLayer-${n} span`)].find(s => s.textContent.trim() === text);
          const r = span.getBoundingClientRect();
          return { left: r.left, right: r.right, y: r.top + r.height / 2, height: r.height };
        }""",
        [text, number],
    )


async def _selected(page) -> str:
    await page.wait_for_timeout(60)
    return " ".join((await page.evaluate("() => getSelection().toString()")).split())


@pytest.mark.asyncio
async def test_dragging_down_never_runs_ahead_of_the_pointer(live_server_url: str) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        # Tall enough for the whole page, so nothing scrolls under the pointer
        browser, page = await _open_columns(p, live_server_url, height=1500)
        start = await _word(page, "sol2")
        end = await _word(page, "sol12")
        x = start["left"] + 1

        await page.mouse.move(x, start["y"])
        await page.mouse.down()
        y = start["y"]
        while y < end["y"]:
            y += 6
            await page.mouse.move(x + 2, y)
            chosen = (await _selected(page)).split()
            assert not [w for w in chosen if w.startswith(("sag", "altbilgi"))], (y, chosen[-3:])
            reached = max([int(w[3:]) for w in chosen if w.startswith("sol")], default=2)
            here = await _word(page, f"sol{reached}")
            assert here["y"] - y < 40, (y, reached)

        # Right next to the other column, but not on it yet: still only this column
        for name in ("sag12", "sag18"):
            other = await _word(page, name)
            await page.mouse.move(other["left"] - 3, other["y"], steps=6)
            assert not [w for w in (await _selected(page)).split() if w.startswith("sag")], name

        # Let go in the empty space beside the line: the line is selected to its end, no further
        await page.mouse.move(start["right"] + 170, end["y"], steps=4)
        await page.mouse.up()
        assert await _selected(page) == " ".join(LEFT[1:12])
        await page.wait_for_selector("#pdf-floating-bar.active")
        assert await page.locator("#pdf-page-wrapper-1 .pdf-selection-layer i").count() == 11

        # Clicking anywhere lets the selection go
        await page.mouse.click(x, y)
        assert await _selected(page) == ""
        assert page.errors == []
        await browser.close()


@pytest.mark.asyncio
async def test_words_lines_and_margins(live_server_url: str) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser, page = await _open_columns(p, live_server_url)
        word = await _word(page, "sol3")
        middle = (word["left"] + word["right"]) / 2

        await page.mouse.dblclick(middle, word["y"])
        assert await _selected(page) == "sol3"
        await page.mouse.click(middle, word["y"], click_count=3)
        assert await _selected(page) == LEFT[2]

        # From the left margin, upwards, and with Shift
        await page.wait_for_timeout(600)
        await page.mouse.move(word["left"] - 30, word["y"])
        await page.mouse.down()
        await page.mouse.move(word["left"] - 30, (await _word(page, "sol1"))["y"], steps=8)
        await page.mouse.up()
        assert await _selected(page) == " ".join(LEFT[:2])
        await page.keyboard.down("Shift")
        await page.mouse.click(word["left"] - 30, (await _word(page, "sol5"))["y"])
        await page.keyboard.up("Shift")
        assert await _selected(page) == " ".join(LEFT[2:4])

        # The footer is written before the text in this file; it still comes last
        order = await page.evaluate(
            "() => getPageLines(document.getElementById('textLayer-1')).map(l => l.spans[0].node.data.trim())"
        )
        assert order == [t.split()[0] for t in LEFT + RIGHT] + ["altbilgi1"]
        assert page.errors == []
        await browser.close()


@pytest.mark.asyncio
async def test_selection_goes_on_to_the_next_page(live_server_url: str) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser, page = await _open_columns(p, live_server_url)
        await page.evaluate(
            "() => { const c = document.getElementById('pdf-canvas-container');"
            " c.scrollTop = document.getElementById('pdf-page-wrapper-2').offsetTop - 420; }"
        )
        await page.wait_for_timeout(900)
        start = await _word(page, "sag19")
        await page.mouse.move(start["left"] + 1, start["y"])
        await page.mouse.down()

        # At the lower edge the page moves on by itself
        view = await page.locator("#pdf-canvas-container").bounding_box()
        before = await page.evaluate(
            "() => document.getElementById('pdf-canvas-container').scrollTop"
        )
        await page.mouse.move(start["left"], view["y"] + view["height"] - 4, steps=6)
        await page.wait_for_timeout(500)
        after = await page.evaluate(
            "() => document.getElementById('pdf-canvas-container').scrollTop"
        )
        assert after - before > 100

        end = await _word(page, "sol4", 2)
        await page.mouse.move(end["left"] - 20, end["y"], steps=6)
        await page.mouse.up()
        assert await _selected(page) == " ".join([*RIGHT[18:], "altbilgi1", *LEFT[:3]])

        # Each page gets its own share of the line
        await page.wait_for_selector("#pdf-floating-bar.active")
        await page.click("#pdf-floating-bar .hl-color-btn >> nth=1")
        drawn = await page.evaluate(
            "() => [1, 2].map(n => pdfHighlights[n].map(h => h.text.split(/\\s+/).join(' ')))"
        )
        assert drawn == [[" ".join([*RIGHT[18:], "altbilgi1"])], [" ".join(LEFT[:3])]]
        assert page.errors == []
        await browser.close()


@pytest.mark.asyncio
async def test_a_line_drawn_in_an_epub_opens_its_bar(live_server_url: str) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser, page = await _open(p, live_server_url)
        await _read(page, EPUB)
        box = await page.locator(".doc-reader-sheet p").first.bounding_box()
        await page.mouse.move(box["x"] + 60, box["y"] + 14)
        await page.mouse.down()
        await page.mouse.move(box["x"] + 260, box["y"] + 14, steps=6)
        await page.mouse.up()
        await page.wait_for_selector("#pdf-floating-bar.active:not(.is-drawn)")
        await page.click("#pdf-floating-bar .hl-color-btn >> nth=0")
        await page.wait_for_selector("#pdf-floating-bar.active", state="hidden")
        await page.mouse.click(box["x"] + 150, box["y"] + 14)
        await page.wait_for_selector("#pdf-floating-bar.active.is-drawn")
        assert page.errors == []
        await browser.close()


@pytest.mark.asyncio
async def test_text_on_a_turned_page_is_where_it_is_seen(live_server_url: str) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser, page = await _open(p, live_server_url)
        body = _turned_pages()
        await page.route(
            f"**/api/download/{PDF}*",
            lambda route: route.fulfill(body=body, content_type="application/pdf"),
        )
        await _read(page)
        for number, turn in enumerate((90, 180, 270), 1):
            await page.evaluate(f"() => {{ window._scrolledTo = null; scrollToPage({number}); }}")
            await page.wait_for_selector(f"#textLayer-{number} .endOfContent", state="attached")
            await page.wait_for_function(
                """() => {
                  const at = document.getElementById('pdf-canvas-container').scrollTop;
                  const still = at === window._scrolledTo;
                  window._scrolledTo = at;
                  return still;
                }""",
                polling=200,
            )
            # The dark pixels of the first line lie inside the box of its invisible text
            ink = await page.evaluate(
                """(n) => {
                  const canvas = document.getElementById(`pdf-render-canvas-${n}`);
                  const { data, width } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
                  const box = canvas.getBoundingClientRect(), scale = width / box.width;
                  let left = Infinity, top = Infinity;
                  for (let i = 0; i < data.length; i += 4) {
                    if (data[i + 3] > 100 && data[i] < 120) {
                      const x = (i / 4) % width, y = Math.floor(i / 4 / width);
                      left = Math.min(left, x);
                      top = Math.min(top, y);
                    }
                  }
                  return { x: box.left + left / scale, y: box.top + top / scale };
                }""",
                number,
            )
            first = await _word(page, f"ust{turn} satir", number)
            assert abs(first["left"] - ink["x"]) < 4, turn
            assert first["y"] - first["height"] / 2 - 1 < ink["y"] < first["y"], turn

            second = await _word(page, f"alt{turn} satir", number)
            await page.mouse.move(first["left"] + 1, first["y"])
            await page.mouse.down()
            await page.mouse.move(second["right"] + 20, second["y"], steps=5)
            await page.mouse.up()
            assert await _selected(page) == f"ust{turn} satir alt{turn} satir"
            await page.mouse.click(second["right"] + 60, second["y"] + 80)
        assert page.errors == []
        await browser.close()
