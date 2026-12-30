/* ════════════════════════════════════════════════════════════════════════════════
 * ui_workspace.js — Workspace Lifecycle, Split-Pane, Annotations & LAN Handoff
 * ════════════════════════════════════════════════════════════════════════════════ */

    function setupImmersiveMobileReaderToggle() {
      const container = document.getElementById('pdf-canvas-container');
      if (!container || container.dataset.tapToggleBound) return;
      container.dataset.tapToggleBound = 'true';

      let hasScrolled = false;

      container.addEventListener('touchstart', () => {
        hasScrolled = false;
      }, { passive: true });

      container.addEventListener('touchmove', () => {
        hasScrolled = true;
      }, { passive: true });

      container.addEventListener('click', (e) => {
        if (!isMobileReaderViewport()) return;
        if (hasScrolled) return;
        if (e.target.closest('button, a, input, .sticky-note-marker, .doc-table-wrap')) return;
        const sel = window.getSelection();
        if (sel && sel.toString().trim().length > 0) return;

        const reader = document.getElementById('workspace-reader');
        if (reader) {
          reader.classList.toggle('controls-hidden');
        }
      });
    }

    function openWorkspace(book, initialPage = null, opts = {}) {
      if (!book) return;
      if (activeWorkspaceBook) {
        // Another book (or another page of this one) is being opened over an open reader
        flushReadingProgress();
        readingPositionReady = false;
        stopNeuralTTS();
        parkWorkspaceChat();
      }
      const mySession = ++workspaceSessionToken;
      activeWorkspaceBook = book;
      pdfFindOnOpen = opts.find || null;
      
      // Reset copy chat button if active
      resetCopyButtonUI();
      
      document.getElementById('workspace-book-title').textContent = book.title || 'İsimsiz';
      document.title = `${book.title || 'İsimsiz'} — Kütüphanem`;

      // Reset banner
      resetBannerState();

      // Open overlay & establish exact layout geometry BEFORE initializing viewer (ensures accurate Fit-Width measurement)
      const readerEl = document.getElementById('workspace-reader');
      if (readerEl && !readerEl.classList.contains('open')) {
        window._preWorkspaceScrollY = window.scrollY || window.pageYOffset || 0;
      }
      if (!opts.fromPopState && window.history && typeof window.history.pushState === 'function') {
        if (window.history.state?.workspaceBook !== book.hash) {
          try {
            // A window (book details, for example) opened the book: its step in the history becomes the book's
            const remember = window.history.state?.pencere ? 'replaceState' : 'pushState';
            // The book is in the address, so a reload or the Forward button brings it back
            window.history[remember](
              { workspaceBook: book.hash },
              '',
              `${window.location.pathname}?open_book=${encodeURIComponent(book.hash)}`
            );
          } catch (_) {}
        }
      }
      placeReaderTools();
      resetReaderPanels();
      readerEl.classList.remove('controls-hidden');
      readerEl.classList.add('open');
      document.body.classList.add('modal-open');
      showBookWait(book, opts.fromRect || null);
      // The shelf underneath stops being laid out once the reader covers it completely
      setTimeout(() => {
        if (readerEl.classList.contains('open')) document.body.classList.add('workspace-settled');
      }, 520);

      setupImmersiveMobileReaderToggle();

      // Load PDF / EPUB / TXT via custom interactive reader on next animation frame so frame 1 paints immediately
      requestAnimationFrame(() => {
        if (mySession !== workspaceSessionToken) return;
        initCustomPdfViewer(book, initialPage, mySession);
      });

      // Load previous persistent chat history from server if exists
      const chatMessages = document.getElementById('workspace-chat-messages');
      renderAskIntro(chatMessages);

      const chatRestored = restoreWorkspaceChat(book.hash);

      apiFetch(`/api/workspace/chat-history/${book.hash}`)
        .then(res => (res && res.ok) ? res.json() : null)
        .then(data => {
          if (mySession !== workspaceSessionToken) return;
          const alreadyAsking = Boolean(chatMessages.querySelector('.chat-user'));
          if (!chatRestored && !alreadyAsking) applyWorkspaceChatHistory(data, chatMessages);
          else if (data?.has_active_session) markBookLoaded();
        })
        .catch(err => {
          console.debug('Chat history load error:', err);
        });
      
      // Keep keyboard focus on the reader canvas container so Space / PageDown / Arrows / Escape work immediately
      setTimeout(() => {
        if (mySession !== workspaceSessionToken) return;
        const canvasContainer = document.getElementById('pdf-canvas-container');
        if (canvasContainer && !document.activeElement?.closest?.('#pdf-search-bar')) {
          if (!canvasContainer.hasAttribute('tabindex')) {
            canvasContainer.setAttribute('tabindex', '-1');
          }
          canvasContainer.focus({ preventScroll: true });
        }
      }, 120);
    }

    // Opens the reader from a cover on the shelf, the "continue" band or the book details
    function openBookWithMorph(cardOrCover, book, initialPage = null) {
      const origin = cardOrCover instanceof HTMLElement ? cardOrCover : null;
      const targetBook = book || (window.allBooks || []).find(b => b.hash === origin?.dataset?.hash);
      if (!targetBook) return;

      const readerEl = document.getElementById('workspace-reader');
      const modalEl = document.getElementById('modal');
      const fromDetails = Boolean(modalEl?.classList.contains('open'));
      const shelfCard = document.querySelector(`.book-card[data-hash="${targetBook.hash}"]`);
      const cover = fromDetails
        ? modalEl.querySelector('.detail-cover')
        : (origin?.matches('.continue-cover') ? origin : (origin?.querySelector('.card-cover') || shelfCard?.querySelector('.card-cover')));
      const rect = cover?.getBoundingClientRect();
      const visible = rect?.width && rect.bottom > 0 && rect.top < window.innerHeight;

      if (readerEl) {
        readerEl._returnFocusEl = fromDetails
          ? (modalEl._sourceTriggerEl || shelfCard)
          : (origin?.isConnected ? (origin.closest('button, .book-card') || origin) : document.activeElement);
        readerEl._fromHero = Boolean(origin?.matches('.continue-cover'));
      }
      openWorkspace(targetBook, initialPage, { fromRect: visible ? rect : null });
      if (fromDetails && typeof dismissBookDetails === 'function') dismissBookDetails();
    }
    window.openBookWithMorph = openBookWithMorph;

    function closeWorkspace(opts = {}) {
      const readerEl = document.getElementById('workspace-reader');
      const currentBook = activeWorkspaceBook;
      const returnEl = readerEl?._returnFocusEl || null;
      const fromHero = Boolean(readerEl?._fromHero);
      const savedScrollY = typeof window._preWorkspaceScrollY === 'number' ? window._preWorkspaceScrollY : null;
      window._preWorkspaceScrollY = null;
      flushReadingProgress();
      storeReadingPosition();
      readingPositionReady = false;
      ++workspaceSessionToken;

      const closeNow = () => {
        document.body.classList.remove('workspace-settled');
        readerEl?.classList.remove('open', 'controls-hidden');
        if (!document.querySelector('.modal-overlay.open, .modal-overlay.closing, .logs-modal.open')) {
          document.body.classList.remove('modal-open');
        }
        document.title = 'Kütüphanem';

        if (activeTypewriterTimer) {
          clearInterval(activeTypewriterTimer);
          activeTypewriterTimer = null;
        }
        parkWorkspaceChat();
        cleanupCustomPdfViewer();
        noteBookClosed(currentBook);

        activeWorkspaceBook = null;
        isFullBookLoaded = false;

        if (!opts.fromPopState && window.history && typeof window.history.replaceState === 'function') {
          if (window.history.state?.pencere) {
            // A sheet was open over the page: its step is taken back first (see the popstate handler)
            bookStepToClear = true;
          } else if (window.history.state?.workspaceBook || window.location.search.includes('open_book=')) {
            try {
              window.history.replaceState(null, '', window.location.pathname);
            } catch (_) {}
          }
        }
        if (savedScrollY !== null && savedScrollY > 0) {
          window.scrollTo({ top: savedScrollY, behavior: 'instant' });
        }
      };

      closeIntoShelf(currentBook, fromHero, closeNow);

      if (readerEl) {
        readerEl._returnFocusEl = null;
        readerEl._fromHero = false;
      }
      requestAnimationFrame(() => {
        const card = currentBook ? document.querySelector(`.book-card[data-hash="${currentBook.hash}"]`) : null;
        const target = [returnEl, card].find(el => el?.isConnected && el.getClientRects().length > 0);
        target?.focus?.({ preventScroll: true });
      });
    }

    let bookStepToClear = false;
    window.addEventListener('popstate', (e) => {
      const ownStep = handleBackStep(e.state);
      if (bookStepToClear) {
        bookStepToClear = false;
        window.history.replaceState(null, '', window.location.pathname);
        return;
      }
      if (ownStep) return;
      const isOpen = Boolean(document.getElementById('workspace-reader')?.classList.contains('open'));
      const targetHash = e.state?.workspaceBook || null;
      if (targetHash) {
        if (!isOpen || activeWorkspaceBook?.hash !== targetHash) {
          void openWorkspaceAtPage(targetHash, null, { fromPopState: true });
        }
      } else if (isOpen) {
        closeWorkspace({ fromPopState: true });
      }
    });

    function selectModalNoteColor(colorHex, colorClass) {
      pdfActiveNoteColorClass = colorClass;
      pdfActiveNoteColorHex = colorHex;
      
      const colors = ['yellow', 'green', 'blue', 'pink'];
      colors.forEach(c => {
        const btn = document.getElementById(`modal-color-${c}`);
        if (btn) {
          if (c === colorClass) {
            btn.classList.add('active');
          } else {
            btn.classList.remove('active');
          }
        }
      });
    }
    window.selectModalNoteColor = selectModalNoteColor;

    function generateHighlightId() {
      if (typeof crypto !== 'undefined') {
        if (typeof crypto.randomUUID === 'function') {
          return `hl_${crypto.randomUUID()}`;
        }
        if (crypto.getRandomValues) {
          const arr = new Uint32Array(1);
          crypto.getRandomValues(arr);
          return `hl_${Date.now()}_${arr[0].toString(36)}`;
        }
      }
      return `hl_${Date.now()}_${Date.now().toString(36)}`;
    }

    // Seçimi sayfa sayfa çizer; not, seçimin başladığı sayfadaki çizgiye bağlanır
    function drawSelectionParts(colorHex, colorClass, firstId = generateHighlightId()) {
      pdfSelectionParts.forEach(({ page, text, coords }, i) => {
        (pdfHighlights[page] ||= []).push({ id: i === 0 ? firstId : generateHighlightId(), text, colorClass, colorHex, coords });
        drawPageHighlightsAndNotes(page);
      });
    }

    // Apply Highlighter action
    function applyHighlight(colorHex, colorClass) {
      if (!activeWorkspaceBook || !pdfSelectedText || pdfSelectionParts.length === 0) return;

      const drawn = getTouchedHighlight();
      if (drawn) {
        const { page } = pdfTouchedHighlight;
        Object.assign(drawn, { colorHex, colorClass });
        saveAnnotations();
        drawPageHighlightsAndNotes(page);
        renderNotesSidebar();
        hideFloatingBar();
        return;
      }

      drawSelectionParts(colorHex, colorClass);
      saveAnnotations();
      renderNotesSidebar();
      clearSelection();
    }

    // Sticky Note Modals Functions
    function _presentPdfNoteModal(triggerEl) {
      const noteModal = document.getElementById('pdf-note-modal');
      if (!noteModal) return;
      // Seçim çubuğu pencereyle birlikte kapanır; odak sayfaya döner ki tuşlar çalışmaya devam etsin
      if (document.activeElement?.closest('#pdf-floating-bar')) {
        triggerEl = document.getElementById('pdf-canvas-container');
        triggerEl.focus({ preventScroll: true });
      }
      noteModal._sourceTriggerEl = triggerEl || document.activeElement || null;
      noteModal.classList.remove('closing', 'm-exit');
      document.body.classList.add('modal-open');
      if (window.Motion && typeof window.Motion.enter === 'function') {
        void window.Motion.enter(noteModal, { className: '', addClass: 'open', cleanExitClass: 'closing' });
      } else {
        noteModal.classList.add('open');
      }
      if (typeof activateModalFocus === 'function') activateModalFocus(noteModal);
      hideFloatingBar();
      rememberFields(noteModal);
    }

    function openNoteModalForSelection() {
      if (!pdfSelectedText) return;
      const drawn = getTouchedHighlight();
      if (drawn) {
        editExistingNote(drawn.id, drawn.text, pdfNotes[drawn.id] || '', pdfTouchedHighlight.page);
        return;
      }
      const triggerEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;

      pdfActiveHighlightIdForNote = generateHighlightId();

      // Default to yellow for new selections
      selectModalNoteColor('#f3dc92', 'yellow');

      // Populate previews
      document.getElementById('pdf-selected-text-preview').textContent = pdfSelectedText;
      document.getElementById('pdf-note-textarea').value = "";

      _presentPdfNoteModal(triggerEl);
    }

    async function closePdfNoteModalDirect() {
      if (await mayDropTyped(document.getElementById('pdf-note-modal'))) dismissPdfNoteModal();
    }

    function dismissPdfNoteModal() {
      // Pencere solarken yeni bir yere basılabilir; eski seçim o yüzden hemen bırakılır
      pdfActiveHighlightIdForNote = null;
      clearSelection();
      if (typeof window.closeModalWithAnimation === 'function') {
        window.closeModalWithAnimation('pdf-note-modal');
      } else {
        document.getElementById('pdf-note-modal')?.classList.remove('open');
        document.body.classList.remove('modal-open');
      }
    }

    function closePdfNoteModal(e) {
      if (e.target.id === 'pdf-note-modal') {
        closePdfNoteModalDirect();
      }
    }

    function savePdfNote() {
      const textarea = document.getElementById('pdf-note-textarea');
      const noteText = textarea ? textarea.value.trim() : "";

      if (!pdfHighlights[pdfPageNum]) pdfHighlights[pdfPageNum] = [];

      let existingHighlight = pdfHighlights[pdfPageNum].find(h => h.id === pdfActiveHighlightIdForNote);

      if (!noteText && !existingHighlight) {
        dismissPdfNoteModal();
        return;
      }

      if (existingHighlight) {
        // Update color and text if edited
        existingHighlight.colorClass = pdfActiveNoteColorClass;
        existingHighlight.colorHex = pdfActiveNoteColorHex;
      } else {
        // Create new highlight automatically if applying note from selection
        drawSelectionParts(pdfActiveNoteColorHex, pdfActiveNoteColorClass, pdfActiveHighlightIdForNote);
      }

      // Store note text mapped to highlight (or remove if emptied)
      if (noteText) {
        pdfNotes[pdfActiveHighlightIdForNote] = noteText;
      } else if (existingHighlight) {
        delete pdfNotes[pdfActiveHighlightIdForNote];
      }

      // Persist and Sync
      saveAnnotations();
      drawPageHighlightsAndNotes(pdfPageNum);
      renderNotesSidebar();
      dismissPdfNoteModal();
    }

    // Persist to local storage and sync to backend DB
    function saveAnnotations() {
      if (!activeWorkspaceBook) return;
      try {
        localStorage.setItem(`lib-highlights-${activeWorkspaceBook.hash}`, JSON.stringify(pdfHighlights));
        localStorage.setItem(`lib-notes-${activeWorkspaceBook.hash}`, JSON.stringify(pdfNotes));
      } catch (e) {
        console.error("Local storage kaydetme hatası:", e);
      }

      // Sync to SQLite backend API
      const batchList = [];
      Object.keys(pdfHighlights).forEach(pStr => {
        const pNum = Number(pStr);
        (pdfHighlights[pNum] || []).forEach(hl => {
          batchList.push({
            id: hl.id,
            sayfa_no: pNum,
            secilen_metin: hl.text || '',
            not_metni: pdfNotes[hl.id] || '',
            renk_hex: hl.colorHex || '#f3dc92',
            renk_sinif: hl.colorClass || 'yellow',
            koordinatlar: JSON.stringify(hl.coords || [])
          });
        });
      });

      apiFetch(`/api/books/${activeWorkspaceBook.hash}/annotations/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ annotations: batchList })
      }).catch(err => console.warn("Not senkronizasyonu hatası:", err));
    }

    // EPUB ve TXT'de satırlar yazı boyuna, sayfa genişliğine ve cihaza göre kayar. Çizginin yeri bu yüzden
    // saklanan koordinattan değil, çizilen cümle sayfada aranarak bulunur; koordinat yalnızca aynı cümle
    // birden çok yerde geçiyorsa hangisi olduğunu seçer.
    function findQuoteInPage(sheet, quote, nearTop) {
      const wanted = (quote || '').replace(/[\s\u00AD]+/g, '');
      if (!wanted) return null;
      const places = [];
      let text = '';
      const walker = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        for (let i = 0; i < node.data.length; i++) {
          if (/[\s\u00AD]/.test(node.data[i])) continue;
          text += node.data[i];
          places.push([node, i]);
        }
      }
      let best = -1;
      for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + 1)) {
        if (best < 0 || Math.abs(at / text.length - nearTop) < Math.abs(best / text.length - nearTop)) best = at;
      }
      if (best < 0) return null;
      const range = document.createRange();
      const last = places[best + wanted.length - 1];
      range.setStart(...places[best]);
      range.setEnd(last[0], last[1] + 1);
      return range;
    }

    // Sayfa yeniden dizilince (yazı boyu, iki sayfa, pencere, telefon) çizgiler ve arama işaretleri de yerine oturur
    const docPageSizes = new WeakMap();
    const docPageObserver = new ResizeObserver(entries => {
      entries.forEach(({ target }) => {
        const size = `${target.offsetWidth}x${target.offsetHeight}`;
        if (!target.isConnected || !target.offsetWidth || docPageSizes.get(target) === size) return;
        docPageSizes.set(target, size);
        const pageNum = Number(target.id.replace('pdf-page-wrapper-', ''));
        drawPageHighlightsAndNotes(pageNum);
        drawPageSearchHighlights(pageNum);
      });
    });

    function watchDocPage(wrapper) {
      if (!wrapper.querySelector('.doc-reader-sheet')) return false;
      docPageSizes.set(wrapper, `${wrapper.offsetWidth}x${wrapper.offsetHeight}`);
      docPageObserver.observe(wrapper);
      return true;
    }

    function placeHighlightsOnText(pageNum) {
      const wrapper = document.getElementById(`pdf-page-wrapper-${pageNum}`);
      if (!wrapper || !watchDocPage(wrapper)) return;
      const sheet = wrapper.querySelector('.doc-reader-sheet');
      pdfHighlights[pageNum].forEach(hl => {
        const range = findQuoteInPage(sheet, hl.text, hl.coords[0]?.top || 0);
        const coords = range ? getSelectionCoordsRelativeToPage(range, wrapper) : [];
        if (coords.length > 0) hl.coords = coords;
      });
    }

    // Render Highlights & Notes overlays absolute coords relative to wrapper width/height
    function drawPageHighlightsAndNotes(pageNum) {
      const highlightLayer = document.getElementById(`pdf-highlight-layer-${pageNum}`);
      if (!highlightLayer) return;
      highlightLayer.innerHTML = "";

      const pageHls = pdfHighlights[pageNum] || [];
      if (pageHls.length > 0) placeHighlightsOnText(pageNum);
      pageHls.forEach(function(hl) {
        // Draw highlight overlay divs
        hl.coords.forEach(function(coord) {
          const div = document.createElement('div');
          div.className = `rendered-highlight ${hl.colorClass}`;
          div.style.left = (coord.left * 100) + "%";
          div.style.top = (coord.top * 100) + "%";
          div.style.width = (coord.width * 100) + "%";
          div.style.height = (coord.height * 100) + "%";
          div.dataset.hlId = hl.id;
          highlightLayer.appendChild(div);
        });

        // Draw Margin Sticky Note marker if note exists
        if (pdfNotes[hl.id]) {
          const firstCoord = hl.coords[0];
          const pin = document.createElement('div');
          pin.className = 'sticky-note-marker';
          pin.style.top = (firstCoord.top * 100) + "%";
          pin.title = pdfNotes[hl.id];
          pin.onclick = function() {
            // Edit existing note
            editExistingNote(hl.id, hl.text, pdfNotes[hl.id], pageNum);
          };
          highlightLayer.appendChild(pin);
        }
      });
    }

    // Edit note modal trigger
    function editExistingNote(hlId, quote, currentNote, pageNum) {
      const triggerEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      pdfActiveHighlightIdForNote = hlId;
      pdfPageNum = pageNum; // sync page context

      let hl = null;
      if (pdfHighlights[pageNum]) {
        hl = pdfHighlights[pageNum].find(h => h.id === hlId);
      }
      const activeColorHex = hl ? hl.colorHex : '#f3dc92';
      const activeColorClass = hl ? hl.colorClass : 'yellow';
      selectModalNoteColor(activeColorHex, activeColorClass);

      document.getElementById('pdf-selected-text-preview').textContent = quote;
      document.getElementById('pdf-note-textarea').value = currentNote;
      _presentPdfNoteModal(triggerEl);
    }

    // Annotation Sidebar populating & interactive jump-to-page trigger
    function renderNotesSidebar() {
      const list = document.getElementById('pdf-notes-list');
      list.innerHTML = "";

      let totalCount = 0;
      
      // Sort pages numerically
      const pages = Object.keys(pdfHighlights).map(Number).sort((a,b) => a-b);
      
      pages.forEach(function(pNum) {
        const pageHls = pdfHighlights[pNum] || [];
        pageHls.forEach(function(hl) {
          totalCount++;
          const hasNote = !!pdfNotes[hl.id];
          
          const div = document.createElement('div');
          div.className = 'pdf-note-item';
          div.onclick = function() {
            jumpToHighlight(pNum, hl.id);
          };

          div.innerHTML = `
            <span class="note-page">Sayfa ${pNum}</span>
            <blockquote class="note-quote ${hl.colorClass}">${esc(hl.text)}</blockquote>
            ${hasNote ? `<p class="note-text">${esc(pdfNotes[hl.id])}</p>` : ''}
            <div class="note-actions">
              <button type="button" class="btn-edit-note">${hasNote ? 'Notu düzenle' : 'Not ekle'}</button>
              <button type="button" class="btn-delete-note">Sil</button>
            </div>
          `;
          const editBtn = div.querySelector('.btn-edit-note');
          if (editBtn) {
            editBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              editExistingNote(hl.id, hl.text, pdfNotes[hl.id] || '', pNum);
            });
          }
          const delBtn = div.querySelector('.btn-delete-note');
          if (delBtn) {
            delBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              deleteHighlight(pNum, hl.id);
            });
          }
          list.appendChild(div);
        });
      });

      if (totalCount === 0) {
        list.innerHTML = `<p class="pdf-notes-empty">Okurken bir cümleyi seçince altını çizebilir ya da not ekleyebilirsin. Hepsi burada toplanır.</p>`;
      }
    }

    // Jump immediately to specific page and scroll to highlight element
    async function jumpToHighlight(pageNum, hlId) {
      const prevPage = pdfPageNum;
      scrollToPage(pageNum, { instant: Math.abs(pageNum - prevPage) > 2 });
      if (pdfDoc) {
        await renderPdfPageVirtual(pageNum);
      }
      drawPageHighlightsAndNotes(pageNum);

      if (isMobileReaderViewport()) {
        setReaderSide(null);
      }

      requestAnimationFrame(() => {
        const highlightEl = document.querySelector(`[data-hl-id="${hlId}"]`);
        if (highlightEl) {
          highlightEl.style.opacity = "0.95";
          setTimeout(() => { highlightEl.style.opacity = ""; }, 1500);
        }
      });
    }

    // Delete Highlight and associated Note
    function deleteHighlight(pageNum, hlId) {
      if (!pdfHighlights[pageNum]) return;
      const bookHash = activeWorkspaceBook?.hash;
      const removed = pdfHighlights[pageNum].find(h => h.id === hlId);
      const removedNote = pdfNotes[hlId];
      // Filter out
      pdfHighlights[pageNum] = pdfHighlights[pageNum].filter(h => h.id !== hlId);
      if (pdfHighlights[pageNum].length === 0) {
        delete pdfHighlights[pageNum];
      }
      
      // Delete associated note
      if (pdfNotes[hlId]) {
        delete pdfNotes[hlId];
      }

      if (activeWorkspaceBook) {
        apiFetch(`/api/books/${activeWorkspaceBook.hash}/annotations/${hlId}`, {
          method: 'DELETE'
        }).catch(err => console.warn("Not silinirken API hatası:", err));
      }

      try {
        localStorage.setItem(`lib-highlights-${activeWorkspaceBook.hash}`, JSON.stringify(pdfHighlights));
        localStorage.setItem(`lib-notes-${activeWorkspaceBook.hash}`, JSON.stringify(pdfNotes));
      } catch (e) {
        console.error("Local storage silme güncellemesi hatası:", e);
      }

      drawPageHighlightsAndNotes(pageNum);
      renderNotesSidebar();
      if (!removed) return;
      showToast(removedNote ? 'Not silindi.' : 'Çizgi silindi.', 'info', 7000, {
        label: 'Geri al',
        run: () => {
          if (activeWorkspaceBook?.hash !== bookHash) return;
          (pdfHighlights[pageNum] ||= []).push(removed);
          if (removedNote) pdfNotes[hlId] = removedNote;
          saveAnnotations();
          drawPageHighlightsAndNotes(pageNum);
          renderNotesSidebar();
        }
      });
    }

    document.addEventListener('keydown', (e) => {
      const workspaceReader = document.getElementById('workspace-reader');
      const isReaderActive = workspaceReader && (workspaceReader.classList.contains('active') || workspaceReader.classList.contains('open'));

      if (!isReaderActive || window.isWindowOverReader?.()) return;

      if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault();
        togglePdfSearch(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && ['+', '=', '-', '0'].includes(e.key)) {
        e.preventDefault();
        if (e.key === '-') pdfZoomOut();
        else if (e.key === '0') pdfZoomReset();
        else pdfZoomIn();
        return;
      }

      // Guard against typing inside input, textarea or contenteditable
      const activeEl = document.activeElement;
      if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.isContentEditable)) {
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        openShortcutsModal();
        return;
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'b' || e.key === 'B')) {
        if (typeof toggleCurrentPageBookmark === 'function') {
          e.preventDefault();
          void toggleCurrentPageBookmark();
          return;
        }
      }

      // Spacebar smooth reading / page advance (Kindle style) — skip if a button is focused
      if ((e.key === ' ' || e.code === 'Space') && (!activeEl || activeEl.tagName !== 'BUTTON')) {
        const container = document.getElementById('pdf-canvas-container');
        if (container) {
          e.preventDefault();
          releasePdfNavTarget();
          const scrollDistance = container.clientHeight * 0.78;
          if (e.shiftKey) {
            container.scrollBy({ top: -scrollDistance, behavior: 'smooth' });
          } else {
            container.scrollBy({ top: scrollDistance, behavior: 'smooth' });
          }
        }
        return;
      }

      // Page Navigation with Arrow keys
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        pdfNextPage();
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        pdfPrevPage();
      }
    });

    function exportCurrentWorkspaceBook(format) {
      if (!activeWorkspaceBook?.hash) {
        if (typeof showToast === 'function') showToast('Dışa aktarılacak aktif kitap bulunamadı.', 'error');
        return;
      }
      closeReaderPops();
      window.open(`/api/books/${activeWorkspaceBook.hash}/export/${format}`, '_blank');
    }
    window.exportCurrentWorkspaceBook = exportCurrentWorkspaceBook;

    function updateConnectionStatus() {
      const note = document.getElementById('ask-offline');
      if (note) note.hidden = navigator.onLine;
    }
    window.addEventListener('online', updateConnectionStatus);
    window.addEventListener('offline', updateConnectionStatus);
    document.addEventListener('DOMContentLoaded', updateConnectionStatus);

    async function openHandoffModal() {
      if (!activeWorkspaceBook) return;
      const modal = document.getElementById('handoff-modal');
      const qrContainer = document.getElementById('handoff-qr-container');
      const urlText = document.getElementById('handoff-url-text');
      if (!modal || !qrContainer) return;

      openWindow('handoff-modal');
      qrContainer.innerHTML = '';
      if (urlText) urlText.textContent = '';

      try {
        const res = await apiFetch('/api/auth/handoff-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            file_hash: activeWorkspaceBook.hash,
            page_number: pdfPageNum || 1,
          }),
        });

        if (!res.ok) {
          qrContainer.innerHTML = '<p class="field-error">Kod hazırlanamadı. Pencereyi kapatıp yeniden dene.</p>';
          return;
        }

        const data = await res.json();
        qrContainer.innerHTML = data.qr_svg;
        if (urlText) urlText.innerHTML = `Kamera açmıyorsa bu adresi yaz: <a href="${esc(data.url)}" target="_blank" rel="noopener">${esc(data.url)}</a>`;
      } catch (err) {
        console.error('Kod hazırlanamadı:', err);
        qrContainer.innerHTML = '<p class="field-error">Kod hazırlanamadı: sunucuya ulaşılamıyor.</p>';
      }
    }
    window.openHandoffModal = openHandoffModal;

    function closeHandoffModal() {
      if (handoffCountdownTimer) {
        clearInterval(handoffCountdownTimer);
        handoffCountdownTimer = null;
      }
      if (typeof window.closeModalWithAnimation === 'function') {
        window.closeModalWithAnimation('handoff-modal');
      } else {
        const modal = document.getElementById('handoff-modal');
        if (modal) {
          modal.style.display = 'none';
          modal.classList.remove('open');
        }
        document.body.classList.remove('modal-open');
      }
    }
    window.closeHandoffModal = closeHandoffModal;

    // The library list is loaded in parts, so a book may exist without being in allBooks yet.
    // Opening it without its file name would treat an EPUB as a PDF and fail.
    async function findBookByHash(hash) {
      const inList = items => (Array.isArray(items) ? items.find(b => (b.hash || b.dosya_hash) === hash) : null);
      const loaded = inList(window.allBooks);
      if (loaded) return loaded;
      try {
        const res = await apiFetch(`/api/books/${encodeURIComponent(hash)}`);
        if (res?.ok) return mapBookRow(await res.json());
        if (res && res.status < 500) return null;
      } catch (_) {}
      return inList(await window.OfflineVault?.loadCatalogSnapshot?.()) || null;
    }

    // Direct page teleportation helper; without a page number the book opens where it was left
    async function openWorkspaceAtPage(bookOrHash, pageNum = null, opts = {}) {
      let book = bookOrHash;
      if (typeof bookOrHash === 'string') {
        const sessionBefore = workspaceSessionToken;
        book = await findBookByHash(bookOrHash);
        if (sessionBefore !== workspaceSessionToken) return; // something else was opened meanwhile
        if (!book) {
          if (window.history.state?.workspaceBook === bookOrHash) {
            window.history.replaceState(null, '', window.location.pathname);
          }
          if (typeof showToast === 'function') showToast('Kitap kütüphanede bulunamadı.', 'warning');
          return;
        }
      }
      openWorkspace(book, pageNum, opts);
    }
    window.openWorkspaceAtPage = openWorkspaceAtPage;

    window.openWorkspace = openWorkspace;
    window.closeWorkspace = closeWorkspace;
    window.applyHighlight = applyHighlight;
    window.openNoteModalForSelection = openNoteModalForSelection;
    window.closePdfNoteModal = closePdfNoteModal;
    window.closePdfNoteModalDirect = closePdfNoteModalDirect;
    window.savePdfNote = savePdfNote;
    window.deleteHighlight = deleteHighlight;
    window.jumpToHighlight = jumpToHighlight;
    window.editExistingNote = editExistingNote;
