import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFLINE_DB_NAME,
  OFFLINE_DB_VERSION,
  OVERLAY_STORE,
  OFFLINE_STORES,
  outboxKey,
  readCacheKey,
  syncMetaKey,
  upgradeOfflineDatabase,
} from '../lib/offlineStorage.ts';

class FakeObjectStoreNames {
  constructor(names = []) { this.names = new Set(names); }
  contains(name) { return this.names.has(name); }
}
class FakeDatabase {
  constructor(names = []) {
    this.objectStoreNames = new FakeObjectStoreNames(names);
    this.created = new Map();
  }
  createObjectStore(name, options) {
    if (this.objectStoreNames.contains(name)) throw new Error('ConstraintError');
    this.objectStoreNames.names.add(name);
    this.created.set(name, options);
    return {};
  }
}

test('schema advances additively and retains an existing overlays store', () => {
  const db = new FakeDatabase([OVERLAY_STORE]);
  upgradeOfflineDatabase(db, 1);
  assert.equal(OFFLINE_DB_NAME, 'spk-khoroshovo-data-v1');
  assert.equal(OFFLINE_DB_VERSION, 2);
  assert.equal(db.created.has(OVERLAY_STORE), false);
  assert.deepEqual(db.created.get(OFFLINE_STORES.readCache), {
    keyPath: ['userId', 'mode', 'collection', 'cacheKey'],
  });
  assert.deepEqual(db.created.get(OFFLINE_STORES.outbox), {
    keyPath: ['userId', 'commandId'],
  });
  assert.deepEqual(db.created.get(OFFLINE_STORES.syncMeta), {
    keyPath: ['userId', 'key'],
  });
});

test('fresh databases create legacy overlays and all version 2 stores', () => {
  const db = new FakeDatabase();
  upgradeOfflineDatabase(db, 0);
  assert.deepEqual([...db.created.keys()], [
    OVERLAY_STORE,
    OFFLINE_STORES.readCache,
    OFFLINE_STORES.outbox,
    OFFLINE_STORES.syncMeta,
  ]);
});

test('re-running an upgrade does not recreate existing stores', () => {
  const db = new FakeDatabase([
    OVERLAY_STORE,
    OFFLINE_STORES.readCache,
    OFFLINE_STORES.outbox,
    OFFLINE_STORES.syncMeta,
  ]);
  upgradeOfflineDatabase(db, 1);
  assert.equal(db.created.size, 0);
});

test('compound keys are scoped by user id and differ across users', () => {
  assert.deepEqual(readCacheKey('user-a', 'api', 'calendar', '2026'), ['user-a', 'api', 'calendar', '2026']);
  assert.notDeepEqual(readCacheKey('user-a', 'api', 'calendar', '2026'), readCacheKey('user-b', 'api', 'calendar', '2026'));
  assert.notDeepEqual(outboxKey('user-a', 'cmd-1'), outboxKey('user-b', 'cmd-1'));
  assert.notDeepEqual(syncMetaKey('user-a', 'lease'), syncMetaKey('user-b', 'lease'));
});

test('user-scoped keys reject missing or blank user ids', () => {
  assert.throws(() => readCacheKey('', 'api', 'calendar', '2026'), /OFFLINE_STORAGE_USER_ID_REQUIRED/);
  assert.throws(() => outboxKey('   ', 'cmd-1'), /OFFLINE_STORAGE_USER_ID_REQUIRED/);
  assert.throws(() => syncMetaKey('user-a', ''), /OFFLINE_STORAGE_META_KEY_REQUIRED/);
});


import { clearReadCacheForUser, getReadCacheRecord, isReadCacheFresh, isNetworkUnavailable, resolveReadCacheFallback, putReadCacheRecord } from '../lib/offlineStorage.ts';

class MemoryReadCacheDb {
  records = new Map();
  transaction() {
    const db = this;
    const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
    const store = {
      put(record) { db.records.set(JSON.stringify([record.userId, record.mode, record.collection, record.cacheKey]), structuredClone(record)); queueMicrotask(() => tx.oncomplete?.()); },
      get(key) {
        const request = { result: undefined, onsuccess: null, onerror: null, error: null };
        queueMicrotask(() => { request.result = db.records.get(JSON.stringify(key)); request.onsuccess?.(); });
        return request;
      },
      getAll() {
        const request = { result: [], onsuccess: null, onerror: null };
        queueMicrotask(() => { request.result = [...db.records.values()].map(value => structuredClone(value)); request.onsuccess?.(); queueMicrotask(() => tx.oncomplete?.()); });
        return request;
      },
      delete(key) { db.records.delete(JSON.stringify(key)); },
    };
    tx.objectStore = () => store;
    return tx;
  }
}
const cacheRecord = (userId, overrides = {}) => ({
  userId, mode: 'api', collection: 'public/landing', cacheKey: 'public/landing',
  payload: { content: { announcements: [] } }, serverVersion: 'etag-1',
  fetchedAt: 1000, expiresAt: 2000, visibility: 'public', schemaVersion: 1, ...overrides,
});

