# Dijital Kütüphane: Kurulum ve Kullanım Kılavuzu

Bu kılavuz uygulamayı sıfırdan kurmayı, kitap eklemeyi, okumayı ve isteğe bağlı bölümleri (yapay zekâ, Telegram, telefon) adım adım anlatır.

---

## İçindekiler
1. [Genel bakış](#1-genel-bakış-ve-temel-felsefe)
2. [Kurulum (Windows, macOS, Linux, Docker)](#2-sıfır-bir-bilgisayara-kurulum)
3. [Yapay zekâ (Google Gemini, Ollama, LM Studio)](#3-google-gemini-api-anahtarı-alma)
4. [Telegram'dan kitap alma](#4-telegram-entegrasyonu-ve-kitap-aktarımı)
5. [Kitap ekleme ve kitaplığı düzenleme](#5-kütüphane-yönetimi-ve-temel-özellikler)
6. [Okuma, dinleme ve not alma](#6-okuma-ve-araştırma-çalışma-alanı-workspace)
7. [Tekrar kartları, istatistik ve dışa aktarma](#7-görünüm-modları)
8. [Telefon, e-okuyucu ve güvenlik](#8-ayarlar-güvenlik-ve-şifre-koruması)
9. [Sık sorulan sorular](#9-sıkça-sorulan-sorular-ve-sorun-giderme)

---

<a id="1-genel-bakış-ve-temel-felsefe"></a>
## 1. Genel Bakış

Dijital Kütüphane PDF, EPUB ve TXT kitaplarınızı kendi bilgisayarınızda toplar. Kitapları tarayıcıda okur, satırların altını çizer, not alır ve sayfaların içinde arama yaparsınız.

- **Veriler sizde kalır:** Kitaplar, kapaklar, notlar ve veritabanı bilgisayarınızdaki `veriler` klasöründe durur. Arayüz dışarıdan dosya çekmez.
- **Yapay zekâ isteğe bağlıdır:** Anahtar girmeden de kitap ekleyip okuyabilirsiniz. Özet ve soru sorma için Google Gemini ya da bilgisayarınızda çalışan Ollama / LM Studio kullanılır.
- **İnternete ne gider:** Yalnızca siz kullandığınızda, *sesli okuma* okunan metni **Microsoft**'a, *Gemini* özetlenen sayfaları ve sorularınızı **Google**'a gönderir; *Telegram'dan alma* **Telegram** sunucularına bağlanır.

---

<a id="2-sıfır-bir-bilgisayara-kurulum"></a>
## 2. Sıfır Bir Bilgisayara Kurulum

### Sistem Gereksinimleri
- **İşletim Sistemi:** Windows 10/11, macOS (Apple Silicon & Intel) veya Linux.
- **Python:** Windows kurulum dosyasında ve Docker'da gerekmez. Kaynak koddan çalıştırmak için **3.14 veya üzeri** gerekir, daha eski sürümlerle açılmaz.
  > **⚠️ ÖNEMLİ (Windows Python Kurulumu):** Python'ı [python.org/downloads](https://www.python.org/downloads/) adresinden kurarken kurulum penceresinin en altındaki **`[X] Add python.exe to PATH`** kutucuğunu **mutlaka işaretleyin**.

---

### Windows'ta Kurulum Dosyasıyla (Önerilen)
1. [Son sürümün](https://github.com/fatih1enes/Dijital-kutuphanen/releases/latest) altındaki **`DijitalKutuphane-Kurulum.exe`** dosyasını indirip çalıştırın.
2. Windows "bilgisayarınızı korudu" derse **Ek bilgi > Yine de çalıştır**'a basın. Program ücretli bir sertifikayla imzalı olmadığı için bu uyarı çıkabilir.
3. Kurulum bitince program kendi penceresinde açılır. Sonraki açılışlarda başlat menüsündeki ya da masaüstündeki **Dijital Kütüphane** simgesini kullanın.

- **Ağ izni:** Windows ilk açılışta ağ izni sorabilir. Telefonunuzdan okuyacaksanız izin verin; vermezseniz program bu bilgisayarda aynen çalışır.
- **Tarayıcıda açmak:** Saatin yanındaki simgeye sağ tıklayıp **Tarayıcıda aç**'ı seçin. Pencereyi kapatınca program da kapanır; telefondan okurken açık kalmalıdır.
- **Güncellemek:** Programı kapatın, yeni kurulum dosyasını indirip çalıştırın. Kitaplarınız, notlarınız ve ayarlarınız kalır.
- **Kitapların yeri:** `%LOCALAPPDATA%\DijitalKutuphane`. Bu adresi Dosya Gezgini'nin adres çubuğuna yazarsanız klasör açılır. Programı kaldırmak bu klasörü silmez.
- **Kurmadan kullanmak:** **`DijitalKutuphane-Tasinabilir.zip`** dosyasını önce bir klasöre ya da USB belleğe çıkarın, sonra içindeki `DijitalKutuphane.exe` dosyasını çalıştırın. ZIP'in içinden çalıştırırsanız program açılmaz. Kitaplar o klasörde kalır, klasörü olduğu gibi taşıyabilirsiniz.

---

### Windows'ta Kaynak Koddan (`BASLAT.bat`)
Uygulamayı Python ile çalıştırır. İlk açılış, gereken paketler indirildiği için birkaç dakika sürebilir.

1. [Son sürümün](https://github.com/fatih1enes/Dijital-kutuphanen/releases/latest) altındaki **Source code (zip)** dosyasını indirip istediğiniz bir klasöre çıkartın.
2. Klasör içindeki **`BASLAT.bat`** dosyasına çift tıklayın.
3. Betik otomatik olarak:
   - Python 3.14+ sürümünü doğrular,
   - İzole bir sanal ortam oluşturur (`%USERPROFILE%\.dijital_kutuphane_venv`; proje klasöründe `.venv` zaten varsa onu kullanır) ve `requirements.txt` bağımlılıklarını kurar,
   - Güvenli `.env` yapılandırmasını ve `veriler/` klasör yapısını hazırlar,
   - Kütüphane sunucusunu başlatır ve tarayıcınızda `http://localhost:8000` adresini otomatik açar.

Yeni bir sürüme geçtiğinizde ayrıca bir şey kurmanız gerekmez: `BASLAT.bat` değişen paketleri ilk açılışta kendisi günceller (1-2 dakika sürebilir).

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
## 3. Yapay Zekâ (Google Gemini, Ollama, LM Studio)

Bu bölüm isteğe bağlıdır. Ayarlamazsanız kitaplar özet çıkarılmadan eklenir; okuma, not alma ve arama aynen çalışır.

### Seçenek A: Google Gemini (ücretsiz anahtar yeter)
1. **[Google AI Studio](https://aistudio.google.com/)** adresine gidip Google hesabınızla giriş yapın.
2. **"Get API key"** → **"Create API key"** adımlarını izleyip anahtarınızı kopyalayın.
3. Kitaplıkta **Ayarlar > Yapay zekâ** bölümünü açın, **Google Gemini** seçili kalsın ve anahtarı **API anahtarı** kutusuna yapıştırın.
4. **Bağlantı** satırındaki **Dene** düğmesine basın. Anahtar çalışıyorsa bunu yazar.

Ayarlar kendiliğinden kaydedilir, ayrıca kaydetmeniz gerekmez. **Yedek modeller** açık kaldığında, bir modelin kotası dolunca sıradakine geçilir.
*(İsterseniz anahtarı `.env` dosyasına `GEMINI_API_KEY=...` olarak da yazabilirsiniz.)*

### Seçenek B: Bilgisayarınızda çalışan model (Ollama / LM Studio)
1. [Ollama](https://ollama.com/) veya [LM Studio](https://lmstudio.ai/) kurup bir model indirin ve programı açık tutun.
2. **Ayarlar > Yapay zekâ** bölümünde **Ollama** ya da **LM Studio** seçin.
3. **Model** kutusuna basınca yüklü modeller listelenir. **Sunucu adresi** boş kalırsa `http://localhost:11434/v1` (Ollama) ya da `http://localhost:1234/v1` (LM Studio) kullanılır.

Kitap metni ve sorularınız bu seçenekte bilgisayarınızdan çıkmaz.

---

<a id="4-telegram-entegrasyonu-ve-kitap-aktarımı"></a>
## 4. Telegram'dan Kitap Alma

Telegram'daki **Kayıtlı Mesajlar**'a ya da belirlediğiniz bir kanala gönderilen PDF ve EPUB kitapları kitaplığınıza indirebilirsiniz.

### 1. Adım: Telegram API Bilgilerini Alma (Tek Seferlik)
1. **[my.telegram.org](https://my.telegram.org)** adresine gidin ve telefon numaranızla (`+905...`) giriş yapın *(onay kodu Telegram uygulamanızın içine gelir)*.
2. **"API development tools"** bölümüne tıklayın.
3. Kısa formu doldurup (`App title: Dijital Kutuphanem`, `Short name: kutuphane`) **"Create application"** düğmesine basın.
4. Ekranda üretilen **`App api_id`** (sayısal) ve **`App api_hash`** (32 karakter) değerlerini kopyalayın.

### 2. Adım: Bağlanma ve Kitapları Alma
1. **Ayarlar > Kitap ekleme > Telegram'dan kitap al** satırını açın. `API ID`, `API Hash` ve telefon numaranızı yazın.
2. **Kitaplar nerede?** kutusunda Kayıtlı Mesajlar için `me` kalsın; bir kanal için `@kanaladi` yazın. **Kod gönder** düğmesine basın.
3. Telegram uygulamanıza gelen kodu *(iki adımlı doğrulama açıksa Telegram şifrenizi de)* girip **Bağla** deyin.
4. **Yeni kitapları al** düğmesi kitapları indirir. Sonraki seferlerde yalnızca yeni eklenenler indirilir; eskilere de bakılsın isterseniz **Eski mesajlara da baştan bak** kutusunu işaretleyin.

> **⚠️ Oturum Güvenliği ve Kullanım Sınırı:** Telegram bağlantısı kurulduğunda oluşan `veriler/telegram.session` dosyası hesabınızın aktif oturum anahtarını içerir; bu dosyayı kimseyle paylaşmayın ve herkese açık ortamlara yüklemeyin. Bu özellik yalnızca kendi kişisel belgeleriniz veya indirme/kullanım iznine sahip olduğunuz içerikler için kullanılmalıdır.

---

<a id="5-kütüphane-yönetimi-ve-temel-özellikler"></a>
## 5. Kitap Ekleme ve Kitaplığı Düzenleme

### Kitap ekleme
- **Sürükleyip bırakın** ya da sağ üstteki **Kitap ekle** düğmesini kullanın. Birden çok dosyayı birlikte ekleyebilirsiniz; gidişatı **Etkinlik** listesinde görürsünüz.
- **Klasör izletin:** **Ayarlar > Kitap ekleme > Bir klasörü izle**. O klasöre düşen kitaplar kendiliğinden eklenir. `veriler/Dijital_Kutuphane/` klasörüne elle koyduğunuz kitaplar için aynı bölümdeki **Tara** düğmesine basın.
- Açılamayan ya da şifreli dosyalar kitaplığa eklenmez; nedeni ekranda yazar. Aynı dosya ikinci kez eklenmez.

### Kitapları bulma ve düzenleme
- **Arama kutusu** kitap adında, yazarda ve sayfaların içinde arar. Sayfa sonuçlarına basınca kitap o sayfadan açılır.
- **Konular** ve **Koleksiyonlar** listeyi süzer. **Sıralama** menüsünden sırayı seçebilir, **Kendi sıram** ile kapakları sürükleyerek dizebilirsiniz.
- Bir kapağa basınca ayrıntılar açılır. Kalem simgesiyle ad, yazar, konu ve özeti düzeltir; **…** menüsünden kapağı değiştirir, özeti yeniden çıkartır ya da dosyayı küçültürsünüz.
- **Ayarlar > Yedek ve bakım > Çift kitaplar**, adı ve yazarı ya da dosya boyutu aynı olan kitapları gösterir.

---

<a id="6-okuma-ve-araştırma-çalışma-alanı-workspace"></a>
## 6. Okuma, Dinleme ve Not Alma

- **Görünüm (Aa):** *Gündüz*, *Sepya*, *E-Ink* ve *Gece* yüzeyleri, sayfa boyu, iki sayfayı yan yana görme. EPUB ve TXT'de yazı tipi, satır aralığı ve satır uzunluğu da buradan ayarlanır.
- **İçindekiler:** Bölümler, sayfaların küçük resimleri ve yer imleri aynı panelde durur.
- **Ara:** Kitabın içinde arar ve bulunan yerleri listeler.
- **Altını çizme ve not:** Metni seçince dört renk ve **Not ekle** çıkar. Çizilmiş bir satıra basarak rengini değiştirir ya da silersiniz. Hepsi **Notlar** panelinde toplanır.
- **Dinle:** Kitabı doğal Türkçe seslerle okur, okunan yeri sayfada işaretler. Sesi ve hızı alttaki çubuktan seçersiniz *(internet gerekir, metin Microsoft'a gönderilir)*.
- **Kitaba sor:** Yanıttaki sayfa numarasına basınca o sayfa açılır. **Kitabın tamamını okut** derseniz yanıtlar bütün metne bakılarak verilir. Gemini aynı sohbetteki önceki sorularınızı hatırlar; konuyu değiştirecekseniz **Yeni sohbet** ile baştan başlayın.
- **Taranmış kitaplar:** Sayfaları fotoğraf olan bir kitap açtığınızda **Taranmış kitap: aranabilir yap** düğmesi çıkar. Bunun için Tesseract kurulu olmalıdır.
- **Çevrimdışı kaydet** (**…** menüsü): Kitabı tarayıcıya kaydeder; sunucu ya da internet yokken de okuyabilirsiniz. Kayıt şifrelenmez.

---

<a id="7-görünüm-modları"></a>
## 7. Tekrar Kartları, İstatistik ve Dışa Aktarma

- **Tekrar:** Çizdiğiniz satırlar ve notlarınız karta dönüşür. *FSRS v5* algoritması, her kartı unutmaya yakın olduğunuz günde önünüze getirir. Kendiniz de kart ekleyebilirsiniz.
- **İstatistik:** Son yedi günün okuma süresi, yıl boyunca okuduğunuz günler ve yarım kalan kitapların ne kadar süreceği.
- **Dışa aktarma:** Bir kitabın notlarını **…** menüsünden **Obsidian (`.md`)**, **Anki (`.tsv`)** ya da **BibTeX (`.bib`)** olarak alırsınız.
- **Yedek:** **Ayarlar > Yedek ve bakım > Bütün kitaplığı yedekle**. Kitaplar, kapaklar, notlar ve ayarlar tek bir ZIP olarak iner. Şifreler ve anahtarlar yedeğe konmaz.

---

<a id="8-ayarlar-güvenlik-ve-şifre-koruması"></a>
## 8. Telefon, E-Okuyucu ve Güvenlik

### Şifre Koruması (Telefon, Yerel Ağ, OPDS ve Docker Erişimi)
Güvenlik gereği şifre belirlenmediğinde kütüphane yalnızca kendi bilgisayarınızdan (`localhost`) açılır; ağdaki diğer cihazların erişimi engellenir. Telefonunuzdan, e-okuyucunuzdan veya Docker üzerinden bağlanmak için iki yoldan biriyle şifre belirleyebilirsiniz:

1. **Uygulamadan (en kolayı):** **Ayarlar > Telefon** bölümünden bir giriş şifresi belirleyip kaydedin. Telefonda açılacak adres aynı yerde yazar.
2. **`.env` Dosyasından:**
   ```env
   ACCESS_PASSWORD=belirleyeceginiz_guclu_parola
   ```

Şifreyi belirledikten sonra:
- **Telefonda devam et:** Okuyucudaki **…** menüsünden QR kodu açıp telefonunuzun kamerasıyla okutun. Kitap kaldığınız sayfadan açılır. Telefon bilgisayarla aynı Wi-Fi ağında olmalıdır.
- **E-okuyucu uygulamaları:** KOReader, Moon+ Reader, Librera ya da Thorium Reader gibi OPDS destekleyen bir uygulamaya `http://<bilgisayar-ip>:8000/opds` adresini ekleyin.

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

### Özet Ayarları
Özet çıkarılırken kaç sayfaya bakılacağını ve taranmış kitaplarda kaç sayfanın yazısının okunacağını **Ayarlar > Kitap ekleme** bölümünden değiştirebilirsiniz *(ikisi de başlangıçta 20 sayfadır)*.

---

<a id="9-sıkça-sorulan-sorular-ve-sorun-giderme"></a>
## 9. Sık Sorulan Sorular

#### `BASLAT.bat` "Python 3.14 veya uzeri sisteminizde bulunamadi!" diyor.
Bilgisayarınızda Python 3.14+ kurulu değildir ya da `PATH`'e eklenmemiştir. [python.org/downloads](https://www.python.org/downloads/) adresinden güncel sürümü indirin, kurulum ekranının en altındaki **`[X] Add python.exe to PATH`** kutucuğunu işaretleyin ve `BASLAT.bat` dosyasını yeniden çalıştırın.

#### Telefonumdan açtığımda `403` ya da erişim uyarısı görüyorum.
Şifre belirlenmemişken kitaplık yalnızca kendi bilgisayarınızdan açılır. **Ayarlar > Telefon** bölümünden bir giriş şifresi belirleyin.

#### Bir kitap eklenmedi, nedenini nereden görürüm?
**Ayarlar > Yedek ve bakım > İşlem kayıtları**.

#### Gemini ile özet çıkarırken hata alıyorum.
**Ayarlar > Yapay zekâ > Dene** düğmesine basın; anahtarın mı, internetin mi, kotanın mı sorun olduğunu yazar. **Yedek modeller** açıkken kotası dolan modelin yerine sıradaki denenir.

#### Telegram doğrulama kodu SMS olarak gelmiyor.
Telegram kodu SMS yerine **Telegram uygulamasının içindeki** resmî Telegram sohbetine gönderir.

#### Kitaplığımı başka bir bilgisayara nasıl taşırım, yedeği nasıl geri yüklerim?
Uygulama kapalıyken `veriler` klasörünü ve `config.json` dosyasını kopyalayın:

- **Kurulum dosyasıyla kurduysanız** ikisi de `%LOCALAPPDATA%\DijitalKutuphane` klasöründedir.
- **Taşınabilir sürümde** `DijitalKutuphane.exe` dosyasının yanındadır; klasörün tamamını da taşıyabilirsiniz.
- **`BASLAT.bat` ya da `baslat.sh` kullanıyorsanız** proje klasöründedir.

`BASLAT.bat`'tan kurulum dosyasına geçerken de aynısını yapın: Programı kurun, bir kez açıp kapatın, sonra eski `veriler` klasörünü ve `config.json` dosyasını `%LOCALAPPDATA%\DijitalKutuphane` klasörüne kopyalayın. Giriş şifresi ve anahtarlar proje klasöründeki `.env` dosyasında duruyorsa onu da kopyalayın.

ZIP yedeğini geri yüklemek için uygulamada bir düğme yoktur. Uygulamayı kapatın ve ZIP'in içindekileri (`kutuphane.db`, `config.json`, `thumbnails/` ve `Dijital_Kutuphane/`) `veriler/` klasörüne çıkartın. Şifre ve anahtarlar yedekte bulunmadığı için onları yeniden girmeniz gerekir.
