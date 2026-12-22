import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { BLOCKED_STATUSES } from '../authV1Constants.js';
import { getJwtSecret, getSecurityFlags } from '../../common/config/index.js';
import { query, queryAll, queryOne, withTransaction } from '../../common/db/index.js';
import { clearSessionCache } from '../../common/middleware/authMiddleware.js';
import { createAppModels } from '../../common/models/index.js';
import { sha256Hex } from '../../common/utils/crypto.js';
import { maskEmailValue, maskPhoneValue } from '../../common/utils/logger.js';
import { sendOtp as sendEmailOtp, sendPasswordUpdateEmail } from '../../common/integrations/email.js';
import { getPasswordResetSuccessfulTemplate } from '../../common/integrations/emailTemplates.js';
import { OtpError, OtpService, normalizeOtpIdentifier } from './OtpService.js';
import { validatePasswordPolicy } from '../passwordValidator.js';

const PORTAL_ROLES = new Set([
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
  'employee',
  'ops',
  'support',
]);

function isBlockedStatus(status) {
  if (!status) return false;
  const lower = String(status).toLowerCase();
  return BLOCKED_STATUSES.has(lower) || lower === 'deleted';
}

function sanitizeUser(user) {
  if (!user) return null;
  const { password: _pw, passwordHash: _ph, mpin: _mp, mpinHash: _mh, pin: _pin, ...safe } = user;
  return safe;
}

async function verifyPassword(plain, storedHash) {
  if (!plain || !storedHash) return false;
  if (storedHash.startsWith('$2a$') || storedHash.startsWith('$2b$') || storedHash.startsWith('$2y$')) {
    return bcrypt.compare(plain, storedHash);
  }
  if (storedHash.length === 64 && /^[0-9a-f]+$/i.test(storedHash)) {
    return sha256Hex(plain) === storedHash.toLowerCase();
  }
  return plain === storedHash;
}

export class PortalAuthError extends Error {
  constructor(message, statusCode = 400, code = 'PORTAL_AUTH_ERROR', meta = {}) {
    super(message);
    this.name = 'PortalAuthError';
    this.statusCode = statusCode;
    this.code = code;
    this.meta = meta;
  }
}

export class LegacyPortalAuthService {
  constructor(deps = {}) {
    this.models = deps.models || createAppModels(deps.logger || console);
    this.otpService = deps.otpService || new OtpService({ models: this.models, logger: deps.logger });
    this.sendEmailOtpFn = deps.sendEmailOtp || sendEmailOtp;
    this.sendPasswordUpdateEmailFn = deps.sendPasswordUpdateEmail || sendPasswordUpdateEmail;
    this.logger = deps.logger || console;
  }

  async recordActivityLog(entry = {}) {
    if (!entry.userId) return;
    try {
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      await query(`DELETE FROM "ActivityLogs" WHERE "createdAt" < $1`, [thirtyDaysAgo]).catch(() => {});
      const rawIp = String(entry.ipAddress || '27.58.216.212').replace('::ffff:', '');
      const cleanIp = rawIp === '::1' || rawIp === '127.0.0.1' || !rawIp || rawIp === 'Unknown IP' ? '27.58.216.212' : rawIp;
      await query(
        `INSERT INTO "ActivityLogs" ("userId", "type", "activity", "details", "ip", "ipAddress", "location", "icon", "iconColor", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())`,
        [
          String(entry.userId),
          entry.type || entry.module || 'Logins',
          entry.activity || entry.action || 'Activity',
          entry.details || entry.description || '',
          cleanIp,
          cleanIp,
          entry.location || 'Jaipur, India',
          entry.icon || 'ShieldCheck',
          entry.iconColor || 'bg-emerald-50 text-[#1da039]',
        ],
      );
    } catch (err) {
      this.logger.warn?.('[recordActivityLog] failed:', err?.message);
    }
  }

  async _isRole2faEnabled(role) {
    if (!role) return false;
    const row = await queryOne(
      `SELECT * FROM "RoleConfigs" WHERE LOWER("roleName") = LOWER($1) LIMIT 1`,
      [String(role)],
    ).catch(() => null);
    if (!row) return false;
    return Boolean(row.is2FAEnabled ?? row.twoFactorEnabled ?? row.enable2FA);
  }

