#!/usr/bin/env bash
# ============================================================================
# Dijital Kütüphane — macOS & Linux Tam Kurulum Betiği (Python + OCR + Poppler)
# ============================================================================

set -e

GREEN='\033[0;32m'
CYAN='\033[0;36m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

print_step() { echo -e "${CYAN}[>] $1${NC}"; }
print_ok()   { echo -e "${GREEN}    [OK] $1${NC}"; }
print_skip() { echo -e "${YELLOW}    [--] $1${NC}"; }
print_warn() { echo -e "${YELLOW}    [!] $1${NC}"; }
print_fail() { echo -e "${RED}    [X] $1${NC}"; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$ROOT_DIR"

for brew_dir in /opt/homebrew/bin /usr/local/bin; do
    if [ -d "$brew_dir" ] && [[ ":$PATH:" != *":$brew_dir:"* ]]; then
        export PATH="$brew_dir:$PATH"
    fi
done

echo ""
echo " ╔══════════════════════════════════════════════════════════╗"
echo " ║     Dijital Kütüphane — macOS & Linux Tam Kurulum        ║"
echo " ╚══════════════════════════════════════════════════════════╝"
echo ""

# ADIM 1: Python 3.10+ Kontrolü
print_step "ADIM 1/6 — Python 3.10+ Kontrolü"

PYTHON_CMD=""
for cmd in python3 python; do
    if command -v "$cmd" > /dev/null 2>&1; then
        if "$cmd" -c "import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)" 2>/dev/null; then
            PYTHON_CMD="$cmd"
            print_ok "Python bulundu: $($cmd --version)"
            break
        fi
    fi
done

if [ -z "$PYTHON_CMD" ]; then
    print_fail "Python 3.10 veya üzeri bulunamadı!"
    echo "  • macOS:           brew install python"
    echo "  • Ubuntu/Debian:   sudo apt update && sudo apt install -y python3 python3-venv python3-pip"
    echo "  • Fedora/RHEL:     sudo dnf install -y python3 python3-pip"
    exit 1
fi

# ADIM 2: Sanal Ortam (.venv)
print_step "ADIM 2/6 — Sanal Ortam (.venv)"

VENV_PATH="$ROOT_DIR/.venv"
PYTHON_EXE="$VENV_PATH/bin/python"

if [ -x "$PYTHON_EXE" ]; then
    print_skip "Sanal ortam zaten mevcut: $VENV_PATH"
else
    if ! "$PYTHON_CMD" -m venv "$VENV_PATH"; then
        rm -rf "$VENV_PATH"
        print_fail "Sanal ortam oluşturulamadı ('python3-venv' eksik olabilir)."
        echo "  Ubuntu/Debian için: sudo apt update && sudo apt install -y python3-venv"
        exit 1
    fi
    print_ok "Sanal ortam oluşturuldu: $VENV_PATH"
fi

"$PYTHON_EXE" -m pip install --upgrade pip --quiet

# ADIM 3: Python Bağımlılıkları
print_step "ADIM 3/6 — Python Bağımlılıkları"

REQ_FILE="$ROOT_DIR/requirements.txt"
"$PYTHON_EXE" -m pip install -r "$REQ_FILE"
print_ok "Python kütüphaneleri yüklendi"

# ADIM 4: Sistem Bağımlılıkları (Poppler & Tesseract OCR)
print_step "ADIM 4/6 — Sistem Bileşenleri (Tesseract OCR & Poppler)"

if [[ "$OSTYPE" == "darwin"* ]]; then
    if command -v brew &> /dev/null; then
        brew list poppler &> /dev/null && print_skip "Poppler zaten kurulu" || { brew install poppler && print_ok "Poppler kuruldu"; }
        brew list tesseract &> /dev/null && print_skip "Tesseract zaten kurulu" || { brew install tesseract tesseract-lang && print_ok "Tesseract + dil paketleri kuruldu"; }
    else
        print_warn "Homebrew bulunamadı. OCR için manuel kurulum:"
        echo "  brew install poppler tesseract tesseract-lang"
    fi
elif [[ "$OSTYPE" == "linux"* ]]; then
    if command -v apt-get &> /dev/null; then
        sudo apt-get update -qq
        sudo apt-get install -y poppler-utils tesseract-ocr tesseract-ocr-tur tesseract-ocr-eng
        print_ok "Poppler ve Tesseract (tur+eng) kuruldu"
    elif command -v dnf &> /dev/null; then
        sudo dnf install -y poppler-utils tesseract tesseract-langpack-tur tesseract-langpack-eng
        print_ok "Poppler ve Tesseract (tur+eng) kuruldu"
    elif command -v pacman &> /dev/null; then
        sudo pacman -Sy --noconfirm poppler tesseract tesseract-data-tur tesseract-data-eng
        print_ok "Poppler ve Tesseract (tur+eng) kuruldu"
    else
        print_warn "Paket yöneticisi algılanamadı; Poppler ve Tesseract'ı paket yöneticinizle kurabilirsiniz."
    fi
else
    print_warn "İşletim sistemi tanınmadı; Poppler ve Tesseract isteğe bağlıdır."
fi

# ADIM 5: Veri Dizinleri
print_step "ADIM 5/6 — Veri Klasörleri"

for dir in "veriler/thumbnails" "veriler/Dijital_Kutuphane" "veriler/logs" "veriler/Kaldirilmis_PDFler"; do
    mkdir -p "$ROOT_DIR/$dir"
done
print_ok "veriler/ dizin yapısı hazır"

# ADIM 6: Güvenli .env Dosyası
print_step "ADIM 6/6 — Yapılandırma (.env)"

ENV_FILE="$ROOT_DIR/.env"
if [ ! -f "$ENV_FILE" ]; then
    "$PYTHON_EXE" -c "import pathlib, secrets; pathlib.Path('.env').write_text('# Dijital Kütüphane Ortam Değişkenleri\nPORT=8000\nHOST=0.0.0.0\nAUTO_OPEN_BROWSER=True\nALLOWED_ORIGINS=http://127.0.0.1:8000,http://localhost:8000,http://[::1]:8000\nMAX_UPLOAD_MB=250\nACCESS_PASSWORD=\nCOOKIE_SECURE=0\nSESSION_SECRET=' + secrets.token_hex(32) + '\n', encoding='utf-8')"
    print_ok "Güvenli .env oluşturuldu"
else
    print_skip ".env zaten mevcut"
fi

echo ""
echo -e "${GREEN} ╔══════════════════════════════════════════════════════════╗${NC}"
echo -e "${GREEN} ║            KURULUM BAŞARIYLA TAMAMLANDI!                 ║${NC}"
echo -e "${GREEN} ╠══════════════════════════════════════════════════════════╣${NC}"
echo -e "${GREEN} ║  Başlatmak için:                                         ║${NC}"
echo -e "${GREEN} ║    ./baslat.sh                                           ║${NC}"
echo -e "${GREEN} ║  veya manuel olarak:                                     ║${NC}"
echo -e "${GREEN} ║    source .venv/bin/activate && python main.py           ║${NC}"
echo -e "${GREEN} ╚══════════════════════════════════════════════════════════╝${NC}"
echo ""
