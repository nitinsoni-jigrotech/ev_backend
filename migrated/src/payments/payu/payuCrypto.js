import crypto from 'node:crypto';

const KNOWN_PROD_PAYU_KEY_SHA256 = new Set([
  '3c1f3bd277170fc1d3b9810e4c670377ea7277a7ca4b7f960fabce6bce67c5b6',
]);
const KNOWN_PROD_PAYU_SALT_SHA256 = new Set([
  '443c56200017ac66de4d6b323cfc319ae86a45a716f124810f42c82944531dcf',
]);
const PROD_URL_MARKERS = ['secure.payu.in', 'info.payu.in', 'payout.payumoney.com'];

function sha256(input) {
  return crypto.createHash('sha256').update(String(input)).digest('hex');
}

function isKnownProdKey(val) {
  const s = String(val || '').trim();
  return Boolean(s) && KNOWN_PROD_PAYU_KEY_SHA256.has(sha256(s));
}

function isKnownProdSalt(val) {
  const s = String(val || '').trim();
  return Boolean(s) && KNOWN_PROD_PAYU_SALT_SHA256.has(sha256(s));
}

function sha512(input) {
  return crypto.createHash('sha512').update(String(input)).digest('hex');
}

export function isPayoutEnabled(env = process.env) {
  return String(env.PAYOUT_ENABLED || '').toLowerCase() === 'true';
}

export function detectProductionPaymentIndicators({ env = process.env, dbConfigs = [] } = {}) {
  const violations = [];
  const isProdModeStr = (v) => /^(production|prod|live)$/i.test(String(v || '').trim());

  for (const modeVar of ['PAYU_MODE', 'PAYU_ENVIRONMENT', 'PAYU_PAYOUT_MODE', 'JIGROPAY_MODE']) {
    if (isProdModeStr(env[modeVar])) {
      violations.push(`${modeVar}=${env[modeVar]}`);
    }
  }

  for (const prodVar of ['PAYU_MERCHANT_KEY_PROD', 'PAYU_MERCHANT_SALT_PROD', 'JIGROPAY_API_KEY_PROD', 'JIGROPAY_SECRET_KEY_PROD']) {
    if (String(env[prodVar] || '').trim() !== '') {
      violations.push(`${prodVar} is set`);
    }
  }

  for (const keyVar of ['PAYU_MERCHANT_KEY', 'PAYU_MERCHANT_KEY_TEST']) {
    if (isKnownProdKey(env[keyVar])) {
      violations.push(`Known production PayU key detected in ${keyVar}`);
    }
  }

  for (const saltVar of ['PAYU_MERCHANT_SALT', 'PAYU_MERCHANT_SALT_TEST']) {
    if (isKnownProdSalt(env[saltVar])) {
      violations.push(`Known production PayU salt detected in ${saltVar}`);
    }
  }

  for (const urlVar of [
    'PAYU_BASE_URL',
    'PAYU_VERIFY_URL',
    'PAYU_VERIFY_API_URL',
    'PAYU_PAYOUT_TOKEN_URL',
    'PAYU_PAYOUT_TRANSFER_URL',
    'PAYU_PAYOUT_STATUS_URL',
    'PAYU_PAYOUT_BALANCE_URL',
    'PAYU_SUCCESS_URL',
    'PAYU_FAILURE_URL',
    'PAYU_WEBHOOK_URL',
  ]) {
    const val = String(env[urlVar] || '').toLowerCase();
    if (!val) continue;
    if (PROD_URL_MARKERS.some((m) => val.includes(m)) || (val.includes('oneapi.payu.in') && !val.includes('uatoneapi.payu.in'))) {
      violations.push(`Production PayU URL in ${urlVar}`);
    }
  }

  const jigroUrl = String(env.JIGROPAY_BASE_URL || '').toLowerCase();
  if (jigroUrl && (/prod\.jigropay|live\.jigropay|\/prod\b/.test(jigroUrl))) {
    violations.push('Production JigroPay URL in JIGROPAY_BASE_URL');
  }

  for (const row of Array.isArray(dbConfigs) ? dbConfigs : []) {
    if (!row) continue;
    if (isProdModeStr(row.mode)) {
      violations.push(`PaymentGatewayConfigs(${row.id}).mode=${row.mode}`);
    }
    const creds = row.credentials && typeof row.credentials === 'object' ? row.credentials : {};
    const activeUrl = String(creds.baseUrl || '').toLowerCase();
    const activeKey = String(creds.merchantKey || creds.key || '').trim();
    const activeSalt = String(creds.merchantSalt || creds.salt || '').trim();
    if (PROD_URL_MARKERS.some((m) => activeUrl.includes(m))) {
      violations.push(`PaymentGatewayConfigs(${row.id}).credentials.baseUrl=${creds.baseUrl}`);
    }
    if (isKnownProdKey(activeKey) || isKnownProdSalt(activeSalt)) {
      violations.push(`PaymentGatewayConfigs(${row.id}).credentials contains production PayU key/salt`);
    }
  }

  return violations;
}

