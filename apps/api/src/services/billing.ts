import { appendAuditLog } from '@spk/audit';
import { Prisma, type PrismaClient } from '@spk/db';
import { hasPermission, type Permission } from '@spk/permissions';
import type { ChargeCategoryContract as ChargeCategory } from '@spk/contracts';
import { requirePermission, type AuthenticatedActor } from './authorization.js';
import { hasDirectMosenergoContract } from './receipts.js';

const ZERO = new Prisma.Decimal('0');
const ONE_HUNDRED = new Prisma.Decimal('100');
const KOPECKS = 2;

export interface PenaltyInput {
  principalRub: Prisma.Decimal;
  dailyRate: Prisma.Decimal;
  overdueDays: number;
  maxPenaltyDays?: number | null;
  maxPenaltyRatio?: Prisma.Decimal | null;
  capBaseRub?: Prisma.Decimal | null;
}

export function calculatePenalty(input: PenaltyInput): Prisma.Decimal {
  if (!Number.isInteger(input.overdueDays) || input.overdueDays < 0) throw new RangeError('overdueDays must be a non-negative integer');
  if (input.principalRub.isNegative() || input.dailyRate.isNegative()) throw new RangeError('principal and daily rate must not be negative');
  const days = input.maxPenaltyDays == null ? input.overdueDays : Math.min(input.overdueDays, Math.max(0, input.maxPenaltyDays));
  let penalty = input.principalRub.mul(input.dailyRate).mul(days).toDecimalPlaces(KOPECKS, Prisma.Decimal.ROUND_HALF_UP);
  if (input.maxPenaltyRatio != null) {
    if (input.maxPenaltyRatio.isNegative() || input.maxPenaltyRatio.greaterThan(ONE_HUNDRED)) throw new RangeError('maxPenaltyRatio must be between 0 and 100 percent');
    const capBase = input.capBaseRub ?? input.principalRub;
    if (capBase.isNegative()) throw new RangeError('cap base must not be negative');
    const cap = capBase.mul(input.maxPenaltyRatio).div(ONE_HUNDRED).toDecimalPlaces(KOPECKS, Prisma.Decimal.ROUND_HALF_UP);
    if (penalty.greaterThan(cap)) penalty = cap;
  }
  return penalty;
}

export function calculateOutstanding(principalRub: Prisma.Decimal, allocatedPrincipalRub: Prisma.Decimal): Prisma.Decimal {
  const outstanding = principalRub.sub(allocatedPrincipalRub);
  return outstanding.greaterThan(ZERO) ? outstanding.toDecimalPlaces(KOPECKS, Prisma.Decimal.ROUND_HALF_UP) : ZERO;
}

function addCalendarMonths(date: Date, months: number): Date {
  const result = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

export function calculatePenaltyStartDate(category: ChargeCategory, dueDate: Date, graceMonths: number): Date | null {
  if (category !== 'MEMBERSHIP_FEE') return null;
  if (!Number.isInteger(graceMonths) || graceMonths < 2) throw new RangeError('Charter clause 6.3 requires at least two grace months');
  return addCalendarMonths(dueDate, graceMonths);
}

export function calculateChargePenalty(input: {
  category: ChargeCategory; principalRub: Prisma.Decimal; capBaseRub?: Prisma.Decimal; dueDate: Date; asOf: Date;
  dailyRate: Prisma.Decimal; graceMonths: number; maxPenaltyRatio: Prisma.Decimal; maxPenaltyDays?: number | null;
}): { penaltyRub: Prisma.Decimal; overdueDays: number; penaltyStartDate: Date | null } {
  const penaltyStartDate = calculatePenaltyStartDate(input.category, input.dueDate, input.graceMonths);
  if (!penaltyStartDate || input.asOf <= penaltyStartDate) return { penaltyRub: ZERO, overdueDays: 0, penaltyStartDate };
  const start = new Date(penaltyStartDate);
  start.setUTCDate(start.getUTCDate() + 1);
  const overdueDays = Math.max(0, Math.floor((Date.UTC(input.asOf.getUTCFullYear(), input.asOf.getUTCMonth(), input.asOf.getUTCDate()) - Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate())) / 86_400_000) + 1);
  return { penaltyRub: calculatePenalty({ principalRub: input.principalRub, dailyRate: input.dailyRate, overdueDays, maxPenaltyDays: input.maxPenaltyDays, maxPenaltyRatio: input.maxPenaltyRatio, capBaseRub: input.capBaseRub }), overdueDays, penaltyStartDate };
}

