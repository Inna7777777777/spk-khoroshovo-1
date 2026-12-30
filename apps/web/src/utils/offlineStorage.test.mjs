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
