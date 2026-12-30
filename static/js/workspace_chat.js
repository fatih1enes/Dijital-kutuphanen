/* ════════════════════════════════════════════════════════════════════════════════
 * workspace_chat.js — True SSE Streaming Chat, AbortController & Citation Popovers
 * ════════════════════════════════════════════════════════════════════════════════ */

    let _citePopoverHideTimer = null;
    let _activeCitedElement = null;

    function stopChatGeneration() {
      if (activeChatAbortController) {
        try {
          activeChatAbortController.abort();
        } catch (_abortErr) {}
        activeChatAbortController = null;
      }
      if (activeTypewriterTimer) {
        clearInterval(activeTypewriterTimer);
        activeTypewriterTimer = null;
      }
      if (activeTypewriterContainer) {
        if (activeTypewriterFullText) {
          activeTypewriterContainer.innerHTML =
            parseMarkdown(activeTypewriterFullText) +
            '<div class="chat-stopped-pill">Yanıt durduruldu</div>';
        } else {
          activeTypewriterContainer.innerHTML =
            '<div class="chat-stopped-pill">Soru iptal edildi</div>';
        }
      }
      setActiveChatStream(null);
      const input = document.getElementById('workspace-chat-input');
      if (input) input.focus();
    }
    window.stopChatGeneration = stopChatGeneration;

    // A conversation belongs to its book, not to the open reader. When the reader closes or moves to
    // another book, the messages are put aside with their running answer, which goes on writing there.
    const parkedChats = new Map(); // book hash -> { nodes, stream }
    const MAX_PARKED_CHATS = 20;
    let activeChatStream = null;

    function parkWorkspaceChat() {
      const hash = activeWorkspaceBook?.hash;
      const chatMessages = document.getElementById('workspace-chat-messages');
      if (hash && chatMessages?.querySelector('.chat-user')) {
        parkedChats.delete(hash);
        parkedChats.set(hash, { nodes: [...chatMessages.childNodes], stream: activeChatStream });
        chatMessages.replaceChildren();
        for (const [oldHash, chat] of parkedChats) {
          if (parkedChats.size <= MAX_PARKED_CHATS) break;
          if (!chat.stream) parkedChats.delete(oldHash);
        }
      }
      setActiveChatStream(null);
    }
    window.parkWorkspaceChat = parkWorkspaceChat;

    function restoreWorkspaceChat(hash) {
      const chat = parkedChats.get(hash);
      const chatMessages = document.getElementById('workspace-chat-messages');
      if (!chat || !chatMessages) return false;
      parkedChats.delete(hash);
      chatMessages.replaceChildren(...chat.nodes);
      chatMessages.scrollTop = chatMessages.scrollHeight;
      setActiveChatStream(chat.stream && !chat.stream.finished ? chat.stream : null);
      return true;
    }
    window.restoreWorkspaceChat = restoreWorkspaceChat;

    // The book stays with the assistant; only the questions and answers start over
    async function startNewWorkspaceChat() {
      const book = activeWorkspaceBook;
      const chatMessages = document.getElementById('workspace-chat-messages');
      const btn = document.getElementById('btn-new-chat');
      if (!book || !chatMessages?.querySelector('.chat-user') || btn.disabled) return;

      if (activeChatStream) stopChatGeneration();
      // No question may slip into the old conversation while the server puts it away
      btn.disabled = true;
      isWorkspaceChatLoading = true;
      const done = await postChatAction('clear-chat', book.hash);
      btn.disabled = false;
      if (activeWorkspaceBook?.hash === book.hash) isWorkspaceChatLoading = false;
      if (!done) {
        showToast('Yeni sohbet başlatılamadı. Uygulama açık mı?', 'error');
        return;
      }

      const nodes = activeWorkspaceBook?.hash === book.hash
        ? [...chatMessages.childNodes]
        : parkedChats.get(book.hash)?.nodes || [];
      parkedChats.delete(book.hash);
      if (activeWorkspaceBook?.hash === book.hash) {
        renderAskIntro(chatMessages);
        workspaceCitationsByPage.clear();
        hideCitationPreviewPopover(true);
        if (window.matchMedia('(hover: hover)').matches) document.getElementById('workspace-chat-input').focus();
      }
      showToast('Yeni sohbet başladı.', 'info', 7000, {
        label: 'Geri al',
        run: () => bringBackWorkspaceChat(book.hash, nodes)
      });
    }
    window.startNewWorkspaceChat = startNewWorkspaceChat;

    async function bringBackWorkspaceChat(hash, nodes) {
      const isOpen = () => activeWorkspaceBook?.hash === hash;
      if (isOpen() && activeChatStream) stopChatGeneration();
      if (!await postChatAction('restore-chat', hash)) {
        showToast('Önceki sohbet geri getirilemedi.', 'error');
        return;
      }
      parkedChats.set(hash, { nodes, stream: null });
      if (isOpen()) restoreWorkspaceChat(hash);
    }

    async function postChatAction(action, hash) {
      try {
        const response = await apiFetch(`/api/workspace/${action}/${hash}`, { method: 'POST' });
        return Boolean(response?.ok);
      } catch (_offline) {
        return false;
      }
    }

    function setActiveChatStream(stream) {
      activeChatStream = stream;
      activeChatAbortController = stream?.controller || null;
      activeTypewriterContainer = stream?.container || null;
      activeTypewriterFullText = stream?.text || '';
      isWorkspaceChatLoading = Boolean(stream);
      const stopWrap = document.getElementById('workspace-stop-wrap');
      if (stopWrap) stopWrap.style.display = stream ? 'block' : 'none';
    }

    function insertPromptChip(promptText) {
      const input = document.getElementById('workspace-chat-input');
      if (!input) return;
      input.value = promptText;
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight, 120) + 'px';
      input.focus();
    }
    window.insertPromptChip = insertPromptChip;

    // The "read the whole book" line above the conversation
    function setBookLoadState(state, title, subtitle) {
      const line = document.getElementById('workspace-book-banner');
      if (!line) return;
      line.className = `ask-load ${state}`.trim();
      line.disabled = state === 'loading' || state === 'loaded';
      document.getElementById('banner-title').textContent = title;
      document.getElementById('banner-subtitle').textContent = subtitle;
    }

    function resetBannerState() {
      workspaceCitationsByPage.clear();
      hideCitationPreviewPopover(true);
      isFullBookLoaded = false;
      setBookLoadState('', 'Kitabın tamamını okut', 'Yanıtlar bütün metne bakılarak verilir.');
    }

    function markBookLoaded() {
      isFullBookLoaded = true;
      setBookLoadState('loaded', 'Kitabın tamamı okundu', 'Yanıtlar bütün metne bakılarak veriliyor.');
    }

    async function loadFullBookToAI() {
      if (!activeWorkspaceBook || isFullBookLoaded) return;
      const hash = activeWorkspaceBook.hash;
      setBookLoadState('loading', 'Kitap okunuyor…', 'Uzun kitaplarda bir dakika sürebilir. Bu sırada okumaya devam edebilirsin.');
      let problem = 'Sunucuya ulaşılamadı.';
      try {
        const response = await apiFetch(`/api/workspace/load-book/${hash}`, { method: 'POST' });
        const data = response ? await response.json() : {};
        if (activeWorkspaceBook?.hash !== hash) return;
        if (response?.ok && data.success) {
          markBookLoaded();
          return;
        }
        problem = data.error || data.detail || 'Bilinmeyen bir sorun oluştu.';
      } catch (err) {
        console.warn('loadFullBookToAI hatası:', err);
        if (activeWorkspaceBook?.hash !== hash) return;
      }
      setBookLoadState('error', 'Kitap okunamadı, yeniden dene', problem);
    }
    window.loadFullBookToAI = loadFullBookToAI;

    function renderChatHistoryItem(item) {
      const isUser = item.role === 'user';
      return `<div class="chat-msg ${isUser ? 'chat-user' : 'chat-ai'}"><div class="chat-msg-text">${isUser ? esc(item.text) : parseMarkdown(item.text)}</div></div>`;
    }

    function applyWorkspaceChatHistory(data, chatMessages) {
      if (!data?.success) return;
      if (data.has_active_session) markBookLoaded();
      if (!Array.isArray(data.history) || data.history.length === 0) return;
      chatMessages.innerHTML = data.history.map(renderChatHistoryItem).join('');
      chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    function handleWorkspaceChatKey(e) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        void sendWorkspaceMessage();
      } else if (e.key === 'Escape') {
        // On desktop: if user has unsent text, 1st Escape safely blurs input without closing reader;
        // if input is empty, allow global hierarchical Escape (close popover/drawer -> exit reader).
        if ((e.target.value || '').trim().length > 0) {
          e.preventDefault();
          e.stopPropagation();
          e.target.blur();
        } else {
          e.target.blur();
        }
      }
    }

    function _storeCitationsOnElement(msgWrapEl, citationsList, stream) {
      if (!Array.isArray(citationsList) || citationsList.length === 0) return;
      const localMap = new Map();
      for (const c of citationsList) {
        const p = Number.parseInt(c.page, 10);
        if (Number.isNaN(p) || p < 1) continue;
        const snippet = String(c.snippet || '').trim();
        if (!snippet) continue;
        if (!localMap.has(p)) localMap.set(p, []);
        localMap.get(p).push({
          snippet,
          score: c.score || 0,
          bookTitle: c.book_title || stream.bookTitle
        });
        if (activeWorkspaceBook?.hash !== stream.bookHash) continue;
        if (!workspaceCitationsByPage.has(p)) {
          workspaceCitationsByPage.set(p, []);
        }
        const existing = workspaceCitationsByPage.get(p);
        if (!existing.some(e => e.snippet === snippet)) {
          existing.unshift({
            snippet,
            score: c.score || 0,
            bookTitle: c.book_title || stream.bookTitle
          });
        }
      }
      if (msgWrapEl) {
        msgWrapEl._citationsByPage = localMap;
      }
    }

    function startWorkspaceTypewriter(rawReply, replyId, chatMessages) {
      const targetContainer = document.querySelector(`#${replyId} .chat-msg-text`);
      if (!targetContainer) return;
      targetContainer.innerHTML = parseMarkdown(rawReply || '');
      if (chatMessages) chatMessages.scrollTop = chatMessages.scrollHeight;
      const stopWrap = document.getElementById('workspace-stop-wrap');
      if (stopWrap) stopWrap.style.display = 'none';
      isWorkspaceChatLoading = false;
    }

    async function sendWorkspaceMessage() {
      if (isWorkspaceChatLoading || !activeWorkspaceBook) return;

      const input = document.getElementById('workspace-chat-input');
      const text = input.value.trim();
      if (!text) return;

      resetCopyButtonUI();
      input.value = '';
      input.style.height = 'auto';

      const chatMessages = document.getElementById('workspace-chat-messages');
      chatMessages.insertAdjacentHTML('beforeend', `
        <div class="chat-msg chat-user"><div class="chat-msg-text">${esc(text)}</div></div>
      `);
      chatMessages.scrollTop = chatMessages.scrollHeight;

      const replyId = `reply-${Date.now()}`;
      const loadingNoticeText = !isFullBookLoaded
        ? '<div class="chat-session-prep-note">Kitap hazırlanıyor, ilk yanıt biraz gecikebilir.</div>'
        : '';
      chatMessages.insertAdjacentHTML('beforeend', `
        <div class="chat-msg chat-ai" id="${replyId}">
          <div class="chat-msg-body-wrap">
            <div class="chat-rag-grounding-slot"></div>
            <div class="chat-msg-text">
              ${loadingNoticeText}
              <div class="chat-typing-indicator">
                <span></span>
                <span></span>
                <span></span>
              </div>
            </div>
          </div>
        </div>
      `);
      chatMessages.scrollTop = chatMessages.scrollHeight;

      const msgWrapEl = document.getElementById(replyId);
      const groundingSlot = msgWrapEl?.querySelector('.chat-rag-grounding-slot');
      const targetContainer = msgWrapEl?.querySelector('.chat-msg-text');

      const abortCtrl = new AbortController();
      const stream = {
        bookHash: activeWorkspaceBook.hash,
        bookTitle: activeWorkspaceBook.title || '',
        controller: abortCtrl,
        container: targetContainer,
        text: '',
        finished: false
      };
      // Also shows the Stop button at once, so the answer can be cancelled from the first moment
      setActiveChatStream(stream);

      const isUserNearBottom = () => {
        if (!chatMessages || !msgWrapEl?.isConnected) return false;
        return (chatMessages.scrollHeight - chatMessages.scrollTop - chatMessages.clientHeight) < 75;
      };

      let accumulated = '';
      let rafId = 0;

      const flushStreamRender = () => {
        rafId = 0;
        if (!targetContainer || abortCtrl.signal.aborted) return;
        const shouldPin = isUserNearBottom();
        drawAnswer(targetContainer, accumulated);
        if (shouldPin && chatMessages) {
          chatMessages.scrollTop = chatMessages.scrollHeight;
        }
      };

      try {
        await streamChatSSE(
          {
            message: text,
            target_book_hash: activeWorkspaceBook.hash,
            load_full_book: isFullBookLoaded
          },
          {
            onCitations: (citations) => {
              _storeCitationsOnElement(msgWrapEl, citations, stream);
              if (groundingSlot && Array.isArray(citations) && citations.length > 0) {
                const uniquePages = [...new Set(citations.map(c => c.page))].slice(0, 5);
                groundingSlot.innerHTML = `
                  <div class="chat-rag-grounding-pill">Kitaptan ${citations.length} bölüme bakıldı (s. ${uniquePages.join(', ')})</div>
                `;
              }
            },
            onSession: () => {
              if (activeWorkspaceBook?.hash === stream.bookHash) markBookLoaded();
            },
            onToken: (piece) => {
              if (!piece) return;
              accumulated += piece;
              stream.text = accumulated;
              if (activeChatStream === stream) activeTypewriterFullText = accumulated;
              if (!rafId) {
                rafId = requestAnimationFrame(flushStreamRender);
              }
            },
            onError: (errMsg) => {
              if (accumulated) {
                accumulated += `\n\n*Yanıt yarıda kaldı. ${errMsg}*`;
              } else if (targetContainer) {
                targetContainer.innerHTML = `<span style="color: var(--danger);">${esc(errMsg)}</span>`;
              }
            }
          },
          abortCtrl.signal
        );

        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        if (!abortCtrl.signal.aborted && targetContainer && accumulated) {
          const shouldPin = isUserNearBottom();
          drawAnswer(targetContainer, accumulated);
          if (shouldPin && chatMessages) {
            chatMessages.scrollTop = chatMessages.scrollHeight;
          }
        }
      } catch (err) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        if (err?.name === 'AbortError' || abortCtrl.signal.aborted) {
          return;
        }
        const errText = err?.message || 'Bağlantı hatası: Sunucuya ulaşılamadı.';
        if (targetContainer) {
          targetContainer.innerHTML = `<span style="color: var(--danger);">${esc(errText)}</span>`;
        }
      } finally {
        stream.finished = true;
        if (activeChatStream === stream) setActiveChatStream(null);
      }
    }

    // ─── Grounded Citation Preview Popover ───────────────────────────────────
    function _resolveCitationSnippetForPage(citeEl, pageNum) {
      const msgEl = citeEl.closest('.chat-msg');
      const msgHits = msgEl?._citationsByPage?.get(pageNum);
      if (msgHits && msgHits.length > 0) {
        return msgHits[0].snippet;
      }
      const globalHits = workspaceCitationsByPage.get(pageNum);
      if (globalHits && globalHits.length > 0) {
        return globalHits[0].snippet;
      }
      if (pdfSearchTextCache && pdfSearchTextCache[pageNum]) {
        const rawPage = String(pdfSearchTextCache[pageNum].text || '').trim();
        if (rawPage) {
          return rawPage.length > 260 ? rawPage.slice(0, 260).trim() + '…' : rawPage;
        }
      }
      if (isDocReaderMode && Array.isArray(docReaderPages) && docReaderPages[pageNum - 1]) {
        const blocks = docReaderPages[pageNum - 1].blocks || [];
        const joined = blocks.map(b => b.text || '').join(' ').trim();
        if (joined) {
          return joined.length > 260 ? joined.slice(0, 260).trim() + '…' : joined;
        }
      }
      return '';
    }

    function hideCitationPreviewPopover(immediate = false) {
      if (_citePopoverHideTimer) {
        clearTimeout(_citePopoverHideTimer);
        _citePopoverHideTimer = null;
      }
      const doHide = () => {
        const pop = document.getElementById('citation-preview-popover');
        if (pop) {
          pop.classList.remove('visible');
          pop.setAttribute('aria-hidden', 'true');
        }
        _activeCitedElement = null;
      };
      if (immediate) {
        doHide();
      } else {
        _citePopoverHideTimer = setTimeout(doHide, 160);
      }
    }
    window.hideCitationPreviewPopover = hideCitationPreviewPopover;

    function showCitationPreviewPopover(citeEl) {
      if (!citeEl) return;
      const pageNum = Number.parseInt(citeEl.dataset.jumpPage || '', 10);
      if (Number.isNaN(pageNum) || pageNum < 1) return;

      if (_citePopoverHideTimer) {
        clearTimeout(_citePopoverHideTimer);
        _citePopoverHideTimer = null;
      }

      const pop = document.getElementById('citation-preview-popover');
      if (!pop) return;

      const snippet = _resolveCitationSnippetForPage(citeEl, pageNum);
      const bookTitle = activeWorkspaceBook?.title || 'Kitap Kaynağı';
      const quoteBody = snippet
        ? `<blockquote class="cite-popover-quote">“${esc(snippet.length > 300 ? snippet.slice(0, 300).trim() + '…' : snippet)}”</blockquote>`
        : `<div class="cite-popover-fallback">Sayfayı açarak metnin tamamını görebilirsin.</div>`;

      pop.innerHTML = `
        <div class="cite-popover-header">
          <span class="cite-popover-badge">Sayfa ${pageNum}</span>
          <button type="button" class="cite-popover-jump-btn" data-popover-jump="${pageNum}" data-popover-snippet="${encData(snippet.slice(0, 80))}">
            Sayfayı aç
          </button>
        </div>
        <div class="cite-popover-book">${esc(bookTitle)}</div>
        ${quoteBody}
      `;

      pop.classList.add('visible');
      pop.setAttribute('aria-hidden', 'false');
      _activeCitedElement = citeEl;

      const rect = citeEl.getBoundingClientRect();
      const popRect = pop.getBoundingClientRect();
      const popW = popRect.width || 320;
      const popH = popRect.height || 150;

      let left = rect.left + (rect.width / 2) - (popW / 2);
      left = Math.max(10, Math.min(left, window.innerWidth - popW - 10));

      let top = rect.top - popH - 10;
      if (top < 10) {
        top = Math.min(window.innerHeight - popH - 10, rect.bottom + 10);
      }

      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(top)}px`;
    }
    window.showCitationPreviewPopover = showCitationPreviewPopover;

    function navigateToCitationWithSpotlight(pageNum, snippetHint = '') {
      hideCitationPreviewPopover(true);
      if (isMobileReaderViewport()) closeReaderSheets();
      jumpToPdfPage(pageNum);
      if (snippetHint && typeof onPdfSearchInput === 'function') {
        const cleanPhrase = snippetHint
          .replace(/[^\p{L}\p{N}\s]/gu, ' ')
          .trim()
          .split(/\s+/)
          .slice(0, 4)
          .join(' ');
        if (cleanPhrase.length >= 8 && !isPdfSearchOpen) {
          setTimeout(() => {
            const wrapper = document.getElementById(`pdf-page-wrapper-${pageNum}`);
            if (wrapper) {
              wrapper.classList.remove('page-pulse');
              void wrapper.offsetWidth;
              wrapper.classList.add('page-pulse');
            }
          }, 260);
        }
      }
    }

    // Copy entire workspace chat conversation to clipboard
    function copyWorkspaceChat() {
      const chatMessages = document.getElementById('workspace-chat-messages');
      const btn = document.getElementById('btn-copy-chat');
      if (!chatMessages) return;

      const msgs = chatMessages.querySelectorAll('.chat-msg');
      if (!msgs || msgs.length === 0) {
        showToast('Henüz kopyalanacak bir konuşma yok.', 'info');
        return;
      }

      const bookTitle = activeWorkspaceBook ? (activeWorkspaceBook.title || 'Kitap') : 'Kitap';
      const lines = [`# ${bookTitle} – sorular ve yanıtlar\n`];

      msgs.forEach(msg => {
        const isUser = msg.classList.contains('chat-user');
        const textEl = msg.querySelector('.chat-msg-text');
        if (!textEl) return;

        const text = readableText(textEl).trim();
        if (!text) return;

        if (isUser) {
          lines.push(`\n**Soru:**\n${text}\n`);
        } else {
          lines.push(`\n**Yanıt:**\n${text}\n`);
        }
      });

      const fullContent = lines.join('\n');

      const setCopiedUI = () => {
        if (!btn) return;
        clearTimeout(copyChatBtnTimeout);
        btn.innerHTML = iconHtml('tik');
        copyChatBtnTimeout = setTimeout(resetCopyButtonUI, 2000);
      };

      copyText(fullContent)
        .then(setCopiedUI)
        .catch(() => showToast('Kopyalanamadı.', 'error'));
    }
    window.copyWorkspaceChat = copyWorkspaceChat;

    function resetCopyButtonUI() {
      const btn = document.getElementById('btn-copy-chat');
      if (!btn) return;
      if (copyChatBtnTimeout) {
        clearTimeout(copyChatBtnTimeout);
        copyChatBtnTimeout = null;
      }
      btn.innerHTML = iconHtml('kopya');
    }
    window.resetCopyButtonUI = resetCopyButtonUI;

    // Dynamic Textarea Auto-sizing for workspace chat
    document.addEventListener('input', (e) => {
      if (e.target?.id === 'workspace-chat-input') {
        e.target.style.height = 'auto';
        e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
      }
    });

    // Event Delegation for Citation Hover/Focus Popover & Click Navigation
    document.addEventListener('mouseover', (e) => {
      const citeEl = e.target?.closest?.('.chat-page-cite');
      if (citeEl) {
        showCitationPreviewPopover(citeEl);
        return;
      }
      const inPopover = e.target?.closest?.('#citation-preview-popover');
      if (inPopover) {
        if (_citePopoverHideTimer) {
          clearTimeout(_citePopoverHideTimer);
          _citePopoverHideTimer = null;
        }
      } else if (_activeCitedElement) {
        hideCitationPreviewPopover(false);
      }
    });

    document.addEventListener('focusin', (e) => {
      const citeEl = e.target?.closest?.('.chat-page-cite');
      if (citeEl) {
        showCitationPreviewPopover(citeEl);
      }
    });

    document.addEventListener('focusout', (e) => {
      if (e.target?.closest?.('.chat-page-cite')) {
        hideCitationPreviewPopover(false);
      }
    });

    document.addEventListener('click', (e) => {
      const popJumpBtn = e.target?.closest?.('[data-popover-jump]');
      if (popJumpBtn) {
        e.preventDefault();
        const p = Number.parseInt(popJumpBtn.dataset.popoverJump || '', 10);
        let snip = '';
        try { snip = decodeURIComponent(popJumpBtn.dataset.popoverSnippet || ''); } catch (_e) {}
        if (!Number.isNaN(p) && p >= 1) {
          navigateToCitationWithSpotlight(p, snip);
        }
        return;
      }
      const citeEl = e.target?.closest?.('.chat-page-cite');
      if (citeEl) {
        e.preventDefault();
        const page = Number.parseInt(citeEl.dataset.jumpPage || '', 10);
        if (!Number.isNaN(page) && page >= 1) {
          const snip = _resolveCitationSnippetForPage(citeEl, page);
          navigateToCitationWithSpotlight(page, snip);
        }
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const citeEl = e.target?.closest?.('.chat-page-cite');
      if (citeEl) {
        e.preventDefault();
        const page = Number.parseInt(citeEl.dataset.jumpPage || '', 10);
        if (!Number.isNaN(page) && page >= 1) {
          const snip = _resolveCitationSnippetForPage(citeEl, page);
          navigateToCitationWithSpotlight(page, snip);
        }
      }
    });

    window.sendWorkspaceMessage = sendWorkspaceMessage;
    window.handleWorkspaceChatKey = handleWorkspaceChatKey;
