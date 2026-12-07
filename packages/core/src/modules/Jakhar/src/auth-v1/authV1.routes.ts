// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ILogObj, Logger } from 'tslog';
import { GlobalResponse } from '../util/GlobalResponse.js';
import type { AuthContext, AuthV1Service, RequestMeta } from './authV1.service.js';
import { AuthError, Errors, toGlobalResponse } from './errors.js';
import type { IdempotencyService } from './idempotency.js';
import { isAuthError } from './rateLimiter.js';

export interface AuthV1PluginOptions {
  service: AuthV1Service;
  idempotency: IdempotencyService;
  logger: Logger<ILogObj>;
  /** Use the first X-Forwarded-For hop as the client IP (only behind a proxy you control). */
  trustForwardedFor: boolean;
}

const UUID_PATTERN = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
// Deterministic 4xx outcomes are replayed for the same key; these two are transient.
const NOT_REPLAYABLE = new Set(['AUTH_OTP_RATE_LIMITED', 'AUTH_REQUEST_IN_PROGRESS']);

/** GlobalResponse envelope fields shared by every response. */
const envelope = {
  success: { type: 'boolean' },
  statusCode: { type: 'integer' },
  message: { type: 'string' },
  timestamp: { type: 'string' },
} as const;

/** Error bodies are the envelope only: nothing else can leak through serialization. */
const errorSchemas = {
  '4xx': { type: 'object', properties: envelope },
  '5xx': { type: 'object', properties: envelope },
} as const;

/** `data` is whitelisted to this route's payload; omit `dataProperties` for routes that return no data. */
const successSchema = (dataProperties?: Record<string, unknown>) => ({
  200: {
    type: 'object',
    properties: {
      ...envelope,
      ...(dataProperties ? { data: { type: 'object', properties: dataProperties } } : {}),
    },
  },
  ...errorSchemas,
});

const tokenPairProperties = {
  accessToken: { type: 'string' },
  refreshToken: { type: 'string' },
  accessTokenExpiresIn: { type: 'integer' },
  refreshTokenExpiresIn: { type: 'integer' },
} as const;

const mobileProperty = { type: 'string', minLength: 10, maxLength: 16 } as const;
const otpProperty = { type: 'string', pattern: '^[0-9]{6}$' } as const;
// New PINs are exactly 6 digits; weak ones are rejected with 422 by the service.
const newMpinProperty = { type: 'string', pattern: '^[0-9]{6}$' } as const;

