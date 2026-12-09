import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { BLOCKED_STATUSES } from '../../config/authV1Constants.js';
import { getJwtSecret, getSecurityFlags } from '../../config/index.js';
import { query, queryOne, withTransaction } from '../../db/index.js';
import { createJakharModels, RepositoryStore } from '../../models/index.js';
import { clearSessionCache } from '../../middleware/authMiddleware.js';
import { generateOtp, hmacHex, safeEqualHex } from '../../utils/crypto.js';
import { sendOtp as sendEmailOtp } from '../../utils/email.js';
import { sendSms } from '../../utils/sms.js';

const OTP_COOLDOWN_MS = 30 * 1000;
const OTP_EXPIRY_MS = 5 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 3;
const OTP_MAX_SEND_PER_HOUR = 5;
const ADMIN_BLOCKED_ROLES = new Set([
  'admin',
  'superadmin',
  'super_admin',
  'manager',
  'staff',
  'station_owner',
  'sub_admin',
  'crm_user',
  'accountant',
  'technician',
]);

export function parseTestNumbersEnv(raw) {
  const map = new Map();
  if (!raw) return map;
  for (const pair of String(raw).split(',')) {
    const [num, code] = pair.split(':').map((s) => String(s || '').trim());
    if (num && code) map.set(num, code);
  }
  return map;
}

export class OtpError extends Error {
  constructor(message, statusCode = 400, code = 'OTP_ERROR', meta = {}) {
    super(message);
    this.name = 'OtpError';
    this.statusCode = statusCode;
    this.code = code;
    this.meta = meta;
  }
}

export function normalizeOtpIdentifier(type, rawValue) {
  const value = String(rawValue || '').trim();
  if (!value) return '';
  if (type === 'email') return value.toLowerCase();
  const digits = value.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  if (digits.length > 10) return digits.slice(-10);
  return digits || value;
}

export function getOtpHmacSecret() {
  return process.env.OTP_HMAC_SECRET || getJwtSecret();
}

export function hashOtpValue(identifier, otp) {
  return hmacHex(getOtpHmacSecret(), `${identifier}:${otp}`);
}

function isBlockedUserStatus(status) {
  if (!status) return false;
  const lower = String(status).toLowerCase();
  return BLOCKED_STATUSES.has(lower) || lower === 'deleted';
}

export class OtpService {
  constructor(deps = {}) {
    this.repos = deps.repos || new RepositoryStore(deps.logger || console);
    this.otpRepo = deps.otpRepo || this.repos.otpVerificationRepository;
    this.models = deps.models || createJakharModels(deps.logger || console);
    this.sendSmsFn = deps.sendSms || sendSms;
    this.sendEmailOtpFn = deps.sendEmailOtp || sendEmailOtp;
    this.logger = deps.logger || console;
  }

  _isTestBypass(identifier, otp) {
    const flags = getSecurityFlags();
    if (!flags.enableTestOtpBypass) return false;
    const testMap = parseTestNumbersEnv(process.env.AUTH_V1_TEST_NUMBERS);
    if (testMap.size === 0) return false;
    const raw = String(identifier || '').trim().toLowerCase();
    const norm = raw.includes('@') ? raw : normalizeOtpIdentifier('phone', raw);
    const expectedCode = testMap.get(norm);
    if (!expectedCode) return false;
    if (otp !== undefined && otp !== null && String(otp).trim() !== '') {
      return String(otp).trim() === expectedCode;
    }
    return true;
  }

  async sendOtp(options) {
    const {
      type = 'phone',
      value,
      purpose = 'login',
      userName = 'User',
      skipUserLookup = false,
      blockAdminRoles = true,
      tenantId = 1,
    } = options || {};

    const cleanType = String(type).toLowerCase() === 'email' ? 'email' : 'phone';
    const identifier = normalizeOtpIdentifier(cleanType, value);
    if (!identifier) {
      throw new OtpError(`Valid ${cleanType} is required`, 400, 'INVALID_INPUT');
    }

    if (cleanType === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)) {
      throw new OtpError('Invalid email format', 400, 'INVALID_EMAIL');
    }
    if (cleanType === 'phone' && !/^[6-9]\d{9}$/.test(identifier) && !this._isTestBypass(identifier)) {
      throw new OtpError('Invalid 10-digit Indian mobile number', 400, 'INVALID_PHONE');
    }

