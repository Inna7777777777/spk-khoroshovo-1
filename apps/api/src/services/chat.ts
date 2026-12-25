import { appendAuditLog } from '@spk/audit';
import type { PrismaClient } from '@spk/db';
import { requirePermission, type AuthenticatedActor } from './authorization.js';

export async function listChannelMessages(db: PrismaClient, actor: AuthenticatedActor, channelSlug = 'general', take = 50) {
  requirePermission(actor, 'chat:use');
  const channel = await db.chatChannel.findUnique({ where: { slug: channelSlug }, select: { id: true, allowedRoles: true } });
  if (!channel || !actor.roles.some((role) => channel.allowedRoles.includes(role))) return [];
  const messages = await db.chatMessage.findMany({ where: { channelId: channel.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: Math.min(Math.max(Math.trunc(take), 1), 100), include: { author: { select: { id: true, fullName: true } } } });
  return messages.reverse().map(message => ({ ...message, mine: message.authorId === actor.userId }));
}

export async function createChannelMessage(db: PrismaClient, actor: AuthenticatedActor, input: { channelSlug?: string; body: string; replyToId?: string | null; forumCategory?: string }) {
  requirePermission(actor, 'chat:write');
  const body = input.body.trim();
  if (!body) throw new Error('MESSAGE_REQUIRED');
  if (body.length > 10000) throw new RangeError('MESSAGE_TOO_LONG');
  return db.$transaction(async (tx) => {
    const channel = await tx.chatChannel.findUnique({ where: { slug: input.channelSlug ?? 'general' } });
    if (!channel || !actor.roles.some((role) => channel.allowedRoles.includes(role))) throw new Error('CHAT_CHANNEL_FORBIDDEN');
    if (input.replyToId) {
      const parent = await tx.chatMessage.findFirst({ where: { id: input.replyToId, channelId: channel.id }, select: { id: true } });
      if (!parent) throw new Error('CHAT_REPLY_NOT_FOUND');
    }
    const message = await tx.chatMessage.create({ data: { channelId: channel.id, authorId: actor.userId, body, replyToId: input.replyToId ?? null, forumCategory: input.forumCategory ?? 'Общие вопросы' }, include: { author: { select: { id: true, fullName: true } } } });
    await appendAuditLog(tx, { actorId: actor.userId, action: 'CHAT_MESSAGE_CREATED', entity: 'ChatMessage', entityId: message.id, meta: { channelSlug: channel.slug } });
    return message;
  });
}

export async function moderateChannelMessage(db: PrismaClient, actor: AuthenticatedActor, messageId: string, pinned: boolean) {
  requirePermission(actor, 'chat:moderate');
  return db.$transaction(async (tx) => {
    const message = await tx.chatMessage.update({ where: { id: messageId }, data: { pinned } });
    await appendAuditLog(tx, { actorId: actor.userId, action: pinned ? 'CHAT_MESSAGE_PINNED' : 'CHAT_MESSAGE_UNPINNED', entity: 'ChatMessage', entityId: message.id });
    return message;
  });
}
