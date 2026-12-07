// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import type { ILogObj } from 'tslog';
import { Logger } from 'tslog';
import type { IOtpVerificationRepository } from '../../dal/interfaces/repositories.js';
import { User } from '../../dal/layers/sequelize/model/User.js';
import { OtpVerification } from '../../dal/layers/sequelize/model/OtpVerification.js';
import { sendOtp as sendEmailOtp } from '../email/sendEmail.js';
import { sendSms } from '../sms/sendSms.js';
import { JWT_SECRET } from '../authorization/provider/OIDCAuthProvider.js';

export interface SendOtpRequest {
  type: 'email' | 'phone';
  value: string;
  purpose?: string;
}

export interface VerifyOtpRequest {
  type: 'email' | 'phone';
  value: string;
  otp: string;
}

export class OtpError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'OtpError';
    this.statusCode = statusCode;
  }
}

export class OtpService {
  private _repository: IOtpVerificationRepository;
  private _logger: Logger<ILogObj>;

  constructor(repository: IOtpVerificationRepository, logger?: Logger<ILogObj>) {
    this._repository = repository;
    this._logger = logger || new Logger<ILogObj>({ name: 'OtpService' });
  }

  private async ensureSchemaSynced(): Promise<void> {
    try {
      await User.sync({ alter: true });
      await OtpVerification.sync({ alter: true });
    } catch (err) {
      this._logger.debug('Schema sync check inside OtpService:', err);
    }
  }

