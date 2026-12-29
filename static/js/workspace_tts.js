/* ════════════════════════════════════════════════════════════════════════════════
 * workspace_tts.js — Natural Turkish Studio Neural TTS & 60fps Karaoke Tracking
 * ════════════════════════════════════════════════════════════════════════════════ */

    const _ttsAudioCache = new Map();
    let _ttsAudioEl = null;
    let _ttsSentences = [];
    let _ttsSentenceIdx = 0;
    let _ttsActivePage = 1;
    let _ttsIsPaused = false;
    let _ttsSessionId = 0;
    let _ttsRafId = 0;
    let _ttsCurrentWords = [];
    let _ttsCurrentSpoken = '';
    let _ttsVoice = 'tr-TR-EmelNeural';
    let _ttsRate = 1.0;
    let _ttsLastRenderedWordIdx = -2;
    let _ttsLastRenderedPage = -1;
    let _ttsFailureStreak = 0;

    try {
      _ttsVoice = localStorage.getItem('kutuphane_tts_voice') || 'tr-TR-EmelNeural';
      _ttsRate = Number.parseFloat(localStorage.getItem('kutuphane_tts_rate') || '1.0') || 1.0;
    } catch (_e) {}

    function _localSplitSentencesFallback(rawText) {
      if (!rawText) return [];
      const cleaned = rawText
        .replace(/\u00ad/g, '')
        .replace(/([a-zçğıöşüA-ZÇĞİÖŞÜ]{2,})-\s*\n\s*([a-zçğıöşü]{2,})/g, '$1$2')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleaned) return [];
      const parts = cleaned.split(/(?<=[.!?…])\s+/);
      return parts.map(s => s.trim()).filter(s => s.length >= 2);
    }

    // Page text is read from the PDF itself, line by line. Reading it from the rendered text layer
    // loses the line breaks (so "Çocuk-" + "luğunu" can't be rejoined) and only works for pages on screen.
    const TTS_MARGIN_RATIO = 0.09;
    const TTS_LOOKAHEAD_SENTENCES = 3;
    const TTS_MAX_EMPTY_PAGES = 25;
    const _ttsPageLinesCache = new Map();
    const _ttsPageSentencesCache = new Map();

    function _resetTtsPageCaches() {
      _ttsPageLinesCache.clear();
      _ttsPageSentencesCache.clear();
    }

    function _groupTextItemsIntoLines(items, pageBottom, pageHeight) {
      const lines = [];
      let cur = null;
      const push = () => {
        if (cur && cur.text.trim()) {
          const fromTop = pageHeight > 0 ? 1 - (cur.y - pageBottom) / pageHeight : 0.5;
          lines.push({
            text: cur.text.replace(/\s+/g, ' ').trim(),
            inMargin: fromTop < TTS_MARGIN_RATIO || fromTop > 1 - TTS_MARGIN_RATIO
          });
        }
        cur = null;
      };
      for (const it of items) {
        if (typeof it?.str !== 'string') continue;
        const y = Array.isArray(it.transform) ? it.transform[5] : 0;
        const h = Math.max(4, it.height || (Array.isArray(it.transform) ? Math.abs(it.transform[3]) : 0) || 10);
        if (cur && it.str.trim() && Math.abs(y - cur.y) > h * 0.6) push();
        if (!cur) {
          if (!it.str.trim()) continue;
          cur = { text: '', y };
        }
        cur.text += it.str;
        if (it.hasEOL) push();
      }
      push();
      return lines;
    }

    function _getPdfPageLines(pageNum) {
      if (!pdfDoc || pageNum < 1 || pageNum > pdfPageCount) return Promise.resolve([]);
      if (_ttsPageLinesCache.has(pageNum)) return _ttsPageLinesCache.get(pageNum);
      const p = pdfDoc.getPage(pageNum)
        .then(async page => {
          const content = await page.getTextContent();
          const view = page.view || [0, 0, 0, 0];
          return _groupTextItemsIntoLines(content?.items || [], view[1], view[3] - view[1]);
        })
        .catch(() => {
          _ttsPageLinesCache.delete(pageNum);
          return [];
        });
      _ttsPageLinesCache.set(pageNum, p);
      if (_ttsPageLinesCache.size > 30) {
        _ttsPageLinesCache.delete(_ttsPageLinesCache.keys().next().value);
      }
      return p;
    }

    function _runningLineKey(text) {
      return text.toLocaleLowerCase('tr').replace(/\d+/g, '#').replace(/[^\p{L}#]+/gu, ' ').trim();
    }

    // Drops page numbers and headers/footers that repeat on neighbouring pages (left/right pages may differ).
    async function _dropRunningHeaders(lines, pageNum) {
      if (!lines.some(l => l.inMargin)) return lines;
      const neighbours = await Promise.all(
        [pageNum - 2, pageNum - 1, pageNum + 1, pageNum + 2].map(_getPdfPageLines)
      );
      const repeated = new Set();
      neighbours.flat().forEach(l => { if (l.inMargin) repeated.add(_runningLineKey(l.text)); });
      return lines.filter(l => {
        if (!l.inMargin) return true;
        if (/^[\s\-–—|.·]*(\d{1,4}|[ivxlcdm]{1,7})[\s\-–—|.·]*$/i.test(l.text)) return false;
        return !repeated.has(_runningLineKey(l.text));
      });
    }

    async function _fetchOcrPageText(pageNum) {
      const hash = activeWorkspaceBook?.hash;
      if (!hash) return '';
      try {
        const res = await apiFetch(`/api/books/${encodeURIComponent(hash)}/ocr-page/${pageNum}`);
        const data = res?.ok ? await res.json() : null;
        return data?.available ? String(data.full_text || '').trim() : '';
      } catch (_e) {
        return '';
      }
    }

    async function _extractReadablePageText(pageNum) {
      if (isDocReaderMode) {
        const blocks = docReaderPages?.[pageNum - 1]?.blocks;
        return (Array.isArray(blocks) ? blocks : []).map(b => b.text || '').filter(Boolean).join('. ');
      }
      if (!pdfDoc) return '';
      const allLines = await _getPdfPageLines(pageNum);
      const nativeChars = allLines.reduce((n, l) => n + l.text.length, 0);
      // Same threshold as the text layer: below this the page is a scan and only OCR has its words.
      if (nativeChars < 15) {
        return (await _fetchOcrPageText(pageNum)) || allLines.filter(l => !l.inMargin).map(l => l.text).join('\n');
      }
      const lines = await _dropRunningHeaders(allLines, pageNum);
      return lines.map(l => l.text).join('\n');
    }

    function _clearAllTtsKaraokeLayers() {
      _ttsLastRenderedWordIdx = -2;
      _ttsLastRenderedPage = -1;
      document.querySelectorAll('.pdf-tts-layer').forEach(layer => {
        layer.innerHTML = '';
      });
      document.querySelectorAll('.doc-tts-active-block').forEach(el => {
        el.classList.remove('doc-tts-active-block');
      });
    }

    function _highlightSentenceOnPageDom(pageNum, sentenceText, activeWordText = '') {
      _clearAllTtsKaraokeLayers();
      const wrapper = document.getElementById(`pdf-page-wrapper-${pageNum}`);
      if (!wrapper || !sentenceText) return;

      if (isDocReaderMode) {
        const blocks = wrapper.querySelectorAll('.doc-sheet-body p, .doc-sheet-body h1, .doc-sheet-body h2, .doc-sheet-body h3, .doc-sheet-body blockquote');
        const probe = sentenceText.slice(0, 32).toLowerCase();
        for (const blk of blocks) {
          if ((blk.textContent || '').toLowerCase().includes(probe)) {
            blk.classList.add('doc-tts-active-block');
            break;
          }
        }
        return;
      }

      const ttsLayer = document.getElementById(`pdf-tts-layer-${pageNum}`);
      const textLayer = document.getElementById(`textLayer-${pageNum}`);
      if (!ttsLayer || !textLayer) return;

      const spans = Array.from(textLayer.querySelectorAll('span:not(.markedContent)'));
      if (spans.length === 0) return;

      const wrapRect = wrapper.getBoundingClientRect();
      if (wrapRect.width <= 0 || wrapRect.height <= 0) return;

      const cleanProbeWords = sentenceText
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter(w => w.length >= 3)
        .slice(0, 6);

      const activeClean = activeWordText.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
      const frag = document.createDocumentFragment();
      let matchedSentenceSpans = 0;

      for (const sp of spans) {
        const spTxt = (sp.textContent || '').toLowerCase();
        if (!spTxt.trim()) continue;
        const isSentenceMatch = cleanProbeWords.length > 0 && cleanProbeWords.some(pw => spTxt.includes(pw));
        if (!isSentenceMatch && matchedSentenceSpans > 8) continue;

        if (isSentenceMatch) {
          matchedSentenceSpans++;
          const r = sp.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) continue;
          const box = document.createElement('div');
          const isWordHit = activeClean.length >= 2 && spTxt.includes(activeClean);
          box.className = isWordHit ? 'tts-karaoke-word-box' : 'tts-karaoke-sentence-box';
          box.style.left = `${(r.left - wrapRect.left).toFixed(1)}px`;
          box.style.top = `${(r.top - wrapRect.top).toFixed(1)}px`;
          box.style.width = `${r.width.toFixed(1)}px`;
          box.style.height = `${r.height.toFixed(1)}px`;
          frag.appendChild(box);
        }
      }
      ttsLayer.appendChild(frag);
    }

    function _renderLiveKaraokeCaption(spokenText, words, currentMs) {
      const capEl = document.getElementById('tts-live-caption');
      if (!capEl) return;
      if (!Array.isArray(words) || words.length === 0) {
        const plain = spokenText || '';
        if (capEl.textContent !== plain) capEl.textContent = plain;
        return;
      }

      let activeIdx = -1;
      for (let i = 0; i < words.length; i++) {
        if (currentMs >= words[i].start_ms && currentMs <= words[i].end_ms + 80) {
          activeIdx = i;
          break;
        }
        if (currentMs >= words[i].start_ms) {
          activeIdx = i;
        }
      }

      if (activeIdx === _ttsLastRenderedWordIdx && _ttsActivePage === _ttsLastRenderedPage) {
        return;
      }
      _ttsLastRenderedWordIdx = activeIdx;
      _ttsLastRenderedPage = _ttsActivePage;

      const htmlParts = words.map((w, idx) => {
        const safeW = esc(w.t || '');
        return idx === activeIdx
          ? `<mark class="tts-caption-word-active">${safeW}</mark>`
          : safeW;
      });
      capEl.innerHTML = htmlParts.join(' ');

      if (activeIdx >= 0 && words[activeIdx]?.t) {
        _highlightSentenceOnPageDom(_ttsActivePage, _ttsCurrentSpoken, words[activeIdx].t);
      }
    }

    function _startKaraokeRafLoop(mySession) {
      if (_ttsRafId) cancelAnimationFrame(_ttsRafId);
      const tick = () => {
        if (!isSpeaking || mySession !== _ttsSessionId || !_ttsAudioEl || _ttsIsPaused) {
          _ttsRafId = 0;
          return;
        }
        const curMs = (_ttsAudioEl.currentTime || 0) * 1000.0;
        _renderLiveKaraokeCaption(_ttsCurrentSpoken, _ttsCurrentWords, curMs);
        _ttsRafId = requestAnimationFrame(tick);
      };
      _ttsRafId = requestAnimationFrame(tick);
    }

    function _syncTtsButtonsUI() {
      const toolbarBtn = document.getElementById('pdf-tts-btn');
      const mobLabel = document.getElementById('mob-tts-label');
      const playerEl = document.getElementById('tts-mini-player');
      const playPauseBtn = document.getElementById('tts-play-pause-btn');
      const voiceSel = document.getElementById('tts-voice-select');
      const rateSel = document.getElementById('tts-rate-select');

      if (voiceSel && voiceSel.value !== _ttsVoice) voiceSel.value = _ttsVoice;
      if (rateSel && Number.parseFloat(rateSel.value) !== _ttsRate) rateSel.value = String(_ttsRate);

      if (isSpeaking) {
        if (toolbarBtn) {
          toolbarBtn.classList.add('active');
          toolbarBtn.innerHTML = '<i class="fas fa-stop"></i> <span class="pdf-btn-label">Durdur</span>';
        }
        if (mobLabel) mobLabel.textContent = 'Seslendirmeyi Durdur';
        if (playerEl) playerEl.style.display = 'flex';
        if (playPauseBtn) {
          playPauseBtn.innerHTML = _ttsIsPaused
            ? '<i class="fas fa-play"></i>'
            : '<i class="fas fa-pause"></i>';
        }
      } else {
        if (toolbarBtn) {
          toolbarBtn.classList.remove('active');
          toolbarBtn.innerHTML = '<i class="fas fa-volume-high"></i> <span class="pdf-btn-label">Dinle</span>';
        }
        if (mobLabel) mobLabel.textContent = 'Kitabı Sesli Dinle';
        if (playerEl) playerEl.style.display = 'none';
      }
    }

    async function _fetchSynthesizedSentence(sentenceText) {
      const key = `${_ttsVoice}|${_ttsRate}|${sentenceText}`;
      if (_ttsAudioCache.has(key)) {
        return _ttsAudioCache.get(key);
      }
      const p = apiFetch('/api/tts/synthesize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: sentenceText,
          voice: _ttsVoice,
          rate: _ttsRate
        })
      })
        .then(r => (r && r.ok) ? r.json() : { available: false })
        .catch(() => ({ available: false }))
        .then(data => {
          // Never remember a failure: one network hiccup must not mute this sentence for good.
          if (!data?.available && _ttsAudioCache.get(key) === p) _ttsAudioCache.delete(key);
          return data;
        });

      _ttsAudioCache.set(key, p);
      if (_ttsAudioCache.size > 40) {
        const oldest = _ttsAudioCache.keys().next().value;
        _ttsAudioCache.delete(oldest);
      }
      return p;
    }

    async function _fetchSentenceWithRetry(sentenceText, mySession) {
      const first = await _fetchSynthesizedSentence(sentenceText);
      if (first?.available || _ttsFailureStreak > 0) return first;
      await new Promise(resolve => setTimeout(resolve, 350));
      if (!isSpeaking || mySession !== _ttsSessionId) return first;
      return _fetchSynthesizedSentence(sentenceText);
    }

    async function _splitIntoSentences(rawText) {
      if (!rawText) return [];
      try {
        const res = await apiFetch('/api/tts/split-sentences', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: rawText.slice(0, 25000) })
        });
        if (res?.ok) {
          const data = await res.json();
          if (Array.isArray(data?.sentences) && data.sentences.length > 0) {
            return data.sentences;
          }
        }
      } catch (_e) {}
      return _localSplitSentencesFallback(rawText);
    }

    function _loadSentencesForPage(pageNum) {
      if (_ttsPageSentencesCache.has(pageNum)) return _ttsPageSentencesCache.get(pageNum);
      const p = _extractReadablePageText(pageNum).then(_splitIntoSentences).catch(() => {
        _ttsPageSentencesCache.delete(pageNum);
        return [];
      });
      _ttsPageSentencesCache.set(pageNum, p);
      if (_ttsPageSentencesCache.size > 40) {
        _ttsPageSentencesCache.delete(_ttsPageSentencesCache.keys().next().value);
      }
      return p;
    }

    // First page after `pageNum` that has something to read; blank and picture-only pages are skipped.
    async function _findNextReadablePage(pageNum, mySession) {
      const last = Math.min(pdfPageCount, pageNum + TTS_MAX_EMPTY_PAGES);
      for (let p = pageNum + 1; p <= last; p++) {
        const sentences = await _loadSentencesForPage(p);
        if (!isSpeaking || mySession !== _ttsSessionId) return null;
        if (sentences.length > 0) return { page: p, sentences };
      }
      return null;
    }

    // Keeps the next few sentences synthesized, across the page boundary, so neither a sentence
    // nor a page change has to wait for the voice service.
    async function _prefetchUpcoming(mySession) {
      const upcoming = _ttsSentences.slice(_ttsSentenceIdx + 1, _ttsSentenceIdx + 1 + TTS_LOOKAHEAD_SENTENCES);
      upcoming.forEach(st => { void _fetchSynthesizedSentence(st); });
      const missing = TTS_LOOKAHEAD_SENTENCES - upcoming.length;
      if (missing <= 0) return;
      const next = await _findNextReadablePage(_ttsActivePage, mySession);
      if (!next || !isSpeaking || mySession !== _ttsSessionId) return;
      next.sentences.slice(0, missing).forEach(st => { void _fetchSynthesizedSentence(st); });
    }

    function _playBrowserSpeechFallback(sentenceText, mySession) {
      if (!('speechSynthesis' in window)) {
        stopNeuralTTS();
        return;
      }
      const badge = document.getElementById('tts-engine-badge');
      if (badge) badge.textContent = 'Tarayıcı Ses';
      const cap = document.getElementById('tts-live-caption');
      if (cap) cap.textContent = sentenceText;
      _highlightSentenceOnPageDom(_ttsActivePage, sentenceText);

      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(sentenceText);
      utt.lang = _ttsVoice.startsWith('en-') ? 'en-US' : 'tr-TR';
      utt.rate = _ttsRate;
      utt.onend = () => {
        if (mySession !== _ttsSessionId || !isSpeaking || _ttsIsPaused) return;
        void _advanceToNextSentence(mySession);
      };
      utt.onerror = () => {
        if (mySession === _ttsSessionId) stopNeuralTTS();
      };
      window.speechSynthesis.speak(utt);
    }

    async function _playCurrentSentence(mySession) {
      if (!isSpeaking || mySession !== _ttsSessionId) return;
      if (_ttsSentenceIdx < 0 || _ttsSentenceIdx >= _ttsSentences.length) {
        stopNeuralTTS();
        return;
      }

      const sentence = _ttsSentences[_ttsSentenceIdx];
      _ttsCurrentSpoken = sentence;
      _ttsCurrentWords = [];
      _ttsLastRenderedWordIdx = -2;
      _ttsLastRenderedPage = -1;
      const capEl = document.getElementById('tts-live-caption');
      if (capEl) capEl.textContent = sentence;
      _highlightSentenceOnPageDom(_ttsActivePage, sentence);

      const currentReady = _fetchSentenceWithRetry(sentence, mySession);
      void _prefetchUpcoming(mySession);

      const synthData = await currentReady;
      if (!isSpeaking || mySession !== _ttsSessionId) return;

      if (!synthData?.available || !synthData.audio_url) {
        _ttsFailureStreak++;
        _playBrowserSpeechFallback(sentence, mySession);
        return;
      }
      _ttsFailureStreak = 0;

      const badge = document.getElementById('tts-engine-badge');
      if (badge) badge.textContent = _ttsVoice.includes('Ahmet') ? 'Ahmet · Stüdyo' : (_ttsVoice.includes('Emel') ? 'Emel · Stüdyo' : 'Aria · Studio');

      _ttsCurrentSpoken = synthData.spoken_text || sentence;
      _ttsCurrentWords = Array.isArray(synthData.words) ? synthData.words : [];

      if (!_ttsAudioEl) {
        _ttsAudioEl = new Audio();
        _ttsAudioEl.preload = 'auto';
      }
      _ttsAudioEl.onended = () => {
        if (mySession !== _ttsSessionId || !isSpeaking || _ttsIsPaused) return;
        void _advanceToNextSentence(mySession);
      };
      _ttsAudioEl.onerror = () => {
        if (mySession !== _ttsSessionId || !isSpeaking) return;
        _playBrowserSpeechFallback(sentence, mySession);
      };

      _ttsAudioEl.src = synthData.audio_url;
      if (_ttsIsPaused) return; // paused while the voice was being prepared; resume plays this source
      try {
        await _ttsAudioEl.play();
        if (mySession === _ttsSessionId && !_ttsIsPaused) {
          _startKaraokeRafLoop(mySession);
        }
      } catch (_playErr) {
        if (mySession === _ttsSessionId && !_ttsIsPaused) {
          _playBrowserSpeechFallback(sentence, mySession);
        }
      }
    }

    async function _advanceToNextSentence(mySession) {
      if (!isSpeaking || mySession !== _ttsSessionId) return;
      if (_ttsSentenceIdx + 1 < _ttsSentences.length) {
        _ttsSentenceIdx++;
        await _playCurrentSentence(mySession);
        return;
      }
      // Auto-advance to the next page that has text, for continuous hands-free listening
      const next = await _findNextReadablePage(_ttsActivePage, mySession);
      if (!isSpeaking || mySession !== _ttsSessionId) return;
      if (next) {
        _ttsActivePage = next.page;
        _ttsSentences = next.sentences;
        _ttsSentenceIdx = 0;
        scrollToPage(next.page);
        await _playCurrentSentence(mySession);
        return;
      }
      const stoppedEarly = _ttsActivePage + TTS_MAX_EMPTY_PAGES < pdfPageCount;
      stopNeuralTTS();
      if (typeof showToast === 'function') {
        if (stoppedEarly) {
          showToast('Sonraki sayfalarda seslendirilecek metin bulunamadı.', 'info', 3200);
        } else {
          showToast('Kitabın seslendirmesi tamamlandı.', 'success', 2200);
        }
      }
    }

    function stopNeuralTTS() {
      ++_ttsSessionId;
      isSpeaking = false;
      _ttsIsPaused = false;
      if (_ttsRafId) {
        cancelAnimationFrame(_ttsRafId);
        _ttsRafId = 0;
      }
      if (_ttsAudioEl) {
        try {
          _ttsAudioEl.pause();
          _ttsAudioEl.removeAttribute('src');
          _ttsAudioEl.load();
        } catch (_e) {}
      }
      if ('speechSynthesis' in window) {
        try { window.speechSynthesis.cancel(); } catch (_e) {}
      }
      _ttsSentences = [];
      _ttsCurrentWords = [];
      _ttsFailureStreak = 0;
      _resetTtsPageCaches();
      _clearAllTtsKaraokeLayers();
      _syncTtsButtonsUI();
    }
    window.stopNeuralTTS = stopNeuralTTS;

    async function togglePdfTTS() {
      if (isSpeaking) {
        stopNeuralTTS();
        return;
      }
      if (!pdfDoc && !isDocReaderMode) return;

      const selectedText = window.getSelection?.()?.toString()?.trim() || '';
      const mySession = ++_ttsSessionId;
      isSpeaking = true;
      _ttsIsPaused = false;
      _ttsActivePage = pdfPageNum || 1;
      _syncTtsButtonsUI();

      const capEl = document.getElementById('tts-live-caption');
      if (capEl) capEl.textContent = 'Doğal Türkçe ses hazırlanıyor...';

      const sentences = selectedText
        ? await _splitIntoSentences(selectedText)
        : await _loadSentencesForPage(_ttsActivePage);
      if (mySession !== _ttsSessionId || !isSpeaking) return;

      if (!sentences || sentences.length === 0) {
        stopNeuralTTS();
        if (typeof showToast === 'function') {
          showToast('Bu sayfada seslendirilecek metin bulunamadı.', 'warning');
        }
        return;
      }

      _ttsSentences = sentences;
      _ttsSentenceIdx = 0;
      await _playCurrentSentence(mySession);
    }
    window.togglePdfTTS = togglePdfTTS;

    function ttsTogglePlayPause() {
      if (!isSpeaking) return;
      _ttsIsPaused = !_ttsIsPaused;
      if (_ttsIsPaused) {
        if (_ttsAudioEl) {
          try { _ttsAudioEl.pause(); } catch (_e) {}
        }
        if ('speechSynthesis' in window) {
          try { window.speechSynthesis.pause(); } catch (_e) {}
        }
      } else {
        if (_ttsAudioEl && _ttsAudioEl.src) {
          _ttsAudioEl.play().catch(() => {});
          _startKaraokeRafLoop(_ttsSessionId);
        } else if ('speechSynthesis' in window) {
          try { window.speechSynthesis.resume(); } catch (_e) {}
        }
      }
      _syncTtsButtonsUI();
    }
    window.ttsTogglePlayPause = ttsTogglePlayPause;

    function ttsStepSentence(delta) {
      if (!isSpeaking || !_ttsSentences.length) return;
      const nextIdx = Math.max(0, Math.min(_ttsSentences.length - 1, _ttsSentenceIdx + delta));
      _ttsSentenceIdx = nextIdx;
      _ttsIsPaused = false;
      const mySession = ++_ttsSessionId;
      if (_ttsAudioEl) {
        try { _ttsAudioEl.pause(); } catch (_e) {}
      }
      if ('speechSynthesis' in window) {
        try { window.speechSynthesis.cancel(); } catch (_e) {}
      }
      _syncTtsButtonsUI();
      void _playCurrentSentence(mySession);
    }
    window.ttsStepSentence = ttsStepSentence;

    function onTtsVoiceChange(newVoice) {
      _ttsVoice = newVoice || 'tr-TR-EmelNeural';
      try { localStorage.setItem('kutuphane_tts_voice', _ttsVoice); } catch (_e) {}
      if (isSpeaking) {
        ttsStepSentence(0);
      }
    }
    window.onTtsVoiceChange = onTtsVoiceChange;

    function onTtsRateChange(newRate) {
      _ttsRate = Math.max(0.5, Math.min(2.0, Number.parseFloat(newRate) || 1.0));
      try { localStorage.setItem('kutuphane_tts_rate', String(_ttsRate)); } catch (_e) {}
      if (isSpeaking) {
        ttsStepSentence(0);
      }
    }
    window.onTtsRateChange = onTtsRateChange;
