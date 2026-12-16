import { randomBytes } from 'node:crypto';
import type { PrismaClient } from '@spk/db';
import type { MaxConversationLinkStore, MaxVoluntaryConversationLink } from './max-notifier.js';

const CHALLENGE_TTL_MS = 10 * 60 * 1000;

/** Prisma-backed durable store. Challenge consumption and link creation are atomic. */
export class PrismaMaxConversationLinkStore implements MaxConversationLinkStore {
  constructor(private readonly prisma: PrismaClient) {}

  async createBindingChallenge(userId: string): Promise<{ payload: string; expiresAt: Date }> {
    const payload = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);
    await this.prisma.maxBindingChallenge.create({
      data: { userId, payload, expiresAt },
      select: { id: true },
    });
    return { payload, expiresAt };
  }

  async consumeBindingChallenge(payload: string, identity: { chatId: string; maxUserId: string }): Promise<{ userId: string; consentedAt: Date } | null> {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const challenge = await tx.maxBindingChallenge.findFirst({
        where: { payload, expiresAt: { gt: now }, consumedAt: null },
        select: { id: true, userId: true },
      });
      if (!challenge) return null;
      const claimed = await tx.maxBindingChallenge.updateMany({
        where: { id: challenge.id, expiresAt: { gt: now }, consumedAt: null },
        data: { consumedAt: now },
      });
      if (claimed.count !== 1) return null;
      const link = await tx.maxConversationLink.upsert({
        where: { userId: challenge.userId },
        create: { userId: challenge.userId, chatId: identity.chatId, maxUserId: identity.maxUserId, consentedAt: now, revokedAt: null, initiatedByUser: true },
        update: { chatId: identity.chatId, maxUserId: identity.maxUserId, consentedAt: now, revokedAt: null, initiatedByUser: true },
        select: { consentedAt: true },
      });
      return { userId: challenge.userId, consentedAt: link.consentedAt };
    });
  }

  async findActiveVoluntaryLink(userId: string): Promise<MaxVoluntaryConversationLink | null> {
    const link = await this.prisma.maxConversationLink.findUnique({
      where: { userId },
      select: { chatId: true, maxUserId: true, consentedAt: true, revokedAt: true, initiatedByUser: true },
    });
    if (!link || link.revokedAt !== null || link.initiatedByUser !== true) return null;
    return { chatId: link.chatId, maxUserId: link.maxUserId, consentedAt: link.consentedAt, revokedAt: link.revokedAt, initiatedByUser: true };
  }

  async revokeByMaxIdentity(identity: { chatId: string; maxUserId: string; revokedAt: Date }): Promise<{ userId: string } | null> {
    return this.prisma.$transaction(async (tx) => {
      const link = await tx.maxConversationLink.findFirst({
        where: { chatId: identity.chatId, maxUserId: identity.maxUserId, revokedAt: null },
        select: { id: true, userId: true },
      });
      if (!link) return null;
      const revoked = await tx.maxConversationLink.updateMany({
        where: { id: link.id, revokedAt: null },
        data: { revokedAt: identity.revokedAt },
      });
      return revoked.count === 1 ? { userId: link.userId } : null;
    });
  }
}
