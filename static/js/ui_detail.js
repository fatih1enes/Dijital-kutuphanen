/* ═══════════ ui_detail.js — Kitap ayrıntısı: sağdan gelen sayfa, raftan uçan kapak ═══════════ */

const DETAIL_COVER_IN_MS = 420;
const DETAIL_COVER_OUT_MS = 340;
const DETAIL_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

let detailSource = null; // raftaki kapak: ayrıntı açıkken yeri boş durur
let detailFlight = null;

function detailBookByHash(hash) {
  return (window.allBooks || []).find(b => b.hash === hash) || null;
}

function isBookAnalyzed(b) {
  const known = b.category && b.category !== 'Bilinmeyen' && b.category !== 'Bilinmiyor';
  return Boolean(known && !/Analiz başarısız|API anahtarı yok/.test(b.summary || ''));
}

// ─── KAPAĞIN YOLU ────────────────────────────────────────────────────────────
function setDetailSource(el) {
  if (detailSource && detailSource !== el) detailSource.style.visibility = '';
  detailSource = el || null;
  if (detailSource) detailSource.style.visibility = 'hidden';
}

function visibleRect(el) {
  const r = el?.isConnected ? el.getBoundingClientRect() : null;
  return r?.width && r.height && r.bottom > 0 && r.top < window.innerHeight ? r : null;
}

// Yarıda kesilirse yeni uçuş, kapağın o an bulunduğu yerden başlar
function flyDetailCover(book, from, to, duration, onLand) {
  let start = from;
  if (detailFlight) {
    start = detailFlight.cover.getBoundingClientRect();
    detailFlight.layer.remove();
    detailFlight = null;
  }
  if (!start || !to || isMotionReduced()) {
    onLand();
    return;
  }
  const layer = document.createElement('div');
  layer.className = 'detail-flight';
  layer.setAttribute('aria-hidden', 'true');
  const cover = document.createElement('div');
  cover.className = 'fly-cover';
  cover.style.cssText = `left:${to.left}px; top:${to.top}px; width:${to.width}px; height:${to.height}px;`;
  cover.innerHTML = bookCoverHtml(book);
  layer.append(cover);
  document.body.append(layer);
  const flight = { layer, cover };
  detailFlight = flight;
  cover.animate([
    { transform: `translate(${start.left - to.left}px, ${start.top - to.top}px) scale(${start.width / to.width}, ${start.height / to.height})` },
    { transform: 'none' }
  ], { duration, easing: DETAIL_EASE }).finished.catch(() => {}).then(() => {
    if (detailFlight !== flight) return;
    detailFlight = null;
    onLand();
    layer.remove();
  });
}

