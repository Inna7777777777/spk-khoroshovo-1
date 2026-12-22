import { randomBytes } from 'node:crypto';
import type { PrismaClient } from '@spk/db';
import { appendAuditLog } from '@spk/audit';

const TTL_MS = 10 * 60 * 1000;
export class PrismaMessengerBindingStore {
  constructor(private readonly db: PrismaClient) {}
  async createChallenge(userId: string, channel: 'whatsapp') {
    const payload = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + TTL_MS);
    await this.db.messengerBindingChallenge.create({ data: { userId, channel, payload, expiresAt }, select: { id: true } });
    await appendAuditLog(this.db, { actorId: userId, action: 'MESSENGER_BINDING_CHALLENGE_CREATED', entity: 'User', entityId: userId, meta: { channel, expiresAt: expiresAt.toISOString() } });
    return { payload, expiresAt: expiresAt.toISOString() };
  }
  async consumeChallenge(channel: 'whatsapp', payload: string, recipientExternalId: string) {
    const now = new Date();
    return this.db.$transaction(async tx => {
      const row = await tx.messengerBindingChallenge.findFirst({ where: { channel, payload, expiresAt: { gt: now }, consumedAt: null }, select: { id: true, userId: true } });
      if (!row) return null;
      const claimed = await tx.messengerBindingChallenge.updateMany({ where: { id: row.id, consumedAt: null, expiresAt: { gt: now } }, data: { consumedAt: now } });
      if (claimed.count !== 1) return null;
      const link = await tx.messengerConversationLink.upsert({
        where: { userId_channel: { userId: row.userId, channel } },
        create: { userId: row.userId, channel, recipientExternalId, consentedAt: now, initiatedByUser: true },
        update: { recipientExternalId, consentedAt: now, revokedAt: null, initiatedByUser: true },
        select: { consentedAt: true },
      });
      return { userId: row.userId, consentedAt: link.consentedAt };
    });
  }
  async revoke(userId: string, channel: 'whatsapp') {
    const now = new Date();
    const changed = await this.db.messengerConversationLink.updateMany({ where: { userId, channel, revokedAt: null }, data: { revokedAt: now } });
    if (changed.count) await appendAuditLog(this.db, { actorId: userId, action: 'MESSENGER_ACCOUNT_LINK_REVOKED', entity: 'User', entityId: userId, meta: { channel, revokedAt: now.toISOString(), source: 'personal_cabinet' } });
    return { revoked: changed.count > 0 };
  }
}
