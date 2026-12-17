import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import EventEmitter from 'node:events';

export class GlobalResponse {
  static success(message, data, meta) {
    const response = {
      success: true,
      statusCode: 200,
      message,
      timestamp: new Date().toISOString(),
    };
    if (data !== undefined) response.data = data;
    if (meta !== undefined) response.meta = meta;
    return response;
  }

  static created(message, data) {
    const response = {
      success: true,
      statusCode: 201,
      message,
      timestamp: new Date().toISOString(),
    };
    if (data !== undefined) response.data = data;
    return response;
  }

  static error(message, statusCode = 400, errors) {
    const response = {
      success: false,
      statusCode,
      message,
      timestamp: new Date().toISOString(),
    };
    if (errors !== undefined) response.errors = errors;
    return response;
  }

  static response(statusCode, success, message, data, meta) {
    const response = {
      success,
      statusCode,
      message,
      timestamp: new Date().toISOString(),
    };
    if (data !== undefined) response.data = data;
    if (meta !== undefined) response.meta = meta;
    return response;
  }
}

export class HttpError extends Error {
  constructor(statusCode, message, details) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.details = details;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

export class BadRequestError extends HttpError {
  constructor(message = 'Bad Request', details) {
    super(400, message, details);
  }
}
export class UnauthorizedError extends HttpError {
  constructor(message = 'Unauthorized') {
    super(401, message);
  }
}
export class ForbiddenError extends HttpError {
  constructor(message = 'Forbidden') {
    super(403, message);
  }
}
export class NotFoundError extends HttpError {
  constructor(message = 'Not Found') {
    super(404, message);
  }
}
export class ConflictError extends HttpError {
  constructor(message = 'Conflict') {
    super(409, message);
  }
}
export class ValidationError extends HttpError {
  constructor(message = 'Validation Failed', details) {
    super(422, message, details);
  }
}
export class TooManyRequestsError extends HttpError {
  constructor(message = 'Too Many Requests') {
    super(429, message);
  }
}
export class InternalServerError extends HttpError {
  constructor(message = 'Internal Server Error') {
    super(500, message);
  }
}

export class GlobalValidator {
  static _emailRegex =
    /^[a-zA-Z0-9_%+-]+(\.[a-zA-Z0-9_%+-]+)*@[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*\.[a-zA-Z]{2,6}$/;
  static _indianPhoneRegex = /^[6-9]\d{9}$/;
  static _digitsOnly = /^\d+$/;
  static _urlRegex = /^(https?:\/\/)?(www\.)?[a-zA-Z0-9-]+(\.[a-zA-Z]{2,})+(:\d{1,5})?(\/[^\s]*)?$/;
  static _disposableDomains = new Set([
    'mailinator.com', 'guerrillamail.com', 'tempmail.com', 'temp-mail.org', 'throwaway.email',
    'yopmail.com', '10minutemail.com', 'trashmail.com', 'dispostable.com', 'maildrop.cc',
  ]);

  static validateEmail(input) {
    if (!input || input.trim() === '') return 'Email is required';
    const val = input.trim();
    if (val.length > 254 || val.includes(' ') || !val.includes('@')) return 'Enter a valid email address';
    const domain = val.split('@')[1]?.toLowerCase() || '';
    if (this._disposableDomains.has(domain)) return 'Temporary or disposable emails are not allowed';
    if (!this._emailRegex.test(val)) return 'Enter a valid email address';
    return null;
  }

  static validateIndianPhone(input) {
    if (!input || input.trim() === '') return 'Mobile number is required';
    const val = input.trim();
    if (!this._digitsOnly.test(val) || val.length !== 10) return 'Mobile number must be 10 digits';
    if (!this._indianPhoneRegex.test(val)) return 'Mobile number must start with 6, 7, 8, or 9';
    if (/^(\d)\1{9}$/.test(val)) return 'Enter a valid mobile number';
    return null;
  }

  static validatePassword(input) {
    if (!input) return 'Password is required';
    if (input.length < 8) return 'Password must be at least 8 characters';
    if (input.length > 128) return 'Password must not exceed 128 characters';
    if (input.includes(' ')) return 'Password must not contain spaces';
    if (!/[A-Z]/.test(input)) return 'Add at least one uppercase letter';
    if (!/[a-z]/.test(input)) return 'Add at least one lowercase letter';
    if (!/[0-9]/.test(input)) return 'Add at least one number';
    if (!/[!@#$%^&*(),.?":{}|<>\-_=+[\]\\;'/`~]/.test(input)) return 'Add at least one special character';
    return null;
  }

  static validateRequired(input, fieldName = 'This field') {
    if (!input || String(input).trim() === '') return `${fieldName} is required`;
    return null;
  }

  static validateUrl(input) {
    if (!input || input.trim() === '') return 'URL is required';
    if (input.includes(' ') || !this._urlRegex.test(input.trim())) return 'Enter a valid URL';
    return null;
  }

  static enforce(errorMsg, statusCode = 400) {
    if (errorMsg) throw new HttpError(statusCode, errorMsg);
  }
}

export function validatePasswordPolicy(password) {
  let config = {};
  const candidates = [
    path.join(process.cwd(), 'data', 'system-config-data.json'),
    path.join(process.cwd(), 'migrated', 'data', 'system-config-data.json'),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        config = JSON.parse(fs.readFileSync(p, 'utf8'));
        break;
      }
    } catch {
      // ignore
    }
  }
  const minLength = parseInt(config.passwordMinLength || '10', 10);
  const requireUppercase = config.security?.requireUppercase ?? true;
  if (!password || password.trim() === '') {
    throw new BadRequestError('Password is required');
  }
  if (password.length < minLength) {
    throw new BadRequestError(`Password must be at least ${minLength} characters long`);
  }
  if (requireUppercase && !/[A-Z]/.test(password)) {
    throw new BadRequestError('Password must contain at least one uppercase letter');
  }
}

export function parsePlatform(value) {
  const v = String(value ?? '').trim().toLowerCase();
  return v === 'android' || v === 'ios' ? v : null;
}

export function compareVersions(a, b) {
  const pa = String(a ?? '').split('.');
  const pb = String(b ?? '').split('.');
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = Number.parseInt(pa[i] ?? '0', 10) || 0;
    const nb = Number.parseInt(pb[i] ?? '0', 10) || 0;
    if (na !== nb) return na < nb ? -1 : 1;
  }
  return 0;
}

export function buildCheckAppVersionResult(config, platform, currentVersion) {
  const isIos = platform === 'ios';
  const minVersion = isIos ? config.iosMinVersion : config.androidMinVersion;
  const latestVersion = isIos ? config.iosLatestVersion : config.androidLatestVersion;
  const latestBuild = isIos ? config.iosLatestBuild : config.androidLatestBuild;
  const updateUrl = (isIos ? config.appStoreUrl : config.playStoreUrl) || null;
  const forceMessage =
    (isIos ? config.iosForceMessage : config.androidForceMessage) || config.updateMessage;
  const softMessage =
    (isIos ? config.iosSoftMessage : config.androidSoftMessage) || 'A new version is available.';
  const maintenanceMode = isIos ? config.iosMaintenanceMode : config.androidMaintenanceMode;

  const base = {
    version: latestVersion,
    versionCode: latestBuild,
    minSupportedVersion: minVersion,
    updateUrl,
    platform,
  };

  if (maintenanceMode) {
    return {
      ...base,
      action: 'force_update',
      forceUpdate: true,
      maintenanceMode: true,
      releaseNotes: 'App is under maintenance. Please try again later.',
    };
  }
  if (config.isForceUpdate) {
    return {
      ...base,
      action: 'force_update',
      forceUpdate: true,
      maintenanceMode: false,
      releaseNotes: forceMessage,
    };
  }
  if (!currentVersion) {
    return {
      ...base,
      action: 'none',
      forceUpdate: false,
      maintenanceMode: false,
      releaseNotes: null,
    };
  }
  if (compareVersions(currentVersion, minVersion) < 0) {
    return {
      ...base,
      action: 'force_update',
      forceUpdate: true,
      maintenanceMode: false,
      releaseNotes: forceMessage,
    };
  }
  if (compareVersions(currentVersion, latestVersion) < 0) {
    return {
      ...base,
      action: 'soft_update',
      forceUpdate: false,
      maintenanceMode: false,
      releaseNotes: softMessage,
    };
  }
  return {
    ...base,
    action: 'none',
    forceUpdate: false,
    maintenanceMode: false,
    releaseNotes: null,
  };
}

export class TotpUtil {
  static _parseSecret(secret) {
    if (secret.length > 0 && secret.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(secret)) {
      return Buffer.from(secret, 'hex');
    }
    return Buffer.from(secret, 'utf8');
  }

