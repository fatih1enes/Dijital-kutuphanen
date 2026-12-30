# Arayüz ve hareket notları

Arayüze dokunmadan önce okunacak kısa kurallar.

## Dosyalar

Katman sırası `templates/kutuphane.html` içinde tanımlıdır:

```css
@layer a11y, legacy, tokens, design, library, reader, panels, motion;
```

| Dosya | Ne için |
|---|---|
| `tokens.css` | Renkler, yazı tipleri, süreler (açık ve koyu tema) |
| `library.css` | Üstteki ad ve bölümler, arama, kitaplık ekranı |
| `reader.css` | Okuyucu ve kitaba soru sorma paneli |
| `panels.css` | Kitap detayı, bütün pencereler, ayarlar, etkinlik, istatistik, tekrar |
| `motion.css` | Ortak `@keyframes` ve "hareketi azalt" kuralları |
| `style.css`, `design.css` | Eski taban kurallar. Yeni kural eklenmez, küçülterek gidilir |

- `!important` katman sırasını tersine çevirir: önceki katmandaki `!important` sonrakini yener. Eski bir kural engel oluyorsa üstüne yazılmaz, kaynağında silinir.
- Yeni bir CSS ya da JS dosyası `static/sw.js` içindeki `STATIC_ASSETS` listesine, `static/css/app.css` dosyasına ve şablona birlikte eklenir.
- `login.html` tek başına durur; yalnız `tokens.css` dosyasını ve kendi içindeki kuralları kullanır.

## Görünüm

Uygulama sıcak bir kütüphane gibi görünür: krem kâğıt, kahverengi mürekkep, bez ciltler. Bu hava projenin kimliğidir; yenilerken renk sıcaklığı, serif başlıklar ve büyük italik "Kütüphanem" yazısı korunur.

- **Renk:** Zemin krem kâğıt (`--paper`), bantlar bir ton koyusudur (`--side`). Vurgu eski cilt kahverengisidir (`--accent`), koyu temada pirinç rengine döner. Ana düğme mürekkep rengidir (`--btn`). Soğuk gri ve mavi kullanılmaz; gölgeler de kahverengidir.
- **Yazı:** Ad yalnız Instrument Serif italiktir. Başlıklar, kitap adları, özet ve alıntılar Newsreader; düğme ve açıklamalar Geist. Kontrast iki temada da en az 4,5:1.
- **Düzen:** Üstte ad, altında bölümler ve arama durur (`.mast`, `.lib-header`). Kaydırınca ad satırı gider, bölümler ve arama kalır. Kenar çubuğu yoktur. Telefonda bölümler altta sekme olur.
- **Köşe ve gölge:** Düğme ve alan 8, pencere 12, kapak 2 piksel. Gölge kapakta, sayfada ve üstte açılan kutulardadır. Bölümler kutuya konmaz, ince çizgi ve boşlukla ayrılır.
- **Ana ekran:** Üstte son okunan kitap ve en son açık kalan sayfanın görüntüsü durur (`showLastPage`, `GET /api/books/{hash}/page-image/{n}`). EPUB ve TXT'de yalnız kapak görünür. Uzun adlarda yazı küçülür (`data-ad`), bandın yüksekliği değişmez.
- **Raf:** Kapaklar gerçek oranında, arkasında kutu olmadan, alttan hizalı durur.
- **Kapaksız kitap:** `coverArtHtml` kitabı ciltler: sırt, çift çizgili çerçeve, konu, ad ve italik yazar. Bir kısmı kâğıt kapaklı, bir kısmı bez ciltli ve yaldızlıdır; rengi konudan gelir (`TOPIC_CLOTHS`).
- **İstatistik:** Sayılar cümleyle ve grafikle verilir; haftanın günlerinin altında o gün okunan kitapların kapakları durur (`week_books`).
- **Simgeler** tek settir: şablondaki `#i-…` sembolleri, JavaScript'te `iconHtml('ad')`. Metin yetiyorsa simge konmaz. Yalnız simge olan düğmede `title` ve `aria-label` bulunur.
- Satır sayısı sınırlanan başlıkta üstten ve alttan pay bırakılır, yoksa "Ü" ve "ğ" kesilir.
- Sonradan gelen içeriğin yeri önceden ayrılır (`reserveContinueReading`), sayfa açılırken raf aşağı kaymaz.
- Konusu ya da yazarı bulunamayan kitapta ham değer yazılmaz: `topicName`, `knownAuthor`, `readableTitle`.

