# cspell:disable
# Dijital Kütüphane — Windows Tam Otomatik Kurulum Betiği (Python + Poppler + Tesseract OCR)
$ErrorActionPreference = "Stop"

# --- Yardımcı Fonksiyonlar ---
function Write-Step($msg)  { Write-Host "`n[>] $msg" -ForegroundColor Cyan }
function Write-OK($msg)    { Write-Host "    [OK] $msg" -ForegroundColor Green }
function Write-Skip($msg)  { Write-Host "    [--] $msg" -ForegroundColor Gray }
function Write-Warn($msg)  { Write-Host "    [!]  $msg" -ForegroundColor Yellow }
function Write-Fail($msg)  { Write-Host "    [X]  $msg" -ForegroundColor Red }

# Proje kök dizinini belirle (docs/alternatif_kurulum klasörünün 2 üstü)
$ROOT = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if (-not (Test-Path (Join-Path $ROOT "requirements.txt"))) {
    $ROOT = Split-Path -Parent $PSScriptRoot
}
Set-Location $ROOT

Write-Host ""
Write-Host " ╔══════════════════════════════════════════════════════════╗" -ForegroundColor Magenta
Write-Host " ║       Dijital Kütüphane — Tam Otomatik Kurulum           ║" -ForegroundColor Magenta
Write-Host " ╚══════════════════════════════════════════════════════════╝" -ForegroundColor Magenta
Write-Host ""

# ──────────────────────────────────────────────────────────────
# ADIM 1: Python 3.10+ Kontrolü (Windows Store sahte kısayolunu eler)
# ──────────────────────────────────────────────────────────────
Write-Step "ADIM 1/7 — Python 3.10+ Kontrolü"

$pythonCmd = $null
$pythonArgs = @()

foreach ($candidate in @(
    @{ Cmd = "python"; Args = @() },
    @{ Cmd = "py";     Args = @("-3") }
)) {
    try {
        & $candidate.Cmd @($candidate.Args + @("-c", "import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)")) 2>$null
        if ($LASTEXITCODE -eq 0) {
            $ver = & $candidate.Cmd @($candidate.Args + @("--version")) 2>&1
            $pythonCmd = $candidate.Cmd
            $pythonArgs = $candidate.Args
            Write-OK "Python bulundu: $ver"
            break
        }
    } catch { }
}

if (-not $pythonCmd) {
    Write-Warn "Python 3.10+ bulunamadı. winget ile Python 3.12 kuruluyor..."
    try {
        winget install --id Python.Python.3.12 --source winget --accept-package-agreements --accept-source-agreements
        $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
        $pythonCmd = "python"
        $pythonArgs = @()
        & $pythonCmd -c "import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)" 2>$null
        if ($LASTEXITCODE -ne 0) {
            $pythonCmd = "py"
            $pythonArgs = @("-3")
        }
        Write-OK "Python kurulumu tamamlandı."
    } catch {
        Write-Fail "Python otomatik kurulamadı!"
        Write-Fail "Lütfen https://www.python.org/downloads/ adresinden Python 3.10+ ('Add python.exe to PATH' işaretli) kurun."
        Write-Host ""
        Read-Host "Çıkmak için Enter'a basın"
        exit 1
    }
}

# ──────────────────────────────────────────────────────────────
# ADIM 2: Sanal Ortam Oluşturma (.venv)
# ──────────────────────────────────────────────────────────────
Write-Step "ADIM 2/7 — Sanal Ortam (.venv)"

$venvPath  = Join-Path $ROOT ".venv"
$pythonExe = Join-Path $venvPath "Scripts\python.exe"

if (Test-Path $pythonExe) {
    Write-Skip "Sanal ortam zaten mevcut, atlanıyor."
} else {
    Write-Host "    Sanal ortam oluşturuluyor: $venvPath" -ForegroundColor Gray
    & $pythonCmd @($pythonArgs + @("-m", "venv", $venvPath))
    Write-OK "Sanal ortam oluşturuldu."
}

Write-Host "    pip güncelleniyor..." -ForegroundColor Gray
& $pythonExe -m pip install --upgrade pip --quiet

# ──────────────────────────────────────────────────────────────
# ADIM 3: Python Kütüphaneleri
# ──────────────────────────────────────────────────────────────
Write-Step "ADIM 3/7 — Python Kütüphaneleri Yükleniyor"

$reqFile = Join-Path $ROOT "requirements.txt"
Write-Host "    $reqFile bağımlılıkları yükleniyor..." -ForegroundColor Gray
& $pythonExe -m pip install -r $reqFile
Write-OK "Tüm Python kütüphaneleri yüklendi."

