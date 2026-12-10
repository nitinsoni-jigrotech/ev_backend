import crypto from 'node:crypto';
import { createJakharModels } from '../../models/index.js';
import {
  generatePayURequestHash,
  getPayUConfig,
  verifyPayUResponseHash,
} from '../../utils/payu.js';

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
    const dbConfig = await this.models.PaymentGatewayConfig?.findByPk('payu').catch(() => null);
    return getPayUConfig(process.env, dbConfig);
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
    const dbConfig = await this.models.PaymentGatewayConfig?.findByPk('jigropay').catch(() => null);
    const mode = /^(production|prod|live)$/i.test(process.env.JIGROPAY_MODE || dbConfig?.mode)
      ? 'production' : 'test';
    const dbMode = /^(production|prod|live)$/i.test(dbConfig?.mode) ? 'production' : 'test';
    const modeCredentials = mode === 'production' ? dbConfig?.productionCredentials : dbConfig?.testCredentials;
    const credentials = modeCredentials || (dbMode === mode ? dbConfig?.credentials : undefined);
    const baseUrl = (credentials?.baseUrl || process.env.JIGROPAY_BASE_URL || 'https://api.jigropay.com').replace(/\/+$/, '');
    return {
      mode,
      baseUrl,
      memberCode: credentials?.memberCode || process.env.JIGROPAY_MEMBER_CODE || '',
      apiKey: credentials?.apiKey || (mode === 'production' && process.env.JIGROPAY_API_KEY_PROD) || process.env.JIGROPAY_API_KEY || '',
      secretKey: credentials?.secretKey || (mode === 'production' && process.env.JIGROPAY_SECRET_KEY_PROD) || process.env.JIGROPAY_SECRET_KEY || '',
    };
  }

  async getAuthToken(cfg) {
    const url = new URL(cfg.baseUrl);
    if (url.protocol !== 'https:' || url.username || url.password) {
      throw new Error('JigroPay requires an HTTPS endpoint without embedded credentials');
    }
    if (String(process.env.ALLOW_PROD_PAYMENTS).toLowerCase() !== 'true' &&
        (cfg.mode === 'production' || /^(prod|live)\./i.test(url.hostname) || /\/prod(?:\/|$)/i.test(url.pathname))) {
      throw new Error('JigroPay production endpoint is blocked by ALLOW_PROD_PAYMENTS');
    }
    if (!cfg.memberCode || !cfg.apiKey) {
      throw new Error(`JigroPay ${cfg.mode} credentials missing: member code or API key`);
    }
    try {
      const res = await this.fetchFn(`${cfg.baseUrl}/api/Auth/GenerateToken`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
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

    const token = await this.getAuthToken(cfg);
    const payInRes = await this.fetchFn(`${cfg.baseUrl}/api/PayIn/Create`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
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
    const payInData = await payInRes.json();
    if (payInData && payInData.isSuccess === false) {
      throw new Error(payInData.message || 'JigroPay payment creation failed');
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
