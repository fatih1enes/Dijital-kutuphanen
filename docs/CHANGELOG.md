# Sürüm Notları

Dijital Kütüphane'deki önemli değişiklikler bu dosyada tutulur. Biçim [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), sürüm numaraları [Semantic Versioning](https://semver.org/spec/v2.0.0.html) kurallarını izler.

## [1.0.0] - 2026-12-30

Yayınlanan ilk sürüm. PDF, EPUB ve TXT kitaplarınızı kendi bilgisayarınızda toplayan, okutan ve içinde arama yaptıran kişisel kütüphane.

**Gereksinim:** Windows'ta kurulum dosyası yeterlidir, Python gerekmez. Kaynak koddan çalıştırmak için Python 3.14 veya üzeri (ya da Docker).

### Neler var
- **Okuma:** Gündüz, Sepya, E-Ink ve Gece yüzeyleri; iki sayfayı yan yana görme, içindekiler, sayfaların küçük resimleri, yer imleri ve kitap içinde arama. EPUB'da yazı tipi ve satır ayarları, dipnot balonları.
- **Altını çizme ve notlar:** Dört renk, satır yanında not ve bütün notların listesi.
- **Sayfaların içinde arama:** Aranan cümle bütün kitapların metninde bulunur; sonuca basınca kitap o sayfadan açılır.
- **Sesli okuma:** Doğal Türkçe sesler; okunan yer sayfada işaretlenir.
- **Taranmış kitaplar:** Tesseract ile sayfa fotoğraflarının yazısı seçilebilir ve aranabilir olur.
- **Yapay zekâ (isteğe bağlı):** Kitap özetleri ve sayfa numarası gösteren yanıtlar. Google Gemini ya da bilgisayardaki Ollama / LM Studio ile çalışır. Anahtar girmeden de kitap eklenir ve okunur.
- **Tekrar kartları:** Çizilen satırlardan ve notlardan kart hazırlar, FSRS v5 ile doğru günde gösterir.
- **İstatistik:** Son yedi günün okuma süresi, yıl boyunca okunan günler ve yarım kalan kitapların ne kadar süreceği.
- **Telefon ve e-okuyucu:** QR kodla telefonda kalınan sayfadan devam etme, OPDS kataloğu, çevrimdışı okuma ve uygulama olarak yükleme.
- **Kitap ekleme:** Toplu yükleme, klasör izleme ve Telegram'dan alma.
- **Windows programı:** Kurulum dosyası ya da kurulum istemeyen taşınabilir ZIP. Kendi penceresinde açılır; güncellemek ve kaldırmak kitaplara dokunmaz.
- **Yedek ve dışa aktarma:** Bütün kitaplık tek ZIP'te; notlar Obsidian, Anki ve BibTeX biçiminde.

### Depoyu daha önce indirenler için
#### Değişenler
- Arayüz baştan düzenlendi: sıcak kâğıt tonları, kitap kapakları, kaldığınız sayfayı gösteren giriş bölümü, yeni okuyucu, kitap ayrıntısı, istatistik ve ayarlar. Telefon görünümü de yenilendi.
- Ayarlar kendiliğinden kaydedilir. Yapay zekâ ve klasör ayarları, çalışıp çalışmadığını anında söyler.
- Artık yalnızca Python 3.14 ve üzeri desteklenir.
- Bütün kütüphaneler güncel sürümlerine geçirildi: PDF.js 6, Marked 18, DOMPurify 3.5, SheetJS 0.20, google-genai 3, openai 3, Starlette 1 ve diğerleri. Eski DOMPurify ve SheetJS sürümlerindeki bilinen güvenlik açıkları böylece kapandı.
- `BASLAT.bat` ve `baslat.sh`, `requirements.txt` değiştiğinde paketleri açılışta kendisi günceller. İnternet yoksa uygulama eldeki paketlerle açılır.
- Kitap eklemek için yapay zekâ anahtarı gerekmez.
- Yanıtlardaki ve tekrar kartlarındaki matematik formülleri kitaptaki gibi görünür. "Yeni sohbet" konuşmayı baştan başlatır; kitap yeniden yüklenmez.
- Zoom, yazı boyu ve sıralama hatırlanır; kitaplar sürüklenerek dizilebilir ("Kendi sıram").

