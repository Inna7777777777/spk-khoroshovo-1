import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateVoteEligibility, isAuditCommissionTermActive, isBoardTermActive, type BoardTermFacts } from '@spk/auth';

const term: BoardTermFacts = {
  electedAt: new Date('2026-01-01T00:00:00.000Z'),
  termEndsAt: new Date('2028-01-01T00:00:00.000Z'),
  endedAt: null,
};

test('board authority continues after the elected two-year term until successors are elected', () => {
  assert.equal(isBoardTermActive(term, new Date('2025-12-31T23:59:59.999Z')), false);
  assert.equal(isBoardTermActive(term, new Date('2026-01-01T00:00:00.000Z')), true);
  assert.equal(isBoardTermActive(term, new Date('2028-01-01T00:00:00.000Z')), true);
  assert.equal(isBoardTermActive(term, new Date('2028-06-01T12:00:00.000Z')), true);
});

test('board authority ends when its termination is recorded after successor election', () => {
  const ended = { ...term, endedAt: new Date('2028-03-01T00:00:00.000Z') };
  assert.equal(isBoardTermActive(ended, new Date('2028-02-28T23:59:59.999Z')), true);
  assert.equal(isBoardTermActive(ended, new Date('2028-03-01T00:00:00.000Z')), false);
});

test('missing, invalid and prematurely ended board terms fail closed', () => {
  assert.equal(isBoardTermActive(null, new Date('2026-06-01T00:00:00.000Z')), false);
  assert.equal(isBoardTermActive({ ...term, endedAt: new Date('2026-06-01T00:00:00.000Z') }, new Date('2026-06-01T00:00:00.000Z')), false);
  assert.equal(isBoardTermActive({ ...term, electedAt: new Date('invalid') }, new Date('2026-06-01T00:00:00.000Z')), false);
});

test('voting requires assigned voting role, active membership, cleared entry obligations and a positive frozen snapshot', () => {
  const roles = ['GARDENER_MEMBER'] as const;
  const valid = {
    membershipStatus: 'ACTIVE' as const,
    entryObligationsCleared: true,
    snapshotCanVote: true,
    alreadyVotedOnItem: false,
  };
  assert.deepEqual(evaluateVoteEligibility({ roles: [...roles] }, valid), { allowed: true, reason: 'ELIGIBLE' });
  assert.equal(evaluateVoteEligibility({ roles: [] }, valid).allowed, false);
  assert.equal(evaluateVoteEligibility({ roles: [...roles] }, { ...valid, snapshotCanVote: null }).reason, 'DENIED_OR_MISSING_MEETING_SNAPSHOT');
  assert.equal(evaluateVoteEligibility({ roles: [...roles] }, { ...valid, snapshotCanVote: false }).allowed, false);
  assert.equal(evaluateVoteEligibility({ roles: [...roles] }, { ...valid, membershipStatus: null }).reason, 'MEMBERSHIP_NOT_ACTIVE');
  assert.equal(evaluateVoteEligibility({ roles: [...roles] }, { ...valid, entryObligationsCleared: false }).reason, 'ENTRY_OBLIGATIONS_NOT_CLEARED');
  assert.equal(evaluateVoteEligibility({ roles: [...roles] }, { ...valid, alreadyVotedOnItem: true }).reason, 'ALREADY_VOTED_ONE_MEMBER_ONE_VOTE');
});


test('audit commission authority continues after its two-year elected term until a successor commission is elected', () => {
  const auditTerm = { ...term };
  assert.equal(isAuditCommissionTermActive(auditTerm, new Date('2028-01-01T00:00:00.000Z')), true);
  assert.equal(isAuditCommissionTermActive(auditTerm, new Date('2029-06-01T12:00:00.000Z')), true);
  assert.equal(isAuditCommissionTermActive({ ...auditTerm, endedAt: new Date('2029-03-01T00:00:00.000Z') }, new Date('2029-03-01T00:00:00.000Z')), false);
  assert.equal(isAuditCommissionTermActive(null, new Date('2029-06-01T00:00:00.000Z')), false);
});
