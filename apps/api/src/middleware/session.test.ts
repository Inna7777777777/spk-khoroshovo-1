import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FastifyRequest } from 'fastify';
import { SESSION_COOKIE_NAME } from '@spk/auth';
import type { PrismaClient } from '@spk/db';
import { authenticateSession, issueSessionToken, revokeCurrentSession } from './session.js';

process.env.JWT_SECRET = 'session-revocation-test-secret-that-is-at-least-32-bytes-long';

function requestFor(token: string): FastifyRequest {
  return {
    headers: { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}` },
  } as unknown as FastifyRequest;
}

function database() {
  const revoked = new Set<string>();
  const db = {
    revokedSession: {
      findUnique: async ({ where }: { where: { id: string } }) => revoked.has(where.id) ? { id: where.id } : null,
      create: async ({ data }: { data: { id: string } }) => { if (revoked.has(data.id)) throw Object.assign(new Error('duplicate'), { code: 'P2002' }); revoked.add(data.id); return { id: data.id }; },
    },
    user: {
      findUnique: async () => ({
        id: 'session-user',
        activeRole: 'USER_NON_MEMBER',
        roles: [{ role: 'USER_NON_MEMBER' }],
        roleAppointments: [],
        memberships: [],
        staffAcknowledgements: [],
      }),
      update: async () => ({}),
    },
    roleAppointment: { count: async () => 0 },
  };
  return { db: db as unknown as PrismaClient, revoked };
}

describe('session revocation', () => {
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
