@echo off
chcp 65001 >nul
title Dijital Kutuphane
cd /d "%~dp0"

echo ================================================================
echo                     DIJITAL KUTUPHANE
echo ================================================================
echo.

:: 1. Yerel Poppler ve Tesseract dizinlerini oturum PATH'ine ekle (varsa)
if exist "%~dp0poppler\Library\bin\pdftoppm.exe" set "PATH=%~dp0poppler\Library\bin;%PATH%"
if exist "%~dp0poppler\bin\pdftoppm.exe" set "PATH=%~dp0poppler\bin;%PATH%"
if exist "C:\Program Files\Tesseract-OCR\tesseract.exe" set "PATH=C:\Program Files\Tesseract-OCR;%PATH%"
if exist "C:\Program Files (x86)\Tesseract-OCR\tesseract.exe" set "PATH=C:\Program Files (x86)\Tesseract-OCR;%PATH%"
if exist "%LOCALAPPDATA%\Programs\Tesseract-OCR\tesseract.exe" set "PATH=%LOCALAPPDATA%\Programs\Tesseract-OCR;%PATH%"

:: 2. Python 3.14+ Komutu ve Surum Kontrolu (Windows Store sahte kisayolunu da eler)
set "PYTHON_CMD="
python -c "import sys; sys.exit(0 if sys.version_info >= (3, 14) else 1)" >nul 2>&1
if not errorlevel 1 (
    set "PYTHON_CMD=python"
) else (
    py -3 -c "import sys; sys.exit(0 if sys.version_info >= (3, 14) else 1)" >nul 2>&1
    if not errorlevel 1 (
        set "PYTHON_CMD=py -3"
    ) else (
        goto NOPYTHON
    )
)

:: 3. Ilk Calistirma Icin .env Dosyasi Kontrolu
if not exist ".env" (
    echo [BILGI] Ilk calistirma tespit edildi. Guvenli .env yapilandirmasi olusturuluyor...
    %PYTHON_CMD% -c "import pathlib, secrets; pathlib.Path('.env').write_text('# Dijital Kutuphane Ortam Degiskenleri\nPORT=8000\nHOST=0.0.0.0\nAUTO_OPEN_BROWSER=True\nALLOWED_ORIGINS=http://127.0.0.1:8000,http://localhost:8000,http://[::1]:8000\nMAX_UPLOAD_MB=250\nACCESS_PASSWORD=\nCOOKIE_SECURE=0\nSESSION_SECRET=' + secrets.token_hex(32) + '\n', encoding='utf-8')"
)

:: 4. Sanal Ortam (VENV) Dizini Belirleme
:: Proje klasorunde .venv varsa onu kullanir; yoksa OneDrive ve Turkce karakter
:: sorunlarini onlemek icin kullanici dizinindeki izole ortami kullanir.
set "VENV_DIR=%USERPROFILE%\.dijital_kutuphane_venv"
if exist "%~dp0.venv\Scripts\python.exe" set "VENV_DIR=%~dp0.venv"

if not exist "%VENV_DIR%\Scripts\python.exe" goto KURULUM
goto BASLAT

:KURULUM
echo [1/3] Ilk kurulum tespit edildi. Sanal ortam olusturuluyor...
echo Konum: %VENV_DIR%
%PYTHON_CMD% -m venv "%VENV_DIR%"
if errorlevel 1 goto VENVERROR

echo.
echo [2/3] Gerekli kutuphaneler yukleniyor. Lutfen bekleyin...
echo Bu islem internet baglantiniza bagli olarak 1-2 dakika surebilir.
"%VENV_DIR%\Scripts\python.exe" -m pip install --upgrade pip >nul 2>&1
"%VENV_DIR%\Scripts\python.exe" -m pip install -r "%~dp0requirements.txt"
if errorlevel 1 goto PIPERROR
copy /y "%~dp0requirements.txt" "%VENV_DIR%\kurulu_paketler.txt" >nul
echo.
echo [OK] Kurulum basariyla tamamlandi!
echo.
goto BASLAT_UYGULAMA

