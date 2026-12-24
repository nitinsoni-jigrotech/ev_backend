import crypto from 'node:crypto';
import { getBrandConfig } from '../../common/config/brandConfig.js';
import { query, queryAll, queryOne, withTransaction } from '../../common/db/index.js';
import { createAppModels } from '../../common/models/index.js';
import { escapeHtml } from '../../common/utils/escape.js';
import {
  generatePayURequestHash,
  getPayUPayoutConfig,
  isPayoutEnabled,
  mapPayUStatusToTopUp,
  verifyPayUResponseHash,
} from '../payu/payuCrypto.js';
import { isSafeTestMode, logSafeMode, maskEmail, maskPhone, maskToken } from '../../common/utils/safeMode.js';
import { emitDomainLog, logWalletTxn, recordCronRun } from '../../common/utils/logger.js';
import { InvoiceService } from '../invoices/InvoiceService.js';
import { JigroPayProvider, PaymentGatewayRegistry, PayUProvider } from '../gateways/paymentGateways.js';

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
    this.models = deps.models || createAppModels(deps.logger || console);
    this.payuProvider = deps.payuProvider || new PayUProvider({ models: this.models, logger: deps.logger });
    this.jigroProvider = deps.jigroProvider || new JigroPayProvider({ models: this.models, logger: deps.logger, fetch: deps.fetch });
    this.registry = deps.registry || PaymentGatewayRegistry.getInstance();
    if (!this.registry.hasProvider('payu')) this.registry.register(this.payuProvider);
    if (!this.registry.hasProvider('jigropay')) this.registry.register(this.jigroProvider);
    this.fetchFn = deps.fetch || fetch;
    this.invoiceService = deps.invoiceService || new InvoiceService({ models: this.models, logger: deps.logger });
    this.logger = deps.logger || console;
  }

  async resolveActivePayUConfig() {
    try {
      return await this.payuProvider.resolveConfig();
    } catch (error) {
      this.logger.warn?.(`[PayU] ${error.message}`);
      throw error;
    }
  }

  isValidPayUCallback(cfg, payload, txnid) {
    return (!payload.key || payload.key === cfg.key) && Boolean(payload.status && txnid) &&
      verifyPayUResponseHash(payload.hash, {
        ...payload,
        txnid,
        key: cfg.key,
        salt: cfg.salt,
        additionalCharges: payload.additionalCharges ?? payload.additional_charges,
      });
  }

  async applyVerifiedPayUCallback(payload, txnid) {
    const cfg = await this.resolveActivePayUConfig();
    if (!this.isValidPayUCallback(cfg, payload, txnid)) {
      emitDomainLog(this.logger, 'payment', 'warn', `[PayU Webhook] Callback checksum missing or invalid (tampered) txnid=${maskToken(txnid)}`);
      return false;
    }
    emitDomainLog(this.logger, 'payment', 'info', `[PayU Webhook] Valid callback txnid=${maskToken(txnid)} status=${payload.status}`);
    await this.processPayUResult(txnid, mapPayUStatusToTopUp(payload.status), payload.mihpayid, payload.error_Message, payload);
    return true;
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
      emitDomainLog(this.logger, 'payment', 'warn', `[PayU] processTopUpResult called with invalid txnid='${txnid}'. Skipping.`);
      return { updated: false };
    }

    const parsedMethod = parsePayUMethod(payuData);

    const outcome = await withTransaction(async (tx) => {
      const topUp = await queryOne(`SELECT * FROM "WalletTopUps" WHERE "id" = $1 FOR UPDATE`, [txnid], tx);
      if (!topUp) {
        emitDomainLog(this.logger, 'payment', 'warn', `[PayU] Top-up not found for txnid=${maskToken(txnid)}`);
        return { updated: false, notFound: true };
      }

      if (topUp.paymentGateway && topUp.paymentGateway.toLowerCase() !== 'payu') {
        return { updated: false, topUp };
      }
      const paidAmount = payuData?.amount ?? payuData?.amt ?? payuData?.transaction_amount;
      if (result === 'success' && (paidAmount == null || !Number.isFinite(Number(paidAmount)) ||
          Math.round(Number(paidAmount) * 100) !== Math.round(Number(topUp.amount) * 100))) {
        emitDomainLog(this.logger, 'payment', 'warn', `[PayU] Amount missing or mismatched txnid=${maskToken(txnid)}`);
        return { updated: false, topUp };
      }

      if (topUp.status === WalletTopUpStatus.Success) {
        emitDomainLog(this.logger, 'payment', 'warn', `[PayU Webhook] Replayed/duplicate webhook txnid=${maskToken(txnid)} status=${topUp.status}`);
        return { updated: false, duplicate: true, topUp };
      }
      if (topUp.status === WalletTopUpStatus.Failed) {
        emitDomainLog(this.logger, 'payment', 'warn', `[PayU Webhook] Replayed/duplicate webhook txnid=${maskToken(txnid)} status=${topUp.status}`);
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
          emitDomainLog(this.logger, 'payment', 'warn', `[PayU] Top-up FAILED txnid=${maskToken(txnid)} userId=${topUp.userId} reason=${failureReason || 'Payment failed'}`);
        }
        return { updated: res.rowCount > 0, failedResult: true, topUp: res.rows?.[0] || topUp };
      }

      if (result === 'pending') {
        const res = await query(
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
        return { updated: res.rowCount > 0, topUp };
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

      emitDomainLog(this.logger, 'payment', 'info', `[PayU] txnid=${txnid} SUCCESS — ₹${topUp.amount} credited to user ${topUp.userId}`, {
        userId: topUp.userId ? String(topUp.userId) : undefined,
      });
      return { updated: true, credited: true, topUp: { ...claimedTopUp, walletTransactionId: walletTxnId } };
    });

    if (outcome?.updated && outcome?.credited && outcome?.topUp) {
      const tu = outcome.topUp;
      const afterUser = await this.models.User.findByPk(tu.userId).catch(() => null);
      const afterBal = afterUser?.walletBalance != null ? Number(afterUser.walletBalance) : undefined;
      const beforeBal = afterBal != null ? Math.round((afterBal - Number(tu.amount || 0)) * 100) / 100 : undefined;
      logWalletTxn(this.logger, {
        direction: 'credit',
        userId: tu.userId,
        amount: tu.amount,
        beforeBalance: beforeBal,
        afterBalance: afterBal,
        reason: 'PayU wallet top-up',
        referenceId: txnid,
      });
      return { updated: outcome.updated, topUp: tu };
    }
    return outcome.failedResult ? { updated: outcome.updated, topUp: outcome.topUp } : outcome;
  }

  async processJigroPayTopUpResult(txnid, isSuccess, gatewayRef, failureReason) {
    if (!txnid || String(txnid).trim() === '') {
      return { topUp: null, updated: false };
    }

    const outcome = await withTransaction(async (tx) => {
      const topUp = await queryOne(`SELECT * FROM "WalletTopUps" WHERE "id" = $1 FOR UPDATE`, [txnid], tx);
      if (!topUp) {
        return { topUp: null, updated: false };
      }

      if (
        (isSuccess && topUp.status === WalletTopUpStatus.Success) ||
        (!isSuccess && topUp.status === WalletTopUpStatus.Failed)
      ) {
        emitDomainLog(this.logger, 'payment', 'warn', `[JigroPay Webhook] Replayed/duplicate webhook txnid=${maskToken(txnid)} status=${topUp.status}`);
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
          emitDomainLog(this.logger, 'payment', 'info', `[JigroPay] txnid=${txnid} SUCCESS — ₹${topUp.amount} credited to user ${topUp.userId}`, {
            userId: topUp.userId ? String(topUp.userId) : undefined,
          });
          return { topUp: { ...claimedRes.rows[0], walletTransactionId: walletTxnId }, updated: true, credited: true };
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
        emitDomainLog(this.logger, 'payment', 'warn', `[JigroPay] Top-up FAILED txnid=${maskToken(txnid)} userId=${topUp.userId} reason=${failureReason || 'Payment Failed'}`);
      }
      return { topUp: failRes.rows?.[0] || topUp, updated: failRes.rowCount > 0 };
    });

    if (outcome?.updated && outcome?.credited && outcome?.topUp) {
      const tu = outcome.topUp;
      const afterUser = await this.models.User.findByPk(tu.userId).catch(() => null);
      const afterBal = afterUser?.walletBalance != null ? Number(afterUser.walletBalance) : undefined;
      const beforeBal = afterBal != null ? Math.round((afterBal - Number(tu.amount || 0)) * 100) / 100 : undefined;
      logWalletTxn(this.logger, {
        direction: 'credit',
        userId: tu.userId,
        amount: tu.amount,
        beforeBalance: beforeBal,
        afterBalance: afterBal,
        reason: 'JigroPay wallet top-up',
        referenceId: txnid,
      });
    }
    return { topUp: outcome.topUp, updated: outcome.updated };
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
    await withTransaction(async (tx) => {
      await this.models.WalletTopUp.create({
        id: txnid,
        userId,
        amount,
        status: WalletTopUpStatus.Processing,
        paymentMethod: body.paymentMethod || 'payu',
        paymentGateway: 'payu',
        paymentMethodLabel: body.paymentMethodLabel || (body.paymentMethod ? String(body.paymentMethod).toUpperCase() : 'PayU'),
        upiId: body.upiId || null,
      }, { transaction: tx });

      await this.models.WalletTransaction.create({
        id: crypto.randomUUID(),
        userId,
        type: 'credit',
        amount,
        title: 'Wallet Top-Up (PayU)',
        category: 'topup',
        status: 'Pending',
        description: `PayU top-up initiated ₹${amount.toFixed(2)}`,
        reference: txnid,
        paymentMode: body.paymentMethodLabel || body.paymentMethod || 'PayU',
      }, { transaction: tx });

    });
    emitDomainLog(this.logger, 'payment', 'info', `[PayU] Top-up initiated txnid=${txnid} userId=${userId} amount=₹${amount.toFixed(2)}`, {
      userId: String(userId),
    });
    return this.buildPayUCheckout(cfg, user, txnid, amount, body);
  }

  buildPayUCheckout(cfg, user, txnid, amount, body, product = 'topup') {
    const amountStr = amount.toFixed(2);
    const productinfo = body.productinfo || (product === 'booking' ? 'EV Charging Booking' : 'EV Wallet Top-Up');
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

    const userCredential = email ? `${cfg.key}:${email}` : `${cfg.key}:default`;
    const vasHash = crypto.createHash('sha512').update(`${cfg.key}|vas_for_mobile_sdk|default|${cfg.salt}`).digest('hex');
    const paymentRelatedDetailsHash = crypto.createHash('sha512').update(`${cfg.key}|payment_related_details_for_mobile_sdk|${userCredential}|${cfg.salt}`).digest('hex');
    const ibiboHash = crypto.createHash('sha512').update(`${cfg.key}|get_merchant_ibibo_codes|default|${cfg.salt}`).digest('hex');
    const verifyHash = generateVerifyHash(cfg.key, 'verify_payment', txnid, cfg.salt);

    return {
      gateway: 'payu',
      ...(product === 'booking' ? { paymentId: txnid } : { topUpId: txnid }),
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

  async initiateBookingPayU(userId, bookingId, body = {}) {
    if (!userId) throw new FinanceError('User ID is required', 401, 'UNAUTHORIZED');
    const user = await this.models.User.findByPk(userId);
    if (!user) throw new FinanceError('User not found', 404, 'USER_NOT_FOUND');
    const cfg = await this.resolveActivePayUConfig();
    const payment = await withTransaction(async (tx) => {
      const booking = await queryOne('SELECT * FROM "Bookings" WHERE "id" = $1 FOR UPDATE', [bookingId], tx);
      if (!booking) throw new FinanceError('Booking not found', 404, 'BOOKING_NOT_FOUND');
      if (booking.userId !== userId) throw new FinanceError('Forbidden', 403, 'FORBIDDEN');
      if (['completed', 'refunded'].includes(booking.paymentStatus) || ['cancelled', 'completed', 'failed'].includes(booking.status)) {
        throw new FinanceError('Booking is no longer payable', 409, 'BOOKING_NOT_PAYABLE');
      }
      const pending = await queryOne(
        `SELECT "id", "amount" FROM "Payments" WHERE "bookingId" = $1 AND "status" = 'pending'`, [bookingId], tx,
      );
      if (pending) return pending;
      const amount = Math.round(Number(booking.amountReserved || booking.amount) * 100) / 100;
      if (!Number.isFinite(amount) || amount < 1) throw new FinanceError('Invalid booking amount', 400, 'INVALID_AMOUNT');
      const paymentId = `bkp${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
      await query(
        `INSERT INTO "Payments" ("id", "bookingId", "userId", "amount", "status") VALUES ($1, $2, $3, $4, 'pending')`,
        [paymentId, bookingId, userId, amount], tx,
      );
      await query(`UPDATE "Bookings" SET "paymentStatus" = 'processing', "updatedAt" = NOW() WHERE "id" = $1`, [bookingId], tx);
      return { id: paymentId, amount };
    });
    emitDomainLog(this.logger, 'payment', 'info', `[PayU] Booking checkout initiated txnid=${payment.id} bookingId=${bookingId} amount=₹${Number(payment.amount).toFixed(2)}`, {
      userId: String(userId),
      bookingId: String(bookingId),
    });
    return { bookingId, ...this.buildPayUCheckout(cfg, user, payment.id, Number(payment.amount), body, 'booking') };
  }

  async processPayUResult(txnid, result, gatewayRef, failureReason, gatewayData) {
    if (!String(txnid).startsWith('bkp')) {
      return this.processTopUpResult(txnid, result, gatewayRef, failureReason, gatewayData);
    }
    if (result === 'pending') return { updated: false };
    const booking = await withTransaction(async (tx) => {
      const payment = await queryOne('SELECT * FROM "Payments" WHERE "id" = $1', [txnid], tx);
      if (!payment || payment.status !== 'pending') return null;
      const b = await queryOne('SELECT * FROM "Bookings" WHERE "id" = $1 FOR UPDATE', [payment.bookingId], tx);
      if (!b || b.paymentStatus !== 'processing') return null;
      const paidAmount = gatewayData?.amount ?? gatewayData?.amt ?? gatewayData?.transaction_amount;
      if (result === 'success' && (paidAmount == null ||
          Math.round(Number(paidAmount) * 100) !== Math.round(Number(payment.amount) * 100))) {
        emitDomainLog(this.logger, 'payment', 'warn', `[PayU] Booking amount missing or mismatched txnid=${maskToken(txnid)} bookingId=${b.id}`);
        return null;
      }
      const claimed = await query(
        `UPDATE "Payments" SET "status" = $2, "gatewayRef" = $3, "failureReason" = $4, "updatedAt" = NOW()
         WHERE "id" = $1 AND "status" = 'pending'`,
        [txnid, result, gatewayRef || null, failureReason || null], tx,
      );
      if (!claimed.rowCount) return null;
      if (result === 'failed') {
        emitDomainLog(this.logger, 'payment', 'warn', `[PayU] Booking payment FAILED txnid=${maskToken(txnid)} bookingId=${b.id} reason=${failureReason || 'failed'}`);
        return queryOne(
          `UPDATE "Bookings" SET "paymentStatus" = 'pending', "updatedAt" = NOW() WHERE "id" = $1 RETURNING *`,
          [b.id], tx,
        );
      }
      emitDomainLog(this.logger, 'payment', 'info', `[PayU] Booking payment SUCCESS txnid=${maskToken(txnid)} bookingId=${b.id} amount=₹${Number(payment.amount).toFixed(2)}`, {
        bookingId: String(b.id),
      });
      return queryOne(
        `UPDATE "Bookings" SET "paymentStatus" = 'completed', "status" = 'confirmed', "paidFrom" = 'payu',
          "confirmedAt" = COALESCE("confirmedAt", NOW()), "updatedAt" = NOW() WHERE "id" = $1 RETURNING *`,
        [b.id], tx,
      );
    });
    if (booking && result === 'success') {
      await this.invoiceService.ensureBookingInvoice(booking).catch((error) =>
        emitDomainLog(this.logger, 'payment', 'warn', `[PayU] Booking invoice error booking=${booking.id}: ${error.message}`),
      );
    }
    return { updated: Boolean(booking), booking };
  }

  reconcilePendingBookingPayments() {
    this.pendingBookingPaymentRun ??= this.runPendingBookingPaymentReconciliation().finally(() => {
      this.pendingBookingPaymentRun = null;
    });
    return this.pendingBookingPaymentRun;
  }

  async runPendingBookingPaymentReconciliation() {
    const pending = await queryAll(
      `SELECT "id" FROM "Payments" WHERE "status" = 'pending' AND "createdAt" < NOW() - INTERVAL '10 minutes'
        ORDER BY "createdAt" ASC LIMIT 100`,
    );
    let updated = 0;
    for (const { id } of pending) {
      try {
        const { txnData } = await this.fetchPayUVerification(id);
        const result = mapPayUStatusToTopUp(txnData?.status);
        if (result === 'pending') continue;
        if ((await this.processPayUResult(id, result, txnData.mihpayid, txnData.error_Message, txnData)).updated) updated += 1;
      } catch (error) {
        emitDomainLog(this.logger, 'payment', 'warn', `[BOOKING PAYMENT CRON] Verification failed txnid=${maskToken(id)}: ${error.details?.details || error.message}`);
      }
    }
    recordCronRun(this.logger, 'booking_payment_reconcile', { found: pending.length, updated });
    return { count: pending.length, updated };
  }

  async handlePayUSuccess(payload = {}) {
    const txnid = payload.txnid || payload.transactionId || payload.txnid_1 || payload.udf1 || payload.mihpayid || 'none';
    if (txnid !== 'none' && txnid !== 'undefined') {
      await this.applyVerifiedPayUCallback(payload, txnid);
    }

    return `<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><script>setTimeout(function(){if(window.PayU){window.PayU.close();}try{window.close();}catch(e){}},10);</script></body></html>`;
  }

  async handlePayUFailure(payload = {}) {
    const txnid = payload.txnid || payload.transactionId || payload.txnid_1 || payload.udf1 || payload.mihpayid || 'none';
    const status = payload.status || 'failure';
    const failureReason = payload.error_Message || payload.field9 || `PayU status: ${status}`;

    if (txnid !== 'none' && txnid !== 'undefined') {
      await this.applyVerifiedPayUCallback({ ...payload, error_Message: failureReason }, txnid);
    }

    return `<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="text-align:center;padding-top:50px;font-family:sans-serif;"><h2>Payment Failed</h2><p>${escapeHtml(failureReason)}</p></body></html>`;
  }

  async handlePayUWebhook(body = {}) {
    return { status: (await this.applyVerifiedPayUCallback(body, body.txnid)) ? 'ok' : 'checksum_failed' };
  }

  async fetchPayUVerification(txnid) {
    const cfg = await this.resolveActivePayUConfig();
    const verifyBody = new URLSearchParams({
      key: cfg.key,
      command: 'verify_payment',
      var1: txnid,
      hash: generateVerifyHash(cfg.key, 'verify_payment', txnid, cfg.salt),
    }).toString();

    let data;
    const startedAt = Date.now();
    try {
      const response = await this.fetchFn(cfg.verifyApiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        body: verifyBody,
      });
      if (response.ok === false) throw new Error(`HTTP ${response.status}`);
      data = await response.json();
      if (!data?.transaction_details || typeof data.transaction_details !== 'object' ||
          Array.isArray(data.transaction_details)) {
        throw new Error('Missing or invalid transaction_details in PayU response');
      }
      const txnData = Object.hasOwn(data.transaction_details, txnid) ? data.transaction_details[txnid] : undefined;
      if (txnData !== undefined && (typeof txnData?.status !== 'string' || (txnData.txnid && txnData.txnid !== txnid))) {
        throw new Error('Invalid transaction details for requested PayU transaction');
      }
      return { data, txnData };
    } catch (err) {
      const latencyMs = Date.now() - startedAt;
      emitDomainLog(this.logger, 'integrations', 'error', `[PayU Verify] Failed txnid=${txnid} latency=${latencyMs}ms error=${err?.message || err}`, {
        error: err instanceof Error ? err : undefined,
      });
      throw new FinanceError('PayU Verify API call failed', 502, 'PAYU_VERIFY_FAILED', {
        error: 'PayU Verify API call failed',
        details: err?.message || String(err),
      });
    }
  }

  async verifyPayUTopUp(txnid) {
    const { data, txnData } = await this.fetchPayUVerification(txnid);
    if (txnData && !/^not[ _]?found$/i.test(txnData.status.trim())) {
      const result = mapPayUStatusToTopUp(txnData.status);
      await this.processPayUResult(txnid, result, txnData.mihpayid, txnData.error_Message, txnData);
    }
    return { txnid, payuResponse: data };
  }

  async handlePayUSdkVerify(body = {}) {
    const txnid = body.txnid || body.transactionId || body.result?.txnid;
    if (!txnid) throw new FinanceError('Missing txnid in SDK callback response', 400, 'MISSING_TXNID');

    if (String(txnid).startsWith('bkp')) {
      if (!body.hash || !(await this.applyVerifiedPayUCallback(body, txnid))) await this.verifyPayUTopUp(txnid);
      const payment = await queryOne('SELECT * FROM "Payments" WHERE "id" = $1', [txnid]);
      return { success: true, status: payment?.status || 'pending', payment };
    }

    if (body.hash && await this.applyVerifiedPayUCallback(body, txnid)) {
      const topUp = await this.models.WalletTopUp.findByPk(txnid);
      return { success: true, status: topUp?.status || 'processing', topUp };
    }

    const verifyData = await this.verifyPayUTopUp(txnid).catch(() => null);
    const topUp = await this.models.WalletTopUp.findByPk(txnid);
    const txnData = verifyData?.payuResponse?.transaction_details?.[txnid];
    return {
      success: true,
      status: topUp?.status || 'processing',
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
    emitDomainLog(
      this.logger,
      'payment',
      'info',
      `[PayU Payout] Initiating transfer ref=${payoutRefId} settlement=${body.settlementId || 'direct'} amount=₹${body.amount} payoutEnabled=${payoutEnabled} simulated=${isSimulatedMode}`,
      { userId: String(userId) },
    );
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
    const payoutStartedAt = Date.now();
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
      const latencyMs = Date.now() - payoutStartedAt;
      emitDomainLog(this.logger, 'integrations', 'error', `[PayU Payout] Failed settlement=${body.settlementId || payoutRefId} latency=${latencyMs}ms error=${err?.message || err}`, {
        error: err instanceof Error ? err : undefined,
      });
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
        merchantName: getBrandConfig().payuMerchantName,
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
        emitDomainLog(this.logger, 'payment', 'info', `[PayU Payout Webhook] SUCCESS settlement=${settlement.id} ref=${maskToken(merchantRefNo)}`);
      } else if (status === 'FAILURE' || status === 'REVERSED') {
        await query(
          `UPDATE "Settlements" SET "status" = 'Approved', "issueRaised" = true, "issueDescription" = $1, "updatedAt" = NOW() WHERE "id" = $2`,
          [`PayU Payout failed: ${failureReason || 'unknown reason'}`, settlement.id],
        );
        emitDomainLog(this.logger, 'payment', 'warn', `[PayU Payout Webhook] ${status} settlement=${settlement.id} reason=${failureReason || 'unknown'}`);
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

    const { result, gatewayRef, failureReason } = await this.fetchJigroPayVerification(txnid);
    if (result !== 'pending') {
      const success = result === 'success';
      const { topUp: updatedTopUp } = await this.processJigroPayTopUpResult(txnid, success, gatewayRef, failureReason);
      return {
        success,
        status: success ? 'Success' : 'Failed',
        message: success ? 'Payment verified and completed successfully' : failureReason,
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

  async fetchJigroPayVerification(txnid) {
    const cfg = await this.jigroProvider.resolveConfig();
    const token = await this.jigroProvider.getAuthToken(cfg);
    const startedAt = Date.now();
    try {
      const apiRes = await this.fetchFn(`${cfg.baseUrl}/api/Common/CheckPayInStatus?txnId=${encodeURIComponent(txnid)}`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        headers: { accept: '*/*', Authorization: `Bearer ${token}` },
        body: '',
      });
      if (apiRes.ok === false) throw new Error(`JigroPay verify HTTP ${apiRes.status}`);
      const apiData = await apiRes.json();
      const statusString = String(apiData?.data?.statusString || apiData?.statusString || apiData?.data?.status || '').toUpperCase();
      const numStatus = apiData?.data?.status !== undefined ? Number(apiData.data.status) : undefined;

      const isSuccess = ['SUCCESS', 'COMPLETED', 'SUCCESSFUL'].includes(statusString) || numStatus === 0 || numStatus === 2;
      const isFailed = ['FAILED', 'REJECTED', 'CANCELLED', 'EXPIRED'].includes(statusString) || numStatus === 3;

      if (isSuccess) {
        return { result: 'success', gatewayRef: apiData?.data?.transactionId || apiData?.data?.orderId || txnid };
      }
      const failureReason = apiData?.message || apiData?.data?.remark || 'Payment failed at gateway';
      return { result: isFailed ? 'failed' : 'pending', failureReason };
    } catch (err) {
      emitDomainLog(this.logger, 'integrations', 'error', `[JigroPay Verify] Failed txnid=${txnid} latency=${Date.now() - startedAt}ms error=${err?.message || err}`, {
        error: err instanceof Error ? err : undefined,
      });
      throw err;
    }
  }

  reconcilePendingTopUps() {
    this.pendingTopUpRun ??= this.runPendingTopUpReconciliation().finally(() => {
      this.pendingTopUpRun = null;
    });
    return this.pendingTopUpRun;
  }

  async runPendingTopUpReconciliation() {
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
    const pendingTopUps = await queryAll(
      `SELECT * FROM "WalletTopUps"
       WHERE "status" IN ('processing', 'pending') AND "createdAt" < $1
       ORDER BY "createdAt" ASC LIMIT 100`,
      [tenMinutesAgo],
    );

    if (pendingTopUps.length === 0) {
      recordCronRun(this.logger, 'payment_topup_reconcile', { found: 0, updated: 0 });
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
        let outcome;
        let result;
        if (isJigro) {
          const { result: status, gatewayRef, failureReason } = await this.fetchJigroPayVerification(txnid);
          result = status;
          if (result === 'pending') continue;
          outcome = await this.processJigroPayTopUpResult(txnid, result === 'success', gatewayRef, failureReason);
        } else {
          const { txnData } = await this.fetchPayUVerification(txnid);
          result = mapPayUStatusToTopUp(txnData?.status);
          if (result === 'pending') continue;
          outcome = await this.processTopUpResult(txnid, result, txnData.mihpayid, txnData.error_Message, txnData);
        }
        if (!outcome.updated) continue;
        if (result === 'success') reconciledSuccess += 1;
        else reconciledFailed += 1;
        details.push({ txnid, gateway: isJigro ? 'jigropay' : 'payu', status: result === 'success' ? 'Success' : 'Failed' });
      } catch (error) {
        emitDomainLog(this.logger, 'payment', 'warn', `[PAYMENT CRON] Verification failed txnid=${maskToken(txnid)}: ${error.details?.details || error.message}`);
      }
    }
    recordCronRun(this.logger, 'payment_topup_reconcile', {
      found: pendingTopUps.length,
      updated: reconciledSuccess + reconciledFailed,
      details: `success=${reconciledSuccess} failed=${reconciledFailed}`,
    });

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
