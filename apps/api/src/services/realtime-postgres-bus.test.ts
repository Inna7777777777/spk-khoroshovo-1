import assert from 'node:assert/strict';
import test from 'node:test';
import { REALTIME_NOTIFY_CHANNEL } from './realtime-postgres-bus.js';

test('PostgreSQL notification channel is a fixed trusted identifier', () => {
  assert.equal(REALTIME_NOTIFY_CHANNEL, 'spk_realtime_events');
  assert.match(REALTIME_NOTIFY_CHANNEL, /^[a-z_]+$/);
});
