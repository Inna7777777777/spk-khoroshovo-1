import { createHash } from 'node:crypto';
import type { PrismaClient } from '@spk/db';

function canonical(value: Record<string, string>) {
  return '{' + Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${JSON.stringify(value[key])}`).join(',') + '}';
}
export async function createVotingReceipt(db: PrismaClient, input: { ballotId: string; meetingId: string; agendaItemId: string; voterId: string }) {
  const ballot = await db.ballot.findFirst({
    where: { id: input.ballotId, agendaItemId: input.agendaItemId, voterId: input.voterId, agendaItem: { meetingId: input.meetingId } },
    include: { agendaItem: { include: { meeting: true } } },
  });
  if (!ballot) throw new Error('BALLOT_NOT_FOUND');
  const [snapshot, membership] = await Promise.all([
    db.meetingEligibilitySnapshot.findUnique({ where: { meetingId_userId: { meetingId: input.meetingId, userId: input.voterId } } }),
    db.cooperativeMembership.findFirst({ where: { userId: input.voterId, status: 'ACTIVE' } }),
  ]);
  if (snapshot?.canVote !== true) throw new Error('VOTING_SNAPSHOT_REQUIRED');
  if (!membership) throw new Error('ACTIVE_MEMBERSHIP_REQUIRED');
  const record = {
    agendaItemId: ballot.agendaItemId,
    ballotId: ballot.id,
    castAt: ballot.castAt.toISOString(),
    choice: ballot.choice,
    meetingId: input.meetingId,
    meetingTitle: ballot.agendaItem.meeting.title,
    question: ballot.agendaItem.question,
    voterId: ballot.voterId,
  };
  const canonicalRecord = canonical(record);
  return {
    receiptNo: `VR-${input.meetingId}-${ballot.id}`,
    meetingId: input.meetingId,
    meetingNumber: (ballot.agendaItem.meeting.title.match(/№\\s*([A-Za-zА-Яа-я0-9-]+)/)?.[1] ?? input.meetingId),
    question: ballot.agendaItem.question,
    castAt: ballot.castAt.toISOString(),
    decisionSha256: createHash('sha256').update(canonicalRecord, 'utf8').digest('hex'),
    integrity: 'SHA-256 canonical decision record',
  };
}