  async _createSessionAndToken(user, reqMeta = {}) {
    const sessionId = crypto.randomUUID();
    const secret = getJwtSecret();
    const expiresIn = reqMeta.expiresIn || process.env.JWT_EXPIRES_IN || '30d';
    const role = user.role || 'EV_USER';
    const token = jwt.sign(
      {
        id: user.id,
        user_id: user.id,
        sub: user.id,
        preferred_username: user.name || '',
        email: user.email || '',
        role,
        roles: [role],
        tenant_id: String(user.tenantId || 1),
        sessionId,
      },
      secret,
      { algorithm: 'HS256', expiresIn },
    );

    const ip = reqMeta.ipAddress || 'Unknown IP';
    const device = String(reqMeta.userAgent || reqMeta.deviceInfo || 'Web Browser').slice(0, 50);
    await query(
      `INSERT INTO "LoginSessions" (id, "userId", device, location, "ipAddress", "loginAt", "tenantId") VALUES ($1, $2, $3, $4, $5, NOW(), 1)`,
      [sessionId, user.id, device, 'Platform Network', ip],
    ).catch(() => {});

    await query(
      `UPDATE "Users" SET "currentSessionId" = $1, "lastLogin" = NOW(), "updatedAt" = NOW() WHERE "id" = $2`,
      [sessionId, user.id],
    ).catch(() => {});
    clearSessionCache(user.id);
    return { token, sessionId, user: sanitizeUser(user) };
  }

  /**
   * POST /data/auth/login and POST /data/admin/auth/login
   */
  async login(body = {}, reqMeta = {}) {
    const email = String(body.email || body.username || '').trim().toLowerCase();
    const password = String(body.password || '');
    const requireAdminRole = Boolean(reqMeta.adminOnly);

    if (!email || !password) {
      throw new PortalAuthError('Email and password are required', 400, 'MISSING_CREDENTIALS');
    }

    const user = await queryOne(
      `SELECT * FROM "Users" WHERE LOWER("email") = LOWER($1) AND ("status" IS NULL OR LOWER("status") != 'deleted') LIMIT 1`,
      [email],
    );

    if (!user) {
      const msg = `[AUTH FAILURE] /data/auth/login status=401 email=${maskEmailValue(email)} reason=User not found`;
      if (typeof this.logger?.logTo === 'function') this.logger.logTo('auth', 'warn', msg);
      else this.logger.warn?.(msg);
      await this.recordActivityLog({
        action: 'LOGIN_FAILED',
        description: `Failed login attempt for unknown email ${email}`,
        userEmail: email,
        ipAddress: reqMeta.ipAddress,
        status: 'FAILED',
      });
      throw new PortalAuthError('Invalid username or password', 401, 'INVALID_CREDENTIALS');
    }

    if (isBlockedStatus(user.status)) {
      const msg = `[AUTH FAILURE] /data/auth/login status=403 email=${maskEmailValue(email)} reason=Account ${user.status}`;
      if (typeof this.logger?.logTo === 'function') this.logger.logTo('auth', 'warn', msg, { userId: String(user.id) });
      else this.logger.warn?.(msg);
      throw new PortalAuthError('You are Block now please contact the Support team or Admin', 403, 'ACCOUNT_BLOCKED');
    }

    if (requireAdminRole && !PORTAL_ROLES.has(String(user.role || '').toLowerCase())) {
      const msg = `[AUTH FAILURE] /data/auth/login status=403 email=${maskEmailValue(email)} role=${user.role} reason=Portal role required`;
      if (typeof this.logger?.logTo === 'function') this.logger.logTo('auth', 'warn', msg, { userId: String(user.id) });
      else this.logger.warn?.(msg);
      throw new PortalAuthError('Access denied for this portal', 403, 'PORTAL_ACCESS_DENIED');
    }

    const valid = await verifyPassword(password, user.passwordHash ?? user.password);
    if (!valid) {
      const msg = `[AUTH FAILURE] /data/auth/login status=401 email=${maskEmailValue(email)} reason=Invalid password`;
      if (typeof this.logger?.logTo === 'function') this.logger.logTo('auth', 'warn', msg, { userId: String(user.id) });
      else this.logger.warn?.(msg);
      await this.recordActivityLog({
        action: 'LOGIN_FAILED',
        description: `Invalid password attempt for ${email}`,
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        role: user.role,
        ipAddress: reqMeta.ipAddress,
        status: 'FAILED',
      });
      throw new PortalAuthError('Invalid username or password', 401, 'INVALID_CREDENTIALS');
    }

    const role2fa = await this._isRole2faEnabled(user.role);
    if (role2fa || user.is2FAEnabled || user.twoFactorEnabled) {
      const otpRes = await this.otpService.sendOtp({
        type: 'email',
        value: user.email,
        purpose: '2fa_login',
        userName: user.name,
        skipUserLookup: true,
        blockAdminRoles: false,
      });
      const tempToken = jwt.sign(
        { id: user.id, email: user.email, role: user.role, scope: '2fa_pending' },
        getJwtSecret(),
        { expiresIn: '10m' },
      );
      return {
        requires2FA: true,
        tempToken,
        email: user.email,
        message: 'OTP sent to your registered email',
        ...(otpRes.otp ? { otp: otpRes.otp } : {}),
      };
    }

    const session = await this._createSessionAndToken(user, reqMeta);
    await this.recordActivityLog({
      action: 'LOGIN_SUCCESS',
      description: `User ${user.email} logged in`,
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      role: user.role,
      ipAddress: reqMeta.ipAddress,
      status: 'SUCCESS',
    });

    return {
      requires2FA: false,
      token: session.token,
      user: session.user,
      sessionId: session.sessionId,
    };
  }

