import { appendAuditLog } from '@spk/audit';
import type { PrismaClient } from '@spk/db';
import type { AuthenticatedActor } from './authorization.js';
import { requirePermission } from './authorization.js';

type Snapshot = { userId: string; canVote: boolean; isBoardMember: boolean };
type Attendance = { userId: string; method: 'IN_PERSON' | 'VERIFIED_REMOTE' };
type Ballot = { voterId: string };

export function summarizeMeetingParticipation(
  snapshots: readonly Snapshot[],
  attendanceRecords: readonly Attendance[],
  ballots: readonly Ballot[],
) {
  const eligible = snapshots.filter((item) => item.canVote);
  const eligibleIds = new Set(eligible.map((item) => item.userId));
  const boardIds = new Set(snapshots.filter((item) => item.isBoardMember).map((item) => item.userId));
  const presentIds = new Set(attendanceRecords.filter((item) => eligibleIds.has(item.userId)).map((item) => item.userId));
  const presentBoardIds = [...presentIds].filter((id) => boardIds.has(id));
  const ballotIds = new Set(ballots.map((item) => item.voterId).filter((id) => eligibleIds.has(id)));
  return {
    eligibleVoters: eligible.length,
    participatingVoters: presentIds.size,
    boardMembers: boardIds.size,
    participatingBoardMembers: presentBoardIds.length,
    ballotParticipants: ballotIds.size,
    voterQuorum: null as null,
    boardQuorum: null as null,
    valid: null as null,
    assessment: 'LEGAL_INTERPRETATION_REQUIRED' as const,
    evidence: 'ATTENDANCE_REGISTER_AND_BALLOTS_RECORDED_SEPARATELY' as const,
  };
}

/** Records attendance for an eligible member independently from their vote. */
export async function recordMeetingAttendance(
  db: PrismaClient,
  actor: AuthenticatedActor,
  input: { meetingId: string; userId: string; method: 'IN_PERSON' | 'VERIFIED_REMOTE'; evidenceRef?: string },
  ip?: string,
) {
  requirePermission(actor, 'meetings:manage');
  if (input.evidenceRef && input.evidenceRef.length > 500) throw new RangeError('ATTENDANCE_EVIDENCE_REFERENCE_TOO_LONG');
  return db.$transaction(async (tx) => {
    const meeting = await tx.meeting.findUnique({ where: { id: input.meetingId }, select: { id: true, form: true } });
    if (!meeting) throw new Error('MEETING_NOT_FOUND');
    if (meeting.form === 'ABSENTEE') throw new Error('ATTENDANCE_REGISTER_NOT_USED_FOR_ABSENTEE_MEETING');
    const snapshot = await tx.meetingEligibilitySnapshot.findUnique({
      where: { meetingId_userId: { meetingId: input.meetingId, userId: input.userId } },
      select: { canVote: true },
    });
    if (!snapshot?.canVote) throw new Error('ELIGIBLE_MEETING_SNAPSHOT_REQUIRED');
    const existing = await tx.meetingAttendance.findUnique({
      where: { meetingId_userId: { meetingId: input.meetingId, userId: input.userId } },
    });
    if (existing) {
      if (existing.method !== input.method || existing.evidenceRef !== (input.evidenceRef ?? null)) throw new Error('MEETING_ATTENDANCE_ALREADY_RECORDED');
      return { status: 'EXISTING' as const, attendance: existing };
    }
    const attendance = await tx.meetingAttendance.create({
      data: {
        meetingId: input.meetingId,
        userId: input.userId,
        method: input.method,
        recordedById: actor.userId,
        evidenceRef: input.evidenceRef?.trim() || null,
      },
    });
    await appendAuditLog(tx, {
      actorId: actor.userId,
      action: 'MEETING_ATTENDANCE_RECORDED',
      entity: 'MeetingAttendance',
      entityId: attendance.id,
      meta: { meetingId: input.meetingId, userId: input.userId, method: input.method, evidenceRefPresent: Boolean(input.evidenceRef) },
      ip,
    });
    return { status: 'RECORDED' as const, attendance };
  });
}
