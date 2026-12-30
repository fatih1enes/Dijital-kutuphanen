/* ═══════════ app.js — Application Bootstrap & Initialization ═══════════ */

    function isExternalFileDrag(e) {
      const types = e?.dataTransfer?.types;
      if (!types) return false;
      return Array.from(types).includes('Files');
    }

    // ── API ENTEGRASYONU ──────────────────────────────────────
    async function bootstrap() {
      // Kitaplar gelmeden önce bağlanır: sayfa açılırken kaydırılırsa rafın devamı eksik kalmasın
      window._gridScrollUntil = 0;
      let scrollTicking = false;
      const onScroll = () => {
        window._gridScrollUntil = performance.now() + 260;
        if (scrollTicking) return;
        scrollTicking = true;
        requestAnimationFrame(() => {
          scrollTicking = false;
          syncScrollTopButton();
          document.body.classList.toggle('is-scrolled', window.scrollY > 6);
          renderMoreBooksOnScroll();
        });
      };
      window.addEventListener('scroll', onScroll, { passive: true });
      setupGlobalDragDrop();

      try {
        await Promise.all([
          loadSettings(),
          loadContinueReading(),
          loadBooksFromAPI()
        ]);
      } catch (err) {
        console.error("Bootstrap data load failed:", err);
      }
      if (window.scrollY > 0) onScroll();
      initWebSocket();
      if (typeof fetchTasksFromAPI === 'function') {
        fetchTasksFromAPI().catch(err => console.warn("Task fetch error:", err));
      }

      // Chat Counter Listener
      const chatInput = document.getElementById('chat-input');
      if (chatInput) {
        chatInput.addEventListener('input', updateChatCounter);
      }

      // Hero drop-box visual highlight (only for external OS file drags; drop is handled centrally by setupGlobalDragDrop)
      const dropBox = document.getElementById('drop-box');
      if (dropBox) {
        dropBox.addEventListener('dragover', (e) => {
          if (!isExternalFileDrag(e)) return;
          e.preventDefault();
          dropBox.classList.add('dragover');
        });
        dropBox.addEventListener('dragleave', () => {
          dropBox.classList.remove('dragover');
        });
        dropBox.addEventListener('drop', (e) => {
          if (!isExternalFileDrag(e)) return;
          e.preventDefault();
          e.stopPropagation();
          dropBox.classList.remove('dragover');
          if (e.dataTransfer?.files?.length > 0) {
            handleFiles(e.dataTransfer.files);
          }
        });
      }
    }

    (async function initApp() {
      try {
        if (document.readyState === 'loading') {
          await new Promise((resolve) => window.addEventListener('DOMContentLoaded', resolve, { once: true }));
        }
        await bootstrap();
      } catch (err) {
        console.error("Bootstrap error:", err);
      }
    })();

    function setupGlobalDragDrop() {
      const overlay = document.getElementById('drop-overlay');
      const pill = overlay ? overlay.querySelector('.pill') : null;

      const show = (e) => {
        if (!overlay || !isExternalFileDrag(e)) return;
        overlay.classList.add('visible');
        const items = e?.dataTransfer?.items;
        if (pill && items) {
          const count = items.length;
          if (count > 0) {
            pill.innerHTML = `${count} dosya bırakılmaya hazır`;
          }
        }
      };
      const hide = () => {
        if (!overlay) return;
        overlay.classList.remove('visible');
        if (pill) {
          pill.innerHTML = `PDF, EPUB, TXT desteklenir`;
        }
      };

      ['dragenter', 'dragover'].forEach(evt => {
        window.addEventListener(evt, (e) => {
          if (!isExternalFileDrag(e)) return;
          e.preventDefault();
          show(e);
        });
      });
      window.addEventListener('dragleave', (e) => {
        if (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight) hide();
      });
      window.addEventListener('drop', (e) => {
        if (!isExternalFileDrag(e)) return;
        e.preventDefault();
        if (e.target?.closest?.('#drop-overlay')) return;
        hide();
        if (e.dataTransfer?.files?.length > 0) {
          handleFiles(e.dataTransfer.files);
        }
      });
      if (overlay) {
        overlay.addEventListener('drop', (e) => {
          if (!isExternalFileDrag(e)) {
            hide();
            return;
          }
          e.preventDefault();
          e.stopPropagation();
          hide();
          if (e.dataTransfer?.files?.length > 0) {
            handleFiles(e.dataTransfer.files);
          }
        });
      }
    }

    function makeUploadKey(file) {
      return `${file.name}__${file.size}`;
    }

    function handleFiles(files) {
      const validExtensions = new Set(['pdf', 'epub', 'txt']);
      const skipped = [];

      Array.from(files).forEach(file => {
        const ext = file.name.split('.').pop().toLowerCase();
        if (!validExtensions.has(ext) && file.type !== 'application/pdf') {
          skipped.push(file.name);
          return;
        }
        const key = makeUploadKey(file);
        if (window.pendingUploads?.has(key)) return;
        window.pendingUploads?.add(key);
        prepareUpload(file, key);
      });

      if (skipped.length > 0) {
        const names = skipped.length <= 3 ? skipped.map(name => `“${name}”`).join(', ') : `${skipped.length} dosya`;
        showToast(`${names} eklenmedi. Yalnız PDF, EPUB ve TXT dosyaları eklenebilir.`, 'warning', 7000);
      }
    }

    // ─── ÖZELLİK 6: GECE MODU TOGGLE FONKSİYONU ─────────────────────────
    function updateThemeMeta(theme) {
      const color = theme === 'dark' ? '#181512' : '#f4f0e7';
      let meta = document.querySelector('meta[name="theme-color"]:not([media])');
      if (!meta) {
        meta = document.querySelector('meta[name="theme-color"]');
      }
      if (meta) {
        meta.setAttribute('content', color);
        if (meta.hasAttribute('media')) {
          meta.removeAttribute('media');
        }
      }
    }

    function applyTheme(theme) {
      const html = document.documentElement;
      html.classList.add('theme-transitioning');
      html.dataset.theme = theme;
      updateThemeMeta(theme);
      syncThemeChoice();
      requestAnimationFrame(() => requestAnimationFrame(() => html.classList.remove('theme-transitioning')));
    }

    const deviceIsDark = window.matchMedia('(prefers-color-scheme: dark)');

    function savedTheme() {
      try {
        return localStorage.getItem('kutuphane-theme') || localStorage.getItem('theme');
      } catch (_e) {
        return null; // Depolama kapalı
      }
    }

    // 'light', 'dark' ya da cihazın ayarını izleyen 'auto'
    function setThemeChoice(choice) {
      try {
        for (const key of ['kutuphane-theme', 'theme']) {
          if (choice === 'auto') localStorage.removeItem(key);
          else localStorage.setItem(key, choice);
        }
      } catch (_e) {
        /* Storage unavailable */
      }
      applyTheme(choice === 'auto' ? (deviceIsDark.matches ? 'dark' : 'light') : choice);
    }
    window.setThemeChoice = setThemeChoice;

    function syncThemeChoice() {
      const choice = savedTheme() || 'auto';
      document.querySelectorAll('[data-theme-choice]').forEach(btn => {
        btn.setAttribute('aria-pressed', String(btn.dataset.themeChoice === choice));
      });
    }
    window.syncThemeChoice = syncThemeChoice;

    deviceIsDark.addEventListener('change', () => {
      if (!savedTheme()) applyTheme(deviceIsDark.matches ? 'dark' : 'light');
    });

    function toggleTheme() {
      setThemeChoice(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    }

    // Sayfa yüklenirken kaydedilmiş veya sistem tema tercihini uygula
    (function () {
      let saved = document.documentElement.dataset.theme;
      try {
        saved = localStorage.getItem('kutuphane-theme') || localStorage.getItem('theme') || saved;
      } catch (_e) {
        /* Storage unavailable */
      }
      if (!saved) {
        saved = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      }
      document.documentElement.dataset.theme = saved;
      updateThemeMeta(saved);
    })();

    const scrollBtn = document.getElementById('scroll-top-btn');
    function syncScrollTopButton() {
      scrollBtn?.classList.toggle('visible', (window.scrollY || 0) > 1200);
    }

// EXPOSE FUNCTIONS TO GLOBAL SCOPE
window.loadBooksFromAPI = loadBooksFromAPI;
window.uploadFile = uploadFile;
window.prepareUpload = prepareUpload;
window.deleteBook = deleteBook;
window.toggleFavorite = toggleFavorite;
window.selectCat = selectCat;
window.filterCat = filterCat;
window.toggleFavFilter = toggleFavFilter;
window.selectCol = selectCol;
window.toggleDropdown = toggleDropdown;
window.filterCol = filterCol;
window.openColModal = openColModal;
window.deleteCollection = deleteCollection;
window.createCollection = createCollection;
window.toggleBookCol = toggleBookCol;
window.copyCollectionMarkdown = copyCollectionMarkdown;
window.importCollection = importCollection;
window.setView = setView;
window.toggleSelectionMode = toggleSelectionMode;
window.toggleSelectBook = toggleSelectBook;
window.bulkDelete = bulkDelete;
window.sendMessage = sendMessage;
window.exportToExcel = exportToExcel;
window.handleFiles = handleFiles;
window.toggleAssistant = toggleAssistant;
window.toggleOps = toggleOps;
window.openBookFromOps = typeof openBookFromOps !== 'undefined' ? openBookFromOps : window.openBookFromOps;
window.fetchTasksFromAPI = typeof fetchTasksFromAPI !== 'undefined' ? fetchTasksFromAPI : window.fetchTasksFromAPI;
window.openLogsModal = openLogsModal;
window.closeLogsModalDirect = closeLogsModalDirect;
window.setLogCategory = setLogCategory;
window.uploadCover = uploadCover;
window.sortTable = sortTable;
window.render = render;
window.toggleTheme = toggleTheme;
window.login = () => { window.location.href = "/login"; };
