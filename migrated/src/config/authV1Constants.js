export const AUTH_V1 = Object.freeze({
  OTP_LENGTH: 6,
  OTP_TTL_SECONDS: 300,
  OTP_MAX_ATTEMPTS: 5,
  OTP_RESEND_COOLDOWN_SECONDS: 30,
  ACCESS_TOKEN_TTL_SECONDS: 600,
  REFRESH_TOKEN_TTL_SECONDS: 30 * 24 * 60 * 60,
  SETUP_TOKEN_TTL_SECONDS: 600,
  IDEMPOTENCY_TTL_SECONDS: 600,

  ISSUER: 'ev-auth',
  AUDIENCE: 'ev-api',
  ACCESS_SCOPE: 'app',
  SETUP_SCOPE: 'mpin:setup',
  MPIN_MAX_FAILURES: 5,
  MPIN_LOCK_SECONDS: 15 * 60,

  SMS_TEMPLATE_ID: '1777178592416379918',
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
});

export const BLOCKED_STATUSES = new Set([
  'blocked',
  'suspended',
  'deactivated',
  'inactive',
  'disabled',
  'deleted',
]);
