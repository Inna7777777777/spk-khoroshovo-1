import { randomBytes } from 'node:crypto';
import type { PrismaClient } from '@spk/db';
import { appendAuditLog } from '@spk/audit';

const TTL_MS = 10 * 60 * 1000;
export class PrismaMessengerBindingStore {
  constructor(private readonly db: PrismaClient) {}
  async createBindingChallenge(userId: string, channel: 'vk' | 'telegram' | 'whatsapp') {
    if (channel !== 'whatsapp') throw new Error('MESSENGER_CHANNEL_NOT_CONFIGURED');
    const payload = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + TTL_MS);
    await this.db.messengerBindingChallenge.create({ data: { userId, channel, payload, expiresAt }, select: { id: true } });
    return { payload, expiresAt };
  }
  async consumeBindingChallenge(channel: 'vk' | 'telegram' | 'whatsapp', payload: string, recipientExternalId: string) {
    if (channel !== 'whatsapp') return null;
    return this.consumeChallenge('whatsapp', payload, recipientExternalId);
  }
  async findActiveLink(userId: string, channel: 'vk' | 'telegram' | 'whatsapp') {
    if (channel !== 'whatsapp') return null;
    const link = await this.db.messengerConversationLink.findUnique({ where: { userId_channel: { userId, channel } } });
    if (!link || link.revokedAt || !link.initiatedByUser) return null;
    return { userId: link.userId, channel: 'whatsapp' as const, recipientExternalId: link.recipientExternalId, consentedAt: link.consentedAt, revokedAt: link.revokedAt, initiatedByUser: true as const };
  }
  async revokeLink(channel: 'vk' | 'telegram' | 'whatsapp', recipientExternalId: string, revokedAt: Date) {
    if (channel !== 'whatsapp') return null;
    const link = await this.db.messengerConversationLink.findFirst({ where: { channel, recipientExternalId, revokedAt: null }, select: { userId: true } });
    if (!link) return null;
    const changed = await this.db.messengerConversationLink.updateMany({ where: { channel, recipientExternalId, revokedAt: null }, data: { revokedAt } });
    return changed.count ? { userId: link.userId } : null;
  }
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
