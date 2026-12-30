"""Settings page actions: removing a saved key, trying the AI connection, preparing the full backup."""

import io
import os
import zipfile
from types import SimpleNamespace

import pytest

import app.config as app_config
import app.constants as app_constants
from app.services import ai_service


@pytest.fixture(autouse=True)
def clean_config(test_data_dir, monkeypatch):
    for name in ("GEMINI_API_KEY", "GOOGLE_API_KEY", "AI_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    app_config.save_config({"ai_provider": "gemini"})
    yield
    app_config.save_config({"ai_provider": "gemini"})


@pytest.mark.asyncio
async def test_saved_key_can_be_removed(async_client):
    assert (await async_client.post("/api/settings", json={"ai_api_key": "deneme"})).status_code == 200
    assert (await async_client.get("/api/settings")).json()["has_gemini_key"] is True

    # An empty box means "leave it as it is", only the explicit marker clears it
    await async_client.post("/api/settings", json={"ai_api_key": ""})
    assert (await async_client.get("/api/settings")).json()["has_gemini_key"] is True

    await async_client.post("/api/settings", json={"ai_api_key": "__REMOVE__"})
    assert (await async_client.get("/api/settings")).json()["has_gemini_key"] is False
    assert not app_config.load_config().get("ai_api_key")


@pytest.mark.asyncio
async def test_watch_folder_is_checked_when_saved(async_client, tmp_path):
    reply = await async_client.post("/api/settings", json={"watchfolder_path": str(tmp_path)})
    assert reply.json()["watchfolder_exists"] is True
    reply = await async_client.post("/api/settings", json={"watchfolder_path": str(tmp_path / "yok")})
    assert reply.json()["watchfolder_exists"] is False
    await async_client.post("/api/settings", json={"watchfolder_path": ""})


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("code", "ok", "words"),
    [(None, True, "çalışıyor"), (404, False, "model yok"), (403, False, "kabul etmedi"), (429, True, "kotan dolu")],
)
async def test_gemini_connection_answer_is_plain(async_client, monkeypatch, code, ok, words):
    def get(model):
        if code:
            error = RuntimeError("uzaktan gelen ayrıntı")
            error.code = code
            raise error

    fake = SimpleNamespace(models=SimpleNamespace(get=get))
    monkeypatch.setattr(ai_service, "HAS_GOOGLE_GENAI", True)
    monkeypatch.setattr(ai_service, "genai", object())
    monkeypatch.setattr(ai_service, "open_gemini_client", lambda *a, **k: fake)
    data = (
        await async_client.post("/api/settings/test-ai", json={"ai_provider": "gemini", "ai_api_key": "deneme"})
    ).json()
    assert data["ok"] is ok
    assert words in data["message"]
    assert "ayrıntı" not in data["message"]


@pytest.mark.asyncio
async def test_connection_without_key_or_program(async_client):
    data = (await async_client.post("/api/settings/test-ai", json={"ai_provider": "gemini"})).json()
    assert data == {"ok": False, "message": "Önce API anahtarını yaz.", "models": []}

    body = {"ai_provider": "ollama", "ai_base_url": "http://127.0.0.1:9/v1"}
    data = (await async_client.post("/api/settings/test-ai", json=body)).json()
    assert data["ok"] is False
    assert "Ollama bu adreste yanıt vermiyor" in data["message"]


@pytest.mark.asyncio
async def test_backup_is_prepared_then_downloaded_once(async_client):
    # A restored library without its covers looks broken, so they travel with the books
    cover = os.path.join(app_constants.THUMBNAILS_DIR, f"{'c' * 64}.jpg")
    os.makedirs(os.path.dirname(cover), exist_ok=True)
    with open(cover, "wb") as f:
        f.write(b"kapak")

    ready = (await async_client.post("/api/database/export-full-zip")).json()
    assert ready["size"] > 0
    url = f"/api/database/export-full-zip?id={ready['id']}"

    reply = await async_client.get(url)
    assert reply.status_code == 200
    assert ready["filename"] in reply.headers["content-disposition"]
    with zipfile.ZipFile(io.BytesIO(reply.content)) as archive:
        assert "kutuphane.db" in archive.namelist()
        assert archive.read(f"{os.path.basename(app_constants.THUMBNAILS_DIR)}/{os.path.basename(cover)}") == b"kapak"
    os.remove(cover)

    assert (await async_client.get(url)).status_code == 404