// ─── İÇERİK ──────────────────────────────────────────────────────────────────
function detailHtml(b) {
  const progress = getBookReadingProgress(b);
  const pages = Number.parseInt(b.sayfa_sayisi, 10) || 0;
  const topic = [b.category && b.category !== 'Bilinmeyen' ? b.category : '', pages ? `${pages} sayfa` : ''].filter(Boolean).join(', ');
  const page = Number.parseInt(b.okunulan_sayfa, 10) || 0;
  const isPdf = /\.pdf$/i.test(b.file || '');
  const vaulted = Boolean(window.OfflineVault?.isBookVaulted(b.hash));
  const analyzed = isBookAnalyzed(b);
  const keywords = (b.keywords || '').split(',').map(k => k.trim()).filter(Boolean);
  const read = progress?.pct >= 100 ? 'Bitti' : (progress ? `%${progress.pct} okundu` : '');

  return `
    <div class="detail-hero">
    <div class="detail-top">
      <button type="button" class="icon-btn" id="detail-edit-btn" onclick="toggleEditMode('${b.hash}')" aria-expanded="false" title="Düzenle" aria-label="Düzenle">${iconHtml('kalem')}</button>
      <button type="button" class="icon-btn" id="detail-more-btn" onclick="toggleDetailMenu()" aria-expanded="false" aria-controls="detail-menu" title="Diğer işlemler" aria-label="Diğer işlemler">${iconHtml('nokta')}</button>
      <button type="button" class="icon-btn" data-autofocus onclick="closeModalDirect()" title="Kapat (Esc)" aria-label="Kapat">${iconHtml('kapat')}</button>
      <div class="detail-menu" id="detail-menu" inert>
        <button type="button" id="btn-modal-fav" onclick="toggleFavorite('${b.hash}')">${b.is_favorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}</button>
        <button type="button" id="btn-modal-vault-${b.hash}" onclick="toggleVaultBookByHash('${b.hash}')">${vaulted ? 'Çevrimdışı kopyayı sil' : 'Çevrimdışı kaydet'}</button>
        <button type="button" onclick="window.open('/api/download/${b.hash}', '_blank')">Dosyayı indir</button>
        <label class="detail-menu-file">Kapağı değiştir<input type="file" accept="image/*" onchange="uploadCover('${b.hash}', this)"></label>
        ${analyzed ? `<button type="button" onclick="reanalyzeBookModal('${b.hash}')">Özeti yeniden çıkar</button>` : ''}
        ${isPdf ? `<button type="button" onclick="compressBook('${b.hash}')">Dosyayı küçült</button>` : ''}
        <p>Kitabı ve notları dışa aktar</p>
        <a href="/api/books/${b.hash}/export/obsidian" download>Obsidian notu (.md)</a>
        <a href="/api/books/${b.hash}/export/anki" download>Anki kartları (.tsv)</a>
        <a href="/api/books/${b.hash}/export/bibtex" download>BibTeX kaydı (.bib)</a>
        <button type="button" class="detail-menu-danger" onclick="deleteBook('${b.hash}')">Kitaplıktan sil</button>
      </div>
    </div>
    <div class="detail-head">
      <div class="detail-cover" style="${coverSizeStyle(b)}">${b.has_cover ? coverImgHtml(b).replace('loading="lazy" ', '') : coverArtHtml(b)}</div>
      <div class="detail-title-block">
        <h2 id="modal-book-title">${esc(b.title) || 'İsimsiz kitap'}</h2>
        ${knownAuthor(b) ? `<p class="detail-author">${esc(b.author)}</p>` : ''}
        ${topic ? `<p class="detail-meta">${esc(topic)}</p>` : ''}
        ${read ? `<p class="detail-read"><span><span style="transform:scaleX(${progress.pct / 100})"></span></span>${read}</p>` : ''}
      </div>
    </div>
    </div>
    <div class="detail-body">
    <div class="detail-actions" id="detail-main-actions">
      <button type="button" class="btn-modal-primary" onclick="readDetailBook('${b.hash}')">${page > 1 ? `${page}. sayfadan oku` : 'Okumaya başla'}</button>
      <button type="button" class="btn-modal-secondary" onclick="openColModal('${b.hash}')">Koleksiyona ekle</button>
    </div>
    <div id="detail-view">
      ${analyzed
        ? `<p class="detail-summary">${esc(b.summary) || 'Bu kitabın özeti yok. Düzenle diyerek kendin yazabilirsin.'}</p>`
        : `<p class="detail-summary">Bu kitabın özeti ve konusu henüz çıkarılmadı.</p>
           <button type="button" class="btn-modal-secondary detail-analyze" id="btn-reanalyze-${b.hash}" onclick="reanalyzeBookModal('${b.hash}')">Özetini çıkar</button>`}
      ${keywords.length ? `
        <h3>Geçen konular</h3>
        <p class="detail-keywords">${keywords.map(k => `<button type="button" data-keyword="${encData(k)}">${esc(k)}</button>`).join('')}</p>` : ''}
      <h3>Notların</h3>
      <div id="detail-notes" class="detail-notes"></div>
      ${b.file ? `<p class="detail-file">${esc(b.file)}</p>` : ''}
    </div>
    <form id="edit-form-${b.hash}" class="detail-form" hidden onsubmit="event.preventDefault(); saveBookEdit('${b.hash}')">
      <label for="edit-title-${b.hash}">Kitabın adı</label>
      <input type="text" id="edit-title-${b.hash}" maxlength="255" value="${esc(b.title)}">
      <label for="edit-author-${b.hash}">Yazar</label>
      <input type="text" id="edit-author-${b.hash}" maxlength="255" value="${esc(b.author)}">
      <label for="edit-topic-${b.hash}">Konu</label>
      <input type="text" id="edit-topic-${b.hash}" maxlength="100" list="edit-topics" autocomplete="off" placeholder="Örneğin Roman ya da Tarih" value="${isUnknownTopic(b.category) ? '' : esc(b.category)}">
      <datalist id="edit-topics">${knownTopics().map(t => `<option value="${esc(t)}"></option>`).join('')}</datalist>
      <label for="edit-summary-${b.hash}">Özet</label>
      <textarea id="edit-summary-${b.hash}" rows="9">${esc(b.summary)}</textarea>
      <div class="detail-actions">
        <button type="submit" class="btn-modal-primary btn-modal-save">Kaydet</button>
        <button type="button" class="btn-modal-secondary" onclick="closeDetailForm()">Vazgeç</button>
      </div>
    </form>
    </div>`;
}