#### Düzeltilenler
- `python -m app.desktop` ile açılan pencerede tema, yazı boyu gibi tercihler hatırlanır; dosya, yedek ve not indirmeleri çalışır; telefon da bağlanabilir. Program ikinci kez açılırsa açık olan pencere öne gelir.
- Windows'un pencere motoru çalışmıyorsa kitaplık tarayıcıda açılır; program klasörüne yazılamıyorsa nedeni ekranda söylenir.
- Başka bir klasöre ya da bilgisayara taşınan kitaplıkta EPUB ve TXT kitapların arama dizini de yenilenir.
- PDF'te metin seçimi fareyi izler: aşağı çekince sayfanın geri kalanı seçilmez, sütunlar ve alt bilgiler karışmaz. Çift tık kelimeyi, üç tık satırı seçer.
- Sayfa sonunu aşan seçim iki sayfada da çizilir.
- Yan çevrilmiş PDF sayfalarında yazı, göründüğü yerden seçilir.
- JPEG 2000 ile taranmış PDF sayfaları siyah çıkmaz.
- "Kitaba sor", dosya adında "Ü" ya da "ş" gibi harfler olan kitaplarda ve EPUB'larda da yanıt verir. Google kitabın dosyasını açamazsa kitabın metni gönderilir.
- Yanıt gelmediğinde nedeni ekranda yazar: anahtar, kullanım sınırı, yoğunluk ya da bağlantı. İnternet yokken yedek modeller tek tek denenmez, uyarı hemen çıkar.
- Ollama ya da LM Studio seçiliyken "Kitabın tamamını okut" kitabı Google'a göndermez.
- EPUB ve TXT'de altı çizilen satırlar ve arama işaretleri, yazı boyu, sayfa düzeni ya da cihaz değişince başka kelimelere kaymaz.
- EPUB'da "iki sayfa yan yana" görünümü ekrana sığar; telefonda not işareti metnin üstüne binmez.
- EPUB'ların kelime içine koyduğu görünmez hece ayırıcılar aramayı bozmaz. Daha önce eklenmiş kitaplar da ilk açılışta düzeltilir.
- Google'ın sunucuları yoğunken özet isteği yeniden denenir. Özet yine de çıkmazsa EPUB'un adı ve yazarı dosyanın kendi kaydından alınır.
- Özeti yeniden çıkarma başarısız olursa eski özet silinmez.
- Tam yedek artık kapakları da içerir. Önceki yedekler geri yüklendiğinde kapaklar kayboluyordu.
- Bozuk ya da şifreli PDF'ler kitaplığa boş kitap olarak eklenmez; nedeni ekranda yazar.
- Toplu yüklemede yüzlerce gri kart çıkmaz.
- PDF metnindeki satır sonu tireleri birleştirilir; bölünmüş kelimeler de aramada bulunur.
- Geri tuşu uygulamadan çıkarmak yerine açık pencereyi kapatır. Yarım kalan yazı sorulmadan silinmez, silinen not geri alınabilir.
- Sohbet açıkken okuyucu araç çubuğu kesilmez.
- Ayarlar geç yüklenirse başlamış sohbetin üstüne boş sohbet ekranı çizilmez.
- Başka bir web sitesi, adını bu bilgisayara yönlendirerek (DNS rebinding) şifresiz giriş yapamaz.
- Bağlantı koptuğunda tek bir uyarı çıkar, istatistikler yanlışlıkla sıfır görünmez.

### Bilinen sınırlar
- Yedek yalnızca elle geri yüklenir ([nasıl yapılır](KULLANIM_KILAVUZU.md#9-sıkça-sorulan-sorular-ve-sorun-giderme)).
- Kitapla yapılan konuşmalar uygulama kapanınca silinir.
- Arayüz yalnızca Türkçedir.

[1.0.0]: https://github.com/fatih1enes/Dijital-kutuphanen/releases/tag/v1.0.0
