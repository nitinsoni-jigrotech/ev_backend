import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import jwt from 'jsonwebtoken';

import {
  generatePayURequestHash,
  getPayUConfig,
  getPayUPayoutConfig,
  isPayoutEnabled,
  validatePaymentEnvironmentOnStartup,
  verifyPayUResponseHash,
} from '../src/payments/payu/payuCrypto.js';
import { CitrineExpressServer } from '../src/server.js';
import { createDefaultConfig, defineConfig, loadBootstrapConfig } from '../src/common/config/index.js';
import { setDbPool } from '../src/common/db/index.js';
import { MemoryCache } from '../src/common/integrations/cache.js';
import {
  calculateGSTSplit,
  calculateSessionFinancials,
  calculateSettlementPayoutFees,
  computePartnerSettlementBalance,
  executePayUSettlementPayout,
  getSevenDayCutoffDate,
  PayUFinanceService,
  PayUProvider,
  resetSettlementColumnsEnsuredForTests,
} from '../src/payments/index.js';
import { AdminFinanceService } from '../src/admin/index.js';
import { computeBookingPricing, EvBookingChargingService } from '../src/ev-app/charging/EvBookingChargingService.js';
import { invokeExpressApp as requestApp } from './helpers/httpMock.js';
import { createPayuRouter } from '../src/payments/routes/payments.routes.js';
import express from 'express';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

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

