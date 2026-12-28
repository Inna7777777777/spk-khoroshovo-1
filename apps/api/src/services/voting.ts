import { appendAuditLog } from '@spk/audit';
import { evaluateVoteEligibility } from '@spk/auth';
import type { PrismaClient } from '@spk/db';

export class BallotRejectedError extends Error {
  constructor(public readonly reason: string) { super(reason); }
}

export async function castBallot(db: PrismaClient, input: {
  meetingId: string;
  agendaItemId: string;
  voterId: string;
  choice: 'FOR' | 'AGAINST' | 'ABSTAIN';
}) {
  return db.$transaction(async (tx) => {
    const agendaItem = await tx.agendaItem.findFirst({
      where: { id: input.agendaItemId, meetingId: input.meetingId },
      select: { id: true },
    });
    if (!agendaItem) throw new BallotRejectedError('AGENDA_ITEM_NOT_FOUND');

    const meeting = await tx.meeting.findUnique({ where: { id: input.meetingId }, select: { startsAt: true } });
    if (!meeting) throw new BallotRejectedError('MEETING_NOT_FOUND');
    const [snapshot, membership, assignedRole, activeBoardTerm, existing] = await Promise.all([
      tx.meetingEligibilitySnapshot.findUnique({
        where: { meetingId_userId: { meetingId: input.meetingId, userId: input.voterId } },
        select: { canVote: true },
      }),
      tx.cooperativeMembership.findFirst({
        where: { userId: input.voterId, status: 'ACTIVE' },
        select: { id: true, isFounder: true, entryObligationsCleared: true },
      }),
      tx.userRole.findFirst({
        where: { userId: input.voterId, role: 'GARDENER_MEMBER' },
        select: { id: true },
      }),
      tx.boardTerm.findFirst({
        where: { userId: input.voterId, electedAt: { lte: meeting.startsAt }, termEndsAt: { gte: meeting.startsAt }, OR: [{ endedAt: null }, { endedAt: { gt: meeting.startsAt } }] },
        select: { id: true },
      }),
      tx.ballot.findUnique({
        where: { agendaItemId_voterId: { agendaItemId: input.agendaItemId, voterId: input.voterId } },
        select: { id: true },
      }),
    ]);

    const shareContributionExempt = membership?.isFounder === true || Boolean(activeBoardTerm);
    const eligibility = evaluateVoteEligibility(
      { roles: ['GARDENER_MEMBER'] },
      {
        membershipStatus: membership ? 'ACTIVE' : null,
        entryObligationsCleared: membership?.entryObligationsCleared === true || shareContributionExempt,
        snapshotCanVote: snapshot?.canVote === true || shareContributionExempt,
        alreadyVotedOnItem: Boolean(existing),
      },
    );
    if (!eligibility.allowed) throw new BallotRejectedError(eligibility.reason);
    if (!assignedRole) throw new BallotRejectedError('GARDENER_MEMBER_ROLE_REQUIRED');
    if (existing) throw new BallotRejectedError('ONE_MEMBER_ONE_VOTE');

    const ballot = await tx.ballot.create({
      data: { agendaItemId: input.agendaItemId, voterId: input.voterId, choice: input.choice },
    });
    await appendAuditLog(tx, {
      actorId: input.voterId,
      action: 'MEETING_BALLOT_CAST',
      entity: 'Ballot',
      entityId: ballot.id,
      meta: { meetingId: input.meetingId, agendaItemId: input.agendaItemId, choice: input.choice },
    });
    return ballot;
  });
}
