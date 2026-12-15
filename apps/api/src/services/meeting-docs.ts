import { appendAuditLog } from '@spk/audit';
import { connect as netConnect } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import type { Duplex } from 'node:stream';
import type { PrismaClient } from '@spk/db';
import type { AuthenticatedActor } from './authorization.js';
import { requirePermission } from './authorization.js';
import { fanOutExternalMessengers, messengerAdapters } from './messengers.js';
import { isMaxBotEnabled } from './max-notifier.js';

export type AgendaNoticeChannel = 'cabinet' | 'sms' | 'email' | 'max' | 'vk' | 'telegram' | 'whatsapp';
export interface AgendaNoticeQueue {
  enqueue(input: { channel: AgendaNoticeChannel; channels: AgendaNoticeChannel[]; meetingId: string; userId: string; recipient: string; subject: string; body: string; idempotencyKey: string }): Promise<void>;
}
export interface SmtpDeliveryAdapter {
  send(input: { host: string; port: number; user: string; password: string; from: string; to: string; subject: string; text: string }): Promise<void>;
}
let smtpAdapter: SmtpDeliveryAdapter | null = null;
export function configureSmtpDelivery(adapter: SmtpDeliveryAdapter) { smtpAdapter = adapter; }

function smtpResponse(socket: Duplex): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    const cleanup = () => { socket.off('data', onData); socket.off('error', onError); };
    const onError = (error: Error) => { cleanup(); reject(error); };
    const onData = (chunk: Buffer | string) => {
      data += chunk.toString();
      const lines = data.split(/\r?\n/).filter(Boolean);
      const last = lines[lines.length - 1] ?? '';
      if (/^\d{3} /.test(last)) { cleanup(); resolve(data); }
    };
    socket.on('data', onData);
    socket.once('error', onError);
  });
}
async function smtpCommand(socket: Duplex, command: string, expected: number[]) {
  socket.write(command + '\r\n');
  const response = await smtpResponse(socket);
  const code = Number(response.slice(0, 3));
  if (!expected.includes(code)) throw new Error(`SMTP_REJECTED:${code}`);
  return response;
}
function waitSocketEvent(socket: Duplex, event: 'secureConnect' | 'connect') {
  return new Promise<void>((resolve, reject) => {
    socket.once(event, () => resolve());
    socket.once('error', reject);
  });
}
async function sendSmtpMessage(input: { host: string; port: number; user: string; password: string; from: string; to: string; subject: string; text: string }) {
  if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(input.from) || !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(input.to)) throw new Error('SMTP_EMAIL_ADDRESS_INVALID');
  if (/[\r\n]/.test(input.subject)) throw new Error('SMTP_SUBJECT_INVALID');
  let socket: Duplex;
  if (input.port === 465) {
    const secure = tlsConnect({ host: input.host, port: input.port, servername: input.host });
    const greetingPromise = smtpResponse(secure);
    await waitSocketEvent(secure, 'secureConnect');
    socket = secure;
    const greeting = await greetingPromise;
    if (!greeting.startsWith('220')) throw new Error('SMTP_GREETING_REJECTED');
  } else {
    const plain = netConnect({ host: input.host, port: input.port });
    const greetingPromise = smtpResponse(plain);
    await waitSocketEvent(plain, 'connect');
    const greeting = await greetingPromise;
    if (!greeting.startsWith('220')) throw new Error('SMTP_GREETING_REJECTED');
    socket = plain;
    await smtpCommand(socket, `EHLO ${input.host}`, [250]);
    await smtpCommand(socket, 'STARTTLS', [220]);
    const secure = tlsConnect({ socket: plain as import('node:net').Socket, servername: input.host });
    await waitSocketEvent(secure, 'secureConnect');
    socket = secure;
  }
  await smtpCommand(socket, `EHLO ${input.host}`, [250]);
  await smtpCommand(socket, 'AUTH LOGIN', [334]);
  await smtpCommand(socket, Buffer.from(input.user, 'utf8').toString('base64'), [334]);
  await smtpCommand(socket, Buffer.from(input.password, 'utf8').toString('base64'), [235]);
  await smtpCommand(socket, `MAIL FROM:<${input.from}>`, [250]);
  await smtpCommand(socket, `RCPT TO:<${input.to}>`, [250, 251]);
  await smtpCommand(socket, 'DATA', [354]);
  const subject = `=?UTF-8?B?${Buffer.from(input.subject, 'utf8').toString('base64')}?=`;
  const body = Buffer.from(input.text, 'utf8').toString('base64').match(/.{1,76}/g)?.join('\r\n') ?? '';
  const message = [
    `From: <${input.from}>`, `To: <${input.to}>`, `Subject: ${subject}`,
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64', '', body, '.', '',
  ].join('\r\n');
  await smtpCommand(socket, message, [250]);
  await smtpCommand(socket, 'QUIT', [221]);
  socket.end();
}

