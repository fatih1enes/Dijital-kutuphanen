"""Uploads waiting in the queue must survive closing the app."""

import asyncio
import json
import os

import httpx2
import pytest

import app.constants as constants
from app import upload_spool
from app.database import get_db_context
from app.durable_queue import DurableTaskQueue
from app.main import app as fastapi_app
from app.task_queue import TaskQueue
from app.tasks import active_tasks

SECRET = "cok-gizli-anahtar"


@pytest.fixture(autouse=True)
def isolated_spool(tmp_path, monkeypatch):
    monkeypatch.setattr(constants, "DATA_DIR", str(tmp_path / "veri"))

    async def clear():
        async with get_db_context() as db:
            await db.conn.execute("DELETE FROM durable_jobs")
            await db.conn.commit()

    asyncio.run(clear())


def _job(tmp_path, name="kitap"):
    source = tmp_path / f"{name}_yukleme.pdf"
    source.write_bytes(b"%PDF-1.4 deneme")
    return {
        "task_id": f"gorev-{name}",
        "tmp_path": str(source),
        "filename": f"{name}.pdf",
        "file_hash": (name.encode().hex() * 64)[:64],
        "provider": "lmstudio",
        "api_key": SECRET,
        "config": {"gemini_api_key": SECRET},
        "model_name": "model",
        "base_url": "http://127.0.0.1:1",
    }


async def _rows():
    async with get_db_context() as db:
        cur = await db.conn.execute("SELECT id, payload, status, retry_count FROM durable_jobs")
        return [tuple(r) for r in await cur.fetchall()]


async def _run_until(queue, condition):
    worker = asyncio.create_task(queue.worker_loop())
    try:
        for _ in range(100):
            if await condition():
                break
            await asyncio.sleep(0.05)
    finally:
        worker.cancel()
        await asyncio.gather(worker, return_exceptions=True)


@pytest.mark.asyncio
async def test_queued_upload_is_restored_after_restart(tmp_path):
    job = _job(tmp_path)
    await TaskQueue().enqueue(job)

    assert os.path.dirname(job["tmp_path"]) == upload_spool._spool_dir()
    rows = await _rows()
    assert len(rows) == 1
    assert SECRET not in json.dumps(rows), "API key must never reach the database"

    active_tasks.clear()
    fresh = TaskQueue()
    assert await upload_spool.restore_pending_jobs(fresh) == 1
    restored = fresh._queue.get_nowait()
    assert restored["filename"] == "kitap.pdf"
    assert restored["file_hash"] == job["file_hash"]
    assert os.path.isfile(restored["tmp_path"])
    assert active_tasks[job["task_id"]]["status"] == "processing"


@pytest.mark.asyncio
async def test_failed_job_leaves_nothing_behind(tmp_path, monkeypatch):
    def fail(*_args):
        raise ValueError("bozuk dosya")

    monkeypatch.setattr("app.task_queue._process_pdf_in_worker", fail)
    job = _job(tmp_path)
    queue = TaskQueue()
    await queue.enqueue(job)

    async def done():
        return not await _rows()

    await _run_until(queue, done)
    assert await _rows() == []
    assert not os.path.exists(job["tmp_path"])


@pytest.mark.asyncio
async def test_normal_shutdown_keeps_running_job_without_counting_an_attempt(tmp_path, monkeypatch):
    import threading

    release = threading.Event()
    started = threading.Event()

    def slow(*_args):
        started.set()
        release.wait(5)
        raise ValueError("kapanis sonrasi")

    monkeypatch.setattr("app.task_queue._process_pdf_in_worker", slow)
    job = _job(tmp_path)
    queue = TaskQueue()
    await queue.enqueue(job)

    async def running():
        return started.is_set()

    await _run_until(queue, running)
    release.set()
    await asyncio.to_thread(queue.shutdown)

    assert os.path.isfile(job["tmp_path"])
    ((_, _, status, retries),) = await _rows()
    assert (status, retries) == ("pending", 0)


@pytest.mark.asyncio
async def test_file_that_keeps_crashing_the_app_is_given_up(tmp_path):
    job = _job(tmp_path)
    await TaskQueue().enqueue(job)

    for _ in range(3):
        await upload_spool.mark_started(job["task_id"])
        await DurableTaskQueue().recover_orphaned_jobs()
        assert await upload_spool.restore_pending_jobs(TaskQueue()) == 1

    await upload_spool.mark_started(job["task_id"])
    await DurableTaskQueue().recover_orphaned_jobs()
    assert await upload_spool.restore_pending_jobs(TaskQueue()) == 0
    assert active_tasks[job["task_id"]]["status"] == "error"
    assert await _rows() == []


@pytest.mark.asyncio
async def test_single_book_endpoint():
    file_hash = "c" * 64
    async with get_db_context() as db:
        await db.add_book(
            {
                "kitap_adi": "Tek Kitap",
                "dosya_adi": "tek.epub",
                "dosya_hash": file_hash,
                "dosya_yolu": "C:/gizli/tek.epub",
            }
        )
    transport = httpx2.ASGITransport(app=fastapi_app, client=("127.0.0.1", 1234))
    async with httpx2.AsyncClient(transport=transport, base_url="http://localhost") as client:
        found = await client.get(f"/api/books/{file_hash}")
        assert found.status_code == 200
        assert found.json()["dosya_adi"] == "tek.epub"
        assert "dosya_yolu" not in found.json()
        assert (await client.get(f"/api/books/{'d' * 64}")).status_code == 404
        # The fixed path must not be swallowed by /books/{file_hash}
        assert (await client.get("/api/books/duplicates")).status_code == 200
