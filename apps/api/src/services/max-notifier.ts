import { safeMessengerNotice } from './messenger-privacy.js';
import { buildMaxCommandReply } from './max-bot-commands.js';
import { timingSafeEqual } from 'node:crypto';
import { appendAuditLog } from '@spk/audit';
import type { PrismaClient } from '@spk/db';

export interface MaxVoluntaryConversationLink {
  chatId: string;
  maxUserId: string;
  consentedAt: Date;
  revokedAt: Date | null;
  initiatedByUser: true;
}

/**
 * Deployment-injected durable store. It must consume each challenge atomically,
 * bind only the account that created it, and persist links/revocations.
 * An in-memory implementation is deliberately not provided.
 */
export interface MaxConversationLinkStore {
  createBindingChallenge(userId: string): Promise<{ payload: string; expiresAt: Date }>;
  consumeBindingChallenge(payload: string, identity: { chatId: string; maxUserId: string }): Promise<{ userId: string; consentedAt: Date } | null>;
  findActiveVoluntaryLink(userId: string): Promise<MaxVoluntaryConversationLink | null>;
  revokeByMaxIdentity(identity: { chatId: string; maxUserId: string; revokedAt: Date }): Promise<{ userId: string } | null>;
}

let linkStore: MaxConversationLinkStore | null = null;

export function configureMaxConversationLinkStore(store: MaxConversationLinkStore): void {
  linkStore = store;
}

export function isMaxBotEnabled(): boolean {
  return process.env.MAX_BOT_ENABLED === 'true';
}

export function verifyMaxWebhookSecret(provided: string | string[] | undefined): boolean {
  const expected = process.env.MAX_BOT_WEBHOOK_SECRET || process.env.MAX_WEBHOOK_SECRET;
  const supplied = Array.isArray(provided) ? provided[0] : provided;
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(supplied, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

function apiConfig(): { token: string; baseUrl: URL } | null {
  if (!isMaxBotEnabled()) return null;
  const token = process.env.MAX_BOT_TOKEN?.trim();
  const rawUrl = process.env.MAX_API_BASE_URL?.trim() || 'https://platform-api.max.ru';
  if (!token || !rawUrl) return null;
  const baseUrl = new URL(rawUrl);
  if (baseUrl.protocol !== 'https:' || baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) {
    throw new Error('MAX_API_BASE_URL_MUST_BE_CLEAN_HTTPS');
  }
  return { token, baseUrl };
}

export async function createMaxBindingChallenge(
  db: PrismaClient,
  userId: string,
): Promise<{ status: 'CHALLENGE_CREATED'; startPayload: string; expiresAt: string }> {
  if (!isMaxBotEnabled()) throw new Error('MAX_NOT_CONFIGURED');
  if (!linkStore) throw new Error('MAX_BINDING_STORE_NOT_CONFIGURED');
  const challenge = await linkStore.createBindingChallenge(userId);
  if (!challenge.payload || challenge.payload.length > 512 || !(challenge.expiresAt instanceof Date) || !Number.isFinite(challenge.expiresAt.getTime())) {
    throw new Error('MAX_BINDING_CHALLENGE_INVALID');
  }
  await appendAuditLog(db, {
    actorId: userId,
    action: 'MAX_BINDING_CHALLENGE_CREATED',
    entity: 'User',
    entityId: userId,
    meta: { expiresAt: challenge.expiresAt.toISOString() },
  });
  return { status: 'CHALLENGE_CREATED', startPayload: challenge.payload, expiresAt: challenge.expiresAt.toISOString() };
}

type MaxWebhookUpdate = {
  update_type?: unknown;
  chat_id?: unknown;
  user?: { user_id?: unknown; id?: unknown } | null;
  payload?: unknown;
  message?: {
    sender?: { user_id?: unknown } | null;
    recipient?: { chat_id?: unknown } | null;
    body?: { text?: unknown } | null;
    text?: unknown;
  } | null;
};

export async function handleMaxWebhook(
  db: PrismaClient,
  secretHeader: string | string[] | undefined,
  rawUpdate: unknown,
): Promise<{ status: 'PROCESSED' | 'IGNORED' | 'MAX_NOT_CONFIGURED' | 'INVALID_WEBHOOK_SECRET' }> {
  if (!isMaxBotEnabled()) return { status: 'MAX_NOT_CONFIGURED' };
  if (!verifyMaxWebhookSecret(secretHeader)) return { status: 'INVALID_WEBHOOK_SECRET' };
  if (!rawUpdate || typeof rawUpdate !== 'object' || Array.isArray(rawUpdate)) throw new Error('MAX_WEBHOOK_BODY_INVALID');
  const update = rawUpdate as MaxWebhookUpdate;
  const chatId = update.chat_id;
  const maxUserId = update.user?.user_id ?? update.user?.id;
  if (update.update_type === 'bot_started') {
    if ((typeof chatId !== 'string' && typeof chatId !== 'number') ||
        (typeof maxUserId !== 'string' && typeof maxUserId !== 'number') ||
        typeof update.payload !== 'string' || update.payload.length === 0) return { status: 'IGNORED' };
    if (!linkStore) throw new Error('MAX_BINDING_STORE_NOT_CONFIGURED');
    const identity = { chatId: String(chatId), maxUserId: String(maxUserId) };
    const binding = await linkStore.consumeBindingChallenge(update.payload, identity);
    if (!binding) return { status: 'IGNORED' };
    await appendAuditLog(db, {
      actorId: binding.userId,
      action: 'MAX_ACCOUNT_LINKED',
      entity: 'User',
      entityId: binding.userId,
      meta: { chatId: identity.chatId, maxUserId: identity.maxUserId, consentedAt: binding.consentedAt.toISOString(), initiatedByUser: true },
    });
    return { status: 'PROCESSED' };
  }
  if (update.update_type === 'bot_stopped' || update.update_type === 'dialog_removed') {
    if ((typeof chatId !== 'string' && typeof chatId !== 'number') ||
        (typeof maxUserId !== 'string' && typeof maxUserId !== 'number')) return { status: 'IGNORED' };
    if (!linkStore) throw new Error('MAX_BINDING_STORE_NOT_CONFIGURED');
    const identity = { chatId: String(chatId), maxUserId: String(maxUserId) };
    const revoked = await linkStore.revokeByMaxIdentity({ ...identity, revokedAt: new Date() });
    if (revoked) {
      await appendAuditLog(db, {
        actorId: revoked.userId,
        action: 'MAX_ACCOUNT_LINK_REVOKED',
        entity: 'User',
        entityId: revoked.userId,
        meta: { chatId: identity.chatId, maxUserId: identity.maxUserId, reason: update.update_type },
      });
    }
    return { status: revoked ? 'PROCESSED' : 'IGNORED' };
  }
  if (update.update_type === 'message_created') {
    const message = update.message;
    const senderId = message?.sender?.user_id;
    const rawText = message?.body?.text ?? message?.text;
    if ((typeof senderId === 'string' || typeof senderId === 'number') && typeof rawText === 'string') {
      const command = rawText.trim().split(/\s+/, 1)[0] ?? '';
      const normalized = command.toLowerCase().replace(/@[\w.]+$/, '');
      if (['/start', '/help', '/status', '/budget', '/links'].includes(normalized)) {
        let infrastructure: unknown;
        if (normalized === '/status') {
          const section = await db.publicLandingSection.findUnique({ where: { section: 'infrastructure' }, select: { content: true } });
          infrastructure = section?.content ?? null;
        }
        const replyText = buildMaxCommandReply(rawText, { infrastructure, siteUrl: process.env.APP_ORIGIN?.trim() || undefined });
        const config = apiConfig();
        if (!config) return { status: 'IGNORED' };
        const endpoint = new URL('/messages', config.baseUrl);
        const recipientChatId = message?.recipient?.chat_id;
        if ((typeof recipientChatId === 'string' && recipientChatId.trim() !== '' && recipientChatId !== '0') ||
            (typeof recipientChatId === 'number' && recipientChatId > 0)) {
          endpoint.searchParams.set('chat_id', String(recipientChatId));
        } else {
          endpoint.searchParams.set('user_id', String(senderId));
        }
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { Authorization: config.token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: replyText }),
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) throw new Error('MAX_API_REJECTED:' + response.status);
        return { status: 'PROCESSED' };
      }
    }
  }
  return { status: 'IGNORED' };
}

