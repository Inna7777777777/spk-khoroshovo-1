import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Prisma } from '@spk/db';
import {
  calculateChargePenalty,
  calculateOutstanding,
  calculatePenalty,
  calculatePenaltyStartDate,
  calculateTariffAmount,
  automaticChargeCategories,
} from './billing.js';

const d = (value: string) => new Prisma.Decimal(value);
const date = (value: string) => new Date(value + 'T00:00:00.000Z');

describe('billing calculations', () => {
  it('calculates daily penalties with decimal precision and rounds to kopecks', () => {
    assert.equal(calculatePenalty({
      principalRub: d('1000'), dailyRate: d('0.001'), overdueDays: 10,
    }).toFixed(2), '10.00');
    assert.equal(calculatePenalty({
      principalRub: d('12.34'), dailyRate: d('0.001'), overdueDays: 1,
    }).toFixed(2), '0.01');
  });

  it('caps penalty against the original charge base after partial principal payments', () => {
    assert.equal(calculatePenalty({
      principalRub: d('400'),
      capBaseRub: d('1000'),
      dailyRate: d('0.1'),
      overdueDays: 100,
      maxPenaltyRatio: d('100'),
    }).toFixed(2), '1000.00');
  });

  it('uses the principal as the cap base when no original base is supplied', () => {
    assert.equal(calculatePenalty({
      principalRub: d('400'),
      dailyRate: d('0.1'),
      overdueDays: 100,
      maxPenaltyRatio: d('100'),
    }).toFixed(2), '400.00');
  });

  it('honors maximum penalty days and a lower percentage cap', () => {
    assert.equal(calculatePenalty({
      principalRub: d('1000'),
      dailyRate: d('0.01'),
      overdueDays: 100,
      maxPenaltyDays: 5,
      maxPenaltyRatio: d('2'),
    }).toFixed(2), '20.00');
  });

  it('rejects invalid day counts, negative amounts and invalid penalty ratios', () => {
    assert.throws(() => calculatePenalty({ principalRub: d('10'), dailyRate: d('0.1'), overdueDays: -1 }), RangeError);
    assert.throws(() => calculatePenalty({ principalRub: d('-1'), dailyRate: d('0.1'), overdueDays: 1 }), RangeError);
    assert.throws(() => calculatePenalty({ principalRub: d('10'), dailyRate: d('-0.1'), overdueDays: 1 }), RangeError);
    assert.throws(() => calculatePenalty({
      principalRub: d('10'), capBaseRub: d('-1'), dailyRate: d('0.1'), overdueDays: 1, maxPenaltyRatio: d('100'),
    }), RangeError);
    assert.throws(() => calculatePenalty({
      principalRub: d('10'), dailyRate: d('0.1'), overdueDays: 1, maxPenaltyRatio: d('100.01'),
    }), RangeError);
  });

  it('never returns a negative outstanding balance after over-allocation', () => {
    assert.equal(calculateOutstanding(d('100'), d('25')).toFixed(2), '75.00');
    assert.equal(calculateOutstanding(d('100'), d('120')).toFixed(2), '0.00');
  });

  it('starts the membership grace period using calendar months and clamps month-end dates', () => {
    assert.equal(
      calculatePenaltyStartDate('MEMBERSHIP_FEE', date('2024-12-31'), 2)?.toISOString(),
      '2025-02-28T00:00:00.000Z',
    );
    assert.equal(calculatePenaltyStartDate('INFRASTRUCTURE_USE', date('2024-01-01'), 2), null);
    assert.throws(() => calculatePenaltyStartDate('MEMBERSHIP_FEE', date('2024-01-01'), 1), RangeError);
  });

  it('does not accrue membership penalties during the grace period and starts the next day', () => {
    const input = {
      category: 'MEMBERSHIP_FEE' as const,
      principalRub: d('1000'),
      capBaseRub: d('1000'),
      dueDate: date('2024-01-10'),
      dailyRate: d('0.001'),
      graceMonths: 2,
      maxPenaltyRatio: d('100'),
    };
    const graceEnd = calculateChargePenalty({ ...input, asOf: date('2024-03-10') });
    assert.equal(graceEnd.overdueDays, 0);
    assert.equal(graceEnd.penaltyRub.toFixed(2), '0.00');

    const firstDay = calculateChargePenalty({ ...input, asOf: date('2024-03-11') });
    assert.equal(firstDay.overdueDays, 1);
    assert.equal(firstDay.penaltyRub.toFixed(2), '1.00');

    const secondDay = calculateChargePenalty({ ...input, asOf: date('2024-03-12') });
    assert.equal(secondDay.overdueDays, 2);
    assert.equal(secondDay.penaltyRub.toFixed(2), '2.00');
  });

  it('uses 12 sotkas as the default tariff base and scales area proportionally', () => {
    assert.equal(calculateTariffAmount(d('1200'), d('12'), d('12')).toFixed(2), '1200.00');
    assert.equal(calculateTariffAmount(d('1200'), d('24'), d('12')).toFixed(2), '2400.00');
  });

  it('does not generate infrastructure-use charges without an individual contract', () => {
    assert.deepEqual(automaticChargeCategories(), ['RESERVE_FUND', 'MEMBERSHIP_FEE']);
    assert.throws(() => automaticChargeCategories(['INFRASTRUCTURE_USE']), /INFRASTRUCTURE_USE_REQUIRES_INDIVIDUAL_CONTRACT/);
  });

  it('calculates proportional tariff amounts with kopeck rounding', () => {
    assert.equal(calculateTariffAmount(d('100'), d('2'), d('3')).toFixed(2), '66.67');
    assert.equal(calculateTariffAmount(d('100'), d('0'), d('3')).toFixed(2), '0.00');
    assert.throws(() => calculateTariffAmount(d('100'), d('2'), d('0')), RangeError);
  });
});
