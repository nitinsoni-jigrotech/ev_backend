import fs from 'node:fs/promises';
import { DEFAULT_TENANT_ID } from '../config/index.js';
import { getJwtSecret } from '../config/index.js';
import { verifyJwtToken } from '../middleware/authMiddleware.js';
import { createJakharModels, RepositoryStore } from '../models/index.js';
import {
  AuthV1RateLimiter,
  AuthV1Service,
  GatewaySmsProvider,
  IdempotencyService,
  LegacyEvAuthService,
  LegacyPortalAuthService,
  MemoryAuthRateLimitStore,
  OtpService,
  RedisAuthRateLimitStore,
} from '../services/jakhar-auth/index.js';
import {
  EvBookingChargingService,
  EvConsumerService,
  EvNotificationService,
  EvStationService,
  EvWalletService,
} from '../services/jakhar-ev/index.js';
import {
  initDefaultPaymentGateways,
  InvoiceService,
  PayUFinanceService,
} from '../services/jakhar-finance/index.js';
import {
  AdminDashboardAuthService,
  AdminFinanceService,
  AdminStationsChargersService,
  AdminUsersService,
  CronJobsService,
  PortalCrmSupportService,
  StationOwnerService,
  StationScreenService,
  TechnicianService,
} from '../services/jakhar-admin/index.js';
import { SampleAisModule } from '../services/core-ocpp/index.js';
import { MemoryCache } from '../utils/cache.js';

export function asyncHandler(fn) {
  return function wrappedAsyncHandler(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function resolveCallerUserId(req) {
  if (req.user?.id) return String(req.user.id);
  if (req.user?.sub) return String(req.user.sub);
  const authHeader = String(req.headers?.authorization || req.headers?.Authorization || '');
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      try {
        const decoded = verifyJwtToken(token);
        const uid = decoded?.sub || decoded?.id || decoded?.userId;
        if (uid) {
          if (!req.user) {
            req.user = { ...decoded, id: String(uid), sub: String(uid) };
          }
          return String(uid);
        }
      } catch {
        // invalid or expired token
      }
    }
  }
  return null;
}

export function parseOcppIdentifiers(query = {}) {
  const raw = query.identifier;
  let identifiers = [];
  if (Array.isArray(raw)) {
    identifiers = raw.map((x) => String(x)).filter(Boolean);
  } else if (typeof raw === 'string' && raw.trim()) {
    identifiers = raw.split(',').map((x) => x.trim()).filter(Boolean);
  } else if (query.stationId) {
    identifiers = [String(query.stationId)];
  }
  const tenantId = query.tenantId !== undefined ? Number(query.tenantId) : DEFAULT_TENANT_ID;
  const callbackUrl = query.callbackUrl ? String(query.callbackUrl) : undefined;
  return { identifiers, tenantId: Number.isNaN(tenantId) ? DEFAULT_TENANT_ID : tenantId, callbackUrl };
}

