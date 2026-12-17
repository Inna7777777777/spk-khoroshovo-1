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

export type ClaimDocumentType = 'PAYMENT_NOTICE' | 'PRETRIAL_CLAIM';
export type ClaimRecipientStatus = 'SPK_MEMBER' | 'NON_MEMBER_RIGHTHOLDER';
export type ClaimDeliveryChannel = 'MAX' | 'VK' | 'TELEGRAM' | 'WHATSAPP' | 'EMAIL' | 'REGISTERED_MAIL';
export type ClaimDeliveryStatus = 'SENT' | 'NOT_CONFIGURED' | 'NOT_LINKED' | 'FAILED' | 'PREPARED_FOR_POST';
export interface ClaimDocumentInput {
  documentType: ClaimDocumentType;
  recipientStatus: ClaimRecipientStatus;
  recipientUserId?: string;
  recipientName: string;
  recipientEmail?: string;
  recipientAddress?: string;
  period: string;
  principalRub: string;
  dueDate?: string;
  voluntaryDueDate?: string;
  documentNumber?: string;
  documentDate?: string;
  channel?: ClaimDeliveryChannel;
}
export interface ClaimDocumentPreview {
  documentType: ClaimDocumentType;
  recipientStatus: ClaimRecipientStatus;
  documentNumber: string;
  documentDate: string;
  period: string;
  principalRub: string;
  penaltyRub: string;
  totalRub: string;
  dueDate: string;
  text: string;
  bankDetailsConfigured: boolean;
}
