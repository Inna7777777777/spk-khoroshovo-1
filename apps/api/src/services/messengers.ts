import { createHmac, timingSafeEqual } from 'node:crypto';
import { appendAuditLog } from '@spk/audit';
import type { PrismaClient } from '@spk/db';

export type MessengerChannel = 'max' | 'vk' | 'telegram' | 'whatsapp';
export type MessengerSendResult = { status: 'SENT' | 'NOT_CONFIGURED' | 'NOT_LINKED' | 'FAILED'; channel: MessengerChannel; reason?: string };
export type WebhookHeaders = Record<string, string | string[] | undefined>;

export interface MessengerAdapter {
  channel: MessengerChannel;
  isEnabled(): boolean;
  send(recipientExternalId: string, text: string, idempotencyKey: string): Promise<MessengerSendResult>;
  verifyWebhook(headers: WebhookHeaders, rawBody: string | Buffer): boolean;
}

export interface VoluntaryMessengerLink {
  userId: string;
  channel: MessengerChannel;
  recipientExternalId: string;
  consentedAt: Date;
  revokedAt: Date | null;
  initiatedByUser: true;
}

/**
 * Deployment-provided durable store. It must persist opt-in links, enforce
 * one-time challenge consumption and never derive a recipient from a phone number.
 */
export interface MessengerLinkStore {
  findActiveLink(userId: string, channel: MessengerChannel): Promise<VoluntaryMessengerLink | null>;
  findUserByExternalRecipient(channel: MessengerChannel, recipientExternalId: string): Promise<string | null>;
  consumeOptInEvent(channel: MessengerChannel, rawBody: string | Buffer): Promise<{ userId: string; recipientExternalId: string; consentedAt: Date } | null>;
}

let runtime: { db: PrismaClient; store: MessengerLinkStore } | null = null;
export function configureMessengerRuntime(db: PrismaClient, store: MessengerLinkStore): void {
  runtime = { db, store };
}

function header(headers: WebhookHeaders, name: string): string | undefined {
  const value = headers[name.toLowerCase()] ?? headers[name];
  return Array.isArray(value) ? value[0] : value;
}
function constantTimeEqual(expected: string | undefined, supplied: string | undefined): boolean {
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(supplied, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}
function hmacValid(secret: string | undefined, rawBody: string | Buffer, signature: string | undefined): boolean {
  if (!secret || !signature || !signature.startsWith('sha256=')) return false;
  const expected = Buffer.from('sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex'));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function enabled(flag: string): boolean { return process.env[flag] === 'true'; }
function cleanHttpsUrl(value: string | undefined, errorCode: string): URL | null {
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error(errorCode);
  return url;
}
async function post(url: URL, headers: Record<string, string>, body: unknown, idempotencyKey: string): Promise<void> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey, ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('PROVIDER_REJECTED:' + response.status);
}

