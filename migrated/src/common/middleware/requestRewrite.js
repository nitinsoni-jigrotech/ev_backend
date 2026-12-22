import crypto from 'node:crypto';
import {
  getLogContext,
  runWithLogContext,
  sanitizeUrlPathAndQuery,
} from '../utils/logger.js';

function shouldSkipAccessLog(method, pathOnly) {
  if (String(method || '').toUpperCase() === 'OPTIONS') return true;
  if (pathOnly === '/health' || pathOnly.startsWith('/health/')) return true;
  if (pathOnly === '/docs' || pathOnly.startsWith('/docs/')) return true;
  if (pathOnly === '/uploads' || pathOnly.startsWith('/uploads/')) return true;
  if (pathOnly === '/favicon.ico') return true;
  return false;
}

export function requestRewriteMiddleware(logger = console) {
  return (req, res, next) => {
    const rawUrl = req.originalUrl || req.url || '/';
    const [pathOnly, queryPart] = rawUrl.split('?');
    const requestId = String(req.headers?.['x-request-id'] || crypto.randomUUID());
    req.requestId = requestId;

    if (
      pathOnly === '/user/bookings' ||
      pathOnly === '/api/v1/user/bookings' ||
      pathOnly === '/v1/user/bookings'
    ) {
      const qs = queryPart ? `?${queryPart}` : '';
      // Mirror Fastify's onRequest hook which sets request.raw.url without rewriting router path
      req.originalUrl = `/data/ev/bookings${qs}`;
    }

    const startNs = process.hrtime.bigint();
    const slowMs = Number(process.env.LOG_SLOW_MS || 1000);

    if (typeof res?.on === 'function' && !shouldSkipAccessLog(req.method, pathOnly)) {
      res.on('finish', () => {
        const latencyMs = Number(process.hrtime.bigint() - startNs) / 1e6;
        const cleanPath = sanitizeUrlPathAndQuery(rawUrl).split('?')[0];
        const ctx = getLogContext();
        const userId = req.user?.id || req.user?.sub || ctx.userId || 'anon';
        const status = res.statusCode || 200;
        const isSlow = latencyMs > slowMs;
        const msg = `${req.method} ${cleanPath} status=${status} latency=${latencyMs.toFixed(1)}ms userId=${userId}${isSlow ? ' [SLOW]' : ''}`;
        if (typeof logger?.logTo === 'function') {
          logger.logTo('http', isSlow ? 'warn' : 'info', msg, { requestId, userId: userId === 'anon' ? undefined : String(userId) });
        } else if (isSlow) {
          logger?.warn?.(msg);
        }
      });
    }

    return runWithLogContext({ requestId }, next);
  };
}
