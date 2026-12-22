import { safeMessengerNotice } from './messenger-privacy.js';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { appendAuditLog } from '@spk/audit';
import type { PrismaClient } from '@spk/db';
import { sendMaxAgendaNotification } from './max-notifier.js';

export type ExternalMessengerChannel = 'max' | 'vk' | 'telegram' | 'whatsapp';
export type MessengerStatus = 'SENT' | 'NOT_CONFIGURED' | 'NOT_LINKED' | 'FAILED';
export interface MessengerSendResult {
  channel: ExternalMessengerChannel;
  status: MessengerStatus;
  reason?: string;
}
export type MessengerWebhookHeaders = Record<string, string | string[] | undefined>;

export interface MessengerAdapter {
  channel: Exclude<ExternalMessengerChannel, 'max'>;
  isEnabled(): boolean;
  send(recipientExternalId: string, text: string, idempotencyKey: string): Promise<MessengerSendResult>;
  verifyWebhook(headers: MessengerWebhookHeaders, rawBody: string | Buffer): boolean;
}

export interface VoluntaryMessengerLink {
  userId: string;
  channel: Exclude<ExternalMessengerChannel, 'max'>;
  recipientExternalId: string;
  consentedAt: Date;
  revokedAt: Date | null;
  initiatedByUser: true;
}

/**
 * Supply a durable store at application startup. Challenges must be random,
 * short-lived, single-use, and bound to the requesting SPK user and channel.
 * consumeBindingChallenge must atomically consume a valid challenge.
 */
export interface MessengerLinkStore {
  createBindingChallenge(userId: string, channel: Exclude<ExternalMessengerChannel, 'max'>): Promise<{ payload: string; expiresAt: Date }>;
  consumeBindingChallenge(channel: Exclude<ExternalMessengerChannel, 'max'>, payload: string, recipientExternalId: string): Promise<{ userId: string; consentedAt: Date } | null>;
  findActiveLink(userId: string, channel: Exclude<ExternalMessengerChannel, 'max'>): Promise<VoluntaryMessengerLink | null>;
  revokeLink(channel: Exclude<ExternalMessengerChannel, 'max'>, recipientExternalId: string, revokedAt: Date): Promise<{ userId: string } | null>;
}

let runtime: { db: PrismaClient; store: MessengerLinkStore } | null = null;
export function configureMessengerRuntime(db: PrismaClient, store: MessengerLinkStore): void {
  runtime = { db, store };
}

const externalChannels = ['vk', 'telegram', 'whatsapp'] as const;
type ExternalChannel = typeof externalChannels[number];
const isEnabled = (flag: string) => flag === 'WHATSAPP_ENABLED' ? process.env.WHATSAPP_BOT_ENABLED === 'true' || process.env.WHATSAPP_ENABLED === 'true' : process.env[flag] === 'true';

