import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { setDbPool } from '../src/db/index.js';
import {
  calculateSessionFinancials,
  verifyZeroDivergence,
  calculateGSTSplit,
  resolveCommissionAndFeeRates,
  calculateSettlementPayoutFees,
  getWeeklySettlementWindow,
  computePartnerSettlementBalance,
  executePayUSettlementPayout,
  resetSettlementColumnsEnsuredForTests,
  PayUFinanceService,
  PaymentGatewayRegistry,
  PayUProvider,
  JigroPayProvider,
  InvoiceService,
  InvoiceError,
} from '../src/services/jakhar-finance/index.js';

const silentLogger = {
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  fatal: () => {},
};

function makeMockPool(handler) {
  const queries = [];
  const pool = {
    query: async (sql, params = []) => {
      queries.push({ sql, params });
      if (handler) {
        const res = await handler(sql, params, queries);
        if (res !== undefined) return res;
      }
      return { rows: [], rowCount: 0 };
    },
    connect: async () => ({
      query: async (sql, params = []) => pool.query(sql, params),
      release: () => {},
    }),
  };
  return { pool, queries };
}

describe('services/jakhar-finance module', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.READ_ONLY_DB = 'true';
    process.env.PAYU_MODE = 'test';
    process.env.PAYU_MERCHANT_KEY_TEST = 'TEST_PAYU_KEY_DEV';
    process.env.PAYU_MERCHANT_SALT_TEST = 'TEST_PAYU_SALT_DEV_32_CHARS_MIN';
    process.env.PAYU_PAYOUT_MODE = 'test';
    resetSettlementColumnsEnsuredForTests();
  });

  afterEach(() => {
    setDbPool(null);
    process.env = { ...originalEnv };
  });

  describe('financialUtils', () => {
    it('maintains Zero-Divergence invariant across MODEL_A, MODEL_B, and MODEL_C sessions', () => {
      for (const ownershipModel of ['MODEL_A', 'MODEL_B', 'MODEL_C']) {
        const res = calculateSessionFinancials(
          {
            status: 'completed',
            energy: 12.5,
            ratePerKwh: 18,
            sessionCharge: 20,
            convenienceFee: 15,
            adminId: 'admin-1',
            landOwnerId: ownershipModel === 'MODEL_C' ? 'land-1' : null,
            ownershipModel,
          },
          { hasAssignedAdmin: true },
        );
        assert.equal(res.isZeroDivergence, true);
        assert.ok(res.difference < 1e-6);
        const check = verifyZeroDivergence(res);
        assert.equal(check.isZeroDivergence, true);
        if (ownershipModel === 'MODEL_B') assert.equal(res.landOwnerCommission, 0);
        if (ownershipModel === 'MODEL_C') assert.ok(res.landOwnerCommission > 0);
      }
    });

    it('ignores broken legacy all-zero rows for snapshot freezing while honoring valid frozen snapshots', () => {
      const legacyZero = calculateSessionFinancials({
        status: 'completed',
        energy: 5,
        ratePerKwh: 18,
        actualAmount: 106.2,
        ownerCommissionAmount: 0,
        adminCommissionAmount: 0,
        superAdminCommissionAmount: 0,
        gatewayFeeAmount: 0,
      });
      assert.ok(legacyZero.ownerCommission > 0);
      assert.equal(legacyZero.isZeroDivergence, true);

      const frozen = calculateSessionFinancials({
        status: 'completed',
        energy: 10,
        ratePerKwh: 18,
        actualAmount: 212.4,
        ownerCommissionAmount: 150,
        superAdminCommissionAmount: 40,
        adminCommissionAmount: 12.4,
        gatewayFeeAmount: 10,
      });
      assert.equal(frozen.ownerCommission, 150);
      assert.equal(frozen.superAdminCommission, 40);
      assert.equal(frozen.isZeroDivergence, true);
    });

    it('calculates intra-state CGST/SGST and inter-state IGST splits accurately, and gates custom station commission by hasCustomCommission', () => {
      const intra = calculateGSTSplit(100, 'Rajasthan', 'Rajasthan', 18);
      assert.equal(intra.isInterState, false);
      assert.equal(intra.cgstRate, 9);
      assert.equal(intra.cgstAmount, 9);
      assert.equal(intra.sgstRate, 9);
      assert.equal(intra.sgstAmount, 9);
      assert.equal(intra.igstAmount, 0);

      const inter = calculateGSTSplit(100, 'Rajasthan', 'Maharashtra', 18);
      assert.equal(inter.isInterState, true);
      assert.equal(inter.igstRate, 18);
      assert.equal(inter.igstAmount, 18);
      assert.equal(inter.cgstAmount, 0);

      const ignoredCustom = resolveCommissionAndFeeRates({
        station: { hasCustomCommission: false, customSuperAdminRate: 25, customAdminRate: 15 },
      });
      assert.equal(ignoredCustom.hasCustomCommission, false);
      assert.equal(ignoredCustom.activeSuperAdminRate, 10);
      assert.equal(ignoredCustom.activeAdminRate, 5);
    });
  });

  describe('settlementUtils', () => {
    it('calculates settlement payout fees (including LAND_OWNER 1% TDS and offline zero fee) and weekly windows', () => {
      const landPayout = calculateSettlementPayoutFees(1000, { role: 'LAND_OWNER', mode: 'payu' });
      assert.equal(landPayout.tdsDeduction, 10);
      assert.equal(landPayout.afterTds, 990);
      assert.equal(landPayout.payoutGatewayFee, 5);
      assert.equal(landPayout.payoutGatewayFeeGst, 0.9);
      assert.equal(landPayout.netPayable, 984.1);

      const offline = calculateSettlementPayoutFees(1000, { role: 'STATION_OWNER', mode: 'offline' });
      assert.equal(offline.payoutGatewayFeeTotal, 0);
      assert.equal(offline.netPayable, 1000);

      const win = getWeeklySettlementWindow(new Date('2026-06-15T10:00:00.000Z'));
      assert.ok(win.weekKey.startsWith('2026-W'));
      assert.ok(win.cutoffEnd < new Date('2026-06-15T10:00:00.000Z'));
    });

    it('computes partner settlement balance (7-day cleared vs on-hold vs committed) and executes test PayU payout', async () => {
      const now = new Date();
      const tenDaysAgo = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);
      const twoDaysAgo = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);

      const { pool } = makeMockPool(async (sql) => {
        if (sql.includes('FROM "Users"')) {
          return { rows: [{ id: 'owner-1', name: 'Owner', bankName: 'SBI', accountNumber: '12345678901', ifsc: 'SBIN0001234' }] };
        }
        if (sql.includes('FROM "Tenants"')) {
          return { rows: [{ id: 1, superAdminCommissionRate: 10, adminCommissionRate: 5, gatewayCommissionRate: 2, payoutGatewayFee: 5 }] };
        }
        if (sql.includes('FROM "Stations"')) {
          return { rows: [{ id: 'st-1', name: 'Station One', ownerId: 'owner-1' }] };
        }
        if (sql.includes('FROM "Bookings"')) {
          return {
            rows: [
              { id: 'b-cleared', stationId: 'st-1', status: 'completed', energy: 10, ratePerKwh: 18, ownerCommissionAmount: 100, endTime: tenDaysAgo },
              { id: 'b-hold', stationId: 'st-1', status: 'completed', energy: 10, ratePerKwh: 18, ownerCommissionAmount: 60, endTime: twoDaysAgo },
            ],
          };
        }
        if (sql.includes('FROM "Settlements"')) {
          return { rows: [{ id: 'set-1', ownerId: 'owner-1', status: 'Paid', netPayable: 30, taxDeduction: 0, payoutGatewayFeeTotal: 0 }] };
        }
        return { rows: [], rowCount: 1 };
      });
      setDbPool(pool);

      const bal = await computePartnerSettlementBalance('STATION_OWNER', 'owner-1');
      assert.equal(bal.clearedEarned, 100);
      assert.equal(bal.onHoldBalance, 60);
      assert.equal(bal.availableBalance, 70);
      assert.equal(bal.bankDetails.isConfigured, true);

      const payout = await executePayUSettlementPayout({
        settlement: { id: 'set-2', ownerId: 'owner-1', netPayable: 64.1 },
        log: silentLogger,
      });
      assert.equal(payout.success, true);
      assert.equal(payout.status, 'Paid');
      assert.ok(payout.utr.startsWith('UTR-MOCK-'));
    });
  });

  describe('PayUFinanceService & PaymentGatewayRegistry', () => {
    it('initiates PayU checkout, verifies webhooks, and guarantees idempotent atomic wallet crediting', async () => {
      let topUpState = null;
      let walletBalance = 100;
      const walletTxns = [];

      const { pool } = makeMockPool(async (sql, params) => {
        if (sql.includes('FROM "Users"')) {
          return { rows: [{ id: 'u-1', name: 'Driver', email: 'driver@test.com', mobile: '9876543210', walletBalance }] };
        }
        if (sql.includes('FROM "PaymentGatewayConfigs"')) {
          return { rows: [{ id: 'payu', isEnabled: true, mode: 'test', displayOrder: 1 }] };
        }
        if (sql.includes('INSERT INTO "WalletTopUps"')) {
          topUpState = { id: params[0], userId: params[1], amount: Number(params[2]), status: params[3] };
          return { rows: [topUpState], rowCount: 1 };
        }
        if (sql.includes('FROM "WalletTopUps"') && sql.includes('FOR UPDATE')) {
          return { rows: topUpState ? [{ ...topUpState }] : [] };
        }
        if (sql.includes('UPDATE "WalletTopUps"') && sql.includes(`"status" = 'success'`)) {
          if (topUpState && ['processing', 'pending'].includes(topUpState.status)) {
            topUpState = { ...topUpState, status: 'success', gatewayRef: params[0] };
            return { rows: [topUpState], rowCount: 1 };
          }
          return { rows: [], rowCount: 0 };
        }
        if (sql.includes('UPDATE "Users" SET "walletBalance"')) {
          walletBalance += Number(params[0]);
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO "WalletTransactions"')) {
          walletTxns.push({ id: params[0], reference: params[6] || params[7], status: params[4] || params[6] });
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      });
      setDbPool(pool);

      const svc = new PayUFinanceService({ logger: silentLogger });
      const reg = PaymentGatewayRegistry.getInstance();
      assert.equal(reg.hasProvider('payu'), true);
      assert.equal(reg.hasProvider('jigropay'), true);

      const init = await svc.initiatePayU('u-1', { amount: 250 });
      assert.equal(init.gateway, 'payu');
      assert.equal(init.amount, '250.00');
      assert.ok(init.sdkData.hashMap.paymentHash);

      // Invalid webhook checksum is safely rejected
      const badHook = await svc.handlePayUWebhook({ txnid: init.topUpId, status: 'success', hash: 'forged-hash' });
      assert.equal(badHook.status, 'checksum_failed');
      assert.equal(walletBalance, 100);

      // Valid PayU reverse hash credits wallet ONCE
      const validHash = crypto
        .createHash('sha512')
        .update(
          `${process.env.PAYU_MERCHANT_SALT_TEST}|success|||||||||||${init.sdkData.email}|${init.sdkData.firstName}|${init.sdkData.productInfo}|${init.amount}|${init.topUpId}|${process.env.PAYU_MERCHANT_KEY_TEST}`,
        )
        .digest('hex');

      const okHook = await svc.handlePayUWebhook({
        txnid: init.topUpId,
        status: 'success',
        amount: init.amount,
        productinfo: init.sdkData.productInfo,
        firstname: init.sdkData.firstName,
        email: init.sdkData.email,
        mihpayid: 'mih-999',
        hash: validHash,
      });
      assert.equal(okHook.status, 'ok');
      assert.equal(walletBalance, 350);

      // Duplicate webhook must NOT credit a second time
      await svc.handlePayUWebhook({
        txnid: init.topUpId,
        status: 'success',
        amount: init.amount,
        productinfo: init.sdkData.productInfo,
        firstname: init.sdkData.firstName,
        email: init.sdkData.email,
        mihpayid: 'mih-999',
        hash: validHash,
      });
      assert.equal(walletBalance, 350);
    });

    it('processes JigroPay webhook & CheckPayInStatus verification idempotently', async () => {
      let topUpState = { id: 'JGP123456', userId: 'u-2', amount: 500, status: 'processing' };
      let walletBalance = 50;

      const { pool } = makeMockPool(async (sql, params) => {
        if (sql.includes('FROM "PaymentGatewayConfigs"') && params[0] === 'jigropay') {
          return { rows: [{ mode: 'test', testCredentials: { memberCode: 'test-member', apiKey: 'test-key' } }] };
        }
        if (sql.includes('FROM "WalletTopUps"')) {
          return { rows: topUpState.id === params[0] ? [{ ...topUpState }] : [] };
        }
        if (sql.includes('UPDATE "WalletTopUps"') && sql.includes(`"status" = 'success'`)) {
          topUpState = { ...topUpState, status: 'success', gatewayRef: params[0] };
          return { rows: [topUpState], rowCount: 1 };
        }
        if (sql.includes('UPDATE "Users" SET "walletBalance"')) {
          walletBalance += Number(params[0]);
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      });
      setDbPool(pool);

      const svc = new PayUFinanceService({
        fetch: async (url) => ({
          ok: true,
          json: async () =>
            url.includes('GenerateToken')
              ? { token: 'jigro-jwt' }
              : { data: { statusString: 'SUCCESS', transactionId: 'JGP-BANK-1' } },
        }),
        logger: silentLogger,
      });

      const verified = await svc.verifyJigroPayTopUp('JGP123456');
      assert.equal(verified.status, 'Success');
      assert.equal(walletBalance, 550);

      // Subsequent webhook is a no-op
      const dup = await svc.handleJigroPayWebhook({ referenceid: 'JGP123456', status: 'SUCCESS' });
      assert.equal(dup.status, 'Success');
      assert.equal(walletBalance, 550);
    });
  });

  describe('InvoiceService', () => {
    it('creates booking invoice with <=5 INR capping rule, renders HTML preview preserving intra-state CGST/SGST split, and enforces ownership', async () => {
      const invoices = new Map();
      const { pool } = makeMockPool(async (sql, params) => {
        if (sql.includes('FROM "Stations"')) {
          return { rows: [{ id: 'st-1', name: 'Jodhpur Hub', pricePerUnit: 18 }] };
        }
        if (sql.includes('FROM "Users"')) {
          return { rows: [{ id: 'u-1', name: 'Rohan', email: 'rohan@test.com', mobile: '9876543210', role: 'ev_driver' }] };
        }
        if (sql.includes('FROM "Bookings"')) {
          return {
            rows: [
              {
                id: 'bk-1',
                userId: 'u-1',
                stationId: 'st-1',
                status: 'completed',
                paymentStatus: 'completed',
                energy: 10,
                ratePerKwh: 18,
                amountReserved: 210, // subtotal 180 + 18% GST = 212.40 -> 2.40 overshoot capped to 210!
                durationMinutes: 45,
                connectorId: 2,
              },
            ],
          };
        }
        if (sql.includes('FROM "Invoices"')) {
          const hit = [...invoices.values()].find((i) => params.includes(i.id) || params.includes(i.bookingId) || params.includes(i.invoiceNumber));
          return { rows: hit ? [hit] : [] };
        }
        if (sql.includes('INSERT INTO "Invoices"')) {
          const inv = {
            id: params[0],
            invoiceNumber: params[1],
            bookingId: params[2],
            userId: params[3],
            stationId: params[4],
            businessName: params[5],
            clientName: params[6],
            items: JSON.parse(params[7]),
            subTotal: Number(params[8]),
            gstAmount: Number(params[9]),
            gstPercent: Number(params[10]),
            totalAmount: Number(params[11]),
            currency: params[12],
            status: params[13],
            issuedAt: params[14],
            refundAmount: Number(params[15]),
            chargingQuantity: Number(params[16]),
          };
          invoices.set(inv.id, inv);
          return { rows: [inv], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      });
      setDbPool(pool);

      const invSvc = new InvoiceService({ logger: silentLogger });
      const view = await invSvc.getBookingInvoice('bk-1', { id: 'u-1', role: 'ev_driver' });
      assert.equal(view.financials.totalAmount, 210);
      assert.equal(view.financials.cgstPercent, 9);
      assert.equal(view.financials.sgstPercent, 9);
      assert.ok(view.invoiceNumber.startsWith('INV-'));

      // Non-owner blocked with 403
      await assert.rejects(
        () => invSvc.getBookingInvoice('bk-1', { id: 'other-user', role: 'ev_driver' }),
        (err) => err instanceof InvoiceError && err.statusCode === 403,
      );

      // HTML preview contains CGST/SGST blocks and invoice number
      const htmlRes = await invSvc.downloadBookingInvoice('bk-1', { id: 'u-1' }, { format: 'html' });
      assert.equal(htmlRes.contentType, 'text/html; charset=utf-8');
      assert.ok(htmlRes.body.includes('CGST (9%)'));
      assert.ok(htmlRes.body.includes('SGST (9%)'));
    });
  });
});
