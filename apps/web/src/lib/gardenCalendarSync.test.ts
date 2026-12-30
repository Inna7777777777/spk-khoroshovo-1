// @ts-expect-error Node test runner is used by the unit-test script, not the browser bundle.
import test from 'node:test';
// @ts-expect-error Node assertion module is used only in the unit-test runtime.
import assert from 'node:assert/strict';
import {
  createGardenDraftOutboxRecord, isSafeGardenDraftOutboxRecord,
  preserveGardenDraftConflict, syncGardenDraftOutbox,
} from './gardenCalendarSync.ts';

test('only garden calendar draft commands are eligible for automatic sync', () => {
  const allowed = createGardenDraftOutboxRecord({
    userId: 'u1', commandId: 'cmd-0001', idempotencyKey: 'idem-key-0001',
    operation: 'update', entityId: 'draft-1', baseVersion: 2,
    payload: { title: 'Local', date: '2027-05-01' }, now: 10,
  });
  assert.equal(isSafeGardenDraftOutboxRecord(allowed), true);
  assert.equal(isSafeGardenDraftOutboxRecord({ ...allowed, collection: 'payments' }), false);
  assert.equal(isSafeGardenDraftOutboxRecord({ ...allowed, collection: 'voting' }), false);
  assert.equal(isSafeGardenDraftOutboxRecord({ ...allowed, collection: 'ownership' }), false);
});

test('conflict resolver preserves both local and server versions', () => {
  const local = { title: 'Локальная версия' };
  const server = { title: 'Серверная версия', version: 3 };
  assert.deepEqual(preserveGardenDraftConflict(local, server, 42), { local, server, detectedAt: 42 });
});

test('sync stores a 409 conflict without overwriting either version', async () => {
  const record = createGardenDraftOutboxRecord({
    userId: 'u1', commandId: 'cmd-0002', idempotencyKey: 'idem-key-0002',
    operation: 'update', entityId: 'draft-1', baseVersion: 1,
    payload: { title: 'Локальная', date: '2027-05-01' }, now: 10,
  });
  const records = [record];
  const repository = {
    list: async (userId: string) => records.filter(item => item.userId === userId),
    put: async (next: any) => { const i = records.findIndex(item => item.commandId === next.commandId); if (i >= 0) records[i] = next; else records.push(next); },
  };
  const result = await syncGardenDraftOutbox(repository, 'u1', async () => new Response(
    JSON.stringify({ error: 'VERSION_CONFLICT', current: { title: 'Серверная', version: 2 } }),
    { status: 409, headers: { 'Content-Type': 'application/json' } },
  ), 20);
  assert.equal(result.conflicts, 1);
  assert.equal(records[0].status, 'conflict');
  assert.deepEqual(records[0].payload, {
    local: { title: 'Локальная', date: '2027-05-01' },
    server: { title: 'Серверная', version: 2 }, detectedAt: 20,
  });
});

test('successful sync confirms the queued command; transient failures use bounded backoff', async () => {
  const record = createGardenDraftOutboxRecord({
    userId: 'u1', commandId: 'cmd-0003', idempotencyKey: 'idem-key-0003',
    operation: 'create', payload: { title: 'Новая запись', date: '2027-05-02' }, baseVersion: null, now: 10,
  });
  const records: any[] = [record];
  const repository = {
    list: async (userId: string) => records.filter(item => item.userId === userId),
    put: async (next: any) => { const i = records.findIndex(item => item.commandId === next.commandId); if (i >= 0) records[i] = next; else records.push(next); },
  };
  const success = await syncGardenDraftOutbox(repository, 'u1', async () => new Response(
    JSON.stringify({ id: 'server-id', version: 1 }), { status: 201, headers: { 'Content-Type': 'application/json' } },
  ), 20);
  assert.equal(success.confirmed, 1);
  assert.equal(records[0].status, 'confirmed');

  const retryRecord = { ...record, commandId: 'cmd-0004', idempotencyKey: 'idem-key-0004' };
  records.push(retryRecord);
  const retry = await syncGardenDraftOutbox(repository, 'u1', async () => { throw new TypeError('offline'); }, 30);
  assert.equal(retry.retryable, 1);
  const stored = records.find(item => item.commandId === 'cmd-0004');
  assert.equal(stored.status, 'failed-retryable');
  assert.equal(stored.attemptCount, 1);
  assert.equal(stored.nextAttemptAt, 1030);
});
