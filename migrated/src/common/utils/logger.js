import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { AsyncLocalStorage } from 'node:async_hooks';
import { getBrandConfig } from '../config/brandConfig.js';

const gzipAsync = promisify(zlib.gzip);

export const logContextStorage = new AsyncLocalStorage();

export function runWithLogContext(context, fn) {
  const parent = logContextStorage.getStore() || {};
  return logContextStorage.run({ ...parent, ...(context || {}) }, fn);
}

export function getLogContext() {
  return logContextStorage.getStore() || {};
}

export function updateLogContext(patch) {
  const store = logContextStorage.getStore();
  if (!store || !patch || typeof patch !== 'object') return;
  Object.assign(store, patch);
}

export function inferCommandSource(pathOrRole) {
  const val = String(pathOrRole || '').toLowerCase();
  if (!val) return 'system';
  if (val.includes('superadmin') || val.includes('/data/admin') || val.includes('/api/admin') || val === 'admin' || val === 'super_admin') {
    return 'admin';
  }
  if (val.includes('station-owner') || val.includes('station_owner') || val === 'owner') {
    return 'owner';
  }
  if (val.includes('technician') || val === 'tech') {
    return 'technician';
  }
  if (val.includes('/data/ev') || val.includes('/v1/') || val === 'app' || val === 'ev_user' || val === 'user') {
    return 'app';
  }
  return 'system';
}

export function setAuditDiff(diff = {}) {
  const store = logContextStorage.getStore();
  if (!store || !diff || typeof diff !== 'object') return;
  const prev = store.audit && typeof store.audit === 'object' ? store.audit : {};
  store.audit = {
    ...prev,
    ...diff,
  };
}

export function getAuditDiff() {
  return logContextStorage.getStore()?.audit || null;
}

export function normalizeMessageForDedupe(message) {
  return String(message || '')
    .replace(/\b\d{4}-\d{2}-\d{2}T[\d:.]+Z\b/g, '<ts>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/\b(msgId|req|corr|txnid|ref|traceId)=([^\s,\]]+)/gi, '$1=<id>')
    .replace(/#\d+/g, '#<n>')
    .replace(/\b(status|code|protocol|securityProfile|tenant)=([^\s)]+)/gi, '$1__KEEP__$2')
    .replace(/(?<![A-Za-z_])\d+(?:\.\d+)?/g, '<n>')
    .replace(/\b(status|code|protocol|securityProfile|tenant)__KEEP__/gi, '$1=');
}

const EXACT_ONLY_DEDUPE_CATEGORIES = new Set(['http', 'wallet', 'audit', 'payment', 'auth', 'error']);
const EXACT_ONLY_CHARGER_STREAMS = new Set(['connection', 'commands', 'status']);

export const LOG_TIMESTAMP_FIELD = 'time';

export function formatLogTimestamp(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

export const LEVELS = {
  silly: 0,
  trace: 1,
  debug: 2,
  info: 3,
  warn: 4,
  error: 5,
  fatal: 6,
};

const LEVEL_NAMES = ['DEBUG', 'DEBUG', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'ERROR'];

export const LOG_CATEGORIES = [
  'system',
  'error',
  'http',
  'auth',
  'charging',
  'payment',
  'wallet',
  'cron',
  'integrations',
  'audit',
  'chargers',
];

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'access_token',
  'accesstoken',
  'refresh_token',
  'refreshtoken',
  'id_token',
  'idtoken',
  'temptoken',
  'code',
  'secret',
  'apikey',
  'api_key',
  'salt',
  'merchantsalt',
  'secretkey',
  'hash',
  'password',
  'mpin',
  'otp',
  'sig',
  'signature',
  'authorization',
  'auth',
  'key',
]);

const SENSITIVE_OBJECT_KEYS = new Set([
  'password',
  'passwordhash',
  'confirmpassword',
  'newpassword',
  'oldpassword',
  'mpin',
  'mpinhash',
  'otp',
  'otpcode',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'temptoken',
  'secret',
  'apikey',
  'api_key',
  'salt',
  'merchantsalt',
  'merchant_salt',
  'secretkey',
  'secret_key',
  'hash',
  'signature',
  'cardnumber',
  'cardno',
  'cvv',
  'cvc',
  'accountnumber',
  'bankaccount',
  'bankaccountnumber',
  'ifsc',
  'authorization',
  'cookie',
  'set-cookie',
  'credentials',
  'privatekey',
]);

export function parseLevel(raw, fallback = LEVELS.info) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw === 'number' && !Number.isNaN(raw)) {
    // Legacy numeric levels (< 3 meant debug in tslog); preserve info default unless explicit string 'debug'
    if (raw <= 2) return LEVELS.info;
    return Math.min(LEVELS.error, Math.max(LEVELS.debug, raw));
  }
  const s = String(raw).trim().toLowerCase();
  if (s in LEVELS) {
    return Math.max(LEVELS.debug, Math.min(LEVELS.error, LEVELS[s]));
  }
  const n = Number(s);
  if (!Number.isNaN(n)) {
    if (n <= 2) return LEVELS.info;
    return Math.min(LEVELS.error, Math.max(LEVELS.debug, n));
  }
  return fallback;
}

export function maskEmailValue(raw) {
  const s = String(raw || '').trim();
  const at = s.indexOf('@');
  if (at <= 0) return '***';
  return `${s[0]}***@${s.slice(at + 1)}`;
}

export function maskPhoneValue(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '***';
  if (digits.length <= 4) return '****';
  return `${digits.slice(0, 2)}${'*'.repeat(Math.max(2, digits.length - 4))}${digits.slice(-2)}`;
}

export function sanitizeUrlPathAndQuery(rawUrl, { stripQuerySecrets = true } = {}) {
  const input = String(rawUrl || '/');
  const qIdx = input.indexOf('?');
  if (qIdx === -1) return input;
  const basePath = input.slice(0, qIdx);
  if (!stripQuerySecrets) return basePath;
  const queryStr = input.slice(qIdx + 1);
  if (!queryStr) return basePath;
  const parts = queryStr.split('&').map((pair) => {
    const eqIdx = pair.indexOf('=');
    if (eqIdx === -1) return pair;
    const k = pair.slice(0, eqIdx);
    let dk = k;
    try {
      dk = decodeURIComponent(k);
    } catch {
      // keep raw key
    }
    if (SENSITIVE_QUERY_KEYS.has(dk.toLowerCase())) {
      return `${k}=[REDACTED]`;
    }
    return `${k}=${redactString(pair.slice(eqIdx + 1))}`;
  });
  return `${basePath}?${parts.join('&')}`;
}

export function sanitizeChargerName(rawName) {
  const raw = String(rawName || '').trim();
  if (!raw || raw === '.' || raw === '..') return '_unknown';
  if (raw === '_unassigned' || raw === '_overflow' || raw === '_unknown') return raw;
  // Neutralize path traversal and reserved separators before mapping safe charset
  const normalized = raw
    .replace(/\.\.+/g, '_')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '');
  return (normalized || '_unknown').slice(0, 64);
}

