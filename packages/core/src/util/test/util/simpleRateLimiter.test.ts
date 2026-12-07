import { describe, expect, it } from 'vitest';
import { SimpleRateLimiter } from '../../simpleRateLimiter.js';

describe('SimpleRateLimiter', () => {
  it('allows up to the limit within a window, then blocks with a positive retryAfterSeconds', () => {
    const limiter = new SimpleRateLimiter(3, 60_000);
    const now = 1_000_000;
    expect(limiter.hit('a', now)).toEqual({ allowed: true, retryAfterSeconds: 0 });
    expect(limiter.hit('a', now + 1)).toEqual({ allowed: true, retryAfterSeconds: 0 });
    expect(limiter.hit('a', now + 2)).toEqual({ allowed: true, retryAfterSeconds: 0 });
    const blocked = limiter.hit('a', now + 3);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('tracks keys independently', () => {
    const limiter = new SimpleRateLimiter(1, 60_000);
    const now = 0;
    expect(limiter.hit('a', now).allowed).toBe(true);
    expect(limiter.hit('b', now).allowed).toBe(true);
    expect(limiter.hit('a', now).allowed).toBe(false);
    expect(limiter.hit('b', now).allowed).toBe(false);
  });

  it('resets once the window has elapsed', () => {
    const limiter = new SimpleRateLimiter(1, 1000);
    expect(limiter.hit('a', 0).allowed).toBe(true);
    expect(limiter.hit('a', 500).allowed).toBe(false);
    expect(limiter.hit('a', 1001).allowed).toBe(true);
  });

  it('retryAfterSeconds counts down toward the window reset', () => {
    const limiter = new SimpleRateLimiter(1, 10_000);
    limiter.hit('a', 0);
    const blocked = limiter.hit('a', 7000);
    expect(blocked.retryAfterSeconds).toBe(3);
  });

  it('sweeps expired windows once the map grows large, so memory does not grow unbounded', () => {
    const limiter = new SimpleRateLimiter(100, 1);
    for (let i = 0; i < 1000; i++) limiter.hit(`k${i}`, 0);
    expect(limiter.size()).toBe(1000);
    // one more hit, now far past every window's expiry: the sweep should reclaim old entries
    limiter.hit('trigger', 100_000);
    expect(limiter.size()).toBeLessThan(1000);
  });
});
