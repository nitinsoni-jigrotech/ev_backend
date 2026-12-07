// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { ILogObj } from 'tslog';
import { Logger } from 'tslog';
import { OtpService, OtpError } from './OtpService.js';
import type { IOtpVerificationRepository } from '../../dal/interfaces/repositories.js';

export function registerOtpRoutes(
  fastify: FastifyInstance,
  repository: IOtpVerificationRepository,
  logger?: Logger<ILogObj>,
): void {
  const _logger = logger || new Logger<ILogObj>({ name: 'OtpController' });
  const service = new OtpService(repository, _logger);

  const sendOtpSchema = {
    summary: 'Send generic OTP via email or phone',
    tags: ['Auth', 'OTP'],
    body: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['email', 'phone'] },
        value: { type: 'string', description: 'Email address or 10-digit phone number' },
        mobile: { type: 'string', description: 'Legacy mobile parameter compatibility' },
        email: { type: 'string', description: 'Legacy email parameter compatibility' },
        purpose: { type: 'string', description: 'Purpose like verification' },
      },
    },
  };

  const verifyOtpSchema = {
    summary: 'Verify generic OTP for email or phone',
    tags: ['Auth', 'OTP'],
    body: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['email', 'phone'] },
        value: { type: 'string', description: 'Email address or 10-digit phone number' },
        mobile: { type: 'string', description: 'Legacy mobile parameter compatibility' },
        email: { type: 'string', description: 'Legacy email parameter compatibility' },
        otp: { type: 'string', minLength: 4, maxLength: 6 },
      },
    },
  };

  const sendOtpHandler = async (request: FastifyRequest<{ Body: any }>, reply: FastifyReply) => {
    try {
      const body: any = request.body || {};
      let type = body.type;
      let value = body.value || body.mobile || body.phone || body.phoneNumber || body.email;
      const purpose = body.purpose;

      if (!type) {
        if (body.email || (value && String(value).includes('@'))) {
          type = 'email';
        } else {
          type = 'phone';
        }
      }

      const result = await service.sendOtp({ type, value, purpose });
      return reply.code(200).send(result);
    } catch (err: any) {
      if (err instanceof OtpError) {
        return reply.code(err.statusCode).send({
          success: false,
          status: false,
          statusCode: err.statusCode,
          error: err.message,
          message: err.message,
        });
      }
      _logger.error('Error in POST /auth/send-otp:', err);
      return reply.code(500).send({
        success: false,
        status: false,
        statusCode: 500,
        error: 'Internal Server Error',
        message: 'An error occurred while generating or sending the OTP.',
      });
    }
  };

  const verifyOtpHandler = async (request: FastifyRequest<{ Body: any }>, reply: FastifyReply) => {
    try {
      const body: any = request.body || {};
      let type = body.type;
      let value = body.value || body.mobile || body.phone || body.phoneNumber || body.email;
      const otp = body.otp || body.code || body.otpCode;

      if (!type) {
        if (body.email || (value && String(value).includes('@'))) {
          type = 'email';
        } else {
          type = 'phone';
        }
      }

      const result = await service.verifyOtp({ type, value, otp });
      return reply.code(200).send(result);
    } catch (err: any) {
      if (err instanceof OtpError) {
        return reply.code(err.statusCode).send({
          success: false,
          status: false,
          statusCode: err.statusCode,
          error: err.message,
          message: err.message,
        });
      }
      _logger.error('Error in POST /auth/verify-otp:', err);
      return reply.code(500).send({
        success: false,
        status: false,
        statusCode: 500,
        error: 'Internal Server Error',
        message: 'An error occurred while verifying the OTP.',
      });
    }
  };

  // Register public routes at root /auth prefix
  fastify.post('/auth/send-otp', { schema: sendOtpSchema }, sendOtpHandler);
  fastify.post('/auth/verify-otp', { schema: verifyOtpSchema }, verifyOtpHandler);

  // Also register routes at /data/auth prefix to maintain seamless parity with CitrineOS data prefix conventions
  fastify.post('/data/auth/send-otp-generic', { schema: sendOtpSchema }, sendOtpHandler);
  fastify.post('/data/auth/verify-otp-generic', { schema: verifyOtpSchema }, verifyOtpHandler);

  _logger.info('Registered Generic OTP Routes (/auth/send-otp, /auth/verify-otp)');
}
