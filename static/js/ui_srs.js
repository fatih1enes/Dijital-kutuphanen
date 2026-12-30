/* ════════════════════════════════════════════════════════════════════════════════
 * ui_srs.js — Focused Reading Session Heartbeat, 365d Heatmap & FSRS-5 Studio
 * ════════════════════════════════════════════════════════════════════════════════ */

(function () {
  let _lastInteractionTs = Date.now();
  let _accumulatedFocusSec = 0;
  let _lastRecordedPage = 1;
  let _pagesDeltaAccum = 0;

  let _srsQueue = [];
  let _srsIndex = 0;
  let _srsRevealed = false;
  let _srsTotal = 0;
  let _srsDue = 0;
  let _srsSending = false;
  let _activeStatsSubtab = 'analytics';

  function _markReaderInteraction() {
    _lastInteractionTs = Date.now();
  }

  ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(evName => {
    window.addEventListener(evName, _markReaderInteraction, { passive: true });
  });

  async function flushReadingHeartbeat() {
    if (_accumulatedFocusSec < 5 || typeof activeWorkspaceBook === 'undefined' || !activeWorkspaceBook?.hash) {
      return;
    }
    const secToSend = _accumulatedFocusSec;
    const pgDelta = _pagesDeltaAccum;
    const curPage = typeof pdfPageNum !== 'undefined' ? (pdfPageNum || 1) : 1;
    _accumulatedFocusSec = 0;
    _pagesDeltaAccum = 0;

    const payload = {
      dosya_hash: activeWorkspaceBook.hash,
      delta_seconds: Math.min(600, secToSend),
      current_page: Math.max(1, curPage),
      pages_read_delta: Math.max(0, pgDelta)
    };

    try {
      if (!navigator.onLine && window.OfflineVault) {
        await window.OfflineVault.enqueueOfflineMutation('/api/analytics/heartbeat', 'POST', payload);
        return;
      }
      const res = await apiFetch('/api/analytics/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res && window.OfflineVault) {
        await window.OfflineVault.enqueueOfflineMutation('/api/analytics/heartbeat', 'POST', payload);
      }
    } catch (_err) {
      if (window.OfflineVault) {
        await window.OfflineVault.enqueueOfflineMutation('/api/analytics/heartbeat', 'POST', payload);
      }
    }
  }
  window.flushReadingHeartbeat = flushReadingHeartbeat;

  setInterval(() => {
    const readerOpen = document.getElementById('workspace-reader')?.classList.contains('open');
    if (!readerOpen || document.hidden || typeof activeWorkspaceBook === 'undefined' || !activeWorkspaceBook) {
      return;
    }
    // Pause timer automatically when reader is idle for >90 seconds
    if (Date.now() - _lastInteractionTs > 90000) {
      return;
    }
    _accumulatedFocusSec += 10;
    const curP = typeof pdfPageNum !== 'undefined' ? (pdfPageNum || 1) : 1;
    if (curP !== _lastRecordedPage) {
      if (curP > _lastRecordedPage && (curP - _lastRecordedPage) <= 10) {
        _pagesDeltaAccum += (curP - _lastRecordedPage);
      } else {
        _pagesDeltaAccum += 1;
      }
      _lastRecordedPage = curP;
    }
    if (_accumulatedFocusSec >= 30) {
      void flushReadingHeartbeat();
    }
  }, 10000);

  function switchStatsSubtab(tabName) {
    _activeStatsSubtab = tabName === 'srs' ? 'srs' : 'analytics';
    window.noteStatsTab?.(_activeStatsSubtab);
    const review = _activeStatsSubtab === 'srs';
    const anaPane = document.getElementById('stats-pane-analytics');
    const srsPane = document.getElementById('stats-pane-srs');
    if (anaPane) anaPane.style.display = review ? 'none' : 'block';
    if (srsPane) srsPane.style.display = review ? 'block' : 'none';
    if (review) void loadDueSrsCards();
    else void loadFocusedReadingAnalytics();
  }
  window.switchStatsSubtab = switchStatsSubtab;

  function _formatDuration(minutes) {
    const m = Math.max(0, Math.round(Number(minutes) || 0));
    if (m < 60) return `${m} dk`;
    const rest = m % 60;
    return rest ? `${Math.floor(m / 60)} sa ${rest} dk` : `${Math.floor(m / 60)} sa`;
  }

  const _asDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
  const _dayName = (iso, opts = { day: 'numeric', month: 'long' }) => _asDate(iso).toLocaleDateString('tr-TR', opts);

  // Bir sütun bir hafta, satırlar pazartesiden pazara. Telefonda yalnız son yarım yıl görünür.
  function renderReadingDays(days) {
    const grid = document.getElementById('reading-heatmap-grid');
    const months = document.getElementById('heatmap-months');
    const note = document.getElementById('heatmap-note');
    if (!grid || !days.length) return;

    const offset = (_asDate(days[0].date).getDay() + 6) % 7;
    const weekOf = (i) => Math.floor((i + offset) / 7) + 1;
    const weeks = weekOf(days.length - 1);
    const oldWeeks = Math.max(0, weeks - 27);
    const wrap = document.getElementById('heatmap');
    wrap.style.setProperty('--weeks', weeks);
    wrap.style.setProperty('--old', oldWeeks);

    let monthHtml = '';
    let lastLabelWeek = -9;
    grid.innerHTML = days.map((d, i) => {
      const week = weekOf(i);
      const old = week <= oldWeeks ? ' is-old' : '';
      if (d.date.endsWith('-01') && week - lastLabelWeek >= 3 && week <= weeks - 1) {
        lastLabelWeek = week;
        monthHtml += `<span class="${old.trim()}" style="--w:${week}">${_dayName(d.date, { month: 'short' })}</span>`;
      }
      const mins = Math.round((d.seconds || 0) / 60);
      const tip = d.seconds > 0
        ? `${_dayName(d.date)}: ${mins < 1 ? '1 dakikadan az' : _formatDuration(mins)}, ${d.pages || 0} sayfa`
        : `${_dayName(d.date)}: okumadın`;
      return `<span class="heatmap-cell lvl-${d.level || 0}${old}" style="--w:${week};--d:${(i + offset) % 7 + 1}" title="${esc(tip)}"></span>`;
    }).join('');
    if (months) months.innerHTML = monthHtml;

    const read = days.filter(d => d.seconds > 0);
    if (!note) return;
    if (!read.length) {
      note.textContent = 'Henüz kayıtlı bir okuman yok. Bir kitabı açıp okumaya başlayınca günler boyanır.';
      return;
    }
    const best = read.reduce((a, b) => (b.seconds > a.seconds ? b : a));
    note.textContent = `Son bir yılda ${read.length} gün okudun. En uzunu ${_dayName(best.date)}: ${_formatDuration(Math.max(1, best.seconds / 60))}.`;
  }

  function smallCoverHtml(book) {
    if (!book) return '';
    return `<span class="eta-cover">${book.has_cover ? coverImgHtml(book) : coverArtHtml(book)}</span>`;
  }

  // Son yedi gün: gün gün okuma süresi ve o gün açılan kitaplar
  function renderReadingWeek(days, booksByDay) {
    const bars = document.getElementById('week-bars');
    if (!bars || days.length < 14) return;
    const minutes = (list) => Math.round(list.reduce((sum, d) => sum + (d.seconds || 0), 0) / 60);
    const week = days.slice(-7);
    const total = minutes(week);
    const diff = total - minutes(days.slice(-14, -7));
    document.getElementById('week-title').textContent = total ? `Son yedi günde ${_formatDuration(total)} okudun` : 'Son yedi günde hiç okumadın';
    let note = 'Önceki yedi günle aynı.';
    if (!total) note = 'Bir kitap açtığında süresi buraya eklenir.';
    else if (diff) note = `Önceki yedi günden ${_formatDuration(Math.abs(diff))} ${diff > 0 ? 'fazla' : 'az'}.`;
    document.getElementById('week-note').textContent = note;
    const byHash = new Map((window.allBooks || []).map(b => [b.hash, b]));
    const most = Math.max(...week.map(d => d.seconds || 0), 600);
    bars.innerHTML = week.map((d, i) => {
      const mins = Math.round((d.seconds || 0) / 60);
      const today = i === week.length - 1;
      const books = (booksByDay?.[d.date] || []).map(hash => byHash.get(hash)).filter(Boolean);
      const names = books.map(b => readableTitle(b.title)).join(', ');
      const tip = `${_dayName(d.date)}: ${mins ? _formatDuration(mins) : 'okumadın'}${names ? `, ${names}` : ''}`;
      return `<div class="week-day${today ? ' is-today' : ''}" title="${esc(tip)}">
        <div class="week-day-bar">${mins ? `<div class="week-day-time">${_formatDuration(mins)}</div><span style="--oran:${((d.seconds || 0) / most).toFixed(3)}"></span>` : ''}</div>
        <div class="week-day-name">${today ? 'Bugün' : _dayName(d.date, { weekday: 'short' })}</div>
        <div class="week-day-books">${books.slice(0, 2).map(smallCoverHtml).join('')}</div>
      </div>`;
    }).join('');
    if (isMotionReduced()) return;
    bars.querySelectorAll('.week-day-bar span').forEach(el => el.animate(
      [{ transform: 'scaleY(0)' }, { transform: 'none' }],
      { duration: 380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    ));
  }

  async function loadFocusedReadingAnalytics() {
    // Daha önce çizilen bilgi durur; hiç çizilmediyse boş başlıklar yerine neden yazılır
    const drawn = Boolean(document.getElementById('reading-focus-kpis')?.childElementCount);
    const page = document.getElementById('stats-pane-analytics');
    if (!drawn && isServerLost()) page?.classList.add('is-unavailable');
    try {
      const [anaRes, srsRes] = await Promise.all([
        apiFetch('/api/analytics/reading'),
        apiFetch('/api/srs/due')
      ]);

      if (srsRes?.ok) {
        const srsData = await srsRes.json();
        window.setDueCount?.(srsData?.summary?.due || 0);
      }

      if (!anaRes?.ok) throw new Error(`HTTP ${anaRes?.status}`);
      const data = await anaRes.json();
      page?.classList.remove('is-unavailable');

      const kpiWrap = document.getElementById('reading-focus-kpis');
      if (kpiWrap) {
        const figures = [
          ['Bugün', _formatDuration(data.today_minutes)],
          ['Üst üste', `${data.streak_days || 0} gün`],
          ['Bir saatte', data.speed_measured ? `${Math.round(data.pages_per_hour)} sayfa` : 'Biraz okuyunca çıkar'],
          ['Son bir yılda', `${Number(data.total_hours || 0).toLocaleString('tr-TR')} saat`]
        ];
        kpiWrap.innerHTML = figures.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('');
      }

      if (Array.isArray(data.heatmap)) {
        renderReadingWeek(data.heatmap, data.week_books);
        renderReadingDays(data.heatmap);
      }

      const etaEl = document.getElementById('reading-eta-list');
      if (etaEl) {
        const books = Array.isArray(data.eta_books) ? data.eta_books : [];
        const byHash = new Map((window.allBooks || []).map(b => [b.hash, b]));
        etaEl.innerHTML = books.length === 0
          ? '<p class="stats-note">Yarım bıraktığın kitap yok.</p>'
          : `<ul class="eta-list">${books.map(b => `
              <li><button type="button" onclick="openWorkspaceAtPage('${esc(b.dosya_hash)}', ${Number(b.okunulan_sayfa) || 1})">
                ${smallCoverHtml(byHash.get(b.dosya_hash))}
                <span class="eta-text">
                  <strong>${esc(readableTitle(b.kitap_adi))}</strong>
                  <small>${b.remaining_pages} sayfa kaldı${data.speed_measured ? `, yaklaşık ${_formatDuration(b.eta_minutes)}` : ''}</small>
                  <span class="eta-track" aria-label="Yüzde ${b.progress_pct} okundu" role="img"><span style="width:${b.progress_pct}%"></span></span>
                </span>
              </button></li>`).join('')}</ul>`;
      }
    } catch (err) {
      console.warn('Okuma istatistikleri alınamadı:', err);
      if (!drawn) page?.classList.add('is-unavailable');
      void noteServerLost();
    }
  }
  window.loadFocusedReadingAnalytics = loadFocusedReadingAnalytics;

  function _renderCurrentSrsCard() {
    const stage = document.getElementById('srs-card-stage');
    if (!stage) return;

    if (!_srsQueue || _srsIndex >= _srsQueue.length) {
      stage.innerHTML = `
        <div class="srs-empty-complete">
          <h2>${_srsTotal > 0 ? 'Bugünlük bu kadar' : 'Henüz kartın yok'}</h2>
          <p>${_srsTotal > 0
            ? 'Sırası gelen kart kalmadı. Kartlar, tam unutmaya başlayacağın sırada yeniden karşına çıkar.'
            : 'Okurken işaretlediğin cümleler ve aldığın notlar burada soru kartına dönüşür.'}</p>
        </div>`;
      return;
    }

    const card = _srsQueue[_srsIndex];
    const intervals = card.intervals || {};
    const source = card.baglam || readableTitle(card.kitap_adi);
    const hasBook = !/^0+$/.test(card.dosya_hash || '0');
    const book = hasBook ? (window.allBooks || []).find(b => b.hash === card.dosya_hash) : null;
    const left = _srsQueue.length - _srsIndex - 1;
    const grades = [['again', 'Bilemedim'], ['hard', 'Zorlandım'], ['good', 'Bildim'], ['easy', 'Kolaydı']];

    stage.innerHTML = `
      <p class="srs-count"><span aria-hidden="true"><span style="transform:scaleX(${_srsIndex / _srsQueue.length})"></span></span>${_srsIndex + 1} / ${_srsQueue.length}</p>
      <div class="srs-deck"${left ? ` data-left="${Math.min(left, 2)}"` : ''}${book ? ` data-hash="${esc(book.hash)}"` : ''}>
        <article class="srs-flashcard">
          ${hasBook && source ? `<button type="button" class="srs-from" onclick="openWorkspaceAtPage('${esc(card.dosya_hash)}', ${Number(card.sayfa_no) || 1})" title="Kitapta göster">${smallCoverHtml(book)}<span>${esc(source)}</span></button>` : ''}
          <div class="srs-front${_srsRevealed ? ' is-asked' : ''}">${parseMarkdown(card.on_yuz || '')}</div>
          ${_srsRevealed ? `<div class="srs-back" tabindex="-1">${parseMarkdown(card.arka_yuz || '')}</div>` : ''}
        </article>
      </div>
      ${_srsRevealed ? `
        <div class="srs-rating-grid">
          ${grades.map(([cls, name], i) => `
            <button type="button" class="rate-${cls}" onclick="gradeCurrentSrsCard(${i + 1})" title="${name} (${i + 1})"><strong>${name}</strong><span>${esc(intervals[i + 1] || '')}</span></button>`).join('')}
        </div>
        <p class="srs-hint">Altındaki süre, kartın ne zaman yeniden geleceğini gösterir.</p>`
      : '<button type="button" class="btn-modal-primary" id="btn-srs-reveal" onclick="revealCurrentSrsCard()" title="Boşluk tuşu">Yanıtı göster</button>'}`;
  }

  const _srsMove = (frames, duration, easing) => {
    const el = document.querySelector('#srs-card-stage .srs-flashcard');
    if (!el || isMotionReduced()) return Promise.resolve();
    return el.animate(frames, { duration, easing }).finished.catch(() => {});
  };

  // Kart kendi ekseninde döner: ön yüz yan döndüğü anda arka yüzle değişir
  async function revealCurrentSrsCard() {
    if (_srsRevealed) return;
    _srsRevealed = true;
    await _srsMove([{ transform: 'none' }, { transform: 'rotateX(88deg)' }], 130, 'cubic-bezier(0.55, 0, 1, 0.6)');
    _renderCurrentSrsCard();
    void _srsMove([{ transform: 'rotateX(-88deg)' }, { transform: 'none' }], 300, 'cubic-bezier(0.22, 1, 0.36, 1)');
  }
  window.revealCurrentSrsCard = revealCurrentSrsCard;

  async function loadDueSrsCards() {
    const stage = document.getElementById('srs-card-stage');
    if (stage && !_srsQueue.length) {
      stage.innerHTML = '<p class="srs-loading">Kartlar açılıyor…</p>';
    }
    try {
      const res = await apiFetch('/api/srs/due');
      if (!res?.ok) throw new Error(`HTTP ${res?.status}`);
      const data = await res.json();
      const s = data.summary || {};

      _srsTotal = s.total || 0;
      _srsDue = s.due || 0;
      const sumEl = document.getElementById('srs-deck-summary');
      if (sumEl) {
        sumEl.textContent = _srsTotal === 0 ? '' : `${s.due ? `Bugün ${s.due} kart var` : 'Bugün kart yok'}, toplam ${_srsTotal} kartın birikti.`;
      }
      window.setDueCount?.(s.due || 0);

      _srsQueue = Array.isArray(data.cards) ? data.cards : [];
      _srsIndex = 0;
      _srsRevealed = false;
      _renderCurrentSrsCard();
    } catch (e) {
      console.warn('Kartlar alınamadı:', e);
      if (stage) {
        stage.innerHTML = '<p>Kartlar açılamadı. Uygulamanın bilgisayarda açık olduğundan emin ol.</p><button type="button" class="link-btn" onclick="loadDueSrsCards()">Yeniden dene</button>';
      }
    }
  }
  window.loadDueSrsCards = loadDueSrsCards;

  async function gradeCurrentSrsCard(rating) {
    if (_srsSending || !_srsQueue || _srsIndex >= _srsQueue.length) return;
    const card = _srsQueue[_srsIndex];
    _srsSending = true; // yanıt kaydedilip kart gidene kadar ikinci basış sayılmaz
    let saved = false;
    try {
      const res = await apiFetch(`/api/srs/cards/${card.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating: Number(rating) })
      });
      saved = Boolean(res?.ok);
    } catch (err) {
      console.warn('Kart kaydedilemedi:', err);
    } finally {
      _srsSending = false;
    }
    if (!saved) {
      showToast('Yanıtın kaydedilemedi. Bağlantını kontrol edip yeniden bas.', 'error');
      return;
    }
    window.setDueCount?.(--_srsDue);
    const side = Number(rating) === 1 ? -1 : 1;
    await _srsMove([{ transform: 'none', opacity: 1 }, { transform: `translateX(${side * 70}%) rotate(${side * 7}deg)`, opacity: 0 }], 210, 'cubic-bezier(0.4, 0, 0.9, 0.6)');
    _srsIndex++;
    _srsRevealed = false;
    const left = _srsQueue.length - _srsIndex;
    _renderCurrentSrsCard();
    void _srsMove([{ transform: 'translateY(-11px) scale(0.95)', opacity: 0.4 }, { transform: 'none', opacity: 1 }], 260, 'cubic-bezier(0.22, 1, 0.36, 1)');
    if (left <= 0) void loadDueSrsCards();
  }
  window.gradeCurrentSrsCard = gradeCurrentSrsCard;

  function openCustomSrsModal() {
    const select = document.getElementById('card-book');
    if (!select) return;
    const books = [...(window.allBooks || [])].sort((a, b) => (a.title || '').localeCompare(b.title || '', 'tr'));
    select.innerHTML = '<option value="">Kitaba bağlı değil</option>'
      + books.map(b => `<option value="${esc(b.hash)}">${esc(b.title || 'Adsız kitap')}</option>`).join('');
    document.getElementById('card-front').value = '';
    document.getElementById('card-back').value = '';
    rememberFields(openWindow('card-modal'));
  }

  async function closeCardModal() {
    if (await mayDropTyped(document.getElementById('card-modal'))) closeModalWithAnimation('card-modal');
  }
  window.closeCardModal = closeCardModal;

  async function saveCustomSrsCard() {
    const front = document.getElementById('card-front');
    const back = document.getElementById('card-back');
    const select = document.getElementById('card-book');
    const missing = [front, back].find(el => !el.value.trim());
    if (missing) {
      showToast('Kartın hem sorusu hem yanıtı olmalı.', 'warning');
      missing.focus();
      return;
    }
    const btn = document.getElementById('card-save');
    btn.disabled = true;
    try {
      const res = await apiFetch('/api/srs/cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dosya_hash: select.value || '0'.repeat(64),
          sayfa_no: 1,
          on_yuz: front.value.trim(),
          arka_yuz: back.value.trim(),
          baglam: select.value ? select.selectedOptions[0].textContent : ''
        })
      });
      if (!res?.ok) throw new Error(`HTTP ${res?.status}`);
      closeModalWithAnimation('card-modal');
      showToast('Kart eklendi.', 'success');
      await loadDueSrsCards();
    } catch (err) {
      console.error('Kart eklenemedi:', err);
      showToast('Kart eklenemedi. Biraz sonra yeniden dene.', 'error');
    } finally {
      btn.disabled = false;
    }
  }
  window.saveCustomSrsCard = saveCustomSrsCard;
  window.openCustomSrsModal = openCustomSrsModal;

  document.addEventListener('keydown', (e) => {
    const statsView = document.getElementById('stats-view');
    if (!statsView || statsView.style.display === 'none' || _activeStatsSubtab !== 'srs') return;
    const readerOpen = document.getElementById('workspace-reader')?.classList.contains('open');
    if (readerOpen || document.body.classList.contains('modal-open')) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (!_srsRevealed && (e.key === ' ' || e.code === 'Space')) {
      if (_srsQueue && _srsIndex < _srsQueue.length) {
        e.preventDefault();
        revealCurrentSrsCard();
      }
    } else if (_srsRevealed && ['1', '2', '3', '4'].includes(e.key)) {
      e.preventDefault();
      void gradeCurrentSrsCard(Number(e.key));
    }
  });
})();
