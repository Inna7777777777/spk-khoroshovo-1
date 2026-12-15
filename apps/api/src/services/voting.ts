import { appendAuditLog } from '@spk/audit';
import { PrismaClient } from '@spk/db';
import type { VoteChoice } from '@prisma/client';

export class BallotRejectedError extends Error {
  constructor(public readonly reason: string) { super(reason); }
}

export async function castBallot(db: PrismaClient, input: {
  meetingId: string;
  agendaItemId: string;
  voterId: string;
  choice: VoteChoice;
}) {
  return db.$transaction(async (tx) => {
    const agendaItem = await tx.agendaItem.findFirst({
      where: { id: input.agendaItemId, meetingId: input.meetingId },
      select: { id: true },
    });
    if (!agendaItem) throw new BallotRejectedError('AGENDA_ITEM_NOT_FOUND');

    const [snapshot, membership, assignedRole, existing] = await Promise.all([
      tx.meetingEligibilitySnapshot.findUnique({
        where: { meetingId_userId: { meetingId: input.meetingId, userId: input.voterId } },
        select: { canVote: true },
      }),
      tx.cooperativeMembership.findFirst({
        where: { userId: input.voterId, status: 'ACTIVE' },
        select: { id: true, entryObligationsCleared: true },
      }),
      tx.userRole.findFirst({
        where: { userId: input.voterId, role: 'GARDENER_MEMBER' },
        select: { id: true },
      }),
      tx.ballot.findUnique({
        where: { agendaItemId_voterId: { agendaItemId: input.agendaItemId, voterId: input.voterId } },
        select: { id: true },
      }),
    ]);

    if (snapshot?.canVote !== true) throw new BallotRejectedError('ELIGIBILITY_SNAPSHOT_REQUIRED');
    if (!membership || membership.entryObligationsCleared !== true) {
      throw new BallotRejectedError('ACTIVE_MEMBERSHIP_AND_ENTRY_OBLIGATIONS_REQUIRED');
    }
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
