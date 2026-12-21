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


/** Always combine a requested document ID with the caller's visibility predicate. */
export function documentAccessByIdWhere(documentId: string, accessWhere: Record<string, unknown>): { AND: Array<Record<string, unknown>> } {
  return { AND: [{ id: documentId }, accessWhere] };
}

/** Auditors may create a new audit-act record, but never append a version to an existing record. */
export function auditorDocumentUploadError(category: string, existingDocumentId?: string | null): string | null {
  if (category !== 'AUDIT_ACT') return 'AUDITOR_CAN_UPLOAD_AUDIT_ACT_ONLY';
  if (existingDocumentId) return 'AUDITOR_CANNOT_APPEND_EXISTING_DOCUMENT';
  return null;
}
