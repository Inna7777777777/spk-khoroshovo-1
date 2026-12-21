import type { PrismaClient } from '@spk/db';
import { hasPermission } from '@spk/permissions';
import type { Permission } from '@spk/permissions';
import type { AuthenticatedActor } from './authorization.js';

function requireCabinet(actor: AuthenticatedActor, permission: Permission): void {
  if (!actor?.userId || !hasPermission(actor.roles, permission)) throw new Error(`FORBIDDEN:${permission}`);
}

export async function getMemberCabinet(db: PrismaClient, actor: AuthenticatedActor) {
  requireCabinet(actor, 'cabinet:member');
  const [memberships, tenures, charges, meetings] = await Promise.all([
    db.cooperativeMembership.findMany({ where: { userId: actor.userId }, orderBy: { joinedAt: 'desc' } }),
    db.plotTenure.findMany({ where: { userId: actor.userId, validTo: null }, include: { plot: { select: { id: true, plotNumber: true, status: true, areaSotka: true } } } }),
    db.charge.findMany({ where: { plot: { tenures: { some: { userId: actor.userId, validTo: null } } } }, include: { allocations: true, penalties: true, plot: { select: { plotNumber: true } } }, orderBy: { dueDate: 'asc' } }),
    db.meeting.findMany({ where: { snapshots: { some: { userId: actor.userId } } }, include: { snapshots: { where: { userId: actor.userId }, select: { canVote: true, reasonCode: true } }, agendaItems: true }, orderBy: { startsAt: 'desc' }, take: 20 }),
  ]);
  return { memberships, tenures, charges, meetings };
}

export async function getManagementCabinet(db: PrismaClient, actor: AuthenticatedActor, permission: 'cabinet:chairman'|'cabinet:board'|'cabinet:accountant'|'cabinet:auditor') {
  requireCabinet(actor, permission);
  const [plots, memberships, charges, events, recentAudit] = await Promise.all([
    hasPermission(actor.roles, 'plots:read_all') ? db.plot.findMany({ orderBy: { plotNumber: 'asc' }, select: { id: true, plotNumber: true, lineName: true, areaSotka: true, status: true, tenures: { where: { validTo: null }, select: { id: true, rightKind: true, validFrom: true } } } }) : Promise.resolve([]),
    hasPermission(actor.roles, 'membership:read_all') ? db.cooperativeMembership.findMany({ include: { user: { select: { id: true, fullName: true } } }, orderBy: { joinedAt: 'desc' }, take: 100 }) : Promise.resolve([]),
    hasPermission(actor.roles, 'billing:read_all') ? db.charge.findMany({ select: { id: true, category: true, periodYm: true, principalRub: true, dueDate: true, penalties: true, allocations: true, plot: { select: { id: true, plotNumber: true } } }, orderBy: { dueDate: 'asc' }, take: 200 }) : Promise.resolve([]),
    hasPermission(actor.roles, 'calendar:read') ? db.calendarEvent.findMany({ orderBy: { startsAt: 'asc' }, take: 100 }) : Promise.resolve([]),
    hasPermission(actor.roles, 'audit:read') ? db.auditLog.findMany({ select: { id: true, action: true, entity: true, entityId: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 50 }) : Promise.resolve([]),
  ]);
  return { plots, memberships, charges, events, recentAudit };
}

export async function getNonMemberCabinet(db: PrismaClient, actor: AuthenticatedActor) {
  requireCabinet(actor, 'cabinet:non_member');
  const [tenures, charges] = await Promise.all([
    db.plotTenure.findMany({ where: { userId: actor.userId, validTo: null }, include: { plot: { select: { id: true, plotNumber: true, status: true, areaSotka: true } } } }),
    db.charge.findMany({ where: { category: 'INFRASTRUCTURE_USE', plot: { tenures: { some: { userId: actor.userId, validTo: null } } } }, select: { id: true, category: true, periodYm: true, principalRub: true, dueDate: true, allocations: true, plot: { select: { id: true, plotNumber: true } } }, orderBy: { dueDate: 'asc' } }),
  ]);
  return { tenures, infrastructureCharges: charges };
}
