import crypto from 'node:crypto';
import { AUTH_V1 } from './authV1Constants.js';
import { formatSmsTemplate, getBrandConfig } from '../common/config/brandConfig.js';
import { query, queryAll, queryOne } from '../common/db/index.js';
import {
  canonicalJson,
  decryptPayload,
  encryptPayload,
  hmacHex,
  hashMpin,
  verifyMpinHash,
} from '../common/utils/crypto.js';
import { sendSms } from '../common/integrations/sms.js';
import { getRootLogger } from '../common/utils/logger.js';
import { maskPhone } from '../common/utils/safeMode.js';
import { withTimeout } from '../common/utils/rateLimiter.js';
import { Errors } from './authV1Errors.js';

export { hashMpin, verifyMpinHash };

export function compileNamedSql(sql, bind = {}) {
  const params = [];
  const indexMap = new Map();
  const compiled = sql.replace(/\$([a-zA-Z_][a-zA-Z0-9_]*)/g, (_m, name) => {
    if (!indexMap.has(name)) {
      params.push(bind[name] === undefined ? null : bind[name]);
      indexMap.set(name, `$${params.length}`);
    }
    return indexMap.get(name);
  });
  return { sql: compiled, params };
}

export function normalizeIndianMobile(input) {
  if (typeof input !== 'string') return null;
  let digits = input.replace(/[\s\-().]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (!/^\d+$/.test(digits)) return null;

  if (digits.startsWith('0091')) digits = digits.slice(4);
  else if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);

  if (!/^[6-9]\d{9}$/.test(digits)) return null;
  return { e164: `+91${digits}`, national: digits };
}

export function legacyMobileForms(mobile) {
  return [mobile.national, mobile.e164, `91${mobile.national}`];
}

const EMAIL_PATTERN = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const LEGACY_PLACEHOLDER = /^driver_\d+@citrineos\.com$/i;

export function isPlaceholderEmail(email) {
  const lower = String(email || '').toLowerCase();
  return lower.endsWith(`@${AUTH_V1.PLACEHOLDER_EMAIL_DOMAIN}`) || LEGACY_PLACEHOLDER.test(lower);
}

export function normalizeEmail(input) {
  if (typeof input !== 'string') return null;
  const email = input.trim().toLowerCase();
  if (email.length < 3 || email.length > 254 || !EMAIL_PATTERN.test(email)) return null;
  if (email.split('@')[0].length > 64) return null;
  if (isPlaceholderEmail(email)) return null;
  return email;
}

export function isRealEmail(email) {
  return typeof email === 'string' && email.trim() !== '' && !isPlaceholderEmail(email.trim());
}

export function legacyMpinHash(userId, mpin) {
  return crypto.createHash('sha256').update(`${userId}:${mpin}`).digest('hex');
}

