import jwt from 'jsonwebtoken';
import { getJwtSecret, getSecurityFlags } from '../config/index.js';
import { AUTH_V1, BLOCKED_STATUSES } from '../../auth/authV1Constants.js';
import { queryOne } from '../db/index.js';
import { getLogContext, inferCommandSource, sanitizeUrlPathAndQuery, updateLogContext } from '../utils/logger.js';

function logAuthEvent(logger, level, msg, extraCtx = {}) {
  if (typeof logger?.logTo === 'function') {
    logger.logTo('auth', level, msg, extraCtx);
  } else {
    logger?.[level]?.(msg);
  }
}

const SESSION_CACHE_TTL_MS = 30_000;
const sessionCache = new Map();

export function clearSessionCache(userId) {
  if (userId) sessionCache.delete(String(userId));
  else sessionCache.clear();
}

export function extractBearerToken(req) {
  if (req.query?.token && typeof req.query.token === 'string') {
    return req.query.token.trim();
  }
  const header = req.headers?.authorization || req.headers?.Authorization;
  if (!header || typeof header !== 'string') return null;
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  return header.trim();
}

export function verifyJwtToken(token) {
  const secret = getJwtSecret();
  return jwt.verify(token, secret);
}

function wildcardMatch(urlPath, pattern) {
  if (pattern === urlPath) return true;
  if (pattern.startsWith('*/') && pattern.endsWith('*')) {
    const mid = pattern.slice(1, -1);
    return urlPath.includes(mid);
  }
  if (pattern.endsWith('/*')) {
    const base = pattern.slice(0, -1);
    return urlPath === base.slice(0, -1) || urlPath.startsWith(base);
  }
  if (pattern.endsWith('*')) {
    const base = pattern.slice(0, -1);
    return urlPath.startsWith(base);
  }
  return false;
}

export function isExcludedRoute(rawUrl, method, securityFlags = getSecurityFlags()) {
  const upperMethod = String(method || 'GET').toUpperCase();
  if (upperMethod === 'OPTIONS') return true;
  const pathOnly = String(rawUrl || '/').split('?')[0];

  // Always public routes (per specification + Answer 1)
  const alwaysPublic = [
    '/health',
    '/health/live',
    '/health/ready',
    '/docs',
    '/docs/*',
    '/uploads',
    '/uploads/*',
    '/api/station-screen/*',
    '/data/ev/charging/*/socket',
    '/auth/send-otp',
    '/auth/verify-otp',
    '/data/auth/login',
    '/data/auth/send-otp',
    '/data/auth/verify-otp',
    '/data/auth/resend-otp',
    '/data/auth/login-otp',
    '/data/auth/send-otp-generic',
    '/data/auth/verify-otp-generic',
    '/data/auth/profile',
    '/data/admin/auth/login',
    '/data/admin/auth/verify-otp',
    '/data/admin/auth/resend-otp',
    '/data/admin/auth/password/forgot',
    '/data/admin/auth/password/reset',
    '/v1',
    '/v1/*',
    '/data/ev/auth/*',
    '/data/ev/account/delete-request',
    '/data/ev/security/biometric/login',
    '/data/ev/stations',
    '/data/ev/stations/*',
    '/data/ev/payu/success',
    '/data/ev/payu/failure',
    '/data/ev/payu/webhook',
    '/data/ev/jigropay/webhook',
    '/data/ev/payment-gateways',
    '/payment-success',
    '/payment-failed',
    '/data/superadmin/public/*',
    '/data/public/queries',
    '/data/public/partner-requests',
    '/data/superadmin/website/queries*',
    '/data/admin/website/queries*',
    '/data/superadmin/website/partner-requests*',
    '/api/Common/CheckAppVersion',
  ];

  if (alwaysPublic.some((p) => wildcardMatch(pathOnly, p))) return true;
  if (pathOnly.includes('/data/ev/charging/') && pathOnly.endsWith('/socket')) return true;
  if (upperMethod === 'GET' && wildcardMatch(pathOnly, '/data/admin/blogs*')) return true;
  if (upperMethod === 'GET' && pathOnly === '/data/ev/policy') return true;

  // Deferred Security Hardening routes (public when flag is false, protected when flag is true)
  const uploadPaths = [
    '/upload',
    '/api/upload*',
    '/data/upload*',
    '/data/superadmin/upload',
    '/data/admin/upload',
    '/api/station-owner/upload',
    '/api/technician/upload',
    '/data/crm/upload',
    '/api/crm/upload',
  ];
  const isUploadRoute = uploadPaths.some((p) => wildcardMatch(pathOnly, p));
  if (isUploadRoute) {
    return !securityFlags.requireAuthUpload;
  }

  if (!securityFlags.requireAuthCrm) {
    const crmPaths = ['/data/crm*', '/api/crm*', '/data/crm-requests*', '/api/crm-requests*'];
    if (crmPaths.some((p) => wildcardMatch(pathOnly, p))) return true;
  }

  if (!securityFlags.requireAuthInvoices) {
    if (
      wildcardMatch(pathOnly, '/data/ev/invoices*') ||
      pathOnly.includes('/invoice')
    ) {
      return true;
    }
  }

  if (!securityFlags.requireAuthWallet) {
    const walletPublic = [
      '/data/ev/wallet/add',
      '/data/ev/payment/initiate',
      '/data/ev/payu/initiate',
      '/data/ev/payu/sdk/*',
      '/data/ev/payu/verify/*',
      '/data/ev/payu/payout/*',
      '/data/ev/payment/cron*',
      '/data/ev/jigropay/verify/*',
      '/payu-test',
      '/payout-test',
      '/payment_tester*',
    ];
    if (walletPublic.some((p) => wildcardMatch(pathOnly, p))) return true;
  }

  if (!securityFlags.requireAuthPaymentGatewaysAdmin) {
    if (wildcardMatch(pathOnly, '/data/ev/admin/payment-gateways*')) return true;
  }

  if (!securityFlags.requireAuthPolicyWrite) {
    if (pathOnly === '/data/ev/policy') return true;
  }

  return false;
}

