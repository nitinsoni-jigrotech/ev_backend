import fs from 'node:fs/promises';
import { DEFAULT_TENANT_ID, getJwtSecret } from '../config/index.js';
import { registerAppHooks } from '../../ocpp/base.js';
import { verifyJwtToken } from '../middleware/authMiddleware.js';
import { createAppModels, RepositoryStore } from '../models/index.js';
import {
  AuthV1RateLimiter,
  AuthV1Service,
  GatewaySmsProvider,
  IdempotencyService,
  LegacyEvAuthService,
  LegacyPortalAuthService,
  MemoryAuthRateLimitStore,
  OtpService,
  parseTestNumbersEnv,
  RedisAuthRateLimitStore,
} from '../../auth/index.js';
import {
  EvBookingChargingService,
  EvConsumerService,
  EvNotificationService,
  EvStationService,
  EvWalletService,
} from '../../ev-app/index.js';
import {
  initDefaultPaymentGateways,
  InvoiceService,
  PayUFinanceService,
} from '../../payments/index.js';
import {
  AdminDashboardAuthService,
  AdminFinanceService,
  AdminStationsChargersService,
  AdminUsersService,
  PortalCrmSupportService,
} from '../../admin/index.js';
import { CronJobsService } from '../cron/CronJobsService.js';
import { StationOwnerService } from '../../station-owner/index.js';
import { StationScreenService } from '../../station-screen/index.js';
import { TechnicianService } from '../../technician/index.js';
import { SampleAisModule } from '../../ocpp/index.js';
import { MemoryCache } from '../integrations/cache.js';
import { initFirebase } from '../integrations/firebase.js';
import { isSafeTestMode } from '../utils/safeMode.js';
import { liveSessionEmitter } from '../utils/validation.js';

export function logAuthEnvDiagnostics({ logger = console, env = process.env } = {}) {
  const safeMode = isSafeTestMode(env);
  if (safeMode) {
    logger.info?.(
      `[AUTH ENV] SAFE_TEST_MODE=true: use AUTH_V1_TEST_NUMBERS (${env.AUTH_V1_TEST_NUMBERS ? 'configured' : 'unset'}) for OTP login.`,
    );
  }
  const fb = initFirebase(logger);
  if (!fb) {
    logger.warn?.(
      '[AUTH ENV] Missing/unreadable FIREBASE_SERVICE_ACCOUNT_PATH: Firebase Google/Apple social login & FCM push will fail.',
    );
  }
  if (!env.GOOGLE_CLIENT_ID && !env.GOOGLE_WEB_CLIENT_ID) {
    logger.warn?.(
      '[AUTH ENV] GOOGLE_CLIENT_ID / GOOGLE_WEB_CLIENT_ID not set: direct Google OAuth ID tokens (non-Firebase) are not accepted; only Firebase ID tokens work.',
    );
  }
  if (!env.APPLE_CLIENT_ID && !env.APPLE_BUNDLE_ID) {
    logger.warn?.(
      '[AUTH ENV] APPLE_CLIENT_ID / APPLE_BUNDLE_ID not set: direct Apple Identity tokens (non-Firebase) are not accepted; only Firebase Apple ID tokens work.',
    );
  }
  if (!env.JWT_SECRET) {
    logger.warn?.('[AUTH ENV] Missing JWT_SECRET: /v1 and legacy JWT auth will fail.');
  }
  if (!env.AUTH_V1_OTP_PEPPER) {
    logger.warn?.('[AUTH ENV] Missing AUTH_V1_OTP_PEPPER: using dev-only derived pepper.');
  }
  if (!safeMode && (!env.SMS_API_KEY || !env.SMS_GATEWAY_URL)) {
    logger.warn?.(
      '[AUTH ENV] Missing SMS_API_KEY or SMS_GATEWAY_URL while SAFE_TEST_MODE=false: live phone OTP SMS will fail.',
    );
  }
  if (!safeMode && (!env.EMAIL_USER || !env.EMAIL_PASS)) {
    logger.warn?.(
      '[AUTH ENV] Missing EMAIL_USER or EMAIL_PASS while SAFE_TEST_MODE=false: email OTP / verification emails will fail.',
    );
  }
}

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

