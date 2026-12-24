import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createRegistration, verifyRegistrationContact, listRegistrationRequests, decideRegistration } from './registration.js';

const fixedNow = new Date('2026-12-18T12:00:00.000Z');
const deliveryKeys = ['SMTP_HOST','SMTP_USER','SMTP_PASSWORD','SMTP_FROM','SMS_GATEWAY_URL','SMS_GATEWAY_TOKEN'] as const;
const originalDeliveryEnv = new Map(deliveryKeys.map(key => [key, process.env[key]]));
beforeEach(() => { for (const key of deliveryKeys) delete process.env[key]; });
afterEach(() => { for (const key of deliveryKeys) { const value = originalDeliveryEnv.get(key); if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
function mockDb() {
  const state: any = { request: null, codes: [], users: [], roles: [], audit: [], tenures: [], plotUpdates: [], nextId: 1 };
  const db: any = {
    plot: { findUnique: async () => ({ id: 'plot-1', ownerPhone: '+79990000000', ownerFullName: 'Test Member', ownerUserId: null }), update: async (args: any) => { state.plotUpdates.push(args); return { id: 'plot-1' }; } },
    plotTenure: { findFirst: async () => null, create: async ({ data }: any) => { state.tenures.push(data); return data; } },
    registrationRequest: {
      findFirst: async () => null,
      create: async ({ data }: any) => { state.request = { id: 'request-1', ...data, approvalStatus: 'pending_approval', emailVerifiedAt: null, phoneVerifiedAt: null, createdAt: fixedNow }; return state.request; },
      findUnique: async () => state.request,
      findMany: async () => state.request ? [{ id: state.request.id, plotNumber: state.request.plotNumber, phone: state.request.phone, email: state.request.email, requestedRole: state.request.requestedRole, emailVerifiedAt: state.request.emailVerifiedAt, phoneVerifiedAt: state.request.phoneVerifiedAt, esiaVerifiedAt: null, approvalStatus: state.request.approvalStatus, createdAt: fixedNow }] : [],
      update: async ({ data }: any) => { Object.assign(state.request, data); return state.request; },
    },
    user: {
      findFirst: async () => null,
      create: async ({ data }: any) => { const user = { id: 'user-1', ...data }; state.users.push(user); return user; },
    },
    userRole: { create: async ({ data }: any) => { state.roles.push(data); return data; } },
    verificationCode: {
      createMany: async ({ data }: any) => { state.codes.push(...data.map((item: any, index: number) => ({ id: 'code-' + index, attempts: 0, consumedAt: null, ...item }))); },
      findFirst: async ({ where }: any) => state.codes.find((item: any) => item.requestId === where.requestId && item.channel === where.channel && item.consumedAt === null && item.expiresAt > where.expiresAt.gt) ?? null,
      update: async ({ where, data }: any) => { const item = state.codes.find((code: any) => code.id === where.id); if (data.attempts?.increment) item.attempts += data.attempts.increment; if ('consumedAt' in data) item.consumedAt = data.consumedAt; return item; },
    },
    auditLog: { create: async ({ data }: any) => { state.audit.push(data); return data; } },
    $transaction: async (callback: any) => callback(db),
  };
  return { db, state };
}
const admin = { userId: 'admin-1', roles: ['ADMIN'] as const };
const registrationInput = { fullName: 'Test Member', plotNumber: '120', membershipStatus: 'MEMBER', plotRelation: 'OWNER', phone: '+79990000000', email: 'member@example.org', password: 'long-password-123', requestedRole: 'USER_NON_MEMBER', consentAccepted: true };

describe('registration lifecycle', () => {
  it('keeps registration pending, verifies both contacts, grants only the non-member role, and never links a plot by phone match', async () => {
    const { db, state } = mockDb();
    const codes = ['123456', '654321'];
    const result = await createRegistration(db, registrationInput, '192.0.2.20', {
      now: () => fixedNow, generateCode: () => codes.shift()!,
    });
    assert.equal(result.approvalStatus, 'pending_approval');
    assert.deepEqual(result.delivery, { email: 'not_configured', phone: 'not_configured' });
    assert.equal(JSON.stringify(result).includes('123456'), false);
    assert.equal(JSON.stringify(result).includes('654321'), false);
    assert.equal(state.users.length, 0);
    assert.equal(state.roles.length, 0);
    assert.equal(state.audit.some((item: any) => item.action === 'PDN_CONSENT_GRANTED'), true);
    assert.equal(state.request.consentPolicyVersion, '2026-12-v1');
    assert.equal(state.request.consentSource, 'registration');
    assert.equal(state.audit.some((item: any) => item.action === 'AUTH_REGISTRATION_REQUESTED'), true);
    assert.equal(state.codes.length, 2);

    await assert.rejects(() => verifyRegistrationContact(db, { requestId: 'request-1', channel: 'email', code: '000000' }, '192.0.2.20', fixedNow), /VERIFICATION_CODE_INVALID/);
    await verifyRegistrationContact(db, { requestId: 'request-1', channel: 'email', code: '123456' }, '192.0.2.20', fixedNow);
    await verifyRegistrationContact(db, { requestId: 'request-1', channel: 'phone', code: '654321' }, '192.0.2.20', fixedNow);
    assert.ok(state.request.emailVerifiedAt);
    assert.ok(state.request.phoneVerifiedAt);
    assert.equal(state.codes.every((item: any) => item.consumedAt instanceof Date), true);

    const listed = await listRegistrationRequests(db, admin);
    assert.equal(listed.length, 1);
    assert.equal(listed[0]!.approvalStatus, 'pending_approval');
    const decision = await decideRegistration(db, admin, 'request-1', 'approve', '192.0.2.20');
    assert.equal(decision.approvalStatus, 'approved');
    assert.equal(decision.requestedRole, 'USER_NON_MEMBER');
    assert.equal(decision.grantedRole, 'USER_NON_MEMBER');
    assert.equal(decision.authorityVerified, false);
    assert.deepEqual(state.roles.map((item: any) => item.role), ['USER_NON_MEMBER']);
    assert.equal(state.tenures.length, 1);
    assert.equal(state.tenures[0]!.rightKind, 'UNKNOWN');
    assert.equal(state.audit.some((item: any) => item.action === 'AUTH_REGISTRATION_APPROVED'), true);
  });


  it('rejects registration without explicit personal-data consent', async () => {
    const { db, state } = mockDb();
    await assert.rejects(() => createRegistration(db, { ...registrationInput, consentAccepted: false }), /PDN_CONSENT_REQUIRED/);
    assert.equal(state.request, null);
    assert.equal(state.audit.length, 0);
  });

  it('enforces the five-attempt limit and rejects expired codes', async () => {
    const { db, state } = mockDb();
    await createRegistration(db, registrationInput, undefined, {
      now: () => fixedNow, generateCode: () => '123456',
    });
    for (let attempt = 0; attempt < 5; attempt++) {
      await assert.rejects(() => verifyRegistrationContact(db, { requestId: 'request-1', channel: 'email', code: '000000' }, undefined, fixedNow), /VERIFICATION_CODE_INVALID/);
    }
    await assert.rejects(() => verifyRegistrationContact(db, { requestId: 'request-1', channel: 'email', code: '123456' }, undefined, fixedNow), /VERIFICATION_CODE_EXPIRED_OR_LOCKED/);
    const phoneCode = state.codes.find((item: any) => item.channel === 'phone');
    phoneCode.expiresAt = new Date(fixedNow.getTime() - 1);
    await assert.rejects(() => verifyRegistrationContact(db, { requestId: 'request-1', channel: 'phone', code: '123456' }, undefined, fixedNow), /VERIFICATION_CODE_EXPIRED_OR_LOCKED/);
    assert.equal(state.audit.filter((item: any) => item.action === 'AUTH_CONTACT_VERIFICATION_FAILED').length, 5);
  });

  it('ignores client-supplied elevated roles and always stores the least-privilege role', async () => {
    const { db, state } = mockDb();
    await createRegistration(db, { ...registrationInput, requestedRole: 'ADMIN' }, undefined, {
      now: () => fixedNow, generateCode: () => '222222',
    });
    assert.equal(state.request.requestedRole, 'USER_NON_MEMBER');
    assert.equal(state.users.length, 0);
    const decision = await decideRegistration(db, admin, 'request-1', 'reject');
    assert.equal(decision.approvalStatus, 'rejected');
    assert.equal(state.audit.some((item: any) => item.action === 'AUTH_REGISTRATION_REJECTED'), true);
    assert.equal(state.users.length, 0);
  });

  it('requires FIO, membership declaration and plot relationship', async () => {
    const { db, state } = mockDb();
    await assert.rejects(() => createRegistration(db, { ...registrationInput, fullName: '' }), /REGISTRATION_INPUT_INVALID/);
    await assert.rejects(() => createRegistration(db, { ...registrationInput, membershipStatus: 'UNKNOWN' }), /REGISTRATION_INPUT_INVALID/);
    await assert.rejects(() => createRegistration(db, { ...registrationInput, plotRelation: 'UNKNOWN' }), /REGISTRATION_INPUT_INVALID/);
    assert.equal(state.request, null);
  });
});