  static generate(secret, timestamp = Date.now()) {
    const counter = BigInt(Math.floor(timestamp / 1000 / 30));
    const buf = Buffer.alloc(8);
    buf.writeBigUInt64BE(counter);
    const hmac = crypto.createHmac('sha1', TotpUtil._parseSecret(secret)).update(buf).digest();
    const dynOffset = hmac[hmac.length - 1] & 0x0f;
    const codeNum =
      ((hmac[dynOffset] & 0x7f) << 24) |
      ((hmac[dynOffset + 1] & 0xff) << 16) |
      ((hmac[dynOffset + 2] & 0xff) << 8) |
      (hmac[dynOffset + 3] & 0xff);
    return String(codeNum % 1000000).padStart(6, '0');
  }

  static validate(secret, token, windowSteps = 1) {
    if (!secret || !token || !/^\d{6}$/.test(String(token))) return false;
    const step = 30;
    const nowStep = Math.floor(Date.now() / 1000 / step);
    const keyBuf = TotpUtil._parseSecret(String(secret));
    for (let offset = -windowSteps; offset <= windowSteps; offset++) {
      const counter = BigInt(nowStep + offset);
      const buf = Buffer.alloc(8);
      buf.writeBigUInt64BE(counter);
      const hmac = crypto.createHmac('sha1', keyBuf).update(buf).digest();
      const dynOffset = hmac[hmac.length - 1] & 0x0f;
      const codeNum =
        ((hmac[dynOffset] & 0x7f) << 24) |
        ((hmac[dynOffset + 1] & 0xff) << 16) |
        ((hmac[dynOffset + 2] & 0xff) << 8) |
        (hmac[dynOffset + 3] & 0xff);
      const expected = String(codeNum % 1000000).padStart(6, '0');
      if (expected === String(token)) return true;
    }
    return false;
  }
}

export class ViesVatProvider {
  constructor(logger = console) {
    this._logger = logger;
  }

