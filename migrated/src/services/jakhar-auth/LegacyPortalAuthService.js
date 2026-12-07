import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { BLOCKED_STATUSES } from '../../config/authV1Constants.js';
import { getJwtSecret, getSecurityFlags } from '../../config/index.js';
import { query, queryAll, queryOne, withTransaction } from '../../db/index.js';
import { clearSessionCache } from '../../middleware/authMiddleware.js';
import { createJakharModels } from '../../models/index.js';
import { sha256Hex } from '../../utils/crypto.js';
import { sendOtp as sendEmailOtp, sendPasswordUpdateEmail } from '../../utils/email.js';
import { getPasswordResetSuccessfulTemplate } from '../../utils/emailTemplates.js';
import { OtpError, OtpService, normalizeOtpIdentifier } from './OtpService.js';
import { validatePasswordPolicy } from './passwordValidator.js';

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
  const { passwordHash: _ph, mpinHash: _mh, pin: _pin, ...safe } = user;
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
    this.models = deps.models || createJakharModels(deps.logger || console);
    this.otpService = deps.otpService || new OtpService({ models: this.models, logger: deps.logger });
    this.sendEmailOtpFn = deps.sendEmailOtp || sendEmailOtp;
    this.sendPasswordUpdateEmailFn = deps.sendPasswordUpdateEmail || sendPasswordUpdateEmail;
    this.logger = deps.logger || console;
  }

  async recordActivityLog(entry = {}) {
    try {
      await this.models.ActivityLog.create({
        id: crypto.randomUUID(),
        action: entry.action || 'UNKNOWN',
        description: entry.description || '',
        module: entry.module || 'AUTH',
        userId: entry.userId || null,
        userName: entry.userName || null,
        userEmail: entry.userEmail || null,
        role: entry.role || null,
        targetId: entry.targetId || null,
        targetType: entry.targetType || null,
        ipAddress: entry.ipAddress || null,
        status: entry.status || 'SUCCESS',
        metadata: entry.metadata || null,
        createdAt: new Date(),
      });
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
    return Boolean(row.twoFactorEnabled ?? row.enable2FA ?? row.is2faEnabled);
  }

  async _createSessionAndToken(user, reqMeta = {}) {
    const sessionId = crypto.randomUUID();
    const secret = getJwtSecret();
    const expiresIn = reqMeta.expiresIn || '24h';
    const token = jwt.sign(
      {
        id: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
        sessionId,
      },
      secret,
      { expiresIn },
    );

    const ttlMs = 24 * 60 * 60 * 1000;
    await this.models.LoginSession.create({
      id: sessionId,
      userId: user.id,
      token,
      ipAddress: reqMeta.ipAddress || null,
      userAgent: reqMeta.userAgent || null,
      deviceInfo: reqMeta.deviceInfo || null,
      expiresAt: new Date(Date.now() + ttlMs),
      isActive: true,
    }).catch(() => {});

    await query(`UPDATE "Users" SET "lastLoginAt" = NOW() WHERE "id" = $1`, [user.id]).catch(() => {});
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
      await this.recordActivityLog({
        action: 'LOGIN_FAILED',
        description: `Failed login attempt for unknown email ${email}`,
        userEmail: email,
        ipAddress: reqMeta.ipAddress,
        status: 'FAILED',
      });
      throw new PortalAuthError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    if (isBlockedStatus(user.status)) {
      throw new PortalAuthError('Your account is inactive or blocked', 403, 'ACCOUNT_BLOCKED');
    }

    if (requireAdminRole && !PORTAL_ROLES.has(String(user.role || '').toLowerCase())) {
      throw new PortalAuthError('Access denied for this portal', 403, 'PORTAL_ACCESS_DENIED');
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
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
      throw new PortalAuthError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    const role2fa = await this._isRole2faEnabled(user.role);
    if (role2fa || user.twoFactorEnabled) {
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
    const phone = normalizeOtpIdentifier('phone', body.phone || body.mobile || body.value);
    const otp = String(body.otp || '').trim();
    if (!phone || !otp) {
      throw new PortalAuthError('Phone and OTP are required', 400, 'MISSING_INPUT');
    }

    const flags = getSecurityFlags();
    const allowBypass = flags.enableTestOtpBypass && otp === '123456';
    if (!allowBypass) {
      await this.otpService.verifyOtp({
        type: 'phone',
        value: phone,
        otp,
        purpose: 'login',
        consume: true,
      });
    }

    let user = await queryOne(
      `SELECT * FROM "Users"
       WHERE (regexp_replace(COALESCE("phone", ''), '\\D', '', 'g') LIKE '%' || $1 OR "phone" = $1)
         AND ("status" IS NULL OR LOWER("status") != 'deleted')
       ORDER BY "createdAt" DESC LIMIT 1`,
      [phone],
    );

    if (!user) {
      const id = crypto.randomUUID();
      user = await this.models.User.create({
        id,
        name: body.name || `EV User ${phone.slice(-4)}`,
        phone,
        email: body.email || `ev_${phone}@phone-login.invalid`,
        role: 'ev_driver',
        status: 'Active',
        walletBalance: 0,
      });
    } else if (isBlockedStatus(user.status)) {
      throw new PortalAuthError('Account is inactive or blocked', 403, 'ACCOUNT_BLOCKED');
    } else if (PORTAL_ROLES.has(String(user.role || '').toLowerCase())) {
      throw new PortalAuthError('Admins must login using email & password.', 403, 'ADMIN_OTP_BLOCKED');
    }

    const session = await this._createSessionAndToken(user, { ...reqMeta, expiresIn: '30d' });
    return {
      token: session.token,
      user: session.user,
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

    const matches = await verifyPassword(currentPassword, row.passwordHash);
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
      await query(`UPDATE "Users" SET "passwordHash" = $1, "updatedAt" = NOW() WHERE "id" = $2`, [passwordHash, row.id], tx);
      await query(
        `UPDATE "LoginSessions" SET "isActive" = false WHERE "userId" = $1`,
        [row.id],
        tx,
      ).catch(() => {});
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
  async logout(user, token, reqMeta = {}) {
    if (user?.id) {
      if (user.sessionId) {
        await query(`UPDATE "LoginSessions" SET "isActive" = false WHERE "id" = $1`, [user.sessionId]).catch(() => {});
      } else if (token) {
        await query(`UPDATE "LoginSessions" SET "isActive" = false WHERE "userId" = $1 AND "token" = $2`, [user.id, token]).catch(() => {});
      }
      clearSessionCache(user.id);
      await this.recordActivityLog({
        action: 'LOGOUT',
        description: `User ${user.email || user.id} logged out`,
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        role: user.role,
        ipAddress: reqMeta.ipAddress,
      });
    }
    return { loggedOut: true };
  }

  /**
   * GET /data/auth/activity-logs
   */
  async getActivityLogs(params = {}) {
    const page = Math.max(1, Number(params.page || 1));
    const limit = Math.min(100, Math.max(1, Number(params.limit || 25)));
    const offset = (page - 1) * limit;
    const conditions = [];
    const values = [];

    if (params.userId) {
      values.push(params.userId);
      conditions.push(`"userId" = $${values.length}`);
    }
    if (params.module) {
      values.push(params.module);
      conditions.push(`"module" = $${values.length}`);
    }
    if (params.action) {
      values.push(params.action);
      conditions.push(`"action" = $${values.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRow = await queryOne(`SELECT COUNT(*)::int AS total FROM "ActivityLogs" ${whereClause}`, values);
    values.push(limit, offset);
    const rows = await queryAll(
      `SELECT * FROM "ActivityLogs" ${whereClause} ORDER BY "createdAt" DESC LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    );
    return {
      logs: rows,
      pagination: {
        page,
        limit,
        total: Number(countRow?.total ?? 0),
        totalPages: Math.ceil(Number(countRow?.total ?? 0) / limit) || 1,
      },
    };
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

    const flags = getSecurityFlags();
    const allowBypass = flags.enableTestOtpBypass && otp === '123456';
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
      await query(`UPDATE "Users" SET "passwordHash" = $1, "updatedAt" = NOW() WHERE "id" = $2`, [passwordHash, user.id], tx);
      await query(`UPDATE "LoginSessions" SET "isActive" = false WHERE "userId" = $1`, [user.id], tx).catch(() => {});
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
        twoFactorEnabled: Boolean(enabled),
        updatedAt: new Date(),
      });
    }
    return this.models.RoleConfig.create({
      roleName,
      twoFactorEnabled: Boolean(enabled),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }
}

export default LegacyPortalAuthService;
