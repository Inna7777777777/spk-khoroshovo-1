import { createHmac, timingSafeEqual } from 'node:crypto';

export type MediaMtxPath = 'central' | 'fire';
export type MediaMtxProtocol = 'hls' | 'webrtc';
type MediaMtxClaims = { sub: string; path: MediaMtxPath; aud: 'spk-mediamtx'; exp: number };

function signature(secret: string, payload: string): Buffer {
  return createHmac('sha256', secret).update(payload).digest();
}

export function issueMediaMtxToken(secret: string, userId: string, path: MediaMtxPath, nowMs = Date.now()) {
  if (Buffer.byteLength(secret, 'utf8') < 32) throw new Error('MEDIA_AUTH_SECRET_INVALID');
  if (!userId.trim()) throw new Error('MEDIA_AUTH_USER_REQUIRED');
  const exp = Math.floor(nowMs / 1000) + 600;
  const payload = Buffer.from(JSON.stringify({ sub: userId, path, aud: 'spk-mediamtx', exp } satisfies MediaMtxClaims)).toString('base64url');
  const token = payload + '.' + signature(secret, payload).toString('base64url');
  return { token, expiresAt: new Date(exp * 1000).toISOString() };
}

export function verifyMediaMtxRequest(
  secret: string,
  input: { token?: unknown; action?: unknown; path?: unknown; protocol?: unknown },
  nowMs = Date.now(),
): { ok: true; expiresAt: string } | { ok: false } {
  if (Buffer.byteLength(secret, 'utf8') < 32) return { ok: false };
  if (input.action !== 'read' || !['hls', 'webrtc'].includes(String(input.protocol))) return { ok: false };
  if (input.path !== 'central' && input.path !== 'fire') return { ok: false };
  if (typeof input.token !== 'string') return { ok: false };
  const [payload, encodedSignature, extra] = input.token.split('.');
  if (!payload || !encodedSignature || extra !== undefined) return { ok: false };
  try {
    const supplied = Buffer.from(encodedSignature, 'base64url');
    const expected = signature(secret, payload);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return { ok: false };
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Partial<MediaMtxClaims>;
    if (typeof claims.sub !== 'string' || !claims.sub || claims.aud !== 'spk-mediamtx' || claims.path !== input.path) return { ok: false };
    if (!Number.isInteger(claims.exp) || (claims.exp ?? 0) <= Math.floor(nowMs / 1000)) return { ok: false };
    return { ok: true, expiresAt: new Date((claims.exp as number) * 1000).toISOString() };
  } catch {
    return { ok: false };
  }
}
