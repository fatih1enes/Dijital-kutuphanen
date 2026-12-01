# Dijital Kütüphane

[![CI](https://github.com/fatih1enes/Dijital-kutuphanen/actions/workflows/ci.yml/badge.svg)](https://github.com/fatih1enes/Dijital-kutuphanen/actions/workflows/ci.yml)
[![Docker](https://github.com/fatih1enes/Dijital-kutuphanen/actions/workflows/docker.yml/badge.svg)](https://github.com/fatih1enes/Dijital-kutuphanen/actions/workflows/docker.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Python](https://img.shields.io/badge/Python-3.10%20%7C%203.11%20%7C%203.12%20%7C%203.13-3776AB.svg?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115%2B-009688.svg?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![SQLite WAL + FTS5](https://img.shields.io/badge/SQLite-WAL%20%2B%20FTS5-003B57.svg?logo=sqlite&logoColor=white)](https://www.sqlite.org/)

**Yerel öncelikli, yapay zeka destekli kişisel dijital kütüphane ve araştırma çalışma alanı.**  
PDF, EPUB ve TXT arşivlerinizi kendi bilgisayarınızda veya sunucunuzda saklar; otomatik kataloglama, milisaniyelik tam metin arama (`SQLite FTS5 BM25`), kanıt referanslı kitap sohbeti, sinirsel seslendirme (`Neural TTS`), görünmez OCR, aralıklı tekrar (`FSRS v5`) ve `OPDS 1.2` özelliklerini tek bir editoryal arayüzde birleştirir.

> *A local-first, privacy-focused personal digital library and AI research workspace built with FastAPI, SQLite (WAL + FTS5), and a zero-framework "Paper & Ink" editorial frontend.*

[**Özellikler**](#özellikler) · [**Kurulum ve Hızlı Başlangıç**](#kurulum) · [**Yapılandırma ve Güvenlik**](#yapılandırma) · [**Sistem Mimarisi**](#architecture) · [**Proje Yapısı**](#project-structure) · [**Geliştirme ve Test**](#development) · [**📖 Kullanım Kılavuzu**](KULLANIM_KILAVUZU.md) · [**🌐 English**](#english)

---

### Arayüzden Kareler

<p align="center">
  <img src="docs/screenshots/calisma-alani-rag.png" alt="Okuma Çalışma Alanı ve Kanıt Balonlu RAG Asistanı" width="100%">
  <br>
  <em>Okuma Çalışma Alanı: Piksel keskinliğinde PDF sunumu, tıklanabilir sayfa referansları ve anlık <b>Kanıt Önizleme</b> balonu</em>
</p>

| Editoryal Kütüphane Vitrini ("Kâğıt ve Mürekkep") | Gece Okuma Yüzeyi ve İçindekiler Çekmecesi |
| :---: | :---: |
| <img src="docs/screenshots/kutuphane-vitrin.png" alt="Dijital Kütüphane Vitrin Arayüzü" width="100%"> | <img src="docs/screenshots/gece-okuma-yuzeyi.png" alt="Gece Okuma Yüzeyi ve İçindekiler" width="100%"> |

---

## Bir Bakışta Dijital Kütüphane

| Temel İlke | Mimari Yaklaşım |
| :--- | :--- |
| **%100 Yerel Veri ve Arayüz** | Kitaplarınız, kapak görselleriniz, vurgularınız, notlarınız ve SQLite veritabanınız yalnızca yerel `veriler/` dizininde tutulur. `pdf.js`, `marked`, `DOMPurify`, `xlsx`, Font Awesome ve yazı tipleri `static/vendor/` altında yerel olarak sunulur; harici CDN isteği veya telemetri yoktur. |
| **Hibrit Yapay Zeka (Bulut + Çevrimdışı)** | İster **Google Gemini Cascade** (ücretsiz katman dostu, 5 kademeli otomatik model yedekleme zinciri) ister **Ollama / LM Studio** (OpenAI uyumlu yerel modeller) ile tamamen çevrimdışı çalışır. |
| **Sıfır Kota Tüketen Milisaniyelik Arama** | Ağır harici vektör veritabanları yerine **SQLite FTS5 (`unicode61` + BM25)** üzerinde önek eşleştirme (`*`), Türkçe çekim ekleri için 5 karakterlik kök-önek yedeği ve metaveri aramaları için `TR_LOWER` kullanarak sıfır API maliyetiyle sayfa bazlı derin arama ve RAG sunar. |
| **"Kâğıt ve Mürekkep" Editoryal Arayüz** | Koyu SaaS panelleri yerine sıcak kâğıt dokusu, dört farklı okuma yüzeyi (*Gündüz, Sepya, E-Ink, Gece*) ve harici JS framework'ü olmadan 60 FPS GPU kompozitör katmanında çalışan akıcı okuma deneyimi sağlar. |

---

<a id="özellikler"></a>
## Öne Çıkan Özellikler

### 1. Okuma, Seslendirme ve Araştırma Çalışma Alanı (Workspace)
- **Dört Farklı Okuma Yüzeyi:** *Gündüz*, *Sepya*, *E-Ink* ve *Gece* modlarıyla uzun süreli okumada göz yorgunluğunu azaltan kontrast dengesi; `O(log N)` sanal sayfa işleme ile yüzlerce sayfalık PDF'lerde 60 FPS kaydırma.
- **Doğal Sinirsel Seslendirme (Neural TTS + 60 FPS Karaoke):** Microsoft `edge-tts` (doğal Türkçe sesler) ile kitapları sesli dinleme ve okunan kelimeyi/cümleyi eşzamanlı vurgulayan canlı karaoke takibi *(ses sentezi için internet ve Microsoft sunucularına bağlanır)*.
- **Taranmış PDF'ler İçin Görünmez OCR Katmanı:** Salt görüntüden oluşan taranmış PDF sayfalarını `pypdfium2` + **Tesseract OCR (`tur` + `eng`)** ile işleyerek piksel hizalı, seçilebilir ve aranabilir görünmez metin katmanı üretimi.
- **Zengin EPUB & PDF Araçları:** EPUB içi etkileşimli dipnot önizleme balonları, gömülü görsel büyütme, editoryal `Aa` tipografi ayarları, görsel sayfa şeridi (*Filmstrip*), yer imleri, otomatik İçindekiler (*TOC*) ve PDF sayfa sapması (*offset*) çözümleme.
- **Vurgulama ve Koordinatlı Notlar:** Metin seçerek dört farklı renkte vurgu ekleme, sayfa bazlı araştırma notu alma ve tek tıkla ilgili cümleye geri dönme.

### 2. Hibrit Yapay Zeka, Kanıtlı RAG ve Bilişsel Hafıza
- **Doğrulanabilir Kanıt Balonlu Sohbet (True SSE Streaming):** Kitap içi AI asistanında kelime kelime canlı yanıt akışı ve her bilginin hangi sayfadan alındığını gösteren tıklanabilir sayfa referans balonları.
- **5 Kademeli Gemini Cascade Motoru:** Modeller (`gemini-3.8-flash` → `3.7-flash` → `3.6-flash` → `3.5-flash` → `3.5-flash-lite`) arasında anlık RPM/TPM/RPD takibi ve HTTP 429 kota aşımlarında otomatik geçiş.
- **FSRS v5 Aktif Hatırlama Stüdyosu:** Kitap içi vurgu ve notlardan *Free Spaced Repetition Scheduler (FSRS v5)* algoritmasıyla kişiselleştirilmiş hafıza kartları ve günlük tekrar stüdyosu.
- **Tek Geçişli Kataloglama & Anında Erişim:** Yüklenen eserlerden başlık, yazar, 16 standart kategori, anahtar kavramlar, kapak görseli ve akademik özet üretimi; kitap menüde anında açılabilirken arka planda sessiz FTS5 indeksleme.

### 3. Cihazlar Arası Ekosistem ve Çevrimdışı Önbellek
- **OPDS 1.2 Kablosuz Katalog (`/opds`):** KOReader, Moon+ Reader, Apple Books ve uyumlu tüm e-kitap okuyucular için standart kablosuz katalog beslemesi.
- **QR Kod ile Mobil Handoff:** Bilgisayarda okuduğunuz kitabın tam sayfa konumunu dinamik QR kod ile aynı Wi-Fi ağındaki telefonunuza aktarıp kesintisiz devam etme.
- **Tarayıcı İçi Çevrimdışı Önbellek (`IndexedDB`) & PWA:** Seçilen kitapları ve katalog listesini şifreleme olmadan tarayıcının yerel `IndexedDB` deposunda önbelleğe alarak sunucu veya internet bağlantısı yokken de okuma ve ilerleme takibi sağlar; yüklenebilir PWA (`static/sw.js`).
- **Yerel Masaüstü Uygulaması Kabuğu:** İsteğe bağlı **PyWebView + Pystray** desteğiyle sistem tepsisine yerleşen bağımsız masaüstü penceresi (`desktop_shell.py`).

### 4. Otomasyon, Arşiv Sağlığı ve PKM Dışa Aktarma
- **Görev Kuyruğu & Canlı İşlem Merkezi:** Yükleme ve analiz işleri için `asyncio.Queue` + `ThreadPoolExecutor` tabanlı sıralı görev kuyruğu (`TaskQueue`), başlangıçtaki yetim iş taraması için SQLite `durable_jobs` (`DurableTaskQueue`) altyapısı ve WebSocket (`/ws`) üzerinden canlı ilerleme/terminal log akışı.
- **Gölge Kütüphaneci (Watchfolder) & Klasör Eşitleme:** Belirlenen klasöre düşen yeni PDF, EPUB ve TXT dosyalarını otomatik algılayıp analiz kuyruğuna alma.
- **Artımlı Telegram Senkronizasyonu:** Telethon aracılığıyla *Kaydedilen Mesajlar* veya seçili kanallardan yalnızca son senkronizasyondan sonra eklenen yeni kitapları indirme.
  > **Not (Oturum Güvenliği ve Kullanım Sınırı):** Telegram bağlantısı kurulduğunda üretilen `veriler/telegram.session` dosyası hesabınıza ait aktif oturum anahtarını içerir; bu dosya kimseyle paylaşılmamalı ve herkese açık ortamlara yüklenmemelidir. Aktarım özelliği yalnızca kullanıcının kendi kişisel belgeleri veya kullanım/indirme iznine sahip olduğu içeriklerle sınırlıdır.
- **Mükerrer Eser Avcısı & PDF Optimize Edici:** SHA-256 dosya özeti ve başlık/yazar benzerliği ile çift kopya tespiti; büyük PDF'ler için yerel sıkıştırma.
- **Taşınabilir Yedekleme & PKM Entegrasyonu:** Veritabanı, ayarlar ve kitaplar için tek tıkla tam ZIP yedeği **dışa aktarma** *(geri yükleme uygulama kapalıyken arşivi `veriler/` dizinine açarak elle yapılır)*; notları **Obsidian** (`.md`), **Anki** (`.tsv`) ve **BibTeX** (`.bib`) formatlarında dışa aktarma.

### Gizlilik ve Harici Ağ Bağlantıları
Uygulamanın web arayüzü (`pdf.js`, `marked`, `DOMPurify`, `xlsx`, Font Awesome ve tüm yazı tipleri), kütüphane depolaması, FTS5 arama, OCR ve FSRS modülleri **tamamen yereldir ve harici CDN isteği yapmaz**. Yalnızca aşağıdaki isteğe bağlı özellikler kullanıldığında ilgili harici servislere ağ isteği gider:
- **Sesli Okuma (`edge-tts`):** Ses sentezi sırasında okunan sayfa/cümle metni **Microsoft** Edge TTS sunucularına gönderilir.
- **Google Gemini (Bulut AI):** Sağlayıcı olarak Gemini seçildiğinde yalnızca analiz edilen ilk sayfalar (veya taranmış PDF önizlemesi), ilgili RAG pasajları ve sohbet istemleri **Google** sunucularına gönderilir. Tamamen çevrimdışı AI için **Ollama / LM Studio** kullanabilirsiniz.
- **Telegram Senkronizasyonu (`telethon`):** Yalnızca kullanıcı oturum açıp senkronizasyonu başlattığında **Telegram** sunucularına bağlanır.

### Deneysel API
Aşağıdaki arka uç modülleri REST uç noktaları (`/docs` OpenAPI arayüzü) olarak kod tabanında yer almakta olup web arayüzüne henüz bağlanmamıştır:
- **Bilgi Grafiği (`knowledge_graph` — `/api/graph/*`):** SQLite özyinelemeli CTE tabanlı varlık ve kavram ilişkileri sorgulama uç noktaları.
- **Çoklu Ajan Münazarası (`multi_agent_debate` — `/api/debate`):** İki veya daha fazla eseri sayfa referanslarıyla karşılaştıran diyalektik tartışma uç noktası.
- **Keşif Motoru (`serendipity_engine` — `/api/books/{file_hash}/serendipity`):** Seçili metinle kütüphanedeki diğer eserler ve notlar arasındaki bağlantıları bulan uç nokta.

---

<a id="kurulum"></a>
## Kurulum ve Hızlı Başlangıç

### Sistem Gereksinimleri

| Bileşen | Durum | Açıklama |
| :--- | :---: | :--- |
| **Python 3.10 – 3.13** | **Zorunlu** | Windows, macOS (Apple Silicon & Intel) ve Linux desteklenir *(Docker kurulumunda gerekmez)*. |
| **Tesseract OCR (`tur` + `eng`)** | İsteğe Bağlı | Yalnızca taranmış (metin katmanı olmayan salt resim) PDF'lerde OCR için kullanılır. |
| **Poppler (`pdftoppm`)** | İsteğe Bağlı | Dahili `pypdfium2` motoruna ek yedek PDF görsel işleyici olarak kullanılır. |
| **PyWebView + Pystray** | İsteğe Bağlı | Tarayıcı yerine sistem tepsili yerel masaüstü penceresi (`desktop_shell.py`) için kullanılır. |

---

### Seçenek 1: Tek Tıkla / Tek Komutla Kurulum (Önerilen)

#### Windows (`BASLAT.bat`)
1. Python 3.10+ kurulu değilse [python.org/downloads](https://www.python.org/downloads/) adresinden kurarken en alttaki **`[X] Add python.exe to PATH`** kutucuğunu işaretleyin.
2. Proje klasöründeki **`BASLAT.bat`** dosyasına çift tıklayın.
   - Python 3.10+ sürümünü doğrular; proje klasöründe `.venv` yoksa OneDrive ve Türkçe karakter sorunlarını önlemek için `%USERPROFILE%\.dijital_kutuphane_venv` altında izole sanal ortamı hazırlar (`.venv` mevcutsa doğrudan onu kullanır), `requirements.txt` paketlerini kurar, kriptografik `.env` dosyasını üretir ve `http://localhost:8000` adresini tarayıcınızda otomatik açar.

> [!TIP]
> **Windows'ta Tesseract OCR ve Poppler Dahil Tam Kurulum:**  
> Taranmış PDF'ler için Tesseract OCR (Türkçe dil paketiyle) ve Poppler'ı da tek seferde otomatik kurmak isterseniz PowerShell'de şu komutu çalıştırabilirsiniz:
> ```powershell
> powershell -ExecutionPolicy Bypass -File .\docs\alternatif_kurulum\kurulum.ps1
> ```

#### macOS ve Linux (`baslat.sh`)
Terminali proje dizininde açıp aşağıdaki iki satırı çalıştırın:

```bash
chmod +x baslat.sh
./baslat.sh
```
*(Varsayılan olarak `~/.dijital_kutuphane_venv` dizinini kullanır; proje içinde `./.venv` zaten mevcutsa onu algılayıp kullanır. `docs/alternatif_kurulum/kurulum.ps1` ve `install.sh` betikleri de `.venv` oluşturur.)*

> [!TIP]
> **macOS ve Linux İçin OCR Bileşenleri (İsteğe Bağlı):**  
> Taranmış PDF'lerde görünmez metin katmanı üretimi için Tesseract ve Poppler'ı paket yöneticinizle (veya `./docs/alternatif_kurulum/install.sh` betiğiyle) kurabilirsiniz:
> - **macOS (Homebrew):** `brew install tesseract tesseract-lang poppler`
> - **Ubuntu / Debian:** `sudo apt update && sudo apt install -y python3-venv tesseract-ocr tesseract-ocr-tur tesseract-ocr-eng poppler-utils`
> - **Fedora / RHEL:** `sudo dnf install -y tesseract tesseract-langpack-tur tesseract-langpack-eng poppler-utils`
>
> *Uygulama `/opt/homebrew/bin/tesseract`, `/usr/local/bin/tesseract` ve standart Windows/Linux kurulum yollarını otomatik olarak algılar.*

---

### Seçenek 2: Docker / Docker Compose (Sunucu ve NAS Kurulumu)

Docker imajı Python 3.12, Poppler ve Tesseract OCR (`tur` + `eng`) bileşenleri hazır kurulu ve `appuser` (`UID:GID 1000:1000`, root olmayan kullanıcı) yetkisiyle gelir.

```bash
cp .env.example .env
# Linux sunucularda host bind mount izinleri için (appuser UID 1000):
mkdir -p veriler && sudo chown -R 1000:1000 veriler
# ÖNEMLİ: Docker ağ köprüsü dış erişim sayıldığı için .env içinde güçlü bir ACCESS_PASSWORD tanımlayın!
docker compose up -d --build
```
*(Not: `docker-compose.yml` içindeki isteğe bağlı `env_file` (`required: false`) tanımı **Docker Compose v2.24.0+** gerektirir; daha eski Compose sürümlerinde yukarıdaki `cp .env.example .env` adımını mutlaka uygulayın.)*

Tek komutla doğrudan çalıştırmak isterseniz:
```bash
docker build -t dijital-kutuphane .
docker run -d --name dijital-kutuphane -p 8000:8000 \
  -v "$(pwd)/veriler:/app/veriler" \
  -e ACCESS_PASSWORD="guclu_parolanizi_buraya_yazin" \
  dijital-kutuphane
```

Sunucu hazır olduğunda `http://localhost:8000` adresinden erişebilirsiniz (`/health` uç noktası konteyner sağlık kontrolünü sağlar; tüm veriler `./veriler` dizininde kalıcı olarak saklanır).

---

### Seçenek 3: Standart Manuel Python Kurulumu

```bash
git clone https://github.com/fatih1enes/Dijital-kutuphanen.git
cd Dijital-kutuphanen

python3 -m venv .venv
source .venv/bin/activate          # Windows (CMD): .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
python main.py
```

---

### Seçenek 4: Masaüstü Uygulaması Modu ve Taşınabilir Paketleme

Tarayıcı sekmesi yerine sistem tepsisi (System Tray) destekli yerel masaüstü penceresinde çalıştırmak için:
```bash
pip install -e ".[desktop]"
python desktop_shell.py
```

PyInstaller ile bağımsız klasör dağıtımı (`dist/DijitalKutuphane`) üretmek için:
```bash
pip install pyinstaller
pyinstaller DijitalKutuphane.spec
```

---

### İlk Açılışta 3 Hızlı Adım
1. Tarayıcınızda **`http://localhost:8000`** adresini açın.
2. Sağ üstteki **⚙️ Ayarlar** menüsünden ücretsiz bir **[Google Gemini API Anahtarı](https://aistudio.google.com/)** girin veya yerel **Ollama / LM Studio** sunucunuzu seçin.
3. İlk PDF, EPUB veya TXT dosyanızı ekrana sürükleyip bırakın *(telefon veya OPDS e-okuyucu bağlantısı kullanacaksanız **Ayarlar > Güvenlik & Telefon** sekmesinden bir erişim şifresi belirleyin)*.

---

<a id="yapılandırma"></a>
## Yapılandırma ve Güvenlik Mimarisi

Dijital Kütüphane, yerel kullanımda sıfır sürtünme sağlarken ağ erişiminde varsayılan olarak kapalı (**fail-closed**) güvenlik modeli uygular:

- **Yerel Sıfır-Ayar Modu (`ACCESS_PASSWORD` boş):** Uygulama yalnızca fiziksel `localhost` (`127.0.0.1` / `::1`) soketinden gelen isteklere izin verir (`TRUST_PROXY=True` açıkça belirtilmedikçe `X-Forwarded-For` başlık sahteciliğini yoksayar). Yerel ağdan veya dışarıdan gelen tüm istekler `403 Forbidden` ile reddedilir.
- **Parola Korumalı Ağ / Docker Modu (`ACCESS_PASSWORD` tanımlı):** İmzalı oturum çerezleri (`SESSION_SECRET` + `boot_id`), 7 günlük oturum süresi, IP bazlı brute-force kilidi (`5` hatalı denemede `10` dakika kilit), `ALLOWED_ORIGINS` doğrulaması, `defusedxml` ayrıştırma ve sıkı dizin dışına çıkma (*path traversal*) korumaları devrededir.

Tüm ortam değişkenleri [`.env.example`](.env.example) dosyasında belgelenmiştir:

| Değişken | Açıklama | Varsayılan |
| :--- | :--- | :--- |
| `PORT` / `HOST` | Dinlenen port ve ağ arayüzü | `8000` / `0.0.0.0` |
| `ACCESS_PASSWORD` | Kütüphane giriş parolası (**Docker, LAN, Mobil QR ve OPDS için zorunlu**) | Boş *(yalnızca `localhost` erişebilir)* |
| `SESSION_SECRET` | Oturum çerezi imzalama anahtarı *(boşsa `veriler/.session_secret` içinde 64 kr. üretilir)* | Otomatik üretilir |
| `ADMIN_TOKEN` | Otomasyon / API istemcileri için opsiyonel `X-Admin-Token` anahtarı | Boş |
| `GEMINI_API_KEY` | Google Gemini bulut AI anahtarı *(Ayarlar menüsünden de tanımlanabilir)* | Boş |
| `ALLOWED_ORIGINS` | CORS ve WebSocket için izinli kaynak adresler | `http://127.0.0.1:8000,http://localhost:8000,http://[::1]:8000` |
| `COOKIE_SECURE` | HTTPS arkasında çalıştırırken `Secure` çerez bayrağı (`1` / `0`) | `0` |
| `TRUST_PROXY` | Nginx, Caddy, Traefik veya Cloudflare arkasında `X-Forwarded-For` güveni | `False` |
| `TRUSTED_PROXY_IPS` | `X-Forwarded-For` okunacak güvenilir proxy IP/CIDR listesi *(Docker örneği: `127.0.0.1,::1,172.16.0.0/12`)* | `127.0.0.1,::1` |
| `ALLOW_UNPROTECTED_REMOTE_ACCESS` | Ağ erişimini bilerek şifresiz açma (**önerilmez**) | `False` |
| `MAX_UPLOAD_MB` | Maksimum kitap yükleme boyutu (MB) | `250` |
| `MAX_CONCURRENT_TASKS` | Eşzamanlı arka plan analiz işçisi sayısı | `1` |
| `TELEGRAM_API_ID` / `TELEGRAM_API_HASH` | Telethon ile Telegram kitap senkronizasyonu kimlik bilgileri | Boş |
| `LOG_LEVEL` | Günlükleme seviyesi (`DEBUG`, `INFO`, `WARNING`, `ERROR`) | `INFO` |

> [!WARNING]
> **Ters Proxy Güvenlik Notu:** Aynı makinede (`127.0.0.1`) Nginx/Caddy/Cloudflare Tunnel gibi bir ters proxy kullanırken `TRUST_PROXY=False` bırakırsanız uygulama proxy bağlantısını yerel soket sanıp şifresiz tam erişim verebilir. Ters proxy arkasında mutlaka `ACCESS_PASSWORD` belirleyin, `TRUST_PROXY=True` yapın ve proxy ayrı bir Docker konteynerindeyse `TRUSTED_PROXY_IPS=127.0.0.1,::1,172.16.0.0/12` şeklinde proxy ağını ekleyin.

---

<a id="architecture"></a>
## Sistem Mimarisi / Architecture

```mermaid
flowchart TD
    subgraph Clients["İstemciler ve Erişim Yüzeyleri"]
        WEB["Editoryal Web Arayüzü ve PWA (Kâğıt ve Mürekkep)"]
        VAULT["Tarayıcı İçi Çevrimdışı Önbellek (IndexedDB)"]
        DESKTOP["Masaüstü Kabuğu (PyWebView + Pystray)"]
        OPDS_CLIENTS["E-Okuyucular (KOReader, Moon+ Reader, Apple Books)"]
        MOBILE_QR["Mobil Cihazlar (QR Kod Handoff)"]
    end

    subgraph Gateway["FastAPI Ağ Geçidi ve Güvenlik Katmanı"]
        ROUTER["FastAPI Router Katmanı ve Statik / Jinja2 Sunumu"]
        SECURITY["Güvenlik (Localhost Guard, Session, Brute-Force Kilidi, Origin)"]
        OPDS_FEED["OPDS 1.2 Katalog Beslemesi (/opds)"]
        WS_SYNC["WebSocket Canlı İşlem ve Log Merkezi (/ws)"]
    end

    subgraph CoreServices["Çekirdek Servisler ve Görev Kuyruğu"]
        QUEUE["TaskQueue (asyncio.Queue + ThreadPoolExecutor) & Event Bus"]
        WORKSPACE["Okuma Yüzeyleri, FSRS v5 Stüdyosu ve Sinirsel TTS"]
        DOC_PROC["Belge ve Görünmez OCR Motoru (pypdfium2, pdfplumber, Tesseract)"]
        AUTOMATION["Watchfolder, Telegram Sync, Mükerrer Avcısı, PDF Sıkıştırma, PKM"]
    end

    subgraph Intelligence["Hibrit Zeka ve Tam Metin RAG Katmanı"]
        CASCADE["Gemini Cascade (5 Kademeli Model Zinciri + 429 Toleransı)"]
        LOCAL_LLM["Yerel LLM (Ollama / LM Studio — OpenAI Uyumlu)"]
        SEARCH_RAG["SQLite FTS5 BM25 Arama ve Kanıtlı RAG"]
    end

    subgraph Storage["Yerel Kalıcı Depolama (veriler/)"]
        DB[("SQLite Veritabanı (WAL Modu + FTS5 unicode61)")]
        FILES[("Yerel Arşiv (Kitaplar, Kapaklar, Tam Metin Önbelleği)")]
    end

    WEB <--> VAULT
    WEB --> ROUTER
    DESKTOP --> ROUTER
    MOBILE_QR --> ROUTER
    OPDS_CLIENTS --> OPDS_FEED

    ROUTER --> SECURITY
    OPDS_FEED --> SECURITY

    SECURITY --> QUEUE
    SECURITY --> WORKSPACE
    SECURITY --> AUTOMATION
    SECURITY --> WS_SYNC

    QUEUE --> DOC_PROC
    DOC_PROC --> CASCADE
    DOC_PROC --> LOCAL_LLM
    WORKSPACE --> SEARCH_RAG
    SEARCH_RAG --> CASCADE
    SEARCH_RAG --> LOCAL_LLM

    WORKSPACE --> DB
    SEARCH_RAG --> DB
    QUEUE --> DB
    AUTOMATION --> DB
    AUTOMATION --> FILES
    DOC_PROC --> FILES
    DOC_PROC --> DB
    OPDS_FEED --> DB
```

---

<a id="project-structure"></a>
## Proje Yapısı / Project Structure

```text
.
├── main.py                      # FastAPI sunucu giriş noktası ve yerel ağ başlangıç özeti
├── desktop_shell.py             # İsteğe bağlı PyWebView + Pystray masaüstü uygulaması kabuğu
├── BASLAT.bat                   # Windows tek tıkla kurulum ve başlatma betiği
├── baslat.sh                    # macOS ve Linux tek komutla kurulum ve başlatma betiği
├── Dockerfile & docker-compose.yml
├── DijitalKutuphane.spec        # PyInstaller bağımsız klasör dağıtımı yapılandırması
├── pyproject.toml               # Paket tanımı, bağımlılıklar ve ruff / black / mypy / pytest ayarları
├── requirements.txt             # Çalışma zamanı Python bağımlılıkları
├── requirements-dev.txt         # Geliştirme ve test bağımlılıkları
├── .env.example & config.json.example
├── KULLANIM_KILAVUZU.md         # Adım adım son kullanıcı kurulum ve kullanım kılavuzu
│
├── app/
│   ├── main.py                  # Uygulama yaşam döngüsü (lifespan), güvenlik katmanları, /ws, /health
│   ├── config.py & constants.py # Ortam değişkenleri, sınırlar, yol çözümleme ve Tesseract algılama
│   ├── database.py & models.py  # SQLite WAL şeması, şema göçleri (migrations), FTS5 ve Pydantic modelleri
│   ├── auth.py                  # Soket bazlı localhost doğrulaması, oturum yönetimi ve brute-force koruması
│   ├── ai_router.py & prompts.py
│   ├── durable_queue.py, task_queue.py, tasks.py, event_bus.py, websocket.py
│   ├── pdf.py & epub.py         # PDF/EPUB metin, kapak, yapı ve OCR işleme
│   ├── repositories/            # document_repository.py (veri erişim katmanı)
│   ├── routers/                 # auth, books, chat, collections, debate, opds,
│   │                            # settings, srs, tasks, telegram, tts
│   └── services/                # ai_service, cascade_manager, chunking_service, fsrs_service,
│                                # handoff_service, hybrid_search, knowledge_graph,
│                                # multi_agent_debate, ocr_layer_service, pdf_compressor,
│                                # pkm_exporter, serendipity_engine, session_manager,
│                                # smart_collections, telegram_service, toc_service,
│                                # tts_service, watchfolder_service
│
├── templates/                   # Jinja2 şablonları (kutuphane.html, login.html)
├── static/
│   ├── manifest.json & sw.js    # PWA manifest ve önbellek sürümlemeli Service Worker
│   ├── css/                     # @layer a11y, legacy, tokens, design, motion (şablonlarda tanımlı; app.css referans)
│   ├── vendor/                  # Yerelleştirilmiş kütüphaneler (pdf.js, marked, dompurify, xlsx, Font Awesome, yazı tipleri)
│   └── js/                      # Framework'süz 18 modül: api, state, app, motion, websocket,
│                                # offline_vault, ui_*, workspace_* (renderer, search, chat, tts, selection)
│
├── docs/
│   ├── alternatif_kurulum/      # kurulum.ps1 (Windows) ve install.sh (macOS/Linux) tam kurulum betikleri
│   └── CHANGELOG.md, CONTRIBUTING.md, SECURITY.md, CODE_OF_CONDUCT.md, MOTION_NOTES.md
└── tests/                       # 30+ Pytest birim, API, güvenlik denetimi, RAG, OPDS ve E2E okuyucu testi
```

---

<a id="development"></a>
## Geliştirme ve Test / Development & Testing

### Geliştirici Ortamı Kurulumu
```bash
python3 -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
pip install -e .
```

### Kod Kalitesi ve Test Paketi
CI iş akışı ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)), her değişiklikte Python 3.10–3.13 matrisinde (Ubuntu ve Windows) `ruff` ve `pytest` kontrollerini çalıştırır:

```bash
# Kod kalitesi ve stil denetimi
ruff check .

# Tüm birim, entegrasyon ve güvenlik testleri
pytest -v tests/
```

### Frontend Mimarisi Kuralları
- Harici bundler, CDN isteği veya JS framework'ü kullanılmaz; [`templates/kutuphane.html`](templates/kutuphane.html) ve [`templates/login.html`](templates/login.html) içinde paralel yükleme için `<style>@layer a11y, legacy, tokens, design, motion;</style>` satır içi tanımlanır ve `style.css`, `tokens.css`, `design.css`, `motion.css` doğrudan `<link>` ile yüklenir (`a11y` ilk sıradadır, böylece `prefers-reduced-motion` içindeki `!important` kuralları sonraki tüm katmanlara üstün gelir; [`static/css/app.css`](static/css/app.css) aynı sıranın referans giriş dosyasıdır).
- 60 FPS akıcılık için animasyonlar yalnızca GPU kompozitör özellikleri (`transform` ve `opacity`) üzerinden yürütülür; ayrıntılar için [`docs/MOTION_NOTES.md`](docs/MOTION_NOTES.md) belgesini inceleyin.
- Statik CSS, JS veya `static/vendor/` varlıklarında değişiklik yaptığınızda PWA önbelleğinin yenilenmesi için [`templates/kutuphane.html`](templates/kutuphane.html), [`templates/login.html`](templates/login.html), [`static/css/app.css`](static/css/app.css), [`static/js/workspace_state.js`](static/js/workspace_state.js), [`static/js/ui_logs.js`](static/js/ui_logs.js) ve [`static/sw.js`](static/sw.js) içindeki `?v=` / `CACHE_NAME` sürüm etiketini birlikte güncelleyin.

---

<a id="english"></a>
## English

### Overview

**Dijital Kütüphane** is a local-first, privacy-focused personal digital library and AI research workspace built with **FastAPI**, **SQLite (WAL + FTS5)**, and a dependency-free editorial **"Paper & Ink"** frontend. Every book, cover, highlight, note, flashcard, and index stays in your local `veriler/` directory, and all frontend assets (`pdf.js`, `marked`, `DOMPurify`, `xlsx`, Font Awesome, and self-hosted fonts) are vendored under `static/vendor/` with zero third-party CDN requests.

### Key Capabilities

- **Adaptive Reading Surfaces & 60 FPS Virtual Reader**: *Day*, *Sepia*, *E-Ink*, and *Night* reading modes; `O(log N)` virtual page culling; rich EPUB typography with interactive footnote popovers; visual thumbnail filmstrip, bookmarks, automatic PDF TOC extraction, and page-offset resolution.
- **Natural Neural TTS + Live Karaoke**: Built-in Microsoft `edge-tts` narration with synchronized word- and sentence-level karaoke highlighting *(requires internet access to Microsoft speech servers)*.
- **Invisible OCR Layer for Scanned PDFs**: Word-level bounding-box OCR (`pypdfium2` + Tesseract `tur` + `eng`) turning image-only scanned PDFs into selectable, searchable documents.
- **Zero-Quota FTS5 BM25 RAG & Verifiable Citations**: Fast page-level lexical search (`SQLite FTS5 unicode61 + BM25` with `*` prefix matching and 5-character stem-prefix fallback, plus `TR_LOWER` metadata search) paired with **Google Gemini Cascade** (5-tier model fallback chain with rate-limit recovery) or fully offline **Ollama / LM Studio** models, real SSE token streaming, and clickable page citation badges.
- **FSRS v5 Active Recall Studio**: Spaced-repetition flashcards generated directly from your book highlights and annotations using the *Free Spaced Repetition Scheduler (FSRS v5)* algorithm.
- **Cross-Device & Offline Ecosystem**: Standard **OPDS 1.2** catalog feed (`/opds`) for KOReader, Moon+ Reader, and Apple Books; instant **QR-Code Mobile Handoff**; plain browser-side **IndexedDB offline book cache** + installable PWA; optional **PyWebView + Pystray** native desktop shell.
- **Automation, Hygiene & PKM**: Sequential `TaskQueue` (`asyncio.Queue` + `ThreadPoolExecutor`) with live WebSocket operations center (`/ws`) alongside SQLite `durable_jobs` (`DurableTaskQueue`) orphan tracking, Watchfolder auto-import, incremental Telethon Telegram sync, SHA-256 duplicate book hunter, local PDF compression, one-click portable ZIP export *(manual extract into `veriler/` to restore)*, and **Obsidian (`.md`) / Anki (`.tsv`) / BibTeX (`.bib`)** exports.

### Experimental API

The following backend services are exposed as REST endpoints (`/docs`) with test coverage, but are not yet wired into the web UI:
- **Knowledge Graph (`knowledge_graph` — `/api/graph/*`)**, **Multi-Agent Debate (`multi_agent_debate` — `/api/debate`)**, and **Serendipity Engine (`serendipity_engine` — `/api/books/{file_hash}/serendipity`)**.

### Quick Start

1. **Windows (One-Click)**: Install Python 3.10+ (*with `Add python.exe to PATH` checked*) and double-click **`BASLAT.bat`** *(creates `%USERPROFILE%\.dijital_kutuphane_venv` unless `.venv` exists)*.
2. **macOS & Linux (One-Command)**:
   ```bash
   chmod +x baslat.sh
   ./baslat.sh
   ```
   *(Uses `~/.dijital_kutuphane_venv` unless `./.venv` already exists. Optional OCR tools — macOS: `brew install tesseract tesseract-lang poppler` · Ubuntu/Debian: `sudo apt install -y python3-venv tesseract-ocr tesseract-ocr-tur tesseract-ocr-eng poppler-utils`)*
3. **Docker Compose (Servers & NAS)**:
   ```bash
   cp .env.example .env
   # On Linux, ensure bind-mount ownership matches container appuser (UID 1000):
   mkdir -p veriler && sudo chown -R 1000:1000 veriler
   # Set a strong ACCESS_PASSWORD in .env (required for non-localhost / Docker connections)
   docker compose up -d --build
   ```
   *(Requires Docker Compose v2.24.0+ for `env_file` `required: false`, or create `.env` first as shown above.)*
4. **Optional Native Desktop Window**:
   ```bash
   pip install -e ".[desktop]"
   python desktop_shell.py
   ```

### Security & External Network Privacy

When `ACCESS_PASSWORD` is empty, the server strictly permits physical loopback (`127.0.0.1` / `::1`) socket connections and rejects LAN/remote requests with `403`. Setting `ACCESS_PASSWORD` (via `.env` or *Settings > Security & Phone* in the web UI) enables signed `boot_id` session cookies, brute-force IP lockouts, and secure access across Docker, mobile QR handoff, and OPDS e-readers. Behind a reverse proxy, always set `ACCESS_PASSWORD`, enable `TRUST_PROXY=True` (leaving it `False` on a same-host proxy exposes loopback trust), and list container/proxy CIDRs in `TRUSTED_PROXY_IPS` (e.g. `127.0.0.1,::1,172.16.0.0/12`).

External network calls happen only for explicitly invoked cloud features: **Neural TTS (`edge-tts`)** sends spoken text to **Microsoft** speech servers, **Google Gemini** sends analyzed document excerpts/prompts to **Google** APIs (switch to **Ollama / LM Studio** for 100% offline AI), and **Telegram sync** connects to **Telegram** servers (never share `veriler/telegram.session`, and use it strictly for your own or permitted content).

---

## Belgeler ve Topluluk / Documentation & Community

- [📖 Kapsamlı Kullanım ve Kurulum Kılavuzu (`KULLANIM_KILAVUZU.md`)](KULLANIM_KILAVUZU.md)
- [🎞️ Hareket Dili ve Frontend Notları (`docs/MOTION_NOTES.md`)](docs/MOTION_NOTES.md)
- [🤝 Katkı Rehberi (`docs/CONTRIBUTING.md`)](docs/CONTRIBUTING.md)
- [🛡️ Güvenlik Politikası (`docs/SECURITY.md`)](docs/SECURITY.md)
- [📜 Değişiklik Günlüğü (`docs/CHANGELOG.md`)](docs/CHANGELOG.md)
- [⚖️ Davranış Kuralları (`docs/CODE_OF_CONDUCT.md`)](docs/CODE_OF_CONDUCT.md)

## Lisans / License

Bu proje MIT Lisansı ile lisanslanmıştır — ayrıntılar için [LICENSE](LICENSE) dosyasına bakabilirsiniz.
