import crypto from 'node:crypto';

function sha512(input) {
  return crypto.createHash('sha512').update(String(input)).digest('hex');
}

export function getPayUConfig(env = process.env) {
  const envModeRaw = (
    env.PAYU_MODE ||
    env.PAYU_ENVIRONMENT ||
    (env.NODE_ENV === 'production' ? 'production' : 'test')
  ).toLowerCase();

  const mode = envModeRaw === 'production' ? 'production' : 'test';
  const key =
    (mode === 'production'
      ? env.PAYU_MERCHANT_KEY_PROD || env.PAYU_MERCHANT_KEY
      : env.PAYU_MERCHANT_KEY_TEST || env.PAYU_MERCHANT_KEY) || '';
  const salt =
    (mode === 'production'
      ? env.PAYU_MERCHANT_SALT_PROD || env.PAYU_MERCHANT_SALT
      : env.PAYU_MERCHANT_SALT_TEST || env.PAYU_MERCHANT_SALT) || '';

  if (!key || !salt) {
    throw new Error(
      `PayU ${mode} credentials are not configured. Set PAYU_MERCHANT_KEY_${mode.toUpperCase()} and PAYU_MERCHANT_SALT_${mode.toUpperCase()} in .env`,
    );
  }

  return {
    mode,
    key,
    salt,
    baseUrl: mode === 'production' ? 'https://secure.payu.in' : 'https://test.payu.in',
    successUrl: env.PAYU_SUCCESS_URL || 'http://localhost:8080/data/ev/payu/success',
    failureUrl: env.PAYU_FAILURE_URL || 'http://localhost:8080/data/ev/payu/failure',
    webhookUrl: env.PAYU_WEBHOOK_URL,
    verifyApiUrl:
      mode === 'production'
        ? 'https://info.payu.in/merchant/postservice.php?form=2'
        : 'https://test.payu.in/merchant/postservice.php?form=2',
  };
}

export function validatePayUConfigOnStartup(log = console, env = process.env) {
  const mode = (
    env.PAYU_MODE ||
    env.PAYU_ENVIRONMENT ||
    (env.NODE_ENV === 'production' ? 'production' : 'test')
  ).toLowerCase();
  const isProd = mode === 'production';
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
    if (key === 'y5WL7I' || key === 'Eu4hA6' || key === 'YOUR_PRODUCTION_KEY') {
      const err = `FATAL: Test merchant key '${key}' detected in production mode.`;
      log.error?.(err);
      throw new Error(err);
    }
    log.info?.(`[PayU Gateway] Initialized in PRODUCTION mode (key: ${key.slice(0, 3)}***)`);
  } else {
    log.warn?.(`[PayU Gateway] Operating in TEST mode (key: ${key ? `${key.slice(0, 3)}***` : 'UNSET'})`);
  }
}

export function getPayUPayoutConfig(env = process.env) {
  const mode = env.PAYU_PAYOUT_MODE?.toLowerCase() === 'production' ? 'production' : 'test';
  return {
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
  },
) {
  if (typeof receivedHash !== 'string' || !/^[0-9a-fA-F]{128}$/.test(receivedHash)) {
    return false;
  }
  const hashString = `${salt}|${status}||||||${udf5}|${udf4}|${udf3}|${udf2}|${udf1}|${email}|${firstname}|${productinfo}|${amount}|${txnid}|${key}`;
  const computed = sha512(hashString);
  return crypto.timingSafeEqual(
    Buffer.from(computed, 'hex'),
    Buffer.from(receivedHash.toLowerCase(), 'hex'),
  );
}

export function mapPayUStatusToTopUp(payuStatus) {
  const s = String(payuStatus || '').toLowerCase();
  if (s === 'success') return 'success';
  if (s === 'pending' || s === 'not found' || s === 'not_found' || s === 'notfound') return 'pending';
  return 'failed';
}
