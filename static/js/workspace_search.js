/* ════════════════════════════════════════════════════════════════════════════════
 * workspace_search.js — Turkish-Aware Cross-Span In-Document Search Engine (Ctrl+F)
 * ════════════════════════════════════════════════════════════════════════════════ */

    function togglePdfSearch(forceOpen, { focus = true } = {}) {
      const searchBar = document.getElementById('pdf-search-bar');
      const toggleBtn = document.getElementById('pdf-search-btn');
      const input = document.getElementById('pdf-search-input');
      if (!searchBar) return;

      const isHidden = searchBar.style.display === 'none' || !searchBar.style.display || searchBar.classList.contains('closing');
      const shouldOpen = (forceOpen !== undefined) ? forceOpen : isHidden;
      if (shouldOpen) {
        closeReaderPops();
        if (document.activeElement instanceof HTMLElement && !searchBar.contains(document.activeElement)) {
          _pdfSearchTriggerEl = document.activeElement;
        } else {
          _pdfSearchTriggerEl = toggleBtn;
        }
        toggleBtn?.classList.add('active');
        toggleBtn?.setAttribute('aria-expanded', 'true');
        isPdfSearchOpen = true;
        if (window.Motion && typeof window.Motion.enter === 'function') {
          void window.Motion.enter(searchBar, {
            className: '',
            showDisplay: 'block',
            origin: 'top right',
            cleanExitClass: 'closing',
            focusEl: focus ? input : null
          });
          if (focus) requestAnimationFrame(() => input?.select());
        } else {
          searchBar.classList.remove('closing');
          searchBar.style.display = 'block';
          if (focus) requestAnimationFrame(() => {
            input?.focus({ preventScroll: true });
            input?.select();
          });
        }
      } else {
        closePdfSearch({ restoreFocus: true });
      }
    }

    // Kitaplık aramasından gelindi: aranan kelime sayfada işaretli olsun. words: önce yazılanın tamamı, sonra geçen kelime
    async function findWordsFromLibrary(words) {
      const session = workspaceSessionToken;
      const input = document.getElementById('pdf-search-input');
      if (!input) return;
      togglePdfSearch(true, { focus: false });
      for (const word of words) {
        input.value = word;
        const clearBtn = document.getElementById('pdf-search-clear-btn');
        if (clearBtn) clearBtn.style.display = 'flex';
        await executePdfSearch(word);
        if (session !== workspaceSessionToken || input.value !== word) return;
        if (pdfSearchResults.length) return;
      }
      closePdfSearch();
    }

    function closePdfSearch(opts = {}) {
      const searchBar = document.getElementById('pdf-search-bar');
      const toggleBtn = document.getElementById('pdf-search-btn');
      const drawer = document.getElementById('pdf-search-results-drawer');
      const listBtn = document.getElementById('pdf-search-list-btn');

      toggleBtn?.classList.remove('active');
      toggleBtn?.setAttribute('aria-expanded', 'false');
      listBtn?.classList.remove('active');
      listBtn?.setAttribute('aria-expanded', 'false');
      isPdfSearchOpen = false;
      isPdfSearchDrawerOpen = false;
      clearPdfSearch(true); // clear visual highlights

      const restoreFocus = () => {
        if (opts.restoreFocus) {
          const target = (_pdfSearchTriggerEl && _pdfSearchTriggerEl.isConnected) ? _pdfSearchTriggerEl : toggleBtn;
          if (target && typeof target.focus === 'function') {
            target.focus({ preventScroll: true });
          }
        }
      };

      if (drawer) {
        drawer.classList.remove('m-enter', 'm-exit');
        drawer.style.display = 'none';
      }

      if (searchBar && searchBar.style.display !== 'none' && !searchBar.classList.contains('closing')) {
        if (window.Motion && typeof window.Motion.exit === 'function') {
          void window.Motion.exit(searchBar, {
            className: 'closing',
            hideDisplay: true,
            afterFn: restoreFocus
          });
        } else {
          searchBar.style.display = 'none';
          restoreFocus();
        }
      } else {
        if (searchBar) searchBar.style.display = 'none';
        restoreFocus();
      }
    }

    function clearPdfSearch(onlyClearHighlights) {
      const input = document.getElementById('pdf-search-input');
      const clearBtn = document.getElementById('pdf-search-clear-btn');
      const counter = document.getElementById('pdf-search-counter');
      const prevBtn = document.getElementById('pdf-search-prev-btn');
      const nextBtn = document.getElementById('pdf-search-next-btn');
      const drawer = document.getElementById('pdf-search-results-drawer');
      const listBtn = document.getElementById('pdf-search-list-btn');

      if (!onlyClearHighlights && input) {
        input.value = "";
      }
      if (clearBtn) clearBtn.style.display = 'none';
      if (counter) {
        counter.textContent = '0 / 0';
        counter.classList.remove('has-matches');
      }
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      if (drawer) drawer.style.display = 'none';
      listBtn?.classList.remove('active');
      isPdfSearchDrawerOpen = false;

      pdfSearchQuery = "";
      pdfSearchResults = [];
      pdfSearchCurrentMatchIdx = -1;
      pdfSearchPageMatchesCount = {};
      ++pdfSearchToken; // Invalidate any running background page scans

      // Remove all search highlight elements across all rendered highlight layers
      document.querySelectorAll('.pdf-search-highlight').forEach(el => el.remove());
    }

    function togglePdfSearchResultsDrawer() {
      const drawer = document.getElementById('pdf-search-results-drawer');
      const listBtn = document.getElementById('pdf-search-list-btn');
      if (!drawer) return;
      isPdfSearchDrawerOpen = !isPdfSearchDrawerOpen;
      listBtn?.setAttribute('aria-expanded', String(isPdfSearchDrawerOpen));
      if (isPdfSearchDrawerOpen) {
        listBtn?.classList.add('active');
        if (window.Motion && typeof window.Motion.enter === 'function') {
          void window.Motion.enter(drawer, {
            className: 'm-enter',
            showDisplay: 'block',
            origin: 'top center',
            cleanExitClass: 'm-exit'
          });
        } else {
          drawer.style.display = 'block';
        }
      } else {
        listBtn?.classList.remove('active');
        if (window.Motion && typeof window.Motion.exit === 'function') {
          void window.Motion.exit(drawer, {
            className: 'm-exit',
            hideDisplay: true
          });
        } else {
          drawer.style.display = 'none';
        }
      }
    }

    function onPdfSearchInput(val) {
      const clearBtn = document.getElementById('pdf-search-clear-btn');
      if (clearBtn) clearBtn.style.display = val.length > 0 ? 'flex' : 'none';

      if (pdfSearchDebounceTimer) {
        clearTimeout(pdfSearchDebounceTimer);
      }
      pdfSearchDebounceTimer = setTimeout(() => {
        void executePdfSearch(val.trim());
      }, 250);
    }

    function onPdfSearchKeydown(e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (e.shiftKey) {
          pdfSearchPrev();
        } else {
          pdfSearchNext();
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closePdfSearch({ restoreFocus: true });
      }
    }

    function foldTrChar(ch) {
      if (ch === 'İ' || ch === 'i') return 'i';
      if (ch === 'I' || ch === 'ı') return 'ı';
      const lower = ch.toLowerCase();
      return lower.length === 1 ? lower : ch;
    }

    // PDF'te satır sonunda bölünen kelime ("becer- idir") tek kelime olarak aranır
    function endsWithSplitWord(chars, next) {
      const n = chars.length;
      return !isDocReaderMode && n > 2 && chars[n - 1] === ' ' && /[-\u00AD\u2010]/.test(chars[n - 2])
        && /\p{L}/u.test(chars[n - 3]) && /\p{Ll}/u.test(next);
    }

    // EPUB'da kelimenin içindeki görünmez hece ayırıcı aramada yok sayılır
    function isHiddenHyphen(ch) {
      return isDocReaderMode && ch === '\u00AD';
    }

    function normalizeSearchString(raw) {
      if (!raw) return { rawNorm: '', folded: '' };
      const nfc = String(raw).normalize('NFC');
      const rawOut = [];
      const foldOut = [];
      for (let i = 0; i < nfc.length; i++) {
        const ch = nfc[i];
        if (isHiddenHyphen(ch)) continue;
        if (/\s/.test(ch)) {
          if (foldOut.length > 0 && foldOut[foldOut.length - 1] !== ' ') {
            rawOut.push(' ');
            foldOut.push(' ');
          }
        } else {
          if (endsWithSplitWord(foldOut, ch)) {
            rawOut.length -= 2;
            foldOut.length -= 2;
          }
          rawOut.push(ch);
          foldOut.push(foldTrChar(ch));
        }
      }
      if (foldOut.length > 0 && foldOut[foldOut.length - 1] === ' ') {
        rawOut.pop();
        foldOut.pop();
      }
      return { rawNorm: rawOut.join(''), folded: foldOut.join('') };
    }

    function collectMatchesForPage(p, pageData, query, normalizedQuery) {
      const textLower = pageData.textLower;
      if (!normalizedQuery) return;
      let pos = 0;
      let pageMatchCount = 0;
      while ((pos = textLower.indexOf(normalizedQuery, pos)) !== -1) {
        const startSnippet = Math.max(0, pos - 35);
        const endSnippet = Math.min(pageData.text.length, pos + normalizedQuery.length + 35);
        let rawSnippet = pageData.text.substring(startSnippet, endSnippet);
        if (startSnippet > 0) rawSnippet = "..." + rawSnippet;
        if (endSnippet < pageData.text.length) rawSnippet = rawSnippet + "...";

        pdfSearchResults.push({
          pageNum: p,
          matchIndex: pdfSearchResults.length,
          matchInPageIndex: pageMatchCount,
          charOffset: pos,
          snippet: rawSnippet
        });

        pageMatchCount++;
        pos += Math.max(1, normalizedQuery.length);
      }

      if (pageMatchCount > 0) {
        pdfSearchPageMatchesCount[p] = pageMatchCount;
      }
    }

    function makeSearchPage(rawText) {
      const { rawNorm, folded } = normalizeSearchString(rawText);
      return { text: rawNorm, textLower: folded };
    }

    // Same limit as the text layer: below this the page is a scan and only OCR has its words
    const MIN_NATIVE_PAGE_CHARS = 15;

    async function loadOcrTexts() {
      const hash = activeWorkspaceBook?.hash;
      if (!hash) return;
      try {
        const res = await apiFetch(`/api/books/${encodeURIComponent(hash)}/ocr-text`);
        const data = res?.ok ? await res.json() : null;
        if (data?.pages && activeWorkspaceBook?.hash === hash) Object.assign(pdfOcrTexts, data.pages);
      } catch (err) {
        console.warn('OCR metinleri alınamadı:', err);
      }
    }

    // Reads every page's text (PDF, EPUB & TXT). Returns null when a newer search has started,
    // otherwise the page numbers that have neither text nor OCR text.
    async function scanPagesIteratively(myToken, pageCount, query, normalizedQuery) {
      const unreadPages = [];
      let ocrLoaded = false;
      for (let p = 1; p <= pageCount; p++) {
        if (myToken !== pdfSearchToken) return null;

        let pageData = pdfSearchTextCache[p];
        if (!pageData && isDocReaderMode) {
          const pgObj = docReaderPages[p - 1];
          const blocks = Array.isArray(pgObj?.blocks) ? pgObj.blocks : [];
          pageData = makeSearchPage([getDocPageKicker(pgObj), ...blocks.map(b => b?.text)].filter(Boolean).join(' '));
          pdfSearchTextCache[p] = pageData;
        } else if (!pageData && pdfDoc) {
          try {
            const page = await pdfDoc.getPage(p);
            if (myToken !== pdfSearchToken) return null;
            const textContent = await page.getTextContent();
            if (myToken !== pdfSearchToken) return null;
            pageData = makeSearchPage(textContent.items.map(item => item.str || '').join(' '));
            if (pageData.text.length < MIN_NATIVE_PAGE_CHARS) {
              if (!pdfOcrTexts[p] && !ocrLoaded) {
                ocrLoaded = true;
                await loadOcrTexts();
                if (myToken !== pdfSearchToken) return null;
              }
              if (pdfOcrTexts[p] === undefined) unreadPages.push(p);
              else pageData = makeSearchPage(pdfOcrTexts[p]);
            }
            // A scan without OCR text is looked up again in the next search
            if (pageData.text.length >= MIN_NATIVE_PAGE_CHARS) pdfSearchTextCache[p] = pageData;
          } catch (err) {
            console.warn("Sayfa metni taranamadı:", p, err);
          }
        }

        if (pageData) collectMatchesForPage(p, pageData, query, normalizedQuery);
      }
      return unreadPages;
    }

    function _applyPdfSearchResults(totalMatches, query) {
      const counter = document.getElementById('pdf-search-counter');
      const prevBtn = document.getElementById('pdf-search-prev-btn');
      const nextBtn = document.getElementById('pdf-search-next-btn');

      let targetIdx = 0;
      for (let i = 0; i < pdfSearchResults.length; i++) {
        if (pdfSearchResults[i].pageNum >= pdfPageNum) {
          targetIdx = i;
          break;
        }
      }
      pdfSearchCurrentMatchIdx = targetIdx;
      if (counter) {
        counter.textContent = `${targetIdx + 1} / ${totalMatches}`;
        counter.classList.add('has-matches');
      }
      if (prevBtn) prevBtn.disabled = false;
      if (nextBtn) nextBtn.disabled = false;

      populateSearchDrawer(query);
      drawAllVisibleSearchHighlights();
      void jumpToSearchResult(targetIdx, false);
    }

    function _applyPdfSearchZeroResults(query) {
      const counter = document.getElementById('pdf-search-counter');
      const prevBtn = document.getElementById('pdf-search-prev-btn');
      const nextBtn = document.getElementById('pdf-search-next-btn');

      pdfSearchCurrentMatchIdx = -1;
      if (counter) {
        counter.textContent = '0 / 0';
        counter.classList.remove('has-matches');
      }
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      populateSearchDrawer(query, true);
      document.querySelectorAll('.pdf-search-highlight').forEach(el => el.remove());
    }

    // Main search executor with race-condition immune token architecture
    async function executePdfSearch(query) {
      if ((!pdfDoc && !isDocReaderMode) || !query || query.length < 1) {
        clearPdfSearch(true);
        return;
      }

      const { folded: normalizedQuery } = normalizeSearchString(query);
      if (!normalizedQuery) {
        clearPdfSearch(true);
        return;
      }

      const myToken = ++pdfSearchToken;
      pdfSearchQuery = query;
      const counter = document.getElementById('pdf-search-counter');
      if (counter) counter.textContent = '...';

      // Clear previous search visual artifacts & results
      pdfSearchResults = [];
      pdfSearchPageMatchesCount = {};
      document.querySelectorAll('.pdf-search-highlight').forEach(el => el.remove());

      const unreadPages = await scanPagesIteratively(myToken, pdfPageCount, query, normalizedQuery);
      if (unreadPages === null || myToken !== pdfSearchToken) return;

      const totalMatches = pdfSearchResults.length;
      if (totalMatches > 0) {
        _applyPdfSearchResults(totalMatches, query);
      } else {
        _applyPdfSearchZeroResults(query);
      }
      if (unreadPages.length > 0 && await looksScanned(unreadPages) && myToken === pdfSearchToken) {
        showUnreadScansNotice(unreadPages.length, totalMatches === 0);
      }
    }

    // Pages without text are scans only if they hold a picture; otherwise they are simply blank
    async function looksScanned(pageNums) {
      const ops = window.pdfjsLib?.OPS || {};
      const imageOps = new Set([ops.paintImageXObject, ops.paintInlineImageXObject, ops.paintImageMaskXObject]);
      const sample = [0, 0.5, 1].map(part => pageNums[Math.round((pageNums.length - 1) * part)]);
      for (const p of new Set(sample)) {
        try {
          const page = await pdfDoc?.getPage(p);
          const list = await page?.getOperatorList();
          if (list?.fnArray.some(fn => imageOps.has(fn))) return true;
        } catch (err) {
          console.debug('Sayfa içeriği incelenemedi:', p, err);
        }
      }
      return false;
    }

    function showUnreadScansNotice(count, openDrawer) {
      const drawerList = document.getElementById('pdf-search-drawer-list');
      if (!drawerList) return;
      const notice = document.createElement('div');
      notice.className = 'pdf-search-scan-notice';
      notice.innerHTML = `<span>${count} taranmış sayfa henüz okunmadı, bu yüzden aramaya girmedi.</span>
        <button type="button" onclick="triggerCurrentBookOcrIndex()">Tümünü oku</button>`;
      drawerList.prepend(notice);
      if (openDrawer && !isPdfSearchDrawerOpen) togglePdfSearchResultsDrawer();
    }

    function populateSearchDrawer(query, isZero) {
      const drawerList = document.getElementById('pdf-search-drawer-list');
      const drawerTitle = document.getElementById('pdf-search-drawer-title');
      if (!drawerList) return;

      if (isZero) {
        if (drawerTitle) drawerTitle.textContent = 'Sonuç yok';
        drawerList.innerHTML = `<p class="pdf-notes-empty">Kitapta “${esc(query)}” geçmiyor.</p>`;
        return;
      }

      const uniquePages = Object.keys(pdfSearchPageMatchesCount).length;
      if (drawerTitle) {
        drawerTitle.textContent = `${pdfSearchResults.length} sonuç (${uniquePages} sayfada)`;
      }

      let html = "";
      pdfSearchResults.forEach((match, idx) => {
        const isActive = (idx === pdfSearchCurrentMatchIdx);
        // Highlight query inside snippet
        const escSnippet = esc(match.snippet);
        let highlightedSnippet = escSnippet;
        try {
          const safeEscQuery = esc(query).replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
          highlightedSnippet = escSnippet.replace(new RegExp(safeEscQuery, 'gi'), (m) => `<strong>${m}</strong>`);
        } catch (err) {
          // Regex derleme hatasında snippet'i olduğu gibi göster
          console.debug('PDF snippet highlight regex failed, using plain snippet:', err);
          highlightedSnippet = escSnippet;
        }

        html += `
          <button type="button" class="pdf-search-result-item ${isActive ? 'active' : ''}" data-match-idx="${idx}" onclick="jumpToSearchResult(${idx}, true)">
            <span class="toc-page">${match.pageNum}</span>
            <span class="pdf-search-result-snippet">${highlightedSnippet}</span>
          </button>
        `;
      });
      drawerList.innerHTML = html;
    }

    // Go to next match
    function pdfSearchNext() {
      if (pdfSearchResults.length === 0) return;
      pdfSearchCurrentMatchIdx = (pdfSearchCurrentMatchIdx + 1) % pdfSearchResults.length;
      updateSearchNavState();
      jumpToSearchResult(pdfSearchCurrentMatchIdx, true);
    }

    // Go to prev match
    function pdfSearchPrev() {
      if (pdfSearchResults.length === 0) return;
      pdfSearchCurrentMatchIdx = (pdfSearchCurrentMatchIdx - 1 + pdfSearchResults.length) % pdfSearchResults.length;
      updateSearchNavState();
      jumpToSearchResult(pdfSearchCurrentMatchIdx, true);
    }

    function updateSearchNavState() {
      const counter = document.getElementById('pdf-search-counter');
      if (counter && pdfSearchResults.length > 0) {
        counter.textContent = `${pdfSearchCurrentMatchIdx + 1} / ${pdfSearchResults.length}`;
      }
      // Update active class in drawer
      document.querySelectorAll('.pdf-search-result-item').forEach((item, idx) => {
        if (idx === pdfSearchCurrentMatchIdx) {
          item.classList.add('active');
          item.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        } else {
          item.classList.remove('active');
        }
      });
    }

    // Jump to specific search match (awaits virtual page render before scrolling to highlight)
    async function jumpToSearchResult(idx, shouldScrollSmooth) {
      if (idx < 0 || idx >= pdfSearchResults.length) return;
      pdfSearchCurrentMatchIdx = idx;
      updateSearchNavState();

      const match = pdfSearchResults[idx];
      const targetPage = match.pageNum;
      const prevPage = pdfPageNum;

      scrollToPage(targetPage, { instant: !shouldScrollSmooth || Math.abs(targetPage - prevPage) > 2 });
      if (pdfDoc) {
        await renderPdfPageVirtual(targetPage);
      }

      drawPageSearchHighlights(targetPage);
      document.querySelectorAll('.pdf-search-highlight.active').forEach(el => el.classList.remove('active'));
      const activeMarkers = document.querySelectorAll(`.pdf-search-highlight[data-match-idx="${idx}"]`);
      if (activeMarkers.length > 0) {
        activeMarkers.forEach(el => el.classList.add('active'));
        const container = document.getElementById('pdf-canvas-container');
        if (container) {
          const mRect = activeMarkers[0].getBoundingClientRect();
          const cRect = container.getBoundingClientRect();
          if (mRect.top < cRect.top + 36 || mRect.bottom > cRect.bottom - 36) {
            const delta = (mRect.top - cRect.top) - (cRect.height / 2) + (mRect.height / 2);
            container.scrollTop = Math.max(0, Math.round(container.scrollTop + delta));
          }
        }
      }
    }

    function _appendSearchHighlightDiv(rect, wrapperRect, globalIdx, highlightLayer) {
      if (rect.width <= 0 || rect.height <= 0) return;
      const hlDiv = document.createElement('div');
      hlDiv.className = 'pdf-search-highlight';
      hlDiv.style.left = ((rect.left - wrapperRect.left) / wrapperRect.width * 100) + '%';
      hlDiv.style.top = ((rect.top - wrapperRect.top) / wrapperRect.height * 100) + '%';
      hlDiv.style.width = (rect.width / wrapperRect.width * 100) + '%';
      hlDiv.style.height = (rect.height / wrapperRect.height * 100) + '%';

      if (globalIdx !== undefined) {
        hlDiv.dataset.matchIdx = globalIdx;
        if (globalIdx === pdfSearchCurrentMatchIdx) {
          hlDiv.classList.add('active');
        }
      }
      highlightLayer.appendChild(hlDiv);
    }

    function buildTextLayerSearchMap(textLayer) {
      const foldedChars = [];
      const locMap = [];
      // Eşleşmeler sayfa sırasıyla değil, PDF'te yazıldıkları sırayla sayılır (putTextLayerInReadingOrder)
      const walkers = (textLayer.writtenOrder || [textLayer]).map(root => document.createTreeWalker(
        root,
        NodeFilter.SHOW_TEXT,
        {
          acceptNode(node) {
            if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
            const parent = node.parentElement;
            if (parent && (parent.classList.contains('endOfContent') || parent.closest('.doc-sheet-footer, .epub-footnote-ref'))) {
              return NodeFilter.FILTER_REJECT;
            }
            return NodeFilter.FILTER_ACCEPT;
          }
        }
      ));
      const nextNode = () => {
        while (walkers.length > 0) {
          const node = walkers[0].nextNode();
          if (node) return node;
          walkers.shift();
        }
        return null;
      };

      // Formatting splits one word into several nodes, so words are separated only between blocks
      const blockOf = (node) => (isDocReaderMode
        ? node.parentElement?.closest('p, h1, h2, h3, blockquote, pre, td, th, figcaption, div')
        : node);
      let prevBlock = null;
      let cur = nextNode();
      while (cur) {
        const val = cur.nodeValue;
        if (val.length > 0) {
          const block = blockOf(cur);
          const startsBlock = block !== prevBlock;
          prevBlock = block;
          if (startsBlock && foldedChars.length > 0 && foldedChars[foldedChars.length - 1] !== ' ' && !/\s/.test(val[0])) {
            foldedChars.push(' ');
            locMap.push(null);
          }
          for (let i = 0; i < val.length; i++) {
            const ch = val[i];
            if (isHiddenHyphen(ch)) continue;
            if (/\s/.test(ch)) {
              if (foldedChars.length > 0 && foldedChars[foldedChars.length - 1] !== ' ') {
                foldedChars.push(' ');
                locMap.push({ node: cur, offset: i });
              }
            } else {
              if (endsWithSplitWord(foldedChars, ch)) {
                foldedChars.length -= 2;
                locMap.length -= 2;
              }
              foldedChars.push(foldTrChar(ch));
              locMap.push({ node: cur, offset: i });
            }
          }
        }
        cur = nextNode();
      }
      if (foldedChars.length > 0 && foldedChars[foldedChars.length - 1] === ' ') {
        foldedChars.pop();
        locMap.pop();
      }
      return { foldedText: foldedChars.join(''), locMap };
    }

    // Draw visual yellow highlight rects for a given page (matches across split <span> boundaries!)
    function drawPageSearchHighlights(pageNum) {
      if (!pdfSearchQuery || !pdfSearchPageMatchesCount[pageNum]) return;

      const textLayer = document.getElementById(`textLayer-${pageNum}`);
      const highlightLayer = document.getElementById(`pdf-highlight-layer-${pageNum}`);
      const pageWrapper = document.getElementById(`pdf-page-wrapper-${pageNum}`);
      if (!textLayer || !highlightLayer || !pageWrapper) return;

      highlightLayer.querySelectorAll('.pdf-search-highlight').forEach(el => el.remove());

      const wrapperRect = pageWrapper.getBoundingClientRect();
      if (wrapperRect.width <= 0 || wrapperRect.height <= 0) return;
      watchDocPage(pageWrapper);

      const { folded: normalizedQuery } = normalizeSearchString(pdfSearchQuery);
      if (!normalizedQuery) return;

      const { foldedText, locMap } = buildTextLayerSearchMap(textLayer);
      if (!foldedText) return;

      const pageMatches = pdfSearchResults.filter(m => m.pageNum === pageNum);
      let pos = 0;
      let matchIdxInPage = 0;

      while ((pos = foldedText.indexOf(normalizedQuery, pos)) !== -1) {
        const endPos = pos + normalizedQuery.length;
        const globalIdx = matchIdxInPage < pageMatches.length ? pageMatches[matchIdxInPage].matchIndex : undefined;

        // Group contiguous character offsets belonging to the same text node
        let segNode = null;
        let segStart = 0;
        let segEnd = 0;
        const flushSegment = () => {
          if (!segNode) return;
          try {
            const range = document.createRange();
            const maxLen = segNode.nodeValue ? segNode.nodeValue.length : 0;
            const s = Math.max(0, Math.min(maxLen, segStart));
            const e = Math.max(s, Math.min(maxLen, segEnd));
            if (e > s) {
              range.setStart(segNode, s);
              range.setEnd(segNode, e);
              const rects = range.getClientRects();
              for (const rect of rects) {
                _appendSearchHighlightDiv(rect, wrapperRect, globalIdx, highlightLayer);
              }
            }
          } catch (_) {}
          segNode = null;
        };

        for (let k = pos; k < endPos; k++) {
          const entry = locMap[k];
          if (!entry) continue;
          if (entry.node === segNode) {
            segEnd = entry.offset + 1;
          } else {
            flushSegment();
            segNode = entry.node;
            segStart = entry.offset;
            segEnd = entry.offset + 1;
          }
        }
        flushSegment();

        matchIdxInPage++;
        pos += Math.max(1, normalizedQuery.length);
      }
    }

    function drawAllVisibleSearchHighlights() {
      if ((!pdfDoc && !isDocReaderMode) || !pdfSearchQuery) return;
      for (let p = 1; p <= pdfPageCount; p++) {
        if (pdfRenderedPages[p] === 'done') {
          drawPageSearchHighlights(p);
        }
      }
    }

    window.togglePdfSearch = togglePdfSearch;
    window.closePdfSearch = closePdfSearch;
    window.clearPdfSearch = clearPdfSearch;
    window.pdfSearchNext = pdfSearchNext;
    window.pdfSearchPrev = pdfSearchPrev;
    window.onPdfSearchInput = onPdfSearchInput;
    window.onPdfSearchKeydown = onPdfSearchKeydown;
    window.togglePdfSearchResultsDrawer = togglePdfSearchResultsDrawer;
    window.jumpToSearchResult = jumpToSearchResult;

