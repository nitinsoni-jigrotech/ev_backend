import crypto from 'node:crypto';
import { createJakharModels } from '../../models/index.js';
import {
  generatePayURequestHash,
  getPayUConfig,
  verifyPayUResponseHash,
} from '../../utils/payu.js';
import { isSafeTestMode, logSafeMode, maskEmail, maskPhone, maskToken } from '../../utils/safeMode.js';

export class PaymentGatewayRegistry {
  static _instance = null;

  constructor() {
    this.providers = new Map();
  }

  static getInstance() {
    if (!PaymentGatewayRegistry._instance) {
      PaymentGatewayRegistry._instance = new PaymentGatewayRegistry();
    }
    return PaymentGatewayRegistry._instance;
  }

  register(provider) {
    this.providers.set(String(provider.id).toLowerCase(), provider);
  }

  getProvider(gatewayId) {
    const key = String(gatewayId).toLowerCase();
    const provider = this.providers.get(key);
    if (!provider) {
      throw new Error(`Payment gateway provider '${gatewayId}' is not registered in PaymentGatewayRegistry.`);
    }
    return provider;
  }

  hasProvider(gatewayId) {
    return this.providers.has(String(gatewayId).toLowerCase());
  }

  getAllProviders() {
    return Array.from(this.providers.values());
  }
}

export class PayUProvider {
  constructor(deps = {}) {
    this.id = 'payu';
    this.displayName = 'PayU';
    this.models = deps.models || createJakharModels(deps.logger || console);
  }

  async resolveConfig() {
    let envCfg = {};
    try {
      envCfg = getPayUConfig();
    } catch {
      // Allow DB credentials fallback in non-prod or DB-configured environments
    }

    try {
      const dbConfig = await this.models.PaymentGatewayConfig.findByPk('payu').catch(() => null);
      if (dbConfig || envCfg.key) {
        const allowProd = String(process.env.ALLOW_PROD_PAYMENTS || '').toLowerCase() === 'true';
        const rawMode = (dbConfig?.mode || envCfg.mode || (allowProd && process.env.NODE_ENV === 'production' ? 'production' : 'test')).toLowerCase();
        const mode = allowProd && rawMode === 'production' ? 'production' : 'test';
        const isProd = mode === 'production';

        const activeCreds = isProd
          ? dbConfig?.productionCredentials || dbConfig?.credentials
          : dbConfig?.testCredentials || dbConfig?.credentials;

        const key =
          activeCreds?.merchantKey ||
          activeCreds?.key ||
          (isProd ? process.env.PAYU_MERCHANT_KEY_PROD : process.env.PAYU_MERCHANT_KEY_TEST) ||
          envCfg.key ||
          (!isProd ? process.env.PAYU_MERCHANT_KEY || '' : '');

        const salt =
          activeCreds?.merchantSalt ||
          activeCreds?.salt ||
          (isProd ? process.env.PAYU_MERCHANT_SALT_PROD : process.env.PAYU_MERCHANT_SALT_TEST) ||
          envCfg.salt ||
          (!isProd ? process.env.PAYU_MERCHANT_SALT || '' : '');

        if (!key || !salt) {
          throw new Error(`PayU ${mode} credentials are not configured.`);
        }

        let baseUrl = activeCreds?.baseUrl;
        if (!baseUrl || (!isProd && baseUrl.includes('secure.payu.in')) || (isProd && baseUrl.includes('test.payu.in'))) {
          baseUrl = isProd ? 'https://secure.payu.in' : 'https://test.payu.in';
        }
        baseUrl = baseUrl.replace(/\/_payment\/?$/, '').replace(/\/+$/, '');

        const verifyApiUrl = isProd
          ? 'https://info.payu.in/merchant/postservice.php?form=2'
          : 'https://test.payu.in/merchant/postservice.php?form=2';

        return {
          ...envCfg,
          key,
          salt,
          mode,
          baseUrl,
          verifyApiUrl,
          successUrl: envCfg.successUrl || process.env.PAYU_SUCCESS_URL || 'http://localhost:8080/data/ev/payu/success',
          failureUrl: envCfg.failureUrl || process.env.PAYU_FAILURE_URL || 'http://localhost:8080/data/ev/payu/failure',
        };
      }
    } catch (err) {
      if (envCfg.key && envCfg.salt) return envCfg;
      throw err;
    }

    if (!envCfg.key || !envCfg.salt) {
      throw new Error('PayU credentials are not configured.');
    }
    return envCfg;
  }

