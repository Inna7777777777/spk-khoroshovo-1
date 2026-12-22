import { randomUUID, createHash } from 'node:crypto';
import { appendAuditLog } from '@spk/audit';
import type { PrismaClient } from '@spk/db';
import { requirePermission, type AuthenticatedActor } from './authorization.js';
import { readStoredDocument, removeStoredDocument, safeStorageFileName, storageDriver, writeStoredDocument } from './document-storage.js';

const MAX_MESSAGE_LENGTH = 10_000;
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
const ALLOWED_ATTACHMENTS = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'application/pdf', 'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);
const ALLOWED_REACTIONS = new Set(['👍', '❤️', '😂', '🙏', '👀', '🎉']);
function copyToArrayBufferBytes(value: Buffer): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(new ArrayBuffer(value.length));
  copy.set(value);
  return copy;
}
const EXTENSION_MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  pdf: 'application/pdf', txt: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
function attachmentSignatureValid(bytes: Buffer, mimeType: string): boolean {
  if (mimeType === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mimeType === 'image/png') return bytes.subarray(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]));
  if (mimeType === 'image/webp') return bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP';
  if (mimeType === 'image/gif') return ['GIF87a','GIF89a'].includes(bytes.toString('ascii',0,6));
  if (mimeType === 'application/pdf') return bytes.toString('ascii',0,5) === '%PDF-';
  if (mimeType === 'text/plain') { try { new TextDecoder('utf-8',{fatal:true}).decode(bytes); return !bytes.includes(0); } catch { return false; } }
  if (mimeType.startsWith('application/vnd.openxmlformats-officedocument.')) return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  return false;
}

function assertChatAccess(actor: AuthenticatedActor) { requirePermission(actor, 'chat:use'); }
async function requireConversationMember(db: PrismaClient, actor: AuthenticatedActor, conversationId: string) {
  assertChatAccess(actor);
  const member = await db.privateConversationMember.findUnique({
    where: { conversationId_userId: { conversationId, userId: actor.userId } },
    include: { conversation: { select: { id: true, isGroup: true, title: true, createdById: true } } },
  });
  if (!member) throw new Error('PRIVATE_CHAT_NOT_FOUND');
  return member;
}

export async function searchPrivateChatContacts(db: PrismaClient, actor: AuthenticatedActor, query: string) {
  assertChatAccess(actor);
  const needle = query.trim().replace(/[\u0000-\u001f]/g, '').slice(0, 80);
  if (needle.length < 2) return [];
  return db.user.findMany({
    where: { id: { not: actor.userId }, consentAcceptedAt: { not: null }, fullName: { contains: needle, mode: 'insensitive' } },
    select: { id: true, fullName: true },
    orderBy: { fullName: 'asc' },
    take: 20,
  });
}

export async function listPrivateConversations(db: PrismaClient, actor: AuthenticatedActor) {
  assertChatAccess(actor);
  const memberships = await db.privateConversationMember.findMany({
    where: { userId: actor.userId },
    include: {
      conversation: {
        include: {
          members: { include: { user: { select: { id: true, fullName: true } } }, orderBy: { joinedAt: 'asc' } },
          messages: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1, include: { sender: { select: { id: true, fullName: true } } } },
        },
      },
    },
    orderBy: { conversation: { updatedAt: 'desc' } },
    take: 100,
  });
  return Promise.all(memberships.map(async membership => {
    const conversation = membership.conversation;
    const unreadCount = await db.privateMessage.count({
      where: {
        conversationId: conversation.id,
        senderId: { not: actor.userId },
        createdAt: { gt: membership.lastReadAt ?? membership.joinedAt },
        deletedAt: null,
      },
    });
    const last = conversation.messages[0];
    return {
      id: conversation.id,
      title: conversation.title,
      currentUserId: actor.userId,
      myRole: membership.role,
      displayTitle: conversation.isGroup ? (conversation.title || conversation.members.map(member => member.user.fullName).join(', ')) : (conversation.members.find(member => member.user.id !== actor.userId)?.user.fullName ?? 'Личная переписка'),
      isGroup: conversation.isGroup,
      updatedAt: conversation.updatedAt,
      members: conversation.members.map(member => ({ id: member.user.id, fullName: member.user.fullName, role: member.role })),
      lastMessage: last ? { id: last.id, body: last.deletedAt ? 'Сообщение удалено' : last.body, createdAt: last.createdAt, senderId: last.senderId, senderName: last.sender.fullName } : null,
      unreadCount,
    };
  }));
}

