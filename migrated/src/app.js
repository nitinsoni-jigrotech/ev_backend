import path from 'node:path';
import express from 'express';
import cors from 'cors';
import { getSecurityFlags, RbacRulesLoader } from './common/config/index.js';
import { Op, query, runAutoHeal } from './common/db/index.js';
import {
  botShieldMiddleware,
  createAuthMiddleware,
  createErrorHandler,
  createTrafficRecordMiddleware,
  ensureUploadDirs,
  evResponseWrapperMiddleware,
  notFoundHandler,
  requestRewriteMiddleware,
  uploadsFallbackMiddleware,
} from './common/middleware/index.js';
import { buildRouteContainer, registerRoutes } from './routes/index.js';

export async function reconcileOrphanedSessionsOnStartup({ models, logger = console, container = null } = {}) {
  if (process.env.READ_ONLY_DB === 'true') {
    logger.warn?.('[STARTUP SELF-HEALING] READ_ONLY_DB=true: skipping orphaned session reconciliation.');
    return { skipped: true, reconciled: 0 };
  }

  try {
    await query(`
      ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "linkedTxDbId" INTEGER;
      ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "finalMeterReceived" BOOLEAN DEFAULT false;
      ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "reversed" BOOLEAN DEFAULT false;
    `).catch(() => {});

    const Booking = models?.Booking;
    if (!Booking?.findAll) return { skipped: false, reconciled: 0 };

    const stuckBookings = await Booking.findAll({
      where: { status: { [Op.in]: ['starting', 'active', 'stopping'] } },
    });

    const now = Date.now();
    let reconciled = 0;

    for (const b of stuckBookings) {
      const startTimeMs = b.startTime ? new Date(b.startTime).getTime() : new Date(b.createdAt).getTime();
      const ageSeconds = Math.round((now - startTimeMs) / 1000);

      if (b.status === 'starting' && ageSeconds > 120) {
        if (container?.evBookingService?.safeCancelAndRefundBooking) {
          await container.evBookingService
            .safeCancelAndRefundBooking(b.id, 'Startup self-healing reconciliation (starting > 120s)')
            .catch((err) => logger.warn?.('[STARTUP SELF-HEALING] safeCancelAndRefundBooking warning:', err?.message));
          reconciled += 1;
        } else if (container?.evBookingService?.cancelBooking) {
          await container.evBookingService
            .cancelBooking(b.id, b.userId, null)
            .catch((err) => logger.warn?.('[STARTUP SELF-HEALING] cancelBooking warning:', err?.message));
          reconciled += 1;
        }
      } else if (b.status === 'stopping' || (b.status === 'active' && ageSeconds > 300)) {
        if (container?.evBookingService?.safeFinalizeBookingWithRefund) {
          await container.evBookingService
            .safeFinalizeBookingWithRefund(b.id, Number(b.energy || 0))
            .catch((err) => logger.warn?.('[STARTUP SELF-HEALING] safeFinalizeBookingWithRefund warning:', err?.message));
          reconciled += 1;
        } else if (container?.evBookingService?.stopCharging) {
          await container.evBookingService
            .stopCharging(b.id, b.userId, { reason: 'Startup self-healing reconciliation' }, null)
            .catch((err) => logger.warn?.('[STARTUP SELF-HEALING] stopCharging warning:', err?.message));
          reconciled += 1;
        }
      }
    }

    logger.info?.(`[STARTUP SELF-HEALING] Completed check (scanned=${stuckBookings.length}, reconciled=${reconciled}).`);
    return { skipped: false, scanned: stuckBookings.length, reconciled };
  } catch (err) {
    logger.error?.('[STARTUP SELF-HEALING ERROR]', err?.message || err);
    return { skipped: false, error: err?.message || String(err), reconciled: 0 };
  }
}

