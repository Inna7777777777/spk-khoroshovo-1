import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { summarizeMeetingParticipation } from './meeting-attendance.js';

describe('meeting participation evidence', () => {
  const snapshots = [
    { userId: 'member-1', canVote: true, isBoardMember: false },
    { userId: 'member-2', canVote: true, isBoardMember: true },
    { userId: 'member-3', canVote: true, isBoardMember: true },
    { userId: 'non-voter', canVote: false, isBoardMember: false },
  ];

  it('counts registered presence separately from submitted ballots', () => {
    const result = summarizeMeetingParticipation(
      snapshots,
      [{ userId: 'member-1', method: 'IN_PERSON' }, { userId: 'member-2', method: 'VERIFIED_REMOTE' }],
      [{ voterId: 'member-3' }],
    );
    assert.equal(result.eligibleVoters, 3);
    assert.equal(result.participatingVoters, 2);
    assert.equal(result.boardMembers, 2);
    assert.equal(result.participatingBoardMembers, 1);
    assert.equal(result.ballotParticipants, 1);
  });

  it('does not infer a legally valid quorum threshold from ballots or attendance', () => {
    const result = summarizeMeetingParticipation(
      snapshots,
      [{ userId: 'member-1', method: 'IN_PERSON' }, { userId: 'member-2', method: 'IN_PERSON' }],
      [{ voterId: 'member-1' }, { voterId: 'member-2' }],
    );
    assert.equal(result.voterQuorum, null);
    assert.equal(result.boardQuorum, null);
    assert.equal(result.valid, null);
    assert.equal(result.assessment, 'LEGAL_INTERPRETATION_REQUIRED');
  });

  it('ignores attendance records for users outside the frozen eligible snapshot', () => {
    const result = summarizeMeetingParticipation(
      snapshots,
      [{ userId: 'non-voter', method: 'IN_PERSON' }, { userId: 'unknown', method: 'IN_PERSON' }],
      [{ voterId: 'unknown' }],
    );
    assert.equal(result.participatingVoters, 0);
    assert.equal(result.ballotParticipants, 0);
  });
});
