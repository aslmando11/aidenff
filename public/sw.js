// AidenFF service worker: keeps the app shell and the last player data
// available offline. Network first for everything, cache as the fallback.
const VERSION = 'aidenff-shell-v1';
const SHELL = ['/', '/index.html', '/styles.css', '/icon.svg', '/manifest.webmanifest', '/config.js',
  '/js/app.js', '/js/lib/store.js', '/js/lib/ui.js', '/js/lib/messages.js', '/js/lib/data.js',
  '/js/lib/auth.js', '/js/lib/sync.js', '/js/pages/home.js'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((k) => k.startsWith('aidenff-shell-') && k !== VERSION)
    .map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const isData = url.pathname.startsWith('/data/');
  const cacheName = isData ? 'aidenff-data' : VERSION;
  const cacheKey = isData ? url.pathname : req;
  event.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok) {
        const copy = res.clone();
        caches.open(cacheName).then((c) => c.put(cacheKey, copy)).catch(() => {});
      }
      return res;
    } catch (err) {
      const cache = await caches.open(cacheName);
      const hit = await cache.match(cacheKey) || (req.mode === 'navigate' ? await cache.match('/index.html') : null);
      if (!hit) throw err;
      if (!isData) return hit;
      // Mark data responses served from cache so the page can say so.
      const body = await hit.blob();
      const headers = new Headers(hit.headers);
      headers.set('x-aidenff-fallback', '1');
      return new Response(body, { status: 200, headers });
    }
  })());
});
