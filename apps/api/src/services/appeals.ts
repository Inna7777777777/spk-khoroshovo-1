import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@spk/db';
import { appendAuditLog } from '@spk/audit';
import { hasPermission, type RoleCode } from '@spk/permissions';
import type { AuthenticatedActor } from './authorization.js';

export type AppealRecipient = 'CHAIRMAN' | 'BOARD';
export type AppealStatus = 'OPEN' | 'IN_PROGRESS' | 'ANSWERED' | 'CLOSED';
type Entry = { id: string; authorId: string; body: string; createdAt: string };
type StoredThread = { version: 1; recipient: AppealRecipient; entries: Entry[] };
const PREFIX = '[SPK_APPEAL_V1]';

function assertRecipient(value: string): asserts value is AppealRecipient {
  if (value !== 'CHAIRMAN' && value !== 'BOARD') throw new Error('INVALID_APPEAL_RECIPIENT');
}
function decode(ticket: { subject: string; body: string }): StoredThread {
  if (!ticket.body.startsWith(PREFIX)) throw new Error('APPEAL_THREAD_FORMAT_INVALID');
  const data = JSON.parse(ticket.body.slice(PREFIX.length)) as StoredThread;
  if (data.version !== 1 || !['CHAIRMAN', 'BOARD'].includes(data.recipient) || !Array.isArray(data.entries)) throw new Error('APPEAL_THREAD_FORMAT_INVALID');
  return data;
}
function encode(thread: StoredThread) { return PREFIX + JSON.stringify(thread); }
function canRead(actor: AuthenticatedActor, recipient: AppealRecipient, authorId: string) {
  if (actor.userId === authorId) return true;
  const roles = actor.roles as readonly RoleCode[];
  if (!hasPermission(roles, 'tickets:manage')) return false;
  if (recipient === 'CHAIRMAN') return roles.some((role) => ['CHAIRMAN', 'ADMIN'].includes(role));
  return roles.some((role) => ['BOARD', 'CHAIRMAN', 'ADMIN'].includes(role));
}
async function loadTicket(db: PrismaClient, ticketId: string) {
  const ticket = await db.ticket.findUnique({ where: { id: ticketId } });
  if (!ticket) throw new Error('APPEAL_NOT_FOUND');
  const thread = decode(ticket);
  return { ticket, thread };
}
export async function createAppeal(db: PrismaClient, actor: AuthenticatedActor, input: { recipient: AppealRecipient; subject: string; body: string; consentAccepted?: boolean }, ip?: string) {
  if (!hasPermission(actor.roles, 'tickets:create_own')) throw new Error('FORBIDDEN:tickets:create_own');
  if (input.consentAccepted !== true) throw new Error('PDN_CONSENT_REQUIRED');
  assertRecipient(input.recipient);
  const subject = input.subject.trim(); const body = input.body.trim();
  if (!subject || subject.length > 180 || !body || body.length > 20_000) throw new Error('INVALID_APPEAL_CONTENT');
  const entry: Entry = { id: randomUUID(), authorId: actor.userId, body, createdAt: new Date().toISOString() };
  const thread: StoredThread = { version: 1, recipient: input.recipient, entries: [entry] };
  const ticket = await db.$transaction(async tx => {
    const created = await tx.ticket.create({ data: { authorId: actor.userId, subject: PREFIX + input.recipient + ':' + subject, body: encode(thread), status: 'OPEN' } });
    const acceptedAt = new Date();
    await tx.user.update({ where: { id: actor.userId }, data: { consentAcceptedAt: acceptedAt, consentPolicyVersion: '2026-12-v1', consentSource: 'appeal_form' } });
    await appendAuditLog(tx, { actorId: actor.userId, action: 'PDN_CONSENT_GRANTED', entity: 'User', entityId: actor.userId, meta: { policyVersion: '2026-12-v1', source: 'appeal_form' }, ip });
    await appendAuditLog(tx, { actorId: actor.userId, action: 'APPEAL_CREATED', entity: 'Ticket', entityId: created.id, meta: { recipient: input.recipient }, ip });
    return created;
  });
  return { id: ticket.id, subject, recipient: input.recipient, status: ticket.status, entries: thread.entries };
}
export async function listMyAppeals(db: PrismaClient, actor: AuthenticatedActor) {
  const tickets = await db.ticket.findMany({ where: { authorId: actor.userId }, orderBy: { createdAt: 'desc' } });
  return tickets.filter((ticket) => ticket.body.startsWith(PREFIX)).map((ticket) => {
    const thread = decode(ticket); return { id: ticket.id, subject: ticket.subject.split(':').slice(1).join(':').replace(/^/, ''), recipient: thread.recipient, status: ticket.status, entries: thread.entries, createdAt: ticket.createdAt };
  });
}
export async function getAppeal(db: PrismaClient, actor: AuthenticatedActor, ticketId: string) {
  const { ticket, thread } = await loadTicket(db, ticketId);
  if (!canRead(actor, thread.recipient, ticket.authorId)) throw new Error('FORBIDDEN:appeal_read');
  return { id: ticket.id, subject: ticket.subject.split(':').slice(1).join(':'), recipient: thread.recipient, status: ticket.status, entries: thread.entries, createdAt: ticket.createdAt };
}
export async function replyToAppeal(db: PrismaClient, actor: AuthenticatedActor, ticketId: string, body: string, ip?: string) {
  const { ticket, thread } = await loadTicket(db, ticketId);
  if (!canRead(actor, thread.recipient, ticket.authorId)) throw new Error('FORBIDDEN:appeal_reply');
  if (ticket.status === 'CLOSED') throw new Error('APPEAL_CLOSED');
  const text = body.trim(); if (!text || text.length > 20_000) throw new Error('INVALID_APPEAL_REPLY');
  thread.entries.push({ id: crypto.randomUUID(), authorId: actor.userId, body: text, createdAt: new Date().toISOString() });
  const updated = await db.ticket.update({ where: { id: ticketId }, data: { body: encode(thread), status: actor.userId === ticket.authorId ? ticket.status : 'ANSWERED' } });
  await appendAuditLog(db, { actorId: actor.userId, action: 'APPEAL_REPLIED', entity: 'Ticket', entityId: ticketId, ip });
  if (updated.status !== ticket.status) await appendAuditLog(db, { actorId: actor.userId, action: 'APPEAL_STATUS_CHANGED', entity: 'Ticket', entityId: ticketId, meta: { from: ticket.status, to: updated.status, reason: 'STAFF_REPLY' }, ip });
  return { id: updated.id, status: updated.status, entries: thread.entries };
}
export async function setAppealStatus(db: PrismaClient, actor: AuthenticatedActor, ticketId: string, status: AppealStatus, ip?: string) {
  const { ticket, thread } = await loadTicket(db, ticketId);
  if (actor.userId !== ticket.authorId && !canRead(actor, thread.recipient, ticket.authorId)) throw new Error('FORBIDDEN:appeal_status');
  if (actor.userId === ticket.authorId || !hasPermission(actor.roles, 'tickets:manage')) throw new Error('FORBIDDEN:tickets:manage');
  if (!['OPEN', 'IN_PROGRESS', 'ANSWERED', 'CLOSED'].includes(status)) throw new Error('INVALID_APPEAL_STATUS');
  const updated = await db.ticket.update({ where: { id: ticketId }, data: { status } });
  await appendAuditLog(db, { actorId: actor.userId, action: 'APPEAL_STATUS_CHANGED', entity: 'Ticket', entityId: ticketId, meta: { from: ticket.status, to: status }, ip });
  return { id: updated.id, status: updated.status };
}

export async function listAppealsInbox(db: PrismaClient, actor: AuthenticatedActor) {
  if (!hasPermission(actor.roles, 'tickets:manage')) throw new Error('FORBIDDEN:tickets:manage');
  const tickets = await db.ticket.findMany({ orderBy: { createdAt: 'desc' } });
  return tickets.filter((ticket) => ticket.body.startsWith(PREFIX)).flatMap((ticket) => {
    const thread = decode(ticket);
    if (!canRead(actor, thread.recipient, ticket.authorId)) return [];
    return [{ id: ticket.id, subject: ticket.subject.split(':').slice(1).join(':'), recipient: thread.recipient, status: ticket.status, entries: thread.entries, createdAt: ticket.createdAt }];
  });
}