const schemas = {
  otpRequest: {
    body: {
      type: 'object',
      required: ['mobile'],
      // additionalProperties is intentionally omitted: the preValidation hook only
      // enforces strict bodies on routes that explicitly set it to false. Allowing
      // extra fields here lets mobile clients (Flutter, etc.) send device metadata
      // without triggering a 400.
      properties: {
        mobile: mobileProperty,
        purpose: { type: 'string', enum: ['LOGIN', 'MPIN_RESET'] },
      },
    },
    response: successSchema({
      challengeId: { type: 'string' },
      expiresIn: { type: 'integer' },
      resendAvailableIn: { type: 'integer' },
    }),
  },
  mpinVerifyGate: {
    body: {
      type: 'object',
      required: ['mpin'],
      additionalProperties: false,
      properties: {
        mpin: { type: 'string', pattern: '^[0-9]{4,6}$' },
      },
    },
    response: successSchema(),
  },
  userContactRequest: {
    body: {
      type: 'object',
      required: ['contactType', 'contactValue'],
      additionalProperties: false,
      properties: {
        contactType: { type: 'string', enum: ['mobile', 'email'] },
        contactValue: { type: 'string', minLength: 3, maxLength: 254 },
      },
    },
    response: successSchema({
      challengeId: { type: 'string' },
      expiresIn: { type: 'integer' },
    }),
  },
  userContactVerify: {
    body: {
      type: 'object',
      required: ['challengeId', 'otp'],
      additionalProperties: false,
      properties: {
        challengeId: { type: 'string', pattern: UUID_PATTERN },
        otp: otpProperty,
      },
    },
    response: successSchema({
      isMobileVerified: { type: 'boolean' },
      isEmailVerified: { type: 'boolean' },
    }),
  },
  mpinResetAuthRequest: {
    body: {
      type: 'object',
      properties: {
        userId: { type: 'string' },
        mobile: { type: 'string' },
      },
    },
    response: successSchema({
      challengeId: { type: 'string' },
      sentTo: { type: 'string' },
      expiresIn: { type: 'integer' },
    }),
  },
  mpinResetAuth: {
    body: {
      type: 'object',
      required: ['challengeId', 'otp', 'newMpin'],
      additionalProperties: false,
      properties: {
        challengeId: { type: 'string', pattern: UUID_PATTERN },
        otp: otpProperty,
        newMpin: newMpinProperty,
      },
    },
    response: successSchema(),
  },
  otpVerify: {
    body: {
      type: 'object',
      required: ['challengeId', 'otp'],
      additionalProperties: false,
      properties: {
        challengeId: { type: 'string', pattern: UUID_PATTERN },
        otp: otpProperty,
      },
    },
    // nextStep HOME carries the token pair; nextStep SETUP carries setupToken + the flags.
    response: successSchema({
      nextStep: { type: 'string', enum: ['HOME', 'SETUP'] },
      ...tokenPairProperties,
      setupToken: { type: 'string' },
      needsName: { type: 'boolean' },
      needsEmail: { type: 'boolean' },
      needsMpin: { type: 'boolean' },
    }),
  },
  setup: {
    body: {
      type: 'object',
      minProperties: 1,
      properties: {
        setupToken: { type: 'string' },
        name: { type: 'string', minLength: 1, maxLength: 100 },
        email: { type: 'string', minLength: 3, maxLength: 254 },
        mpin: newMpinProperty,
      },
    },
    response: successSchema(tokenPairProperties),
  },
  refresh: {
    body: {
      type: 'object',
      required: ['refreshToken'],
      additionalProperties: false,
      properties: { refreshToken: { type: 'string', minLength: 20, maxLength: 256 } },
    },
    response: successSchema(tokenPairProperties),
  },
  // No body schema: logout may be sent with an access token and no body at all.
  logout: {
    response: successSchema(),
  },
  mpinChange: {
    body: {
      type: 'object',
      required: ['currentMpin', 'newMpin'],
      additionalProperties: false,
      properties: {
        // 4-6 digits: accounts created before /v1 still have a 4-digit PIN.
        currentMpin: { type: 'string', pattern: '^[0-9]{4,6}$' },
        newMpin: newMpinProperty,
      },
    },
    response: successSchema(),
  },
  mpinReset: {
    body: {
      type: 'object',
      required: ['challengeId', 'otp', 'mpin'],
      additionalProperties: false,
      properties: {
        challengeId: { type: 'string', pattern: UUID_PATTERN },
        otp: otpProperty,
        mpin: newMpinProperty,
      },
    },
    response: successSchema(tokenPairProperties),
  },
  me: {
    response: successSchema({
      id: { type: 'string' },
      name: { type: ['string', 'null'] },
      email: { type: ['string', 'null'] },
      mobile: { type: ['string', 'null'] },
      countryCode: { type: ['string', 'null'] },
      role: { type: ['string', 'null'] },
      accountType: { type: ['string', 'null'] },
      accountStatus: { type: 'string' },
      mpinConfigured: { type: 'boolean' },
      biometricEnabled: { type: 'boolean' },
    }),
  },
  socialLogin: {
    body: {
      type: 'object',
      required: ['idToken'],
      additionalProperties: false,
      properties: {
        idToken: { type: 'string', minLength: 1 },
        email: { type: 'string', maxLength: 254 },
        fullName: { type: 'string', maxLength: 200 },
        provider: { type: 'string', enum: ['google', 'apple'] },
        fcmToken: { type: 'string', maxLength: 512 },
      },
    },
    // nextStep HOME carries the token pair; nextStep SETUP carries setupToken + the flags.
    response: successSchema({
      nextStep: { type: 'string', enum: ['HOME', 'SETUP'] },
      ...tokenPairProperties,
      setupToken: { type: 'string' },
      needsName: { type: 'boolean' },
      needsEmail: { type: 'boolean' },
      needsMpin: { type: 'boolean' },
    }),
  },
} as const;

