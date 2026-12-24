import crypto from 'node:crypto';
import {
  getAuditDiff,
  getLogContext,
  inferCommandSource,
  runWithLogContext,
  sanitizeAuditSummary,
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

const PORTAL_AUDIT_PREFIX = /^\/(?:data|api)\/(admin|superadmin|station-owner|technician)\//i;
const AUDIT_AUTH_PATH = /\/(?:login|logout|verify-otp|forgot-password|reset-password|refresh|verify-2fa)\b/i;

function resolveAuditTargetId(req, pathOnly) {
  const diff = getAuditDiff();
  if (diff?.targetId) return String(diff.targetId);
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const p = req.params && typeof req.params === 'object' ? req.params : {};
  const candidate = p.id || p.chargerId || p.stationId || p.userId || p.bookingId || p.settlementId ||
    b.chargerId || b.stationId || b.userId || b.bookingId || b.settlementId || b.id;
  if (candidate) return String(candidate);
  const segs = String(pathOnly || '').split('/').filter(Boolean);
  return segs[segs.length - 1] || 'unknown';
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
    const methodUpper = String(req.method || 'GET').toUpperCase();
    const source = inferCommandSource(pathOnly);
    const isPortalMutation =
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(methodUpper) &&
      PORTAL_AUDIT_PREFIX.test(pathOnly) &&
      !AUDIT_AUTH_PATH.test(pathOnly);

    if (typeof res?.on === 'function' && !shouldSkipAccessLog(methodUpper, pathOnly)) {
      res.on('finish', () => {
        const latencyMs = Number(process.hrtime.bigint() - startNs) / 1e6;
        const cleanPath = sanitizeUrlPathAndQuery(rawUrl).split('?')[0];
        const ctx = getLogContext();
        const userId = req.user?.id || req.user?.sub || ctx.userId || 'anon';
        const status = res.statusCode || 200;
        const isSlow = latencyMs > slowMs;
        const msg = `${methodUpper} ${cleanPath} status=${status} latency=${latencyMs.toFixed(1)}ms userId=${userId}${isSlow ? ' [SLOW]' : ''}`;
        if (typeof logger?.logTo === 'function') {
          logger.logTo('http', isSlow ? 'warn' : 'info', msg, { requestId, userId: userId === 'anon' ? undefined : String(userId) });
        } else if (isSlow) {
          logger?.warn?.(msg);
        }

        if (isPortalMutation && typeof logger?.logTo === 'function') {
          const auditDiff = getAuditDiff();
          const actorRole = req.user?.role || req.user?.roles?.[0] || auditDiff?.actorRole || 'portal';
          const action = auditDiff?.action || `${methodUpper} ${cleanPath}`;
          const targetId = resolveAuditTargetId(req, cleanPath);
          const beforeStr = auditDiff?.before !== undefined ? ` before=${sanitizeAuditSummary(auditDiff.before)}` : '';
          const afterStr = auditDiff?.after !== undefined
            ? ` after=${sanitizeAuditSummary(auditDiff.after)}`
            : (req.body && Object.keys(req.body).length > 0 ? ` payload=${sanitizeAuditSummary(req.body)}` : '');
          const auditMsg = `[AUDIT] actor=${userId} role=${actorRole} action="${action}" target=${targetId} status=${status}${beforeStr}${afterStr}`;
          logger.logTo('audit', status >= 400 ? 'warn' : 'info', auditMsg, {
            requestId,
            userId: userId === 'anon' ? undefined : String(userId),
          });
        }
      });
    }

    return runWithLogContext({ requestId, source }, next);
  };
}
