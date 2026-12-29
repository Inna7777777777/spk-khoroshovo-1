import { isAuditCommissionTermActive, isBoardTermActive } from '@spk/auth';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ROLE_CODES, type RoleCode } from '@spk/permissions';
import { SESSION_COOKIE_NAME, buildSessionCookieOptions } from '@spk/auth';
import type { PrismaClient } from '@spk/db';
import type { AuthenticatedActor } from '../services/authorization.js';

export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 365;
const SESSION_REFRESH_WINDOW_SECONDS = 60 * 60 * 24 * 7;

export interface SessionActor extends AuthenticatedActor {
  activeRole: RoleCode;
}

interface SessionClaims {
  sub: string;
  activeRole: RoleCode;
  iat: number;
  exp: number;
  jti?: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    actor: SessionActor | null;
  }
}

function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('JWT_SECRET_MISSING_OR_TOO_SHORT');
  }
  return secret;
}

function sign(input: string): Buffer {
  return createHmac('sha256', jwtSecret()).update(input).digest();
}

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function safeEqual(left: Buffer, right: Buffer): boolean {
  return left.length === right.length && timingSafeEqual(left, right);
}

export function issueSessionToken(userId: string, activeRole: RoleCode, now = Math.floor(Date.now() / 1000), jti: string = randomUUID()): string {
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({ sub: userId, activeRole, iat: now, exp: now + SESSION_TTL_SECONDS, jti } satisfies SessionClaims);
  const unsigned = header + '.' + payload;
  return unsigned + '.' + sign(unsigned).toString('base64url');
}

function parseCookie(request: FastifyRequest): string | null {
  const cookieHeader = request.headers.cookie;
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === SESSION_COOKIE_NAME) {
      return decodeURIComponent(part.slice(separator + 1).trim());
    }
  }
  return null;
}

function verifySessionToken(token: string): SessionClaims {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('INVALID_SESSION_TOKEN');
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];
  const header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8')) as { alg?: string; typ?: string };
  if (header.alg !== 'HS256' || header.typ !== 'JWT') throw new Error('INVALID_SESSION_ALGORITHM');
  const expected = sign(headerPart + '.' + payloadPart);
  const actual = Buffer.from(signaturePart, 'base64url');
  if (!safeEqual(expected, actual)) throw new Error('INVALID_SESSION_SIGNATURE');
  const claims = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8')) as Partial<SessionClaims>;
  const now = Math.floor(Date.now() / 1000);
  if (typeof claims.sub !== 'string' || !claims.sub ||
      typeof claims.iat !== 'number' || typeof claims.exp !== 'number' ||
      !Number.isInteger(claims.iat) || !Number.isInteger(claims.exp) ||
      claims.exp <= now || claims.iat > now + 60 || claims.exp <= claims.iat ||
      (claims.jti !== undefined && (typeof claims.jti !== 'string' || !claims.jti)) ||
      typeof claims.activeRole !== 'string' ||
      !ROLE_CODES.includes(claims.activeRole as RoleCode)) {
    throw new Error('EXPIRED_OR_INVALID_SESSION_CLAIMS');
  }
  return claims as SessionClaims;
}