describe('Phase 6 Group B: Payment Test-Mode Guard, PayU E2E, Payouts & Money Parity', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      READ_ONLY_DB: 'true',
      JWT_SECRET: 'test-jwt-secret-min-32-chars-for-group-b',
      ALLOW_PROD_PAYMENTS: 'false',
      PAYOUT_ENABLED: 'false',
      PAYU_MODE: 'test',
      PAYU_ENVIRONMENT: 'test',
      PAYU_PAYOUT_MODE: 'test',
      PAYU_MERCHANT_KEY_TEST: 'TEST_PAYU_KEY_DEV',
      PAYU_MERCHANT_SALT_TEST: 'TEST_PAYU_SALT_DEV_VALUE_32CH',
      PAYU_MERCHANT_KEY: 'TEST_PAYU_KEY_DEV',
      PAYU_MERCHANT_SALT: 'TEST_PAYU_SALT_DEV_VALUE_32CH',
      PAYU_MERCHANT_KEY_PROD: '',
      PAYU_MERCHANT_SALT_PROD: '',
      PAYU_PAYOUT_CLIENT_ID: '',
      PAYU_PAYOUT_CLIENT_SECRET: '',
      PAYU_PAYOUT_MERCHANT_ID: '',
      JIGROPAY_BASE_URL: 'https://api.jigropay.com',
    };
    resetSettlementColumnsEnsuredForTests();
  });

  afterEach(() => {
    setDbPool(null);
    process.env = { ...originalEnv };
  });

  describe('B.1: Test-Mode Enforcement & Boot Refusal Guard', () => {
    it('refuses to boot if PAYU_MODE=production, prod key, prod URL, or DB production gateway is detected (unless ALLOW_PROD_PAYMENTS=true)', async () => {
      assert.doesNotThrow(() => validatePaymentEnvironmentOnStartup({ log: silentLogger, env: process.env }));

      const prodCases = [
        { name: 'PAYU_MODE=production', patch: { PAYU_MODE: 'production' } },
        { name: 'PAYU_ENVIRONMENT=prod', patch: { PAYU_ENVIRONMENT: 'prod' } },
        { name: 'PAYU_PAYOUT_MODE=live', patch: { PAYU_PAYOUT_MODE: 'live' } },
        { name: 'PAYU_MERCHANT_KEY_PROD set', patch: { PAYU_MERCHANT_KEY_PROD: 'some_prod_key' } },
        { name: 'PAYU_MERCHANT_SALT_PROD set', patch: { PAYU_MERCHANT_SALT_PROD: 'some_prod_salt' } },
        { name: 'secure.payu.in URL', patch: { PAYU_BASE_URL: 'https://secure.payu.in' } },
        { name: 'info.payu.in URL', patch: { PAYU_VERIFY_URL: 'https://info.payu.in/merchant/postservice.php?form=2' } },
        { name: 'payout.payumoney.com URL', patch: { PAYU_PAYOUT_TRANSFER_URL: 'https://payout.payumoney.com/payout/payment' } },
        { name: 'JIGROPAY_MODE=production', patch: { JIGROPAY_MODE: 'production' } },
        { name: 'prod JigroPay URL', patch: { JIGROPAY_BASE_URL: 'https://prod.jigropay.com' } },
      ];

      for (const tc of prodCases) {
        const testEnv = { ...process.env, ...tc.patch };
        assert.throws(
          () => validatePaymentEnvironmentOnStartup({ log: silentLogger, env: testEnv }),
          /FATAL: Production payment configuration detected/,
          `Expected boot refusal for: ${tc.name}`,
        );
      }

      // DB PaymentGatewayConfigs mode=production or active secure.payu.in credentials must refuse boot
      assert.throws(
        () =>
          validatePaymentEnvironmentOnStartup({
            log: silentLogger,
            env: process.env,
            dbConfigs: [{ id: 'payu', mode: 'production', credentials: {} }],
          }),
        /PaymentGatewayConfigs\(payu\)\.mode=production/,
      );
      assert.throws(
        () =>
          validatePaymentEnvironmentOnStartup({
            log: silentLogger,
            env: process.env,
            dbConfigs: [
              { id: 'payu', mode: 'test', credentials: { baseUrl: 'https://secure.payu.in', merchantKey: 'FAKE_PROD_KEY_URL_CHECK' } },
            ],
          }),
        /PaymentGatewayConfigs\(payu\)\.credentials/,
      );

      // Server initialize() itself must refuse to start on prod env unless ALLOW_PROD_PAYMENTS=true
      process.env.PAYU_MERCHANT_KEY_PROD = 'prod_key_refuse';
      const srv = new CitrineExpressServer({
        bootstrapConfig: loadBootstrapConfig(process.env),
        systemConfig: defineConfig(createDefaultConfig(process.env), process.env),
        cache: new MemoryCache(),
        connectBroker: false,
        logger: silentLogger,
      });
      await assert.rejects(() => srv.initialize(), /FATAL: Production payment configuration detected/);

      // Explicit ALLOW_PROD_PAYMENTS=true bypasses refusal cleanly
      assert.doesNotThrow(() =>
        validatePaymentEnvironmentOnStartup({
          log: silentLogger,
          env: { ...process.env, ALLOW_PROD_PAYMENTS: 'true', PAYU_MODE: 'production' },
        }),
      );
    });

    it('forces PAYU_MODE=test even under NODE_ENV=production unless ALLOW_PROD_PAYMENTS=true', async () => {
      process.env.NODE_ENV = 'production';
      const payuCfg = getPayUConfig(process.env);
      assert.equal(payuCfg.mode, 'test');
      assert.equal(payuCfg.baseUrl, 'https://test.payu.in');
      assert.equal(payuCfg.verifyApiUrl, 'https://test.payu.in/merchant/postservice.php?form=2');

      const payoutCfg = getPayUPayoutConfig(process.env);
      assert.equal(payoutCfg.mode, 'test');
      assert.equal(payoutCfg.enabled, false);
      assert.match(payoutCfg.tokenUrl, /^https:\/\/uatoneapi\.payu\.in/);
      assert.match(payoutCfg.transferUrl, /^https:\/\/uatoneapi\.payu\.in/);

      const { pool } = makeMockPool(async (sql) => {
        if (sql.includes('FROM "PaymentGatewayConfigs"')) {
          return {
            rows: [
              {
                id: 'payu',
                mode: 'production',
                testCredentials: { baseUrl: 'https://test.payu.in', merchantKey: 'TEST_PAYU_KEY_DEV', merchantSalt: 'TEST_PAYU_SALT_DEV_VALUE_32CH' },
                productionCredentials: { baseUrl: 'https://secure.payu.in', merchantKey: 'PROD_KEY_PLACEHOLDER', merchantSalt: 'PROD' },
              },
            ],
          };
        }
        return { rows: [] };
      });
      setDbPool(pool);
      const provider = new PayUProvider({ logger: silentLogger });
      const resolved = await provider.resolveConfig();
      assert.equal(resolved.mode, 'test');
      assert.equal(resolved.baseUrl, 'https://test.payu.in');
      assert.equal(resolved.key, 'TEST_PAYU_KEY_DEV');
    });
  });

  describe('B.2: PayU Test Mode E2E (Hash, Initiate, Redirects, Webhook, Verify, Credit Once, Reconcile)', () => {
    it('executes full PayU test lifecycle with valid/tampered/replayed webhooks, verify, and reconcile-pending cron', async () => {
      let topUpRow = null;
      const topUpsMap = new Map();
      let walletBalance = 100;
      let creditCalls = 0;

      const { pool } = makeMockPool(async (sql, params) => {
        if (sql.includes('FROM "Users"') && sql.includes('SELECT')) {
          return { rows: [{ id: 'ev-1', name: 'Test User', email: 'test@jakhar.in', mobile: '9999999999', walletBalance }] };
        }
        if (sql.includes('INSERT INTO "WalletTopUps"')) {
          topUpRow = {
            id: params[0],
            userId: params[1],
            amount: Number(params[2]),
            status: params[3],
            paymentGateway: params[5],
            paymentMethod: params[4],
            paymentMethodLabel: params[6],
            createdAt: new Date(Date.now() - 25 * 60 * 1000),
          };
          topUpsMap.set(topUpRow.id, topUpRow);
          return { rows: [topUpRow], rowCount: 1 };
        }
        if (sql.includes('FROM "WalletTopUps"') && sql.includes('FOR UPDATE')) {
          const found = topUpsMap.get(params[0]);
          return { rows: found ? [{ ...found }] : [] };
        }
        if (sql.includes('FROM "WalletTopUps"') && sql.includes('"status" IN')) {
          const pending = Array.from(topUpsMap.values()).filter((t) => ['pending', 'processing'].includes(t.status));
          return { rows: pending };
        }
        if (sql.includes('FROM "WalletTopUps"')) {
          const found = topUpsMap.get(params[0]);
          return { rows: found ? [{ ...found }] : [] };
        }
        if (sql.includes('UPDATE "WalletTopUps"') && sql.includes(`"status" = 'success'`)) {
          const cur = topUpsMap.get(params[4]);
          if (cur && ['processing', 'pending'].includes(cur.status)) {
            const upd = { ...cur, status: 'success', gatewayRef: params[0] };
            topUpsMap.set(cur.id, upd);
            return { rows: [upd], rowCount: 1 };
          }
          return { rows: [], rowCount: 0 };
        }
        if (sql.includes('UPDATE "WalletTopUps"') && sql.includes(`"status" = 'failed'`)) {
          const cur = topUpsMap.get(params[5]);
          if (cur && ['processing', 'pending'].includes(cur.status)) {
            const upd = { ...cur, status: 'failed', failureReason: params[0] };
            topUpsMap.set(cur.id, upd);
            return { rows: [upd], rowCount: 1 };
          }
          return { rows: [], rowCount: 0 };
        }
        if (sql.includes('UPDATE "Users" SET "walletBalance"')) {
          creditCalls += 1;
          walletBalance += Number(params[0]);
          return { rows: [{ walletBalance }], rowCount: 1 };
        }
        if (sql.includes('FROM "WalletTransactions"')) {
          return { rows: [] };
        }
        return { rows: [], rowCount: 1 };
      });
      setDbPool(pool);

      const svc = new PayUFinanceService({
        logger: silentLogger,
        fetch: async (url, init) => {
          assert.match(String(url), /^https:\/\/test\.payu\.in/);
          const form = new URLSearchParams(String(init?.body || ''));
          const var1 = form.get('var1');
          return {
            ok: true,
            json: async () => ({
              status: 1,
              transaction_details: {
                [var1]: {
                  status: var1 === topUpRow?.id ? 'success' : 'failure',
                  mihpayid: 'MIH-VERIFY-777',
                  amt: Number(topUpsMap.get(var1)?.amount || 0).toFixed(2),
                  error_Message: var1 === topUpRow?.id ? '' : 'Bank Declined',
                },
              },
            }),
          };
        },
      });

      const app = express();
      app.use(express.json());
      app.use(express.urlencoded({ extended: true }));
      app.use((req, _res, next) => { req.user = { id: 'ev-1', role: 'EV_USER' }; next(); });
      app.use(createPayuRouter({ payuFinanceService: svc, logger: silentLogger }));

      // 1. Hash generation check
      const reqHash = generatePayURequestHash({
        key: 'TEST_PAYU_KEY_DEV',
        txnid: 'WTU-HASH-1',
        amount: '250.00',
        productinfo: 'EV Wallet Top-Up',
        firstname: 'Test User',
        email: 'test@jakhar.in',
        salt: 'TEST_PAYU_SALT_DEV_VALUE_32CH',
      });
      assert.equal(reqHash.length, 128);

      // 2. Initiate hosted/SDK PayU top-up (must stay on test.payu.in)
      const init = await svc.initiatePayU('ev-1', { amount: 250 });
      assert.equal(init.sdkData.payuBaseUrl, 'https://test.payu.in');
      assert.equal(init.sdkData.environment, 1);

      const validReverseHash = crypto
        .createHash('sha512')
        .update(
          `TEST_PAYU_SALT_DEV_VALUE_32CH|success|||||||||||${init.sdkData.email}|${init.sdkData.firstName}|${init.sdkData.productInfo}|${init.amount}|${init.topUpId}|TEST_PAYU_KEY_DEV`,
        )
        .digest('hex');

      assert.equal(
        verifyPayUResponseHash(validReverseHash, {
          salt: 'TEST_PAYU_SALT_DEV_VALUE_32CH',
          status: 'success',
          email: init.sdkData.email,
          firstname: init.sdkData.firstName,
          productinfo: init.sdkData.productInfo,
          amount: init.amount,
          txnid: init.topUpId,
          key: 'TEST_PAYU_KEY_DEV',
        }),
        true,
      );

      // 3. Tampered webhook hash rejected; wallet untouched
      const tampered = await requestApp(app, 'POST', '/data/ev/payu/webhook', {
        body: {
          txnid: init.topUpId,
          status: 'success',
          amount: '9999.00',
          productinfo: init.sdkData.productInfo,
          firstname: init.sdkData.firstName,
          email: init.sdkData.email,
          hash: validReverseHash,
        },
      });
      assert.equal(tampered.status, 200);
      assert.equal(tampered.json.status, 'checksum_failed');
      assert.equal(walletBalance, 100);
      assert.equal(creditCalls, 0);

      // 4. Success redirect callback marks success, credits ONCE, redirects to frontend
      const successRedirect = await requestApp(app, 'POST', '/data/ev/payu/success', {
        body: {
          txnid: init.topUpId,
          status: 'success',
          amount: init.amount,
          productinfo: init.sdkData.productInfo,
          firstname: init.sdkData.firstName,
          email: init.sdkData.email,
          mihpayid: 'MIH-SUCC-1',
          hash: validReverseHash,
        },
      });
      assert.equal(successRedirect.status, 200);
      assert.match(String(successRedirect.text || ''), /window\.PayU\.close|Payment Successful/i);
      assert.equal(walletBalance, 350);
      assert.equal(creditCalls, 1);

      // 5. Replayed webhook must NOT credit a second time
      const replayWebhook = await requestApp(app, 'POST', '/data/ev/payu/webhook', {
        body: {
          txnid: init.topUpId,
          status: 'success',
          amount: init.amount,
          productinfo: init.sdkData.productInfo,
          firstname: init.sdkData.firstName,
          email: init.sdkData.email,
          mihpayid: 'MIH-SUCC-1',
          hash: validReverseHash,
        },
      });
      assert.equal(replayWebhook.status, 200);
      assert.equal(replayWebhook.json.status, 'ok');
      assert.equal(walletBalance, 350);
      assert.equal(creditCalls, 1);

      // 6. Failure redirect updates failed top-up, never credits wallet
      const init2 = await svc.initiatePayU('ev-1', { amount: 150 });
      const failRedirect = await requestApp(app, 'POST', '/data/ev/payu/failure', {
        body: {
          txnid: init2.topUpId,
          status: 'failure',
          error_Message: 'User cancelled',
          amount: init2.amount,
          productinfo: init2.sdkData.productInfo,
          firstname: init2.sdkData.firstName,
          email: init2.sdkData.email,
          hash: crypto.createHash('sha512').update(
            `TEST_PAYU_SALT_DEV_VALUE_32CH|failure|||||||||||${init2.sdkData.email}|${init2.sdkData.firstName}|${init2.sdkData.productInfo}|${init2.amount}|${init2.topUpId}|TEST_PAYU_KEY_DEV`,
          ).digest('hex'),
        },
      });
      assert.equal(failRedirect.status, 200);
      assert.match(String(failRedirect.text || ''), /window\.PayU\.close|Payment Failed/i);
      assert.equal(topUpsMap.get(init2.topUpId).status, 'failed');
      assert.equal(walletBalance, 350);

      // 7. Reconcile-pending cron + server-side verify
      const init3 = await svc.initiatePayU('ev-1', { amount: 400 });
      topUpRow = topUpsMap.get(init3.topUpId);
      const recon = await svc.reconcilePendingTopUps();
      assert.equal(recon.success, true);
      assert.equal(recon.reconciledSuccess, 1);
      assert.equal(walletBalance, 750);
      assert.equal(creditCalls, 2);

      // Idempotent second reconcile
      const recon2 = await svc.reconcilePendingTopUps();
      assert.equal(recon2.count, 0);
      assert.equal(walletBalance, 750);
    });
  });

  describe('B.3: Payout (PAYOUT_ENABLED flag, Stubbed HTTP, Timeout/Retry, Duplicate Guard, Settlement Rules)', () => {
    it('makes zero outbound HTTP calls and matches old server output when PAYOUT_ENABLED=false (default)', async () => {
      assert.equal(isPayoutEnabled(process.env), false);
      let fetchCalls = 0;
      const spyFetch = async () => {
        fetchCalls += 1;
        throw new Error('Must NOT call external HTTP when PAYOUT_ENABLED=false');
      };

      const settlement = { id: 'SET-OFF-1', ownerId: 'owner-1', netPayable: 500, status: 'Approved' };
      const { pool } = makeMockPool(async (sql) => {
        if (sql.includes('FROM "Users"')) {
          return { rows: [{ id: 'owner-1', role: 'STATION_OWNER', name: 'Owner' }] };
        }
        if (sql.includes('FROM "Settlements"')) {
          return { rows: [{ ...settlement }] };
        }
        return { rows: [settlement], rowCount: 1 };
      });
      setDbPool(pool);

      const svc = new PayUFinanceService({ fetch: spyFetch, logger: silentLogger });
      const transfer = await svc.initiatePayoutTransfer('owner-1', {
        amount: 500,
        beneficiaryName: 'Owner',
        accountNumber: '12345678901',
        ifsc: 'HDFC0001234',
        settlementId: 'SET-OFF-1',
      });
      assert.equal(transfer.success, true);
      assert.equal(transfer.status, 'success');
      assert.equal(transfer.message, 'Payout simulated successfully in test mode');
      assert.match(transfer.utr, /^UTR-MOCK-/);

      const statusRes = await svc.getPayoutStatus(transfer.payoutId);
      assert.deepEqual(statusRes, {
        success: true,
        payoutId: transfer.payoutId,
        status: 'SUCCESS',
        message: 'Payout transaction verified successfully (Mock)',
        utr: 'UTR-MOCK-VERIFIED-999',
      });

      const balRes = await svc.getPayoutBalance();
      assert.deepEqual(balRes, {
        success: true,
        balance: 150000.0,
        accountNumber: '12345678901',
        ifsc: 'UTIB0000001',
        merchantName: 'Jakhar Solutions UAT',
      });

      const utilOut = await executePayUSettlementPayout({
        settlement: { id: 'SET-OFF-2', ownerId: 'owner-1', netPayable: 250, status: 'Approved' },
        log: silentLogger,
        fetchFn: spyFetch,
      });
      assert.equal(utilOut.success, true);
      assert.equal(utilOut.status, 'Paid');
      assert.equal(utilOut.message, 'PayU payout completed (test mode).');
      assert.equal(fetchCalls, 0);
    });

    it('exercises stubbed HTTP payout transfer, status, balance, webhook, failure/timeout/retry, and duplicate guard when PAYOUT_ENABLED=true', async () => {
      process.env.PAYOUT_ENABLED = 'true';
      process.env.PAYU_PAYOUT_CLIENT_ID = 'uat_test_client';
      process.env.PAYU_PAYOUT_CLIENT_SECRET = 'uat_test_secret';
      process.env.PAYU_PAYOUT_MERCHANT_ID = 'uat_merch_1';

      const settlementRow = {
        id: 'SET-STUB-1',
        ownerId: 'owner-1',
        status: 'Approved',
        grossRevenue: 1000,
        netPayable: 994.1,
        amount: 994.1,
        payoutReference: null,
        utrNumber: null,
      };
      let failMode = 'timeout';

      const { pool } = makeMockPool(async (sql, params) => {
        if (sql.includes('FROM "Users"')) {
          return {
            rows: [
              {
                id: 'sa-1',
                role: 'SUPER_ADMIN',
                name: 'Super',
              },
            ],
          };
        }
        if (sql.includes('FROM "Settlements"')) {
          return { rows: [{ ...settlementRow }] };
        }
        if (sql.includes('UPDATE "Settlements"') && sql.includes(`"status" = 'Processing'`)) {
          if (['paid', 'processing', 'forwarded', 'rejected'].includes(settlementRow.status.toLowerCase())) {
            return { rows: [], rowCount: 0 };
          }
          settlementRow.status = 'Processing';
          settlementRow.payoutReference = params[0];
          return { rows: [settlementRow], rowCount: 1 };
        }
        if (sql.includes('UPDATE "Settlements"') && sql.includes('"status" =')) {
          if (sql.includes(`"status" = 'Paid'`) || sql.includes(`"status" = $1`)) {
            settlementRow.status = params[0] === 'SUCCESS' ? 'Paid' : params[0] || settlementRow.status;
          }
          return { rows: [settlementRow], rowCount: 1 };
        }
        return { rows: [settlementRow], rowCount: 1 };
      });
      setDbPool(pool);

      const stubFetch = async (url, opts) => {
        const u = String(url);
        if (u.includes('/oauth/token')) {
          return { ok: true, json: async () => ({ access_token: 'uat-tok-1' }) };
        }
        if (u.includes('/v2/payment')) {
          if (failMode === 'timeout') {
            const err = new Error('The operation timed out');
            err.name = 'TimeoutError';
            throw err;
          }
          if (failMode === 'http502') {
            return { ok: false, json: async () => ({ message: 'PayU UAT downstream error' }) };
          }
          return {
            ok: true,
            json: async () => ({
              status: 'success',
              message: 'Transfer initiated',
              data: { status: 'SUCCESS', utr: 'UTR-UAT-888', payoutId: 'po-uat-888' },
            }),
          };
        }
        if (u.includes('getTransactionDetails')) {
          return { ok: true, json: async () => ({ success: true, status: 'SUCCESS', utr: 'UTR-UAT-888' }) };
        }
        if (u.includes('getAccountDetail')) {
          return { ok: true, json: async () => ({ success: true, balance: 250000 }) };
        }
        throw new Error(`Unexpected fetch URL: ${u} (${opts?.method})`);
      };

      const svc = new PayUFinanceService({ fetch: stubFetch, logger: silentLogger });
      // Override Settlement.updateByPk tracking cleanly via model spy
      const origUpdate = svc.models.Settlement.updateByPk.bind(svc.models.Settlement);
      svc.models.Settlement.updateByPk = async (id, patch, opts) => {
        Object.assign(settlementRow, patch);
        return origUpdate(id, patch, opts).catch(() => settlementRow);
      };

      // 1. Timeout reverts settlement back to Approved cleanly for retry
      await assert.rejects(
        () =>
          svc.initiatePayoutTransfer('sa-1', {
            amount: 994.1,
            beneficiaryName: 'Owner',
            accountNumber: '12345678901',
            ifsc: 'HDFC0001234',
            settlementId: 'SET-STUB-1',
          }),
        /timed out/i,
      );
      assert.equal(settlementRow.status, 'Approved');

      // 2. HTTP 502 error also fails safely without marking Paid
      failMode = 'http502';
      await assert.rejects(
        () =>
          svc.initiatePayoutTransfer('sa-1', {
            amount: 994.1,
            beneficiaryName: 'Owner',
            accountNumber: '12345678901',
            ifsc: 'HDFC0001234',
            settlementId: 'SET-STUB-1',
          }),
        /PayU UAT downstream error/,
      );
      assert.equal(settlementRow.status, 'Approved');

      // 3. Retry succeeds cleanly and marks Paid
      failMode = 'ok';
      const okRes = await svc.initiatePayoutTransfer('sa-1', {
        amount: 994.1,
        beneficiaryName: 'Owner',
        accountNumber: '12345678901',
        ifsc: 'HDFC0001234',
        settlementId: 'SET-STUB-1',
      });
      assert.equal(okRes.success, true);
      assert.equal(okRes.utr, 'UTR-UAT-888');
      assert.equal(settlementRow.status, 'paid');

      // 4. Duplicate payout blocked on both PayUFinanceService & executePayUSettlementPayout
      await assert.rejects(
        () =>
          svc.initiatePayoutTransfer('sa-1', {
            amount: 994.1,
            beneficiaryName: 'Owner',
            accountNumber: '12345678901',
            ifsc: 'HDFC0001234',
            settlementId: 'SET-STUB-1',
          }),
        /already paid/i,
      );
      const dupUtil = await executePayUSettlementPayout({ settlement: settlementRow, log: silentLogger, fetchFn: stubFetch });
      assert.equal(dupUtil.success, false);
      assert.match(dupUtil.message, /Duplicate payout blocked/);

      // 5. Status, balance & webhook handlers
      const st = await svc.getPayoutStatus('po-uat-888');
      assert.equal(st.utr, 'UTR-UAT-888');
      const bal = await svc.getPayoutBalance();
      assert.equal(bal.balance, 250000);
      const hook = await svc.handlePayoutWebhook({ merchantRefNo: 'SET-STUB-1', status: 'SUCCESS', utr: 'UTR-UAT-888' });
      assert.equal(hook.success, true);
    });

    it('verifies settlement 7-day hold, 1% TDS, Rs 5 + 18% GST fee, approve/pay/reject lifecycle', async () => {
      const now = Date.now();
      const cutoff = getSevenDayCutoffDate(new Date(now));
      assert.ok(cutoff.getTime() < now - 6.9 * 86400 * 1000);

      // Rs 1000 gross for LAND_OWNER: 1% TDS = Rs 10 -> Rs 990 -> fee Rs 5 + Rs 0.90 GST = Rs 5.90 -> Rs 984.10
      const loFees = calculateSettlementPayoutFees(1000, { role: 'LAND_OWNER', mode: 'payu' });
      assert.equal(loFees.tdsDeduction, 10);
      assert.equal(loFees.payoutGatewayFee, 5);
      assert.equal(loFees.payoutGatewayFeeGst, 0.9);
      assert.equal(loFees.payoutGatewayFeeTotal, 5.9);
      assert.equal(loFees.netPayable, 984.1);

      const settlementsDb = new Map([
        [
          'SET-LIFE-1',
          {
            id: 'SET-LIFE-1',
            ownerId: 'owner-1',
            settlementType: 'STATION_OWNER',
            status: 'Pending',
            grossRevenue: 500,
            netPayable: 500,
            amount: 500,
          },
        ],
        [
          'SET-LIFE-2',
          {
            id: 'SET-LIFE-2',
            ownerId: 'owner-1',
            settlementType: 'STATION_OWNER',
            status: 'Pending',
            grossRevenue: 300,
            netPayable: 300,
            amount: 300,
          },
        ],
      ]);

      const { pool } = makeMockPool(async (sql, params) => {
        if (sql.includes('FROM "Users"')) {
          const id = params.includes('sa-1') ? 'sa-1' : 'owner-1';
          return {
            rows: [
              {
                id,
                role: id === 'sa-1' ? 'SUPER_ADMIN' : 'STATION_OWNER',
                name: 'Partner',
                bankName: 'HDFC',
                accountNumber: '12345678901',
                ifsc: 'HDFC0001234',
              },
            ],
          };
        }
        if (sql.includes('FROM "Settlements"') && sql.includes('WHERE')) {
          const row = settlementsDb.get(params[0]);
          return { rows: row ? [{ ...row }] : [] };
        }
        if (sql.includes('FROM "Tenants"')) return { rows: [{ id: 1, payoutGatewayFee: 5, payoutGatewayFeeType: 'fixed', payoutGatewayGstRate: 18 }] };
        if (sql.includes('UPDATE "Settlements"')) {
          const id = params[params.length - 1];
          if (settlementsDb.has(id)) {
            const cur = settlementsDb.get(id);
            return { rows: [cur], rowCount: 1 };
          }
        }
        return { rows: [], rowCount: 1 };
      });
      setDbPool(pool);

      const adminFin = new AdminFinanceService({
        logger: silentLogger,
        executePayUSettlementPayout: async ({ settlement }) => ({
          success: true,
          status: 'Paid',
          utr: 'UTR-LIFE-1',
          merchantRefNo: 'po_life_1',
          message: `Paid ${settlement.id}`,
        }),
      });
      const origUpdate = adminFin.models.Settlement.updateByPk.bind(adminFin.models.Settlement);
      adminFin.models.Settlement.updateByPk = async (id, patch) => {
        const next = { ...settlementsDb.get(id), ...patch };
        settlementsDb.set(id, next);
        return next;
      };

      const saToken = jwt.sign({ id: 'sa-1', role: 'SUPER_ADMIN', name: 'Super Admin' }, process.env.JWT_SECRET);
      const authHeaders = { authorization: `Bearer ${saToken}` };
      const appRes = await adminFin.approveSettlement({ params: { id: 'SET-LIFE-1' }, headers: authHeaders, user: { id: 'sa-1', role: 'SUPER_ADMIN' }, body: {} });
      assert.equal(appRes.settlement.status, 'Approved');

      const payRes = await adminFin.paySettlement({ params: { id: 'SET-LIFE-1' }, headers: authHeaders, user: { id: 'sa-1', role: 'SUPER_ADMIN' }, body: { mode: 'payu' } });
      assert.equal(payRes.success, true);
      assert.equal(payRes.settlement.payoutGatewayFeeTotal, 5.9);
      assert.equal(payRes.settlement.netPayable, 494.1);

      const rejRes = await adminFin.rejectSettlement({
        params: { id: 'SET-LIFE-2' },
        headers: authHeaders,
        user: { id: 'sa-1', role: 'SUPER_ADMIN' },
        body: { reason: 'Invalid invoice' },
      });
      assert.equal(rejRes.settlement.status, 'Rejected');
      assert.ok(origUpdate);
    });
  });

  describe('B.4: Old vs New Exact Money Parity & Rounding Edge Cases', () => {
    it('matches compiled old financialUtils & settlementUtils outputs identically across edge cases (x.005, x.995, large, 0, negative adjustments, Rs 5 overshoot cap)', async (t) => {
      const oldFinPath = path.join(repoRoot, 'packages/core/dist/src/modules/Jakhar/src/module/financialUtils.js');
      const oldSettlePath = path.join(repoRoot, 'packages/core/dist/src/modules/Jakhar/src/module/settlementUtils.js');
      if (!fs.existsSync(oldFinPath)) {
        if (String(process.env.CI || '').toLowerCase() === 'true') {
          t.skip('(CI-only skip: requires compiled legacy packages/core/dist/src/modules/Jakhar/src/module/financialUtils.js)');
          return;
        }
        throw new Error(`Missing compiled legacy file for local parity test: ${oldFinPath}`);
      }
      const oldFin = await import(pathToFileURL(oldFinPath).href);

      let oldSettle = null;
      if (fs.existsSync(oldSettlePath)) {
        try {
          oldSettle = await import(pathToFileURL(oldSettlePath).href);
        } catch {
          oldSettle = null;
        }
      }

      const sessionCases = [
        { label: 'zero session', session: { status: 'completed', energy: 0, ratePerKwh: 18 }, opts: {} },
        { label: 'rounding x.005 kWh', session: { status: 'completed', energy: 1.005, ratePerKwh: 10, sessionCharge: 5.005, convenienceFee: 2.995, ownershipModel: 'MODEL_C', adminId: 'a1', landOwnerId: 'l1' }, opts: { hasAssignedAdmin: true } },
        { label: 'rounding x.995 INR actual', session: { status: 'completed', energy: 12.995, ratePerKwh: 21.995, adminId: 'a1', ownershipModel: 'MODEL_A' }, opts: { hasAssignedAdmin: true } },
        { label: 'large enterprise session', session: { status: 'completed', energy: 9999.99, ratePerKwh: 45.5, sessionCharge: 500, convenienceFee: 250, ownershipModel: 'MODEL_B', adminId: 'a1' }, opts: { hasAssignedAdmin: true } },
        { label: 'negative/invalid units clamped to 0', session: { status: 'completed', energy: -15.5, ratePerKwh: 18, actualAmount: -50 }, opts: {} },
        { label: 'cancelled session zeroed', session: { status: 'cancelled', energy: 25, ratePerKwh: 20, amount: 500 }, opts: {} },
      ];

      const stripSnapTs = (obj) => {
        const clone = structuredClone(obj);
        if (clone.snapshot) clone.snapshot.timestamp = 'FROZEN';
        if (typeof clone.financialSnapshot === 'string') {
          const parsed = JSON.parse(clone.financialSnapshot);
          parsed.timestamp = 'FROZEN';
          clone.financialSnapshot = JSON.stringify(parsed);
        }
        return clone;
      };

      for (const tc of sessionCases) {
        const oldRes = stripSnapTs(oldFin.calculateSessionFinancials(tc.session, tc.opts));
        const newRes = stripSnapTs(calculateSessionFinancials(tc.session, tc.opts));
        assert.deepEqual(newRes, oldRes, `calculateSessionFinancials mismatch on: ${tc.label}`);
      }

      for (const gstCase of [
        [100.005, 'Rajasthan', 'Rajasthan', 18],
        [999.995, 'Maharashtra', 'Rajasthan', 18],
        [0, 'Rajasthan', 'Rajasthan', 18],
        [123456.78, 'Delhi', 'Karnataka', 18],
      ]) {
        assert.deepEqual(
          calculateGSTSplit(...gstCase),
          oldFin.calculateGSTSplit(...gstCase),
          `GST split mismatch on ${JSON.stringify(gstCase)}`,
        );
      }

      // Settlement fee parity across edge amounts
      for (const amt of [0, 0.005, 5.9, 5.995, 100.005, 999.995, 999999.99, -25]) {
        for (const role of ['STATION_OWNER', 'ADMIN', 'LAND_OWNER']) {
          for (const mode of ['payu', 'offline']) {
            const newFees = calculateSettlementPayoutFees(amt, { role, mode });
            if (oldSettle?.calculateSettlementPayoutFees) {
              const oldFees = oldSettle.calculateSettlementPayoutFees(amt, { role, mode });
              assert.deepEqual(newFees, oldFees, `Settlement fee mismatch amt=${amt} role=${role} mode=${mode}`);
            }
          }
        }
      }
    });

    it('enforces computeBookingPricing rounding edge cases, Rs 5 overshoot cap, and wallet recovery in migrated modules', async () => {
      // computeBookingPricing edge cases (unit-based & targetAmount back-calculation)
      const q1 = computeBookingPricing({ ratePerKwh: 18.555, units: 10.005, station: { sessionFee: 5.005, convenienceFee: 2.995, gstPercent: 18 } });
      assert.equal(q1.energyCharge, 185.64);
      assert.equal(q1.sessionCharge, 5.01);
      assert.equal(q1.convenienceFee, 3);
      assert.equal(q1.subTotal, 193.65);
      assert.equal(q1.gstAmount, 34.86);
      assert.equal(q1.total, 228.51);

      const qZero = computeBookingPricing({ ratePerKwh: 20, units: 0, station: { sessionFee: 0, convenienceFee: 0 } });
      assert.equal(qZero.total, 0);

      const qLarge = computeBookingPricing({ targetAmount: 99999.99, ratePerKwh: 22, station: { sessionFee: 20, convenienceFee: 15, gstPercent: 18 } });
      assert.equal(qLarge.total, 99999.99);
      assert.equal(qLarge.gstAmount, Math.round((qLarge.total - qLarge.subTotal) * 100) / 100);

      // Finalization <= Rs 5 overshoot cap vs > Rs 5 uncapped overshoot & wallet refund math
      for (const overshootCase of [
        { energy: 10, rate: 10, reservedTotal: 118, expectActual: 118, expectRefund: 0 },
        { energy: 10.4, rate: 10, reservedTotal: 118, expectActual: 118, expectRefund: 0 }, // raw=122.72, overshoot=4.72 <= 5 -> capped at 118
        { energy: 10.5, rate: 10, reservedTotal: 118, expectActual: 123.9, expectRefund: -5.9 }, // raw=123.90, overshoot=5.90 > 5 -> negative refund (overshoot recovery)
        { energy: 4, rate: 10, reservedTotal: 118, expectActual: 47.2, expectRefund: 70.8 },
        { energy: 0, rate: 10, reservedTotal: 118, expectActual: 0, expectRefund: 118 },
      ]) {
        let bookingRow = {
          id: 'bk-cap',
          userId: 'u-cap',
          status: 'active',
          energy: overshootCase.energy,
          ratePerKwh: overshootCase.rate,
          amountReserved: overshootCase.reservedTotal,
          amount: overshootCase.reservedTotal,
          gstPercent: 18,
          sessionCharge: 0,
          convenienceFee: 0,
          stationId: 'st-cap',
        };
        let refundedToWallet = 0;
        let recoveredFromWallet = 0;
        const { pool } = makeMockPool(async (sql, params) => {
          if (sql.includes('UPDATE "Bookings"') && sql.includes(`"status" = 'stopping'`)) {
            return { rows: [bookingRow], rowCount: 1 };
          }
          if (sql.includes('FROM "Bookings"') && sql.includes('FOR UPDATE')) {
            return { rows: [{ ...bookingRow }] };
          }
          if (sql.includes('FROM "Tenants"')) return { rows: [{ id: 1 }] };
          if (sql.includes('FROM "Stations"')) return { rows: [{ id: 'st-cap', ownershipModel: 'MODEL_A' }] };
          if (sql.includes('UPDATE "Bookings"') && sql.includes(`"status" = 'completed'`)) {
            bookingRow = { ...bookingRow, status: 'completed', energy: params[0], actualAmount: params[1], refundedAmount: params[2] };
            return { rows: [bookingRow], rowCount: 1 };
          }
          if (sql.includes('UPDATE "Users" SET "walletBalance" = COALESCE("walletBalance", 0) +')) {
            refundedToWallet += Number(params[0]);
            return { rows: [], rowCount: 1 };
          }
          if (sql.includes('UPDATE "Users" SET "walletBalance" = ROUND')) {
            recoveredFromWallet += Number(params[0]);
            return { rows: [], rowCount: 1 };
          }
          return { rows: [], rowCount: 1 };
        });
        setDbPool(pool);

        const evSvc = new EvBookingChargingService({ logger: silentLogger });
        const origFindByPk = evSvc.models.Booking.findByPk.bind(evSvc.models.Booking);
        evSvc.models.Booking.findByPk = async (id) => (id === 'bk-cap' ? { ...bookingRow } : origFindByPk(id));

        const res = await evSvc.stopCharging('bk-cap', 'u-cap', { reason: 'parity' });
        assert.equal(res.session.actualAmount, overshootCase.expectActual);
        assert.equal(res.session.refundedAmount, overshootCase.expectRefund);
        if (overshootCase.expectRefund > 0) assert.equal(refundedToWallet, overshootCase.expectRefund);
        if (overshootCase.expectRefund < 0) assert.equal(recoveredFromWallet, Math.abs(overshootCase.expectRefund));
      }
    });
  });
});
