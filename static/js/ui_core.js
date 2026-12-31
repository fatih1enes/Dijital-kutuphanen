/* ═══════════ ui_core.js — UI Rendering, Grid, Table & Collections ═══════════ */
    window._coverBustMap = window._coverBustMap || {};

    function trNorm(val) {
      if (!val) return '';
      return String(val)
        .normalize('NFC')
        .replace(/İ/g, 'i')
        .replace(/I/g, 'ı')
        .toLocaleLowerCase('tr-TR');
    }
    window.trNorm = trNorm;

    function getBookCoverUrl(hash) {
      const bust = window._coverBustMap?.[hash];
      return bust ? `/thumbnails/${hash}.jpg?v=${bust}` : `/thumbnails/${hash}.jpg`;
    }
    window.getBookCoverUrl = getBookCoverUrl;

    // Yeni sekme açmadan indirir: masaüstü penceresinde sekme yoktur. Ad verilmezse sunucunun verdiği ad kullanılır.
    function downloadFile(url, name = '') {
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
    }
    window.downloadFile = downloadFile;


    // --- CATEGORY LABELS ---
    function buildCategoryTags() {
      const books = window.allBooks || [];
      const cats = [...new Set(books.map(b => b.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr', { sensitivity: 'base' }));
      const menu = document.getElementById('category-menu');
      if (!menu) return;

      menu.innerHTML = `<button type="button" class="dropdown-item ${window.activeCategory === 'all' ? 'active' : ''}" role="option" data-value="all">Tümü</button>` +
        cats.map(cat => `<button type="button" class="dropdown-item ${window.activeCategory === cat ? 'active' : ''}" role="option" data-value="${esc(cat)}">${esc(topicName(cat))}</button>`).join('');
      menu.querySelectorAll('.dropdown-item').forEach(item => item.addEventListener('click', () => selectCat(item.dataset.value)));
    }

    function selectCat(val) {
      window.activeCategory = val;
      const dropCat = document.getElementById('dropdown-category');
      if (dropCat?.classList.contains('open')) closeCustomDropdown(dropCat, { restoreFocus: false });
      render();
      document.querySelectorAll('#category-menu .dropdown-item').forEach(item => item.classList.toggle('active', item.dataset.value === val));
    }
    function filterCat(cat) {
      window.activeCategory = cat;
      render();
    }

    function toggleFavFilter() {
      window.showOnlyFav = !window.showOnlyFav;
      render();
    }

    // --- COLLECTIONS ---
    async function loadCollectionsFromAPI() {
      try {
        const res = await apiFetch('/api/collections');
        if (res?.status === 401) {
          window.location.href = '/login';
          return;
        }
        if (res?.ok) {
          window.allCollections = await res.json();
          syncLibraryToolbar();
        }
      } catch (e) {
        console.error("Koleksiyonlar alınamadı", e);
      }
    }

    function selectCol(val) {
      openShelf(String(val) === 'all' ? null : val);
    }

    let lastActiveDropdownTrigger = null;

    function openCustomDropdown(el) {
      if (!el) return;
      const menu = el.querySelector('.dropdown-menu');
      const trigger = el.querySelector('.dropdown-trigger') || el.querySelector('button');
      if (trigger) {
        trigger.setAttribute('aria-expanded', 'true');
        lastActiveDropdownTrigger = trigger;
      }
      let firstItem = null;
      if (menu) {
        const items = Array.from(menu.querySelectorAll('.dropdown-item, button, a, [tabindex]')).filter(i => i.offsetParent !== null || window.getComputedStyle(el).display !== 'none');
        items.forEach(item => {
          if (!item.hasAttribute('tabindex')) item.setAttribute('tabindex', '0');
        });
        firstItem = items[0] || null;
      }
      if (menu && window.Motion && typeof window.Motion.enter === 'function') {
        menu.classList.remove('closing');
        el.classList.add('open');
        void window.Motion.enter(menu, {
          className: '',
          origin: 'top center',
          cleanExitClass: 'closing',
          focusEl: firstItem
        });
      } else {
        el.classList.add('open');
        if (firstItem) requestAnimationFrame(() => firstItem.focus({ preventScroll: true }));
      }
    }

    function closeCustomDropdown(el, opts = {}) {
      if (!el) return;
      const restoreFocus = opts.restoreFocus !== false;
      const trigger = el.querySelector('.dropdown-trigger') || el.querySelector('button');
      if (trigger) {
        trigger.setAttribute('aria-expanded', 'false');
      }
      const menu = el.querySelector('.dropdown-menu');
      const finishClose = () => {
        el.classList.remove('open');
        if (restoreFocus && lastActiveDropdownTrigger && el.contains(lastActiveDropdownTrigger)) {
          lastActiveDropdownTrigger.focus({ preventScroll: true });
        }
        if (lastActiveDropdownTrigger && el.contains(lastActiveDropdownTrigger)) {
          lastActiveDropdownTrigger = null;
        }
      };

      if (menu && el.classList.contains('open') && window.Motion && typeof window.Motion.exit === 'function') {
        void window.Motion.exit(menu, {
          className: 'closing',
          afterFn: finishClose
        });
      } else {
        menu?.classList.remove('closing');
        finishClose();
      }
    }

    function toggleDropdown(id) {
      const el = document.getElementById(id);
      if (!el) return;
      const menu = el.querySelector('.dropdown-menu');
      const isOpen = el.classList.contains('open') && !(menu && menu.classList.contains('closing'));

      // Close others without stealing focus back
      document.querySelectorAll('.custom-dropdown.open').forEach(d => {
        if (d !== el) closeCustomDropdown(d, { restoreFocus: false });
      });

      if (!isOpen) {
        openCustomDropdown(el);
      } else {
        closeCustomDropdown(el, { restoreFocus: true });
      }
    }

    // Global click listener to close dropdowns
    window.addEventListener('click', (e) => {
      if (!e.target?.closest?.('.custom-dropdown')) {
        document.querySelectorAll('.custom-dropdown.open').forEach(d => closeCustomDropdown(d, { restoreFocus: false }));
      }
    });

    // Klavye erişilebilirliği: ↑, ↓ gezinme, Enter ile seçim, Esc ile kapatma ve tetikleyiciye odak dönüşü
    document.addEventListener('keydown', (e) => {
      const activeDropdown = document.querySelector('.custom-dropdown.open');
      const activeMenu = activeDropdown?.querySelector('.dropdown-menu');
      if (!activeMenu) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        closeCustomDropdown(activeDropdown, { restoreFocus: true });
        return;
      }

      const items = Array.from(activeMenu.querySelectorAll('.dropdown-item, button, a, [tabindex="0"]')).filter(i => i.offsetParent !== null);
      if (items.length === 0) return;

      const currentIndex = items.indexOf(document.activeElement);

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextIndex = (currentIndex + 1) % items.length;
        items[nextIndex].focus();
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prevIndex = (currentIndex - 1 + items.length) % items.length;
        items[prevIndex].focus();
        return;
      }

      if (e.key === 'Enter' || e.key === ' ') {
        if (document.activeElement && items.includes(document.activeElement)) {
          e.preventDefault();
          document.activeElement.click();
          closeCustomDropdown(activeDropdown);
        }
      }
    });

    function filterCol(colId) {
      window.activeCollection = String(colId);
      render();
    }

    function openColModal(hash) {
      window.colTargetHash = hash;
      const list = document.getElementById('col-list');
      if (!list) return;
      const book = (window.allBooks || []).find(b => b.hash === hash);
      const bookCols = (book?.collections || []).map(String);
      const collections = window.allCollections || [];

      list.innerHTML = collections.length === 0
        ? '<p class="win-empty">Henüz koleksiyonun yok. İlkini aşağıda oluştur.</p>'
        : `<ul class="col-rows">${collections.map(c => `
            <li>
              <label class="check"><input type="checkbox" ${bookCols.includes(String(c.id)) ? 'checked' : ''} ${book ? '' : 'disabled'} onchange="toggleBookCol(${c.id}, this.checked)"><span>${esc(c.isim)}</span></label>
              <details class="row-menu">
                <summary aria-label="${esc(c.isim)} için diğer işlemler">${iconHtml('nokta')}</summary>
                <div>
                  <a href="/api/share-collection/${c.id}">Dosya olarak indir (.json)</a>
                  <button type="button" data-col-name="${encData(c.isim)}" onclick="copyCollectionMarkdown(${c.id}, decodeURIComponent(this.dataset.colName))">Kitap listesini kopyala</button>
                  <button type="button" class="is-danger" onclick="deleteCollection(${c.id})">Koleksiyonu sil</button>
                </div>
              </details>
            </li>`).join('')}</ul>`;

      openWindow('col-modal');
    }

    // Pencereyi açar; zaten açıksa odağı ve hareketi yeniden başlatmaz
    function openWindow(id) {
      const modal = document.getElementById(id);
      if (!modal || (modal.classList.contains('open') && !modal.classList.contains('closing'))) return modal;
      modal._sourceTriggerEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      modal.classList.remove('closing');
      document.body.classList.add('modal-open');
      if (window.Motion?.enter) void window.Motion.enter(modal, { className: '', addClass: 'open', cleanExitClass: 'closing' });
      else modal.classList.add('open');
      activateModalFocus(modal);
      return modal;
    }
    window.openWindow = openWindow;

    // Satır menüsü: dışına basınca ya da bir işlem seçilince kapanır
    document.addEventListener('click', (e) => {
      document.querySelectorAll('.row-menu[open]').forEach(menu => {
        if (!menu.contains(e.target) || e.target.closest('a, .row-menu div button')) menu.open = false;
      });
    });

    async function deleteCollection(colId) {
      const ok = await (window.showAppConfirm ? window.showAppConfirm('İçindeki kitaplar kitaplığında kalır, yalnız liste silinir.', 'Koleksiyon silinsin mi?', 'Sil', true) : Promise.resolve(confirm('Koleksiyon silinsin mi?')));
      if (!ok) return;
      try {
        const res = await apiFetch(`/api/collections/${colId}`, { method: 'DELETE' });
        if (res?.ok) {
          // Remove this collection ID from the local books cache
          (window.allBooks || []).forEach(b => {
            if (b.collections) {
              b.collections = b.collections.filter(c => String(c) !== String(colId));
            }
          });

          // If the deleted collection is currently filtered, return to all
          if (window.activeCollection === String(colId)) {
            window.activeCollection = 'all';
            render();
          }

          await loadCollectionsFromAPI();
          if (window.colTargetHash) openColModal(window.colTargetHash);
        } else {
          showToast("Koleksiyon silinemedi. Biraz sonra yeniden dene.", "error");
        }
      } catch (e) {
        console.error("Koleksiyon silinirken hata:", e);
        showToast("Koleksiyon silinemedi: sunucuya ulaşılamıyor.", "error");
      }
    }

    async function createCollection() {
      const input = document.getElementById('new-col-name');
      const name = input?.value?.trim();
      if (!name) return;
      try {
        const res = await apiFetch('/api/collections', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ isim: name })
        });
        if (res?.ok) {
          input.value = '';
          await loadCollectionsFromAPI();
          openColModal(window.colTargetHash);
          return;
        }
      } catch (e) {
        console.warn("createCollection failed:", e);
      }
      showToast('Koleksiyon oluşturulamadı. Aynı adda bir koleksiyonun olabilir.', 'error');
    }

    function updateBookCollectionMemory(hash, colId, checked) {
      const book = (window.allBooks || []).find(b => b.hash === hash);
      if (!book) return;
      if (!Array.isArray(book.collections)) book.collections = [];
      if (checked) {
        if (!book.collections.includes(colId)) book.collections.push(colId);
      } else {
        book.collections = book.collections.filter(c => String(c) !== String(colId));
      }
    }

    async function toggleBookCol(colId, checked) {
      if (!window.colTargetHash) return;
      const method = checked ? 'POST' : 'DELETE';
      const bodyStr = checked ? JSON.stringify({ kitap_hash: window.colTargetHash }) : null;
      let url = `/api/collections/${colId}/books`;
      if (!checked) url += `/${window.colTargetHash}`;

      try {
        const req = { method, headers: { 'Content-Type': 'application/json' } };
        if (checked) req.body = bodyStr;
        const res = await apiFetch(url, req);
        if (res?.ok) {
          updateBookCollectionMemory(window.colTargetHash, colId, checked);
          if (window.activeCollection !== 'all') render(); // Refresh if filtering by it
          return;
        }
      } catch (e) {
        console.warn("toggleBookCol failed:", e);
      }
      openColModal(window.colTargetHash);
      showToast('Koleksiyon değiştirilemedi. Biraz sonra yeniden dene.', 'error');
    }

    // --- STATISTICS ---
    function updateStats() {
      const statTotal = document.getElementById('stat-total');
      if (!statTotal) return;
      const whole = window.isLibraryPartlyLoaded && !isShelfOpen() && !currentQuery() && window.activeCategory === 'all';
      statTotal.textContent = (whole ? window.totalBooks : getFiltered().length).toLocaleString('tr-TR');
    }

    // --- FILTER (Feature 7: Enhanced with AND Logic + Turkish Normalization) ---
    // Kitabın aranan metni bir kez sadeleştirilir; kitap bilgisi değişince kendiliğinden yenilenir
    const searchTextCache = new WeakMap();
    function getSearchText(b) {
      const raw = [b.title, b.author, b.category, b.subcat, b.summary, b.keywords].filter(Boolean).join('\n');
      const cached = searchTextCache.get(b);
      if (cached?.raw === raw) return cached.text;
      const text = trNorm(raw);
      searchTextCache.set(b, { raw, text });
      return text;
    }

    function getFiltered() {
      const q = trNorm(document.getElementById('search-input')?.value || '').trim();

      const filtered = (window.allBooks || []).filter(b => {
        const matchCat = window.activeCategory === 'all' || b.category === window.activeCategory;
        const matchCol = window.activeCollection === 'all' || (b.collections?.map(String).includes(String(window.activeCollection)));
        const matchQ = !q || getSearchText(b).includes(q);
        const matchFav = !window.showOnlyFav || b.is_favorite === true;
        return matchCat && matchCol && matchQ && matchFav;
      });

      // Listede başlığa basılarak seçilen sıra yalnız listede geçerlidir
      const sortKeys = ['title', 'author', 'category', 'subcat', 'summary'];
      if (window.currentView === 'table' && typeof window.sortCol === 'number' && window.sortCol >= 0 && window.sortCol < sortKeys.length) {
        const key = sortKeys[window.sortCol];
        const dir = window.sortDir || 1;
        return filtered.slice().sort((a, b) => {
          const va = String(a[key] || '').trim();
          const vb = String(b[key] || '').trim();
          return compareTableValues(va, vb, dir);
        });
      }

      return sortBooks(filtered, currentSort());
    }

    function hasCustomOrder() {
      return Boolean(window.customOrder?.length) || (window.allBooks || []).some(b => b.place < NO_PLACE);
    }
    window.hasCustomOrder = hasCustomOrder;

    // Seçilmemişse: elle dizilmiş kitaplık o sırayla, ötekiler son eklenenden başlayarak
    function currentSort() {
      return window.activeGridSort || (hasCustomOrder() ? 'custom' : 'recent');
    }
    window.currentSort = currentSort;

    function sortBooks(books, mode) {
      if (mode === 'custom') return getCustomOrderedBooks(books);
      if (mode === 'recent') return books.slice().sort((a, b) => (b.added || '').localeCompare(a.added || ''));
      return books.slice().sort((a, b) => {
        if (mode === 'title_asc') return compareTableValues(String(a.title || ''), String(b.title || ''), 1);
        if (mode === 'title_desc') return compareTableValues(String(a.title || ''), String(b.title || ''), -1);
        if (mode === 'author_asc') return compareTableValues(String(a.author || ''), String(b.author || ''), 1);
        if (mode === 'progress_desc') {
          const pa = getBookReadingProgress(a)?.pct || 0;
          const pb = getBookReadingProgress(b)?.pct || 0;
          return pb - pa;
        }
        return 0;
      });
    }

    // Sırası olmayan yeni kitaplar başa gelir
    function getCustomOrderedBooks(books) {
      if (!Array.isArray(window.customOrder) || window.customOrder.length === 0) {
        return books.slice().sort((a, b) => (a.place < NO_PLACE ? a.place : -1) - (b.place < NO_PLACE ? b.place : -1));
      }
      const orderMap = new Map(window.customOrder.map((h, idx) => [h, idx]));
      return books.slice().sort((a, b) => (orderMap.get(a.hash) ?? -1) - (orderMap.get(b.hash) ?? -1));
    }

    function clearFiltersAndSearch() {
      // Bir bölümün içinde aranıyorsa önce bölüm kalkar, yazılan söz durur
      const isNarrowed = window.activeCategory !== 'all' || window.activeCollection !== 'all' || window.showOnlyFav;
      if (!isNarrowed) setSearchValue('');
      window.activeCategory = 'all';
      window.activeCollection = 'all';
      window.showOnlyFav = false;
      render();
      void searchInsideBooks();
    }
    window.clearFiltersAndSearch = clearFiltersAndSearch;

    function selectSortOption(mode) {
      window.activeGridSort = mode || 'recent';
      try { localStorage.setItem('kutuphane_siralama', window.activeGridSort); } catch (_e) { /* depolama kapalı */ }
      if (window.sortCol !== null) {
        window.sortCol = null;
        syncTableArrows();
      }
      const dd = document.getElementById('dropdown-sort');
      if (dd) closeCustomDropdown(dd, { restoreFocus: true });
      render();
    }
    window.selectSortOption = selectSortOption;

    function renderGridSkeletons(count = 8) {
      const grid = document.getElementById('grid-view');
      if (!grid) return;
      const activeUploads = Array.from(grid.querySelectorAll('.uploading')).filter(node => {
        const tempId = node.dataset.tempId;
        return tempId && typeof uploadingCards !== 'undefined' && uploadingCards.has(tempId);
      });
      grid.innerHTML = '';
      activeUploads.forEach(node => grid.appendChild(node));
      for (let i = 0; i < count; i++) {
        const card = document.createElement('div');
        card.className = 'book-card skeleton';
        card.innerHTML = `
          <div class="card-shelf"><div class="card-cover"></div></div>
          <div class="card-title">&nbsp;</div>
          <div class="card-author">&nbsp;</div>
        `;
        grid.appendChild(card);
      }
    }
    window.renderGridSkeletons = renderGridSkeletons;

    function getActiveUploadingCount() {
      const mapCount = (typeof uploadingCards !== 'undefined' && uploadingCards) ? uploadingCards.size : 0;
      const domCount = document.querySelectorAll('#grid-view .book-card.uploading:not([data-exiting])').length;
      return Math.max(mapCount, domCount);
    }

    function syncUploadEmptyState() {
      const books = (typeof getFiltered === 'function') ? getFiltered() : (window.allBooks || []);
      updateEmptyStateUI(document.getElementById('empty-state'), books.length);
      syncSearchSummary(books.length);
    }
    window.syncUploadEmptyState = syncUploadEmptyState;

    function updateEmptyStateUI(emptyState, booksCount) {
      if (!emptyState) return;
      if (booksCount > 0 || hasPageMatches() || getActiveUploadingCount() > 0 || window.currentView === 'stats') {
        emptyState.style.display = 'none';
        return;
      }
      emptyState.style.display = 'block';
      const query = document.getElementById('search-input')?.value.trim();
      const isNarrowed = window.activeCategory !== 'all' || window.activeCollection !== 'all' || window.showOnlyFav;
      const isSearching = Boolean(query) || isNarrowed;
      const titleEl = document.getElementById('empty-state-title');
      const descEl = document.getElementById('empty-state-desc');
      const clearBtn = document.getElementById('btn-empty-clear');

      if (titleEl) {
        titleEl.textContent = query ? `“${query}” bulunamadı` : isNarrowed ? 'Burada kitap yok' : 'Kitaplığında kitap yok';
      }
      if (descEl) {
        descEl.textContent = query && isNarrowed
          ? 'Yalnız seçtiğin bölümde arandı. Bütün kitaplarda aramak için seçimi kaldır.'
          : query ? 'Kitap adlarında, yazarlarda ve sayfaların içinde arandı. Yazımını kontrol edebilirsin.'
          : isNarrowed ? 'Buraya henüz kitap koymadın.'
          : 'PDF, EPUB ya da TXT dosyalarını buraya bırakınca okumaya başlayabilirsin.';
      }
      if (clearBtn) {
        clearBtn.style.display = isSearching ? '' : 'none';
        clearBtn.textContent = query && isNarrowed ? 'Bütün kitaplarda ara' : query ? 'Aramayı temizle' : 'Bütün kitapları göster';
      }
    }

    // --- MOTION FLOW HELPERS (FLIP GRID & GLIDING PILLS) ---
    function isMotionReduced() {
      return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }
    window.isMotionReduced = isMotionReduced;

    if (typeof window.animateSegmentedPill !== 'function') {
      window.animateSegmentedPill = function fallbackGlidePill(containerOrSelector, prevBtn, nextBtn, prevRectOverride = null) {
        if (window.Motion && typeof window.Motion.glidePill === 'function') {
          window.Motion.glidePill(containerOrSelector, prevBtn, nextBtn, prevRectOverride);
        }
      };
    }

    function captureGridPositions(grid) {
      if (!grid || grid.style.display === 'none' || isMotionReduced()) return null;
      const rects = new Map();
      const cards = grid.querySelectorAll('.book-card[data-hash]');
      const vh = window.innerHeight || 900;
      for (let i = 0; i < cards.length; i++) {
        const c = cards[i];
        if (c.style.display === 'none') continue;
        const rect = c.getBoundingClientRect();
        if (!rect.width || rect.bottom < -180 || rect.top > vh + 240) continue;
        rects.set(c.dataset.hash, rect);
        if (rects.size >= 48) break;
      }
      return rects;
    }

    function playGridFlip(grid, prevRects, newlyRevealed = [], opts = {}) {
      if (!grid) return;
      if (window.Motion && typeof window.Motion.flip === 'function') {
        window.Motion.flip(grid, prevRects, {
          selector: '.book-card[data-hash]',
          newlyRevealed,
          reveal: { limit: 60, step: 0, y: 0, duration: 220 },
          duration: opts.duration || 280,
          spring: Boolean(opts.spring)
        });
      }
    }

    // --- RENDER ---
    // A card or row is drawn only when scrolling comes near it; filters still see every book.
    const RENDER_STEP = 200;
    let renderedBookLimit = RENDER_STEP;
    let renderedFilterKey = '';

    function getRenderedBooks(books) {
      const filterKey = JSON.stringify([
        document.getElementById('search-input')?.value || '', window.activeCategory, window.activeCollection,
        window.showOnlyFav, window.activeGridSort, window.sortCol, window.sortDir, window.currentView
      ]);
      if (filterKey !== renderedFilterKey) {
        renderedFilterKey = filterKey;
        renderedBookLimit = RENDER_STEP;
      }
      return books.slice(0, renderedBookLimit);
    }

    function renderMoreBooksOnScroll() {
      const view = document.getElementById(window.currentView === 'table' ? 'table-view' : 'grid-view');
      if (!view || view.offsetParent === null) return;
      if (view.getBoundingClientRect().bottom > window.innerHeight * 2.5) return;
      const books = getFiltered();
      if (books.length <= renderedBookLimit) return;
      renderedBookLimit += RENDER_STEP;
      if (window.currentView === 'grid') {
        window._skipNextGridFlip = true;
        renderGrid(getRenderedBooks(books));
        setTimeout(enableDragSort, 100);
      } else {
        renderTable(getRenderedBooks(books));
      }
    }
    window.renderMoreBooksOnScroll = renderMoreBooksOnScroll;

    // Draw far enough to include one book, e.g. before scrolling to its card
    function renderUpToBook(hash) {
      const books = getFiltered();
      getRenderedBooks(books); // settles the limit for the current filter first
      const index = books.findIndex(b => b.hash === hash);
      if (index >= renderedBookLimit) renderedBookLimit = index + RENDER_STEP;
      render();
    }
    window.renderUpToBook = renderUpToBook;

    function render() {
      const books = getRenderedBooks(getFiltered());
      syncLibraryToolbar();
      syncUploadEmptyState();

      if (window.currentView === 'grid') {
        renderGrid(books);
        setTimeout(enableDragSort, 100);
      } else if (window.currentView === 'table') {
        renderTable(books);
      }
    }

    // --- PERSISTENT ELEMENT MAPS (60FPS ZERO-REBUILD ARCHITECTURE) ---
    function getBookReadingProgress(b) {
      if (!b) return null;
      const readPage = Number.parseInt(b.okunulan_sayfa ?? b.read_page ?? 0, 10) || 0;
      const totalPages = Number.parseInt(b.sayfa_sayisi || b.pages || b.page_count || 0, 10) || 0;
      if (readPage > 0 && totalPages > 0) {
        if (readPage === 1 && totalPages > 1) return null;
        const pct = Math.min(100, Math.max(1, Math.round((readPage / totalPages) * 100)));
        return { readPage, totalPages, pct };
      }
      return null;
    }
    window.getBookReadingProgress = getBookReadingProgress;

    const cardElementsMap = new Map();
    window.cardElementsMap = cardElementsMap;
    const tableRowsMap = new Map();
    window.tableRowsMap = tableRowsMap;

    function computeBookSig(b) {
      if (!b) return '';
      const bust = window._coverBustMap?.[b.hash] || 0;
      return [
        b.title || '',
        b.author || '',
        b.category || '',
        b.subcat || '',
        b.summary || '',
        b.has_cover ? 1 : 0,
        b.is_favorite ? 1 : 0,
        b.okunulan_sayfa || b.read_page || 0,
        b.sayfa_sayisi || b.pages || b.page_count || 0,
        bust
      ].join('\u001f');
    }

    function syncBookCardElement(card, b) {
      if (!card || !b) return;
      const sig = computeBookSig(b);
      if (card._bookSig === sig) return;
      card._bookSig = sig;
      card.setAttribute('aria-label', b.title || 'Kitap detayları');

      const cover = card.querySelector('.card-cover');
      if (cover) {
        const wantedSrc = b.has_cover ? getBookCoverUrl(b.hash) : '';
        const img = cover.querySelector('img');
        if (!b.has_cover || img?.getAttribute('src') !== wantedSrc) {
          cover.setAttribute('style', coverSizeStyle(b));
          cover.innerHTML = b.has_cover ? coverImgHtml(b) : coverArtHtml(b);
        }
      }
      const favBtn = card.querySelector('.btn-favorite-card');
      if (favBtn) setFavoriteButton(favBtn, b.is_favorite);
      card.querySelector('.card-title').textContent = b.title || 'İsimsiz';
      card.querySelector('.card-author').innerHTML = cardMetaHtml(b);
    }
    window.syncBookCardElement = syncBookCardElement;

    function syncBookCardByHash(hash) {
      if (!hash) return;
      const b = (window.allBooks || []).find(x => x.hash === hash);
      if (!b) return;
      const card = cardElementsMap.get(hash);
      if (card) syncBookCardElement(card, b);
      const tr = tableRowsMap.get(hash);
      if (tr) syncTableRowElement(tr, b);
    }
    window.syncBookCardByHash = syncBookCardByHash;

    function setFavoriteButton(btn, isFav) {
      if (!btn) return;
      const label = isFav ? 'Favorilerden çıkar' : 'Favorilere ekle';
      btn.title = label;
      btn.setAttribute('aria-label', label);
      btn.setAttribute('aria-pressed', String(Boolean(isFav)));
      if (!btn.firstElementChild) btn.innerHTML = iconHtml('kalp');
    }
    window.setFavoriteButton = setFavoriteButton;

    function cardMetaHtml(b) {
      const progress = getBookReadingProgress(b);
      const read = progress ? `<span class="card-read">${progress.pct >= 100 ? 'Bitti' : `%${progress.pct}`}</span>` : '';
      return `<span>${esc(knownAuthor(b)) || 'Yazarı bilinmiyor'}</span>${read}`;
    }

    function createBookCardElement(b) {
      const card = document.createElement('div');
      card.className = 'book-card';
      card.id = `book-${b.hash}`;
      card.dataset.hash = b.hash;
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', b.title || 'Kitap detayları');

      card.innerHTML = `
        <div class="card-shelf">
          <div class="card-cover" style="${coverSizeStyle(b)}">${b.has_cover ? coverImgHtml(b) : coverArtHtml(b)}</div>
          <button type="button" class="btn-favorite-card" onclick="event.stopPropagation(); toggleFavorite('${b.hash}')"></button>
          <button type="button" class="btn-card-quick-read" title="Oku" aria-label="Oku">${iconHtml('oku')}</button>
          <span class="selection-indicator" aria-hidden="true">${iconHtml('tik')}</span>
        </div>
        <div class="card-title">${esc(b.title) || 'İsimsiz'}</div>
        <div class="card-author">${cardMetaHtml(b)}</div>
      `;
      setFavoriteButton(card.querySelector('.btn-favorite-card'), b.is_favorite);

      const btnQuickRead = card.querySelector('.btn-card-quick-read');
      if (btnQuickRead) {
        btnQuickRead.addEventListener('click', (e) => {
          e.stopPropagation();
          const liveBook = (window.allBooks || []).find(x => x.hash === b.hash) || b;
          if (typeof openBookWithMorph === 'function') openBookWithMorph(card, liveBook);
          else if (typeof openWorkspace === 'function') openWorkspace(liveBook);
        });
      }

      const fileKey = (b.file || '').toLowerCase().trim();
      const recentSet = window._recentlyCompletedUploads;
      if (recentSet && (recentSet.has(b.hash) || (fileKey && recentSet.has(fileKey)))) {
        recentSet.delete(b.hash);
        if (fileKey) recentSet.delete(fileKey);
        card.classList.add('just-added');
        setTimeout(() => card.classList.remove('just-added'), 2600);
      }

      let prefetchHoverTimer = null;
      card.addEventListener('pointerenter', () => {
        if (window.isSelectionMode || performance.now() < (window._gridScrollUntil || 0)) return;
        if (prefetchHoverTimer) clearTimeout(prefetchHoverTimer);
        prefetchHoverTimer = setTimeout(() => {
          prefetchHoverTimer = null;
          if (window.isSelectionMode || performance.now() < (window._gridScrollUntil || 0)) return;
          if (!card.matches(':hover')) return;
          if (typeof window.prefetchPdfDocument === 'function') {
            window.prefetchPdfDocument(b.hash);
          }
        }, 480);
      });

      card.addEventListener('pointerleave', () => {
        if (prefetchHoverTimer) {
          clearTimeout(prefetchHoverTimer);
          prefetchHoverTimer = null;
        }
        if (typeof window.cancelPdfPrefetch === 'function') {
          window.cancelPdfPrefetch(b.hash);
        }
      });

      card.addEventListener('keydown', (e) => {
        if (e.target === card && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          card.click();
        }
      });

      card.onclick = () => {
        if (window.isSelectionMode) {
          toggleSelectBook(card, b.hash);
        } else {
          const bookObj = (window.allBooks || []).find(x => x.hash === b.hash) || b;
          openModal(bookObj, card);
        }
      };

      card._bookSig = computeBookSig(b);
      return card;
    }

    // --- GRID ---
    function renderGrid(books) {
      const grid = document.getElementById('grid-view');
      if (!grid) return;

      // Yer tutucu yükleme kartlarından kütüphaneye yeni yerleşen kitapları yakala (konumu morph için sakla)
      const morphMap = window._pendingUploadMorphRects || (window._pendingUploadMorphRects = new Map());
      if (typeof uploadingCards !== 'undefined' && uploadingCards.size > 0 && typeof removeUploadingCard === 'function') {
        const byHash = new Map();
        const byFile = new Map();
        const byTitle = new Map();
        books.forEach((b) => {
          if (b.hash) byHash.set(String(b.hash), b);
          const fn = (b.file || '').toLowerCase().trim();
          if (fn) byFile.set(fn, b);
          const tt = (b.title || '').toLowerCase().trim();
          if (tt) byTitle.set(tt, b);
        });
        for (const [tempId, holder] of Array.from(uploadingCards.entries())) {
          if (holder?.unsent) continue; // another book may have the same file name
          const cardHash = (holder?.card?.dataset?.completedHash || '').trim();
          const cardFn = (holder?.filename || holder?.card?.dataset?.filename || '').toLowerCase().trim();
          const cardTitle = (holder?.title?.textContent || '').toLowerCase().trim();
          const matchedBook = (cardHash && byHash.get(cardHash))
            || (cardFn && byFile.get(cardFn))
            || (cardTitle && byTitle.get(cardTitle));
          if (matchedBook) {
            if (holder?.card?.isConnected) {
              const rect = holder.card.getBoundingClientRect();
              if (matchedBook.hash && !morphMap.has(matchedBook.hash)) {
                morphMap.set(matchedBook.hash, rect);
              }
              const matchedFn = (matchedBook.file || '').toLowerCase().trim();
              if (matchedFn && !morphMap.has(matchedFn)) {
                morphMap.set(matchedFn, rect);
              }
            }
            removeUploadingCard(tempId, false, true);
          }
        }
      }

      const activeUploads = Array.from(grid.querySelectorAll('.uploading')).filter(node => {
        const tempId = node.dataset.tempId;
        return tempId && typeof uploadingCards !== 'undefined' && uploadingCards.has(tempId);
      });

      const skipFlip = Boolean(window._skipNextGridFlip);
      window._skipNextGridFlip = false;
      const filteredHashes = new Set(books.map(b => b.hash));
      const prevRects = !skipFlip ? captureGridPositions(grid) : null;
      const newlyRevealed = [];
      const morphedCards = [];

      // 1. Ensure cards exist in cardElementsMap for the books to draw
      books.forEach(b => {
        if (!cardElementsMap.has(b.hash)) {
          cardElementsMap.set(b.hash, createBookCardElement(b));
        }
      });

      // 2. Clean up removed books from cardElementsMap
      if (window.allBooks) {
        const currentHashes = new Set(window.allBooks.map(b => b.hash));
        for (const [hash, card] of cardElementsMap.entries()) {
          if (!currentHashes.has(hash)) {
            card.remove();
            cardElementsMap.delete(hash);
          }
        }
      }

      // 3. Synchronize existing DOM

      books.forEach((b) => {
        let card = cardElementsMap.get(b.hash);
        if (!card) {
          card = createBookCardElement(b);
          cardElementsMap.set(b.hash, card);
        } else {
          syncBookCardElement(card, b);
        }

        card.classList.remove('fadeOut');
        card.classList.toggle('selected', selectedBooks.has(b.hash));

        const wasHidden = card.style.display === 'none' || !card.isConnected;

        // Check if this card just settled from an active upload
        const fileKey = (b.file || '').toLowerCase().trim();
        const morphRect = morphMap.get(b.hash) || (fileKey ? morphMap.get(fileKey) : null);
        if (morphRect) {
          morphMap.delete(b.hash);
          if (fileKey) morphMap.delete(fileKey);
          morphedCards.push({ card, rect: morphRect });
        }

        const recentSet = window._recentlyCompletedUploads;
        if (recentSet && (recentSet.has(b.hash) || (fileKey && recentSet.has(fileKey)))) {
          recentSet.delete(b.hash);
          if (fileKey) recentSet.delete(fileKey);
          card.classList.add('just-added');
          setTimeout(() => card.classList.remove('just-added'), 2600);
        }

        if (!morphRect && wasHidden) newlyRevealed.push(card);

        card.style.display = '';
      });

      // Hide cards in DOM that are filtered out (Zero DOM removal, zero image reloads)
      for (const [hash, card] of cardElementsMap.entries()) {
        if (!filteredHashes.has(hash)) {
          card.style.display = 'none';
        }
      }

      // Remove any stale skeleton placeholders before reconciling order
      grid.querySelectorAll('.book-card.skeleton').forEach(skel => skel.remove());

      // Incremental DOM order reconciliation (preserves loaded images, focus, and scroll)
      const desiredNodes = [...activeUploads];
      books.forEach(b => {
        const card = cardElementsMap.get(b.hash);
        if (card) desiredNodes.push(card);
      });
      for (let idx = 0; idx < desiredNodes.length; idx++) {
        const desired = desiredNodes[idx];
        const currentAtIdx = grid.children[idx] || null;
        if (currentAtIdx !== desired) {
          grid.insertBefore(desired, currentAtIdx);
        }
      }

      if (morphedCards.length > 0 && !isMotionReduced()) {
        morphedCards.forEach(({ card, rect }) => {
          const destRect = card.getBoundingClientRect();
          if (destRect.width > 0 && rect.width > 0 && typeof card.animate === 'function') {
            const dx = rect.left - destRect.left;
            const dy = rect.top - destRect.top;
            const sx = rect.width / destRect.width;
            const sy = rect.height / destRect.height;
            card.animate(
              [
                { transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`, opacity: 0.78 },
                { transform: 'translate3d(0, 0, 0) scale(1, 1)', opacity: 1 }
              ],
              { duration: 360, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'backwards' }
            );
          }
        });
      }

      syncAddTile(grid, desiredNodes.length);
      if (!skipFlip) playGridFlip(grid, prevRects, newlyRevealed);
      if (window.OfflineVault && typeof window.OfflineVault.syncVaultBadgesInDOM === 'function') {
        window.OfflineVault.syncVaultBadgesInDOM();
      }
    }

    async function uploadCover(hash, input) {
      if (!input?.files?.[0]) return;
      const file = input.files[0];
      const formData = new FormData();
      formData.append('file', file);

      try {
        const res = await apiFetch(`/api/books/${hash}/cover`, {
          method: 'POST',
          body: formData
        });
        if (res?.ok) {
          window._coverBustMap = window._coverBustMap || {};
          window._coverBustMap[hash] = Date.now();
          await loadBooksFromAPI();
          refreshDetail(hash);
          showToast('Kapak değişti.', 'success');
        } else {
          showToast('Kapak değiştirilemedi.', 'error');
        }
      } catch (err) {
        console.error('Kapak yüklenemedi:', err);
        showToast('Kapak yüklenemedi.', 'error');
      }
    }

    function syncTableRowElement(tr, b) {
      if (!tr || !b) return;
      const sig = computeBookSig(b);
      if (tr._bookSig === sig) return;
      tr._bookSig = sig;

      const thumbCell = b.has_cover
        ? `<td class="td-cover"><img src="${getBookCoverUrl(b.hash)}" alt="" loading="lazy" decoding="async"></td>`
        : `<td class="td-cover"><div class="td-cover-empty" style="--zemin:${clothColor(b)};"></div></td>`;
      tr.innerHTML = `
        ${thumbCell}
        <td class="td-title">${esc(b.title) || '—'}</td>
        <td class="td-author">${esc(knownAuthor(b)) || '—'}</td>
        <td class="td-cat">${esc(topicName(b.category)) || '—'}</td>
        <td class="td-cat">${isUnknownTopic(b.subcat) ? '—' : esc(b.subcat) || '—'}</td>
        <td class="td-summary"><div class="summary-text">${esc(b.summary)}</div></td>
      `;
    }
    window.syncTableRowElement = syncTableRowElement;

    function createTableRowElement(b) {
      const tr = document.createElement('tr');
      tr.id = `book-${b.hash}`;
      tr.dataset.hash = b.hash;

      const thumbCell = b.has_cover
        ? `<td class="td-cover"><img src="${getBookCoverUrl(b.hash)}" alt="" loading="lazy" decoding="async"></td>`
        : `<td class="td-cover"><div class="td-cover-empty" style="--zemin:${clothColor(b)};"></div></td>`;
      tr.innerHTML = `
        ${thumbCell}
        <td class="td-title">${esc(b.title) || '—'}</td>
        <td class="td-author">${esc(knownAuthor(b)) || '—'}</td>
        <td class="td-cat">${esc(topicName(b.category)) || '—'}</td>
        <td class="td-cat">${isUnknownTopic(b.subcat) ? '—' : esc(b.subcat) || '—'}</td>
        <td class="td-summary"><div class="summary-text">${esc(b.summary)}</div></td>
      `;

      tr.onclick = () => {
        if (window.isSelectionMode) {
          toggleSelectBook(tr, b.hash);
        } else {
          const bookObj = (window.allBooks || []).find(x => x.hash === b.hash) || b;
          openModal(bookObj, tr);
        }
      };

      tr._bookSig = computeBookSig(b);
      return tr;
    }

    // --- TABLE ---
    function renderTable(books) {
      const tbody = document.getElementById('table-body');
      if (!tbody) return;

      const filteredHashes = new Set(books.map(b => b.hash));

      // 1. Ensure rows exist in tableRowsMap for the books to draw
      books.forEach(b => {
        if (!tableRowsMap.has(b.hash)) {
          tableRowsMap.set(b.hash, createTableRowElement(b));
        }
      });

      // 2. Clean up removed rows from tableRowsMap
      if (window.allBooks) {
        const currentHashes = new Set(window.allBooks.map(b => b.hash));
        for (const [hash, tr] of tableRowsMap.entries()) {
          if (!currentHashes.has(hash)) {
            tr.remove();
            tableRowsMap.delete(hash);
          }
        }
      }

      // 3. Synchronize existing DOM
      books.forEach(b => {
        let tr = tableRowsMap.get(b.hash);
        if (!tr) {
          tr = createTableRowElement(b);
          tableRowsMap.set(b.hash, tr);
        } else {
          syncTableRowElement(tr, b);
        }

        tr.classList.toggle('selected', selectedBooks.has(b.hash));

        tr.style.display = '';
      });

      // Hide rows that are filtered out
      for (const [hash, tr] of tableRowsMap.entries()) {
        if (!filteredHashes.has(hash)) {
          tr.style.display = 'none';
        }
      }

      // Keep tbody rows synchronized and ordered matching sorted books list
      let next = tbody.firstElementChild;
      books.forEach(b => {
        const tr = tableRowsMap.get(b.hash);
        if (!tr) return;
        if (tr === next) next = next.nextElementSibling;
        else tbody.insertBefore(tr, next);
      });
    }

    // Hazır karşılaştırıcı, localeCompare'i her çiftte yeniden kurmaktan çok daha hızlı
    const trCollator = new Intl.Collator('tr', { sensitivity: 'base' });

    function compareTableValues(va, vb, sortDir) {
      if (!va && !vb) return 0;
      if (!va) return sortDir;
      if (!vb) return -sortDir;
      return trCollator.compare(va, vb) * sortDir;
    }

    // --- SIRALA ---
    function sortTable(col) {
      if (window.sortCol === col) {
        if (window.sortDir === -1) {
          window.sortCol = null;
          window.sortDir = 1;
        } else {
          window.sortDir = -1;
        }
      } else {
        window.sortCol = col;
        window.sortDir = 1;
      }
      syncTableArrows();
      render();
    }

    function syncTableArrows() {
      document.querySelectorAll('thead th').forEach((th, i) => {
        const dataCol = i - 1; // first th is cover column (index 0), data columns start from 1
        const isActive = window.sortCol === dataCol;
        th.classList.toggle('sorted', isActive);
        const arrow = th.querySelector('.sort-arrow');
        if (arrow) {
          if (!isActive) {
            arrow.textContent = '↕';
          } else {
            arrow.textContent = window.sortDir === 1 ? '↑' : '↓';
          }
        }
      });
    }

    // ── Unified Modal Exit Animation (Apple/Tesla Standard) ──

    // ═══════════════ F2: UNIVERSAL FOCUS TRAP & ACCESSIBILITY ═══════════════
    let modalFocusStack = [];

    function _getModalFocusables(modalEl) {
      if (!modalEl) return [];
      return Array.from(modalEl.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]):not([type="file"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )).filter(el => {
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        return el.offsetParent !== null || style.position === 'fixed';
      });
    }

    function handleModalTabKey(e) {
      if (e.key !== 'Tab') return;
      const modalEl = this;
      const focusables = _getModalFocusables(modalEl);

      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];

      if (e.shiftKey) {
        if (document.activeElement === first || !modalEl.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last || !modalEl.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    function activateModalFocus(modalRef) {
      const modalEl = typeof modalRef === 'string' ? document.getElementById(modalRef) : modalRef;
      if (!modalEl) return;

      const prevActive = document.activeElement;
      modalFocusStack.push({ modal: modalEl, returnEl: prevActive });

      const nonTextInputTypes = ['file', 'hidden', 'checkbox', 'radio', 'button', 'submit', 'range', 'color'];
      setTimeout(() => {
        if (!modalEl.classList.contains('open')) return;
        const focusables = _getModalFocusables(modalEl);
        if (focusables.length === 0) return;
        const wanted = modalEl.querySelector('[data-autofocus]');
        const firstInput = wanted || focusables.find(el => {
          if (el.readOnly) return false;
          if (el.tagName === 'TEXTAREA') return true;
          if (el.tagName === 'INPUT') {
            return !nonTextInputTypes.includes((el.type || 'text').toLowerCase());
          }
          return false;
        });
        if (firstInput && !wanted && window.matchMedia('(pointer: coarse)').matches) {
          modalEl.focus({ preventScroll: true }); // Dokunmatik ekranda klavye pencereyi kapatmasın
        } else if (firstInput) {
          firstInput.focus({ preventScroll: true });
        } else {
          focusables[0].focus({ preventScroll: true });
        }
      }, 60);

      modalEl.removeEventListener('keydown', handleModalTabKey);
      modalEl.addEventListener('keydown', handleModalTabKey);
    }
    window._modalTabTrapHandler = handleModalTabKey;
    window.activateModalFocus = activateModalFocus;

    function _clearModalFocusEntry(modalRef) {
      const modalEl = typeof modalRef === 'string' ? document.getElementById(modalRef) : modalRef;
      if (!modalEl) return null;
      modalEl.removeEventListener('keydown', handleModalTabKey);
      const idx = modalFocusStack.findLastIndex ? modalFocusStack.findLastIndex(e => e.modal === modalEl) : -1;
      if (idx !== -1) return modalFocusStack.splice(idx, 1)[0];
      return modalFocusStack.pop() || null;
    }
    window._clearModalFocusEntry = _clearModalFocusEntry;

    function releaseModalFocus(modalRef, opts = {}) {
      const modalEl = typeof modalRef === 'string' ? document.getElementById(modalRef) : modalRef;
      if (!modalEl) return;
      const entry = _clearModalFocusEntry(modalEl);
      if (opts.restore === false) return;

      const candidates = [entry?.returnEl, modalEl._sourceTriggerEl];
      requestAnimationFrame(() => {
        for (const el of candidates) {
          if (el && el.isConnected && typeof el.focus === 'function' && el.getClientRects().length > 0) {
            el.focus({ preventScroll: true });
            if (document.activeElement === el) return; // görünmeyen bir öğe odak almaz, sıradakine geçilir
          }
        }
      });
    }
    window.releaseModalFocus = releaseModalFocus;

    function closeModalWithAnimation(modalRef, callback) {
      let modal = modalRef;
      if (typeof modalRef === 'string') {
        modal = document.getElementById(modalRef);
      }
      if (!modal || modal.classList.contains('closing')) return;

      const isOpen = modal.classList.contains('open') || (modal.style.display && modal.style.display !== 'none');
      if (!isOpen) {
        if (typeof callback === 'function') callback();
        return;
      }

      releaseModalFocus(modal);

      const finishClose = () => {
        modal.classList.remove('closing');
        modal.style.display = '';
        const anyModal = document.querySelector('.modal-overlay.open, .modal-overlay.closing, #workspace-reader.open');
        if (!anyModal) {
          document.body.classList.remove('modal-open');
        }
        if (typeof callback === 'function') callback();
      };

      if (window.Motion && typeof window.Motion.exit === 'function') {
        void window.Motion.exit(modal, {
          className: 'closing',
          removeClass: 'open',
          afterFn: finishClose
        });
      } else {
        modal.classList.add('closing');
        modal.classList.remove('open');
        setTimeout(finishClose, 180);
      }
    }
    window.closeModalWithAnimation = closeModalWithAnimation;

    // --- [D6: UYGULAMA İÇİ ŞIK ONAY DİYALOĞU (NATIVE CONFIRM YERİNE)] ---
    function showAppConfirm(message, title = 'Emin misin?', confirmText = 'Tamam', isDanger = true, cancelText = 'Vazgeç') {
      return new Promise((resolve) => {
        let overlay = document.getElementById('app-confirm-modal');
        if (!overlay) {
          overlay = document.createElement('div');
          overlay.id = 'app-confirm-modal';
          overlay.className = 'modal-overlay';
          overlay.innerHTML = `
            <div class="modal app-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-dialog-title">
              <div class="confirm-dialog-header">
                <h3 id="confirm-dialog-title" class="confirm-dialog-title"></h3>
              </div>
              <div class="confirm-dialog-body">
                <p id="confirm-dialog-msg" class="confirm-dialog-msg"></p>
              </div>
              <div class="confirm-dialog-actions">
                <button type="button" class="btn-modal-secondary" id="confirm-dialog-cancel">Vazgeç</button>
                <button type="button" class="btn-modal-primary" id="confirm-dialog-ok">Onayla</button>
              </div>
            </div>
          `;
          document.body.appendChild(overlay);
          window.watchLayer?.(overlay);
        }

        const titleEl = overlay.querySelector('#confirm-dialog-title');
        const msgEl = overlay.querySelector('#confirm-dialog-msg');
        const okBtn = overlay.querySelector('#confirm-dialog-ok');
        const cancelBtn = overlay.querySelector('#confirm-dialog-cancel');

        titleEl.textContent = title;
        msgEl.textContent = message;
        okBtn.textContent = confirmText;
        cancelBtn.textContent = cancelText;

        okBtn.classList.toggle('is-danger', isDanger);

        let isResolved = false;
        const cleanup = (result) => {
          if (isResolved) return;
          isResolved = true;
          closeModalWithAnimation(overlay, () => resolve(result));
        };

        // Esc'yi handleEscapeKeyPress karşılar: Vazgeç'e basar
        okBtn.onclick = () => cleanup(true);
        cancelBtn.onclick = () => cleanup(false);
        overlay.onclick = (e) => {
          if (e.target === overlay) cleanup(false);
        };

        overlay.classList.add('open');
        document.body.classList.add('modal-open');
        activateModalFocus(overlay);
      });
    }
    window.showAppConfirm = showAppConfirm;

    // --- YAZILAN KAYBOLMASIN ---
    // Pencere açılırken alanların hâli saklanır; kapatırken değişen varsa sorulur
    function rememberFields(box) {
      box?.querySelectorAll('input, textarea').forEach(field => { field._ilkHali = field.value; });
    }
    window.rememberFields = rememberFields;

    async function mayDropTyped(box) {
      const typed = [...(box?.querySelectorAll('input, textarea') || [])]
        .some(field => field._ilkHali !== undefined && field.value.trim() !== field._ilkHali.trim());
      if (!typed) return true;
      const confirmBox = document.getElementById('app-confirm-modal');
      if (confirmBox?.classList.contains('open')) return false;
      return showAppConfirm('Kapatırsan yazdıkların silinir.', 'Yazdıkların kaydedilmedi', 'Kaydetmeden kapat', true, 'Yazmaya dön');
    }
    window.mayDropTyped = mayDropTyped;

    // Ctrl + Enter, yazı yazılan pencerenin ana düğmesine basar
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.target.tagName !== 'TEXTAREA') return;
      const box = e.target.closest('.detail-form, .modal-overlay.open');
      const main = box?.querySelector('.btn-modal-primary:not(:disabled)');
      if (!main) return;
      e.preventDefault();
      main.click();
    });

    // --- BULK OPERATIONS ---
    function toggleSelectionMode() {
      window.isSelectionMode = !window.isSelectionMode;
      selectedBooks.clear();

      document.body.classList.toggle('is-selection-mode', window.isSelectionMode);
      document.getElementById('bulk-bar').classList.toggle('active', window.isSelectionMode);
      const manageBtn = document.getElementById('btn-manage');
      if (manageBtn) manageBtn.setAttribute('aria-pressed', String(window.isSelectionMode));

      updateBulkCount();
      render();
    }

    function toggleSelectBook(el, hash) {
      if (selectedBooks.has(hash)) {
        selectedBooks.delete(hash);
      } else {
        selectedBooks.add(hash);
      }
      el.classList.toggle('selected');
      updateBulkCount();
    }

    function updateBulkCount() {
      document.getElementById('bulk-count').textContent = selectedBooks.size;
      document.getElementById('bulk-delete-btn').disabled = selectedBooks.size === 0;
    }

    async function bulkDelete() {
      if (selectedBooks.size === 0) return;
      const ok = await (window.showAppConfirm ? window.showAppConfirm('Kitaplar, notları ve yer imleriyle birlikte silinir. Bu geri alınamaz.', `${selectedBooks.size} kitap silinsin mi?`, 'Sil', true) : Promise.resolve(confirm(`${selectedBooks.size} kitap silinsin mi?`)));
      if (!ok) return;

      const toDelete = Array.from(selectedBooks);
      let successCount = 0;
      const failedBooks = [];

      // Unobtrusive feedback in Activity Pill instead of forcing drawer open
      const opsToggle = document.getElementById('ops-toggle');
      if (opsToggle) {
        opsToggle.classList.remove('ops-toggle-pulse');
        void opsToggle.offsetWidth;
        opsToggle.classList.add('ops-toggle-pulse');
      }

      const results = await Promise.allSettled(toDelete.map(async (hash) => {
        const book = (window.allBooks || []).find(b => b.hash === hash);
        const bookTitle = book ? book.title : hash;
        try {
          const resp = await apiFetch(`/api/books/${hash}`, { method: 'DELETE' });
          if (resp?.ok) return { ok: true, title: bookTitle };
          return { ok: false, title: bookTitle };
        } catch (e) {
          console.error("Bulk delete error for:", hash, e);
          return { ok: false, title: bookTitle };
        }
      }));

      for (const res of results) {
        if (res.status === 'fulfilled' && res.value.ok) {
          successCount++;
        } else if (res.status === 'fulfilled') {
          failedBooks.push(res.value.title);
        }
      }

      if (successCount > 0) showToast(`${successCount} kitap silindi.`, 'success');
      if (failedBooks.length > 0) showToast(`Silinemedi: ${failedBooks.join(', ')}`, 'error', 9000);
      toggleSelectionMode(); // Modu kapat ve listeyi yenile
      loadBooksFromAPI().catch(err => console.error("Reload error after bulk delete:", err));
    }

    function debounce(fn, delay = 250) {
      let timer = null;
      return function(...args) {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), delay);
      };
    }
    window.debounce = debounce;

    function openShortcutsModal() {
      openWindow('shortcuts-modal');
    }
    function closeShortcutsModal() {
      closeModalWithAnimation('shortcuts-modal');
    }
    window.openShortcutsModal = openShortcutsModal;
    window.closeShortcutsModal = closeShortcutsModal;

    function isElementVisible(el) {
      return el && (el.classList.contains('open') || (el.style.display && el.style.display !== 'none'));
    }

    function isModalOrDropdownOpen() {
      const modalIds = [
        'app-confirm-modal',
        'handoff-modal',
        'shortcuts-modal',
        'telegram-modal',
        'pdf-note-modal',
        'workspace-reader',
        'col-modal',
        'modal',
        'book-modal',
        'settings-modal',
        'logs-modal',
        'duplicates-modal',
        'card-modal'
      ];
      return modalIds.some(id => isElementVisible(document.getElementById(id))) || document.body.classList.contains('modal-open');
    }

    function handleEscapeKeyPress() {
      const openDropdown = document.querySelector('.custom-dropdown.open');
      if (openDropdown) {
        closeCustomDropdown(openDropdown, { restoreFocus: true });
        return;
      }

      const confirmEl = document.getElementById('app-confirm-modal');
      if (isElementVisible(confirmEl)) {
        const cancelBtn = confirmEl.querySelector('#confirm-dialog-cancel');
        if (cancelBtn) cancelBtn.click();
        return;
      }

      const modalCloseHandlers = [
        { id: 'handoff-modal', fn: window.closeHandoffModal },
        { id: 'shortcuts-modal', fn: closeShortcutsModal },
        { id: 'telegram-modal', fn: window.closeTelegramModal },
        { id: 'pdf-note-modal', fn: window.closePdfNoteModalDirect },
        {
          id: 'workspace-reader',
          fn: () => {
            if (typeof window.handleWorkspaceEscape === 'function' && window.handleWorkspaceEscape()) {
              return;
            }
            if (typeof window.closeWorkspace === 'function') {
              window.closeWorkspace();
            }
          }
        },
        { id: 'duplicates-modal', fn: closeDuplicatesModal },
        { id: 'card-modal', fn: window.closeCardModal },
        { id: 'col-modal', fn: window.closeColModalDirect },
        { id: 'modal', fn: () => { if (!closeDetailMenu() && !closeDetailForm()) closeModalDirect(); } },
        { id: 'settings-modal', fn: window.closeSettingsDirect },
        { id: 'logs-modal', fn: window.closeLogsModalDirect },
      ];

      for (const { id, fn } of modalCloseHandlers) {
        if (isElementVisible(document.getElementById(id))) {
          if (typeof fn === 'function') fn();
          return;
        }
      }

      const opsCenter = document.getElementById('ops-center');
      if (opsCenter?.classList.contains('active') && typeof closeOpsCenterSmooth === 'function') {
        closeOpsCenterSmooth({ restoreFocus: true });
        return;
      }

      const chatPanel = document.getElementById('chat-panel');
      if (chatPanel?.classList.contains('active') && typeof closeChatPanelSmooth === 'function') {
        closeChatPanelSmooth({ restoreFocus: true });
        return;
      }
    }

    function handleGlobalViewShortcuts(key) {
      switch (key.toLowerCase()) {
        case '/':
        case 'k': {
          const sInput = document.getElementById('search-input');
          if (sInput) {
            sInput.focus();
            sInput.select();
          }
          break;
        }
        case '?':
          openShortcutsModal();
          break;
        case 'g':
          setView('grid');
          break;
        case 't':
          setView('table');
          break;
        case 's':
          goToSection('stats');
          break;
        case 'f':
          toggleFavFilter();
          break;
        case 'm':
          toggleSelectionMode();
          break;
        case 'd':
          toggleTheme();
          break;
      }
    }

    document.addEventListener('keydown', e => {
      if (e.defaultPrevented) return;

      // If typing in an input, textarea, or contentEditable, protect shortcuts
      const isInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable;
      if (isInput) {
        if (e.key === 'Escape') {
          if (e.target.id === 'chat-input' && typeof closeChatPanelSmooth === 'function') {
            e.preventDefault();
            e.target.blur();
            closeChatPanelSmooth({ restoreFocus: true });
            return;
          }
          if (e.target.closest?.('.modal-overlay.open, #ops-center.active, #chat-panel.active') || isModalOrDropdownOpen()) {
            e.preventDefault();
            handleEscapeKeyPress();
            return;
          }
          e.target.blur();
        }
        return;
      }

      // Escape key closes modals in hierarchical order
      if (e.key === 'Escape') {
        handleEscapeKeyPress();
        return;
      }

      // Delete key inside book modal
      if (e.key === 'Delete' && window.currentModalHash) {
        void deleteBook(window.currentModalHash);
        return;
      }

      // Guard against hijacking browser shortcuts (Ctrl+F, Ctrl+S, Ctrl+T, Ctrl+N, Command on macOS)
      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      // Block global view shortcuts if any modal is currently open
      if (isModalOrDropdownOpen()) {
        return;
      }

      // Global Navigation Shortcuts
      if (['/', 'k', 'K', '?'].includes(e.key)) {
        e.preventDefault();
      }
      handleGlobalViewShortcuts(e.key);
    });

    const searchInputEl = document.getElementById('search-input');
    if (searchInputEl) {
      searchInputEl.addEventListener('input', debounce(() => {
        runLibrarySearch();
      }, 180));
    }

    // --- VIEW SWITCH ---
    function setView(v) {
      const changed = window.currentView !== v;
      window.currentView = v;
      const viewMap = {
        grid: document.getElementById('grid-view'),
        table: document.getElementById('table-view'),
        stats: document.getElementById('stats-view')
      };

      noteViewChanged(v);
      Object.entries(viewMap).forEach(([name, el]) => {
        if (el) el.style.display = name === v ? (name === 'grid' ? 'grid' : 'block') : 'none';
      });
      syncUploadEmptyState();

      if (v === 'table') {
        renderTable(getRenderedBooks(getFiltered()));
      } else if (v === 'grid') {
        window._skipNextGridFlip = true;
        renderGrid(getRenderedBooks(getFiltered()));
        setTimeout(enableDragSort, 100);
      } else if (typeof loadStats === 'function') {
        void loadStats();
      }

      // Yalnız içerik belirir; üst bant yerinde durduğu için bütün sayfanın görüntüsü alınmaz
      if (changed && !isMotionReduced()) {
        viewMap[v]?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
      }
    }

    // --- DRAG AND DROP SORTING ---
    function enableDragSort() {
      const grid = document.getElementById('grid-view');
      if (!grid) return;
      // Ada göre dizili kitaplıkta bir kitabı taşımanın karşılığı yok; elle verilmiş sıra da başka görünümden bozulmaz
      const movable = currentSort() === 'custom' || (currentSort() === 'recent' && !hasCustomOrder());
      grid.querySelectorAll('.book-card[data-hash]').forEach(card => {
        card.setAttribute('draggable', String(movable));
        if (card._dragBound) return;
        card._dragBound = true;
        card.addEventListener('dragstart', handleDragStart);
        card.addEventListener('dragover', handleDragOver);
        card.addEventListener('dragenter', handleDragEnter);
        card.addEventListener('dragleave', handleDragLeave);
        card.addEventListener('drop', handleDrop);
        card.addEventListener('dragend', handleDragEnd);
      });
    }

    function handleDragStart(e) {
      window.dragSrcEl = this;
      this.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', this.dataset.hash);
    }
    function handleDragOver(e) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }
    function handleDragEnter(e) { this.classList.add('drag-over'); }
    function handleDragLeave(e) { this.classList.remove('drag-over'); }
    function handleDrop(e) {
      e.preventDefault();
      this.classList.remove('drag-over');
      const grid = document.getElementById('grid-view');
      if (!window.dragSrcEl || !grid?.contains(window.dragSrcEl)) return;
      if (window.dragSrcEl !== this) {
        const prevRects = captureGridPositions(grid);
        const cards = [...grid.querySelectorAll('.book-card[data-hash]')];
        const fromIdx = cards.indexOf(window.dragSrcEl);
        const toIdx = cards.indexOf(this);
        if (fromIdx < toIdx) this.after(window.dragSrcEl);
        else this.before(window.dragSrcEl);
        playGridFlip(grid, prevRects, [], { spring: true, duration: 340 });
        // Move the book inside the full order; filtered-out books and books not drawn yet keep theirs
        const movedHash = window.dragSrcEl.dataset.hash;
        const oldSort = currentSort();
        const oldOrder = hasCustomOrder() ? sortBooks(window.allBooks || [], 'custom').map(b => b.hash) : [];
        const newOrder = sortBooks(window.allBooks || [], oldSort).map(b => b.hash).filter(h => h !== movedHash);
        newOrder.splice(newOrder.indexOf(this.dataset.hash) + (fromIdx < toIdx ? 1 : 0), 0, movedHash);
        saveCustomOrder(newOrder);
        // Yanlışlıkla sürüklenen bir kitap "Son eklenen" sırasını bozup geri dönülmez yapmasın
        window.activeGridSort = 'custom';
        try { localStorage.setItem('kutuphane_siralama', 'custom'); } catch (_e) { /* depolama kapalı */ }
        syncLibraryToolbar();
        showToast(oldSort === 'custom' ? 'Kitabın yeri değişti.' : 'Kitabın yeri değişti. Sıralama artık “Kendi sıram”.', 'info', 6000, {
          label: 'Geri al',
          run: () => {
            saveCustomOrder(oldOrder);
            selectSortOption(oldSort);
          }
        });
      }
    }

    // Boş dizi elle verilen sırayı kaldırır
    function saveCustomOrder(order) {
      window.customOrder = order;
      if (!order.length) (window.allBooks || []).forEach(b => { b.place = NO_PLACE; });
      try {
        localStorage.setItem('kutuphane-custom-order', JSON.stringify(order));
      } catch (storageErr) {
        console.warn("Özel sıralama yerel depolamaya yazılamadı:", storageErr);
      }
      apiFetch('/api/books/order', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order })
      }).catch(err => console.error("Sıralama sunucuya senkronize edilemedi:", err));
    }
    function handleDragEnd(e) {
      document.querySelectorAll('.book-card').forEach(c => { c.classList.remove('dragging', 'drag-over'); });
    }

    const MODAL_BACKDROP_CLOSERS = {
      'modal': () => closeModalDirect(),
      'logs-modal': () => window.closeLogsModalDirect?.(),
      'settings-modal': () => window.closeSettingsDirect?.(),
      'col-modal': () => window.closeColModalDirect?.(),
      'pdf-note-modal': () => window.closePdfNoteModalDirect?.(),
      'telegram-modal': () => window.closeTelegramModal?.(),
      'shortcuts-modal': () => closeShortcutsModal(),
      'handoff-modal': () => window.closeHandoffModal?.(),
      'duplicates-modal': () => closeDuplicatesModal(),
      'card-modal': () => window.closeCardModal?.(),
    };

    function _handleBackdropClick(target) {
      if (!target?.classList) return;
      if (!target.classList.contains('modal-overlay')) return;
      const closer = MODAL_BACKDROP_CLOSERS[target.id];
      if (typeof closer === 'function') {
        closer();
      }
    }

    document.addEventListener('click', (e) => {
      // Backdrop click to close modals cleanly
      _handleBackdropClick(e.target);
    });

    // --- [6.4] Mobile Handoff Deep-Link Auto-Opener ---
    document.addEventListener('DOMContentLoaded', () => {
      const urlParams = new URLSearchParams(window.location.search);
      const openHash = urlParams.get('open_book');
      const openPage = Number.parseInt(urlParams.get('page') || '', 10) || null;
      if (!openHash) return;
      if (window.history.state?.workspaceBook !== openHash) {
        // Fresh link (QR / shared address): leave a library entry behind so Back closes the book
        window.history.replaceState(null, '', window.location.pathname);
      }
      void openWorkspaceAtPage(openHash, openPage);
    });

    // ── [Option C] Duplicate Book Hunter ──
    const NO_DUPLICATES = '<p class="win-empty">İki kez eklenmiş kitap görünmüyor.</p>';

    async function openDuplicatesModal() {
      const container = document.getElementById('duplicates-container');
      if (!container) return;
      container.innerHTML = '<p class="win-empty">Kitaplar karşılaştırılıyor…</p>';
      openWindow('duplicates-modal');

      try {
        const res = await apiFetch('/api/books/duplicates');
        if (!res?.ok) throw new Error(`HTTP ${res?.status}`);
        const data = await res.json();
        if (data?.duplicates?.length) renderDuplicateGroups(data.duplicates);
        else container.innerHTML = NO_DUPLICATES;
      } catch (err) {
        console.error('Çift kitap araması başarısız:', err);
        container.innerHTML = '<p class="win-empty">Kitaplar karşılaştırılamadı. Pencereyi kapatıp yeniden dene.</p>';
      }
    }
    window.openDuplicatesModal = openDuplicatesModal;

    function closeDuplicatesModal() {
      closeModalWithAnimation('duplicates-modal');
    }
    window.closeDuplicatesModal = closeDuplicatesModal;

    function renderDuplicateGroups(groups) {
      const container = document.getElementById('duplicates-container');
      if (!container) return;

      container.innerHTML = groups.map((g, gIdx) => {
        const sameSize = /boyut/i.test(g.reason || '');
        const rows = g.items.map(b => {
          const facts = [
            b.yazar,
            b.sayfa_sayisi ? `${b.sayfa_sayisi} sayfa` : '',
            b.dosya_boyutu ? `${(b.dosya_boyutu / (1024 * 1024)).toLocaleString('tr-TR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB` : ''
          ].filter(Boolean).join(', ');
          return `
            <li id="dup-item-${b.dosya_hash}">
              <div><strong>${esc(b.kitap_adi || 'Adsız kitap')}</strong><span>${esc(facts)}</span></div>
              <button type="button" class="btn-modal-secondary" onclick="openWorkspaceAtPage('${b.dosya_hash}', 1)">Aç</button>
              <button type="button" class="btn-modal-danger" onclick="deleteDuplicateBook('${b.dosya_hash}', this, 'dup-group-${gIdx}')">Sil</button>
            </li>`;
        }).join('');
        return `
          <section class="dup-group" id="dup-group-${gIdx}">
            <h3>${sameSize ? 'Dosya boyutu aynı' : 'Adı aynı'}</h3>
            <ul>${rows}</ul>
          </section>`;
      }).join('');
    }

    function updateDuplicateDOMAfterDelete(fileHash, groupId) {
      document.getElementById(`dup-item-${fileHash}`)?.remove();
      const group = document.getElementById(groupId);
      if (group && group.querySelectorAll('li').length <= 1) group.remove();
      const container = document.getElementById('duplicates-container');
      if (container && !container.querySelector('.dup-group')) container.innerHTML = NO_DUPLICATES;
    }

    async function deleteDuplicateBook(fileHash, btnEl, groupId) {
      const ok = await (window.showAppConfirm ? window.showAppConfirm('Kitap, notları ve yer imleriyle birlikte silinir. Bu geri alınamaz.', 'Bu kitap silinsin mi?', 'Sil', true) : Promise.resolve(confirm('Bu kitap silinsin mi?')));
      if (!ok) return;

      if (btnEl) {
        btnEl.disabled = true;
      }

      try {
        const res = await apiFetch(`/api/books/${encodeURIComponent(fileHash)}`, { method: 'DELETE' });
        if (!res) return;
        let data = {};
        try {
          data = await res.json();
        } catch (_) {
          // Non-JSON responses are tolerated if status is ok
        }
        if (res.ok && data.success !== false) {
          showToast('Kitap silindi.', 'success');
          updateDuplicateDOMAfterDelete(fileHash, groupId);
          if (typeof loadBooksFromAPI === 'function') loadBooksFromAPI();
        } else {
          showToast(`Kitap silinemedi: ${data?.detail || data?.message || 'bilinmeyen hata'}`, 'error');
        }
      } catch (err) {
        showToast('Kitap silinemedi: sunucuya ulaşılamıyor.', 'error');
      } finally {
        if (btnEl) btnEl.disabled = false;
      }
    }
    window.deleteDuplicateBook = deleteDuplicateBook;

    // ── [Option B] PWA Install Prompt Handlers ──
    let deferredPwaPrompt = null;
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPwaPrompt = e;
      const pwaBtn = document.getElementById('btn-pwa-install');
      const compactPwaBtn = document.getElementById('pwa-install-btn');
      if (pwaBtn) pwaBtn.hidden = false;
      if (compactPwaBtn) compactPwaBtn.style.display = 'flex';
    });

    window.addEventListener('appinstalled', () => {
      deferredPwaPrompt = null;
      const pwaBtn = document.getElementById('btn-pwa-install');
      const compactPwaBtn = document.getElementById('pwa-install-btn');
      if (pwaBtn) pwaBtn.hidden = true;
      if (compactPwaBtn) compactPwaBtn.style.display = 'none';
      showToast('Kitaplığın uygulama olarak yüklendi.', 'success');
    });

    async function triggerPwaInstall() {
      if (!deferredPwaPrompt) {
        showToast('Tarayıcının menüsündeki “Uygulamayı yükle” ile yükleyebilirsin.', 'info');
        return;
      }
      deferredPwaPrompt.prompt();
      const { outcome } = await deferredPwaPrompt.userChoice;
      if (outcome === 'accepted') {
        deferredPwaPrompt = null;
        const pwaBtn = document.getElementById('btn-pwa-install');
        const compactPwaBtn = document.getElementById('pwa-install-btn');
        if (pwaBtn) pwaBtn.hidden = true;
        if (compactPwaBtn) compactPwaBtn.style.display = 'none';
      }
    }
    window.triggerPwaInstall = triggerPwaInstall;
