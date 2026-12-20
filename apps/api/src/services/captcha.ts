import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

type Challenge = { nonce: string; expiresAt: number; answer: string; ip: string };
type CaptchaEnv = Record<string, string | undefined>;
export type CaptchaProvider = 'hmac'|'smartcaptcha'|'turnstile';
const pending = new Map<string, Challenge>();
const requests = new Map<string, { count: number; resetAt: number }>();
const TTL = 5 * 60_000;
const ephemeralSecret = randomBytes(32).toString('hex');
const safeEqual = (a: string, b: string) => { const x=Buffer.from(a); const y=Buffer.from(b); return x.length===y.length && timingSafeEqual(x,y); };

const hasValue = (value: string | undefined): boolean => !!value?.trim();

export function resolveCaptchaConfig(env: CaptchaEnv = process.env): { provider: CaptchaProvider; configured: boolean; siteKey?: string } {
  const requested = env.CAPTCHA_PROVIDER?.trim().toLowerCase();
  const smartSecret = hasValue(env.SMARTCAPTCHA_SERVER_KEY);
  const smartSite = hasValue(env.SMARTCAPTCHA_SITE_KEY);
  const turnstileSecret = hasValue(env.TURNSTILE_SECRET_KEY);
  const turnstileSite = hasValue(env.TURNSTILE_SITE_KEY);
  const smartReady = smartSecret && smartSite;
  const turnstileReady = turnstileSecret && turnstileSite;

  if (requested === 'smartcaptcha') {
    if (!smartReady) throw new Error('CAPTCHA_CONFIGURATION_INVALID');
    return { provider: 'smartcaptcha', configured: true, siteKey: env.SMARTCAPTCHA_SITE_KEY!.trim() };
  }

  if (requested === 'turnstile') {
    if (!turnstileReady) throw new Error('CAPTCHA_CONFIGURATION_INVALID');
    return { provider: 'turnstile', configured: true, siteKey: env.TURNSTILE_SITE_KEY!.trim() };
  }

  if (requested === 'hmac') return { provider: 'hmac', configured: true };

  if (requested) throw new Error('CAPTCHA_CONFIGURATION_INVALID');

  // Automatic selection rejects ambiguous external credentials, even if one pair is incomplete.
  if (smartSecret && turnstileSecret) throw new Error('CAPTCHA_CONFIGURATION_INVALID');
  if (smartReady) return { provider: 'smartcaptcha', configured: true, siteKey: env.SMARTCAPTCHA_SITE_KEY!.trim() };
  if (turnstileReady) return { provider: 'turnstile', configured: true, siteKey: env.TURNSTILE_SITE_KEY!.trim() };
  return { provider: 'hmac', configured: true };
}

export function getCaptchaPublicConfig(env: CaptchaEnv = process.env): { captchaProvider: CaptchaProvider; siteKey?: string } {
  const config = resolveCaptchaConfig(env);
  return { captchaProvider: config.provider, siteKey: config.siteKey };
}

const secret = () => process.env.CAPTCHA_HMAC_SECRET || process.env.JWT_SECRET || ephemeralSecret;
const digest = (value: string) => createHmac('sha256', secret()).update(value).digest('hex');

export function createCaptcha(ip: string, now = Date.now()) {
  for (const [key, item] of pending) if (item.expiresAt <= now) pending.delete(key);
  const a = randomBytes(1)[0]! % 8 + 2, b = randomBytes(1)[0]! % 8 + 2;
  const nonce = randomBytes(24).toString('base64url'), expiresAt = now + TTL;
  const payload = Buffer.from(JSON.stringify({ nonce, expiresAt })).toString('base64url');
  pending.set(nonce, { nonce, expiresAt, answer: String(a + b), ip });
  return { provider: 'hmac' as const, question: `Сколько будет ${a} + ${b}?`, token: payload + '.' + digest(payload), expiresAt: new Date(expiresAt).toISOString() };
}

export async function verifyCaptcha(input: { token?: string; answer?: string; response?: string }, ip: string, now = Date.now()): Promise<boolean> {
  const bucket = requests.get(ip);
  if (bucket && bucket.resetAt > now && bucket.count >= 30) return false;
  if (!bucket || bucket.resetAt <= now) requests.set(ip, { count: 1, resetAt: now + 10 * 60_000 }); else bucket.count++;
  const config = resolveCaptchaConfig();
  if (config.provider === 'smartcaptcha') {
    if (!input.response) return false;
    try {
      const body = new URLSearchParams({ secret: process.env.SMARTCAPTCHA_SERVER_KEY!, token: input.response, ip });
      const response = await fetch('https://smartcaptcha.yandexcloud.net/validate', { method: 'POST', body, signal: AbortSignal.timeout(5000) });
      if (!response.ok) return false;
      const result = await response.json() as { status?: string };
      return result.status === 'ok';
    } catch { return false; }
  }
  if (config.provider === 'turnstile') {
    if (!input.response) return false;
    try {
      const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ secret: process.env.TURNSTILE_SECRET_KEY!, response: input.response, remoteip: ip }), signal: AbortSignal.timeout(5000) });
      if (!response.ok) return false;
      const result = await response.json() as { success?: boolean };
      return result.success === true;
    } catch { return false; }
  }
  if (!input.token || typeof input.answer !== 'string') return false;
  const parts = input.token.split('.');
  if (parts.length !== 2 || !safeEqual(digest(parts[0]!), parts[1]!)) return false;
  let payload: { nonce?: string; expiresAt?: number };
  try { payload = JSON.parse(Buffer.from(parts[0]!, 'base64url').toString('utf8')); } catch { return false; }
  if (!payload.nonce || !payload.expiresAt || payload.expiresAt <= now) return false;
  const challenge = pending.get(payload.nonce); pending.delete(payload.nonce);
  return !!challenge && challenge.expiresAt === payload.expiresAt && challenge.ip === ip && challenge.expiresAt > now && safeEqual(challenge.answer, input.answer.trim());
}

export function captchaProvider() { return resolveCaptchaConfig().provider; }
