# -*- mode: python ; coding: utf-8 -*-
"""
PyInstaller Spec Configuration for Dijital Kütüphane
Produces a high-performance, directory-based distribution (--onedir)
ensuring that user data in veriler/ and configurations are fully persistent.
"""

import os

ROOT_DIR = os.path.abspath(
    os.path.join(globals().get("SPECPATH", os.path.dirname(os.path.abspath(__file__))), "..", "..")
)

block_cipher = None

# Collect hidden modules and submodules
hidden_imports = [
    # Uvicorn core & auto-discovery protocols
    "uvicorn",
    "uvicorn.logging",
    "uvicorn.loops",
    "uvicorn.loops.auto",
    "uvicorn.protocols",
    "uvicorn.protocols.http",
    "uvicorn.protocols.http.auto",
    "uvicorn.protocols.websockets",
    "uvicorn.protocols.websockets.auto",
    "uvicorn.lifespan",
    "uvicorn.lifespan.on",
    # FastAPI & Starlette
    "fastapi",
    "starlette",
    "starlette.middleware",
    "starlette.middleware.sessions",
    "fastapi_cache",
    "fastapi_cache.backends.inmemory",
    "jinja2",
    "itsdangerous",
    "dotenv",
    "httpx",
    # Database & async
    "aiosqlite",
    "sqlite3",
    # Document, PDF, EPUB & TTS processing
    "pdfplumber",
    "pdf2image",
    "PIL",
    "pytesseract",
    "pypdfium2",
    "defusedxml",
    "edge_tts",
    # AI Providers
    "google.genai",
    "openai",
    # Telegram & Networking
    "telethon",
    "cryptg",
    "multipart",
    # Internal application core, routers & services
    "app.ai_router",
    "app.desktop",
    "app.durable_queue",
    "app.event_bus",
    "app.repositories.document_repository",
    "app.routers.auth",
    "app.routers.books",
    "app.routers.chat",
    "app.routers.collections",
    "app.routers.debate",
    "app.routers.opds",
    "app.routers.settings",
    "app.routers.srs",
    "app.routers.tasks",
    "app.routers.telegram",
    "app.routers.tts",
    "app.services.ai_service",
    "app.services.cascade_manager",
    "app.services.chunking_service",
    "app.services.fsrs_service",
    "app.services.handoff_service",
    "app.services.hybrid_search",
    "app.services.knowledge_graph",
    "app.services.multi_agent_debate",
    "app.services.ocr_layer_service",
    "app.services.pdf_compressor",
    "app.services.pkm_exporter",
    "app.services.serendipity_engine",
    "app.services.session_manager",
    "app.services.smart_collections",
    "app.services.telegram_service",
    "app.services.toc_service",
    "app.services.tts_service",
    "app.services.watchfolder_service",
    "webview",
    "pystray",
]

# Assets and templates bundled into read-only internal directory
datas = [
    (os.path.join(ROOT_DIR, "templates"), "templates"),
    (os.path.join(ROOT_DIR, "static"), "static"),
    (os.path.join(ROOT_DIR, ".env.example"), "."),
]

a = Analysis(
    [os.path.join(ROOT_DIR, "main.py")],
    pathex=[ROOT_DIR],
    binaries=[],
    datas=datas,
    hiddenimports=hidden_imports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=["tests", "docs", "pytest", "_pytest"],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="DijitalKutuphane",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name="DijitalKutuphane",
)
