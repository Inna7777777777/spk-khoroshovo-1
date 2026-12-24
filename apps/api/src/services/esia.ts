import { createHash, randomBytes, randomUUID, createPublicKey, verify as verifySignature } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { request as httpsRequest } from 'node:https';
import type { PrismaClient } from '@spk/db';
import { appendAuditLog } from '@spk/audit';
import { ROLE_CODES, type RoleCode } from '@spk/permissions';

type Pending = { state: string; nonce: string; verifier: string; createdAt: number };
const pending = new Map<string, Pending>();
const TTL = 10 * 60_000;
const MAX_PENDING_ESIA_ATTEMPTS = 5_000;

type PendingAttemptStore = Map<string, Pending>;

export function prunePendingEsiaAttempts(
  store: PendingAttemptStore,
  now = Date.now(),
  maxEntries = MAX_PENDING_ESIA_ATTEMPTS,
): void {
  if (!Number.isFinite(now) || !Number.isInteger(maxEntries) || maxEntries < 1) {
    throw new Error('ESIA_PENDING_CAPACITY_INVALID');
  }
  for (const [key, value] of store) {
    if (now < value.createdAt || now - value.createdAt > TTL) store.delete(key);
  }
  while (store.size > maxEntries) {
    const oldestKey = store.keys().next().value as string | undefined;
    if (oldestKey === undefined) break;
    store.delete(oldestKey);
  }
}

function config() {
  return {
    enabled: process.env.ESIA_ENABLED === 'true',
    issuer: process.env.ESIA_ISSUER_URL,
    clientId: process.env.ESIA_CLIENT_ID,
    redirectUri: process.env.ESIA_REDIRECT_URI,
    certPath: process.env.ESIA_CERT_PATH,
    keyPath: process.env.ESIA_KEY_PATH,
  };
}
function required(value: string | undefined, name: string): string {
  if (!value) throw new Error(`ESIA_CONFIGURATION_MISSING:${name}`);
  return value;
}
function b64(value: Buffer): string { return value.toString('base64url'); }
function decodeJwt(token: string): { header: Record<string, unknown>; claims: Record<string, unknown>; signingInput: string; signature: Buffer } {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('ESIA_INVALID_ID_TOKEN');
  return {
    header: JSON.parse(Buffer.from(parts[0]!, 'base64url').toString('utf8')),
    claims: JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')),
    signingInput: parts.slice(0, 2).join('.'),
    signature: Buffer.from(parts[2]!, 'base64url'),
  };
}
async function mtlsPost(url: string, body: URLSearchParams, cert: string, key: string): Promise<Record<string, unknown>> {
  const certPem = await readFile(cert); const keyPem = await readFile(key);
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const req = httpsRequest(target, {
      method: 'POST', cert: certPem, key: keyPem,
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body.toString()) },
      timeout: 12_000,
    }, (res) => {
      let data = ''; res.setEncoding('utf8');
      res.on('data', (chunk: string) => { data += chunk; });
      res.on('end', () => {
        if ((res.statusCode ?? 500) < 200 || (res.statusCode ?? 500) >= 300) return reject(new Error('ESIA_TOKEN_EXCHANGE_FAILED'));
        try { resolve(JSON.parse(data) as Record<string, unknown>); } catch { reject(new Error('ESIA_INVALID_TOKEN_RESPONSE')); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('ESIA_REQUEST_TIMEOUT')));
    req.on('error', reject); req.end(body.toString());
  });
}
async function getJson(url: string): Promise<Record<string, unknown>> {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error('ESIA_DISCOVERY_FAILED');
  return await response.json() as Record<string, unknown>;
}
function assertIdToken(token: string, jwks: Record<string, unknown>, issuer: string, clientId: string, nonce: string) {
  const parsed = decodeJwt(token);
  if (parsed.header.alg !== 'RS256' || typeof parsed.header.kid !== 'string') throw new Error('ESIA_UNSUPPORTED_ID_TOKEN');
  const keys = Array.isArray(jwks.keys) ? jwks.keys as Array<Record<string, unknown>> : [];
  const jwk = keys.find((item) => item.kid === parsed.header.kid && item.kty === 'RSA');
  if (!jwk || typeof jwk.n !== 'string' || typeof jwk.e !== 'string') throw new Error('ESIA_SIGNING_KEY_NOT_FOUND');
  const publicKey = createPublicKey({ key: { kty: 'RSA', n: jwk.n, e: jwk.e }, format: 'jwk' });
  if (!verifySignature('RSA-SHA256', Buffer.from(parsed.signingInput), publicKey, parsed.signature)) throw new Error('ESIA_INVALID_ID_TOKEN_SIGNATURE');
  const claims = parsed.claims; const now = Math.floor(Date.now() / 1000);
  const audience = claims.aud;
  if (claims.iss !== issuer || !(audience === clientId || (Array.isArray(audience) && audience.includes(clientId))) ||
      (Array.isArray(audience) && audience.length > 1 && claims.azp !== clientId) ||
      claims.nonce !== nonce || typeof claims.iat !== 'number' || claims.iat > now + 60 ||
      typeof claims.exp !== 'number' || claims.exp <= now ||
      (typeof claims.nbf === 'number' && claims.nbf > now) ||
      typeof claims.sub !== 'string' || !claims.sub) throw new Error('ESIA_INVALID_ID_TOKEN_CLAIMS');
  return claims;
}

