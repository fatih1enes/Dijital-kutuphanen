/* ═══════════ state.js — Global State & Constants ═══════════ */
var allBooks = [];
var totalBooks = 0;
var isLoadingMore = false;
var allCollections = [];
var activeCategory = 'all';
var activeCollection = 'all';
var currentView = 'grid';
var sortCol = -1, sortDir = 1;
// Seçilen sıralama hatırlanır; hiç seçilmediyse currentSort() karar verir
var activeGridSort = (function () {
  try { return localStorage.getItem('kutuphane_siralama') || ''; } catch (_e) { return ''; }
})();
var lastActiveTasks = {};
var lastArchivedTasks = {};
var pendingUploads = new Set();
var uploadingCards = new Map();   // tempId -> {card, bar, label}
var taskToTemp = new Map();       // taskId -> tempId
var telegramDlCards = new Map();   // filename -> tempId
var currentModalHash = null;      // Track open book in modal
var isSelectionMode = false;      // Is bulk selection mode active?
var selectedBooks = new Set();    // Hash list of selected books
var showOnlyFav = false;          // Is "Show favorites only" active?
var appSettings = {};             // Sunucudan gelen ayarlar
var completedTasks = new Set();
var currentLogCategory = 'all';
var currentLogLevel = 'all';
var currentLogSearch = '';
var isLogLivePaused = false;
var isLogAutoScroll = true;
var unreadLogErrors = 0;
var cachedLogs = [];
var ws = null;
var wsReconnectTimer = null;
var wsReconnectDelay = 1500;
var colTargetHash = null;
var dragSrcEl = null;
var customOrder = (function () {
  try {
    const raw = localStorage.getItem('kutuphane-custom-order');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch (_e) {
    return null;
  }
})();
var network = null;
var networkFocusBookHash = null;


/* ═══════════ Toast Notification System ═══════════ */
// action: { label, run } bildirime bir düğme koyar (örneğin "Geri al"). duration 0 ise bildirim kapatılana dek durur.
function showToast(message, type = 'info', duration = 4000, action = null) {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    container.setAttribute('aria-live', 'polite');
    container.setAttribute('aria-atomic', 'true');
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast-item toast-${type}`;
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
  toast.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');
  toast.setAttribute('aria-atomic', 'true');

  const escapeHtml = (str) => {
    return (str || '').toString()
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  };
  const formattedMsg = escapeHtml(message).replaceAll('\n', '<br>');

  toast.innerHTML = `
    <div class="toast-content">${formattedMsg}</div>
    ${action ? `<button type="button" class="toast-action">${escapeHtml(action.label)}</button>` : ''}
    <button type="button" class="toast-close" aria-label="Kapat">&times;</button>
  `;

  container.appendChild(toast);

  let dismissTimer = null;
  let isDismissed = false;

  const dismissToast = () => {
    if (isDismissed || !toast.isConnected) return;
    isDismissed = true;
    if (dismissTimer) {
      clearTimeout(dismissTimer);
      dismissTimer = null;
    }
    if (window.Motion && typeof window.Motion.exit === 'function') {
      void window.Motion.exit(toast, {
        className: 'm-exit',
        removeClass: 'show',
        afterFn: () => toast.remove()
      });
    } else {
      toast.classList.remove('show');
      toast.classList.add('hide');
      setTimeout(() => toast.remove(), 220);
    }
  };

  const closeBtn = toast.querySelector('.toast-close');
  if (closeBtn) {
    closeBtn.addEventListener('click', dismissToast);
  }
  toast.querySelector('.toast-action')?.addEventListener('click', () => {
    dismissToast();
    action.run();
  });

  if (window.Motion && typeof window.Motion.enter === 'function') {
    void window.Motion.enter(toast, {
      className: 'm-enter',
      addClass: 'show',
      origin: 'top right'
    });
  } else {
    requestAnimationFrame(() => {
      toast.classList.add('show');
    });
  }

  if (duration) dismissTimer = setTimeout(dismissToast, duration);

  toast.addEventListener('mouseenter', () => {
    if (dismissTimer) {
      clearTimeout(dismissTimer);
      dismissTimer = null;
    }
  });
  toast.addEventListener('mouseleave', () => {
    if (isDismissed || !duration) return;
    if (dismissTimer) clearTimeout(dismissTimer);
    dismissTimer = setTimeout(dismissToast, action ? 3000 : 1200);
  });
  return {
    dismiss: dismissToast,
    isShown: () => toast.isConnected && !isDismissed,
    nudge: () => {
      if (window.isMotionReduced?.()) return;
      toast.animate([{ transform: 'none' }, { transform: 'translateY(-7px)' }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });
    }
  };
}

window.showToast = showToast;
window.showNotification = showToast;
window.toast = {
  success: (msg, dur) => showToast(msg, 'success', dur),
  error: (msg, dur) => showToast(msg, 'error', dur || 5000),
  warning: (msg, dur) => showToast(msg, 'warning', dur),
  info: (msg, dur) => showToast(msg, 'info', dur)
};