function dueDateFor(periodYm: string, dueDay: number): Date {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodYm)) throw new RangeError('periodYm must use YYYY-MM');
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) throw new RangeError('dueDayNextMonth must be between 1 and 28');
  const [year, month] = periodYm.split('-').map(Number);
  return new Date(Date.UTC(year!, month!, dueDay));
}

export function calculateTariffAmount(amountRub: Prisma.Decimal, areaSotka: Prisma.Decimal, baseSotka: Prisma.Decimal): Prisma.Decimal {
  if (amountRub.isNegative() || areaSotka.isNegative() || baseSotka.lessThanOrEqualTo(ZERO)) throw new RangeError('Invalid tariff base or plot area');
  return amountRub.mul(areaSotka).div(baseSotka).toDecimalPlaces(KOPECKS, Prisma.Decimal.ROUND_HALF_UP);
}

export function automaticChargeCategories(categories?: ChargeCategory[]): ChargeCategory[] {
  const selected = categories ?? ['RESERVE_FUND', 'MEMBERSHIP_FEE'];
  if (selected.includes('INFRASTRUCTURE_USE')) throw new Error('INFRASTRUCTURE_USE_REQUIRES_INDIVIDUAL_CONTRACT');
  if (selected.some(category => !(['RESERVE_FUND', 'MEMBERSHIP_FEE'] as ChargeCategory[]).includes(category))) throw new Error('UNSUPPORTED_AUTOMATIC_CHARGE_CATEGORY');
  return selected;
}