function createMaxAdapter(): MessengerAdapter {
  return {
    channel: 'max',
    isEnabled: () => enabled('MAX_BOT_ENABLED'),
    verifyWebhook: (headers) => constantTimeEqual(process.env.MAX_WEBHOOK_SECRET, header(headers, 'x-max-bot-api-secret')),
    async send(recipientExternalId, text, idempotencyKey) {
      if (!this.isEnabled()) return { status: 'NOT_CONFIGURED', channel: 'max' };
      const token = process.env.MAX_BOT_TOKEN?.trim();
      const base = cleanHttpsUrl(process.env.MAX_API_BASE_URL?.trim(), 'MAX_API_BASE_URL_MUST_BE_CLEAN_HTTPS');
      if (!token || !base) return { status: 'NOT_CONFIGURED', channel: 'max' };
      const url = new URL('/messages', base);
      url.searchParams.set('chat_id', recipientExternalId);
      await post(url, { Authorization: token }, { text }, idempotencyKey);
      return { status: 'SENT', channel: 'max' };
    },
  };
}
function createVkAdapter(): MessengerAdapter {
  return {
    channel: 'vk',
    isEnabled: () => enabled('VK_BOT_ENABLED'),
    verifyWebhook: (_headers, rawBody) => {
      const secret = process.env.VK_CALLBACK_SECRET;
      if (!secret) return false;
      try {
        const parsed = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody) as { secret?: unknown };
        return typeof parsed.secret === 'string' && constantTimeEqual(secret, parsed.secret);
      } catch { return false; }
    },
    async send(recipientExternalId, text, idempotencyKey) {
      if (!this.isEnabled()) return { status: 'NOT_CONFIGURED', channel: 'vk' };
      const token = process.env.VK_GROUP_TOKEN?.trim();
      const version = process.env.VK_API_VERSION?.trim();
      if (!token || !version) return { status: 'NOT_CONFIGURED', channel: 'vk' };
      const url = new URL('https://api.vk.com/method/messages.send');
      url.searchParams.set('v', version);
      const randomId = Number.parseInt(createHmac('sha256', idempotencyKey).digest('hex').slice(0, 7), 16);
      const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({ user_id: recipientExternalId, random_id: randomId, message: text }),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('VK_API_REJECTED:' + response.status);
      const payload = await response.json() as { error?: { error_msg?: string } };
      if (payload.error) throw new Error('VK_API_ERROR:' + (payload.error.error_msg ?? 'UNKNOWN'));
      return { status: 'SENT', channel: 'vk' };
    },
  };
}
function createTelegramAdapter(): MessengerAdapter {
  return {
    channel: 'telegram',
    isEnabled: () => enabled('TELEGRAM_BOT_ENABLED'),
    verifyWebhook: (headers, _rawBody) => constantTimeEqual(process.env.TELEGRAM_WEBHOOK_SECRET, header(headers, 'x-telegram-bot-api-secret-token')),
    async send(recipientExternalId, text, idempotencyKey) {
      if (!this.isEnabled()) return { status: 'NOT_CONFIGURED', channel: 'telegram' };
      const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
      const base = process.env.TELEGRAM_API_BASE_URL?.trim();
      if (!token || !base) return { status: 'NOT_CONFIGURED', channel: 'telegram' };
      const baseUrl = new URL(base.endsWith('/') ? base : base + '/');
      const url = new URL('bot' + encodeURIComponent(token) + '/sendMessage', baseUrl);
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({ chat_id: recipientExternalId, text }),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('TELEGRAM_API_REJECTED:' + response.status);
      const result = await response.json() as { ok?: boolean; description?: string };
      if (result.ok !== true) throw new Error('TELEGRAM_API_ERROR:' + (result.description ?? 'UNKNOWN'));
      return { status: 'SENT', channel: 'telegram' };
    },
  };
}
function createWhatsAppAdapter(): MessengerAdapter {
  return {
    channel: 'whatsapp',
    isEnabled: () => enabled('WHATSAPP_ENABLED'),
    verifyWebhook: (headers, rawBody) => hmacValid(process.env.WHATSAPP_APP_SECRET, rawBody, header(headers, 'x-hub-signature-256')),
    async send(recipientExternalId, text, idempotencyKey) {
      if (!this.isEnabled()) return { status: 'NOT_CONFIGURED', channel: 'whatsapp' };
      const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
      const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
      const base = cleanHttpsUrl(process.env.WHATSAPP_API_BASE_URL?.trim(), 'WHATSAPP_API_BASE_URL_MUST_BE_CLEAN_HTTPS');
      if (!token || !phoneNumberId || !base) return { status: 'NOT_CONFIGURED', channel: 'whatsapp' };
      const baseUrl = new URL(base.toString().endsWith('/') ? base.toString() : base.toString() + '/');
      const url = new URL(encodeURIComponent(phoneNumberId) + '/messages', baseUrl);
      await post(url, { Authorization: 'Bearer ' + token }, { messaging_product: 'whatsapp', recipient_type: 'individual', to: recipientExternalId, type: 'text', text: { body: text } }, idempotencyKey);
      return { status: 'SENT', channel: 'whatsapp' };
    },
  };
}

export function getVkConfirmationResponse(): string | null {
  return enabled('VK_BOT_ENABLED') ? process.env.VK_CONFIRMATION_CODE ?? null : null;
}

/** WhatsApp's GET webhook subscription challenge uses hub.verify_token, not HMAC. */
export function verifyWhatsAppWebhookChallenge(mode: string | undefined, token: string | undefined): boolean {
  return enabled('WHATSAPP_ENABLED') && mode === 'subscribe' &&
    constantTimeEqual(process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN, token);
}

export const messengerAdapters: Record<MessengerChannel, MessengerAdapter> = {
  max: createMaxAdapter(),
  vk: createVkAdapter(),
  telegram: createTelegramAdapter(),
  whatsapp: createWhatsAppAdapter(),
};