function getHeader(headers: MessengerWebhookHeaders, name: string): string | undefined {
  const value = headers[name.toLowerCase()] ?? headers[name];
  return Array.isArray(value) ? value[0] : value;
}
function safeEqual(expected: string | undefined, supplied: string | undefined): boolean {
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(supplied, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}
function verifyHmac(secret: string | undefined, rawBody: string | Buffer, signature: string | undefined): boolean {
  if (!secret || !signature || !signature.startsWith('sha256=')) return false;
  const expected = Buffer.from('sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex'));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function jsonBody(rawBody: string | Buffer): Record<string, any> | null {
  try {
    const value = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch { return null; }
}
function httpsBase(raw: string | undefined, code: string): URL | null {
  if (!raw) return null;
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error(code);
  return url;
}
async function recordAudit(input: {
  channel: ExternalMessengerChannel; action: string; userId?: string; recipientExternalId?: string;
  idempotencyKey?: string; reason?: string; consentedAt?: Date;
}) {
  if (!runtime) return;
  await appendAuditLog(runtime.db, {
    ...(input.userId ? { actorId: input.userId } : {}),
    action: input.action,
    entity: 'User',
    ...(input.userId ? { entityId: input.userId } : {}),
    meta: {
      channel: input.channel,
      ...(input.recipientExternalId ? { recipientExternalId: input.recipientExternalId } : {}),
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      ...(input.reason ? { reason: input.reason } : {}),
      ...(input.consentedAt ? { consentedAt: input.consentedAt.toISOString() } : {}),
    },
  });
}

function createVkAdapter(): MessengerAdapter {
  return {
    channel: 'vk',
    isEnabled: () => isEnabled('VK_BOT_ENABLED'),
    verifyWebhook: (_headers, rawBody) => {
      const body = jsonBody(rawBody);
      return safeEqual(process.env.VK_CALLBACK_SECRET, typeof body?.secret === 'string' ? body.secret : undefined);
    },
    async send(recipientExternalId, text, idempotencyKey) {
      if (!this.isEnabled()) return { channel: 'vk', status: 'NOT_CONFIGURED' };
      const token = process.env.VK_GROUP_TOKEN?.trim();
      const version = process.env.VK_API_VERSION?.trim();
      if (!token || !version) return { channel: 'vk', status: 'NOT_CONFIGURED' };
      const url = new URL('https://api.vk.com/method/messages.send');
      url.searchParams.set('v', version);
      const randomId = Number.parseInt(createHmac('sha256', 'vk-random-id').update(idempotencyKey).digest('hex').slice(0, 7), 16);
      const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: recipientExternalId, random_id: randomId, message: text }),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('VK_API_REJECTED:' + response.status);
      const payload = await response.json() as { error?: { error_msg?: string } };
      if (payload.error) throw new Error('VK_API_ERROR:' + (payload.error.error_msg ?? 'UNKNOWN'));
      return { channel: 'vk', status: 'SENT' };
    },
  };
}

function createTelegramAdapter(): MessengerAdapter {
  return {
    channel: 'telegram',
    isEnabled: () => isEnabled('TELEGRAM_BOT_ENABLED'),
    verifyWebhook: (headers) => safeEqual(process.env.TELEGRAM_WEBHOOK_SECRET, getHeader(headers, 'x-telegram-bot-api-secret-token')),
    async send(recipientExternalId, text, idempotencyKey) {
      if (!this.isEnabled()) return { channel: 'telegram', status: 'NOT_CONFIGURED' };
      const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
      const rawBase = process.env.TELEGRAM_API_BASE_URL?.trim();
      if (!token || !rawBase) return { channel: 'telegram', status: 'NOT_CONFIGURED' };
      const base = new URL(rawBase.endsWith('/') ? rawBase : rawBase + '/');
      const url = new URL('bot' + encodeURIComponent(token) + '/sendMessage', base);
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({ chat_id: recipientExternalId, text }),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('TELEGRAM_API_REJECTED:' + response.status);
      const payload = await response.json() as { ok?: boolean; description?: string };
      if (!payload.ok) throw new Error('TELEGRAM_API_ERROR:' + (payload.description ?? 'UNKNOWN'));
      return { channel: 'telegram', status: 'SENT' };
    },
  };
}

function createWhatsAppAdapter(): MessengerAdapter {
  return {
    channel: 'whatsapp',
    isEnabled: () => isEnabled('WHATSAPP_ENABLED'),
    verifyWebhook: (headers, rawBody) => verifyHmac(
      process.env.WHATSAPP_APP_SECRET, rawBody, getHeader(headers, 'x-hub-signature-256'),
    ),
    async send(recipientExternalId, text, idempotencyKey) {
      if (!this.isEnabled()) return { channel: 'whatsapp', status: 'NOT_CONFIGURED' };
      const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
      const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
      const base = httpsBase(process.env.WHATSAPP_API_BASE_URL?.trim(), 'WHATSAPP_API_BASE_URL_MUST_BE_CLEAN_HTTPS');
      if (!token || !phoneNumberId || !base) return { channel: 'whatsapp', status: 'NOT_CONFIGURED' };
      const apiBase = new URL(base.toString().endsWith('/') ? base.toString() : base.toString() + '/');
      const url = new URL(encodeURIComponent(phoneNumberId) + '/messages', apiBase);
      const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp', recipient_type: 'individual', to: recipientExternalId,
          type: 'text', text: { body: text },
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('WHATSAPP_API_REJECTED:' + response.status);
      return { channel: 'whatsapp', status: 'SENT' };
    },
  };
}

