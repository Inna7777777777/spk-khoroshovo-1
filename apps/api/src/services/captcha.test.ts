import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createCaptcha, verifyCaptcha, resolveCaptchaConfig, getCaptchaPublicConfig } from './captcha.js';

const envKeys = ['CAPTCHA_PROVIDER','SMARTCAPTCHA_SERVER_KEY','SMARTCAPTCHA_SITE_KEY','TURNSTILE_SECRET_KEY','TURNSTILE_SITE_KEY','CAPTCHA_HMAC_SECRET'] as const;
const previous = new Map<string, string | undefined>();
for (const key of envKeys) previous.set(key, process.env[key]);
const originalFetch = globalThis.fetch;
beforeEach(() => { for (const key of envKeys) delete process.env[key]; });
afterEach(() => {
  for (const key of envKeys) { const value = previous.get(key); if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  globalThis.fetch = originalFetch;
});

describe('HMAC captcha', () => {
  it('accepts a correct answer once and rejects an invalid answer and replay', async () => {
    const ip = '192.0.2.10'; const challenge = createCaptcha(ip);
    const match = challenge.question.match(/(\d+) \+ (\d+)/)!;
    const answer = String(Number(match[1]) + Number(match[2]));
    assert.equal(await verifyCaptcha({ token: challenge.token, answer: '0' }, ip), false);
    assert.equal(await verifyCaptcha({ token: challenge.token, answer }, ip), false, 'invalid answer consumes one-time challenge');
    const fresh = createCaptcha(ip); const freshMatch = fresh.question.match(/(\d+) \+ (\d+)/)!;
    const freshAnswer = String(Number(freshMatch[1]) + Number(freshMatch[2]));
    assert.equal(await verifyCaptcha({ token: fresh.token, answer: freshAnswer }, ip), true);
    assert.equal(await verifyCaptcha({ token: fresh.token, answer: freshAnswer }, ip), false);
  });
  it('binds a challenge to the requesting IP', async () => {
    const challenge = createCaptcha('192.0.2.11');
    assert.equal(await verifyCaptcha({ token: challenge.token, answer: '1' }, '192.0.2.12'), false);
  });
  it('rejects tampered and expired challenges', async () => {
    const challenge = createCaptcha('192.0.2.13', 1000);
    assert.equal(await verifyCaptcha({ token: challenge.token + 'x', answer: '1' }, '192.0.2.13', 1001), false);
    const expired = createCaptcha('192.0.2.14', 1000);
    assert.equal(await verifyCaptcha({ token: expired.token, answer: '1' }, '192.0.2.14', 1000 + 5 * 60_000), false);
  });
  it('does not accept an external response in HMAC mode', async () => {
    process.env.CAPTCHA_PROVIDER = 'hmac';
    assert.equal(await verifyCaptcha({ response: 'turnstile-response' }, '192.0.2.15'), false);
  });
});

describe('CAPTCHA provider selection', () => {
  it('uses HMAC when no external provider is fully configured', () => {
    assert.deepEqual(resolveCaptchaConfig({}), { provider: 'hmac', configured: true });
    assert.deepEqual(resolveCaptchaConfig({ CAPTCHA_PROVIDER: 'hmac', SMARTCAPTCHA_SERVER_KEY: 's', TURNSTILE_SECRET_KEY: 't' }), { provider: 'hmac', configured: true });
    assert.deepEqual(resolveCaptchaConfig({ SMARTCAPTCHA_SERVER_KEY: 'partial' }), { provider: 'hmac', configured: true });
    assert.deepEqual(resolveCaptchaConfig({ TURNSTILE_SITE_KEY: 'public-only' }), { provider: 'hmac', configured: true });
  });

  it('requires both SmartCaptcha keys when explicitly selected', () => {
    assert.deepEqual(resolveCaptchaConfig({ CAPTCHA_PROVIDER: 'smartcaptcha', SMARTCAPTCHA_SERVER_KEY: ' secret ', SMARTCAPTCHA_SITE_KEY: ' public ' }), { provider: 'smartcaptcha', configured: true, siteKey: 'public' });
    assert.throws(() => resolveCaptchaConfig({ CAPTCHA_PROVIDER: 'smartcaptcha' }), /CAPTCHA_CONFIGURATION_INVALID/);
    assert.throws(() => resolveCaptchaConfig({ CAPTCHA_PROVIDER: 'smartcaptcha', SMARTCAPTCHA_SERVER_KEY: 'secret' }), /CAPTCHA_CONFIGURATION_INVALID/);
    assert.throws(() => resolveCaptchaConfig({ CAPTCHA_PROVIDER: 'smartcaptcha', SMARTCAPTCHA_SITE_KEY: 'public' }), /CAPTCHA_CONFIGURATION_INVALID/);
  });

  it('requires both Turnstile keys when explicitly selected', () => {
    assert.deepEqual(resolveCaptchaConfig({ CAPTCHA_PROVIDER: 'turnstile', TURNSTILE_SECRET_KEY: ' secret ', TURNSTILE_SITE_KEY: ' public ' }), { provider: 'turnstile', configured: true, siteKey: 'public' });
    assert.throws(() => resolveCaptchaConfig({ CAPTCHA_PROVIDER: 'turnstile' }), /CAPTCHA_CONFIGURATION_INVALID/);
    assert.throws(() => resolveCaptchaConfig({ CAPTCHA_PROVIDER: 'turnstile', TURNSTILE_SECRET_KEY: 'secret' }), /CAPTCHA_CONFIGURATION_INVALID/);
    assert.throws(() => resolveCaptchaConfig({ CAPTCHA_PROVIDER: 'turnstile', TURNSTILE_SITE_KEY: 'public' }), /CAPTCHA_CONFIGURATION_INVALID/);
  });

  it('selects the sole fully configured provider automatically', () => {
    assert.equal(resolveCaptchaConfig({ SMARTCAPTCHA_SERVER_KEY: 'secret', SMARTCAPTCHA_SITE_KEY: 'public' }).provider, 'smartcaptcha');
    assert.equal(resolveCaptchaConfig({ TURNSTILE_SECRET_KEY: 'secret', TURNSTILE_SITE_KEY: 'public' }).provider, 'turnstile');
  });

  it('rejects automatic ambiguity when both external secret keys exist, even if one pair is incomplete', () => {
    assert.throws(() => resolveCaptchaConfig({ SMARTCAPTCHA_SERVER_KEY: 'smart', SMARTCAPTCHA_SITE_KEY: 'smart-public', TURNSTILE_SECRET_KEY: 'turn' }), /CAPTCHA_CONFIGURATION_INVALID/);
    assert.throws(() => resolveCaptchaConfig({ SMARTCAPTCHA_SERVER_KEY: 'smart', TURNSTILE_SECRET_KEY: 'turn', TURNSTILE_SITE_KEY: 'turn-public' }), /CAPTCHA_CONFIGURATION_INVALID/);
  });

  it('rejects unknown provider values', () => {
    assert.throws(() => resolveCaptchaConfig({ CAPTCHA_PROVIDER: 'unknown' }), /CAPTCHA_CONFIGURATION_INVALID/);
  });

  it('publishes the same provider/siteKey pair consumed by RegistrationPanel', () => {
    assert.deepEqual(getCaptchaPublicConfig({ CAPTCHA_PROVIDER: 'smartcaptcha', SMARTCAPTCHA_SERVER_KEY: 'secret', SMARTCAPTCHA_SITE_KEY: 'smart-public' }), { captchaProvider: 'smartcaptcha', siteKey: 'smart-public' });
    assert.deepEqual(getCaptchaPublicConfig({ CAPTCHA_PROVIDER: 'turnstile', TURNSTILE_SECRET_KEY: 'secret', TURNSTILE_SITE_KEY: 'turn-public' }), { captchaProvider: 'turnstile', siteKey: 'turn-public' });
  });
});

describe('external captcha verification is provider-specific', () => {
  it('rejects a Turnstile token when SmartCaptcha is selected', async () => {
    process.env.CAPTCHA_PROVIDER = 'smartcaptcha';
    process.env.SMARTCAPTCHA_SERVER_KEY = 'smart-secret';
    process.env.SMARTCAPTCHA_SITE_KEY = 'smart-public';
    let requested = '';
    globalThis.fetch = (async (input, init) => {
      requested = String(input);
      const body = init?.body as URLSearchParams;
      return new Response(JSON.stringify({ status: body.get('token') === 'smartcaptcha-token' ? 'ok' : 'failed' }), { status: 200 });
    }) as typeof fetch;
    assert.equal(await verifyCaptcha({ response: 'turnstile-token' }, '192.0.2.20'), false);
    assert.match(requested, /smartcaptcha\.yandexcloud\.net/);
  });

  it('rejects a SmartCaptcha token when Turnstile is selected', async () => {
    process.env.CAPTCHA_PROVIDER = 'turnstile';
    process.env.TURNSTILE_SECRET_KEY = 'turn-secret';
    process.env.TURNSTILE_SITE_KEY = 'turn-public';
    let requested = '';
    globalThis.fetch = (async (input, init) => {
      requested = String(input);
      const body = new URLSearchParams(init?.body as URLSearchParams);
      return new Response(JSON.stringify({ success: body.get('response') === 'turnstile-token' }), { status: 200 });
    }) as typeof fetch;
    assert.equal(await verifyCaptcha({ response: 'smartcaptcha-token' }, '192.0.2.21'), false);
    assert.match(requested, /challenges\.cloudflare\.com/);
  });
});
