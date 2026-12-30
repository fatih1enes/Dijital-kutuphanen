/* ═══════════ ui_logs.js — Live Log Monitoring & Diagnostic Console ═══════════ */
    const LOGS_DOM_DEFAULT_LIMIT = 150;
    window._logsVisibleLimit = LOGS_DOM_DEFAULT_LIMIT;

    function showOlderLogs() {
      window._logsVisibleLimit = (window._logsVisibleLimit || LOGS_DOM_DEFAULT_LIMIT) + 200;
      renderLogsModalBody(true);
    }
    window.showOlderLogs = showOlderLogs;

    function openLogsModal() {
      const body = document.getElementById('logs-body');
      if (!body) return;
      openWindow('logs-modal');
      window.unreadLogErrors = 0;
      window._logsVisibleLimit = LOGS_DOM_DEFAULT_LIMIT;
      window.isLogAutoScroll = true;
      updateHeaderLogsBadge();

      if ((window.cachedLogs || []).length === 0) {
        fetchAndRenderLogs().catch(() => {});
      } else {
        updateCategoryCounters();
        renderLogsModalBody(true);
      }

      // Yukarı kaydırınca akış peşinden gelmez, en alta dönünce yeniden izler
      if (!body._scrollHandlerBound) {
        body._scrollHandlerBound = true;
        body.addEventListener('scroll', () => {
          window.isLogAutoScroll = (body.scrollHeight - body.scrollTop - body.clientHeight) < 40;
          syncLogsLatestButton();
        }, { passive: true });
      }
    }

    function syncLogsLatestButton() {
      const btn = document.getElementById('logs-latest');
      if (btn) btn.hidden = window.isLogAutoScroll;
    }

    function closeLogsModalDirect() {
      closeModalWithAnimation('logs-modal', () => {
        const body = document.getElementById('logs-body');
        if (body) body.innerHTML = '';
        window._logsVisibleLimit = LOGS_DOM_DEFAULT_LIMIT;
        updateHeaderLogsBadge();
      });
    }

    function setLogCategory(value) {
      window.currentLogCategory = value;
      window._logsVisibleLimit = LOGS_DOM_DEFAULT_LIMIT;
      renderLogsModalBody();
    }

    function setLogLevel(value) {
      window.currentLogLevel = value;
      window._logsVisibleLimit = LOGS_DOM_DEFAULT_LIMIT;
      renderLogsModalBody();
    }

    let _searchDebounce = null;
    function handleLogSearchInput(val) {
      window.currentLogSearch = String(val || '').trim().toLowerCase();
      window._logsVisibleLimit = LOGS_DOM_DEFAULT_LIMIT;
      clearTimeout(_searchDebounce);
      _searchDebounce = setTimeout(() => {
        renderLogsModalBody();
      }, 120);
    }

    function toggleLogPause() {
      window.isLogLivePaused = !window.isLogLivePaused;
      const btn = document.getElementById('logs-toggle-pause');
      if (btn) btn.textContent = window.isLogLivePaused ? 'Akışı sürdür' : 'Akışı durdur';
      if (!window.isLogLivePaused) renderLogsModalBody();
    }

    function scrollLogsToBottom() {
      const body = document.getElementById('logs-body');
      if (!body) return;
      window.isLogAutoScroll = true;
      body.scrollTop = body.scrollHeight;
      syncLogsLatestButton();
    }

    async function clearLogsUI() {
      const ok = await (window.showAppConfirm ? window.showAppConfirm('Kitapların etkilenmez, yalnız bu liste boşalır.', 'Kayıtlar temizlensin mi?', 'Temizle', true) : Promise.resolve(confirm('Kayıtlar temizlensin mi?')));
      if (!ok) {
        return;
      }
      try {
        const fetcher = typeof apiFetch === 'function' ? apiFetch : fetch;
        const res = await fetcher('/api/logs/clear', { method: 'POST' });
        if (!res) return;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        window.cachedLogs = [];
        window.unreadLogErrors = 0;
        updateHeaderLogsBadge();
        updateCategoryCounters();
        renderLogsModalBody();
        showToast("Kayıtlar temizlendi.", "success");
      } catch (err) {
        // Log temizleme işlemi başarısız olduğunda konsola yaz ve kullanıcıyı bilgilendir
        console.error("Log temizleme hatası:", err);
        showToast("Kayıtlar temizlenemedi.", "error");
      }
    }

    function exportLogs(format) {
      window.location.href = `/api/logs/export?format=${encodeURIComponent(format)}`;
    }

    function copyLogEntry(logId, btn) {
      const log = cachedLogs.find(l => String(l.id) === String(logId));
      if (!log) return;
      const text = `[${log.iso || new Date(log.ts * 1000).toLocaleString('tr-TR')}] [${log.level || 'INFO'}] [${log.category || 'system'}] ${log.message}` +
        (log.context && Object.keys(log.context).length > 0 ? `\nContext: ${JSON.stringify(log.context, null, 2)}` : '');

      navigator.clipboard.writeText(text).then(() => {
        btn.textContent = 'Kopyalandı';
        setTimeout(() => { btn.textContent = 'Kopyala'; }, 1500);
      }).catch(() => showToast('Kopyalanamadı.', 'error'));
    }

    function updateCategoryCounters() {
      const logs = window.cachedLogs || [];
      const byCategory = new Map();
      const byLevel = new Map();
      for (const l of logs) {
        byCategory.set(l?.category, (byCategory.get(l?.category) || 0) + 1);
        const level = (l?.level || '').toUpperCase();
        byLevel.set(level, (byLevel.get(level) || 0) + 1);
      }
      const label = (id, counts) => {
        for (const opt of document.getElementById(id)?.options || []) {
          opt.dataset.name ||= opt.textContent;
          const n = opt.value === 'all' ? logs.length : (counts.get(opt.value) || 0);
          opt.textContent = `${opt.dataset.name} (${n})`;
        }
      };
      label('logs-category', byCategory);
      label('logs-level', byLevel);
    }

    function updateHeaderLogsBadge() {
      const badge1 = document.getElementById('header-logs-badge');
      const modal = document.getElementById('logs-modal');
      const isOpen = modal?.classList?.contains('open');
      const show = !isOpen && (window.unreadLogErrors || 0) > 0;

      if (badge1) badge1.style.display = show ? 'block' : 'none';
    }

    function highlightLogText(text, query) {
      if (!query) return esc(text);
      const safeText = esc(text);
      const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
      const regex = new RegExp(`(${escaped})`, 'gi');
      return safeText.replace(regex, '<mark class="log-match">$1</mark>');
    }

    function renderLogsModalBody(force = false) {
      const modal = document.getElementById('logs-modal');
      if (!force && (!modal || !modal.classList.contains('open'))) return;

      const body = document.getElementById('logs-body');
      if (!body) return;

      const logs = window.cachedLogs || [];
      if (logs.length === 0) {
        body.innerHTML = '<p class="win-empty">Henüz kayıt yok.</p>';
        const counter = document.getElementById('logs-counter-info');
        if (counter) counter.textContent = '';
        return;
      }

      const q = window.currentLogSearch || '';
      const cat = window.currentLogCategory || 'all';
      const lvl = window.currentLogLevel || 'all';

      const filtered = logs.filter(l => {
        if (cat !== 'all' && l.category !== cat) return false;
        if (lvl !== 'all' && (l.level || '').toUpperCase() !== lvl) return false;
        if (q) {
          const msg = (l.message || '').toLowerCase();
          const catName = (l.category || '').toLowerCase();
          const lvlName = (l.level || '').toLowerCase();
          const ctx = JSON.stringify(l.context || {}).toLowerCase();
          if (!msg.includes(q) && !ctx.includes(q) && !catName.includes(q) && !lvlName.includes(q)) return false;
        }
        return true;
      });

      const counter = document.getElementById('logs-counter-info');
      if (counter) {
        counter.textContent = filtered.length === logs.length ? `${logs.length} kayıt.` : `${logs.length} kayıttan ${filtered.length} tanesi.`;
      }

      if (filtered.length === 0) {
        body.innerHTML = '<p class="win-empty">Buna uyan kayıt yok.</p>';
        return;
      }

      const limit = window._logsVisibleLimit || LOGS_DOM_DEFAULT_LIMIT;
      const hiddenCount = Math.max(0, filtered.length - limit);
      const visibleLogs = hiddenCount > 0 ? filtered.slice(filtered.length - limit) : filtered;
      const olderBanner = hiddenCount > 0
        ? `<button type="button" class="link-btn logs-older" onclick="showOlderLogs()">Daha eski kayıtları göster (${hiddenCount})</button>`
        : '';

      const openIds = new Set([...body.querySelectorAll('details[open]')].map(d => d.id));
      body.innerHTML = olderBanner + renderLogCardsHtml(visibleLogs, q);
      openIds.forEach(id => { const d = document.getElementById(id); if (d) d.open = true; });

      if (window.isLogAutoScroll && !window.isLogLivePaused) {
        body.scrollTop = body.scrollHeight;
      }
      syncLogsLatestButton();
    }

    const LOG_LEVEL_NAMES = { ERROR: 'Hata', WARNING: 'Uyarı', INFO: 'Bilgi', DEBUG: 'Geliştirici' };
    const LOG_CATEGORY_NAMES = { upload: 'Kitap ekleme', ai_analyze: 'Yapay zekâ özeti', ai_raw: 'Yapay zekânın ham yanıtı', ai_chat: 'Sohbet', pdf: 'PDF ve metin tanıma', filesystem: 'Dosyalar', security: 'Giriş ve erişim', system: 'Uygulama' };

    function _renderSingleLogCard(l, i, q) {
      const logId = esc(String(l.id || `idx_${i}_${l.ts || ''}`));
      const time = l.iso ? l.iso.split(' ')[1] : new Date((l.ts || 0) * 1000).toLocaleTimeString('tr-TR');
      const level = (l.level || 'INFO').toUpperCase();
      const context = Object.entries(l.context || {});
      const details = context.map(([key, v]) => {
        const value = typeof v === 'object' ? JSON.stringify(v, null, 2) : String(v);
        return `<dt>${esc(key)}</dt><dd>${highlightLogText(value, q)}</dd>`;
      }).join('');
      return `
        <article class="log-row log-${level.toLowerCase()}">
          <p class="log-meta"><time title="${esc(l.iso || '')}">${esc(time)}</time><strong>${LOG_LEVEL_NAMES[level] || esc(level)}</strong><span>${esc(LOG_CATEGORY_NAMES[l.category] || l.category || 'Uygulama')}</span></p>
          <p class="log-message">${highlightLogText(l.message || '', q)}</p>
          ${details ? `
          <details id="log-more-${logId}">
            <summary>Ayrıntı</summary>
            <dl>${details}</dl>
            <button type="button" class="link-btn" onclick="copyLogEntry('${logId}', this)">Kopyala</button>
          </details>` : ''}
        </article>`;
    }

    function renderLogCardsHtml(filtered, q) {
      let html = '';
      for (let i = 0; i < filtered.length; i++) {
        html += _renderSingleLogCard(filtered[i], i, q);
      }
      return html;
    }

    async function fetchAndRenderLogs() {
      try {
        const fetcher = typeof apiFetch === 'function' ? apiFetch : fetch;
        const res = await fetcher('/api/logs?limit=800');
        if (!res || !res.ok) throw new Error(`HTTP ${res ? res.status : 'network'}`);
        const data = await res.json();
        window.cachedLogs = Array.isArray(data.logs) ? data.logs : [];
        updateCategoryCounters();
        renderLogsModalBody();
      } catch {
        // UI fallback when logs endpoint is unreachable
        const body = document.getElementById('logs-body');
        if (body) body.innerHTML = '<p class="win-empty">Kayıtlar alınamadı. Uygulamanın açık olduğundan emin ol.</p>';
      }
    }

    function refreshOpsSystemStrip() {
      const state = window._wsConnectionState || 'online';
      const text = document.getElementById('logs-status-text');
      if (text) text.textContent = state === 'online' ? '' : (state === 'reconnecting' ? 'Sunucuya yeniden bağlanıyor…' : 'Sunucuyla bağlantı yok.');
    }
    window.refreshOpsSystemStrip = refreshOpsSystemStrip;

    function openBookFromOps(fileHash) {
      if (!fileHash) return;
      const allB = window.allBooks || [];
      const book = allB.find(b => b.dosya_hash === fileHash || b.hash === fileHash);
      if (book && typeof openModal === 'function') {
        if (typeof closeOpsCenterSmooth === 'function') closeOpsCenterSmooth({ restoreFocus: false });
        openModal(book);
      } else if (typeof loadBooksFromAPI === 'function') {
        loadBooksFromAPI().then(() => {
          const b = (window.allBooks || []).find(x => x.dosya_hash === fileHash || x.hash === fileHash);
          if (b && typeof openModal === 'function') {
            if (typeof closeOpsCenterSmooth === 'function') closeOpsCenterSmooth({ restoreFocus: false });
            openModal(b);
          }
        }).catch(err => console.error("Book open from ops error:", err));
      }
    }
    window.openBookFromOps = openBookFromOps;

    function getTaskPhaseLabel(pct, msg = '') {
      const m = String(msg || '');
      if (pct >= 90 || m.includes('Veritabanı')) return 'Rafa konuyor';
      if (pct >= 70 || m.includes('Kapak') || m.includes('arşivleniyor')) return 'Kapağı hazırlanıyor';
      if (pct >= 25 || /yapay zek|GEMINI|\bAI\b/i.test(m)) return 'Özeti çıkarılıyor';
      return 'Okunuyor';
    }

    function formatTimeAgo(ts) {
      if (!ts) return '';
      const diff = Math.max(0, Math.floor(Date.now() / 1000 - ts));
      if (diff < 60) return 'az önce';
      if (diff < 3600) return `${Math.floor(diff / 60)} dakika önce`;
      if (diff < 86400) return `${Math.floor(diff / 3600)} saat önce`;
      return `${Math.floor(diff / 86400)} gün önce`;
    }

    function renderOpsActiveCard(t, pct) {
      return `
        <article class="ops-row" data-task-id="${esc(t.id)}" data-task-status="active">
          <h4>${esc(t.filename || 'Yeni kitap')}</h4>
          <p class="ops-phase">${esc(getTaskPhaseLabel(pct, t.log_message))}</p>
          <div class="ops-track"><span style="transform:scaleX(${(pct / 100).toFixed(3)})"></span></div>
        </article>`;
    }

    function renderOpsSuccessCard(t, title, author, bookHash) {
      const note = [author, formatTimeAgo(t.last_update || t.archived_at)].filter(Boolean).join(', ');
      const inner = `<h4>${esc(title)}</h4><p class="ops-note">${esc(note)}</p>`;
      return `<article class="ops-row" data-task-id="${esc(t.id)}" data-task-status="success">${
        bookHash ? `<button type="button" onclick="openBookFromOps('${esc(bookHash)}')">${inner}</button>` : inner
      }</article>`;
    }

    function renderOpsErrorCard(t) {
      return `
        <article class="ops-row" data-task-id="${esc(t.id)}" data-task-status="error">
          <h4>${esc(t.filename || 'Dosya')}</h4>
          <p class="ops-error">${esc(t.log_message || 'Eklenemedi. Nedeni kayıtlarda yazıyor olabilir.')}</p>
          <p class="ops-note">${formatTimeAgo(t.last_update || t.archived_at)}</p>
        </article>`;
    }

    function renderOpsEmptyState() {
      return '<p class="win-empty">Şu an çalışan bir iş yok. Kitap eklediğinde ilerlemesi burada görünür.</p>';
    }

    function handleCompletedTaskRefreshes(completedEntries) {
      let needsReload = false;
      completedEntries.forEach(t => {
        if (t.status === 'success' && !window.completedTasks.has(t.id)) {
          window.completedTasks.add(t.id);
          needsReload = true;
        }
      });
      if (needsReload) {
        if (typeof debouncedLoadBooksWs === 'function') {
          debouncedLoadBooksWs();
        } else if (typeof loadBooksFromAPI === 'function') {
          loadBooksFromAPI().catch(err => console.error("Book reload failed:", err));
        }
      }
    }

    const OPS_RING_CIRCUMFERENCE = 56.55;

    function _setOpsRingProgress(pct) {
      const ringFill = document.getElementById('ops-ring-fill');
      if (!ringFill) return;
      const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
      ringFill.style.strokeDasharray = String(OPS_RING_CIRCUMFERENCE);
      ringFill.style.strokeDashoffset = (OPS_RING_CIRCUMFERENCE - (clamped / 100) * OPS_RING_CIRCUMFERENCE).toFixed(2);
    }

    function _renderActiveOpsBadges(activeCount, avgPct = 10, primarySummary = '') {
      const toggleBtn = document.getElementById('ops-toggle');
      const floatingBadge = document.getElementById('ops-badge');
      const pillLabel = document.getElementById('ops-pill-label');
      const pillSublabel = document.getElementById('ops-pill-sublabel');

      if (window._opsCompleteTimer) {
        clearTimeout(window._opsCompleteTimer);
        window._opsCompleteTimer = null;
      }

      if (floatingBadge) {
        floatingBadge.textContent = activeCount;
        floatingBadge.style.display = 'inline-flex';
      }
      if (pillLabel) {
        pillLabel.textContent = activeCount === 1 ? 'Ekleniyor' : `${activeCount} kitap`;
      }
      if (pillSublabel) {
        pillSublabel.textContent = primarySummary || `%${avgPct}`;
      }
      _setOpsRingProgress(avgPct);

      if (toggleBtn) {
        toggleBtn.classList.remove('is-recently-done');
        toggleBtn.classList.add('is-processing', 'has-active-tasks');
        toggleBtn.title = `${activeCount} kitap ekleniyor`;
      }
    }

    function _renderIdleOpsBadges(justCompleted = false) {
      const toggleBtn = document.getElementById('ops-toggle');
      const floatingBadge = document.getElementById('ops-badge');
      const pillLabel = document.getElementById('ops-pill-label');
      const pillSublabel = document.getElementById('ops-pill-sublabel');
      const wsState = window._wsConnectionState || 'online';
      const wsOfflineNote = wsState === 'online'
        ? ''
        : (wsState === 'reconnecting' ? 'Bağlanıyor…' : 'Çevrimdışı');

      if (floatingBadge) floatingBadge.style.display = 'none';

      _setOpsRingProgress(justCompleted ? 100 : 0);

      if (toggleBtn) {
        toggleBtn.classList.remove('is-processing', 'has-active-tasks');
      }

      if (justCompleted) {
        if (window._opsCompleteTimer) clearTimeout(window._opsCompleteTimer);
        if (toggleBtn) toggleBtn.classList.add('is-recently-done');
        if (pillLabel) pillLabel.textContent = 'Bitti';
        if (pillSublabel) pillSublabel.textContent = '';
        if (toggleBtn) toggleBtn.title = 'Bitti';
        window._opsCompleteTimer = setTimeout(() => {
          window._opsCompleteTimer = null;
          _setOpsRingProgress(0);
          if (toggleBtn) {
            toggleBtn.classList.remove('is-recently-done');
            toggleBtn.title = 'Etkinlik';
          }
          if (pillLabel) pillLabel.textContent = 'Etkinlik';
          if (pillSublabel) pillSublabel.textContent = wsOfflineNote;
        }, 3200);
      } else if (!window._opsCompleteTimer) {
        if (pillLabel) pillLabel.textContent = 'Etkinlik';
        if (pillSublabel) pillSublabel.textContent = wsOfflineNote;
        if (toggleBtn) toggleBtn.title = 'Etkinlik';
      }
    }

    function updateOpsBadges(activeCount, completedCount, totalCount, avgPct = 0, primarySummary = '') {
      refreshOpsSystemStrip();

      const prevCount = window._opsPrevActiveCount || 0;
      const justCompleted = prevCount > 0 && activeCount === 0;
      window._opsPrevActiveCount = activeCount;

      if (activeCount > 0) {
        _renderActiveOpsBadges(activeCount, avgPct, primarySummary);
      } else {
        _renderIdleOpsBadges(justCompleted);
      }
    }

    function _createOpsElementFromHtml(html) {
      const tpl = document.createElement('template');
      tpl.innerHTML = html.trim();
      return tpl.content.firstElementChild;
    }

    function _patchActiveOpsCard(card, t, pct) {
      const setText = (sel, text) => {
        const el = card.querySelector(sel);
        if (el && el.textContent !== text) el.textContent = text;
      };
      setText('h4', t.filename || 'Yeni kitap');
      setText('.ops-phase', getTaskPhaseLabel(pct, t.log_message));
      const bar = card.querySelector('.ops-track span');
      if (bar) bar.style.transform = `scaleX(${(pct / 100).toFixed(3)})`;
    }

    function _buildSectionDivider(key, text) {
      const h = document.createElement('h3');
      h.dataset.sectionKey = key;
      h.textContent = text;
      return h;
    }

    function reconcileOpsBody(body, list) {
      if (list.length === 0) {
        if (!body.querySelector('.win-empty')) body.innerHTML = renderOpsEmptyState();
        return;
      }

      const scroll = body.scrollTop;
      const rows = new Map();
      const prevRects = new Map();
      body.querySelectorAll('.ops-row').forEach(el => {
        rows.set(el.dataset.taskId, el);
        prevRects.set(el.dataset.taskId, el.getBoundingClientRect());
      });
      const titles = new Map([...body.querySelectorAll('[data-section-key]')].map(el => [el.dataset.sectionKey, el]));

      const wanted = [];
      const fresh = [];
      const seen = new Set();
      for (const t of list) {
        const status = t.status === 'success' || t.status === 'error' ? t.status : 'active';
        const section = status === 'active' ? 'active' : 'done';
        if (!seen.has(section)) {
          seen.add(section);
          wanted.push(titles.get(section) || _buildSectionDivider(section, section === 'active' ? 'Şimdi' : 'Bitenler'));
        }

        const pct = Math.min(100, Math.max(status === 'active' ? 5 : 0, t.percentage || 0));
        let row = rows.get(String(t.id));
        if (row && row.dataset.taskStatus === status) {
          if (status === 'active') _patchActiveOpsCard(row, t, pct);
        } else {
          const data = t.task_data || {};
          let html = '';
          if (status === 'active') html = renderOpsActiveCard(t, pct);
          else if (status === 'error') html = renderOpsErrorCard(t);
          else html = renderOpsSuccessCard(t, readableTitle(data.kitap_adi || t.filename) || 'Yeni kitap', knownAuthor({ author: data.yazar }), data.dosya_hash || '');
          const next = _createOpsElementFromHtml(html);
          if (!row) fresh.push(next);
          row = next;
        }
        wanted.push(row);
      }

      const keep = new Set(wanted);
      Array.from(body.children).forEach(el => { if (!keep.has(el)) el.remove(); });
      wanted.forEach((el, i) => {
        if (body.children[i] !== el) body.insertBefore(el, body.children[i] || null);
      });
      body.scrollTop = scroll;

      if (window.Motion?.flip && prevRects.size > 0) {
        window.Motion.flip(body, prevRects, { selector: '.ops-row', newlyRevealed: fresh, duration: 260 });
      }
    }

    function updateOpsUI(activeTasks, archivedTasks = {}, opts = {}) {
      const body = document.getElementById('ops-body');
      const opsCenter = document.getElementById('ops-center');

      const activeEntries = Object.entries(activeTasks || {})
        .filter(([_, t]) => t && t.status !== 'success' && t.status !== 'error')
        .map(([id, t]) => ({ id, ...t, isActive: true }))
        .sort((a, b) => (b.last_update || 0) - (a.last_update || 0));

      const archivedRaw = [
        ...Object.entries(activeTasks || {}).filter(([_, t]) => t && (t.status === 'success' || t.status === 'error')),
        ...Object.entries(archivedTasks || {})
      ].map(([id, t]) => ({ id, ...t, isActive: false }))
       .sort((a, b) => (b.last_update || b.archived_at || 0) - (a.last_update || a.archived_at || 0));

      const completedSeen = new Set();
      const completedEntries = [];
      for (const t of archivedRaw) {
        if (!completedSeen.has(t.id)) {
          completedSeen.add(t.id);
          completedEntries.push(t);
        }
      }

      handleCompletedTaskRefreshes(completedEntries);

      // Update Header Badges & Ambient Pill immediately
      const activeCount = activeEntries.length;
      const completedCount = completedEntries.length;
      const totalCount = activeCount + completedCount;

      let avgPct = 0;
      let primarySummary = '';
      if (activeCount > 0) {
        avgPct = Math.round(
          activeEntries.reduce((acc, t) => acc + Math.min(99, Math.max(8, Number(t.percentage) || 10)), 0) / activeCount
        );
        primarySummary = `%${avgPct}`;
      }

      updateOpsBadges(activeCount, completedCount, totalCount, avgPct, primarySummary);

      if (!body) return;

      // Kapalı çekmece içinde gereksiz DOM uzlaştırmasını açılış anına ertele
      const isDrawerOpen = Boolean(opsCenter && opsCenter.classList.contains('active'));
      if (!isDrawerOpen && !opts.forceBody) {
        window._opsBodyDirty = true;
        return;
      }

      window._opsBodyDirty = false;
      reconcileOpsBody(body, [...activeEntries, ...completedEntries]);
    }

    let _opsRafPending = 0;
    let _opsQueuedArgs = null;

    function scheduleOpsUIUpdate(activeTasks, archivedTasks = {}) {
      _opsQueuedArgs = { activeTasks, archivedTasks };
      if (_opsRafPending) return;
      _opsRafPending = requestAnimationFrame(() => {
        _opsRafPending = 0;
        const payload = _opsQueuedArgs;
        _opsQueuedArgs = null;
        if (payload) {
          updateOpsUI(payload.activeTasks, payload.archivedTasks);
        }
      });
    }
    window.scheduleOpsUIUpdate = scheduleOpsUIUpdate;

    function flushOpsBodyIfDirty() {
      if (window._opsBodyDirty || _opsRafPending) {
        if (_opsRafPending) {
          cancelAnimationFrame(_opsRafPending);
          _opsRafPending = 0;
        }
        const payload = _opsQueuedArgs;
        _opsQueuedArgs = null;
        updateOpsUI(
          payload ? payload.activeTasks : (window.lastActiveTasks || {}),
          payload ? payload.archivedTasks : (window.lastArchivedTasks || {}),
          { forceBody: true }
        );
      } else {
        refreshOpsSystemStrip();
      }
    }
    window.flushOpsBodyIfDirty = flushOpsBodyIfDirty;

    function excelSafe(str) {
      const value = String(str || '');
      return /^[=+\-@]/.test(value) ? `'${value}` : value;
    }

    // Sınıra yaklaşınca kalan harf sayısını söyler
    function updateChatCounter() {
      const left = 1000 - (document.getElementById('chat-input')?.value.length || 0);
      const el = document.getElementById('chat-char-count');
      if (el) el.textContent = left <= 100 ? `${left} harf kaldı` : '';
    }

    let _xlsxLoadPromise = null;
    function ensureXlsxLoaded() {
      if (window.XLSX) return Promise.resolve(window.XLSX);
      if (_xlsxLoadPromise) return _xlsxLoadPromise;
      _xlsxLoadPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = `/static/vendor/xlsx/xlsx.mini.min.js?v=${document.documentElement.dataset.surum}`;
        script.onload = () => resolve(window.XLSX);
        script.onerror = () => {
          _xlsxLoadPromise = null;
          reject(new Error('Excel kütüphanesi yüklenemedi.'));
        };
        document.head.appendChild(script);
      });
      return _xlsxLoadPromise;
    }

    async function exportToExcel() {
      if (!allBooks || allBooks.length === 0) {
        showToast("Dışa aktarılacak kitap bulunamadı.", "warning");
        return;
      }

      try {
        await ensureXlsxLoaded();
      } catch (err) {
        showToast(err?.message || "Excel dışa aktarma kütüphanesi yüklenemedi.", "error");
        return;
      }

      // Format data for Excel
      const data = allBooks.map(b => ({
        "Kitap Adı": excelSafe(b.title || ""),
        "Yazar": excelSafe(b.author || ""),
        "Kategori": excelSafe(b.category || ""),
        "Alt Kategori": excelSafe(b.subcat || ""),
        "Özet": excelSafe(b.summary || ""),
        "Anahtar Kelimeler": excelSafe(b.keywords || ""),
        "Dosya Adı": excelSafe(b.file || ""),
        "Favori": b.is_favorite ? "Evet" : "Hayır",
        "Kapak Var": b.has_cover ? "Evet" : "Hayır"
      }));

      // Create Excel workbook
      const ws = XLSX.utils.json_to_sheet(data);
      const wb = XLSX.utils.book_new();

      // Set column widths for a cleaner look
      const wscols = [
        { wch: 35 }, { wch: 25 }, { wch: 20 }, { wch: 20 }, { wch: 80 }, { wch: 30 }, { wch: 30 }, { wch: 10 }, { wch: 10 }
      ];
      ws['!cols'] = wscols;

      XLSX.utils.book_append_sheet(wb, ws, "Kütüphane Kayıtları");

      // Dosyayı indir
      XLSX.writeFile(wb, "Dijital_Kutuphane_Yedegi.xlsx");
    }

