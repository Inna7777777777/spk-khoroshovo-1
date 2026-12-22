import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hasPermission, PERMISSIONS, ROLE_PERMISSIONS } from '@spk/permissions';

describe('cooperative role permission boundaries', () => {
  it('keeps the technical ADMIN as the only all-permissions role', () => {
    assert.equal(ROLE_PERMISSIONS.ADMIN.length, PERMISSIONS.length);
    for (const permission of PERMISSIONS) assert.equal(hasPermission(['ADMIN'], permission), true);
    for (const role of ['CHAIRMAN', 'BOARD', 'ACCOUNTANT', 'AUDITOR', 'GARDENER_MEMBER', 'USER_NON_MEMBER'] as const) {
      assert.equal(hasPermission([role], 'users:manage'), false, role);
      assert.equal(hasPermission([role], 'roles:assign'), false, role);
    }
  });

  it('does not turn the chairman into a technical administrator or accountant', () => {
    for (const permission of ['users:manage', 'roles:assign', 'integrations:manage', 'audit:read',
      'billing:write', 'billing:penalties', 'landing:edit_budget', 'budget:write_actuals', 'payments:confirm_manual', 'receipts:fiscalize',
      'export:1c', 'export:kontur_tax', 'export:ledgers_xlsx', 'docs:write'] as const) {
      assert.equal(hasPermission(['CHAIRMAN'], permission), false, permission);
    }
    assert.equal(hasPermission(['CHAIRMAN'], 'cabinet:chairman'), true);
    assert.equal(hasPermission(['CHAIRMAN'], 'meetings:manage'), true);
  });

  it('keeps the board out of technical integrations and finance execution', () => {
    for (const permission of ['integrations:manage', 'users:manage', 'roles:assign',
      'payments:confirm_manual', 'receipts:fiscalize', 'billing:write', 'budget:write_actuals', 'docs:write'] as const) {
      assert.equal(hasPermission(['BOARD'], permission), false, permission);
    }
    assert.equal(hasPermission(['BOARD'], 'cabinet:board'), true);
    assert.equal(hasPermission(['BOARD'], 'membership:read_all'), true);
    assert.equal(hasPermission(['BOARD'], 'membership:manage'), false);
    assert.equal(hasPermission(['CHAIRMAN'], 'plots:write'), false);
    assert.equal(hasPermission(['BOARD'], 'meetings:manage'), true);
    assert.equal(hasPermission(['BOARD'], 'landing:edit_budget'), false);
  });

  it('keeps accounting, audit, and personal cabinets separated', () => {
    assert.equal(hasPermission(['ACCOUNTANT'], 'billing:write'), true);
    assert.equal(hasPermission(['ACCOUNTANT'], 'claims:manage'), false);
    assert.equal(hasPermission(['ACCOUNTANT'], 'docs:read'), true);
    assert.equal(hasPermission(['ACCOUNTANT'], 'docs:write'), false);
    assert.equal(hasPermission(['ACCOUNTANT'], 'landing:edit_budget'), false);
    assert.equal(hasPermission(['ACCOUNTANT'], 'budget:write_actuals'), true);
    assert.equal(hasPermission(['ACCOUNTANT'], 'landing:edit_finance'), false);
    assert.equal(hasPermission(['ACCOUNTANT'], 'integrations:manage'), false);
    assert.equal(hasPermission(['ACCOUNTANT'], 'audit:read'), false);
    assert.equal(hasPermission(['AUDITOR'], 'audit:read'), true);
    assert.equal(hasPermission(['AUDITOR'], 'billing:write'), false);
    assert.equal(hasPermission(['AUDITOR'], 'docs:write'), false);
    assert.equal(hasPermission(['AUDITOR'], 'payments:confirm_manual'), false);
    assert.equal(hasPermission(['GARDENER_MEMBER'], 'plots:read_all'), false);
    assert.equal(hasPermission(['GARDENER_MEMBER'], 'cabinet:member'), true);
    assert.equal(hasPermission(['USER_NON_MEMBER'], 'cabinet:non_member'), true);
    assert.equal(hasPermission(['USER_NON_MEMBER'], 'meetings:read'), false);
    assert.equal(hasPermission(['USER_NON_MEMBER'], 'meetings:vote'), false);
  });

  it('combines only separately assigned roles; active-role switching is not a grant', () => {
    assert.equal(hasPermission(['GARDENER_MEMBER'], 'cabinet:board'), false);
    assert.equal(hasPermission(['GARDENER_MEMBER', 'BOARD'], 'cabinet:board'), true);
  });
});