    let user = null;
    if (!skipUserLookup) {
      if (cleanType === 'email') {
        user = await queryOne(
          `SELECT * FROM "Users" WHERE LOWER("email") = LOWER($1) AND ("status" IS NULL OR LOWER("status") != 'deleted') LIMIT 1`,
          [identifier],
        );
      } else {
        user = await queryOne(
          `SELECT * FROM "Users"
           WHERE (regexp_replace(COALESCE("phone", ''), '\\D', '', 'g') LIKE '%' || $1 OR "phone" = $1)
             AND ("status" IS NULL OR LOWER("status") != 'deleted')
           ORDER BY "createdAt" DESC LIMIT 1`,
          [identifier],
        );
      }

      if (user) {
        if (isBlockedUserStatus(user.status)) {
          throw new OtpError('Your account is inactive or blocked.', 403, 'ACCOUNT_BLOCKED');
        }
        const role = String(user.role || '').toLowerCase();
        if (blockAdminRoles && ADMIN_BLOCKED_ROLES.has(role) && purpose === 'login') {
          throw new OtpError('Admins must login using email & password.', 403, 'ADMIN_OTP_BLOCKED');
        }
      }
    }

    // Cooldown & hourly rate limit checks
    const existing = await this.otpRepo.findActiveByValueAndType(tenantId, identifier, `${cleanType}:${purpose}`)
      || await this.otpRepo.findActiveByValueAndType(tenantId, identifier, cleanType);

    const now = Date.now();
    if (existing && existing.lastSentAt) {
      const elapsed = now - new Date(existing.lastSentAt).getTime();
      if (elapsed < OTP_COOLDOWN_MS) {
        const waitSec = Math.ceil((OTP_COOLDOWN_MS - elapsed) / 1000);
        throw new OtpError(
          `Please wait ${waitSec} seconds before requesting another OTP`,
          429,
          'OTP_COOLDOWN',
          { retryAfterSeconds: waitSec },
        );
      }
    }

    const oneHourAgo = new Date(now - 60 * 60 * 1000);
    const recentCount = await this.otpRepo.countAttemptsSince(tenantId, identifier, `${cleanType}:${purpose}`, oneHourAgo);
    if (recentCount >= OTP_MAX_SEND_PER_HOUR && !this._isTestBypass(identifier)) {
      throw new OtpError('Too many OTP requests. Please try again later.', 429, 'OTP_RATE_LIMITED');
    }

    const flags = getSecurityFlags();
    const testMap = flags.enableTestOtpBypass ? parseTestNumbersEnv(process.env.AUTH_V1_TEST_NUMBERS) : null;
    const bypassCode = testMap?.get(identifier);
    const isTestBypass = Boolean(bypassCode);
    const otp = isTestBypass ? bypassCode : generateOtp(6);
    const hash = hashOtpValue(identifier, otp);
    const expiresAt = new Date(now + OTP_EXPIRY_MS);

    await this.otpRepo.createOrUpdateOtpVerification(tenantId, {
      id: crypto.randomUUID(),
      type: `${cleanType}:${purpose}`,
      value: identifier,
      hash,
      expiresAt,
      attempts: 0,
      isVerified: false,
      isUsed: false,
      lastSentAt: new Date(now),
    });

    if (!isTestBypass) {
      if (cleanType === 'email') {
        await this.sendEmailOtpFn(identifier, otp, null, user?.name || userName);
      } else {
        const msg = `${otp} is your OTP for Jakhar's Power Point verification. Valid for 5 minutes. Do not share it with anyone.`;
        const smsRes = await this.sendSmsFn(identifier, msg);
        if (smsRes && smsRes.ErrorCode && smsRes.ErrorCode !== '000' && process.env.NODE_ENV === 'production') {
          throw new OtpError('Failed to deliver OTP SMS', 502, 'SMS_DELIVERY_FAILED');
        }
      }
    }

