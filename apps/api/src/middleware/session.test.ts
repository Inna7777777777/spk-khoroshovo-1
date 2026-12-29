import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { SESSION_COOKIE_NAME } from '@spk/auth';
import type { PrismaClient } from '@spk/db';
import { authenticateSession, issueSessionToken, refreshSessionCookie, revokeCurrentSession, SESSION_TTL_SECONDS } from './session.js';

process.env.JWT_SECRET = 'session-revocation-test-secret-that-is-at-least-32-bytes-long';

function requestFor(token: string): FastifyRequest {
  return {
    headers: { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}` },
    log: { warn: () => undefined },
  } as unknown as FastifyRequest;
}

function database(options: { missingRevokedSessionTable?: boolean; user?: Record<string, unknown> } = {}) {
  const revoked = new Set<string>();
  const db = {
    revokedSession: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        if (options.missingRevokedSessionTable) throw Object.assign(new Error('table does not exist'), { code: 'P2021', meta: { table: 'public.RevokedSession' } });
        return revoked.has(where.id) ? { id: where.id } : null;
      },
      create: async ({ data }: { data: { id: string } }) => { if (options.missingRevokedSessionTable) throw Object.assign(new Error('table does not exist'), { code: 'P2021', meta: { table: 'public.RevokedSession' } }); if (revoked.has(data.id)) throw Object.assign(new Error('duplicate'), { code: 'P2002' }); revoked.add(data.id); return { id: data.id }; },
    },
    user: {
      findUnique: async () => ({
        id: 'session-user',
        activeRole: 'USER_NON_MEMBER',
        roles: [{ role: 'USER_NON_MEMBER' }],
        roleAppointments: [],
        memberships: [],
        boardTerms: [],
        auditCommissionTerms: [],
        staffAcknowledgements: [],
        ...options.user,
      }),
      update: async () => ({}),
    },
    roleAppointment: { count: async () => 0 },
  };
  return { db: db as unknown as PrismaClient, revoked };
}


describe('session lifetime and renewal', () => {
  it('issues a signed JWT with a 365-day lifetime', () => {
    const now = Math.floor(Date.now() / 1000);
    const token = issueSessionToken('session-user', 'USER_NON_MEMBER', now);
    const claims = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8')) as { iat: number; exp: number };
    assert.equal(SESSION_TTL_SECONDS, 365 * 24 * 60 * 60);
    assert.equal(claims.exp - claims.iat, 365 * 24 * 60 * 60);
  });

  it('renews a valid token when fewer than seven days remain', () => {
    const now = Math.floor(Date.now() / 1000);
    const token = issueSessionToken('session-user', 'USER_NON_MEMBER', now - 359 * 24 * 60 * 60);
    const originalClaims = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8')) as { jti: string };
    const request = requestFor(token);
    let setCookie = '';
    const reply = { header: (_name: string, value: string) => { setCookie = value; } } as unknown as FastifyReply;
    const renewed = refreshSessionCookie(reply, request, { userId: 'session-user', roles: ['USER_NON_MEMBER'], activeRole: 'USER_NON_MEMBER' });
    assert.equal(renewed, true);
    assert.match(setCookie, /Max-Age=31536000/);
    const renewedToken = decodeURIComponent(setCookie.split(';')[0]!.split('=').slice(1).join('='));
    const renewedClaims = JSON.parse(Buffer.from(renewedToken.split('.')[1]!, 'base64url').toString('utf8')) as { jti: string };
    assert.equal(renewedClaims.jti, originalClaims.jti);
  });
});

describe('session revocation', () => {
  it('keeps a valid session usable while the additive revocation table migration is pending', async () => {
    const { db } = database({ missingRevokedSessionTable: true });
    const token = issueSessionToken('session-user', 'USER_NON_MEMBER');
    const actor = await authenticateSession(db, requestFor(token));
    assert.equal(actor.userId, 'session-user');
    assert.equal(await revokeCurrentSession(db, requestFor(token)), false);
  });

  it('revokes a signed session token immediately and keeps its revocation persistent', async () => {
    const { db, revoked } = database();
    const token = issueSessionToken('session-user', 'USER_NON_MEMBER');
    const request = requestFor(token);
    const actor = await authenticateSession(db, request);
    assert.equal(actor.userId, 'session-user');
    assert.equal(await revokeCurrentSession(db, request), true);
    assert.equal(await revokeCurrentSession(db, request), false);
    assert.equal(revoked.size, 1);
    await assert.rejects(() => authenticateSession(db, request), /SESSION_REVOKED/);
  });

  it('rejects expired tokens before consulting account permissions', async () => {
    const { db } = database();
    const token = issueSessionToken('session-user', 'USER_NON_MEMBER', 1);
    await assert.rejects(() => authenticateSession(db, requestFor(token)), /EXPIRED_OR_INVALID_SESSION_CLAIMS/);
  });
});


describe('audit commission holdover session authority', () => {
  it('keeps AUDITOR active after RoleAppointment.validTo when the elected commission has not been replaced', async () => {
    const { db } = database({ user: {
      activeRole: 'AUDITOR',
      roles: [{ role: 'AUDITOR' }],
      roleAppointments: [{ role: 'AUDITOR', validTo: new Date('2028-01-01T00:00:00.000Z') }],
      auditCommissionTerms: [{ electedAt: new Date('2026-01-01T00:00:00.000Z'), termEndsAt: new Date('2028-01-01T00:00:00.000Z'), endedAt: null }],
      staffAcknowledgements: [{ type: 'PDN_POLICY' }, { type: 'CONFIDENTIALITY' }],
    } });
    const token = issueSessionToken('session-user', 'AUDITOR');
    const actor = await authenticateSession(db, requestFor(token));
    assert.equal(actor.roles.includes('AUDITOR'), true);
  });
});
