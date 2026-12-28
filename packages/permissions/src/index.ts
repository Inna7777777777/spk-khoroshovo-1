export const ROLE_CODES = [
  'ADMIN',
  'CHAIRMAN',
  'BOARD',
  'ACCOUNTANT',
  'AUDITOR',
  'GARDENER_MEMBER',
  'USER_NON_MEMBER',
] as const;

export type RoleCode = (typeof ROLE_CODES)[number];

export const PERMISSIONS = [
  'cabinet:admin',
  'cabinet:chairman',
  'cabinet:board',
  'cabinet:accountant',
  'cabinet:auditor',
  'cabinet:member',
  'cabinet:non_member',
  'users:manage',
  'roles:assign',
  'integrations:manage',
  'audit:read',
  'plots:read_all',
  'plots:read_own',
  'plots:write',
  'plots:verify_legal_status',
  'membership:manage',
  'membership:read_all',
  'meters:submit_own',
  'meters:read_all',
  'meters:verify',
  'billing:read_all',
  'billing:read_own',
  'billing:write',
  'billing:penalties',
  'claims:manage',
  'payments:create_own',
  'payments:confirm_manual',
  'receipts:fiscalize',
  'export:1c',
  'export:kontur_tax',
  'export:ledgers_xlsx',
  'contracts:read_all',
  'contracts:read_own',
  'contracts:generate',
  'meetings:read',
  'meetings:manage',
  'meetings:vote',
  'protocols:write',
  'revision:read_sources',
  'revision:upload_act',
  'docs:read',
  'docs:write',
  'calendar:read',
  'calendar:write',
  'chat:use',
  'chat:write',
  'chat:moderate',
  'calls:join',
  'calls:host',
  'calls:record',
  'tickets:create_own',
  'tickets:manage',
  'news:write',
  'landing:edit_infrastructure', 'landing:edit_access_points', 'landing:edit_announcements', 'landing:edit_messengers', 'landing:edit_projects', 'landing:edit_budget', 'budget:write_actuals', 'landing:edit_finance', 'landing:edit_revision',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Record<RoleCode, readonly Permission[]> = {
  // ADMIN is a technical platform operator, not a substitute for any elected or financial officer.
  // It can inspect all management cabinets and records, manage accounts/integrations/documents,
  // and read audit logs, but cannot perform cooperative legal or financial transactions.
  ADMIN: [
    'cabinet:admin',
    'cabinet:chairman',
    'cabinet:board',
    'cabinet:accountant',
    'cabinet:auditor',
    'users:manage',
    'roles:assign',
    'integrations:manage',
    'audit:read',
    'plots:read_all',
    'membership:read_all',
    'meters:read_all',
    'billing:read_all',
    'contracts:read_all',
    'meetings:read',
    'docs:read',
    'docs:write',
    'calendar:read',
    'chat:use',
    'chat:moderate',
    'landing:edit_infrastructure',
    'landing:edit_access_points',
    'landing:edit_messengers',
    'chat:write',
    'calls:join',
    'calls:host',
  ],
  // The chair manages current operations but does not inherit technical administration,
  // bookkeeping, fiscalization, integrations, or the cooperative's control function.
  // Accounting permissions may be added only through a separately confirmed ACCOUNTANT appointment.
  CHAIRMAN: [
    'cabinet:chairman',
    'plots:read_all',
    'meters:read_all',
    'claims:manage',
    'contracts:read_all',
    'contracts:generate',
    'meetings:read',
    'meetings:manage',
    'protocols:write',
    'docs:read',
    'calendar:read',
    'calendar:write',
    'chat:use',
    'chat:moderate',
    'calls:join',
    'calls:host',
    'calls:record',
    'tickets:manage',
    'news:write',
    'landing:edit_infrastructure',
    'landing:edit_access_points',
    'landing:edit_announcements',
    'landing:edit_messengers',
    'landing:edit_projects',
    'chat:write',
  ],
  BOARD: [
    'cabinet:board',
    'claims:manage',
    'plots:read_all',
    'plots:write',
    'plots:verify_legal_status',
    'membership:read_all',
    'meters:read_all',
    'meters:verify',
    'billing:read_all', // Ustav 10.13: control of contributions, assets, accounting and reporting; read-only.
    'contracts:read_all',
    'contracts:generate',
    'meetings:read',
    'meetings:manage',
    'meetings:vote',
    'protocols:write',
    'docs:read',
    'calendar:read',
    'calendar:write',
    'chat:use',
    'chat:moderate',
    'calls:join',
    'calls:host',
    'calls:record',
    'tickets:manage',
    'news:write',
    'landing:edit_budget',
    'chat:write',
  ],
  ACCOUNTANT: [
    'cabinet:accountant',
    'plots:read_all',
    'meters:read_all',
    'billing:read_all',
    'billing:write',
    'billing:penalties',
    'payments:confirm_manual',
    'receipts:fiscalize',
    'export:1c',
    'export:kontur_tax',
    'export:ledgers_xlsx',
    'contracts:read_all',
    'contracts:generate',
    'docs:read',
    'calendar:read',
    'chat:use',
    'calls:join',
    'budget:write_actuals',
    'landing:edit_finance',
    'chat:write',
  ],
  AUDITOR: [
    'cabinet:auditor',
    'audit:read',
    'plots:read_all',
    'meters:read_all',
    'billing:read_all',
    'export:ledgers_xlsx',
    'contracts:read_all',
    'meetings:read',
    'revision:read_sources',
    'revision:upload_act',
    'docs:read',
    'calendar:read',
    'chat:use',
    'calls:join', 'landing:edit_revision',
    'chat:write',
  ],
  GARDENER_MEMBER: [
    'cabinet:member',
    'plots:read_own',
    'meters:submit_own',
    'billing:read_own',
    'payments:create_own',
    'contracts:read_own',
    'meetings:read',
    'meetings:vote',
    'docs:read',
    'calendar:read',
    'chat:use',
    'calls:join',
    'tickets:create_own',
    'chat:write',
  ],
  USER_NON_MEMBER: [
    'cabinet:non_member',
    'plots:read_own',
    'meters:submit_own',
    'billing:read_own',
    'payments:create_own',
    'contracts:read_own',
    'docs:read',
    'calendar:read',
    'chat:use',
    'calls:join',
    'tickets:create_own',
  ],
};

// Permissions of independently granted roles are additive. activeRole is a UI/session
// context selector, not a privilege boundary; each role must therefore be granted only
// after the corresponding legal/organizational authority has been verified.
export function hasPermission(roles: readonly RoleCode[], required: Permission): boolean {
  return roles.some((role) => ROLE_PERMISSIONS[role].includes(required));
}

/**
 * Category-scoped document creation. ADMIN manages the document system; elected
 * officers may file meeting records under protocols:write; accounting staff may
 * upload source documents needed for bookkeeping; auditors may upload only audit acts.
 * This does not grant permission to edit, approve, archive, or append existing records.
 */
export function canUploadDocument(roles: readonly RoleCode[], category: string): boolean {
  if (hasPermission(roles, 'docs:write')) return true;
  if (
    ['MEETING_NOTICE', 'AGENDA', 'BALLOT', 'PROTOCOL'].includes(category) &&
    hasPermission(roles, 'protocols:write')
  ) return true;
  if (
    ['RECEIPT', 'RECONCILIATION', 'CONTRACT', 'WORK_ACT', 'BUDGET'].includes(category) &&
    hasPermission(roles, 'billing:write')
  ) return true;
  if (category === 'AUDIT_ACT' && hasPermission(roles, 'revision:upload_act')) return true;
  return false;
}

export const SELF_SERVICE_REGISTRATION_ROLES = [
  'GARDENER_MEMBER',
  'USER_NON_MEMBER',
] as const satisfies readonly RoleCode[];

export const APPOINTMENT_ROLES = [
  'CHAIRMAN',
  'BOARD',
  'ACCOUNTANT',
  'AUDITOR',
] as const satisfies readonly RoleCode[];

export function isAppointmentRole(role: RoleCode): boolean {
  return (APPOINTMENT_ROLES as readonly RoleCode[]).includes(role);
}

export function computeShareDebtRub(params: {
  state: 'REQUIRED' | 'EXEMPT_FOUNDER' | 'EXEMPT_BOARD' | 'PAID_IN_FULL';
  targetRub: number;
  confirmedPaidRub: number;
}): number {
  if (params.state !== 'REQUIRED') {
    return 0;
  }
  const remaining = params.targetRub - params.confirmedPaidRub;
  return remaining > 0 ? Number(remaining.toFixed(2)) : 0;
}
