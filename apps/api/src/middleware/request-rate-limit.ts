export interface RateLimitPolicy {
  limit: number;
  windowMs: number;
}

interface RateBucket {
  startedAt: number;
  count: number;
  windowMs: number;
}

/**
 * Single-process rate-limit storage with a hard memory bound.
 * Expired buckets are discarded first; if an attacker creates more live keys
 * than the configured capacity, least-recently-used keys are evicted.
 */
export class BoundedRateLimiter {
  private readonly buckets = new Map<string, RateBucket>();

  constructor(private readonly maxEntries = 10_000) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new Error('RATE_LIMIT_CAPACITY_INVALID');
    }
  }

  consume(key: string, policy: RateLimitPolicy, now = Date.now()): number | null {
    if (!key || !Number.isFinite(now) || !Number.isInteger(policy.limit) || policy.limit < 1 ||
        !Number.isFinite(policy.windowMs) || policy.windowMs < 1) {
      throw new Error('RATE_LIMIT_POLICY_INVALID');
    }

    let bucket = this.buckets.get(key);
    if (!bucket || now - bucket.startedAt >= bucket.windowMs || now < bucket.startedAt) {
      bucket = { startedAt: now, count: 0, windowMs: policy.windowMs };
    }
    bucket.count += 1;

    // Refresh insertion order so the oldest entry is the least recently used.
    this.buckets.delete(key);
    this.buckets.set(key, bucket);
    this.enforceCapacity(now);

    if (bucket.count <= policy.limit) return null;
    return Math.max(1, Math.ceil((bucket.windowMs - (now - bucket.startedAt)) / 1000));
  }

  get size(): number {
    return this.buckets.size;
  }

  private enforceCapacity(now: number): void {
    if (this.buckets.size <= this.maxEntries) return;

    for (const [key, bucket] of this.buckets) {
      if (now - bucket.startedAt >= bucket.windowMs || now < bucket.startedAt) {
        this.buckets.delete(key);
      }
    }
    while (this.buckets.size > this.maxEntries) {
      const oldestKey = this.buckets.keys().next().value as string | undefined;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }
}
