import express from 'express';
import { extractBearerToken, resolveVerifiedUserFromRequest } from '../../common/middleware/authMiddleware.js';
import { validateSchema } from '../../common/middleware/validate.js';
import { Errors, isAuthError, toGlobalResponse } from '../authV1Errors.js';
import { GlobalResponse } from '../../common/utils/validation.js';
import { asyncHandler, resolveCallerUserId } from '../../common/http/routeUtils.js';

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
const NOT_REPLAYABLE = new Set(['AUTH_OTP_RATE_LIMITED', 'AUTH_REQUEST_IN_PROGRESS']);
const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const OTP_REGEX = /^[0-9]{6}$/;

function assertAllowedKeys(body, allowedKeys) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw Errors.validation();
  }
  const hasExtra = Object.keys(body).some((k) => !allowedKeys.includes(k));
  if (hasExtra) throw Errors.validation();
}

export function createAuthRouter(container) {
  const router = express.Router();
  const { authV1Service, idempotencyService, otpService, legacyEvAuthService, legacyPortalAuthService, adminDashboardAuthService, logger } = container;

  // =========================================================================
  // 1. /v1 Auth API Sub-router (with strict no-store, Idempotency-Key & AuthError envelope)
  // =========================================================================
  const v1Router = express.Router();

  const clientIp = (req) => {
    if (process.env.AUTH_V1_TRUST_PROXY === 'true') {
      const forwarded = req.headers['x-forwarded-for'];
      const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
      if (first) return first;
    }
    return req.ip || req.socket?.remoteAddress || 'unknown';
  };

  const metaOf = (req) => ({
    requestId: String(req.id || req.headers['x-request-id'] || ''),
    ip: clientIp(req),
  });

  v1Router.use(['/auth', '/users', '/mpin'], (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const authenticateV1 = async (req) => authV1Service.authenticateAccess(req.headers.authorization);

  const idempotentV1 = (scope, workFn) =>
    asyncHandler(async (req, res) => {
      const rawKey = req.headers['idempotency-key'];
      const key = Array.isArray(rawKey) ? rawKey[0] : rawKey;
      if (!key) throw Errors.idempotencyKeyRequired();
      if (!IDEMPOTENCY_KEY_PATTERN.test(key)) throw Errors.validation();

      const cleanPath = String(req.originalUrl || req.url || '').split('?')[0];
      const requestHash = idempotencyService.requestHash(req.method, cleanPath, req.body);
      const decision = await idempotencyService.begin(scope, key, requestHash);

      if (decision.state === 'replay') {
        res.setHeader('Idempotent-Replayed', 'true');
        return res.status(decision.status).json(decision.body);
      }

      try {
        const result = await workFn(req, res);
        await idempotencyService.complete(decision.recordId, 200, result).catch((e) => {
          logger.error?.('auth-v1 idempotency completion failed', { scope, name: e.name });
        });
        return res.status(200).json(result);
      } catch (err) {
        if (isAuthError(err) && err.statusCode >= 400 && err.statusCode < 500 && !NOT_REPLAYABLE.has(err.code)) {
          await idempotencyService
            .complete(decision.recordId, err.statusCode, toGlobalResponse(err))
            .catch(() => idempotencyService.abandon(decision.recordId).catch(() => undefined));
        } else {
          await idempotencyService.abandon(decision.recordId).catch(() => undefined);
        }
        throw err;
      }
    });

  v1Router.post(
    '/auth/otp/request',
    express.json({ limit: 4096 }),
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      if (!body.mobile || typeof body.mobile !== 'string' || body.mobile.length < 10 || body.mobile.length > 16) {
        throw new (Errors.emailInvalid().constructor)('AUTH_VALIDATION_FAILED', 400, 'Please enter a valid mobile number');
      }
      if (body.purpose && body.purpose !== 'LOGIN' && body.purpose !== 'MPIN_RESET') {
        throw Errors.validation();
      }
      const data = await authV1Service.requestOtp(body, metaOf(req));
      return res.json(GlobalResponse.success('OTP sent', data));
    }),
  );

  v1Router.post(
    '/mpin/verify',
    express.json({ limit: 4096 }),
    asyncHandler(async (req, res) => {
      assertAllowedKeys(req.body, ['mpin']);
      if (!/^[0-9]{4,6}$/.test(String(req.body?.mpin || ''))) throw Errors.validation();
      const ctx = await authenticateV1(req);
      await authV1Service.verifyMpin(ctx, req.body, metaOf(req));
      return res.json(GlobalResponse.success('MPIN verified successfully'));
    }),
  );

  v1Router.post(
    '/user/contact/request',
    express.json({ limit: 4096 }),
    asyncHandler(async (req, res) => {
      assertAllowedKeys(req.body, ['contactType', 'contactValue']);
      const { contactType, contactValue } = req.body || {};
      if (!['mobile', 'email'].includes(contactType) || typeof contactValue !== 'string' || contactValue.length < 3 || contactValue.length > 254) {
        throw Errors.validation();
      }
      const ctx = await authenticateV1(req);
      const data = await authV1Service.requestContactVerification(ctx, req.body, metaOf(req));
      return res.json(GlobalResponse.success('OTP sent successfully', data));
    }),
  );

  v1Router.post(
    '/user/contact/verify',
    express.json({ limit: 4096 }),
    asyncHandler(async (req, res) => {
      assertAllowedKeys(req.body, ['challengeId', 'otp']);
      if (!UUID_REGEX.test(String(req.body?.challengeId || '')) || !OTP_REGEX.test(String(req.body?.otp || ''))) {
        throw Errors.validation();
      }
      const ctx = await authenticateV1(req);
      const data = await authV1Service.verifyContactAndUpdate(ctx, req.body, metaOf(req));
      return res.json(GlobalResponse.success('Contact verified and profile updated successfully', data));
    }),
  );

  v1Router.post(
    '/mpin/reset/request',
    express.json({ limit: 4096 }),
    asyncHandler(async (req, res) => {
      const ctx = await authenticateV1(req);
      const data = await authV1Service.requestMpinResetOtp(ctx, metaOf(req));
      return res.json(GlobalResponse.success('OTP sent to your registered contact', data));
    }),
  );

  v1Router.post(
    '/mpin/reset',
    express.json({ limit: 4096 }),
    asyncHandler(async (req, res) => {
      assertAllowedKeys(req.body, ['challengeId', 'otp', 'newMpin']);
      if (
        !UUID_REGEX.test(String(req.body?.challengeId || '')) ||
        !OTP_REGEX.test(String(req.body?.otp || '')) ||
        !OTP_REGEX.test(String(req.body?.newMpin || ''))
      ) {
        throw Errors.validation();
      }
      const ctx = await authenticateV1(req);
      await authV1Service.resetMpinAuthenticated(ctx, req.body, metaOf(req));
      return res.json(GlobalResponse.success('MPIN reset successfully'));
    }),
  );

  v1Router.post(
    '/auth/otp/verify',
    express.json({ limit: 4096 }),
    idempotentV1('otp.verify', async (req) => {
      assertAllowedKeys(req.body, ['challengeId', 'otp']);
      if (!UUID_REGEX.test(String(req.body?.challengeId || '')) || !OTP_REGEX.test(String(req.body?.otp || ''))) {
        throw Errors.validation();
      }
      const data = await authV1Service.verifyOtp(req.body, metaOf(req));
      return GlobalResponse.success(data.nextStep === 'HOME' ? 'Login successful' : 'Setup required', data);
    }),
  );

  const setupV1Handler = idempotentV1('mpin.setup', async (req) => {
    const body = req.body || {};
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length === 0) {
      throw Errors.validation();
    }
    let token;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
      const candidate = authHeader.slice(7).trim();
      if (candidate && candidate.length <= 512) token = candidate;
    }
    if (!token && body.setupToken && typeof body.setupToken === 'string') {
      token = body.setupToken.trim();
    }
    if (!token) throw Errors.unauthorized();
    const data = await authV1Service.completeSetup(
      { setupToken: token, email: body.email, mpin: body.mpin, name: body.name },
      metaOf(req),
    );
    return GlobalResponse.success('Setup completed', data);
  });

  v1Router.post('/auth/mpin/setup', express.json({ limit: 4096 }), setupV1Handler);
  v1Router.post('/mpin/setup', express.json({ limit: 4096 }), setupV1Handler);

  v1Router.post(
    '/auth/token/refresh',
    express.json({ limit: 4096 }),
    idempotentV1('token.refresh', async (req) => {
      assertAllowedKeys(req.body, ['refreshToken']);
      const rt = req.body?.refreshToken;
      if (typeof rt !== 'string' || rt.length < 20 || rt.length > 256) throw Errors.validation();
      const data = await authV1Service.refresh(req.body, metaOf(req));
      return GlobalResponse.success('Token refreshed', data);
    }),
  );

  v1Router.post(
    '/auth/logout',
    express.json({ limit: 4096 }),
    asyncHandler(async (req, res) => {
      const raw = req.body?.refreshToken;
      if (raw !== undefined && (typeof raw !== 'string' || raw.length < 20 || raw.length > 256)) {
        throw Errors.validation();
      }
      await authV1Service.logout({ authorization: req.headers.authorization, refreshToken: raw }, metaOf(req));
      return res.json(GlobalResponse.success('Logged out'));
    }),
  );

  const changeMpinV1Handler = asyncHandler(async (req, res) => {
    assertAllowedKeys(req.body, ['currentMpin', 'newMpin']);
    if (!/^[0-9]{4,6}$/.test(String(req.body?.currentMpin || '')) || !OTP_REGEX.test(String(req.body?.newMpin || ''))) {
      throw Errors.validation();
    }
    await authV1Service.changeMpin(await authenticateV1(req), req.body, metaOf(req));
    return res.json(GlobalResponse.success('MPIN changed successfully'));
  });

  v1Router.post('/auth/mpin/change', express.json({ limit: 4096 }), changeMpinV1Handler);
  v1Router.post('/mpin/change', express.json({ limit: 4096 }), changeMpinV1Handler);

  v1Router.post(
    '/auth/mpin/reset',
    express.json({ limit: 4096 }),
    idempotentV1('mpin.reset', async (req) => {
      assertAllowedKeys(req.body, ['challengeId', 'otp', 'mpin']);
      if (
        !UUID_REGEX.test(String(req.body?.challengeId || '')) ||
        !OTP_REGEX.test(String(req.body?.otp || '')) ||
        !OTP_REGEX.test(String(req.body?.mpin || ''))
      ) {
        throw Errors.validation();
      }
      const data = await authV1Service.resetMpin(req.body, metaOf(req));
      return GlobalResponse.success('MPIN reset successfully', data);
    }),
  );

  v1Router.get(
    '/users/me',
    asyncHandler(async (req, res) => {
      const data = await authV1Service.currentUser(await authenticateV1(req));
      return res.json(GlobalResponse.success('Profile fetched successfully', data));
    }),
  );

  const socialLoginHandler = (provider) =>
    idempotentV1(`social.${provider}`, async (req) => {
      assertAllowedKeys(req.body, ['idToken', 'email', 'fullName', 'provider', 'fcmToken']);
      if (!req.body?.idToken || typeof req.body.idToken !== 'string') throw Errors.validation();
      const data = await authV1Service.socialLogin(
        {
          idToken: req.body.idToken,
          provider,
          email: req.body.email,
          fullName: req.body.fullName,
          fcmToken: req.body.fcmToken,
        },
        metaOf(req),
      );
      return GlobalResponse.success(data.nextStep === 'HOME' ? 'Login successful' : 'Setup required', data);
    });

  v1Router.post('/auth/social/google', express.json({ limit: 8192 }), socialLoginHandler('google'));
  v1Router.post('/auth/social/apple', express.json({ limit: 8192 }), socialLoginHandler('apple'));

  // Scoped /v1 AuthError formatter (does not swallow non-auth errors cleanly)
  v1Router.use((err, req, res, next) => {
    if (isAuthError(err)) {
      logger?.warn?.(
        `[AUTH FAILURE] ${req.method} ${req.originalUrl || req.url} status=${err.statusCode} code=${err.code} reason=${err.message}`,
      );
      if (err.retryAfter !== undefined) {
        res.setHeader('Retry-After', String(err.retryAfter));
      }
      return res.status(err.statusCode).json(toGlobalResponse(err));
    }
    if (err?.type === 'entity.too.large') {
      const vErr = Errors.validation();
      return res.status(vErr.statusCode).json(toGlobalResponse(vErr));
    }
    return next(err);
  });

  router.use('/v1', v1Router);

  // =========================================================================
  // 2. Legacy EV Auth, Profile & Security Routes (/data/ev/...)
  // =========================================================================

  const requireEvUser = async (req) => {
    const uid = resolveCallerUserId(req);
    if (!uid) {
      const err = new Error('Unauthorized. Valid token required.');
      err.statusCode = 401;
      throw err;
    }
    const user = req.user || (await container.models.User.findByPk(uid)) || { id: uid };
    return user;
  };

  router.post(
    '/data/ev/auth/login',
    asyncHandler(async (req, res) => res.json(await legacyEvAuthService.login(req.body || {}, { ip: req.ip }))),
  );
  router.post(
    '/data/ev/auth/login-otp',
    asyncHandler(async (req, res) => res.json(await legacyPortalAuthService.loginWithOtp(req.body || {}, { ipAddress: req.ip, userAgent: req.headers['user-agent'] }))),
  );
  router.post(
    '/data/ev/auth/google',
    asyncHandler(async (req, res) => res.json(await legacyEvAuthService.googleLogin(req.body || {}, { ip: req.ip }))),
  );
  router.post(
    '/data/ev/auth/apple',
    asyncHandler(async (req, res) => res.json(await legacyEvAuthService.appleLogin(req.body || {}, { ip: req.ip }))),
  );
  router.post(
    '/data/ev/auth/signout',
    asyncHandler(async (req, res) => {
      const uid = resolveCallerUserId(req);
      const user = uid ? (req.user || { id: uid }) : null;
      return res.json(await legacyEvAuthService.signout(user, req.body || {}));
    }),
  );
  router.post(
    '/data/ev/auth/signup',
    asyncHandler(async (req, res) => res.json(await legacyEvAuthService.signup(req.body || {}, { ip: req.ip }))),
  );
  router.post(
    '/data/ev/auth/register',
    asyncHandler(async (req, res) => res.json(await legacyEvAuthService.register(req.body || {}, { ip: req.ip }))),
  );
  router.post(
    '/data/ev/auth/send-otp',
    asyncHandler(async (req, res) => res.json(await legacyEvAuthService.sendOtp(req.body || {}))),
  );
  router.post(
    '/data/ev/auth/verify-otp',
    asyncHandler(async (req, res) => res.json(await legacyEvAuthService.verifyOtp(req.body || {}, { ip: req.ip }))),
  );

  // EV Profile & Security
  router.get(
    '/data/ev/profile',
    asyncHandler(async (req, res) => {
      const user = await requireEvUser(req);
      return res.json(await legacyEvAuthService.getProfile(user));
    }),
  );
  router.get(
    '/data/ev/profile/:userId',
    asyncHandler(async (req, res) => {
      const target = await container.models.User.findByPk(req.params.userId);
      const user = target || (await requireEvUser(req));
      return res.json(await legacyEvAuthService.getProfile(user));
    }),
  );
  router.put(
    '/data/ev/profile',
    asyncHandler(async (req, res) => {
      const user = await requireEvUser(req);
      return res.json(await legacyEvAuthService.updateProfile(user, req.body || {}));
    }),
  );
  router.put(
    '/data/ev/profile/:userId',
    asyncHandler(async (req, res) => {
      const target = await container.models.User.findByPk(req.params.userId);
      const user = target || (await requireEvUser(req));
      return res.json(await legacyEvAuthService.updateProfile(user, req.body || {}));
    }),
  );
  router.post(
    '/data/ev/profile/change-password',
    asyncHandler(async (req, res) => {
      const user = await requireEvUser(req);
      return res.json(await legacyEvAuthService.changePassword(user, req.body || {}));
    }),
  );
  router.delete(
    '/data/ev/profile/delete-account',
    asyncHandler(async (req, res) => {
      const user = await requireEvUser(req);
      return res.json(await legacyEvAuthService.deleteAccount(user, req.body || {}));
    }),
  );
  router.post(
    '/data/ev/account/delete-request',
    asyncHandler(async (req, res) => {
      const uid = resolveCallerUserId(req);
      const user = uid ? (req.user || { id: uid }) : null;
      return res.json(await legacyEvAuthService.submitAccountDeleteRequest(user, req.body || {}));
    }),
  );
  router.post(
    '/data/ev/profile/password/send-otp',
    asyncHandler(async (req, res) => {
      const uid = resolveCallerUserId(req);
      const user = uid ? (req.user || { id: uid }) : {};
      return res.json(await legacyEvAuthService.sendPasswordOtp(user, req.body || {}));
    }),
  );
  router.post(
    '/data/ev/profile/password/reset',
    asyncHandler(async (req, res) => res.json(await legacyEvAuthService.resetPasswordWithOtp(req.body || {}))),
  );
  router.post(
    '/data/ev/security/mpin/set',
    validateSchema({
      body: {
        type: 'object',
        required: ['mpin'],
        properties: {
          mpin: { type: 'string', pattern: '^[0-9]{4}$' },
          confirmMpin: { type: 'string', pattern: '^[0-9]{4}$' },
        },
      },
    }),
    asyncHandler(async (req, res) => {
      const user = await requireEvUser(req);
      return res.json(await legacyEvAuthService.setMpin(user, req.body || {}));
    }),
  );
  router.post(
    '/data/ev/security/mpin/verify',
    asyncHandler(async (req, res) => {
      const user = await requireEvUser(req);
      return res.json(await legacyEvAuthService.verifyMpin(user, req.body || {}));
    }),
  );
  router.get(
    '/data/ev/security/status',
    asyncHandler(async (req, res) => {
      const user = await requireEvUser(req);
      return res.json(await legacyEvAuthService.getSecurityStatus(user));
    }),
  );
  router.put(
    '/data/ev/user/fcm-token',
    asyncHandler(async (req, res) => {
      const user = await requireEvUser(req);
      return res.json(await legacyEvAuthService.updateFcmToken(user, req.body || {}));
    }),
  );
  router.post(
    '/data/ev/security/mpin/update',
    asyncHandler(async (req, res) => {
      const user = await requireEvUser(req);
      return res.json(await legacyEvAuthService.updateMpin(user, req.body || {}));
    }),
  );
  router.post(
    '/data/ev/security/mpin/send-otp',
    asyncHandler(async (req, res) => {
      const uid = resolveCallerUserId(req);
      const user = uid ? (req.user || { id: uid }) : {};
      return res.json(await legacyEvAuthService.sendMpinOtp(user, req.body || {}));
    }),
  );
  router.post(
    '/data/ev/security/mpin/forgot',
    asyncHandler(async (req, res) => {
      const uid = resolveCallerUserId(req);
      const user = uid ? (req.user || { id: uid }) : {};
      return res.json(await legacyEvAuthService.forgotMpin(user, req.body || {}));
    }),
  );
  router.post(
    '/data/ev/security/biometric',
    validateSchema({
      body: {
        type: 'object',
        required: ['enabled'],
        properties: {
          enabled: { type: 'boolean' },
        },
      },
    }),
    asyncHandler(async (req, res) => {
      const user = await requireEvUser(req);
      return res.json(await legacyEvAuthService.setBiometric(user, req.body || {}));
    }),
  );
  router.post(
    '/data/ev/security/biometric/login',
    asyncHandler(async (req, res) => res.json(await legacyEvAuthService.biometricLogin(req.body || {}, { ip: req.ip }))),
  );
  router.get(
    '/data/ev/settings',
    asyncHandler(async (req, res) => {
      const user = await requireEvUser(req);
      return res.json(await legacyEvAuthService.getSettings(user, req));
    }),
  );

  // =========================================================================
  // 3. Portal / Admin / SuperAdmin Auth Routes
  // =========================================================================
  router.post(
    '/data/admin/auth/login',
    asyncHandler(async (req, res) => {
      const result = await adminDashboardAuthService.login(req.body || {}, { ip: req.ip, userAgent: req.headers['user-agent'] });
      return res.json(result);
    }),
  );
  router.post(
    '/data/admin/auth/verify-otp',
    asyncHandler(async (req, res) => {
      const result = await adminDashboardAuthService.verifyOtp(req.body || {}, { ip: req.ip, userAgent: req.headers['user-agent'] });
      return res.json(result);
    }),
  );
  router.post(
    '/data/admin/auth/resend-otp',
    asyncHandler(async (req, res) => res.json(await adminDashboardAuthService.resendOtp(req.body || {}))),
  );
  router.get(
    '/data/admin/settings/roles/2fa',
    asyncHandler(async (_req, res) => res.json(await adminDashboardAuthService.getRole2FAConfig())),
  );
  router.put(
    '/data/admin/settings/roles/2fa',
    asyncHandler(async (req, res) => res.json(await adminDashboardAuthService.updateRole2FAConfig(req.body || {}))),
  );

  // Legacy Portal Auth OTP / Password recovery routes (excluded in authMiddleware)
  router.post(
    '/data/auth/login',
    validateSchema({
      body: {
        type: 'object',
        required: ['username', 'password'],
        properties: {
          username: { type: 'string' },
          password: { type: 'string' },
        },
      },
    }),
    asyncHandler(async (req, res) => {
      try {
        const result = await legacyPortalAuthService.login(req.body || {}, {
          ipAddress: req.ip,
          userAgent: req.headers['user-agent'],
          allowEvLogin: true,
        });
        if (result.requires2FA) {
          return res.json({
            requireOtp: true,
            tempToken: result.tempToken,
            message: 'An OTP has been sent to your email.',
          });
        }
        return res.json({
          token: result.token,
          user: {
            id: result.user.id,
            name: result.user.name,
            email: result.user.email,
            roles: [result.user.role],
            tenantId: String(result.user.tenantId || 1),
            avatar: result.user.avatar || null,
            permissionsMatrix: result.user.permissionsMatrix || [],
          },
        });
      } catch (err) {
        const sc = err?.statusCode || 500;
        if (sc === 401 || sc === 403 || sc === 400) {
          const authMsg = `[AUTH FAILURE] POST /data/auth/login status=${sc} reason=${err.message}`;
          if (typeof logger?.logTo === 'function') logger.logTo('auth', 'warn', authMsg);
          else logger?.warn?.(authMsg);
          return res.status(sc).json({
            ...(sc === 403 ? { status: false, success: false, statusCode: 403, error: 'Forbidden' } : { error: sc === 401 ? 'Unauthorized' : 'Bad Request' }),
            message: err.message,
          });
        }
        throw err;
      }
    }),
  );
  router.post(
    '/data/auth/resend-otp',
    asyncHandler(async (req, res) => {
      const result = await legacyPortalAuthService.resendOtp(req.body || {});
      return res.json({ status: true, message: 'A new OTP has been sent to your email.', ...result });
    }),
  );
  router.get(
    '/data/auth/profile',
    asyncHandler(async (req, res) => {
      const caller = resolveVerifiedUserFromRequest(req);
      if (!caller?.id) return res.status(401).json({ error: 'Unauthorized', message: 'Missing or invalid authorization header' });
      const user = await container.models.User.findByPk(caller.id);
      if (!user) return res.status(404).json({ error: 'User not found' });
      if (user.status === 'Suspended' || user.status === 'Inactive') {
        return res.status(403).json({ error: 'Forbidden', message: 'status deactive please connect support team' });
      }
      const { password: _pw, mpin: _mp, ...safeUser } = user;
      return res.json({ status: true, data: safeUser });
    }),
  );
  router.put(
    '/data/auth/profile/update',
    asyncHandler(async (req, res) => {
      const caller = req.user || resolveVerifiedUserFromRequest(req);
      if (!caller?.id) return res.status(401).json({ error: 'Unauthorized', message: 'Missing or invalid authorization header' });
      const updated = await legacyPortalAuthService.updateProfile(caller, req.body || {}, { ipAddress: req.ip });
      return res.json({ status: true, message: 'Profile updated successfully', data: updated });
    }),
  );
  router.post(
    '/data/auth/password/change',
    asyncHandler(async (req, res) => {
      const caller = req.user || resolveVerifiedUserFromRequest(req);
      if (!caller?.id) return res.status(401).json({ error: 'Unauthorized', message: 'Missing or invalid authorization header' });
      await legacyPortalAuthService.changePassword(caller, req.body || {}, { ipAddress: req.ip });
      return res.json({ status: true, message: 'Password changed successfully' });
    }),
  );
  router.post(
    '/data/auth/logout',
    asyncHandler(async (req, res) => {
      const caller = req.user || resolveVerifiedUserFromRequest(req);
      const token = extractBearerToken(req);
      await legacyPortalAuthService.logout(caller, token, { ipAddress: req.ip });
      return res.json({ status: true, message: 'Logged out successfully' });
    }),
  );
  router.get(
    '/data/auth/activity-logs',
    asyncHandler(async (req, res) => {
      const caller = req.user || resolveVerifiedUserFromRequest(req);
      if (!caller?.id) return res.status(401).json({ error: 'Unauthorized', message: 'Missing or invalid authorization header' });
      return res.json(await legacyPortalAuthService.getActivityLogs(req.query, caller));
    }),
  );
  router.post(
    '/auth/send-otp',
    asyncHandler(async (req, res) => {
      const b = req.body || {};
      const type = b.type || (b.email || String(b.value || '').includes('@') ? 'email' : 'phone');
      const value = b.value || b.mobile || b.phone || b.phoneNumber || b.email;
      return res.json(await otpService.sendOtp({ type, value, purpose: b.purpose || 'login', blockAdminRoles: false }));
    }),
  );
  router.post(
    '/auth/verify-otp',
    asyncHandler(async (req, res) => {
      const b = req.body || {};
      const type = b.type || (b.email || String(b.value || '').includes('@') ? 'email' : 'phone');
      const value = b.value || b.mobile || b.phone || b.phoneNumber || b.email;
      const otp = b.otp || b.code || b.otpCode;
      return res.json(await otpService.verifyOtp({ type, value, otp, purpose: b.purpose || 'login', allowLegacyTestCodes: true }));
    }),
  );
  router.post(
    '/data/auth/send-otp-generic',
    asyncHandler(async (req, res) => {
      const b = req.body || {};
      const type = b.type || (b.email || String(b.value || '').includes('@') ? 'email' : 'phone');
      const value = b.value || b.mobile || b.phone || b.phoneNumber || b.email;
      return res.json(await otpService.sendOtp({ type, value, purpose: b.purpose || 'verification', blockAdminRoles: false }));
    }),
  );
  router.post(
    '/data/auth/verify-otp-generic',
    asyncHandler(async (req, res) => {
      const b = req.body || {};
      const type = b.type || (b.email || String(b.value || '').includes('@') ? 'email' : 'phone');
      const value = b.value || b.mobile || b.phone || b.phoneNumber || b.email;
      const otp = b.otp || b.code || b.otpCode;
      return res.json(await otpService.verifyOtp({ type, value, otp, purpose: b.purpose || 'verification', allowLegacyTestCodes: true }));
    }),
  );
  router.post(
    '/data/auth/send-otp',
    asyncHandler(async (req, res) => res.json(await legacyPortalAuthService.sendOtp(req.body || {}))),
  );
  router.post(
    '/data/auth/verify-otp',
    asyncHandler(async (req, res) => {
      const b = req.body || {};
      if (!b.tempToken && (b.mobile || b.phone || b.phoneNumber || b.value)) {
        return res.json(await legacyPortalAuthService.loginWithOtp(b, { ipAddress: req.ip, userAgent: req.headers['user-agent'], allowLegacyTestCodes: true }));
      }
      return res.json(await legacyPortalAuthService.verifyOtp(b, { ip: req.ip }));
    }),
  );
  router.post(
    '/data/auth/login-otp',
    asyncHandler(async (req, res) => res.json(await legacyPortalAuthService.loginWithOtp(req.body || {}, { ipAddress: req.ip, userAgent: req.headers['user-agent'] }))),
  );
  router.post(
    '/data/admin/auth/password/forgot',
    asyncHandler(async (req, res) => res.json(await legacyPortalAuthService.forgotPassword(req.body || {}))),
  );
  router.post(
    '/data/admin/auth/password/reset',
    asyncHandler(async (req, res) => res.json(await legacyPortalAuthService.resetPassword(req.body || {}, { ip: req.ip }))),
  );

  return router;
}
