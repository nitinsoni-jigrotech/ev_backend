// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

/**
 * A minimal in-process, per-key fixed-window rate limiter for low-risk public endpoints (abuse
 * mitigation, not a security boundary). Single instance only — counts are not shared across
 * server processes; acceptable for a small, cheap-to-answer endpoint like a version check.
 * Old windows are swept lazily on `hit()` so the map cannot grow without bound.
 */
export class SimpleRateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** Records one request for `key` and returns whether it is allowed under the window limit. */
  hit(key: string, now: number = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
    this.sweep(now);
    const entry = this.windows.get(key);

    if (!entry || entry.resetAt <= now) {
      this.windows.set(key, { count: 1, resetAt: now + this.windowMs });
      return { allowed: true, retryAfterSeconds: 0 };
    }

    entry.count += 1;
    if (entry.count > this.limit) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
      };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  private sweep(now: number): void {
    // Amortized: only pay this when the map has grown, not on every single call.
    if (this.windows.size < 1000) return;
    for (const [key, entry] of this.windows) {
      if (entry.resetAt <= now) this.windows.delete(key);
    }
  }

  size(): number {
    return this.windows.size;
  }
}
