import crypto from 'node:crypto';
import { isElevatedRole, isOwnershipChecksEnabled } from '../../common/config/index.js';
import { Op, query, queryAll, queryOne, withTransaction } from '../../common/db/index.js';
import { getBrandConfig } from '../../common/config/brandConfig.js';
import { createAppModels } from '../../common/models/index.js';
import { sendEmailCustom } from '../../common/integrations/email.js';
import { escapeHtml } from '../../common/utils/escape.js';
import { GlobalResponse } from '../../common/utils/validation.js';
import { logWalletTxn } from '../../common/utils/logger.js';

export const WalletTopUpStatus = {
  Pending: 'pending',
  Processing: 'processing',
  Success: 'success',
  Failed: 'failed',
};

export const TopUpPaymentMethod = {
  Card: 'card',
  Upi: 'upi',
  Netbanking: 'netbanking',
};

export class EvWalletError extends Error {
  constructor(message, statusCode = 400, code = 'EV_WALLET_ERROR') {
    super(message);
    this.name = 'EvWalletError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function topUpResultCopy(status) {
  switch (status) {
    case WalletTopUpStatus.Success:
      return { title: 'Top-Up Successful!', message: 'Your Top-up is successful.' };
    case WalletTopUpStatus.Pending:
      return { title: 'Payment Pending', message: 'Your Top-up is on pending.' };
    case WalletTopUpStatus.Failed:
      return { title: 'Payment Failed!', message: 'Your Top up is failed. Please retry again after some time.' };
    default:
      return { title: 'Processing Payment', message: 'Securing your transaction...' };
  }
}

export function formatPaymentMethodLabel(paymentMethod, card = null, upiId = null) {
  if (paymentMethod === 'card' && card) {
    return `${card.brand || 'Card'} •••• ${card.last4 || '****'}`;
  }
  if (paymentMethod === 'upi') return upiId ? `UPI (${upiId})` : 'UPI';
  if (paymentMethod === 'netbanking') return 'Net Banking';
  return String(paymentMethod || 'Wallet').toUpperCase();
}

export function toRefundDetail(refund, booking = null) {
  const cur = '₹';
  const refundAmount = Number(refund?.amount ?? booking?.refundedAmount ?? 0);
  const originalAmount = Number(booking?.amountReserved ?? booking?.amount ?? 0);
  const totalCharged = Number(booking?.actualAmount ?? Math.max(0, originalAmount - refundAmount));
  const paidFrom = booking?.paidFrom || 'wallet';
  const methodLabel = paidFrom === 'wallet' ? 'EV Wallet' : paidFrom === 'card' ? 'Card' : 'UPI';
  const statusMap = {
    approved: 'Successful',
    pending: 'Processing',
    rejected: 'Rejected',
    forwarded: 'Processing',
  };
  const status = refund ? (statusMap[refund.status] || refund.status) : (refundAmount > 0 ? 'Successful' : 'No Refund');
  const refundId = refund?.id ? `W${String(refund.id).replace(/[^0-9a-zA-Z]/g, '').slice(0, 11).toUpperCase()}` : null;

  return {
    id: refund?.id ?? null,
    refundId,
    bookingId: refund?.bookingId ?? booking?.id ?? null,
    status,
    success: status === 'Successful',
    refundAmount,
    refundAmountLabel: `${cur}${refundAmount.toFixed(2)}`,
    originalAmount,
    originalAmountLabel: `${cur}${originalAmount.toFixed(2)}`,
    totalChargedAmount: totalCharged,
    totalChargedLabel: `${cur}${totalCharged.toFixed(2)}`,
    refundedAmount: refundAmount,
    refundedLabel: `${cur}${refundAmount.toFixed(2)}`,
    paymentMethod: methodLabel,
    note: 'The refund has been credited to your wallet. It may take a few minutes to reflect.',
    createdAt: refund?.createdAt ?? null,
  };
}

export class EvWalletService {
  constructor(deps = {}) {
    this.models = deps.models || createAppModels(deps.logger || console);
    this.sendEmailCustomFn = deps.sendEmailCustom || sendEmailCustom;
    this.logger = deps.logger || console;
  }

