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
  const expected = process.env.MAX_WEBHOOK_SECRET;
  const supplied = Array.isArray(provided) ? provided[0] : provided;
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(supplied, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

function apiConfig(): { token: string; baseUrl: URL } | null {
  if (!isMaxBotEnabled()) return null;
  const token = process.env.MAX_BOT_TOKEN?.trim();
  const rawUrl = process.env.MAX_API_BASE_URL?.trim();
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
};

export async function handleMaxWebhook(
  db: PrismaClient,
  secretHeader: string | string[] | undefined,
  rawUpdate: unknown,
): Promise<{ status: 'PROCESSED' | 'IGNORED' | 'MAX_NOT_CONFIGURED' | 'INVALID_WEBHOOK_SECRET' }> {
  if (!isMaxBotEnabled()) return { status: 'MAX_NOT_CONFIGURED' };
  if (!verifyMaxWebhookSecret(secretHeader)) return { status: 'INVALID_WEBHOOK_SECRET' };
  if (!linkStore) throw new Error('MAX_BINDING_STORE_NOT_CONFIGURED');
  if (!rawUpdate || typeof rawUpdate !== 'object' || Array.isArray(rawUpdate)) throw new Error('MAX_WEBHOOK_BODY_INVALID');
  const update = rawUpdate as MaxWebhookUpdate;
  const chatId = update.chat_id;
  const maxUserId = update.user?.user_id ?? update.user?.id;
  if ((typeof chatId !== 'string' && typeof chatId !== 'number') || (typeof maxUserId !== 'string' && typeof maxUserId !== 'number')) {
    return { status: 'IGNORED' };
  }
  const identity = { chatId: String(chatId), maxUserId: String(maxUserId) };
  if (update.update_type === 'bot_started' && typeof update.payload === 'string' && update.payload.length > 0) {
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