export function legacyMpinMatches(userId, mpin, stored) {
  const a = Buffer.from(legacyMpinHash(userId, mpin));
  const b = Buffer.from(String(stored || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const COMMON_MPINS = new Set([
  '123456', '654321', '112233', '121212', '123123', '159753', '147258', '258369',
  '147852', '789456', '456123', '123321', '696969', '111222', '101010', '202020',
  '007007', '369369', '246810', '135790', '112211', '121314', '000111', '111000',
  '999000', '520520', '131313', '212121',
]);

export function isWeakMpin(mpin) {
  if (COMMON_MPINS.has(mpin)) return true;
  const d = [...mpin].map(Number);
  if (d.every((x) => x === d[0])) return true;
  const steps = d.slice(1).map((x, i) => (x - d[i] + 10) % 10);
  if (steps.every((s) => s === 1) || steps.every((s) => s === 9)) return true;
  for (const period of [2, 3]) {
    if (d.length % period === 0 && d.every((x, i) => x === d[i % period])) return true;
  }
  return false;
}

export function assertAcceptableNewMpin(mpin) {
  if (typeof mpin !== 'string' || !/^\d{6}$/.test(mpin)) throw Errors.validation();
  if (isWeakMpin(mpin)) throw Errors.mpinWeak();
}

export class MemoryAuthRateLimitStore {
  constructor() {
    this.entries = new Map();
  }

  _live(key, now) {
    const entry = this.entries.get(key);
    if (entry && entry.expiresAt <= now) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  async hit(key, windowSeconds) {
    const now = Date.now();
    let entry = this._live(key, now);
    if (!entry) {
      entry = { count: 0, expiresAt: now + windowSeconds * 1000 };
      this.entries.set(key, entry);
    }
    entry.count += 1;
    return { count: entry.count, ttl: Math.max(1, Math.ceil((entry.expiresAt - now) / 1000)) };
  }

  async setIfAbsent(key, ttlSeconds) {
    const now = Date.now();
    const entry = this._live(key, now);
    if (entry) {
      return { created: false, ttl: Math.max(1, Math.ceil((entry.expiresAt - now) / 1000)) };
    }
    this.entries.set(key, { count: 1, expiresAt: now + ttlSeconds * 1000 });
    return { created: true, ttl: ttlSeconds };
  }
}

const INCR_WITH_TTL = `
local c = redis.call('INCR', KEYS[1])
if c == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return {c, redis.call('TTL', KEYS[1])}
`;

export class RedisAuthRateLimitStore {
  constructor(client, timeoutMs = 750) {
    this.client = client;
    this.timeoutMs = timeoutMs;
  }

  async hit(key, windowSeconds) {
    const result = await withTimeout(
      this.client.eval(INCR_WITH_TTL, { keys: [key], arguments: [String(windowSeconds)] }),
      this.timeoutMs,
    );
    return { count: Number(result[0]), ttl: Math.max(1, Number(result[1])) };
  }

  async setIfAbsent(key, ttlSeconds) {
    const ok = await withTimeout(
      this.client.set(key, '1', { NX: true, EX: ttlSeconds }),
      this.timeoutMs,
    );
    if (ok === 'OK') return { created: true, ttl: ttlSeconds };
    const ttl = await withTimeout(this.client.ttl(key), this.timeoutMs);
    return { created: false, ttl: Math.max(1, ttl) };
  }
}

export class AuthV1RateLimiter {
  constructor(store, options = { failClosed: false }) {
    this.store = store;
    this.options = options;
    this.fallback = new MemoryAuthRateLimitStore();
  }

  async _guarded(op) {
    try {
      return await op(this.store);
    } catch (error) {
      this.options.onStoreError?.(error);
      if (this.options.failClosed) throw Errors.unavailable();
      return op(this.fallback);
    }
  }

  async enforce(rules) {
    let retryAfter = 0;
    let hitRuleKey = '';
    for (const rule of rules) {
      const { count, ttl } = await this._guarded((s) => s.hit(rule.key, rule.windowSeconds));
      if (count > rule.max) {
        retryAfter = Math.max(retryAfter, ttl);
        hitRuleKey = hitRuleKey || rule.key;
      }
    }
    if (retryAfter > 0) {
      getRootLogger().logTo('auth', 'warn', `[SECURITY] [RATE_LIMIT] Auth rate limit exceeded key=${String(hitRuleKey).replace(/\d{6,}/g, '***')} retryAfter=${retryAfter}s`);
      throw Errors.rateLimited(retryAfter);
    }
  }

  async cooldown(key, seconds) {
    const { created, ttl } = await this._guarded((s) => s.setIfAbsent(key, seconds));
    if (!created) {
      getRootLogger().logTo('auth', 'warn', `[SECURITY] [RATE_LIMIT] Auth cooldown active key=${String(key).replace(/\d{6,}/g, '***')} retryAfter=${ttl}s`);
      throw Errors.rateLimited(ttl);
    }
  }
}

export class GatewaySmsProvider {
  constructor(timeoutMs = 8000) {
    this.timeoutMs = timeoutMs;
  }

  async sendOtp(input) {
    const brand = getBrandConfig();
    const message = formatSmsTemplate(brand.smsOtpTemplateLogin, { otp: input.code, minutes: 5 });
    try {
      const response = await withTimeout(
        sendSms(input.destination, message, brand.smsDltOtpTemplateId || AUTH_V1.SMS_TEMPLATE_ID),
        this.timeoutMs,
      );
      const accepted = !response.ErrorCode || response.ErrorCode === '000';
      if (!accepted) {
        getRootLogger().logTo(
          'integrations',
          'error',
          `[GatewaySmsProvider] SMS OTP failed for ${maskPhone(input.destination)}: ${response.ErrorMessage || response.ErrorCode}`,
        );
      }
      return {
        accepted,
        providerMessageId: response?.providerMessageId ?? null,
      };
    } catch (err) {
      getRootLogger().logTo(
        'integrations',
        'error',
        `[GatewaySmsProvider] SMS OTP error for ${maskPhone(input.destination)}: ${err?.message || err}`,
      );
      return { accepted: false, ambiguous: true };
    }
  }
}

export class IdempotencyService {
  constructor(pepper) {
    this.pepper = pepper;
  }

  requestHash(method, routePath, body) {
    return hmacHex(this.pepper, `${method}\n${routePath}\n${canonicalJson(body ?? {})}`);
  }

  async begin(scope, key, requestHash) {
    const keyHash = hmacHex(this.pepper, key);
    const id = crypto.randomUUID();

    const insertSql = compileNamedSql(
      `INSERT INTO "AuthIdempotencyRecords" ("id","scope","keyHash","requestHash","status","expiresAt")
       VALUES ($id, $scope, $keyHash, $requestHash, 'PROCESSING',
               NOW() + make_interval(secs => CAST($ttl AS DOUBLE PRECISION)))
       ON CONFLICT ("scope","keyHash") DO NOTHING
       RETURNING "id"`,
      { id, scope, keyHash, requestHash, ttl: AUTH_V1.IDEMPOTENCY_TTL_SECONDS },
    );
    const inserted = await queryAll(insertSql.sql, insertSql.params);
    if (inserted.length > 0) return { state: 'proceed', recordId: id };

    const existingSql = compileNamedSql(
      `SELECT "id","requestHash","status","responseStatus","responseBody"
         FROM "AuthIdempotencyRecords"
        WHERE "scope" = $scope AND "keyHash" = $keyHash AND "expiresAt" > NOW()`,
      { scope, keyHash },
    );
    const row = await queryOne(existingSql.sql, existingSql.params);
    if (!row) {
      const clearSql = compileNamedSql(
        `DELETE FROM "AuthIdempotencyRecords" WHERE "scope" = $scope AND "keyHash" = $keyHash AND "expiresAt" <= NOW()`,
        { scope, keyHash },
      );
      await query(clearSql.sql, clearSql.params);
      return this.begin(scope, key, requestHash);
    }
    if (row.requestHash !== requestHash) throw Errors.idempotencyKeyReused();
    if (row.status === 'PROCESSING') throw Errors.requestInProgress();
    return {
      state: 'replay',
      status: row.responseStatus ?? 200,
      body: JSON.parse(decryptPayload(this.pepper, row.responseBody)),
    };
  }

  async complete(recordId, status, body) {
    const updSql = compileNamedSql(
      `UPDATE "AuthIdempotencyRecords"
          SET "status" = 'COMPLETED', "responseStatus" = $status, "responseBody" = $body
        WHERE "id" = $id`,
      { id: recordId, status, body: encryptPayload(this.pepper, JSON.stringify(body)) },
    );
    await query(updSql.sql, updSql.params);
  }

  async abandon(recordId) {
    const delSql = compileNamedSql(
      `DELETE FROM "AuthIdempotencyRecords" WHERE "id" = $id`,
      { id: recordId },
    );
    await query(delSql.sql, delSql.params);
  }
}