export function createPortalUploadHandler() {
  return asyncHandler(async (req, res) => {
    if (!req.is('multipart/form-data')) {
      return res.status(400).json({ success: false, message: 'Request must be multipart' });
    }
    const files = normalizeUploadedRequestFiles(req);
    const file = files[0];
    if (!file) {
      return res.status(400).json({ success: false, message: 'No file uploaded' });
    }
    const rawFolder = String(req.query?.folder || req.query?.type || req.body?.folder || 'charger').toLowerCase();
    const folder = rawFolder.includes('station')
      ? 'stations'
      : rawFolder.includes('charger')
        ? 'charger'
        : rawFolder.includes('bank') || rawFolder.includes('cheque') || rawFolder.includes('passbook')
          ? 'bank'
          : 'kyc';

    const returnUrl = `/uploads/${folder}/${file.filename}`.replace(/\\/g, '/');
    const host = req.headers?.['x-forwarded-host'] || req.headers?.host || '';
    const proto = req.headers?.['x-forwarded-proto'] || req.protocol || 'http';
    const fullUrl = host ? `${proto}://${host}${returnUrl}` : returnUrl;

    try {
      if (!global._recentCrmUploads) global._recentCrmUploads = [];
      global._recentCrmUploads.push({
        url: returnUrl,
        fullUrl,
        folder,
        fieldname: file.fieldname,
        filename: file.originalname || file.filename,
        uploadedAt: Date.now(),
      });
      if (global._recentCrmUploads.length > 500) global._recentCrmUploads.shift();
    } catch {
      // ignore memory tracking failure
    }

    const payload = {
      url: returnUrl,
      path: returnUrl,
      fullUrl,
      fileUrl: returnUrl,
      filePath: returnUrl,
      documentUrl: returnUrl,
      link: returnUrl,
      location: returnUrl,
      uri: returnUrl,
    };
    return res.json({ success: true, status: true, ...payload, data: payload });
  });
}

export function buildRouteContainer(deps = {}) {
  const logger = deps.logger || console;
  if (!deps.skipFirebaseInit) {
    initFirebase(logger);
  }
  if (!deps.skipAuthEnvLog) {
    logAuthEnvDiagnostics({ logger });
  }
  const models = deps.models || createAppModels(logger);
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

  const authV1Service = deps.authV1Service || new AuthV1Service({
    pepper,
    limiter: authRateLimiter,
    sms: smsProvider,
    testNumbers: parseTestNumbersEnv(process.env.AUTH_V1_TEST_NUMBERS),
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
    invoiceService,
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
    ocppRouter: deps.ocppRouter,
    smartCharging: deps.ocppModules?.smartcharging,
    cache,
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
  const ocppSendCall = deps.ocppSendCall || (
    deps.ocppModules?.configuration?.sendCall
      ? (...args) => deps.ocppModules.configuration.sendCall(...args)
      : null
  );
  const adminStationsChargersService = deps.adminStationsChargersService || new AdminStationsChargersService({
    models,
    repositories,
    authService: adminDashboardAuthService,
    cache,
    ocppModules: deps.ocppModules,
    ocppSendCall,
    liveSessionEmitter,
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
    stationsChargersService: adminStationsChargersService,
    portalAuth: legacyPortalAuthService,
    cronService: cronJobsService,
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

  registerAppHooks({
    recordMeterHeartbeat: (bookingId, energy) =>
      evBookingService.recordMeterHeartbeat(bookingId, energy),
    reconcileSessionWithConnectorStatus: (stationId, connectorId, connectorStatus) =>
      evBookingService.reconcileSessionWithConnectorStatus(stationId, connectorId, connectorStatus),
    handleStartRejectionStatic: (booking, b, reason) =>
      evBookingService.handleStartRejection(booking, b, reason),
    ensureBookingInvoice: (booking, sendEmail) =>
      invoiceService.ensureBookingInvoice(booking, sendEmail),
  });
  if (!deps.skipEventListeners) {
    evBookingService.registerEventListeners();
  }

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
