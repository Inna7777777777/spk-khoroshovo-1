import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

let integrationLoginIp = 10;
const nextIntegrationLoginHeaders = () => ({ 'x-forwarded-for': `198.51.100.${integrationLoginIp++}` });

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

test('health endpoints report liveness independently of database and realtime readiness', async () => {
  for (const url of ['/health', '/api/health']) {
    const response = await app.inject({ method: 'GET', url });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { status: 'ok', api: 'alive' });
  }
});

test('readiness reports database connectivity and keeps realtime as diagnostic state', async () => {
  const response = await app.inject({ method: 'GET', url: '/api/ready' });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().status, 'ready');
  assert.equal(response.json().database, 'connected');
  assert.ok(['connected', 'disconnected'].includes(response.json().realtime));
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

test('invalid public registration is rejected before creating its request', async () => {
  const sentinelName = 'CI Probe missing consent - isolated assertion';
  const requestsBefore = await prisma.registrationRequest.count({ where: { fullName: sentinelName } });

  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { fullName: sentinelName, consentAccepted: false },
  });
  assert.equal(response.statusCode, 422);
  assert.equal(response.json().error, 'PDN_CONSENT_REQUIRED');

  // This request is rejected before createRegistration or appendAuditLog is reached.
  const requestsAfter = await prisma.registrationRequest.count({ where: { fullName: sentinelName } });
  assert.equal(requestsAfter, requestsBefore);
});

test('public forum listing remains reachable without exposing private endpoints', async () => {
  const response = await app.inject({ method: 'GET', url: '/api/forum/topics' });
  assert.equal(response.statusCode, 200, response.body);
  assert.ok(Array.isArray(response.json()));
});


