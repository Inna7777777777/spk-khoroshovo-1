import { appendAuditLog } from '@spk/audit';
import { Prisma, type PrismaClient } from '@spk/db';
import type { AuthenticatedActor } from './authorization.js';
import { requirePermission } from './authorization.js';

const ZERO = new Prisma.Decimal('0');

function positiveMoney(value: string): Prisma.Decimal {
  const amount = new Prisma.Decimal(value);
  if (!amount.isFinite() || amount.lessThanOrEqualTo(ZERO) || amount.decimalPlaces() > 2) {
    throw new RangeError('SHARE_AMOUNT_MUST_BE_POSITIVE_RUBLES_WITH_KOPECK_PRECISION');
  }
  return amount;
}

export function calculateShareOutstanding(amountRub: Prisma.Decimal, allocatedRub: Prisma.Decimal): Prisma.Decimal {
  const result = amountRub.sub(allocatedRub);
  return result.greaterThan(ZERO) ? result.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP) : ZERO;
}

export function calculatePaymentUnallocatedBalance(
  amountRub: Prisma.Decimal,
  chargeAllocationsRub: Prisma.Decimal,
  shareAllocationsRub: Prisma.Decimal,
): Prisma.Decimal {
  const result = amountRub.sub(chargeAllocationsRub).sub(shareAllocationsRub);
  return result.greaterThan(ZERO) ? result.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP) : ZERO;
}

/**
 * Creates one documented share obligation for an active member.
 * The amount and due date must come from an approved primary document; no tariff
 * or historical default is inferred here. Founders and serving Board members
 * are excluded under the charter exemption and cannot be charged through this path.
 */
export async function createShareContributionObligation(
  db: PrismaClient,
  actor: AuthenticatedActor,
  input: { membershipId: string; amountRub: string; dueDate: Date; basisRef: string },
  ip?: string,
) {
  requirePermission(actor, 'billing:write');
  const amountRub = positiveMoney(input.amountRub);
  if (!(input.dueDate instanceof Date) || Number.isNaN(input.dueDate.getTime())) throw new RangeError('SHARE_DUE_DATE_INVALID');
  if (!input.basisRef.trim() || input.basisRef.length > 200) throw new RangeError('SHARE_BASIS_REFERENCE_REQUIRED');

  return db.$transaction(async (tx) => {
    const membership = await tx.cooperativeMembership.findUnique({
      where: { id: input.membershipId },
      select: { id: true, userId: true, status: true, isFounder: true },
    });
    if (!membership || membership.status !== 'ACTIVE') throw new Error('ACTIVE_MEMBERSHIP_REQUIRED');
    const servingBoardTerm = await tx.boardTerm.findFirst({
      where: { userId: membership.userId, endedAt: null, termEndsAt: { gte: new Date() } },
      select: { id: true },
    });
    if (membership.isFounder || servingBoardTerm) throw new Error('SHARE_CONTRIBUTION_EXEMPT_BY_CHARTER');
    const existing = await tx.shareContributionObligation.findUnique({ where: { membershipId: membership.id } });
    if (existing) {
      if (!existing.amountRub.equals(amountRub) || existing.basisRef !== input.basisRef || existing.dueDate.getTime() !== input.dueDate.getTime()) {
        throw new Error('SHARE_OBLIGATION_ALREADY_EXISTS_WITH_DIFFERENT_TERMS');
      }
      return { status: 'EXISTING' as const, obligation: existing };
    }
    const obligation = await tx.shareContributionObligation.create({
      data: { membershipId: membership.id, amountRub, dueDate: input.dueDate, basisRef: input.basisRef.trim() },
    });
    await appendAuditLog(tx, {
      actorId: actor.userId,
      action: 'SHARE_CONTRIBUTION_OBLIGATION_CREATED',
      entity: 'ShareContributionObligation',
      entityId: obligation.id,
      meta: { membershipId: membership.id, amountRub: amountRub.toFixed(2), dueDate: input.dueDate.toISOString(), basisRef: input.basisRef.trim() },
      ip,
    });
    return { status: 'CREATED' as const, obligation };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

/**
 * Allocates only a payment already confirmed by the trusted server-side bank/acquirer flow.
 * QR creation, redirect, or user-submitted proof never changes Payment.status and cannot pass.
 */
export async function allocateConfirmedSharePayment(
  db: PrismaClient,
  actor: AuthenticatedActor,
  input: { obligationId: string; paymentId: string; amountRub: string },
  ip?: string,
) {
  requirePermission(actor, 'billing:write');
  const amountRub = positiveMoney(input.amountRub);
  return db.$transaction(async (tx) => {
    const [obligation, payment] = await Promise.all([
      tx.shareContributionObligation.findUnique({ where: { id: input.obligationId }, include: { allocations: true } }),
      tx.payment.findUnique({ where: { id: input.paymentId }, include: { allocations: true, shareAllocations: true } }),
    ]);
    if (!obligation) throw new Error('SHARE_OBLIGATION_NOT_FOUND');
    if (!payment) throw new Error('PAYMENT_NOT_FOUND');
    if (payment.status !== 'SUCCEEDED') throw new Error('PAYMENT_NOT_CONFIRMED_BY_PROVIDER');
    const existing = payment.shareAllocations.find((item) => item.obligationId === obligation.id);
    if (existing) {
      if (!existing.amountRub.equals(amountRub)) throw new Error('SHARE_ALLOCATION_IDEMPOTENCY_CONFLICT');
      return { status: 'EXISTING' as const, allocation: existing };
    }
    const alreadyAllocatedToObligation = obligation.allocations.reduce((sum, item) => sum.add(item.amountRub), ZERO);
    const outstanding = calculateShareOutstanding(obligation.amountRub, alreadyAllocatedToObligation);
    if (amountRub.greaterThan(outstanding)) throw new Error('SHARE_ALLOCATION_EXCEEDS_OUTSTANDING');
    const chargeAllocations = payment.allocations.reduce((sum, item) => sum.add(item.amountRub), ZERO);
    const shareAllocations = payment.shareAllocations.reduce((sum, item) => sum.add(item.amountRub), ZERO);
    const paymentBalance = calculatePaymentUnallocatedBalance(payment.amountRub, chargeAllocations, shareAllocations);
    if (amountRub.greaterThan(paymentBalance)) throw new Error('PAYMENT_AMOUNT_ALREADY_ALLOCATED');
    const allocation = await tx.membershipShareAllocation.create({
      data: { obligationId: obligation.id, paymentId: payment.id, amountRub },
    });
    await appendAuditLog(tx, {
      actorId: actor.userId,
      action: 'SHARE_CONTRIBUTION_PAYMENT_ALLOCATED',
      entity: 'MembershipShareAllocation',
      entityId: allocation.id,
      meta: { obligationId: obligation.id, paymentId: payment.id, amountRub: amountRub.toFixed(2), paymentStatus: payment.status },
      ip,
    });
    return { status: 'ALLOCATED' as const, allocation };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
