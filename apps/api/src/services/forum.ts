import { appendAuditLog } from '@spk/audit';
import type { PrismaClient } from '@spk/db';
import { requirePermission, type AuthenticatedActor } from './authorization.js';
import { hasPermission } from '@spk/permissions';

const CHANNEL = 'general';
const MAX_REPLY_LENGTH = 2000;
export const FORUM_CATEGORIES = [
  'Общие вопросы СПК',
  'Объявления и решения правления',
  'Документы и собрания',
  'Взносы, сметы и платежи',
  'Дороги, сети и инфраструктура',
  'Электроснабжение и счётчики',
  'Вода, отходы и экология',
  'Земля, границы и кадастр',
  'Безопасность и охрана',
  'Благоустройство и общие работы',
  'Садоводство: посадки и уход',
  'Почва, удобрения и компост',
  'Болезни растений и вредители',
  'Урожай, хранение и переработка',
  'Теплицы, полив и инструменты',
  'Соседская помощь и обмен',
  'Предложения и инициативы',
] as const;
export type ForumCategory = typeof FORUM_CATEGORIES[number];
export function normalizeForumCategory(value: unknown): ForumCategory {
  return typeof value === 'string' && (FORUM_CATEGORIES as readonly string[]).includes(value)
    ? value as ForumCategory
    : FORUM_CATEGORIES[0];
}
const safeAuthor = (role: string) => ({ displayName: 'Участник' as const, role });

export async function listForumTopics(db: PrismaClient, actor: AuthenticatedActor | undefined, take = 100) {
  if (actor) requirePermission(actor, 'chat:use');
  const channel = await db.chatChannel.findUnique({ where: { slug: CHANNEL }, select: { id: true, allowedRoles: true } });
  if (!channel || (actor && !actor.roles.some(role => channel.allowedRoles.includes(role)))) return [];
  const topics = await db.chatMessage.findMany({
    where: { channelId: channel.id, replyToId: null },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: Math.min(Math.max(Math.trunc(take) || 100, 1), 100),
    select: {
      id: true, body: true, forumCategory: true, createdAt: true, pinned: true, authorId: true, author: { select: { activeRole: true } },
      forumReplies: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, topicId: true, body: true, createdAt: true, author: { select: { activeRole: true } } } },
      _count: { select: { forumLikes: true } },
      forumLikes: { where: { userId: actor?.userId ?? '__public_reader__' }, select: { id: true }, take: 1 },
    },
  });
  return topics.map(topic => ({
    id: topic.id, body: topic.body, category: normalizeForumCategory(topic.forumCategory), createdAt: topic.createdAt,
    canEdit: !!actor && (topic.authorId === actor.userId || hasPermission(actor.roles, 'chat:moderate')),
    pinned: topic.pinned === true,
    lastActivityAt: topic.forumReplies.at(-1)?.createdAt ?? topic.createdAt,
    author: safeAuthor(topic.author.activeRole),
    repliesCount: topic.forumReplies.length,
    replies: topic.forumReplies.map(reply => ({ id: reply.id, topicId: reply.topicId, body: reply.body, createdAt: reply.createdAt, author: safeAuthor(reply.author.activeRole) })),
    likesCount: topic._count.forumLikes, likedByMe: !!actor && topic.forumLikes.length > 0,
  }));
}

export async function createForumReply(db: PrismaClient, actor: AuthenticatedActor, topicId: string, rawBody: string, ip?: string) {
  requirePermission(actor, 'chat:use');
  const body = typeof rawBody === 'string' ? rawBody.trim() : '';
  if (!body) throw new Error('FORUM_REPLY_REQUIRED');
  if (body.length > MAX_REPLY_LENGTH) throw new RangeError('FORUM_REPLY_TOO_LONG');
  return db.$transaction(async tx => {
    const topic = await tx.chatMessage.findFirst({ where: { id: topicId, replyToId: null, channel: { slug: CHANNEL } }, select: { id: true } });
    if (!topic) throw new Error('FORUM_TOPIC_NOT_FOUND');
    const reply = await tx.forumReply.create({ data: { topicId, authorId: actor.userId, body }, select: { id: true, topicId: true, body: true, createdAt: true, author: { select: { activeRole: true } } } });
    await appendAuditLog(tx, { actorId: actor.userId, action: 'FORUM_REPLY_CREATED', entity: 'ForumReply', entityId: reply.id, meta: { topicId }, ip });
    return { id: reply.id, topicId: reply.topicId, body: reply.body, createdAt: reply.createdAt, author: safeAuthor(reply.author.activeRole) };
  });
}

export async function toggleForumTopicLike(db: PrismaClient, actor: AuthenticatedActor, topicId: string, ip?: string) {
  requirePermission(actor, 'chat:use');
  return db.$transaction(async tx => {
    const topic = await tx.chatMessage.findFirst({ where: { id: topicId, replyToId: null, channel: { slug: CHANNEL } }, select: { id: true } });
    if (!topic) throw new Error('FORUM_TOPIC_NOT_FOUND');
    const existing = await tx.forumTopicLike.findUnique({ where: { topicId_userId: { topicId, userId: actor.userId } }, select: { id: true } });
    if (existing) await tx.forumTopicLike.delete({ where: { id: existing.id } });
    else await tx.forumTopicLike.create({ data: { topicId, userId: actor.userId } });
    const likesCount = await tx.forumTopicLike.count({ where: { topicId } });
    const likedByMe = !existing;
    await appendAuditLog(tx, { actorId: actor.userId, action: likedByMe ? 'FORUM_TOPIC_LIKED' : 'FORUM_TOPIC_UNLIKED', entity: 'ChatMessage', entityId: topicId, meta: { likesCount }, ip });
    return { topicId, likesCount, likedByMe };
  });
}