export async function sendMaxAgendaNotification(
  db: PrismaClient,
  input: { userId: string; meetingId: string; subject: string; text: string; idempotencyKey: string },
): Promise<{ status: 'SENT' | 'MAX_NOT_CONFIGURED' }> {
  if (!isMaxBotEnabled()) return { status: 'MAX_NOT_CONFIGURED' };
  const config = apiConfig();
  if (!config || !linkStore) throw new Error('MAX_BOT_NOT_CONFIGURED');
  const link = await linkStore.findActiveVoluntaryLink(input.userId);
  if (!link || !link.chatId || !link.maxUserId || link.initiatedByUser !== true ||
      !(link.consentedAt instanceof Date) || !Number.isFinite(link.consentedAt.getTime()) || link.revokedAt) {
    throw new Error('MAX_USER_HAS_NO_ACTIVE_VOLUNTARY_LINK');
  }
  const safeSubject = safeMessengerNotice(input.subject);
  const safeText = safeMessengerNotice(input.text);
  if (safeSubject === null || safeText === null) throw new Error('MESSENGER_PERSONAL_DATA_BLOCKED');
  const endpoint = new URL('/messages', config.baseUrl);
  endpoint.searchParams.set('chat_id', link.chatId);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: config.token,
        'Content-Type': 'application/json',
        'Idempotency-Key': input.idempotencyKey,
      },
      body: JSON.stringify({ text: '**' + input.subject + '**\n\n' + input.text }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error('MAX_API_REJECTED:' + response.status);
    await appendAuditLog(db, {
      action: 'MAX_AGENDA_NOTIFICATION_SENT',
      entity: 'Meeting',
      entityId: input.meetingId,
      meta: { userId: input.userId, idempotencyKey: input.idempotencyKey, consentedAt: link.consentedAt.toISOString() },
    });
    return { status: 'SENT' };
  } catch (error) {
    await appendAuditLog(db, {
      action: 'MAX_AGENDA_NOTIFICATION_FAILED',
      entity: 'Meeting',
      entityId: input.meetingId,
      meta: { userId: input.userId, idempotencyKey: input.idempotencyKey, reason: error instanceof Error ? error.message : 'MAX_DELIVERY_FAILED' },
    });
    throw error;
  }
}
