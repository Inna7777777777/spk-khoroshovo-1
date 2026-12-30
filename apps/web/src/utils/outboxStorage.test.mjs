import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearOutboxForUser,
  deleteOutboxRecord,
  getOutboxRecord,
  listOutboxRecords,
  putOutboxRecord,
  validateOutboxRecord,
} from '../lib/offlineStorage.ts';

class MemoryOutboxDb {
  records = new Map();
  transaction() {
    const db = this;
    const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
    const store = {
      put(record) {
        db.records.set(JSON.stringify([record.userId, record.commandId]), structuredClone(record));
        queueMicrotask(() => tx.oncomplete?.());
      },
      get(key) {
        const request = { result: undefined, onsuccess: null, onerror: null, error: null };
        queueMicrotask(() => { request.result = db.records.get(JSON.stringify(key)); request.onsuccess?.(); });
        return request;
      },
      getAll() {
        const request = { result: [], onsuccess: null, onerror: null, error: null };
        queueMicrotask(() => { request.result = [...db.records.values()].map(value => structuredClone(value)); request.onsuccess?.(); });
        return request;
      },
      delete(key) {
        db.records.delete(JSON.stringify(key));
        queueMicrotask(() => tx.oncomplete?.());
      },
    };
    tx.objectStore = () => store;
    return tx;
  }
}

const command = (commandId, overrides = {}) => ({
  userId: 'user-a',
  commandId,
  idempotencyKey: 'idem-key-00000001',
  collection: 'calendar-drafts',
  operation: 'update',
  entityId: 'event-1',
  payload: { title: 'Draft note' },
  baseVersion: 'v1',
  createdAt: 100,
  updatedAt: 100,
  attemptCount: 0,
  nextAttemptAt: null,
  status: 'pending',
  ...overrides,
});

test('outbox records require an actor, idempotency key and base version', () => {
  assert.throws(() => validateOutboxRecord(command('cmd-1', { userId: '' })), /OFFLINE_STORAGE_USER_ID_REQUIRED/);
  assert.throws(() => validateOutboxRecord(command('cmd-1', { idempotencyKey: 'short' })), /OFFLINE_OUTBOX_IDEMPOTENCY_KEY_INVALID/);
  assert.throws(() => validateOutboxRecord(command('cmd-1', { baseVersion: null })), /OFFLINE_OUTBOX_BASE_VERSION_REQUIRED/);
  assert.throws(() => validateOutboxRecord(command('cmd-1', { attemptCount: -1 })), /OFFLINE_OUTBOX_INVALID_METADATA/);
});

test('outbox write and read preserve a user-scoped command', async () => {
  const db = new MemoryOutboxDb();
  const record = command('cmd-1');
  await putOutboxRecord(db, record);
  assert.deepEqual(await getOutboxRecord(db, 'user-a', 'cmd-1'), record);
  assert.equal(await getOutboxRecord(db, 'user-b', 'cmd-1'), undefined);
});

test('outbox listing is user-isolated and deterministic', async () => {
  const db = new MemoryOutboxDb();
  await putOutboxRecord(db, command('cmd-b', { createdAt: 200 }));
  await putOutboxRecord(db, command('cmd-a', { createdAt: 100 }));
  await putOutboxRecord(db, command('cmd-other-user', { userId: 'user-b', createdAt: 50 }));
  assert.deepEqual((await listOutboxRecords(db, 'user-a')).map(item => item.commandId), ['cmd-a', 'cmd-b']);
  assert.deepEqual((await listOutboxRecords(db, 'user-b')).map(item => item.commandId), ['cmd-other-user']);
});

test('outbox cleanup and deletion never cross user boundaries', async () => {
  const db = new MemoryOutboxDb();
  await putOutboxRecord(db, command('cmd-a'));
  await putOutboxRecord(db, command('cmd-b', { userId: 'user-b' }));
  await clearOutboxForUser(db, 'user-a');
  assert.equal(await getOutboxRecord(db, 'user-a', 'cmd-a'), undefined);
  assert.ok(await getOutboxRecord(db, 'user-b', 'cmd-b'));
  await deleteOutboxRecord(db, 'user-b', 'cmd-b');
  assert.equal(await getOutboxRecord(db, 'user-b', 'cmd-b'), undefined);
});
