import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BoundedRateLimiter } from './request-rate-limit.js';

describe('bounded API rate limiter', () => {
  it('allows the configured number of requests and returns a retry delay afterwards', () => {
    const limiter = new BoundedRateLimiter(10);
    const policy = { limit: 2, windowMs: 60_000 };
    assert.equal(limiter.consume('client', policy, 1_000), null);
    assert.equal(limiter.consume('client', policy, 2_000), null);
    assert.equal(limiter.consume('client', policy, 3_000), 58);
  });

  it('starts a new window after the previous one expires', () => {
    const limiter = new BoundedRateLimiter(10);
    const policy = { limit: 1, windowMs: 1_000 };
    assert.equal(limiter.consume('client', policy, 1_000), null);
    assert.equal(limiter.consume('client', policy, 1_500), 1);
    assert.equal(limiter.consume('client', policy, 2_000), null);
  });

  it('keeps storage bounded when many distinct clients arrive within one window', () => {
    const limiter = new BoundedRateLimiter(3);
    const policy = { limit: 5, windowMs: 60_000 };
    for (let i = 0; i < 20; i += 1) limiter.consume(`client-${i}`, policy, 1_000 + i);
    assert.equal(limiter.size, 3);
  });

  it('evicts the least recently used live key when capacity is reached', () => {
    const limiter = new BoundedRateLimiter(2);
    const policy = { limit: 2, windowMs: 60_000 };
    limiter.consume('a', policy, 1_000);
    limiter.consume('b', policy, 1_000);
    limiter.consume('a', policy, 1_001);
    limiter.consume('c', policy, 1_002);
    assert.equal(limiter.size, 2);
    // b was the least recently used key and therefore starts with a fresh bucket.
    assert.equal(limiter.consume('b', policy, 1_003), null);
  });

  it('rejects invalid capacity and policy values', () => {
    assert.throws(() => new BoundedRateLimiter(0), /RATE_LIMIT_CAPACITY_INVALID/);
    const limiter = new BoundedRateLimiter();
    assert.throws(() => limiter.consume('client', { limit: 0, windowMs: 1000 }), /RATE_LIMIT_POLICY_INVALID/);
  });
});
