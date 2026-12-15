import { appendAuditLog } from '@spk/audit';
import type { PrismaClient } from '@spk/db';
import type { AuthenticatedActor } from './authorization.js';
import { requirePermission } from './authorization.js';

export type AgendaNoticeChannel = 'cabinet' | 'sms' | 'email';
export interface AgendaNoticeQueue {
  enqueue(input: { channel: AgendaNoticeChannel; meetingId: string; userId: string; recipient: string; subject: string; body: string; idempotencyKey: string }): Promise<void>;
}
export interface SmtpDeliveryAdapter {
  send(input: { host: string; port: number; user: string; password: string; from: string; to: string; subject: string; text: string }): Promise<void>;
}
let smtpAdapter: SmtpDeliveryAdapter | null = null;
export function configureSmtpDelivery(adapter: SmtpDeliveryAdapter) { smtpAdapter = adapter; }

export function validateMeetingNotice(input: { noticeSentAt: Date; startsAt: Date; isExtraordinary: boolean }) {
  const days = (Date.UTC(input.startsAt.getUTCFullYear(), input.startsAt.getUTCMonth(), input.startsAt.getUTCDate()) -
    Date.UTC(input.noticeSentAt.getUTCFullYear(), input.noticeSentAt.getUTCMonth(), input.noticeSentAt.getUTCDate())) / 86_400_000;
  if (!Number.isInteger(days) || days < 0) throw new Error('INVALID_MEETING_NOTICE_DATES');
  if (input.isExtraordinary ? days < 3 : days < 10 || days > 30) throw new Error(input.isExtraordinary ? 'EXTRAORDINARY_NOTICE_MIN_3_DAYS' : 'ORDINARY_NOTICE_MUST_BE_10_TO_30_DAYS');
  return { noticeDays: days, charterClause: input.isExtraordinary ? '10.8' : '10.4' };
}
function configuredChannels(): AgendaNoticeChannel[] {
  const allowed: AgendaNoticeChannel[] = ['cabinet', 'sms', 'email'];
  const configured = (process.env.NOTIFY_CHANNELS ?? 'cabinet,sms,email').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
  if (configured.some((item) => !allowed.includes(item as AgendaNoticeChannel))) throw new Error('INVALID_NOTIFY_CHANNELS');
  return [...new Set(configured as AgendaNoticeChannel[])];
}
export async function queueMeetingAgendaNotice(db: PrismaClient, actor: AuthenticatedActor, meetingId: string, queue: AgendaNoticeQueue, ip?: string) {
  requirePermission(actor, 'meetings:manage');
  const meeting = await db.meeting.findUnique({ where: { id: meetingId }, include: {
    snapshots: { where: { canVote: true }, include: { user: { select: { id: true, phone: true, email: true, fullName: true } } } },
    agendaItems: { orderBy: { orderNo: 'asc' } },
  } });
  if (!meeting) throw new Error('MEETING_NOT_FOUND');
  const timing = validateMeetingNotice(meeting);
  if (meeting.noticeSentAt > new Date()) throw new Error('MEETING_NOTICE_NOT_YET_DUE');
  const agenda = meeting.agendaItems.map((item) => `${item.orderNo}. ${item.question}`).join('\n');
  const recipients = [...new Map(meeting.snapshots.map((snapshot) => [snapshot.userId, snapshot])).values()];
  const channels = configuredChannels();
  const result: Record<AgendaNoticeChannel, { sent: number; failed: number; skipped: number }> = {
    cabinet: { sent: 0, failed: 0, skipped: 0 }, sms: { sent: 0, failed: 0, skipped: 0 }, email: { sent: 0, failed: 0, skipped: 0 },
  };
  const failures: Array<{ userId: string; channel: AgendaNoticeChannel; reason: string }> = [];
  for (const snapshot of recipients) {
    const subject = `Повестка собрания: ${meeting.title}`;
    const text = `Собрание: ${meeting.title}\nНачало: ${meeting.startsAt.toISOString()}\nПовестка:\n${agenda}`;
    for (const channel of channels) {
      const recipient = channel === 'cabinet' ? snapshot.userId : channel === 'sms' ? snapshot.user.phone : snapshot.user.email;
      if (!recipient) { result[channel].skipped++; continue; }
      try {
        await queue.enqueue({ channel, meetingId, userId: snapshot.userId, recipient, subject, body: text, idempotencyKey: `meeting-agenda:${meetingId}:${snapshot.userId}:${channel}` });
        result[channel].sent++;
        await appendAuditLog(db, { actorId: actor.userId, action: 'MEETING_AGENDA_NOTICE_SENT', entity: 'Meeting', entityId: meetingId, meta: { userId: snapshot.userId, channel, recipientMasked: channel === 'sms' ? recipient.slice(-4) : channel === 'email' ? recipient.replace(/^(.).+(@.+)$/, '$1***$2') : 'cabinet' }, ip });
      } catch (error) {
        result[channel].failed++;
        failures.push({ userId: snapshot.userId, channel, reason: error instanceof Error ? error.message : 'DELIVERY_FAILED' });
        await appendAuditLog(db, { actorId: actor.userId, action: 'MEETING_AGENDA_NOTICE_FAILED', entity: 'Meeting', entityId: meetingId, meta: { userId: snapshot.userId, channel, reason: error instanceof Error ? error.message : 'DELIVERY_FAILED' }, ip });
      }
    }
  }
  return { meetingId, recipients: recipients.length, channels: result, failures, ...timing };
}

