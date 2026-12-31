"""Build the Windows files offered on the releases page.

    pip install ".[desktop,paketleme]"
    python docs/packaging/paketle.py

Writes to dist/: the installer, the portable ZIP and their SHA-256 sums. The installer needs
Inno Setup 6.3 or newer (https://jrsoftware.org/isdl.php); without it only the ZIP is made.
"""

import hashlib
import os
import shutil
import subprocess
import sys
import tomllib
import zipfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
DIST = ROOT / "dist"
PROGRAM = DIST / "DijitalKutuphane"
INSTALLER = DIST / "DijitalKutuphane-Kurulum.exe"
PORTABLE = DIST / "DijitalKutuphane-Tasinabilir.zip"
PORTABLE_NOTE = """Bu dosya programa kitapları, notları ve ayarları bu klasörde tutmasını söyler.
Silersen program onları bilgisayardaki kendi klasöründe arar.

Klasörü başka bilgisayara veya USB belleğe olduğu gibi taşıyabilirsin.
Yeni sürüme geçerken "veriler" klasörünü, "pencere" klasörünü ve config.json dosyasını sakla.
"""


# Windows marks every file of a downloaded ZIP as coming from the internet, and .NET then refuses
# to load the window's parts. This is the setting Microsoft documents for programs like that.
NET_SETTINGS = """<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <runtime>
    <loadFromRemoteSources enabled="true"/>
  </runtime>
</configuration>
"""


def build_program() -> None:
    """Collect Python, the libraries and the app into one folder."""
    subprocess.run(
        [
            *(sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--log-level=WARN"),
            *("--distpath", str(DIST), "--workpath", str(ROOT / "build")),
            str(HERE / "DijitalKutuphane.spec"),
        ],
        check=True,
        cwd=ROOT,
    )
    (PROGRAM / "DijitalKutuphane.exe.config").write_text(NET_SETTINGS, encoding="utf-8")


def check_nothing_is_missing() -> None:
    """Stop when a part needs a file that a freshly installed Windows does not have.

    This computer may have it, through a developer tool or another program, so trying the program
    here would not show it.
    """
    import pefile

    parts = [p for p in PROGRAM.rglob("*") if p.suffix.lower() in {".dll", ".exe", ".pyd"}]
    packed = {part.name.lower() for part in parts}
    windows = Path(os.environ["SystemRoot"], "System32")
    # Often found in System32, but put there by other programs
    not_windows = ("concrt", "mfc", "msvcp", "msvcr", "python", "vccorlib", "vcomp", "vcruntime")
    missing = set()
    for part in parts:
        with pefile.PE(str(part), fast_load=True) as image:
            image.parse_data_directories([1, 13])  # imports, and those loaded on first use
            needed = [
                entry.dll.decode().lower()
                for kind in ("DIRECTORY_ENTRY_IMPORT", "DIRECTORY_ENTRY_DELAY_IMPORT")
                for entry in getattr(image, kind, [])
            ]
        for name in needed:
            if name in packed or name.startswith(("api-ms-", "ext-ms-")):
                continue
            if name.startswith(not_windows) or not (windows / name).exists():
                missing.add(f"{name} ({part.relative_to(PROGRAM)})")
    if missing:
        sys.exit("Temiz bir Windows'ta bulunmayacak dosyalar: " + ", ".join(sorted(missing)))


def build_portable_zip() -> None:
    """Pack the program with the mark that keeps its books beside it."""
    from app.constants import PORTABLE_MARK

    with zipfile.ZipFile(PORTABLE, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        archive.writestr(f"{PROGRAM.name}/{PORTABLE_MARK}", PORTABLE_NOTE.encode("utf-8-sig"))
        for path in sorted(PROGRAM.rglob("*")):
            if path.is_file():
                archive.write(path, path.relative_to(DIST))


def find_inno_setup() -> str | None:
    """Return the installer compiler, from ISCC, PATH or its usual folders."""
    if found := os.environ.get("ISCC") or shutil.which("iscc"):
        return found
    for variable in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"):
        base = Path(os.environ.get(variable, "")) / (
            "Programs" if variable == "LOCALAPPDATA" else ""
        )
        for compiler in sorted(base.glob("Inno Setup */ISCC.exe"), reverse=True):
            return str(compiler)
    return None


def draw_wizard_pictures(folder: Path) -> None:
    """Draw the setup window's pictures in the app's own colours: a shelf, its name and icon."""
    folder.mkdir(parents=True, exist_ok=True)
    fonts = ROOT / "static" / "vendor" / "fonts"
    lettering = next(fonts.glob("instrument-serif-italic-400-latin-[0-9]*"))
    icon = Image.open(ROOT / "static" / "favicon.ico").convert("RGBA")
    books = [  # width, height, colour
        *((15, 104, "#6f4d2a"), (11, 88, "#a9865b"), (19, 118, "#8c3f2a"), (13, 96, "#4d5a44")),
        *((17, 110, "#c9ae82"), (12, 80, "#5b4632"), (16, 100, "#9a5b34"), (14, 114, "#3f3a33")),
    ]
    for scale in (1, 2):
        big = 4 * scale  # drawn larger, then reduced: smooth edges
        side = Image.new("RGB", (164 * big, 314 * big), "#f4f0e7")
        draw = ImageDraw.Draw(side)
        font = ImageFont.truetype(lettering, 28 * big)
        draw.text((82 * big, 58 * big), "Kütüphanem", "#2b241c", font, anchor="mm")
        left = 23 * big
        for width, height, colour in books:
            right = left + width * big
            draw.rectangle((left, (268 - height) * big, right - big // 2, 268 * big), colour)
            for band in (10, 14):
                y = (268 - height + band) * big
                draw.line((left, y, right - big // 2, y), "#f4f0e7", max(1, big // 2))
            left = right
        draw.rectangle((12 * big, 268 * big, 152 * big, 271 * big), "#6f4d2a")
        side.resize((164 * scale, 314 * scale), Image.Resampling.LANCZOS).save(
            folder / f"yan-{scale}.bmp"
        )
        corner = Image.new("RGB", (55 * scale, 55 * scale), "white")
        small = icon.resize((39 * scale, 39 * scale), Image.Resampling.LANCZOS)
        corner.paste(small, (8 * scale, 8 * scale), small)
        corner.save(folder / f"kose-{scale}.bmp")


def build_installer(compiler: str, version: str) -> None:
    pictures = ROOT / "build" / "resimler"
    draw_wizard_pictures(pictures)
    subprocess.run(
        [
            *(compiler, "/Qp", f"/DSurum={version}", f"/DKaynak={PROGRAM}", f"/DCikti={DIST}"),
            f"/DResimler={pictures}",
            str(HERE / "kurulum.iss"),
        ],
        check=True,
    )


def main() -> None:
    sys.path.insert(0, str(ROOT))
    version = tomllib.loads((ROOT / "pyproject.toml").read_text("utf-8"))["project"]["version"]
    for old in (INSTALLER, PORTABLE):
        old.unlink(missing_ok=True)
    build_program()
    check_nothing_is_missing()
    build_portable_zip()
    made = [PORTABLE]
    if compiler := find_inno_setup():
        build_installer(compiler, version)
        made.insert(0, INSTALLER)
    else:
        print("Inno Setup bulunamadı, kurulum dosyası yapılmadı. Taşınabilir sürüm hazır.")
    sums = "".join(f"{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n" for p in made)
    (DIST / "SHA256SUMS.txt").write_text(sums, encoding="utf-8", newline="\n")
    for path in made:
        print(f"{path}  {path.stat().st_size / 1048576:.0f} MB")


if __name__ == "__main__":
    main()
