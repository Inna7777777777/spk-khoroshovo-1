import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isExpectedSessionRejection } from './session-errors.js';

describe('session authentication error classification', () => {
  it('treats known invalid or absent credentials as authentication rejections', () => {
    for (const code of [
      'UNAUTHENTICATED',
      'INVALID_SESSION_TOKEN',
      'INVALID_SESSION_ALGORITHM',
      'INVALID_SESSION_SIGNATURE',
      'EXPIRED_OR_INVALID_SESSION_CLAIMS',
      'SESSION_REVOKED',
    ]) {
      assert.equal(isExpectedSessionRejection(new Error(code)), true, code);
    }
  });

  it('treats malformed token encoding and JSON as authentication rejections', () => {
    assert.equal(isExpectedSessionRejection(new SyntaxError('invalid token JSON')), true);
    assert.equal(isExpectedSessionRejection(new URIError('malformed cookie encoding')), true);
  });

  it('does not disguise database or unexpected failures as expired sessions', () => {
    assert.equal(isExpectedSessionRejection(Object.assign(new Error('database unavailable'), { code: 'P1001' })), false);
    assert.equal(isExpectedSessionRejection(new Error('unexpected runtime failure')), false);
    assert.equal(isExpectedSessionRejection('unknown failure'), false);
    assert.equal(isExpectedSessionRejection(null), false);
  });
});