export async function deliverAgendaNotice(input: { channel: AgendaNoticeChannel; userId: string; recipient: string; subject: string; body: string; idempotencyKey: string }) {
  if (input.channel === 'cabinet') {
    const endpoint = process.env.CABINET_NOTIFY_URL;
    if (!endpoint) throw new Error('CABINET_NOTIFY_NOT_CONFIGURED');
    const response = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': input.idempotencyKey }, body: JSON.stringify(input), signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('CABINET_NOTIFY_REJECTED');
    return;
  }
  if (input.channel === 'sms') {
    const endpoint = process.env.SMS_PROVIDER_URL;
    const key = process.env.SMS_API_KEY;
    if (!endpoint || !key) throw new Error('SMS_PROVIDER_NOT_CONFIGURED');
    const response = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'idempotency-key': input.idempotencyKey }, body: JSON.stringify({ to: input.recipient, text: input.body }), signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('SMS_PROVIDER_REJECTED');
    return;
  }
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 465);
  const user = process.env.SMTP_USER;
  const password = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM;
  if (!host || !Number.isInteger(port) || !user || !password || !from || !smtpAdapter) throw new Error('SMTP_TRANSPORT_NOT_CONFIGURED');
  await smtpAdapter.send({ host, port, user, password, from, to: input.recipient, subject: input.subject, text: input.body });
}

export async function generateMeetingProtocolDraft(db: PrismaClient, actor: AuthenticatedActor, meetingId: string) {
  requirePermission(actor, 'protocols:write');
  const meeting = await db.meeting.findUnique({ where: { id: meetingId }, include: {
    snapshots: true,
    agendaItems: { orderBy: { orderNo: 'asc' }, include: { ballots: true } },
  }});
  if (!meeting) throw new Error('MEETING_NOT_FOUND');
  const eligible = meeting.snapshots.filter((item) => item.canVote);
  const board = meeting.snapshots.filter((item) => item.isBoardMember);
  const eligibleIds = new Set(eligible.map((item) => item.userId));
  const attendedVoters = new Set(meeting.agendaItems.flatMap((item) => item.ballots.map((ballot) => ballot.voterId)).filter((userId) => eligibleIds.has(userId)));
  const attendedBoard = new Set(board.filter((item) => attendedVoters.has(item.userId)).map((item) => item.userId));
  const voterQuorum = eligible.length > 0 && attendedVoters.size / eligible.length > 0.5;
  const boardQuorum = board.length > 0 && attendedBoard.size / board.length >= 0.5;
  const agendaResults = meeting.agendaItems.map((item) => {
    const counts = { FOR: 0, AGAINST: 0, ABSTAIN: 0 };
    for (const ballot of item.ballots) counts[ballot.choice] += 1;
    return { orderNo: item.orderNo, question: item.question, votes: counts, total: item.ballots.length };
  });
  const protocolDeadline = new Date(meeting.endsAt);
  protocolDeadline.setUTCDate(protocolDeadline.getUTCDate() + 14);
  const draft = {
    title: meeting.title, meetingId: meeting.id, form: meeting.form,
    startsAt: meeting.startsAt.toISOString(), endsAt: meeting.endsAt.toISOString(),
    quorum: { eligibleVoters: eligible.length, participatingVoters: attendedVoters.size, voterQuorum, boardMembers: board.length, participatingBoardMembers: attendedBoard.size, boardQuorum, valid: voterQuorum && boardQuorum ? true : null, evidence: 'BALLOTS_ONLY_PROXY_NOT_SIGN_IN_REGISTER', charterClause: '10.2' },
    agendaResults, protocolDeadline: protocolDeadline.toISOString(), storedProtocolDueAt: meeting.protocolDueAt.toISOString(), charterDeadlineClause: '10.6',
    signatures: { chairman: { fullName: '', basis: 'Председатель СПК', signedAt: null }, secretary: { fullName: '', basis: 'Секретарь собрания', signedAt: null } },
    status: 'DRAFT',
  };
  await appendAuditLog(db, { actorId: actor.userId, action: 'MEETING_PROTOCOL_DRAFT_GENERATED', entity: 'Meeting', entityId: meetingId, meta: { protocolDeadline: protocolDeadline.toISOString(), quorumValid: draft.quorum.valid, agendaItems: agendaResults.length } });
  return draft;
}
