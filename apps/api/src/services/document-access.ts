export const BOARD_RESTRICTED_DOCUMENT_CATEGORIES = ['APPLICATION'] as const;

/**
 * The Board's charter duties include accounting for cooperative property and funds,
 * maintaining the archive, bookkeeping and reporting (Ustav 10.13-10.14).
 * Therefore document visibility flags cannot hide cooperative records from a Board member.
 * Individual applications remain private unless shared with the Board or owned by the caller.
 */
export function boardDocumentAccessWhere(userId: string, roles: readonly string[]): Record<string, unknown> {
  return { OR: [
    { category: { notIn: [...BOARD_RESTRICTED_DOCUMENT_CATEGORIES] } },
    { category: { in: [...BOARD_RESTRICTED_DOCUMENT_CATEGORIES] }, visibleRoles: { hasSome: [...roles] } },
    { category: { in: [...BOARD_RESTRICTED_DOCUMENT_CATEGORIES] }, ownerUserId: userId, workflowStatus: { in: ['APPROVED', 'SIGNED', 'ARCHIVED', 'DRAFT', 'IN_REVIEW'] } },
  ] };
}

export const ACCOUNTANT_DOCUMENT_CATEGORIES = [
  'RECEIPT',
  'RECONCILIATION',
  'CONTRACT',
  'WORK_ACT',
  'BUDGET',
] as const;

/** Financial source documents only; claims and pre-trial correspondence are excluded. */
export function accountantDocumentAccessWhere(): { category: { in: readonly string[] } } {
  return { category: { in: ACCOUNTANT_DOCUMENT_CATEGORIES } };
}


/** Combine a requested document ID and caller visibility while excluding soft-deleted records. */
export function documentAccessByIdWhere(documentId: string, accessWhere: Record<string, unknown>): { AND: Array<Record<string, unknown>> } {
  return { AND: [{ id: documentId }, { deletedAt: null }, accessWhere] };
}

/** Auditors may create a new audit-act record, but never append a version to an existing record. */
export function auditorDocumentUploadError(category: string, existingDocumentId?: string | null): string | null {
  if (category !== 'AUDIT_ACT') return 'AUDITOR_CAN_UPLOAD_AUDIT_ACT_ONLY';
  if (existingDocumentId) return 'AUDITOR_CANNOT_APPEND_EXISTING_DOCUMENT';
  return null;
}


/** Select the audience of ordinary rightsholder documents from the caller's verified roles. */
export function rightsholderDocumentVisibilityRole(roles: readonly string[]): 'GARDENER_MEMBER' | 'USER_NON_MEMBER' {
  return roles.includes('GARDENER_MEMBER') ? 'GARDENER_MEMBER' : 'USER_NON_MEMBER';
}