# ──────────────────────────────────────────────────────────────
# ADIM 4: Poppler Kurulumu (İsteğe Bağlı PDF Yedek Görüntüleyici)
# ──────────────────────────────────────────────────────────────
Write-Step "ADIM 4/7 — Poppler (PDF Görsel Araçları)"

$popplerDir    = Join-Path $ROOT "poppler"
$popplerBin    = Join-Path $popplerDir "Library\bin"
$popplerBinAlt = Join-Path $popplerDir "bin"

$popplerOK = (Get-Command pdftoppm -ErrorAction SilentlyContinue) -or
             (Test-Path (Join-Path $popplerBin "pdftoppm.exe")) -or
             (Test-Path (Join-Path $popplerBinAlt "pdftoppm.exe"))

if ($popplerOK) {
    Write-Skip "Poppler zaten kurulu, atlanıyor."
} else {
    Write-Host "    Poppler indiriliyor (GitHub)..." -ForegroundColor Gray
    $popplerUrl = "https://github.com/oschwartz10612/poppler-windows/releases/download/v24.08.0-0/Release-24.08.0-0.zip"
    $zipPath    = Join-Path $env:TEMP "poppler.zip"

    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest -Uri $popplerUrl -OutFile $zipPath -UseBasicParsing

        if (Test-Path $popplerDir) { Remove-Item $popplerDir -Recurse -Force }
        New-Item -ItemType Directory -Path $popplerDir | Out-Null

        Expand-Archive -Path $zipPath -DestinationPath $popplerDir -Force
        Remove-Item $zipPath -ErrorAction SilentlyContinue

        $inner = Get-ChildItem $popplerDir -Directory | Select-Object -First 1
        if ($inner -and (Test-Path (Join-Path $inner.FullName "Library\bin\pdftoppm.exe"))) {
            foreach ($item in (Get-ChildItem $inner.FullName)) {
                Move-Item $item.FullName $popplerDir -Force
            }
            Remove-Item $inner.FullName -Recurse -Force -ErrorAction SilentlyContinue
        }

        Write-OK "Poppler indirildi ve kuruldu: $popplerDir"
    } catch {
        Write-Warn "Poppler otomatik indirilemedi: $_"
        Write-Warn "Not: pypdfium2 dahili olarak geldiği için uygulama Poppler olmadan da çalışır."
    }
}

$popplerBinFinal = $null
if     (Test-Path (Join-Path $popplerBin "pdftoppm.exe"))    { $popplerBinFinal = $popplerBin }
elseif (Test-Path (Join-Path $popplerBinAlt "pdftoppm.exe")) { $popplerBinFinal = $popplerBinAlt }

if ($popplerBinFinal) {
    $currentUserPath = [System.Environment]::GetEnvironmentVariable("Path", "User")
    if ($currentUserPath -notlike "*$popplerBinFinal*") {
        [System.Environment]::SetEnvironmentVariable("Path", "$currentUserPath;$popplerBinFinal", "User")
        $env:Path += ";$popplerBinFinal"
        Write-OK "Poppler bin klasörü kullanıcı PATH değişkenine eklendi."
    }
}

# ──────────────────────────────────────────────────────────────
# ADIM 5: Tesseract-OCR Kurulumu (Taranmış PDF'ler İçin)
# ──────────────────────────────────────────────────────────────
Write-Step "ADIM 5/7 — Tesseract-OCR (Türkçe + İngilizce Metin Tanıma)"

$tessCandidates = @(
    "C:\Program Files\Tesseract-OCR\tesseract.exe",
    "C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
    (Join-Path $env:LOCALAPPDATA "Programs\Tesseract-OCR\tesseract.exe")
)
$foundTess = $tessCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1

if ($foundTess) {
    Write-Skip "Tesseract zaten kurulu: $foundTess"
} else {
    Write-Host "    Tesseract indiriliyor (UB-Mannheim)..." -ForegroundColor Gray
    $tesseractUrl  = "https://github.com/UB-Mannheim/tesseract/releases/download/v5.5.0.20241111/tesseract-ocr-w64-setup-5.5.0.20241111.exe"
    $installerPath = Join-Path $env:TEMP "tesseract_setup.exe"

    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest -Uri $tesseractUrl -OutFile $installerPath -UseBasicParsing

        Write-Host "    Tesseract kuruluyor (yönetici onayı gerekebilir)..." -ForegroundColor Gray
        Start-Process -FilePath $installerPath -ArgumentList "/S" -Wait -Verb RunAs
        Remove-Item $installerPath -ErrorAction SilentlyContinue

        $foundTess = $tessCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
        if ($foundTess) {
            $tessDir = Split-Path -Parent $foundTess
            $currentUserPath = [System.Environment]::GetEnvironmentVariable("Path", "User")
            if ($currentUserPath -notlike "*$tessDir*") {
                [System.Environment]::SetEnvironmentVariable("Path", "$currentUserPath;$tessDir", "User")
                $env:Path += ";$tessDir"
            }
            Write-OK "Tesseract başarıyla kuruldu: $foundTess"
        } else {
            Write-Warn "Tesseract kurulumu doğrulanamadı."
        }
    } catch {
        Write-Warn "Tesseract otomatik kurulamadı: $_"
        Write-Warn "Elle kurulum için: https://github.com/UB-Mannheim/tesseract/wiki"
    }
}