export const messengerAdapters: Record<ExternalChannel, MessengerAdapter> = {
  vk: createVkAdapter(),
  telegram: createTelegramAdapter(),
  whatsapp: createWhatsAppAdapter(),
};

export async function createMessengerBindingChallenge(
  userId: string, channel: ExternalChannel,
): Promise<{ status: 'CHALLENGE_CREATED'; payload: string; expiresAt: string }> {
  if (!messengerAdapters[channel].isEnabled()) throw new Error('NOT_CONFIGURED');
  if (!runtime) throw new Error('MESSENGER_LINK_STORE_NOT_CONFIGURED');
  const challenge = await runtime.store.createBindingChallenge(userId, channel);
  if (!challenge.payload || challenge.payload.length > 512 || !(challenge.expiresAt instanceof Date) ||
      !Number.isFinite(challenge.expiresAt.getTime()) || challenge.expiresAt.getTime() <= Date.now()) {
    throw new Error('MESSENGER_CHALLENGE_INVALID');
  }
  await recordAudit({ channel, userId, action: 'MESSENGER_BINDING_CHALLENGE_CREATED' });
  return { status: 'CHALLENGE_CREATED', payload: challenge.payload, expiresAt: challenge.expiresAt.toISOString() };
}

/** WhatsApp GET subscription verification is separate from POST HMAC verification. */
export function verifyWhatsAppWebhookChallenge(mode: string | undefined, token: string | undefined): boolean {
  return isEnabled('WHATSAPP_ENABLED') && mode === 'subscribe' &&
    safeEqual(process.env.WHATSAPP_VERIFY_TOKEN || process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN, token);
}
export function getVkConfirmationResponse(): string | null {
  return isEnabled('VK_BOT_ENABLED') ? process.env.VK_CONFIRMATION_CODE ?? null : null;
}

function extractStartEvent(channel: ExternalChannel, rawBody: string | Buffer): { payload: string; recipientExternalId: string } | null {
  const body = jsonBody(rawBody);
  if (!body) return null;
  if (channel === 'vk' && body.type === 'message_new') {
    const message = body.object?.message ?? body.object;
    const payload = message?.payload;
    let challenge: string | undefined;
    if (typeof payload === 'string') {
      try { const parsed = JSON.parse(payload); challenge = parsed.start ?? parsed.payload ?? parsed.challenge; } catch { challenge = payload; }
    } else if (payload && typeof payload === 'object') challenge = payload.start ?? payload.payload ?? payload.challenge;
    const peer = message?.peer_id ?? message?.from_id;
    return typeof challenge === 'string' && (typeof peer === 'string' || typeof peer === 'number')
      ? { payload: challenge, recipientExternalId: String(peer) } : null;
  }
  if (channel === 'telegram') {
    const message = body.message;
    const text = message?.text;
    const match = typeof text === 'string' ? text.match(/^\/start(?:@\w+)?\s+([A-Za-z0-9_-]{1,512})$/) : null;
    const challenge = match?.[1];
    if (!challenge) throw new Error('MESSENGER_START_PAYLOAD_NOT_CONFIGURED');
    const chatId = message?.chat?.id;
    return typeof chatId === 'string' || typeof chatId === 'number'
      ? { payload: challenge, recipientExternalId: String(chatId) } : null;
  }
  if (channel === 'whatsapp') {
    const message = body.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    const text = message?.text?.body;
    const match = typeof text === 'string' ? text.trim().match(/^([A-Za-z0-9_-]{1,512})$/) : null;
    const challenge = match?.[1];
    if (!challenge) throw new Error('MESSENGER_START_PAYLOAD_NOT_CONFIGURED');
    const from = message?.from;
    return typeof from === 'string' || typeof from === 'number'
      ? { payload: challenge, recipientExternalId: String(from) } : null;
  }
  return null;
}

