"""A book can be added without an AI key, and a large batch stays visible until it is done."""

import asyncio
import os
import time

import pytest

from app import tasks
from app.config import load_config
from app.main import app
from app.task_queue import NO_KEY_SUMMARY


@pytest.fixture
def no_ai_key(monkeypatch):
    config = {**load_config(), "ai_provider": "gemini", "ai_api_key": ""}
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr("app.routers.books.load_config", lambda: config)
    return config


@pytest.fixture
def enqueued(monkeypatch):
    jobs = []

    class Queue:
        async def enqueue(self, job):
            jobs.append(job)

    monkeypatch.setattr(app.state, "task_queue", Queue(), raising=False)
    yield jobs
    for job in jobs:
        tasks.active_tasks.pop(job["task_id"], None)
        if os.path.exists(job["tmp_path"]):
            os.remove(job["tmp_path"])


@pytest.mark.asyncio
async def test_upload_and_folder_scan_accept_books_without_key(async_client, no_ai_key, enqueued):
    text = "Anahtarsız eklenen kitabın metni.".encode()
    response = await async_client.post("/api/upload", files={"file": ("Anahtarsiz.txt", text)})
    assert response.status_code == 200
    assert response.json()["status"] == "processing"
    assert [job["filename"] for job in enqueued] == ["Anahtarsiz.txt"]
    assert enqueued[0]["api_key"] == ""

    assert (await async_client.post("/api/books/sync")).status_code == 200


@pytest.mark.asyncio
async def test_book_is_processed_without_calling_ai(tmp_path, no_ai_key, monkeypatch):
    from app import task_queue as module

    def must_not_run(*_args, **_kwargs):
        raise AssertionError("no AI step may run without a key")

    monkeypatch.setattr(module, "_analyze_with_ai_safely", must_not_run)
    monkeypatch.setattr(module, "_prepare_vision_pdf", must_not_run)
    source = tmp_path / "kaynak.txt"
    source.write_text("Anahtarsız işlenen kitabın metni.", encoding="utf-8")
    result = await asyncio.to_thread(
        module._process_pdf_in_worker,
        "t",
        str(source),
        "Suç ve Ceza.txt",
        "e" * 64,
        "gemini",
        "",
        no_ai_key,
        None,
        None,
    )
    try:
        assert result["data"]["kitap_adi"] == "Suç ve Ceza"
        assert result["data"]["ozet"] == NO_KEY_SUMMARY
        assert os.path.exists(result["final_path"])
    finally:
        for path in (result["final_path"], f"{result['final_path']}.full.txt"):
            if os.path.exists(path):
                os.remove(path)


def test_waiting_books_are_never_dropped_from_a_large_batch(monkeypatch):
    now = time.time()
    monkeypatch.setattr(tasks, "active_tasks", {})
    monkeypatch.setattr(tasks, "archived_tasks", {})
    for i in range(500):
        status = "success" if i < 100 else "processing"
        tasks.register_task(f"t{i}", {"status": status, "last_update": now - 7200 + i})
    tasks.prune_tasks(now)
    assert set(tasks.active_tasks) == {f"t{i}" for i in range(100, 500)}
    assert set(tasks.archived_tasks) == {f"t{i}" for i in range(100)}
