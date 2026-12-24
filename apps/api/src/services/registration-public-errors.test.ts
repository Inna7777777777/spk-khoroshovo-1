import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { publicRegistrationErrorCode } from './registration.js';

describe('public registration error privacy', () => {
  it('does not reveal whether a plot number or contact already exists', () => {
    assert.equal(publicRegistrationErrorCode('REGISTRATION_PLOT_NOT_FOUND'), 'REGISTRATION_NOT_AVAILABLE');
    assert.equal(publicRegistrationErrorCode('REGISTRATION_ALREADY_EXISTS'), 'REGISTRATION_NOT_AVAILABLE');
  });

  it('preserves actionable validation and consent errors', () => {
    assert.equal(publicRegistrationErrorCode('REGISTRATION_INPUT_INVALID'), 'REGISTRATION_INPUT_INVALID');
    assert.equal(publicRegistrationErrorCode('PDN_CONSENT_REQUIRED'), 'PDN_CONSENT_REQUIRED');
  });
});