# Türkçe dil verisini (tur.traineddata) kontrol et
if ($foundTess) {
    $tessDataDir = Join-Path (Split-Path -Parent $foundTess) "tessdata"
    $turDataFile = Join-Path $tessDataDir "tur.traineddata"
    if ((Test-Path $tessDataDir) -and (-not (Test-Path $turDataFile))) {
        try {
            Write-Host "    Türkçe OCR dil paketi (tur.traineddata) indiriliyor..." -ForegroundColor Gray
            $turUrl = "https://github.com/tesseract-ocr/tessdata_fast/raw/main/tur.traineddata"
            $tmpTur = Join-Path $env:TEMP "tur.traineddata"
            Invoke-WebRequest -Uri $turUrl -OutFile $tmpTur -UseBasicParsing
            Copy-Item $tmpTur $turDataFile -Force -ErrorAction Stop
            Remove-Item $tmpTur -ErrorAction SilentlyContinue
            Write-OK "Türkçe OCR dil paketi eklendi."
        } catch {
            Write-Warn "tur.traineddata yönetici izni gerektirdiği için kopyalanamadı (İngilizce OCR aktif)."
        }
    }
}

# ──────────────────────────────────────────────────────────────
# ADIM 6: Veri Klasörleri
# ──────────────────────────────────────────────────────────────
Write-Step "ADIM 6/7 — Veri Klasörleri Kontrolü"

$dirs = @("veriler\thumbnails", "veriler\Dijital_Kutuphane", "veriler\logs", "veriler\Kaldirilmis_PDFler")
foreach ($dir in $dirs) {
    $dirPath = Join-Path $ROOT $dir
    if (-not (Test-Path $dirPath)) {
        New-Item -ItemType Directory -Path $dirPath -Force | Out-Null
        Write-OK "Oluşturuldu: $dir"
    } else {
        Write-Skip "Mevcut: $dir"
    }
}

# ──────────────────────────────────────────────────────────────
# ADIM 7: Güvenli .env Yapılandırması (BOM'suz UTF-8)
# ──────────────────────────────────────────────────────────────
Write-Step "ADIM 7/7 — Yapılandırma Dosyası (.env)"

$envFile = Join-Path $ROOT ".env"
if (-not (Test-Path $envFile)) {
    & $pythonExe -c "import pathlib, secrets; pathlib.Path('.env').write_text('# Dijital Kutuphane Ortam Degiskenleri\nPORT=8000\nHOST=0.0.0.0\nAUTO_OPEN_BROWSER=True\nALLOWED_ORIGINS=http://127.0.0.1:8000,http://localhost:8000,http://[::1]:8000\nMAX_UPLOAD_MB=250\nACCESS_PASSWORD=\nCOOKIE_SECURE=0\nSESSION_SECRET=' + secrets.token_hex(32) + '\n', encoding='utf-8')"
    Write-OK "Güvenli .env dosyası oluşturuldu."
} else {
    Write-Skip ".env zaten mevcut."
}

# ──────────────────────────────────────────────────────────────
# TAMAMLANDI
# ──────────────────────────────────────────────────────────────
Write-Host ""
Write-Host " ╔══════════════════════════════════════════════════════════╗" -ForegroundColor Green
Write-Host " ║            KURULUM BAŞARIYLA TAMAMLANDI!                 ║" -ForegroundColor Green
Write-Host " ╠══════════════════════════════════════════════════════════╣" -ForegroundColor Green
Write-Host " ║  Sonraki adımlar:                                        ║" -ForegroundColor Green
Write-Host " ║  1. Ana dizindeki 'BASLAT.bat' dosyasına çift tıklayın   ║" -ForegroundColor Green
Write-Host " ║  2. Tarayıcıda Ayarlar menüsünden AI bağlantınızı seçin  ║" -ForegroundColor Green
Write-Host " ╚══════════════════════════════════════════════════════════╝" -ForegroundColor Green
Write-Host ""
Read-Host "Çıkmak için Enter'a basın"
