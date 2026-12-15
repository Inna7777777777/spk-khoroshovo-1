import { timingSafeEqual } from 'node:crypto';
import { appendAuditLog } from '@spk/audit';
import type { PrismaClient } from '@spk/db';

export interface MaxVoluntaryConversationLink {
  chatId: string;
  consentedAt: Date;
  revokedAt: Date | null;
  initiatedByUser: boolean;
}
export interface MaxConversationLinkStore {
  /**
   * Must return a link only after the user explicitly started the binding flow
   * and confirmed that this bot may send them notifications.
   */
  findActiveVoluntaryLink(userId: string): Promise<MaxVoluntaryConversationLink | null>;
}
let linkStore: MaxConversationLinkStore | null = null;

export function configureMaxConversationLinkStore(store: MaxConversationLinkStore): void {
  linkStore = store;
}

export function isMaxBotEnabled(): boolean {
  return process.env.MAX_BOT_ENABLED === 'true';
}

/** Validate the secret supplied by MAX's configured webhook header. */
export function verifyMaxWebhookSecret(providedSecret: string | undefined): boolean {
  const expected = process.env.MAX_WEBHOOK_SECRET;
  if (!expected || !providedSecret) return false;
  const expectedBytes = Buffer.from(expected, 'utf8');
  const providedBytes = Buffer.from(providedSecret, 'utf8');
  return expectedBytes.length === providedBytes.length && timingSafeEqual(expectedBytes, providedBytes);
}

export async function sendMaxAgendaNotification(
  db: PrismaClient,
  input: { userId: string; meetingId: string; subject: string; text: string; idempotencyKey: string },
): Promise<{ status: 'SENT' }> {
  if (!isMaxBotEnabled()) throw new Error('MAX_BOT_DISABLED');
  const token = process.env.MAX_BOT_TOKEN?.trim();
  const baseUrl = process.env.MAX_API_BASE_URL?.trim();
  if (!token || !baseUrl) throw new Error('MAX_BOT_NOT_CONFIGURED');
  if (!linkStore) throw new Error('MAX_VOLUNTARY_LINK_STORE_NOT_CONFIGURED');

  const link = await linkStore.findActiveVoluntaryLink(input.userId);
  if (!link || !link.chatId || !link.initiatedByUser || !(link.consentedAt instanceof Date) || !Number.isFinite(link.consentedAt.getTime()) || link.revokedAt) {
    throw new Error('MAX_USER_HAS_NO_ACTIVE_VOLUNTARY_LINK');
  }

  const base = new URL(baseUrl);
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) throw new Error('MAX_API_BASE_URL_MUST_BE_CLEAN_HTTPS');
  const endpoint = new URL('/messages', base);
  endpoint.searchParams.set('chat_id', link.chatId);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: token,
        'Content-Type': 'application/json',
        'Idempotency-Key': input.idempotencyKey,
      },
      body: JSON.stringify({ text: `**${input.subject}**\n\n${input.text}` }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`MAX_API_REJECTED:${response.status}`);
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