export function redactString(input) {
  if (input === null || input === undefined) return '';
  let s = String(input);

  // URL credentials user:pass@host
  s = s.replace(/(amqps?|postgres(?:ql)?|redis|https?):\/\/([^:/\s]+):([^@\s]+)@/gi, '$1://$2:[REDACTED]@');

  // Query parameters containing secrets
  s = s.replace(
    /([?&])(token|access_token|accessToken|refresh_token|refreshToken|id_token|idToken|tempToken|code|secret|apiKey|apikey|salt|merchantSalt|secretKey|hash|password|mpin|otp|sig|signature|authorization)=([^&\s]+)/gi,
    '$1$2=[REDACTED]',
  );

  // Bearer / Basic tokens
  s = s.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9\-_.=+/]{6,}/gi, '$1 [REDACTED]');

  // Raw JWT tokens (3 base64url segments starting with eyJ)
  s = s.replace(/\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]*/g, 'eyJ...[REDACTED]');

  // Authorization / Cookie headers in serialized logs
  s = s.replace(/((?:authorization|x-api-key|cookie|set-cookie)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1[REDACTED]');

  // Key=Value secrets in text (password=..., otp=..., salt=..., hash=..., cardNumber=..., accountNumber=...)
  s = s.replace(
    /(\b(?:password|passwordHash|mpin|mpinHash|otp|otpCode|salt|merchantSalt|secretKey|apiKey|apikey|secret|hash|cardNumber|cvv|accountNumber|bankAccount|ifsc)\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}\]]+)/gi,
    '$1[REDACTED]',
  );

  // PayU 128-char hex SHA-512 digests
  s = s.replace(/\b[0-9a-fA-F]{128}\b/g, '[REDACTED_HASH]');

  // Unmasked phone=... / mobile=...
  s = s.replace(/(\b(?:phone|mobile)\s*[=:]\s*)(\+?\d[\d\s-]{6,15}\d)/gi, (_, p, num) => `${p}${maskPhoneValue(num)}`);

  // Unmasked email addresses (skip already masked a***@domain)
  s = s.replace(/\b([A-Za-z0-9._%+-])([A-Za-z0-9._%+-]*)@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, (full, first, rest, domain) => {
    if (rest.includes('***')) return full;
    return `${first}***@${domain}`;
  });

  // Unmasked standalone 13-19 digit card numbers when preceded by card context or clean groups
  s = s.replace(/(\b(?:card|pan|acct|account)\b[^\d]{0,12})(\d{4})[\s-]?\d{4,11}[\s-]?(\d{4})\b/gi, '$1****$3');

  return s;
}

export function redactValue(val, depth = 0, seen = new WeakSet()) {
  if (val === null || val === undefined) return val;
  if (typeof val === 'string') return redactString(val);
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (val instanceof Date) return val.toISOString();
  if (val instanceof Error) {
    return {
      message: redactString(val.message || 'Error'),
      code: val.code,
      statusCode: val.statusCode,
    };
  }
  if (typeof val !== 'object') return redactString(val);
  if (seen.has(val) || depth > 5) return '[Circular/Truncated]';
  seen.add(val);

  if (Array.isArray(val)) {
    const sliced = val.slice(0, 20).map((item) => redactValue(item, depth + 1, seen));
    if (val.length > 20) sliced.push(`...(+${val.length - 20} more)`);
    return sliced;
  }

  const out = {};
  for (const [k, v] of Object.entries(val)) {
    const lower = k.toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (SENSITIVE_OBJECT_KEYS.has(lower)) {
      out[k] = '[REDACTED]';
    } else if (lower === 'email' || lower === 'useremail' || lower === 'recipientemail') {
      out[k] = typeof v === 'string' ? maskEmailValue(v) : '[REDACTED]';
    } else if (lower === 'phone' || lower === 'mobile' || lower === 'phonenumber') {
      out[k] = typeof v === 'string' || typeof v === 'number' ? maskPhoneValue(v) : '[REDACTED]';
    } else {
      out[k] = redactValue(v, depth + 1, seen);
    }
  }
  return out;
}

function compactFormatArg(val) {
  if (val instanceof Error) {
    return redactString(val.message || val.name || 'Error');
  }
  if (typeof val === 'string') return redactString(val);
  if (typeof val === 'object' && val !== null) {
    try {
      const s = JSON.stringify(redactValue(val));
      return s.length > 400 ? `${s.slice(0, 400)}...(truncated)` : s;
    } catch {
      return '[UnserializableObject]';
    }
  }
  return redactString(val);
}

function extractCompactStack(args) {
  for (const val of args) {
    if (val instanceof Error && val.stack) {
      return val.stack
        .split(/\r?\n/)
        .slice(0, 12)
        .map((l) => redactString(l.trimEnd()))
        .join('\n');
    }
  }
  return null;
}

