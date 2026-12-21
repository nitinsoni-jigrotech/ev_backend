import { GlobalResponse } from '../utils/validation.js';

/**
 * Replicates Fastify preSerialization hook from EvAppDataApi.ts:2441-2459:
 * Automatically wraps object payloads on /data/ev/* routes in GlobalResponse unless already shaped.
 */
export function evResponseWrapperMiddleware(req, res, next) {
  const origJson = res.json.bind(res);
  res.json = (payload) => {
    const url = req.originalUrl || req.url || '';
    if (
      url.startsWith('/data/ev/') &&
      payload &&
      typeof payload === 'object' &&
      !Buffer.isBuffer(payload)
    ) {
      if (
        Object.prototype.hasOwnProperty.call(payload, 'success') &&
        Object.prototype.hasOwnProperty.call(payload, 'statusCode')
      ) {
        return origJson(payload);
      }
      if (res.statusCode >= 400) {
        const msg = payload.message || payload.error || 'Error';
        return origJson(GlobalResponse.error(msg, res.statusCode, payload));
      }
      return origJson(GlobalResponse.success('Success', payload));
    }
    return origJson(payload);
  };
  return next();
}