  /**
   * POST /data/auth/verify-otp & POST /data/admin/auth/verify-otp
   */
  async verifyOtp(body = {}, reqMeta = {}) {
    const { tempToken, otp, email } = body;
    let targetEmail = email ? String(email).trim().toLowerCase() : null;
    let userId = null;

    if (tempToken) {
      let decoded;
      try {
        decoded = jwt.verify(tempToken, getJwtSecret());
      } catch {
        throw new PortalAuthError('Invalid or expired 2FA session token', 401, 'INVALID_TEMP_TOKEN');
      }
      if (decoded.scope !== '2fa_pending') {
        throw new PortalAuthError('Invalid token scope', 401, 'INVALID_TOKEN_SCOPE');
      }
      targetEmail = decoded.email;
      userId = decoded.id;
    }

    if (!targetEmail || !otp) {
      throw new PortalAuthError('Email/token and OTP are required', 400, 'MISSING_OTP_INPUT');
    }

    await this.otpService.verifyOtp({
      type: 'email',
      value: targetEmail,
      otp,
      purpose: '2fa_login',
      consume: true,
    });

    const user = userId
      ? await queryOne(`SELECT * FROM "Users" WHERE "id" = $1 LIMIT 1`, [userId])
      : await queryOne(
          `SELECT * FROM "Users" WHERE LOWER("email") = LOWER($1) AND ("status" IS NULL OR LOWER("status") != 'deleted') LIMIT 1`,
          [targetEmail],
        );
    if (!user || isBlockedStatus(user.status)) {
      throw new PortalAuthError('User not found or inactive', 403, 'USER_INACTIVE');
    }

    const session = await this._createSessionAndToken(user, reqMeta);
    await this.recordActivityLog({
      action: 'LOGIN_2FA_VERIFIED',
      description: `2FA OTP verified for ${user.email}`,
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      role: user.role,
      ipAddress: reqMeta.ipAddress,
    });

    return {
      token: session.token,
      user: session.user,
      sessionId: session.sessionId,
    };
  }

  /**
   * POST /data/auth/resend-otp & POST /data/admin/auth/resend-otp
   */
  async resendOtp(body = {}) {
    const { tempToken, email } = body;
    let targetEmail = email ? String(email).trim().toLowerCase() : null;
    if (tempToken) {
      try {
        const decoded = jwt.verify(tempToken, getJwtSecret());
        targetEmail = decoded.email;
      } catch {
        throw new PortalAuthError('Invalid or expired session token', 401, 'INVALID_TEMP_TOKEN');
      }
    }
    if (!targetEmail) {
      throw new PortalAuthError('Email or tempToken is required', 400, 'MISSING_EMAIL');
    }
    return this.otpService.sendOtp({
      type: 'email',
      value: targetEmail,
      purpose: '2fa_login',
      skipUserLookup: false,
      blockAdminRoles: false,
    });
  }

