"""The libraries under static/vendor do their part inside the app."""

from __future__ import annotations

import io
import zipfile

import pytest

from tests.e2e.test_everyday_use import PDF, _open, _read
from tests.e2e.test_reader_ux import live_server_url, playwright_async  # noqa: F401


def _scan() -> bytes:
    """A cream page with a dark band, stored as JPEG 2000 like many library scans."""
    from PIL import Image, ImageDraw

    page = Image.new("RGBA", (600, 800), (244, 236, 216, 255))
    ImageDraw.Draw(page).rectangle((60, 100, 540, 140), fill=(40, 30, 20, 255))
    out = io.BytesIO()
    page.save(out, "PDF")
    assert b"JPXDecode" in out.getvalue()
    return out.getvalue()


@pytest.mark.asyncio
async def test_a_jpeg_2000_scan_is_drawn(live_server_url: str) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser, page = await _open(p, live_server_url)
        body = _scan()
        await page.route(
            f"**/api/download/{PDF}*",
            lambda route: route.fulfill(body=body, content_type="application/pdf"),
        )
        await _read(page)
        await page.wait_for_function("() => pdfRenderedPages[1] === 'done'")
        paper, band = await page.evaluate(
            """() => {
              const canvas = document.getElementById('pdf-render-canvas-1'), ctx = canvas.getContext('2d');
              const at = y => [...ctx.getImageData(canvas.width / 2, canvas.height * y, 1, 1).data];
              return [at(0.5), at(0.15)];
            }"""
        )
        assert min(paper[:3]) > 200, paper
        assert max(band[:3]) < 70, band
        assert page.errors == []
        await browser.close()


@pytest.mark.asyncio
async def test_the_excel_list_holds_the_books(live_server_url: str) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser, page = await _open(p, live_server_url)
        titles = await page.evaluate("() => allBooks.map(b => b.title)")
        async with page.expect_download() as download:
            await page.evaluate("() => exportToExcel()")
        path = await (await download.value).path()
        with zipfile.ZipFile(path) as book:
            text = "".join(book.read(n).decode() for n in book.namelist() if n.endswith(".xml"))
        assert all(title in text for title in ["Kitap Adı", *titles])
        assert page.errors == []
        await browser.close()