test('authenticated cookie sessions, role-isolated cabinets and logout revocation cover all seven roles', async () => {
  const bcrypt = (await import('bcryptjs')).default;
  const password = 'CI-only-password-NotForProduction-42!';
  const passwordHash = await bcrypt.hash(password, 4);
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
  const reviewer = await prisma.user.create({ data: {
    email: 'ci-role-reviewer@integration.invalid', phone: '+79990009999',
    fullName: 'CI Role Evidence Reviewer', passwordHash, activeRole: 'ADMIN',
  }, select: { id: true } });
  const validTo = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);

  for (const role of roles) {
    const suffix = role.toLowerCase();
    const user = await prisma.user.create({
      data: {
        email: `ci-${suffix}@integration.invalid`,
        phone: `+7999000${String(roles.indexOf(role)).padStart(4, '0')}`,
        fullName: `CI Integration ${role}`,
        passwordHash,
        consentAcceptedAt: now,
        consentPolicyVersion: 'ci-v1',
        consentSource: 'ci',
        activeRole: role,
        roles: { create: { role } },
        ...(role === 'GARDENER_MEMBER' ? {
          memberships: { create: { status: 'ACTIVE', joinedAt: now, entryObligationsCleared: true } },
        } : {}),
        ...(['CHAIRMAN', 'BOARD', 'ACCOUNTANT', 'AUDITOR'].includes(role) || role === 'ADMIN' ? {
          roleAppointments: { create: {
            role, status: 'APPROVED', basisDocument: 'CI fixture only',
            protocolDate: now, reviewedAt: now, reviewedById: reviewer.id, evidenceType: 'CERTIFIED_COPY', evidenceCheckedAt: now, validFrom: new Date(now.getTime() - 60_000), validTo,
          } },
          staffAcknowledgements: { create: [
            { type: 'PDN_POLICY', version: '2026-12-v1', source: 'ci' },
            { type: 'CONFIDENTIALITY', version: '2026-12-v1', source: 'ci' },
          ] },
        } : {}),
        ...(['CHAIRMAN', 'BOARD'].includes(role) ? {
          boardTerms: { create: { electedAt: new Date(now.getTime() - 60_000), termEndsAt: validTo, isChairman: role === 'CHAIRMAN' } },
        } : {}),
        ...(role === 'AUDITOR' ? {
          auditCommissionTerms: { create: { protocolRef: 'CI fixture only', electedAt: now, termEndsAt: validTo } },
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
      consentAcceptedAt: now,
      consentPolicyVersion: 'ci-v1',
      consentSource: 'ci',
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
    const cookieText = Array.isArray(cookieHeader) ? cookieHeader.join('; ') : String(cookieHeader);
    assert.match(cookieText, /HttpOnly/i, 'session cookie must be HttpOnly');
    assert.match(cookieText, /Secure/i, 'session cookie must be Secure');
    assert.match(cookieText, /SameSite=Lax/i, 'session cookie must use SameSite=Lax');
    assert.match(cookieText, /Path=\//i, 'session cookie must be available to the application path');
    const cookie = String(cookieHeader).split(';', 1)[0]!;

    // A separate request with the same browser cookie simulates session restoration after F5.
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    assert.equal(me.statusCode, 200, `${role} /me must restore the session after reload: ${me.body}`);
    assert.equal(me.json().userId, userId);
    assert.ok(me.json().assignedRoles.includes(role));

    const cabinet = await app.inject({ method: 'GET', url: cabinetByRole[role], headers: { cookie } });
    assert.equal(cabinet.statusCode, 200, `${role} permitted cabinet: ${cabinet.body}`);

    if (role !== 'ADMIN') {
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
                : '/api/cabinets/management/auditor';
      const forbidden = await app.inject({ method: 'GET', url: forbiddenCabinet, headers: { cookie } });
      assert.equal(forbidden.statusCode, 403, `${role} forbidden cabinet: ${forbidden.body}`);
    }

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


test('private direct and group chats enforce participant isolation and persist audit events', async () => {
  const bcrypt = (await import('bcryptjs')).default;
  const password = 'CI-chat-password-Only-42!';
  const passwordHash = await bcrypt.hash(password, 4);
  const now = new Date();
  const createParticipant = async (suffix: string) => {
    const user = await prisma.user.create({ data: {
      email: `ci-chat-${suffix}@integration.invalid`,
      phone: `+7999111${String([...suffix].reduce((sum, char) => sum + char.charCodeAt(0), 0)).padStart(4, '0')}`,
      fullName: `CI Chat ${suffix}`,
      passwordHash,
      consentAcceptedAt: now,
      consentPolicyVersion: 'ci-v1',
      consentSource: 'ci',
      activeRole: 'GARDENER_MEMBER',
      roles: { create: { role: 'GARDENER_MEMBER' } },
      memberships: { create: { status: 'ACTIVE', joinedAt: now, entryObligationsCleared: true } },
    }, select: { id: true } });
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', headers: nextIntegrationLoginHeaders(), payload: { login: `ci-chat-${suffix}@integration.invalid`, password } });
    assert.equal(login.statusCode, 200, login.body);
    return { id: user.id, cookie: String(login.headers['set-cookie']).split(';', 1)[0]! };
  };
  const [alice, bob, carol, outsider] = await Promise.all([
    createParticipant('alice'), createParticipant('bob'), createParticipant('carol'), createParticipant('outsider'),
  ]);
  const auditActions = ['PRIVATE_CHAT_CREATED', 'PRIVATE_CHAT_MESSAGE_CREATED'];
  const beforeAudit = await prisma.auditLog.count({ where: { action: { in: auditActions } } });
  const direct = await app.inject({ method: 'POST', url: '/api/private-chats', headers: { cookie: alice.cookie }, payload: { userIds: [bob.id] } });
  assert.equal(direct.statusCode, 200, direct.body);
  const directId = direct.json().id as string;
  const sent = await app.inject({ method: 'POST', url: `/api/private-chats/${directId}/messages`, headers: { cookie: alice.cookie }, payload: { body: 'private direct test message' } });
  assert.equal(sent.statusCode, 200, sent.body);
  const read = await app.inject({ method: 'GET', url: `/api/private-chats/${directId}/messages`, headers: { cookie: bob.cookie } });
  assert.equal(read.statusCode, 200, read.body);
  assert.ok(read.json().some((message: { body: string }) => message.body === 'private direct test message'));
  const outsiderRead = await app.inject({ method: 'GET', url: `/api/private-chats/${directId}/messages`, headers: { cookie: outsider.cookie } });
  assert.equal(outsiderRead.statusCode, 404, outsiderRead.body);
  const outsiderSend = await app.inject({ method: 'POST', url: `/api/private-chats/${directId}/messages`, headers: { cookie: outsider.cookie }, payload: { body: 'intrusion attempt' } });
  assert.equal(outsiderSend.statusCode, 404, outsiderSend.body);

  const group = await app.inject({ method: 'POST', url: '/api/private-chats', headers: { cookie: alice.cookie }, payload: { userIds: [bob.id, carol.id], title: 'CI test group' } });
  assert.equal(group.statusCode, 200, group.body);
  const groupId = group.json().id as string;
  const groupSend = await app.inject({ method: 'POST', url: `/api/private-chats/${groupId}/messages`, headers: { cookie: carol.cookie }, payload: { body: 'group participant message' } });
  assert.equal(groupSend.statusCode, 200, groupSend.body);
  const groupRead = await app.inject({ method: 'GET', url: `/api/private-chats/${groupId}/messages`, headers: { cookie: bob.cookie } });
  assert.equal(groupRead.statusCode, 200, groupRead.body);
  assert.ok(groupRead.json().some((message: { body: string }) => message.body === 'group participant message'));
  const [afterAudit, created] = await Promise.all([
    prisma.auditLog.count({ where: { action: { in: auditActions } } }),
    prisma.privateMessage.count({ where: { conversationId: { in: [directId, groupId] } } }),
  ]);
  assert.ok(afterAudit >= beforeAudit + 4);
  assert.equal(created, 2);
});

test('documents enforce accountant CLAIM exclusion by list and direct ID and auditor version policy', async () => {
  const bcrypt = (await import('bcryptjs')).default;
  const password = 'CI-doc-password-Only-42!';
  const passwordHash = await bcrypt.hash(password, 4);
  const now = new Date();
  const reviewer = await prisma.user.create({ data: {
    email: 'ci-doc-reviewer@integration.invalid', phone: '+79992229999',
    fullName: 'CI Document Evidence Reviewer', passwordHash, activeRole: 'USER_NON_MEMBER',
  }, select: { id: true } });
  const makeUser = async (suffix: string, role: 'ADMIN' | 'ACCOUNTANT' | 'AUDITOR' | 'USER_NON_MEMBER') => {
    const data: Record<string, unknown> = {
      email: `ci-doc-${suffix}@integration.invalid`,
      phone: `+7999222${String([...suffix].reduce((sum, char) => sum + char.charCodeAt(0), 0)).padStart(4, '0')}`,
      fullName: `CI Doc ${suffix}`,
      passwordHash,
      consentAcceptedAt: now,
      consentPolicyVersion: 'ci-v1',
      consentSource: 'ci',
      activeRole: role,
      roles: { create: { role } },
    };
    if (role === 'ADMIN' || role === 'ACCOUNTANT' || role === 'AUDITOR') {
      data.roleAppointments = { create: { role, status: 'APPROVED', basisDocument: 'CI fixture', protocolDate: now, reviewedAt: now, reviewedById: reviewer.id, evidenceType: 'CERTIFIED_COPY', evidenceCheckedAt: now, validFrom: new Date(now.getTime() - 60000), validTo: new Date(now.getTime() + 86400000) } };
      if (role === 'AUDITOR') {
        data.auditCommissionTerms = { create: { protocolRef: 'CI fixture', electedAt: now, termEndsAt: new Date(now.getTime() + 86400000) } };
      }
      data.staffAcknowledgements = { create: [
        { type: 'PDN_POLICY', version: '2026-12-v1', source: 'ci' },
        { type: 'CONFIDENTIALITY', version: '2026-12-v1', source: 'ci' },
      ] };
    }
    const user = await prisma.user.create({ data: data as never, select: { id: true } });
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { login: `ci-doc-${suffix}@integration.invalid`, password } });
    assert.equal(login.statusCode, 200, login.body);
    return { id: user.id, cookie: String(login.headers['set-cookie']).split(';', 1)[0]! };
  };
  const existingAdmin = await prisma.user.findUnique({ where: { email: 'ci-admin@integration.invalid' }, select: { id: true } });
  assert.ok(existingAdmin, 'role matrix ADMIN fixture must exist before document access tests');
  const adminLogin = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { login: 'ci-admin@integration.invalid', password: 'CI-only-password-NotForProduction-42!' } });
  assert.equal(adminLogin.statusCode, 200, adminLogin.body);
  const admin = { id: existingAdmin.id, cookie: String(adminLogin.headers['set-cookie']).split(';', 1)[0]! };
  const [accountant, auditor, member] = await Promise.all([makeUser('accountant', 'ACCOUNTANT'), makeUser('auditor', 'AUDITOR'), makeUser('member', 'USER_NON_MEMBER')]);
  const pdf = Buffer.from('%PDF-1.4\\nCI integration document').toString('base64');
  let uploadSequence = 0;
  const upload = async (cookie: string, payload: Record<string, unknown>) => app.inject({ method: 'POST', url: '/api/documents/upload', headers: { cookie, 'idempotency-key': `ci-doc-upload-${++uploadSequence}` }, payload: { title: 'CI fixture document', fileName: 'fixture.pdf', mimeType: 'application/pdf', contentBase64: pdf, ...payload } });
  const ownedPlot = await prisma.plot.create({ data: { plotNumber: 'CI-APP-OWNED', ownerUserId: member.id } });
  await prisma.plot.create({ data: { plotNumber: 'CI-APP-FOREIGN', ownerUserId: reviewer.id } });
  const foreignApplication = await upload(member.cookie, { category: 'APPLICATION', plotNumber: 'CI-APP-FOREIGN' });
  assert.equal(foreignApplication.statusCode, 403, foreignApplication.body);
  assert.equal(foreignApplication.json().error, 'APPLICATION_PLOT_MISMATCH');
  const ownApplication = await upload(member.cookie, { category: 'APPLICATION', plotNumber: ownedPlot.plotNumber });
  assert.equal(ownApplication.statusCode, 200, ownApplication.body);

  const tenurePlot = await prisma.plot.create({ data: { plotNumber: 'CI-APP-TENURE' } });
  await prisma.plotTenure.create({ data: {
    plotId: tenurePlot.id, userId: member.id, rightKind: 'OWNERSHIP',
    validFrom: new Date(now.getTime() - 60_000),
  } });
  const tenureApplication = await upload(member.cookie, { category: 'APPLICATION', plotNumber: tenurePlot.plotNumber });
  assert.equal(tenureApplication.statusCode, 200, tenureApplication.body);

  const futureTenurePlot = await prisma.plot.create({ data: { plotNumber: 'CI-APP-FUTURE-TENURE' } });
  await prisma.plotTenure.create({ data: {
    plotId: futureTenurePlot.id, userId: member.id, rightKind: 'OWNERSHIP',
    validFrom: new Date(now.getTime() + 86_400_000),
  } });
  const futureTenureApplication = await upload(member.cookie, { category: 'APPLICATION', plotNumber: futureTenurePlot.plotNumber });
  assert.equal(futureTenureApplication.statusCode, 403, futureTenureApplication.body);
  assert.equal(futureTenureApplication.json().error, 'APPLICATION_PLOT_MISMATCH');

  const claim = await upload(admin.cookie, { category: 'CLAIM', visibleRoles: ['ACCOUNTANT'] });
  assert.equal(claim.statusCode, 200, claim.body);
  const claimId = claim.json().documentId as string;
  const accountantList = await app.inject({ method: 'GET', url: '/api/documents?category=CLAIM', headers: { cookie: accountant.cookie } });
  assert.equal(accountantList.statusCode, 200, accountantList.body);
  assert.equal(accountantList.json().some((item: { id: string }) => item.id === claimId), false);
  const accountantDirect = await app.inject({ method: 'GET', url: `/api/documents/${claimId}/download`, headers: { cookie: accountant.cookie } });
  assert.equal(accountantDirect.statusCode, 404, accountantDirect.body);

  const existingAct = await upload(admin.cookie, { category: 'AUDIT_ACT', visibleRoles: ['AUDITOR'] });
  assert.equal(existingAct.statusCode, 200, existingAct.body);
  const actId = existingAct.json().documentId as string;
  const appendExisting = await upload(auditor.cookie, { category: 'AUDIT_ACT', documentId: actId });
  assert.equal(appendExisting.statusCode, 403, appendExisting.body);
  assert.equal(appendExisting.json().error, 'AUDITOR_CANNOT_APPEND_EXISTING_DOCUMENT');
  const newAct = await upload(auditor.cookie, { category: 'AUDIT_ACT', visibleRoles: ['AUDITOR'] });
  assert.equal(newAct.statusCode, 200, newAct.body);
  const downloaded = await app.inject({ method: 'GET', url: `/api/documents/${claimId}/download`, headers: { cookie: admin.cookie } });
  assert.equal(downloaded.statusCode, 200, downloaded.body);
  assert.equal(Buffer.from(downloaded.json().contentBase64, 'base64').toString(), '%PDF-1.4\\nCI integration document');
  const uploadAudit = await prisma.auditLog.count({ where: { actorId: admin.id, action: 'DOCUMENT_VERSION_UPLOADED' } });
  assert.ok(uploadAudit >= 2);
});

test('forum topics, replies and moderation are authorized and audited', async () => {
  const bcrypt = (await import('bcryptjs')).default;
  const password = 'CI-forum-password-Only-42!';
  const passwordHash = await bcrypt.hash(password, 4);
  const now = new Date();
  const reviewer = await prisma.user.create({ data: {
    email: 'ci-forum-reviewer@integration.invalid', phone: '+79993339999',
    fullName: 'CI Forum Evidence Reviewer', passwordHash, activeRole: 'USER_NON_MEMBER',
  }, select: { id: true } });
  const makeUser = async (suffix: string, role: 'GARDENER_MEMBER' | 'BOARD') => {
    const user = await prisma.user.create({ data: {
      email: `ci-forum-${suffix}@integration.invalid`,
      phone: `+7999333${String([...suffix].reduce((sum, char) => sum + char.charCodeAt(0), 0)).padStart(4, '0')}`,
      fullName: `CI Forum ${suffix}`,
      passwordHash,
      consentAcceptedAt: now,
      consentPolicyVersion: 'ci-v1',
      consentSource: 'ci',
      activeRole: role,
      roles: { create: { role } },
      ...(role === 'GARDENER_MEMBER' ? { memberships: { create: { status: 'ACTIVE', joinedAt: now, entryObligationsCleared: true } } } : {
        roleAppointments: { create: { role, status: 'APPROVED', basisDocument: 'CI fixture', protocolDate: now, reviewedAt: now, reviewedById: reviewer.id, evidenceType: 'CERTIFIED_COPY', evidenceCheckedAt: now, validFrom: new Date(now.getTime() - 60000), validTo: new Date(now.getTime() + 86400000) } },
        staffAcknowledgements: { create: [
          { type: 'PDN_POLICY', version: '2026-12-v1', source: 'ci' },
          { type: 'CONFIDENTIALITY', version: '2026-12-v1', source: 'ci' },
        ] },
        boardTerms: { create: { electedAt: new Date(now.getTime() - 60_000), termEndsAt: new Date(now.getTime() + 86_400_000) } },
      }),
    }, select: { id: true } });
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { login: `ci-forum-${suffix}@integration.invalid`, password } });
    assert.equal(login.statusCode, 200, login.body);
    return { id: user.id, cookie: String(login.headers['set-cookie']).split(';', 1)[0]! };
  };
  const [member, board] = await Promise.all([makeUser('member', 'GARDENER_MEMBER'), makeUser('board', 'BOARD')]);
  await prisma.chatChannel.upsert({ where: { slug: 'general' }, create: { slug: 'general', title: 'CI Forum', allowedRoles: ['GARDENER_MEMBER', 'USER_NON_MEMBER', 'BOARD', 'CHAIRMAN', 'ADMIN', 'ACCOUNTANT', 'AUDITOR'] }, update: { allowedRoles: ['GARDENER_MEMBER', 'USER_NON_MEMBER', 'BOARD', 'CHAIRMAN', 'ADMIN', 'ACCOUNTANT', 'AUDITOR'] } });
  const topic = await app.inject({ method: 'POST', url: '/api/forum/topics', headers: { cookie: member.cookie }, payload: { body: 'CI forum topic', category: 'Общие вопросы СПК' } });
  assert.equal(topic.statusCode, 200, topic.body);
  const topicId = topic.json().id as string;
  const reply = await app.inject({ method: 'POST', url: `/api/forum/topics/${topicId}/replies`, headers: { cookie: board.cookie }, payload: { body: 'CI forum reply' } });
  assert.equal(reply.statusCode, 200, reply.body);
  const memberEdit = await app.inject({ method: 'PATCH', url: `/api/forum/topics/${topicId}`, headers: { cookie: member.cookie }, payload: { body: 'CI edited by author' } });
  assert.equal(memberEdit.statusCode, 200, memberEdit.body);
  const boardPin = await app.inject({ method: 'PATCH', url: `/api/chat/messages/${topicId}/pin`, headers: { cookie: board.cookie }, payload: { pinned: true } });
  assert.equal(boardPin.statusCode, 200, boardPin.body);
  const memberPin = await app.inject({ method: 'PATCH', url: `/api/chat/messages/${topicId}/pin`, headers: { cookie: member.cookie }, payload: { pinned: false } });
  assert.equal(memberPin.statusCode, 403, memberPin.body);
  const listed = await app.inject({ method: 'GET', url: '/api/forum/topics', headers: { cookie: member.cookie } });
  assert.equal(listed.statusCode, 200, listed.body);
  assert.ok(listed.json().some((item: { id: string; repliesCount: number; pinned: boolean }) => item.id === topicId && item.repliesCount === 1 && item.pinned));
  const [replyAudit, moderationAudit] = await Promise.all([
    prisma.auditLog.count({ where: { actorId: board.id, action: 'FORUM_REPLY_CREATED' } }),
    prisma.auditLog.count({ where: { actorId: board.id, action: 'CHAT_MESSAGE_PINNED' } }),
  ]);
  assert.ok(replyAudit >= 1);
  assert.ok(moderationAudit >= 1);
});


test('LiveKit call access issues participant-scoped tokens and rejects private-chat outsiders', async () => {
  assert.ok(process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET && process.env.LIVEKIT_URL, 'CI-only LiveKit credentials must be present');
  const bcrypt = (await import('bcryptjs')).default;
  const password = 'CI-call-password-Only-42!';
  const passwordHash = await bcrypt.hash(password, 4);
  const now = new Date();
  const createParticipant = async (suffix: string) => {
    const user = await prisma.user.create({ data: {
      email: `ci-call-${suffix}@integration.invalid`,
      phone: `+7999444${String([...suffix].reduce((sum, char) => sum + char.charCodeAt(0), 0)).padStart(4, '0')}`,
      fullName: `CI Call ${suffix}`,
      passwordHash,
      consentAcceptedAt: now,
      consentPolicyVersion: 'ci-v1',
      consentSource: 'ci',
      activeRole: 'GARDENER_MEMBER',
      roles: { create: { role: 'GARDENER_MEMBER' } },
      memberships: { create: { status: 'ACTIVE', joinedAt: now, entryObligationsCleared: true } },
    }, select: { id: true } });
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { login: `ci-call-${suffix}@integration.invalid`, password } });
    assert.equal(login.statusCode, 200, login.body);
    return { id: user.id, cookie: String(login.headers['set-cookie']).split(';', 1)[0]! };
  };
  const [alice, bob, outsider] = await Promise.all([createParticipant('alice'), createParticipant('bob'), createParticipant('outsider')]);
  const conversation = await app.inject({ method: 'POST', url: '/api/private-chats', headers: { cookie: alice.cookie }, payload: { userIds: [bob.id] } });
  assert.equal(conversation.statusCode, 200, conversation.body);
  const conversationId = conversation.json().id as string;
  const issue = async (cookie: string) => app.inject({
    method: 'POST', url: '/api/calls/access', headers: { cookie },
    payload: { kind: 'CHAT', conversationId },
  });
  const [aliceAccess, bobAccess] = await Promise.all([issue(alice.cookie), issue(bob.cookie)]);
  assert.equal(aliceAccess.statusCode, 200, aliceAccess.body);
  assert.equal(bobAccess.statusCode, 200, bobAccess.body);
  for (const [response, participant] of [[aliceAccess, alice], [bobAccess, bob]] as const) {
    const result = response.json();
    assert.equal(result.roomName, `spk-private-${conversationId}`);
    const tokenPayload = JSON.parse(Buffer.from(result.token.split('.')[1]!, 'base64url').toString('utf8'));
    assert.equal(tokenPayload.sub, participant.id);
    assert.equal(tokenPayload.video.roomJoin, true);
    assert.equal(tokenPayload.video.room, result.roomName);
  }
  const denied = await issue(outsider.cookie);
  assert.equal(denied.statusCode, 404, denied.body);
  const audit = await prisma.auditLog.count({ where: { action: 'PRIVATE_CHAT_CALL_JOINED', entityId: conversationId } });
  assert.equal(audit, 2);
});
