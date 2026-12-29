"""Keeps queued uploads on disk so closing the app does not lose books waiting to be processed.

``TaskQueue`` holds its jobs in memory. For each job this module moves the uploaded file from the
system temp folder into ``veriler/bekleyen_yuklemeler`` and writes a row to ``durable_jobs``. The row
disappears when the job ends; rows still there at startup are put back into the queue.

API keys and the app configuration are never written: they are resolved again when a job is restored.
"""

import asyncio
import json
import os
import shutil
import time
from typing import TYPE_CHECKING, Any

import app.constants as constants
from app.config import load_config, resolve_ai_credentials
from app.database import get_db_context
from app.logger import log_event
from app.tasks import register_task

if TYPE_CHECKING:
    from app.task_queue import TaskQueue

JOB_TYPE = "upload"
_PERSISTED_FIELDS = ("filename", "file_hash", "provider", "model_name", "base_url")


def _spool_dir() -> str:
    # Read at call time: tests point DATA_DIR at a temporary folder after import
    return os.path.join(constants.DATA_DIR, "bekleyen_yuklemeler")


def _move_into_spool(tmp_path: str, task_id: str) -> str:
    directory = _spool_dir()
    os.makedirs(directory, exist_ok=True)
    ext = os.path.splitext(tmp_path)[1].lower()
    target = os.path.join(directory, f"{task_id}{ext}")
    shutil.move(tmp_path, target)
    return target


def _remove_quietly(path: str) -> None:
    if not os.path.exists(path):
        return
    try:
        os.remove(path)
    except OSError as err:
        log_event("filesystem", "WARNING", f"Bekleyen yükleme dosyası silinemedi: {err}")


async def persist_job(task_data: dict) -> None:
    """Make a queued upload survive a restart. Updates ``task_data['tmp_path']`` to the kept file.

    On failure the upload still runs from memory as before, so a full disk or a locked database
    never blocks adding a book.
    """
    task_id = task_data.get("task_id")
    tmp_path = task_data.get("tmp_path")
    if not task_id or not tmp_path or not os.path.isfile(tmp_path):
        return
    try:
        kept_path = await asyncio.to_thread(_move_into_spool, tmp_path, str(task_id))
        task_data["tmp_path"] = kept_path
        payload = {key: task_data.get(key) for key in _PERSISTED_FIELDS}
        payload["spool_file"] = os.path.basename(kept_path)
        async with get_db_context() as db:
            await db.conn.execute(
                "INSERT OR REPLACE INTO durable_jobs (id, job_type, payload, status) "
                "VALUES (?, ?, ?, 'pending')",
                (task_id, JOB_TYPE, json.dumps(payload, ensure_ascii=False)),
            )
            await db.conn.commit()
    except Exception as err:
        log_event(
            "upload",
            "WARNING",
            f"Yükleme kalıcı kuyruğa yazılamadı, uygulama kapanırsa kaybolabilir: {err}",
            task_id=task_id,
        )


async def _set_status(task_id: str, status: str) -> None:
    try:
        async with get_db_context() as db:
            await db.conn.execute(
                "UPDATE durable_jobs SET status = ?, updated_at = CURRENT_TIMESTAMP "
                "WHERE id = ? AND job_type = ?",
                (status, task_id, JOB_TYPE),
            )
            await db.conn.commit()
    except Exception as err:
        log_event("upload", "WARNING", f"Yükleme durumu yazılamadı: {err}", task_id=task_id)


async def mark_started(task_id: str) -> None:
    """Flag the job as running, so a crash while processing it counts as a failed attempt."""
    await _set_status(task_id, "processing")


async def mark_interrupted(task_id: str) -> None:
    """The app is closing normally: keep the job for next start without counting an attempt."""
    await _set_status(task_id, "pending")


async def forget_job(task_id: str) -> None:
    """Remove the record of a finished (or permanently failed) job."""
    try:
        async with get_db_context() as db:
            await db.conn.execute(
                "DELETE FROM durable_jobs WHERE id = ? AND job_type = ?", (task_id, JOB_TYPE)
            )
            await db.conn.commit()
    except Exception as err:
        log_event("upload", "WARNING", f"Biten yükleme kaydı silinemedi: {err}", task_id=task_id)


def _register(task_id: str, filename: str, message: str, status: str, percentage: int) -> None:
    now = time.time()
    register_task(
        task_id,
        {
            "filename": filename,
            "status": status,
            "percentage": percentage,
            "log_message": message,
            "last_update": now,
            "logs": [
                {
                    "ts": now,
                    "message": message,
                    "status": status,
                    "state": "pending" if status == "processing" else status,
                    "pct": percentage,
                }
            ],
        },
    )


async def restore_pending_jobs(task_queue: "TaskQueue") -> int:
    """Put uploads left over from the previous run back into the queue.

    Call after ``DurableTaskQueue.recover_orphaned_jobs``, which turns interrupted jobs back into
    pending ones and gives up (``dead``) on files that crashed the app repeatedly.
    """
    async with get_db_context() as db:
        cursor = await db.conn.execute(
            "SELECT id, payload, status FROM durable_jobs WHERE job_type = ? "
            "AND status IN ('pending', 'dead') ORDER BY created_at, rowid",
            (JOB_TYPE,),
        )
        rows = await cursor.fetchall()
        already_added = set()
        payloads: list[tuple[str, dict[str, Any], str]] = []
        for row in rows:
            payload = json.loads(row[1])
            payloads.append((row[0], payload, row[2]))
            if await db.book_exists(payload["file_hash"]):
                already_added.add(row[0])

    if not payloads:
        return 0

    from app.services.watchfolder_service import watchfolder_service

    cfg = load_config()
    restored = 0
    for task_id, payload, status in payloads:
        filename = payload["filename"]
        path = os.path.join(_spool_dir(), os.path.basename(payload["spool_file"]))
        if task_id in already_added:
            await asyncio.to_thread(_remove_quietly, path)
            await forget_job(task_id)
            continue
        if status == "dead" or not os.path.isfile(path):
            reason = (
                "Bu dosya işlenirken uygulama tekrar tekrar kapandı, atlandı."
                if status == "dead"
                else "Bekleyen yüklemenin dosyası bulunamadı. Lütfen yeniden yükleyin."
            )
            _register(task_id, filename, reason, "error", 100)
            log_event("upload", "ERROR", f"{filename}: {reason}", task_id=task_id)
            await asyncio.to_thread(_remove_quietly, path)
            await forget_job(task_id)
            continue

        provider, api_key, model_name, base_url = resolve_ai_credentials(
            provider=payload["provider"],
            model=payload["model_name"],
            base_url=payload["base_url"],
            cfg=cfg,
        )
        _register(task_id, filename, "Önceki oturumdan devam ediyor, kuyrukta...", "processing", 5)
        # The watch folder would otherwise pick the same file up again before it is processed
        watchfolder_service._processed_hashes.add(payload["file_hash"])
        await task_queue.requeue(
            {
                "task_id": task_id,
                "tmp_path": path,
                "filename": filename,
                "file_hash": payload["file_hash"],
                "provider": provider,
                "api_key": api_key,
                "config": cfg,
                "model_name": model_name,
                "base_url": base_url,
            }
        )
        restored += 1

    if restored:
        log_event("upload", "INFO", f"Önceki oturumdan {restored} yükleme kuyruğa geri alındı.")
    return restored
