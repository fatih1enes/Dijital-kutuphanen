/* ════════════════════════════════════════════════════════════════════════════════
 * workspace_state.js — Shared Reader & Workspace State + Core Viewport/Escape Helpers
 * ════════════════════════════════════════════════════════════════════════════════ */

    let activeWorkspaceBook = null;
    let isWorkspaceChatLoading = false;
    let isFullBookLoaded = false;
    let activeTypewriterTimer = null;
    let activeTypewriterFullText = '';
    let activeTypewriterContainer = null;
    let activeChatAbortController = null;
    const workspaceCitationsByPage = new Map();
    const pdfBookmarksMap = new Map();
    let activeNavDrawerTab = 'outline';
    let thumbLazyObserver = null;
    let epubFootnotesMap = {};
    let docTypographyPrefs = { font: 'serif', lineHeight: '1.68', maxWidth: '740px', size: 1 };
    try {
      const savedTypo = JSON.parse(localStorage.getItem('doc_reader_typography') || 'null');
      if (savedTypo && typeof savedTypo === 'object') {
        docTypographyPrefs = { ...docTypographyPrefs, ...savedTypo };
        // Steps offered by earlier versions
        const renamed = { '1.78': '1.68', '2.05': '1.9', '580px': '620px', '920px': '900px' };
        for (const key of ['lineHeight', 'maxWidth']) {
          docTypographyPrefs[key] = renamed[docTypographyPrefs[key]] || docTypographyPrefs[key];
        }
      }
    } catch (_typoErr) {}
    let isSpeaking = false;
    let workspaceSessionToken = 0;
    let currentPdfLoadingTask = null;
    let pdfRenderGeneration = 0;
    let isDocReaderMode = false;
    let docReaderPages = [];
    let docReaderFormat = 'pdf';

    const READER_SURFACES = ['normal', 'sepia', 'eink', 'chromaguard'];
    let currentReaderSurfaceMode = 'normal';

    let copyChatBtnTimeout = null;

    // PDF & Document Viewer State
    let pdfRenderedPages = {};
    let pdfRenderTasks = {};
    let pdfActiveNoteColorClass = 'yellow';
    let pdfActiveNoteColorHex = '#f3dc92';
    let pdfDoc = null;
    let pdfPageNum = 1;
    let pdfPageCount = 0;
    let pdfScale = 1.2;
    let pdfIsRendering = false;
    let pdfPendingPageNum = null;
    let pdfIsFitWidth = false;
    let pdfIsFitHeight = false;
    let pdfIsComfort = false; // boyu kullanıcı seçmedi: rahat okunan boy, pencereye sığdığı kadar
    let saveProgressDebounceTimer = null;

    // Page renders: nearest page first, and only a few at once (see pumpPageRenders)
    const MAX_PARALLEL_PAGE_RENDERS = 2;
    let pdfWantedPages = [];
    let pdfRenderClaims = {};

    // Page the reader asked for with the arrows/buttons; scrolling towards it must not change pdfPageNum
    let pdfNavTarget = null;
    let pdfNavTargetTop = 0;
    let pdfNavReleaseTimer = null;

    // Reading position: page goes to the server, the spot inside the page stays on this device
    const READ_POSITIONS_KEY = 'lib-read-positions';
    const MAX_READ_POSITIONS = 200;
    const UNSYNCED_POSITION_TTL_MS = 10 * 60 * 1000;
    let pendingProgress = null;
    let lastSyncedProgress = null;
    let pdfRestoreRatio = null;
    let pdfWayBackOnOpen = null; // sayfası belli bir bağlantıyla açılan kitapta, daha önce kalınan sayfa
    let pdfFindOnOpen = null; // kitaplık aramasından gelinen kelimeler
    let readingPositionReady = false;
    let readingPositionTimer = null;
    let pdfIsSpreadMode = false;
    try {
      pdfIsSpreadMode = localStorage.getItem('pdf_spread_mode') === 'true';
    } catch (_) {}

    // Annotations & Selection State
    let pdfHighlights = {};
    let pdfNotes = {};
    let pdfSelectedText = "";
    let pdfSelectionParts = []; // [{ page, text, coords }]: seçimin her sayfaya düşen payı
    let pdfActiveHighlightIdForNote = null;
    let pdfTouchedHighlight = null; // { page, id }: üstüne basılan çizgi; seçim çubuğu onu düzenler

    let isUserSelectingText = false;
    let selectionCheckTimer = null;

    // Prefetch, Zoom & Scroll State
    const PDFJS_BASE = '/static/vendor/pdfjs/';
    if (window.pdfjsLib) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE}pdf.worker.min.mjs?v=${document.documentElement.dataset.surum}`;
    }
    const pdfPrefetchCache = new Map();
    let zoomWillChangeTimer = null;
    let wheelZoomCommitTimer = null;
    let wheelFocalState = null;
    let wheelBaseScale = null;
    let scrollRaf = 0;
    let resizeSpreadTimer = null;
    let handoffCountdownTimer = null;

    // In-Document Search State
    let pdfSearchQuery = "";
    let pdfSearchResults = [];
    let pdfSearchCurrentMatchIdx = -1;
    let pdfSearchPageMatchesCount = {};
    let pdfSearchTextCache = {}; // page -> { text, textLower }
    let pdfOcrTexts = {}; // page -> text read by OCR, for pages that are only an image
    let pdfOcrIndexLabel = ''; // progress of the running full-book OCR, shown on the pill
    let isPdfSearchOpen = false;
    let isPdfSearchDrawerOpen = false;
    let pdfSearchDebounceTimer = null;
    let pdfSearchToken = 0;
    let _pdfSearchTriggerEl = null;

    function isMobileReaderViewport() {
      return window.innerWidth <= 860;
    }
    window.isMobileReaderViewport = isMobileReaderViewport;

    function handleWorkspaceEscape() {
      const fnPop = document.getElementById('epub-footnote-popover');
      if (fnPop && fnPop.classList.contains('visible')) {
        fnPop.classList.remove('visible');
        fnPop.setAttribute('aria-hidden', 'true');
        return true;
      }
      const citePop = document.getElementById('citation-preview-popover');
      if (citePop && citePop.classList.contains('visible')) {
        citePop.classList.remove('visible');
        citePop.setAttribute('aria-hidden', 'true');
        return true;
      }
      if (closeReaderPops()) return true;
      if (document.getElementById('pdf-floating-bar')?.classList.contains('active')) {
        clearSelection();
        return true;
      }
      if (typeof isPdfSearchOpen !== 'undefined' && isPdfSearchOpen) {
        closePdfSearch({ restoreFocus: true });
        return true;
      }
      if (openReaderSide()) {
        setReaderSide(null);
        return true;
      }
      if (isAskOpen()) {
        toggleWorkspaceChatPane(false);
        return true;
      }
      if (isSpeaking) {
        stopNeuralTTS();
        return true;
      }
      return false;
    }
    window.handleWorkspaceEscape = handleWorkspaceEscape;

    function syncPageIndicatorUI() {
      const pageInput = document.getElementById('pdf-page-num');
      if (pageInput) {
        const maxPg = Math.max(1, pdfPageCount || 1);
        pageInput.value = pdfPageNum;
        pageInput.style.setProperty('--hane', String(pdfPageNum).length);
        pageInput.max = String(maxPg);
        pageInput.setAttribute('aria-valuemax', String(maxPg));
      }
      const countEl = document.getElementById('pdf-page-count');
      if (countEl) countEl.textContent = pdfPageCount || '–';
      const prevBtn = document.getElementById('pdf-prev-btn');
      const nextBtn = document.getElementById('pdf-next-btn');
      if (prevBtn) prevBtn.disabled = (pdfPageNum <= 1);
      if (nextBtn) nextBtn.disabled = (pdfPageCount > 0 ? pdfPageNum >= pdfPageCount : true);

      const isBookmarked = pdfBookmarksMap.has(pdfPageNum);
      const bookmarkBtn = document.getElementById('pdf-bookmark-btn');
      setChoice(bookmarkBtn, isBookmarked);
      if (bookmarkBtn) bookmarkBtn.lastElementChild.textContent = isBookmarked ? 'Yer imini kaldır' : 'Yer imi koy';

      const progress = document.getElementById('reader-progress-fill');
      if (progress) progress.style.transform = `scaleX(${pdfPageCount ? pdfPageNum / pdfPageCount : 0})`;

      const thumbsRoot = document.getElementById('pdf-thumbs-list');
      if (thumbsRoot && activeNavDrawerTab === 'thumbs') {
        thumbsRoot.querySelectorAll('.pdf-thumb-card.active').forEach(el => el.classList.remove('active'));
        const activeThumb = thumbsRoot.querySelector(`.pdf-thumb-card[data-thumb-page="${pdfPageNum}"]`);
        if (activeThumb) activeThumb.classList.add('active');
      }
    }
    window.syncPageIndicatorUI = syncPageIndicatorUI;
