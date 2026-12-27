// Sporos Viewport & Germinator Offline Service Worker (v0.7.0)
const CACHE_NAME = 'sporos-viewport-v0.7.0';
const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './germinator.html',
  './germinator.css',
  './germinator.js',
  './packager.js',
  './ai-engine.js',
  './themes.js',
  './zip-reader.js',
  './pqc-slh-dsa.js',
  './passkey.js',
  './cosmos.js',
  './cards.js',
  './overworld.js',
  './physics.js',
  './relations.js',
  './markdown.js',
  './trusted-keys.json',
  './version.json',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './favicon.ico',
  './genesis.sporos',
  './everyday-geometry.sporos',
  './geometry-foundations.sporos',
];

const isLocalOrigin = (hostname) =>
  hostname === 'localhost' || hostname === '127.0.0.1' || hostname === 'sporos.local' || hostname.endsWith('.local');

self.addEventListener('install', (event) => {
  if (!isLocalOrigin(self.location.hostname)) {
    event.waitUntil(
      caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).catch(() => {})
    );
  }
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => isLocalOrigin(self.location.hostname) || k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never intercept local hosts or GitHub release update checks
  if (
    isLocalOrigin(url.hostname) ||
    url.hostname === 'api.github.com' ||
    url.pathname.endsWith('/version.json')
  ) {
    return;
  }

  // Network-first (no HTTP cache) with offline fallback for HTML, JS, CSS, and manifests
  const isCodeAsset =
    req.mode === 'navigate' ||
    /\.(html|js|mjs|css|webmanifest)$/i.test(url.pathname);

  if (isCodeAsset) {
    event.respondWith(
      fetch(new Request(req, { cache: 'no-store' }))
        .then((resp) => {
          if (resp && resp.ok && url.origin === self.location.origin) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return resp;
        })
        .catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined)))
    );
    return;
  }

  // Stale-while-revalidate for icons & bundled .sporos files
  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetch(req)
        .then((resp) => {
          if (resp && resp.ok && url.origin === self.location.origin) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return resp;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
