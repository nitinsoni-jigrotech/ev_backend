import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migratedRoot = path.resolve(__dirname, '../..');

const REDACT_HEADER_KEYS = new Set([
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-auth-token',
  'proxy-authorization',
]);

const REDACT_SECRET_KEYS = new Set([
  'password',
  'currentpassword',
  'oldpassword',
  'newpassword',
  'passwordhash',
  'secret',
  'apikey',
  'apisecret',
  'clientsecret',
  'merchantsalt',
  'salt',
  'privatekey',
  'hash',
]);

const TOKEN_CORRELATION_KEYS = new Set([
  'token',
  'accesstoken',
  'refreshtoken',
  'setuptoken',
  'temptoken',
  'biometrictoken',
]);

export function isTrafficRecordEnabled(env = process.env) {
  return String(env?.TRAFFIC_RECORD || '').toLowerCase() === 'true';
}

function tokenPlaceholder(rawToken) {
  const s = String(rawToken || '').trim();
  if (!s) return '[REDACTED]';
  const digest = crypto.createHash('sha256').update(s).digest('hex').slice(0, 12);
  return `__TOKEN_${digest}__`;
}

export function redactHeaders(rawHeaders = {}) {
  const out = {};
  for (const [k, v] of Object.entries(rawHeaders || {})) {
    const lower = k.toLowerCase();
    if (lower === 'authorization') {
      const str = Array.isArray(v) ? v[0] : String(v || '');
      const m = /^Bearer\s+(.+)$/i.exec(str);
      out[k] = m ? `Bearer ${tokenPlaceholder(m[1])}` : '[REDACTED]';
    } else if (REDACT_HEADER_KEYS.has(lower)) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function redactPayload(val, key = '') {
  if (val === null || val === undefined) return val;
  const lowerKey = String(key || '').toLowerCase();
  if (REDACT_SECRET_KEYS.has(lowerKey)) {
    return '[REDACTED]';
  }
  if (TOKEN_CORRELATION_KEYS.has(lowerKey) && typeof val === 'string') {
    return tokenPlaceholder(val);
  }
  if (typeof val === 'string') {
    // Redact raw inline JWT strings anywhere in unstructured strings
    return val.replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, (m) =>
      tokenPlaceholder(m),
    );
  }
  if (Array.isArray(val)) {
    return val.map((item) => redactPayload(item, key));
  }
  if (typeof val === 'object' && !(val instanceof Date) && !Buffer.isBuffer(val)) {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = redactPayload(v, k);
    }
    return out;
  }
  return val;
}

export function parseBodySafely(raw) {
  if (raw === undefined || raw === null) return null;
  if (Buffer.isBuffer(raw)) {
    const str = raw.toString('utf8');
    if (!str) return null;
    try {
      return JSON.parse(str);
    } catch {
      return str.slice(0, 16384);
    }
  }
  if (typeof raw === 'string') {
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return raw.slice(0, 16384);
    }
  }
  return raw;
}

export function createTrafficRecorder({ prefix = 'new', filePath = null, env = process.env } = {}) {
  const dateStr = new Date().toISOString().slice(0, 10);
  const resolvedPath = path.resolve(
    filePath || env.TRAFFIC_RECORD_FILE || path.join(migratedRoot, 'recordings', `${prefix}-${dateStr}.ndjson`),
  );

  return {
    filePath: resolvedPath,
    record(entry) {
      fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
      const sanitized = {
        ts: entry.ts || new Date().toISOString(),
        server: entry.server || prefix,
        method: String(entry.method || 'GET').toUpperCase(),
        url: String(entry.url || '/'),
        headers: redactHeaders(entry.headers || {}),
        body: redactPayload(parseBodySafely(entry.body)),
        status: Number(entry.status || 0),
        responseHeaders: redactHeaders(entry.responseHeaders || {}),
        responseBody: redactPayload(parseBodySafely(entry.responseBody)),
        latencyMs: Number((entry.latencyMs ?? 0).toFixed(2)),
      };
      fs.appendFileSync(resolvedPath, `${JSON.stringify(sanitized)}\n`, 'utf8');
      return sanitized;
    },
  };
}
