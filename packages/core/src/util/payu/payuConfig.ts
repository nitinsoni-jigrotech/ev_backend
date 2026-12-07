// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

/**
 * PayU Payment Gateway — Configuration Helper
 * ─────────────────────────────────────────────
 * All PayU-related config is read from environment variables.
 *
 * To switch between test ↔ production:
 *   PAYU_MODE=test        → uses PAYU_MERCHANT_KEY_TEST + PAYU_MERCHANT_SALT_TEST
 *   PAYU_MODE=production  → uses PAYU_MERCHANT_KEY_PROD + PAYU_MERCHANT_SALT_PROD
 *
 * No code changes are needed to go live — only update .env values.
 */

export type PayUMode = 'test' | 'production';

export interface PayUConfig {
  mode: PayUMode;
  key: string;
  salt: string;
  baseUrl: string;
  successUrl: string;
  failureUrl: string;
  webhookUrl?: string;
  verifyApiUrl: string;
}

/**
 * Returns the active PayU configuration driven entirely by env vars.
 * Throws clearly if required variables are missing.
 */
export function getPayUConfig(): PayUConfig {
  const envModeRaw = (
    process.env.PAYU_MODE ||
    process.env.PAYU_ENVIRONMENT ||
    (process.env.NODE_ENV === 'production' ? 'production' : 'test')
  ).toLowerCase();

  const mode: PayUMode = envModeRaw === 'production' ? 'production' : 'test';

  const key =
    (mode === 'production'
      ? process.env.PAYU_MERCHANT_KEY_PROD || process.env.PAYU_MERCHANT_KEY
      : process.env.PAYU_MERCHANT_KEY_TEST || process.env.PAYU_MERCHANT_KEY) || '';

  const salt =
    (mode === 'production'
      ? process.env.PAYU_MERCHANT_SALT_PROD || process.env.PAYU_MERCHANT_SALT
      : process.env.PAYU_MERCHANT_SALT_TEST || process.env.PAYU_MERCHANT_SALT) || '';

  if (!key || !salt) {
    throw new Error(
      `PayU ${mode} credentials are not configured. ` +
      `Set PAYU_MERCHANT_KEY_${mode.toUpperCase()} and PAYU_MERCHANT_SALT_${mode.toUpperCase()} in .env`,
    );
  }

  const successUrl = process.env.PAYU_SUCCESS_URL || 'http://localhost:8080/data/ev/payu/success';
  const failureUrl = process.env.PAYU_FAILURE_URL || 'http://localhost:8080/data/ev/payu/failure';

  return {
    mode,
    key,
    salt,
    // PayU hosted payment page endpoints:
    baseUrl:
      mode === 'production'
        ? 'https://secure.payu.in'
        : 'https://test.payu.in',
    successUrl,
    failureUrl,
    webhookUrl: process.env.PAYU_WEBHOOK_URL,
    // PayU Verify Payment API (for reconciliation):
    verifyApiUrl:
      mode === 'production'
        ? 'https://info.payu.in/merchant/postservice.php?form=2'
        : 'https://test.payu.in/merchant/postservice.php?form=2',
  };
}

/**
 * Validates PayU configuration on server startup.
 * Throws fatal error if production mode is configured with test credentials or missing keys.
 */
export function validatePayUConfigOnStartup(log?: any): void {
  const mode = (
    process.env.PAYU_MODE ||
    process.env.PAYU_ENVIRONMENT ||
    (process.env.NODE_ENV === 'production' ? 'production' : 'test')
  ).toLowerCase();

  const isProd = mode === 'production';
  const key = isProd
    ? (process.env.PAYU_MERCHANT_KEY_PROD || process.env.PAYU_MERCHANT_KEY)
    : (process.env.PAYU_MERCHANT_KEY_TEST || process.env.PAYU_MERCHANT_KEY);
  const salt = isProd
    ? (process.env.PAYU_MERCHANT_SALT_PROD || process.env.PAYU_MERCHANT_SALT)
    : (process.env.PAYU_MERCHANT_SALT_TEST || process.env.PAYU_MERCHANT_SALT);

  if (isProd) {
    if (!key || !salt) {
      const err = "FATAL: PAYU_MERCHANT_KEY_PROD and PAYU_MERCHANT_SALT_PROD must be set when PAYU_MODE/PAYU_ENVIRONMENT is production.";
      if (log?.error) log.error(err); else console.error(err);
      throw new Error(err);
    }
    if (key === 'y5WL7I' || key === 'Eu4hA6' || key === 'YOUR_PRODUCTION_KEY') {
      const err = `FATAL: Test merchant key '${key}' detected while PAYU_MODE/PAYU_ENVIRONMENT is 'production'. Set real production credentials in .env or secrets.`;
      if (log?.error) log.error(err); else console.error(err);
      throw new Error(err);
    }
    const msg = `[PayU Gateway] Successfully initialized in PRODUCTION mode (key: ${key.slice(0, 3)}***, baseUrl: https://secure.payu.in)`;
    if (log?.info) log.info(msg); else console.log(msg);
  } else {
    const msg = `⚠️ [PayU Gateway] Operating in TEST mode (key: ${key || 'Eu4hA6'}, baseUrl: https://test.payu.in). Sandbox active.`;
    if (log?.warn) log.warn(msg); else console.warn(msg);
  }
}

export interface PayUPayoutConfig {
  clientId: string;
  clientSecret: string;
  merchantId: string;
  mode: 'test' | 'production';
  tokenUrl: string;
  transferUrl: string;
  statusUrl: string;
  balanceUrl: string;
}

/**
 * Returns configuration for PayU Payouts.
 * Falls back to mock strings if variables are not provided, enabling safe test mode.
 */
export function getPayUPayoutConfig(): PayUPayoutConfig {
  const mode = (process.env.PAYU_PAYOUT_MODE?.toLowerCase() === 'production') ? 'production' : 'test';

  const clientId = process.env.PAYU_PAYOUT_CLIENT_ID || 'mock_client_id_123';
  const clientSecret = process.env.PAYU_PAYOUT_CLIENT_SECRET || 'mock_client_secret_456';
  const merchantId = process.env.PAYU_PAYOUT_MERCHANT_ID || 'mock_merchant_id_789';

  return {
    mode: mode as 'test' | 'production',
    clientId,
    clientSecret,
    merchantId,
    tokenUrl: mode === 'production'
      ? 'https://payout.payumoney.com/payout/oauth/token'
      : 'https://uatoneapi.payu.in/payout/oauth/token',
    transferUrl: mode === 'production'
      ? 'https://payout.payumoney.com/payout/payment'
      : 'https://uatoneapi.payu.in/payout/v2/payment',
    statusUrl: mode === 'production'
      ? 'https://payout.payumoney.com/payout/merchant/getTransactionDetails'
      : 'https://uatoneapi.payu.in/payout/v2/merchant/getTransactionDetails',
    balanceUrl: mode === 'production'
      ? 'https://payout.payumoney.com/payout/merchant/getAccountDetail'
      : 'https://uatoneapi.payu.in/payout/v2/merchant/getAccountDetail',
  };
}
