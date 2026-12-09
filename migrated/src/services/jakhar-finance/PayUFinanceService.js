import crypto from 'node:crypto';
import { query, queryAll, queryOne, withTransaction } from '../../db/index.js';
import { createJakharModels } from '../../models/index.js';
import { escapeHtml } from '../../utils/escape.js';
import {
  generatePayURequestHash,
  getPayUConfig,
  getPayUPayoutConfig,
  isPayoutEnabled,
  mapPayUStatusToTopUp,
  verifyPayUResponseHash,
} from '../../utils/payu.js';
import { isSafeTestMode, logSafeMode, maskEmail, maskPhone, maskToken } from '../../utils/safeMode.js';
import { JigroPayProvider, PaymentGatewayRegistry, PayUProvider } from './paymentGateways.js';

export const WalletTopUpStatus = {
  Pending: 'pending',
  Processing: 'processing',
  Success: 'success',
  Failed: 'failed',
};

export class FinanceError extends Error {
  constructor(message, statusCode = 400, code = 'FINANCE_ERROR', details) {
    super(message);
    this.name = 'FinanceError';
    this.statusCode = statusCode;
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export function generateVerifyHash(key, command, var1, salt) {
  return crypto.createHash('sha512').update(`${key}|${command}|${var1}|${salt}`).digest('hex');
}

export function parsePayUMethod(payuData) {
  if (!payuData || typeof payuData !== 'object') return {};

  const mode = String(payuData.mode || payuData.payment_mode || payuData.paymentMode || '').toUpperCase();
  const bankcode = payuData.bankcode || payuData.bankCode || '';
  const cardnum = payuData.cardnum || payuData.card_no || payuData.cardNo || '';
  const upiId = payuData.upi_va || payuData.upiId || (mode === 'UPI' ? payuData.field9 : undefined);

  let paymentMethod;
  let paymentMethodLabel;

  if (mode === 'UPI' || mode.includes('UPI')) {
    paymentMethod = 'upi';
    paymentMethodLabel = upiId ? `UPI (${upiId})` : bankcode ? `UPI (${bankcode})` : 'UPI';
  } else if (mode === 'CC' || mode === 'DC' || mode.includes('CARD')) {
    paymentMethod = 'card';
    const brand = payuData.card_type || (mode === 'CC' ? 'Credit Card' : 'Debit Card');
    const last4 = cardnum ? cardnum.slice(-4) : '';
    paymentMethodLabel = last4 ? `${brand} •••• ${last4}` : brand;
  } else if (mode === 'NB' || mode.includes('NET')) {
    paymentMethod = 'netbanking';
    paymentMethodLabel = bankcode ? `Net Banking (${bankcode})` : 'Net Banking';
  } else if (mode === 'CASH' || mode === 'WALLET') {
    paymentMethod = 'wallet';
    paymentMethodLabel = bankcode ? `Wallet (${bankcode})` : 'Wallet';
  } else if (mode) {
    paymentMethod = mode.toLowerCase();
    paymentMethodLabel = `PayU (${mode})`;
  }

  return { paymentMethod, paymentMethodLabel, upiId };
}

export class PayUFinanceService {
  constructor(deps = {}) {
    this.models = deps.models || createJakharModels(deps.logger || console);
    this.payuProvider = deps.payuProvider || new PayUProvider({ models: this.models, logger: deps.logger });
    this.jigroProvider = deps.jigroProvider || new JigroPayProvider({ models: this.models, logger: deps.logger, fetch: deps.fetch });
    this.registry = deps.registry || PaymentGatewayRegistry.getInstance();
    if (!this.registry.hasProvider('payu')) this.registry.register(this.payuProvider);
    if (!this.registry.hasProvider('jigropay')) this.registry.register(this.jigroProvider);
    this.fetchFn = deps.fetch || fetch;
    this.logger = deps.logger || console;
  }

  async resolveActivePayUConfig() {
    try {
      return await this.payuProvider.resolveConfig();
    } catch {
      return getPayUConfig();
    }
  }

  async _upsertWalletTransaction(tx, { userId, amount, title, status, description, reference, paymentMode }) {
    const existing = await queryOne(
      `SELECT * FROM "WalletTransactions" WHERE "reference" = $1 LIMIT 1`,
      [reference],
      tx,
    );
    if (existing) {
      await query(
        `UPDATE "WalletTransactions" SET "status" = $1, "description" = COALESCE($2, "description"), "updatedAt" = NOW() WHERE "id" = $3`,
        [status, description || null, existing.id],
        tx,
      );
      return existing.id;
    }
    const id = crypto.randomUUID();
    await query(
      `INSERT INTO "WalletTransactions"
       ("id","userId","type","amount","title","category","status","description","reference","paymentMode","createdAt","updatedAt")
       VALUES ($1, $2, 'credit', $3, $4, 'topup', $5, $6, $7, $8, NOW(), NOW())`,
      [id, userId, amount, title, status, description, reference, paymentMode || 'PayU'],
      tx,
    );
    return id;
  }

  async processTopUpResult(txnid, result, gatewayRef, failureReason, payuData) {
    if (!txnid || txnid === 'none' || txnid === 'undefined' || String(txnid).trim() === '') {
      this.logger.warn?.(`[PayU] processTopUpResult called with invalid txnid='${txnid}'. Skipping.`);
      return { updated: false };
    }

    const parsedMethod = parsePayUMethod(payuData);

    return withTransaction(async (tx) => {
      const topUp = await queryOne(`SELECT * FROM "WalletTopUps" WHERE "id" = $1 FOR UPDATE`, [txnid], tx);
      if (!topUp) {
        this.logger.warn?.(`[PayU] Top-up not found for txnid=${txnid}`);
        return { updated: false, notFound: true };
      }

      if (topUp.status === WalletTopUpStatus.Success) {
        return { updated: false, duplicate: true, topUp };
      }
      if (topUp.status === WalletTopUpStatus.Failed && result === 'failed') {
        return { updated: false, duplicate: true, topUp };
      }

      if (result === 'failed') {
        const res = await query(
          `UPDATE "WalletTopUps"
           SET "status" = 'failed',
               "failureReason" = $1,
               "completedAt" = NOW(),
               "gatewayRef" = COALESCE($2, "gatewayRef"),
               "paymentMethod" = COALESCE($3, "paymentMethod"),
               "paymentMethodLabel" = COALESCE($4, "paymentMethodLabel"),
               "upiId" = COALESCE($5, "upiId"),
               "updatedAt" = NOW()
           WHERE "id" = $6 AND "status" IN ('processing', 'pending')
           RETURNING *`,
          [
            failureReason || 'Payment failed',
            gatewayRef || null,
            parsedMethod.paymentMethod || null,
            parsedMethod.paymentMethodLabel || null,
            parsedMethod.upiId || null,
            txnid,
          ],
          tx,
        );
        if (res.rowCount > 0) {
          await this._upsertWalletTransaction(tx, {
            userId: topUp.userId,
            amount: topUp.amount,
            title: 'Wallet Top-Up (PayU)',
            status: 'Failed',
            description: `PayU top-up failed ₹${topUp.amount} — ref: ${gatewayRef || txnid} (${failureReason || 'Payment failed'})`,
            reference: txnid,
            paymentMode: parsedMethod.paymentMethodLabel || topUp.paymentMethodLabel || topUp.paymentMethod || 'PayU',
          });
        }
        return { updated: res.rowCount > 0, topUp: res.rows?.[0] || topUp };
      }

      if (result === 'pending') {
        await query(
          `UPDATE "WalletTopUps"
           SET "status" = 'pending',
               "gatewayRef" = COALESCE($1, "gatewayRef"),
               "paymentMethod" = COALESCE($2, "paymentMethod"),
               "paymentMethodLabel" = COALESCE($3, "paymentMethodLabel"),
               "upiId" = COALESCE($4, "upiId"),
               "updatedAt" = NOW()
           WHERE "id" = $5 AND "status" = 'processing'`,
          [
            gatewayRef || null,
            parsedMethod.paymentMethod || null,
            parsedMethod.paymentMethodLabel || null,
            parsedMethod.upiId || null,
            txnid,
          ],
          tx,
        );
        return { updated: true, topUp };
      }

      // Atomic compare-and-set on WalletTopUps
      const claimedRes = await query(
        `UPDATE "WalletTopUps"
         SET "status" = 'success',
             "completedAt" = NOW(),
             "gatewayRef" = COALESCE($1, "gatewayRef"),
             "paymentMethod" = COALESCE($2, "paymentMethod"),
             "paymentMethodLabel" = COALESCE($3, "paymentMethodLabel"),
             "upiId" = COALESCE($4, "upiId"),
             "updatedAt" = NOW()
         WHERE "id" = $5 AND "status" IN ('processing', 'pending')
         RETURNING *`,
        [
          gatewayRef || null,
          parsedMethod.paymentMethod || null,
          parsedMethod.paymentMethodLabel || null,
          parsedMethod.upiId || null,
          txnid,
        ],
        tx,
      );

      if (claimedRes.rowCount === 0) {
        return { updated: false, duplicate: true, topUp };
      }

      const claimedTopUp = claimedRes.rows[0];
      await query(
        `UPDATE "Users" SET "walletBalance" = COALESCE("walletBalance", 0) + $1, "updatedAt" = NOW() WHERE "id" = $2`,
        [Number(topUp.amount), topUp.userId],
        tx,
      );

      const walletTxnId = await this._upsertWalletTransaction(tx, {
        userId: topUp.userId,
        amount: topUp.amount,
        title: 'Wallet Top-Up (PayU)',
        status: 'Success',
        description: `PayU top-up ₹${topUp.amount} — ref: ${gatewayRef || txnid}`,
        reference: txnid,
        paymentMode: parsedMethod.paymentMethodLabel || topUp.paymentMethodLabel || topUp.paymentMethod || 'PayU',
      });

      await query(
        `UPDATE "WalletTopUps" SET "walletTransactionId" = $1 WHERE "id" = $2`,
        [walletTxnId, txnid],
        tx,
      );

      this.logger.info?.(`[PayU] txnid=${txnid} SUCCESS — ₹${topUp.amount} credited to user ${topUp.userId}`);
      return { updated: true, topUp: { ...claimedTopUp, walletTransactionId: walletTxnId } };
    });
  }

  async processJigroPayTopUpResult(txnid, isSuccess, gatewayRef, failureReason) {
    if (!txnid || String(txnid).trim() === '') {
      return { topUp: null, updated: false };
    }

    return withTransaction(async (tx) => {
      const topUp = await queryOne(`SELECT * FROM "WalletTopUps" WHERE "id" = $1 FOR UPDATE`, [txnid], tx);
      if (!topUp) {
        return { topUp: null, updated: false };
      }

      if (
        (isSuccess && topUp.status === WalletTopUpStatus.Success) ||
        (!isSuccess && topUp.status === WalletTopUpStatus.Failed)
      ) {
        return { topUp, updated: false };
      }

      if (isSuccess) {
        const claimedRes = await query(
          `UPDATE "WalletTopUps"
           SET "status" = 'success',
               "completedAt" = NOW(),
               "gatewayRef" = COALESCE($1, "gatewayRef", $2),
               "updatedAt" = NOW()
           WHERE "id" = $2 AND "status" IN ('processing', 'pending')
           RETURNING *`,
          [gatewayRef || null, txnid],
          tx,
        );

        if (claimedRes.rowCount > 0) {
          await query(
            `UPDATE "Users" SET "walletBalance" = COALESCE("walletBalance", 0) + $1, "updatedAt" = NOW() WHERE "id" = $2`,
            [Number(topUp.amount), topUp.userId],
            tx,
          );
          const walletTxnId = await this._upsertWalletTransaction(tx, {
            userId: topUp.userId,
            amount: topUp.amount,
            title: 'Wallet Top-Up (JigroPay)',
            status: 'Success',
            description: `JigroPay top-up ₹${topUp.amount} — ref: ${txnid}`,
            reference: txnid,
            paymentMode: topUp.paymentMethodLabel || topUp.paymentMethod || 'JigroPay',
          });
          await query(`UPDATE "WalletTopUps" SET "walletTransactionId" = $1 WHERE "id" = $2`, [walletTxnId, txnid], tx);
          return { topUp: { ...claimedRes.rows[0], walletTransactionId: walletTxnId }, updated: true };
        }
        return { topUp, updated: false };
      }

      const failRes = await query(
        `UPDATE "WalletTopUps"
         SET "status" = 'failed',
             "failureReason" = $1,
             "completedAt" = NOW(),
             "gatewayRef" = COALESCE($2, "gatewayRef"),
             "updatedAt" = NOW()
         WHERE "id" = $3 AND "status" IN ('processing', 'pending')
         RETURNING *`,
        [failureReason || 'Payment Failed', gatewayRef || null, txnid],
        tx,
      );
      if (failRes.rowCount > 0) {
        await this._upsertWalletTransaction(tx, {
          userId: topUp.userId,
          amount: topUp.amount,
          title: 'Wallet Top-Up (JigroPay)',
          status: 'Failed',
          description: `JigroPay top-up failed ₹${topUp.amount} — ref: ${txnid}`,
          reference: txnid,
          paymentMode: topUp.paymentMethodLabel || topUp.paymentMethod || 'JigroPay',
        });
      }
      return { topUp: failRes.rows?.[0] || topUp, updated: failRes.rowCount > 0 };
    });
  }

  async initiatePayU(userId, body = {}) {
    if (!userId) throw new FinanceError('User ID is required', 401, 'UNAUTHORIZED');
    const user = await this.models.User.findByPk(userId);
    if (!user) throw new FinanceError('User not found', 404, 'USER_NOT_FOUND');

    const cfg = await this.resolveActivePayUConfig();
    const amount = Number(body.amount);
    if (Number.isNaN(amount) || amount < 1) {
      throw new FinanceError('Invalid amount', 400, 'INVALID_AMOUNT');
    }

    const txnid = `wtu${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    const amountStr = amount.toFixed(2);
    const productinfo = body.productinfo || 'EV Wallet Top-Up';
    const firstname = body.firstname || user.name || 'User';
    const email = body.email || user.email || '';
    const phone = body.phone || user.mobile || '';
    const udf1 = body.udf1 || '';
    const udf2 = body.udf2 || '';
    const udf3 = body.udf3 || '';
    const udf4 = body.udf4 || '';
    const udf5 = body.udf5 || '';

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
      userId,
      amount,
      status: WalletTopUpStatus.Processing,
      paymentMethod: body.paymentMethod || 'payu',
      paymentGateway: 'payu',
      paymentMethodLabel: body.paymentMethodLabel || (body.paymentMethod ? String(body.paymentMethod).toUpperCase() : 'PayU'),
      upiId: body.upiId || null,
    });

    await this.models.WalletTransaction.create({
      id: crypto.randomUUID(),
      userId,
      type: 'credit',
      amount,
      title: 'Wallet Top-Up (PayU)',
      category: 'topup',
      status: 'Pending',
      description: `PayU top-up initiated ₹${amountStr}`,
      reference: txnid,
      paymentMode: body.paymentMethodLabel || body.paymentMethod || 'PayU',
    });

    const userCredential = email ? `${cfg.key}:${email}` : `${cfg.key}:default`;
    const vasHash = crypto.createHash('sha512').update(`${cfg.key}|vas_for_mobile_sdk|default|${cfg.salt}`).digest('hex');
    const paymentRelatedDetailsHash = crypto.createHash('sha512').update(`${cfg.key}|payment_related_details_for_mobile_sdk|${userCredential}|${cfg.salt}`).digest('hex');
    const ibiboHash = crypto.createHash('sha512').update(`${cfg.key}|get_merchant_ibibo_codes|default|${cfg.salt}`).digest('hex');
    const verifyHash = generateVerifyHash(cfg.key, 'verify_payment', txnid, cfg.salt);

    return {
      gateway: 'payu',
      topUpId: txnid,
      amount: amountStr,
      currency: 'INR',
      sdkData: {
        payuBaseUrl: cfg.baseUrl,
        merchantKey: cfg.key,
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

  async handlePayUSuccess(payload = {}) {
    const txnid = payload.txnid || payload.transactionId || payload.txnid_1 || payload.udf1 || payload.mihpayid || 'none';
    const status = payload.status || 'success';

    if (txnid && txnid !== 'none' && txnid !== 'undefined') {
      const cfg = await this.resolveActivePayUConfig();
      if (payload.hash) {
        const hashValid = verifyPayUResponseHash(payload.hash, {
          salt: cfg.salt,
          status,
          udf5: payload.udf5 || '',
          udf4: payload.udf4 || '',
          udf3: payload.udf3 || '',
          udf2: payload.udf2 || '',
          udf1: payload.udf1 || '',
          email: payload.email || '',
          firstname: payload.firstname || '',
          productinfo: payload.productinfo || '',
          amount: payload.amount || '',
          txnid,
          key: cfg.key,
        });
        if (!hashValid) {
          this.logger.error?.(`[PayU] Checksum FAILED on success callback txnid=${txnid}`);
        }
      }
      const mapped = mapPayUStatusToTopUp(status);
      await this.processTopUpResult(txnid, mapped, payload.mihpayid, payload.error_Message, payload);
    }

    return `<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><script>setTimeout(function(){if(window.PayU){window.PayU.close();}try{window.close();}catch(e){}},10);</script></body></html>`;
  }

  async handlePayUFailure(payload = {}) {
    const txnid = payload.txnid || payload.transactionId || payload.txnid_1 || payload.udf1 || payload.mihpayid || 'none';
    const status = payload.status || 'failure';
    const failureReason = payload.error_Message || payload.field9 || `PayU status: ${status}`;

    if (txnid && txnid !== 'none' && txnid !== 'undefined') {
      const cfg = await this.resolveActivePayUConfig();
      if (payload.hash) {
        const hashValid = verifyPayUResponseHash(payload.hash, {
          salt: cfg.salt,
          status,
          udf5: payload.udf5 || '',
          udf4: payload.udf4 || '',
          udf3: payload.udf3 || '',
          udf2: payload.udf2 || '',
          udf1: payload.udf1 || '',
          email: payload.email || '',
          firstname: payload.firstname || '',
          productinfo: payload.productinfo || '',
          amount: payload.amount || '',
          txnid,
          key: cfg.key,
        });
        if (!hashValid) {
          this.logger.error?.(`[PayU] Checksum FAILED on failure callback txnid=${txnid}`);
        }
      }
      await this.processTopUpResult(txnid, 'failed', payload.mihpayid, failureReason, payload);
    }

    return `<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="text-align:center;padding-top:50px;font-family:sans-serif;"><h2>Payment Failed</h2><p>${escapeHtml(failureReason)}</p></body></html>`;
  }

  async handlePayUWebhook(body = {}) {
    const cfg = await this.resolveActivePayUConfig();
    const hashValid = verifyPayUResponseHash(body.hash || '', {
      salt: cfg.salt,
      status: body.status,
      udf5: body.udf5,
      udf4: body.udf4,
      udf3: body.udf3,
      udf2: body.udf2,
      udf1: body.udf1,
      email: body.email,
      firstname: body.firstname,
      productinfo: body.productinfo,
      amount: body.amount,
      txnid: body.txnid,
      key: cfg.key,
    });

    if (!hashValid) {
      this.logger.error?.(`[PayU] Webhook Checksum FAILED for txnid=${body.txnid}`);
      return { status: 'checksum_failed' };
    }

    const result = mapPayUStatusToTopUp(body.status);
    await this.processTopUpResult(body.txnid, result, body.mihpayid, body.error_Message, body);
    return { status: 'ok' };
  }

  async verifyPayUTopUp(txnid) {
    if (isSafeTestMode()) {
      logSafeMode('PayU verify_payment API', maskToken(txnid), 'skipped outbound HTTP', this.logger);
      return { txnid, payuResponse: { status: 0, msg: 'Safe mode: outbound verify suppressed', transaction_details: {} }, safeMode: true };
    }
    const cfg = await this.resolveActivePayUConfig();
    const verifyBody = new URLSearchParams({
      key: cfg.key,
      command: 'verify_payment',
      var1: txnid,
      hash: generateVerifyHash(cfg.key, 'verify_payment', txnid, cfg.salt),
    }).toString();

    let data;
    try {
      const response = await this.fetchFn(cfg.verifyApiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: verifyBody,
      });
      data = await response.json();
    } catch (err) {
      throw new FinanceError('PayU Verify API call failed', 502, 'PAYU_VERIFY_FAILED', {
        error: 'PayU Verify API call failed',
        details: err?.message || String(err),
      });
    }
    const txnData = data?.transaction_details?.[txnid];
    if (txnData) {
      const result = mapPayUStatusToTopUp(txnData.status);
      await this.processTopUpResult(txnid, result, txnData.mihpayid, txnData.error_Message, txnData);
    }
    return { txnid, payuResponse: data };
  }

  async handlePayUSdkVerify(body = {}) {
    const txnid = body.txnid || body.transactionId || body.result?.txnid;
    if (!txnid) throw new FinanceError('Missing txnid in SDK callback response', 400, 'MISSING_TXNID');

    const cfg = await this.resolveActivePayUConfig();
    const rawStatus = body.status || body.result?.status || 'success';
    if (body.hash && rawStatus) {
      const hashValid = verifyPayUResponseHash(body.hash, {
        salt: cfg.salt,
        status: rawStatus,
        udf5: body.udf5,
        udf4: body.udf4,
        udf3: body.udf3,
        udf2: body.udf2,
        udf1: body.udf1,
        email: body.email,
        firstname: body.firstname,
        productinfo: body.productinfo,
        amount: body.amount,
        txnid: body.txnid || txnid,
        key: cfg.key,
      });
      if (hashValid) {
        const result = mapPayUStatusToTopUp(rawStatus);
        await this.processTopUpResult(txnid, result, body.mihpayid || body.result?.mihpayid, body.error_Message, body);
        const topUp = await this.models.WalletTopUp.findByPk(txnid);
        return { success: true, status: result, topUp };
      }
    }

    const verifyData = await this.verifyPayUTopUp(txnid).catch(() => null);
    const topUp = await this.models.WalletTopUp.findByPk(txnid);
    const txnData = verifyData?.payuResponse?.transaction_details?.[txnid];
    return {
      success: true,
      status: txnData ? mapPayUStatusToTopUp(txnData.status) : (topUp?.status || 'processing'),
      topUp,
      ...(txnData ? { payuResponse: txnData } : {}),
    };
  }

  async generatePayUSdkHash(body = {}) {
    const hashName = body.hashName || body.hash_name || 'payment_hash';
    const hashString = body.hashString || body.hash_string || '';
    const hashType = body.hashType || body.hash_type;
    const postSalt = body.postSalt || body.post_salt;
    const cfg = await this.resolveActivePayUConfig();

    let hash;
    if (hashType === 'V2' || hashType === 'hashVersionV2') {
      hash = crypto.createHmac('sha256', cfg.salt).update(hashString).digest('hex');
    } else if (hashName === 'mcpLookup') {
      hash = crypto.createHmac('sha1', cfg.salt).update(hashString).digest('hex');
    } else if (postSalt) {
      hash = crypto.createHash('sha512').update(hashString + cfg.salt + postSalt).digest('hex');
    } else {
      let hashInput = hashString;
      if (hashInput && !hashInput.endsWith('|') && hashInput.includes('|')) {
        hashInput += '|';
      }
      hash = crypto.createHash('sha512').update(hashInput + cfg.salt).digest('hex');
    }

    return {
      [hashName]: hash,
      hashName,
      hash,
      paymentHash: hash,
      payment_hash: hash,
      payment: hash,
      vasHash: hash,
      vas_for_mobile_sdk: hash,
      paymentRelatedDetailsHash: hash,
      payment_related_details_for_mobile_sdk: hash,
      get_merchant_ibibo_codes: hash,
      get_merchant_ibibo_codes_hash: hash,
      getMerchantIbiboCodesHash: hash,
      verifyPaymentHash: hash,
      verify_payment: hash,
    };
  }

  async initiatePayoutTransfer(userId, body = {}) {
    if (!userId) throw new FinanceError('Unauthorized — please log in', 401, 'UNAUTHORIZED');
    const user = await this.models.User.findByPk(userId);
    if (!user) throw new FinanceError('User not found', 404, 'USER_NOT_FOUND');

    const payoutConfig = getPayUPayoutConfig();
    const payoutEnabled = isPayoutEnabled();
    const hasMockOrUnsetCreds =
      !payoutConfig.clientId ||
      String(payoutConfig.clientId).startsWith('mock_') ||
      String(payoutConfig.clientId).startsWith('CHANGE_ME_');
    const isSimulatedMode = !payoutEnabled || hasMockOrUnsetCreds || isSafeTestMode();
    if (isSafeTestMode()) {
      logSafeMode('PayU Payout Transfer', maskEmail(body.email) !== '***' ? maskEmail(body.email) : maskPhone(body.phone), `settlement=${body.settlementId || 'direct'}, amount=${body.amount}`, this.logger);
    }
    const allowedRoles = ['SUPER_ADMIN', 'SUPERADMIN', 'ADMIN', 'SYSTEM_ADMIN', 'FINANCE_MANAGER', 'PLATFORM_ADMIN'];
    const isStaff = allowedRoles.includes(String(user.role || '').toUpperCase()) || isSimulatedMode;

    let settlement = null;
    if (body.settlementId) {
      settlement = await this.models.Settlement.findByPk(body.settlementId);
      if (!settlement) throw new FinanceError(`Settlement ${body.settlementId} not found`, 404, 'SETTLEMENT_NOT_FOUND');
      const stLower = String(settlement.status || '').toLowerCase();
      if (stLower === 'paid') {
        throw new FinanceError(`Settlement ${body.settlementId} is already paid`, 400, 'SETTLEMENT_ALREADY_PAID');
      }
      if (stLower === 'processing' || stLower === 'forwarded') {
        throw new FinanceError(`Settlement ${body.settlementId} payout is already in progress`, 409, 'SETTLEMENT_ALREADY_PROCESSING');
      }
      if (!isStaff && settlement.ownerId !== userId) {
        throw new FinanceError('Forbidden — You do not have permission to pay out this settlement', 403, 'FORBIDDEN');
      }
    } else if (!isStaff) {
      throw new FinanceError('Forbidden — Direct payouts are restricted to administrators', 403, 'FORBIDDEN');
    }

    const payoutRefId = `po_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    if (isSimulatedMode) {
      const mockUtr = `UTR-MOCK-${Math.floor(100000000000 + Math.random() * 900000000000)}`;
      const payoutId = `payu_po_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      if (settlement) {
        await this.models.Settlement.updateByPk(settlement.id, {
          status: 'paid',
          utrNumber: mockUtr,
          payoutReference: payoutRefId,
          paidAt: new Date(),
        });
      }
      await this.models.WalletTransaction.create({
        id: crypto.randomUUID(),
        userId: settlement ? settlement.ownerId : userId,
        type: 'debit',
        amount: body.amount,
        title: 'Settlement Payout (PayU)',
        category: 'payout',
        status: 'Success',
        description: `PayU payout transfer of ₹${body.amount} — ref: ${payoutRefId}`,
        reference: body.settlementId || payoutRefId,
      });
      return {
        success: true,
        status: 'success',
        message: 'Payout simulated successfully in test mode',
        payoutId,
        utr: mockUtr,
        merchantRefNo: payoutRefId,
        amount: body.amount,
      };
    }

    if (settlement) {
      const claimed = await query(
        `UPDATE "Settlements"
         SET "status" = 'Processing', "payoutReference" = $1, "updatedAt" = NOW()
         WHERE "id" = $2 AND LOWER(COALESCE("status", '')) NOT IN ('paid', 'processing', 'forwarded', 'rejected')
         RETURNING *`,
        [payoutRefId, settlement.id],
      ).catch(() => ({ rowCount: 1 }));
      if (claimed.rowCount === 0) {
        throw new FinanceError(`Settlement ${body.settlementId} is already paid or processing`, 409, 'SETTLEMENT_ALREADY_PROCESSING');
      }
    }

    const timeoutMs = Number(process.env.PAYU_PAYOUT_TIMEOUT_MS || 15000);
    try {
      const basicAuth = Buffer.from(`${payoutConfig.clientId}:${payoutConfig.clientSecret}`).toString('base64');
      const tokenRes = await this.fetchFn(payoutConfig.tokenUrl, {
        method: 'POST',
        headers: { Authorization: `Basic ${basicAuth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=client_credentials&scope=payouts',
        signal: AbortSignal.timeout(timeoutMs),
      });
      const tokenData = await tokenRes.json();
      if (!tokenRes.ok || !tokenData.access_token) {
        throw new FinanceError(tokenData.error_description || tokenData.error || 'Failed to fetch OAuth token', 502);
      }

      const transferRes = await this.fetchFn(payoutConfig.transferUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          payoutMerchantId: payoutConfig.merchantId,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          merchantRefNo: payoutRefId,
          paymentMode: body.paymentMode || 'IMPS',
          beneficiaryDetails: {
            name: body.beneficiaryName,
            accountNo: body.accountNumber,
            ifsc: body.ifsc,
          },
          amount: body.amount,
          purpose: 'Settlement Payout',
          phone: body.phone,
          email: body.email,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const transferData = await transferRes.json();
      if (!transferRes.ok) {
        throw new FinanceError(transferData.message || 'Transfer initiation failed', 502);
      }

      const isCompleted = transferData.status === 'success' || transferData.data?.status === 'SUCCESS';
      const utr = transferData.data?.utr || '';
      const payuPayoutId = transferData.data?.payoutId;

      if (settlement) {
        await this.models.Settlement.updateByPk(settlement.id, {
          status: isCompleted ? 'paid' : 'forwarded',
          ...(isCompleted ? { utrNumber: utr, paidAt: new Date() } : {}),
        });
      }
      await this.models.WalletTransaction.create({
        id: crypto.randomUUID(),
        userId: settlement ? settlement.ownerId : userId,
        type: 'debit',
        amount: body.amount,
        title: 'Settlement Payout (PayU)',
        category: 'payout',
        status: isCompleted ? 'Success' : 'Processing',
        description: `PayU payout transfer of ₹${body.amount} — ref: ${payoutRefId}`,
        reference: body.settlementId || payoutRefId,
      });

      return {
        success: true,
        status: transferData.status,
        message: transferData.message,
        payoutId: payuPayoutId,
        utr,
        merchantRefNo: payoutRefId,
        amount: body.amount,
      };
    } catch (err) {
      if (settlement) {
        await this.models.Settlement.updateByPk(settlement.id, {
          status: settlement.status === 'Approved' ? 'Approved' : 'Pending',
        }).catch(() => {});
      }
      if (err instanceof FinanceError) throw err;
      throw new FinanceError(err?.message || 'PayU transfer failed', 502, 'PAYU_PAYOUT_FAILED');
    }
  }

  async getPayoutStatus(payoutId) {
    const payoutConfig = getPayUPayoutConfig();
    if (
      !isPayoutEnabled() ||
      isSafeTestMode() ||
      !payoutConfig.clientId ||
      String(payoutConfig.clientId).startsWith('mock_') ||
      String(payoutConfig.clientId).startsWith('CHANGE_ME_')
    ) {
      if (isSafeTestMode()) logSafeMode('PayU Payout Status', maskToken(payoutId), 'skipped outbound HTTP', this.logger);
      return {
        success: true,
        payoutId,
        status: 'SUCCESS',
        message: 'Payout transaction verified successfully (Mock)',
        utr: 'UTR-MOCK-VERIFIED-999',
      };
    }

    const timeoutMs = Number(process.env.PAYU_PAYOUT_TIMEOUT_MS || 15000);
    const basicAuth = Buffer.from(`${payoutConfig.clientId}:${payoutConfig.clientSecret}`).toString('base64');
    const tokenRes = await this.fetchFn(payoutConfig.tokenUrl, {
      method: 'POST',
      headers: { Authorization: `Basic ${basicAuth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials&scope=payouts',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      throw new FinanceError(tokenData.error_description || 'Failed to fetch OAuth token', 502);
    }

    const statusRes = await this.fetchFn(`${payoutConfig.statusUrl}?payoutId=${encodeURIComponent(payoutId)}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenData.access_token}`, payoutMerchantId: payoutConfig.merchantId },
      signal: AbortSignal.timeout(timeoutMs),
    });
    return statusRes.json();
  }

  async getPayoutBalance() {
    const payoutConfig = getPayUPayoutConfig();
    if (
      !isPayoutEnabled() ||
      isSafeTestMode() ||
      !payoutConfig.clientId ||
      String(payoutConfig.clientId).startsWith('mock_') ||
      String(payoutConfig.clientId).startsWith('CHANGE_ME_')
    ) {
      if (isSafeTestMode()) logSafeMode('PayU Payout Balance', 'merchantAccount', 'skipped outbound HTTP', this.logger);
      return {
        success: true,
        balance: 150000.00,
        accountNumber: '12345678901',
        ifsc: 'UTIB0000001',
        merchantName: 'Jakhar Solutions UAT',
      };
    }

    const timeoutMs = Number(process.env.PAYU_PAYOUT_TIMEOUT_MS || 15000);
    const basicAuth = Buffer.from(`${payoutConfig.clientId}:${payoutConfig.clientSecret}`).toString('base64');
    const tokenRes = await this.fetchFn(payoutConfig.tokenUrl, {
      method: 'POST',
      headers: { Authorization: `Basic ${basicAuth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials&scope=payouts',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      throw new FinanceError(tokenData.error_description || 'Failed to fetch OAuth token', 502);
    }

    const balRes = await this.fetchFn(payoutConfig.balanceUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenData.access_token}`, payoutMerchantId: payoutConfig.merchantId },
      signal: AbortSignal.timeout(timeoutMs),
    });
    return balRes.json();
  }

  async handlePayoutWebhook(body = {}) {
    const { merchantRefNo, status, utr, failureReason } = body;
    if (!merchantRefNo) {
      throw new FinanceError('Missing merchantRefNo', 400, 'MISSING_MERCHANT_REF', {
        error: 'Missing merchantRefNo',
      });
    }

    const settlement = await queryOne(
      `SELECT * FROM "Settlements" WHERE "id" = $1 OR "payoutReference" = $1 OR ($2::text IS NOT NULL AND "utrNumber" = $2) LIMIT 1`,
      [merchantRefNo, utr || null],
    );

    if (settlement) {
      if (status === 'SUCCESS') {
        await query(
          `UPDATE "Settlements" SET "status" = 'Paid', "utrNumber" = COALESCE($1, "utrNumber"), "paidAt" = NOW(), "updatedAt" = NOW() WHERE "id" = $2`,
          [utr || null, settlement.id],
        );
      } else if (status === 'FAILURE' || status === 'REVERSED') {
        await query(
          `UPDATE "Settlements" SET "status" = 'Approved', "issueRaised" = true, "issueDescription" = $1, "updatedAt" = NOW() WHERE "id" = $2`,
          [`PayU Payout failed: ${failureReason || 'unknown reason'}`, settlement.id],
        );
      }
    }

    return { success: true };
  }

  async getActiveGateways() {
    const rows = await this.models.PaymentGatewayConfig.findAll({
      where: { isEnabled: true },
      orderBy: [['displayOrder', 'ASC']],
    });
    return rows.map((c) => ({
      id: c.id,
      displayName: c.displayName,
      iconUrl: c.iconUrl,
      description: c.description,
      supportedMethods: c.supportedMethods || ['upi', 'card', 'netbanking'],
      isEnabled: c.isEnabled,
      displayOrder: c.displayOrder,
    }));
  }

  async initiateUnifiedPayment(userId, body = {}) {
    const gatewayId = String(body.gateway || body.paymentGateway || 'payu').toLowerCase();
    const gatewayConfig = await this.models.PaymentGatewayConfig.findByPk(gatewayId).catch(() => null);
    if (gatewayConfig && !gatewayConfig.isEnabled) {
      throw new FinanceError(`Payment gateway '${gatewayId}' is currently disabled by Admin.`, 400, 'GATEWAY_DISABLED');
    }
    if (!this.registry.hasProvider(gatewayId)) {
      throw new FinanceError(`Payment gateway '${gatewayId}' is not supported.`, 400, 'GATEWAY_UNSUPPORTED');
    }

    const user = await this.models.User.findByPk(userId).catch(() => null);
    const provider = this.registry.getProvider(gatewayId);
    return provider.initiatePayment({
      ...body,
      userId,
      firstname: body.firstname || user?.name || 'User',
      email: body.email || user?.email || '',
      phone: body.phone || user?.mobile || '',
    });
  }

  async listAdminGateways() {
    const rows = await this.models.PaymentGatewayConfig.findAll({ orderBy: [['displayOrder', 'ASC']] });
    if (process.env.SECURITY_HIDE_PAYU_SALT !== 'true') {
      return rows;
    }
    const maskCreds = (cred) => {
      if (!cred || typeof cred !== 'object') return cred;
      const clone = { ...cred };
      for (const secretField of ['salt', 'merchantSalt', 'secretKey', 'SECRET_KEY']) {
        if (clone[secretField]) clone[secretField] = '***';
      }
      return clone;
    };
    return rows.map((row) => ({
      ...row,
      ...(row.credentials ? { credentials: maskCreds(row.credentials) } : {}),
      ...(row.testCredentials ? { testCredentials: maskCreds(row.testCredentials) } : {}),
      ...(row.productionCredentials ? { productionCredentials: maskCreds(row.productionCredentials) } : {}),
    }));
  }

  async updateAdminGateway(id, body = {}) {
    const key = String(id).toLowerCase();
    const existing = await this.models.PaymentGatewayConfig.findByPk(key);
    const fields = [
      'isEnabled',
      'displayOrder',
      'mode',
      'displayName',
      'iconUrl',
      'description',
      'supportedMethods',
      'credentials',
      'testCredentials',
      'productionCredentials',
      'modeConfig',
    ];
    if (!existing) {
      const created = await this.models.PaymentGatewayConfig.create({
        id: key,
        displayName: body.displayName || key.toUpperCase(),
        isEnabled: body.isEnabled ?? true,
        displayOrder: body.displayOrder ?? 0,
        mode: body.mode ?? 'test',
        iconUrl: body.iconUrl ?? null,
        description: body.description ?? null,
        supportedMethods: body.supportedMethods ?? null,
        credentials: body.credentials ?? null,
        testCredentials: body.testCredentials ?? null,
        productionCredentials: body.productionCredentials ?? null,
        modeConfig: body.modeConfig ?? null,
      });
      return { success: true, message: `Payment gateway '${id}' configuration updated successfully.`, data: created };
    }

    const patch = { updatedAt: new Date() };
    for (const f of fields) {
      if (body[f] !== undefined) patch[f] = body[f];
    }
    const updated = await this.models.PaymentGatewayConfig.updateByPk(key, patch);
    return { success: true, message: `Payment gateway '${id}' configuration updated successfully.`, data: updated };
  }

  async reorderAdminGateways(orders) {
    if (!Array.isArray(orders)) {
      throw new FinanceError('Field "orders" must be an array of { id, displayOrder }', 400, 'INVALID_ORDERS');
    }
    for (const item of orders) {
      if (item.id && typeof item.displayOrder === 'number') {
        await this.models.PaymentGatewayConfig.updateByPk(String(item.id).toLowerCase(), {
          displayOrder: item.displayOrder,
          updatedAt: new Date(),
        });
      }
    }
    const configs = await this.listAdminGateways();
    return { success: true, message: 'Payment gateways display order updated successfully.', data: configs };
  }

  async handleJigroPayWebhook(payload = {}) {
    const status = payload.status || payload.Status || payload.paymentStatus || payload.status_code || payload.statusCode || payload.code;
    const txnid = payload.referenceid || payload.referenceId || payload.txnId || payload.txnid || payload.refId || payload.orderId;
    if (!txnid) {
      throw new FinanceError('Missing referenceid/txnid in webhook payload', 400, 'MISSING_TXNID');
    }

    const topUp = await this.models.WalletTopUp.findByPk(txnid);
    if (!topUp) {
      throw new FinanceError(`Wallet top-up record ${txnid} not found`, 404, 'TOPUP_NOT_FOUND', {
        success: false,
        error: `Wallet top-up record ${txnid} not found`,
      });
    }

    const isSuccess = ['Success', 'SUCCESS', 'COMPLETED', '00', 200, '200', 'True', true].includes(status);
    const failureReason = payload.remark || payload.message || payload.note || 'Payment Failed';
    const gatewayRef = payload.bankrrn || payload.bankRrn || payload.txnid || payload.rrn || null;

    const { topUp: updatedTopUp } = await this.processJigroPayTopUpResult(txnid, isSuccess, gatewayRef, failureReason);
    const finalStatus = updatedTopUp?.status === 'success' ? 'Success' : (updatedTopUp?.status === 'failed' ? 'Failed' : 'Pending');
    return {
      success: isSuccess,
      message: isSuccess ? 'Payment processed successfully' : 'Payment failed',
      txnid,
      status: finalStatus,
    };
  }

  async verifyJigroPayTopUp(txnid) {
    if (!txnid) throw new FinanceError('Missing transaction ID (txnid)', 400, 'MISSING_TXNID');
    const topUp = await this.models.WalletTopUp.findByPk(txnid);
    if (!topUp) throw new FinanceError(`Transaction ${txnid} not found`, 404, 'TOPUP_NOT_FOUND');

    if (topUp.status === WalletTopUpStatus.Success) {
      return { topUp };
    }
    if (topUp.status === WalletTopUpStatus.Failed) {
      return {
        success: false,
        status: 'Failed',
        message: topUp.failureReason || 'Payment failed',
        txnid: topUp.id,
        amount: topUp.amount,
        topUp,
      };
    }

    if (isSafeTestMode()) {
      logSafeMode('JigroPay CheckPayInStatus', maskToken(txnid), 'skipped outbound HTTP', this.logger);
      return {
        success: true,
        status: 'Pending',
        message: 'Safe mode: external gateway check suppressed',
        txnid,
        amount: topUp.amount,
        topUp,
        safeMode: true,
      };
    }

    const cfg = await this.jigroProvider.resolveConfig();
    const token = await this.jigroProvider.getAuthToken(cfg);
    const apiRes = await this.fetchFn(`${cfg.baseUrl}/api/Common/CheckPayInStatus?txnId=${encodeURIComponent(txnid)}`, {
      method: 'POST',
      headers: { accept: '*/*', Authorization: `Bearer ${token}` },
      body: '',
    });
    const apiData = await apiRes.json();
    const statusString = String(apiData?.data?.statusString || apiData?.statusString || apiData?.data?.status || '').toUpperCase();
    const numStatus = apiData?.data?.status !== undefined ? Number(apiData.data.status) : undefined;

    const isSuccess = ['SUCCESS', 'COMPLETED', 'SUCCESSFUL'].includes(statusString) || numStatus === 0 || numStatus === 2;
    const isFailed = ['FAILED', 'REJECTED', 'CANCELLED', 'EXPIRED'].includes(statusString) || numStatus === 3;

    if (isSuccess) {
      const gatewayRef = apiData?.data?.transactionId || apiData?.data?.orderId || txnid;
      const { topUp: updatedTopUp } = await this.processJigroPayTopUpResult(txnid, true, gatewayRef);
      return {
        success: true,
        status: 'Success',
        message: 'Payment verified and completed successfully',
        txnid,
        amount: topUp.amount,
        topUp: updatedTopUp,
      };
    }

    if (isFailed) {
      const failureReason = apiData?.message || apiData?.data?.remark || 'Payment failed at gateway';
      const { topUp: updatedTopUp } = await this.processJigroPayTopUpResult(txnid, false, undefined, failureReason);
      return {
        success: false,
        status: 'Failed',
        message: failureReason,
        txnid,
        amount: topUp.amount,
        topUp: updatedTopUp,
      };
    }

    return {
      success: true,
      status: 'Pending',
      message: 'Payment is still processing at gateway',
      txnid,
      amount: topUp.amount,
      topUp,
    };
  }

  async reconcilePendingTopUps() {
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
    const pendingTopUps = await queryAll(
      `SELECT * FROM "WalletTopUps"
       WHERE "status" IN ('processing', 'pending') AND "createdAt" < $1
       ORDER BY "createdAt" ASC LIMIT 100`,
      [tenMinutesAgo],
    );

    if (pendingTopUps.length === 0) {
      return {
        success: true,
        count: 0,
        reconciledSuccess: 0,
        reconciledFailed: 0,
        message: 'No stale pending top-ups found.',
        timestamp: new Date().toISOString(),
      };
    }

    let reconciledSuccess = 0;
    let reconciledFailed = 0;
    const details = [];

    for (const t of pendingTopUps) {
      const txnid = t.id;
      const gateway = String(t.paymentGateway || t.paymentMethod || '').toLowerCase();
      const isJigro = gateway === 'jigropay' || String(txnid).startsWith('JGP');

      try {
        if (isSafeTestMode()) {
          logSafeMode('Reconcile Check API', maskToken(txnid), `gateway=${isJigro ? 'jigropay' : 'payu'}`, this.logger);
          continue;
        }
        if (isJigro) {
          if (isSafeTestMode()) {
      logSafeMode('JigroPay CheckPayInStatus', maskToken(txnid), 'skipped outbound HTTP', this.logger);
      return {
        success: true,
        status: 'Pending',
        message: 'Safe mode: external gateway check suppressed',
        txnid,
        amount: topUp.amount,
        topUp,
        safeMode: true,
      };
    }

    const cfg = await this.jigroProvider.resolveConfig();
          const token = await this.jigroProvider.getAuthToken(cfg);
          const apiRes = await this.fetchFn(`${cfg.baseUrl}/api/Common/CheckPayInStatus?txnId=${encodeURIComponent(txnid)}`, {
            method: 'POST',
            headers: { accept: '*/*', Authorization: `Bearer ${token}` },
            body: '',
          });
          const apiData = await apiRes.json();
          const statusString = String(apiData?.data?.statusString || apiData?.statusString || apiData?.data?.status || '').toUpperCase();
          const numStatus = apiData?.data?.status !== undefined ? Number(apiData.data.status) : undefined;
          const isSuccess = ['SUCCESS', 'COMPLETED', 'SUCCESSFUL'].includes(statusString) || numStatus === 0 || numStatus === 2;
          const isFailed = ['FAILED', 'REJECTED', 'CANCELLED', 'EXPIRED'].includes(statusString) || numStatus === 3;

          if (isSuccess) {
            const gatewayRef = apiData?.data?.transactionId || apiData?.data?.orderId || txnid;
            await this.processJigroPayTopUpResult(txnid, true, gatewayRef);
            reconciledSuccess += 1;
            details.push({ txnid, gateway: 'jigropay', status: 'Success' });
          } else if (isFailed || new Date(t.createdAt).getTime() < Date.now() - 15 * 60 * 1000) {
            const reason = apiData?.message || apiData?.data?.remark || 'Payment timed out or cancelled by user';
            await this.processJigroPayTopUpResult(txnid, false, undefined, reason);
            reconciledFailed += 1;
            details.push({ txnid, gateway: 'jigropay', status: 'Failed', reason });
          }
        } else {
          let cfg = null;
          try {
            cfg = await this.resolveActivePayUConfig();
          } catch {
            cfg = null;
          }

          if (cfg && cfg.key && cfg.salt) {
            const verifyBody = new URLSearchParams({
              key: cfg.key,
              command: 'verify_payment',
              var1: txnid,
              hash: generateVerifyHash(cfg.key, 'verify_payment', txnid, cfg.salt),
            }).toString();

            const response = await this.fetchFn(cfg.verifyApiUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: verifyBody,
            });
            const data = await response.json();
            const txnData = data?.transaction_details?.[txnid];

            if (txnData) {
              const result = mapPayUStatusToTopUp(txnData.status);
              if (result === 'success') {
                await this.processTopUpResult(txnid, 'success', txnData.mihpayid, undefined, txnData);
                reconciledSuccess += 1;
                details.push({ txnid, gateway: 'payu', status: 'Success' });
              } else if (result === 'failed') {
                await this.processTopUpResult(txnid, 'failed', txnData.mihpayid, txnData.error_Message || 'Payment failed at PayU', txnData);
                reconciledFailed += 1;
                details.push({ txnid, gateway: 'payu', status: 'Failed' });
              } else if (new Date(t.createdAt).getTime() < Date.now() - 20 * 60 * 1000) {
                await this.processTopUpResult(txnid, 'failed', txnData.mihpayid, 'Payment expired or abandoned by user', txnData);
                reconciledFailed += 1;
                details.push({ txnid, gateway: 'payu', status: 'Failed', reason: 'Expired' });
              }
            } else {
              await this.processTopUpResult(txnid, 'failed', undefined, 'Payment abandoned or cancelled by user');
              reconciledFailed += 1;
              details.push({ txnid, gateway: 'payu', status: 'Failed', reason: 'Abandoned at checkout' });
            }
          } else if (new Date(t.createdAt).getTime() < Date.now() - 15 * 60 * 1000) {
            await this.processTopUpResult(txnid, 'failed', undefined, 'Payment timed out or cancelled by user');
            reconciledFailed += 1;
            details.push({ txnid, gateway: 'unknown', status: 'Failed', reason: 'Timed out' });
          }
        }
      } catch {
        if (new Date(t.createdAt).getTime() < Date.now() - 30 * 60 * 1000) {
          await this.processTopUpResult(txnid, 'failed', undefined, 'Payment timed out or cancelled by user').catch(() => {});
          reconciledFailed += 1;
          details.push({ txnid, status: 'Failed', reason: 'Timed out after error' });
        }
      }
    }

    return {
      success: true,
      count: pendingTopUps.length,
      reconciledSuccess,
      reconciledFailed,
      details,
      timestamp: new Date().toISOString(),
    };
  }
}

export default PayUFinanceService;
