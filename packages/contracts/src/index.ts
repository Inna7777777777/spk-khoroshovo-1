import type { RoleCode } from '@spk/permissions';

export type PlotLegalStatus =
  | 'UNKNOWN'
  | 'OWNERSHIP'
  | 'LEASE'
  | 'USER_WITHOUT_RIGHT';

export type ChargeCategoryContract =
  | 'ENTRANCE_FEE'
  | 'RESERVE_FUND'
  | 'MEMBERSHIP_FEE'
  | 'ADDITIONAL_FEE'
  | 'ELECTRICITY'
  | 'INFRASTRUCTURE_USE';

export interface VerifyPlotLegalStatusRequest {
  plotId: string;
  rightKind: Exclude<PlotLegalStatus, 'UNKNOWN'>;
  docRef: string;
  validFromIso: string;
}

export interface CastBallotRequest {
  meetingId: string;
  agendaItemId: string;
  choice: 'FOR' | 'AGAINST' | 'ABSTAIN';
}

export interface SessionContextResponse {
  userId: string;
  assignedRoles: RoleCode[];
  activeRole: RoleCode;
}