  async validateVatNumber(countryCode, vatNumber) {
    const res = await fetch('https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ countryCode, vatNumber }),
    });
    if (!res.ok) return { valid: false };
    return res.json();
  }

  async getVat(vatNumber) {
    const raw = String(vatNumber || '');
    const countryCode = raw.slice(0, 2).toUpperCase();
    const number = raw.slice(2);
    if (!/^[A-Z]{2}$/.test(countryCode)) {
      this._logger?.warn?.(`VAT number "${raw}" does not start with a valid 2-letter country code`);
      return null;
    }
    try {
      const res = await fetch('https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ countryCode, vatNumber: number }),
      });
      if (!res.ok) {
        this._logger?.error?.(`VIES request failed with HTTP ${res.status} for VAT ${raw}`);
        return null;
      }
      const body = await res.json();
      if (body && 'actionSucceed' in body) {
        const errCode = body.errorWrappers?.[0]?.error ?? 'UNKNOWN';
        this._logger?.warn?.(`VIES returned error "${errCode}" for VAT ${raw}`);
        return undefined;
      }
      if (!body?.valid) {
        return null;
      }
      return ViesVatProvider._toAddressType(body);
    } catch (error) {
      this._logger?.error?.(`VIES request error for VAT ${raw}:`, error);
      return null;
    }
  }

  static _toAddressType(data) {
    const lines = String(data.address || '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const lastLine = lines[lines.length - 1] ?? '';
    const match = lastLine.match(/^(\d[\d\s-]{2,9})\s+(.+)$/);
    const postalCode = match ? match[1].trim() : undefined;
    const city = match ? match[2].trim() : lastLine;
    return {
      name: data.name,
      address1: lines[0] ?? '',
      address2: lines.length > 2 ? lines.slice(1, -1).join(', ') : undefined,
      city,
      postalCode,
      country: data.countryCode,
    };
  }
}

