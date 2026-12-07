// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { sendSms } from '../../../../util/sms/sendSms.js';
import { AUTH_V1 } from './constants.js';
import { withTimeout } from './rateLimiter.js';

export interface SmsSendResult {
  accepted: boolean;
  /** true when we cannot tell whether the SMS went out (timeout). Keep the challenge valid. */
  ambiguous?: boolean;
  providerMessageId?: string;
}

export interface SmsProvider {
  sendOtp(input: { destination: string; code: string; idempotencyKey: string }): Promise<SmsSendResult>;
}

/** Adapter over the existing DLT SMS gateway helper; route handlers never call it directly. */
export class GatewaySmsProvider implements SmsProvider {
  constructor(private readonly timeoutMs = 8000) {}

  async sendOtp(input: { destination: string; code: string }): Promise<SmsSendResult> {
    const message = `Dear customer, Your jakhars power point App login OTP is: ${input.code}  This OTP is valid for 5 minutes. Do not share it with anyone JIGROTECH SOLUTIONS`;
    try {
      const response = await withTimeout(
        sendSms(input.destination, message, AUTH_V1.SMS_TEMPLATE_ID),
        this.timeoutMs,
      );
      const accepted = !response.ErrorCode || response.ErrorCode === '000';
      return { accepted };
    } catch {
      // Only our own timeout lands here (sendSms itself never throws): outcome unknown.
      return { accepted: false, ambiguous: true };
    }
  }
}