export async function createPrivateConversation(db: PrismaClient, actor: AuthenticatedActor, input: { userIds: string[]; title?: string }) {
  assertChatAccess(actor);
  const ids = [...new Set([actor.userId, ...(Array.isArray(input.userIds) ? input.userIds : [])])];
  if (ids.length < 2) throw new Error('PRIVATE_CHAT_MEMBER_REQUIRED');
  if (ids.length > 50) throw new Error('PRIVATE_CHAT_MEMBER_LIMIT');
  const users = await db.user.findMany({ where: { id: { in: ids }, OR: [{ id: actor.userId }, { consentAcceptedAt: { not: null } }] }, select: { id: true } });
  if (users.length !== ids.length) throw new Error('PRIVATE_CHAT_MEMBER_NOT_FOUND');
  const isGroup = ids.length > 2;
  const directKey = isGroup ? null : [...ids].sort().join(':');
  if (directKey) {
    const existing = await db.privateConversation.findUnique({ where: { directKey }, select: { id: true } });
    if (existing) {
      const membership = await db.privateConversationMember.findUnique({ where: { conversationId_userId: { conversationId: existing.id, userId: actor.userId } }, select: { id: true } });
      if (membership) return { id: existing.id, existing: true };
    }
  }
  const conversation = await db.$transaction(async tx => {
    const created = await tx.privateConversation.create({
      data: {
        title: isGroup ? (typeof input.title === 'string' ? input.title.trim().slice(0, 80) || null : null) : null,
        isGroup,
        directKey,
        createdById: actor.userId,
        members: { create: ids.map(userId => ({ userId, role: userId === actor.userId ? 'ADMIN' : 'MEMBER' })) },
      },
      select: { id: true, title: true, isGroup: true },
    });
    await appendAuditLog(tx, { actorId: actor.userId, action: 'PRIVATE_CHAT_CREATED', entity: 'PrivateConversation', entityId: created.id, meta: { isGroup, memberCount: ids.length } });
    return created;
  }).catch(async error => {
    if (directKey && typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
      const existing = await db.privateConversation.findUnique({ where: { directKey }, select: { id: true } });
      if (existing) return { id: existing.id, title: null, isGroup: false };
    }
    throw error;
  });
  return { ...conversation, existing: false };
}

export async function addPrivateConversationMember(db: PrismaClient, actor: AuthenticatedActor, conversationId: string, userId: string) {
  const current = await requireConversationMember(db, actor, conversationId);
  if (typeof userId !== 'string' || !userId.trim() || userId.length > 128) throw new Error('PRIVATE_CHAT_MEMBER_REQUIRED');
  if (!current.conversation.isGroup || current.role !== 'ADMIN') throw new Error('FORBIDDEN:PRIVATE_CHAT_GROUP_ADMIN');
  const user = await db.user.findFirst({ where: { id: userId, consentAcceptedAt: { not: null } }, select: { id: true } });
  if (!user) throw new Error('PRIVATE_CHAT_MEMBER_NOT_FOUND');
  return db.$transaction(async tx => {
    const member = await tx.privateConversationMember.upsert({
      where: { conversationId_userId: { conversationId, userId } },
      create: { conversationId, userId },
      update: {},
      select: { id: true, userId: true, role: true, joinedAt: true },
    });
    await appendAuditLog(tx, { actorId: actor.userId, action: 'PRIVATE_CHAT_MEMBER_ADDED', entity: 'PrivateConversation', entityId: conversationId, meta: { memberId: userId } });
    return member;
  });
}

