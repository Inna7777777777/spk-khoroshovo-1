import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { PostgresRealtimeBus, type RealtimeBusEvent } from '../services/realtime-postgres-bus.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required for PostgreSQL realtime fanout integration tests');

const replicaAEvents: RealtimeBusEvent[] = [];
const replicaBEvents: RealtimeBusEvent[] = [];
const replicaA = new PostgresRealtimeBus({ databaseUrl, onEvent: event => replicaAEvents.push(event) });
const replicaB = new PostgresRealtimeBus({ databaseUrl, onEvent: event => replicaBEvents.push(event) });

before(async () => {
  const [a, b] = await Promise.all([
    replicaA.waitUntilConnected(15_000),
    replicaB.waitUntilConnected(15_000),
  ]);
  assert.equal(a, true, 'replica A must LISTEN on PostgreSQL');
  assert.equal(b, true, 'replica B must LISTEN on PostgreSQL');
});

after(async () => {
  await Promise.all([replicaA.close(), replicaB.close()]);
});

function waitForEvent(events: RealtimeBusEvent[], predicate: (event: RealtimeBusEvent) => boolean) {
  const existing = events.find(predicate);
  if (existing) return Promise.resolve(existing);
  return new Promise<RealtimeBusEvent>((resolve, reject) => {
    const timeout = setTimeout(() => {
      clearInterval(poll);
      reject(new Error('Timed out waiting for PostgreSQL realtime notification'));
    }, 5_000);
    const poll = setInterval(() => {
      const found = events.find(predicate);
      if (!found) return;
      clearTimeout(timeout);
      clearInterval(poll);
      resolve(found);
    }, 10);
  });
}

test('separate API replicas receive the same PostgreSQL NOTIFY invalidation', async () => {
  const received = waitForEvent(replicaBEvents, event => event.type === 'invalidate' && event.collection === 'forum:cross-replica');
  assert.equal(await replicaA.publishInvalidation('forum:cross-replica'), true);
  const event = await received;
  assert.deepEqual(event, { version: 1, type: 'invalidate', collection: 'forum:cross-replica' });
});

test('private-chat fanout preserves participant allow-list and never publishes message bodies', async () => {
  const recipients = ['member-a', 'member-b', 'member-c'];
  const received = waitForEvent(replicaBEvents, event =>
    event.type === 'invalidate' && event.collection === 'private-chat:ci-conversation' &&
    event.recipients?.includes('member-b') === true,
  );
  assert.equal(await replicaA.publishInvalidation('private-chat:ci-conversation', recipients), true);
  const event = await received;
  assert.equal(event.type, 'invalidate');
  if (event.type !== 'invalidate') return;
  assert.deepEqual(event.recipients, recipients);
  assert.equal('body' in event, false);
  assert.equal('message' in event, false);
});

test('large participant lists are split into PostgreSQL NOTIFY payloads and reassembled by replicas', async () => {
  const recipients = Array.from({ length: 95 }, (_, index) => `member-${index}-${'x'.repeat(96)}`);
  const startIndex = replicaBEvents.length;
  assert.equal(await replicaA.publishInvalidation('private-chat:ci-large-group', recipients), true);

  const deadline = Date.now() + 5_000;
  let received: RealtimeBusEvent[] = [];
  while (Date.now() < deadline) {
    received = replicaBEvents.slice(startIndex).filter(event =>
      event.type === 'invalidate' && event.collection === 'private-chat:ci-large-group',
    );
    if (received.length === 3) break;
    await new Promise(resolve => setTimeout(resolve, 10));
  }

  assert.equal(received.length, 3, '95 participants should be published in three bounded notifications');
  assert.ok(received.every(event => event.type === 'invalidate' && (event.recipients?.length ?? 0) <= 40));
  const deliveredIds = received.flatMap(event => event.type === 'invalidate' ? event.recipients ?? [] : []);
  assert.deepEqual(deliveredIds, recipients);
});

test('session revocation events are fanned out to every API replica', async () => {
  const received = waitForEvent(replicaBEvents, event => event.type === 'close-user' && event.userId === 'ci-user-revoked');
  assert.equal(await replicaA.closeUser('ci-user-revoked'), true);
  assert.deepEqual(await received, { version: 1, type: 'close-user', userId: 'ci-user-revoked' });
});