function formatDateYmd(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function inferCategoryFromLegacy(loggerName, message) {
  const combined = `${loggerName} ${message}`.toLowerCase();
  if (
    combined.includes('raw inbound') ||
    combined.includes('raw outbound') ||
    combined.includes('charger response received') ||
    combined.includes('charger response error') ||
    combined.includes('client websocket connected') ||
    combined.includes('ocpp command outbound')
  ) {
    return 'charger_frame';
  }
  if (loggerName === 'WebhookDispatcher' || combined.includes('messagerouterimpl')) {
    return 'chargers';
  }
  if (combined.includes('[cron]') || combined.includes('cron]')) return 'cron';
  if (combined.includes('[auth failure]') || combined.includes('[auth env]') || loggerName.includes('Auth') || combined.includes('otpservice')) {
    return 'auth';
  }
  if (
    combined.includes('[safe_mode]') ||
    combined.includes('[sendsms]') ||
    combined.includes('[email]') ||
    combined.includes('gatewaysmsprovider')
  ) {
    return 'integrations';
  }
  if (
    combined.includes('payu') ||
    combined.includes('jigropay') ||
    combined.includes('topup') ||
    combined.includes('wallettopup') ||
    combined.includes('payout') ||
    combined.includes('[payments]')
  ) {
    return 'payment';
  }
  if (
    combined.includes('transaction') ||
    combined.includes('metervalue') ||
    combined.includes('charging') ||
    combined.includes('statusnotification') ||
    combined.includes('bootnotification') ||
    combined.includes('authorize') ||
    combined.includes('session_start') ||
    combined.includes('session_update') ||
    combined.includes('session_end') ||
    combined.includes('live-sessions') ||
    combined.includes('costcalculator') ||
    combined.includes('costnotifier') ||
    combined.includes('smartcharging') ||
    combined.includes('evdriver') ||
    combined.includes('ocpp')
  ) {
    return 'charging';
  }
  return 'system';
}

function extractChargerIdFromText(text) {
  const m =
    String(text || '').match(/Station:\s*([A-Za-z0-9._-]+)/i) ||
    String(text || '').match(/\bchargerId=([A-Za-z0-9._-]+)/i) ||
    String(text || '').match(/\bcharging station\s+\d+:([A-Za-z0-9._-]+)/i) ||
    String(text || '').match(/\bfor\s+\d+:([A-Za-z0-9._-]+)/i);
  return m ? m[1] : null;
}

class AsyncFileSink {
  constructor(options = {}) {
    this.logDir = options.logDir;
    this.maxSizeBytes = Math.max(1024, Number(options.maxSizeMb ?? process.env.LOG_MAX_SIZE_MB ?? 25) * 1024 * 1024);
    this.retentionDays = Math.max(1, Number(options.retentionDays ?? process.env.LOG_RETENTION_DAYS ?? 14));
    this.compress = options.compress !== undefined
      ? Boolean(options.compress)
      : String(process.env.LOG_COMPRESS ?? 'true').toLowerCase() !== 'false';
    this.maxBuffer = Math.max(100, Number(options.maxBuffer ?? process.env.LOG_BUFFER_MAX ?? 5000));
    this.maxChargerDirs = Math.max(1, Number(options.maxChargerDirs ?? process.env.LOG_MAX_CHARGER_DIRS ?? 1000));
    const maxTotalGbRaw = options.maxTotalGb !== undefined
      ? Number(options.maxTotalGb)
      : Number(process.env.LOG_MAX_TOTAL_GB ?? 5);
    this.maxTotalGb = Number.isFinite(maxTotalGbRaw) && maxTotalGbRaw > 0 ? maxTotalGbRaw : 5;
    this.maxTotalBytes = Math.max(256, Math.round(this.maxTotalGb * 1024 * 1024 * 1024));
    this._bytesSinceDiskCheck = 0;
    this._lastDiskWarnAt = 0;
    this.onDiskBudgetExceeded = typeof options.onDiskBudgetExceeded === 'function' ? options.onDiskBudgetExceeded : null;
    this.queue = [];
    this.flushing = null;
    this.fileSizes = new Map();
    this.chargerDirCount = null;
    this.disabled = false;
    this.warnedUnwritable = false;
    this.droppedCount = 0;
    this.lastRetentionDate = null;
    this.ensuredDirs = new Set();

    // Probe logDir upfront cleanly; fallback to console if unwritable
    try {
      fs.mkdirSync(this.logDir, { recursive: true });
      fs.accessSync(this.logDir, fs.constants.W_OK);
    } catch (err) {
      this._disableWithWarning(err);
    }
  }

  _disableWithWarning(err) {
    this.disabled = true;
    this.queue.length = 0;
    if (!this.warnedUnwritable) {
      this.warnedUnwritable = true;
      console.warn(`[${formatLogTimestamp()}] [WARN] [system] [Logger] File logging disabled for "${this.logDir}" (${err?.code || err?.message || 'unwritable'}); falling back to console only.`);
    }
  }

  enqueue(filePath, line, levelNum = LEVELS.info) {
    if (this.disabled) return;
    if (this.queue.length >= this.maxBuffer) {
      // Drop oldest debug first, then oldest info; keep warn/error entries
      let dropIdx = this.queue.findIndex((item) => item.levelNum <= LEVELS.debug);
      if (dropIdx === -1 && levelNum > LEVELS.debug) {
        dropIdx = this.queue.findIndex((item) => item.levelNum <= LEVELS.info);
      }
      if (dropIdx >= 0) {
        this.queue.splice(dropIdx, 1);
        this.droppedCount += 1;
      } else if (levelNum <= LEVELS.debug) {
        this.droppedCount += 1;
        return;
      } else {
        this.queue.shift();
        this.droppedCount += 1;
      }
    }
    this.queue.push({ filePath, line, levelNum });
    this._scheduleFlush();
  }

  canCreateChargerDir(safeId) {
    if (this.disabled) return false;
    const chargersRoot = path.join(this.logDir, 'chargers');
    const target = path.join(chargersRoot, safeId);
    if (this.ensuredDirs.has(target)) return true;
    try {
      if (fs.existsSync(target)) {
        this.ensuredDirs.add(target);
        return true;
      }
      if (this.chargerDirCount === null) {
        this.chargerDirCount = fs.existsSync(chargersRoot)
          ? fs.readdirSync(chargersRoot, { withFileTypes: true }).filter((d) => d.isDirectory()).length
          : 0;
      }
      if (this.chargerDirCount >= this.maxChargerDirs) {
        return false;
      }
      this.chargerDirCount += 1;
      return true;
    } catch {
      return false;
    }
  }

  _scheduleFlush() {
    if (this.flushing || this.disabled) return;
    this.flushing = this._drain().finally(() => {
      this.flushing = null;
      if (this.queue.length > 0 && !this.disabled) {
        this._scheduleFlush();
      }
    });
  }

  async _drain() {
    while (this.queue.length > 0 && !this.disabled) {
      const batch = this.queue.splice(0, 200);
      const grouped = new Map();
      for (const item of batch) {
        const prev = grouped.get(item.filePath) || '';
        grouped.set(item.filePath, prev + item.line);
      }

      for (const [filePath, chunk] of grouped.entries()) {
        try {
          const dir = path.dirname(filePath);
          if (!this.ensuredDirs.has(dir)) {
            await fsp.mkdir(dir, { recursive: true });
            this.ensuredDirs.add(dir);
          }

          let curSize = this.fileSizes.get(filePath);
          if (curSize === undefined) {
            try {
              const st = await fsp.stat(filePath);
              curSize = st.size;
            } catch {
              curSize = 0;
            }
            this.fileSizes.set(filePath, curSize);
          }

          const byteLen = Buffer.byteLength(chunk, 'utf8');
          if (curSize > 0 && curSize + byteLen > this.maxSizeBytes) {
            await this._rotateFile(filePath);
            curSize = 0;
          }

          await fsp.appendFile(filePath, chunk, 'utf8');
          this.fileSizes.set(filePath, curSize + byteLen);
          this._bytesSinceDiskCheck += byteLen;
        } catch (err) {
          this._disableWithWarning(err);
          break;
        }
      }

      const checkThreshold = Math.min(Math.max(256, Math.floor(this.maxTotalBytes * 0.25)), 10 * 1024 * 1024);
      if (this._bytesSinceDiskCheck >= checkThreshold && !this.disabled) {
        this._bytesSinceDiskCheck = 0;
        await this.checkDiskBudget().catch(() => {});
      }

      const today = formatDateYmd(new Date());
      if (this.lastRetentionDate !== today && !this.disabled) {
        this.lastRetentionDate = today;
        await this.runMaintenance().catch(() => {});
      }
    }
  }

  async getTotalSizeBytes() {
    if (!this.logDir || !fs.existsSync(this.logDir)) return 0;
    let total = 0;
    const walk = async (dir) => {
      const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const ent of entries) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          await walk(full);
          continue;
        }
        const st = await fsp.stat(full).catch(() => null);
        if (st) total += st.size;
      }
    };
    await walk(this.logDir);
    return total;
  }

  async checkDiskBudget() {
    if (this.disabled || !this.logDir) return { totalBytes: 0, exceeded: false };
    const totalBytes = await this.getTotalSizeBytes();
    if (totalBytes <= this.maxTotalBytes) return { totalBytes, exceeded: false };
    const now = Date.now();
    const warnIntervalMs = Math.max(1000, Number(process.env.LOG_DISK_WARN_INTERVAL_SEC || 300) * 1000);
    if (now - this._lastDiskWarnAt >= warnIntervalMs) {
      this._lastDiskWarnAt = now;
      const usedMb = (totalBytes / (1024 * 1024)).toFixed(2);
      const maxMb = (this.maxTotalBytes / (1024 * 1024)).toFixed(2);
      const msg = `[DISK SAFETY] LOG_DIR (${this.logDir}) size=${usedMb}MB (${totalBytes} bytes) exceeds LOG_MAX_TOTAL_GB=${this.maxTotalGb} (${maxMb}MB)`;
      if (this.onDiskBudgetExceeded) {
        this.onDiskBudgetExceeded(msg, { totalBytes, maxTotalBytes: this.maxTotalBytes });
      } else {
        console.warn(`[${formatLogTimestamp()}] [WARN] [system] ${msg}`);
      }
    }
    return { totalBytes, exceeded: true };
  }

  async _rotateFile(filePath) {
    const ext = path.extname(filePath);
    const stem = filePath.slice(0, -ext.length);
    let seq = 1;
    while (fs.existsSync(`${stem}.${seq}${ext}`) || fs.existsSync(`${stem}.${seq}${ext}.gz`)) {
      seq += 1;
    }
    const rotatedPath = `${stem}.${seq}${ext}`;
    await fsp.rename(filePath, rotatedPath).catch(() => {});
    this.fileSizes.set(filePath, 0);
    if (this.compress && fs.existsSync(rotatedPath)) {
      await this._compressFile(rotatedPath).catch(() => {});
    }
  }

  async _compressFile(filePath) {
    if (!fs.existsSync(filePath) || filePath.endsWith('.gz')) return null;
    const raw = await fsp.readFile(filePath);
    const gz = await gzipAsync(raw);
    const gzPath = `${filePath}.gz`;
    await fsp.writeFile(gzPath, gz);
    await fsp.unlink(filePath);
    return gzPath;
  }

  async runMaintenance({ todayStr = formatDateYmd(new Date()) } = {}) {
    if (this.disabled || !fs.existsSync(this.logDir)) return { compressed: 0, deleted: 0 };
    const cutoffMs = Date.now() - this.retentionDays * 24 * 60 * 60 * 1000;
    let compressed = 0;
    let deleted = 0;

    const walkFiles = async (dir) => {
      const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const ent of entries) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          await walkFiles(full);
          continue;
        }
        if (!ent.name.endsWith('.log') && !ent.name.endsWith('.log.gz')) continue;
        const st = await fsp.stat(full).catch(() => null);
        if (!st) continue;

        const fileAgeMs = st.mtimeMs;
        if (fileAgeMs < cutoffMs) {
          await fsp.unlink(full).catch(() => {});
          deleted += 1;
          continue;
        }

        // Gzip rotated (.1.log) or past-day .log files (never active today files without seq suffix)
        if (this.compress && ent.name.endsWith('.log')) {
          const isRotated = /\.\d+\.log$/.test(ent.name);
          const dateMatch = ent.name.match(/(\d{4}-\d{2}-\d{2})/);
          const isPastDay = dateMatch && dateMatch[1] < todayStr;
          if (isRotated || isPastDay) {
            const gz = await this._compressFile(full).catch(() => null);
            if (gz) compressed += 1;
          }
        }
      }
    };

    await walkFiles(this.logDir);
    await this.checkDiskBudget().catch(() => {});
    return { compressed, deleted };
  }

  async flush() {
    if (this.flushing) {
      await this.flushing;
    }
    if (this.queue.length > 0 && !this.disabled) {
      this._scheduleFlush();
      if (this.flushing) await this.flushing;
    }
    if (this._bytesSinceDiskCheck > 0 && !this.disabled) {
      const checkThreshold = Math.min(Math.max(256, Math.floor(this.maxTotalBytes * 0.25)), 10 * 1024 * 1024);
      if (this._bytesSinceDiskCheck >= checkThreshold) {
        this._bytesSinceDiskCheck = 0;
        await this.checkDiskBudget().catch(() => {});
      }
    }
  }
}