export function validateMeetingNotice(input: { noticeSentAt: Date; startsAt: Date; isExtraordinary: boolean }) {
  const days = (Date.UTC(input.startsAt.getUTCFullYear(), input.startsAt.getUTCMonth(), input.startsAt.getUTCDate()) -
    Date.UTC(input.noticeSentAt.getUTCFullYear(), input.noticeSentAt.getUTCMonth(), input.noticeSentAt.getUTCDate())) / 86_400_000;
  if (!Number.isInteger(days) || days < 0) throw new Error('INVALID_MEETING_NOTICE_DATES');
  if (input.isExtraordinary ? days < 3 : days < 10 || days > 30) throw new Error(input.isExtraordinary ? 'EXTRAORDINARY_NOTICE_MIN_3_DAYS' : 'ORDINARY_NOTICE_MUST_BE_10_TO_30_DAYS');
  return { noticeDays: days, charterClause: input.isExtraordinary ? '10.8' : '10.4' };
}
function configuredChannels(): AgendaNoticeChannel[] {
  const channels: AgendaNoticeChannel[] = ['cabinet', 'sms', 'email'];
  if (isMaxBotEnabled()) channels.push('max');
  if (messengerAdapters.vk.isEnabled()) channels.push('vk');
  if (messengerAdapters.telegram.isEnabled()) channels.push('telegram');
  if (messengerAdapters.whatsapp.isEnabled()) channels.push('whatsapp');
  return channels;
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
    cabinet: { sent: 0, failed: 0, skipped: 0 }, sms: { sent: 0, failed: 0, skipped: 0 }, email: { sent: 0, failed: 0, skipped: 0 }, max: { sent: 0, failed: 0, skipped: 0 }, vk: { sent: 0, failed: 0, skipped: 0 }, telegram: { sent: 0, failed: 0, skipped: 0 }, whatsapp: { sent: 0, failed: 0, skipped: 0 },
  };
  const failures: Array<{ userId: string; channel: AgendaNoticeChannel; reason: string }> = [];
  for (const snapshot of recipients) {
    const subject = `Повестка собрания: ${meeting.title}`;
    const text = `Собрание: ${meeting.title}\nНачало: ${meeting.startsAt.toISOString()}\nПовестка:\n${agenda}`;
    for (const channel of channels) {
      const recipient = ['cabinet', 'max', 'vk', 'telegram', 'whatsapp'].includes(channel) ? snapshot.userId : channel === 'sms' ? snapshot.user.phone : snapshot.user.email;
      if (!recipient) { result[channel].skipped++; continue; }
      try {
        await queue.enqueue({ channel, channels, meetingId, userId: snapshot.userId, recipient, subject, body: text, idempotencyKey: `meeting-agenda:${meetingId}:${snapshot.userId}:${channel}` });
        result[channel].sent++;
        await appendAuditLog(db, { actorId: actor.userId, action: 'MEETING_AGENDA_NOTICE_SENT', entity: 'Meeting', entityId: meetingId, meta: { userId: snapshot.userId, channel, recipientMasked: channel === 'sms' ? recipient.slice(-4) : channel === 'email' ? recipient.replace(/^(.).+(@.+)$/, '$1***$2') : ['max', 'vk', 'telegram', 'whatsapp'].includes(channel) ? 'voluntary-link' : 'cabinet' }, ip });
      } catch (error) {
        result[channel].failed++;
        failures.push({ userId: snapshot.userId, channel, reason: error instanceof Error ? error.message : 'DELIVERY_FAILED' });
        await appendAuditLog(db, { actorId: actor.userId, action: 'MEETING_AGENDA_NOTICE_FAILED', entity: 'Meeting', entityId: meetingId, meta: { userId: snapshot.userId, channel, reason: error instanceof Error ? error.message : 'DELIVERY_FAILED' }, ip });
      }
    }
  }
  return { meetingId, recipients: recipients.length, channels: result, failures, ...timing };
}

export async function deliverAgendaNotice(db: PrismaClient, input: { channel: AgendaNoticeChannel; channels: AgendaNoticeChannel[]; userId: string; meetingId: string; recipient: string; subject: string; body: string; idempotencyKey: string }) {
  if (input.channel === 'cabinet') {
    const endpoint = process.env.CABINET_NOTIFY_URL;
    if (!endpoint) throw new Error('CABINET_NOTIFY_NOT_CONFIGURED');
    const response = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': input.idempotencyKey }, body: JSON.stringify(input), signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('CABINET_NOTIFY_REJECTED');
    return;
  }
  if (input.channel === 'max' || input.channel === 'vk' || input.channel === 'telegram' || input.channel === 'whatsapp') {
    const results = await fanOutExternalMessengers({
      db,
      userId: input.userId,
      meetingId: input.meetingId,
      subject: input.subject,
      text: input.body,
      idempotencyKey: input.idempotencyKey,
      channels: [input.channel],
    });
    const result = results[0];
    if (!result || result.status === 'FAILED') throw new Error(result?.reason ?? 'MESSENGER_DELIVERY_FAILED');
    return { messengerResult: result };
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
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !user || !password || !from) throw new Error('SMTP_TRANSPORT_NOT_CONFIGURED');
  const message = { host, port, user, password, from, to: input.recipient, subject: input.subject, text: input.body };
  if (smtpAdapter) await smtpAdapter.send(message);
  else await sendSmtpMessage(message);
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
    quorum: { eligibleVoters: eligible.length, participatingVoters: attendedVoters.size, voterQuorum, boardMembers: board.length, participatingBoardMembers: attendedBoard.size, boardQuorum, valid: null, thresholdsDemonstratedByBallots: voterQuorum && boardQuorum, evidence: 'BALLOTS_ONLY_PROXY_NOT_SIGN_IN_REGISTER', charterClause: '10.2' },
    agendaResults, protocolDeadline: protocolDeadline.toISOString(), storedProtocolDueAt: meeting.protocolDueAt.toISOString(), charterDeadlineClause: '10.6',
    signatures: { chairman: { fullName: '', basis: 'Председатель СПК', signedAt: null }, secretary: { fullName: '', basis: 'Секретарь собрания', signedAt: null } },
    status: 'DRAFT',
  };
  await appendAuditLog(db, { actorId: actor.userId, action: 'MEETING_PROTOCOL_DRAFT_GENERATED', entity: 'Meeting', entityId: meetingId, meta: { protocolDeadline: protocolDeadline.toISOString(), quorumValid: draft.quorum.valid, agendaItems: agendaResults.length } });
  return draft;
}
