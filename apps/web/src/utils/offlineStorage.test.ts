import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createReadCacheRecord,
  ensureOfflineStores,
  OFFLINE_STORES,
  userStorageScope,
} from '../lib/offlineStorage.ts';

function createFakeDatabase(initialStores: string[] = []) {
  const names = new Set(initialStores);
  const created: Array<{ name: string; options?: IDBObjectStoreParameters; indexes: string[] }> = [];
  const db = {
    objectStoreNames: { contains: (name: string) => names.has(name) } as unknown as DOMStringList,
    createObjectStore: (name: string, options?: IDBObjectStoreParameters) => {
      names.add(name);
      const entry = { name, options, indexes: [] as string[] };
      created.push(entry);
      return {
        createIndex: (indexName: string) => { entry.indexes.push(indexName); },
      } as unknown as IDBObjectStore;
    },
  } as unknown as IDBDatabase;
  return { db, names, created };
}

test('database upgrade is additive and preserves the existing overlays store', () => {
  const fake = createFakeDatabase([OFFLINE_STORES.overlays]);
  ensureOfflineStores(fake.db);

  assert.equal(fake.names.has(OFFLINE_STORES.overlays), true);
  assert.equal(fake.created.some(store => store.name === OFFLINE_STORES.overlays), false);
  assert.deepEqual(
    fake.created.map(store => store.name).sort(),
    [OFFLINE_STORES.readCache, OFFLINE_STORES.outbox, OFFLINE_STORES.syncMeta].sort(),
  );

  const createdCount = fake.created.length;
  ensureOfflineStores(fake.db);
  assert.equal(fake.created.length, createdCount, 're-opening an upgraded database must not recreate stores');
});

test('private API cache records are partitioned by exact user_id', () => {
  const first = createReadCacheRecord({
    mode: 'api',
    visibility: 'private-session',
    userId: 'member/100',
    collection: 'cabinet',
    cacheKey: 'summary',
    payload: { balance: 0 },
    fetchedAt: '2026-12-30T12:00:00.000Z',
    expiresAt: null,
  });
  const second = createReadCacheRecord({
    mode: 'api',
    visibility: 'private-session',
    userId: 'member/200',
    collection: 'cabinet',
    cacheKey: 'summary',
    payload: { balance: 0 },
    fetchedAt: '2026-12-30T12:00:00.000Z',
    expiresAt: null,
  });

  assert.notEqual(first.scope, second.scope);
  assert.equal(first.scope, 'user:member%2F100');
  assert.equal(first.userId, 'member/100');
  assert.equal(second.userId, 'member/200');
  assert.equal(first.schemaVersion, 1);
});

test('static and public API cache records remain in separate public namespaces', () => {
  const staticRecord = createReadCacheRecord({
    mode: 'static',
    visibility: 'public',
    collection: 'landing',
    cacheKey: 'main',
    payload: {},
    fetchedAt: '2026-12-30T12:00:00.000Z',
    expiresAt: null,
  });
  const apiRecord = createReadCacheRecord({
    mode: 'api',
    visibility: 'public',
    collection: 'landing',
    cacheKey: 'main',
    payload: {},
    fetchedAt: '2026-12-30T12:00:00.000Z',
    expiresAt: null,
  });

  assert.equal(staticRecord.scope, 'public');
  assert.equal(apiRecord.scope, 'public');
  assert.notEqual(staticRecord.mode, apiRecord.mode);
  assert.equal(userStorageScope(null), 'public');
});

test('private cache cannot be created without an API user_id', () => {
  assert.throws(() => createReadCacheRecord({
    mode: 'api',
    visibility: 'private-session',
    collection: 'cabinet',
    cacheKey: 'summary',
    payload: {},
    fetchedAt: '2026-12-30T12:00:00.000Z',
    expiresAt: null,
  }), /PRIVATE_CACHE_REQUIRES_API_USER_ID/);

  assert.throws(() => createReadCacheRecord({
    mode: 'static',
    visibility: 'private-session',
    userId: 'member/100',
    collection: 'cabinet',
    cacheKey: 'summary',
    payload: {},
    fetchedAt: '2026-12-30T12:00:00.000Z',
    expiresAt: null,
  }), /STATIC_CACHE_MUST_BE_PUBLIC/);
});

test('user scope rejects malformed identifiers instead of silently sharing a namespace', () => {
  assert.throws(() => userStorageScope(' member/100'), /INVALID_OFFLINE_USER_ID/);
});
