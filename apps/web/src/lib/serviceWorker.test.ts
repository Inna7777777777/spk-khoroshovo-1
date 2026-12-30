// @ts-expect-error Node test runner is used by the unit-test script, not the browser bundle.
import test from 'node:test';
// @ts-expect-error Node assertion module is used only in the Node test runtime.
import assert from 'node:assert/strict';
// @ts-expect-error VM is used only to exercise the service-worker source in isolation.
import vm from 'node:vm';
// @ts-expect-error File reads are test-only and excluded from the browser bundle.
import { readFile } from 'node:fs/promises';

async function loadWorker(fetchImpl: typeof fetch, cacheMatch?: (request: Request | string) => Response | undefined) {
  const source = await readFile(new URL('../../public/sw.js', import.meta.url), 'utf8');
  const listeners = new Map<string, (event: any) => void>();
  const cache = { match: async (request: Request | string) => cacheMatch?.(request), put: async () => undefined, keys: async () => [] };
  const cachesApi = { keys: async () => ['spk-khoroshovo-shell-test'], open: async () => cache, delete: async () => true };
  const scope = {
    self: {
      location: { origin: 'https://spk.example' },
      registration: { scope: 'https://spk.example/' },
      addEventListener: (name: string, callback: (event: any) => void) => listeners.set(name, callback),
      clients: { claim: async () => undefined },
      skipWaiting: async () => undefined,
    },
    caches: cachesApi, fetch: fetchImpl, URL, Request, Response, TextEncoder, crypto: globalThis.crypto,
  };
  vm.runInNewContext(source, scope);
  return listeners;
}

test('service worker does not intercept API or authenticated requests', async () => {
  const listeners = await loadWorker(async () => new Response('network'));
  const fetchHandler = listeners.get('fetch')!;
  for (const request of [
    new Request('https://spk.example/api/public/landing'),
    new Request('https://spk.example/api/auth/me', { credentials: 'include' }),
    new Request('https://spk.example/auth/me', { credentials: 'include' }),
    new Request('https://spk.example/private/report.pdf', { headers: { Authorization: 'Bearer secret' } }),
  ]) {
    let intercepted = false;
    fetchHandler({ request, respondWith: () => { intercepted = true; } });
    assert.equal(intercepted, false);
  }
});

test('static resources use the manifest allowlist and are network-first', async () => {
  const listeners = await loadWorker(async () => new Response('asset'));
  const fetchHandler = listeners.get('fetch');
  assert.ok(fetchHandler);
  let responsePromise: Promise<Response> | undefined;
  const assetRequest = new Request('https://spk.example/assets/app.js');
  Object.defineProperty(assetRequest, 'destination', { value: 'script' });
  fetchHandler({ request: assetRequest, respondWith: (value: Promise<Response>) => { responsePromise = value; } });
  if (!responsePromise) throw new Error('SERVICE_WORKER_DID_NOT_INTERCEPT_ASSET');
  assert.equal(await (await responsePromise).text(), 'asset');
});

test('navigation after reload can use the cached safe app shell while offline', async () => {
  const shell = new Response('<div id="root"></div>', { headers: { 'Content-Type': 'text/html' } });
  const listeners = await loadWorker(async () => { throw new TypeError('offline'); }, request =>
    String(request) === 'https://spk.example/index.html' ? shell : undefined);
  const fetchHandler = listeners.get('fetch');
  assert.ok(fetchHandler);
  let responsePromise: Promise<Response> | undefined;
  const navigationRequest = new Request('https://spk.example/calendar');
  Object.defineProperty(navigationRequest, 'mode', { value: 'navigate' });
  fetchHandler({ request: navigationRequest, respondWith: (value: Promise<Response>) => { responsePromise = value; } });
  if (!responsePromise) throw new Error('SERVICE_WORKER_DID_NOT_INTERCEPT_NAVIGATION');
  assert.equal(await (await responsePromise).text(), '<div id="root"></div>');
});

test('worker stages a manifest-versioned cache and retires only its own previous versions', async () => {
  const source = await readFile(new URL('../../public/sw.js', import.meta.url), 'utf8');
  assert.ok(source.includes("crypto.subtle.digest('SHA-256'"));
  assert.ok(source.includes('cache.addAll(assets'));
  assert.ok(source.includes('key.startsWith(CACHE_PREFIX) && key !== version'));
  assert.ok(source.includes("CACHE_PREFIX + 'pending'"));
});

test('worker never opens or deletes IndexedDB stores during version activation', async () => {
  const source = await readFile(new URL('../../public/sw.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /indexedDB|IDBDatabase|\.delete\(['"](?:overlays|readCache|outbox|syncMeta)/i);
  assert.ok(source.includes('CACHE_PREFIX'));
  assert.ok(source.includes('skipWaiting'));
});