  async initiatePayment(params) {
    const cfg = await this.resolveConfig();
    const amount = Number(params.amount);
    if (Number.isNaN(amount) || amount < 1) {
      throw new Error('Invalid amount for PayU top-up');
    }

    const txnid = `wtu${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    const amountStr = amount.toFixed(2);
    const productinfo = params.productinfo || 'EV Wallet Top-Up';
    const firstname = params.firstname || 'User';
    const email = params.email || '';
    const phone = params.phone || '';

    const udf1 = params.udf1 || '';
    const udf2 = params.udf2 || '';
    const udf3 = params.udf3 || '';
    const udf4 = params.udf4 || '';
    const udf5 = params.udf5 || '';

    const hash = generatePayURequestHash({
      key: cfg.key,
      txnid,
      amount: amountStr,
      productinfo,
      firstname,
      email,
      udf1,
      udf2,
      udf3,
      udf4,
      udf5,
      salt: cfg.salt,
    });

    await this.models.WalletTopUp.create({
      id: txnid,
      userId: params.userId,
      amount,
      status: 'processing',
      paymentMethod: params.paymentMethod || 'payu',
      paymentGateway: 'payu',
      paymentMethodLabel: params.paymentMethodLabel || 'PayU',
      upiId: params.upiId || null,
    });

    await this.models.WalletTransaction.create({
      id: crypto.randomUUID(),
      userId: params.userId,
      type: 'credit',
      amount,
      title: 'Wallet Top-Up',
      category: 'topup',
      status: 'Pending',
      description: `Wallet top-up via PayU (₹${amountStr})`,
      reference: txnid,
    });

    const userCredential = email ? `${cfg.key}:${email}` : `${cfg.key}:default`;
    const vasHash = crypto.createHash('sha512').update(`${cfg.key}|vas_for_mobile_sdk|default|${cfg.salt}`).digest('hex');
    const paymentRelatedDetailsHash = crypto.createHash('sha512').update(`${cfg.key}|payment_related_details_for_mobile_sdk|${userCredential}|${cfg.salt}`).digest('hex');
    const ibiboHash = crypto.createHash('sha512').update(`${cfg.key}|get_merchant_ibibo_codes|default|${cfg.salt}`).digest('hex');
    const verifyHash = crypto.createHash('sha512').update(`${cfg.key}|verify_payment|${txnid}|${cfg.salt}`).digest('hex');

    return {
      gateway: 'payu',
      topUpId: txnid,
      amount: amountStr,
      currency: 'INR',
      sdkData: {
        payuBaseUrl: cfg.baseUrl,
        merchantKey: cfg.key,
        ...(process.env.SECURITY_HIDE_PAYU_SALT !== 'true' ? { merchantSalt: cfg.salt } : {}),
        surl: cfg.successUrl,
        furl: cfg.failureUrl,
        environment: cfg.mode === 'production' ? 0 : 1,
        userCredential,
        transactionId: txnid,
        amount: amountStr,
        productInfo: productinfo,
        phone,
        email,
        firstName: firstname,
        udf1,
        udf2,
        udf3,
        udf4,
        udf5,
        hashMap: {
          paymentHash: hash,
          vasHash,
          paymentRelatedDetailsHash,
          getMerchantIbiboCodesHash: ibiboHash,
          verifyPaymentHash: verifyHash,
        },
      },
    };
  }

  async verifyPayment(payload = {}) {
    const cfg = await this.resolveConfig();
    const hashValid = verifyPayUResponseHash(payload.hash || '', {
      key: cfg.key,
      txnid: payload.txnid || '',
      amount: payload.amount || '',
      productinfo: payload.productinfo || '',
      firstname: payload.firstname || '',
      email: payload.email || '',
      udf1: payload.udf1 || '',
      udf2: payload.udf2 || '',
      udf3: payload.udf3 || '',
      udf4: payload.udf4 || '',
      udf5: payload.udf5 || '',
      status: payload.status || '',
      salt: cfg.salt,
    });

    return {
      success: hashValid && payload.status === 'success',
      txnid: payload.txnid,
      status: payload.status,
      rawResponse: payload,
    };
  }
}

export class JigroPayProvider {
  constructor(deps = {}) {
    this.id = 'jigropay';
    this.displayName = 'JigroPay';
    this.models = deps.models || createJakharModels(deps.logger || console);
    this.fetchFn = deps.fetch || fetch;
  }

  async resolveConfig() {
    try {
      const dbConfig = await this.models.PaymentGatewayConfig.findByPk('jigropay').catch(() => null);
      if (dbConfig) {
        const mode = (dbConfig.mode || 'test').toLowerCase();
        const isProd = mode === 'production';
        const activeCreds = isProd
          ? dbConfig.productionCredentials || dbConfig.credentials
          : dbConfig.testCredentials || dbConfig.credentials;

        let baseUrl = activeCreds?.baseUrl || 'https://api.jigropay.com';
        if (baseUrl.includes('jigropay.in') || !baseUrl.includes('api.')) {
          baseUrl = 'https://api.jigropay.com';
        }
        baseUrl = baseUrl.replace(/\/+$/, '');

        const memberCode = activeCreds?.memberCode || process.env.JIGROPAY_MEMBER_CODE || '';
        const apiKey = activeCreds?.apiKey || process.env.JIGROPAY_API_KEY || '';
        const secretKey = activeCreds?.secretKey || process.env.JIGROPAY_SECRET_KEY || '';

        return { memberCode, apiKey, secretKey, baseUrl, mode };
      }
    } catch {
      // Fallback to env
    }
    const isProd = process.env.NODE_ENV === 'production';
    return {
      memberCode: process.env.JIGROPAY_MEMBER_CODE || '',
      apiKey: process.env.JIGROPAY_API_KEY || '',
      secretKey: process.env.JIGROPAY_SECRET_KEY || '',
      baseUrl: process.env.JIGROPAY_BASE_URL || 'https://api.jigropay.com',
      mode: isProd ? 'production' : 'test',
    };
  }

  async getAuthToken(cfg) {
    if (isSafeTestMode()) {
      logSafeMode('JigroPay Auth/GenerateToken', maskToken(cfg?.memberCode || 'member'), `mode=${cfg?.mode || 'test'}`);
      return 'safe-mode-jigropay-token';
    }
    try {
      const res = await this.fetchFn(`${cfg.baseUrl}/api/Auth/GenerateToken`, {
        method: 'POST',
        headers: { accept: '*/*', 'Content-Type': 'application/json' },
        body: JSON.stringify({ memberCode: cfg.memberCode, apiKey: cfg.apiKey }),
      });
      const data = await res.json();
      if (data && typeof data === 'object') {
        if (data.isSuccess === false || data.status === false) {
          throw new Error(data.message || data.msg || 'Invalid Member Code or API Key');
        }
        return data.token || data.data?.token || data.jwtToken || data.accessToken || (typeof data.data === 'string' ? data.data : '');
      }
      return typeof data === 'string' ? data : '';
    } catch (e) {
      throw new Error(`JigroPay Auth Failed: ${e.message}`);
    }
  }

  async initiatePayment(params) {
    const cfg = await this.resolveConfig();
    const amount = Number(params.amount);
    if (Number.isNaN(amount) || amount < 10) {
      throw new Error('Minimum payment amount for JigroPay is ₹10.00');
    }

    const txnid = `JGP${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const amountNum = Math.round(amount);

    let payInData;
    if (isSafeTestMode()) {
      logSafeMode('JigroPay PayIn/Create', maskEmail(params.email) !== '***' ? maskEmail(params.email) : maskPhone(params.phone), `txnid=${txnid}, amount=${amountNum}`);
      payInData = {
        isSuccess: true,
        safeMode: true,
        data: { paymentLink: `${cfg.baseUrl}/safe-mode/pay/${txnid}`, orderId: txnid },
      };
    } else {
      const token = await this.getAuthToken(cfg);
      const payInRes = await this.fetchFn(`${cfg.baseUrl}/api/PayIn/Create`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          MemberCode: cfg.memberCode,
          ApiSecretKey: cfg.secretKey,
        },
        body: JSON.stringify({
          txnId: txnid,
          name: params.firstname || 'User',
          amount: amountNum,
          mobileNo: params.phone || '9876543210',
          emailAddress: params.email || 'user@example.com',
          remark: params.productinfo || 'EV Wallet Top-Up',
        }),
      });
      payInData = await payInRes.json();
      if (payInData && payInData.isSuccess === false) {
        throw new Error(payInData.message || 'JigroPay payment creation failed');
      }
    }

