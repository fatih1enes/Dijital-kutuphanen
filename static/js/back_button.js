/* ═══════════ back_button.js — Geri tuşu önce açık olanı kapatır ═══════════
 * Açık her pencere tarayıcı geçmişinde bir basamaktır. Telefonda Geri'ye basmak uygulamadan çıkmak
 * yerine en üsttekini kapatır; pencere × ile kapanınca basamağı da geri alınır.
 */
(function () {
  // Okuyucu açıkken ötekiler onun altında kalır; Geri tuşu onları ilgilendirmez
  const ABOVE_READER = new Set(['app-confirm-modal', 'handoff-modal', 'shortcuts-modal', 'pdf-note-modal']);
  const SIDE_PANELS = ['chat-panel', 'ops-center'];
  const READER_SHEETS = ['pdf-toc-sidebar', 'pdf-notes-sidebar', 'workspace-chat-pane'];

  let waitingForPop = false;

  const isReaderOpen = () => Boolean(document.getElementById('workspace-reader')?.classList.contains('open'));
  const depthOf = state => Number(state?.pencere) || 0;

  const openWindows = () => [...document.querySelectorAll('.modal-overlay.open:not(.closing)')];
  window.isWindowOverReader = () => openWindows().some(el => ABOVE_READER.has(el.id));

  function openLayers() {
    const reader = isReaderOpen();
    const count = openWindows().filter(el => !reader || ABOVE_READER.has(el.id)).length;
    if (!reader) return count + SIDE_PANELS.filter(id => document.getElementById(id)?.classList.contains('active')).length;
    // Geniş ekranda yan paneller sayfanın yanında durur, telefonda üstünü örter
    if (window.isMobileReaderViewport?.()) {
      return count + (openReaderSide() ? 1 : 0) + (isAskOpen() ? 1 : 0);
    }
    return count;
  }

  function syncSteps() {
    if (waitingForPop) return;
    const state = window.history.state;
    const have = depthOf(state);
    const want = openLayers();
    for (let step = have + 1; step <= want; step++) {
      window.history.pushState({ ...state, pencere: step }, '');
    }
    if (want < have) {
      waitingForPop = true;
      window.history.go(want - have);
    }
  }

  // Geri'ye basılınca geçmişteki basamaktan fazla açık olan kapanır.
  // Dönen değer: bu adımı kullanıcı değil, kapanan pencere mi attı?
  function handleBackStep(state) {
    const ownStep = waitingForPop;
    waitingForPop = false;
    if (!ownStep) {
      const extra = openLayers() - depthOf(state);
      for (let i = 0; i < extra; i++) handleEscapeKeyPress();
    }
    // Kapanmayan (örneğin "kaydedilmedi" diye soran) pencerenin basamağı geri konur
    syncSteps();
    return ownStep;
  }
  window.handleBackStep = handleBackStep;

  const observer = new MutationObserver(syncSteps);
  function watchLayer(el) {
    if (el) observer.observe(el, { attributes: true, attributeFilter: ['class'] });
  }
  window.watchLayer = watchLayer;

  // Yenilenen sayfada pencereler kapalı başlar
  if (depthOf(window.history.state)) {
    const { pencere: _step, ...rest } = window.history.state;
    window.history.replaceState(Object.keys(rest).length ? rest : null, '');
  }
  document.querySelectorAll('.modal-overlay').forEach(watchLayer);
  [...SIDE_PANELS, ...READER_SHEETS, 'workspace-reader'].forEach(id => watchLayer(document.getElementById(id)));
})();
