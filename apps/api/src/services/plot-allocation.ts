import type { PrismaClient } from '@spk/db';
import { appendAuditLog } from '@spk/audit';
import { requirePermission, type AuthenticatedActor } from './authorization.js';

export type PlotTransferInput = {
  fullName?: string;
  phone?: string;
  decisionDate?: string;
  protocolRef?: string;
  status?: 'OCCUPIED_MEMBER' | 'OCCUPIED_NON_MEMBER';
};

export async function transferUnassignedPlot(db: PrismaClient, actor: AuthenticatedActor, plotNumber: string, input: PlotTransferInput, ip?: string) {
  requirePermission(actor, 'plots:write');
  const fullName = input.fullName?.trim() ?? '';
  const phone = input.phone?.trim() ?? '';
  const protocolRef = input.protocolRef?.trim() ?? '';
  if (!fullName || !/^\+[1-9]\d{7,14}$/.test(phone) || !input.decisionDate || !protocolRef || !['OCCUPIED_MEMBER','OCCUPIED_NON_MEMBER'].includes(input.status ?? '')) throw new Error('PLOT_TRANSFER_INPUT_INVALID');
  const decisionDate = new Date(input.decisionDate);
  if (Number.isNaN(decisionDate.getTime()) || decisionDate > new Date()) throw new Error('PLOT_TRANSFER_DATE_INVALID');

  return db.$transaction(async tx => {
    const plot = await tx.plot.findUnique({ where: { plotNumber }, select: { id: true, status: true, ownerUserId: true } });
    if (!plot) throw new Error('PLOT_NOT_FOUND');
    if (plot.status !== 'UNASSIGNED' || plot.ownerUserId) throw new Error('PLOT_NOT_UNASSIGNED');

    // A board decision may link an existing, self-registered person to a plot,
    // but must not create an account or manufacture that person's PDN consent.
    const user = await tx.user.findUnique({
      where: { phone },
      select: { id: true, fullName: true, consentAcceptedAt: true },
    });
    if (!user) throw new Error('PLOT_TRANSFER_USER_MUST_REGISTER');
    if (user.fullName.trim() !== fullName) throw new Error('PLOT_TRANSFER_NAME_MISMATCH');
    if (!user.consentAcceptedAt) throw new Error('PDN_CONSENT_REQUIRED');

    if (input.status === 'OCCUPIED_MEMBER') {
      const membership = await tx.cooperativeMembership.findFirst({
        where: { userId: user.id, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!membership) throw new Error('MEMBERSHIP_CONFIRMATION_REQUIRED');
    }

    const now = new Date();
    const saved = await tx.plot.update({
      where: { id: plot.id },
      data: {
        ownerUserId: user.id,
        ownerPhone: phone,
        ownerFullName: fullName,
        status: input.status!,
        distributionStage: 'TRANSFERRED',
        membershipDate: input.status === 'OCCUPIED_MEMBER' ? decisionDate : null,
      },
    });
    await tx.plotTenure.updateMany({ where: { plotId: plot.id, validTo: null }, data: { validTo: decisionDate } });
    await tx.plotTenure.create({ data: { plotId: plot.id, userId: user.id, rightKind: 'OWNERSHIP', docRef: protocolRef, validFrom: decisionDate } });
    await tx.plotStatusHistory.create({
      data: {
        plotId: plot.id,
        fromStatus: 'UNASSIGNED',
        toStatus: input.status!,
        reason: 'Передача участка по решению ' + protocolRef + ' от ' + decisionDate.toISOString().slice(0, 10),
        changedById: actor.userId,
        changedAt: now,
      },
    });
    await appendAuditLog(tx, {
      actorId: actor.userId,
      action: 'PLOT_TRANSFERRED_FROM_UNASSIGNED',
      entity: 'Plot',
      entityId: plot.id,
      meta: { plotNumber, ownerUserId: user.id, status: input.status, decisionDate: decisionDate.toISOString(), protocolRef },
      ip,
    });
    return { plotNumber: saved.plotNumber, status: saved.status, ownerUserId: saved.ownerUserId, transferredAt: now.toISOString() };
  });
}

export type PlotOwnerConfirmationInput = {
  decisionDate?: string;
  protocolRef?: string;
};

export async function confirmExistingPlotOwner(db: PrismaClient, actor: AuthenticatedActor, plotNumber: string, input: PlotOwnerConfirmationInput, ip?: string) {
  requirePermission(actor, 'plots:write');
  const protocolRef = input.protocolRef?.trim() ?? '';
  if (!protocolRef || !input.decisionDate) throw new Error('PLOT_OWNER_CONFIRMATION_INPUT_INVALID');
  const decisionDate = new Date(input.decisionDate);
  if (Number.isNaN(decisionDate.getTime()) || decisionDate > new Date()) throw new Error('PLOT_TRANSFER_DATE_INVALID');

  return db.$transaction(async tx => {
    const plot = await tx.plot.findUnique({
      where: { plotNumber },
      select: { id: true, status: true, ownerUserId: true, ownerPhone: true, ownerFullName: true },
    });
    if (!plot) throw new Error('PLOT_NOT_FOUND');
    if (plot.ownerUserId) throw new Error('PLOT_OWNER_ALREADY_LINKED');
    if (!plot.ownerPhone || !plot.ownerFullName) throw new Error('PLOT_OWNER_DETAILS_REQUIRED');
    if (plot.status !== 'OCCUPIED_MEMBER' && plot.status !== 'OCCUPIED_NON_MEMBER') throw new Error('PLOT_OWNER_STATUS_INVALID');

    const user = await tx.user.findUnique({
      where: { phone: plot.ownerPhone },
      select: { id: true, fullName: true, consentAcceptedAt: true },
    });
    if (!user) throw new Error('PLOT_OWNER_MUST_REGISTER');
    if (user.fullName.trim() !== plot.ownerFullName.trim()) throw new Error('PLOT_TRANSFER_NAME_MISMATCH');
    if (!user.consentAcceptedAt) throw new Error('PDN_CONSENT_REQUIRED');

    if (plot.status === 'OCCUPIED_MEMBER') {
      const membership = await tx.cooperativeMembership.findFirst({
        where: { userId: user.id, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!membership) throw new Error('MEMBERSHIP_CONFIRMATION_REQUIRED');
    }

    const activeTenure = await tx.plotTenure.findFirst({
      where: { plotId: plot.id, validTo: null },
      select: { id: true },
    });
    if (activeTenure) throw new Error('PLOT_OWNER_TENURE_ALREADY_ACTIVE');

    const confirmedAt = new Date();
    await tx.plot.update({ where: { id: plot.id }, data: { ownerUserId: user.id } });
    await tx.plotTenure.create({
      data: { plotId: plot.id, userId: user.id, rightKind: 'OWNERSHIP', docRef: protocolRef, validFrom: decisionDate },
    });
    await appendAuditLog(tx, {
      actorId: actor.userId,
      action: 'PLOT_EXISTING_OWNER_CONFIRMED',
      entity: 'Plot',
      entityId: plot.id,
      meta: { plotNumber, ownerUserId: user.id, decisionDate: decisionDate.toISOString(), protocolRef },
      ip,
    });
    return { plotNumber, ownerUserId: user.id, confirmedAt: confirmedAt.toISOString() };
  });
}
