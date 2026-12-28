import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { test } from 'node:test';
import { registerIdempotencyHooks } from './idempotency.js';

function harness(options: { failFirstResponseSave?: boolean } = {}) {
  let failFirstResponseSave = options.failFirstResponseSave === true;
  const records = new Map<string, any>();
  const state = { mutations: 0, audit: 0 };
  const keyOf = (where: any) => `${where.actorId_scope_key.actorId}:${where.actorId_scope_key.scope}:${where.actorId_scope_key.key}`;
  const prisma: any = {
    $transaction: async (callback: (tx: any) => unknown) => callback(prisma),
    $queryRaw: async () => [],
    idempotencyRecord: {
      findUnique: async ({ where }: any) => records.get(keyOf(where)) ?? null,
      create: async ({ data }: any) => {
        const key = `${data.actorId}:${data.scope}:${data.key}`;
        const row = { ...data, status: 'IN_PROGRESS', statusCode: null, responseBody: null, completedAt: null };
        if (records.has(key)) throw new Error('UNIQUE_CONSTRAINT');
        records.set(key, row); return row;
      },
      update: async ({ where, data }: any) => {
        if (failFirstResponseSave) { failFirstResponseSave = false; throw new Error('SIMULATED_RESPONSE_PERSISTENCE_FAILURE'); }
        const row = [...records.values()].find(value => value.id === where.id);
        if (!row) throw new Error('RECORD_NOT_FOUND');
        Object.assign(row, data); return row;
      },
    },
  };
  const app = Fastify();
  app.addHook('preHandler', async request => { (request as any).actor = { userId: 'user-1' }; });
  registerIdempotencyHooks(app, prisma, [/^\/mutate$/]);
  app.route({ method: ['POST', 'PUT', 'PATCH'], url: '/mutate', handler: async request => {
    state.mutations += 1;
    state.audit += 1;
    await new Promise(resolve => setTimeout(resolve, 90));
    return { result: 'created', body: request.body, mutation: state.mutations };
  } });
  return { app, records, state };
}

const headers = (key: string) => ({ 'idempotency-key': key });

test('HTTP idempotency sequential replay preserves status and body without duplicate DB or audit writes', async () => {
  const { app, state } = harness();
  try {
    const first = await app.inject({ method: 'POST', url: '/mutate', headers: headers('sequential-key-1'), payload: { value: 'one' } });
    const replay = await app.inject({ method: 'POST', url: '/mutate', headers: headers('sequential-key-1'), payload: { value: 'one' } });
    assert.equal(first.statusCode, 200);
    assert.equal(replay.statusCode, first.statusCode);
    assert.deepEqual(replay.json(), first.json());
    assert.equal(state.mutations, 1);
    assert.equal(state.audit, 1);
  } finally { await app.close(); }
});

test('HTTP idempotency rejects changed query parameters under the same key', async () => {
  const { app, state } = harness();
  try {
    const first = await app.inject({ method: 'POST', url: '/mutate?period=2026-12', headers: headers('query-conflict-1'), payload: { value: 'same' } });
    const conflict = await app.inject({ method: 'POST', url: '/mutate?period=2027-01', headers: headers('query-conflict-1'), payload: { value: 'same' } });
    assert.equal(first.statusCode, 200);
    assert.equal(conflict.statusCode, 409);
    assert.equal(conflict.json().error, 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST');
    assert.equal(state.mutations, 1);
    assert.equal(state.audit, 1);
  } finally { await app.close(); }
});

test('HTTP idempotency concurrent replay waits and returns the original committed response', async () => {
  const { app, state } = harness();
  try {
    const [first, parallel] = await Promise.all([
      app.inject({ method: 'POST', url: '/mutate', headers: headers('parallel-key-1'), payload: { value: 'same' } }),
      app.inject({ method: 'POST', url: '/mutate', headers: headers('parallel-key-1'), payload: { value: 'same' } }),
    ]);
    assert.equal(first.statusCode, 200);
    assert.equal(parallel.statusCode, first.statusCode);
    assert.deepEqual(parallel.json(), first.json());
    assert.equal(state.mutations, 1);
    assert.equal(state.audit, 1);
  } finally { await app.close(); }
});

test('HTTP idempotency rejects a changed body under the same key without running a second mutation', async () => {
  const { app, state } = harness();
  try {
    const first = await app.inject({ method: 'POST', url: '/mutate', headers: headers('conflict-key-1'), payload: { value: 'original' } });
    const conflict = await app.inject({ method: 'POST', url: '/mutate', headers: headers('conflict-key-1'), payload: { value: 'changed' } });
    assert.equal(first.statusCode, 200);
    assert.equal(conflict.statusCode, 409);
    assert.equal(conflict.json().error, 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST');
    assert.equal(state.mutations, 1);
    assert.equal(state.audit, 1);
  } finally { await app.close(); }
});


test('HTTP idempotency fails closed when response persistence fails before a replay can be saved', async () => {
  const { app, state } = harness({ failFirstResponseSave: true });
  try {
    const first = await app.inject({ method: 'POST', url: '/mutate', headers: headers('persist-failure-1'), payload: { value: 'once' } });
    assert.equal(first.statusCode, 500);
    assert.equal(state.mutations, 1);
    assert.equal(state.audit, 1);

    const retry = await app.inject({ method: 'POST', url: '/mutate', headers: headers('persist-failure-1'), payload: { value: 'once' } });
    assert.equal(retry.statusCode, first.statusCode);
    assert.deepEqual(retry.json(), first.json());
    assert.equal(state.mutations, 1);
    assert.equal(state.audit, 1);
  } finally { await app.close(); }
});


test('PUT and PATCH mutations use the same idempotent replay boundary as POST', async () => {
  const { app, state } = harness();
  try {
    for (const method of ['PUT', 'PATCH'] as const) {
      const missingKey = await app.inject({ method, url: '/mutate', payload: { value: method } });
      assert.equal(missingKey.statusCode, 400);
      assert.equal(missingKey.json().error, 'IDEMPOTENCY_KEY_REQUIRED_OR_INVALID');
      const key = method.toLowerCase() + '-key-123';
      const first = await app.inject({ method, url: '/mutate', headers: headers(key), payload: { value: method } });
      const replay = await app.inject({ method, url: '/mutate', headers: headers(key), payload: { value: method } });
      assert.equal(first.statusCode, 200);
      assert.equal(replay.statusCode, 200);
      assert.deepEqual(replay.json(), first.json());
    }
    assert.equal(state.mutations, 2);
    assert.equal(state.audit, 2);
  } finally {
    await app.close();
  }
});
