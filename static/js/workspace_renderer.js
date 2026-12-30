/* ════════════════════════════════════════════════════════════════════════════════
 * workspace_renderer.js — Virtualized PDF/EPUB/TXT Renderer, Zoom, Spread & ChromaGuard
 * ════════════════════════════════════════════════════════════════════════════════ */

    function jumpToPdfPage(pageNum) {
      const p = Number.parseInt(pageNum, 10);
      if (!p || Number.isNaN(p)) return;
      if (!pdfDoc && !isDocReaderMode) {
        pdfPageNum = p;
        return;
      }
      if (p < 1 || p > pdfPageCount) {
        if (typeof showToast === 'function') showToast(`Bu kitapta ${pageNum}. sayfa yok.`, 'warning');
        return;
      }
      const wrapper = document.getElementById(`pdf-page-wrapper-${p}`);
      scrollToPage(p);
      if (wrapper) {
        wrapper.classList.add('page-pulse');
        setTimeout(() => wrapper.classList.remove('page-pulse'), 1600);
      }
    }
    window.jumpToPdfPage = jumpToPdfPage;


    function updateSpreadUI() {
      const btn = document.getElementById('pdf-spread-btn');
      if (btn) {
        setChoice(btn, !!pdfIsSpreadMode);
      }
    }

    function togglePdfSpreadMode() {
      pdfIsSpreadMode = !pdfIsSpreadMode;
      try {
        localStorage.setItem('pdf_spread_mode', String(pdfIsSpreadMode));
      } catch (_) {}
      updateSpreadUI();
      applySpreadLayout();
      if (pdfDoc && pdfIsFitWidth) {
        resizeAllPagesForZoom();
      } else {
        checkVisiblePagesAndRender();
      }
    }
    window.togglePdfSpreadMode = togglePdfSpreadMode;
    window.updateSpreadUI = updateSpreadUI;

    function renderSpreadRows(container, wrappers) {
      let i = 0;
      while (i < wrappers.length) {
        const row = document.createElement('div');
        row.className = 'pdf-spread-row';

        if (i === 0) {
          wrappers[0].classList.remove('spread-left', 'spread-right');
          row.appendChild(wrappers[0]);
          i++;
        } else {
          const leftPage = wrappers[i];
          leftPage.classList.add('spread-left');
          leftPage.classList.remove('spread-right');
          row.appendChild(leftPage);
          i++;

          if (i < wrappers.length) {
            const rightPage = wrappers[i];
            rightPage.classList.add('spread-right');
            rightPage.classList.remove('spread-left');
            row.appendChild(rightPage);
            i++;
          }
        }
        container.appendChild(row);
      }
    }

    function renderSinglePageRows(container, wrappers) {
      wrappers.forEach(w => {
        w.classList.remove('spread-left', 'spread-right');
        container.appendChild(w);
      });
    }

    function applySpreadLayout() {
      const container = document.getElementById('pdf-canvas-container');
      if (!container || (!pdfDoc && !isDocReaderMode) || pdfPageCount === 0) return;

      const isWide = !isMobileReaderViewport();
      const useSpread = pdfIsSpreadMode && isWide;

      const wrappers = [];
      for (let p = 1; p <= pdfPageCount; p++) {
        const w = document.getElementById(`pdf-page-wrapper-${p}`);
        if (w) wrappers.push(w);
      }
      if (wrappers.length === 0) return;

      container.innerHTML = '';

      if (!useSpread) {
        renderSinglePageRows(container, wrappers);
      } else {
        renderSpreadRows(container, wrappers);
      }

      if (pdfPageNum > 0) {
        scrollToPage(pdfPageNum, { instant: true });
      }
    }
    window.applySpreadLayout = applySpreadLayout;

    function computeFitWidthScale(baseWidth, container) {
      const isMobile = isMobileReaderViewport();
      const padding = isMobile ? 12 : 48;
      const useSpread = pdfIsSpreadMode && !isMobile && pdfPageCount > 1;
      const totalAvail = Math.max(240, container.clientWidth - padding);
      const perPageAvail = useSpread ? Math.max(200, (totalAvail - 20) / 2) : totalAvail;
      return Math.max(0.3, Math.min(4.0, perPageAvail / baseWidth));
    }

    // ─── Sayfa boyu: son seçim hatırlanır ───
    // Seçim yapılmamışsa kitap, yazısı rahat okunan boyda açılır. Telefonda sayfa hep ekranın enindedir.
    const COMFORT_SCALE = 1.5;
    const ZOOM_KEY = 'kutuphane_sayfa_boyu';

    function saveZoomChoice() {
      try {
        if (isDocReaderMode) {
          docTypographyPrefs.size = pdfScale;
          localStorage.setItem('doc_reader_typography', JSON.stringify(docTypographyPrefs));
        } else if (!isMobileReaderViewport()) {
          const mode = pdfIsComfort ? 'rahat' : (pdfIsFitWidth ? 'en' : (pdfIsFitHeight ? 'boy' : 'elle'));
          localStorage.setItem(ZOOM_KEY, JSON.stringify({ mode, scale: pdfScale }));
        }
      } catch (_) { /* depolama kapalı */ }
    }

    function applyZoomChoice() {
      const phone = isMobileReaderViewport();
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem(ZOOM_KEY) || 'null'); } catch (_) { /* bozuk kayıt */ }
      const mode = phone ? 'en' : (saved?.mode || 'rahat');
      pdfIsFitWidth = mode === 'en';
      pdfIsFitHeight = mode === 'boy';
      pdfIsComfort = !['en', 'boy', 'elle'].includes(mode);
      pdfScale = mode === 'elle' && saved.scale > 0 ? saved.scale : (phone ? 1.0 : COMFORT_SCALE);
    }

    // Sayfanın o andaki seçime göre olması gereken ölçeği
    function scaleForChoice(viewport, container) {
      const fitWidth = computeFitWidthScale(viewport.width, container);
      if (pdfIsFitWidth) return fitWidth;
      if (pdfIsFitHeight) return Math.max(0.3, Math.min(4.0, Math.max(300, container.clientHeight - 64) / viewport.height));
      return pdfIsComfort ? Math.min(COMFORT_SCALE, fitWidth) : pdfScale;
    }

    function chooseComfort() {
      pdfIsFitWidth = false;
      pdfIsFitHeight = false;
      pdfIsComfort = !isDocReaderMode;
      if (isDocReaderMode) pdfScale = 1.0;
    }

    // Initialize custom PDF.js reader for the loaded book
    function setupPdfPages(firstPage, container) {
      let viewport = firstPage.getViewport({ scale: 1.0 });
      if (isMobileReaderViewport()) {
        pdfIsFitWidth = true;
        pdfIsComfort = false;
      }
      // Başka bir kitapta elle seçilen boy bu sayfayı pencereden taşırmasın
      pdfScale = Math.min(scaleForChoice(viewport, container), pdfIsFitHeight ? 4.0 : computeFitWidthScale(viewport.width, container));
      updateZoomLabel();

      viewport = firstPage.getViewport({ scale: pdfScale });
      const cssW = Math.max(1, Math.round(viewport.width));
      const cssH = Math.max(1, Math.round(viewport.height));

      const frag = document.createDocumentFragment();
      for (let p = 1; p <= pdfPageCount; p++) {
        const pageWrapper = document.createElement('div');
        pageWrapper.className = 'pdf-page-wrapper';
        pageWrapper.id = `pdf-page-wrapper-${p}`;
        pageWrapper.dataset.pageNumber = p;
        pageWrapper.dataset.pageNum = p;
        pageWrapper.style.width = `${cssW}px`;
        pageWrapper.style.height = `${cssH}px`;
        pageWrapper.style.minHeight = `${cssH}px`;
        pageWrapper.style.flexShrink = '0';
        pageWrapper.style.position = 'relative';

        const textLayer = document.createElement('div');
        textLayer.className = 'textLayer';
        textLayer.id = `textLayer-${p}`;
        textLayer.style.width = `${cssW}px`;
        textLayer.style.height = `${cssH}px`;
        textLayer.style.setProperty('--total-scale-factor', String(viewport.scale * viewport.userUnit));
        pageWrapper.appendChild(textLayer);

        const ttsLayer = document.createElement('div');
        ttsLayer.className = 'pdf-tts-layer';
        ttsLayer.id = `pdf-tts-layer-${p}`;
        ttsLayer.style.width = `${cssW}px`;
        ttsLayer.style.height = `${cssH}px`;
        pageWrapper.appendChild(ttsLayer);

        const highlightLayer = document.createElement('div');
        highlightLayer.className = 'pdf-highlight-layer';
        highlightLayer.id = `pdf-highlight-layer-${p}`;
        highlightLayer.style.width = `${cssW}px`;
        highlightLayer.style.height = `${cssH}px`;
        pageWrapper.appendChild(highlightLayer);

        frag.appendChild(pageWrapper);
      }
      container.appendChild(frag);
      syncPageBookmarkRibbons();

      if (pdfIsSpreadMode && !isMobileReaderViewport()) {
        applySpreadLayout();
      }

      if (pdfPageNum > pdfPageCount) {
        pdfPageNum = pdfPageCount;
        syncPageIndicatorUI();
      }

      void renderPdfPageVirtual(pdfPageNum);

      const mySession = workspaceSessionToken;
      requestAnimationFrame(() => {
        if (mySession !== workspaceSessionToken) return;
        restoreReadingPosition();
        checkVisiblePagesAndRender();
      });
    }

    async function setupLoadedPdf(pdf, book, container, mySession) {
      if (mySession !== undefined && mySession !== workspaceSessionToken) {
        void pdf.loadingTask.destroy();
        return;
      }
      pdfDoc = pdf;
      pdfPageCount = pdf.numPages;
      if (pdfPageNum > pdfPageCount) {
        pdfPageNum = Math.max(1, pdfPageCount);
      }

      syncPageIndicatorUI();
      syncBookTotalPagesIfNeeded(book, pdfPageCount);

      loadPdfOutline(pdf).catch(err => console.debug("loadPdfOutline error:", err));

      if (container) {
        container.innerHTML = "";
        try {
          const firstPage = await pdf.getPage(1);
          if (mySession !== undefined && mySession !== workspaceSessionToken) return;
          setupPdfPages(firstPage, container);
        } catch (err) {
          console.error("PDF getPage(1) hatası:", err);
        }
      }

      if (activeNavDrawerTab === 'thumbs') {
        buildThumbnailsGrid();
      }
      renderNotesSidebar();
    }

    // --- [D2: PDF Pre-Fetching & Streaming Config] ---

    // source: { url } for a book on the server, { data } for bytes already here
    function openPdf(source) {
      return window.pdfjsLib.getDocument({
        cMapUrl: `${PDFJS_BASE}cmaps/`,
        standardFontDataUrl: `${PDFJS_BASE}standard_fonts/`,
        // The page's security policy keeps WebAssembly off; scanned pictures use the plain decoders
        wasmUrl: `${PDFJS_BASE}wasm/`,
        useWasm: false,
        disableAutoFetch: true,
        rangeChunkSize: 65536,
        ...source
      });
    }

    function prefetchPdfDocument(hash) {
      if (!hash || !window.pdfjsLib || pdfPrefetchCache.has(hash)) return;
      if (performance.now() < (window._gridScrollUntil || 0)) return;
      if (window.OfflineVault && typeof window.OfflineVault.isBookVaulted === 'function' && window.OfflineVault.isBookVaulted(hash)) {
        return;
      }
      const bookObj = (window.allBooks || []).find(b => b.hash === hash);
      const fname = String(bookObj?.file || bookObj?.dosya_adi || '').toLowerCase();
      if (fname && !fname.endsWith('.pdf')) return;

      // Bound prefetch cache to max 2 idle documents to keep memory and worker churn lean
      if (pdfPrefetchCache.size >= 2) {
        const oldestKey = pdfPrefetchCache.keys().next().value;
        const oldest = pdfPrefetchCache.get(oldestKey);
        if (oldest?.cleanupTimer) clearTimeout(oldest.cleanupTimer);
        try { oldest?.task?.destroy(); } catch (_) {}
        pdfPrefetchCache.delete(oldestKey);
      }

      const pdfUrl = `/api/download/${hash}`;
      try {
        const loadingTask = openPdf({ url: pdfUrl });
        loadingTask.promise.catch(() => {
          pdfPrefetchCache.delete(hash);
        });
        pdfPrefetchCache.set(hash, {
          task: loadingTask,
          promise: loadingTask.promise
        });
      } catch (e) {
        console.debug('Prefetch silent skip:', e);
      }
    }
    window.prefetchPdfDocument = prefetchPdfDocument;

    function cancelPdfPrefetch(hash) {
      if (!hash || !pdfPrefetchCache.has(hash)) return;
      const item = pdfPrefetchCache.get(hash);
      if (item?.cleanupTimer) clearTimeout(item.cleanupTimer);
      if (item) {
        item.cleanupTimer = setTimeout(() => {
          try { item.task.destroy(); } catch (_) {}
          pdfPrefetchCache.delete(hash);
        }, 250);
      }
    }
    window.cancelPdfPrefetch = cancelPdfPrefetch;

    function renderDocBlockHtml(blk) {
      const tag = String(blk?.type || blk?.tag || 'p').toLowerCase();
      if ((tag === 'image' || tag === 'img') && blk?.src && activeWorkspaceBook?.hash) {
        const assetUrl = `/api/books/${encodeURIComponent(activeWorkspaceBook.hash)}/epub-asset?path=${encodeURIComponent(blk.src)}`;
        const altStr = esc(blk?.alt || '');
        const captionHtml = altStr ? `<figcaption class="doc-figcaption">${altStr}</figcaption>` : '';
        return `<figure class="doc-figure"><img class="doc-embedded-img" src="${assetUrl}" alt="${altStr}" loading="lazy">${captionHtml}</figure>`;
      }

      if (tag === 'hr') return '<hr class="doc-break">';
      if (tag === 'table' && Array.isArray(blk.rows)) {
        const rowsHtml = blk.rows.map(row => `<tr>${row.map(cell => {
          const cellTag = cell.head ? 'th' : 'td';
          const span = (name) => (Number(cell[name]) > 1 ? ` ${name}="${Number(cell[name])}"` : '');
          return `<${cellTag}${span('colspan')}${span('rowspan')}>${renderDocInlineHtml(cell)}</${cellTag}>`;
        }).join('')}</tr>`).join('');
        return `<div class="doc-table-wrap"><table class="doc-table">${rowsHtml}</table></div>`;
      }

      const inner = renderDocInlineHtml(blk);
      if (!inner) return '';
      const centered = blk.align === 'center' ? ' doc-centered' : '';

      if (tag === 'h1') return `<h1 class="doc-heading-1${centered}">${inner}</h1>`;
      if (tag === 'h2') return `<h2 class="doc-heading-1${centered}">${inner}</h2>`;
      if (tag === 'h3' || tag === 'h4') return `<h3 class="doc-heading-2${centered}">${inner}</h3>`;
      if (tag === 'blockquote') return `<blockquote class="doc-quote${centered}">${inner}</blockquote>`;
      if (tag === 'pre') return `<pre class="doc-pre">${esc(blk.text || '')}</pre>`;
      if (tag === 'li') {
        const level = Math.min(6, Math.max(1, Number(blk.level) || 1));
        // The bullet is drawn by CSS, so it is not part of the searchable or copied text
        return `<p class="doc-list-item" style="--doc-list-level:${level}" data-marker="${esc(blk.marker ?? '•')}">${inner}</p>`;
      }
      if (tag === 'dt') return `<p class="doc-term">${inner}</p>`;
      if (tag === 'dd') return `<p class="doc-definition">${inner}</p>`;
      if (tag === 'caption') return `<p class="doc-figcaption">${inner}</p>`;
      return `<p class="doc-para${centered}">${inner}</p>`;
    }

    const DOC_MARK_TAGS = { b: 'strong', i: 'em', u: 'u', s: 's', sup: 'sup', sub: 'sub', code: 'code' };

    // Text of a block or table cell with its formatting. Every piece is escaped here; the server
    // sends only plain text, known mark names, http(s) addresses and page numbers.
    function renderDocInlineHtml(holder) {
      const footnotes = Array.isArray(holder?.footnotes) ? holder.footnotes : [];
      const footnoteHtml = (fn) => {
        const lbl = esc(fn.label || '*');
        return `<button type="button" class="epub-footnote-ref" data-fn-id="${esc(fn.id || '')}" data-fn-label="${lbl}" data-fn-body="${encData(fn.content || '')}" title="Dipnot ${lbl}">[${lbl}]</button>`;
      };
      const withBreaks = (text) => esc(text).replaceAll('\n', '\n<br>');
      if (!Array.isArray(holder?.runs)) {
        const text = holder?.text ? (docReaderFormat === 'epub' ? withBreaks(holder.text) : esc(holder.text)) : '';
        return text + footnotes.map(footnoteHtml).join('');
      }
      return holder.runs.map(run => {
        if (Number.isInteger(run.fn)) return footnotes[run.fn] ? footnoteHtml(footnotes[run.fn]) : '';
        let html = withBreaks(run.t || '');
        for (const mark of (run.m || [])) {
          const markTag = DOC_MARK_TAGS[mark];
          if (markTag) html = `<${markTag}>${html}</${markTag}>`;
        }
        if (Number.isInteger(run.page)) {
          return `<a class="doc-link" href="#" data-doc-page="${run.page}" title="Sayfa ${run.page}">${html}</a>`;
        }
        if (/^https?:\/\//i.test(run.href || '')) {
          return `<a class="doc-link" href="${esc(run.href)}" target="_blank" rel="noopener noreferrer" title="${esc(run.href)}">${html}</a>`;
        }
        return html;
      }).join('');
    }

    document.addEventListener('click', (e) => {
      const link = e.target?.closest?.('a[data-doc-page]');
      if (!link) return;
      e.preventDefault();
      jumpToPdfPage(Number(link.dataset.docPage));
    });

    // The chapter title is shown above the page only when the page does not already begin with it
    function getDocPageKicker(pg) {
      const title = String(pg?.title || '').trim();
      const firstText = String(pg?.blocks?.[0]?.text || '').trim();
      return title && title !== firstText ? title : '';
    }

    function setupStructuredDocReader(data, book, container, mySession) {
      if (mySession !== undefined && mySession !== workspaceSessionToken) return;
      isDocReaderMode = true;
      docReaderFormat = String(data?.format || 'txt').toLowerCase();
      epubFootnotesMap = (data?.footnotes && typeof data.footnotes === 'object') ? data.footnotes : {};
      docReaderPages = Array.isArray(data?.pages) && data.pages.length > 0
        ? data.pages
        : [{ page_num: 1, title: book.title || 'Belge', blocks: [{ tag: 'p', text: 'Belge içeriği boş.' }] }];
      pdfDoc = null;
      pdfPageCount = docReaderPages.length;
      pdfScale = Math.max(0.6, Math.min(3, Number(docTypographyPrefs.size) || 1));
      pdfIsFitWidth = false;
      pdfIsFitHeight = false;
      pdfIsComfort = false;
      if (pdfPageNum > pdfPageCount) {
        pdfPageNum = Math.max(1, pdfPageCount);
      }

      updateZoomLabel();
      syncPageIndicatorUI();
      syncBookTotalPagesIfNeeded(book, pdfPageCount);

      const tocList = document.getElementById('pdf-toc-list');
      if (Array.isArray(data?.toc) && data.toc.length > 0) {
        renderSynthesizedToc(data.toc);
      } else if (tocList) {
        tocList.innerHTML = NO_CHAPTERS;
      }

      if (container) {
        container.innerHTML = '';
        container.style.setProperty('--doc-font-scale', String(pdfScale));
        applyDocTypographyPrefs();
        const frag = document.createDocumentFragment();

        docReaderPages.forEach((pg, idx) => {
          const p = Number(pg.page_num || pg.page) || (idx + 1);
          const pageWrapper = document.createElement('div');
          pageWrapper.className = 'pdf-page-wrapper doc-page-wrapper';
          pageWrapper.id = `pdf-page-wrapper-${p}`;
          pageWrapper.dataset.pageNumber = p;
          pageWrapper.dataset.pageNum = p;
          pageWrapper.style.position = 'relative';

          const textLayer = document.createElement('div');
          textLayer.className = 'textLayer doc-text-layer';
          textLayer.id = `textLayer-${p}`;

          const blocks = Array.isArray(pg.blocks) ? pg.blocks : [];
          const kicker = getDocPageKicker(pg);
          const headerHtml = kicker ? `<div class="doc-sheet-kicker">${esc(kicker)}</div>` : '';
          const bodyHtml = blocks.map(renderDocBlockHtml).join('');

          textLayer.innerHTML = `
            <article class="doc-reader-sheet" data-format="${esc(docReaderFormat)}">
              ${headerHtml}
              <div class="doc-sheet-body">${bodyHtml || '<p class="doc-para"><em>Bu sayfada metin bulunmuyor.</em></p>'}</div>
              <footer class="doc-sheet-footer">${p}</footer>
            </article>
          `;
          pageWrapper.appendChild(textLayer);

          const ttsLayer = document.createElement('div');
          ttsLayer.className = 'pdf-tts-layer';
          ttsLayer.id = `pdf-tts-layer-${p}`;
          pageWrapper.appendChild(ttsLayer);

          const highlightLayer = document.createElement('div');
          highlightLayer.className = 'pdf-highlight-layer';
          highlightLayer.id = `pdf-highlight-layer-${p}`;
          pageWrapper.appendChild(highlightLayer);

          pdfRenderedPages[p] = 'done';
          frag.appendChild(pageWrapper);
        });

        container.appendChild(frag);
        syncPageBookmarkRibbons();

        if (pdfIsSpreadMode && !isMobileReaderViewport()) {
          applySpreadLayout();
        }

        Object.keys(pdfHighlights).forEach(pStr => {
          drawPageHighlightsAndNotes(Number(pStr));
        });

        const session = workspaceSessionToken;
        requestAnimationFrame(() => {
          if (session !== workspaceSessionToken) return;
          restoreReadingPosition();
          finishBookWait();
        });
      }

      if (activeNavDrawerTab === 'thumbs') {
        buildThumbnailsGrid();
      }
      renderNotesSidebar();
    }

    function syncReaderFormatControls(isStructuredDoc) {
      const panel = document.getElementById('reader-view-panel');
      if (panel) panel.dataset.format = isStructuredDoc ? 'metin' : 'pdf';
      const sizeLabel = document.getElementById('reader-size-label');
      if (sizeLabel) sizeLabel.textContent = isStructuredDoc ? 'Yazı boyu' : 'Sayfa boyu';
    }

    function initCustomPdfViewer(book, initialPage = null, sessionOverride = null) {
      const mySession = sessionOverride !== null ? sessionOverride : workspaceSessionToken;
      ++pdfRenderGeneration;

      // Cancel any previous in-flight PDF loading task immediately
      if (currentPdfLoadingTask) {
        try { currentPdfLoadingTask.destroy(); } catch (_) {}
        currentPdfLoadingTask = null;
      }

      const isMobile = isMobileReaderViewport();
      pdfDoc = null;
      isDocReaderMode = false;
      docReaderPages = [];
      const initLowerFile = String(book.file || book.dosya_adi || '').toLowerCase();
      const initIsStructured = initLowerFile.endsWith('.epub') || initLowerFile.endsWith('.txt');
      docReaderFormat = initIsStructured ? (initLowerFile.endsWith('.epub') ? 'epub' : 'txt') : 'pdf';
      syncReaderFormatControls(initIsStructured);
      const resume = resolveResumePosition(book, initialPage);
      pdfPageNum = resume.page;
      pdfRestoreRatio = resume.ratio;
      readingPositionReady = false;
      releasePdfNavTarget();
      pdfPageCount = 0;
      applyZoomChoice();
      pdfIsRendering = false;
      pdfPendingPageNum = null;
      hideWayBack();
      if (isMobile) {
        pdfIsSpreadMode = false;
      }
      closePdfSearch();
      pdfBookmarksMap.clear();
      epubFootnotesMap = {};
      if (typeof switchTocDrawerTab === 'function') {
        switchTocDrawerTab('outline');
      }
      const ocrPill = document.getElementById('pdf-ocr-status-pill');
      if (ocrPill) ocrPill.style.display = 'none';
      const thumbsListEl = document.getElementById('pdf-thumbs-list');
      if (thumbsListEl) thumbsListEl.dataset.builtForHash = '';
      void loadBookBookmarks(book.hash, mySession);
      applyDocTypographyPrefs();
      pdfSearchTextCache = {};
      pdfOcrTexts = {};
      pdfOcrIndexLabel = '';
      pdfHighlights = {};
      pdfNotes = {};
      pdfSelectedText = "";
      pdfSelectionParts = [];
      pdfActiveHighlightIdForNote = null;
      pdfRenderedPages = {};
      pdfRenderClaims = {};
      pdfWantedPages = [];
      Object.values(pdfRenderTasks).forEach(task => {
        try { task.cancel(); } catch (_) {}
      });
      pdfRenderTasks = {};

      paintReaderSurface(currentSurface());

      // Update zoom label to initial
      updateZoomLabel();
      updateSpreadUI();


      // Load annotations: First from localStorage for zero-latency, then sync from server API
      try {
        const savedHighlights = localStorage.getItem(`lib-highlights-${book.hash}`);
        const savedNotes = localStorage.getItem(`lib-notes-${book.hash}`);
        if (savedHighlights) pdfHighlights = JSON.parse(savedHighlights);
        if (savedNotes) pdfNotes = JSON.parse(savedNotes);
      } catch (e) {
        console.error("Local storage okuma hatası:", e);
      }

      apiFetch(`/api/books/${book.hash}/annotations`)
        .then(res => (res && res.ok) ? res.json() : null)
        .then(data => {
          if (mySession !== workspaceSessionToken) return;
          if (data?.status === 'success' && Array.isArray(data.annotations) && data.annotations.length > 0) {
            const apiHighlights = {};
            const apiNotes = {};
            data.annotations.forEach(a => {
              const p = a.sayfa_no;
              if (!apiHighlights[p]) apiHighlights[p] = [];
              let coords = [];
              try { coords = JSON.parse(a.koordinatlar || '[]'); } catch (_) {}
              apiHighlights[p].push({
                id: a.id,
                text: a.secilen_metin || '',
                colorClass: a.renk_sinif || 'yellow',
                colorHex: a.renk_hex || '#f3dc92',
                coords: coords
              });
              if (a.not_metni) {
                apiNotes[a.id] = a.not_metni;
              }
            });
            pdfHighlights = apiHighlights;
            pdfNotes = apiNotes;
            try {
              localStorage.setItem(`lib-highlights-${book.hash}`, JSON.stringify(pdfHighlights));
              localStorage.setItem(`lib-notes-${book.hash}`, JSON.stringify(pdfNotes));
            } catch (_) {}
            renderNotesSidebar();
            Object.keys(pdfHighlights).forEach(pStr => {
              const pNum = Number(pStr);
              if (pdfRenderedPages[pNum] === 'done') {
                drawPageHighlightsAndNotes(pNum);
              }
            });
          }
        })
        .catch(err => console.warn("API notları yüklenirken hata:", err));

      // Initialize UI controls
      syncPageIndicatorUI();
      
      // Hide floating bar
      hideFloatingBar();

      const pdfUrl = `/api/download/${book.hash}`;
      const container = document.getElementById('pdf-canvas-container');
      if (container) {
        container.removeEventListener('mouseup', handleTextSelection);
        container.removeEventListener('touchend', handleTextSelection);
        container.addEventListener('mouseup', handleTextSelection);
        container.addEventListener('touchend', handleTextSelection);

        container.innerHTML = '';
      }

      if (window.OfflineVault && typeof window.OfflineVault.syncVaultBadgesInDOM === 'function') {
        window.OfflineVault.syncVaultBadgesInDOM();
      }

      // Check file extension: Native paginated structured reader for .epub and .txt (with Offline Vault priority)
      const bookFilename = String(book.file || book.dosya_adi || "").toLowerCase();
      if (bookFilename.endsWith(".epub") || bookFilename.endsWith(".txt")) {
        const loadStructured = async () => {
          if (window.OfflineVault && typeof window.OfflineVault.getVaultedBook === 'function') {
            const vaulted = await window.OfflineVault.getVaultedBook(book.hash);
            if (vaulted?.readerContent) {
              return vaulted.readerContent;
            }
          }
          const res = await apiFetch(`/api/books/${encodeURIComponent(book.hash)}/reader-content`);
          if (!res || !res.ok) {
            throw new Error(`HTTP ${res?.status || 500}`);
          }
          return res.json();
        };

        loadStructured()
          .then(data => {
            if (mySession !== workspaceSessionToken) return;
            setupStructuredDocReader(data, book, container, mySession);
          })
          .catch(err => {
            if (mySession !== workspaceSessionToken) return;
            console.warn("Structured reader load error:", err);
            if (container) void showReaderError(container, book, pdfUrl, err);
          });
        return;
      }

      if (!window.pdfjsLib) {
        if (container) void showReaderError(container, book, pdfUrl, { name: 'OldBrowser' });
        return;
      }

      // D2 + Offline Vault: Check IndexedDB ArrayBuffer first (avoids offline 206 Range errors!), then prefetch cache, then HTTP stream
      const openPdfPromise = (async () => {
        if (window.OfflineVault && typeof window.OfflineVault.getVaultedBook === 'function') {
          const vaulted = await window.OfflineVault.getVaultedBook(book.hash);
          if (vaulted?.pdfBuffer) {
            const loadingTask = openPdf({ data: vaulted.pdfBuffer.slice(0) });
            currentPdfLoadingTask = loadingTask;
            return loadingTask.promise;
          }
        }
        if (pdfPrefetchCache.has(book.hash)) {
          const cached = pdfPrefetchCache.get(book.hash);
          if (cached?.cleanupTimer) clearTimeout(cached.cleanupTimer);
          currentPdfLoadingTask = cached.task;
          pdfPrefetchCache.delete(book.hash);
          return cached.promise;
        }
        const loadingTask = openPdf({ url: pdfUrl });
        currentPdfLoadingTask = loadingTask;
        return loadingTask.promise;
      })();

      openPdfPromise
        .then(pdf => {
          currentPdfLoadingTask = null;
          return setupLoadedPdf(pdf, book, container, mySession);
        })
        .catch(function(error) {
          currentPdfLoadingTask = null;
          if (mySession !== workspaceSessionToken) return;
          if (error?.name === 'RenderingCancelledException' || String(error?.message || '').includes('Worker was destroyed')) {
            return;
          }
          console.error("PDF.js yükleme hatası:", error);
          if (container) void showReaderError(container, book, pdfUrl, error);
        });
    }

    // Neden açılmadığını ayırır: uygulama kapalı, dosya yerinde yok, şifreli ya da bozuk
    async function showReaderError(container, book, url, error) {
      const session = workspaceSessionToken;
      const lost = await noteServerLost();
      if (session !== workspaceSessionToken) return;
      finishBookWait();
      const missing = Boolean(error?.missing) || /\b404\b/.test(error?.message || '');
      const badFile = ['InvalidPDFException', 'PasswordException', 'FormatError'].includes(error?.name);
      const oldBrowser = error?.name === 'OldBrowser';
      const canRetry = lost || !(missing || badFile || oldBrowser);
      let why = badFile
        ? 'Dosya bozuk ya da yarım inmiş olabilir. İndirip başka bir programla açmayı deneyebilirsin.'
        : 'Kitap yüklenirken bağlantı koptu.';
      if (lost) why = 'Uygulamaya ulaşılamıyor. Bilgisayarda açık olduğundan emin ol; bağlantı gelince kitap kendiliğinden açılır.';
      else if (missing) why = 'Kitabın dosyası kitaplık klasöründe bulunamadı. Taşınmış ya da silinmiş olabilir. Dosyayı yeniden eklersen açılır.';
      else if (oldBrowser) why = 'Tarayıcın PDF okuyucuyu çalıştıramadı. Tarayıcını güncelleyip sayfayı yenile.';
      else if (error?.name === 'PasswordException') why = 'Bu PDF şifreyle korunuyor. İndirip bir PDF programında şifresini kaldırırsan yeniden ekleyebilirsin.';
      container.innerHTML = `<div class="reader-error">
        <h3>${esc(book.title || 'Kitap')} açılamadı</h3>
        <p>${why}</p>
        ${canRetry
          ? '<button type="button" class="btn-modal-primary" data-yeniden>Yeniden dene</button>'
          : (missing ? '' : `<a href="${url}" download>Dosyayı indir</a>`)}
      </div>`;
      container.querySelector('.reader-error button')?.addEventListener('click', () => openWorkspace(book, pdfPageNum));
    }

    // Free resources and bindings on close
    function cleanupCustomPdfViewer() {
      ++pdfRenderGeneration;
      flushReadingProgress();
      readingPositionReady = false;
      releasePdfNavTarget();
      if (typeof flushReadingHeartbeat === 'function') {
        void flushReadingHeartbeat();
      }
      if (typeof stopNeuralTTS === 'function') {
        stopNeuralTTS();
      }
      pdfWantedPages = [];
      pdfRenderClaims = {};
      Object.values(pdfRenderTasks).forEach(task => {
        try { task.cancel(); } catch (_) {}
      });
      pdfRenderTasks = {};
      pdfRenderedPages = {};
      if (currentPdfLoadingTask) {
        try { currentPdfLoadingTask.destroy(); } catch (_) {}
        currentPdfLoadingTask = null;
      }
      void pdfDoc?.loadingTask.destroy();
      pdfDoc = null;
      isDocReaderMode = false;
      docReaderPages = [];
      hideFloatingBar();
      closePdfSearch();
      pdfBookmarksMap.clear();
      epubFootnotesMap = {};
      const ocrPill = document.getElementById('pdf-ocr-status-pill');
      if (ocrPill) ocrPill.style.display = 'none';
      const thumbsListEl = document.getElementById('pdf-thumbs-list');
      if (thumbsListEl) thumbsListEl.dataset.builtForHash = '';
      pdfSearchTextCache = {};
      pdfOcrTexts = {};
      pdfOcrIndexLabel = '';
      if (pdfSearchDebounceTimer) {
        clearTimeout(pdfSearchDebounceTimer);
        pdfSearchDebounceTimer = null;
      }
      if (zoomWillChangeTimer) {
        clearTimeout(zoomWillChangeTimer);
        zoomWillChangeTimer = null;
      }
      if (wheelZoomCommitTimer) {
        clearTimeout(wheelZoomCommitTimer);
        wheelZoomCommitTimer = null;
      }
      wheelFocalState = null;
      wheelBaseScale = null;
      if (resizeSpreadTimer) {
        clearTimeout(resizeSpreadTimer);
        resizeSpreadTimer = null;
      }
      if (copyChatBtnTimeout) {
        clearTimeout(copyChatBtnTimeout);
        copyChatBtnTimeout = null;
      }
      if (selectionCheckTimer) {
        clearTimeout(selectionCheckTimer);
        selectionCheckTimer = null;
      }
      resetTextSelection();

      resetReaderPanels();
      dropBookWait();
      if (thumbLazyObserver) {
        try { thumbLazyObserver.disconnect(); } catch (_) {}
        thumbLazyObserver = null;
      }
      const searchBar = document.getElementById('pdf-search-bar');
      if (searchBar) {
        searchBar.classList.remove('m-enter', 'm-exit', 'closing');
      }
      const container = document.getElementById('pdf-canvas-container');
      if (container) {
        container.classList.remove('is-zooming');
        container.style.willChange = '';
        container.removeEventListener('mouseup', handleTextSelection);
        container.removeEventListener('touchend', handleTextSelection);
        // Zero all active canvas backing stores immediately so browser frees GPU VRAM
        container.querySelectorAll('canvas').forEach(cv => {
          cv.width = 0;
          cv.height = 0;
        });
        container.innerHTML = '';
      }
    }

    function cleanupOffscreenPage(pNum) {
      if (isDocReaderMode) return;
      if (pdfRenderTasks[pNum]) {
        try { pdfRenderTasks[pNum].cancel(); } catch (_) {}
        delete pdfRenderTasks[pNum];
      }
      delete pdfRenderClaims[pNum];
      const canvas = document.getElementById(`pdf-render-canvas-${pNum}`);
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
        canvas.remove();
      }
      const textLayer = document.getElementById(`textLayer-${pNum}`);
      if (textLayer) {
        unregisterTextLayerForSelection(textLayer);
        textLayer.innerHTML = "";
      }
      const highlightLayer = document.getElementById(`pdf-highlight-layer-${pNum}`);
      if (highlightLayer) highlightLayer.innerHTML = "";
      delete pdfRenderedPages[pNum];
    }

    function syncBookProgressMemoryAndCard(bookHash, page, totalPages) {
      if (!bookHash) return;
      if (activeWorkspaceBook && activeWorkspaceBook.hash === bookHash) {
        if (page > 0) activeWorkspaceBook.okunulan_sayfa = page;
        if (totalPages > 0) activeWorkspaceBook.sayfa_sayisi = totalPages;
      }
      if (typeof allBooks !== 'undefined' && Array.isArray(allBooks)) {
        const cachedBook = allBooks.find(b => (b.hash || b.dosya_hash) === bookHash);
        if (cachedBook) {
          if (page > 0) cachedBook.okunulan_sayfa = page;
          if (totalPages > 0) cachedBook.sayfa_sayisi = totalPages;
        }
      }
      if (typeof window.syncBookCardByHash === 'function') {
        window.syncBookCardByHash(bookHash);
      }
    }

    function scheduleSaveReadingProgress(targetPage) {
      if (!activeWorkspaceBook || !targetPage || Number.isNaN(targetPage)) return;
      const targetHash = activeWorkspaceBook.hash;
      const targetTotal = pdfPageCount > 0 ? pdfPageCount : (activeWorkspaceBook.sayfa_sayisi || 0);
      syncBookProgressMemoryAndCard(targetHash, targetPage, targetTotal);

      pendingProgress = { hash: targetHash, page: targetPage, total: targetTotal };
      if (saveProgressDebounceTimer) {
        clearTimeout(saveProgressDebounceTimer);
      }
      saveProgressDebounceTimer = setTimeout(() => flushReadingProgress(), 400);
    }

    // Sends the last page change now instead of waiting for the debounce. Called on close, on switching
    // books and when the tab is hidden or unloaded (keepalive lets the request outlive the page).
    function flushReadingProgress({ keepalive = false } = {}) {
      if (saveProgressDebounceTimer) {
        clearTimeout(saveProgressDebounceTimer);
        saveProgressDebounceTimer = null;
      }
      storeReadingPosition();
      const job = pendingProgress;
      pendingProgress = null;
      if (!job) return;

      const payload = { page: job.page };
      if (job.total > 0) payload.total_pages = job.total;
      const progUrl = `/api/books/${job.hash}/progress`;
      if (!navigator.onLine && window.OfflineVault) {
        void window.OfflineVault.enqueueOfflineMutation(progUrl, 'PATCH', payload);
        return;
      }
      apiFetch(progUrl, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive
      }).then(res => {
        if (res?.ok) markReadingPositionSynced(job.hash, job.page);
      }).catch(err => {
        console.warn("Okuma ilerlemesi kaydedilemedi, çevrimdışı kuyruğa alındı:", err);
        if (window.OfflineVault) {
          void window.OfflineVault.enqueueOfflineMutation(progUrl, 'PATCH', payload);
        }
      });
    }

    function readStoredPositions() {
      try {
        const map = JSON.parse(localStorage.getItem(READ_POSITIONS_KEY) || '{}');
        return (map && typeof map === 'object' && !Array.isArray(map)) ? map : {};
      } catch (_) {
        return {};
      }
    }

    function writeStoredPositions(map) {
      const hashes = Object.keys(map);
      if (hashes.length > MAX_READ_POSITIONS) {
        hashes
          .sort((x, y) => (map[x]?.ts || 0) - (map[y]?.ts || 0))
          .slice(0, hashes.length - MAX_READ_POSITIONS)
          .forEach(h => { delete map[h]; });
      }
      try { localStorage.setItem(READ_POSITIONS_KEY, JSON.stringify(map)); } catch (_) {}
    }

    function getPageRow(pageNum) {
      const wrapper = document.getElementById(`pdf-page-wrapper-${pageNum}`);
      return wrapper ? (wrapper.closest('.pdf-spread-row') || wrapper) : null;
    }

    function storeReadingPosition() {
      if (readingPositionTimer) {
        clearTimeout(readingPositionTimer);
        readingPositionTimer = null;
      }
      const hash = activeWorkspaceBook?.hash;
      const container = document.getElementById('pdf-canvas-container');
      const row = getPageRow(pdfPageNum);
      if (!readingPositionReady || !hash || !container || !row || row.offsetHeight <= 0) return;
      const map = readStoredPositions();
      map[hash] = {
        page: pdfPageNum,
        ratio: Math.round(((container.scrollTop - row.offsetTop) / row.offsetHeight) * 10000) / 10000,
        ts: Date.now(),
        synced: lastSyncedProgress?.hash === hash && lastSyncedProgress.page === pdfPageNum
      };
      writeStoredPositions(map);
    }

    function markReadingPositionSynced(hash, page) {
      if (activeWorkspaceBook?.hash === hash) lastSyncedProgress = { hash, page };
      const map = readStoredPositions();
      if (map[hash]?.page === page && !map[hash].synced) {
        map[hash].synced = true;
        writeStoredPositions(map);
      }
    }

    // An explicit page (search hit, citation, bookmark) always wins and opens at the top of that page.
    // Otherwise the server's page is used, unless this device saved a newer one moments ago that the
    // server had not confirmed yet (typical for a reload right after turning a page).
    function resolveResumePosition(book, initialPage) {
      const serverPage = Math.max(1, book.okunulan_sayfa || 1);
      lastSyncedProgress = { hash: book.hash, page: serverPage };
      pdfWayBackOnOpen = initialPage && serverPage > 1 ? serverPage : null;
      if (initialPage && initialPage > 0) return { page: initialPage, ratio: null };
      const saved = readStoredPositions()[book.hash];
      if (!saved || !(saved.page >= 1)) return { page: serverPage, ratio: null };
      const isFreshUnsynced = !saved.synced && Date.now() - (saved.ts || 0) < UNSYNCED_POSITION_TTL_MS;
      const page = isFreshUnsynced ? saved.page : serverPage;
      return { page, ratio: (saved.page === page && Number.isFinite(saved.ratio)) ? saved.ratio : null };
    }

    function restoreReadingPosition() {
      if (pdfPageNum > 1) {
        scrollToPage(pdfPageNum, { instant: true });
      }
      const container = document.getElementById('pdf-canvas-container');
      const row = getPageRow(pdfPageNum);
      if (pdfRestoreRatio !== null && container && row) {
        holdPdfNavTarget(pdfPageNum, row.offsetTop);
        container.scrollTop = Math.max(0, Math.round(row.offsetTop + pdfRestoreRatio * row.offsetHeight));
      }
      pdfRestoreRatio = null;
      readingPositionReady = true;
      if (pdfWayBackOnOpen) offerWayBack(pdfWayBackOnOpen, pdfPageNum);
      pdfWayBackOnOpen = null;
      if (pdfFindOnOpen) void findWordsFromLibrary(pdfFindOnOpen);
      pdfFindOnOpen = null;
    }

    // ─── "250. sayfaya dön": bir bölüme, sonuca ya da nota gidince eski yer kaybolmasın ───
    const FAR_JUMP_PAGES = 3;
    const WAY_BACK_MS = 90000;
    let wayBack = null;

    function offerWayBack(fromPage, toPage) {
      const box = document.getElementById('reader-way-back');
      if (!box || Math.abs(fromPage - toPage) < FAR_JUMP_PAGES) return;
      clearTimeout(wayBack?.timer);
      // Arka arkaya sonuç gezilirken dönülecek yer ilk kalınan sayfadır
      const page = wayBack?.page ?? fromPage;
      if (Math.abs(page - toPage) < FAR_JUMP_PAGES) {
        hideWayBack();
        return;
      }
      wayBack = { page, landed: toPage, timer: setTimeout(hideWayBack, WAY_BACK_MS) };
      document.getElementById('reader-way-back-text').textContent = `${page}. sayfaya dön`;
      box.hidden = false;
    }

    function hideWayBack() {
      clearTimeout(wayBack?.timer);
      wayBack = null;
      const box = document.getElementById('reader-way-back');
      if (box) box.hidden = true;
    }
    window.hideWayBack = hideWayBack;

    function goWayBack() {
      const page = wayBack?.page;
      hideWayBack();
      if (page) scrollToPage(page, { quiet: true });
    }
    window.goWayBack = goWayBack;

    window.addEventListener('pagehide', () => flushReadingProgress({ keepalive: true }));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushReadingProgress({ keepalive: true });
    });

    // --- Page navigation target -------------------------------------------------------------------
    // While the view is still travelling to the requested page, the page passing under the viewport is
    // not where the reader is. Without this, fast → presses were counted from the page left behind.
    function holdPdfNavTarget(pageNum, targetTop) {
      pdfNavTarget = pageNum;
      pdfNavTargetTop = targetTop;
      armPdfNavRelease();
    }

    function armPdfNavRelease() {
      if (pdfNavReleaseTimer) clearTimeout(pdfNavReleaseTimer);
      pdfNavReleaseTimer = setTimeout(releasePdfNavTarget, 250);
    }

    function releasePdfNavTarget() {
      if (pdfNavReleaseTimer) clearTimeout(pdfNavReleaseTimer);
      pdfNavReleaseTimer = null;
      pdfNavTarget = null;
    }

    document.addEventListener('DOMContentLoaded', () => {
      const container = document.getElementById('pdf-canvas-container');
      ['wheel', 'touchmove', 'pointerdown'].forEach(type => {
        container?.addEventListener(type, releasePdfNavTarget, { passive: true });
      });
    });

    function syncBookTotalPagesIfNeeded(book, totalPages) {
      if (!book || !totalPages || totalPages <= 0) return;
      const prevTotal = Number.parseInt(book.sayfa_sayisi || book.pages || 0, 10);
      book.sayfa_sayisi = totalPages;
      if (prevTotal !== totalPages && (book.okunulan_sayfa > 0 || pdfPageNum > 1)) {
        const currentRead = Math.max(1, Number.parseInt(book.okunulan_sayfa || pdfPageNum || 1, 10));
        syncBookProgressMemoryAndCard(book.hash, currentRead, totalPages);
        apiFetch(`/api/books/${book.hash}/progress`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            page: currentRead,
            total_pages: totalPages
          })
        }).catch(() => {});
      }
    }

    function updateVisiblePageProgress(mostVisiblePage) {
      if (pdfNavTarget !== null) return;
      if (!mostVisiblePage || Number.isNaN(mostVisiblePage) || pdfPageNum === mostVisiblePage) return;
      pdfPageNum = mostVisiblePage;
      syncPageIndicatorUI();
      scheduleSaveReadingProgress(pdfPageNum);
      // Gidilen yerde okumaya devam edildi: dönüş artık gerekmiyor
      if (wayBack && Math.abs(mostVisiblePage - wayBack.landed) >= FAR_JUMP_PAGES) hideWayBack();
    }

    // Dynamic virtual scroll renderer (O(log N) binary search + early exit)
    function checkVisiblePagesAndRender() {
      if (!pdfDoc && !isDocReaderMode) return;
      if (pdfPageCount <= 0) return;

      const container = document.getElementById('pdf-canvas-container');
      if (!container) return;

      const containerRect = container.getBoundingClientRect();
      const samplePage = Math.min(pdfPageCount, Math.max(1, Number.parseInt(pdfPageNum, 10) || 1));
      const sampleWrap = document.getElementById(`pdf-page-wrapper-${samplePage}`)
        || container.querySelector('.pdf-page-wrapper');
      if (!sampleWrap) return;

      const sampleH = sampleWrap.offsetHeight || containerRect.height || 800;
      const preloadBuffer = Math.max(sampleH * 1.5, containerRect.height * 0.9);
      const minVisibleTop = containerRect.top - preloadBuffer;
      const maxVisibleBottom = containerRect.bottom + preloadBuffer;

      let low = 1;
      let high = pdfPageCount;
      while (low < high) {
        const mid = (low + high) >> 1;
        const w = document.getElementById(`pdf-page-wrapper-${mid}`);
        if (!w) {
          high = mid;
          continue;
        }
        const row = pdfIsSpreadMode ? w.closest('.pdf-spread-row') : null;
        const r = (row || w).getBoundingClientRect();
        if (r.bottom < minVisibleTop) {
          low = mid + 1;
        } else {
          high = mid;
        }
      }

      const startPage = Math.max(1, low - 2);
      let mostVisiblePage = (!Number.isNaN(pdfPageNum) && pdfPageNum >= 1) ? pdfPageNum : 1;
      let maxVisibleHeight = 0;
      const nearPages = new Set();
      const wanted = [];

      for (let p = startPage; p <= pdfPageCount; p++) {
        const wrapper = document.getElementById(`pdf-page-wrapper-${p}`);
        if (!wrapper) continue;
        const rect = wrapper.getBoundingClientRect();

        const visibleTop = Math.max(rect.top, containerRect.top);
        const visibleBottom = Math.min(rect.bottom, containerRect.bottom);
        const visibleHeight = Math.max(0, visibleBottom - visibleTop);

        if (visibleHeight > maxVisibleHeight) {
          maxVisibleHeight = visibleHeight;
          mostVisiblePage = p;
        }

        const isNearViewport = (rect.bottom >= minVisibleTop && rect.top <= maxVisibleBottom);
        if (isNearViewport) {
          nearPages.add(p);
          wanted.push({ p, away: Math.max(0, containerRect.top - rect.bottom, rect.top - containerRect.bottom) });
        } else if (rect.top > maxVisibleBottom) {
          if (!pdfIsSpreadMode || p === 1 || (p % 2 === 1)) {
            break;
          }
        }
      }

      if (pdfDoc && !isUserSelectingText) {
        const renderedKeys = Object.keys(pdfRenderedPages);
        for (let i = 0; i < renderedKeys.length; i++) {
          const pNum = Number.parseInt(renderedKeys[i], 10);
          // Pages still rendering are dropped too: scrolled past, they only hold up the visible one
          if (!nearPages.has(pNum) && pNum !== pdfNavTarget) {
            cleanupOffscreenPage(pNum);
          }
        }
      }
      if (pdfDoc) {
        wanted.sort((x, y) => x.away - y.away || x.p - y.p);
        pdfWantedPages = wanted.map(w => w.p);
        pumpPageRenders();
      }

      updateVisiblePageProgress(mostVisiblePage);
    }

    // Starts renders for the pages around the viewport, nearest first, a few at a time. The PDF worker
    // handles requests in order, so asking for every page that flies by makes the visible one wait.
    function pumpPageRenders() {
      if (!pdfDoc) return;
      let busy = 0;
      for (const key in pdfRenderedPages) {
        if (pdfRenderedPages[key] === 'rendering') busy++;
      }
      for (const p of pdfWantedPages) {
        if (busy >= MAX_PARALLEL_PAGE_RENDERS) return;
        if (pdfRenderedPages[p]) continue;
        busy++;
        void renderPdfPageVirtual(p);
      }
    }

    async function renderTextLayerForPage(page, textLayer, viewport, pageNum, myGen, mySession) {
      unregisterTextLayerForSelection(textLayer);
      textLayer.innerHTML = "";
      textLayer.style.setProperty('--total-scale-factor', String(viewport.scale * viewport.userUnit));
      try {
        const textContent = await page.getTextContent();
        if (myGen !== pdfRenderGeneration || mySession !== workspaceSessionToken) return;

        const nativeChars = (textContent?.items || []).reduce(
          (acc, it) => acc + String(it?.str || '').trim().length,
          0
        );

        if (nativeChars >= 15) {
          // Built aside and added at once: piece by piece, every word would restyle the whole page
          const words = document.createElement('div');
          await new window.pdfjsLib.TextLayer({ textContentSource: textContent, container: words, viewport }).render();
          if (myGen !== pdfRenderGeneration || mySession !== workspaceSessionToken) return;
          textLayer.style.setProperty('--min-font-size', words.style.getPropertyValue('--min-font-size'));
          textLayer.dataset.mainRotation = viewport.rotation;
          if (viewport.rotation % 180) {
            const { width, height } = textLayer.style;
            Object.assign(textLayer.style, { width: height, height: width });
          }
          textLayer.append(...words.childNodes);
        } else if (activeWorkspaceBook?.hash) {
          // Scanned (image-only) PDF page detected -> inject invisible normalized OCR bounding-box spans
          const ocrPill = document.getElementById('pdf-ocr-status-pill');
          const ocrPillText = document.getElementById('pdf-ocr-status-text');
          if (ocrPill) {
            ocrPill.style.display = 'inline-flex';
            if (ocrPillText && !pdfOcrIndexLabel) ocrPillText.textContent = SCAN_LABEL;
          }
          try {
            const ocrResp = await apiFetch(
              `/api/books/${encodeURIComponent(activeWorkspaceBook.hash)}/ocr-page/${pageNum}`
            );
            if (myGen !== pdfRenderGeneration || mySession !== workspaceSessionToken) return;
            const ocrData = ocrResp?.ok ? await ocrResp.json() : null;
            if (ocrData?.available && Array.isArray(ocrData.words) && ocrData.words.length > 0) {
              const cssW = Math.max(1, Math.round(viewport.width));
              const cssH = Math.max(1, Math.round(viewport.height));
              const frag = document.createDocumentFragment();
              for (const w of ocrData.words) {
                const sp = document.createElement('span');
                sp.className = 'ocr-word-span';
                sp.textContent = String(w.t || '') + ' ';
                const wx = Math.max(0, Number(w.x || 0) * cssW);
                const wy = Math.max(0, Number(w.y || 0) * cssH);
                const ww = Math.max(4, Number(w.w || 0.02) * cssW);
                const wh = Math.max(6, Number(w.h || 0.02) * cssH);
                sp.style.left = `${wx.toFixed(1)}px`;
                sp.style.top = `${wy.toFixed(1)}px`;
                sp.style.width = `${ww.toFixed(1)}px`;
                sp.style.height = `${wh.toFixed(1)}px`;
                sp.style.fontSize = `${Math.max(7, wh * 0.84).toFixed(1)}px`;
                frag.appendChild(sp);
              }
              textLayer.appendChild(frag);
              if (ocrData.full_text) {
                pdfOcrTexts[pageNum] = ocrData.full_text;
              }
              if (ocrPillText) ocrPillText.textContent = pdfOcrIndexLabel || SCAN_LABEL;
            }
          } catch (ocrErr) {
            console.debug('Sayfa OCR katmanı alınamadı:', pageNum, ocrErr);
          }
        }

        registerTextLayerForSelection(textLayer);

        drawPageHighlightsAndNotes(pageNum);
        if (pdfSearchQuery) {
          drawPageSearchHighlights(pageNum);
        }
      } catch (tErr) {
        if (tErr?.name === 'RenderingCancelledException') return;
        console.warn("Text layer render failed:", pageNum, tErr);
      }
    }

    async function renderPdfPageVirtual(pageNum) {
      if (isDocReaderMode) return;
      if (!pdfDoc || !pageNum || Number.isNaN(pageNum) || pageNum < 1 || pageNum > pdfPageCount) return;
      if (pdfRenderedPages[pageNum] === 'done') return;
      if (pdfRenderedPages[pageNum] === 'rendering' && pdfRenderTasks[pageNum]?.promise) {
        try { await pdfRenderTasks[pageNum].promise; } catch (_) {}
        return;
      }
      
      const myGen = pdfRenderGeneration;
      const mySession = workspaceSessionToken;
      const claim = {};
      pdfRenderClaims[pageNum] = claim;
      pdfRenderedPages[pageNum] = 'rendering';
      
      if (pdfRenderTasks[pageNum]) {
        try { pdfRenderTasks[pageNum].cancel(); } catch (_) {}
        delete pdfRenderTasks[pageNum];
      }
      
      try {
        const page = await pdfDoc.getPage(pageNum);
        if (myGen !== pdfRenderGeneration || mySession !== workspaceSessionToken) return;
        if (pdfRenderClaims[pageNum] !== claim) return; // scrolled away meanwhile

        const container = document.getElementById('pdf-canvas-container');
        const wrapper = document.getElementById(`pdf-page-wrapper-${pageNum}`);
        if (!wrapper) {
          delete pdfRenderedPages[pageNum];
          return;
        }
        const existingCanvas = document.getElementById(`pdf-render-canvas-${pageNum}`);
        const textLayer = document.getElementById(`textLayer-${pageNum}`);
        const highlightLayer = document.getElementById(`pdf-highlight-layer-${pageNum}`);
        const viewport = page.getViewport({ scale: pdfScale });
        const cssW = Math.max(1, Math.round(viewport.width));
        const cssH = Math.max(1, Math.round(viewport.height));

        // Anchor scrollTop if this page's true intrinsic height differs from initial placeholder above viewport
        const prevH = wrapper.offsetHeight;
        if (container && prevH > 0 && Math.abs(cssH - prevH) > 2) {
          const rowOrWrap = wrapper.closest('.pdf-spread-row') || wrapper;
          if (rowOrWrap.offsetTop + prevH < container.scrollTop) {
            container.scrollTop += (cssH - prevH);
          }
        }

        wrapper.style.width = `${cssW}px`;
        wrapper.style.height = `${cssH}px`;
        wrapper.style.minHeight = `${cssH}px`;
        wrapper.style.flexShrink = '0';
        wrapper.style.transform = '';

        if (existingCanvas) {
          existingCanvas.style.width = `${cssW}px`;
          existingCanvas.style.height = `${cssH}px`;
        }
        
        // Exact 1:1 physical pixel alignment on 100%/125%/150%/200% HiDPI screens (eliminates subpixel blur)
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const pxW = Math.max(1, Math.round(cssW * dpr));
        const pxH = Math.max(1, Math.round(cssH * dpr));
        const scaleX = pxW / viewport.width;
        const scaleY = pxH / viewport.height;

        const newCanvas = document.createElement('canvas');
        newCanvas.className = 'pdf-page-canvas';
        newCanvas.width = pxW;
        newCanvas.height = pxH;
        newCanvas.style.width = `${cssW}px`;
        newCanvas.style.height = `${cssH}px`;
        
        // An opaque canvas makes the browser draw text with coloured edges, which the night page
        // colour would then mistake for picture pixels and leave half converted
        const ctx = newCanvas.getContext('2d');
        
        if (textLayer) {
          textLayer.style.width = `${cssW}px`;
          textLayer.style.height = `${cssH}px`;
          textLayer.style.setProperty('--total-scale-factor', String(viewport.scale * viewport.userUnit));
        }
        if (highlightLayer) {
          highlightLayer.style.width = `${cssW}px`;
          highlightLayer.style.height = `${cssH}px`;
        }
        const ttsLayer = document.getElementById(`pdf-tts-layer-${pageNum}`);
        if (ttsLayer) {
          ttsLayer.style.width = `${cssW}px`;
          ttsLayer.style.height = `${cssH}px`;
        }
        
        const renderContext = {
          canvas: newCanvas,
          viewport: viewport,
          transform: (scaleX !== 1 || scaleY !== 1) ? [scaleX, 0, 0, scaleY, 0, 0] : null
        };
        
        const renderTask = page.render(renderContext);
        pdfRenderTasks[pageNum] = renderTask;
        
        await renderTask.promise;
        if (pdfRenderTasks[pageNum] === renderTask) delete pdfRenderTasks[pageNum];

        if (myGen !== pdfRenderGeneration || mySession !== workspaceSessionToken || pdfRenderClaims[pageNum] !== claim) {
          newCanvas.width = 0;
          newCanvas.height = 0;
          return;
        }

        // Apply ChromaGuard synchronously on offscreen buffer (~2ms Uint32Array) BEFORE DOM swap — zero white flash!
        if (currentReaderSurfaceMode === 'chromaguard') {
          applyChromaGuardSync(ctx, pxW, pxH);
        }

        pdfRenderedPages[pageNum] = 'done';
        newCanvas.id = `pdf-render-canvas-${pageNum}`;
        const currentExisting = document.getElementById(`pdf-render-canvas-${pageNum}`);
        if (currentExisting && currentExisting.parentNode) {
          const oldW = currentExisting;
          currentExisting.parentNode.replaceChild(newCanvas, currentExisting);
          oldW.width = 0;
          oldW.height = 0;
        } else if (wrapper.isConnected) {
          wrapper.insertBefore(newCanvas, wrapper.firstChild);
        }
        pumpPageRenders();
        if (pageNum === pdfPageNum) finishBookWait();

        if (textLayer) {
          await renderTextLayerForPage(page, textLayer, viewport, pageNum, myGen, mySession);
        }
      } catch (err) {
        if (pdfRenderClaims[pageNum] !== claim) return; // a newer render owns this page now
        delete pdfRenderTasks[pageNum];
        if (err?.name === 'RenderingCancelledException') {
          if (myGen === pdfRenderGeneration) {
            delete pdfRenderedPages[pageNum];
          }
          return;
        }
        console.warn("Virtual page render failed:", pageNum, err);
        delete pdfRenderedPages[pageNum];
      }
    }

    function captureScrollFocalPoint(container, clientY = null) {
      if (!container) return null;
      const cRect = container.getBoundingClientRect();
      const probeY = (typeof clientY === 'number' && clientY >= cRect.top && clientY <= cRect.bottom)
        ? clientY
        : (cRect.top + cRect.height * 0.35);
      const pointerViewportOffset = probeY - cRect.top;

      let targetWrapper = null;
      const wrappers = container.querySelectorAll('.pdf-page-wrapper');
      for (let i = 0; i < wrappers.length; i++) {
        const r = wrappers[i].getBoundingClientRect();
        if (probeY >= r.top && probeY <= r.bottom) {
          targetWrapper = wrappers[i];
          break;
        }
      }
      if (!targetWrapper) {
        targetWrapper = document.getElementById(`pdf-page-wrapper-${pdfPageNum}`) || wrappers[0] || null;
      }
      if (!targetWrapper) return null;

      const wRect = targetWrapper.getBoundingClientRect();
      const pNum = Number.parseInt(targetWrapper.dataset.pageNum || targetWrapper.dataset.pageNumber || '1', 10) || 1;
      const ratio = wRect.height > 0
        ? Math.max(0, Math.min(1, (probeY - wRect.top) / wRect.height))
        : 0;
      return { pageNum: pNum, ratio, pointerViewportOffset };
    }

    function restoreScrollFocalPoint(container, focal) {
      if (!container || !focal) return;
      const wrapper = document.getElementById(`pdf-page-wrapper-${focal.pageNum}`);
      if (!wrapper) return;
      const rowOrWrap = wrapper.closest('.pdf-spread-row') || wrapper;
      const pageTop = rowOrWrap.offsetTop;
      const pageHeight = wrapper.offsetHeight;
      const desiredScrollTop = pageTop + (focal.ratio * pageHeight) - focal.pointerViewportOffset;
      container.scrollTop = Math.max(0, Math.round(desiredScrollTop));
    }

    // Scroll container layout resizing on zoom/width change
    function resizeAllPagesForZoom(focalOverride = null) {
      const container = document.getElementById('pdf-canvas-container');
      if (!container) return;

      if (isDocReaderMode) {
        if (pdfIsFitWidth || pdfIsFitHeight) {
          pdfScale = 1.0;
          updateZoomLabel();
        }
        const focal = focalOverride || captureScrollFocalPoint(container);
        container.style.setProperty('--doc-font-scale', String(pdfScale));
        restoreScrollFocalPoint(container, focal);
        return;
      }

      if (!pdfDoc) return;
      const myGen = ++pdfRenderGeneration;
      const mySession = workspaceSessionToken;
      const focal = focalOverride || captureScrollFocalPoint(container);
      
      // Cancel active renders so canvases can resize cleanly
      Object.values(pdfRenderTasks).forEach(task => {
        try { task.cancel(); } catch (_) {}
      });
      pdfRenderTasks = {};
      
      const targetPage = (!Number.isNaN(pdfPageNum) && pdfPageNum >= 1) ? pdfPageNum : 1;
      
      return pdfDoc.getPage(targetPage).then(function(samplePage) {
        if (myGen !== pdfRenderGeneration || mySession !== workspaceSessionToken) return;
        let viewport = samplePage.getViewport({ scale: 1.0 });
        pdfScale = scaleForChoice(viewport, container);
        updateZoomLabel();
        
        viewport = samplePage.getViewport({ scale: pdfScale });
        const cssW = Math.max(1, Math.round(viewport.width));
        const cssH = Math.max(1, Math.round(viewport.height));
        pdfRenderedPages = {};
        pdfRenderClaims = {};
        
        for (let p = 1; p <= pdfPageCount; p++) {
          const wrapper = document.getElementById(`pdf-page-wrapper-${p}`);
          if (wrapper) {
            wrapper.style.transform = '';
            wrapper.style.transformOrigin = '';
            wrapper.style.width = `${cssW}px`;
            wrapper.style.height = `${cssH}px`;
            wrapper.style.minHeight = `${cssH}px`;
            
            // Keep existing canvas scaled via CSS until new sharp bitmap swaps in (zero white gap)
            const existingCanvas = document.getElementById(`pdf-render-canvas-${p}`);
            if (existingCanvas) {
              existingCanvas.style.width = `${cssW}px`;
              existingCanvas.style.height = `${cssH}px`;
            }
            
            const textLayer = document.getElementById(`textLayer-${p}`);
            if (textLayer) {
              textLayer.style.width = `${cssW}px`;
              textLayer.style.height = `${cssH}px`;
              textLayer.style.setProperty('--total-scale-factor', String(viewport.scale * viewport.userUnit));
              unregisterTextLayerForSelection(textLayer);
              textLayer.innerHTML = "";
            }
            
            const highlightLayer = document.getElementById(`pdf-highlight-layer-${p}`);
            if (highlightLayer) {
              highlightLayer.style.width = `${cssW}px`;
              highlightLayer.style.height = `${cssH}px`;
              highlightLayer.innerHTML = "";
            }
            const ttsLayer = document.getElementById(`pdf-tts-layer-${p}`);
            if (ttsLayer) {
              ttsLayer.style.width = `${cssW}px`;
              ttsLayer.style.height = `${cssH}px`;
              ttsLayer.innerHTML = "";
            }
          }
        }
        
        restoreScrollFocalPoint(container, focal);
        void renderPdfPageVirtual(focal?.pageNum || targetPage);
        requestAnimationFrame(() => {
          checkVisiblePagesAndRender();
        });
      }).catch(function(err) {
        console.warn("resizeAllPagesForZoom getPage failed:", err);
      });
    }

    // On the phone the top bar lies over the pages, so a page starts below it
    function pageTopGap() {
      const bar = isMobileReaderViewport() ? document.getElementById('reader-bar') : null;
      return bar ? bar.offsetHeight + (isDocReaderMode ? 0 : 6) : 12;
    }

    function scrollToPage(pageNum, opts = {}) {
      if (pageNum < 1 || pageNum > pdfPageCount) return;
      const prevPage = pdfPageNum;
      pdfPageNum = pageNum;
      syncPageIndicatorUI();
      scheduleSaveReadingProgress(pageNum);
      if (readingPositionReady && !opts.quiet) offerWayBack(prevPage, pageNum);

      const container = document.getElementById('pdf-canvas-container');
      const wrapper = document.getElementById(`pdf-page-wrapper-${pageNum}`);
      if (wrapper && container) {
        if (pdfDoc && !pdfRenderedPages[pageNum]) {
          void renderPdfPageVirtual(pageNum);
        }
        const row = wrapper.closest('.pdf-spread-row');
        const targetTop = Math.max(0, (row || wrapper).offsetTop - pageTopGap());
        const isLargeJump = Math.abs(pageNum - prevPage) > 2;
        const reduced = typeof window.isMotionReduced === 'function' && window.isMotionReduced();
        const reachableTop = top => Math.min(top, container.scrollHeight - container.clientHeight);
        const stillMoving = pdfNavTarget !== null
          && Math.abs(container.scrollTop - reachableTop(pdfNavTargetTop)) > 4;
        holdPdfNavTarget(pageNum, targetTop);
        if (opts.instant || isLargeJump || reduced || stillMoving) {
          container.scrollTop = targetTop;
          checkVisiblePagesAndRender();
        } else {
          container.scrollTo({ top: targetTop, behavior: 'smooth' });
        }
      }
    }

    function pdfPrevPage() {
      if (pdfPageNum <= 1) return;
      if (pdfIsSpreadMode && !isMobileReaderViewport()) {
        if (pdfPageNum <= 3) {
          scrollToPage(1);
        } else {
          const target = (pdfPageNum % 2 === 0) ? (pdfPageNum - 2) : (pdfPageNum - 3);
          scrollToPage(Math.max(1, target));
        }
      } else {
        scrollToPage(pdfPageNum - 1);
      }
      hideFloatingBar();
    }

    function pdfNextPage() {
      if (pdfPageNum >= pdfPageCount) return;
      if (pdfIsSpreadMode && !isMobileReaderViewport()) {
        if (pdfPageNum === 1) {
          scrollToPage(Math.min(pdfPageCount, 2));
        } else {
          const target = (pdfPageNum % 2 === 0) ? (pdfPageNum + 2) : (pdfPageNum + 1);
          scrollToPage(Math.min(pdfPageCount, target));
        }
      } else {
        scrollToPage(pdfPageNum + 1);
      }
      hideFloatingBar();
    }

    function pdfGoToPageFromInput() {
      const input = document.getElementById('pdf-page-num');
      let val = Number.parseInt(input.value, 10);
      if (Number.isNaN(val) || val < 1) val = 1;
      if (val > pdfPageCount) val = pdfPageCount;
      scrollToPage(val);
      hideFloatingBar();
    }

    // Zoom Controls & 60fps Focal-Point Pinch / Ctrl+Wheel Engine

    function markZoomActive() {
      const container = document.getElementById('pdf-canvas-container');
      if (container) {
        container.classList.add('is-zooming');
      }
      if (zoomWillChangeTimer) clearTimeout(zoomWillChangeTimer);
      zoomWillChangeTimer = setTimeout(() => {
        const c = document.getElementById('pdf-canvas-container');
        if (c) c.classList.remove('is-zooming');
      }, 280);
    }

    function updateZoomLabel() {
      const pct = Math.round(pdfScale * 100);
      const el = document.getElementById('pdf-zoom-percent');
      if (el) el.textContent = `%${pct}`;
      setChoice(document.getElementById('pdf-fit-width-btn'), pdfIsFitWidth);
      setChoice(document.getElementById('pdf-fit-height-btn'), pdfIsFitHeight);
    }

    function pdfZoomIn() {
      markZoomActive();
      pdfIsFitWidth = false;
      pdfIsFitHeight = false;
      pdfIsComfort = false;
      pdfScale = Math.min(4.0, Math.round((pdfScale + 0.15) * 100) / 100);
      saveZoomChoice();
      updateZoomLabel();
      resizeAllPagesForZoom();
      hideFloatingBar();
    }

    function pdfZoomOut() {
      markZoomActive();
      pdfIsFitWidth = false;
      pdfIsFitHeight = false;
      pdfIsComfort = false;
      pdfScale = Math.max(0.4, Math.round((pdfScale - 0.15) * 100) / 100);
      saveZoomChoice();
      updateZoomLabel();
      resizeAllPagesForZoom();
      hideFloatingBar();
    }

    function pdfZoomReset() {
      markZoomActive();
      chooseComfort();
      saveZoomChoice();
      updateZoomLabel();
      resizeAllPagesForZoom();
      hideFloatingBar();
    }
    window.pdfZoomReset = pdfZoomReset;

    function pdfFitWidth() {
      markZoomActive();
      if (pdfIsFitWidth) {
        chooseComfort();
      } else {
        pdfIsFitWidth = true;
        pdfIsFitHeight = false;
        pdfIsComfort = false;
      }
      saveZoomChoice();
      updateZoomLabel();
      resizeAllPagesForZoom();
      hideFloatingBar();
    }

    function pdfFitHeight() {
      markZoomActive();
      if (pdfIsFitHeight) {
        chooseComfort();
      } else {
        pdfIsFitHeight = true;
        pdfIsFitWidth = false;
        pdfIsComfort = false;
      }
      saveZoomChoice();
      updateZoomLabel();
      resizeAllPagesForZoom();
      hideFloatingBar();
    }

    // Smooth 60fps Ctrl+Wheel & Trackpad Pinch Zoom (GPU preview during gesture + sharp PDF commit on settle)
    document.addEventListener('wheel', function(e) {
      if (!e.ctrlKey && !e.metaKey) return;
      const container = document.getElementById('pdf-canvas-container');
      if (!container?.contains(e.target)) return;
      e.preventDefault();
      if (!pdfDoc && !isDocReaderMode) return;

      markZoomActive();
      hideFloatingBar();
      pdfIsFitWidth = false;
      pdfIsFitHeight = false;
      pdfIsComfort = false;

      if (!wheelFocalState) {
        wheelFocalState = captureScrollFocalPoint(container, e.clientY);
        wheelBaseScale = pdfScale;
      }

      const sensitivity = e.deltaMode === 1 ? 0.045 : 0.0028;
      const nextScale = Math.max(0.4, Math.min(4.0, pdfScale * Math.exp(-e.deltaY * sensitivity)));
      pdfScale = Math.round(nextScale * 1000) / 1000;
      updateZoomLabel();

      if (isDocReaderMode) {
        container.style.setProperty('--doc-font-scale', String(pdfScale));
        restoreScrollFocalPoint(container, wheelFocalState);
      } else if (wheelBaseScale && wheelBaseScale > 0) {
        const previewRatio = pdfScale / wheelBaseScale;
        const activeWrap = document.getElementById(`pdf-page-wrapper-${wheelFocalState?.pageNum || pdfPageNum}`);
        if (activeWrap) {
          activeWrap.style.transformOrigin = `50% ${Math.round((wheelFocalState?.ratio || 0.35) * 100)}%`;
          activeWrap.style.transform = `scale(${previewRatio.toFixed(4)})`;
        }
      }

      if (wheelZoomCommitTimer) clearTimeout(wheelZoomCommitTimer);
      wheelZoomCommitTimer = setTimeout(() => {
        const committedFocal = wheelFocalState;
        wheelFocalState = null;
        wheelBaseScale = null;
        wheelZoomCommitTimer = null;
        saveZoomChoice();
        if (!isDocReaderMode) {
          resizeAllPagesForZoom(committedFocal);
        }
      }, 110);
    }, { passive: false });

    function onPdfContainerScroll() {
      hideFloatingBar();
      const fnPop = document.getElementById('epub-footnote-popover');
      if (fnPop?.classList.contains('visible')) {
        fnPop.classList.remove('visible');
        fnPop.setAttribute('aria-hidden', 'true');
      }
      if (pdfNavTarget !== null) armPdfNavRelease();
      if (readingPositionReady && !readingPositionTimer) {
        readingPositionTimer = setTimeout(storeReadingPosition, 400);
      }
      if (scrollRaf) return;
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = 0;
        checkVisiblePagesAndRender();
      });
    }

    window.addEventListener('resize', () => {
      const readerEl = document.getElementById('workspace-reader');
      if (readerEl?.classList.contains('open')) {
        placeReaderTools();
        syncReaderDim();
      }
      if (resizeSpreadTimer) clearTimeout(resizeSpreadTimer);
      resizeSpreadTimer = setTimeout(() => {
        if (!activeWorkspaceBook) return;
        if ((pdfDoc || isDocReaderMode) && pdfPageCount > 0 && pdfIsSpreadMode) {
          applySpreadLayout();
        }
        if (pdfDoc && (pdfIsFitWidth || pdfIsFitHeight || pdfIsComfort)) {
          resizeAllPagesForZoom();
        }
      }, 180);
    });

    function switchTocDrawerTab(tabName) {
      activeNavDrawerTab = ['outline', 'thumbs', 'bookmarks'].includes(tabName) ? tabName : 'outline';
      const tabs = {
        outline: { btn: 'toc-tab-outline', pane: 'pdf-toc-list' },
        thumbs: { btn: 'toc-tab-thumbs', pane: 'pdf-thumbs-list' },
        bookmarks: { btn: 'toc-tab-bookmarks', pane: 'pdf-bookmarks-list' }
      };
      Object.entries(tabs).forEach(([key, cfg]) => {
        const b = document.getElementById(cfg.btn);
        const p = document.getElementById(cfg.pane);
        const isActive = key === activeNavDrawerTab;
        if (b) {
          b.classList.toggle('active', isActive);
          b.setAttribute('aria-selected', String(isActive));
        }
        if (p) {
          p.style.display = isActive ? (key === 'thumbs' ? 'grid' : 'flex') : 'none';
        }
      });
      if (activeNavDrawerTab === 'thumbs') {
        buildThumbnailsGrid();
      } else if (activeNavDrawerTab === 'bookmarks') {
        renderBookmarksList();
      }
    }
    window.switchTocDrawerTab = switchTocDrawerTab;

    function buildThumbnailsGrid() {
      const grid = document.getElementById('pdf-thumbs-list');
      if (!grid) return;
      if (!activeWorkspaceBook || pdfPageCount <= 0) {
        grid.innerHTML = '<div class="pdf-notes-empty" style="grid-column:1/-1;">Kitap açılınca sayfaların küçük resimleri burada görünür.</div>';
        return;
      }
      const targetKey = `${activeWorkspaceBook.hash}:${pdfPageCount}`;
      if (grid.dataset.builtForHash === targetKey && grid.children.length > 0) {
        grid.querySelectorAll('.pdf-thumb-card.active').forEach(el => el.classList.remove('active'));
        const curEl = grid.querySelector(`.pdf-thumb-card[data-thumb-page="${pdfPageNum}"]`);
        if (curEl) {
          curEl.classList.add('active');
          curEl.scrollIntoView({ block: 'nearest' });
        }
        return;
      }

      if (thumbLazyObserver) {
        try { thumbLazyObserver.disconnect(); } catch (_) {}
        thumbLazyObserver = null;
      }

      grid.innerHTML = '';
      grid.dataset.builtForHash = targetKey;
      const frag = document.createDocumentFragment();

      for (let p = 1; p <= pdfPageCount; p++) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'pdf-thumb-card' + (p === pdfPageNum ? ' active' : '');
        card.dataset.thumbPage = String(p);
        if (isDocReaderMode && docReaderPages[p - 1]) {
          const pgObj = docReaderPages[p - 1];
          const previewTxt = esc(String(pgObj.text || '').slice(0, 85));
          card.innerHTML = `
            <div class="pdf-thumb-doc-mini">
              <div class="thumb-doc-title">${esc(pgObj.title || `Bölüm`)}</div>
              <div class="thumb-doc-lines">${previewTxt}</div>
            </div>
            <span class="pdf-thumb-num">${p}</span>
          `;
        } else {
          card.innerHTML = `
            <div class="pdf-thumb-frame">
              <span class="pdf-thumb-placeholder">${p}</span>
            </div>
            <span class="pdf-thumb-num">${p}</span>
          `;
        }
        card.addEventListener('click', () => {
          jumpToPdfPage(p);
          closeSideOnPhone();
        });
        frag.appendChild(card);
      }
      grid.appendChild(frag);

      if (pdfDoc && typeof IntersectionObserver === 'function') {
        const mySession = workspaceSessionToken;
        thumbLazyObserver = new IntersectionObserver((entries) => {
          entries.forEach(entry => {
            if (!entry.isIntersecting) return;
            const cardEl = entry.target;
            if (cardEl.dataset.rendered === '1') return;
            cardEl.dataset.rendered = '1';
            const pNo = Number.parseInt(cardEl.dataset.thumbPage || '1', 10);
            if (!pdfDoc || Number.isNaN(pNo)) return;
            pdfDoc.getPage(pNo).then(page => {
              if (mySession !== workspaceSessionToken) return;
              const vp = page.getViewport({ scale: 0.22 });
              const cv = document.createElement('canvas');
              cv.className = 'pdf-thumb-canvas';
              cv.width = Math.max(1, Math.round(vp.width));
              cv.height = Math.max(1, Math.round(vp.height));
              return page.render({ canvas: cv, viewport: vp }).promise.then(() => {
                if (mySession !== workspaceSessionToken) return;
                const frame = cardEl.querySelector('.pdf-thumb-frame');
                if (frame) {
                  frame.innerHTML = '';
                  frame.appendChild(cv);
                }
              });
            }).catch(() => {});
          });
        }, { root: grid, rootMargin: '200px 0px' });

        grid.querySelectorAll('.pdf-thumb-card').forEach(el => thumbLazyObserver.observe(el));
      }
    }
    window.buildThumbnailsGrid = buildThumbnailsGrid;

    function syncPageBookmarkRibbons() {
      const container = document.getElementById('pdf-canvas-container');
      if (!container) return;
      container.querySelectorAll('.page-bookmark-ribbon').forEach(el => el.remove());
      pdfBookmarksMap.forEach((label, pNo) => {
        const wrap = document.getElementById(`pdf-page-wrapper-${pNo}`);
        if (wrap) {
          const rib = document.createElement('div');
          rib.className = 'page-bookmark-ribbon';
          rib.title = label || `Yer imi, sayfa ${pNo}`;
          wrap.appendChild(rib);
        }
      });
    }
    window.syncPageBookmarkRibbons = syncPageBookmarkRibbons;

    function renderBookmarksList() {
      const listEl = document.getElementById('pdf-bookmarks-list');
      if (!listEl) return;
      if (pdfBookmarksMap.size === 0) {
        listEl.innerHTML = '<div class="pdf-notes-empty">Yer imi koyduğun sayfalar burada listelenir. Okurken üstteki yer imi simgesine ya da B tuşuna bas.</div>';
        return;
      }
      const sorted = [...pdfBookmarksMap.entries()].sort((a, b) => a[0] - b[0]);
      listEl.innerHTML = '';
      sorted.forEach(([pNo, label]) => {
        const row = document.createElement('div');
        row.className = 'pdf-bookmark-row';
        row.innerHTML = `
          <button type="button" class="pdf-toc-item bookmark-jump-btn">
            <span>${esc(label || `Sayfa ${pNo}`)}</span>
            <span class="toc-page">${pNo}</span>
          </button>
          <button type="button" class="bookmark-del-btn" aria-label="${pNo}. sayfadaki yer imini kaldır" title="Kaldır">${iconHtml('cop')}</button>
        `;
        row.querySelector('.bookmark-jump-btn')?.addEventListener('click', () => {
          jumpToPdfPage(pNo);
          closeSideOnPhone();
        });
        row.querySelector('.bookmark-del-btn')?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          void removeBookmarkAtPage(pNo);
        });
        listEl.appendChild(row);
      });
    }
    window.renderBookmarksList = renderBookmarksList;

    async function loadBookBookmarks(bookHash, mySession) {
      if (!bookHash) return;
      try {
        const res = await apiFetch(`/api/books/${encodeURIComponent(bookHash)}/bookmarks`);
        if (mySession !== undefined && mySession !== workspaceSessionToken) return;
        const data = res?.ok ? await res.json() : null;
        pdfBookmarksMap.clear();
        if (Array.isArray(data?.bookmarks)) {
          data.bookmarks.forEach(b => {
            const p = Number.parseInt(b.sayfa_no, 10);
            if (!Number.isNaN(p) && p >= 1) {
              pdfBookmarksMap.set(p, b.etiket || `Sayfa ${p}`);
            }
          });
        }
        syncPageIndicatorUI();
        syncPageBookmarkRibbons();
        renderBookmarksList();
      } catch (e) {
        console.debug('Bookmarks load warning:', e);
      }
    }

    async function toggleCurrentPageBookmark() {
      if (!activeWorkspaceBook?.hash || !pdfPageNum) return;
      const targetPage = pdfPageNum;
      try {
        const res = await apiFetch(`/api/books/${encodeURIComponent(activeWorkspaceBook.hash)}/bookmarks`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sayfa_no: targetPage, toggle: true })
        });
        const data = res?.ok ? await res.json() : null;
        if (!data) throw new Error(`HTTP ${res?.status}`);
        if (data.bookmarked) {
          pdfBookmarksMap.set(targetPage, data.etiket || `Sayfa ${targetPage}`);
          showToast(`${targetPage}. sayfaya yer imi kondu.`, 'success', 2000);
        } else {
          pdfBookmarksMap.delete(targetPage);
          showToast(`${targetPage}. sayfadaki yer imi kaldırıldı.`, 'info', 2000);
        }
        syncPageIndicatorUI();
        syncPageBookmarkRibbons();
        renderBookmarksList();
      } catch (_err) {
        if (!(await noteServerLost())) showToast('Yer imi kaydedilemedi. Yeniden dene.', 'error');
      }
    }
    window.toggleCurrentPageBookmark = toggleCurrentPageBookmark;

    async function removeBookmarkAtPage(pageNum) {
      if (!activeWorkspaceBook?.hash) return;
      try {
        await apiFetch(`/api/books/${encodeURIComponent(activeWorkspaceBook.hash)}/bookmarks/${pageNum}`, {
          method: 'DELETE'
        });
        pdfBookmarksMap.delete(pageNum);
        syncPageIndicatorUI();
        syncPageBookmarkRibbons();
        renderBookmarksList();
      } catch (_err) {}
    }
    window.removeBookmarkAtPage = removeBookmarkAtPage;

    const NO_CHAPTERS = '<p class="pdf-notes-empty">Bu kitabın dosyasında bölüm listesi yok. Sayfalar sekmesinden göz atabilirsin.</p>';
    const SCAN_LABEL = 'Taranmış kitap: aranabilir yap';

    async function triggerCurrentBookOcrIndex() {
      const hash = activeWorkspaceBook?.hash;
      if (!hash) return;
      const mySession = workspaceSessionToken;
      const setLabel = (label) => {
        pdfOcrIndexLabel = label;
        const pillTxt = document.getElementById('pdf-ocr-status-text');
        if (pillTxt) pillTxt.textContent = label || SCAN_LABEL;
      };
      try {
        const res = await apiFetch(`/api/books/${encodeURIComponent(hash)}/ocr-index`, { method: 'POST' });
        if (!res?.ok) throw new Error(`HTTP ${res?.status}`);
        const { task_id: taskId } = await res.json();
        if (mySession !== workspaceSessionToken) return;
        setLabel('Sayfalar okunuyor…');
        showToast('Taranmış sayfalar arka planda okunuyor. Bu sırada okumaya devam edebilirsin.', 'info');
        if (typeof fetchTasksFromAPI === 'function') void fetchTasksFromAPI();

        while (mySession === workspaceSessionToken) {
          await new Promise(resolve => setTimeout(resolve, 2500));
          if (mySession !== workspaceSessionToken) return;
          const taskRes = await apiFetch(`/api/tasks/${encodeURIComponent(taskId)}`);
          if (mySession !== workspaceSessionToken) return;
          if (taskRes?.status === 404) return setLabel('');
          const task = taskRes?.ok ? await taskRes.json() : null;
          if (!task) continue;
          if (task.status === 'success') {
            setLabel('Kitap artık aranabilir');
            showToast(task.log_message || 'Kitap artık aranabilir.', 'success');
            return;
          }
          if (task.status === 'error') {
            setLabel('');
            showToast(task.log_message || 'Sayfalar okunamadı.', 'error');
            return;
          }
          setLabel(`Sayfalar okunuyor, %${Math.round(task.percentage || 0)}`);
        }
      } catch (err) {
        console.warn('OCR indeksleme başlatılamadı:', err);
        if (mySession !== workspaceSessionToken) return;
        setLabel('');
        showToast('Sayfaların okunması başlatılamadı.', 'error');
      }
    }
    window.triggerCurrentBookOcrIndex = triggerCurrentBookOcrIndex;

    // ─── EPUB / TXT Typography Controls & Inline Footnote Popover ────────────
    function setChoice(btn, on) {
      btn?.classList.toggle('active', on);
      btn?.setAttribute('aria-pressed', String(on));
    }

    function applyDocTypographyPrefs() {
      const container = document.getElementById('pdf-canvas-container');
      const fontMap = {
        serif: "'Newsreader', Georgia, serif",
        sans: "'Geist', 'Segoe UI', sans-serif",
        classic: "Georgia, 'Times New Roman', serif",
        accessible: "Verdana, 'Segoe UI', sans-serif"
      };
      const familyCss = fontMap[docTypographyPrefs.font] || fontMap.serif;
      if (container) {
        container.style.setProperty('--doc-font-family', familyCss);
        container.style.setProperty('--doc-line-height', String(docTypographyPrefs.lineHeight || '1.68'));
        container.style.setProperty('--doc-max-width', String(docTypographyPrefs.maxWidth || '740px'));
        container.style.setProperty('--doc-letter-spacing', docTypographyPrefs.font === 'accessible' ? '0.025em' : 'normal');
      }
      document.querySelectorAll('[data-typo-font]').forEach(btn => {
        setChoice(btn, btn.dataset.typoFont === docTypographyPrefs.font);
      });
      document.querySelectorAll('[data-typo-lh]').forEach(btn => {
        setChoice(btn, btn.dataset.typoLh === String(docTypographyPrefs.lineHeight));
      });
      document.querySelectorAll('[data-typo-mw]').forEach(btn => {
        setChoice(btn, btn.dataset.typoMw === String(docTypographyPrefs.maxWidth));
      });
    }
    window.applyDocTypographyPrefs = applyDocTypographyPrefs;

    function setDocTypography(key, val) {
      const container = document.getElementById('pdf-canvas-container');
      const focal = captureScrollFocalPoint(container);
      docTypographyPrefs[key] = val;
      try {
        localStorage.setItem('doc_reader_typography', JSON.stringify(docTypographyPrefs));
      } catch (_e) {}
      applyDocTypographyPrefs();
      if (isDocReaderMode) restoreScrollFocalPoint(container, focal);
    }
    window.setDocTypography = setDocTypography;

    function showEpubFootnotePopover(btnEl) {
      const pop = document.getElementById('epub-footnote-popover');
      if (!pop || !btnEl) return;
      const fnId = btnEl.dataset.fnId || '';
      const fnLabel = btnEl.dataset.fnLabel || '*';
      let bodyTxt = '';
      try { bodyTxt = decodeURIComponent(btnEl.dataset.fnBody || ''); } catch (_e) {}
      if (!bodyTxt && fnId && epubFootnotesMap[fnId]) {
        bodyTxt = epubFootnotesMap[fnId];
      }
      if (!bodyTxt) return;

      pop.innerHTML = `
        <div class="cite-popover-header">
          <span class="cite-popover-badge">Dipnot [${esc(fnLabel)}]</span>
          <button type="button" class="cite-popover-jump-btn" onclick="document.getElementById('epub-footnote-popover')?.classList.remove('visible')">Kapat</button>
        </div>
        <blockquote class="cite-popover-quote">${esc(bodyTxt)}</blockquote>
      `;
      pop.classList.add('visible');
      pop.setAttribute('aria-hidden', 'false');

      const r = btnEl.getBoundingClientRect();
      const popRect = pop.getBoundingClientRect();
      const pw = popRect.width || 300;
      const ph = popRect.height || 120;
      const left = Math.max(10, Math.min(r.left - pw / 2 + r.width / 2, window.innerWidth - pw - 10));
      const top = (r.top - ph - 10 >= 10) ? (r.top - ph - 10) : Math.min(window.innerHeight - ph - 10, r.bottom + 10);
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(top)}px`;
    }

    document.addEventListener('click', (e) => {
      const fnBtn = e.target?.closest?.('.epub-footnote-ref');
      if (fnBtn) {
        e.preventDefault();
        e.stopPropagation();
        showEpubFootnotePopover(fnBtn);
        return;
      }
      const fnPop = document.getElementById('epub-footnote-popover');
      if (fnPop?.classList.contains('visible') && !fnPop.contains(e.target)) {
        fnPop.classList.remove('visible');
        fnPop.setAttribute('aria-hidden', 'true');
      }
    });

    async function fetchSynthesizedTocFallback(tocList) {
      try {
        if (activeWorkspaceBook?.hash) {
          const res = await apiFetch(`/api/books/${activeWorkspaceBook.hash}/toc`);
          if (res.ok) {
            const data = await res.json();
            if (data.items && data.items.length > 0) {
              renderSynthesizedToc(data.items);
              return true;
            }
          }
        }
      } catch (e) {
        console.debug('TOC fallback fetch warning:', e);
      }
      tocList.innerHTML = NO_CHAPTERS;
      return false;
    }

    async function loadPdfOutline(pdf) {
      const tocList = document.getElementById('pdf-toc-list');
      if (!tocList) return;
      try {
        const outline = await pdf.getOutline();
        if (!outline || outline.length === 0) {
          tocList.innerHTML = '<p class="pdf-notes-empty">Başlıklar aranıyor…</p>';
          await fetchSynthesizedTocFallback(tocList);
          return;
        }
        tocList.innerHTML = '';
        
        function appendItems(items, level = 0) {
          for (const item of items) {
            const div = document.createElement('button');
            div.type = 'button';
            div.className = `pdf-toc-item level-${Math.min(level, 2)}`;
            div.innerHTML = `<span>${esc(item.title)}</span>`;
            
            div.addEventListener('click', async () => {
              try {
                let dest = item.dest;
                if (typeof dest === 'string') {
                  dest = await pdf.getDestination(dest);
                }
                if (dest && Array.isArray(dest)) {
                  const pageRef = dest[0];
                  const pageIdx = typeof pageRef === 'number'
                    ? pageRef
                    : await pdf.getPageIndex(pageRef);
                  jumpToPdfPage(pageIdx + 1);
                  closeSideOnPhone();
                }
              } catch (e) {
                console.error('TOC atlama hatası:', e);
              }
            });
            tocList.appendChild(div);
            if (item.items && item.items.length > 0) {
              appendItems(item.items, level + 1);
            }
          }
        }
        appendItems(outline, 0);
      } catch (err) {
        // İsteğe bağlı / sessiz hata toleransı: İçindekiler tablosu okunamadığında boş durum mesajı gösterilir
        console.debug('loadPdfOutline hatası:', err);
        tocList.innerHTML = '<div class="pdf-notes-empty">İçindekiler tablosu okunamadı.</div>';
      }
    }

    function renderSynthesizedToc(items) {
      const tocList = document.getElementById('pdf-toc-list');
      if (!tocList) return;
      tocList.innerHTML = '';
      items.forEach(it => {
        const div = document.createElement('button');
        div.type = 'button';
        div.className = `pdf-toc-item level-${Math.min(it.level || 1, 2)}`;
        const page = it.target_page || it.page_number;
        div.dataset.page = page;
        div.innerHTML = `<span>${esc(it.title)}</span><span class="toc-page">${esc(it.page_number)}</span>`;
        div.addEventListener('click', () => {
          jumpToPdfPage(page);
          closeSideOnPhone();
        });
        tocList.appendChild(div);
      });
    }
    window.renderSynthesizedToc = renderSynthesizedToc;

    const _CHROMA_LITTLE_ENDIAN = (() => {
      try {
        const buf = new ArrayBuffer(4);
        new Uint32Array(buf)[0] = 0x0a0b0c0d;
        return new Uint8Array(buf)[0] === 0x0d;
      } catch (_) {
        return true;
      }
    })();

    // Sepia and e-ink modes use zero-overhead GPU CSS filters via [data-surface-mode].
    // ChromaGuard uses a ~2ms 32-bit integer pass on the offscreen canvas BEFORE DOM insertion (zero white flash, colored figures preserved).
    function applyChromaGuardBuffer(imgData) {
      const data = imgData.data;
      if (_CHROMA_LITTLE_ENDIAN && imgData.data.buffer && (imgData.data.byteOffset % 4 === 0)) {
        const u32 = new Uint32Array(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength >> 2);
        const count = u32.length;
        const paperDarkBase = (0x1b << 16) | (0x1f << 8) | 0x21; // #211f1b, the night page colour
        let prevOrigLum = 255;
        let prev2OrigLum = 255;
        for (let i = 0; i < count; i++) {
          const px = u32[i];
          const r = px & 0xFF;
          const g = (px >> 8) & 0xFF;
          const b = (px >> 16) & 0xFF;
          const a = px & 0xFF000000;

          // Fast path: pure/near-white paper background (~80% of book pixels) -> 1 bitwise op
          if (r >= 246 && g >= 246 && b >= 246) {
            prev2OrigLum = prevOrigLum;
            prevOrigLum = 255;
            u32[i] = a | paperDarkBase;
            continue;
          }

          const lum = (r * 77 + g * 150 + b * 29) >> 8;
          const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
          const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);

          // Distinguish ClearType LCD subpixel glyph anti-aliasing (1-2px transition between white paper & dark ink)
          // from genuine chromatic illustrations, diagrams, covers & photos
          if ((maxC - minC) > 36) {
            let next1Lum = 255;
            let next2Lum = 255;
            if (i + 1 < count) {
              const p1 = u32[i + 1];
              next1Lum = ((p1 & 0xFF) * 77 + ((p1 >> 8) & 0xFF) * 150 + ((p1 >> 16) & 0xFF) * 29) >> 8;
            }
            if (i + 2 < count) {
              const p2 = u32[i + 2];
              next2Lum = ((p2 & 0xFF) * 77 + ((p2 >> 8) & 0xFF) * 150 + ((p2 >> 16) & 0xFF) * 29) >> 8;
            }
            const nearPaper = prevOrigLum >= 235 || prev2OrigLum >= 235 || next1Lum >= 235 || next2Lum >= 235;
            const nearInk = lum <= 135 || prevOrigLum <= 135 || prev2OrigLum <= 135 || next1Lum <= 135 || next2Lum <= 135;
            if (!(nearPaper && nearInk)) {
              prev2OrigLum = prevOrigLum;
              prevOrigLum = lum;
              continue;
            }
          }

          prev2OrigLum = prevOrigLum;
          prevOrigLum = lum;
          const inv = 255 - lum;
          const nr = 32 + ((inv * 190) >> 8);
          const ng = 33 + ((inv * 186) >> 8);
          const nb = 31 + ((inv * 178) >> 8);
          u32[i] = a | (nb << 16) | (ng << 8) | nr;
        }
        return;
      }

      // Big-endian fallback
      const len = data.length;
      for (let i = 0; i < len; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        if ((maxC - minC) > 28) continue;
        const inv = 255 - ((r * 77 + g * 150 + b * 29) >> 8);
        data[i] = 32 + ((inv * 190) >> 8);
        data[i + 1] = 33 + ((inv * 186) >> 8);
        data[i + 2] = 31 + ((inv * 178) >> 8);
      }
    }

    function applyChromaGuardSync(ctx, w, h) {
      if (!ctx || !w || !h) return;
      try {
        const imgData = ctx.getImageData(0, 0, w, h);
        applyChromaGuardBuffer(imgData);
        ctx.putImageData(imgData, 0, 0);
      } catch (e) {
        console.debug('ChromaGuard pixel transform warning:', e);
      }
    }

    function applyChromaGuard(canvas, mode) {
      if (!canvas || mode !== 'chromaguard') return;
      const ctx = canvas.getContext('2d');
      if (ctx) applyChromaGuardSync(ctx, canvas.width, canvas.height);
    }
    window.applyChromaGuard = applyChromaGuard;

    // Until the reader picks a page colour, the night page comes with the dark theme
    function currentSurface() {
      let saved = null;
      try {
        saved = localStorage.getItem('pdf_reader_surface_mode');
      } catch (_e) {}
      if (READER_SURFACES.includes(saved)) return saved;
      return document.documentElement.dataset.theme === 'dark' ? 'chromaguard' : 'normal';
    }

    function paintReaderSurface(mode) {
      currentReaderSurfaceMode = mode;
      const reader = document.getElementById('workspace-reader');
      if (reader) reader.dataset.surfaceMode = mode;
      document.querySelectorAll('#reader-surface-group .surface-btn').forEach(btn => {
        setChoice(btn, btn.id === `btn-surface-${mode}`);
      });
    }

    function setReaderSurfaceMode(mode) {
      const prevMode = currentReaderSurfaceMode;
      try {
        localStorage.setItem('pdf_reader_surface_mode', mode);
      } catch (e) {}
      paintReaderSurface(mode);

      // EPUB/TXT structured sheets and normal/sepia/eink switches are styled purely via CSS in 0ms!
      if (isDocReaderMode) {
        return;
      }
      const requiresReRender = (prevMode === 'chromaguard' && mode !== 'chromaguard') || (mode === 'chromaguard' && prevMode !== 'chromaguard');
      if (!requiresReRender) {
        return;
      }

      ++pdfRenderGeneration;
      Object.values(pdfRenderTasks).forEach(task => {
        try { task.cancel(); } catch (_) {}
      });
      pdfRenderTasks = {};

      pdfRenderedPages = {};
      checkVisiblePagesAndRender();
    }
    window.setReaderSurfaceMode = setReaderSurfaceMode;

    if (typeof window !== 'undefined' && window.matchMedia) {
      const setupDprWatcher = () => {
        const dpr = window.devicePixelRatio || 1;
        const mq = window.matchMedia(`(resolution: ${dpr}dppx)`);
        mq.addEventListener('change', () => {
          if (activeWorkspaceBook && pdfDoc) {
            ++pdfRenderGeneration;
            Object.keys(pdfRenderedPages).forEach(p => cleanupOffscreenPage(Number(p)));
            checkVisiblePagesAndRender();
          }
          setupDprWatcher();
        }, { once: true });
      };
      setupDprWatcher();
    }

    window.pdfPrevPage = pdfPrevPage;
    window.pdfNextPage = pdfNextPage;
    window.pdfGoToPageFromInput = pdfGoToPageFromInput;
    window.pdfZoomIn = pdfZoomIn;
    window.pdfZoomOut = pdfZoomOut;
    window.pdfFitWidth = pdfFitWidth;
    window.pdfFitHeight = pdfFitHeight;
    window.onPdfContainerScroll = onPdfContainerScroll;