    const result = {
      sent: true,
      type: cleanType,
      value: identifier,
      expiresInSeconds: OTP_EXPIRY_MS / 1000,
    };
    if (flags.enableTestOtpBypass) {
      result.otp = otp;
    }
    return result;
  }

  async verifyOtp(options) {
    const {
      type = 'phone',
      value,
      otp,
      purpose = 'login',
      consume = true,
      tenantId = 1,
    } = options || {};

    const cleanType = String(type).toLowerCase() === 'email' ? 'email' : 'phone';
    const identifier = normalizeOtpIdentifier(cleanType, value);
    const cleanOtp = String(otp || '').trim();

    if (!identifier || !cleanOtp) {
      throw new OtpError('Identifier and OTP are required', 400, 'INVALID_INPUT');
    }

    if (this._isTestBypass(identifier, cleanOtp)) {
      return { verified: true, value: identifier, type: cleanType, bypassed: true };
    }

    const storedType = `${cleanType}:${purpose}`;
    let record = await this.otpRepo.findActiveByValueAndType(tenantId, identifier, storedType);
    if (!record) {
      record = await this.otpRepo.findActiveByValueAndType(tenantId, identifier, cleanType);
    }

    if (!record) {
      throw new OtpError('OTP not found or already used. Please request a new OTP.', 400, 'OTP_NOT_FOUND');
    }

    if (new Date(record.expiresAt).getTime() < Date.now()) {
      throw new OtpError('OTP has expired. Please request a new OTP.', 400, 'OTP_EXPIRED');
    }

    const attempts = Number(record.attempts || 0);
    if (attempts >= OTP_MAX_ATTEMPTS) {
      throw new OtpError('Maximum verification attempts exceeded. Please request a new OTP.', 429, 'OTP_MAX_ATTEMPTS');
    }

    const candidateHash = hashOtpValue(identifier, cleanOtp);
    const matches = safeEqualHex(record.hash, candidateHash) || record.hash === cleanOtp;

    if (!matches) {
      await this.otpRepo.updateByPk(record.id, { attempts: attempts + 1 });
      const remaining = Math.max(0, OTP_MAX_ATTEMPTS - (attempts + 1));
      throw new OtpError(`Invalid OTP. ${remaining} attempt(s) remaining.`, 400, 'INVALID_OTP', {
        attemptsRemaining: remaining,
      });
    }

    await this.otpRepo.updateByPk(record.id, {
      isVerified: true,
      isUsed: Boolean(consume),
      verifiedAt: new Date(),
    });

    return { verified: true, value: identifier, type: cleanType, recordId: record.id };
  }

  async issueLoginTokensForPhone(phone, reqMeta = {}) {
    const identifier = normalizeOtpIdentifier('phone', phone);
    const user = await queryOne(
      `SELECT * FROM "Users"
       WHERE (regexp_replace(COALESCE("phone", ''), '\\D', '', 'g') LIKE '%' || $1 OR "phone" = $1)
         AND ("status" IS NULL OR LOWER("status") != 'deleted')
       ORDER BY "createdAt" DESC LIMIT 1`,
      [identifier],
    );
    if (!user) {
      throw new OtpError('User not found', 404, 'USER_NOT_FOUND');
    }
    if (isBlockedUserStatus(user.status)) {
      throw new OtpError('Account is inactive or blocked', 403, 'ACCOUNT_BLOCKED');
    }

    const sessionId = crypto.randomUUID();
    const secret = getJwtSecret();
    const token = jwt.sign(
      {
        id: user.id,
        email: user.email,
        phone: user.phone,
        role: user.role,
        sessionId,
      },
      secret,
      { expiresIn: '30d' },
    );

    await this.models.LoginSession.create({
      id: sessionId,
      userId: user.id,
      token,
      ipAddress: reqMeta.ipAddress || null,
      userAgent: reqMeta.userAgent || null,
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      isActive: true,
    }).catch(() => {});

    clearSessionCache(user.id);
    const { passwordHash: _ph, mpinHash: _mh, pin: _p, ...safeUser } = user;
    return { token, sessionId, user: safeUser };
  }

  async hashPassword(password) {
    return bcrypt.hash(String(password), 10);
  }

  async resetPasswordWithVerifiedOtp(email, otp, newPassword) {
    await this.verifyOtp({ type: 'email', value: email, otp, purpose: 'password_reset', consume: true });
    const passwordHash = await this.hashPassword(newPassword);
    const updated = await withTransaction(async (tx) => {
      const user = await queryOne(
        `SELECT * FROM "Users" WHERE LOWER("email") = LOWER($1) AND ("status" IS NULL OR LOWER("status") != 'deleted') LIMIT 1`,
        [email],
        tx,
      );
      if (!user) throw new OtpError('User not found', 404, 'USER_NOT_FOUND');
      await query(
        `UPDATE "Users" SET "passwordHash" = $1, "updatedAt" = NOW() WHERE "id" = $2`,
        [passwordHash, user.id],
        tx,
      );
      await query(`UPDATE "LoginSessions" SET "isActive" = false WHERE "userId" = $1`, [user.id], tx).catch(() => {});
      return user;
    });
    clearSessionCache(updated.id);
    return { updated: true, userId: updated.id };
  }
}

export default OtpService;