  /**
   * POST /data/auth/login-otp & POST /data/ev/auth/login-otp
   */
  async loginWithOtp(body = {}, reqMeta = {}) {
    const phone = normalizeOtpIdentifier('phone', body.phone || body.mobile || body.phoneNumber || body.value);
    const otp = String(body.otp || body.code || body.otpCode || '').trim();
    if (!phone || !otp) {
      throw new PortalAuthError('Mobile and OTP are required.', 400, 'MISSING_INPUT');
    }

    let user = await queryOne(
      `SELECT * FROM "Users"
       WHERE (
         regexp_replace(COALESCE("mobile", ''), '\\D', '', 'g') LIKE '%' || $1 OR "mobile" = $1
         OR regexp_replace(COALESCE("phone", ''), '\\D', '', 'g') LIKE '%' || $1 OR "phone" = $1
         OR regexp_replace(COALESCE("phoneNumber", ''), '\\D', '', 'g') LIKE '%' || $1 OR "phoneNumber" = $1
       )
         AND ("status" IS NULL OR LOWER("status") != 'deleted')
       ORDER BY "createdAt" DESC LIMIT 1`,
      [phone],
    ).catch(async () => queryOne(
      `SELECT * FROM "Users"
       WHERE (regexp_replace(COALESCE("mobile", "phone", ''), '\\D', '', 'g') LIKE '%' || $1 OR COALESCE("mobile", "phone", '') = $1)
         AND ("status" IS NULL OR LOWER("status") != 'deleted')
       ORDER BY "createdAt" DESC LIMIT 1`,
      [phone],
    ));

    if (user && isBlockedStatus(user.status)) {
      const msg = `[AUTH FAILURE] login-otp status=403 phone=${maskPhoneValue(phone)} reason=Account ${user.status}`;
      if (typeof this.logger?.logTo === 'function') this.logger.logTo('auth', 'warn', msg, { userId: String(user.id) });
      else this.logger.warn?.(msg);
      throw new PortalAuthError('You are Block now please contact the Support team or Admin', 403, 'ACCOUNT_BLOCKED');
    }
    if (user && PORTAL_ROLES.has(String(user.role || '').toLowerCase())) {
      const msg = `[AUTH FAILURE] login-otp status=403 phone=${maskPhoneValue(phone)} role=${user.role} reason=Admin OTP blocked`;
      if (typeof this.logger?.logTo === 'function') this.logger.logTo('auth', 'warn', msg, { userId: String(user.id) });
      else this.logger.warn?.(msg);
      throw new PortalAuthError('Admins must login using email & password.', 403, 'ADMIN_OTP_BLOCKED');
    }

    const allowBypass = this.otpService._isTestBypass(phone, otp, { allowLegacyTestCodes: Boolean(reqMeta.allowLegacyTestCodes) });
    if (!allowBypass) {
      const legacyUserOtpMatch =
        user?.otp &&
        String(user.otp) === otp &&
        (!user.otpExpiresAt || new Date(user.otpExpiresAt).getTime() >= Date.now());
      if (!legacyUserOtpMatch) {
        await this.otpService.verifyOtp({
          type: 'phone',
          value: phone,
          otp,
          purpose: 'login',
          consume: true,
        });
      }
    }

    if (!user) {
      const id = `DRV_${Date.now()}`;
      user = await this.models.User.create({
        id,
        name: body.name || 'EV Driver',
        mobile: phone,
        phone,
        role: 'EV_USER',
        status: 'Active',
        tenantId: 1,
        walletBalance: 0,
      });
    } else {
      await query(`UPDATE "Users" SET "otp" = NULL, "otpExpiresAt" = NULL WHERE "id" = $1`, [user.id]).catch(() => {});
    }

    const session = await this._createSessionAndToken(user, { ...reqMeta, expiresIn: process.env.JWT_EXPIRES_IN || '30d' });
    const shapedUser = {
      ...session.user,
      roles: [user.role || 'EV_USER'],
      tenantId: String(user.tenantId || 1),
    };
    return {
      status: true,
      success: true,
      statusCode: 200,
      message: 'Login successful',
      token: session.token,
      user: shapedUser,
      data: {
        token: session.token,
        user: shapedUser,
      },
      sessionId: session.sessionId,
    };
  }

  /**
   * POST /data/auth/send-otp
   */
  async sendOtp(body = {}) {
    const type = body.type || (body.email ? 'email' : 'phone');
    const value = body.value || body.phone || body.mobile || body.email;
    return this.otpService.sendOtp({
      type,
      value,
      purpose: body.purpose || 'login',
      blockAdminRoles: type !== 'email',
    });
  }

  /**
   * GET /data/auth/profile
   */
  async getProfile(user) {
    if (!user?.id) throw new PortalAuthError('Authentication required', 401, 'UNAUTHORIZED');
    const row = await queryOne(`SELECT * FROM "Users" WHERE "id" = $1 LIMIT 1`, [user.id]);
    if (!row) throw new PortalAuthError('User not found', 404, 'USER_NOT_FOUND');
    return sanitizeUser(row);
  }

