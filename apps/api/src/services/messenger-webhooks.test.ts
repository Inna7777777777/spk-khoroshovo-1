import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import Fastify from 'fastify';
import { afterEach, describe, it } from 'node:test';
import { handleMessengerWebhook, verifyWhatsAppSubscription, getMessengerBotPublicConfig } from './messenger-webhooks.js';

const names = ['MAX_BOT_ENABLED','MAX_BOT_TOKEN','MAX_BOT_WEBHOOK_SECRET','MAX_BOT_PUBLIC_URL','WHATSAPP_BOT_ENABLED','WHATSAPP_ACCESS_TOKEN','WHATSAPP_PHONE_NUMBER_ID','WHATSAPP_VERIFY_TOKEN','WHATSAPP_APP_SECRET','WHATSAPP_PUBLIC_URL'] as const;
const saved = Object.fromEntries(names.map(key => [key, process.env[key]])) as Record<string, string | undefined>;
afterEach(() => { for (const key of names) { const value = saved[key]; if (value === undefined) delete process.env[key]; else process.env[key] = value; } });

const signature = (secret: string, raw: string) => 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');
const body = JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ id: 'wamid.test-1', from: '15550000000', type: 'image' }] } }] }] });
function dbMock() {
  let calls = 0;
  return {
    db: { idempotencyRecord: { create: async () => { calls += 1; if (calls > 1) throw Object.assign(new Error('duplicate'), { code: 'P2002' }); return { id: 'event' }; } } } as never,
    calls: () => calls,
  };
}

describe('unified messenger webhook security', () => {
  it('keeps both bots disabled and omits public URLs when tokens are empty', () => {
    delete process.env.MAX_BOT_ENABLED; delete process.env.MAX_BOT_TOKEN; process.env.MAX_BOT_PUBLIC_URL = 'https://max.ru/example';
    delete process.env.WHATSAPP_BOT_ENABLED; delete process.env.WHATSAPP_ACCESS_TOKEN; process.env.WHATSAPP_PUBLIC_URL = 'https://wa.me/10000000000';
    assert.deepEqual(getMessengerBotPublicConfig(), [
      { id: 'max', url: null, status: 'not_configured' },
      { id: 'whatsapp', url: null, status: 'not_configured' },
    ]);
  });

  it('rejects a WhatsApp POST with an invalid HMAC signature', async () => {
    process.env.WHATSAPP_BOT_ENABLED = 'true'; process.env.WHATSAPP_APP_SECRET = 'test-secret';
    const { db } = dbMock();
    const result = await handleMessengerWebhook(db, 'whatsapp', { 'x-hub-signature-256': 'sha256=bad' }, body);
    assert.deepEqual(result, { status: 'INVALID_SIGNATURE' });
  });

  it('deduplicates repeated WhatsApp message IDs after signature verification', async () => {
    process.env.WHATSAPP_BOT_ENABLED = 'true'; process.env.WHATSAPP_APP_SECRET = 'test-secret';
    const { db, calls } = dbMock();
    const headers = { 'x-hub-signature-256': signature('test-secret', body) };
    const first = await handleMessengerWebhook(db, 'whatsapp', headers, body);
    const second = await handleMessengerWebhook(db, 'whatsapp', headers, body);
    assert.deepEqual(first, { status: 'IGNORED' });
    assert.deepEqual(second, { status: 'DUPLICATE' });
    assert.equal(calls(), 2);
  });

  it('validates the WhatsApp GET subscription token without exposing it', () => {
    process.env.WHATSAPP_BOT_ENABLED = 'true'; process.env.WHATSAPP_VERIFY_TOKEN = 'verify-me';
    assert.equal(verifyWhatsAppSubscription('subscribe', 'verify-me'), true);
    assert.equal(verifyWhatsAppSubscription('subscribe', 'wrong'), false);
    assert.equal(verifyWhatsAppSubscription('unsubscribe', 'verify-me'), false);
  });

  it('returns safe HTTP statuses for disabled and invalid-signature webhooks via Fastify.inject', async () => {
    const app = Fastify();
    const { db } = dbMock();
    app.post('/api/webhooks/whatsapp', async (request, reply) => {
      const raw = JSON.stringify(request.body ?? {});
      const result = await handleMessengerWebhook(db, 'whatsapp', request.headers, raw);
      if (result.status === 'NOT_CONFIGURED') return reply.code(503).send(result);
      if (result.status === 'INVALID_SIGNATURE') return reply.code(401).send(result);
      return result;
    });
    delete process.env.WHATSAPP_BOT_ENABLED;
    const disabled = await app.inject({ method: 'POST', url: '/api/webhooks/whatsapp', payload: { entry: [] } });
    assert.equal(disabled.statusCode, 503);
    process.env.WHATSAPP_BOT_ENABLED = 'true'; process.env.WHATSAPP_APP_SECRET = 'secret';
    const invalid = await app.inject({ method: 'POST', url: '/api/webhooks/whatsapp', payload: { entry: [] }, headers: { 'x-hub-signature-256': 'sha256=wrong' } });
    assert.equal(invalid.statusCode, 401);
    await app.close();
  });
});
