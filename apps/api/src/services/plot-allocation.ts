import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { PrismaClient } from '@spk/db';
import { appendAuditLog } from '@spk/audit';
import { requirePermission, type AuthenticatedActor } from './authorization.js';

export type PlotTransferInput = {
  fullName?: string;
  phone?: string;
  decisionDate?: string;
  protocolRef?: string;
  status?: 'OCCUPIED_MEMBER' | 'OCCUPIED_NON_MEMBER';
  consentAccepted?: boolean;
};

export async function transferUnassignedPlot(db: PrismaClient, actor: AuthenticatedActor, plotNumber: string, input: PlotTransferInput, ip?: string) {
  requirePermission(actor, 'plots:write');
  const fullName = input.fullName?.trim() ?? '';
  const phone = input.phone?.trim() ?? '';
  const protocolRef = input.protocolRef?.trim() ?? '';
  if (!fullName || !/^\\+[1-9]\\d{7,14}$/.test(phone) || !input.decisionDate || !protocolRef || !['OCCUPIED_MEMBER','OCCUPIED_NON_MEMBER'].includes(input.status ?? '')) throw new Error('PLOT_TRANSFER_INPUT_INVALID');
  const decisionDate = new Date(input.decisionDate);
  if (Number.isNaN(decisionDate.getTime())) throw new Error('PLOT_TRANSFER_DATE_INVALID');
  if (input.consentAccepted !== true) throw new Error('PDN_CONSENT_REQUIRED');

  return db.$transaction(async tx => {
    const plot = await tx.plot.findUnique({ where: { plotNumber }, select: { id: true, status: true, ownerUserId: true } });
    if (!plot) throw new Error('PLOT_NOT_FOUND');
    if (plot.status !== 'UNASSIGNED' || plot.ownerUserId) throw new Error('PLOT_NOT_UNASSIGNED');

    let user = await tx.user.findUnique({ where: { phone }, select: { id: true, fullName: true } });
    const now = new Date();
    if (user && user.fullName.trim() !== fullName) throw new Error('PLOT_TRANSFER_NAME_MISMATCH');

    // The board can record the new right-holder in the same transfer operation.
    // A random, undisclosed credential prevents an unverified account from being
    // used to sign in; the person must complete the normal credential recovery flow.
    if (!user) {
      const passwordHash = await bcrypt.hash(randomBytes(32).toString('base64url'), 12);
      const role = input.status === 'OCCUPIED_MEMBER' ? 'GARDENER_MEMBER' : 'USER_NON_MEMBER';
      user = await tx.user.create({
        data: {
          phone,
          fullName,
          passwordHash,
          activeRole: role,
          consentAcceptedAt: now,
          consentPolicyVersion: '2026-12-v1',
          consentSource: 'plot_transfer',
          roles: { create: { role } },
        },
        select: { id: true, fullName: true },
      });
    } else {
      await tx.user.update({
        where: { id: user.id },
        data: { consentAcceptedAt: now, consentPolicyVersion: '2026-12-v1', consentSource: 'plot_transfer' },
      });
    }

    await appendAuditLog(tx, { actorId: actor.userId, action: 'PDN_CONSENT_GRANTED', entity: 'User', entityId: user.id, meta: { policyVersion: '2026-12-v1', source: 'plot_transfer' }, ip });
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
