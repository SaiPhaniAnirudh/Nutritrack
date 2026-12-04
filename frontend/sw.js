/**
 * NutriTrack — Service Worker (sw.js)
 * Enables offline support, caching, and PWA install.
 *
 * Strategy:
 *   - HTML navigations (/, /profile, /track, etc.) → Network First
 *     (the backend serves index.html for every clean URL via History API
 *     routing — Cache First here would permanently serve whatever HTML
 *     happened to be cached for that exact path first, which broke /profile
 *     and other routes for anyone who'd cached them before the clean-URL
 *     routing was added.)
 *   - Static assets (CSS/JS/icons)     → Cache First, then Network
 *   - API calls                        → Network First (fall back to cache)
 *   - Images                           → Stale While Revalidate
 */

const CACHE_NAME = 'nutritrack-v54';
const APP_SHELL = [
  '/',
  '/index.html',
  '/Style.css?v=42',
  '/DashboardRestyle.css?v=18',
  '/Theme.css?v=10',
  '/App.js?v=89',
  '/IndexedDB.js?v=2',
  '/Foods.js?v=36',
  '/sample_meals.js',
  '/sample_meals.js?v=2',
  '/i18n.js?v=36',
  '/ThemeToggle.js?v=9',
  '/llms.txt',
  '/manifest.json',
  '/logo-nav.webp',
  '/logo-nav.png',
  '/logo-auth.svg',
  '/logo-loader.svg',
  '/icons/icon-192.png',
  '/icons/icon-48.png',
  '/icons/icon.png',
];

// ─── Install: pre-cache app shell ───────────────────────
self.addEventListener('install', (event) => {
  console.log('[SW] Installing service worker...');
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        APP_SHELL.map((url) =>
          cache.add(url).catch((err) => {
            // Don't let one missing/renamed file (a 404, typo, etc.) reject
            // the whole install — that's exactly what happened with the old
            // '/logo-auth.png' entry. Log it and keep going.
            console.warn('[SW] Failed to precache (skipping):', url, err);
          })
        )
      )
    )
  );
  self.skipWaiting();
});

// ─── Activate: clean old caches ─────────────────────────
self.addEventListener('activate', (event) => {
  console.log('[SW] Activating service worker...');
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => {
            console.log('[SW] Removing old cache:', key);
            return caches.delete(key);
          })
      )
    )
  );
  self.clients.claim();
});

const PUBLIC_CACHEABLE_API_PREFIXES = [
  '/api/foods/',
  '/api/benchmark/',
  '/api/challenges',
];

function _isPublicCacheableApi(pathname) {
  return PUBLIC_CACHEABLE_API_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

// ─── Fetch: smart caching strategy ──────────────────────
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Skip non-GET requests (POST to API etc.)
  if (req.method !== 'GET') return;

  // Skip chrome-extension, devtools, etc.
  if (!url.protocol.startsWith('http')) return;

  // API calls → Network First (cache public catalog routes only; return 503 when offline)
  if (url.pathname.startsWith('/api/')) {
    const cacheable = _isPublicCacheableApi(url.pathname);
    event.respondWith(
      fetch(req)
        .then((response) => {
          if (cacheable && response.ok && response.status !== 206) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return response;
        })
        .catch(() =>
          caches.match(req).then((cached) => {
            if (cached && cacheable) return cached;
            return new Response(
              JSON.stringify({
                error: 'offline',
                offline: true,
                message: 'You are currently offline. Local data is stored in IndexedDB.',
              }),
              { headers: { 'Content-Type': 'application/json' }, status: 503 }
            );
          })
        )
    );
    return;
  }

  // HTML navigations (any clean URL — /, /profile, /track, ...) → Network First.
  // These are all served by the same index.html via the backend's SPA catch-all
  // route, so a Cache-First strategy here would happily serve whatever HTML
  // got cached the first time a given path was visited, forever, even after a
  // real deploy fixed something. Always prefer the network; only fall back to
  // cache when fully offline.
  const isNavigation =
    req.mode === 'navigate' ||
    (req.headers.get('accept') || '').includes('text/html');
  if (isNavigation) {
    event.respondWith(
      fetch(req)
        .then((response) => {
          if (response.ok && response.status !== 206) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return response;
        })
        .catch(() =>
          caches.match(req).then((cached) => cached || caches.match('/index.html'))
        )
    );
    return;
  }

  // Static assets (JS/CSS/images) → Cache First, then Network.
  // Safe to cache aggressively since these are cache-busted via ?v= query
  // params (see index.html) whenever their content changes.
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) {
        // Stale-while-revalidate: return cached immediately, refresh in the
        // background for next time. Clone BEFORE handing the response to
        // cache.put() — cache.put() reads the body stream, and cloning
        // after that has already started is what the previous version of
        // this file did, which risked a "body already used" error.
        fetch(req)
          .then((response) => {
            if (response.ok && response.status !== 206) {
              const clone = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
            }
          })
          .catch(() => { });
        return cached;
      }
      // Not in cache → fetch from network
      return fetch(req).then((response) => {
        if (response.ok && response.status !== 206) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return response;
      });
    })
  );
});

// ─── Background Sync: trigger IndexedDB queue replay ─────
self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-food-logs') {
    event.waitUntil(
      self.clients.matchAll({ type: 'window' }).then((clients) => {
        clients.forEach((client) => client.postMessage({ type: 'SYNC_OFFLINE_LOGS' }));
      })
    );
  }
});

// ─── Client messages (logout cache purge, etc.) ─────────
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CLEAR_API_CACHE') {
    event.waitUntil(
      caches.open(CACHE_NAME).then((cache) =>
        cache.keys().then((requests) =>
          Promise.all(
            requests
              .filter((r) => new URL(r.url).pathname.startsWith('/api/'))
              .map((r) => cache.delete(r))
          )
        )
      )
    );
  }
});

// ─── Push notifications (future) ────────────────────────
self.addEventListener('push', (event) => {
  if (!event.data) return;
  const data = event.data.json();
  event.waitUntil(
    self.registration.showNotification(data.title || 'NutriTrack', {
      body: data.body || 'Time to log your meal!',
      icon: '/icons/icon.png',
      badge: '/icons/icon.png',
      tag: 'nutritrack-notification',
    })
  );
});