export async function generatePeriodCharges(db: PrismaClient, actor: AuthenticatedActor, input: { periodYm: string; categories?: ChargeCategory[] }) {
  requirePermission(actor, 'billing:write');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.periodYm)) throw new RangeError('periodYm must use YYYY-MM');
  const categories = automaticChargeCategories(input.categories);
  return db.$transaction(async (tx) => {
    const created: Array<{ id: string; category: ChargeCategory; plotId: string }> = [];
    const tariffs = await tx.tariffVersion.findMany({
      where: { category: { in: categories }, effectiveFrom: { lte: new Date(input.periodYm + '-01T00:00:00.000Z') }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date(input.periodYm + '-01T00:00:00.000Z') } }] },
      orderBy: { effectiveFrom: 'desc' },
    });
    const tariffByCategory = new Map<ChargeCategory, (typeof tariffs)[number]>();
    for (const tariff of tariffs) if (!tariffByCategory.has(tariff.category)) tariffByCategory.set(tariff.category, tariff);

    const plots = await tx.plot.findMany({
      where: { status: { not: 'UNVERIFIED' } },
      include: { tenures: { where: { validTo: null }, select: { userId: true, rightKind: true } } },
    });
    const tenureUserIds = [...new Set(plots.flatMap((plot) => plot.tenures.map((tenure) => tenure.userId)))];
    const activeMemberships = await tx.cooperativeMembership.findMany({ where: { userId: { in: tenureUserIds }, status: 'ACTIVE' }, select: { userId: true } });
    const activeMemberIds = new Set(activeMemberships.map((membership) => membership.userId));
    for (const plot of plots) {
      if (!plot.tenures.length || plot.tenures.some((t) => t.rightKind === 'UNKNOWN')) continue;
      const activeMembership = plot.tenures.some((tenure) => activeMemberIds.has(tenure.userId));
      for (const category of categories) {
        if (category === 'MEMBERSHIP_FEE' && !activeMembership) continue;
        if (category === 'ELECTRICITY') continue; // Electricity is accrued only from verified meter readings.
        const tariff = tariffByCategory.get(category);
        if (!tariff) continue;
        if (category === 'MEMBERSHIP_FEE' && (tariff.graceMonths < 2 || !tariff.dailyPenaltyRate.equals(new Prisma.Decimal('0.001')) || !tariff.maxPenaltyRatio || tariff.maxPenaltyRatio.greaterThan(ONE_HUNDRED))) {
          throw new Error('MEMBERSHIP_TARIFF_CHARTER_CONFIGURATION_INVALID');
        }
        if (category === 'RESERVE_FUND' && tariff.category !== 'RESERVE_FUND') throw new Error('RESERVE_FUND_TARIFF_REQUIRED');
        const dueDay = tariff.dueDayNextMonth ?? 10;
        if (category === 'MEMBERSHIP_FEE' && dueDay !== 10) throw new Error('MEMBERSHIP_DUE_DAY_MUST_BE_10');
        const existing = await tx.charge.findFirst({ where: { plotId: plot.id, category, periodYm: input.periodYm }, select: { id: true } });
        if (existing) continue;
        const principalRub = calculateTariffAmount(tariff.amountRub, plot.areaSotka, tariff.baseSotka);
        const charge = await tx.charge.create({ data: { plotId: plot.id, tariffVersionId: tariff.id, category, basisRef: tariff.protocolRef, periodYm: input.periodYm, principalRub, dueDate: dueDateFor(input.periodYm, dueDay) } });
        created.push({ id: charge.id, category, plotId: plot.id });
      }
    }
    await appendAuditLog(tx, { actorId: actor.userId, action: 'BILLING_PERIOD_CHARGES_GENERATED', entity: 'Charge', meta: { periodYm: input.periodYm, categories, createdCount: created.length, skippedUnverifiedPlots: true } });
    return created;
  });
}

export async function accrueVerifiedElectricity(db: PrismaClient, actor: AuthenticatedActor, input: { periodYm: string }) {
  requirePermission(actor, 'billing:write');
  const tariff = await db.tariffVersion.findFirst({ where: { category: 'ELECTRICITY', effectiveFrom: { lte: new Date(input.periodYm + '-01T00:00:00.000Z') }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date(input.periodYm + '-01T00:00:00.000Z') } }] }, orderBy: { effectiveFrom: 'desc' } });
  if (!tariff) throw new Error('ELECTRICITY_TARIFF_NOT_FOUND');
  if ((tariff.dueDayNextMonth ?? 15) !== 15) throw new Error('ELECTRICITY_DUE_DAY_MUST_BE_15');
  return db.$transaction(async (tx) => {
    const readings = await tx.meterReading.findMany({ where: { periodYm: input.periodYm, verified: true }, include: { meter: { include: { plot: { include: { tenures: { where: { validTo: null } } } } } } } });
    const created = [];
    for (const reading of readings) {
      const plot = reading.meter.plot;
      if (plot.status === 'UNVERIFIED' || !plot.tenures.length || plot.tenures.some((t) => t.rightKind === 'UNKNOWN')) continue;
      if (await hasDirectMosenergoContract(tx as unknown as PrismaClient, plot.id)) continue;
      const previousPeriod = (() => { const [y,m] = input.periodYm.split('-').map(Number); const d = new Date(Date.UTC(y!,m!-2,1)); return d.toISOString().slice(0,7); })();
      const previous = await tx.meterReading.findFirst({ where: { meterId: reading.meterId, periodYm: previousPeriod, verified: true } });
      if (!previous || reading.value.lessThan(previous.value)) continue;
      const consumption = reading.value.sub(previous.value);
      const amount = consumption.mul(tariff.amountRub).toDecimalPlaces(KOPECKS, Prisma.Decimal.ROUND_HALF_UP);
      const exists = await tx.charge.findFirst({ where: { plotId: plot.id, category: 'ELECTRICITY', periodYm: input.periodYm }, select: { id: true } });
      if (exists) continue;
      const charge = await tx.charge.create({ data: { plotId: plot.id, tariffVersionId: tariff.id, category: 'ELECTRICITY', basisRef: `meter:${reading.meterId}:${input.periodYm}`, periodYm: input.periodYm, principalRub: amount, dueDate: dueDateFor(input.periodYm, tariff.dueDayNextMonth ?? 15) } });
      created.push(charge);
    }
    await appendAuditLog(tx, { actorId: actor.userId, action: 'ELECTRICITY_CHARGES_GENERATED', entity: 'Charge', meta: { periodYm: input.periodYm, createdCount: created.length } });
    return created;
  });
}