export function validatePaymentEnvironmentOnStartup({ log = console, env = process.env, dbConfigs = [] } = {}) {
  const allowProd = String(env.ALLOW_PROD_PAYMENTS || '').toLowerCase() === 'true';
  const violations = detectProductionPaymentIndicators({ env, dbConfigs });

  if (violations.length > 0 && !allowProd) {
    const msg =
      `FATAL: Production payment configuration detected (${violations.join('; ')}) while ALLOW_PROD_PAYMENTS is not 'true'. ` +
      'Refusing to start. Clear production payment keys/URLs and use PAYU_MODE=test, or set ALLOW_PROD_PAYMENTS=true explicitly.';
    log?.error?.(msg);
    throw new Error(msg);
  }
  return { allowProd, violations };
}

export function getPayUConfig(env = process.env, dbConfig) {
  const allowProd = String(env.ALLOW_PROD_PAYMENTS || '').toLowerCase() === 'true';
  const envModeRaw = (
    env.PAYU_MODE ||
    env.PAYU_ENVIRONMENT ||
    dbConfig?.mode ||
    (allowProd && env.NODE_ENV === 'production' ? 'production' : 'test')
  ).toLowerCase();

  const mode = allowProd && /^(production|prod|live)$/.test(envModeRaw) ? 'production' : 'test';
  const modeCredentials = mode === 'production' ? dbConfig?.productionCredentials : dbConfig?.testCredentials;
  const dbMode = /^(production|prod|live)$/i.test(dbConfig?.mode) ? 'production' : 'test';
  const credentials = modeCredentials || (dbMode === mode ? dbConfig?.credentials : undefined);
  const suffix = mode === 'production' ? 'PROD' : 'TEST';
  const key = credentials?.merchantKey || credentials?.key || env[`PAYU_MERCHANT_KEY_${suffix}`] || env.PAYU_MERCHANT_KEY;
  const salt = credentials?.merchantSalt || credentials?.salt || env[`PAYU_MERCHANT_SALT_${suffix}`] || env.PAYU_MERCHANT_SALT;

  if (!key || !salt) {
    throw new Error(
      `PayU ${mode} credentials missing: ${[!key && `PAYU_MERCHANT_KEY_${suffix}`, !salt && `PAYU_MERCHANT_SALT_${suffix}`].filter(Boolean).join(', ')} (environment or PaymentGatewayConfigs)`,
    );
  }
  if (mode === 'test' && (isKnownProdKey(key) || isKnownProdSalt(salt))) {
    throw new Error('PayU test credential mismatch: production key or salt selected');
  }

  const callbackBase = (env.PUBLIC_API_URL || env.BACKEND_URL || `http://localhost:${env.PORT || 9080}`).replace(/\/+$/, '');
  return {
    mode,
    key,
    salt,
    baseUrl: mode === 'production' ? 'https://secure.payu.in' : 'https://test.payu.in',
    successUrl: env.PAYU_SUCCESS_URL || `${callbackBase}/data/ev/payu/success`,
    failureUrl: env.PAYU_FAILURE_URL || `${callbackBase}/data/ev/payu/failure`,
    webhookUrl: env.PAYU_WEBHOOK_URL || `${callbackBase}/data/ev/payu/webhook`,
    verifyApiUrl:
      mode === 'production'
        ? 'https://info.payu.in/merchant/postservice.php?form=2'
        : 'https://test.payu.in/merchant/postservice.php?form=2',
  };
}

export function logPayUConfigDiagnostics(log, env, dbConfigs) {
  try {
    const cfg = getPayUConfig(env, dbConfigs?.find((row) => row.id === 'payu'));
    const port = String(env.PORT || 9080);
    for (const [name, value] of Object.entries({
      PUBLIC_API_URL: env.PUBLIC_API_URL,
      BACKEND_URL: env.BACKEND_URL,
      PAYU_SUCCESS_URL: cfg.successUrl,
      PAYU_FAILURE_URL: cfg.failureUrl,
      PAYU_WEBHOOK_URL: cfg.webhookUrl,
    })) {
      if (!value) continue;
      try {
        const url = new URL(value);
        if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
        if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.port !== port) {
          log.warn?.(`[PayU] ${name} port mismatch (expected API port ${port})`);
        }
      } catch {
        log.warn?.(`[PayU] ${name} must be an absolute HTTP(S) URL`);
      }
    }
    for (const [name, expected] of Object.entries({
      PAYU_BASE_URL: cfg.baseUrl,
      PAYU_VERIFY_URL: cfg.verifyApiUrl,
      PAYU_VERIFY_API_URL: cfg.verifyApiUrl,
    })) {
      if (env[name] && env[name].replace(/\/+$/, '') !== expected) {
        log.warn?.(`[PayU] ${name} differs from the configured ${cfg.mode} endpoint (${expected})`);
      }
    }
  } catch (error) {
    log.warn?.(`[PayU] ${error.message}`);
  }
}