export function setSessionCookie(reply: FastifyReply, token: string): void {
  const options = buildSessionCookieOptions(SESSION_TTL_SECONDS);
  reply.header('Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=${options.path}; Max-Age=${options.maxAge}; HttpOnly; Secure; SameSite=Lax`);
}

export function refreshSessionCookie(reply: FastifyReply, request: FastifyRequest, actor: SessionActor): boolean {
  const token = parseCookie(request);
  if (!token) return false;
  const claims = verifySessionToken(token);
  const now = Math.floor(Date.now() / 1000);
  if (claims.exp - now > SESSION_REFRESH_WINDOW_SECONDS) return false;
  setSessionCookie(reply, issueSessionToken(actor.userId, actor.activeRole, now, claims.jti));
  return true;
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.header('Set-Cookie', `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
}

function isMissingRevokedSessionTable(error: unknown): boolean {
  if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'P2021') return false;
  if (!('meta' in error) || !error.meta || typeof error.meta !== 'object' || !('table' in error.meta)) return false;
  return /(?:^|\.)"?RevokedSession"?$/i.test(String(error.meta.table));
}

export async function revokeCurrentSession(db: PrismaClient, request: FastifyRequest): Promise<boolean> {
  const token = parseCookie(request);
  if (!token) return false;
  const claims = verifySessionToken(token);
  if (!claims.jti) return false; // Legacy tokens expire naturally; newly issued tokens are revocable.
  try {
    await db.revokedSession.create({ data: { id: claims.jti, userId: claims.sub } });
    return true;
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return false;
    if (isMissingRevokedSessionTable(error)) return false; // Logout still clears the cookie while the additive migration is pending.
    throw error;
  }
}

export async function authenticateSession(db: PrismaClient, request: FastifyRequest): Promise<SessionActor> {
  const token = parseCookie(request);
  if (!token) throw new Error('UNAUTHENTICATED');
  const claims = verifySessionToken(token);
  if (claims.jti) {
    try {
      const revoked = await db.revokedSession.findUnique({ where: { id: claims.jti }, select: { id: true } });
      if (revoked) throw new Error('SESSION_REVOKED');
    } catch (error) {
      if (!isMissingRevokedSessionTable(error)) throw error;
      request.log.warn({ err: error }, 'RevokedSession table is not migrated yet; temporary compatibility mode is active');
    }
  }
  const user = await db.user.findUnique({
    where: { id: claims.sub },
    select: {
      id: true,
      activeRole: true,
      roles: { select: { role: true }, orderBy: { assignedAt: 'asc' } },
      roleAppointments: {
        where: { status: 'APPROVED', validFrom: { lte: new Date() } },
        select: { role: true, validTo: true },
      },
      memberships: { where: { status: 'ACTIVE' }, select: { id: true }, take: 1 },
      boardTerms: { select: { electedAt: true, termEndsAt: true, endedAt: true } },
      auditCommissionTerms: { select: { electedAt: true, termEndsAt: true, endedAt: true } },
      staffAcknowledgements: {
        where: { OR: [
          { type: 'PDN_POLICY', version: '2026-12-v1' },
          { type: 'CONFIDENTIALITY', version: '2026-12-v1' },
        ] },
        select: { type: true },
      },
    },
  });
  if (!user || (user.roles.length === 0 && user.roleAppointments.length === 0)) throw new Error('UNAUTHENTICATED');
  const reviewedAdminAppointment = await db.roleAppointment.count({ where: { role: 'ADMIN', status: { in: ['APPROVED', 'REVOKED'] } } }) > 0;
  const appointmentRequired = new Set<RoleCode>(['CHAIRMAN', 'BOARD', 'ACCOUNTANT', 'AUDITOR', ...(reviewedAdminAppointment ? ['ADMIN' as RoleCode] : [])]);
  const acceptedDocuments = new Set(user.staffAcknowledgements.map((item) => item.type));
  const staffDocumentsAccepted = acceptedDocuments.has('PDN_POLICY') && acceptedDocuments.has('CONFIDENTIALITY');
  const now = new Date();
  const auditCommissionTermActive = user.auditCommissionTerms.some((term) => isAuditCommissionTermActive(term, now));
  const confirmedRoles = staffDocumentsAccepted
    ? new Set(user.roleAppointments
        .filter((item) => item.role === 'AUDITOR' ? auditCommissionTermActive : item.validTo >= now)
        .map((item) => item.role))
    : new Set<RoleCode>();
  const membershipActive = user.memberships.length > 0;
  const boardTermActive = user.boardTerms.some((term) => isBoardTermActive(term, new Date()));
  // Role rows are retained as assignment history. Current access is derived from
  // active membership, appointment dates and both current personal acknowledgements.
  const persistedRoles = user.roles.map((item) => item.role);
  const appointmentRoles = staffDocumentsAccepted ? user.roleAppointments.map((item) => item.role) : [];
  const assignedRoles = [...new Set([...persistedRoles, ...appointmentRoles])].filter((role) => {
    if (role === 'GARDENER_MEMBER') return membershipActive;
    if (role === 'USER_NON_MEMBER') return !membershipActive;
    if (role === 'BOARD' || role === 'CHAIRMAN') return boardTermActive && (!appointmentRequired.has(role) || confirmedRoles.has(role));
    return !appointmentRequired.has(role) || confirmedRoles.has(role);
  });
  if (assignedRoles.length === 0) throw new Error('UNAUTHENTICATED');
  const activeRole = assignedRoles.includes(claims.activeRole) ? claims.activeRole : assignedRoles[0]!;
  if (user.activeRole !== activeRole) {
    await db.user.update({ where: { id: user.id }, data: { activeRole } });
  }
  return { userId: user.id, roles: assignedRoles, activeRole };
}

export async function tryAuthenticateSession(db: PrismaClient, request: FastifyRequest): Promise<SessionActor | null> {
  try { return await authenticateSession(db, request); } catch { return null; }
}

export function validateLoginPassword(password: string, passwordHash: string): Promise<boolean> {
  // Password hashes are bcrypt; unsupported or malformed hashes fail closed.
  if (!/^\$2[aby]\$\d{2}\$/.test(passwordHash)) return Promise.resolve(false);
  return import('bcryptjs').then((mod) => {
    const compare = mod.compare ?? mod.default?.compare;
    if (typeof compare !== 'function') return false;
    return compare(password, passwordHash);
  });
}
