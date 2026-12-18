import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createCaptcha, verifyCaptcha, resolveCaptchaConfig } from './captcha.js';

const envKeys = ['CAPTCHA_PROVIDER','SMARTCAPTCHA_SERVER_KEY','SMARTCAPTCHA_SITE_KEY','TURNSTILE_SECRET_KEY','TURNSTILE_SITE_KEY','CAPTCHA_HMAC_SECRET'] as const;
const previous = new Map<string, string | undefined>();
for (const key of envKeys) previous.set(key, process.env[key]);
beforeEach(() => { for (const key of envKeys) delete process.env[key]; });
afterEach(() => { for (const key of envKeys) { const value = previous.get(key); if (value === undefined) delete process.env[key]; else process.env[key] = value; } });

describe('HMAC captcha', () => {
  it('accepts a correct answer once and rejects an invalid answer and replay', async () => {
    delete process.env.SMARTCAPTCHA_SERVER_KEY; delete process.env.TURNSTILE_SECRET_KEY; delete process.env.CAPTCHA_PROVIDER;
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
});

describe('external captcha configuration', () => {
  it('uses HMAC when no external keys are available', () => {
    assert.deepEqual(resolveCaptchaConfig({}), { provider: 'hmac', configured: true });
    assert.deepEqual(resolveCaptchaConfig({ CAPTCHA_PROVIDER: 'turnstile' }), { provider: 'hmac', configured: true });
  });
  it('accepts one valid external provider', () => {
    assert.equal(resolveCaptchaConfig({ SMARTCAPTCHA_SERVER_KEY: 'secret', SMARTCAPTCHA_SITE_KEY: 'public' }).provider, 'smartcaptcha');
    assert.equal(resolveCaptchaConfig({ TURNSTILE_SECRET_KEY: 'secret', TURNSTILE_SITE_KEY: 'public' }).provider, 'turnstile');
    assert.equal(resolveCaptchaConfig({ CAPTCHA_PROVIDER: 'turnstile', TURNSTILE_SECRET_KEY: 'secret', TURNSTILE_SITE_KEY: 'public' }).provider, 'turnstile');
  });
  it('rejects conflicting or unknown provider configuration', () => {
    assert.throws(() => resolveCaptchaConfig({ SMARTCAPTCHA_SERVER_KEY: 'a', TURNSTILE_SECRET_KEY: 'b' }), /CAPTCHA_CONFIGURATION_INVALID/);
    assert.throws(() => resolveCaptchaConfig({ CAPTCHA_PROVIDER: 'unknown' }), /CAPTCHA_CONFIGURATION_INVALID/);
    assert.throws(() => resolveCaptchaConfig({ CAPTCHA_PROVIDER: 'smartcaptcha', TURNSTILE_SECRET_KEY: 'b' }), /CAPTCHA_CONFIGURATION_INVALID/);
  });
});
