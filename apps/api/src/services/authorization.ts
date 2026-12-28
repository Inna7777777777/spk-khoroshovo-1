import { PERMISSIONS, hasPermission, type Permission, type RoleCode } from '@spk/permissions';

export interface AuthenticatedActor {
  userId: string;
  roles: readonly RoleCode[];
}

export class ServiceAuthorizationError extends Error {
  constructor(permission: Permission) {
    super(`FORBIDDEN:${permission}`);
    this.name = 'ServiceAuthorizationError';
  }
}

export function requirePermission(actor: AuthenticatedActor, permission: Permission): void {
  if (!actor?.userId || !hasPermission(actor.roles, permission)) {
    throw new ServiceAuthorizationError(permission);
  }
}

export function hasAnyPermission(actor: AuthenticatedActor, permissions: readonly Permission[]): boolean {
  return permissions.some((permission) => hasPermission(actor.roles, permission));
}

/** Platform administration follows the assigned ADMIN role, not the selected UI role. */
export function isPlatformAdmin(roles: readonly RoleCode[]): boolean {
  return hasPermission(roles, 'users:manage');
}

/** Full plot registry visibility follows all assigned roles, not the selected UI role. */
export function canReadAllPlots(roles: readonly RoleCode[]): boolean {
  return hasPermission(roles, 'plots:read_all');
}

/** Only elected operational officers need direct rightsholder contact fields in the full plot register. */
export function canReadPlotContacts(roles: readonly RoleCode[]): boolean {
  return roles.includes('CHAIRMAN') || roles.includes('BOARD');
}

/** Permissions exposed to clients reflect every assigned role, not only the selected cabinet. */
export function permissionsForRoles(roles: readonly RoleCode[]): Permission[] {
  return PERMISSIONS.filter((permission) => hasPermission(roles, permission));
}
