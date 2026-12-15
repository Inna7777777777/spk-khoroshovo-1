import {
  hasPermission,
  type Permission,
  type RoleCode,
} from '@spk/permissions';

export const SESSION_COOKIE_NAME = 'spk_session';

export interface SessionClaims {
  sub: string;
  roles: RoleCode[];
  activeRole: RoleCode;
  iat: number;
  exp: number;
}

export interface SimpleVoteFacts {
  membershipStatus: 'APPLICANT' | 'ACTIVE' | 'EXITED' | 'EXCLUDED' | null;
  entryObligationsCleared: boolean;
  snapshotCanVote: boolean | null;
  alreadyVotedOnItem: boolean;
}

export function buildSessionCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: true,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: maxAgeSeconds,
  };
}

export function assertPermission(
  session: Pick<SessionClaims, 'roles'> | null,
  required: Permission,
): void {
  if (!session || !hasPermission(session.roles, required)) {
    throw new Error(`FORBIDDEN:${required}`);
  }
}

export function evaluateVoteEligibility(
  session: Pick<SessionClaims, 'roles'> | null,
  facts: SimpleVoteFacts,
): { allowed: boolean; reason: string } {
  if (!session || !hasPermission(session.roles, 'meetings:vote')) {
    return { allowed: false, reason: 'ROLE_CANNOT_VOTE' };
  }
  if (facts.alreadyVotedOnItem) {
    return { allowed: false, reason: 'ALREADY_VOTED_ONE_MEMBER_ONE_VOTE' };
  }
  // Fail closed: missing or negative frozen snapshot never grants voting rights.
  if (facts.snapshotCanVote !== true) {
    return { allowed: false, reason: 'DENIED_OR_MISSING_MEETING_SNAPSHOT' };
  }
  if (facts.membershipStatus !== 'ACTIVE') {
    return { allowed: false, reason: 'MEMBERSHIP_NOT_ACTIVE' };
  }
  if (!facts.entryObligationsCleared) {
    return { allowed: false, reason: 'ENTRY_OBLIGATIONS_NOT_CLEARED' };
  }
  return { allowed: true, reason: 'ELIGIBLE' };
}