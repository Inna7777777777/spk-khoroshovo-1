import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canReadPaymentStatus } from './payment-access.js';

describe('payment status access policy', () => {
  it('allows the verified rightsholder regardless of their selected role', () => {
    assert.equal(canReadPaymentStatus(['GARDENER_MEMBER'], true), true);
    assert.equal(canReadPaymentStatus(['USER_NON_MEMBER'], true), true);
  });

  it('allows all roles explicitly granted read-all billing access', () => {
    for (const role of ['ADMIN', 'BOARD', 'ACCOUNTANT', 'AUDITOR'] as const) {
      assert.equal(canReadPaymentStatus([role], false), true, role);
    }
  });

  it('does not grant payment access based on chairman status alone', () => {
    assert.equal(canReadPaymentStatus(['CHAIRMAN'], false), false);
  });

  it('uses additive assigned roles, not the currently selected UI role', () => {
    assert.equal(canReadPaymentStatus(['GARDENER_MEMBER', 'BOARD'], false), true);
    assert.equal(canReadPaymentStatus(['USER_NON_MEMBER', 'ACCOUNTANT'], false), true);
  });

  it('denies unrelated users without a read-all billing permission', () => {
    assert.equal(canReadPaymentStatus(['GARDENER_MEMBER'], false), false);
    assert.equal(canReadPaymentStatus(['USER_NON_MEMBER'], false), false);
  });
});