// Kitaplıkta kullanılan konular; yeni yazılan konu da kabul edilir
function knownTopics() {
  return [...new Set((window.allBooks || []).map(b => b.category).filter(t => t && !isUnknownTopic(t)))].sort((a, b) => a.localeCompare(b, 'tr'));
}

function renderDetail(b) {
  const box = document.getElementById('modal-content');
  if (!box) return;
  const panel = document.getElementById('modal-box');
  panel.dataset.hash = b.hash;
  box.innerHTML = detailHtml(b);
  box.querySelectorAll('[data-keyword]').forEach(btn => btn.addEventListener('click', () => {
    const keyword = decodeURIComponent(btn.dataset.keyword);
    closeModalDirect();
    const input = document.getElementById('search-input');
    if (!input) return;
    input.value = keyword;
    input.dispatchEvent(new Event('input'));
  }));
  void loadDetailNotes(b.hash);
}

// Kaydedilen bilgi ya da yeni özet, sayfa kapanmadan yerine yazılır
function refreshDetail(hash) {
  if (window.currentModalHash !== hash || !document.getElementById('modal')?.classList.contains('open')) return;
  const book = detailBookByHash(hash);
  if (book) renderDetail(book);
}
window.refreshDetail = refreshDetail;

async function loadDetailNotes(hash) {
  const get = async (what) => {
    const res = await apiFetch(`/api/books/${hash}/${what}`);
    return res?.ok ? (await res.json())[what] || [] : [];
  };
  let notes = [];
  let marks = [];
  try {
    [notes, marks] = await Promise.all([get('annotations'), get('bookmarks')]);
  } catch (err) {
    console.warn('Notlar okunamadı:', err);
  }
  const box = document.getElementById('detail-notes');
  if (!box || window.currentModalHash !== hash) return;
  if (!notes.length && !marks.length) {
    box.innerHTML = '<p>Okurken bir cümleyi seçince altını çizebilir ya da not ekleyebilirsin. Hepsi burada toplanır.</p>';
    return;
  }
  const counts = [notes.length ? `${notes.length} notun` : '', marks.length ? `${marks.length} yer imin` : ''].filter(Boolean).join(' ve ');
  const latest = notes.filter(n => (n.secilen_metin || '').trim()).slice(-3).reverse();
  box.innerHTML = `<p>Bu kitapta ${counts} var.</p>` + latest.map(n => `
    <button type="button" class="detail-note" data-page="${Number(n.sayfa_no) || 1}">
      <span class="detail-note-quote">${esc(n.secilen_metin)}</span>
      ${n.not_metni ? `<span class="detail-note-text">${esc(n.not_metni)}</span>` : ''}
      <span class="detail-note-page">Sayfa ${Number(n.sayfa_no) || 1}</span>
    </button>`).join('');
  box.querySelectorAll('.detail-note').forEach(btn => btn.addEventListener('click', () => {
    readDetailBook(hash, Number(btn.dataset.page));
  }));
}

function readDetailBook(hash, page = null) {
  const book = detailBookByHash(hash);
  if (book) openBookWithMorph(document.querySelector('#modal .detail-cover'), book, page);
}
window.readDetailBook = readDetailBook;