:BASLAT
echo [1/2] Sanal ortam kontrol ediliyor...
call "%VENV_DIR%\Scripts\activate.bat" >nul 2>&1
if errorlevel 1 goto ACTIVATEERROR

:: Paket listesi son kurulumdan beri degistiyse kutuphaneleri yenile
fc /b "%~dp0requirements.txt" "%VENV_DIR%\kurulu_paketler.txt" >nul 2>&1
if not errorlevel 1 goto BASLAT_UYGULAMA
echo [GUNCELLEME] Kutuphaneler guncelleniyor. Bu islem 1-2 dakika surebilir...
"%VENV_DIR%\Scripts\python.exe" -m pip install -r "%~dp0requirements.txt"
if not errorlevel 1 (
    copy /y "%~dp0requirements.txt" "%VENV_DIR%\kurulu_paketler.txt" >nul
    echo [OK] Kutuphaneler basariyla guncellendi!
    echo.
    goto BASLAT_UYGULAMA
)
:: Internet yoksa ve eldeki paketler yetiyorsa uygulama yine acilir; guncelleme bir sonraki acilista denenir
"%VENV_DIR%\Scripts\python.exe" -c "import fastapi, uvicorn, telethon, aiosqlite, google.genai, openai, pdfplumber, pdf2image, pytesseract, pydantic, PIL, pypdfium2, defusedxml, edge_tts, fastapi_cache, dotenv, httpx2, itsdangerous" >nul 2>&1
if errorlevel 1 goto PIPERROR
echo [UYARI] Kutuphaneler guncellenemedi, eldeki surumlerle aciliyor.
echo.

:BASLAT_UYGULAMA
echo [2/2] Dijital Kutuphane baslatiliyor...
echo.
echo ----------------------------------------------------------------
echo Tarayiciniz otomatik acilacaktir: http://localhost:8000
echo Kapatmak veya durdurmak icin Ctrl+C yapabilir ya da pencereyi kapatabilirsiniz.
echo ----------------------------------------------------------------
echo.
set "AUTO_OPEN_BROWSER=True"
"%VENV_DIR%\Scripts\python.exe" "%~dp0main.py"
goto END

:NOPYTHON
echo.
echo ================================================================
echo [HATA] Python 3.14 veya uzeri sisteminizde bulunamadi!
echo ================================================================
echo Dijital Kutuphane'yi calistirmak icin Python 3.14+
echo surumunun bilgisayarinizda kurulu olmasi gerekmektedir.
echo.
echo Cozum Adimlari:
echo 1. https://www.python.org/downloads/ adresinden guncel Python'i indirin.
echo 2. Kurulum basladiginda alttaki secenegi MUTLAKA ISARETLEYIN:
echo    "[X] Add python.exe to PATH"
echo 3. Kurulum bittikten sonra BASLAT.bat dosyasini tekrar calistirin.
echo ================================================================
echo.
pause
exit /b 1

:VENVERROR
echo.
echo ================================================================
echo [HATA] Sanal ortam olusturulamadi!
echo ================================================================
echo Python venv modulu calisirken bir hata ile karsilasti.
echo Disk alaninizi ve Python kurulumunuzun tam oldugunu kontrol edin.
echo.
pause
exit /b 1

:PIPERROR
echo.
echo ================================================================
echo [HATA] Paketler yuklenirken bir sorun olustu!
echo ================================================================
echo Lutfen internet baglantinizi kontrol edin ve BASLAT.bat dosyasini
echo tekrar calistirin.
echo.
pause
exit /b 1

:ACTIVATEERROR
echo.
echo ================================================================
echo [HATA] Sanal ortam aktif edilemedi!
echo ================================================================
echo Sanal ortam bozulmus olabilir. Asagidaki klasoru silip tekrar deneyin:
echo %VENV_DIR%
echo.
pause
exit /b 1

:END
pause