export class AppLogger {
  constructor(options = {}) {
    this.name = options.name || getBrandConfig().loggerName;
    const envLevel = options.minLevel !== undefined ? options.minLevel : process.env.LOG_LEVEL;
    this.minLevel = parseLevel(envLevel, LEVELS.info);
    const defaultType = process.env.LOG_FORMAT || (process.env.DEPLOYMENT_TARGET === 'cloud' ? 'json' : 'text');
    this.type = options.type || defaultType;
    this.logDir = options.logDir || process.env.LOG_DIR || path.resolve(process.cwd(), 'logs');
    this.enableFileTransport = options.enableFileTransport !== false;
    this.dedupeWindowSec = Number(options.dedupeWindowSec ?? process.env.LOG_DEDUPE_WINDOW_SEC ?? 60);
    this.summaryIntervalSec = Number(
      options.summaryIntervalSec ??
      process.env.LOG_SUMMARY_INTERVAL_SEC ??
      (options.dedupeWindowSec === 0 ? 0 : 60),
    );
    this.rawFrames = options.rawFrames !== undefined
      ? Boolean(options.rawFrames)
      : String(process.env.LOG_RAW_FRAMES || '').toLowerCase() === 'true';
    this.framesFor = new Set(
      String(options.framesFor ?? process.env.LOG_FRAMES_FOR ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    );
    this.legacyCompat = options.legacyCompat !== undefined
      ? Boolean(options.legacyCompat)
      : String(process.env.LOG_LEGACY_CHARGER_LOGS || '').toLowerCase() === 'true';
    this.defaultCategory = options.category || null;

    this.sink = options._sink || (this.enableFileTransport
      ? new AsyncFileSink({
          logDir: this.logDir,
          maxSizeMb: options.maxSizeMb,
          retentionDays: options.retentionDays,
          compress: options.compress,
          maxBuffer: options.maxBuffer,
          maxChargerDirs: options.maxChargerDirs,
          maxTotalGb: options.maxTotalGb,
          onDiskBudgetExceeded: (msg) => {
            try {
              const now = new Date();
              const line = this._formatOutputLine(now, 'WARN', 'system', msg, { reqId: 'disk-safety' });
              this._writeToConsole(LEVELS.warn, line);
              this.sink?.enqueue(this._targetFileFor('system', now), line, LEVELS.warn);
            } catch {
              console.warn(`[${formatLogTimestamp()}] [WARN] [system] ${msg}`);
            }
          },
        })
      : null);

    // Dedupe map: key -> { levelNum, category, chargerStream, firstMs, lastMs, count, msg, ctxMeta }
    this._dedupeMap = options._dedupeMap || new Map();
    this._faultDedupeMap = options._faultDedupeMap || new Map();
    this._overflowWarned = false;
  }

  getSubLogger(opts = {}) {
    return new AppLogger({
      name: opts.name || this.name,
      minLevel: opts.minLevel ?? (process.env.LOG_LEVEL || this.minLevel),
      type: this.type,
      logDir: this.logDir,
      enableFileTransport: this.enableFileTransport,
      dedupeWindowSec: this.dedupeWindowSec,
      summaryIntervalSec: this.summaryIntervalSec,
      rawFrames: this.rawFrames,
      framesFor: [...this.framesFor].join(','),
      legacyCompat: this.legacyCompat,
      category: opts.category ?? this.defaultCategory,
      _sink: this.sink,
      _dedupeMap: this._dedupeMap,
      _faultDedupeMap: this._faultDedupeMap,
    });
  }

  child(opts = {}) {
    return this.getSubLogger(opts);
  }

  _effectiveMinLevel(category) {
    const envKey = `LOG_LEVEL_${String(category || 'system').toUpperCase().replace(/[^A-Z0-9]/g, '_')}`;
    const catOverride = process.env[envKey];
    if (catOverride) return parseLevel(catOverride, this.minLevel);
    if (category === 'chargers' && process.env.LOG_LEVEL_OCPP) {
      return parseLevel(process.env.LOG_LEVEL_OCPP, this.minLevel);
    }
    return this.minLevel;
  }

  isRawFramesEnabledFor(chargerId) {
    if (this.rawFrames) return true;
    if (chargerId && this.framesFor.has(String(chargerId))) return true;
    return false;
  }

  _resolveContext(extra = {}) {
    const store = getLogContext();
    const merged = { ...store, ...(extra || {}) };
    const clean = {};
    if (merged.requestId || merged.reqId) clean.reqId = String(merged.requestId || merged.reqId);
    if (merged.correlationId) clean.corrId = String(merged.correlationId);
    if (merged.userId) clean.userId = String(merged.userId);
    if (merged.stationId) clean.stationId = String(merged.stationId);
    if (merged.chargerId || merged.ocppConnectionName) {
      clean.chargerId = String(merged.chargerId || merged.ocppConnectionName);
    }
    if (merged.bookingId) clean.bookingId = String(merged.bookingId);
    if (merged.transactionId) clean.txId = String(merged.transactionId);
    return clean;
  }

  _formatContextTag(ctx) {
    const parts = [];
    if (ctx.reqId) parts.push(`req=${ctx.reqId}`);
    else if (ctx.corrId) parts.push(`corr=${ctx.corrId}`);
    if (ctx.userId) parts.push(`userId=${ctx.userId}`);
    if (ctx.stationId) parts.push(`stationId=${ctx.stationId}`);
    if (ctx.chargerId) parts.push(`chargerId=${ctx.chargerId}`);
    if (ctx.bookingId) parts.push(`bookingId=${ctx.bookingId}`);
    if (ctx.txId) parts.push(`txId=${ctx.txId}`);
    return parts.length > 0 ? `[${parts.join(' ')}] ` : '';
  }

  _formatOutputLine(now, levelName, category, message, ctx, extraJson = {}) {
    const isoTs = formatLogTimestamp(now);
    if (this.type === 'json') {
      return `${JSON.stringify({
        [LOG_TIMESTAMP_FIELD]: isoTs,
        level: levelName,
        category,
        logger: this.name,
        ...ctx,
        message,
        ...extraJson,
      })}\n`;
    }
    const ctxTag = this._formatContextTag(ctx);
    return `[${isoTs}] [${levelName}] [${category}] ${ctxTag}${message}\n`;
  }

  _writeToConsole(levelNum, formattedLine) {
    const trimmed = formattedLine.trimEnd();
    if (levelNum >= LEVELS.error) console.error(trimmed);
    else if (levelNum === LEVELS.warn) console.warn(trimmed);
    else console.log(trimmed);
  }

  _targetFileFor(category, now, chargerOpts = null) {
    const dateStr = formatDateYmd(now);
    if (chargerOpts?.isRejectedFeed) {
      return path.join(this.logDir, 'chargers', '_rejected.log');
    }
    if (chargerOpts?.stream) {
      const safeId = sanitizeChargerName(chargerOpts.chargerId);
      const useSubdir = this.sink?.canCreateChargerDir(safeId);
      const dirName = useSubdir ? safeId : '_overflow';
      if (!useSubdir && !this._overflowWarned && this.sink && !this.sink.disabled) {
        this._overflowWarned = true;
        console.warn(`[${formatLogTimestamp()}] [WARN] [system] [Logger] Max charger directories exceeded; routing extra charger "${safeId}" to chargers/_overflow/`);
      }
      return path.join(this.logDir, 'chargers', dirName, `${chargerOpts.stream}-${dateStr}.log`);
    }
    const cleanCat = LOG_CATEGORIES.includes(category) ? category : 'system';
    const prefix = cleanCat === 'chargers' ? 'chargers' : cleanCat;
    return path.join(this.logDir, cleanCat, `${prefix}-${dateStr}.log`);
  }

  _dispatchEntry({ levelNum, category, message, ctx, stack = null, chargerOpts = null, skipConsole = false }) {
    const now = new Date();
    const levelName = LEVEL_NAMES[levelNum] || 'INFO';
    const line = this._formatOutputLine(now, levelName, category, message, ctx);

    if (!skipConsole) {
      this._writeToConsole(levelNum, line);
    }

    if (!this.enableFileTransport || !this.sink || this.sink.disabled) return;

    // File routing: error/ receives every ERROR/FATAL exactly once (with stack trace if any);
    // fault alerts also write to _faults.log + charger faults.log; otherwise 1 file per event.
    if (levelNum >= LEVELS.error && category !== 'error') {
      const errorMsg = `[src=${category}] ${message}${stack ? `\n${stack}` : ''}`;
      const errorLine = this._formatOutputLine(now, levelName, 'error', errorMsg, ctx, stack ? { stack, sourceCategory: category } : { sourceCategory: category });
      this.sink.enqueue(this._targetFileFor('error', now), errorLine, levelNum);
    }

    const primaryFile = this._targetFileFor(category, now, chargerOpts);
    const primaryLine = category === 'error' && stack
      ? this._formatOutputLine(now, levelName, 'error', `${message}\n${stack}`, ctx, { stack })
      : line;
    this.sink.enqueue(primaryFile, primaryLine, levelNum);

    if (this.legacyCompat && (category === 'chargers' || chargerOpts)) {
      const d = formatDateYmd(now);
      this.sink.enqueue(path.join(this.logDir, 'charger-logs', `charger-log-${d}.log`), line, levelNum);
    }
  }

  _flushDedupeKey(key) {
    const entry = this._dedupeMap.get(key);
    if (!entry) return;
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    this._dedupeMap.delete(key);
    if (entry.count > 1) {
      const secs = Math.max(1, Math.round((entry.lastMs - entry.firstMs) / 1000));
      const summaryMessage = entry.hasVariant
        ? `[SUMMARY] ${entry.templateMsg} (${entry.count} events in ${secs}s, latest="${entry.lastMsg}")`
        : `${entry.msg} (repeated ${entry.count} times in ${secs}s)`;
      this._dispatchEntry({
        levelNum: entry.levelNum,
        category: entry.category,
        message: summaryMessage,
        ctx: entry.ctx,
        chargerOpts: entry.chargerOpts,
      });
    }
  }

  _emitWithDedupe({ levelNum, category, message, ctx, stack = null, chargerOpts = null, skipDedupe = false, skipConsole = false }) {
    const effMin = this._effectiveMinLevel(category);
    const collapseWindowSec = EXACT_ONLY_DEDUPE_CATEGORIES.has(category)
      ? this.dedupeWindowSec
      : (this.summaryIntervalSec > 0 ? this.summaryIntervalSec : this.dedupeWindowSec);

    if (collapseWindowSec <= 0 || skipDedupe || effMin <= LEVELS.debug || levelNum >= LEVELS.error) {
      this._dispatchEntry({ levelNum, category, message, ctx, stack, chargerOpts, skipConsole });
      return;
    }

    const nowMs = Date.now();
    const windowMs = collapseWindowSec * 1000;
    const useNormalized = !EXACT_ONLY_DEDUPE_CATEGORIES.has(category) && !EXACT_ONLY_CHARGER_STREAMS.has(chargerOpts?.stream);
    const templateMsg = useNormalized ? normalizeMessageForDedupe(message) : message;
    const key = `${category}|${levelNum}|${chargerOpts?.chargerId || ''}|${ctx?.bookingId || ''}|${chargerOpts?.stream || ''}|${templateMsg}`;
    const existing = this._dedupeMap.get(key);

    if (existing && nowMs - existing.firstMs <= windowMs) {
      existing.count += 1;
      existing.lastMs = nowMs;
      if (message !== existing.msg) existing.hasVariant = true;
      existing.lastMsg = message;
      if (!existing.timer) {
        const remainingMs = Math.max(10, windowMs - (nowMs - existing.firstMs));
        existing.timer = setTimeout(() => {
          this._flushDedupeKey(key);
        }, remainingMs);
        existing.timer.unref?.();
      }
      return;
    }

    if (existing) {
      this._flushDedupeKey(key);
    }

    this._dedupeMap.set(key, {
      levelNum,
      category,
      msg: message,
      lastMsg: message,
      templateMsg,
      hasVariant: false,
      ctx,
      chargerOpts,
      firstMs: nowMs,
      lastMs: nowMs,
      count: 1,
      timer: null,
    });
    this._dispatchEntry({ levelNum, category, message, ctx, stack, chargerOpts, skipConsole });
  }

  logTo(category, level, message, meta = {}, extraOpts = {}) {
    const levelNum = typeof level === 'number' ? level : parseLevel(level, LEVELS.info);
    if (levelNum < this._effectiveMinLevel(category)) return;
    const ctx = this._resolveContext(meta);
    const cleanMsg = redactString(message);
    const stack = extraOpts.stack || (meta?.error instanceof Error ? extractCompactStack([meta.error]) : null);
    this._emitWithDedupe({
      levelNum,
      category,
      message: cleanMsg,
      ctx,
      stack,
      chargerOpts: extraOpts.chargerOpts || null,
      skipDedupe: Boolean(extraOpts.skipDedupe),
      skipConsole: Boolean(extraOpts.skipConsole),
    });

    if (
      category === 'auth' &&
      levelNum >= LEVELS.warn &&
      !cleanMsg.startsWith('[SECURITY]') &&
      (/\[AUTH FAILURE\]/i.test(cleanMsg) || /\bfailed\b/i.test(cleanMsg) || /status=401\b|status=403\b/i.test(cleanMsg))
    ) {
      const idMatch =
        cleanMsg.match(/\b(?:email|phone|identifier|userId|user)=([^\s,]+)/i)?.[1] ||
        ctx.userId ||
        'anon';
      const ipMatch = cleanMsg.match(/\bip=([^\s,]+)/i)?.[1] || 'unknown';
      const pathMatch = cleanMsg.match(/\b(?:POST|GET|PUT|DELETE|PATCH)\s+(\S+)/)?.[1] || '';
      const stMatch = cleanMsg.match(/\bstatus=(\d+)/)?.[1] || '401';
      recordSecurityAuthFailure(this, {
        identifier: idMatch,
        ip: ipMatch,
        path: pathMatch,
        status: Number(stMatch),
        reason: cleanMsg.slice(0, 120),
      });
    }
  }

  chargerEvent(chargerId, stream, level, message, meta = {}) {
    const levelNum = typeof level === 'number' ? level : parseLevel(level, LEVELS.info);
    if (levelNum < this._effectiveMinLevel('chargers')) return;
    const id = sanitizeChargerName(chargerId || meta?.chargerId || '_unassigned');
    const ctx = this._resolveContext({ ...meta, chargerId: id });
    const cleanMsg = redactString(message);
    const stack = meta?.error instanceof Error ? extractCompactStack([meta.error]) : null;
    this._emitWithDedupe({
      levelNum,
      category: 'chargers',
      message: cleanMsg,
      ctx,
      stack,
      chargerOpts: { chargerId: id, stream },
      skipDedupe: Boolean(meta?.skipDedupe),
    });
  }

  rejectedConnection(level, message, meta = {}) {
    const levelNum = typeof level === 'number' ? level : parseLevel(level, LEVELS.warn);
    if (levelNum < this._effectiveMinLevel('chargers')) return;
    const ctx = this._resolveContext(meta);
    const cleanMsg = redactString(message);
    const stack = meta?.error instanceof Error ? extractCompactStack([meta.error]) : null;
    this._emitWithDedupe({
      levelNum,
      category: 'chargers',
      message: cleanMsg,
      ctx,
      stack,
      chargerOpts: { chargerId: '_rejected', isRejectedFeed: true },
      skipDedupe: Boolean(meta?.skipDedupe),
      skipConsole: Boolean(meta?.skipConsole),
    });
  }

  fault(chargerId, {
    severity = 'error',
    code = 'FAULT',
    component = 'EVSE',
    connectorId = null,
    message = '',
    meta = {},
  } = {}) {
    const levelNum = severity === 'warn' ? LEVELS.warn : LEVELS.error;
    const safeId = sanitizeChargerName(chargerId || '_unassigned');
    const now = new Date();
    const windowMs = Math.max(1, this.dedupeWindowSec) * 1000;
    const dedupeKey = `${safeId}|${code}|${component}|${connectorId ?? ''}`;
    const existing = this._faultDedupeMap.get(dedupeKey);
    const nowMs = Date.now();

    let statusTag = 'first_seen';
    if (existing && nowMs - existing.firstMs <= windowMs) {
      existing.count += 1;
      existing.lastMs = nowMs;
      return;
    } else if (existing && existing.count > 1) {
      // Flush previous summary before starting a new window
      const prevMsg = `[FAULT] charger=${safeId} code=${code} component=${component}${connectorId != null ? ` connector=${connectorId}` : ''} status=repeated x${existing.count}`;
      this._writeFaultLines(safeId, levelNum, prevMsg, meta, now);
    }

    this._faultDedupeMap.set(dedupeKey, {
      safeId,
      code,
      component,
      connectorId,
      severity,
      message,
      meta,
      firstMs: nowMs,
      lastMs: nowMs,
      count: 1,
    });

    const lineMsg = `[FAULT] charger=${safeId} severity=${severity} code=${code} component=${component}${connectorId != null ? ` connector=${connectorId}` : ''} status=${statusTag} ${redactString(message)}`.trim();
    this._writeFaultLines(safeId, levelNum, lineMsg, meta, now);
  }

  _writeFaultLines(safeId, levelNum, msg, meta, now = new Date()) {
    const ctx = this._resolveContext({ ...meta, chargerId: safeId });
    const levelName = LEVEL_NAMES[levelNum] || 'ERROR';
    const textLine = this._formatOutputLine(now, levelName, 'faults', msg, ctx);
    this._writeToConsole(levelNum, textLine);
    if (!this.enableFileTransport || !this.sink || this.sink.disabled) return;

    const chargerFaultPath = this._targetFileFor('chargers', now, { chargerId: safeId, stream: 'faults' });
    const combinedFaultPath = path.join(this.logDir, 'chargers', '_faults.log');
    this.sink.enqueue(chargerFaultPath, textLine, levelNum);
    this.sink.enqueue(combinedFaultPath, textLine, levelNum);

    if (levelNum >= LEVELS.error) {
      const errLine = this._formatOutputLine(now, levelName, 'error', `[src=faults] ${msg}`, ctx, { sourceCategory: 'faults' });
      this.sink.enqueue(this._targetFileFor('error', now), errLine, levelNum);
    }
  }

  flushFaultDedupe() {
    const now = new Date();
    for (const [k, entry] of this._faultDedupeMap.entries()) {
      this._faultDedupeMap.delete(k);
      if (entry.count > 1) {
        const msg = `[FAULT] charger=${entry.safeId} severity=${entry.severity} code=${entry.code} component=${entry.component}${entry.connectorId != null ? ` connector=${entry.connectorId}` : ''} status=repeated x${entry.count}`;
        this._writeFaultLines(entry.safeId, entry.severity === 'warn' ? LEVELS.warn : LEVELS.error, msg, entry.meta, now);
      }
    }
  }

  _log(levelNum, args) {
    const joinedRaw = args.map(compactFormatArg).join(' ');
    const stack = levelNum >= LEVELS.error ? extractCompactStack(args) : null;
    const inferred = this.defaultCategory || inferCategoryFromLegacy(this.name, joinedRaw);
    const category = inferred === 'charger_frame' ? 'chargers' : inferred;

    if (levelNum < this._effectiveMinLevel(category)) return;

    const chargerId = extractChargerIdFromText(joinedRaw);
    const ctx = this._resolveContext(chargerId ? { chargerId } : {});
    let chargerOpts = null;
    if (inferred === 'charger_frame' || category === 'chargers') {
      const stream = inferred === 'charger_frame' ? 'frames' : 'connection';
      chargerOpts = { chargerId: chargerId || '_unassigned', stream };
    }

    this._emitWithDedupe({
      levelNum,
      category,
      message: joinedRaw,
      ctx,
      stack,
      chargerOpts,
    });
  }

  silly(...args) { this._log(LEVELS.silly, args); }
  trace(...args) { this._log(LEVELS.trace, args); }
  debug(...args) { this._log(LEVELS.debug, args); }
  info(...args) { this._log(LEVELS.info, args); }
  warn(...args) { this._log(LEVELS.warn, args); }
  error(...args) { this._log(LEVELS.error, args); }
  fatal(...args) { this._log(LEVELS.fatal, args); }

  async flush() {
    for (const k of [...this._dedupeMap.keys()]) {
      this._flushDedupeKey(k);
    }
    this.flushFaultDedupe();
    await flushChargerSummaries().catch(() => {});
    if (this.sink) {
      await this.sink.flush();
    }
  }

  async shutdown() {
    flushCronIdleSummaries(this, { force: false });
    await this.flush();
  }
}

// Quiet per-charger last-seen summary state (chargers/<safeId>/summary.json)
const summaryCacheByKey = new Map();
const summaryDirtyKeys = new Map();
let summaryFlushTimer = null;

export function updateChargerSummary(logDir, chargerId, patch = {}, { flushImmediate = false } = {}) {
  const targetDir = logDir || process.env.LOG_DIR || path.resolve(process.cwd(), 'logs');
  const safeId = sanitizeChargerName(chargerId || '_unassigned');
  const mapKey = `${targetDir}|${safeId}`;

  let current = summaryCacheByKey.get(mapKey);
  if (!current) {
    const filePath = path.join(targetDir, 'chargers', safeId, 'summary.json');
    try {
      if (fs.existsSync(filePath)) {
        current = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      }
    } catch {
      current = null;
    }
    if (!current || typeof current !== 'object') {
      current = { chargerId: safeId, heartbeatCount: 0, connectors: {} };
    }
  }

  const next = { ...current, chargerId: safeId };
  if (patch.connectors && typeof patch.connectors === 'object') {
    next.connectors = { ...(current.connectors || {}), ...patch.connectors };
  }
  for (const [k, v] of Object.entries(patch || {})) {
    if (k === 'connectors' || v === undefined) continue;
    next[k] = v;
  }
  next.updatedAt = formatLogTimestamp();
  summaryCacheByKey.set(mapKey, next);
  if (summaryCacheByKey.size > 2000) {
    const oldest = summaryCacheByKey.keys().next().value;
    if (oldest) summaryCacheByKey.delete(oldest);
  }

  summaryDirtyKeys.set(mapKey, { targetDir, safeId, data: next });

  if (flushImmediate) {
    writeChargerSummarySync(targetDir, safeId, next);
    summaryDirtyKeys.delete(mapKey);
    return next;
  }

  if (!summaryFlushTimer) {
    const intervalMs = Math.max(50, Number(process.env.LOG_CHARGER_SUMMARY_FLUSH_MS || 2000));
    summaryFlushTimer = setTimeout(() => {
      summaryFlushTimer = null;
      flushChargerSummaries().catch(() => {});
    }, intervalMs);
    summaryFlushTimer.unref?.();
  }
  return next;
}

function writeChargerSummarySync(logDir, safeId, data) {
  try {
    const dir = path.join(logDir, 'chargers', safeId);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'summary.json'), `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  } catch {
    // non-fatal if logDir is read-only
  }
}

export async function flushChargerSummaries() {
  if (summaryFlushTimer) {
    clearTimeout(summaryFlushTimer);
    summaryFlushTimer = null;
  }
  const entries = [...summaryDirtyKeys.entries()];
  summaryDirtyKeys.clear();
  for (const [, item] of entries) {
    try {
      const dir = path.join(item.targetDir, 'chargers', item.safeId);
      await fsp.mkdir(dir, { recursive: true });
      await fsp.writeFile(path.join(dir, 'summary.json'), `${JSON.stringify(item.data, null, 2)}\n`, 'utf8');
    } catch {
      // non-fatal if logDir is read-only
    }
  }
}

export function readChargerSummary(logDir, chargerId) {
  const targetDir = logDir || process.env.LOG_DIR || path.resolve(process.cwd(), 'logs');
  const safeId = sanitizeChargerName(chargerId || '_unassigned');
  const mapKey = `${targetDir}|${safeId}`;
  const filePath = path.join(targetDir, 'chargers', safeId, 'summary.json');
  try {
    if (fs.existsSync(filePath)) {
      const disk = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const mem = summaryCacheByKey.get(mapKey);
      if (mem && (!disk.updatedAt || mem.updatedAt >= disk.updatedAt)) return mem;
      return disk;
    }
  } catch {
    // fallback to memory
  }
  return summaryCacheByKey.get(mapKey) || null;
}

const failedLoginWindowMap = new Map();

export function recordSecurityAuthFailure(logger, { identifier = 'unknown', ip = 'unknown', path: reqPath = '', status = 401, reason = '' } = {}) {
  const windowMin = Math.max(1, Number(process.env.LOG_LOGIN_FAIL_WINDOW_MIN || 10));
  const threshold = Math.max(2, Number(process.env.LOG_LOGIN_FAIL_THRESHOLD || 5));
  const now = Date.now();
  const cutoff = now - windowMin * 60 * 1000;
  const key = `${String(identifier || 'anon')}|${String(ip || 'unknown')}`;

  let hist = failedLoginWindowMap.get(key) || [];
  hist = hist.filter((ts) => ts >= cutoff);
  hist.push(now);
  failedLoginWindowMap.set(key, hist);
  if (failedLoginWindowMap.size > 5000) {
    const oldest = failedLoginWindowMap.keys().next().value;
    if (oldest) failedLoginWindowMap.delete(oldest);
  }

  if (hist.length === threshold || (hist.length > threshold && hist.length % threshold === 0)) {
    const active = logger && typeof logger.logTo === 'function' ? logger : getRootLogger();
    const safeId = redactString(String(identifier || 'unknown'));
    const msg = `[SECURITY] Repeated login failures count=${hist.length} window=${windowMin}m identifier=${safeId} ip=${ip} path=${reqPath || 'auth'} lastStatus=${status}${reason ? ` reason=${reason}` : ''}`;
    active.logTo('auth', 'error', msg);
  }
}

const cronStateByLogger = new WeakMap();
const fallbackCronState = new Map();

function getCronJobMap(logger) {
  if (logger && typeof logger === 'object') {
    let m = cronStateByLogger.get(logger);
    if (!m) {
      m = new Map();
      cronStateByLogger.set(logger, m);
    }
    return m;
  }
  return fallbackCronState;
}

export function emitDomainLog(logger, category, level, message, meta = {}) {
  const active = logger && typeof logger.logTo === 'function' ? logger : null;
  if (active) {
    active.logTo(category, level, message, meta);
    return;
  }
  if (logger && typeof logger[level] === 'function') {
    logger[level](message);
    return;
  }
  const root = getRootLogger();
  root.logTo(category, level, message, meta);
}

export function recordCronRun(logger, jobName, { found = 0, updated = 0, failed = 0, error = null, details = '' } = {}) {
  const active = logger && typeof logger.logTo === 'function' ? logger : getRootLogger();
  const map = getCronJobMap(active);
  const now = Date.now();
  const summaryMs = Math.max(10, Number(process.env.LOG_CRON_IDLE_SUMMARY_MS || 3600_000));
  let entry = map.get(jobName);
  if (!entry) {
    entry = { idleRuns: 0, lastSummaryAt: now };
    map.set(jobName, entry);
  }

  if (error || failed > 0) {
    entry.idleRuns = 0;
    entry.lastSummaryAt = now;
    const errText = error ? (error?.message || String(error)) : 'failed';
    emitDomainLog(
      active,
      'cron',
      'error',
      `[CRON] job=${jobName} failed=${Math.max(1, failed)} found=${found} updated=${updated} error=${errText}${details ? ` ${details}` : ''}`,
      error instanceof Error ? { error } : {},
    );
    return;
  }

  if (found > 0 || updated > 0 || (details && String(details).trim() !== '')) {
    entry.idleRuns = 0;
    entry.lastSummaryAt = now;
    emitDomainLog(
      active,
      'cron',
      'info',
      `[CRON] job=${jobName} found=${found} updated=${updated}${details ? ` ${details}` : ''}`,
    );
    return;
  }

  entry.idleRuns += 1;
  if (now - entry.lastSummaryAt >= summaryMs) {
    const periodSec = Math.max(1, Math.round((now - entry.lastSummaryAt) / 1000));
    const runs = entry.idleRuns;
    entry.idleRuns = 0;
    entry.lastSummaryAt = now;
    emitDomainLog(
      active,
      'cron',
      'info',
      `[CRON] job=${jobName} status=idle idleRuns=${runs} period=${periodSec}s (found=0, updated=0)`,
    );
  }
}

export function flushCronIdleSummaries(logger, { force = false } = {}) {
  const active = logger && typeof logger.logTo === 'function' ? logger : getRootLogger();
  const map = getCronJobMap(active);
  const now = Date.now();
  const summaryMs = Math.max(10, Number(process.env.LOG_CRON_IDLE_SUMMARY_MS || 3600_000));
  for (const [jobName, entry] of map.entries()) {
    if (entry.idleRuns > 0 && (force || now - entry.lastSummaryAt >= summaryMs)) {
      const periodSec = Math.max(1, Math.round((now - entry.lastSummaryAt) / 1000));
      const runs = entry.idleRuns;
      entry.idleRuns = 0;
      entry.lastSummaryAt = now;
      emitDomainLog(
        active,
        'cron',
        'info',
        `[CRON] job=${jobName} status=idle idleRuns=${runs} period=${periodSec}s (found=0, updated=0)`,
      );
    }
  }
}

export function logWalletTxn(
  logger,
  { direction = 'credit', userId, amount, beforeBalance, afterBalance, reason = '', referenceId = '', bookingId = null, extra = '' } = {},
) {
  const amtNum = Number(amount || 0);
  const beforeStr = beforeBalance != null && Number.isFinite(Number(beforeBalance))
    ? `₹${Number(beforeBalance).toFixed(2)}`
    : 'unknown';
  const afterStr = afterBalance != null && Number.isFinite(Number(afterBalance))
    ? `₹${Number(afterBalance).toFixed(2)}`
    : 'unknown';
  const dir = String(direction || 'credit').toUpperCase();
  const msg = `[WALLET] ${dir} userId=${userId || 'unknown'} amount=₹${amtNum.toFixed(2)} before=${beforeStr} after=${afterStr} reason=${JSON.stringify(String(reason || ''))} ref=${referenceId || 'none'}${extra ? ` ${extra}` : ''}`;
  emitDomainLog(logger, 'wallet', 'info', msg, {
    userId: userId ? String(userId) : undefined,
    ...(bookingId ? { bookingId: String(bookingId) } : {}),
  });
}

export function sanitizeAuditSummary(val) {
  if (!val || typeof val !== 'object') return null;
  const cleaned = redactValue(val);
  try {
    const s = JSON.stringify(cleaned);
    return s.length > 300 ? `${s.slice(0, 297)}...` : s;
  } catch {
    return '[unserializable]';
  }
}

let defaultRootLogger = null;

export function createLogger(config = {}) {
  const logger = new AppLogger({
    name: config.name || getBrandConfig().loggerName,
    minLevel: process.env.LOG_LEVEL ?? config.logLevel ?? 'info',
    type: process.env.LOG_FORMAT || (process.env.DEPLOYMENT_TARGET === 'cloud' ? 'json' : 'text'),
    logDir: config.logDir || process.env.LOG_DIR || path.resolve(process.cwd(), 'logs'),
    enableFileTransport: config.enableFileTransport !== false,
  });
  defaultRootLogger = logger;
  return logger;
}

export function getRootLogger() {
  if (!defaultRootLogger) {
    defaultRootLogger = createLogger();
  }
  return defaultRootLogger;
}

export async function runLogRetentionCleanup({ logDir, retentionDays, compress } = {}) {
  const sink = new AsyncFileSink({
    logDir: logDir || process.env.LOG_DIR || path.resolve(process.cwd(), 'logs'),
    retentionDays,
    compress,
  });
  return sink.runMaintenance();
}
