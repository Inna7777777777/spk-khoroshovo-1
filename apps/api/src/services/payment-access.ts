import { hasPermission, type RoleCode } from '@spk/permissions';

/**
 * Payment status is visible to the rightsholder of the associated plot and to
 * cooperative roles explicitly granted read-all billing access. The selected
 * UI role is not an authorization boundary; assigned roles are additive.
 */
export function canReadPaymentStatus(roles: readonly RoleCode[], ownsPlot: boolean): boolean {
  return ownsPlot || hasPermission(roles, 'billing:read_all');
}
