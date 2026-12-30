#!/usr/bin/env bash
# ================================================================
#                 DİJİTAL KÜTÜPHANE (macOS & Linux)
# ================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# macOS Homebrew ikili dizinlerini PATH'e ekle (Finder / GUI başlatmaları için)
for brew_dir in /opt/homebrew/bin /usr/local/bin; do
    if [ -d "$brew_dir" ] && [[ ":$PATH:" != *":$brew_dir:"* ]]; then
        export PATH="$brew_dir:$PATH"
    fi
done

echo "================================================================"
echo "                    DİJİTAL KÜTÜPHANE"
echo "================================================================"
echo ""

# 1. Python 3.14+ Kontrolü
PYTHON_BIN=""
for candidate in python3 python; do
    if command -v "$candidate" >/dev/null 2>&1; then
        if "$candidate" -c "import sys; sys.exit(0 if sys.version_info >= (3, 14) else 1)" 2>/dev/null; then
            PYTHON_BIN="$candidate"
            break
        fi
    fi
done

if [ -z "$PYTHON_BIN" ]; then
    echo "[HATA] Python 3.14 veya üzeri sisteminizde bulunamadı!"
    echo "  • macOS (Homebrew):  brew install python"
    echo "  • Ubuntu / Debian:   sudo apt update && sudo apt install -y python3 python3-venv python3-pip"
    echo "  • Fedora / RHEL:     sudo dnf install -y python3 python3-pip"
    echo "  • Paket deponuz eski sürüm veriyorsa Docker kurulumunu kullanabilirsiniz (README, Seçenek 2)"
    echo "  • Resmi İndirme:     https://www.python.org/downloads/"
    exit 1
fi

# 2. .env Dosyası Kontrolü (Yoksa güvenli kriptografik varsayılanlarla üret)
if [ ! -f "$SCRIPT_DIR/.env" ]; then
    echo "[BİLGİ] İlk çalıştırma tespit edildi. Güvenli .env yapılandırması oluşturuluyor..."
    RND_SECRET=$("$PYTHON_BIN" -c "import secrets; print(secrets.token_hex(32))" 2>/dev/null || date +%s | shasum -a 256 | head -c 64)
    cat <<EOF > "$SCRIPT_DIR/.env"
# Dijital Kütüphane Ortam Değişkenleri
PORT=8000
HOST=0.0.0.0
AUTO_OPEN_BROWSER=True
ALLOWED_ORIGINS=http://127.0.0.1:8000,http://localhost:8000,http://[::1]:8000
MAX_UPLOAD_MB=250
ACCESS_PASSWORD=
COOKIE_SECURE=0
SESSION_SECRET=$RND_SECRET
EOF
fi

# 3. Sanal Ortam (venv) Kurulumu ve Kontrolü
VENV_DIR="$HOME/.dijital_kutuphane_venv"
if [ -x "$SCRIPT_DIR/.venv/bin/python" ]; then
    VENV_DIR="$SCRIPT_DIR/.venv"
fi

INSTALLED_LIST="$VENV_DIR/kurulu_paketler.txt"

if [ ! -x "$VENV_DIR/bin/python" ]; then
    echo "[1/3] İlk kurulum tespit edildi. Sanal ortam oluşturuluyor: $VENV_DIR"
    if ! "$PYTHON_BIN" -m venv "$VENV_DIR"; then
        rm -rf "$VENV_DIR"
        echo ""
        echo "[HATA] Sanal ortam (venv) oluşturulamadı!"
        echo "Ubuntu/Debian kullanıyorsanız 'python3-venv' paketini yükleyip tekrar deneyin:"
        echo "  sudo apt update && sudo apt install -y python3-venv"
        exit 1
    fi
    echo "[2/3] Bağımlılıklar yükleniyor (requirements.txt)..."
    "$VENV_DIR/bin/python" -m pip install --upgrade pip >/dev/null 2>&1 || true
    "$VENV_DIR/bin/python" -m pip install -r "$SCRIPT_DIR/requirements.txt"
    cp "$SCRIPT_DIR/requirements.txt" "$INSTALLED_LIST"
    echo "[OK] Kurulum başarıyla tamamlandı!"
elif ! cmp -s "$SCRIPT_DIR/requirements.txt" "$INSTALLED_LIST"; then
    # Paket listesi son kurulumdan beri değişti
    echo "[GÜNCELLEME] Kütüphaneler güncelleniyor. Bu işlem 1-2 dakika sürebilir..."
    if "$VENV_DIR/bin/python" -m pip install -r "$SCRIPT_DIR/requirements.txt"; then
        cp "$SCRIPT_DIR/requirements.txt" "$INSTALLED_LIST"
        echo "[OK] Kütüphaneler güncellendi!"
    elif "$VENV_DIR/bin/python" -c "import fastapi, uvicorn, telethon, aiosqlite, google.genai, openai, pdfplumber, pdf2image, pytesseract, pydantic, PIL, pypdfium2, defusedxml, edge_tts, fastapi_cache, dotenv, httpx2, itsdangerous" >/dev/null 2>&1; then
        # İnternet yoksa ve eldeki paketler yetiyorsa uygulama yine açılır; bir sonraki açılışta yeniden denenir
        echo "[UYARI] Kütüphaneler güncellenemedi, eldeki sürümlerle açılıyor."
    else
        echo "[HATA] Kütüphaneler yüklenemedi. İnternet bağlantını kontrol edip yeniden dene."
        exit 1
    fi
fi

# 4. Uygulamayı Başlat
echo ""
echo "[3/3] Dijital Kütüphane başlatılıyor..."
echo "----------------------------------------------------------------"
echo "Tarayıcınız otomatik açılacaktır: http://localhost:8000"
echo "Durdurmak için: Ctrl+C"
echo "----------------------------------------------------------------"
echo ""

export AUTO_OPEN_BROWSER=True
exec "$VENV_DIR/bin/python" "$SCRIPT_DIR/main.py"
