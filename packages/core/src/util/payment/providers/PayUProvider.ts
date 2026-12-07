// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import type { IPaymentGatewayProvider, InitiatePaymentParams, InitiatePaymentResponse, VerifyPaymentResult } from '../IPaymentGatewayProvider.js';
import { getPayUConfig } from '../../payu/payuConfig.js';
import { generatePayURequestHash, verifyPayUResponseHash } from '../../payu/payuHash.js';
import { WalletTopUp, WalletTopUpStatus } from '../../../dal/layers/sequelize/model/WalletTopUp.js';
import { WalletTransaction } from '../../../dal/layers/sequelize/model/WalletTransaction.js';
import { PaymentGatewayConfig } from '../../../dal/layers/sequelize/model/PaymentGatewayConfig.js';
import crypto from 'crypto';

export class PayUProvider implements IPaymentGatewayProvider {
  readonly id = 'payu';
  readonly displayName = 'PayU';

  public async resolveConfig() {
    let envCfg: any = {};
    try {
      envCfg = getPayUConfig();
    } catch (_e) {
      // Ignore env error if DB config handles it
    }

    try {
      const dbConfig = await PaymentGatewayConfig.findByPk('payu');
      if (dbConfig || envCfg.key) {
        const mode = (dbConfig?.mode || envCfg.mode || 'test').toLowerCase();
        const isProd = mode === 'production';

        const activeCreds = isProd
          ? dbConfig?.productionCredentials || dbConfig?.credentials
          : dbConfig?.testCredentials || dbConfig?.credentials;

        const key =
          activeCreds?.merchantKey ||
          activeCreds?.key ||
          (isProd ? process.env.PAYU_MERCHANT_KEY_PROD : process.env.PAYU_MERCHANT_KEY_TEST) ||
          envCfg.key ||
          'Eu4hA6';

        const salt =
          activeCreds?.merchantSalt ||
          activeCreds?.salt ||
          (isProd ? process.env.PAYU_MERCHANT_SALT_PROD : process.env.PAYU_MERCHANT_SALT_TEST) ||
          envCfg.salt ||
          'ZjXudXwOjj6favHzET2UFuG9DhcGdAq7';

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
    } catch (_err) {
      // Fallback to env config
    }
    return envCfg;
  }

  async initiatePayment(params: InitiatePaymentParams): Promise<InitiatePaymentResponse> {
    const cfg = await this.resolveConfig();
    const amount = Number(params.amount);
    if (isNaN(amount) || amount < 1) {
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

    await WalletTopUp.create({
      id: txnid,
      userId: params.userId,
      amount,
      status: WalletTopUpStatus.Processing,
      paymentMethod: params.paymentMethod || 'payu',
      paymentGateway: 'payu',
      paymentMethodLabel: params.paymentMethodLabel || 'PayU',
      upiId: params.upiId || undefined,
    } as any);

    await WalletTransaction.create({
      id: crypto.randomUUID(),
      userId: params.userId,
      type: 'credit',
      amount,
      title: 'Wallet Top-Up',
      category: 'topup',
      status: 'Pending',
      description: `Wallet top-up via PayU (₹${amountStr})`,
      reference: txnid,
    } as any);

    const userCredential = email ? `${cfg.key}:${email}` : `${cfg.key}:default`;
    const vasHash = crypto
      .createHash('sha512')
      .update(`${cfg.key}|vas_for_mobile_sdk|default|${cfg.salt}`)
      .digest('hex');
    const paymentRelatedDetailsHash = crypto
      .createHash('sha512')
      .update(`${cfg.key}|payment_related_details_for_mobile_sdk|${userCredential}|${cfg.salt}`)
      .digest('hex');
    const ibiboHash = crypto
      .createHash('sha512')
      .update(`${cfg.key}|get_merchant_ibibo_codes|default|${cfg.salt}`)
      .digest('hex');
    const verifyHash = crypto
      .createHash('sha512')
      .update(`${cfg.key}|verify_payment|${txnid}|${cfg.salt}`)
      .digest('hex');

    return {
      gateway: 'payu',
      topUpId: txnid,
      amount: amountStr,
      currency: 'INR',
      sdkData: {
        payuBaseUrl: cfg.baseUrl,
        merchantKey: cfg.key,
        merchantSalt: cfg.salt,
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

  async verifyPayment(payload: any): Promise<VerifyPaymentResult> {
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