export async function removePrivateConversationMember(db: PrismaClient, actor: AuthenticatedActor, conversationId: string, userId: string) {
  const current = await requireConversationMember(db, actor, conversationId);
  if (typeof userId !== 'string' || !userId.trim() || userId.length > 128) throw new Error('PRIVATE_CHAT_MEMBER_REQUIRED');
  if (!current.conversation.isGroup || (current.role !== 'ADMIN' && userId !== actor.userId)) throw new Error('FORBIDDEN:PRIVATE_CHAT_GROUP_ADMIN');
  const target = await db.privateConversationMember.findUnique({ where: { conversationId_userId: { conversationId, userId } } });
  if (!target) throw new Error('PRIVATE_CHAT_MEMBER_NOT_FOUND');
  if (target.role === 'ADMIN' && userId !== actor.userId) throw new Error('FORBIDDEN:PRIVATE_CHAT_ADMIN_CANNOT_BE_REMOVED');
  await db.$transaction(async tx => {
    if (target.role === 'ADMIN') {
      const successor = await tx.privateConversationMember.findFirst({ where: { conversationId, userId: { not: userId } }, orderBy: { joinedAt: 'asc' }, select: { id: true } });
      if (successor) await tx.privateConversationMember.update({ where: { id: successor.id }, data: { role: 'ADMIN' } });
    }
    await tx.privateConversationMember.delete({ where: { id: target.id } });
    await appendAuditLog(tx, { actorId: actor.userId, action: 'PRIVATE_CHAT_MEMBER_REMOVED', entity: 'PrivateConversation', entityId: conversationId, meta: { memberId: userId, selfLeave: userId === actor.userId } });
  });
  return { removed: true };
}

export async function listPrivateMessages(db: PrismaClient, actor: AuthenticatedActor, conversationId: string, take = 60) {
  await requireConversationMember(db, actor, conversationId);
  const readerStates = await db.privateConversationMember.findMany({ where: { conversationId }, select: { userId: true, lastReadAt: true } });
  const messages = await db.privateMessage.findMany({
    where: { conversationId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: Math.min(Math.max(Math.trunc(take), 1), 100),
    include: {
      sender: { select: { id: true, fullName: true } },
      attachments: { select: { id: true, fileName: true, mimeType: true, sizeBytes: true, sha256: true, createdAt: true } },
      reactions: { select: { id: true, userId: true, emoji: true } },
      replyTo: { select: { id: true, body: true, deletedAt: true, sender: { select: { fullName: true } } } },
    },
  });
  return messages.reverse().map(message => ({
    id: message.id,
    body: message.deletedAt ? 'Сообщение удалено' : message.body,
    createdAt: message.createdAt,
    editedAt: message.editedAt,
    deleted: Boolean(message.deletedAt),
    editable: message.senderId === actor.userId && !message.deletedAt && Date.now() - message.createdAt.getTime() <= 15 * 60_000,
    mine: message.senderId === actor.userId,
    sender: message.sender,
    replyTo: message.replyTo ? { id: message.replyTo.id, body: message.replyTo.deletedAt ? 'Сообщение удалено' : message.replyTo.body, senderName: message.replyTo.sender.fullName } : null,
    attachments: message.deletedAt ? [] : message.attachments,
    reactions: message.deletedAt ? {} : message.reactions.reduce<Record<string, { count: number; mine: boolean }>>((result, reaction) => {
      const value = result[reaction.emoji] ?? { count: 0, mine: false };
      value.count += 1;
      value.mine ||= reaction.userId === actor.userId;
      result[reaction.emoji] = value;
      return result;
    }, {}),
    readByCount: readerStates.filter(member => member.userId !== message.senderId && member.lastReadAt && member.lastReadAt >= message.createdAt).length,
    recipientCount: Math.max(0, readerStates.length - 1),
  }));
}

export async function createPrivateMessage(db: PrismaClient, actor: AuthenticatedActor, conversationId: string, input: {
  body?: string; replyToId?: string | null;
  attachment?: { fileName: string; mimeType: string; contentBase64: string };
}) {
  await requireConversationMember(db, actor, conversationId);
  const body = (typeof input.body === 'string' ? input.body : '').trim();
  if (body.length > MAX_MESSAGE_LENGTH) throw new Error('MESSAGE_TOO_LONG');
  if (input.replyToId) {
    const parent = await db.privateMessage.findFirst({ where: { id: input.replyToId, conversationId }, select: { id: true } });
    if (!parent) throw new Error('PRIVATE_CHAT_REPLY_NOT_FOUND');
  }
  let file: { fileName: string; mimeType: string; bytes: Buffer; sha256: string; storagePath: string | null; content: Uint8Array<ArrayBuffer> | null } | null = null;
  if (input.attachment) {
    const { fileName, mimeType, contentBase64 } = input.attachment;
    if (typeof fileName !== 'string' || typeof mimeType !== 'string' || typeof contentBase64 !== 'string') throw new Error('PRIVATE_CHAT_ATTACHMENT_TYPE_INVALID');
    const cleanName = safeStorageFileName(fileName || '');
    const extension = cleanName.split('.').pop()?.toLowerCase() ?? '';
    if (!fileName || fileName.length > 180 || !ALLOWED_ATTACHMENTS.has(mimeType) || EXTENSION_MIME[extension] !== mimeType) throw new Error('PRIVATE_CHAT_ATTACHMENT_TYPE_INVALID');
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(contentBase64)) throw new Error('PRIVATE_CHAT_ATTACHMENT_ENCODING_INVALID');
    const bytes = Buffer.from(contentBase64, 'base64');
    if (!bytes.length || bytes.length > MAX_ATTACHMENT_BYTES) throw new Error('PRIVATE_CHAT_ATTACHMENT_SIZE_INVALID');
    if (!attachmentSignatureValid(bytes, mimeType)) throw new Error('PRIVATE_CHAT_ATTACHMENT_SIGNATURE_INVALID');
    const digest = createHash('sha256').update(bytes).digest('hex');
    const driver = storageDriver();
    const storagePath = driver === 'db' ? null : `private-chat/${conversationId}/${randomUUID()}-${cleanName}`;
    if (storagePath) await writeStoredDocument(storagePath, bytes);
    file = { fileName: cleanName, mimeType, bytes, sha256: digest, storagePath, content: driver === 'db' ? copyToArrayBufferBytes(bytes) : null };
  }
  if (!body && !file) throw new Error('MESSAGE_REQUIRED');
  let message;
  try {
    message = await db.$transaction(async tx => {
    const created = await tx.privateMessage.create({
      data: {
        conversationId, senderId: actor.userId, body, replyToId: input.replyToId ?? null,
        ...(file ? { attachments: { create: { uploadedById: actor.userId, fileName: file.fileName, mimeType: file.mimeType, sizeBytes: file.bytes.length, sha256: file.sha256, storagePath: file.storagePath, content: file.content } } } : {}),
      },
      include: { sender: { select: { id: true, fullName: true } }, attachments: { select: { id: true, fileName: true, mimeType: true, sizeBytes: true, sha256: true, createdAt: true } } },
    });
    await tx.privateConversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
    await appendAuditLog(tx, { actorId: actor.userId, action: 'PRIVATE_CHAT_MESSAGE_CREATED', entity: 'PrivateMessage', entityId: created.id, meta: { conversationId, hasAttachment: Boolean(file) } });
    return created;
    });
  } catch (error) {
    if (file?.storagePath && storageDriver() !== 's3') await removeStoredDocument(file.storagePath).catch(() => undefined);
    throw error;
  }
  return { ...message, mine: true };
}

