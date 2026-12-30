/* Safe app-shell worker. Persistent client-side stores are not part of cache lifecycle. */
const CACHE_PREFIX = 'spk-khoroshovo-shell-';
const MANIFEST_URL = new URL('build-manifest.json', self.registration.scope).href;
const API_PREFIX = '/api/';

function isSameOrigin(url) { return url.origin === self.location.origin; }
function isApiRequest(url) { return url.pathname === '/api' || url.pathname.startsWith(API_PREFIX); }
function isAuthRequest(request, url) {
  return /(?:^|\/)(?:auth|login|logout|session|mfa)(?:\/|$)/i.test(url.pathname) ||
    request.headers.has('authorization') || request.credentials === 'include' && isApiRequest(url);
}
function safeAssetPath(value) {
  if (typeof value !== 'string' || !value || value.startsWith('//')) return null;
  let url;
  try { url = new URL(value, self.registration.scope); } catch { return null; }
  if (!isSameOrigin(url) || isApiRequest(url) || url.username || url.password || url.search || url.hash) return null;
  if (!url.pathname.startsWith(new URL(self.registration.scope).pathname)) return null;
  return url.href;
}
async function readBuildAssets() {
  const response = await fetch(MANIFEST_URL, { cache: 'no-store', credentials: 'omit' });
  if (!response.ok) throw new Error('SPK_BUILD_MANIFEST_UNAVAILABLE');
  const manifest = await response.clone().json();
  const assets = new Set([new URL('index.html', self.registration.scope).href]);
  for (const entry of Object.values(manifest)) {
    if (!entry || typeof entry !== 'object') continue;
    for (const candidate of [entry.file, ...(Array.isArray(entry.css) ? entry.css : []), ...(Array.isArray(entry.assets) ? entry.assets : [])]) {
      const safe = safeAssetPath(candidate);
      if (safe) assets.add(safe);
    }
  }
  return { assets: [...assets], manifestResponse: response };
}
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const { assets, manifestResponse } = await readBuildAssets();
    const cache = await caches.open(CACHE_PREFIX + 'pending');
    await cache.put(MANIFEST_URL, manifestResponse);
    await cache.addAll(assets.map(url => new Request(url, { credentials: 'omit' })));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const pending = CACHE_PREFIX + 'pending';
    const pendingCache = await caches.open(pending);
    const manifestResponse = await pendingCache.match(MANIFEST_URL);
    if (!manifestResponse) throw new Error('SPK_BUILD_MANIFEST_UNAVAILABLE');
    const manifestText = await manifestResponse.text();
    const version = CACHE_PREFIX + await (async () => {
      const bytes = new TextEncoder().encode(manifestText);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('').slice(0, 16);
    })();
    if (keys.includes(pending)) {
      const staged = await caches.open(pending);
      const finalCache = await caches.open(version);
      for (const request of await staged.keys()) {
        const response = await staged.match(request);
        if (response) await finalCache.put(request, response);
      }
      await caches.delete(pending);
    }
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== version && key !== pending).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
async function currentBuildAssetUrls() {
  const keys = (await caches.keys()).filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_PREFIX + 'pending');
  for (const key of keys.reverse()) {
    const cache = await caches.open(key);
    const response = await cache.match(MANIFEST_URL);
    if (!response) continue;
    const manifest = await response.json();
    const assets = new Set();
    for (const entry of Object.values(manifest)) {
      if (!entry || typeof entry !== 'object') continue;
      for (const candidate of [entry.file, ...(Array.isArray(entry.css) ? entry.css : []), ...(Array.isArray(entry.assets) ? entry.assets : [])]) {
        const safe = safeAssetPath(candidate);
        if (safe) assets.add(safe);
      }
    }
    return assets;
  }
  return new Set();
}
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.cache === 'only-if-cached' && request.mode !== 'same-origin') return;
  const url = new URL(request.url);
  if (!isSameOrigin(url) || isApiRequest(url) || isAuthRequest(request, url)) return;
  const isNavigation = request.mode === 'navigate';
  if (!isNavigation && !request.destination.match(/^(script|style|image|font)$/)) return;
  event.respondWith((async () => {
    const allowedAssets = await currentBuildAssetUrls();
    if (!isNavigation && !allowedAssets.has(url.href)) return fetch(request);
    try {
      const response = await fetch(request);
      if (response.ok && allowedAssets.has(url.href) && !response.headers.has('set-cookie') && !response.headers.has('authorization')) {
        const keys = (await caches.keys()).filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_PREFIX + 'pending');
        const cache = keys.length ? await caches.open(keys[keys.length - 1]) : null;
        if (cache && !isNavigation) await cache.put(request, response.clone());
      }
      return response;
    } catch {
      const keys = (await caches.keys()).filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_PREFIX + 'pending');
      for (const key of keys.reverse()) {
        const cache = await caches.open(key);
        const cached = await cache.match(isNavigation ? new URL('index.html', self.registration.scope).href : request);
        if (cached) return cached;
      }
      return new Response('Офлайн: оболочка приложения пока недоступна. Открой портал онлайн один раз.', {
        status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
  })());
});