    await this.models.WalletTopUp.create({
      id: txnid,
      userId: params.userId,
      amount,
      status: 'processing',
      paymentMethod: params.paymentMethod || 'jigropay',
      paymentGateway: 'jigropay',
      paymentMethodLabel: params.paymentMethodLabel || 'JigroPay',
    });

    await this.models.WalletTransaction.create({
      id: crypto.randomUUID(),
      userId: params.userId,
      type: 'credit',
      amount,
      title: 'Wallet Top-Up',
      category: 'topup',
      status: 'Pending',
      description: `Wallet top-up via JigroPay (₹${amount.toFixed(2)})`,
      reference: txnid,
    });

    const paymentUrl = payInData?.data?.paymentLink || payInData?.paymentLink || payInData?.data?.url || null;

    return {
      gateway: 'jigropay',
      topUpId: txnid,
      amount: amount.toFixed(2),
      currency: 'INR',
      sdkData: {
        environmentMode: cfg.mode,
        paymentUrl,
        raw: payInData,
      },
    };
  }

  async verifyPayment(payload = {}) {
    const rawStatus = payload.status || payload.Status || payload.paymentStatus || payload.code || payload.statusCode;
    const isSuccess = ['Success', 'SUCCESS', 'COMPLETED', 'SUCCESSFUL', '200', 200, '00'].includes(rawStatus);
    const isPending = ['PENDING', 'Processing', 'NEW', 'CREATED'].includes(rawStatus);
    const refId = payload.referenceid || payload.txnId || payload.txnid || payload.transactionId || payload.orderId;
    const normalizedStatus = isSuccess ? 'Success' : (isPending ? 'Pending' : 'Failed');
    return {
      success: isSuccess,
      txnid: refId,
      status: normalizedStatus,
      rawResponse: payload,
    };
  }
}

export function initDefaultPaymentGateways(deps = {}) {
  const registry = PaymentGatewayRegistry.getInstance();
  registry.register(new PayUProvider(deps));
  registry.register(new JigroPayProvider(deps));
  return registry;
}