  async getWallet(userId, q = {}) {
    const user = await this.models.User.findByPk(userId);
    if (!user) throw new EvWalletError('User not found', 404, 'USER_NOT_FOUND');

    const limit = q.limit ? Number(q.limit) : 10;
    const page = q.page ? Number(q.page) : 1;
    const offset = q.offset !== undefined ? Number(q.offset) : (page - 1) * limit;

    const conditions = [`"userId" = $1`];
    const params = [userId];

    if (q.type) {
      params.push(q.type);
      conditions.push(`"type" = $${params.length}`);
    }
    if (q.status) {
      params.push(q.status);
      conditions.push(`"status" = $${params.length}`);
    }
    if (q.startDate) {
      const startDateObj = new Date(q.startDate);
      if (!String(q.startDate).includes('T')) startDateObj.setUTCHours(0, 0, 0, 0);
      params.push(startDateObj);
      conditions.push(`"createdAt" >= $${params.length}`);
    }
    if (q.endDate) {
      const endDateObj = new Date(q.endDate);
      if (!String(q.endDate).includes('T')) endDateObj.setUTCHours(23, 59, 59, 999);
      params.push(endDateObj);
      conditions.push(`"createdAt" <= $${params.length}`);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const countRow = await queryOne(`SELECT COUNT(*)::int AS total FROM "WalletTransactions" ${whereClause}`, params);
    const listParams = [...params, limit, offset];
    const transactions = await queryAll(
      `SELECT * FROM "WalletTransactions" ${whereClause} ORDER BY "createdAt" DESC LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    const topUpIds = transactions.map((t) => t.reference).filter(Boolean);
    const topUps = topUpIds.length > 0
      ? await queryAll(`SELECT * FROM "WalletTopUps" WHERE "id" = ANY($1::text[])`, [topUpIds]).catch(() => [])
      : [];
    const topUpMap = new Map(topUps.map((tu) => [tu.id, tu]));

    let enrichedTransactions = transactions.map((tJson) => {
      const topUp = topUpMap.get(tJson.reference) || {};
      const isDebit = tJson.type === 'debit' || tJson.category === 'charge' || tJson.category === 'booking';
      return {
        ...tJson,
        paymentMethod: topUp.paymentMethod || (isDebit ? 'wallet' : null),
        paymentMethodLabel: topUp.paymentMethodLabel || (isDebit ? 'EV Wallet' : null),
        upiId: topUp.upiId || null,
        gatewayRef: topUp.gatewayRef || null,
        failureReason: topUp.failureReason || null,
        topUpStatus: topUp.status || (tJson.status ? String(tJson.status).toLowerCase() : (isDebit ? 'success' : null)),
        status: tJson.status || (topUp.status ? (topUp.status === 'failed' ? 'Failed' : 'Success') : 'Success'),
      };
    });

    if (q.gatewayRef) {
      enrichedTransactions = enrichedTransactions.filter((t) => t.gatewayRef && t.gatewayRef.includes(q.gatewayRef));
    }

    const count = Number(countRow?.total ?? transactions.length);
    return {
      walletBalance: Number(user.walletBalance) || 0,
      data: enrichedTransactions,
      transactions: enrichedTransactions,
      pagination: { totalItems: count, totalPages: limit ? Math.ceil(count / limit) : 1, currentPage: page, pageSize: limit },
    };
  }

  async addToWallet(userId, body = {}, req = null) {
    const amountNum = Number(body.amount);
    if (body.amount == null || Number.isNaN(amountNum)) {
      throw new EvWalletError('Invalid amount format', 400, 'INVALID_AMOUNT');
    }
    if (amountNum <= 0) {
      throw new EvWalletError('Amount must be positive', 400, 'INVALID_AMOUNT');
    }
    if (
      (isOwnershipChecksEnabled() || process.env.SECURITY_REQUIRE_AUTH_WALLET === 'true') &&
      body.userId &&
      userId &&
      String(body.userId) !== String(userId) &&
      !isElevatedRole(req)
    ) {
      throw new EvWalletError('Forbidden', 403, 'FORBIDDEN');
    }
    const targetUserId = body.userId || userId;
    const txnId = crypto.randomUUID();

    const { newBalance, beforeBalance, user } = await withTransaction(async (tx) => {
      const locked = await queryOne(`SELECT * FROM "Users" WHERE "id" = $1 FOR UPDATE`, [targetUserId], tx);
      if (!locked) throw new EvWalletError('User not found', 404, 'USER_NOT_FOUND');

      const oldBal = Number(locked.walletBalance || 0);
      const nextBal = Math.round((oldBal + amountNum) * 100) / 100;
      await query(`UPDATE "Users" SET "walletBalance" = $1, "updatedAt" = NOW() WHERE "id" = $2`, [nextBal, targetUserId], tx);
      await query(
        `INSERT INTO "WalletTransactions" ("id","userId","type","amount","description","status","createdAt","updatedAt")
         VALUES ($1, $2, 'credit', $3, $4, 'Success', NOW(), NOW())`,
        [txnId, targetUserId, amountNum, body.description || 'Wallet top-up'],
        tx,
      );
      return { newBalance: nextBal, beforeBalance: oldBal, user: locked };
    });

    logWalletTxn(this.logger, {
      direction: 'credit',
      userId: targetUserId,
      amount: amountNum,
      beforeBalance,
      afterBalance: newBalance,
      reason: body.description || 'Wallet top-up',
      referenceId: txnId,
    });

    if (user?.email) {
      const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;"><h2>Wallet Recharge Successful</h2><p>Dear ${escapeHtml(user.firstName || user.name || 'User')},</p><p>Amount Added: ₹${amountNum.toFixed(2)}<br/>New Balance: ₹${newBalance.toFixed(2)}<br/>Transaction ID: ${txnId}</p></div>`;
      this.sendEmailCustomFn(user.email, `Wallet Recharge Receipt - ${getBrandConfig().shortName}`, html).catch(() => {});
    }

    return GlobalResponse.success('Wallet updated', { walletBalance: newBalance, newBalance });
  }

  async getPaymentMethods(userId) {
    const user = await this.models.User.findByPk(userId);
    if (!user) throw new EvWalletError('User not found', 404, 'USER_NOT_FOUND');
    const saved = await this.getSavedCards(userId);
    const savedCards = Array.isArray(saved?.cards) ? saved.cards : [];
    const balance = Number(user.walletBalance) || 0;
    return {
      recommended: {
        type: 'wallet',
        label: 'EV Wallet',
        balance,
        balanceLabel: `₹${balance.toFixed(2)}`,
        description: `Available ₹${balance.toFixed(2)}`,
      },
      wallet: {
        type: 'wallet',
        label: 'EV Wallet',
        balance,
        balanceLabel: `₹${balance.toFixed(2)}`,
      },
      upi: { type: 'upi', label: 'UPI', description: 'Pay using any UPI app' },
      savedCards,
      moreOptions: [
        { type: 'netbanking', label: 'Net Banking', description: 'Pay using your bank account' },
        { type: 'other_upi', label: 'Other UPI Apps', description: 'PhonePe, Paytm & more' },
      ],
    };
  }

  static formatCard(card) {
    if (!card) return card;
    const isUpi = card.type === 'upi';
    return {
      id: card.id,
      type: card.type,
      brand: card.brand,
      last4: card.last4,
      bankName: card.bankName,
      cardType: card.cardType,
      upiId: card.upiId,
      isDefault: !!card.isDefault,
      maskedNumber: isUpi
        ? card.upiId
        : `${card.brand || 'Card'} •••• ${card.last4 || '****'}`,
      label: isUpi
        ? 'UPI'
        : [card.bankName, card.cardType, 'Card'].filter(Boolean).join(' '),
    };
  }

  async getSavedCards(userId) {
    const rows = await this.models.SavedCard.findAll({
      where: { userId },
      orderBy: [
        ['isDefault', 'DESC'],
        ['createdAt', 'DESC'],
      ],
    }).catch(() => []);
    return { cards: rows.map((c) => EvWalletService.formatCard(c)) };
  }

  async saveCard(userId, body = {}) {
    const user = await this.models.User.findByPk(userId);
    if (!user) throw new EvWalletError('User not found', 404, 'USER_NOT_FOUND');
    const rawNum = String(body.cardNumber || body.last4 || '').replace(/\D/g, '');
    const last4 = rawNum ? rawNum.slice(-4) : (body.last4 || null);
    if (body.type === 'card' && !last4) {
      throw new EvWalletError('last4 is required for a card', 400, 'VALIDATION_ERROR');
    }
    if (body.type === 'upi' && !body.upiId) {
      throw new EvWalletError('upiId is required for a UPI handle', 400, 'VALIDATION_ERROR');
    }
    const existingCount = await this.models.SavedCard.count({ where: { userId } }).catch(() => 0);
    const isDefault = body.isDefault ?? existingCount === 0;
    if (isDefault) {
      await this.models.SavedCard.updateAll({ isDefault: false }, { userId }).catch(() => {});
    }
    const card = await this.models.SavedCard.create({
      id: crypto.randomUUID(),
      userId,
      type: body.type,
      brand: body.brand || body.cardBrand || null,
      last4,
      bankName: body.bankName || null,
      cardType: body.cardType || null,
      holderName: body.holderName || body.cardHolderName || null,
      expiryMonth: body.expiryMonth != null ? String(body.expiryMonth) : null,
      expiryYear: body.expiryYear != null ? String(body.expiryYear) : null,
      token: body.token || null,
      upiId: body.upiId || null,
      isDefault,
    });
    return GlobalResponse.success('Payment method saved', { card: EvWalletService.formatCard(card) });
  }

  async deleteCard(userId, cardId) {
    const card = await this.models.SavedCard.findByPk(cardId);
    if (!card || (userId && card.userId !== userId)) {
      throw new EvWalletError('Saved card not found', 404, 'CARD_NOT_FOUND');
    }
    await this.models.SavedCard.deleteAll({ id: cardId });
    return GlobalResponse.success('Payment method removed');
  }

  async initiateTopUp(userId, body = {}) {
    const { amount, paymentMethod, paymentMethodId, upiId, status } = body;
    const user = await this.models.User.findByPk(userId);
    if (!user) throw new EvWalletError('User not found', 404, 'USER_NOT_FOUND');

    let card = null;
    if (paymentMethod === TopUpPaymentMethod.Card) {
      if (!paymentMethodId) {
        throw new EvWalletError('paymentMethodId is required when paying with a saved card', 400, 'MISSING_CARD');
      }
      card = await this.models.SavedCard.findByPk(paymentMethodId);
      if (!card || card.userId !== userId) {
        throw new EvWalletError('Saved card not found', 404, 'CARD_NOT_FOUND');
      }
    }

    const topUp = await this.models.WalletTopUp.create({
      id: crypto.randomUUID(),
      userId,
      amount,
      status: WalletTopUpStatus.Processing,
      paymentMethod,
      paymentMethodId: paymentMethod === TopUpPaymentMethod.Card ? paymentMethodId : null,
      paymentMethodLabel: formatPaymentMethodLabel(paymentMethod, card, upiId),
      upiId: upiId || null,
      gatewayRef: `pay_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`,
    });

    if (status === 'success' || status === 'completed') {
      return this.confirmTopUp(topUp.id, { result: 'success' });
    }
    if (status === 'failed' || status === 'rejected') {
      return this.confirmTopUp(topUp.id, { result: 'failed', failureReason: 'Mocked rejection from UI' });
    }
    if (status === 'pending') {
      return this.confirmTopUp(topUp.id, { result: 'pending' });
    }

    return GlobalResponse.success('Processing Payment', { status: WalletTopUpStatus.Processing, topUp });
  }

  async getTopUpStatus(id, requestingUserId = null, req = null) {
    const topUp = await this.models.WalletTopUp.findByPk(id);
    if (!topUp) throw new EvWalletError('Top-up not found', 404, 'TOPUP_NOT_FOUND');
    if (
      isOwnershipChecksEnabled() &&
      requestingUserId &&
      topUp.userId &&
      String(topUp.userId) !== String(requestingUserId) &&
      !isElevatedRole(req)
    ) {
      throw new EvWalletError('Forbidden', 403, 'FORBIDDEN');
    }
    return { topUp, ...topUpResultCopy(topUp.status) };
  }

  async updateTopUpStatus(id, status, requestingUserId = null, req = null) {
    if (status === 'completed' || status === 'success') {
      return this.confirmTopUp(id, { result: 'success' }, requestingUserId, req);
    }
    if (status === 'rejected' || status === 'failed') {
      return this.confirmTopUp(id, { result: 'failed', failureReason: 'Status updated to rejected' }, requestingUserId, req);
    }
    const topUp = await this.models.WalletTopUp.findByPk(id);
    if (!topUp) throw new EvWalletError('Top-up not found', 404, 'TOPUP_NOT_FOUND');
    if (
      isOwnershipChecksEnabled() &&
      requestingUserId &&
      topUp.userId &&
      String(topUp.userId) !== String(requestingUserId) &&
      !isElevatedRole(req)
    ) {
      throw new EvWalletError('Forbidden', 403, 'FORBIDDEN');
    }
    const updated = await this.models.WalletTopUp.updateByPk(id, { status, updatedAt: new Date() });
    return { topUp: updated };
  }

  async confirmTopUp(id, body = {}, requestingUserId = null, req = null) {
    const { result, gatewayRef, failureReason } = body;

    const outcome = await withTransaction(async (tx) => {
      const topUp = await queryOne(`SELECT * FROM "WalletTopUps" WHERE "id" = $1 FOR UPDATE`, [id], tx);
      if (!topUp) throw new EvWalletError('Top-up not found', 404, 'TOPUP_NOT_FOUND');
      if (
        isOwnershipChecksEnabled() &&
        requestingUserId &&
        topUp.userId &&
        String(topUp.userId) !== String(requestingUserId) &&
        !isElevatedRole(req)
      ) {
        throw new EvWalletError('Forbidden', 403, 'FORBIDDEN');
      }

      if (topUp.status === WalletTopUpStatus.Success) {
        const u = await queryOne(`SELECT "walletBalance" FROM "Users" WHERE "id" = $1`, [topUp.userId], tx);
        return {
          ...topUpResultCopy(WalletTopUpStatus.Success),
          topUp,
          walletBalance: u ? Number(u.walletBalance) || 0 : undefined,
        };
      }

      if (topUp.status === WalletTopUpStatus.Failed) {
        throw new EvWalletError('This top-up has already failed. Please start a new top-up.', 409, 'TOPUP_ALREADY_FAILED');
      }

      const nextGatewayRef = gatewayRef || topUp.gatewayRef || null;

      if (result === 'failed') {
        const res = await query(
          `UPDATE "WalletTopUps"
           SET "status" = 'failed', "failureReason" = $1, "completedAt" = NOW(), "gatewayRef" = $2, "updatedAt" = NOW()
           WHERE "id" = $3 AND "status" IN ('processing', 'pending')
           RETURNING *`,
          [failureReason || 'Payment failed', nextGatewayRef, id],
          tx,
        );
        await query(
          `INSERT INTO "WalletTransactions" ("id","userId","type","amount","title","category","status","paymentMode","description","reference","createdAt","updatedAt")
           VALUES ($1,$2,'credit',$3,'Wallet Top-Up','topup','Failed','Wallet',$4,$5,NOW(),NOW())`,
          [crypto.randomUUID(), topUp.userId, topUp.amount, `Wallet top-up failed (${failureReason || 'Payment failed'})`, topUp.id],
          tx,
        );
        return { ...topUpResultCopy(WalletTopUpStatus.Failed), topUp: res.rows?.[0] || topUp };
      }

      if (result === 'pending') {
        const res = await query(
          `UPDATE "WalletTopUps"
           SET "status" = 'pending', "gatewayRef" = $1, "updatedAt" = NOW()
           WHERE "id" = $2 AND "status" = 'processing'
           RETURNING *`,
          [nextGatewayRef, id],
          tx,
        );
        return { ...topUpResultCopy(WalletTopUpStatus.Pending), topUp: res.rows?.[0] || topUp };
      }

      // Atomic compare-and-set to prevent concurrent double credit
      const claimedRes = await query(
        `UPDATE "WalletTopUps"
         SET "status" = 'success', "completedAt" = NOW(), "gatewayRef" = $1, "updatedAt" = NOW()
         WHERE "id" = $2 AND "status" IN ('processing', 'pending')
         RETURNING *`,
        [nextGatewayRef, id],
        tx,
      );

      if (claimedRes.rowCount === 0) {
        const fresh = await queryOne(`SELECT * FROM "WalletTopUps" WHERE "id" = $1`, [id], tx);
        const u = await queryOne(`SELECT "walletBalance" FROM "Users" WHERE "id" = $1`, [topUp.userId], tx);
        return {
          ...topUpResultCopy(fresh?.status || WalletTopUpStatus.Success),
          topUp: fresh || topUp,
          walletBalance: u ? Number(u.walletBalance) || 0 : undefined,
        };
      }

      const user = await queryOne(`SELECT "id", "walletBalance" FROM "Users" WHERE "id" = $1 FOR UPDATE`, [topUp.userId], tx);
      if (!user) throw new EvWalletError('User not found', 404, 'USER_NOT_FOUND');
      const beforeBalance = Number(user.walletBalance || 0);

      const updUser = await queryOne(
        `UPDATE "Users" SET "walletBalance" = COALESCE("walletBalance", 0) + $1, "updatedAt" = NOW() WHERE "id" = $2 RETURNING "walletBalance"`,
        [Number(topUp.amount), topUp.userId],
        tx,
      );

      const txnId = crypto.randomUUID();
      await query(
        `INSERT INTO "WalletTransactions" ("id","userId","type","amount","description","reference","paymentMode","status","createdAt","updatedAt")
         VALUES ($1,$2,'credit',$3,'Wallet top-up',$4,'Wallet','Success',NOW(),NOW())`,
        [txnId, topUp.userId, topUp.amount, topUp.id],
        tx,
      );
      await query(`UPDATE "WalletTopUps" SET "walletTransactionId" = $1 WHERE "id" = $2`, [txnId, id], tx);

      const afterBalance = updUser?.walletBalance != null
        ? Number(updUser.walletBalance)
        : Math.round((beforeBalance + Number(topUp.amount || 0)) * 100) / 100;
      return {
        ...topUpResultCopy(WalletTopUpStatus.Success),
        topUp: { ...claimedRes.rows[0], walletTransactionId: txnId },
        walletBalance: afterBalance,
        _walletAudit: { userId: topUp.userId, amount: topUp.amount, beforeBalance, afterBalance, txnId },
      };
    });

    if (outcome?._walletAudit) {
      const { userId: wUserId, amount: wAmt, beforeBalance, afterBalance, txnId } = outcome._walletAudit;
      logWalletTxn(this.logger, {
        direction: 'credit',
        userId: wUserId,
        amount: wAmt,
        beforeBalance,
        afterBalance,
        reason: 'Wallet top-up confirmation',
        referenceId: txnId,
      });
      const { _walletAudit, ...cleanOutcome } = outcome;
      return cleanOutcome;
    }
    return outcome;
  }

  async getTopUpHistory(userId, q = {}) {
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
    await query(
      `UPDATE "WalletTopUps"
       SET "status" = 'failed', "failureReason" = 'Payment timed out or cancelled by user', "completedAt" = NOW(), "updatedAt" = NOW()
       WHERE "userId" = $1 AND "status" = 'processing' AND "createdAt" < $2`,
      [userId, tenMinutesAgo],
    ).catch(() => {});

    const limit = q.limit ? Number(q.limit) : 10;
    const page = q.page ? Number(q.page) : 1;
    const offset = q.offset !== undefined ? Number(q.offset) : (page - 1) * limit;

    const conditions = [`"userId" = $1`];
    const params = [userId];
    if (q.status) { params.push(q.status); conditions.push(`"status" = $${params.length}`); }
    if (q.gatewayRef) { params.push(q.gatewayRef); conditions.push(`"gatewayRef" = $${params.length}`); }
    if (q.startDate) { params.push(new Date(q.startDate)); conditions.push(`"createdAt" >= $${params.length}`); }
    if (q.endDate) { params.push(new Date(q.endDate)); conditions.push(`"createdAt" <= $${params.length}`); }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const countRow = await queryOne(`SELECT COUNT(*)::int AS total FROM "WalletTopUps" ${whereClause}`, params);
    const rows = await queryAll(
      `SELECT * FROM "WalletTopUps" ${whereClause} ORDER BY "createdAt" DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    );
    const count = Number(countRow?.total ?? rows.length);
    return {
      data: rows,
      pagination: { totalItems: count, totalPages: limit ? Math.ceil(count / limit) : 1, currentPage: page, pageSize: limit },
    };
  }

  async getBookingRefund(bookingId, requestingUserId = null, req = null) {
    const booking = await this.models.Booking.findByPk(bookingId);
    if (!booking) throw new EvWalletError('Booking not found', 404, 'BOOKING_NOT_FOUND');
    if (
      isOwnershipChecksEnabled() &&
      requestingUserId &&
      booking.userId &&
      String(booking.userId) !== String(requestingUserId) &&
      !isElevatedRole(req)
    ) {
      throw new EvWalletError('Forbidden', 403, 'FORBIDDEN');
    }
    const refund = await queryOne(
      `SELECT * FROM "Refunds" WHERE "bookingId" = $1 ORDER BY "createdAt" DESC LIMIT 1`,
      [bookingId],
    );
    return toRefundDetail(refund, booking);
  }

  async getUserRefunds(userId) {
    const refunds = await queryAll(
      `SELECT * FROM "Refunds" WHERE "userId" = $1 ORDER BY "createdAt" DESC`,
      [userId],
    );
    const bookingIds = Array.from(new Set(refunds.map((r) => r.bookingId).filter(Boolean)));
    const bookings = bookingIds.length > 0
      ? await queryAll(`SELECT * FROM "Bookings" WHERE "id" = ANY($1::text[])`, [bookingIds])
      : [];
    const bookingMap = new Map(bookings.map((b) => [b.id, b]));
    return refunds.map((r) => toRefundDetail(r, bookingMap.get(r.bookingId)));
  }

  async getRefundById(id, requestingUserId = null, req = null) {
    const refund = await this.models.Refund.findByPk(id);
    if (!refund) throw new EvWalletError('Refund not found', 404, 'REFUND_NOT_FOUND');
    if (
      isOwnershipChecksEnabled() &&
      requestingUserId &&
      refund.userId &&
      String(refund.userId) !== String(requestingUserId) &&
      !isElevatedRole(req)
    ) {
      throw new EvWalletError('Forbidden', 403, 'FORBIDDEN');
    }
    const booking = refund.bookingId ? await this.models.Booking.findByPk(refund.bookingId) : null;
    return toRefundDetail(refund, booking);
  }
}

export default EvWalletService;