export function parseGoogleLocation(body) {
  const results = body?.results;
  if (!Array.isArray(results) || results.length === 0) return null;
  const formattedAddress = results[0]?.formatted_address;
  let city;
  let state;
  for (const result of results) {
    for (const c of result.address_components ?? []) {
      if (!state && c.types.includes('administrative_area_level_1')) state = c.long_name;
      if (!city && (c.types.includes('locality') || c.types.includes('postal_town'))) {
        city = c.long_name;
      }
    }
    if (city && state) break;
  }
  if (!city) {
    for (const result of results) {
      const c = (result.address_components ?? []).find((x) =>
        x.types.includes('administrative_area_level_2'),
      );
      if (c) {
        city = c.long_name;
        break;
      }
    }
  }
  if (city) {
    city = city.replace(/\s*(Nagar\s*Nigam(\s*Area)?|Municipal\s*Corporation)\s*/gi, '').trim();
  }
  if (formattedAddress) {
    return { formattedAddress, city: city || '', state: state || '' };
  }
  return city && state ? { city, state } : null;
}

export class ReverseGeocoder {
  constructor(options) {
    this.options = options;
    this.inflight = new Map();
  }

  static cacheKey(lat, lng) {
    return `geo:v2:${lat.toFixed(3)}:${lng.toFixed(3)}`;
  }

  async reverse(lat, lng) {
    const key = ReverseGeocoder.cacheKey(lat, lng);
    const cache = this.options.cache?.();
    if (cache) {
      try {
        const hit = await cache.get(key, 'EvAppData');
        if (hit) return typeof hit === 'string' ? JSON.parse(hit) : hit;
      } catch {
        // ignore cache read error
      }
    }
    const pending = this.inflight.get(key);
    if (pending) return pending;

    const lookup = this._lookup(lat, lng).then(async (loc) => {
      if (loc && cache) {
        await cache.set(key, JSON.stringify(loc), 'EvAppData', 24 * 60 * 60).catch(() => {});
      }
      return loc;
    });
    this.inflight.set(key, lookup);
    try {
      return await lookup;
    } finally {
      this.inflight.delete(key);
    }
  }

  async _lookup(lat, lng) {
    const apiKey = this.options.apiKey?.()?.trim();
    if (!apiKey) return null;
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${encodeURIComponent(`${lat},${lng}`)}&key=${encodeURIComponent(apiKey)}`;
      const res = await (this.options.fetchFn || fetch)(url, {
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 1500),
      });
      if (!res.ok) return null;
      const body = await res.json();
      return body.status === 'OK' ? parseGoogleLocation(body) : null;
    } catch {
      return null;
    }
  }
}

class LiveSessionEmitter extends EventEmitter {
  emitSessionStart(payload) {
    this.emit('session_start', {
      ...payload,
      startTime:
        typeof payload.startTime === 'string'
          ? payload.startTime
          : payload.startTime?.toISOString?.() || new Date().toISOString(),
    });
  }
  emitSessionUpdate(payload) {
    this.emit('session_update', payload);
  }
  emitSessionEnd(payload) {
    this.emit('session_end', {
      ...payload,
      endTime:
        typeof payload.endTime === 'string'
          ? payload.endTime
          : payload.endTime?.toISOString?.() || new Date().toISOString(),
    });
  }
  emitStationStatusChange(payload) {
    this.emit('station_status_change', payload);
  }
  emitBookingCreated(payload) {
    this.emit('booking_created', payload);
  }
  emitOfferNotification(payload) {
    this.emit('offer_notification', payload);
  }
  emitOfferCreated(payload) {
    this.emit('offer_created', payload);
  }
  emitChargerDisconnected(payload) {
    this.emit('charger_disconnected', payload);
  }
  emitChargerConnected(payload) {
    this.emit('charger_connected', payload);
  }
}

export const liveSessionEmitter = new LiveSessionEmitter();
