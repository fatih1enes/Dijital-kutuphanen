/* ═══════════ ui_library.js — Kitaplık: bölümler, konular, kapaklar, kaldığın kitap ═══════════ */

// ─── KAPAKLAR ────────────────────────────────────────────────────────────────
// Kapağı olmayan kitap konusunun rengiyle ciltlenir: aynı konudaki kitaplar rafta birbirini tutar.
const TOPIC_CLOTHS = [
  [/edebiyat|kurgu|roman|şiir/i, ['#7d2f27', '#8a4a22', '#6a2f3c']],
  [/felsefe/i, ['#2f4560', '#4a3f5c', '#35504f']],
  [/tarih|arkeoloji/i, ['#8a5f1f', '#6e4a24', '#77652a']],
  [/bilim|teknoloji|mühendis|matematik|fizik/i, ['#2f4f45', '#3f5a34', '#2c4c58']],
  [/psikoloji|gelişim/i, ['#633f54', '#4f3a55', '#7a4a4a']],
  [/siyaset|strateji|hukuk|toplum|sosyoloji/i, ['#41392e', '#4d4a3a', '#37424a']],
  [/din|maneviyat|tasavvuf/i, ['#5c6238', '#3f5346', '#74592e']],
  [/ekonomi|işletme|finans/i, ['#55602f', '#6b5f2a', '#44563a']],
  [/sanat|müzik|mimari/i, ['#9a4f2b', '#8a3f35', '#96642a']]
];
const PLAIN_CLOTHS = ['#5d5140', '#4d5348', '#6b5646'];

function hashNumber(value) {
  let n = 0;
  for (const ch of String(value || '')) n = (n * 31 + ch.codePointAt(0)) >>> 0;
  return n;
}

function clothColor(b) {
  const cloths = TOPIC_CLOTHS.find(([match]) => match.test(b.category || ''))?.[1] || PLAIN_CLOTHS;
  return cloths[hashNumber(b.hash) % cloths.length];
}

// Adı bulunamayan kitap dosya adıyla kayıtlıdır; alt çizgiler boşluk olarak gösterilir
function readableTitle(name) {
  const text = String(name || '').trim();
  if (!text.includes('_') || /\s/.test(text)) return text;
  const clean = text.replace(/_+/g, ' ').trim();
  return clean ? clean[0].toLocaleUpperCase('tr') + clean.slice(1) : text;
}

// Yazarı bulunamayan kitaplarda "Bilinmeyen Yazar" yazmak yerine satır boş bırakılır
function knownAuthor(b) {
  return b.author && !/^bilinmeyen/i.test(b.author) ? b.author : '';
}

function coverSizeStyle(b) {
  const n = hashNumber(b.hash);
  const ratio = b.has_cover ? 0.707 : [0.66, 0.65, 0.69, 0.655, 0.68][n % 5];
  return `--oran:${ratio};`;
}