## Pencereler

Her pencere aynı iskelettedir ve `openWindow(id)` ile açılır:

```html
<div class="modal-overlay" id="ornek-modal">
  <section class="modal win">
    <header class="win-head"><h2>Başlık</h2><button class="win-close" title="Kapat" aria-label="Kapat"><svg class="ic"><use href="#i-kapat"/></svg></button></header>
    <div class="win-body">…</div>
    <footer class="win-foot">…</footer>
  </section>
</div>
```

Genişlik için `win--narrow` ya da `win--wide`, sabit yükseklik için `win--tall` eklenir. 719 pikselin altında hepsi alttan açılan sayfaya dönüşür, ayrıca kural yazmak gerekmez. `openWindow` ve `closeModalWithAnimation` odağı pencereye alır, `Escape` ile kapatır ve odağı geldiği düğmeye geri verir.

Tarayıcının ve telefonun Geri tuşu da en üstteki pencereyi kapatır (`back_button.js`). `.modal-overlay` olan her pencere bunu kendiliğinden kazanır; başka türden bir panel `watchLayer(el)` ile eklenir.

Yazı yazılan pencerede açılırken `rememberFields(kutu)`, kapanırken `await mayDropTyped(kutu)` çağrılır; yazılan kaydedilmediyse önce sorulur. Çok satırlı alanda Ctrl + Enter ana düğmeye basar.

## Kaybolmaması gerekenler

- **Geri alınabilen iş sorulmaz, geri alınır:** çizgi ya da not silinince, kitabın yeri değişince bildirimde "Geri al" çıkar (`showToast(…, { label, run })`). Yalnız geri dönüşü olmayan iş (kitap silmek gibi) önceden sorar.
- **Okuyucu seçimleri hatırlar:** sayfa boyu, yazı boyu, tema ve son sayfa. Uzağa gidilince "N. sayfaya dön" düğmesi görünür.
- **Sıralama:** "Kendi sıram" ayrı bir seçenektir; kitap yalnız orada ya da hiç elle dizilmemiş "Son eklenen" rafında sürüklenir.
- **Uygulama kapanırsa** tek bir bildirim çıkar (`noteServerLost`) ve bağlantı gelince ekran kendini yeniler. Her düğme kendi hatasını ayrıca yazmaz.
- **Eklenemeyen dosya** rafta kartıyla kalır ve nedenini söyler (`failUpload`). Açılamayan PDF rafa hiç konmaz (`find_pdf_problem`).

## Hareket

- Yalnız `transform` ve `opacity` hareket eder. Genişlik, yükseklik, gölge ve bulanıklık hareket etmez.
- İlerleme çubukları `scaleX` kullanır.
- Hareket bir şeyin nereden geldiğini gösterir: pencere açılır, telefonda alttan çıkar, kapak okuyucuya taşınır. Süs için hareket eklenmez.
- Okuma alanında sürekli dönen ya da yanıp sönen bir şey olmaz.
- `prefers-reduced-motion: reduce` seçiliyse geçişler kapanır.

`static/js/motion.js` ortak işleri `window.Motion` altında toplar: `enter`, `exit`, `stagger` (en çok 12 öğe), `flip`, `glidePill`, `transition` (View Transitions; desteklenmiyorsa işi hemen yapar) ve `reduced`.

## Dil

- Kullanıcıya "sen" denir, cümleler kısadır.
- Düğmede ne olacağı yazar: "Kartı ekle", "Şifreyi kaldır".
- Hata iletisi ne olduğunu ve ne yapılabileceğini söyler. Ölçülmemiş bir değer (okuma hızı gibi) sayı olarak gösterilmez.
