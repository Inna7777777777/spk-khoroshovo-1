// @ts-expect-error Node test runner is used by the unit-test script, not the browser bundle.
import test from 'node:test';
// @ts-expect-error Node assertion module is used only in the unit-test runtime.
import assert from 'node:assert/strict';
import { validateOutboxRecord, type OutboxRecord } from './offlineStorage.ts';

test('new garden draft may be queued without a server version; updates still require one', () => {
  const base: OutboxRecord = {
    userId: 'u1', commandId: 'cmd-0001', idempotencyKey: 'idem-key-0001',
    collection: 'garden-calendar-drafts', operation: 'create', entityId: null,
    payload: { title: 'Заметка' }, baseVersion: null, createdAt: 1, updatedAt: 1,
    attemptCount: 0, nextAttemptAt: null, status: 'pending',
  };
  assert.doesNotThrow(() => validateOutboxRecord(base));
  assert.throws(() => validateOutboxRecord({ ...base, operation: 'update', entityId: 'draft-1' }), /BASE_VERSION_REQUIRED/);
  assert.throws(() => validateOutboxRecord({ ...base, collection: 'payments' }), /BASE_VERSION_REQUIRED/);
});
