// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import type { FastifyInstance } from 'fastify';
import type { RedisClientOptions } from 'redis';
import { createClient } from 'redis';
import type { Sequelize } from 'sequelize';
import type { ILogObj, Logger } from 'tslog';
import { AuthV1Service } from './authV1.service.js';
import { authV1Plugin } from './authV1.routes.js';
import { IdempotencyService } from './idempotency.js';
import type { RateLimitStore, RedisLike } from './rateLimiter.js';
import { AuthRateLimiter, MemoryRateLimitStore, RedisRateLimitStore } from './rateLimiter.js';
import { GatewaySmsProvider } from './smsProvider.js';

export { AUTH_V1 } from './constants.js';
export { normalizeIndianMobile } from './phone.js';

export interface RegisterAuthV1Options {
  sequelize: Sequelize;
  /** Same Redis the server cache uses; omit to use the in-process limiter (non-production only). */
  redisOptions?: RedisClientOptions;
  logger: Logger<ILogObj>;
}

/** "9999999999:123456,8888888888:654321" -> Map(national number -> fixed OTP). */
export function parseTestNumbers(raw: string | undefined): Map<string, string> {
  const map = new Map<string, string>();
  for (const entry of (raw ?? '').split(',')) {
    const [number, code] = entry.split(':').map((s) => s?.trim());
    if (number && code && /^[6-9]\d{9}$/.test(number) && /^\d{6}$/.test(code)) map.set(number, code);
  }
  return map;
}

/**
 * Mounts the seven POST /v1/auth/* routes and GET /v1/users/me next to (never in place of) the legacy
 * /data/ev/auth/* routes. Safe to call unconditionally: it returns without registering
 * anything when disabled or when required secrets are missing, and never throws.
 *
 * Env: AUTH_V1_ENABLED (default true; "false" turns the module off), AUTH_V1_OTP_PEPPER
 * (required in production), JWT_SECRET (required in production, shared with legacy tokens),
 * AUTH_V1_TRUST_PROXY ("true" -> client IP from X-Forwarded-For), AUTH_V1_TEST_NUMBERS.
 */
export async function registerAuthV1Routes(server: FastifyInstance, options: RegisterAuthV1Options): Promise<void> {
  const { logger } = options;
  try {
    if (process.env.AUTH_V1_ENABLED === 'false') {
      logger.info('auth-v1: disabled via AUTH_V1_ENABLED=false');
      return;
    }
    const isProduction = process.env.NODE_ENV === 'production' || process.env.APP_ENV === 'production';

    if (isProduction && !process.env.JWT_SECRET) {
      logger.error('auth-v1: NOT registered - JWT_SECRET is not set (refusing to sign with the built-in default)');
      return;
    }
    let pepper = process.env.AUTH_V1_OTP_PEPPER;
    if (!pepper) {
      if (isProduction) {
        logger.error('auth-v1: NOT registered - AUTH_V1_OTP_PEPPER is not set');
        return;
      }
      pepper = `dev-only-pepper:${process.env.JWT_SECRET ?? 'local'}`;
      logger.warn('auth-v1: AUTH_V1_OTP_PEPPER not set, using a development-only pepper');
    }

    let store: RateLimitStore;
    if (options.redisOptions) {
      const client = createClient({
        ...options.redisOptions,
        // Fail fast instead of queueing commands while disconnected.
        disableOfflineQueue: true,
        socket: {
          ...(options.redisOptions.socket ?? {}),
          reconnectStrategy: (retries: number) => Math.min(retries * 200, 5000),
        },
      } as RedisClientOptions);
      client.on('error', (err: Error) => logger.warn('auth-v1: redis error', { message: err.message }));
      client.connect().catch((err: Error) => logger.warn('auth-v1: redis connect failed', { message: err.message }));
      server.addHook('onClose', async () => {
        await client.quit().catch(() => undefined);
      });
      store = new RedisRateLimitStore(client as unknown as RedisLike);
    } else if (isProduction) {
      logger.error('auth-v1: NOT registered - Redis is required for rate limiting in production');
      return;
    } else {
      logger.warn('auth-v1: Redis not configured, using in-process rate limiting (non-production only)');
      store = new MemoryRateLimitStore();
    }

    const testNumbers = parseTestNumbers(process.env.AUTH_V1_TEST_NUMBERS);
    if (testNumbers.size > 0) {
      logger.warn(`auth-v1: ${testNumbers.size} fixed-OTP test number(s) configured${isProduction ? ' IN PRODUCTION' : ''}`);
    }

    const limiter = new AuthRateLimiter(store, {
      failClosed: isProduction,
      onStoreError: (e) => logger.warn('auth-v1: rate-limit store error', { message: (e as Error).message }),
    });
    const service = new AuthV1Service({
      sequelize: options.sequelize,
      limiter,
      sms: new GatewaySmsProvider(),
      pepper,
      logger,
      testNumbers,
    });
    const idempotency = new IdempotencyService(options.sequelize, pepper);

    await server.register(authV1Plugin, {
      prefix: '/v1',
      service,
      idempotency,
      logger,
      trustForwardedFor: process.env.AUTH_V1_TRUST_PROXY === 'true',
    });

    const purge = setInterval(() => {
      service.purgeExpired().catch((e: Error) => logger.warn('auth-v1: purge failed', { message: e.message }));
    }, 60 * 60 * 1000);
    purge.unref();
    server.addHook('onClose', async () => clearInterval(purge));

    logger.info('auth-v1: /v1/auth routes registered (OTP, MPIN, social, refresh, logout)');
  } catch (error) {
    // A problem in the new module must never stop the server from starting.
    logger.error('auth-v1: registration failed; legacy auth is unaffected', { message: (error as Error).message });
  }
}