export function esiaStatus() { const cfg = config(); const configured = cfg.enabled && !!cfg.issuer && !!cfg.clientId && !!cfg.redirectUri && !!cfg.certPath && !!cfg.keyPath; return configured ? { status: 'configured' as const, esiaEnabled: true } : { status: 'not_configured' as const, esiaEnabled: false }; }

export async function beginEsiaLogin() {
  const cfg = config();
  if (!cfg.enabled) throw new Error('ESIA_NOT_CONFIGURED');
  const issuer = required(cfg.issuer, 'ESIA_ISSUER_URL');
  const clientId = required(cfg.clientId, 'ESIA_CLIENT_ID');
  required(cfg.redirectUri, 'ESIA_REDIRECT_URI'); required(cfg.certPath, 'ESIA_CERT_PATH'); required(cfg.keyPath, 'ESIA_KEY_PATH');
  const state = b64(randomBytes(32)); const nonce = b64(randomBytes(32)); const verifier = b64(randomBytes(48));
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const metadata = await getJson(new URL('.well-known/openid-configuration', issuer.endsWith('/') ? issuer : issuer + '/').toString());
  if (metadata.issuer !== issuer || typeof metadata.authorization_endpoint !== 'string') throw new Error('ESIA_DISCOVERY_ISSUER_MISMATCH');
  const url = new URL(metadata.authorization_endpoint);
  url.search = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: cfg.redirectUri!,
    scope: 'openid phone', state, nonce, code_challenge: challenge, code_challenge_method: 'S256',
  }).toString();
  // Store only a fully prepared authorization attempt; cap active entries to bound heap use.
  pending.set(state, { state, nonce, verifier, createdAt: Date.now() });
  prunePendingEsiaAttempts(pending);
  return { url: url.toString(), state };
}

export async function completeEsiaLogin(db: PrismaClient, input: { code: string; state: string; ip?: string }) {
  const cfg = config();
  if (!cfg.enabled) throw new Error('ESIA_NOT_CONFIGURED');
  const attempt = pending.get(input.state); pending.delete(input.state);
  if (!attempt || Date.now() - attempt.createdAt > TTL) {
    await appendAuditLog(db, { action: 'ESIA_LOGIN_REJECTED', entity: 'EsiaAuth', meta: { reason: 'STATE_INVALID_OR_EXPIRED' }, ip: input.ip });
    throw new Error('ESIA_STATE_INVALID');
  }
  await appendAuditLog(db, { action: 'ESIA_ACCOUNT_LINK_ATTEMPT', entity: 'EsiaAuth', meta: { subjectReceived: true }, ip: input.ip });
  try {
    const issuer = required(cfg.issuer, 'ESIA_ISSUER_URL'); const clientId = required(cfg.clientId, 'ESIA_CLIENT_ID');
    const metadata = await getJson(new URL('.well-known/openid-configuration', issuer.endsWith('/') ? issuer : issuer + '/').toString());
    if (metadata.issuer !== issuer || typeof metadata.token_endpoint !== 'string' || typeof metadata.jwks_uri !== 'string') throw new Error('ESIA_DISCOVERY_ISSUER_MISMATCH');
    const tokens = await mtlsPost(metadata.token_endpoint, new URLSearchParams({
      grant_type: 'authorization_code', code: input.code, redirect_uri: required(cfg.redirectUri, 'ESIA_REDIRECT_URI'),
      client_id: clientId, code_verifier: attempt.verifier,
    }), required(cfg.certPath, 'ESIA_CERT_PATH'), required(cfg.keyPath, 'ESIA_KEY_PATH'));
    if (typeof tokens.id_token !== 'string') throw new Error('ESIA_ID_TOKEN_REQUIRED');
    const claims = assertIdToken(tokens.id_token, await getJson(metadata.jwks_uri), issuer, clientId, attempt.nonce);
    const phoneClaim = claims.phone_number;
    const verifiedPhone = claims.phone_number_verified === true && typeof phoneClaim === 'string' ? phoneClaim : null;
    if (!verifiedPhone) throw new Error('ESIA_VERIFIED_PHONE_REQUIRED_FOR_ACCOUNT_MATCH');
    const user = await db.user.findUnique({
      where: { phone: verifiedPhone },
      select: { id: true, roles: { select: { role: true }, orderBy: { assignedAt: 'asc' } } },
    });
    if (!user || user.roles.length === 0) throw new Error('ESIA_ACCOUNT_NOT_LINKED');
    const roles = user.roles.map((row) => row.role as RoleCode).filter((role) => ROLE_CODES.includes(role));
    if (!roles.length) throw new Error('ESIA_ACCOUNT_HAS_NO_ASSIGNED_ROLES');
    await appendAuditLog(db, { actorId: user.id, action: 'ESIA_ACCOUNT_LINKED_LOGIN', entity: 'User', entityId: user.id, meta: { esiaSubject: claims.sub }, ip: input.ip });
    return { userId: user.id, roles };
  } catch (error) {
    await appendAuditLog(db, { action: 'ESIA_LOGIN_REJECTED', entity: 'EsiaAuth', meta: { reason: error instanceof Error ? error.message : 'UNKNOWN' }, ip: input.ip });
    throw error;
  }
}

export async function recordEsiaAttempt(db: PrismaClient, action: 'ESIA_LOGIN_STARTED' | 'ESIA_ACCOUNT_LINK_ATTEMPT' | 'ESIA_LOGIN_REJECTED', ip?: string) {
  await appendAuditLog(db, { action, entity: 'EsiaAuth', ip });
}
