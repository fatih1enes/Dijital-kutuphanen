"""Unit and integration tests for Multi-Book FTS5 Retrieval & True SSE Chat Streaming."""

from __future__ import annotations

from collections.abc import AsyncIterator
from unittest.mock import patch

import httpx2
import pytest

from app.main import app as fastapi_app
from app.services.chunking_service import index_document_chunks
from app.services.hybrid_search import hybrid_search_engine


@pytest.mark.asyncio
async def test_fts5_multi_book_passage_retrieval(temp_db) -> None:
    """Ensure HybridSearchEngine retrieves matching passages accurately across distinct books via FTS5."""
    h1 = "a" * 64
    h2 = "b" * 64
    await temp_db.add_book(
        {"dosya_hash": h1, "dosya_yolu": "/a.pdf", "dosya_adi": "a.pdf", "kitap_adi": "Kitap A"}
    )
    await temp_db.add_book(
        {"dosya_hash": h2, "dosya_yolu": "/b.pdf", "dosya_adi": "b.pdf", "kitap_adi": "Kitap B"}
    )

    c1 = [
        {
            "dosya_hash": h1,
            "sayfa_no": 7,
            "chunk_index": 0,
            "metin": "Kuantum dolanıklığı ve parçacık fiziği deneyleri.",
            "char_count": 49,
        }
    ]
    c2 = [
        {
            "dosya_hash": h2,
            "sayfa_no": 19,
            "chunk_index": 0,
            "metin": "Osmanlı iktisat tarihi ve vakıf hukuku belgeleri.",
            "char_count": 49,
        }
    ]

    await index_document_chunks(temp_db, c1)
    await index_document_chunks(temp_db, c2)

    res_quantum = await hybrid_search_engine.hybrid_search(
        temp_db, "parçacık fiziği kuantum", limit=2
    )
    assert res_quantum[0]["dosya_hash"] == h1
    assert res_quantum[0]["sayfa_no"] == 7

    res_history = await hybrid_search_engine.hybrid_search(
        temp_db, "vakıf hukuku iktisat", limit=2
    )
    assert res_history[0]["dosya_hash"] == h2
    assert res_history[0]["sayfa_no"] == 19


@pytest.mark.asyncio
async def test_chat_stream_sse_wire_events_and_citations(temp_db) -> None:
    """Verify POST /api/chat/stream emits citations, session, token, and done SSE frames."""
    book_hash = "c" * 64
    await temp_db.add_book(
        {
            "dosya_hash": book_hash,
            "dosya_yolu": "/nonexistent_stream_test.pdf",
            "dosya_adi": "stream.pdf",
            "kitap_adi": "Epistemoloji El Kitabı",
            "yazar": "İbn Sina",
            "ozet": "Bilgi kuramı incelemesi.",
        }
    )
    chunks = [
        {
            "dosya_hash": book_hash,
            "sayfa_no": 33,
            "chunk_index": 0,
            "metin": "Burhan sanatı kesin öncüllerden zorunlu bilgi üretir.",
            "char_count": 53,
        }
    ]
    await index_document_chunks(temp_db, chunks)

    async def fake_stream(*_args, **_kwargs) -> AsyncIterator[str]:
        yield "Burhan yöntemi "
        yield "kesin bilgi sağlar [Sayfa 33]."

    with patch("app.services.ai_service.AIService.generate_text_stream", side_effect=fake_stream):
        transport = httpx2.ASGITransport(app=fastapi_app)
        async with httpx2.AsyncClient(transport=transport, base_url="http://localhost") as client:
            resp = await client.post(
                "/api/chat/stream",
                headers={"X-AI-Provider": "ollama"},
                json={
                    "message": "Burhan sanatı nedir?",
                    "target_book_hash": book_hash,
                    "load_full_book": False,
                },
            )
            assert resp.status_code == 200
            assert "text/event-stream" in resp.headers.get("content-type", "")
            raw = resp.text
            assert "event: citations" in raw
            assert '"page": 33' in raw
            assert "Burhan sanatı kesin öncüllerden" in raw
            assert "event: token" in raw
            assert "kesin bilgi sağlar [Sayfa 33]." in raw
            assert "event: done" in raw
