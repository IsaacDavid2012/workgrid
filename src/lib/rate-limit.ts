interface BucketEntry {
  timestamps: number[];
  lockedUntil: number;
  consecutiveFailures: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export class RateLimiter {
  private readonly buckets = new Map<string, BucketEntry>();
  private lastPrune = Date.now();

  check(key: string, maxRequests: number, windowMs: number): RateLimitResult {
    const now = Date.now();
    this.maybePrune(now, windowMs);

    let entry = this.buckets.get(key);
    if (!entry) {
      entry = { timestamps: [], lockedUntil: 0, consecutiveFailures: 0 };
      this.buckets.set(key, entry);
    }

    if (entry.lockedUntil > now) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)),
      };
    }

    const cutoff = now - windowMs;
    entry.timestamps = entry.timestamps.filter((t) => t > cutoff);

    if (entry.timestamps.length >= maxRequests) {
      const oldest = entry.timestamps[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      return { allowed: false, remaining: 0, retryAfterSec };
    }

    entry.timestamps.push(now);
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - entry.timestamps.length),
      retryAfterSec: 0,
    };
  }

  /**
   * Records a failed auth attempt and applies progressive lockout backoff
   * after 5 consecutive failures (30s, 60s, 120s, up to 15 min).
   */
  recordAuthFailure(key: string): void {
    const now = Date.now();
    let entry = this.buckets.get(key);
    if (!entry) {
      entry = { timestamps: [], lockedUntil: 0, consecutiveFailures: 0 };
      this.buckets.set(key, entry);
    }
    entry.consecutiveFailures += 1;
    if (entry.consecutiveFailures >= 5) {
      const backoffSec = Math.min(900, 30 * Math.pow(2, entry.consecutiveFailures - 5));
      entry.lockedUntil = now + backoffSec * 1000;
    }
  }

  resetAuthFailures(key: string): void {
    const entry = this.buckets.get(key);
    if (entry) {
      entry.consecutiveFailures = 0;
      entry.lockedUntil = 0;
    }
  }

  clear(): void {
    this.buckets.clear();
  }

  private maybePrune(now: number, maxWindowMs: number): void {
    if (now - this.lastPrune < 60_000) return;
    this.lastPrune = now;
    for (const [k, v] of this.buckets.entries()) {
      if (v.lockedUntil <= now && v.timestamps.every((t) => t <= now - maxWindowMs)) {
        this.buckets.delete(k);
      }
    }
  }
}

export const rateLimiter = new RateLimiter();