export async function accrueChargePenalty(db: PrismaClient, actor: AuthenticatedActor, chargeId: string, asOf = new Date()) {
  requirePermission(actor, 'billing:penalties');
  return db.$transaction(async (tx) => {
    const charge = await tx.charge.findUnique({ where: { id: chargeId }, include: { tariffVersion: true, allocations: { where: { target: 'PRINCIPAL' } } } });
    if (!charge) throw new Error('CHARGE_NOT_FOUND');
    const allocated = charge.allocations.reduce((sum, item) => sum.add(item.amountRub), ZERO);
    const outstanding = calculateOutstanding(charge.principalRub, allocated);
    if (outstanding.isZero() || charge.category !== 'MEMBERSHIP_FEE') return ZERO;
    if (!charge.tariffVersion.dailyPenaltyRate.equals(new Prisma.Decimal('0.001')) || charge.tariffVersion.graceMonths < 2) throw new Error('MEMBERSHIP_TARIFF_CHARTER_CONFIGURATION_INVALID');
    const result = calculateChargePenalty({ category: charge.category, principalRub: outstanding, capBaseRub: charge.principalRub, dueDate: charge.dueDate, asOf, dailyRate: charge.tariffVersion.dailyPenaltyRate, graceMonths: charge.tariffVersion.graceMonths, maxPenaltyRatio: charge.tariffVersion.maxPenaltyRatio ?? ONE_HUNDRED, maxPenaltyDays: charge.tariffVersion.maxPenaltyDays });
    const previous = await tx.penaltyCalculationLog.findFirst({ where: { chargeId }, orderBy: { calculatedAt: 'desc' } });
    if (previous && previous.overdueDays >= result.overdueDays) return previous.accruedRub;
    const log = await tx.penaltyCalculationLog.create({ data: { chargeId, overdueDays: result.overdueDays, baseRub: outstanding, dailyRate: charge.tariffVersion.dailyPenaltyRate, accruedRub: result.penaltyRub, formulaNote: 'Устав п. 6.3: льготный период 2 месяца; п. 5.19: 0,1% в день, максимум 100% суммы взноса.' } });
    await appendAuditLog(tx, { actorId: actor.userId, action: 'MEMBERSHIP_PENALTY_CALCULATED', entity: 'PenaltyCalculationLog', entityId: log.id, meta: { chargeId, overdueDays: result.overdueDays, penaltyRub: result.penaltyRub.toFixed(2) } });
    return log.accruedRub;
  });
}

export async function listCharges(db: PrismaClient, actor: AuthenticatedActor) {
  if (hasPermissionFor(actor, 'billing:read_all')) return db.charge.findMany({ include: { plot: true, tariffVersion: true, penalties: true, allocations: true }, orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }] });
  requirePermission(actor, 'billing:read_own');
  return db.charge.findMany({ where: { plot: { tenures: { some: { userId: actor.userId, validTo: null } } } }, include: { plot: true, penalties: true, allocations: true }, orderBy: { dueDate: 'asc' } });
}

function hasPermissionFor(actor: AuthenticatedActor, permission: Permission): boolean {
  return hasPermission(actor.roles, permission);
}
