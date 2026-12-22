import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

// This suite is intentionally executed only against the disposable PostgreSQL
// service declared by ci-db-check.yml. Never point DATABASE_URL at production.
process.env.API_DISABLE_LISTEN = 'true';
process.env.JWT_SECRET ??= 'ci-only-integration-secret-with-at-least-32-bytes';
process.env.NODE_ENV = 'test';

const { app, prisma } = await import('../index.js');

before(async () => {
  await app.ready();
  await prisma.$queryRaw`SELECT 1`;
});

after(async () => {
  await app.close();
});

test('Fastify inject is connected to the isolated PostgreSQL service', async () => {
  const response = await app.inject({ method: 'GET', url: '/api/health' });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { status: 'ok', api: 'ready', database: 'connected' });
});

test('unauthenticated users cannot read protected cabinets or private modules', async () => {
  const protectedRequests = [
    ['/GET/member cabinet', 'GET', '/api/cabinets/member'],
    ['/GET/non-member cabinet', 'GET', '/api/cabinets/non-member'],
    ['/GET/chairman cabinet', 'GET', '/api/cabinets/management/chairman'],
    ['/GET/board cabinet', 'GET', '/api/cabinets/management/board'],
    ['/GET/accountant cabinet', 'GET', '/api/cabinets/management/accountant'],
    ['/GET/auditor cabinet', 'GET', '/api/cabinets/management/auditor'],
    ['/GET/audit log', 'GET', '/api/audit'],
    ['/GET/private conversations', 'GET', '/api/private-chats'],
    ['/GET/private contacts', 'GET', '/api/private-chats/contacts'],
    ['/GET/private documents', 'GET', '/api/documents'],
    ['/GET/claim history', 'GET', '/api/claims/history'],
  ] as const;

  for (const [label, method, url] of protectedRequests) {
    const response = await app.inject({ method, url });
    assert.equal(response.statusCode, 401, label + ': ' + response.body);
  }
});

test('anonymous callers cannot create private messages, calls, documents or forum content', async () => {
  const requests = [
    ['POST', '/api/private-chats', { userIds: ['00000000-0000-4000-8000-000000000001'] }],
    ['POST', '/api/private-chats/00000000-0000-4000-8000-000000000001/messages', { body: 'probe' }],
    ['POST', '/api/calls/access', { kind: 'CHAT', channelSlug: 'general' }],
    ['POST', '/api/forum/topics', { title: 'CI probe', body: 'must not be created' }],
    ['POST', '/api/forum/topics/00000000-0000-4000-8000-000000000001/replies', { body: 'must not be created' }],
    ['POST', '/api/claims/send', { recipient: 'CHAIRMAN', subject: 'probe', body: 'probe' }],
  ] as const;

  for (const [method, url, payload] of requests) {
    const response = await app.inject({ method, url, payload });
    assert.equal(response.statusCode, 401, url + ': ' + response.body);
  }
});

test('invalid public registration is rejected without creating a registration or audit row', async () => {
  const [requestsBefore, auditBefore] = await Promise.all([
    prisma.registrationRequest.count(),
    prisma.auditLog.count(),
  ]);

  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { fullName: 'CI Probe', consentAccepted: false },
  });
  assert.equal(response.statusCode, 422);
  assert.equal(response.json().error, 'PDN_CONSENT_REQUIRED');

  const [requestsAfter, auditAfter] = await Promise.all([
    prisma.registrationRequest.count(),
    prisma.auditLog.count(),
  ]);
  assert.equal(requestsAfter, requestsBefore);
  assert.equal(auditAfter, auditBefore);
});

test('public forum listing remains reachable without exposing private endpoints', async () => {
  const response = await app.inject({ method: 'GET', url: '/api/forum/topics' });
  assert.equal(response.statusCode, 200, response.body);
  assert.ok(Array.isArray(response.json()));
});
