import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canUploadDocument, hasPermission } from '@spk/permissions';
import { canReadAllPlots, canReadPlotContacts, isPlatformAdmin, permissionsForRoles } from './authorization.js';

describe('cooperative role permission boundaries', () => {
  it('allows the requested cooperative roles to write in the general chat', () => {
    for (const role of ['ADMIN', 'CHAIRMAN', 'BOARD', 'ACCOUNTANT', 'AUDITOR', 'GARDENER_MEMBER'] as const) {
      assert.equal(hasPermission([role], 'chat:write'), true, role);
    }
    assert.equal(hasPermission(['USER_NON_MEMBER'], 'chat:write'), false);
  });
  it('keeps ADMIN technical: all-cabinet read and platform controls without legal or financial execution', () => {
    for (const permission of ['cabinet:admin', 'cabinet:chairman', 'cabinet:board', 'cabinet:accountant', 'cabinet:auditor',
      'users:manage', 'roles:assign', 'integrations:manage', 'audit:read', 'plots:read_all', 'membership:read_all',
      'meters:read_all', 'billing:read_all', 'contracts:read_all', 'meetings:read', 'docs:read', 'docs:write'] as const) {
      assert.equal(hasPermission(['ADMIN'], permission), true, permission);
    }
    for (const permission of ['plots:write', 'plots:verify_legal_status', 'membership:manage', 'billing:write', 'billing:penalties',
      'payments:confirm_manual', 'receipts:fiscalize', 'meetings:manage', 'meetings:vote', 'protocols:write', 'claims:manage',
      'revision:read_sources', 'revision:upload_act', 'budget:write_actuals', 'export:1c', 'export:kontur_tax', 'export:ledgers_xlsx'] as const) {
      assert.equal(hasPermission(['ADMIN'], permission), false, permission);
    }
    for (const role of ['CHAIRMAN', 'BOARD', 'ACCOUNTANT', 'AUDITOR', 'GARDENER_MEMBER', 'USER_NON_MEMBER'] as const) {
      assert.equal(hasPermission([role], 'users:manage'), false, role);
      assert.equal(hasPermission([role], 'roles:assign'), false, role);
    }
  });

  it('grants call joining to every confirmed role and room moderation only to ADMIN, CHAIRMAN and BOARD', () => {
    for (const role of ['ADMIN', 'CHAIRMAN', 'BOARD', 'ACCOUNTANT', 'AUDITOR', 'GARDENER_MEMBER', 'USER_NON_MEMBER'] as const) {
      assert.equal(hasPermission([role], 'calls:join'), true, role);
    }
    for (const role of ['ADMIN', 'CHAIRMAN', 'BOARD'] as const) assert.equal(hasPermission([role], 'calls:host'), true, role);
    for (const role of ['ACCOUNTANT', 'AUDITOR', 'GARDENER_MEMBER', 'USER_NON_MEMBER'] as const) assert.equal(hasPermission([role], 'calls:host'), false, role);
  });

  it('does not turn the chairman into a technical administrator or accountant', () => {
    for (const permission of ['users:manage', 'roles:assign', 'integrations:manage', 'audit:read',
      'billing:write', 'billing:penalties', 'budget:write_actuals', 'payments:confirm_manual', 'receipts:fiscalize',
      'export:1c', 'export:kontur_tax', 'export:ledgers_xlsx', 'docs:write', 'landing:edit_budget'] as const) {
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
    assert.equal(hasPermission(['BOARD'], 'landing:edit_budget'), true);
  });

  it('keeps accounting, audit, and personal cabinets separated', () => {
    assert.equal(hasPermission(['ACCOUNTANT'], 'billing:write'), true);
    assert.equal(hasPermission(['ACCOUNTANT'], 'claims:manage'), false);
    assert.equal(hasPermission(['ACCOUNTANT'], 'docs:read'), true);
    assert.equal(hasPermission(['ACCOUNTANT'], 'docs:write'), false);
    assert.equal(hasPermission(['ACCOUNTANT'], 'landing:edit_budget'), false);
    assert.equal(hasPermission(['ACCOUNTANT'], 'budget:write_actuals'), true);
    assert.equal(hasPermission(['ACCOUNTANT'], 'landing:edit_finance'), true);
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


describe('platform administrator authorization', () => {
  it('recognizes an assigned ADMIN role regardless of the selected cabinet role', () => {
    assert.equal(isPlatformAdmin(['ADMIN']), true);
    assert.equal(isPlatformAdmin(['ADMIN', 'AUDITOR']), true);
  });

  it('does not grant platform administration to cooperative officers or members without ADMIN', () => {
    for (const roles of [['CHAIRMAN'], ['BOARD'], ['ACCOUNTANT'], ['AUDITOR'], ['GARDENER_MEMBER'], ['USER_NON_MEMBER']] as const) {
      assert.equal(isPlatformAdmin(roles), false);
    }
  });
});


describe('assigned-role plot registry access', () => {
  it('allows any assigned role with plots:read_all even when another role is selected', () => {
    assert.equal(canReadAllPlots(['GARDENER_MEMBER', 'BOARD']), true);
    assert.equal(canReadAllPlots(['USER_NON_MEMBER', 'AUDITOR']), true);
  });

  it('does not expose the full registry to members without plots:read_all', () => {
    assert.equal(canReadAllPlots(['GARDENER_MEMBER']), false);
    assert.equal(canReadAllPlots(['USER_NON_MEMBER']), false);
  });
});


describe('client permission projection', () => {
  it('returns the union of permissions from every assigned role', () => {
    const permissions = permissionsForRoles(['GARDENER_MEMBER', 'BOARD']);
    assert.equal(permissions.includes('cabinet:member'), true);
    assert.equal(permissions.includes('cabinet:board'), true);
    assert.equal(permissions.includes('plots:read_all'), true);
    assert.equal(permissions.includes('meetings:vote'), true);
    assert.equal(permissions.includes('billing:write'), false);
    assert.equal(permissions.includes('budget:write_actuals'), false);
  });

  it('does not expose unassigned permissions when a role is selected', () => {
    const permissions = permissionsForRoles(['USER_NON_MEMBER']);
    assert.equal(permissions.includes('cabinet:non_member'), true);
    assert.equal(permissions.includes('cabinet:board'), false);
    assert.equal(permissions.includes('users:manage'), false);
  });
});


describe('charter-scoped document upload permissions', () => {
  it('allows the Board and Chairman to file meeting records, but not manage the document archive', () => {
    for (const role of ['BOARD', 'CHAIRMAN'] as const) {
      for (const category of ['MEETING_NOTICE', 'AGENDA', 'BALLOT', 'PROTOCOL']) {
        assert.equal(canUploadDocument([role], category), true, role + ':' + category);
      }
      assert.equal(hasPermission([role], 'docs:write'), false, role);
      assert.equal(canUploadDocument([role], 'CHARTER'), false, role + ':CHARTER');
      assert.equal(canUploadDocument([role], 'APPLICATION'), false, role + ':APPLICATION');
    }
  });

  it('allows accounting staff to file only financial source documents', () => {
    for (const category of ['RECEIPT', 'RECONCILIATION', 'CONTRACT', 'WORK_ACT', 'BUDGET']) {
      assert.equal(canUploadDocument(['ACCOUNTANT'], category), true, category);
    }
    for (const category of ['PROTOCOL', 'CHARTER', 'LAND', 'APPLICATION', 'AUDIT_ACT']) {
      assert.equal(canUploadDocument(['ACCOUNTANT'], category), false, category);
    }
  });

  it('combines separately confirmed accounting duties with Board or Chairman duties', () => {
    for (const governanceRole of ['BOARD', 'CHAIRMAN'] as const) {
      const roles = [governanceRole, 'ACCOUNTANT'] as const;
      assert.equal(hasPermission(roles, 'billing:write'), true, governanceRole + ':billing:write');
      assert.equal(hasPermission(roles, 'budget:write_actuals'), true, governanceRole + ':budget:write_actuals');
      assert.equal(hasPermission(roles, 'protocols:write'), true, governanceRole + ':protocols:write');
      for (const category of ['RECEIPT', 'RECONCILIATION', 'CONTRACT', 'WORK_ACT', 'BUDGET']) {
        assert.equal(canUploadDocument(roles, category), true, governanceRole + '+ACCOUNTANT:' + category);
      }
      for (const category of ['MEETING_NOTICE', 'AGENDA', 'BALLOT', 'PROTOCOL']) {
        assert.equal(canUploadDocument(roles, category), true, governanceRole + '+ACCOUNTANT:' + category);
      }
      assert.equal(hasPermission(roles, 'docs:write'), false, governanceRole + '+ACCOUNTANT must not manage the archive');
      assert.equal(hasPermission(roles, 'users:manage'), false, governanceRole + '+ACCOUNTANT must not manage users');
      assert.equal(hasPermission(roles, 'integrations:manage'), false, governanceRole + '+ACCOUNTANT must not manage integrations');
    }
  });

  it('allows auditors to upload only new audit acts', () => {
    assert.equal(canUploadDocument(['AUDITOR'], 'AUDIT_ACT'), true);
    assert.equal(canUploadDocument(['AUDITOR'], 'RECEIPT'), false);
    assert.equal(canUploadDocument(['AUDITOR'], 'PROTOCOL'), false);
  });

  it('keeps full document-management rights exclusive to ADMIN', () => {
    assert.equal(canUploadDocument(['ADMIN'], 'CHARTER'), true);
    assert.equal(canUploadDocument(['ADMIN'], 'APPLICATION'), true);
    assert.equal(hasPermission(['BOARD'], 'docs:write'), false);
    assert.equal(hasPermission(['CHAIRMAN'], 'docs:write'), false);
    assert.equal(hasPermission(['ACCOUNTANT'], 'docs:write'), false);
    assert.equal(hasPermission(['AUDITOR'], 'docs:write'), false);
  });
});


describe('plot contact data minimization', () => {
  it('exposes direct rightsholder contacts only to the elected operational officers', () => {
    assert.equal(canReadPlotContacts(['CHAIRMAN']), true);
    assert.equal(canReadPlotContacts(['BOARD']), true);
    assert.equal(canReadPlotContacts(['GARDENER_MEMBER', 'BOARD']), true);
    assert.equal(canReadPlotContacts(['ADMIN']), false);
    assert.equal(canReadPlotContacts(['ACCOUNTANT']), false);
    assert.equal(canReadPlotContacts(['AUDITOR']), false);
    assert.equal(canReadPlotContacts(['GARDENER_MEMBER']), false);
    assert.equal(canReadPlotContacts(['USER_NON_MEMBER']), false);
  });
});
