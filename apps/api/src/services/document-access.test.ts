import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACCOUNTANT_DOCUMENT_CATEGORIES, accountantDocumentAccessWhere, auditorDocumentUploadError, boardDocumentAccessWhere, documentAccessByIdWhere, rightsholderDocumentVisibilityRole } from './document-access.js';

test('accountant document query is restricted to primary financial source documents', () => {
  const where = accountantDocumentAccessWhere();
  assert.deepEqual(where, { category: { in: ['RECEIPT','RECONCILIATION','CONTRACT','WORK_ACT','BUDGET'] } });
  assert.equal(ACCOUNTANT_DOCUMENT_CATEGORIES.includes('CLAIM' as never), false);
  assert.equal(ACCOUNTANT_DOCUMENT_CATEGORIES.includes('AUDIT_ACT' as never), false);
});


test('accountant direct-ID lookups remain constrained by category and exclude soft-deleted documents', () => {
  const where = documentAccessByIdWhere('claim-document-id', accountantDocumentAccessWhere());
  assert.deepEqual(where, { AND: [{ id: 'claim-document-id' }, { deletedAt: null }, { category: { in: ['RECEIPT','RECONCILIATION','CONTRACT','WORK_ACT','BUDGET'] } }] });
  assert.equal(ACCOUNTANT_DOCUMENT_CATEGORIES.includes('CLAIM' as never), false);
});

test('auditor may create a separate audit act but cannot append a version to an existing act', () => {
  assert.equal(auditorDocumentUploadError('AUDIT_ACT', null), null);
  assert.equal(auditorDocumentUploadError('AUDIT_ACT', 'existing-audit-act-id'), 'AUDITOR_CANNOT_APPEND_EXISTING_DOCUMENT');
  assert.equal(auditorDocumentUploadError('CLAIM', null), 'AUDITOR_CAN_UPLOAD_AUDIT_ACT_ONLY');
});


test('Board document visibility is independent of chairman-controlled visibleRoles for cooperative records', () => {
  const where = boardDocumentAccessWhere('board-user-id', ['BOARD']);
  assert.deepEqual(where, { OR: [
    { category: { notIn: ['APPLICATION'] } },
    { category: { in: ['APPLICATION'] }, visibleRoles: { hasSome: ['BOARD'] } },
    { category: { in: ['APPLICATION'] }, ownerUserId: 'board-user-id', workflowStatus: { in: ['APPROVED', 'SIGNED', 'ARCHIVED', 'DRAFT', 'IN_REVIEW'] } },
  ] });
  // A cooperative record such as a budget/protocol/contract is visible even when visibleRoles omits BOARD.
  assert.deepEqual((where.OR as Array<Record<string, unknown>>)[0], { category: { notIn: ['APPLICATION'] } });
});


test('ordinary rightsholder document visibility follows the authenticated role, not a shared member default', () => {
  assert.equal(rightsholderDocumentVisibilityRole(['GARDENER_MEMBER']), 'GARDENER_MEMBER');
  assert.equal(rightsholderDocumentVisibilityRole(['USER_NON_MEMBER']), 'USER_NON_MEMBER');
  assert.equal(rightsholderDocumentVisibilityRole(['USER_NON_MEMBER', 'GARDENER_MEMBER']), 'GARDENER_MEMBER');
});