export async function sendFirstExistingHtml(res, candidatePaths, onNotFound) {
  for (const filePath of candidatePaths) {
    try {
      const html = await fs.readFile(filePath, 'utf8');
      res.type('text/html');
      return res.send(html);
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
  }
  return onNotFound();
}

export function normalizeUploadedRequestFiles(req) {
  if (!req) return [];
  if (Array.isArray(req.files)) return req.files;
  if (req.files && typeof req.files === 'object') return Object.values(req.files).flat();
  if (req.file) return [req.file];
  return [];
}

export function buildRouteContainer(deps = {}) {
  const logger = deps.logger || console;
  const models = deps.models || createJakharModels(logger);
  const repositories = deps.repositories || new RepositoryStore(logger);
  const cache = deps.cache || new MemoryCache();
  const isProd = process.env.NODE_ENV === 'production' || process.env.APP_ENV === 'production';

  const authRateLimitStore = deps.authRateLimitStore || (
    deps.redisClient
      ? new RedisAuthRateLimitStore(deps.redisClient)
      : new MemoryAuthRateLimitStore()
  );

  let pepper = process.env.AUTH_V1_OTP_PEPPER;
  if (!pepper) {
    let jwtFallback = 'local';
    try { jwtFallback = getJwtSecret(); } catch { /* allowed outside prod when auth-v1 disabled */ }
    pepper = `dev-only-pepper:${jwtFallback}`;
  }

  const otpService = deps.otpService || new OtpService({ models, logger });
  const authRateLimiter = deps.authRateLimiter || new AuthV1RateLimiter(authRateLimitStore, { failClosed: isProd });
  const smsProvider = deps.smsProvider || new GatewaySmsProvider();
  const idempotencyService = deps.idempotencyService || new IdempotencyService(pepper);

  const parseTestNumbers = (raw) => {
    const map = new Map();
    if (!raw) return map;
    for (const pair of String(raw).split(',')) {
      const [num, code] = pair.split(':').map((s) => s.trim());
      if (num && code) map.set(num, code);
    }
    return map;
  };

  const authV1Service = deps.authV1Service || new AuthV1Service({
    pepper,
    limiter: authRateLimiter,
    sms: smsProvider,
    testNumbers: parseTestNumbers(process.env.AUTH_V1_TEST_NUMBERS),
    logger,
  });

  const legacyPortalAuthService = deps.legacyPortalAuthService || new LegacyPortalAuthService({
    models,
    otpService,
    logger,
  });
  const legacyEvAuthService = deps.legacyEvAuthService || new LegacyEvAuthService({
    models,
    otpService,
    logger,
  });

  const paymentRegistry = deps.paymentRegistry || initDefaultPaymentGateways({ models, logger });
  const invoiceService = deps.invoiceService || new InvoiceService({ models, logger });
  const payuFinanceService = deps.payuFinanceService || new PayUFinanceService({
    models,
    registry: paymentRegistry,
    logger,
  });

  const evStationService = deps.evStationService || new EvStationService({
    models,
    cache,
    logger,
  });
  const evWalletService = deps.evWalletService || new EvWalletService({
    models,
    logger,
  });
  const evBookingService = deps.evBookingService || new EvBookingChargingService({
    models,
    repositories,
    invoiceService,
    logger,
    ocppSender: deps.ocppSender,
  });
  const evConsumerService = deps.evConsumerService || new EvConsumerService({
    models,
    logger,
  });
  const evNotificationService = deps.evNotificationService || new EvNotificationService({
    models,
    logger,
  });

  const adminDashboardAuthService = deps.adminDashboardAuthService || new AdminDashboardAuthService({
    models,
    repositories,
    logger,
  });
  const adminFinanceService = deps.adminFinanceService || new AdminFinanceService({
    models,
    repositories,
    authService: adminDashboardAuthService,
    logger,
  });
  const adminStationsChargersService = deps.adminStationsChargersService || new AdminStationsChargersService({
    models,
    repositories,
    authService: adminDashboardAuthService,
    cache,
    ocppModules: deps.ocppModules,
    logger,
  });
  const adminUsersService = deps.adminUsersService || new AdminUsersService({
    models,
    repositories,
    authService: adminDashboardAuthService,
    logger,
  });
  const cronJobsService = deps.cronJobsService || new CronJobsService({
    models,
    repositories,
    invoiceService,
    evBookingService,
    cache,
    logger,
  });
  const portalCrmSupportService = deps.portalCrmSupportService || new PortalCrmSupportService({
    models,
    authService: adminDashboardAuthService,
    cronService: cronJobsService,
    portalAuth: legacyPortalAuthService,
    logger,
  });
  const stationOwnerService = deps.stationOwnerService || new StationOwnerService({
    models,
    repositories,
    io: deps.io,
    ocppModules: deps.ocppModules,
    logger,
  });
  cronJobsService.stationOwnerService = stationOwnerService;
  const technicianService = deps.technicianService || new TechnicianService({
    models,
    repositories,
    logger,
  });
  const stationScreenService = deps.stationScreenService || new StationScreenService(
    logger,
    repositories,
    models,
  );
  const sampleAisModule = deps.sampleAisModule || new SampleAisModule();

  return {
    logger,
    models,
    repositories,
    cache,
    authV1Service,
    idempotencyService,
    otpService,
    legacyPortalAuthService,
    legacyEvAuthService,
    paymentRegistry,
    invoiceService,
    payuFinanceService,
    evStationService,
    evWalletService,
    evBookingService,
    evConsumerService,
    evNotificationService,
    adminDashboardAuthService,
    adminFinanceService,
    adminStationsChargersService,
    adminUsersService,
    cronJobsService,
    portalCrmSupportService,
    stationOwnerService,
    technicianService,
    stationScreenService,
    sampleAisModule,
    healthCheckService: deps.healthCheckService || null,
    ocppModules: deps.ocppModules || {},
    networkConnection: deps.networkConnection || null,
    systemConfig: deps.systemConfig || null,
    io: deps.io || null,
  };
}