export async function ensureStartupSchemaAndCrons({
  container,
  logger = console,
  startCrons = true,
} = {}) {
  await runAutoHeal(logger).catch((err) => logger.warn?.('runAutoHeal warning:', err?.message || err));
  if (process.env.READ_ONLY_DB !== 'true') {
    await query(`
      CREATE TABLE IF NOT EXISTS "Payments" (
        "id" VARCHAR(255) PRIMARY KEY,
        "bookingId" VARCHAR(255) NOT NULL REFERENCES "Bookings" ("id"),
        "userId" VARCHAR(255) NOT NULL REFERENCES "Users" ("id"),
        "amount" NUMERIC(14, 2) NOT NULL CHECK ("amount" > 0),
        "status" VARCHAR(16) NOT NULL CHECK ("status" IN ('pending', 'success', 'failed')),
        "gatewayRef" TEXT,
        "failureReason" TEXT,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS "payments_one_pending_per_booking"
        ON "Payments" ("bookingId") WHERE "status" = 'pending';
    `).catch((error) => logger.error?.(`[BOOKING PAYMENTS] Schema setup failed: ${error.message}`));
  }
  if (container?.cronJobsService?.ensureAdminColumns) {
    await container.cronJobsService.ensureAdminColumns().catch((err) =>
      logger.warn?.('ensureAdminColumns warning:', err?.message || err),
    );
  }

  const intervals = [];
  let startupDelayTimer = null;

  if (startCrons) {
    startupDelayTimer = setTimeout(() => {
      const campaignTimer = setInterval(() => {
        container?.cronJobsService?.runOfferScheduleCron?.().catch((err) =>
          logger.error?.('[OFFER CRON] error:', err?.message || err),
        );
        container?.cronJobsService?.runNotificationScheduleCron?.().catch((err) =>
          logger.error?.('[NOTIFICATION CRON] error:', err?.message || err),
        );
      }, 15_000);
      if (typeof campaignTimer.unref === 'function') campaignTimer.unref();
      intervals.push(campaignTimer);
    }, 30_000);
    if (typeof startupDelayTimer.unref === 'function') startupDelayTimer.unref();

    const bookingTimer = setInterval(() => {
      container?.cronJobsService?.runFailSafeCron?.().catch((err) =>
        logger.error?.('[FAIL-SAFE CRON] error:', err?.message || err),
      );
      container?.cronJobsService?.runBookingAutomationCron?.().catch((err) =>
        logger.error?.('[BOOKING CRON] error:', err?.message || err),
      );
      container?.cronJobsService?.runAutoSettlementCron?.().catch((err) =>
        logger.error?.('[SETTLEMENT CRON] error:', err?.message || err),
      );
    }, 60_000);
    if (typeof bookingTimer.unref === 'function') bookingTimer.unref();
    intervals.push(bookingTimer);

    const expiredLoopTimer = setInterval(() => {
      const fn =
        container?.cronJobsService?.runLiveSessionSimulationTick ||
        container?.cronJobsService?.checkAndCancelExpiredBookings;
      fn?.call(container.cronJobsService)?.catch((err) =>
        logger.error?.('[EXPIRED BOOKING LOOP] error:', err?.message || err),
      );
    }, 5_000);
    if (typeof expiredLoopTimer.unref === 'function') expiredLoopTimer.unref();
    intervals.push(expiredLoopTimer);

    const paymentReconcileTimer = setInterval(() => {
      container?.payuFinanceService?.reconcilePendingTopUps?.().catch((err) =>
        logger.error?.('[PAYMENT CRON] error:', err?.message || err),
      );
      container?.payuFinanceService?.reconcilePendingBookingPayments?.().catch((err) =>
        logger.error?.('[BOOKING PAYMENT CRON] error:', err?.message || err),
      );
      container?.cronJobsService?.reconcileStaleBookings?.().catch((err) =>
        logger.error?.('[RECONCILE CRON] error:', err?.message || err),
      );
      container?.authV1Service?.purgeExpired?.().catch((err) =>
        logger.error?.('[AUTH PURGE CRON] error:', err?.message || err),
      );
    }, 5 * 60_000);
    if (typeof paymentReconcileTimer.unref === 'function') paymentReconcileTimer.unref();
    intervals.push(paymentReconcileTimer);
  }

  return {
    stopTimers: () => {
      if (startupDelayTimer) clearTimeout(startupDelayTimer);
      for (const timer of intervals) clearInterval(timer);
      container?.cronJobsService?.stopTimers?.();
    },
  };
}

export function createExpressApp(options = {}) {
  const logger = options.logger || console;
  const app = express();
  const uploadDir = options.uploadDir || path.resolve(process.cwd(), 'uploads');
  const securityFlags = options.securityFlags || getSecurityFlags();
  const rbacLoader = options.rbacLoader || new RbacRulesLoader();

  app.set('trust proxy', true);
  app.use(
    cors({
      origin: '*',
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    }),
  );

  app.use(botShieldMiddleware);
  app.use(requestRewriteMiddleware(logger));

  ensureUploadDirs(uploadDir);
  app.use('/uploads', express.static(uploadDir));
  app.use(uploadsFallbackMiddleware);

  app.use(express.json({ limit: '20mb' }));
  app.use(express.urlencoded({ extended: true, limit: '20mb' }));
  app.use(createTrafficRecordMiddleware());

  app.use(evResponseWrapperMiddleware);

  const container = options.container || buildRouteContainer(options.containerDeps || { logger });

  if (!options.disableAuth) {
    app.use(
      createAuthMiddleware({
        systemConfig: container.systemConfig || options.systemConfig,
        securityFlags,
        rbacLoader,
        logger,
      }),
    );
  }

  const { routers } = registerRoutes(app, {
    container,
    ...(Object.prototype.hasOwnProperty.call(options, 'swaggerConfig')
      ? { swaggerConfig: options.swaggerConfig }
      : {}),
  });

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return { app, container, routers };
}
