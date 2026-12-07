// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { AuthError, Errors } from './errors.js';

export interface RateLimitRule {
  key: string;
  windowSeconds: number;
  max: number;
}

export interface RateLimitStore {
  /** Atomically increment the counter for `key` (setting its TTL on first hit). */
  hit(key: string, windowSeconds: number): Promise<{ count: number; ttl: number }>;
  /** SET key NX EX ttl. `created=false` means the key already existed (ttl = time left). */
  setIfAbsent(key: string, ttlSeconds: number): Promise<{ created: boolean; ttl: number }>;
}

export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout after ${ms}ms`)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/** Single-process store. Used only where Redis is not configured and we are not in production. */
export class MemoryRateLimitStore implements RateLimitStore {
  private readonly entries = new Map<string, { count: number; expiresAt: number }>();

  private live(key: string, now: number) {
    const entry = this.entries.get(key);
    if (entry && entry.expiresAt <= now) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  async hit(key: string, windowSeconds: number) {
    const now = Date.now();
    let entry = this.live(key, now);
    if (!entry) {
      entry = { count: 0, expiresAt: now + windowSeconds * 1000 };
      this.entries.set(key, entry);
    }
    entry.count += 1;
    return { count: entry.count, ttl: Math.max(1, Math.ceil((entry.expiresAt - now) / 1000)) };
  }

  async setIfAbsent(key: string, ttlSeconds: number) {
    const now = Date.now();
    const entry = this.live(key, now);
    if (entry) {
      return { created: false, ttl: Math.max(1, Math.ceil((entry.expiresAt - now) / 1000)) };
    }
    this.entries.set(key, { count: 1, expiresAt: now + ttlSeconds * 1000 });
    return { created: true, ttl: ttlSeconds };
  }
}

const INCR_WITH_TTL = `
local c = redis.call('INCR', KEYS[1])
if c == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return {c, redis.call('TTL', KEYS[1])}
`;

/** Minimal surface of a node-redis v4 client that we depend on. */
export interface RedisLike {
  eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown>;
  set(key: string, value: string, options: { NX: true; EX: number }): Promise<string | null>;
  ttl(key: string): Promise<number>;
}

export class RedisRateLimitStore implements RateLimitStore {
  constructor(
    private readonly client: RedisLike,
    private readonly timeoutMs = 750,
  ) {}

  async hit(key: string, windowSeconds: number) {
    const result = (await withTimeout(
      this.client.eval(INCR_WITH_TTL, { keys: [key], arguments: [String(windowSeconds)] }),
      this.timeoutMs,
    )) as [number, number];
    return { count: Number(result[0]), ttl: Math.max(1, Number(result[1])) };
  }

  async setIfAbsent(key: string, ttlSeconds: number) {
    const ok = await withTimeout(this.client.set(key, '1', { NX: true, EX: ttlSeconds }), this.timeoutMs);
    if (ok === 'OK') return { created: true, ttl: ttlSeconds };
    const ttl = await withTimeout(this.client.ttl(key), this.timeoutMs);
    return { created: false, ttl: Math.max(1, ttl) };
  }
}

export interface RateLimiterOptions {
  /**
   * true  -> a store failure rejects the request with 503 (production behaviour).
   * false -> a store failure degrades to the in-process fallback store.
   */
  failClosed: boolean;
  onStoreError?: (error: unknown) => void;
}

export class AuthRateLimiter {
  private readonly fallback = new MemoryRateLimitStore();

  constructor(
    private readonly store: RateLimitStore,
    private readonly options: RateLimiterOptions,
  ) {}

  private async guarded<T>(op: (store: RateLimitStore) => Promise<T>): Promise<T> {
    try {
      return await op(this.store);
    } catch (error) {
      this.options.onStoreError?.(error);
      if (this.options.failClosed) throw Errors.unavailable();
      return op(this.fallback);
    }
  }

  /** Enforce every rule; throws a 429 carrying the longest wait among the exceeded rules. */
  async enforce(rules: readonly RateLimitRule[]): Promise<void> {
    let retryAfter = 0;
    for (const rule of rules) {
      const { count, ttl } = await this.guarded((s) => s.hit(rule.key, rule.windowSeconds));
      if (count > rule.max) retryAfter = Math.max(retryAfter, ttl);
    }
    if (retryAfter > 0) throw Errors.rateLimited(retryAfter);
  }

  /** Resend cooldown: only one hit per `seconds`. */
  async cooldown(key: string, seconds: number): Promise<void> {
    const { created, ttl } = await this.guarded((s) => s.setIfAbsent(key, seconds));
    if (!created) throw Errors.rateLimited(ttl);
  }
}

export function isAuthError(e: unknown): e is AuthError {
  return e instanceof AuthError;
}