export async function editPrivateMessage(db: PrismaClient, actor: AuthenticatedActor, conversationId: string, messageId: string, bodyInput: string) {
  await requireConversationMember(db, actor, conversationId);
  const body = (typeof bodyInput === 'string' ? bodyInput : '').trim();
  if (!body) throw new Error('MESSAGE_REQUIRED');
  if (body.length > MAX_MESSAGE_LENGTH) throw new Error('MESSAGE_TOO_LONG');
  const existing = await db.privateMessage.findFirst({ where: { id: messageId, conversationId }, select: { id: true, senderId: true, createdAt: true, deletedAt: true } });
  if (!existing) throw new Error('PRIVATE_CHAT_MESSAGE_NOT_FOUND');
  if (existing.senderId !== actor.userId) throw new Error('FORBIDDEN:PRIVATE_CHAT_MESSAGE_EDIT');
  if (existing.deletedAt) throw new Error('PRIVATE_CHAT_MESSAGE_DELETED');
  if (Date.now() - existing.createdAt.getTime() > 15 * 60_000) throw new Error('PRIVATE_CHAT_EDIT_WINDOW_EXPIRED');
  return db.$transaction(async tx => {
    const updated = await tx.privateMessage.update({ where: { id: messageId }, data: { body, editedAt: new Date() }, select: { id: true, body: true, editedAt: true } });
    await appendAuditLog(tx, { actorId: actor.userId, action: 'PRIVATE_CHAT_MESSAGE_EDITED', entity: 'PrivateMessage', entityId: messageId, meta: { conversationId } });
    return updated;
  });
}

