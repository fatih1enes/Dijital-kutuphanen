/* cspell:disable */
/* ═══════════ api.js — API & Backend Communication ═══════════ */
    let tempIdSeq = 0;
    function generateTempId(prefix = 'temp') {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
      }
      return `${prefix}-${Date.now()}-${++tempIdSeq}`;
    }

    function esc(str) {
      if (!str) return "";
      return String(str)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;")
        .replaceAll("`", "&#096;")
        .replaceAll("$", "&#036;");
    }

    function encData(str) {
      return encodeURIComponent(String(str || ""));
    }

    function highlightDocReferences(html) {
      const docRefRegex = /(?:^|[\s*+])([\w.-]+\.(?:pdf|epub|txt))(?=[\s*+]|$|[.,!?;:])/gi;
      return html.replace(docRefRegex, (match, filename) => {
        const prefix = (match.startsWith(' ') || match.startsWith('*') || match.startsWith('+')) ? match[0] : '';
        return `${prefix}<span class="source-capsule"><i class="fas fa-file-alt"></i> ${filename}</span>`;
      });
    }

    function convertPageCitations(html) {
      const bracketPattern = /\[(?:Sayfa|s\.|Page)[:\s]+(\d+)(?:[-–,]\s*\d+)?\]/gi;
      const plainPattern = /\b(?:Sayfa|s\.)\s+(\d+)\b/gi;
      const citeTokens = [];
      const tagTokens = [];

      let safeHtml = html.replace(/<[^>]+>/g, (tag) => {
        const tok = `\x00HTAG_${tagTokens.length}\x00`;
        tagTokens.push(tag);
        return tok;
      });

      const pushCite = (_match, pageNum) => {
        const tok = `\x00CITE_${citeTokens.length}\x00`;
        citeTokens.push(
          `<span class="chat-page-cite" data-jump-page="${pageNum}" role="button" tabindex="0" title="Sayfa ${pageNum}'e git"><i class="fas fa-bookmark"></i> Sayfa ${pageNum}</span>`
        );
        return tok;
      };

      safeHtml = safeHtml.replace(bracketPattern, pushCite).replace(plainPattern, pushCite);
      safeHtml = safeHtml.replace(/\x00HTAG_(\d+)\x00/g, (_m, idx) => tagTokens[Number(idx)] || '');
      safeHtml = safeHtml.replace(/\x00CITE_(\d+)\x00/g, (_m, idx) => citeTokens[Number(idx)] || '');
      return safeHtml;
    }

    function parseMarkdown(text) {
      if (!text) return '';
      let html = '';
      if (window.marked && typeof window.marked.parse === 'function') {
        html = window.marked.parse(text);
      } else {
        html = esc(text).replaceAll('\n', '<br>');
      }

      // Protect <pre>, <code>, and <a> blocks from regex citation/filename mutation
      const protectedBlocks = [];
      html = html.replace(/<(pre|code|a)\b[^>]*>[\s\S]*?<\/\1>/gi, (m) => {
        const token = `\x00MDPROT_${protectedBlocks.length}\x00`;
        protectedBlocks.push(m);
        return token;
      });

      html = highlightDocReferences(html);
      html = convertPageCitations(html);

      if (protectedBlocks.length > 0) {
        html = html.replace(/\x00MDPROT_(\d+)\x00/g, (_m, idx) => protectedBlocks[Number(idx)] || '');
      }

      if (window.DOMPurify && typeof window.DOMPurify.sanitize === 'function') {
        return window.DOMPurify.sanitize(html, { ADD_ATTR: ['data-jump-page', 'data-cite-quote'] });
      }
      // Fail-safe: If DOMPurify is unavailable (CDN error / adblock), never output unsanitized marked HTML
      return esc(text).replaceAll('\n', '<br>');
    }
    window.parseMarkdown = parseMarkdown;

    async function streamChatSSE(payload, callbacks = {}, externalSignal = null) {
      const response = await apiFetch('/api/chat/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'text/event-stream'
        },
        body: JSON.stringify(payload),
        signal: externalSignal || undefined,
        timeout: 0
      });

      if (!response) return;
      if (!response.ok || !response.body || typeof response.body.getReader !== 'function') {
        const fallbackResp = await apiFetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: externalSignal || undefined
        });
        if (!fallbackResp?.ok) {
          throw new Error(fallbackResp ? `Sunucu hatası (${fallbackResp.status})` : 'Sunucuya ulaşılamadı.');
        }
        const fbData = await fallbackResp.json();
        if (Array.isArray(fbData.citations) && fbData.citations.length > 0) {
          callbacks.onCitations?.(fbData.citations);
        }
        callbacks.onSession?.({ book_loaded: true });
        callbacks.onToken?.(fbData.response || 'Yanıt alınamadı.');
        callbacks.onDone?.({ aborted: false, mode_notice: fbData.mode_notice || '' });
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      const dispatchFrame = (rawBlock) => {
        const lines = rawBlock.split('\n');
        let eventName = 'message';
        const dataLines = [];
        for (const line of lines) {
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trimStart());
          }
        }
        if (!dataLines.length) return;
        let parsed = null;
        try {
          parsed = JSON.parse(dataLines.join('\n'));
        } catch (_parseErr) {
          parsed = { text: dataLines.join('\n') };
        }
        if (eventName === 'citations') {
          callbacks.onCitations?.(parsed?.citations || []);
        } else if (eventName === 'session') {
          callbacks.onSession?.(parsed || {});
        } else if (eventName === 'token') {
          callbacks.onToken?.(parsed?.text || '');
        } else if (eventName === 'done') {
          callbacks.onDone?.(parsed || {});
        } else if (eventName === 'error') {
          callbacks.onError?.(parsed?.message || 'Yanıt akışı sırasında hata oluştu.');
        }
      };

      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true }).replaceAll('\r\n', '\n');
          let sepIdx = buffer.indexOf('\n\n');
          while (sepIdx !== -1) {
            const frame = buffer.slice(0, sepIdx).trim();
            buffer = buffer.slice(sepIdx + 2);
            if (frame) dispatchFrame(frame);
            sepIdx = buffer.indexOf('\n\n');
          }
        }
        buffer += decoder.decode().replaceAll('\r\n', '\n');
        if (buffer.trim()) {
          dispatchFrame(buffer.trim());
        }
      } finally {
        try { reader.releaseLock(); } catch (_relErr) {}
      }
    }
    window.streamChatSSE = streamChatSSE;

    function _safeLsGet(key) {
      try {
        return localStorage.getItem(key) || '';
      } catch (_e) {
        return '';
      }
    }

    function _safeLsSet(key, val) {
      try {
        localStorage.setItem(key, val);
      } catch (_e) {
        /* Ignore storage error */
      }
    }

    // --- API & AI HELPERS ---
    function getAISettings() {
      const settings = window.appSettings || {};
      const provider = settings.ai_provider || _safeLsGet('ai_provider') || 'gemini';
      let model = '';
      if (provider === 'gemini') model = settings.gemini_model || _safeLsGet('gemini_model') || 'gemini-3.5-flash-lite';
      else if (provider === 'ollama') model = settings.ollama_model || _safeLsGet('ollama_model') || '';
      else if (provider === 'lmstudio') model = settings.lmstudio_model || _safeLsGet('lmstudio_model') || '';

      const rawKey = settings.ai_api_key || _safeLsGet('ai_api_key') || '';
      const cleanKey = (rawKey.includes('•') || rawKey.startsWith('••') || rawKey === '••••••••') ? '' : rawKey.trim();

      return {
        provider: provider,
        apiKey: cleanKey,
        baseUrl: settings.ai_base_url || _safeLsGet('ai_base_url') || '',
        modelName: model
      };
    }

    function safeHeaderVal(val) {
      if (!val) return '';
      const str = String(val).trim();
      // Never send masked bullets (•) or non-ISO-8859-1 chars in HTTP headers
      if (str.includes('•') || str.startsWith('••')) return '';
      return str.replace(/[^\x00-\xFF]/g, '');
    }

    async function apiFetch(url, options = {}) {
      const { provider, apiKey, baseUrl, modelName } = getAISettings();
      const headers = {
        'Cache-Control': 'no-cache',
        'Pragma': 'no-cache',
        ...options.headers,
      };
      const safeProvider = safeHeaderVal(provider);
      const safeKey = safeHeaderVal(apiKey);
      const safeUrl = safeHeaderVal(baseUrl);
      const safeModel = safeHeaderVal(modelName);

      if (safeProvider) headers['X-AI-Provider'] = safeProvider;
      if (safeKey) headers['X-AI-Key'] = safeKey;
      if (safeUrl) headers['X-AI-Base-Url'] = safeUrl;
      if (safeModel) headers['X-AI-Model-Name'] = safeModel;

      let controller = null;
      let timer = null;
      let signal = options.signal;
      if (!signal && options.timeout !== 0) {
        controller = new AbortController();
        signal = controller.signal;
        const isHeavyEndpoint = /\/api\/(upload|chat|books\/sync|telegram\/|database\/|books\/[^/]+\/(reanalyze|compress|prepare-chat))/.test(String(url));
        const timeoutMs = options.timeout || (isHeavyEndpoint ? 180000 : 35000);
        timer = setTimeout(() => controller.abort(), timeoutMs);
      }

      try {
        const response = await fetch(url, { cache: 'no-store', ...options, signal, headers });
        if (response.status === 401) {
          window.location.href = '/login';
          return null;
        }
        return response;
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    function updateAICascadeState(isCascadeActive, modelNameEl, modelBadge, modelHint) {
      if (!modelNameEl) return;
      const slotsList = document.getElementById('cascade-slots-list');
      if (slotsList) {
        slotsList.style.opacity = isCascadeActive ? '1' : '0.45';
        slotsList.style.pointerEvents = isCascadeActive ? 'auto' : 'none';
        slotsList.style.transition = 'opacity 0.25s ease';
      }
      if (isCascadeActive) {
        modelNameEl.disabled = true;
        modelNameEl.style.opacity = '0.55';
        modelNameEl.style.cursor = 'not-allowed';
        modelNameEl.style.background = 'var(--bg-hover)';
        if (modelBadge) modelBadge.innerHTML = '<span style="color:var(--accent);"><i class="fas fa-layer-group"></i> Zincir Devrede</span>';
        if (modelHint) modelHint.innerText = 'Kademeli model zinciri devrede olduğu için aşağıdaki kademeli sıra kullanılır.';
      } else {
        modelNameEl.disabled = false;
        modelNameEl.style.opacity = '1';
        modelNameEl.style.cursor = 'text';
        modelNameEl.style.background = 'var(--paper)';
        if (modelBadge) modelBadge.innerHTML = '<span style="color:#5f7a4f;"><i class="fas fa-check-circle"></i> Tekil Mod Aktif</span>';
        if (modelHint) modelHint.innerText = 'Kademeli zincir kapalı; tüm işlemler için bu tekil model kullanılır.';
      }
    }

    function getPreferredModelName(provider) {
      const settings = window.appSettings || {};
      if (provider === 'gemini') {
        let gm = _safeLsGet('gemini_model') || settings.gemini_model || 'gemini-3.5-flash-lite';
        if (!gm || gm === 'gemini-3.1-flash-lite-preview' || gm === 'gemini-1.5-flash-lite') {
          gm = 'gemini-3.5-flash-lite';
          _safeLsSet('gemini_model', gm);
        }
        return { value: gm, placeholder: 'gemini-3.5-flash-lite' };
      }
      if (provider === 'ollama') {
        return {
          value: _safeLsGet('ollama_model') || settings.ollama_model || '',
          placeholder: 'Örn: llama3'
        };
      }
      if (provider === 'lmstudio') {
        return {
          value: _safeLsGet('lmstudio_model') || settings.lmstudio_model || '',
          placeholder: 'Örn: local-model'
        };
      }
      return { value: '', placeholder: '' };
    }

    function updateAIProviderInputs(provider, cloudInputs, urlContainer, modelContainer, localWarning, modelNameEl) {
      const isGemini = provider === 'gemini';
      if (cloudInputs) cloudInputs.style.display = isGemini ? 'flex' : 'none';
      if (urlContainer) urlContainer.style.display = isGemini ? 'none' : 'flex';
      if (modelContainer) modelContainer.style.display = 'flex';
      if (localWarning) localWarning.style.display = isGemini ? 'none' : 'block';

      if (!modelNameEl) return;
      const { value, placeholder } = getPreferredModelName(provider);
      modelNameEl.value = value;
      modelNameEl.placeholder = placeholder;
    }

    function updateAIUI() {
      const providerEl = document.getElementById('set-ai-provider');
      if (!providerEl) return;
      const provider = providerEl.value;
      const cloudInputs = document.getElementById('ai-cloud-inputs');
      const urlContainer = document.getElementById('ai-url-container');
      const modelContainer = document.getElementById('ai-model-container');
      const localWarning = document.getElementById('ai-local-warning');
      const modelNameEl = document.getElementById('set-ai-model-name');
      const cascadeContainer = document.getElementById('ai-cascade-container');
      const cascadeCheckbox = document.getElementById('set-gemini-cascade-mode');
      const modelBadge = document.getElementById('ai-model-status-badge');
      const modelHint = document.getElementById('ai-model-hint');

      if (cascadeContainer) cascadeContainer.style.display = provider === 'gemini' ? 'flex' : 'none';
      
      const isCascadeActive = provider === 'gemini' && (!cascadeCheckbox || cascadeCheckbox.checked);

      updateAICascadeState(isCascadeActive, modelNameEl, modelBadge, modelHint);
      updateAIProviderInputs(provider, cloudInputs, urlContainer, modelContainer, localWarning, modelNameEl);
    }

    let pendingBookReload = false;

    function updateLibraryZoneVisibility(hasItems) {
      const importZone = document.getElementById('import-zone');
      const mainContent = document.getElementById('main-content');
      const controlsPanel = document.querySelector('.controls-panel');
      const headerAddBtn = document.getElementById('header-add-book-btn');
      const headerDivider = document.querySelector('.header-action-divider');
      const compactAddBtn = document.getElementById('compact-add-book-btn');
      const compactNav = document.getElementById('compact-nav');

      document.body.classList.toggle('is-library-empty', !hasItems);
      _safeLsSet('kutuphane_has_books', (window.allBooks && window.allBooks.length > 0) ? '1' : '0');

      if (hasItems) {
        if (importZone) importZone.style.display = 'none';
        if (mainContent) mainContent.style.display = 'block';
        if (controlsPanel) controlsPanel.style.display = 'flex';
        if (headerDivider) headerDivider.style.display = '';
        if (headerAddBtn) {
          headerAddBtn.style.display = 'inline-flex';
          headerAddBtn.classList.remove('hidden');
        }
        if (compactAddBtn) {
          compactAddBtn.style.display = 'inline-flex';
          compactAddBtn.classList.remove('hidden');
        }
        if (typeof window.syncUploadEmptyState === 'function') window.syncUploadEmptyState();
      } else {
        if (importZone) importZone.style.display = 'block';
        if (mainContent) mainContent.style.display = 'none';
        if (controlsPanel) controlsPanel.style.display = 'none';
        if (headerDivider) headerDivider.style.display = 'none';
        if (headerAddBtn) {
          headerAddBtn.style.display = 'none';
          headerAddBtn.classList.add('hidden');
        }
        if (compactAddBtn) {
          compactAddBtn.style.display = 'none';
          compactAddBtn.classList.add('hidden');
        }
        if (compactNav) compactNav.classList.remove('visible');
      }
    }

    function mapBookRow(row) {
      return {
        title: String(row['kitap_adi'] || '').trim(),
        author: String(row['yazar'] || '').trim(),
        category: String(row['kategori'] || '').trim(),
        subcat: String(row['alt_kategori'] || '').trim(),
        summary: String(row['ozet'] || '').trim(),
        keywords: String(row['anahtar_kelimeler'] || '').trim(),
        file: String(row['dosya_adi'] || '').trim(),
        hash: String(row['dosya_hash'] || '').trim(),
        has_cover: !!row['has_cover'],
        is_favorite: !!row['is_favorite'],
        collections: row['koleksiyonlar'] || [],
        okunulan_sayfa: Math.max(0, Number.parseInt(row['okunulan_sayfa'] ?? 0, 10) || 0),
        sayfa_sayisi: Number.parseInt(row['sayfa_sayisi'] || 0, 10),
        dosya_boyutu: Number.parseInt(row['dosya_boyutu'] || 0, 10)
      };
    }

    function _applyLoadedBooks(books, total) {
      window.allBooks = books;
      window.totalBooks = Math.max(total, books.length);
      window.isLibraryPartlyLoaded = books.length < total;
      if (window.OfflineVault && typeof window.OfflineVault.saveCatalogSnapshot === 'function') {
        void window.OfflineVault.saveCatalogSnapshot(window.allBooks);
      }

      updateLibraryZoneVisibility(window.allBooks.length > 0 || uploadingCards.size > 0);

      buildCategoryTags();
      updateStats();
      render();
    }

    const FIRST_BOOKS_LIMIT = 250;
    const BOOKS_REQUEST_LIMIT = 1000; // the most the server returns at once

    async function _fetchBooksPage(page, limit) {
      const response = await apiFetch(`/api/books?page=${page}&limit=${limit}&_t=${Date.now()}`);
      if (response?.status === 401) {
        window.location.href = '/login';
        return null;
      }
      if (!response?.ok) {
        throw new Error(`API hata kodu: ${response ? response.status : 'Bilinmeyen'}`);
      }
      const data = await response.json();
      return { items: (data.items || []).map(mapBookRow), total: data.total || 0 };
    }

    async function _fetchAllBooks() {
      const byHash = new Map();
      for (let page = 1; ; page++) {
        const part = await _fetchBooksPage(page, BOOKS_REQUEST_LIMIT);
        if (!part) return null;
        const sizeBefore = byHash.size;
        part.items.forEach(b => byHash.set(b.hash, b));
        if (byHash.size >= part.total || byHash.size === sizeBefore) {
          return { items: [...byHash.values()], total: part.total };
        }
      }
    }

    // Search, filters and sorting work on the list in memory, so it always holds the whole library.
    // Cards are drawn a part at a time (see getRenderedBooks in ui_core.js).
    async function loadBooksFromAPI() {
      if (window.isLoadingMore) {
        pendingBookReload = true;
        return;
      }
      window.isLoadingMore = true;

      // Initial load: show skeleton cards cleanly without flashing empty-state hero if user has books
      const isFirstLoad = !window.allBooks || window.allBooks.length === 0;
      if (isFirstLoad) {
        if (_safeLsGet('kutuphane_has_books') === '1') {
          const importZone = document.getElementById('import-zone');
          const mainContent = document.getElementById('main-content');
          const controlsPanel = document.querySelector('.controls-panel');
          if (importZone) importZone.style.display = 'none';
          if (mainContent) mainContent.style.display = 'block';
          if (controlsPanel) controlsPanel.style.display = 'flex';
        }
        if (typeof renderGridSkeletons === 'function') {
          renderGridSkeletons(8);
        }
      }
      try {
        let result = null;
        if (isFirstLoad) {
          // Show the first books at once; a large library follows in a moment
          result = await _fetchBooksPage(1, FIRST_BOOKS_LIMIT);
          if (!result) return;
          _applyLoadedBooks(result.items, result.total);
        }
        if (!result || result.total > result.items.length) {
          result = await _fetchAllBooks();
          if (!result) return;
          _applyLoadedBooks(result.items, result.total);
        }
        void loadCollectionsFromAPI();
      } catch (error) {
        console.error("Kitaplar yüklenirken hata:", error);
        const hasBooks = window.allBooks && window.allBooks.length > 0;
        if (!hasBooks && window.OfflineVault && typeof window.OfflineVault.loadCatalogSnapshot === 'function') {
          const snap = await window.OfflineVault.loadCatalogSnapshot();
          if (Array.isArray(snap) && snap.length > 0) {
            window.allBooks = snap;
            window.totalBooks = snap.length;
            updateLibraryZoneVisibility(true);
            buildCategoryTags();
            render();
            if (typeof showToast === 'function') {
              showToast('Çevrimdışı Kasa kataloğu yüklendi.', 'info');
            }
            return;
          }
        }
        if (!window.allBooks || window.allBooks.length === 0) {
          updateLibraryZoneVisibility(uploadingCards.size > 0);
        }
        if (typeof showToast === 'function') {
          showToast("Kitaplar yüklenemedi: Sunucu bağlantısını kontrol edin.", "error");
        }
      } finally {
        window.isLoadingMore = false;
        if (pendingBookReload) {
          pendingBookReload = false;
          void loadBooksFromAPI();
        }
      }
    }

    function handleExistingUploadedBook(fileHash, tempId) {
      removeUploadingCard(tempId, false);
      window.activeCategory = 'all';
      window.activeCollection = 'all';
      window.showOnlyFav = false;
      const searchInput = document.getElementById('search-input');
      if (searchInput) searchInput.value = '';
      const catTrigger = document.getElementById('category-trigger');
      if (catTrigger) catTrigger.textContent = 'Tüm Kategoriler';
      const colTrigger = document.getElementById('collection-trigger');
      if (colTrigger) colTrigger.textContent = 'Tüm Koleksiyonlar';
      if (typeof buildCategoryTags === 'function') buildCategoryTags();
      renderUpToBook(fileHash);
      setTimeout(() => {
        const existingCard = document.getElementById(`book-${fileHash}`);
        if (existingCard) {
          existingCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
          existingCard.style.outline = '3px solid var(--accent)';
          setTimeout(() => {
            existingCard.style.outline = 'none';
          }, 4000);
        }
      }, 150);
    }

    // ─── TOPLU YÜKLEME ───────────────────────────────────────────────────
    // Only a few books get a card of their own; one strip counts all of them.
    const MAX_VISIBLE_UPLOAD_CARDS = 6;
    const MAX_PARALLEL_UPLOADS = 3;
    const uploadSendQueue = [];
    let sendingUploads = 0;
    let uploadUiTimer = null;
    let uploadPreviewChain = Promise.resolve();
    const uploadBatch = { pending: new Set(), total: 0, added: 0, existing: 0, failed: [] };

    function isBulkUpload() {
      return uploadBatch.total > MAX_VISIBLE_UPLOAD_CARDS;
    }

    function trackUpload(tempId) {
      if (uploadBatch.pending.size === 0) {
        Object.assign(uploadBatch, { total: 0, added: 0, existing: 0, failed: [] });
      }
      uploadBatch.pending.add(tempId);
      uploadBatch.total++;
    }

    // outcome: 'added' | 'existing' | 'failed' | 'dropped' (left the list without a result)
    function settleUpload(tempId, outcome, filename = '', reason = '') {
      if (!uploadBatch.pending.delete(tempId)) return;
      if (outcome === 'failed') uploadBatch.failed.push({ filename, reason });
      else if (outcome === 'dropped') uploadBatch.total--;
      else uploadBatch[outcome]++;

      if (uploadBatch.pending.size === 0 && isBulkUpload() && uploadBatch.failed.length === 0) {
        if (typeof showToast === 'function') showToast(`Toplu yükleme bitti: ${describeUploadBatch()}`, 'success', 6000);
      }
      scheduleUploadUi();
    }

    function describeUploadBatch() {
      const parts = [`${uploadBatch.added} kitap eklendi`];
      if (uploadBatch.existing > 0) parts.push(`${uploadBatch.existing} kitap zaten vardı`);
      if (uploadBatch.failed.length > 0) parts.push(`${uploadBatch.failed.length} dosya eklenemedi`);
      if (uploadBatch.pending.size > 0) parts.push(`${uploadBatch.pending.size} sırada`);
      return parts.join(' · ');
    }

    function renderUploadBatch() {
      const box = document.getElementById('upload-batch');
      if (!box) return;
      const running = uploadBatch.pending.size > 0;
      const failed = uploadBatch.failed;
      box.hidden = !isBulkUpload() || (!running && failed.length === 0);
      if (box.hidden) return;
      const done = uploadBatch.total - uploadBatch.pending.size;
      document.getElementById('upload-batch-title').textContent = running ? 'Kitaplar ekleniyor' : 'Yükleme bitti';
      document.getElementById('upload-batch-count').textContent = `${done} / ${uploadBatch.total}`;
      document.getElementById('upload-batch-bar').style.transform = `scaleX(${(done / uploadBatch.total).toFixed(3)})`;
      document.getElementById('upload-batch-note').textContent = describeUploadBatch();
      document.getElementById('upload-batch-close').hidden = running;
      const details = document.getElementById('upload-batch-failed');
      details.hidden = failed.length === 0;
      const list = document.getElementById('upload-batch-failed-list');
      if (list.childElementCount > failed.length) list.replaceChildren();
      for (const { filename, reason } of failed.slice(list.childElementCount)) {
        const item = document.createElement('li');
        item.textContent = reason ? `${filename}: ${reason}` : filename;
        list.appendChild(item);
      }
    }

    function dismissUploadBatch() {
      if (uploadBatch.pending.size > 0) return;
      Object.assign(uploadBatch, { total: 0, added: 0, existing: 0, failed: [] });
      renderUploadBatch();
    }
    window.dismissUploadBatch = dismissUploadBatch;

    // Hundreds of cards can change at once; the counters are drawn once for all of them
    function scheduleUploadUi() {
      if (uploadUiTimer) return;
      uploadUiTimer = setTimeout(() => {
        uploadUiTimer = null;
        renderUploadBatch();
        updateLibraryZoneVisibility((window.allBooks?.length > 0) || uploadingCards.size > 0);
        if (typeof window.syncUploadEmptyState === 'function') window.syncUploadEmptyState();
      }, 60);
    }

    function showWaitingUploadCards() {
      const grid = document.getElementById('grid-view');
      if (!grid) return;
      const shown = [];
      const waiting = [];
      uploadingCards.forEach(holder => (holder.card.isConnected ? shown : waiting).push(holder));
      let last = shown.at(-1)?.card;
      waiting.slice(0, Math.max(0, MAX_VISIBLE_UPLOAD_CARDS - shown.length)).forEach(holder => {
        if (last?.parentNode === grid) last.after(holder.card);
        else grid.prepend(holder.card);
        last = holder.card;
        queueUploadPreview(holder);
      });
    }

    function queueUploadPreview(holder) {
      if (!holder.file) return;
      uploadPreviewChain = uploadPreviewChain.then(async () => {
        if (!holder.card.isConnected || holder.coverLoaded) return;
        const url = await renderPdfPreview(holder.file);
        if (url && holder.placeholder && !holder.coverLoaded) {
          holder.placeholder.innerHTML = `<img src="${url}" alt="${esc(holder.filename)}" loading="lazy" onload="this.classList.add('loaded')">`;
        }
      }).catch(err => console.warn("Önizleme hatası:", err));
    }

    function bindUploadTask(taskId, tempId) {
      taskToTemp.set(taskId, tempId);
      const holder = uploadingCards.get(tempId);
      if (holder) holder.boundAt = Date.now();
    }

    function failUpload(tempId, filename, message) {
      settleUpload(tempId, 'failed', filename, message);
      if (!isBulkUpload() && typeof showToast === 'function') showToast(message, 'error', 5500);
      const holder = uploadingCards.get(tempId);
      if (!holder?.card?.isConnected) {
        removeUploadingCard(tempId, false, true);
        return;
      }
      holder.card.classList.remove('uploading');
      holder.card.classList.add('is-upload-error');
      if (holder.label) holder.label.textContent = message;
      setTimeout(() => removeUploadingCard(tempId, false), 3200);
    }

    async function uploadFile(file, tempId) {
      const formData = new FormData();
      formData.append('file', file);

      const placeholder = uploadingCards.get(tempId);
      if (placeholder?.label) placeholder.label.textContent = 'Sunucuya aktarılıyor...';

      try {
        const response = await apiFetch('/api/upload', {
          method: 'POST',
          body: formData,
          timeout: 180000
        });
        if (placeholder) placeholder.unsent = false;
        if (!response) {
          removeUploadingCard(tempId, false);
          return;
        }
        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
          failUpload(tempId, file.name, result?.detail || result?.error || `Yükleme reddedildi (${response.status})`);
          return;
        }
        if (result?.status === 'exists') {
          settleUpload(tempId, 'existing');
          if (isBulkUpload()) removeUploadingCard(tempId, false, true);
          else handleExistingUploadedBook(result.file_hash, tempId);
          return;
        }
        if (result?.task_id && tempId) {
          bindUploadTask(result.task_id, tempId);
          if (placeholder?.label) placeholder.label.textContent = 'Kuyruğa girdi...';

          const task = lastActiveTasks[result.task_id] || lastArchivedTasks[result.task_id];
          if (task) updateUploadCards({ [result.task_id]: task });
        }
      } catch (error) {
        console.error("Yükleme hatası:", error);
        failUpload(tempId, file.name, 'Dosya yüklenirken sunucu bağlantısı kesildi.');
      }
    }

    function prepareUpload(file, dedupeKey) {
      const tempId = generateTempId('upload');
      createUploadingCard(tempId, file.name, dedupeKey, file);
      uploadSendQueue.push({ file, tempId });
      if (uploadSendQueue.length === 1 && sendingUploads === 0) {
        // Etkinlik Merkezi kapsülünü paneli zorla açmadan nazikçe bilgilendir
        const opsToggle = document.getElementById('ops-toggle');
        if (opsToggle) {
          opsToggle.classList.remove('ops-toggle-pulse');
          void opsToggle.offsetWidth;
          opsToggle.classList.add('ops-toggle-pulse');
        }
      }
      sendWaitingUploads();
    }

    // A few files at a time: each request's time limit starts only when it is really sent
    function sendWaitingUploads() {
      while (sendingUploads < MAX_PARALLEL_UPLOADS && uploadSendQueue.length > 0) {
        const { file, tempId } = uploadSendQueue.shift();
        sendingUploads++;
        void uploadFile(file, tempId).finally(() => {
          sendingUploads--;
          sendWaitingUploads();
          if (sendingUploads === 0) void fetchTasksFromAPI();
        });
      }
    }

    function _setCardInkProgress(holder, pct) {
      if (!holder?.bar) return;
      const clamped = Math.min(100, Math.max(5, Number(pct) || 5));
      const scale = (clamped / 100).toFixed(3);
      holder.bar.style.setProperty('--progress', scale);
      holder.bar.style.transform = `scaleX(${scale})`;
    }

    function createUploadingCard(tempId, filename, dedupeKey, file = null) {
      const card = document.createElement('div');
      card.className = 'book-card uploading';
      card.dataset.tempId = tempId;
      card.dataset.filename = filename || '';
      card.innerHTML = `
    <div class="card-cover">
      <div class="card-cat-badge uploading-stage-pill" id="ph-badge-${tempId}">Hazırlanıyor</div>
      <div class="card-cover-placeholder" id="ph-img-${tempId}">${BOOK_ICON_LG}<span>${esc(filename)}</span></div>
    </div>
    <div class="uploading-ink-track" aria-hidden="true">
      <div class="progress-bar"><span style="--progress:0.05; transform:scaleX(0.05);"></span></div>
    </div>
    <div class="card-body">
      <div class="card-title" id="ph-title-${tempId}">${esc(filename)}</div>
      <div class="card-author" id="ph-author-${tempId}">Kuyruğa alındı...</div>
      <div class="uploading-stage-caption">
        <span class="progress-label">Bekliyor...</span>
      </div>
      <div class="card-summary" id="ph-summary-${tempId}">Belge içeriği okunuyor ve kütüphane için analiz ediliyor.</div>
    </div>
  `;
      const emptyState = document.getElementById('empty-state');
      if (emptyState) emptyState.style.display = 'none';
      const holder = {
        card,
        file,
        unsent: Boolean(file),
        filename,
        bar: card.querySelector('.progress-bar span'),
        label: card.querySelector('.progress-label'),
        placeholder: card.querySelector(`#ph-img-${tempId}`),
        badge: card.querySelector(`#ph-badge-${tempId}`),
        title: card.querySelector(`#ph-title-${tempId}`),
        author: card.querySelector(`#ph-author-${tempId}`),
        summary: card.querySelector(`#ph-summary-${tempId}`),
        dedupeKey
      };
      uploadingCards.set(tempId, holder);
      trackUpload(tempId);
      showWaitingUploadCards();
      scheduleUploadUi();
      return holder;
    }

    async function renderPdfPreview(file) {
      // Memory guard: skip heavy client-side arrayBuffer decoding for very large files (>40MB)
      if (!file?.name?.toLowerCase().endsWith('.pdf') || (file.size || 0) > 40 * 1024 * 1024) {
        return null;
      }
      let pdf = null;
      try {
        const buf = await file.arrayBuffer();
        pdf = await pdfjsLib.getDocument({ data: buf }).promise;
        const page = await pdf.getPage(1);
        const viewport = page.getViewport({ scale: 0.5 });
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: ctx, viewport }).promise;
        return canvas.toDataURL('image/jpeg', 0.72);
      } catch (e) {
        console.error("Önizleme hatası:", e);
        return null;
      } finally {
        if (pdf && typeof pdf.destroy === 'function') {
          try { await pdf.destroy(); } catch (_) {}
        }
      }
    }

    function updateExistingTelegramCard(holder, message, percent) {
      if (!holder) return;
      if (holder.label) holder.label.textContent = message || "Telegram'dan indiriliyor...";
      if (holder.bar && percent !== undefined && percent !== null) {
        _setCardInkProgress(holder, Number.parseFloat(percent) || 0);
      }
    }

    function initTelegramCardPlaceholder(placeholder, message, percent) {
      if (!placeholder) return;
      if (placeholder.badge) {
        placeholder.badge.innerHTML = '<i class="fab fa-telegram-plane"></i> Telegram';
        placeholder.badge.style.background = 'var(--accent)';
        placeholder.badge.style.color = 'var(--on-accent)';
      }
      if (placeholder.author) {
        placeholder.author.textContent = 'Telegram Belgesi';
      }
      if (placeholder.summary) {
        placeholder.summary.textContent = 'Belge Telegram sunucularından indiriliyor, ardından analiz edilecek.';
      }
      const initialPct = (percent !== undefined && percent !== null)
        ? (Number.parseFloat(percent) || 0)
        : 10;
      _setCardInkProgress(placeholder, initialPct);
      if (placeholder.label) {
        placeholder.label.textContent = message || "Telegram'dan indiriliyor...";
      }
    }

    function handleTelegramDownloadingCard(filename, message, percent, speed) {
      if (!filename || !document.getElementById('grid-view')) return;

      updateLibraryZoneVisibility(true);

      let tempId = telegramDlCards.get(filename);
      if (tempId && uploadingCards.has(tempId)) {
        updateExistingTelegramCard(uploadingCards.get(tempId), message, percent);
        return;
      }

      tempId = generateTempId('tg-dl');
      telegramDlCards.set(filename, tempId);

      const placeholder = createUploadingCard(tempId, filename);
      if (placeholder) {
        initTelegramCardPlaceholder(placeholder, message, percent);
      }
    }

    function handleTelegramCardSkipped(filename, message) {
      if (!filename) return;
      const tempId = telegramDlCards.get(filename);
      if (tempId) {
        settleUpload(tempId, 'existing');
        const holder = uploadingCards.get(tempId);
        if (holder) {
          if (holder.badge) {
            holder.badge.innerHTML = '<i class="fas fa-check-circle"></i> Zaten Kayıtlı';
            holder.badge.style.background = 'var(--accent)';
            holder.badge.style.color = 'var(--on-accent)';
          }
          if (holder.label) holder.label.textContent = 'Kütüphanede mevcut (Atlandı)';
          _setCardInkProgress(holder, 100);
          holder.card?.classList.add('is-upload-complete');
          setTimeout(() => removeUploadingCard(tempId, false), 1200);
        } else {
          removeUploadingCard(tempId, false);
        }
        telegramDlCards.delete(filename);
      }
    }

    function cleanupTelegramDlCards() {
      for (const tempId of telegramDlCards.values()) {
        const holder = uploadingCards.get(tempId);
        if (holder) {
          let hasActiveTask = false;
          for (const [taskId, mappedTemp] of taskToTemp.entries()) {
            if (mappedTemp === tempId && lastActiveTasks[taskId]) {
              hasActiveTask = true;
              break;
            }
          }
          if (!hasActiveTask) {
            removeUploadingCard(tempId, false);
          }
        }
      }
      telegramDlCards.clear();
    }


    function applyTaskDataToCard(holder, td) {
      if (!td) return;
      if (td.kitap_adi && holder.title) holder.title.textContent = td.kitap_adi;
      if (td.yazar && holder.author) holder.author.textContent = td.yazar;
      if (td.ozet && holder.summary) holder.summary.textContent = td.ozet;
      if (td.kategori && holder.badge) {
        holder.badge.textContent = td.kategori;
        holder.badge.style.background = '';
        holder.badge.style.color = '';
      }
      if (td.dosya_hash && holder.placeholder && !holder.coverLoaded) {
        const img = new Image();
        img.src = `/thumbnails/${td.dosya_hash}.jpg?t=${Date.now()}`;
        img.onload = () => {
          holder.placeholder.innerHTML = `<img src="${img.src}" class="loaded" alt="${esc(td.kitap_adi || '')}" style="width:100%; height:100%; object-fit:cover;">`;
          holder.coverLoaded = true;
        };
      }
    }

    function handleCardStatusOutcome(holder, task, tempId, taskId) {
      if (task.status === 'success') {
        const alreadyHandled = Boolean(holder.outcomeHandled);
        holder.outcomeHandled = true;
        settleUpload(tempId, 'added');
        if (holder.card) {
          holder.card.classList.add('is-upload-complete');
        }
        if (holder.label) holder.label.textContent = task.log_message || 'Kütüphaneye eklendi';
        _setCardInkProgress(holder, 100);

        // Yeni eklenen kitabın yer tutucu karttan gerçek karta kesintisiz yerleşmesi için konumunu kaydet
        window._recentlyCompletedUploads = window._recentlyCompletedUploads || new Set();
        window._pendingUploadMorphRects = window._pendingUploadMorphRects || new Map();
        const completedFn = (task.filename || holder.filename || '').trim().toLowerCase();
        const completedHash = (task.task_data?.dosya_hash || '').trim();
        if (completedFn) window._recentlyCompletedUploads.add(completedFn);
        if (completedHash) window._recentlyCompletedUploads.add(completedHash);
        if (holder.card?.isConnected) {
          const rect = holder.card.getBoundingClientRect();
          if (completedHash) {
            holder.card.dataset.completedHash = completedHash;
            window._pendingUploadMorphRects.set(completedHash, rect);
          }
          if (completedFn) window._pendingUploadMorphRects.set(completedFn, rect);
        }

        if (!alreadyHandled) {
          if (!holder.card?.isConnected) {
            removeUploadingCard(tempId, false, true); // finished before its turn to be shown
          }
          if (holder.cleanupTimer) clearTimeout(holder.cleanupTimer);
          holder.cleanupTimer = setTimeout(() => {
            holder.cleanupTimer = null;
            if (uploadingCards.has(tempId)) {
              removeUploadingCard(tempId, false);
            }
          }, 4200);

          setTimeout(() => {
            if (!completedTasks.has(taskId)) {
              completedTasks.add(taskId);
              debouncedLoadBooksWs();
            }
          }, 140);
        }
      } else if (task.status === 'error') {
        settleUpload(tempId, 'failed', task.filename || holder.filename, task.log_message || '');
        if (!holder.card.isConnected) {
          removeUploadingCard(tempId, false, true);
          return;
        }
        holder.card.classList.remove('uploading');
        holder.card.classList.add('is-upload-error');
        if (holder.label) holder.label.textContent = task.log_message || 'İşlem başarısız oldu';
        if (holder.cleanupTimer) clearTimeout(holder.cleanupTimer);
        holder.cleanupTimer = setTimeout(() => removeUploadingCard(tempId, false), isBulkUpload() ? 3200 : 8000);
      }
    }

    function updateSingleCardProgress(holder, task, tempId, taskId) {
      const pct = Math.max(5, task.percentage || 0);
      _setCardInkProgress(holder, pct);
      if (holder.label) holder.label.textContent = task.log_message || 'İşleniyor...';
      if (holder.badge && pct > 10 && !holder.card?.classList.contains('is-upload-complete')) {
        if (pct >= 70) holder.badge.textContent = 'Kataloglanıyor';
        else if (pct >= 50) holder.badge.textContent = 'AI Analizi';
        else holder.badge.textContent = 'Metin Okunuyor';
      }

      if (task.task_data) {
        applyTaskDataToCard(holder, task.task_data);
      }
      handleCardStatusOutcome(holder, task, tempId, taskId);
    }

    function adoptTelegramTaskCard(taskId, filename) {
      const tempId = telegramDlCards.get(filename);
      bindUploadTask(taskId, tempId);
      const holder = uploadingCards.get(tempId);
      if (holder) {
        if (holder.badge) {
          holder.badge.innerHTML = '<i class="fab fa-telegram-plane"></i> Telegram';
          holder.badge.style.background = 'var(--accent)';
          holder.badge.style.color = 'var(--on-accent)';
        }
        if (holder.author) holder.author.textContent = 'Yapay Zeka Analizinde...';
      }
    }

    function createNewTaskCard(taskId, task) {
      const grid = document.getElementById('grid-view');
      if (!grid) return;
      updateLibraryZoneVisibility(true);
      const tempId = `bg-task-${taskId}`;
      const placeholder = createUploadingCard(tempId, task.filename || 'Yeni Kitap', taskId);
      bindUploadTask(taskId, tempId);
      if (placeholder?.badge) {
        const isTg = task.logs?.some(l => l.message?.includes('Telegram')) ||
                     task.log_message?.includes('Telegram');
        if (isTg) {
          placeholder.badge.innerHTML = '<i class="fab fa-telegram-plane"></i> Telegram';
          placeholder.badge.style.background = 'var(--accent)';
          placeholder.badge.style.color = 'var(--on-accent)';
        }
      }
    }

    function ensureTaskCardExists(taskId, task) {
      if (!task || task.status === 'success' || task.status === 'error') return;
      if (taskToTemp.has(taskId)) return;
      if (String(taskId).startsWith('ocr-')) return; // reads a book already on the shelf

      // If the book is already present and completed in the library, don't spawn a ghost card
      if (Array.isArray(window.allBooks) && task.filename) {
        const taskFn = task.filename.trim().toLowerCase();
        const alreadyInLibrary = window.allBooks.some(b => {
          const bDosya = (b.file || b.dosya_adi || '').trim().toLowerCase();
          const bTitle = (b.title || b.baslik || '').trim().toLowerCase();
          return (bDosya && (bDosya === taskFn || taskFn.includes(bDosya))) || (bTitle && bTitle === taskFn);
        });
        if (alreadyInLibrary) return;
      }

      if (task.filename && telegramDlCards.has(task.filename)) {
        adoptTelegramTaskCard(taskId, task.filename);
        return;
      }

      // Check if there is an existing uploadingCard created by local file upload
      let matchedTempId = null;
      if (task.filename) {
        const taskFnNorm = task.filename.trim().toLowerCase();
        for (const [tempId, holder] of uploadingCards.entries()) {
          let alreadyBound = false;
          for (const assignedTemp of taskToTemp.values()) {
            if (assignedTemp === tempId) {
              alreadyBound = true;
              break;
            }
          }
          if (alreadyBound) continue;

          const holderFnNorm = (holder.filename || holder.card?.dataset?.filename || '').trim().toLowerCase();
          if (holderFnNorm && (holderFnNorm === taskFnNorm || taskFnNorm.includes(holderFnNorm) || holderFnNorm.includes(taskFnNorm))) {
            matchedTempId = tempId;
            break;
          }
        }
      }

      if (matchedTempId) {
        bindUploadTask(taskId, matchedTempId);
      } else {
        createNewTaskCard(taskId, task);
      }
    }

    function updateUploadCards(tasks) {
      if (!tasks || typeof tasks !== 'object') return;

      Object.entries(tasks).forEach(([taskId, task]) => {
        ensureTaskCardExists(taskId, task);
      });

      taskToTemp.forEach((tempId, taskId) => {
        const task = tasks[taskId];
        const holder = uploadingCards.get(tempId);
        if (task && holder) {
          updateSingleCardProgress(holder, task, tempId, taskId);
        }
      });
    }

    function removeUploadingCard(tempId, keep = false, immediate = false) {
      const holder = uploadingCards.get(tempId);
      // Only renderGrid removes at once, when the finished book itself is on the shelf
      settleUpload(tempId, immediate ? 'added' : 'dropped');
      if (holder?.cleanupTimer) {
        clearTimeout(holder.cleanupTimer);
        holder.cleanupTimer = null;
      }
      if (holder?.dedupeKey) pendingUploads.delete(holder.dedupeKey);
      if (holder?.card && !keep) {
        holder.card.dataset.exiting = '1';
        if (immediate) {
          holder.card.remove();
        } else if (window.Motion && typeof window.Motion.exit === 'function') {
          void window.Motion.exit(holder.card, {
            className: 'm-exit',
            afterFn: (el) => { if (el.isConnected) el.remove(); }
          });
        } else {
          holder.card.classList.add('fadeOut');
          setTimeout(() => holder.card.remove(), 300);
        }
      }
      uploadingCards.delete(tempId);
      for (const [tid, tmp] of taskToTemp.entries()) {
        if (tmp === tempId) taskToTemp.delete(tid);
      }
      for (const [fn, tmp] of telegramDlCards.entries()) {
        if (tmp === tempId) telegramDlCards.delete(fn);
      }
      showWaitingUploadCards();
      scheduleUploadUi();
    }

    async function deleteBook(hash) {
      if (!hash) {
        showToast('Bu kayıt için silme kimliği bulunamadı.', 'warning');
        return;
      }
      const ok = await (window.showAppConfirm ? window.showAppConfirm('Bu kitabı kalıcı olarak silmek istediğinize emin misiniz?', 'Kitabı Sil', 'Sil', true) : Promise.resolve(confirm('Bu kitabı kalıcı olarak silmek istediğinize emin misiniz?')));
      if (!ok) return;

      try {
        const response = await apiFetch(`/api/books/${encodeURIComponent(hash)}`, { method: 'DELETE' });
        let result = {};
        try {
          result = await response.json();
        } catch (_) {
          // JSON dönmeyen ama başarılı cevaplar için sorun yapma
        }

        if (response?.ok || result.status === 'deleted' || result.success === true) {
          addChatMessage('ai', 'Kitap sistemden silindi.');
          // Listeyi anında güncelle
          window.allBooks = (window.allBooks || []).filter(b => b.hash !== hash);
          updateStats();
          render();
          closeModalDirect();
          updateLibraryZoneVisibility((window.allBooks && window.allBooks.length > 0) || uploadingCards.size > 0);
        } else {
          const msg = result.message || result.status || response?.statusText || 'Bilinmeyen hata.';
          addChatMessage('ai', `Silme işlemi başarısız oldu: ${msg}`);
        }
      } catch (error) {
        console.error("Silme hatası:", error);
        addChatMessage('ai', "Silme işlemi başarısız oldu. Sunucuya ulaşılamadı.");
      }
    }

    function updateFavoriteCardDOM(card, isFav) {
      const heartIconWrap = card.querySelector('.btn-favorite-card');
      if (heartIconWrap) {
        heartIconWrap.innerHTML = isFav
          ? `<i class="fas fa-heart" style="color: var(--danger); font-size: 1.1rem;"></i>`
          : `<i class="far fa-heart" style="color: var(--paper); font-size: 1.1rem;"></i>`;
        heartIconWrap.title = isFav ? 'Favorilerden Çıkar' : 'Favorilere Ekle';
        if (isFav) {
          heartIconWrap.classList.remove('heart-pulse');
          heartIconWrap.getBoundingClientRect();
          heartIconWrap.classList.add('heart-pulse');
        }
      }
      if (showOnlyFav && !isFav) {
        card.classList.remove('fadeOut');
        if (typeof render === 'function') render();
      }
    }

    function updateFavoriteModalBtn(hash, isFav) {
      const modalFavBtn = document.getElementById('btn-modal-fav');
      if (modalFavBtn && window.currentModalHash === hash) {
        modalFavBtn.className = isFav ? 'btn-modal-fav is-fav' : 'btn-modal-fav';
        modalFavBtn.innerHTML = isFav
          ? '<i class="fas fa-heart"></i> Favorilerden Çıkar'
          : '<i class="far fa-heart"></i> Favorilere Ekle';
      }
    }

    async function toggleFavorite(hash) {
      try {
        const res = await apiFetch(`/api/books/${hash}/favorite`, { method: 'PATCH' });
        if (!res?.ok) return;
        const data = await res.json();
        const book = (window.allBooks || []).find(b => b.hash === hash);
        if (!book) return;

        book.is_favorite = data.is_favorite;
        const cards = document.querySelectorAll(`#book-${hash}`);
        cards.forEach(card => updateFavoriteCardDOM(card, data.is_favorite));

        updateFavoriteModalBtn(hash, data.is_favorite);

        if (window.currentView === 'table') {
          render();
        }
      } catch (err) {
        console.error("Favori güncellenemedi:", err);
      }
    }

    // --- COLLECTION SHARING ---
    async function copyCollectionMarkdown(colId, colName) {
      try {
        const res = await apiFetch(`/api/share-collection/${colId}`);
        if (!res?.ok) throw new Error('Koleksiyon verisi alınamadı');
        const data = await res.json();
        const books = data.kitaplar || [];
        
        let md = `### ${colName} Koleksiyonu\n\n`;
        md += `| Kitap Adı | Yazar | Kategori |\n`;
        md += `| :--- | :--- | :--- |\n`;
        books.forEach(b => {
          const title = b.kitap_adi || b.title || '—';
          const author = b.yazar || b.author || '—';
          const cat = b.kategori || b.category || '—';
          md += `| ${title} | ${author} | ${cat} |\n`;
        });
        
        await navigator.clipboard.writeText(md);
        showToast('Koleksiyon listesi Markdown formatında panoya kopyalandı!', 'success');
      } catch (e) {
        console.error('Koleksiyon kopyalama hatası:', e);
        showToast('Kopyalama sırasında hata oluştu.', 'error');
      }
    }

    async function importCollection() {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json';
      input.onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const formData = new FormData();
        formData.append('file', file);
        try {
          const res = await apiFetch('/api/collections/import', {
            method: 'POST',
            body: formData
          });
          if (!res) return;
          const result = await res.json().catch(() => ({}));
          if (res.ok) {
            showToast(`Koleksiyon başarıyla içe aktarıldı! (${result.added_books} kitap eşleşti)`, 'success');
            if (typeof loadCollectionsFromAPI === 'function') await loadCollectionsFromAPI();
            if (typeof loadBooksFromAPI === 'function') await loadBooksFromAPI();
            if (colTargetHash && typeof openColModal === 'function') openColModal(colTargetHash);
          } else {
            showToast('Hata: ' + result.detail, 'error');
          }
        } catch (err) {
          console.error('Koleksiyon içe aktarma hatası:', err);
          showToast('Yükleme hatası.', 'error');
        }
      };
      input.click();
    }

    async function syncLibrary() {
      const btn = document.getElementById('btn-sync');
      const icon = document.getElementById('sync-icon');
      if (btn) btn.disabled = true;
      if (icon) icon.className = 'fas fa-sync-alt fa-spin';

      try {
        const wfPathEl = document.getElementById('set-watchfolder-path');
        const wfEnabledEl = document.getElementById('set-watchfolder-enabled');
        if (wfPathEl) {
          const curPath = wfPathEl.value.trim();
          const savedPath = String(window.appSettings?.watchfolder_path || '').trim();
          const curEnabled = Boolean(wfEnabledEl?.checked);
          const savedEnabled = Boolean(window.appSettings?.watchfolder_enabled);
          if ((curPath !== savedPath || curEnabled !== savedEnabled) && (curPath !== '' || savedPath !== '')) {
            const saveRes = await apiFetch('/api/settings', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                watchfolder_path: curPath,
                watchfolder_enabled: curEnabled,
              }),
            });
            if (saveRes?.ok) {
              window.appSettings = {
                ...(window.appSettings || {}),
                watchfolder_path: curPath,
                watchfolder_enabled: curEnabled,
              };
            }
          }
        }

        const response = await apiFetch('/api/books/sync', {
          method: 'POST'
        });
        if (!response?.ok) {
          throw new Error('Eşitleme hatası');
        }
        const result = await response.json();
        const count = result.enqueued_count || 0;

        await loadBooksFromAPI();

        if (count > 0) {
          // Etkinlik merkezini düzenli köken animasyonuyla aç
          const opsCenter = document.getElementById('ops-center');
          if (opsCenter && !opsCenter.classList.contains('active') && typeof toggleOps === 'function') {
            toggleOps();
          } else if (opsCenter) {
            opsCenter.classList.add('active');
            if (typeof flushOpsBodyIfDirty === 'function') flushOpsBodyIfDirty();
          }

          showToast(`Klasörler tarandı: ${count} yeni kitap analiz kuyruğuna eklendi!`, 'info', 5000);
        } else if (result.watchfolder_path) {
          showToast(`İzleme klasörü (${result.watchfolder_path}) ve kütüphane dizini kontrol edildi. Yeni dosya bulunamadı.`, 'info', 4500);
        } else {
          showToast("Kütüphane dizini kontrol edildi. Özel bir klasörü eşitlemek için Ayarlar > İzlenecek Klasör Yolu'nu belirleyebilirsiniz.", 'info', 5000);
        }
      } catch (err) {
        console.error("Eşitleme hatası:", err);
        showToast('Kütüphane eşitlenirken bir hata oluştu.', 'error');
      } finally {
        if (btn) btn.disabled = false;
        if (icon) icon.className = 'fas fa-sync-alt';
      }
    }

    window.syncLibrary = syncLibrary;

    // --- TELEGRAM INTEGRATION API HELPERS ---
    async function apiTelegramStatus() {
      const res = await apiFetch('/api/telegram/status');
      if (!res.ok) throw new Error('Telegram durumu alınamadı');
      return await res.json();
    }

    async function apiTelegramSendCode(apiId, apiHash, phoneNumber, chatTarget = null) {
      const payload = {
        api_id: String(apiId).trim(),
        api_hash: String(apiHash).trim(),
        phone_number: String(phoneNumber).trim()
      };
      if (chatTarget) payload.chat_target = String(chatTarget).trim();
      const res = await apiFetch('/api/telegram/auth/send-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.error || 'Kod gönderilemedi');
      return data;
    }

    async function apiTelegramUpdateChannel(chatTarget) {
      let target = String(chatTarget || 'me').trim();
      if (!target || ['me', 'kayıtlı mesajlar', 'kayitli mesajlar', 'saved messages'].includes(target.toLowerCase())) {
        target = 'me';
      }

      // Try dedicated endpoint first
      try {
        const res = await apiFetch('/api/telegram/channel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_target: target })
        });
        if (res.ok) {
          return await res.json();
        }
      } catch (_) {
        // Fall back to /api/settings
      }

      // Fallback: /api/settings endpoint (supported on all running server instances)
      const resSettings = await apiFetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegram_chat_id: target, telegram_last_msg_id: 0 })
      });
      const data = await resSettings.json();
      if (!resSettings.ok) throw new Error(data.detail || data.error || 'Kanal güncellenemedi');
      return { success: true, chat_id: target };
    }

    async function apiTelegramVerify(code, password = null) {
      const payload = { code: String(code).trim() };
      if (password) payload.password = String(password).trim();
      const res = await apiFetch('/api/telegram/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.error || 'Doğrulama başarısız');
      return data;
    }

    async function apiTelegramSync(chatTarget = null, resetCursor = false) {
      const { provider, apiKey, baseUrl, modelName } = getAISettings();
      const payload = {};
      if (chatTarget) payload.chat_target = String(chatTarget).trim();
      if (apiKey) payload.api_key = apiKey;
      if (provider) payload.provider = provider;
      if (modelName) payload.model_name = modelName;
      if (baseUrl) payload.base_url = baseUrl;
      if (resetCursor) payload.reset_cursor = true;

      const res = await apiFetch('/api/telegram/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.error || 'Senkronizasyon başlatılamadı');
      return data;
    }

    async function apiTelegramDisconnect() {
      const res = await apiFetch('/api/telegram/disconnect', {
        method: 'POST'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.error || 'Bağlantı kesilemedi');
      return data;
    }

    async function apiReanalyzeBook(fileHash) {
      const res = await apiFetch(`/api/books/${fileHash}/reanalyze`, {
        method: 'POST'
      });
      if (!res) throw new Error('Oturum sonlandı veya istek gönderilemedi.');
      let data = null;
      let textErr = '';
      try {
        data = await res.json();
      } catch (_) {
        textErr = await res.text().catch(() => '');
      }
      if (!res.ok) {
        throw new Error(data?.detail || data?.error || textErr || `Sunucu hatası (${res.status})`);
      }
      return data || {};
    }

    // The server no longer knows these tasks (it restarted, or they ended long ago)
    function dropForgottenUploadCards(askedAt) {
      let dropped = false;
      for (const [taskId, tempId] of Array.from(taskToTemp.entries())) {
        const holder = uploadingCards.get(tempId);
        if (!holder || lastActiveTasks[taskId] || lastArchivedTasks[taskId]) continue;
        if (!(holder.boundAt < askedAt)) continue;
        removeUploadingCard(tempId, false);
        dropped = true;
      }
      if (dropped) debouncedLoadBooksWs();
    }

    async function fetchTasksFromAPI() {
      const icon = document.getElementById('ops-refresh-icon');
      if (icon) icon.classList.add('fa-spin');
      const askedAt = Date.now();
      try {
        const res = await apiFetch('/api/tasks');
        if (!res?.ok) return;
        const data = await res.json();
        window.lastActiveTasks = data.active || {};
        window.lastArchivedTasks = data.archived || {};
        if (typeof updateOpsUI === 'function') {
          updateOpsUI(lastActiveTasks, lastArchivedTasks);
        }
        if (typeof updateUploadCards === 'function') {
          updateUploadCards({ ...lastActiveTasks, ...lastArchivedTasks });
        }
        dropForgottenUploadCards(askedAt);
      } catch (e) {
        console.warn('fetchTasksFromAPI hatası:', e);
      } finally {
        if (icon) {
          setTimeout(() => icon.classList.remove('fa-spin'), 400);
        }
      }
    }

    window.apiTelegramStatus = apiTelegramStatus;
    window.apiTelegramSendCode = apiTelegramSendCode;
    window.apiTelegramUpdateChannel = apiTelegramUpdateChannel;
    window.apiTelegramVerify = apiTelegramVerify;
    window.apiTelegramSync = apiTelegramSync;
    window.apiTelegramDisconnect = apiTelegramDisconnect;
    window.apiReanalyzeBook = apiReanalyzeBook;
    window.handleTelegramDownloadingCard = handleTelegramDownloadingCard;
    window.handleTelegramCardSkipped = handleTelegramCardSkipped;
    window.cleanupTelegramDlCards = cleanupTelegramDlCards;
    window.fetchTasksFromAPI = fetchTasksFromAPI;
    window.removeUploadingCard = removeUploadingCard;
    window.uploadingCards = uploadingCards;
    window.esc = esc;
    window.encData = encData;

