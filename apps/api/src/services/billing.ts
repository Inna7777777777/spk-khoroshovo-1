import { Prisma } from '@spk/db';

export interface PenaltyInput {
  principalRub: Prisma.Decimal;
  dailyRate: Prisma.Decimal;
  overdueDays: number;
  maxPenaltyDays?: number | null;
  maxPenaltyRatio?: Prisma.Decimal | null;
}

/** Calculates a penalty using Decimal only; maxPenaltyRatio is a percentage (e.g. 5.00 = 5%). */
export function calculatePenalty(input: PenaltyInput): Prisma.Decimal {
  if (!Number.isInteger(input.overdueDays) || input.overdueDays < 0) {
    throw new RangeError('overdueDays must be a non-negative integer');
  }
  if (input.principalRub.isNegative() || input.dailyRate.isNegative()) {
    throw new RangeError('principal and daily rate must not be negative');
  }
  const days = input.maxPenaltyDays == null
    ? input.overdueDays
    : Math.min(input.overdueDays, Math.max(0, input.maxPenaltyDays));
  let penalty = input.principalRub
    .mul(input.dailyRate)
    .mul(days)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  if (input.maxPenaltyRatio != null) {
    const cap = input.principalRub
      .mul(input.maxPenaltyRatio)
      .div(100)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    if (penalty.greaterThan(cap)) penalty = cap;
  }
  return penalty;
}

export function calculateOutstanding(
  principalRub: Prisma.Decimal,
  allocatedPrincipalRub: Prisma.Decimal,
): Prisma.Decimal {
  const outstanding = principalRub.sub(allocatedPrincipalRub);
  return outstanding.greaterThan(0)
    ? outstanding.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
    : new Prisma.Decimal(0);
}