export async function softDeletePrivateMessage(db: PrismaClient, actor: AuthenticatedActor, conversationId: string, messageId: string) {
  await requireConversationMember(db, actor, conversationId);
  const existing = await db.privateMessage.findFirst({ where: { id: messageId, conversationId }, select: { id: true, senderId: true, deletedAt: true } });
  if (!existing) throw new Error('PRIVATE_CHAT_MESSAGE_NOT_FOUND');
  if (existing.deletedAt) return { deleted: true };
  if (existing.senderId !== actor.userId) requirePermission(actor, 'chat:moderate');
  return db.$transaction(async tx => {
    const updated = await tx.privateMessage.update({ where: { id: messageId }, data: { deletedAt: new Date() }, select: { id: true, deletedAt: true } });
    await appendAuditLog(tx, { actorId: actor.userId, action: 'PRIVATE_CHAT_MESSAGE_SOFT_DELETED', entity: 'PrivateMessage', entityId: messageId, meta: { conversationId, ownMessage: existing.senderId === actor.userId } });
    return { deleted: Boolean(updated.deletedAt) };
  });
}

export async function markPrivateConversationRead(db: PrismaClient, actor: AuthenticatedActor, conversationId: string) {
  await requireConversationMember(db, actor, conversationId);
  const member = await db.privateConversationMember.update({
    where: { conversationId_userId: { conversationId, userId: actor.userId } },
    data: { lastReadAt: new Date() },
    select: { lastReadAt: true },
  });
  return member;
}

export async function togglePrivateMessageReaction(db: PrismaClient, actor: AuthenticatedActor, conversationId: string, messageId: string, emoji: string) {
  await requireConversationMember(db, actor, conversationId);
  if (!ALLOWED_REACTIONS.has(emoji)) throw new Error('PRIVATE_CHAT_REACTION_INVALID');
  const message = await db.privateMessage.findFirst({ where: { id: messageId, conversationId }, select: { id: true } });
  if (!message) throw new Error('PRIVATE_CHAT_MESSAGE_NOT_FOUND');
  return db.$transaction(async tx => {
    const existing = await tx.privateMessageReaction.findUnique({ where: { messageId_userId_emoji: { messageId, userId: actor.userId, emoji } } });
    if (existing) {
      await tx.privateMessageReaction.delete({ where: { id: existing.id } });
      await appendAuditLog(tx, { actorId: actor.userId, action: 'PRIVATE_CHAT_REACTION_REMOVED', entity: 'PrivateMessage', entityId: messageId, meta: { conversationId, emoji } });
      return { emoji, active: false };
    }
    await tx.privateMessageReaction.create({ data: { messageId, userId: actor.userId, emoji } });
    await appendAuditLog(tx, { actorId: actor.userId, action: 'PRIVATE_CHAT_REACTION_ADDED', entity: 'PrivateMessage', entityId: messageId, meta: { conversationId, emoji } });
    return { emoji, active: true };
  });
}

export async function downloadPrivateMessageAttachment(db: PrismaClient, actor: AuthenticatedActor, conversationId: string, attachmentId: string) {
  await requireConversationMember(db, actor, conversationId);
  const attachment = await db.privateMessageAttachment.findFirst({
    where: { id: attachmentId, message: { conversationId } },
    select: { id: true, fileName: true, mimeType: true, sizeBytes: true, sha256: true, storagePath: true, content: true },
  });
  if (!attachment) throw new Error('PRIVATE_CHAT_ATTACHMENT_NOT_FOUND');
  const bytes = attachment.content ? Buffer.from(attachment.content) : attachment.storagePath ? await readStoredDocument(attachment.storagePath) : null;
  if (!bytes) throw new Error('PRIVATE_CHAT_ATTACHMENT_CONTENT_UNAVAILABLE');
  if (bytes.length !== attachment.sizeBytes || createHash('sha256').update(bytes).digest('hex') !== attachment.sha256) throw new Error('PRIVATE_CHAT_ATTACHMENT_CHECKSUM_MISMATCH');
  await appendAuditLog(db, { actorId: actor.userId, action: 'PRIVATE_CHAT_ATTACHMENT_DOWNLOADED', entity: 'PrivateMessageAttachment', entityId: attachment.id, meta: { conversationId, mimeType: attachment.mimeType, sizeBytes: attachment.sizeBytes } });
  return { fileName: attachment.fileName, mimeType: attachment.mimeType, contentBase64: bytes.toString('base64') };
}
