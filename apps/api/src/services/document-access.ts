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
