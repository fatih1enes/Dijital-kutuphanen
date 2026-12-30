/* ═══════════ reader_panels.js — Okuyucunun çevresi: araçlar, açılır kutular, yan paneller, kapak geçişi ═══════════
 * Hareket kuralı: yerleşim tek seferde değişir, göz yalnızca transform/opacity ile taşınır.
 */

    const PANEL_MS = 360;
    const PANEL_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
    const COVER_IN_MS = 460;
    const COVER_OUT_MS = 380;

    // Telefonda aynı düğmeler alt çubuğa iner; ikinci bir takım düğme yoktur
    function placeReaderTools() {
      const reader = document.getElementById('workspace-reader');
      const tools = document.getElementById('reader-tools');
      const barEnd = document.getElementById('reader-bar-end');
      if (!reader || !tools || !barEnd) return;
      const phone = isMobileReaderViewport();
      reader.classList.toggle('is-mobile-reader', phone);
      if (phone && tools.parentElement !== reader) reader.append(tools);
      else if (!phone && tools.parentElement !== barEnd) barEnd.prepend(tools);
    }

    // ─── Açılır kutular (Görünüm, Diğer) ─────────────────────────────────────
    function closeReaderPops() {
      let closed = false;
      document.querySelectorAll('.reader-pop.open').forEach(pop => {
        pop.classList.remove('open');
        pop.inert = true;
        document.getElementById(pop.dataset.button)?.setAttribute('aria-expanded', 'false');
        closed = true;
      });
      return closed;
    }
    window.closeReaderPops = closeReaderPops;

    function toggleReaderPop(id) {
      const pop = document.getElementById(id);
      const button = document.getElementById(pop?.dataset.button);
      if (!pop || !button) return;
      const willOpen = !pop.classList.contains('open');
      closeReaderPops();
      if (!willOpen) return;
      if (typeof hideCitationPreviewPopover === 'function') hideCitationPreviewPopover(true);
      const right = Math.max(12, window.innerWidth - button.getBoundingClientRect().right);
      pop.style.right = `${Math.round(Math.min(right, window.innerWidth - pop.offsetWidth - 12))}px`;
      pop.inert = false;
      pop.classList.add('open');
      button.setAttribute('aria-expanded', 'true');
    }
    window.toggleReaderPop = toggleReaderPop;

    document.getElementById('reader-more-menu')?.addEventListener('click', (e) => {
      if (e.target.closest('button')) closeReaderPops();
    });

    document.addEventListener('pointerdown', (e) => {
      const pop = document.querySelector('.reader-pop.open');
      if (!pop || pop.contains(e.target) || document.getElementById(pop.dataset.button)?.contains(e.target)) return;
      closeReaderPops();
    });

    // Rahat okuma boyunda sayfa çoğu zaman yeni alana da sığar; o zaman yeniden çizilmez
    function comfortScaleChanges(page) {
      if (!pdfIsComfort) return false;
      const container = document.getElementById('pdf-canvas-container');
      const base = page.offsetWidth / pdfScale;
      return Math.abs(Math.min(COMFORT_SCALE, computeFitWidthScale(base, container)) - pdfScale) > 0.005;
    }

    // ─── Yan paneller ────────────────────────────────────────────────────────
    // Sayfanın alanı bir kerede daralır/genişler; sayfa eski yerinden yeni yerine kayar
    async function shiftReaderPages(change) {
      const container = document.getElementById('pdf-canvas-container');
      const pageOf = () => document.getElementById(`pdf-page-wrapper-${pdfPageNum}`);
      const page = pageOf();
      if (!container || !page || !(pdfDoc || isDocReaderMode)) {
        change();
        return;
      }
      const session = workspaceSessionToken;
      const before = page.getBoundingClientRect();
      const focal = captureScrollFocalPoint(container);
      const width = container.clientWidth;
      container.getAnimations().forEach(a => a.cancel());
      change();
      if (container.clientWidth === width) return;
      if (pdfDoc && (pdfIsFitWidth || pdfIsFitHeight || comfortScaleChanges(page))) await resizeAllPagesForZoom(focal);
      else restoreScrollFocalPoint(container, focal);
      if (session !== workspaceSessionToken || window.Motion.reduced() || !page.isConnected) return;

      const after = page.getBoundingClientRect();
      const box = container.getBoundingClientRect();
      const dx = (before.left + before.width / 2) - (after.left + after.width / 2);
      const scale = isDocReaderMode ? 1 : before.width / after.width;
      if (Math.abs(dx) < 1 && Math.abs(scale - 1) < 0.01) return;
      container.style.transformOrigin = `${after.left + after.width / 2 - box.left}px ${box.height * 0.35}px`;
      container.animate(
        [{ transform: `translateX(${dx}px) scale(${scale})` }, { transform: 'none' }],
        { duration: PANEL_MS, easing: PANEL_EASE }
      );
    }

    const READER_SIDES = {
      toc: { panel: 'pdf-toc-sidebar', button: 'pdf-toc-sidebar-btn' },
      notes: { panel: 'pdf-notes-sidebar', button: 'pdf-notes-sidebar-btn' }
    };

    function openReaderSide() {
      return Object.keys(READER_SIDES).find(k => document.getElementById(READER_SIDES[k].panel)?.classList.contains('open')) || null;
    }

    // Two panels fit beside the page only on a wide window; below that the newer one replaces the other
    function roomForBothPanels() {
      return window.innerWidth >= 1500;
    }

    function setReaderSide(name, { animate = true } = {}) {
      if (name && isAskOpen() && !roomForBothPanels()) toggleWorkspaceChatPane(false);
      const change = () => {
        for (const [key, { panel, button }] of Object.entries(READER_SIDES)) {
          const el = document.getElementById(panel);
          if (!el) continue;
          const isOpen = key === name;
          el.classList.toggle('open', isOpen);
          el.inert = !isOpen;
          const btn = document.getElementById(button);
          btn?.classList.toggle('active', isOpen);
          btn?.setAttribute('aria-expanded', String(isOpen));
        }
        document.getElementById('workspace-reader')?.classList.toggle('siding', Boolean(name));
        syncReaderDim();
      };
      if (animate) void shiftReaderPages(change);
      else change();
    }

    function toggleTocSidebar() {
      closeReaderPops();
      const willOpen = openReaderSide() !== 'toc';
      setReaderSide(willOpen ? 'toc' : null);
      if (!willOpen) return;
      if (activeNavDrawerTab === 'thumbs') buildThumbnailsGrid();
      else if (activeNavDrawerTab === 'bookmarks') renderBookmarksList();
      else markCurrentChapter();
    }
    window.toggleTocSidebar = toggleTocSidebar;

    function toggleNotesSidebar() {
      closeReaderPops();
      const willOpen = openReaderSide() !== 'notes';
      if (willOpen) renderNotesSidebar();
      setReaderSide(willOpen ? 'notes' : null);
    }
    window.toggleNotesSidebar = toggleNotesSidebar;

    // Telefonda panel sayfayı örter; bir yere gidilince kapanır
    function closeSideOnPhone() {
      if (isMobileReaderViewport()) setReaderSide(null);
    }

    // Bulunulan sayfayı içeren bölüm işaretlenir
    function markCurrentChapter() {
      const list = document.getElementById('pdf-toc-list');
      if (!list) return;
      let current = null;
      list.querySelectorAll('.pdf-toc-item').forEach(item => {
        item.classList.remove('current');
        const page = Number(item.dataset.page);
        if (page && page <= pdfPageNum) current = item;
      });
      current?.classList.add('current');
      current?.scrollIntoView({ block: 'nearest' });
    }

    // ─── Kitaba sor ──────────────────────────────────────────────────────────
    function isAskOpen() {
      return !document.getElementById('workspace-chat-pane')?.classList.contains('collapsed');
    }

    function toggleWorkspaceChatPane(force) {
      const pane = document.getElementById('workspace-chat-pane');
      const reader = document.getElementById('workspace-reader');
      const button = document.getElementById('btn-toggle-workspace-chat');
      if (!pane || !reader) return;
      const willOpen = typeof force === 'boolean' ? force : pane.classList.contains('collapsed');
      if (willOpen === !pane.classList.contains('collapsed')) return;
      const phone = isMobileReaderViewport();
      closeReaderPops();
      if (willOpen && openReaderSide() && !roomForBothPanels()) setReaderSide(null, { animate: false });
      const focusInside = pane.contains(document.activeElement);
      void shiftReaderPages(() => {
        pane.classList.toggle('collapsed', !willOpen);
        pane.inert = !willOpen;
        pane.style.transform = '';
        reader.classList.toggle('asking', willOpen);
        button?.classList.toggle('active', willOpen);
        button?.setAttribute('aria-expanded', String(willOpen));
        syncReaderDim();
      });
      if (willOpen && !phone) document.getElementById('workspace-chat-input')?.focus({ preventScroll: true });
      else if (!willOpen && focusInside) button?.focus({ preventScroll: true });
    }
    window.toggleWorkspaceChatPane = toggleWorkspaceChatPane;

    function syncReaderDim() {
      const on = isMobileReaderViewport() && (isAskOpen() || openReaderSide() !== null);
      document.getElementById('mobile-chat-backdrop')?.classList.toggle('active', on);
    }

    function closeReaderSheets() {
      if (openReaderSide()) setReaderSide(null);
      if (isAskOpen()) toggleWorkspaceChatPane(false);
    }
    window.closeReaderSheets = closeReaderSheets;

    // Kitap kapanınca ya da değişince her şey kapalı başlar
    function resetReaderPanels() {
      closeReaderPops();
      setReaderSide(null, { animate: false });
      const pane = document.getElementById('workspace-chat-pane');
      const button = document.getElementById('btn-toggle-workspace-chat');
      pane?.classList.add('collapsed');
      if (pane) {
        pane.inert = true;
        pane.style.transform = '';
      }
      button?.classList.remove('active');
      button?.setAttribute('aria-expanded', 'false');
      document.getElementById('workspace-reader')?.classList.remove('asking');
      syncReaderDim();
    }

    // Masaüstünde panel genişliği sol kenarından sürüklenir
    (function setupAskResize() {
      const handle = document.getElementById('workspace-resize-handle');
      const reader = document.getElementById('workspace-reader');
      if (!handle || !reader) return;
      const setWidth = (w) => {
        const width = Math.round(Math.max(320, Math.min(640, window.innerWidth * 0.5, w)));
        reader.style.setProperty('--ask-w', `${width}px`);
      };
      const refit = () => {
        if (pdfDoc && (pdfIsFitWidth || pdfIsFitHeight)) resizeAllPagesForZoom();
      };
      handle.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);
        reader.classList.add('is-resizing');
      });
      handle.addEventListener('pointermove', (e) => {
        if (handle.hasPointerCapture(e.pointerId)) setWidth(window.innerWidth - e.clientX);
      });
      handle.addEventListener('lostpointercapture', () => {
        reader.classList.remove('is-resizing');
        refit();
      });
      handle.addEventListener('dblclick', () => {
        reader.style.removeProperty('--ask-w');
        refit();
      });
    })();

    // Telefonda paneller başlığından aşağı çekilerek kapanır; parmağı bire bir izler
    (function setupSheetDrag() {
      const sheets = [
        ['workspace-chat-pane', () => toggleWorkspaceChatPane(false)],
        ['pdf-toc-sidebar', () => setReaderSide(null)],
        ['pdf-notes-sidebar', () => setReaderSide(null)]
      ];
      for (const [id, close] of sheets) {
        const sheet = document.getElementById(id);
        const head = sheet?.querySelector('.reader-side-head');
        if (!head) continue;
        let startY = 0;
        let moved = 0;
        let lastY = 0;
        let lastTime = 0;
        let speed = 0;
        let dragging = false;
        head.addEventListener('pointerdown', (e) => {
          if (!isMobileReaderViewport() || e.target.closest('button')) return;
          dragging = true;
          startY = lastY = e.clientY;
          lastTime = e.timeStamp;
          moved = speed = 0;
          head.setPointerCapture(e.pointerId);
          sheet.style.transition = 'none';
        });
        head.addEventListener('pointermove', (e) => {
          if (!dragging) return;
          const y = e.clientY - startY;
          moved = y > 0 ? y : y / 6; // yukarı çekince hafifçe direnir
          speed = (e.clientY - lastY) / Math.max(1, e.timeStamp - lastTime);
          lastY = e.clientY;
          lastTime = e.timeStamp;
          sheet.style.transform = `translateY(${moved}px)`;
        });
        head.addEventListener('lostpointercapture', () => {
          if (!dragging) return;
          dragging = false;
          sheet.style.transition = '';
          const shouldClose = moved > 110 || (speed > 0.45 && moved > 12);
          // Geçiş, parmağın bıraktığı yerden başlar
          requestAnimationFrame(() => {
            if (shouldClose) close();
            sheet.style.transform = '';
          });
        });
      }
    })();

    // ─── Kapaktan sayfaya, sayfadan kapağa ───────────────────────────────────
    let bookWait = null;

    function bookCoverHtml(book) {
      return book.has_cover ? coverImgHtml(book).replace('loading="lazy" ', '') : coverArtHtml(book);
    }

    // Sayfa hazır olana dek kapağı sayfanın yerinde tutar; kapak nereden açıldıysa oradan büyür
    function showBookWait(book, fromRect) {
      dropBookWait();
      const reader = document.getElementById('workspace-reader');
      const stage = document.getElementById('custom-pdf-viewer');
      if (!reader || !stage) return;
      const area = stage.getBoundingClientRect();
      const phone = isMobileReaderViewport();
      const ratio = fromRect?.width && fromRect.height ? fromRect.width / fromRect.height : 0.7;
      const width = Math.min(740, area.width - (phone ? 12 : 48));
      const left = area.left + (area.width - width) / 2;
      const top = area.top + (phone ? 8 : 34);

      const el = document.createElement('div');
      el.className = 'reader-wait';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = `<div class="fly-cover">${bookCoverHtml(book)}</div><p>Kitap açılıyor…</p>`;
      const cover = el.firstElementChild;
      cover.style.cssText = `left:${left}px; top:${top}px; width:${width}px; height:${width / ratio}px;`;
      reader.append(el);
      bookWait = { el, since: performance.now(), flying: false };
      if (fromRect?.width && !window.Motion.reduced()) {
        bookWait.flying = true;
        cover.animate([
          { transform: `translate(${fromRect.left - left}px, ${fromRect.top - top}px) scale(${fromRect.width / width})` },
          { transform: 'none' }
        ], { duration: COVER_IN_MS, easing: PANEL_EASE });
      }
    }

    // İlk sayfa çizildi: kapak, uçuşu yerine oturmak üzereyken sayfanın üstünden silinir
    function finishBookWait() {
      const wait = bookWait;
      if (!wait || wait.leaving) return;
      wait.leaving = true;
      const rest = wait.flying ? Math.max(0, COVER_IN_MS * 0.62 - (performance.now() - wait.since)) : 0;
      setTimeout(() => {
        if (window.Motion.reduced()) {
          wait.el.remove();
        } else {
          landCoverOnPage(wait.el.firstElementChild);
          wait.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: 'ease', fill: 'forwards' })
            .finished.catch(() => {}).then(() => wait.el.remove());
        }
        if (bookWait === wait) bookWait = null;
      }, rest);
    }

    // Kapak silinirken çizilen sayfanın gerçek boyuna ve yerine oturur
    function landCoverOnPage(cover) {
      const page = document.getElementById(`pdf-page-wrapper-${pdfPageNum}`)?.getBoundingClientRect();
      if (!cover || !page?.width) return;
      const from = getComputedStyle(cover).transform;
      cover.animate([
        { transform: from === 'none' ? 'translate(0, 0)' : from },
        { transform: `translate(${page.left - cover.offsetLeft}px, ${Math.max(0, page.top) - cover.offsetTop}px) scale(${page.width / cover.offsetWidth})` }
      ], { duration: 260, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'forwards' });
    }

    function dropBookWait() {
      document.querySelectorAll('.reader-wait').forEach(el => el.remove());
      bookWait = null;
    }

    function shelfCoverOf(hash, fromHero) {
      const hero = continueReading?.hash === hash ? document.getElementById('continue-cover') : null;
      const card = document.querySelector(`#grid-view .book-card[data-hash="${hash}"] .card-cover`);
      const inView = el => {
        const r = el?.getBoundingClientRect();
        return Boolean(r?.width && r.bottom > 80 && r.top < window.innerHeight - 40);
      };
      return (fromHero ? [hero, card] : [card, hero]).find(inView) || null;
    }

    // Okunan sayfa küçülürken kapağa dönüşür ve raftaki yerine iner. closeNow okuyucuyu hemen kapatır.
    function closeIntoShelf(book, fromHero, closeNow) {
      const page = document.getElementById(`pdf-page-wrapper-${pdfPageNum}`);
      const rect = page?.getBoundingClientRect();
      if (!book || !rect?.width || window.Motion.reduced()) {
        closeNow();
        return;
      }
      const container = document.getElementById('pdf-canvas-container');
      const layer = document.createElement('div');
      layer.className = 'reader-flight';
      layer.dataset.surfaceMode = currentReaderSurfaceMode;
      layer.setAttribute('aria-hidden', 'true');
      layer.style.cssText = container.style.cssText;
      const holder = document.createElement('div');
      holder.style.cssText = `position:absolute; left:${rect.left}px; top:${rect.top}px; width:${rect.width}px; height:${rect.height}px; transform-origin:0 0;`;
      holder.append(page);
      layer.append(holder);
      closeNow();
      document.body.append(layer);

      const target = shelfCoverOf(book.hash, fromHero);
      const done = () => {
        if (target) target.style.visibility = '';
        layer.querySelectorAll('canvas').forEach(cv => { cv.width = cv.height = 0; });
        layer.remove();
      };
      const timing = { duration: COVER_OUT_MS, easing: PANEL_EASE, fill: 'both' };
      if (!target) {
        holder.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease', fill: 'both' })
          .finished.catch(() => {}).then(done);
        return;
      }
      const to = target.getBoundingClientRect();
      const grow = rect.width / to.width;
      const cover = document.createElement('div');
      cover.className = 'fly-cover';
      cover.style.cssText = `left:${to.left}px; top:${to.top}px; width:${to.width}px; height:${to.height}px;`;
      cover.innerHTML = bookCoverHtml(book);
      layer.append(cover);
      target.style.visibility = 'hidden';
      holder.animate([
        { transform: 'none', opacity: 1 },
        { opacity: 0, offset: 0.55 },
        { transform: `translate(${to.left - rect.left}px, ${to.top - rect.top}px) scale(${1 / grow})`, opacity: 0 }
      ], timing);
      cover.animate([
        { transform: `translate(${rect.left - to.left}px, ${rect.top - to.top}px) scale(${grow})`, opacity: 0 },
        { opacity: 1, offset: 0.4 },
        { transform: 'none', opacity: 1 }
      ], timing).finished.catch(() => {}).then(done);
    }
