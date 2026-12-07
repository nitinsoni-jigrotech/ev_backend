// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

export const AUTH_V1 = {
  OTP_LENGTH: 6,
  OTP_TTL_SECONDS: 300,
  OTP_MAX_ATTEMPTS: 5,
  OTP_RESEND_COOLDOWN_SECONDS: 30,
  ACCESS_TOKEN_TTL_SECONDS: 600,
  REFRESH_TOKEN_TTL_SECONDS: 30 * 24 * 60 * 60,
  SETUP_TOKEN_TTL_SECONDS: 600,
  // Retry window for network timeouts. Replay payloads contain live tokens, so keep it short.
  IDEMPOTENCY_TTL_SECONDS: 600,

  ISSUER: 'ev-auth',
  AUDIENCE: 'ev-api',
  ACCESS_SCOPE: 'app',
  SETUP_SCOPE: 'mpin:setup',
  MPIN_MAX_FAILURES: 5,
  MPIN_LOCK_SECONDS: 15 * 60,

  // DLT-registered SMS template already used by the legacy OTP flow. The gateway matches
  // the text exactly, so do not reword it.
  SMS_TEMPLATE_ID: '1777178592416379918',

  // Synthetic address for phone-only accounts: "Users"."email" is NOT NULL + UNIQUE and
  // ".invalid" is reserved (RFC 2606) so mail can never be delivered to it.
  PLACEHOLDER_EMAIL_DOMAIN: 'phone-login.invalid',

  RATE_LIMITS: {
    otpRequestPhone: [
      { windowSeconds: 15 * 60, max: 3 },
      { windowSeconds: 24 * 60 * 60, max: 10 },
    ],
    otpRequestIp: [{ windowSeconds: 60 * 60, max: 20 }],
    otpVerifyIp: [{ windowSeconds: 15 * 60, max: 30 }],
    otpVerifyChallenge: [{ windowSeconds: 15 * 60, max: 10 }],
    refreshIp: [{ windowSeconds: 60, max: 30 }],
    refreshToken: [{ windowSeconds: 60, max: 10 }],
    mpinVerifyUser: [{ windowSeconds: 15 * 60, max: 20 }],
    mpinVerifyIp: [{ windowSeconds: 15 * 60, max: 60 }],
    mpinTokenIp: [{ windowSeconds: 15 * 60, max: 20 }],
    socialLoginIp: [{ windowSeconds: 15 * 60, max: 30 }],
  },
} as const;

/** Statuses (lower-cased) under which an account may not authenticate. Mirrors OIDCAuthProvider. */
export const BLOCKED_STATUSES: ReadonlySet<string> = new Set([
  'blocked',
  'suspended',
  'deactivated',
  'inactive',
  'disabled',
  'deleted',
]);
