import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACCOUNTANT_DOCUMENT_CATEGORIES, accountantDocumentAccessWhere } from './document-access.js';

test('accountant document query is restricted to primary financial source documents', () => {
  const where = accountantDocumentAccessWhere();
  assert.deepEqual(where, { category: { in: ['RECEIPT','RECONCILIATION','CONTRACT','WORK_ACT','BUDGET'] } });
  assert.equal(ACCOUNTANT_DOCUMENT_CATEGORIES.includes('CLAIM' as never), false);
  assert.equal(ACCOUNTANT_DOCUMENT_CATEGORIES.includes('AUDIT_ACT' as never), false);
});
