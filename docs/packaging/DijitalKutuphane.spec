# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller recipe for the Windows program. Run it through paketle.py, next to this file.

It makes a folder rather than one large file: that starts faster, and antivirus programs trust it
more. Books and settings are never in this folder, see _packaged_app_dir in app/constants.py.
"""

import os
import sys
import tomllib

from PyInstaller.utils.hooks import collect_submodules
from PyInstaller.utils.win32.versioninfo import (
    FixedFileInfo,
    StringFileInfo,
    StringStruct,
    StringTable,
    VarFileInfo,
    VarStruct,
    VSVersionInfo,
)

ROOT_DIR = os.path.abspath(os.path.join(SPECPATH, "..", ".."))  # noqa: F821 - from PyInstaller

with open(os.path.join(ROOT_DIR, "pyproject.toml"), "rb") as f:
    project = tomllib.load(f)["project"]

numbers = tuple(int(part) for part in project["version"].split(".")) + (0,)
version_info = VSVersionInfo(
    ffi=FixedFileInfo(filevers=numbers, prodvers=numbers),
    kids=[
        StringFileInfo(
            [
                StringTable(
                    "041f04b0",  # Turkish, Unicode
                    [
                        StringStruct("CompanyName", project["authors"][0]["name"]),
                        StringStruct("FileDescription", "Dijital Kütüphane"),
                        StringStruct("FileVersion", project["version"]),
                        StringStruct("ProductName", "Dijital Kütüphane"),
                        StringStruct("ProductVersion", project["version"]),
                        StringStruct("OriginalFilename", "DijitalKutuphane.exe"),
                    ],
                )
            ]
        ),
        VarFileInfo([VarStruct("Translation", [0x041F, 1200])]),
    ],
)

# Python 3.15 from python.org keeps this file, which cryptography needs, in a folder of its own.
# PyInstaller 6.22.3 does not look there yet (pyinstaller/pyinstaller#9563).
stable_abi = os.path.join(sys.base_prefix, "abi3t-compat", "python3t.dll")

a = Analysis(  # noqa: F821
    [os.path.join(ROOT_DIR, "app", "desktop.py")],
    pathex=[ROOT_DIR],
    binaries=[(stable_abi, ".")] if os.path.exists(stable_abi) else [],
    datas=[
        (os.path.join(ROOT_DIR, "templates"), "templates"),
        (os.path.join(ROOT_DIR, "static"), "static"),
        (os.path.join(ROOT_DIR, "LICENSE"), "."),
    ],
    # Loaded by name while running, so PyInstaller cannot see them in the code
    hiddenimports=[
        *collect_submodules("app"),
        *collect_submodules("uvicorn"),
        "fastapi_cache.backends.inmemory",
        "cryptg",
    ],
    excludes=["tests", "pytest", "_pytest", "tkinter"],
)
pyz = PYZ(a.pure)  # noqa: F821

exe = EXE(  # noqa: F821
    pyz,
    a.scripts,
    exclude_binaries=True,
    name="DijitalKutuphane",
    console=False,
    icon=os.path.join(ROOT_DIR, "static", "favicon.ico"),
    version=version_info,
)
coll = COLLECT(exe, a.binaries, a.datas, name="DijitalKutuphane")  # noqa: F821