function extractStopEvent(channel: ExternalChannel, rawBody: string | Buffer): string | null {
  const body = jsonBody(rawBody);
  if (!body) return null;
  if (channel === 'vk' && body.type === 'message_new') {
    const message = body.object?.message ?? body.object;
    const peer = message?.peer_id ?? message?.from_id;
    return typeof message?.text === 'string' && /^stop$/i.test(message.text.trim()) &&
      (typeof peer === 'string' || typeof peer === 'number') ? String(peer) : null;
  }
  if (channel === 'telegram') {
    const message = body.message;
    const chatId = message?.chat?.id;
    return typeof message?.text === 'string' && /^\/stop(?:@\w+)?$/i.test(message.text) &&
      (typeof chatId === 'string' || typeof chatId === 'number') ? String(chatId) : null;
  }
  if (channel === 'whatsapp') {
    const message = body.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    return typeof message?.text?.body === 'string' && /^stop$/i.test(message.text.body.trim()) &&
      typeof message.from === 'string' ? message.from : null;
  }
  return null;
}

export async function handleMessengerWebhook(
  channel: ExternalChannel, headers: MessengerWebhookHeaders, rawBody: string | Buffer,
): Promise<{ status: 'PROCESSED' | 'IGNORED' | 'NOT_CONFIGURED' | 'INVALID_SIGNATURE' }> {
  const adapter = messengerAdapters[channel];
  if (!adapter.isEnabled()) return { status: 'NOT_CONFIGURED' };
  if (!adapter.verifyWebhook(headers, rawBody)) {
    await recordAudit({ channel, action: 'MESSENGER_WEBHOOK_REJECTED', reason: 'INVALID_SIGNATURE' });
    return { status: 'INVALID_SIGNATURE' };
  }
  if (!runtime) throw new Error('MESSENGER_LINK_STORE_NOT_CONFIGURED');
  const start = extractStartEvent(channel, rawBody);
  if (start) {
    const binding = await runtime.store.consumeBindingChallenge(channel, start.payload, start.recipientExternalId);
    if (!binding) return { status: 'IGNORED' };
    await recordAudit({
      channel, userId: binding.userId, recipientExternalId: start.recipientExternalId,
      consentedAt: binding.consentedAt, action: 'MESSENGER_ACCOUNT_LINKED',
    });
    return { status: 'PROCESSED' };
  }
  const stoppedRecipient = extractStopEvent(channel, rawBody);
  if (stoppedRecipient) {
    const revoked = await runtime.store.revokeLink(channel, stoppedRecipient, new Date());
    if (revoked) {
      await recordAudit({
        channel, userId: revoked.userId, recipientExternalId: stoppedRecipient,
        action: 'MESSENGER_ACCOUNT_LINK_REVOKED', reason: 'USER_STOPPED',
      });
      return { status: 'PROCESSED' };
    }
  }
  return { status: 'IGNORED' };
}

async function sendExternal(
  userId: string, channel: ExternalChannel, text: string, idempotencyKey: string,
): Promise<MessengerSendResult> {
  const adapter = messengerAdapters[channel];
  if (!adapter.isEnabled()) return { channel, status: 'NOT_CONFIGURED' };
  if (!runtime) return { channel, status: 'NOT_CONFIGURED', reason: 'LINK_STORE_NOT_CONFIGURED' };
  try {
    const link = await runtime.store.findActiveLink(userId, channel);
    if (!link || link.channel !== channel || !link.recipientExternalId || link.initiatedByUser !== true ||
        !(link.consentedAt instanceof Date) || !Number.isFinite(link.consentedAt.getTime()) || link.revokedAt) {
      await recordAudit({ channel, userId, action: 'MESSENGER_NOTICE_REFUSED', reason: 'NO_ACTIVE_VOLUNTARY_LINK' });
      return { channel, status: 'NOT_LINKED' };
    }
    const safeText = safeMessengerNotice(text);\n    if (safeText === null) { await recordAudit({ channel, userId, action: 'MESSENGER_NOTICE_REFUSED', reason: 'PERSONAL_DATA_BLOCKED' }); return { channel, status: 'FAILED', reason: 'PERSONAL_DATA_BLOCKED' }; }\n    const result = await adapter.send(link.recipientExternalId, safeText, idempotencyKey);
    if (result.status === 'SENT') {
      await recordAudit({
        channel, userId, recipientExternalId: link.recipientExternalId, idempotencyKey,
        consentedAt: link.consentedAt, action: 'MESSENGER_NOTICE_SENT',
      });
    }
    return result;
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'MESSENGER_SEND_FAILED';
    await recordAudit({ channel, userId, idempotencyKey, action: 'MESSENGER_NOTICE_FAILED', reason });
    return { channel, status: 'FAILED', reason };
  }
}

