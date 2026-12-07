// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import type { IPaymentGatewayProvider, InitiatePaymentParams, InitiatePaymentResponse, VerifyPaymentResult } from '../IPaymentGatewayProvider.js';
import { WalletTopUp, WalletTopUpStatus } from '../../../dal/layers/sequelize/model/WalletTopUp.js';
import { WalletTransaction } from '../../../dal/layers/sequelize/model/WalletTransaction.js';
import { PaymentGatewayConfig } from '../../../dal/layers/sequelize/model/PaymentGatewayConfig.js';
import crypto from 'crypto';

export class JigroPayProvider implements IPaymentGatewayProvider {
  readonly id = 'jigropay';
  readonly displayName = 'JigroPay';

  private async resolveConfig() {
    try {
      const dbConfig = await PaymentGatewayConfig.findByPk('jigropay');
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

        return {
          memberCode: activeCreds?.memberCode || process.env.JIGROPAY_MEMBER_CODE || 'JGP5703260',
          apiKey: activeCreds?.apiKey || process.env.JIGROPAY_API_KEY || '40930368B2E843A3A499',
          secretKey: activeCreds?.secretKey || process.env.JIGROPAY_SECRET_KEY || 'BEF7F02150214D24A1D192E9F168F15416E',
          baseUrl,
          mode,
        };
      }
    } catch (_err) {
      // Fallback
    }
    return {
      memberCode: process.env.JIGROPAY_MEMBER_CODE || 'JGP5703260',
      apiKey: process.env.JIGROPAY_API_KEY || '40930368B2E843A3A499',
      secretKey: process.env.JIGROPAY_SECRET_KEY || 'BEF7F02150214D24A1D192E9F168F15416E',
      baseUrl: process.env.JIGROPAY_BASE_URL || 'https://api.jigropay.com',
      mode: 'test',
    };
  }

  private async getAuthToken(cfg: { memberCode: string; apiKey: string; baseUrl: string }): Promise<string> {
    try {
      const res = await fetch(`${cfg.baseUrl}/api/Auth/GenerateToken`, {
        method: 'POST',
        headers: {
          'accept': '*/*',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          memberCode: cfg.memberCode,
          apiKey: cfg.apiKey,
        }),
      });

      const data: any = await res.json();
      if (data && typeof data === 'object') {
        if (data.isSuccess === false || data.status === false) {
          throw new Error(data.message || data.msg || 'Invalid Member Code or API Key');
        }
        return data.token || data.data?.token || data.jwtToken || data.accessToken || (typeof data.data === 'string' ? data.data : '');
      }
      return typeof data === 'string' ? data : '';
    } catch (e: any) {
      throw new Error(`JigroPay Auth Failed: ${e.message}`);
    }
  }

  async initiatePayment(params: InitiatePaymentParams): Promise<InitiatePaymentResponse> {
    const cfg = await this.resolveConfig();
    const amount = Number(params.amount);
    if (isNaN(amount) || amount < 10) {
      throw new Error('Minimum payment amount for JigroPay is ₹10.00');
    }

    const txnid = `JGP${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const amountNum = Math.round(amount);

    let payInData: any = {};
    try {
      const token = await this.getAuthToken(cfg);
      const payInRes = await fetch(`${cfg.baseUrl}/api/PayIn/Create`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
          'MemberCode': cfg.memberCode,
          'ApiSecretKey': cfg.secretKey,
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
    } catch (apiErr: any) {
      throw new Error(`JigroPay API Error: ${apiErr.message}`);
    }

    await WalletTopUp.create({
      id: txnid,
      userId: params.userId,
      amount,
      status: WalletTopUpStatus.Processing,
      paymentMethod: params.paymentMethod || 'jigropay',
      paymentGateway: 'jigropay',
      paymentMethodLabel: params.paymentMethodLabel || 'JigroPay',
    } as any);

    await WalletTransaction.create({
      id: crypto.randomUUID(),
      userId: params.userId,
      type: 'credit',
      amount,
      title: 'Wallet Top-Up',
      category: 'topup',
      status: 'Pending',
      description: `Wallet top-up via JigroPay (₹${amount.toFixed(2)})`,
      reference: txnid,
    } as any);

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

  async verifyPayment(payload: any): Promise<VerifyPaymentResult> {
    const rawStatus = payload.status || payload.Status || payload.paymentStatus || payload.code || payload.statusCode;
    const isSuccess = rawStatus === 'Success' || rawStatus === 'SUCCESS' || rawStatus === 'COMPLETED' || rawStatus === 'SUCCESSFUL' || rawStatus === '200' || rawStatus === 200 || rawStatus === '00';
    const isPending = rawStatus === 'PENDING' || rawStatus === 'Processing' || rawStatus === 'NEW' || rawStatus === 'CREATED';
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

