import type { PrismaClient } from '@spk/db';

export async function listChannelMessages(db: PrismaClient, channelSlug = 'general', take = 50) {
  const channel = await db.chatChannel.findUnique({ where: { slug: channelSlug }, select: { id: true } });
  if (!channel) return [];
  return db.chatMessage.findMany({
    where: { channelId: channel.id },
    orderBy: { createdAt: 'desc' },
    take: Math.min(Math.max(take, 1), 100),
    include: { author: { select: { id: true, fullName: true } } },
  });
}

export async function createChannelMessage(db: PrismaClient, input: {
  channelSlug?: string;
  authorId: string;
  body: string;
  replyToId?: string | null;
}) {
  const body = input.body.trim();
  if (!body) throw new Error('MESSAGE_REQUIRED');
  if (body.length > 10000) throw new RangeError('MESSAGE_TOO_LONG');
  const channel = await db.chatChannel.findUnique({ where: { slug: input.channelSlug ?? 'general' } });
  if (!channel) throw new Error('CHAT_CHANNEL_NOT_FOUND');
  return db.chatMessage.create({
    data: {
      channelId: channel.id,
      authorId: input.authorId,
      body,
      replyToId: input.replyToId ?? null,
    },
    include: { author: { select: { id: true, fullName: true } } },
  });
}