test('read cache writes and reads public API snapshots with freshness metadata', async () => {
  const db = new MemoryReadCacheDb(), record = cacheRecord('user-a');
  await putReadCacheRecord(db, record);
  const saved = await getReadCacheRecord(db, 'user-a', 'api', 'public/landing', 'public/landing');
  assert.deepEqual(saved, record);
  assert.equal(saved.serverVersion, 'etag-1');
  assert.equal(saved.fetchedAt, 1000);
  assert.equal(saved.expiresAt, 2000);
});
test('TTL marks expired records stale but keeps them available for offline fallback', () => {
  const record = cacheRecord('user-a');
  assert.equal(isReadCacheFresh(record, 1999), true);
  assert.equal(isReadCacheFresh(record, 2000), false);
});
test('read cache is isolated by user id', async () => {
  const db = new MemoryReadCacheDb();
  await putReadCacheRecord(db, cacheRecord('user-a', { payload: 'A' }));
  await putReadCacheRecord(db, cacheRecord('user-b', { payload: 'B' }));
  assert.equal((await getReadCacheRecord(db, 'user-a', 'api', 'public/landing', 'public/landing')).payload, 'A');
  assert.equal((await getReadCacheRecord(db, 'user-b', 'api', 'public/landing', 'public/landing')).payload, 'B');
});
test('logout cleanup removes only the selected user cache', async () => {
  const db = new MemoryReadCacheDb();
  await putReadCacheRecord(db, cacheRecord('user-a'));
  await putReadCacheRecord(db, cacheRecord('user-b'));
  await clearReadCacheForUser(db, 'user-a');
  assert.equal(await getReadCacheRecord(db, 'user-a', 'api', 'public/landing', 'public/landing'), undefined);
  assert.ok(await getReadCacheRecord(db, 'user-b', 'api', 'public/landing', 'public/landing'));
});
test('private-session and static-mode records are rejected', async () => {
  const db = new MemoryReadCacheDb();
  await assert.rejects(putReadCacheRecord(db, cacheRecord('user-a', { visibility: 'private-session' })), /OFFLINE_READ_CACHE_PUBLIC_API_ONLY/);
  await assert.rejects(putReadCacheRecord(db, cacheRecord('user-a', { mode: 'static' })), /OFFLINE_READ_CACHE_PUBLIC_API_ONLY/);
});

test('NETWORK_UNAVAILABLE is the only transport failure eligible for cache fallback', () => {
  assert.equal(isNetworkUnavailable(new Error('NETWORK_UNAVAILABLE')), true);
  assert.equal(isNetworkUnavailable(new TypeError('Failed to fetch')), true);
  assert.equal(isNetworkUnavailable(new Error('HTTP_503')), false);
  assert.equal(isNetworkUnavailable(new Error('ACCESS_DENIED')), false);
});

test('NETWORK_UNAVAILABLE returns a cached snapshot with explicit stale/offline flags', () => {
  const record = cacheRecord('user-a');
  const fallback = resolveReadCacheFallback(record, new Error('NETWORK_UNAVAILABLE'), 2500);
  assert.deepEqual({ data: fallback.data, stale: fallback.stale, offline: fallback.offline }, {
    data: record.payload, stale: true, offline: true,
  });
});
test('cache fallback does not mask HTTP or authorization failures', () => {
  assert.throws(() => resolveReadCacheFallback(cacheRecord('user-a'), new Error('HTTP_503')), /HTTP_503/);
  assert.throws(() => resolveReadCacheFallback(cacheRecord('user-a'), new Error('ACCESS_DENIED')), /ACCESS_DENIED/);
  assert.throws(() => resolveReadCacheFallback(undefined, new Error('NETWORK_UNAVAILABLE')), /NETWORK_UNAVAILABLE/);
});
