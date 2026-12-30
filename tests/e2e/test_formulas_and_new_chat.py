"""Formulas in the answers are drawn, prices are not; a new conversation can be taken back."""

from __future__ import annotations

import json

import pytest

from tests.e2e.test_everyday_use import _open, _read
from tests.e2e.test_reader_ux import _answer_settings, live_server_url, playwright_async  # noqa: F401

ANSWER = r"""Karmaşık sayı ($s = \sigma + j\omega$) ve $K$'nın sınırı [Sayfa 4]:

$$G(s) = \frac{K}{s_1^2 + 2s_2 + 3}$$

- \(\varepsilon\) yöntemi
- \[P(s) = 2s^4 + 12s^2\]

Kitap $5, eki $10 tutar. `$x$` kod kalır. Bozuk: $\frac{1$."""


async def _open_chat(p, url: str):
    browser, page = await _open(p, url)
    page.set_default_timeout(10_000)
    await _answer_settings(page, has_key=True)
    await page.reload()
    await page.wait_for_function("() => window.allBooks?.length === 2 && window.appSettings")
    await _read(page)
    await page.locator("#btn-toggle-workspace-chat").click()
    return browser, page


async def _ask(page, question: str, answer: str) -> None:
    frames = [("session", {"book_loaded": True})]
    # Pieces cut the formulas in the middle, as they do in a real answer
    frames += [("token", {"text": answer[i : i + 25]}) for i in range(0, len(answer), 25)]
    frames += [("done", {"aborted": False})]
    body = "".join(f"event: {name}\ndata: {json.dumps(data)}\n\n" for name, data in frames)
    await page.unroute("**/api/chat/stream")
    await page.route(
        "**/api/chat/stream",
        lambda route: route.fulfill(
            status=200, headers={"Content-Type": "text/event-stream"}, body=body
        ),
    )
    answers = page.locator("#workspace-chat-messages .chat-ai")
    before = await answers.count()
    await page.locator("#workspace-chat-input").fill(question)
    await page.locator("#btn-workspace-send").click()
    await page.wait_for_function(
        """(n) => document.querySelectorAll('#workspace-chat-messages .chat-ai').length > n
          && !document.querySelector('.chat-typing-indicator') && !isWorkspaceChatLoading""",
        arg=before,
    )


@pytest.mark.asyncio
async def test_formulas_are_drawn_and_prices_are_not(live_server_url) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser, page = await _open_chat(p, live_server_url)
        await _ask(page, "Kutuplar nedir?", ANSWER)

        answer = page.locator("#workspace-chat-messages .chat-ai .chat-msg-text")
        await page.wait_for_function(
            "() => document.querySelectorAll('.chat-ai .katex').length === 5"
        )
        assert await answer.locator(".katex-display").count() == 2
        assert await answer.locator(".chat-page-cite[data-jump-page='4']").count() == 1
        assert await answer.locator("code").inner_text() == "$x$"
        text = await answer.inner_text()
        assert "Kitap $5, eki $10 tutar." in text
        assert r"Bozuk: $\frac{1$." in text
        # What a screen reader is given survives the clean-up of the answer's HTML
        assert await answer.locator("math annotation").count() == 5

        fits = await answer.evaluate(
            "el => el.scrollWidth <= el.clientWidth && el.querySelector('.katex .mfrac').offsetHeight > 20"
        )
        assert fits

        # Copying gives the formulas once, as LaTeX
        await page.evaluate("() => { window.copyText = async (t) => { window._copied = t; }; }")
        await page.locator("#btn-copy-chat").click()
        copied = await page.evaluate("() => window._copied")
        assert r"($s = \sigma + j\omega$) ve $K$'nın" in copied
        assert r"$$G(s) = \frac{K}{s_1^2 + 2s_2 + 3}$$" in copied
        assert "σ" not in copied
        assert not page.errors
        await browser.close()


@pytest.mark.asyncio
async def test_a_formula_cannot_carry_code(live_server_url) -> None:  # noqa: F811
    attack = (
        "$<img src=x onerror=window._ran=1>$ $\\href{javascript:window._ran=1}{x}$ $a$ "
        '<a title="$x$ onmouseover=window._ran=1">b</a> $\\frac{<img src=x onerror=window._ran=1>$'
    )
    async with playwright_async.async_playwright() as p:
        browser, page = await _open_chat(p, live_server_url)
        for _first_loading_then_loaded in range(2):
            await _ask(page, "Dene", attack)
            await page.wait_for_function("() => document.querySelector('.chat-ai .katex')")
        answers = page.locator("#workspace-chat-messages")
        assert (
            await answers.locator("img, [onerror], [onmouseover], a[href^='javascript']").count()
            == 0
        )
        assert await page.evaluate("() => window._ran") is None
        await browser.close()


@pytest.mark.asyncio
async def test_a_new_conversation_can_be_taken_back(live_server_url) -> None:  # noqa: F811
    async with playwright_async.async_playwright() as p:
        browser, page = await _open_chat(p, live_server_url)
        new_chat = page.locator("#btn-new-chat")
        questions = page.locator("#workspace-chat-messages .chat-user")
        assert not await new_chat.is_visible()

        await _ask(page, "Birinci soru", "Birinci yanıt")
        await new_chat.click()
        await page.locator("#workspace-chat-messages .ask-intro").wait_for()
        assert await questions.count() == 0
        assert not await new_chat.is_visible()
        assert await page.locator("#workspace-prompt-chips").is_visible()

        await _ask(page, "İkinci soru", "İkinci yanıt")
        await page.locator(".toast-action", has_text="Geri al").click()
        await page.wait_for_function(
            "() => document.querySelector('#workspace-chat-messages .chat-user')?.innerText === 'Birinci soru'"
        )
        assert await questions.count() == 1
        await browser.close()