async function checkUserSessionAndStatus(userId, tokenSid) {
  const now = Date.now();
  const cached = sessionCache.get(String(userId));
  let dbUser;
  if (cached && now - cached.fetchedAt < SESSION_CACHE_TTL_MS) {
    dbUser = cached.user;
  } else {
    dbUser = await queryOne(
      'SELECT "id", "role", "status", "currentSessionId", "tenantId" FROM "Users" WHERE "id" = $1 LIMIT 1',
      [String(userId)],
    );
    if (dbUser) {
      sessionCache.set(String(userId), { user: dbUser, fetchedAt: now });
    }
  }

  if (!dbUser) {
    return { valid: false, reason: 'User not found' };
  }
  const statusLower = String(dbUser.status || '').toLowerCase();
  if (BLOCKED_STATUSES.has(statusLower)) {
    return { valid: false, reason: `Account is ${dbUser.status}` };
  }
  if (tokenSid && dbUser.currentSessionId && tokenSid !== dbUser.currentSessionId) {
    return { valid: false, reason: 'Session invalidated by newer login' };
  }
  return { valid: true, dbUser };
}

export function createAuthMiddleware({
  systemConfig,
  rbacLoader,
  logger = console,
  securityFlags = getSecurityFlags(),
}) {
  const localByPass = Boolean(systemConfig?.util?.authProvider?.localByPass);
  const swaggerCfg = systemConfig?.util?.swagger;
  const customSwaggerPath = swaggerCfg?.path
    ? `/${String(swaggerCfg.path).replace(/^\/+|\/+$/g, '')}`
    : null;

  return async function authMiddleware(req, res, next) {
    const rawUrl = req.originalUrl || req.url || '/';
    const checkPath = rawUrl.split('?')[0];
    if (
      (customSwaggerPath &&
        (checkPath === customSwaggerPath || checkPath.startsWith(`${customSwaggerPath}/`))) ||
      isExcludedRoute(rawUrl, req.method, securityFlags)
    ) {
      return next();
    }

    const token = extractBearerToken(req);
    if (!token) {
      if (localByPass && process.env.NODE_ENV !== 'production') {
        req.user = {
          id: 'local-admin',
          sub: 'local-admin',
          roles: ['admin', 'user', 'SUPER_ADMIN'],
          role: 'SUPER_ADMIN',
          tenantId: 1,
        };
        return next();
      }
      const cleanPath = sanitizeUrlPathAndQuery(rawUrl).split('?')[0];
      logAuthEvent(logger, 'warn', `[AUTH FAILURE] ${req.method} ${cleanPath} status=401 reason=Missing authorization header ip=${req.ip}`);
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Missing or invalid authorization header',
      });
    }

    let decoded;
    try {
      decoded = verifyJwtToken(token);
    } catch (err) {
      const cleanPath = sanitizeUrlPathAndQuery(rawUrl).split('?')[0];
      logAuthEvent(logger, 'warn', `[AUTH FAILURE] ${req.method} ${cleanPath} status=401 reason=${err?.message || 'Invalid token'} ip=${req.ip}`);
      return res.status(401).json({
        success: false,
        statusCode: 401,
        message: 'Invalid or expired authentication token',
        error: 'Unauthorized',
      });
    }

    const userId = decoded.sub || decoded.id || decoded.userId || decoded.user_id;
    const tokenTenantId = decoded.tenantId || decoded.tenant_id;
    if (userId) {
      const patch = { userId: String(userId) };
      if (!getLogContext().source || getLogContext().source === 'system') {
        const inferred = inferCommandSource(decoded.role || (Array.isArray(decoded.roles) ? decoded.roles[0] : ''));
        if (inferred !== 'system') patch.source = inferred;
      }
      updateLogContext(patch);
    }
    if (userId && !String(userId).startsWith('local-')) {
      try {
        const sessionCheck = await checkUserSessionAndStatus(userId, decoded.sid || decoded.sessionId);
        if (!sessionCheck.valid) {
          const cleanPath = sanitizeUrlPathAndQuery(rawUrl).split('?')[0];
          logAuthEvent(logger, 'warn', `[AUTH FAILURE] ${req.method} ${cleanPath} status=401 userId=${userId} reason=${sessionCheck.reason} ip=${req.ip}`, { userId: String(userId) });
          return res.status(401).json({
            success: false,
            statusCode: 401,
            message: sessionCheck.reason,
            error: 'Unauthorized',
          });
        }
        req.user = {
          ...decoded,
          id: userId,
          sub: userId,
          role: decoded.role || (Array.isArray(decoded.roles) ? decoded.roles[0] : null) || sessionCheck.dbUser.role,
          roles: Array.isArray(decoded.roles)
            ? decoded.roles
            : [decoded.role || sessionCheck.dbUser.role].filter(Boolean),
          tenantId: tokenTenantId || sessionCheck.dbUser.tenantId || 1,
        };
      } catch (dbErr) {
        const cleanPath = sanitizeUrlPathAndQuery(rawUrl).split('?')[0];
        logAuthEvent(logger, 'error', `[AUTH FAILURE] ${req.method} ${cleanPath} status=500 userId=${userId} reason=${dbErr?.message}`, { userId: String(userId) });
        return res.status(500).json({
          success: false,
          statusCode: 500,
          message: 'Internal authentication error',
        });
      }
    } else {
      req.user = {
        ...decoded,
        id: userId,
        sub: userId,
        role: decoded.role || (Array.isArray(decoded.roles) ? decoded.roles[0] : undefined),
        roles: Array.isArray(decoded.roles) ? decoded.roles : [decoded.role].filter(Boolean),
        tenantId: tokenTenantId || 1,
      };
    }

    // RBAC Authorization
    const rolesUpper = (req.user.roles || []).map((r) => String(r).toUpperCase());
    const adminRoles = new Set(['SUPER_ADMIN', 'SUPERADMIN', 'ADMIN', 'CRM', 'CRM_ADMIN', 'CRM_USER', 'CRM_PARTNER']);
    const pathOnly = rawUrl.split('?')[0];

    if (
      rolesUpper.some((r) => adminRoles.has(r)) ||
      pathOnly.startsWith('/data/crm/') ||
      pathOnly.startsWith('/api/crm/')
    ) {
      return next();
    }

    if (rbacLoader) {
      await rbacLoader.ready();
      const required = rbacLoader.getRequiredRoles(String(req.user.tenantId || 1), pathOnly, req.method);
      if (Array.isArray(required) && required.length > 0) {
        const reqSet = new Set(required.map((r) => String(r).toUpperCase()));
        const allowed = rolesUpper.some((r) => reqSet.has(r));
        if (!allowed) {
          const cleanPath = sanitizeUrlPathAndQuery(rawUrl).split('?')[0];
          logAuthEvent(logger, 'warn', `[AUTH FAILURE] ${req.method} ${cleanPath} status=403 userId=${req.user.id} reason=Insufficient permissions (required=${required.join(',')})`, { userId: String(req.user.id) });
          return res.status(403).json({
            success: false,
            statusCode: 403,
            message: 'Insufficient permissions',
            error: 'Forbidden',
          });
        }
      }
    }

    return next();
  };
}

/**
 * Helper for route handlers needing verified caller identity (replaces legacy jwt.decode).
 */
export function resolveVerifiedUserFromRequest(req) {
  if (req.user && (req.user.id || req.user.sub)) {
    return req.user;
  }
  const token = extractBearerToken(req);
  if (!token) return null;
  try {
    const decoded = verifyJwtToken(token);
    return {
      ...decoded,
      id: decoded.sub || decoded.id || decoded.userId,
    };
  } catch {
    return null;
  }
}

export { AUTH_V1 };
