import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createCaptcha, verifyCaptcha } from './captcha.js';

describe('HMAC captcha', () => {
  it('accepts a correct answer once and rejects replay', async () => {
    const ip = '192.0.2.10';
    const challenge = createCaptcha(ip);
    const match = challenge.question.match(/(\d+) \+ (\d+)/)!;
    const answer = String(Number(match[1]) + Number(match[2]));
    assert.equal(await verifyCaptcha({ token: challenge.token, answer }, ip), true);
    assert.equal(await verifyCaptcha({ token: challenge.token, answer }, ip), false);
  });
  it('binds a challenge to the requesting IP', async () => {
    const challenge = createCaptcha('192.0.2.11');
    assert.equal(await verifyCaptcha({ token: challenge.token, answer: '1' }, '192.0.2.12'), false);
  });
  it('rejects tampered challenge signatures', async () => {
    const challenge = createCaptcha('192.0.2.13');
    assert.equal(await verifyCaptcha({ token: challenge.token + 'x', answer: '1' }, '192.0.2.13'), false);
  });
});
