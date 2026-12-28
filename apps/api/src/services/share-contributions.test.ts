import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Prisma } from '@spk/db';
import { calculatePaymentUnallocatedBalance, calculateShareOutstanding } from './share-contributions.js';

const d = (value: string) => new Prisma.Decimal(value);

describe('membership share contribution accounting', () => {
  it('keeps an obligation balance non-negative after partial and excess allocations', () => {
    assert.equal(calculateShareOutstanding(d('200000'), d('50000')).toFixed(2), '150000.00');
    assert.equal(calculateShareOutstanding(d('200000'), d('250000')).toFixed(2), '0.00');
  });

  it('does not allow charge and share allocations to exceed confirmed payment amount', () => {
    assert.equal(calculatePaymentUnallocatedBalance(d('10000'), d('6000'), d('3000')).toFixed(2), '1000.00');
    assert.equal(calculatePaymentUnallocatedBalance(d('10000'), d('6000'), d('5000')).toFixed(2), '0.00');
  });
});