// ─── AÇ / KAPAT ──────────────────────────────────────────────────────────────
function openModal(b, sourceEl = null) {
  const modalEl = document.getElementById('modal');
  const panel = document.getElementById('modal-box');
  if (!b || !modalEl || !panel) return;
  const wasOpen = modalEl.classList.contains('open');
  const origin = sourceEl instanceof HTMLElement && sourceEl.isConnected ? sourceEl : null;
  const card = origin || document.querySelector(`#grid-view .book-card[data-hash="${b.hash}"]`);
  const shelfCover = card?.matches('.card-cover') ? card : card?.querySelector('.card-cover, .td-cover > *');
  const from = wasOpen ? null : visibleRect(shelfCover);

  window.currentModalHash = b.hash;
  renderDetail(b);
  panel.scrollTop = 0;
  modalEl._sourceTriggerEl = origin || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  document.body.classList.add('modal-open');
  // Motion.exit yarıdaysa geçersiz kalsın
  modalEl._motionToken = (modalEl._motionToken || 0) + 1;

  const slot = panel.querySelector('.detail-cover');
  if (from) slot.style.setProperty('--oran', (from.width / from.height).toFixed(4));
  const settled = slot.getBoundingClientRect();
  const shift = new DOMMatrixReadOnly(getComputedStyle(panel).transform).m41; // sayfa o an ekranın sağında bekliyor
  const to = new DOMRect(settled.left - shift, settled.top, settled.width, settled.height);

  modalEl.classList.remove('closing');
  modalEl.classList.add('open');
  setDetailSource(from ? shelfCover : null);
  if (from) {
    slot.style.visibility = 'hidden';
    flyDetailCover(b, from, to, DETAIL_COVER_IN_MS, () => { slot.style.visibility = ''; });
  }
  if (!wasOpen) activateModalFocus(modalEl);
}

async function closeModalDirect() {
  const modalEl = document.getElementById('modal');
  if (!modalEl?.classList.contains('open')) return;
  const form = modalEl.querySelector('.detail-form:not([hidden])');
  if (form && !(await mayDropTyped(form))) return;
  const book = detailBookByHash(window.currentModalHash);
  const slot = modalEl.querySelector('.detail-cover');
  const source = detailSource;
  const from = visibleRect(slot);
  const to = visibleRect(source);
  closeDetailMenu();
  if (book && from && to) {
    slot.style.visibility = 'hidden';
    flyDetailCover(book, from, to, DETAIL_COVER_OUT_MS, () => setDetailSource(null));
  } else {
    setDetailSource(null);
  }
  window.currentModalHash = null;
  closeModalWithAnimation(modalEl, () => { modalEl._sourceTriggerEl = null; });
}
window.closeModalDirect = closeModalDirect;

// Okuyucu üstünü örterken ayrıntı sessizce kalkar
function dismissBookDetails() {
  const modalEl = document.getElementById('modal');
  if (!modalEl) return;
  _clearModalFocusEntry(modalEl);
  setDetailSource(null);
  detailFlight?.layer.remove();
  detailFlight = null;
  window.currentModalHash = null;
  modalEl._sourceTriggerEl = null;
  const slot = modalEl.querySelector('.detail-cover');
  if (slot) slot.style.visibility = 'hidden';
  modalEl._motionToken = (modalEl._motionToken || 0) + 1;
  modalEl.classList.remove('open', 'closing');
  modalEl.classList.add('is-covered');
  setTimeout(() => modalEl.classList.remove('is-covered'), 320);
}
window.dismissBookDetails = dismissBookDetails;

// ─── DİĞER MENÜSÜ VE DÜZENLEME ───────────────────────────────────────────────
function closeDetailMenu() {
  const menu = document.getElementById('detail-menu');
  if (!menu?.classList.contains('open')) return false;
  const button = document.getElementById('detail-more-btn');
  if (menu.contains(document.activeElement)) button?.focus({ preventScroll: true });
  menu.classList.remove('open');
  menu.inert = true;
  button?.setAttribute('aria-expanded', 'false');
  return true;
}
window.closeDetailMenu = closeDetailMenu;

function toggleDetailMenu() {
  if (closeDetailMenu()) return;
  const menu = document.getElementById('detail-menu');
  if (!menu) return;
  menu.inert = false;
  menu.classList.add('open');
  document.getElementById('detail-more-btn')?.setAttribute('aria-expanded', 'true');
}
window.toggleDetailMenu = toggleDetailMenu;

