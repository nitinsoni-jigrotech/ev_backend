import { getRootLogger } from './logger.js';

export class SimpleRateLimiter {
  constructor(limit, windowMs) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.windows = new Map();
  }

  hit(key, now = Date.now()) {
    this._sweep(now);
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

  _sweep(now) {
    if (this.windows.size < 1000) return;
    for (const [key, entry] of this.windows) {
      if (entry.resetAt <= now) this.windows.delete(key);
    }
  }

  size() {
    return this.windows.size;
  }
}

export class MemoryRateLimitStore {
  constructor() {
    this.buckets = new Map();
  }

  async consume(key, windowSeconds) {
    const now = Date.now();
    const existing = this.buckets.get(key);
    if (!existing || existing.expiresAt <= now) {
      this.buckets.set(key, { count: 1, expiresAt: now + windowSeconds * 1000 });
      return { count: 1, retryAfterSeconds: windowSeconds };
    }
    existing.count += 1;
    return {
      count: existing.count,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.expiresAt - now) / 1000)),
    };
  }
}

export class RedisRateLimitStore {
  constructor(client) {
    this.client = client;
  }

  async consume(key, windowSeconds) {
    const count = await this.client.incr(key);
    if (count === 1) {
      await this.client.expire(key, windowSeconds);
    }
    const ttl = await this.client.ttl(key);
    return {
      count,
      retryAfterSeconds: ttl > 0 ? ttl : windowSeconds,
    };
  }
}

export class AuthRateLimiter {
  constructor(store, options = {}) {
    this.store = store;
    this.failClosed = Boolean(options.failClosed);
    this.onStoreError = options.onStoreError || (() => {});
  }

  async enforce(key, rules) {
    for (const rule of rules) {
      try {
        const res = await this.store.consume(`${key}:${rule.windowSeconds}`, rule.windowSeconds);
        if (res.count > rule.max) {
          getRootLogger().logTo('auth', 'warn', `[SECURITY] [RATE_LIMIT] Rate limit exceeded key=${String(key).replace(/\d{6,}/g, '***')} retryAfter=${res.retryAfterSeconds}s`);
          const err = new Error('Too many requests. Please try again later.');
          err.statusCode = 429;
          err.code = 'AUTH_OTP_RATE_LIMITED';
          err.retryAfterSeconds = res.retryAfterSeconds;
          throw err;
        }
      } catch (err) {
        if (err && err.statusCode === 429) throw err;
        this.onStoreError(err);
        if (this.failClosed) {
          const out = new Error('Service temporarily unavailable');
          out.statusCode = 503;
          out.code = 'AUTH_RATE_LIMIT_UNAVAILABLE';
          throw out;
        }
      }
    }
  }
}

export function withTimeout(promise, ms, message = 'Operation timed out') {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
    timer.unref?.();
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}
