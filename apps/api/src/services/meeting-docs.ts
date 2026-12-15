import { appendAuditLog } from '@spk/audit';
import type { PrismaClient } from '@spk/db';
import type { AuthenticatedActor } from './authorization.js';
import { requirePermission } from './authorization.js';

export interface AgendaNoticeQueue {
  enqueue(input: { meetingId: string; userId: string; recipient: string; subject: string; body: string; idempotencyKey: string }): Promise<void>;
}
export function validateMeetingNotice(input: { noticeSentAt: Date; startsAt: Date; isExtraordinary: boolean }) {
  const days = (Date.UTC(input.startsAt.getUTCFullYear(), input.startsAt.getUTCMonth(), input.startsAt.getUTCDate()) -
    Date.UTC(input.noticeSentAt.getUTCFullYear(), input.noticeSentAt.getUTCMonth(), input.noticeSentAt.getUTCDate())) / 86_400_000;
  if (!Number.isInteger(days) || days < 0) throw new Error('INVALID_MEETING_NOTICE_DATES');
  if (input.isExtraordinary ? days < 3 : days < 10 || days > 30) throw new Error(input.isExtraordinary ? 'EXTRAORDINARY_NOTICE_MIN_3_DAYS' : 'ORDINARY_NOTICE_MUST_BE_10_TO_30_DAYS');
  return { noticeDays: days, charterClause: input.isExtraordinary ? '10.8' : '10.4' };
}
export async function queueMeetingAgendaNotice(db: PrismaClient, actor: AuthenticatedActor, meetingId: string, queue: AgendaNoticeQueue, ip?: string) {
  requirePermission(actor, 'meetings:manage');
  const meeting = await db.meeting.findUnique({ where: { id: meetingId }, include: { snapshots: { where: { canVote: true } }, agendaItems: { orderBy: { orderNo: 'asc' } } } });
  if (!meeting) throw new Error('MEETING_NOT_FOUND');
  const timing = validateMeetingNotice(meeting);
  if (meeting.noticeSentAt > new Date()) throw new Error('MEETING_NOTICE_NOT_YET_DUE');
  const agenda = meeting.agendaItems.map((item) => `${item.orderNo}. ${item.question}`).join('\n');
  const recipients = [...new Map(meeting.snapshots.map((snapshot) => [snapshot.userId, snapshot])).values()];
  for (const snapshot of recipients) {
    await queue.enqueue({
      meetingId, userId: snapshot.userId, recipient: snapshot.userId,
      subject: `Повестка собрания: ${meeting.title}`,
      body: `Собрание: ${meeting.title}\nНачало: ${meeting.startsAt.toISOString()}\nПовестка:\n${agenda}`,
      idempotencyKey: `meeting-agenda:${meetingId}:${snapshot.userId}`,
    });
  }
  await appendAuditLog(db, { actorId: actor.userId, action: 'MEETING_AGENDA_NOTICE_QUEUED', entity: 'Meeting', entityId: meetingId, meta: { recipientCount: recipients.length, noticeDays: timing.noticeDays, charterClause: timing.charterClause }, ip });
  return { meetingId, queued: recipients.length, ...timing };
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
  const charterDeadline = new Date(meeting.endsAt);
  charterDeadline.setUTCDate(charterDeadline.getUTCDate() + 14);
  const protocolDeadline = charterDeadline;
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
