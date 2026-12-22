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


test('authenticated cookie sessions, role-isolated cabinets and logout revocation cover all seven roles', async () => {
  const { hash } = await import('bcryptjs');
  const password = 'CI-only-password-NotForProduction-42!';
  const passwordHash = await hash(password, 4);
  const roles = [
    'ADMIN', 'CHAIRMAN', 'BOARD', 'ACCOUNTANT', 'AUDITOR',
    'GARDENER_MEMBER', 'USER_NON_MEMBER',
  ] as const;
  const cabinetByRole = {
    ADMIN: '/api/cabinets/management/chairman',
    CHAIRMAN: '/api/cabinets/management/chairman',
    BOARD: '/api/cabinets/management/board',
    ACCOUNTANT: '/api/cabinets/management/accountant',
    AUDITOR: '/api/cabinets/management/auditor',
    GARDENER_MEMBER: '/api/cabinets/member',
    USER_NON_MEMBER: '/api/cabinets/non-member',
  } as const;
  const fixtureIds = new Map<string, string>();
  const now = new Date();
  const validTo = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);

  for (const role of roles) {
    const suffix = role.toLowerCase();
    const user = await prisma.user.create({
      data: {
        email: `ci-${suffix}@integration.invalid`,
        phone: `+7999000${String(roles.indexOf(role)).padStart(4, '0')}`,
        fullName: `CI Integration ${role}`,
        passwordHash,
        activeRole: role,
        roles: { create: { role } },
        ...(role === 'GARDENER_MEMBER' ? {
          memberships: { create: { status: 'ACTIVE', joinedAt: now, entryObligationsCleared: true } },
        } : {}),
        ...(['CHAIRMAN', 'BOARD', 'ACCOUNTANT', 'AUDITOR'].includes(role) || role === 'ADMIN' ? {
          roleAppointments: { create: {
            role, status: 'APPROVED', basisDocument: 'CI fixture only',
            protocolDate: now, validFrom: new Date(now.getTime() - 60_000), validTo,
          } },
          staffAcknowledgements: { create: [
            { type: 'PDN_POLICY', version: '2026-12-v1', source: 'ci' },
            { type: 'CONFIDENTIALITY', version: '2026-12-v1', source: 'ci' },
          ] },
        } : {}),
      },
      select: { id: true },
    });
    fixtureIds.set(role, user.id);
  }

  const owner = await prisma.user.create({
    data: {
      email: 'ci-private-owner@integration.invalid',
      phone: '+79998887766',
      fullName: 'CI PRIVATE OWNER NAME',
      passwordHash,
      activeRole: 'GARDENER_MEMBER',
      roles: { create: { role: 'GARDENER_MEMBER' } },
      memberships: { create: { status: 'ACTIVE', joinedAt: now, entryObligationsCleared: true } },
    },
    select: { id: true },
  });
  const plot = await prisma.plot.create({
    data: {
      plotNumber: 'CI-PRIVATE-FIXTURE',
      ownerUserId: owner.id,
      ownerPhone: '+79998887766',
      ownerFullName: 'CI PRIVATE OWNER NAME',
      boardNote: 'CI INTERNAL BOARD NOTE',
      status: 'OCCUPIED_NON_MEMBER',
    },
    select: { id: true },
  });
  await prisma.plotTenure.create({
    data: {
      plotId: plot.id,
      userId: fixtureIds.get('USER_NON_MEMBER')!,
      rightKind: 'LEASE',
      validFrom: now,
    },
  });

  for (const role of roles) {
    const userId = fixtureIds.get(role)!;
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { login: `ci-${role.toLowerCase()}@integration.invalid`, password },
    });
    assert.equal(login.statusCode, 200, `${role} login: ${login.body}`);
    const cookieHeader = login.headers['set-cookie'];
    assert.ok(cookieHeader, `${role} login must issue a cookie session`);
    const cookie = String(cookieHeader).split(';', 1)[0]!;

    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    assert.equal(me.statusCode, 200, `${role} /me: ${me.body}`);
    assert.equal(me.json().userId, userId);
    assert.ok(me.json().assignedRoles.includes(role));

    const cabinet = await app.inject({ method: 'GET', url: cabinetByRole[role], headers: { cookie } });
    assert.equal(cabinet.statusCode, 200, `${role} permitted cabinet: ${cabinet.body}`);

    const forbiddenCabinet = role === 'USER_NON_MEMBER'
      ? '/api/cabinets/management/accountant'
      : role === 'GARDENER_MEMBER'
        ? '/api/cabinets/management/board'
        : role === 'BOARD'
          ? '/api/cabinets/management/accountant'
          : role === 'ACCOUNTANT'
            ? '/api/cabinets/management/auditor'
            : role === 'AUDITOR'
              ? '/api/cabinets/management/accountant'
              : role === 'CHAIRMAN'
                ? '/api/cabinets/management/auditor'
                : '/api/cabinets/non-member';
    const forbidden = await app.inject({ method: 'GET', url: forbiddenCabinet, headers: { cookie } });
    assert.equal(forbidden.statusCode, 403, `${role} forbidden cabinet: ${forbidden.body}`);

    if (role === 'USER_NON_MEMBER') {
      const serialized = cabinet.body;
      assert.equal(serialized.includes('CI PRIVATE OWNER NAME'), false);
      assert.equal(serialized.includes('+79998887766'), false);
      assert.equal(serialized.includes('CI INTERNAL BOARD NOTE'), false);
    }

    const logout = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } });
    assert.equal(logout.statusCode, 200, `${role} logout: ${logout.body}`);
    const afterLogout = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    assert.equal(afterLogout.statusCode, 401, `${role} revoked cookie must fail immediately`);

    const auditCount = await prisma.auditLog.count({
      where: { actorId: userId, action: { in: ['AUTH_LOGIN', 'AUTH_LOGOUT'] } },
    });
    assert.ok(auditCount >= 2, `${role} login/logout audit events must be persisted`);
  }
});
