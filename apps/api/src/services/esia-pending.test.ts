import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { prunePendingEsiaAttempts } from './esia.js';

type Attempt = { state: string; nonce: string; verifier: string; createdAt: number };
const attempt = (state: string, createdAt: number): Attempt => ({ state, nonce: 'nonce', verifier: 'verifier', createdAt });

describe('ESIA pending authorization state', () => {
  it('removes expired and future-dated attempts', () => {
    const store = new Map<string, Attempt>([
      ['expired', attempt('expired', 1_000)],
      ['active', attempt('active', 599_000)],
      ['future', attempt('future', 700_000)],
    ]);
    prunePendingEsiaAttempts(store, 600_000, 10);
    assert.deepEqual([...store.keys()], ['active']);
  });

  it('evicts the oldest active attempt when the store exceeds its capacity', () => {
    const store = new Map<string, Attempt>([
      ['oldest', attempt('oldest', 100)],
      ['middle', attempt('middle', 200)],
      ['newest', attempt('newest', 300)],
    ]);
    prunePendingEsiaAttempts(store, 400, 2);
    assert.deepEqual([...store.keys()], ['middle', 'newest']);
  });

  it('does not exceed the configured capacity under high-cardinality input', () => {
    const store = new Map<string, Attempt>();
    for (let i = 0; i < 100; i += 1) store.set(String(i), attempt(String(i), 1_000 + i));
    prunePendingEsiaAttempts(store, 1_100, 7);
    assert.equal(store.size, 7);
    assert.deepEqual([...store.keys()], ['93', '94', '95', '96', '97', '98', '99']);
  });

  it('rejects invalid capacity settings', () => {
    assert.throws(() => prunePendingEsiaAttempts(new Map(), 100, 0), /ESIA_PENDING_CAPACITY_INVALID/);
  });
});