export function validatePayUConfigOnStartup(log = console, env = process.env, dbConfigs = []) {
  const { allowProd } = validatePaymentEnvironmentOnStartup({ log, env, dbConfigs });
  const mode = (
    env.PAYU_MODE ||
    env.PAYU_ENVIRONMENT ||
    (allowProd && env.NODE_ENV === 'production' ? 'production' : 'test')
  ).toLowerCase();
  const isProd = allowProd && mode === 'production';
  const key = isProd
    ? env.PAYU_MERCHANT_KEY_PROD || env.PAYU_MERCHANT_KEY
    : env.PAYU_MERCHANT_KEY_TEST || env.PAYU_MERCHANT_KEY;
  const salt = isProd
    ? env.PAYU_MERCHANT_SALT_PROD || env.PAYU_MERCHANT_SALT
    : env.PAYU_MERCHANT_SALT_TEST || env.PAYU_MERCHANT_SALT;

  if (isProd) {
    if (!key || !salt) {
      const err = 'FATAL: PAYU_MERCHANT_KEY_PROD and PAYU_MERCHANT_SALT_PROD must be set in production.';
      log.error?.(err);
      throw new Error(err);
    }
    if (isKnownProdKey(key) || key === 'YOUR_PRODUCTION_KEY' || String(env.PAYU_MERCHANT_KEY_TEST || '').trim() === key) {
      const err = `FATAL: Non-production or misconfigured merchant key detected in production mode.`;
      log.error?.(err);
      throw new Error(err);
    }
    log.info?.(`[PayU Gateway] Initialized in PRODUCTION mode (key: ${key.slice(0, 3)}***)`);
  } else {
    log.warn?.(`[PayU Gateway] Operating in TEST mode (key: ${key ? `${key.slice(0, 3)}***` : 'UNSET'})`);
  }
}

export function getPayUPayoutConfig(env = process.env) {
  const allowProd = String(env.ALLOW_PROD_PAYMENTS || '').toLowerCase() === 'true';
  const mode = allowProd && env.PAYU_PAYOUT_MODE?.toLowerCase() === 'production' ? 'production' : 'test';
  return {
    enabled: isPayoutEnabled(env),
    mode,
    clientId: env.PAYU_PAYOUT_CLIENT_ID || '',
    clientSecret: env.PAYU_PAYOUT_CLIENT_SECRET || '',
    merchantId: env.PAYU_PAYOUT_MERCHANT_ID || '',
    tokenUrl:
      mode === 'production'
        ? 'https://payout.payumoney.com/payout/oauth/token'
        : 'https://uatoneapi.payu.in/payout/oauth/token',
    transferUrl:
      mode === 'production'
        ? 'https://payout.payumoney.com/payout/payment'
        : 'https://uatoneapi.payu.in/payout/v2/payment',
    statusUrl:
      mode === 'production'
        ? 'https://payout.payumoney.com/payout/merchant/getTransactionDetails'
        : 'https://uatoneapi.payu.in/payout/v2/merchant/getTransactionDetails',
    balanceUrl:
      mode === 'production'
        ? 'https://payout.payumoney.com/payout/merchant/getAccountDetail'
        : 'https://uatoneapi.payu.in/payout/v2/merchant/getAccountDetail',
  };
}

export function generatePayURequestHash({
  key,
  txnid,
  amount,
  productinfo,
  firstname,
  email,
  udf1 = '',
  udf2 = '',
  udf3 = '',
  udf4 = '',
  udf5 = '',
  salt,
}) {
  const hashString = `${key}|${txnid}|${amount}|${productinfo}|${firstname}|${email}|${udf1}|${udf2}|${udf3}|${udf4}|${udf5}||||||${salt}`;
  return sha512(hashString);
}

export function verifyPayUResponseHash(
  receivedHash,
  {
    salt,
    status,
    udf5 = '',
    udf4 = '',
    udf3 = '',
    udf2 = '',
    udf1 = '',
    email,
    firstname,
    productinfo,
    amount,
    txnid,
    key,
    additionalCharges,
    splitInfo,
  },
) {
  if (typeof receivedHash !== 'string' || !/^[0-9a-fA-F]{128}$/.test(receivedHash)) {
    return false;
  }
  const prefix = additionalCharges == null || additionalCharges === '' ? '' : `${additionalCharges}|`;
  const split = splitInfo == null || splitInfo === '' ? '' : `${splitInfo}|`;
  const hashString = `${prefix}${salt}|${status}|${split}|||||${udf5}|${udf4}|${udf3}|${udf2}|${udf1}|${email}|${firstname}|${productinfo}|${amount}|${txnid}|${key}`;
  const computed = sha512(hashString);
  return crypto.timingSafeEqual(
    Buffer.from(computed, 'hex'),
    Buffer.from(receivedHash.toLowerCase(), 'hex'),
  );
}

export function mapPayUStatusToTopUp(payuStatus) {
  const s = String(payuStatus || '').trim().toLowerCase();
  if (s === 'success') return 'success';
  if (s === 'failure' || s === 'failed' || s === 'usercancelled') return 'failed';
  return 'pending';
}
