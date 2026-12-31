# Dijital Kütüphane

[![CI](https://github.com/fatih1enes/Dijital-kutuphanen/actions/workflows/ci.yml/badge.svg)](https://github.com/fatih1enes/Dijital-kutuphanen/actions/workflows/ci.yml)
[![Docker](https://github.com/fatih1enes/Dijital-kutuphanen/actions/workflows/docker.yml/badge.svg)](https://github.com/fatih1enes/Dijital-kutuphanen/actions/workflows/docker.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Python](https://img.shields.io/badge/Python-3.14-3776AB.svg?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.170%2B-009688.svg?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![SQLite WAL + FTS5](https://img.shields.io/badge/SQLite-WAL%20%2B%20FTS5-003B57.svg?logo=sqlite&logoColor=white)](https://www.sqlite.org/)

**Kitaplarınızı kendi bilgisayarınızda toplayan, okutan ve içinde arama yaptıran kişisel kütüphane.**  
PDF, EPUB ve TXT dosyalarınızı bir araya getirir; altını çizdiğiniz satırları, notlarınızı ve kaldığınız sayfayı hatırlar. İsterseniz yapay zekâ kitapların özetini çıkarır ve sorularınızı sayfa numarası göstererek yanıtlar.

> *A local-first personal library for your PDF, EPUB and TXT books: read, highlight, search inside every page, listen, and ask questions with page citations. Built with FastAPI, SQLite and plain JavaScript. [English](#english)*

[**Özellikler**](#özellikler) · [**Kurulum ve Hızlı Başlangıç**](#kurulum) · [**Yapılandırma ve Güvenlik**](#yapılandırma) · [**Sistem Mimarisi**](#architecture) · [**Proje Yapısı**](#project-structure) · [**Geliştirme ve Test**](#development) · [**📖 Kullanım Kılavuzu**](docs/KULLANIM_KILAVUZU.md) · [**🌐 English**](#english)

---

## Bir Bakışta Dijital Kütüphane

| İlke | Nasıl |
| :--- | :--- |
| **Veriler sizde kalır** | Kitaplar, kapaklar, notlar ve veritabanı yalnızca kendi bilgisayarınızdaki `veriler/` klasöründe durur. Arayüzün bütün dosyaları (`pdf.js`, `marked`, `DOMPurify`, `xlsx`, yazı tipleri) projeyle birlikte gelir; dışarıdan dosya çekilmez, kullanım bilgisi toplanmaz. |
| **Yapay zekâ isteğe bağlıdır** | Anahtar girmeden de kitap ekler, okur, not alır ve arama yaparsınız. İsterseniz **Google Gemini** (ücretsiz anahtar yeter), isterseniz bilgisayarınızda çalışan **Ollama / LM Studio** kullanırsınız. |
| **Arama sayfaların içine bakar** | Arama kutusu kitap adlarıyla birlikte sayfaların metnini de tarar. **SQLite FTS5 (`unicode61` + BM25)** kullanır; Türkçe ekler için kelimenin ilk harflerine göre de eşleştirir. Yapay zekâ kotası harcamaz. |
| **Arayüz bir kütüphane gibidir** | Sıcak kâğıt tonları, kitap kapakları ve sade bir okuma ekranı. JavaScript çatısı kullanılmaz; hareketler yalnızca `transform` ve `opacity` ile yapılır. |

---

<a id="özellikler"></a>
## Öne Çıkan Özellikler

### 1. Okuma, Dinleme ve Not Alma
- **Dört okuma yüzeyi:** *Gündüz*, *Sepya*, *E-Ink* ve *Gece*. Sayfalar ekrana geldikçe çizildiği için yüzlerce sayfalık PDF'ler de akıcı kayar.
- **PDF ve EPUB araçları:** İçindekiler, sayfaların küçük resimleri, yer imleri, kitap içinde arama, iki sayfayı yan yana görme; EPUB'da yazı tipi, satır aralığı ve satır uzunluğu ayarları, dipnot balonları ve resim büyütme.
- **Altını çizme ve notlar:** Seçtiğiniz metni dört renkle çizebilir, yanına not yazabilirsiniz. Notlar listesindeki bir satıra basınca kitapta o yere gidilir.
- **Sesli okuma:** Microsoft `edge-tts` ile doğal Türkçe sesler; okunan cümle ve kelime sayfada işaretlenir *(internet gerektirir)*.
- **Taranmış kitaplar:** Sayfaları fotoğraf olan PDF'lerin yazısını **Tesseract OCR (`tur` + `eng`)** okur; metin seçilebilir ve aranabilir hâle gelir.

### 2. Yapay Zekâ ve Tekrar
- **Kitaba sorun:** Yanıtlar yazıldıkça ekrana gelir. Dayandığı sayfaların numarasına basınca o sayfa açılır.
- **Kitaplığa sorun:** Kitaplığınızın tamamı hakkında soru sorabilirsiniz ("Hangisiyle başlayayım?").
- **Özet ve konular:** Eklenen kitabın adını, yazarını, konusunu (16 standart kategori) ve kısa özetini çıkarır. Kitap bu sırada okunabilir.
- **Yedek modeller:** Gemini'de bir modelin kotası dolduğunda sıradakine geçer (`gemini-3.8-flash` → `3.7-flash` → `3.6-flash` → `3.5-flash` → `3.5-flash-lite`). Sırayı değiştirebilirsiniz.
- **Tekrar kartları:** Çizdiğiniz satırlardan ve notlarınızdan kart hazırlar, *FSRS v5* algoritmasıyla doğru günde önünüze getirir.

### 3. Telefon, E-Okuyucu ve Çevrimdışı Kullanım
- **Telefonda devam edin:** Ekrandaki QR kodu aynı Wi-Fi ağındaki telefonunuzla okutunca kitap kaldığınız sayfadan açılır.
- **OPDS 1.2 kataloğu (`/opds`):** KOReader, Moon+ Reader, Librera ve Thorium Reader gibi OPDS destekleyen uygulamalar kitaplarınızı buradan indirebilir.
- **Çevrimdışı okuma:** Seçtiğiniz kitaplar tarayıcıya kaydedilir (`IndexedDB`, şifrelenmeden); sunucu kapalıyken de okunur. Uygulama telefona ya da bilgisayara yüklenebilir (PWA).
- **Masaüstü penceresi:** Windows kurulum dosyasıyla kendi penceresinde açılır, saatin yanındaki simgeden tarayıcıda da açabilirsiniz. Kaynak koddan `python -m app.desktop` ile çalışır.

### 4. Kitap Ekleme, Bakım ve Dışa Aktarma
- **Toplu ekleme:** Dosyaları sürükleyip bırakın. Açılamayan ya da şifreli dosyalar nedeni söylenerek ayrılır, kitaplığa karışmaz.
- **Klasör izleme:** Seçtiğiniz klasöre (örneğin İndirilenler) düşen kitaplar kendiliğinden eklenir.
- **Telegram'dan alma:** Kayıtlı Mesajlar'daki ya da seçtiğiniz bir kanaldaki yeni kitapları indirir.
  > **Oturum güvenliği ve kullanım sınırı:** Bağlantı kurulunca oluşan `veriler/telegram.session` dosyası hesabınızın oturum anahtarını içerir; kimseyle paylaşmayın, herkese açık bir yere yüklemeyin. Bu özelliği yalnızca kendi belgeleriniz ya da indirme izniniz olan içerikler için kullanın.
- **Çift kitaplar ve küçültme:** Aynı dosya ikinci kez eklenmez. Adı ve yazarı ya da boyutu aynı olan kitaplar ayrıca listelenir. Büyük PDF'ler bilgisayarınızda küçültülebilir.
- **Yedek ve dışa aktarma:** Bütün kitaplık tek bir ZIP olarak iner; şifreler ve anahtarlar yedeğe konmaz *(geri yükleme, uygulama kapalıyken arşivi `veriler/` klasörüne açarak elle yapılır)*. Notlar **Obsidian** (`.md`), **Anki** (`.tsv`) ve **BibTeX** (`.bib`) biçiminde alınabilir.

### Gizlilik ve Harici Ağ Bağlantıları
Uygulamanın web arayüzü (`pdf.js`, `marked`, `DOMPurify`, `xlsx` ve tüm yazı tipleri), kütüphane depolaması, FTS5 arama, OCR ve FSRS modülleri **tamamen yereldir ve harici CDN isteği yapmaz**. Yalnızca aşağıdaki isteğe bağlı özellikler kullanıldığında ilgili harici servislere ağ isteği gider:
- **Sesli Okuma (`edge-tts`):** Ses sentezi sırasında okunan sayfa/cümle metni **Microsoft** Edge TTS sunucularına gönderilir.
- **Google Gemini (Bulut AI):** Sağlayıcı olarak Gemini seçildiğinde yalnızca analiz edilen ilk sayfalar (veya taranmış PDF önizlemesi), ilgili RAG pasajları ve sohbet istemleri **Google** sunucularına gönderilir. Tamamen çevrimdışı AI için **Ollama / LM Studio** kullanabilirsiniz.
- **Telegram Senkronizasyonu (`telethon`):** Yalnızca kullanıcı oturum açıp senkronizasyonu başlattığında **Telegram** sunucularına bağlanır.

### Deneysel API
Aşağıdaki arka uç modülleri REST uç noktaları (tanımları: `/openapi.json`) olarak kod tabanında yer almakta olup web arayüzüne henüz bağlanmamıştır:
- **Bilgi Grafiği (`knowledge_graph` — `/api/graph/*`):** SQLite özyinelemeli CTE tabanlı varlık ve kavram ilişkileri sorgulama uç noktaları.
- **Çoklu Ajan Münazarası (`multi_agent_debate` — `/api/debate`):** İki veya daha fazla eseri sayfa referanslarıyla karşılaştıran diyalektik tartışma uç noktası.
- **Keşif Motoru (`serendipity_engine` — `/api/books/{file_hash}/serendipity`):** Seçili metinle kütüphanedeki diğer eserler ve notlar arasındaki bağlantıları bulan uç nokta.

---

<a id="kurulum"></a>
## Kurulum ve Hızlı Başlangıç

### Sistem Gereksinimleri

| Bileşen | Durum | Açıklama |
| :--- | :---: | :--- |
| **Python 3.14+** | Duruma göre | Windows kurulum dosyasında ve Docker'da gerekmez. Kaynak koddan çalıştırmak için zorunludur; Windows, macOS (Apple Silicon & Intel) ve Linux desteklenir. |
| **Tesseract OCR (`tur` + `eng`)** | İsteğe Bağlı | Yalnızca taranmış (metin katmanı olmayan salt resim) PDF'lerde OCR için kullanılır. |
| **Poppler (`pdftoppm`)** | İsteğe Bağlı | Dahili `pypdfium2` motoruna ek yedek PDF görsel işleyici olarak kullanılır. |
| **PyWebView + Pystray** | İsteğe Bağlı | Tarayıcı yerine kendi penceresinde açılması (`app/desktop.py`) için kullanılır; Windows kurulum dosyasında hazırdır. |

---

### Seçenek 1: Windows Kurulum Dosyası (Önerilen)

[Son sürümün](https://github.com/fatih1enes/Dijital-kutuphanen/releases/latest) altından birini indirin. İkisi de Python ya da başka bir şey kurmanızı gerektirmez:

- **`DijitalKutuphane-Kurulum.exe`** programı kurar, başlat menüsüne ekler. Yönetici izni istemez. Kitaplarınız `%LOCALAPPDATA%\DijitalKutuphane` klasöründe durur; programı güncellemek ya da kaldırmak onlara dokunmaz.
- **`DijitalKutuphane-Tasinabilir.zip`** kurulum istemez. Önce ZIP'i istediğiniz yere (USB bellek de olur) çıkarın, sonra klasördeki `DijitalKutuphane.exe` dosyasını çalıştırın; kitaplar aynı klasörde kalır.

> [!NOTE]
> Program ücretli bir sertifikayla imzalı olmadığı için Windows ilk açılışta "bilgisayarınızı korudu" uyarısı gösterebilir: **Ek bilgi > Yine de çalıştır**. Ağ izni sorusu telefondan okuyabilmeniz içindir; izin vermezseniz program bu bilgisayarda aynen çalışır.

---

### Seçenek 2: Kaynak Koddan Tek Tıkla / Tek Komutla

Önce projeyi indirin: [son sürümün](https://github.com/fatih1enes/Dijital-kutuphanen/releases/latest) altındaki **Source code (zip)** dosyasını indirip bir klasöre açın ya da `git clone` kullanın.

#### Windows (`BASLAT.bat`)
1. Python 3.14+ kurulu değilse [python.org/downloads](https://www.python.org/downloads/) adresinden kurarken en alttaki **`[X] Add python.exe to PATH`** kutucuğunu işaretleyin.
2. Proje klasöründeki **`BASLAT.bat`** dosyasına çift tıklayın.
   - Python 3.14+ sürümünü doğrular; proje klasöründe `.venv` yoksa OneDrive ve Türkçe karakter sorunlarını önlemek için `%USERPROFILE%\.dijital_kutuphane_venv` altında izole sanal ortamı hazırlar (`.venv` mevcutsa doğrudan onu kullanır), `requirements.txt` paketlerini kurar (liste değiştiğinde açılışta kendisi günceller), kriptografik `.env` dosyasını üretir ve `http://localhost:8000` adresini tarayıcınızda otomatik açar.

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

### Seçenek 3: Docker / Docker Compose (Sunucu ve NAS Kurulumu)

Docker imajı Python 3.15, Poppler ve Tesseract OCR (`tur` + `eng`) bileşenleri hazır kurulu ve `appuser` (`UID:GID 1000:1000`, root olmayan kullanıcı) yetkisiyle gelir.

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

### Seçenek 4: Standart Manuel Python Kurulumu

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

### Seçenek 5: Kaynak Koddan Kendi Penceresinde

Tarayıcı sekmesi yerine ayrı bir pencerede çalıştırmak için:
```bash
pip install -e ".[desktop]"
python -m app.desktop
```

Windows kurulum dosyasını ve taşınabilir ZIP'i kendiniz üretmek için ([Inno Setup](https://jrsoftware.org/isdl.php) 6.3+ kurulu olmalı; yoksa yalnızca ZIP üretilir):
```bash
pip install ".[desktop,paketleme]"
python docs/packaging/paketle.py
```
Dosyalar `dist/` klasörüne yazılır. GitHub'da `v1.0.0` gibi bir etiket gönderildiğinde aynı dosyaları `release.yml` üretir, kurup açarak dener ve taslak sürüme ekler.

---

### İlk Açılış
1. Programı açın; kaynak koddan ya da Docker ile çalıştırdıysanız tarayıcınızda **`http://localhost:8000`** adresine gidin.
2. İlk PDF, EPUB veya TXT dosyanızı ekrana sürükleyip bırakın. Hemen okumaya başlayabilirsiniz.
3. Özet ve soru sorma için **Ayarlar > Yapay zekâ** bölümüne ücretsiz bir **[Google Gemini API anahtarı](https://aistudio.google.com/)** girin ya da **Ollama / LM Studio** seçin *(isteğe bağlı)*.
4. Telefon veya e-okuyucu bağlayacaksanız **Ayarlar > Telefon** bölümünden bir giriş şifresi belirleyin *(isteğe bağlı)*.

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
        WEB["Web Arayüzü ve PWA"]
        VAULT["Tarayıcı İçi Çevrimdışı Önbellek (IndexedDB)"]
        DESKTOP["Masaüstü Kabuğu (PyWebView + Pystray)"]
        OPDS_CLIENTS["E-Okuyucular (KOReader, Moon+ Reader, Thorium Reader)"]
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
        WORKSPACE["Okuma Yüzeyleri, Tekrar Kartları ve Sinirsel TTS"]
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
├── BASLAT.bat                   # Windows tek tıkla kurulum ve başlatma betiği
├── baslat.sh                    # macOS ve Linux tek komutla kurulum ve başlatma betiği
├── Dockerfile & docker-compose.yml
├── pyproject.toml               # Paket tanımı, bağımlılıklar ve ruff / black / mypy / pytest ayarları
├── requirements.txt             # Çalışma zamanı Python bağımlılıkları
├── .env.example                 # Ortam değişkenleri ve güvenlik yapılandırması şablonu
│
├── app/
│   ├── main.py                  # Uygulama yaşam döngüsü (lifespan), güvenlik katmanları, /ws, /health
│   ├── desktop.py               # Uygulamayı kendi penceresinde açar (Windows programının giriş noktası)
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
│   ├── css/                     # style, tokens, design, library, reader, panels, motion (app.css: katman sırası)
│   ├── vendor/                  # Yerelleştirilmiş kütüphaneler (pdf.js, marked, dompurify, xlsx, yazı tipleri)
│   └── js/                      # Çatısız JavaScript: api, state, app, motion, websocket, back_button, offline_vault,
│                                # reader_panels, ui_* (kitaplık, ayrıntı, ayarlar, tekrar, Telegram, kayıtlar)
│                                # ve workspace_* (okuyucu: çizim, arama, sohbet, sesli okuma, seçim)
│
├── docs/
│   ├── KULLANIM_KILAVUZU.md     # Adım adım son kullanıcı kurulum ve kullanım kılavuzu
│   ├── alternatif_kurulum/      # kurulum.ps1 (Windows) ve install.sh (macOS/Linux) tam kurulum betikleri
│   ├── packaging/               # DijitalKutuphane.spec (PyInstaller bağımsız klasör dağıtımı)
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
pip install -e ".[dev]"
```

### Kod Kalitesi ve Test Paketi
CI iş akışı ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)), her değişiklikte Python 3.15 ile (Ubuntu ve Windows) `ruff`, `pytest`, `mypy`, `pip-audit` ve `bandit` kontrollerini çalıştırır:

```bash
# Kod kalitesi ve stil denetimi
ruff check .

# Tüm birim, entegrasyon ve güvenlik testleri
pytest -v tests/
```

### Frontend Mimarisi Kuralları
- Paketleyici, CDN isteği veya JS çatısı kullanılmaz. Katman sırası [`templates/kutuphane.html`](templates/kutuphane.html) içinde tanımlıdır: `@layer a11y, legacy, tokens, design, library, reader, panels, motion;`. `a11y` ilk sıradadır; böylece `prefers-reduced-motion` içindeki `!important` kuralları bütün katmanlara üstün gelir.
- Hareketler yalnızca `transform` ve `opacity` ile yapılır; ayrıntılar [`docs/MOTION_NOTES.md`](docs/MOTION_NOTES.md) belgesindedir.
- Sürüm etiketi (`?v=`) dosyaların içeriğinden kendiliğinden üretilir, elle değiştirmeyin. Yeni bir CSS veya JS dosyası eklerseniz şablona, [`static/css/app.css`](static/css/app.css) dosyasına (CSS ise) ve [`static/sw.js`](static/sw.js) içindeki `STATIC_ASSETS` listesine yazın.

---

<a id="english"></a>
## English

### Overview

**Dijital Kütüphane** ("Digital Library") is a personal library that runs on your own computer, built with **FastAPI**, **SQLite (WAL + FTS5)** and plain JavaScript. Every book, cover, highlight, note and flashcard stays in your local `veriler/` directory, and all frontend assets are vendored under `static/vendor/`, so the page makes no third-party requests. The interface is in Turkish.

### Key Capabilities

- **Reading**: PDF, EPUB and TXT; *Day*, *Sepia*, *E-Ink* and *Night* surfaces; two-page view, table of contents, page thumbnails, bookmarks, in-book search, adjustable EPUB typography and footnote popovers.
- **Highlights and notes**: four colours, a note beside any highlight, and a list that jumps back to the page.
- **Listening**: Microsoft `edge-tts` voices with the spoken sentence and word marked on the page *(needs internet access)*.
- **Scanned books**: Tesseract OCR (`tur` + `eng`) makes image-only PDFs selectable and searchable.
- **Search inside every book**: page-level `SQLite FTS5` search next to title and author search, without using any AI quota.
- **Optional AI**: summaries, topics and answers with clickable page numbers, using **Google Gemini** (with automatic fallback between five models) or a local **Ollama / LM Studio** model. Adding and reading books needs no key.
- **Flashcards**: built from your highlights and notes, scheduled with *FSRS v5*.
- **Phone, e-reader and offline**: QR code to continue on your phone, an **OPDS 1.2** catalog (`/opds`) for apps such as KOReader, Moon+ Reader, Librera and Thorium Reader, books saved in the browser (`IndexedDB`), installable PWA, and its own desktop window in the Windows program.
- **Adding and maintaining**: bulk upload, watched folder, Telegram import, possible-duplicate list, local PDF compression, one-click ZIP backup without passwords or keys *(restore by extracting into `veriler/` while the app is closed)*, **Obsidian (`.md`) / Anki (`.tsv`) / BibTeX (`.bib`)** export.

### Experimental API

The following backend services are exposed as REST endpoints (described in `/openapi.json`) with test coverage, but are not yet wired into the web UI:
- **Knowledge Graph (`knowledge_graph` — `/api/graph/*`)**, **Multi-Agent Debate (`multi_agent_debate` — `/api/debate`)**, and **Serendipity Engine (`serendipity_engine` — `/api/books/{file_hash}/serendipity`)**.

### Quick Start

1. **Windows**: Download **`DijitalKutuphane-Kurulum.exe`** (installer, no admin rights) or **`DijitalKutuphane-Tasinabilir.zip`** (portable) from the [latest release](https://github.com/fatih1enes/Dijital-kutuphanen/releases/latest). No Python needed. The files are not code-signed, so SmartScreen may warn: *More info > Run anyway*. To run from source instead, install Python 3.14+ (*with `Add python.exe to PATH` checked*) and double-click **`BASLAT.bat`**.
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
   python -m app.desktop
   ```

### Security & External Network Privacy

When `ACCESS_PASSWORD` is empty, the server strictly permits physical loopback (`127.0.0.1` / `::1`) socket connections and rejects LAN/remote requests with `403`. Setting `ACCESS_PASSWORD` (via `.env` or *Ayarlar > Telefon* in the web UI) enables signed `boot_id` session cookies, brute-force IP lockouts, and secure access across Docker, mobile QR handoff, and OPDS e-readers. Behind a reverse proxy, always set `ACCESS_PASSWORD`, enable `TRUST_PROXY=True` (leaving it `False` on a same-host proxy exposes loopback trust), and list container/proxy CIDRs in `TRUSTED_PROXY_IPS` (e.g. `127.0.0.1,::1,172.16.0.0/12`).

External network calls happen only for explicitly invoked cloud features: **Neural TTS (`edge-tts`)** sends spoken text to **Microsoft** speech servers, **Google Gemini** sends analyzed document excerpts/prompts to **Google** APIs (switch to **Ollama / LM Studio** for 100% offline AI), and **Telegram sync** connects to **Telegram** servers (never share `veriler/telegram.session`, and use it strictly for your own or permitted content).

---

## Belgeler ve Topluluk / Documentation & Community

- [📖 Kullanım ve Kurulum Kılavuzu (`docs/KULLANIM_KILAVUZU.md`)](docs/KULLANIM_KILAVUZU.md)
- [🎞️ Hareket Dili ve Frontend Notları (`docs/MOTION_NOTES.md`)](docs/MOTION_NOTES.md)
- [🤝 Katkı Rehberi (`docs/CONTRIBUTING.md`)](docs/CONTRIBUTING.md)
- [🛡️ Güvenlik Politikası (`docs/SECURITY.md`)](docs/SECURITY.md)
- [📜 Değişiklik Günlüğü (`docs/CHANGELOG.md`)](docs/CHANGELOG.md)
- [⚖️ Davranış Kuralları (`docs/CODE_OF_CONDUCT.md`)](docs/CODE_OF_CONDUCT.md)

## Lisans / License

Bu proje MIT Lisansı ile lisanslanmıştır — ayrıntılar için [LICENSE](LICENSE) dosyasına bakabilirsiniz.
