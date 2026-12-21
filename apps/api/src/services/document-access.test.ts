import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACCOUNTANT_DOCUMENT_CATEGORIES, accountantDocumentAccessWhere, auditorDocumentUploadError, documentAccessByIdWhere } from './document-access.js';

test('accountant document query is restricted to primary financial source documents', () => {
  const where = accountantDocumentAccessWhere();
  assert.deepEqual(where, { category: { in: ['RECEIPT','RECONCILIATION','CONTRACT','WORK_ACT','BUDGET'] } });
  assert.equal(ACCOUNTANT_DOCUMENT_CATEGORIES.includes('CLAIM' as never), false);
  assert.equal(ACCOUNTANT_DOCUMENT_CATEGORIES.includes('AUDIT_ACT' as never), false);
});


test('accountant direct-ID lookups remain constrained by the financial category predicate', () => {
  const where = documentAccessByIdWhere('claim-document-id', accountantDocumentAccessWhere());
  assert.deepEqual(where, { AND: [{ id: 'claim-document-id' }, { category: { in: ['RECEIPT','RECONCILIATION','CONTRACT','WORK_ACT','BUDGET'] } }] });
  assert.equal(ACCOUNTANT_DOCUMENT_CATEGORIES.includes('CLAIM' as never), false);
});

test('auditor may create a separate audit act but cannot append a version to an existing act', () => {
  assert.equal(auditorDocumentUploadError('AUDIT_ACT', null), null);
  assert.equal(auditorDocumentUploadError('AUDIT_ACT', 'existing-audit-act-id'), 'AUDITOR_CANNOT_APPEND_EXISTING_DOCUMENT');
  assert.equal(auditorDocumentUploadError('CLAIM', null), 'AUDITOR_CAN_UPLOAD_AUDIT_ACT_ONLY');
});