export interface FanOutExternalMessengerInput {
  db: PrismaClient;
  userId: string;
  meetingId: string;
  subject: string;
  text: string;
  idempotencyKey: string;
}

export type SendMessageFn = (
  channel: ExternalMessengerChannel,
  input: FanOutExternalMessengerInput,
) => Promise<MessengerSendResult>;

// Retain the previous exported type name for compatibility.
export type FanOutExternalMessengerSend = SendMessageFn;

export async function fanOutExternalMessengers(
  input: {
    db: PrismaClient;
    userId: string;
    meetingId: string;
    subject: string;
    text: string;
    idempotencyKey: string;
    channels?: ExternalMessengerChannel[];
  },
  send: SendMessageFn = async (channel, context) => {
    if (channel === 'max') {
      if (safeMessengerNotice(context.subject) === null || safeMessengerNotice(context.text) === null) return { channel: 'max', status: 'FAILED', reason: 'PERSONAL_DATA_BLOCKED' };
      const result = await sendMaxAgendaNotification(context.db, {
        userId: context.userId,
        meetingId: context.meetingId,
        subject: context.subject,
        text: context.text,
        idempotencyKey: context.idempotencyKey + ':max',
      });
      return { channel: 'max', status: result.status === 'SENT' ? 'SENT' : 'NOT_CONFIGURED' };
    }
    return sendExternal(
      context.userId,
      channel,
      context.subject + '\n\n' + context.text,
      context.idempotencyKey + ':' + channel,
    );
  },
): Promise<MessengerSendResult[]> {
  // Snapshot channels and separate transport context before invoking injected transports.
  const { channels: requestedChannels, ...context } = input;
  const channels = [...(requestedChannels ?? ['max', 'vk', 'telegram', 'whatsapp'])];

  const settled = await Promise.allSettled(
    channels.map((channel): Promise<MessengerSendResult> => {
      try {
        return Promise.resolve(send(channel, context));
      } catch (error) {
        return Promise.reject(error);
      }
    },
    ),
  );

  return channels.map((channel, index): MessengerSendResult => {
    try {
      const result = settled[index];
      if (!result) throw new Error('MESSENGER_CHANNEL_RESULT_MISSING');
      if (result.status === 'rejected') throw result.reason;
      if (!result.value) throw new Error('MESSENGER_CHANNEL_RESULT_MISSING');
      return { ...result.value, channel };
    } catch (error) {
      return {
        channel,
        status: 'FAILED',
        reason: error instanceof Error ? error.message : 'MESSENGER_SEND_FAILED',
      };
    }
  });
}


/** Public bot links contain no credentials. Missing or invalid HTTPS URLs are explicitly not_configured. */
export type PublicMessengerBotId = 'max' | 'whatsapp';
export interface PublicMessengerBotConfig {
  id: PublicMessengerBotId;
  url: string | null;
  status: 'configured' | 'not_configured';
}
function publicHttpsUrl(value: string | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
  } catch { return null; }
}
export function getPublicMessengerBotConfig(): PublicMessengerBotConfig[] {
  const candidates: Array<[PublicMessengerBotId, string | undefined]> = [
    ['max', process.env.MAX_BOT_PUBLIC_URL],
    ['whatsapp', process.env.WHATSAPP_BOT_PUBLIC_URL],
  ];
  return candidates.map(([id, raw]) => {
    const url = publicHttpsUrl(raw);
    return { id, url, status: url ? 'configured' : 'not_configured' };
  });
}
