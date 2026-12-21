import { GlobalResponse } from '../../common/utils/validation.js';

export class AuthError extends Error {
  constructor(code, statusCode, message, retryAfter) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    this.statusCode = statusCode;
    this.retryAfter = retryAfter;
  }
}

export function isAuthError(err) {
  return err instanceof AuthError || err?.name === 'AuthError';
}

export function toGlobalResponse(err) {
  return GlobalResponse.error(err.message, err.statusCode);
}

export const Errors = {
  otpInvalid: () => new AuthError('AUTH_OTP_INVALID', 401, 'OTP is invalid or expired'),
  otpExpired: () => new AuthError('AUTH_OTP_EXPIRED', 401, 'OTP is invalid or expired'),
  otpAttemptsExceeded: () =>
    new AuthError(
      'AUTH_OTP_ATTEMPTS_EXCEEDED',
      429,
      'Too many incorrect attempts. Request a new verification code.',
    ),
  rateLimited: (retryAfter) =>
    new AuthError('AUTH_OTP_RATE_LIMITED', 429, 'Please wait before trying again', retryAfter),
  otpSendFailed: () =>
    new AuthError(
      'AUTH_OTP_SEND_FAILED',
      503,
      'We could not send the verification code. Please try again.',
    ),
  unauthorized: () => new AuthError('AUTH_UNAUTHORIZED', 401, 'Authentication is required.'),
  accessTokenExpired: () =>
    new AuthError('ACCESS_TOKEN_EXPIRED', 401, 'The access token has expired.'),
  sessionRevoked: () =>
    new AuthError(
      'AUTH_SESSION_REVOKED',
      401,
      'This session is no longer active. Please sign in again.',
    ),
  sessionExpired: () =>
    new AuthError('AUTH_SESSION_EXPIRED', 401, 'This session has expired. Please sign in again.'),
  refreshInvalid: () => new AuthError('AUTH_REFRESH_INVALID', 401, 'The refresh token is invalid.'),
  refreshExpired: () =>
    new AuthError(
      'AUTH_REFRESH_EXPIRED',
      401,
      'The refresh token has expired. Please sign in again.',
    ),
  refreshReuse: () =>
    new AuthError(
      'AUTH_REFRESH_REUSE',
      401,
      'This session was closed for security reasons. Please sign in again.',
    ),
  accountLocked: () =>
    new AuthError('AUTH_ACCOUNT_LOCKED', 403, 'This account is unavailable. Please contact support.'),
  setupTokenExpired: () =>
    new AuthError(
      'AUTH_SETUP_TOKEN_EXPIRED',
      401,
      'The setup session has expired. Please verify your number again.',
    ),
  mpinInvalid: () => new AuthError('AUTH_MPIN_INVALID', 400, 'The MPIN is incorrect.'),
  mpinVerifyFailed: (remaining) =>
    new AuthError(
      'AUTH_MPIN_INVALID',
      401,
      `Invalid MPIN. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
    ),
  mpinLocked: (retryAfter) =>
    new AuthError(
      'AUTH_MPIN_LOCKED',
      429,
      'Too many incorrect attempts. Try again later or reset your MPIN.',
      retryAfter,
    ),
  mpinWeak: () => new AuthError('AUTH_MPIN_WEAK', 422, 'Choose a stronger MPIN'),
  challengeForbidden: () =>
    new AuthError('AUTH_UNAUTHORIZED', 403, 'Access denied to this verification challenge.'),
  setupComplete: () =>
    new AuthError('AUTH_SETUP_COMPLETE', 409, 'Setup is already complete. Please sign in.'),
  setupIncomplete: () =>
    new AuthError(
      'AUTH_SETUP_INCOMPLETE',
      409,
      'Please sign in with an OTP to finish setting up your account',
    ),
  mpinNotSet: () =>
    new AuthError('AUTH_MPIN_NOT_SET', 409, 'No MPIN is set for this account.'),
  emailInvalid: () =>
    new AuthError('AUTH_EMAIL_INVALID', 400, 'Please enter a valid email address'),
  emailInUse: () => new AuthError('AUTH_EMAIL_IN_USE', 409, 'Email is already in use'),
  mobileInUse: () =>
    new AuthError(
      'AUTH_VALIDATION_FAILED',
      409,
      'Mobile number is already in use by another account',
    ),
  setupFieldRequired: (field) =>
    new AuthError(
      'AUTH_SETUP_FIELD_REQUIRED',
      400,
      field === 'name' ? 'Name is required' : field === 'email' ? 'Email is required' : 'MPIN is required',
    ),
  idempotencyKeyRequired: () =>
    new AuthError('IDEMPOTENCY_KEY_REQUIRED', 400, 'An Idempotency-Key header is required.'),
  idempotencyKeyReused: () =>
    new AuthError(
      'IDEMPOTENCY_KEY_REUSED_DIFFERENT_REQUEST',
      409,
      'This Idempotency-Key was already used for a different request.',
    ),
  requestInProgress: () =>
    new AuthError('AUTH_REQUEST_IN_PROGRESS', 409, 'This request is already being processed.', 1),
  unavailable: () =>
    new AuthError(
      'AUTH_TEMPORARILY_UNAVAILABLE',
      503,
      'Authentication service is temporarily unavailable',
      2,
    ),
  validation: () => new AuthError('AUTH_VALIDATION_FAILED', 400, 'The request is invalid.'),
  socialProviderUnavailable: () =>
    new AuthError(
      'AUTH_SOCIAL_PROVIDER_UNAVAILABLE',
      503,
      'Social login is temporarily unavailable. Please try again.',
    ),
  socialTokenInvalid: () =>
    new AuthError(
      'AUTH_SOCIAL_TOKEN_INVALID',
      401,
      'The identity token is invalid or expired. Please sign in again.',
    ),
  internal: () => new AuthError('AUTH_INTERNAL', 500, 'Something went wrong. Please try again.'),
};
