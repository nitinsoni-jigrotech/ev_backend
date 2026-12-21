import path from 'node:path';
import express from 'express';
import { queryOne } from '../db/index.js';
import { SimpleRateLimiter } from '../utils/rateLimiter.js';
import { buildCheckAppVersionResult, parsePlatform } from '../utils/validation.js';
import { asyncHandler, sendFirstExistingHtml } from '../http/routeUtils.js';

export function createHealthRouter(container) {
  const router = express.Router();
  const logger = container.logger || console;
  const checkAppVersionLimiter = new SimpleRateLimiter(10, 60_000);

  const sendHealth = (res, result) => {
    res.setHeader('Content-Type', 'application/health+json');
    return res.status(result.status === 'pass' ? 200 : 503).json(result);
  };

  const handleLiveness = (_req, res) => {
    if (container.healthCheckService?.checkLiveness) {
      return sendHealth(res, container.healthCheckService.checkLiveness());
    }
    return sendHealth(res, { status: 'pass', checks: {} });
  };

  const handleReadiness = asyncHandler(async (_req, res) => {
    if (container.healthCheckService?.checkReadiness) {
      const result = await container.healthCheckService.checkReadiness();
      return sendHealth(res, result);
    }

    const checks = {};
    let pass = true;

    try {
      await queryOne('SELECT 1 AS ok');
      checks.database = { status: 'pass' };
    } catch (err) {
      checks.database = { status: 'fail', error: err?.message || 'database unavailable' };
      pass = false;
    }

    try {
      if (container.cache?.ping) {
        await container.cache.ping();
      }
      checks.cache = { status: 'pass' };
    } catch (err) {
      checks.cache = { status: 'fail', error: err?.message || 'cache unavailable' };
      pass = false;
    }

    return sendHealth(res, { status: pass ? 'pass' : 'fail', checks });
  });

  router.get('/health', handleLiveness);
  router.get('/health/live', handleLiveness);
  router.get('/health/ready', handleReadiness);

  router.get(
    '/advanced_simulator',
    asyncHandler(async (_req, res) => {
      const possiblePaths = [
        path.resolve(process.cwd(), 'advanced_simulator.html'),
        path.resolve(process.cwd(), 'uploads/advanced_simulator.html'),
        path.resolve(process.cwd(), 'apps/Server/uploads/advanced_simulator.html'),
      ];
      return sendFirstExistingHtml(res, possiblePaths, () => res.status(404).type('text/plain').send('Simulator HTML not found'));
    }),
  );

  router.get(
    '/api/Common/CheckAppVersion',
    asyncHandler(async (req, res) => {
      res.setHeader('Cache-Control', 'public, max-age=300');

      const ip = req.ip || req.socket?.remoteAddress || 'unknown';
      const limited = checkAppVersionLimiter.hit(ip);
      if (!limited.allowed) {
        res.setHeader('Retry-After', String(limited.retryAfterSeconds));
        return res.status(429).json({
          error: 'Too Many Requests',
          message: 'Please slow down and try again shortly.',
        });
      }

      const q = req.query || {};
      const platform = parsePlatform(q.platform);
      if (q.platform === undefined || q.platform === null || q.platform === '') {
        return res.status(400).json({ error: 'Bad Request', message: 'platform is required' });
      }
      if (!platform) {
        return res.status(400).json({ error: 'Bad Request', message: "platform must be 'ios' or 'android'" });
      }

      const rawVersion = q.version;
      const currentVersion = typeof rawVersion === 'string' && rawVersion.trim() ? rawVersion.trim() : null;

      try {
        const AppVersionConfig = container.models?.AppVersionConfig;
        const config = AppVersionConfig ? await AppVersionConfig.findByPk('default') : null;
        if (!config) {
          return res.json({ data: { action: 'none', forceUpdate: false } });
        }
        const plain = typeof config.toJSON === 'function' ? config.toJSON() : config;
        const data = buildCheckAppVersionResult(plain, platform, currentVersion);
        return res.json({ data });
      } catch (err) {
        logger.error?.('CheckAppVersion failed', { message: err?.message });
        return res.status(500).json({ error: 'Internal Server Error' });
      }
    }),
  );

  router.get(
    '/data/sampleAis/hello',
    asyncHandler(async (_req, res) => {
      const result = await container.sampleAisModule.getHello();
      if (typeof result === 'string') {
        return res.json({
          success: true,
          message: 'Hello from Sample AIS (CitrineOS core module)',
        });
      }
      return res.json(result);
    }),
  );

  // Stubbed read-only endpoints preserved for 1:1 API test compatibility (citrineOSServer.ts:349-435)
  router.get('/data/configuration/bootNotification', (_req, res) => res.json({}));
  router.get('/data/evdriver/authorize', (_req, res) => res.json({}));
  router.get('/data/monitoring/notifyEvent', (_req, res) => res.json([]));
  router.get('/data/transactions/transactionEvent', (_req, res) => res.json({}));
  router.get('/data/certificates/getCertificateStatus', (_req, res) => res.json({}));
  router.get('/data/tenant/systemConfig', (_req, res) => res.json({}));

  return router;
}
