import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { registerIdempotencyHooks } from '../middleware/idempotency.js';
import { GARDEN_DRAFT_IDEMPOTENCY_PATHS } from './garden-calendar-drafts.js';

test('garden draft POST replays the stored response and rejects key reuse with a different body', async () => {
  const app = Fastify();
  const records = new Map<string, any>();
  let creates = 0;
  let updates = 0;
  const fakeDb: any = {
    $transaction: async (callback: (tx: any) => unknown) => callback({
      $queryRaw: async () => [{ locked: 1 }],
      idempotencyRecord: {
        findUnique: async ({ where }: any) => records.get(`${where.actorId_scope_key.actorId}:${where.actorId_scope_key.scope}:${where.actorId_scope_key.key}`) ?? null,
        create: async ({ data }: any) => {
          const row = { ...data, status: 'PROCESSING', statusCode: null, responseBody: null };
          records.set(`${data.actorId}:${data.scope}:${data.key}`, row);
          return row;
        },
      },
    }),
    idempotencyRecord: {
      findUnique: async ({ where }: any) => records.get(`${where.actorId_scope_key.actorId}:${where.actorId_scope_key.scope}:${where.actorId_scope_key.key}`) ?? null,
      update: async ({ where, data }: any) => {
        const row = [...records.values()].find(value => value.id === where.id);
        Object.assign(row, data);
        return row;
      },
    },
  };
  app.addHook('preHandler', async request => { (request as any).actor = { userId: 'owner-1' }; });
  registerIdempotencyHooks(app, fakeDb, GARDEN_DRAFT_IDEMPOTENCY_PATHS);
  app.post('/api/garden-calendar/drafts', async (_request, reply) => {
    creates += 1;
    return reply.code(201).send({ id: 'draft-1', title: 'Заметка' });
  });
  app.post('/api/garden-calendar/drafts/draft-1/update', async (_request, reply) => {
    updates += 1;
    return reply.code(200).send({ id: 'draft-1', version: 2 });
  });
  try {
    const first = await app.inject({ method: 'POST', url: '/api/garden-calendar/drafts', headers: { 'idempotency-key': 'draft-key-0001' }, payload: { title: 'Заметка' } });
    const replay = await app.inject({ method: 'POST', url: '/api/garden-calendar/drafts', headers: { 'idempotency-key': 'draft-key-0001' }, payload: { title: 'Заметка' } });
    const changed = await app.inject({ method: 'POST', url: '/api/garden-calendar/drafts', headers: { 'idempotency-key': 'draft-key-0001' }, payload: { title: 'Другая заметка' } });
    assert.equal(first.statusCode, 201);
    assert.equal(replay.statusCode, 201);
    assert.deepEqual(replay.json(), first.json());
    assert.equal(changed.statusCode, 409);
    const updateHeaders = { 'idempotency-key': 'draft-key-0002', 'if-match': '"1"' };
    const updateFirst = await app.inject({ method: 'POST', url: '/api/garden-calendar/drafts/draft-1/update', headers: updateHeaders, payload: { title: 'Заметка' } });
    const updateReplay = await app.inject({ method: 'POST', url: '/api/garden-calendar/drafts/draft-1/update', headers: updateHeaders, payload: { title: 'Заметка' } });
    const changedVersion = await app.inject({ method: 'POST', url: '/api/garden-calendar/drafts/draft-1/update', headers: { ...updateHeaders, 'if-match': '"2"' }, payload: { title: 'Заметка' } });
    assert.equal(updateFirst.statusCode, 200);
    assert.deepEqual(updateReplay.json(), updateFirst.json());
    assert.equal(changedVersion.statusCode, 409);
    assert.equal(updates, 1);
    assert.equal(creates, 1);
  } finally {
    await app.close();
  }
});

test('idempotency allowlist does not include payments, voting, rights or ownership', () => {
  const allowed = GARDEN_DRAFT_IDEMPOTENCY_PATHS.some(pattern => pattern.test('/api/garden-calendar/drafts'));
  const forbidden = ['/api/payments', '/api/voting/ballots', '/api/plots/rights', '/api/ownership/transfers'];
  assert.equal(allowed, true);
  assert.equal(GARDEN_DRAFT_IDEMPOTENCY_PATHS.some(pattern => pattern.test('/api/garden-calendar/drafts/draft-1/update')), true);
  for (const path of forbidden) assert.equal(GARDEN_DRAFT_IDEMPOTENCY_PATHS.some(pattern => pattern.test(path)), false);
});
