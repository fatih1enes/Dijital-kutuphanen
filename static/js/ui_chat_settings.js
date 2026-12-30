/* ═══════════ ui_chat_settings.js — Assistant Drawer, Settings & Analytics ═══════════ */
    function sendMessage() {
      const input = document.getElementById('chat-input');
      const sendBtn = document.querySelector('.btn-send');
      const text = input.value.trim();
      if (!text || text.length > 1000) return;

      // Lock UI
      input.disabled = true;
      if (sendBtn) sendBtn.disabled = true;

      addChatMessage('sender', text);
      input.value = '';
      updateChatCounter(); // Reset counter

      const aiMsgId = 'ai-typing-' + Date.now();
      addChatMessage('ai', '', aiMsgId);
      const waiting = document.getElementById(aiMsgId);
      if (waiting) waiting.innerHTML = '<span class="chat-typing-indicator" role="img" aria-label="Yanıt bekleniyor"><span></span><span></span><span></span></span>';
      const bodyEl = document.getElementById('chat-body');
      let streamedText = '';
      let chatRaf = 0;

      const renderStreamChunk = () => {
        chatRaf = 0;
        const msgEl = document.getElementById(aiMsgId);
        if (!msgEl) return;
        const nearBottom = !bodyEl || (bodyEl.scrollHeight - bodyEl.scrollTop - bodyEl.clientHeight) < 60;
        drawAnswer(msgEl, streamedText);
        if (nearBottom && bodyEl) bodyEl.scrollTop = bodyEl.scrollHeight;
      };

      streamChatSSE(
        { message: text },
        {
          onToken: (delta) => {
            if (!delta) return;
            streamedText += delta;
            if (!chatRaf) chatRaf = requestAnimationFrame(renderStreamChunk);
          },
          onError: (errMsg) => {
            const msgEl = document.getElementById(aiMsgId);
            if (streamedText) streamedText += `\n\n*Yanıt yarıda kaldı. ${errMsg}*`;
            else if (msgEl) msgEl.textContent = errMsg;
          }
        }
      )
        .then(() => {
          if (chatRaf) {
            cancelAnimationFrame(chatRaf);
            chatRaf = 0;
          }
          const msgEl = document.getElementById(aiMsgId);
          if (msgEl && streamedText) {
            drawAnswer(msgEl, streamedText);
            if (bodyEl) bodyEl.scrollTop = bodyEl.scrollHeight;
          }
        })
        .catch(err => {
          const msgEl = document.getElementById(aiMsgId);
          if (msgEl) msgEl.textContent = err?.message || 'Yanıt alınamadı. Biraz sonra yeniden sor.';
        })
        .finally(() => {
          // Unlock UI
          input.disabled = false;
          if (sendBtn) sendBtn.disabled = false;
          input.focus();
        });
    }

    function handleChatKey(e) {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      sendMessage();
    }
    window.handleChatKey = handleChatKey;

    function addChatMessage(type, text, id = null) {
      const body = document.getElementById('chat-body');
      if (!body) return;
      const msg = document.createElement('div');
      msg.className = `chat-msg ${type === 'sender' ? 'chat-user' : 'chat-ai'}`;
      body.querySelector('.chat-intro')?.remove();
      
      if (type === 'ai') {
        msg.innerHTML = parseMarkdown(text);
      } else {
        msg.textContent = text;
      }
      
      if (id) msg.id = id;
      body.appendChild(msg);
      body.scrollTop = body.scrollHeight;
    }

    function closeColModalDirect() {
      if (typeof window.closeModalWithAnimation === 'function') {
        window.closeModalWithAnimation('col-modal');
      } else {
        const modal = document.getElementById('col-modal');
        if (modal) modal.classList.remove('open');
        document.body.classList.remove('modal-open');
      }
    }

    let _chatPanelTriggerEl = null;

    function closeChatPanelSmooth(opts = {}) {
      const panel = document.getElementById('chat-panel');
      if (!panel || !panel.classList.contains('active')) return;
      if (panel._closeTimer) {
        clearTimeout(panel._closeTimer);
        panel._closeTimer = null;
      }
      document.getElementById('assistant-toggle')?.setAttribute('aria-expanded', 'false');

      const restoreTrigger = () => {
        if (opts.restoreFocus) {
          const target = _chatPanelTriggerEl;
          if (target && target.isConnected && typeof target.focus === 'function') {
            target.focus({ preventScroll: true });
          }
        }
      };

      if (window.Motion && typeof window.Motion.exit === 'function') {
        void window.Motion.exit(panel, {
          className: 'closing',
          removeClass: 'active',
          afterFn: restoreTrigger
        });
      } else {
        panel.classList.remove('active');
        panel.classList.add('closing');
        panel._closeTimer = setTimeout(() => {
          panel.classList.remove('closing');
          panel._closeTimer = null;
          restoreTrigger();
        }, 200);
      }
    }
    window.closeChatPanelSmooth = closeChatPanelSmooth;

    function closeOpsCenterSmooth(opts = {}) {
      const ops = document.getElementById('ops-center');
      const toggleBtn = document.getElementById('ops-toggle');
      const restoreFocus = opts.restoreFocus !== false;
      const wasActive = Boolean(ops && ops.classList.contains('active'));
      if (toggleBtn) {
        toggleBtn.classList.remove('is-open');
        toggleBtn.setAttribute('aria-expanded', 'false');
      }
      if (!ops || !wasActive) return;

      if (ops._closeTimer) {
        clearTimeout(ops._closeTimer);
        ops._closeTimer = null;
      }

      const onClosed = () => {
        if (restoreFocus && toggleBtn && toggleBtn.isConnected && typeof toggleBtn.focus === 'function') {
          toggleBtn.focus();
        }
      };

      if (window.Motion && typeof window.Motion.exit === 'function') {
        void window.Motion.exit(ops, {
          className: 'closing',
          removeClass: 'active',
          afterFn: onClosed
        });
      } else {
        ops.classList.remove('active');
        ops.classList.add('closing');
        ops._closeTimer = setTimeout(() => {
          ops.classList.remove('closing');
          ops._closeTimer = null;
          onClosed();
        }, 200);
      }
    }
    window.closeOpsCenterSmooth = closeOpsCenterSmooth;

    // Soru sorulamıyorsa nedenini ve çözümünü gösterir; sorulabiliyorsa false döner. Bu bilgisayardaki modeller anahtar istemez.
    function renderAiSetupHint(box) {
      const settings = window.appSettings || {};
      if (settings.ai_provider !== 'gemini' || settings.has_gemini_key || settings.has_ai_api_key) return false;
      box.innerHTML = `<p>Soru sorabilmek için önce ücretsiz bir Gemini anahtarı eklemen gerekiyor.</p>
        <button type="button" class="btn-modal-primary">Yapay zekâ ayarlarını aç</button>`;
      box.querySelector('button').addEventListener('click', () => {
        if (document.getElementById('workspace-reader')?.classList.contains('open')) closeWorkspace();
        closeChatPanelSmooth({ restoreFocus: false });
        openSettings('ai');
      });
      return true;
    }

    // Okuyucudaki boş sohbet
    function renderAskIntro(messages) {
      messages.innerHTML = '<div class="ask-intro"></div>';
      const box = messages.firstElementChild;
      const missing = renderAiSetupHint(box);
      document.getElementById('workspace-chat-pane')?.classList.toggle('no-ai', missing);
      if (missing) return;
      box.innerHTML = '<p>Bu kitap hakkında ne bilmek istersin?</p><small>Yanıttaki sayfa numarasına basınca o sayfa açılır.</small>';
    }

    // Boş sohbet: neye yarar, ne sorulabilir. Anahtar yoksa önce onu söyler.
    function renderChatIntro() {
      const box = document.getElementById('chat-intro');
      if (!box) return;
      const missing = renderAiSetupHint(box);
      document.getElementById('chat-panel')?.classList.toggle('no-ai', missing);
      if (missing) return;
      const books = window.allBooks || [];
      const topics = new Map();
      books.forEach(b => { if (b.category && !isUnknownTopic(b.category)) topics.set(b.category, (topics.get(b.category) || 0) + 1); });
      const topic = [...topics.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      const book = heroBook();
      const ideas = [
        topic ? `${topic} kitaplarımdan hangisiyle başlayayım?` : '',
        book ? `${book.title} ne anlatıyor?` : '',
        'Bir haftada bitirebileceğim bir kitap öner'
      ].filter(Boolean);
      box.innerHTML = `<p>Kitapların hakkında ne bilmek istersin?</p><div class="chat-ideas">${ideas.map(i => `<button type="button">${esc(i)}</button>`).join('')}</div>`;
      box.querySelectorAll('button').forEach(btn => btn.addEventListener('click', () => {
        document.getElementById('chat-input').value = btn.textContent;
        sendMessage();
      }));
    }

    function toggleAssistant() {
      const panel = document.getElementById('chat-panel');
      if (!panel) return;
      if (panel.classList.contains('active')) {
        closeChatPanelSmooth({ restoreFocus: true });
      } else {
        if (panel._closeTimer) {
          clearTimeout(panel._closeTimer);
          panel._closeTimer = null;
        }
        _chatPanelTriggerEl = document.getElementById('assistant-toggle') || document.activeElement;
        document.getElementById('assistant-toggle')?.setAttribute('aria-expanded', 'true');

        // Mutual Exclusion: Smoothly fold Activity Center
        closeOpsCenterSmooth({ restoreFocus: false });

        renderChatIntro();
        const input = panel.querySelector(panel.classList.contains('no-ai') ? '#chat-intro button' : '#chat-input');
        if (window.Motion && typeof window.Motion.enter === 'function') {
          void window.Motion.enter(panel, {
            className: '',
            addClass: 'active',
            cleanExitClass: 'closing',
            focusEl: input
          });
        } else {
          panel.classList.remove('closing');
          panel.classList.add('active');
          if (input) setTimeout(() => input.focus({ preventScroll: true }), 180);
        }
      }
    }

    function toggleOps() {
      const ops = document.getElementById('ops-center');
      const toggleBtn = document.getElementById('ops-toggle');
      if (!ops) return;
      if (ops.classList.contains('active')) {
        closeOpsCenterSmooth({ restoreFocus: true });
      } else {
        if (ops._closeTimer) {
          clearTimeout(ops._closeTimer);
          ops._closeTimer = null;
        }
        if (toggleBtn) {
          toggleBtn.classList.add('is-open');
          toggleBtn.setAttribute('aria-expanded', 'true');
          ops.style.setProperty('--altinda', `${Math.round(toggleBtn.getBoundingClientRect().bottom + 8)}px`);
        }
        // Mutual Exclusion: Smoothly fold Assistant Panel
        closeChatPanelSmooth({ restoreFocus: false });

        const focusTarget = document.getElementById('ops-close') || ops;
        if (window.Motion && typeof window.Motion.enter === 'function') {
          void window.Motion.enter(ops, {
            className: null,
            addClass: 'active',
            origin: 'top right',
            cleanExitClass: 'closing',
            focusEl: focusTarget
          });
        } else {
          ops.classList.remove('closing');
          ops.classList.add('active');
          if (focusTarget && typeof focusTarget.focus === 'function') focusTarget.focus();
        }
        if (typeof flushOpsBodyIfDirty === 'function') {
          flushOpsBodyIfDirty();
        }
        if (typeof fetchTasksFromAPI === 'function') {
          void fetchTasksFromAPI();
        }
      }
    }

    // ─── İSTATİSTİK: konular ve aylar ───
    async function loadStats() {
      if (typeof loadFocusedReadingAnalytics === 'function') {
        void loadFocusedReadingAnalytics();
      }
      try {
        const res = await apiFetch('/api/stats');
        const data = await res.json();
        renderStatCards(data.general);
        renderTopicBars(data.categories);
        renderMonthBars(data.monthly);
      } catch {
        // UI fallback when statistics endpoint is unreachable
      }
    }

    function renderStatCards(g) {
      const el = document.getElementById('stats-cards');
      if (!el) return;
      const n = (v) => Number(v || 0).toLocaleString('tr-TR');
      el.textContent = `${n(g.total_books)} kitap, ${n(g.unique_authors)} yazar, ${n(g.unique_categories)} konu, ${n(g.total_favorites)} favori.`;
    }

    function renderTopicBars(categories) {
      const el = document.getElementById('topic-bars');
      if (!el) return;
      if (!categories?.length) {
        el.innerHTML = '<p class="stats-note">Kitap ekleyince konuları burada görünür.</p>';
        return;
      }
      const top = categories.slice(0, 8);
      const rest = categories.slice(8);
      const max = top[0].count || 1;
      el.innerHTML = top.map(c => `
        <button type="button" class="topic-bar" data-topic="${encData(c.name)}" title="${esc(c.name)} kitaplarını göster">
          <span class="topic-bar-name">${esc(topicName(c.name))}</span>
          <span class="topic-bar-count">${c.count}</span>
          <span class="topic-bar-track"><span style="width:${Math.max(2, (c.count / max) * 100)}%"></span></span>
        </button>`).join('')
        + (rest.length ? `<p class="stats-note">${rest.length} konuda ${rest.reduce((sum, c) => sum + c.count, 0)} kitap daha var.</p>` : '');
      el.querySelectorAll('.topic-bar').forEach(btn => {
        btn.addEventListener('click', () => {
          goToSection('library');
          selectCat(decodeURIComponent(btn.dataset.topic));
        });
      });
    }

    function renderMonthBars(monthly) {
      const el = document.getElementById('month-bars');
      if (!el) return;
      if (!monthly?.length) {
        el.innerHTML = '<p class="stats-note">Henüz kitap eklemedin.</p>';
        return;
      }
      const max = Math.max(...monthly.map(m => m.count), 1);
      el.innerHTML = monthly.map(m => {
        const [year, month] = m.month.split('-').map(Number);
        const date = new Date(year, month - 1, 1);
        const full = date.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
        return `
          <div class="month-bar" title="${full}: ${m.count} kitap">
            <span class="month-bar-count">${m.count}</span>
            <span class="month-bar-fill" style="--oran:${(m.count / max).toFixed(3)}"></span>
            <span class="month-bar-name">${date.toLocaleDateString('tr-TR', { month: 'short' })}</span>
          </div>`;
      }).join('');
    }