export async function authV1Plugin(app: FastifyInstance, options: AuthV1PluginOptions): Promise<void> {
  const { service, idempotency, logger } = options;

  const clientIp = (request: FastifyRequest): string => {
    if (options.trustForwardedFor) {
      const forwarded = request.headers['x-forwarded-for'];
      const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
      if (first) return first;
    }
    return request.ip;
  };

  // The request id is internal correlation: it goes to logs and audit rows, never into a JSON body.
  const metaOf = (request: FastifyRequest): RequestMeta => ({ requestId: String(request.id), ip: clientIp(request) });

  const authenticate = async (request: FastifyRequest): Promise<AuthContext> =>
    service.authenticateAccess(request.headers.authorization);

  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
  });

  // Fastify's default validator silently STRIPS unknown properties (removeAdditional). The auth
  // contract rejects them instead, so a client sending e.g. a device or flow field gets a 400
  // rather than having it quietly ignored. Runs before validation, while the raw body is intact.
  app.addHook('preValidation', async (request) => {
    const body = request.routeOptions.schema?.body as
      | { additionalProperties?: boolean; properties?: Record<string, unknown> }
      | undefined;
    if (!body || body.additionalProperties !== false) return;
    if (!request.body || typeof request.body !== 'object' || Array.isArray(request.body)) return;
    const allowed = body.properties ?? {};
    if (Object.keys(request.body).some((key) => !Object.prototype.hasOwnProperty.call(allowed, key))) {
      throw Errors.validation();
    }
  });

  /** Field-specific display text for the two inputs the user types and can fix. */
  const validationError = (error: { validation?: Array<{ instancePath?: string; params?: { missingProperty?: string } }> }): AuthError => {
    const first = error.validation?.[0];
    const field = first?.params?.missingProperty ?? first?.instancePath?.replace(/^\//, '');
    if (field === 'mobile') return new AuthError('AUTH_VALIDATION_FAILED', 400, 'Please enter a valid mobile number');
    if (field === 'email') return Errors.emailInvalid();
    return Errors.validation();
  };

  // Same envelope as the rest of the API: GlobalResponse with status + message only.
  app.setErrorHandler((error: Error & { statusCode?: number; validation?: unknown }, request, reply) => {
    let authError: AuthError;
    if (isAuthError(error)) {
      authError = error;
    } else if (error.validation) {
      authError = validationError(error as Parameters<typeof validationError>[0]);
    } else if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
      authError = Errors.validation();
    } else {
      // Log name/message only: never bodies, headers, or SQL text (which can embed identifiers).
      logger.error('auth-v1 unhandled error', {
        requestId: String(request.id),
        name: error.name,
        message: error.message?.slice(0, 200),
      });
      authError = Errors.internal();
    }
    if (authError.retryAfter !== undefined) reply.header('Retry-After', String(authError.retryAfter));
    return reply.code(authError.statusCode).send(toGlobalResponse(authError));
  });

  const idempotencyKeyOf = (request: FastifyRequest): string => {
    const raw = request.headers['idempotency-key'];
    const key = Array.isArray(raw) ? raw[0] : raw;
    if (!key) throw Errors.idempotencyKeyRequired();
    if (!IDEMPOTENCY_KEY_PATTERN.test(key)) throw Errors.validation();
    return key;
  };

  /**
   * Runs `work` at most once per (scope, Idempotency-Key); retries replay the stored outcome.
   * `work` must resolve with the full GlobalResponse-shaped body to send (success or error) —
   * the wrapper sends it verbatim so replays reproduce the exact original response.
   */
  const idempotent = async (
    scope: string,
    request: FastifyRequest,
    reply: FastifyReply,
    work: () => Promise<Record<string, unknown>>,
  ) => {
    const key = idempotencyKeyOf(request);
    const requestHash = idempotency.requestHash(request.method, request.url.split('?')[0], request.body);
    const decision = await idempotency.begin(scope, key, requestHash);

    if (decision.state === 'replay') {
      reply.header('Idempotent-Replayed', 'true');
      return reply.code(decision.status).send(decision.body);
    }

    try {
      const result = await work();
      await idempotency.complete(decision.recordId, 200, result).catch((e: Error) => {
        // The work succeeded; still hand the tokens to the caller.
        logger.error('auth-v1 idempotency completion failed', { scope, name: e.name });
      });
      return reply.code(200).send(result);
    } catch (error) {
      if (isAuthError(error) && error.statusCode >= 400 && error.statusCode < 500 && !NOT_REPLAYABLE.has(error.code)) {
        await idempotency
          .complete(decision.recordId, error.statusCode, toGlobalResponse(error))
          .catch(() => idempotency.abandon(decision.recordId).catch(() => undefined));
      } else {
        await idempotency.abandon(decision.recordId).catch(() => undefined);
      }
      throw error;
    }
  };

  const bearerToken = (request: FastifyRequest): string => {
    const header = request.headers.authorization;
    if (!header || !header.toLowerCase().startsWith('bearer ')) throw Errors.unauthorized();
    const token = header.substring(7).trim();
    if (!token || token.length > 512) throw Errors.unauthorized();
    return token;
  };

  app.post('/auth/otp/request', { schema: schemas.otpRequest, bodyLimit: 4096 }, async (request) => {
    const data = await service.requestOtp(request.body as { mobile: string; purpose?: 'LOGIN' | 'MPIN_RESET' }, metaOf(request));
    return GlobalResponse.success('OTP sent', data);
  });

  // ── 1. Local Auth Gate: MPIN Verify ───────────────────────────────────────────
  // POST /v1/mpin/verify (Authenticated)
  app.post('/mpin/verify', { schema: schemas.mpinVerifyGate, bodyLimit: 4096 }, async (request) => {
    const ctx = await authenticate(request);
    await service.verifyMpin(ctx, request.body as { mpin: string }, metaOf(request));
    return GlobalResponse.success('MPIN verified successfully');
  });

  // ── 2. Profile Contact Verification (Logged-In User) ─────────────────────────
  // POST /v1/user/contact/request (Authenticated)
  app.post('/user/contact/request', { schema: schemas.userContactRequest, bodyLimit: 4096 }, async (request) => {
    const ctx = await authenticate(request);
    const data = await service.requestContactVerification(
      ctx,
      request.body as { contactType: 'mobile' | 'email'; contactValue: string },
      metaOf(request),
    );
    return GlobalResponse.success('OTP sent successfully', data);
  });

  // POST /v1/user/contact/verify (Authenticated)
  app.post('/user/contact/verify', { schema: schemas.userContactVerify, bodyLimit: 4096 }, async (request) => {
    const ctx = await authenticate(request);
    const data = await service.verifyContactAndUpdate(
      ctx,
      request.body as { challengeId: string; otp: string },
      metaOf(request),
    );
    return GlobalResponse.success('Contact verified and profile updated successfully', data);
  });

  // ── 3. MPIN Reset (Authenticated User Only) ──────────────────────────────────
  // POST /v1/mpin/reset/request (Authenticated)
  app.post('/mpin/reset/request', { schema: schemas.mpinResetAuthRequest, bodyLimit: 4096 }, async (request) => {
    const ctx = await authenticate(request);
    const data = await service.requestMpinResetOtp(ctx, metaOf(request));
    return GlobalResponse.success('OTP sent to your registered contact', data);
  });

  // POST /v1/mpin/reset (Authenticated)
  app.post('/mpin/reset', { schema: schemas.mpinResetAuth, bodyLimit: 4096 }, async (request) => {
    const ctx = await authenticate(request);
    await service.resetMpinAuthenticated(
      ctx,
      request.body as { challengeId: string; otp: string; newMpin: string },
      metaOf(request),
    );
    return GlobalResponse.success('MPIN reset successfully');
  });

  app.post('/auth/otp/verify', { schema: schemas.otpVerify, bodyLimit: 4096 }, async (request, reply) =>
    idempotent('otp.verify', request, reply, async () => {
      const data = await service.verifyOtp(request.body as { challengeId: string; otp: string }, metaOf(request));
      return GlobalResponse.success(data.nextStep === 'HOME' ? 'Login successful' : 'Setup required', data);
    }),
  );

  const setupHandler = async (request: FastifyRequest, reply: FastifyReply) =>
    idempotent('mpin.setup', request, reply, async () => {
      const body = (request.body as { setupToken?: string; email?: string; mpin?: string; name?: string }) || {};
      let token: string | undefined;
      const authHeader = request.headers.authorization;
      if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
        const candidate = authHeader.substring(7).trim();
        if (candidate && candidate.length <= 512) token = candidate;
      }
      if (!token && body.setupToken && typeof body.setupToken === 'string') {
        token = body.setupToken.trim();
      }
      if (!token) throw Errors.unauthorized();

      const data = await service.completeSetup(
        { setupToken: token, email: body.email, mpin: body.mpin, name: body.name },
        metaOf(request),
      );
      return GlobalResponse.success('Setup completed', data);
    });

  app.post('/auth/mpin/setup', { schema: schemas.setup, bodyLimit: 4096 }, setupHandler);
  app.post('/mpin/setup', { schema: schemas.setup, bodyLimit: 4096 }, setupHandler);

  app.post('/auth/token/refresh', { schema: schemas.refresh, bodyLimit: 4096 }, async (request, reply) =>
    idempotent('token.refresh', request, reply, async () => {
      const data = await service.refresh(request.body as { refreshToken: string }, metaOf(request));
      return GlobalResponse.success('Token refreshed', data);
    }),
  );

  app.post('/auth/logout', { schema: schemas.logout, bodyLimit: 4096 }, async (request) => {
    const raw = (request.body as { refreshToken?: unknown } | undefined)?.refreshToken;
    if (raw !== undefined && (typeof raw !== 'string' || raw.length < 20 || raw.length > 256)) {
      throw Errors.validation();
    }
    await service.logout(
      { authorization: request.headers.authorization, refreshToken: raw as string | undefined },
      metaOf(request),
    );
    return GlobalResponse.success('Logged out');
  });

  const changeMpinHandler = async (request: FastifyRequest) => {
    await service.changeMpin(
      await authenticate(request),
      request.body as { currentMpin: string; newMpin: string },
      metaOf(request),
    );
    return GlobalResponse.success('MPIN changed successfully');
  };

  app.post('/auth/mpin/change', { schema: schemas.mpinChange, bodyLimit: 4096 }, changeMpinHandler);
  app.post('/mpin/change', { schema: schemas.mpinChange, bodyLimit: 4096 }, changeMpinHandler);

  app.post('/auth/mpin/reset', { schema: schemas.mpinReset, bodyLimit: 4096 }, async (request, reply) =>
    idempotent('mpin.reset', request, reply, async () => {
      const data = await service.resetMpin(request.body as { challengeId: string; otp: string; mpin: string }, metaOf(request));
      return GlobalResponse.success('MPIN reset successfully', data);
    }),
  );

  // Profile lives outside the auth surface; it is never called to decide navigation.
  app.get('/users/me', { schema: schemas.me }, async (request) => {
    const data = await service.currentUser(await authenticate(request));
    return GlobalResponse.success('Profile fetched successfully', data);
  });

  // ── Social login (Google / Apple) ──────────────────────────────────────────

  const socialLoginHandler = (provider: 'google' | 'apple') =>
    async (request: FastifyRequest, reply: FastifyReply) =>
      idempotent(`social.${provider}`, request, reply, async () => {
        const body = request.body as { idToken: string; email?: string; fullName?: string; provider?: string; fcmToken?: string };
        const data = await service.socialLogin(
          { idToken: body.idToken, provider, email: body.email, fullName: body.fullName, fcmToken: body.fcmToken },
          metaOf(request),
        );
        return GlobalResponse.success(data.nextStep === 'HOME' ? 'Login successful' : 'Setup required', data);
      });

  app.post('/auth/social/google', { schema: schemas.socialLogin, bodyLimit: 8192 }, socialLoginHandler('google'));
  app.post('/auth/social/apple', { schema: schemas.socialLogin, bodyLimit: 8192 }, socialLoginHandler('apple'));
}