export async function recordMessengerWebhook(
  channel: MessengerChannel,
  headers: WebhookHeaders,
  rawBody: string | Buffer,
): Promise<{ status: 'PROCESSED' | 'IGNORED' | 'NOT_CONFIGURED' | 'INVALID_SIGNATURE' }> {
  if (!messengerAdapters[channel].isEnabled()) return { status: 'NOT_CONFIGURED' };
  if (!messengerAdapters[channel].verifyWebhook(headers, rawBody)) {
    if (runtime) await appendAuditLog(runtime.db, { action: 'MESSENGER_WEBHOOK_REJECTED', entity: 'User', entityId: channel, meta: { channel, reason: 'INVALID_SIGNATURE' } });
    return { status: 'INVALID_SIGNATURE' };
  }
  if (!runtime) throw new Error('MESSENGER_LINK_STORE_NOT_CONFIGURED');
  const optIn = await runtime.store.consumeOptInEvent(channel, rawBody);
  if (!optIn) return { status: 'IGNORED' };
  if (!optIn.recipientExternalId || !(optIn.consentedAt instanceof Date) || !Number.isFinite(optIn.consentedAt.getTime())) {
    throw new Error('MESSENGER_OPT_IN_EVENT_INVALID');
  }
  await appendAuditLog(runtime.db, {
    actorId: optIn.userId,
    action: 'MESSENGER_ACCOUNT_LINKED',
    entity: 'User',
    entityId: optIn.userId,
    meta: { channel, recipientExternalId: optIn.recipientExternalId, consentedAt: optIn.consentedAt.toISOString(), initiatedByUser: true },
  });
  return { status: 'PROCESSED' };
}

export async function fanOutMessengerNotices(input: {
  userId: string;
  text: string;
  idempotencyKey: string;
  channels?: MessengerChannel[];
}): Promise<MessengerSendResult[]> {
  if (!runtime) return (input.channels ?? ['max', 'vk', 'telegram', 'whatsapp']).map(channel => ({ status: 'NOT_CONFIGURED', channel, reason: 'LINK_STORE_NOT_CONFIGURED' }));
  const channels = input.channels ?? ['max', 'vk', 'telegram', 'whatsapp'];
  const attempts = channels.map(async (channel): Promise<MessengerSendResult> => {
    const adapter = messengerAdapters[channel];
    if (!adapter.isEnabled()) return { status: 'NOT_CONFIGURED', channel };
    try {
      const link = await runtime!.store.findActiveLink(input.userId, channel);
      if (!link || link.channel !== channel || !link.recipientExternalId || link.initiatedByUser !== true ||
          !(link.consentedAt instanceof Date) || !Number.isFinite(link.consentedAt.getTime()) || link.revokedAt) {
        await appendAuditLog(runtime!.db, {
          actorId: input.userId,
          action: 'MESSENGER_NOTICE_REFUSED',
          entity: 'User',
          entityId: input.userId,
          meta: { channel, idempotencyKey: input.idempotencyKey, reason: 'NO_ACTIVE_VOLUNTARY_LINK' },
        });
        return { status: 'NOT_LINKED', channel };
      }
      const result = await adapter.send(link.recipientExternalId, input.text, input.idempotencyKey + ':' + channel);
      await appendAuditLog(runtime!.db, {
        actorId: input.userId,
        action: result.status === 'SENT' ? 'MESSENGER_NOTICE_SENT' : 'MESSENGER_NOTICE_NOT_CONFIGURED',
        entity: 'User',
        entityId: input.userId,
        meta: { channel, idempotencyKey: input.idempotencyKey, status: result.status },
      });
      return result;
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'MESSENGER_SEND_FAILED';
      await appendAuditLog(runtime!.db, {
        actorId: input.userId,
        action: 'MESSENGER_NOTICE_FAILED',
        entity: 'User',
        entityId: input.userId,
        meta: { channel, idempotencyKey: input.idempotencyKey, reason },
      });
      return { status: 'FAILED', channel, reason };
    }
  });
  const settled = await Promise.allSettled(attempts);
  return settled.map((item, index) => item.status === 'fulfilled'
    ? item.value
    : { status: 'FAILED', channel: channels[index]!, reason: item.reason instanceof Error ? item.reason.message : 'MESSENGER_SEND_FAILED' });
}