document.addEventListener('click', (e) => {
  if (e.target.closest?.('#detail-more-btn')) return;
  if (e.target.closest?.('#detail-menu') && !e.target.closest('button, a')) return;
  closeDetailMenu();
});

function toggleEditMode(hash) {
  const form = document.getElementById(`edit-form-${hash}`);
  const view = document.getElementById('detail-view');
  const button = document.getElementById('detail-edit-btn');
  if (!form || !view) return;
  const editing = form.hidden;
  form.hidden = !editing;
  view.hidden = editing;
  document.getElementById('detail-main-actions').hidden = editing;
  button?.setAttribute('aria-expanded', String(editing));
  if (editing) {
    rememberFields(form);
    form.querySelector('input')?.focus({ preventScroll: true });
  } else button?.focus({ preventScroll: true });
}
window.toggleEditMode = toggleEditMode;

// Düzenleme açıksa onu bırakır; yazılan bir şey varsa önce sorar
function closeDetailForm() {
  const form = document.querySelector('.detail-form:not([hidden])');
  if (!form) return false;
  void mayDropTyped(form).then(ok => {
    if (!ok || form.hidden) return;
    form.reset();
    toggleEditMode(window.currentModalHash);
  });
  return true;
}
window.closeDetailForm = closeDetailForm;

async function saveBookEdit(hash) {
  const value = part => document.getElementById(`edit-${part}-${hash}`).value.trim();
  const data = { kitap_adi: value('title'), yazar: value('author'), ozet: value('summary') };
  // Konu yalnız değiştiyse gönderilir; silinirse kitap "Konusu belirsiz" olur
  const topicBox = document.getElementById(`edit-topic-${hash}`);
  if (topicBox.value.trim() !== topicBox.defaultValue.trim()) data.kategori = value('topic') || 'Bilinmeyen';
  try {
    const res = await apiFetch(`/api/books/${hash}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    if (!res?.ok) {
      const problem = res ? await res.json().catch(() => ({})) : {};
      throw new Error(problem.detail || problem.message || 'Sunucuya ulaşılamadı.');
    }
    await loadBooksFromAPI();
    refreshDetail(hash);
    showToast('Değişiklikler kaydedildi.', 'success');
  } catch (err) {
    console.error('saveBookEdit:', err);
    showToast(`Kaydedilemedi. ${err?.message || ''}`.trim(), 'error');
  }
}
window.saveBookEdit = saveBookEdit;

async function reanalyzeBookModal(hash) {
  const btn = document.getElementById(`btn-reanalyze-${hash}`);
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Kitap inceleniyor…';
  }
  showToast('Kitap inceleniyor, bir dakika sürebilir.', 'info');
  try {
    const res = await apiReanalyzeBook(hash);
    if (res.status !== 'success') throw new Error(res.message || 'Yapay zekâ anahtarını Ayarlar’dan kontrol et.');
    await loadBooksFromAPI();
    refreshDetail(hash);
    showToast('Özet hazır.', 'success');
  } catch (err) {
    showToast(`Özet çıkarılamadı. ${err?.message || ''}`.trim(), 'warning');
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Özetini çıkar';
    }
  }
}
window.reanalyzeBookModal = reanalyzeBookModal;

async function compressBook(hash) {
  const ok = await showAppConfirm('Resimleri biraz sıkıştırıp dosyayı küçültür. Dosyanın eski hâli yedeklenir.', 'Dosya küçültülsün mü?', 'Küçült', false);
  if (!ok) return;
  showToast('Dosya küçültülüyor…', 'info');
  try {
    const res = await apiFetch(`/api/books/${encodeURIComponent(hash)}/compress`, { method: 'POST' });
    const data = res ? await res.json() : {};
    if (!res?.ok) throw new Error(data.detail || data.message || 'Sunucuya ulaşılamadı.');
    if (data.success) {
      showToast(`Dosya ${data.old_mb} MB’tan ${data.new_mb} MB’a indi.`, 'success');
      void loadBooksFromAPI();
    } else {
      showToast(data.message || 'Dosya daha fazla küçültülemiyor.', 'info');
    }
  } catch (err) {
    showToast(`Dosya küçültülemedi. ${err?.message || ''}`.trim(), 'error');
  }
}
window.compressBook = compressBook;