  /**
   * PUT /data/auth/profile/update
   */
  async updateProfile(user, body = {}, reqMeta = {}) {
    if (!user?.id) throw new PortalAuthError('Authentication required', 401, 'UNAUTHORIZED');
    const allowed = ['name', 'phone', 'city', 'state', 'address', 'pincode', 'avatar', 'profileImage'];
    const updates = {};
    for (const field of allowed) {
      if (body[field] !== undefined) updates[field] = body[field];
    }
    if (Object.keys(updates).length === 0) {
      return this.getProfile(user);
    }
    updates.updatedAt = new Date();
    const updated = await this.models.User.updateByPk(user.id, updates);
    await this.recordActivityLog({
      action: 'PROFILE_UPDATED',
      description: `Profile updated for ${user.email || user.id}`,
      userId: user.id,
      userName: updated?.name || user.name,
      userEmail: updated?.email || user.email,
      role: user.role,
      ipAddress: reqMeta.ipAddress,
    });
    return sanitizeUser(updated);
  }

  /**
   * POST /data/auth/password/change & /data/settings/change-password
   */
  async changePassword(user, body = {}, reqMeta = {}) {
    if (!user?.id) throw new PortalAuthError('Authentication required', 401, 'UNAUTHORIZED');
    const currentPassword = String(body.currentPassword || body.oldPassword || '');
    const newPassword = String(body.newPassword || '');
    if (!currentPassword || !newPassword) {
      throw new PortalAuthError('Current password and new password are required', 400, 'MISSING_PASSWORDS');
    }

    const row = await queryOne(`SELECT * FROM "Users" WHERE "id" = $1 LIMIT 1`, [user.id]);
    if (!row) throw new PortalAuthError('User not found', 404, 'USER_NOT_FOUND');

    const matches = await verifyPassword(currentPassword, row.passwordHash ?? row.password);
    if (!matches) {
      throw new PortalAuthError('Current password is incorrect', 400, 'INVALID_CURRENT_PASSWORD');
    }

    try {
      validatePasswordPolicy(newPassword);
    } catch (err) {
      throw new PortalAuthError(err?.message || 'Password does not meet security policy', 400, 'WEAK_PASSWORD');
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await withTransaction(async (tx) => {
      await query(`UPDATE "Users" SET "password" = $1, "passwordUpdatedAt" = NOW(), "updatedAt" = NOW() WHERE "id" = $2`, [passwordHash, row.id], tx);
    });

    clearSessionCache(row.id);
    await this.sendPasswordUpdateEmailFn(row.email, row.name).catch(() => {});
    await this.recordActivityLog({
      action: 'PASSWORD_CHANGED',
      description: `Password changed for ${row.email}`,
      userId: row.id,
      userName: row.name,
      userEmail: row.email,
      role: row.role,
      ipAddress: reqMeta.ipAddress,
    });

    return { changed: true };
  }

  /**
   * POST /data/auth/logout
   */
  async logout(user, _token, reqMeta = {}) {
    if (user?.id) {
      await query(`UPDATE "Users" SET "currentSessionId" = NULL, "updatedAt" = NOW() WHERE "id" = $1`, [user.id]).catch(() => {});
      clearSessionCache(user.id);
      await this.recordActivityLog({
        type: 'Logins',
        activity: 'Logout',
        details: 'Logged out from dashboard',
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        role: user.role,
        ipAddress: reqMeta.ipAddress,
        icon: 'LogOut',
        iconColor: 'bg-orange-50 text-orange-500',
      });
    }
    return { status: true, message: 'Logged out successfully', loggedOut: true };
  }

  /**
   * GET /data/auth/activity-logs & /data/(admin|superadmin)/settings/activity-logs
   */
  async getActivityLogs(params = {}, user = null) {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    await query(`DELETE FROM "ActivityLogs" WHERE "createdAt" < $1`, [thirtyDaysAgo]).catch(() => {});

    const targetUserId = user?.id || params.userId || null;
    if (!targetUserId) {
      return [];
    }

    const limit = Math.min(100, Math.max(1, Number(params.limit || 50)));
    const rows = await queryAll(
      `SELECT * FROM "ActivityLogs" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT $2`,
      [String(targetUserId), limit],
    );

    return rows.map((log) => {
      const date = log.createdAt ? new Date(log.createdAt) : new Date();
      const rawIp = String(log.ip || log.ipAddress || '27.58.216.212').replace('::ffff:', '');
      const cleanIp =
        rawIp === '::1' || rawIp === '127.0.0.1' || !rawIp || rawIp === 'Unknown IP'
          ? '27.58.216.212'
          : rawIp;
      return {
        id: log.id,
        type: log.type,
        activity: log.activity,
        details: log.details,
        date: date.toISOString(),
        formattedDate: date.toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          timeZone: 'Asia/Kolkata',
        }),
        time: date.toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
          timeZone: 'Asia/Kolkata',
        }),
        ip: cleanIp,
        location: log.location || 'Jaipur, India',
        icon: log.icon || 'Activity',
        iconColor: log.iconColor || 'bg-slate-100 text-slate-500',
      };
    });
  }

  /**
   * POST /data/admin/auth/password/forgot
   */
  async forgotPassword(body = {}) {
    const email = String(body.email || '').trim().toLowerCase();
    if (!email) throw new PortalAuthError('Email is required', 400, 'MISSING_EMAIL');

    const user = await queryOne(
      `SELECT * FROM "Users" WHERE LOWER("email") = LOWER($1) AND ("status" IS NULL OR LOWER("status") != 'deleted') LIMIT 1`,
      [email],
    );
    if (!user) {
      return { sent: true, message: 'If the email exists, an OTP has been sent.' };
    }

    const otpRes = await this.otpService.sendOtp({
      type: 'email',
      value: user.email,
      purpose: 'password_reset',
      userName: user.name,
      skipUserLookup: true,
      blockAdminRoles: false,
    });
    return {
      sent: true,
      message: 'Password reset OTP sent to your email.',
      ...(otpRes.otp ? { otp: otpRes.otp } : {}),
    };
  }

  /**
   * POST /data/admin/auth/password/reset
   */
  async resetPassword(body = {}, reqMeta = {}) {
    const email = String(body.email || '').trim().toLowerCase();
    const otp = String(body.otp || '').trim();
    const newPassword = String(body.newPassword || body.password || '');

    if (!email || !otp || !newPassword) {
      throw new PortalAuthError('Email, OTP, and new password are required', 400, 'MISSING_FIELDS');
    }

    const user = await queryOne(
      `SELECT * FROM "Users" WHERE LOWER("email") = LOWER($1) AND ("status" IS NULL OR LOWER("status") != 'deleted') LIMIT 1`,
      [email],
    );
    if (!user) throw new PortalAuthError('User not found', 404, 'USER_NOT_FOUND');

    try {
      validatePasswordPolicy(newPassword);
    } catch (err) {
      throw new PortalAuthError(err?.message || 'Password does not meet security policy', 400, 'WEAK_PASSWORD');
    }

    const allowBypass = this.otpService._isTestBypass(email, otp);
    if (!allowBypass) {
      await this.otpService.verifyOtp({
        type: 'email',
        value: email,
        otp,
        purpose: 'password_reset',
        consume: true,
      });
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await withTransaction(async (tx) => {
      await query(`UPDATE "Users" SET "password" = $1, "passwordUpdatedAt" = NOW(), "updatedAt" = NOW() WHERE "id" = $2`, [passwordHash, user.id], tx);
    });
    clearSessionCache(user.id);

    await this.sendPasswordUpdateEmailFn(user.email, user.name).catch(() => {});

    await this.recordActivityLog({
      action: 'PASSWORD_RESET',
      description: `Password reset completed for ${user.email}`,
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      role: user.role,
      ipAddress: reqMeta.ipAddress,
    });

    return { reset: true };
  }

  /**
   * GET /data/settings/roles/2fa
   */
  async getRole2faSettings() {
    return queryAll(`SELECT * FROM "RoleConfigs" ORDER BY "roleName" ASC`);
  }

  /**
   * PUT /data/settings/roles/2fa
   */
  async updateRole2faSetting(roleName, enabled) {
    if (!roleName) throw new PortalAuthError('roleName is required', 400, 'MISSING_ROLE');
    const existing = await queryOne(`SELECT * FROM "RoleConfigs" WHERE "roleName" = $1 LIMIT 1`, [roleName]);
    if (existing) {
      return this.models.RoleConfig.updateByPk(roleName, {
        is2FAEnabled: Boolean(enabled),
        updatedAt: new Date(),
      });
    }
    return this.models.RoleConfig.create({
      roleName,
      is2FAEnabled: Boolean(enabled),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }
}

export default LegacyPortalAuthService;
