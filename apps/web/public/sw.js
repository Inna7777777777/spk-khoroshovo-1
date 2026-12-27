/* SPK update worker: retire stale caches and never cache HTML or API data. */
const SPK_CACHE_PREFIX = 'spk-khoroshovo-';
const SPK_CACHE_VERSION = 'spk-khoroshovo-runtime-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith(SPK_CACHE_PREFIX) && key !== SPK_CACHE_VERSION)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' && request.method !== 'HEAD') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/');
  const isHtml = request.mode === 'navigate' || url.pathname === '/index.html';
  if (!isApi && !isHtml) return;
  event.respondWith(fetch(new Request(request, { cache: 'no-store' })));
});