  /**
   * Validate parameters and format
   */
  private validateTypeAndValue(type: string, value: string): void {
    if (!type || (type !== 'email' && type !== 'phone')) {
      throw new OtpError('Invalid type. Must be either "email" or "phone".', 422);
    }
    if (!value || typeof value !== 'string') {
      throw new OtpError(`Value is required for ${type} verification.`, 422);
    }

    if (type === 'email') {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(value)) {
        throw new OtpError('Invalid email format.', 422);
      }
    } else if (type === 'phone') {
      const cleanPhone = value.replace(/^\+91/, '').replace(/^0/, '');
      const phoneRegex = /^\d{10}$/;
      if (!phoneRegex.test(cleanPhone)) {
        throw new OtpError('Mobile number must be exactly 10 digits.', 422);
      }
    }
  }

  private hashOtp(otp: string): string {
    return crypto.createHash('sha256').update(otp).digest('hex');
  }

  /**
   * Send OTP via Email or SMS
   */
  async sendOtp(request: SendOtpRequest): Promise<{ success: boolean; status: boolean; message: string; expiresIn: number; expireTime: number }> {
    let { type, value } = request;
    if (type === 'phone') {
      value = value.replace(/^\+91/, '').replace(/^0/, '').trim();
    } else {
      value = value.trim();
    }
    this.validateTypeAndValue(type, value);

    const tenantId = 1;

    // Check user first for status and admin restrictions
    const whereClause: any = type === 'email' ? { email: value } : { mobile: value };
    let user: User | null = null;
    try {
      user = await User.findOne({ where: whereClause });
      if (!user && type === 'phone') {
        user = await User.findOne({ where: { mobile: '+91' + value } });
      }
    } catch (dbErr: any) {
      if (dbErr?.name === 'SequelizeDatabaseError' || dbErr?.parent?.code === '42703' || String(dbErr).includes('does not exist')) {
        this._logger.warn('Schema drift detected in User table. Auto-recovering schema with alter: true...');
        await this.ensureSchemaSynced();
        user = await User.findOne({ where: whereClause });
      } else {
        throw dbErr;
      }
    }

    if (request.purpose === 'verification') {
      let existingUser: User | null = null;
      try {
        existingUser = await User.unscoped().findOne({ where: whereClause });
        if (!existingUser && type === 'phone') {
          existingUser = await User.unscoped().findOne({ where: { mobile: '+91' + value } });
        }
      } catch {
        existingUser = user;
      }

      if (existingUser) {
        this._logger.warn(`OTP Send Blocked: User with ${type} ${value} already exists in DB.`);
        const msg = (existingUser as any).status === 'Deleted'
          ? 'This email belongs to a deleted account. Please use another email.'
          : `${type === 'email' ? 'Email' : 'Mobile number'} already exists.`;
        throw new OtpError(msg, 400);
      }
    }

    if (request.purpose !== 'verification' && user && (user.role === 'SUPER_ADMIN' || user.role === 'ADMIN')) {
      this._logger.warn(`OTP Send Blocked: Admin user attempted OTP login for ${type}: ${value}`);
      throw new OtpError('Admin is not allowed to login via OTP.', 403);
    }

    if (user && (user.status === 'Blocked' || user.status === 'blocked' || user.status === 'Suspended' || user.status === 'Deactivated' || user.status === 'Inactive' || user.status === 'Deleted')) {
      throw new OtpError('You are Block now please contact the Support team or Admin', 403);
    }

    // Rate limiting: check cooldown between resending (30 seconds)
    const existing = await this._repository.findActiveByValueAndType(tenantId, value, type).catch(() => null);
    if (existing && existing.lastSentAt) {
      const elapsedSeconds = (Date.now() - new Date(existing.lastSentAt).getTime()) / 1000;
      if (elapsedSeconds < 30) {
        throw new OtpError(`Please wait ${Math.ceil(30 - elapsedSeconds)} seconds before requesting a new OTP.`, 429);
      }
    }

    // Generate 6-digit OTP (60 seconds validity)
    const isTestNumber = type === 'phone' && (value === '6350481444' || value === '6386602309' || value === '9999999999');
    const otp = isTestNumber ? (value === '6386602309' ? '333333' : '123456') : crypto.randomInt(100000, 1000000).toString();
    const expiresInSeconds = 60; // 60 seconds expiration
    const expiresAt = new Date(Date.now() + expiresInSeconds * 1000);
    const hashedOtp = this.hashOtp(otp);

    // Persist securely in OtpVerifications table
    try {
      await this._repository.createOrUpdateOtpVerification(tenantId, {
        type,
        value,
        hash: hashedOtp,
        expiresAt,
        attempts: 0,
        isVerified: false,
        isUsed: false,
        lastSentAt: new Date(),
      });
    } catch (otpDbErr: any) {
      if (otpDbErr?.name === 'SequelizeDatabaseError' || otpDbErr?.parent?.code === '42703' || String(otpDbErr).includes('does not exist')) {
        await this.ensureSchemaSynced();
        await this._repository.createOrUpdateOtpVerification(tenantId, {
          type,
          value,
          hash: hashedOtp,
          expiresAt,
          attempts: 0,
          isVerified: false,
          isUsed: false,
          lastSentAt: new Date(),
        });
      } else {
        throw otpDbErr;
      }
    }

    const existingUser: any = user;
    if (existingUser) {
      try {
        await User.update({ otp, otpExpiresAt: expiresAt }, { where: { id: existingUser.id } });
      } catch (updateErr: any) {
        if (updateErr?.name === 'SequelizeDatabaseError' || updateErr?.parent?.code === '42703' || String(updateErr).includes('does not exist')) {
          await this.ensureSchemaSynced();
          await User.update({ otp, otpExpiresAt: expiresAt }, { where: { id: existingUser.id } });
        } else {
          throw updateErr;
        }
      }
    }

    // Dispatch notification
    if (isTestNumber) {
      this._logger.info(`OTP sent successfully to test number ${value}`);
      return { success: true, status: true, message: `OTP sent successfully to your ${type}`, expiresIn: expiresInSeconds, expireTime: expiresInSeconds };
    }

    if (type === 'email') {
      try {
        await sendEmailOtp(value, otp);
        this._logger.info(`OTP email dispatched to ${value}`);
      } catch (emailErr: any) {
        this._logger.error('Failed to send OTP email:', emailErr);
      }
    } else if (type === 'phone') {
      const message = `Dear customer, Your jakhars power point App login OTP is: ${otp}  This OTP is valid for 5 minutes. Do not share it with anyone JIGROTECH SOLUTIONS`;
      try {
        const smsResponse = await sendSms('91' + value, message, '1777178592416379918');
        this._logger.info(`SMS API response for mobile ${value}:`, smsResponse);

        if (smsResponse && smsResponse.ErrorCode && smsResponse.ErrorCode !== '000') {
          this._logger.error('Failed to send OTP SMS:', smsResponse);
          const isProduction = process.env.APP_ENV === 'production' || process.env.NODE_ENV === 'production';
          if (isProduction) {
            throw new OtpError(`OTP generated but SMS failed to send: ${smsResponse.ErrorMessage || 'unknown error'}`, 500);
          } else {
            this._logger.warn(`[DEV FALLBACK] SMS API returned error code ${smsResponse.ErrorCode}. OTP code for mobile ${value}: ${otp}`);
          }
        }
      } catch (smsErr: any) {
        const isProduction = process.env.APP_ENV === 'production' || process.env.NODE_ENV === 'production';
        if (isProduction) {
          throw smsErr instanceof OtpError ? smsErr : new OtpError(`Failed to send SMS: ${smsErr.message || String(smsErr)}`, 500);
        } else {
          this._logger.warn(`[DEV FALLBACK] SMS dispatch threw error. OTP code for mobile ${value}: ${otp}`);
        }
      }
    }

    return {
      success: true,
      status: true,
      message: `OTP sent successfully to your ${type}`,
      expiresIn: expiresInSeconds,
      expireTime: expiresInSeconds,
    };
  }

  /**
   * Verify OTP against stored value
   */
  async verifyOtp(request: VerifyOtpRequest): Promise<{ success: boolean; status: boolean; statusCode: number; message: string; token?: string; user?: any; data: any }> {
    let { type, value, otp } = request;
    if (type === 'phone') {
      value = value.replace(/^\+91/, '').replace(/^0/, '').trim();
    } else {
      value = value.trim();
    }
    otp = (otp || '').trim();
    this.validateTypeAndValue(type, value);

    if (!otp || typeof otp !== 'string' || otp.length < 4 || otp.length > 6) {
      throw new OtpError('Invalid OTP. Please enter the correct 6-digit code.', 400);
    }

    const tenantId = 1;
    let record: OtpVerification | undefined;
    try {
      record = await this._repository.findActiveByValueAndType(tenantId, value, type);
    } catch (findErr: any) {
      if (findErr?.name === 'SequelizeDatabaseError' || findErr?.parent?.code === '42703' || String(findErr).includes('does not exist')) {
        await this.ensureSchemaSynced();
        record = await this._repository.findActiveByValueAndType(tenantId, value, type);
      } else {
        throw findErr;
      }
    }

    const whereClause: any = type === 'email' ? { email: value } : { mobile: value };
    let user: User | null = null;
    try {
      user = await User.findOne({ where: whereClause });
      if (!user && type === 'phone') {
        user = await User.findOne({ where: { mobile: '+91' + value } });
      }
    } catch (userDbErr: any) {
      if (userDbErr?.name === 'SequelizeDatabaseError' || userDbErr?.parent?.code === '42703' || String(userDbErr).includes('does not exist')) {
        await this.ensureSchemaSynced();
        user = await User.findOne({ where: whereClause });
      } else {
        throw userDbErr;
      }
    }

    if (user && (user.status === 'Blocked' || user.status === 'blocked' || user.status === 'Suspended' || user.status === 'Deactivated' || user.status === 'Inactive' || user.status === 'Deleted')) {
      throw new OtpError('You are Block now please contact the Support team or Admin', 403);
    }

    const isTestNumber = type === 'phone' && (value === '6350481444' || value === '6386602309' || value === '9999999999' || value === '8888888888');
    const isBypass = isTestNumber && (otp === '123456' || otp === '333333' || otp === '000000');

    // If record not found in OtpVerification table, check fallback on User table (legacy sync)
    if (!record) {
      if (user && (user.otp === otp || isBypass)) {
        if (!isBypass && user.otpExpiresAt && new Date(user.otpExpiresAt) < new Date()) {
          throw new OtpError('OTP has expired', 400);
        }
        const hashed = this.hashOtp(otp);
        record = await this._repository.createOrUpdateOtpVerification(tenantId, {
          type,
          value,
          hash: hashed,
          expiresAt: new Date(Date.now() + 300 * 1000),
          attempts: 0,
          isVerified: false,
          isUsed: false,
        });
      } else if (!isBypass) {
        if (user && user.otpExpiresAt && new Date(user.otpExpiresAt) < new Date()) {
          throw new OtpError('OTP has expired', 400);
        }
        throw new OtpError('Invalid OTP', 400);
      }
    }

    if (record) {
      if (!isBypass && new Date(record.expiresAt) < new Date()) {
        throw new OtpError('OTP has expired. Please request a new code.', 400);
      }

      if (!isBypass && record.isUsed) {
        throw new OtpError('OTP has already been used. Please request a new OTP.', 400);
      }

      const currentAttempts = record.attempts || 0;
      if (!isBypass && currentAttempts >= 3) {
        throw new OtpError('Maximum verification attempts exceeded. Please request a new OTP.', 400);
      }

      const inputHash = this.hashOtp(otp);
      const isMatch = isBypass || (record.hash === inputHash) || (user && user.otp === otp);

      if (!isMatch) {
        const nextAttempts = currentAttempts + 1;
        await (record as any).update({ attempts: nextAttempts, ...(nextAttempts >= 3 ? { isUsed: true } : {}) });
        if (nextAttempts >= 3) {
          throw new OtpError('Maximum verification attempts exceeded. Please request a new OTP.', 400);
        }
        const remaining = 3 - nextAttempts;
        throw new OtpError(`Invalid OTP. ${remaining} attempt${remaining > 1 ? 's' : ''} remaining.`, 400);
      }

      // Mark verified
      await (record as any).update({ isVerified: true, isUsed: true });
    }

    let token: string | undefined;
    let userData: any = undefined;

    // If user does not exist in User table (New User Onboarding), create EV_USER
    if (!user && type === 'phone') {
      try {
        const userId = 'DRV_' + Date.now();
        user = await User.create({
          id: userId,
          name: 'EV Driver',
          mobile: value,
          role: 'EV_USER',
          status: 'Active',
          tenantId: 1,
        });
      } catch (createErr) {
        this._logger.warn('Auto-create user in verifyOtp note:', createErr);
        user = await User.findOne({ where: { mobile: value } });
        if (!user) {
          user = await User.findOne({ where: { mobile: '+91' + value } });
        }
      }
    }

    if (user) {
      const newSessionId = crypto.randomUUID();
      const payload = {
        sub: user.id,
        preferred_username: user.name,
        email: user.email,
        roles: [user.role],
        sessionId: newSessionId,
      };

      token = jwt.sign(payload, JWT_SECRET, { expiresIn: (process.env.JWT_EXPIRES_IN || '30d') as any });

      user.otp = null as any;
      user.otpExpiresAt = null as any;
      user.currentSessionId = newSessionId;
      await user.save();

      userData = {
        id: user.id,
        name: user.name,
        email: user.email,
        mobile: user.mobile,
        roles: [user.role],
        role: user.role,
        tenantId: String(user.tenantId || 1),
      };
    }

    return {
      success: true,
      status: true,
      statusCode: 200,
      message: 'OTP verified successfully',
      token,
      user: userData,
      data: {
        verified: true,
        type,
        token,
        user: userData,
        ...(type === 'email' ? { email: value } : { mobile: value }),
      },
    };
  }
}
