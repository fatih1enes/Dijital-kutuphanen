/* ═══════════ sw.js — Dijital Kütüphane PWA Service Worker ═══════════ */
const CACHE_NAME = 'dijital-kutuphane-__SURUM__';
const PERSISTENT_CACHES = new Set([
  CACHE_NAME,
  'dijital-kutuphane-vault-v1'
]);
const STATIC_ASSETS = [
  '/',
  '/static/favicon.svg',
  '/static/manifest.json',
  '/static/css/style.css',
  '/static/css/tokens.css',
  '/static/css/design.css',
  '/static/css/library.css',
  '/static/css/reader.css',
  '/static/css/panels.css',
  '/static/css/motion.css',
  '/static/vendor/fonts/fonts.css',
  '/static/vendor/fonts/geist-normal-300-latin-553cbc16.woff2',
  '/static/vendor/fonts/geist-normal-300-latin-ext-1ea7c16f.woff2',
  '/static/vendor/fonts/instrument-serif-italic-400-latin-0d985700.woff2',
  '/static/vendor/fonts/instrument-serif-italic-400-latin-ext-ad94e084.woff2',
  '/static/vendor/fonts/newsreader-italic-400-latin-38d7d7c6.woff2',
  '/static/vendor/fonts/newsreader-italic-400-latin-ext-e73882aa.woff2',
  '/static/vendor/fonts/newsreader-normal-400-latin-0aa0ffe3.woff2',
  '/static/vendor/fonts/newsreader-normal-400-latin-ext-2ea959f8.woff2',
  '/static/vendor/pdfjs/pdf.min.mjs',
  '/static/vendor/pdfjs/pdf.worker.min.mjs',
  '/static/vendor/marked/marked.min.js',
  '/static/vendor/dompurify/purify.min.js',
  '/static/js/state.js',
  '/static/js/motion.js',
  '/static/js/formulas.js',
  '/static/js/api.js',
  '/static/js/offline_vault.js',
  '/static/js/ui_library.js',
  '/static/js/ui_core.js',
  '/static/js/ui_detail.js',
  '/static/js/ui_logs.js',
  '/static/js/ui_chat_settings.js',
  '/static/js/ui_settings.js',
  '/static/js/ui_srs.js',
  '/static/js/ui_telegram.js',
  '/static/js/workspace_state.js',
  '/static/js/workspace_selection.js',
  '/static/js/workspace_renderer.js',
  '/static/js/workspace_search.js',
  '/static/js/workspace_tts.js',
  '/static/js/workspace_chat.js',
  '/static/js/reader_panels.js',
  '/static/js/ui_workspace.js',
  '/static/js/back_button.js',
  '/static/js/websocket.js',
  '/static/js/app.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE_NAME);
      try {
        await cache.addAll(STATIC_ASSETS);
      } catch (err) {
        console.warn('PWA Asset pre-cache error (tolerated):', err);
      }
      await self.skipWaiting();
    } catch (err) {
      console.warn('PWA install error:', err);
    }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => !PERSISTENT_CACHES.has(key)).map((key) => caches.delete(key))
      );
      await self.clients.claim();
    } catch (err) {
      console.warn('PWA activate error:', err);
    }
  })());
});

async function handleNavigationFetch(request) {
  try {
    return await fetch(request);
  } catch {
    return (await caches.match('/')) || Response.error();
  }
}

async function handleStaticAssetFetch(request) {
  try {
    const exactCached = await caches.match(request);
    if (exactCached) return exactCached;

    const response = await fetch(request);
    if (response?.status === 200 && response.type === 'basic') {
      const clone = response.clone();
      try {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, clone);
      } catch (err) {
        console.warn('PWA cache put error:', err);
      }
    }
    return response;
  } catch (err) {
    console.warn('PWA static asset fetch failed:', err);
    const ignoreQueryMatch = await caches.match(request, { ignoreSearch: true });
    if (ignoreQueryMatch) return ignoreQueryMatch;
    return Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) {
    return;
  }

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/ws') ||
    url.pathname.startsWith('/handoff/') ||
    url.pathname.startsWith('/thumbnails/') ||
    url.pathname.startsWith('/opds') ||
    url.pathname === '/login' ||
    url.pathname === '/health' ||
    url.pathname === '/sw.js'
  ) {
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith(handleNavigationFetch(req));
    return;
  }

  event.respondWith(handleStaticAssetFetch(req));
});