// Kelimenin yaklaşık eni, yazı boyunun katı olarak: "m" geniş, "i" ve "l" dardır
function wordWidth(word) {
  let width = 0;
  for (const ch of word) width += /[mwMW]/.test(ch) ? 0.93 : (/[iıljtfr.,'’:;-]/.test(ch) ? 0.4 : (/[A-ZÇĞİÖŞÜ0-9]/.test(ch) ? 0.74 : 0.57));
  return width;
}

function coverArtHtml(b) {
  const title = b.title || 'İsimsiz';
  // En uzun kelime kapağa sığsın: başlık kelime ortasından bölünmez
  const widestWord = Math.max(...title.split(/\s+/).map(wordWidth), 0.4);
  const base = title.length > 48 ? 8.4 : (title.length > 26 ? 10 : (title.length > 14 ? 11.8 : 13.5));
  const size = Math.max(5.6, Math.min(base, 68 / widestWord)).toFixed(1);
  const topic = b.category && !isUnknownTopic(b.category) ? b.category : '';
  const bound = hashNumber(b.hash + 'cilt') % 20 < 11;
  return `<span class="cover-art${bound ? ' cover-art--bez' : ''}" style="--bez:${clothColor(b)}; --punto:${size}cqw;">
      <span class="cover-art-topic">${esc(topic)}</span><span class="cover-art-title">${esc(title)}</span><span class="cover-art-author">${esc(knownAuthor(b))}</span>
    </span>`;
}

function coverImgHtml(b) {
  return `<img src="${getBookCoverUrl(b.hash)}" alt="" loading="lazy" decoding="async" draggable="false" onload="coverLoaded(this)">`;
}

// Kutu, resim görünmeden önce onun gerçek oranını alır; yazı ve komşular yerinden oynamaz.
function coverLoaded(img) {
  if (!img?.naturalWidth || !img.naturalHeight) return;
  const ratio = Math.min(1.8, Math.max(0.5, img.naturalWidth / img.naturalHeight));
  img.closest('.card-cover, .continue-cover-box, .other-cover, .detail-cover')?.style.setProperty('--oran', ratio.toFixed(4));
  img.classList.add('loaded');
}
window.coverLoaded = coverLoaded;

// ─── BÖLÜMLER ────────────────────────────────────────────────────────────────
let lastLibraryView = 'grid';
let currentSection = 'library';

function syncSectionNav() {
  document.body.dataset.section = currentSection;
  document.querySelectorAll('.lib-nav-btn[data-section]').forEach(btn => {
    if (btn.dataset.section === currentSection) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
  document.getElementById('btn-view-grid')?.setAttribute('aria-pressed', String(lastLibraryView !== 'table'));
  document.getElementById('btn-view-table')?.setAttribute('aria-pressed', String(lastLibraryView === 'table'));
  syncEmptyLibraryText();
  syncShelves();
}

// Boş kitaplıkta her bölüm kendi boşluğunu anlatır; hepsi aynı kartı göstermez
const EMPTY_SECTIONS = {
  review: ['Tekrar edecek kartın yok', 'Okurken işaretlediğin cümleler burada soru kartına dönüşür. Başlamak için bir kitap ekle.'],
  stats: ['Henüz okuma bilgin yok', 'Hangi günler okuduğun ve kitapların ne zaman biteceği burada görünür. Başlamak için bir kitap ekle.']
};

function syncEmptyLibraryText() {
  const zone = document.getElementById('import-zone');
  const title = zone?.querySelector('.hero-title');
  const why = document.getElementById('empty-section-why');
  if (!title || !why) return;
  const [heading, reason] = EMPTY_SECTIONS[currentSection] || ['Kitaplığında kitap yok', ''];
  title.textContent = heading;
  why.textContent = reason;
  why.hidden = !reason;
  zone.querySelector('.hero-subtitle').hidden = Boolean(reason);
}

// setView her görünüm değişiminde çağırır
function noteViewChanged(view) {
  if (view === 'stats') {
    if (currentSection === 'library') currentSection = 'stats';
  } else {
    currentSection = 'library';
    lastLibraryView = view;
  }
  syncSectionNav();
}

function goToSection(section) {
  if (section === 'library' && isShelfOpen()) {
    openShelf(null);
    if (currentSection === 'library') return;
  }
  if (section === currentSection) {
    window.scrollTo({ top: 0, behavior: isMotionReduced() ? 'auto' : 'smooth' });
    return;
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (section === 'library') {
    setView(lastLibraryView);
    return;
  }
  currentSection = section;
  if (window.currentView === 'stats') syncSectionNav();
  else setView('stats');
  if (typeof switchStatsSubtab === 'function') switchStatsSubtab(section === 'review' ? 'srs' : 'analytics');
}
window.goToSection = goToSection;

// İstatistik ekranındaki sekmeler de üst menüyü günceller
function noteStatsTab(tab) {
  if (currentSection === 'library') return;
  currentSection = tab === 'srs' ? 'review' : 'stats';
  syncSectionNav();
}
window.noteStatsTab = noteStatsTab;

function setDueCount(count) {
  const el = document.getElementById('nav-due-count');
  if (el) el.textContent = count > 0 ? String(count) : '';
}
window.setDueCount = setDueCount;

// ─── RAFLAR: favoriler ve koleksiyonlar ──────────────────────────────────────
const iconHtml = (name) => `<svg class="ic" aria-hidden="true"><use href="#i-${name}"/></svg>`;

function isShelfOpen() {
  return Boolean(window.showOnlyFav) || (window.activeCollection || 'all') !== 'all';
}

// null: bütün kitaplık, 'fav': favoriler, diğerleri koleksiyon numarası
function openShelf(id) {
  window.showOnlyFav = id === 'fav';
  window.activeCollection = id === null || id === 'fav' ? 'all' : String(id);
  window.activeCategory = 'all';
  if (id !== null) setSearchValue('');
  window._skipNextGridFlip = true;
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (window.currentView === 'stats') setView(lastLibraryView);
  render();
  void searchInsideBooks();
}
window.openShelf = openShelf;

let shelvesKey = '';
function syncShelves() {
  const menu = document.getElementById('collection-menu');
  if (!menu) return;
  const books = window.allBooks || [];
  const counts = new Map();
  let favorites = 0;
  for (const b of books) {
    if (b.is_favorite) favorites++;
    for (const id of b.collections || []) counts.set(String(id), (counts.get(String(id)) || 0) + 1);
  }
  const open = currentSection !== 'library' ? null : (window.showOnlyFav ? 'fav' : (isShelfOpen() ? String(window.activeCollection) : null));
  const shelves = [
    { id: 'fav', name: 'Favoriler', icon: 'kalp', count: favorites },
    ...(window.allCollections || []).map(c => ({ id: String(c.id), name: c.isim, icon: 'klasor', count: counts.get(String(c.id)) || 0 }))
  ];
  const key = JSON.stringify([shelves, open]);
  if (key === shelvesKey) return;
  shelvesKey = key;
  menu.innerHTML = [{ id: '', name: 'Bütün kitaplar', icon: 'kitaplik' }, ...shelves].map(s =>
    `<button type="button" class="dropdown-item${(s.id || null) === open ? ' active' : ''}" role="option" data-shelf="${esc(s.id)}">${iconHtml(s.icon)}<span>${esc(s.name)}</span></button>`).join('') +
    `<button type="button" class="dropdown-item" data-add>${iconHtml('ekle')}<span>Koleksiyon ekle</span></button>`;
  menu.querySelectorAll('.dropdown-item').forEach(btn => btn.addEventListener('click', () => {
    closeCustomDropdown(document.getElementById('dropdown-collection'), { restoreFocus: false });
    if ('add' in btn.dataset) openColModal(null);
    else openShelf(btn.dataset.shelf || null);
  }));
}
window.syncShelves = syncShelves;

// ─── KONULAR VE SÜZGEÇLER ────────────────────────────────────────────────────
let topicRowKey = '';

// Konusu bulunamayan kitaplar adıyla değil durumuyla anılır ve en sonda durur
const isUnknownTopic = (name) => /^bilinm(eyen|iyor)$/i.test(name || '');
const topicName = (name) => isUnknownTopic(name) ? 'Konusu belirsiz' : name;

function pickRowTopics() {
  const counts = new Map();
  (window.allBooks || []).forEach(b => { if (b.category) counts.set(b.category, (counts.get(b.category) || 0) + 1); });
  const byCount = [...counts.entries()].sort((a, b) => isUnknownTopic(a[0]) - isUnknownTopic(b[0]) || b[1] - a[1] || a[0].localeCompare(b[0], 'tr'));
  const room = (document.getElementById('lib-toolbar')?.clientWidth || 1100) - 230; // "Tümü" ve "Diğer konular" için pay
  let used = 0;
  let fits = 0;
  for (const [name] of byCount) {
    used += name.length * 7.8 + 58;
    if (used > room) break;
    fits++;
  }
  return { row: byCount.slice(0, fits), rest: byCount.slice(fits) };
}

// Sığmayan konular masaüstünde "Diğer konular" menüsünde, telefonda aynı satırın devamında durur
function topicButton([name, count], extra = '') {
  return `<button type="button" class="lib-topic${extra}" data-topic="${esc(name)}">${esc(topicName(name))}<span class="topic-count">${count}</span></button>`;
}

function renderTopics() {
  const list = document.getElementById('topic-list');
  if (!list) return;
  const { row, rest } = pickRowTopics();
  const key = JSON.stringify([row, rest]);
  if (key !== topicRowKey || !list.children.length) {
    topicRowKey = key;
    list.innerHTML = '<button type="button" class="lib-topic" data-topic="all">Tümü</button>' +
      row.map(topic => topicButton(topic)).join('') +
      rest.map(topic => topicButton(topic, ' lib-topic--rest')).join('');
    list.querySelectorAll('.lib-topic').forEach(btn => btn.addEventListener('click', () => selectCat(btn.dataset.topic)));
  }
  const active = window.activeCategory;
  list.querySelectorAll('.lib-topic').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.topic === active)));

  const more = document.getElementById('dropdown-category');
  const trigger = document.getElementById('category-trigger');
  const isOther = active !== 'all' && !row.some(([name]) => name === active);
  if (more) more.hidden = !rest.length && !isOther;
  if (trigger) {
    trigger.textContent = isOther ? topicName(active) : 'Diğer konular';
    trigger.setAttribute('aria-pressed', String(isOther));
  }
  if (window.allBooks?.length) document.querySelector('.lib-topics-wrap').hidden = row.length + rest.length < 2;
}
window.renderTopics = renderTopics;
window.addEventListener('resize', debounceLater(() => { if (window.currentView !== 'stats') renderTopics(); }, 200));

function debounceLater(fn, wait) {
  let timer = null;
  return () => { clearTimeout(timer); timer = setTimeout(fn, wait); };
}

const SORT_LABELS = {
  recent: 'Son eklenen',
  custom: 'Kendi sıram',
  title_asc: 'A’dan Z’ye',
  title_desc: 'Z’den A’ya',
  author_asc: 'Yazara göre',
  progress_desc: 'En çok okunan'
};

function setSearchValue(value) {
  const input = document.getElementById('search-input');
  if (input) input.value = value;
}

function shelfTitle(activeCol) {
  if (currentQuery()) return 'Arama sonuçları';
  if (window.showOnlyFav) return 'Favorilerin';
  return activeCol ? activeCol.isim : 'Kitaplar';
}

// Araç satırı tek yerden, süzgeçlerin gerçek durumuna göre çizilir
function syncLibraryToolbar() {
  renderTopics();
  updateStats();
  syncShelves();

  const collections = window.allCollections || [];
  const activeCol = collections.find(c => String(c.id) === String(window.activeCollection));
  const title = document.getElementById('lib-title');
  if (title) title.textContent = shelfTitle(activeCol);
  document.body.classList.toggle('is-searching', Boolean(currentQuery()));
  document.body.classList.toggle('is-shelf', isShelfOpen());
  // Aramada hiç kitap çıkmadıysa sıralama, görünüm ve konuların bir işi kalmaz
  document.body.classList.toggle('is-bookless', Boolean(currentQuery()) && window.activeCategory === 'all' && getFiltered().length === 0);

  document.getElementById('collection-trigger')?.setAttribute('aria-pressed', String(isShelfOpen()));

  const sort = currentSort();
  const sortTrigger = document.getElementById('sort-trigger');
  if (sortTrigger) sortTrigger.querySelector('span').textContent = SORT_LABELS[sort] || SORT_LABELS.recent;
  document.querySelectorAll('#sort-menu .dropdown-item').forEach(item => {
    item.classList.toggle('active', item.dataset.sort === sort);
    item.setAttribute('aria-selected', String(item.dataset.sort === sort));
    // "Kendi sıram" yalnız kitaplar elle dizilince görünür
    if (item.dataset.sort === 'custom') item.style.display = hasCustomOrder() ? '' : 'none';
  });
}
window.syncLibraryToolbar = syncLibraryToolbar;

// ─── SAYFALARIN İÇİNDE ARAMA ─────────────────────────────────────────────────
// Aynı arama kutusu hem kitap bilgilerini (render) hem sayfa metinlerini tarar.
const PAGE_MATCH_LIMIT = 30;
let pageSearchToken = 0;

function currentQuery() {
  return (document.getElementById('search-input')?.value || '').trim();
}

function hasPageMatches() {
  return document.getElementById('page-matches')?.hidden === false;
}
window.hasPageMatches = hasPageMatches;

function syncSearchSummary(bookCount) {
  const box = document.getElementById('search-summary');
  const info = document.getElementById('result-info');
  if (!box || !info) return;
  const searching = Boolean(currentQuery());
  // Hiçbir yerde sonuç yoksa bunu zaten boş durum yazısı söyler
  box.hidden = !searching || !hasPageMatches();
  info.textContent = searching ? (bookCount ? '' : 'Bu adla kitap yok.') : '';
}

function showPageMatches(results, more = false) {
  const section = document.getElementById('page-matches');
  const link = document.getElementById('page-match-link');
  const list = document.getElementById('page-matches-list');
  if (!section || !link || !list) return;
  section.hidden = results.length === 0;
  link.hidden = results.length === 0;
  link.textContent = more
    ? `En az ${results.length} sayfada geçiyor`
    : `${results.length} sayfada geçiyor`;
  list.innerHTML = results.map(r => `
    <button type="button" class="page-match" data-hash="${esc(r.dosya_hash)}" data-page="${Number(r.sayfa_no) || 1}">
      <span class="page-match-book">${esc(readableTitle(r.kitap_adi))}<small>${esc([knownAuthor({ author: r.yazar }), `sayfa ${Number(r.sayfa_no) || 1}`].filter(Boolean).join(', '))}</small></span>
      <span class="page-match-text">${sanitizeDeepSnippet(r.snippet)}</span>
    </button>`).join('');
  list.querySelectorAll('.page-match').forEach(btn => {
    btn.addEventListener('click', () => {
      const marked = btn.querySelector('mark')?.textContent.trim();
      openWorkspaceAtPage(btn.dataset.hash, Number(btn.dataset.page), { find: [...new Set([currentQuery(), marked].filter(Boolean))] });
    });
  });
  const bookCount = getFiltered().length;
  syncSearchSummary(bookCount);
  updateEmptyStateUI(document.getElementById('empty-state'), bookCount);
}

function sanitizeDeepSnippet(snippet) {
  return esc(String(snippet || '').replace(/<mark class="deep-hl">/gi, '\u0001').replace(/<\/mark>/gi, '\u0002'))
    .replaceAll('\u0001', '<mark class="deep-hl">')
    .replaceAll('\u0002', '</mark>');
}

async function searchInsideBooks() {
  const token = ++pageSearchToken;
  const q = currentQuery();
  if (q.length < 3) {
    showPageMatches([]);
    return;
  }
  let results = [];
  let more = false;
  try {
    const res = await apiFetch(`/api/search/deep?q=${encodeURIComponent(q)}&limit=${PAGE_MATCH_LIMIT}`);
    if (res?.ok) {
      const seen = new Set(); // aynı sayfa birden çok parçadan gelebilir
      const found = (await res.json()).results || [];
      more = found.length >= PAGE_MATCH_LIMIT;
      results = found.filter(r => {
        const key = `${r.dosya_hash}:${r.sayfa_no}`;
        return !seen.has(key) && seen.add(key);
      });
    }
  } catch (err) {
    console.warn('Sayfa araması yapılamadı:', err);
  }
  if (token === pageSearchToken) showPageMatches(results, more); // geç gelen eski yanıt yenisini ezmesin
}

function scrollToPageMatches() {
  document.getElementById('page-matches')?.scrollIntoView({ block: 'start', behavior: isMotionReduced() ? 'auto' : 'smooth' });
}
window.scrollToPageMatches = scrollToPageMatches;

function runLibrarySearch() {
  if (window.currentView === 'stats') setView(lastLibraryView);
  // Aşağıdayken yazmaya başlayınca sonuçların başı görünsün
  const toolbar = document.getElementById('lib-toolbar');
  const header = document.getElementById('lib-header');
  if (toolbar && header) {
    const top = toolbar.getBoundingClientRect().top - header.offsetHeight;
    if (top < 0) window.scrollBy({ top, behavior: 'instant' });
  }
  window._skipNextGridFlip = true; // yazarken hareket yok, sonuç hemen görünür
  render();
  void searchInsideBooks();
}
window.runLibrarySearch = runLibrarySearch;

// ─── KALDIĞIN KİTAP ──────────────────────────────────────────────────────────
let continueReading = null;
let continueLoaded = false;
let otherHashes = [];

function formatTimeLeft(minutes) {
  if (minutes < 45) return `${Math.max(5, Math.round(minutes / 5) * 5)} dakika kadar`;
  if (minutes < 90) return '1 saat kadar';
  return `${Math.round(minutes / 60)} saat kadar`;
}

function formatQuoteDate(raw) {
  const date = new Date(`${String(raw || '').replace(' ', 'T')}Z`); // sunucu saati UTC tutar
  if (Number.isNaN(date.getTime())) return '';
  const dayStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((dayStart(new Date()) - dayStart(date)) / 86400000);
  if (days <= 0) return 'Bugün işaretledin';
  if (days === 1) return 'Dün işaretledin';
  if (days < 7) return `${days} gün önce işaretledin`;
  return date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
}

// Yarım kalan kitap yoksa bant, son eklenip hiç açılmamış kitabı önerir
function heroBook() {
  if (continueReading) return continueReading;
  const fresh = (window.allBooks || []).find(b => !(Number(b.okunulan_sayfa) > 1));
  if (!fresh) return null;
  return { hash: fresh.hash, title: fresh.title, author: fresh.author, has_cover: fresh.has_cover, category: fresh.category, page: 0, total_pages: fresh.sayfa_sayisi || 0, quote: null };
}

function renderContinueReading() {
  const section = document.getElementById('continue-reading');
  if (!section) return;
  renderOtherBooks();
  const c = heroBook();
  if (!c && !continueLoaded) return; // yeri ayrılmışsa bilgisi gelene kadar durur
  section.hidden = !c;
  document.body.classList.toggle('has-hero', Boolean(c));
  try { localStorage.setItem('kutuphane_devam', c ? '1' : '0'); } catch (_e) { /* depolama kapalı */ }
  if (!c) return;
  section.classList.remove('is-loading');
  section.dataset.hash = c.hash;

  const cover = document.getElementById('continue-cover');
  const coverKey = `${c.hash}|${c.title}|${window._coverBustMap?.[c.hash] || 0}`;
  if (cover && cover.dataset.key !== coverKey) {
    cover.dataset.key = coverKey;
    cover.innerHTML = `<span class="continue-cover-box" style="${coverSizeStyle(c)}">${c.has_cover ? coverImgHtml(c) : coverArtHtml(c)}</span>`;
  }
  showLastPage(c);
  const started = c.page > 1;
  cover?.setAttribute('aria-label', started ? `${c.title || 'Kitap'}, ${c.page}. sayfadan oku` : `${c.title || 'Kitap'}, okumaya başla`);
  document.getElementById('continue-title').textContent = c.title || 'İsimsiz';
  const nameLength = (c.title || '').length;
  if (nameLength > 24) section.dataset.ad = nameLength > 44 ? 'uzun' : 'orta';
  else delete section.dataset.ad;
  document.getElementById('continue-author').textContent = knownAuthor(c);
  document.getElementById('continue-label').textContent = started ? 'Okumaya devam et' : 'Okumaya başla';

  const pct = started ? Math.max(1, Math.round((c.page / c.total_pages) * 100)) : 0;
  const track = document.getElementById('continue-track');
  track.hidden = !started;
  track.setAttribute('aria-label', `Yüzde ${pct} okundu`);
  track.firstElementChild.style.transform = `scaleX(${pct / 100})`;
  let progress = c.total_pages ? `${c.total_pages} sayfa` : '';
  if (started) {
    const left = c.eta_minutes ? `bitmesine ${formatTimeLeft(c.eta_minutes)} var` : `${c.total_pages - c.page} sayfa kaldı`;
    progress = `${c.page}. sayfadasın, ${left}`;
  }
  document.getElementById('continue-progress').textContent = progress;

  const quote = document.getElementById('continue-quote');
  quote.hidden = !c.quote;
  if (c.quote) {
    document.getElementById('continue-quote-text').textContent = c.quote.text;
    document.getElementById('continue-quote-when').textContent = [formatQuoteDate(c.quote.created_at), `sayfa ${c.quote.page}`].filter(Boolean).join(', ');
  }
}
window.renderContinueReading = renderContinueReading;

// En son açık bırakılan sayfanın resmi. EPUB ve TXT'de sayfa resmi yoktur, yalnız kapak durur.
function showLastPage(c) {
  const holder = document.getElementById('continue-page');
  if (!holder) return;
  const book = (window.allBooks || []).find(b => b.hash === c.hash);
  const isPdf = /\.pdf$/i.test(book?.file || '');
  const key = isPdf ? `${c.hash}|${Math.max(1, c.page || 1)}` : '';
  if (holder.dataset.key === key) return;
  holder.dataset.key = key;
  holder.hidden = !key;
  holder.replaceChildren();
  // Dar pencerede ve telefonda görünmez, boşuna indirilmez
  if (!key || !matchMedia('(min-width: 900px)').matches) return;
  const img = new Image();
  img.alt = '';
  img.decoding = 'async';
  img.draggable = false;
  img.onload = () => {
    if (holder.dataset.key !== key) return;
    holder.append(img);
    void img.offsetWidth;
    img.classList.add('loaded');
  };
  img.onerror = () => { if (holder.dataset.key === key) holder.hidden = true; };
  img.src = `/api/books/${c.hash}/page-image/${Math.max(1, c.page || 1)}?w=760`;
}

let otherBooksKey = '';
function renderOtherBooks() {
  const section = document.getElementById('continue-others');
  const row = document.getElementById('others-row');
  if (!section || !row) return;
  const byHash = new Map((window.allBooks || []).map(b => [b.hash, b]));
  const books = otherHashes.filter(h => h !== continueReading?.hash).map(h => byHash.get(h)).filter(b => b && getBookReadingProgress(b));
  const settled = continueLoaded && (!otherHashes.length || (window.allBooks?.length && !window.isLibraryPartlyLoaded));
  if (!books.length && !settled) { // kitaplar gelene kadar yeri ayrılır, sonra raf aşağı kaymaz
    if (otherHashes.length) section.hidden = false;
    return;
  }
  section.hidden = books.length === 0;
  try { localStorage.setItem('kutuphane_yarim', books.length ? '1' : '0'); } catch (_e) { /* depolama kapalı */ }
  const key = JSON.stringify(books.map(b => [b.hash, b.title, b.okunulan_sayfa, window._coverBustMap?.[b.hash]]));
  if (key === otherBooksKey) return;
  otherBooksKey = key;
  row.innerHTML = books.map(b => {
    const { pct, readPage } = getBookReadingProgress(b);
    return `<button type="button" class="other" data-hash="${esc(b.hash)}" title="${esc(b.title)}">
      <span class="other-cover" style="${coverSizeStyle(b)}">${b.has_cover ? coverImgHtml(b) : coverArtHtml(b)}</span>
      <span class="other-text"><strong>${esc(b.title) || 'İsimsiz'}</strong><small>${readPage}. sayfa, %${pct}</small></span>
    </button>`;
  }).join('');
  row.querySelectorAll('.other').forEach(btn => btn.addEventListener('click', () => {
    const book = (window.allBooks || []).find(b => b.hash === btn.dataset.hash);
    if (book) openBookWithMorph(btn.querySelector('.other-cover'), book);
  }));
}

async function loadContinueReading() {
  try {
    const res = await apiFetch('/api/analytics/continue');
    if (!res?.ok) return;
    const data = await res.json();
    setDueCount(data.due_cards || 0);
    continueLoaded = true;
    otherHashes = data.others || [];
    const b = data.book;
    continueReading = b ? {
      hash: b.dosya_hash, title: readableTitle(b.kitap_adi), author: b.yazar, has_cover: b.has_cover, category: b.kategori,
      page: b.page, total_pages: b.total_pages, eta_minutes: b.eta_minutes, quote: b.quote
    } : null;
  } catch (err) {
    console.warn('Kaldığın kitap alınamadı:', err);
    if (!continueReading) showContinueFromDevice();
    return;
  }
  renderContinueReading();
}
window.loadContinueReading = loadContinueReading;

// Uygulamaya ulaşılamazken bant, bu cihazda en son okunan kitabı gösterir
function showContinueFromDevice() {
  if (!window.allBooks?.length) return;
  continueLoaded = true;
  const seen = readStoredPositions();
  const last = window.allBooks.filter(b => Number(b.okunulan_sayfa) > 1).sort((a, b) => (seen[b.hash]?.ts || 0) - (seen[a.hash]?.ts || 0))[0];
  const progress = last && getBookReadingProgress(last);
  if (progress && progress.readPage < progress.totalPages) {
    continueReading = { ...last, page: progress.readPage, total_pages: progress.totalPages, eta_minutes: null, quote: null };
  }
  renderContinueReading();
}
window.showContinueFromDevice = showContinueFromDevice;

// Okuyucu kapanınca bant o kitaba geçer; kalan süre ve alıntı sunucudan az sonra gelir
function noteBookClosed(book) {
  const progress = getBookReadingProgress(book);
  if (progress && progress.readPage < progress.totalPages) {
    const same = continueReading?.hash === book.hash ? continueReading : null;
    continueReading = {
      eta_minutes: null, quote: null, ...same,
      hash: book.hash, title: book.title, author: book.author, has_cover: book.has_cover, category: book.category,
      page: progress.readPage, total_pages: progress.totalPages
    };
    renderContinueReading();
  }
  setTimeout(loadContinueReading, 900);
}
window.noteBookClosed = noteBookClosed;

// Açılışta bandın yeri ayrılır; bilgisi gelince raf aşağı kaymaz
function reserveContinueReading() {
  let saved = {};
  try {
    saved = { hero: localStorage.getItem('kutuphane_devam') === '1', others: localStorage.getItem('kutuphane_yarim') === '1' };
  } catch (_e) { /* depolama kapalı */ }
  const section = document.getElementById('continue-reading');
  if (saved.hero && section?.hidden) {
    section.classList.add('is-loading');
    section.hidden = false;
    document.body.classList.add('has-hero');
  }
  if (saved.others) document.getElementById('continue-others').hidden = false;
}

function openContinueReading() {
  const c = heroBook();
  if (!c) return;
  const book = (window.allBooks || []).find(b => b.hash === c.hash);
  if (book) openBookWithMorph(document.getElementById('continue-cover'), book);
  else void openWorkspaceAtPage(c.hash, c.page || 1);
}

function openContinueDetails() {
  const hash = heroBook()?.hash;
  const book = (window.allBooks || []).find(b => b.hash === hash);
  if (book) openModal(book);
}
window.openContinueDetails = openContinueDetails;
window.openContinueReading = openContinueReading;

function openContinueQuote() {
  if (continueReading?.quote) void openWorkspaceAtPage(continueReading.hash, continueReading.quote.page);
}
window.openContinueQuote = openContinueQuote;

// ─── KİTAP EKLEME ────────────────────────────────────────────────────────────
function pickFiles() {
  document.getElementById('file-input').click();
}
window.pickFiles = pickFiles;

const ADD_TILE_LIMIT = 30;

// Küçük kitaplıkta rafın sonunda bir ekleme yeri durur
function syncAddTile(grid, shown) {
  let tile = grid.querySelector('.add-tile');
  const total = window.allBooks?.length || 0;
  const wanted = shown > 0 && total <= ADD_TILE_LIMIT && !isShelfOpen() && !currentQuery() && window.activeCategory === 'all' && !window.isSelectionMode;
  if (!wanted) {
    tile?.remove();
  } else {
    if (!tile) {
      tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'add-tile';
      tile.innerHTML = `<span class="add-tile-box">${iconHtml('ekle')}</span><span class="add-tile-name">Kitap ekle</span><span class="add-tile-note">${matchMedia('(hover: none)').matches ? 'PDF ya da EPUB seç' : 'Seç ya da buraya sürükle'}</span>`;
      tile.addEventListener('click', pickFiles);
    }
    if (grid.lastElementChild !== tile) grid.append(tile);
  }
  const grow = document.getElementById('grow-library');
  if (grow) grow.hidden = !(wanted && total < 7);
}

syncSectionNav();
