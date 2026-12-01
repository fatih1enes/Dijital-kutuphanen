# 📚 Dijital Kütüphane — Kapsamlı Kullanım ve Kurulum Kılavuzu

Bu kılavuz; **Dijital Kütüphane & Araştırma Çalışma Alanı** uygulamasının sıfırdan kurulumundan **Google Gemini / Yerel AI** yapılandırmasına, **Telegram kitap senkronizasyonundan** sesli okuma, görünmez OCR, aralıklı tekrar (**FSRS v5**) ve tarayıcı içi çevrimdışı önbelleğe (`IndexedDB`) kadar tüm özellikleri adım adım açıklar.

---

## 📑 İçindekiler
1. [Genel Bakış ve Temel Felsefe](#1-genel-bakış-ve-temel-felsefe)
2. [Sıfır Bir Bilgisayara Kurulum (Windows, macOS, Linux, Docker)](#2-sıfır-bir-bilgisayara-kurulum)
3. [Yapay Zeka Yapılandırması (Google Gemini & Yerel Ollama / LM Studio)](#3-google-gemini-api-anahtarı-alma)
4. [Telegram Entegrasyonu ve Artımlı Kitap Aktarımı](#4-telegram-entegrasyonu-ve-kitap-aktarımı)
5. [Kütüphane Yönetimi, Otomasyon ve Arşiv Bakımı](#5-kütüphane-yönetimi-ve-temel-özellikler)
6. [Okuma, Seslendirme, OCR ve Araştırma Çalışma Alanı (Workspace)](#6-okuma-ve-araştırma-çalışma-alanı-workspace)
7. [Hafıza Stüdyosu (FSRS v5), Görünümler ve PKM Dışa Aktarma](#7-görünüm-modları)
8. [Ayarlar, Telefon Erişimi ve Güvenlik](#8-ayarlar-güvenlik-ve-şifre-koruması)
9. [Sıkça Sorulan Sorular ve Sorun Giderme](#9-sıkça-sorulan-sorular-ve-sorun-giderme)

---

<a id="1-genel-bakış-ve-temel-felsefe"></a>
## 1. Genel Bakış ve Temel Felsefe

Dijital Kütüphane; PDF, EPUB ve TXT arşivinizi yöneten, yapay zeka yardımıyla eserlerin metaverilerini (başlık, yazar, kategori, akademik özet, anahtar kavramlar) çıkaran ve kitaplarınızla derinlemesine çalışmanızı sağlayan **yerel öncelikli ve bağımsız** bir kütüphane sistemidir.

- **Yerel Veri ve Harici Ağ Şeffaflığı:** Tüm kitaplarınız, kapaklarınız, vurgularınız, hafıza kartlarınız, SQLite veritabanınız ve arayüz varlıklarınız (`pdf.js`, Font Awesome, yazı tipleri vb.) yalnızca kendi bilgisayarınızda tutulur; harici CDN isteği yoktur. İsteğe bağlı bulut özellikleri kullanıldığında şu servislere ağ bağlantısı kurulur: **Sesli Okuma (`edge-tts`)** metni **Microsoft** sunucularına, **Google Gemini** analiz/sohbet içeriğini **Google** sunucularına, **Telegram Eşitleme** ise **Telegram** sunucularına iletir.
- **Hibrit Yapay Zeka:** Bulutta **Google Gemini Cascade** (ücretsiz katmanla uyumlu 5 kademeli yedekleme zinciri) veya bilgisayarınızda **Ollama / LM Studio** ile tamamen çevrimdışı çalışabilir.
- **"Kâğıt ve Mürekkep" Okuma Deneyimi:** Göz yormayan editoryal tipografi, dört okuma yüzeyi (*Gündüz*, *Sepya*, *E-Ink*, *Gece*), doğal Türkçe sesli okuma ve kanıt referanslı araştırma araçlarını tek çatı altında sunar.

---

<a id="2-sıfır-bir-bilgisayara-kurulum"></a>
## 2. Sıfır Bir Bilgisayara Kurulum

### Sistem Gereksinimleri
- **İşletim Sistemi:** Windows 10/11, macOS (Apple Silicon & Intel) veya Linux.
- **Python Sürümü:** Python **3.10 veya üzeri** (`3.10`, `3.11`, `3.12`, `3.13` tam desteklenir).
  > **⚠️ ÖNEMLİ (Windows Python Kurulumu):** Python'ı [python.org/downloads](https://www.python.org/downloads/) adresinden kurarken kurulum penceresinin en altındaki **`[X] Add python.exe to PATH`** kutucuğunu **mutlaka işaretleyin**.

---

### Windows'ta Tek Tıkla Kurulum ve Başlatma (Önerilen)
1. Proje klasörünü bilgisayarınızda istediğiniz bir konuma çıkartın.
2. Klasör içindeki **`BASLAT.bat`** dosyasına çift tıklayın.
3. Betik otomatik olarak:
   - Python 3.10+ sürümünü doğrular,
   - İzole bir sanal ortam oluşturur (`%USERPROFILE%\.dijital_kutuphane_venv`; proje klasöründe `.venv` zaten varsa onu kullanır) ve `requirements.txt` bağımlılıklarını kurar,
   - Güvenli `.env` yapılandırmasını ve `veriler/` klasör yapısını hazırlar,
   - Kütüphane sunucusunu başlatır ve tarayıcınızda `http://localhost:8000` adresini otomatik açar.

*(İsteğe bağlı olarak Poppler + Türkçe Tesseract OCR dahil tam kurulum yapmak isterseniz PowerShell'de `powershell -ExecutionPolicy Bypass -File .\docs\alternatif_kurulum\kurulum.ps1` komutunu çalıştırabilirsiniz.)*

---

### macOS ve Linux'ta Kurulum

#### Yöntem 1: Tek Komutla Otomatik Kurulum (Önerilen)
Terminali proje dizininde açıp şu komutları çalıştırın:
```bash
chmod +x baslat.sh
./baslat.sh
```
*(Ubuntu/Debian sistemlerde ilk kurulumdan önce `python3-venv` paketi yoksa `sudo apt update && sudo apt install -y python3-venv` komutuyla yükleyebilirsiniz. `baslat.sh` varsayılan olarak `~/.dijital_kutuphane_venv` dizinini, proje içinde `./.venv` mevcutsa veya `docs/alternatif_kurulum/install.sh` kullanıldıysa `./.venv` dizinini kullanır.)*

#### Yöntem 2: Docker Compose ile Sunucu Kurulumu
```bash
cp .env.example .env
# Linux sunucularda host bind mount izinleri için (appuser UID 1000):
mkdir -p veriler && sudo chown -R 1000:1000 veriler
# .env dosyasında güçlü bir ACCESS_PASSWORD tanımlayın
docker compose up -d --build
```
*(Not: `docker-compose.yml` içindeki isteğe bağlı `env_file` tanımı Docker Compose v2.24.0+ gerektirir; eski sürümlerde önce `cp .env.example .env` adımını uygulayın.)*

---

### İsteğe Bağlı OCR Bileşenleri (Taranmış PDF'ler İçin)
Metin katmanı olmayan, yalnızca taranmış sayfa fotoğraflarından oluşan eski PDF'lerde görünmez seçilebilir metin katmanı üretmek için sisteminizde **Tesseract OCR** kurulu olması önerilir:
- **macOS (Homebrew):**
  ```bash
  brew install tesseract tesseract-lang poppler
  ```
- **Windows:** [Tesseract-OCR Windows Installer](https://github.com/UB-Mannheim/tesseract/wiki) kurabilir veya `docs\alternatif_kurulum\kurulum.ps1` betiğini çalıştırabilirsiniz. Uygulama standart kurulum yollarını otomatik tanır.
- **Ubuntu / Debian:**
  ```bash
  sudo apt update && sudo apt install -y tesseract-ocr tesseract-ocr-tur tesseract-ocr-eng poppler-utils
  ```

---

<a id="3-google-gemini-api-anahtarı-alma"></a>
## 3. Yapay Zeka Yapılandırması (Google Gemini & Yerel Modeller)

### Seçenek A: Google Gemini API Anahtarı Alma (Ücretsiz Katman)
1. Tarayıcınızdan **[Google AI Studio (aistudio.google.com)](https://aistudio.google.com/)** adresine gidin ve Google hesabınızla giriş yapın.
2. **"Get API key"** → **"Create API key"** adımlarını izleyerek `AIzaSy...` ile başlayan anahtarınızı kopyalayın.
3. Kütüphane arayüzünde (`http://localhost:8000`) sağ üstteki **⚙️ Ayarlar** düğmesine tıklayın:
   - **Yapay Zeka Servis Sağlayıcısı:** `Google Gemini` seçin.
   - **Yapay Zeka API Anahtarı:** Kopyaladığınız anahtarı yapıştırın.
   - **Gemini Cascade Modu:** Etkin bırakıldığında kota dolumu durumunda modeller (`gemini-3.8-flash` → `gemini-3.5-flash-lite`) arasında otomatik geçiş yapılır.
4. **"Ayarları Kaydet"** düğmesine tıklayın *(veya `.env` dosyasına `GEMINI_API_KEY=...` olarak ekleyin)*.

### Seçenek B: Tamamen Çevrimdışı Yerel Yapay Zeka (Ollama / LM Studio)
1. Bilgisayarınızda [Ollama](https://ollama.com/) veya [LM Studio](https://lmstudio.ai/) çalıştırın.
2. **⚙️ Ayarlar** menüsünden sağlayıcı olarak `Ollama` veya `LM Studio` seçin, yerel sunucu adresini (örn. `http://localhost:11434/v1` veya `http://localhost:1234/v1`) ve model adını girip kaydedin.

---

<a id="4-telegram-entegrasyonu-ve-kitap-aktarımı"></a>
## 4. Telegram Entegrasyonu ve Artımlı Kitap Aktarımı

Telefonunuzdan veya bilgisayarınızdan Telegram'daki **Kaydedilen Mesajlar (Saved Messages)** sohbetine ya da belirlediğiniz bir kanala gönderdiğiniz PDF/EPUB kitapları tek tıkla kütüphanenize aktarabilirsiniz.

### 1. Adım: Telegram API Bilgilerini Alma (Tek Seferlik)
1. **[my.telegram.org](https://my.telegram.org)** adresine gidin ve telefon numaranızla (`+905...`) giriş yapın *(onay kodu Telegram uygulamanızın içine gelir)*.
2. **"API development tools"** bölümüne tıklayın.
3. Kısa formu doldurup (`App title: Dijital Kutuphanem`, `Short name: kutuphane`) **"Create application"** düğmesine basın.
4. Ekranda üretilen **`App api_id`** (sayısal) ve **`App api_hash`** (32 karakter) değerlerini kopyalayın.

### 2. Adım: Kütüphaneden Bağlanma ve Senkronizasyon
1. Arayüzdeki **Telegram** penceresini açın; `API ID`, `API Hash` ve hedef sohbet (`me` = Kaydedilen Mesajlar, veya `@kanaladi`) bilgilerini girip **"Hesaba Bağlan"** düğmesine basın.
2. Telefon numaranızı ve Telegram uygulamanıza gelen doğrulama kodunu *(varsa 2FA parolanızı)* girin.
3. **"Kitapları Şimdi Senkronize Et"** düğmesine bastığınızda yeni kitaplar `veriler/Dijital_Kutuphane/` dizinine indirilir ve analiz kuyruğuna eklenir. Sistem son mesaj kimliğini (`telegram_last_msg_id`) hatırladığı için sonraki eşitlemelerde yalnızca **yeni eklenen** dosyaları çeker.

> **⚠️ Oturum Güvenliği ve Kullanım Sınırı:** Telegram bağlantısı kurulduğunda oluşan `veriler/telegram.session` dosyası hesabınızın aktif oturum anahtarını içerir; bu dosyayı kimseyle paylaşmayın ve herkese açık ortamlara yüklemeyin. Bu özellik yalnızca kendi kişisel belgeleriniz veya indirme/kullanım iznine sahip olduğunuz içerikler için kullanılmalıdır.

---

<a id="5-kütüphane-yönetimi-ve-temel-özellikler"></a>
## 5. Kütüphane Yönetimi, Otomasyon ve Arşiv Bakımı

- **Kitap Ekleme Yolları:**
  1. Dosyaları doğrudan tarayıcı penceresine **sürükleyip bırakın** veya **"Dosya Seç"** düğmesini kullanın.
  2. `veriler/Dijital_Kutuphane/` klasörüne haricen kopyaladığınız kitapları **"Kütüphaneyi Eşitle"** düğmesiyle taratın.
  3. **Gölge Kütüphaneci (Watchfolder):** Ayarlar menüsünden bir izleme klasörü tanımlayarak o klasöre düşen yeni kitapların otomatik içe aktarılmasını sağlayın.
- **Anında Kataloglama ve Canlı İşlem Merkezi:** Yüklenen kitabın kapak görseli ve AI metaverisi çıkarılır çıkarılmaz kitap vitrinde tıklanabilir hale gelir; tam metin `FTS5` indekslemesi arka planda sessizce tamamlanır. Sağ üstteki **İşlem Merkezi** kapsülünden tüm görevleri ve canlı logları takip edebilirsiniz.
- **Mükerrer Eser Avcısı ve PDF Sıkıştırma:** Ayarlar / Araçlar bölümünden SHA-256 ve başlık/yazar benzerliğiyle çift kopyaları temizleyebilir, yüksek boyutlu PDF'leri yerel olarak sıkıştırabilirsiniz.

---

<a id="6-okuma-ve-araştırma-çalışma-alanı-workspace"></a>
## 6. Okuma, Seslendirme, OCR ve Araştırma Çalışma Alanı (Workspace)

Bir eserin **"Kitabı Oku"** düğmesine tıkladığınızda tam ekran araştırma çalışma alanı açılır:

- **Okuma Yüzeyleri ve Düzenler:** *Gündüz*, *Sepya*, *E-Ink* ve *Gece* yüzeyleri arasında geçiş yapabilir; tek sayfa, çift sayfa veya dikey akış düzeninde okuyabilirsiniz.
- **Doğal Sesli Okuma (Neural TTS + Karaoke):** Üst araç çubuğundaki sesli okuma kontrolüyle kitabı doğal Türkçe seslerle dinleyebilir, okunan cümlenin ve kelimenin sayfa üzerinde canlı vurgulanmasını takip edebilirsiniz *(ses sentezi için internet üzerinden Microsoft `edge-tts` servisini kullanır)*.
- **Görünmez OCR Katmanı:** Taranmış resim PDF'lerde OCR katmanını tetikleyerek sayfa görüntüsünü bozmadan metin seçebilir, kopyalayabilir ve arama yapabilirsiniz.
- **Vurgular, Notlar, Filmstrip ve Yer İmleri:** Fareyle seçtiğiniz metinleri 4 farklı renkle vurgulayabilir, koordinatlı not ekleyebilir, alt sayfa şeridi (*Filmstrip*) ve İçindekiler (*TOC*) çekmecesiyle sayfalar arasında hızla gezinebilirsiniz.
- **Kanıt Balonlu Kitap Asistanı:** Sağ paneldeki yapay zeka asistanına kitap hakkında sorular sorabilir; yanıtlardaki sayfa referans balonlarına tıklayarak doğrudan kanıtın bulunduğu sayfaya atlayabilirsiniz.
- **Tarayıcı İçi Çevrimdışı Önbellek (`IndexedDB`):** Seçtiğiniz kitapları şifreleme olmadan tarayıcının yerel `IndexedDB` önbelleğinde saklayarak internet veya sunucu bağlantısı olmadan da okumaya devam edebilirsiniz.

---

<a id="7-görünüm-modları"></a>
## 7. Hafıza Stüdyosu (FSRS v5), Görünümler ve PKM Dışa Aktarma

- **FSRS v5 Aktif Hatırlama Stüdyosu:** Kitaplarda aldığınız not ve vurgulardan aralıklı tekrar kartları üretebilir, bilimsel *FSRS v5* planlayıcısıyla günlük tekrar seansları yapabilirsiniz.
- **Görünüm Modları ve Derin Arama:** Kütüphanenizi **Kart**, **Liste** veya **İstatistik** görünümünde inceleyebilir; **Derin Arama (FTS5)** ile tüm kitapların sayfa içeriklerinde milisaniyeler içinde arama yapabilirsiniz.
- **Mobil QR Handoff & OPDS 1.2:** Açık kitabı QR kod ile telefonunuza aktarabilir veya KOReader / Moon+ Reader / Apple Books uygulamalarından `http://<bilgisayar-ip>:8000/opds` adresine bağlanabilirsiniz.
- **PKM & Tam Yedek Dışa Aktarma:** Notlarınızı **Obsidian (`.md`)**, **Anki (`.tsv`)** veya **BibTeX (`.bib`)** olarak; tüm arşivinizi ise tek tıkla taşınabilir **ZIP tam yedeği** olarak dışa aktarabilirsiniz *(geri yükleme arayüzden değil, uygulama kapalıyken ZIP içeriğini `veriler/` klasörüne açarak elle yapılır)*.

---

<a id="8-ayarlar-güvenlik-ve-şifre-koruması"></a>
## 8. Ayarlar, Telefon Erişimi ve Güvenlik

### Şifre Koruması (Telefon, Yerel Ağ, OPDS ve Docker Erişimi)
Güvenlik gereği şifre belirlenmediğinde kütüphane yalnızca kendi bilgisayarınızdan (`localhost`) açılır; ağdaki diğer cihazların erişimi engellenir. Telefonunuzdan, e-okuyucunuzdan veya Docker üzerinden bağlanmak için iki yoldan biriyle şifre belirleyebilirsiniz:

1. **Web Arayüzünden (En Kolayı):** `⚙️ Ayarlar > Güvenlik & Telefon` sekmesinden erişim şifresi belirleyip kaydedin.
2. **`.env` Dosyasından:**
   ```env
   ACCESS_PASSWORD=belirleyeceginiz_guclu_parola
   ```

Hatalı giriş denemelerine karşı yerleşik **Brute-Force koruması** aktiftir (`5` hatalı denemede IP adresi `10` dakika kilitlenir).

### Ters Proxy (Nginx, Traefik, Caddy) ve Docker Güvenliği
Uygulamayı Nginx, Traefik, Caddy veya Cloudflare Tunnel arkasında yayınlarken `.env` dosyasında hem `ACCESS_PASSWORD` tanımlamalı hem de istemci IP'lerinin doğru ayrılması için proxy ayarlarını açmalısınız:

```env
ACCESS_PASSWORD=guclu_bir_parola
TRUST_PROXY=True
# Ayrı Docker konteynerindeki ters proxy için köprü alt ağını ekleyin:
TRUSTED_PROXY_IPS=127.0.0.1,::1,172.16.0.0/12
```

> **⚠️ Önemli:** Ters proxy aynı makinede (`127.0.0.1`) çalışırken `TRUST_PROXY=False` bırakılırsa uygulama proxy bağlantısını doğrudan yerel bilgisayar isteği sanarak şifresiz erişime izin verebilir. Proxy arkasında her zaman `TRUST_PROXY=True` kullanın.

### Analiz ve Görsel Parametreleri
⚙️ **Ayarlar** panelinden analizde taranacak maksimum sayfa adedini *(varsayılan: `20` sayfa)*, OCR sayfa sınırını *(varsayılan: `20` sayfa)* ve kapak/görsel çözünürlük kalitesini dilediğiniz gibi özelleştirebilirsiniz.

---

<a id="9-sıkça-sorulan-sorular-ve-sorun-giderme"></a>
## 9. Sıkça Sorulan Sorular ve Sorun Giderme

#### S: `BASLAT.bat` çalıştırdığımda "Python 3.10 veya üzeri bulunamadı" hatası alıyorum.
**C:** Bilgisayarınızda Python 3.10+ kurulu değildir veya `PATH` ortam değişkenine eklenmemiştir. [python.org/downloads](https://www.python.org/downloads/) adresinden güncel Python sürümünü indirin, kurulum ekranının en altındaki **`[X] Add python.exe to PATH`** kutucuğunu işaretleyerek kurun ve `BASLAT.bat` dosyasını yeniden çalıştırın.

#### S: Telefonumdan QR kodu okuttuğumda `403` veya erişim uyarısı görüyorum.
**C:** Güvenlik nedeniyle şifresiz kütüphaneye yalnızca `localhost` erişebilir. Bilgisayarınızdaki arayüzden **⚙️ Ayarlar > Güvenlik & Telefon** bölümüne gidip bir erişim şifresi belirlediğiniz anda telefon ve OPDS bağlantıları aktif olur.

#### S: Gemini API ile analiz yaparken hata alıyorum.
**C:** API anahtarınızın başında/sonunda boşluk olmadan girildiğini ve Google AI Studio'da aktif olduğunu kontrol edin. **Gemini Cascade Modu** açık olduğunda geçici model yoğunlukları otomatik olarak yedek modellerle aşılır.

#### S: Telegram doğrulama kodu SMS olarak gelmiyor.
**C:** Telegram, giriş kodlarını SMS yerine telefonunuzda veya bilgisayarınızda açık olan **Telegram uygulamasının içindeki resmi Telegram bildirim sohbetine** gönderir.

#### S: Kütüphanemi başka bir bilgisayara nasıl taşırım veya yedeği nasıl geri yüklerim?
**C:** Uygulama taşınabilir (*portable*) yapıdadır. Proje klasörünü (`veriler/` diziniyle birlikte) yeni bilgisayara kopyalayıp `BASLAT.bat` veya `./baslat.sh` çalıştırabilirsiniz. Ayarlar'dan aldığınız **Tam ZIP Yedeği** yalnızca dışa aktarma içindir (uygulama içi otomatik geri yükleme düğmesi yoktur); yedeği geri yüklemek için uygulamayı kapatıp ZIP içindeki `kutuphane.db`, `config.json`, `thumbnails/` ve `Dijital_Kutuphane/` öğelerini elle `veriler/` dizinine çıkartmanız yeterlidir.
