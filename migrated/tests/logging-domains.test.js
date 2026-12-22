import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import jwt from 'jsonwebtoken';
import { AppLogger, getRootLogger, logWalletTxn, recordCronRun, setAuditDiff } from '../src/common/utils/logger.js';
import { CronJobsService } from '../src/common/cron/CronJobsService.js';
import { createAuthMiddleware, requestRewriteMiddleware } from '../src/common/middleware/index.js';
import { sendSms } from '../src/common/integrations/sms.js';
import { ReverseGeocoder } from '../src/ev-app/stations/ReverseGeocoder.js';
import { PayUFinanceService } from '../src/payments/services/PayUFinanceService.js';
import { invokeExpressApp as requestApp } from './helpers/httpMock.js';

function todayStr() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

describe('logging domains: charging, payment, wallet, cron, integrations, audit (Phase 10 Step 3c)', () => {
  it('keeps idle cron runs silent and emits one hourly summary line, while logging active runs', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-cron-'));
    const prevSummary = process.env.LOG_CRON_IDLE_SUMMARY_MS;
    process.env.LOG_CRON_IDLE_SUMMARY_MS = '25';

    try {
      const logger = new AppLogger({ logDir: tmpDir, dedupeWindowSec: 0 });
      const cache = {
        async get() { return null; },
        async setIfNotExist() { return true; },
      };
      let bookings = [];
      const cron = new CronJobsService({
        logger,
        cache,
        models: {
          Booking: {
            findAll: async () => bookings,
            findByPk: async (id) => bookings.find((b) => b.id === id) || null,
            updateByPk: async () => ({}),
          },
        },
        repos: { Transaction: null },
      });

      await cron.runFailSafeCron();
      await cron.runFailSafeCron();
      await cron.runFailSafeCron();
      await logger.flush();

      const d = todayStr();
      const cronFile = path.join(tmpDir, 'cron', `cron-${d}.log`);
      assert.equal(fs.existsSync(cronFile), false, 'Idle cron runs before summary interval must not emit log lines');

      await new Promise((r) => setTimeout(r, 35));
      await cron.runFailSafeCron();
      await logger.flush();

      const idleText = fs.readFileSync(cronFile, 'utf8');
      assert.match(idleText, /\[CRON\] job=fail_safe_auto_stop status=idle idleRuns=4/);

      // Now simulate 1 active booking over cost limit
      bookings = [{
        id: 'BK-CRON-1',
        userId: 'U-1',
        stationId: 'ST-1',
        status: 'active',
        startTime: new Date(Date.now() - 60000).toISOString(),
        limitAmount: 50,
        currentCost: 60,
        energy: 3,
      }];
      cron.evBookingService = { stopCharging: async () => ({ status: 'stopping' }) };
      await cron.runFailSafeCron();
      await logger.flush();

      const updatedCronText = fs.readFileSync(cronFile, 'utf8');
      assert.match(updatedCronText, /\[CRON\] job=fail_safe_auto_stop found=1 updated=1/);
      const chargingFile = path.join(tmpDir, 'charging', `charging-${d}.log`);
      assert.ok(fs.existsSync(chargingFile));
      assert.match(fs.readFileSync(chargingFile, 'utf8'), /\[AUTO-STOP\] Auto-disconnecting session BK-CRON-1/);
    } finally {
      if (prevSummary === undefined) delete process.env.LOG_CRON_IDLE_SUMMARY_MS;
      else process.env.LOG_CRON_IDLE_SUMMARY_MS = prevSummary;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('logs wallet before/after balances, PayU tampered webhooks, integrations latency/errors, and portal audit diffs', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-domains-'));
    const prevJwt = process.env.JWT_SECRET;
    const prevSafe = process.env.SAFE_TEST_MODE;
    const prevSmsKey = process.env.SMS_API_KEY;
    process.env.JWT_SECRET = 'step3c_unit_test_secret_key_placeholder';
    process.env.SAFE_TEST_MODE = 'false';
    process.env.SMS_API_KEY = '';

    try {
      const logger = new AppLogger({ logDir: tmpDir, dedupeWindowSec: 0 });
      const d = todayStr();

      // Wallet log helper check
      logWalletTxn(logger, {
        direction: 'debit',
        userId: 'USR-42',
        amount: 120.5,
        beforeBalance: 500,
        afterBalance: 379.5,
        reason: 'Booking wallet hold',
        referenceId: 'BK-42',
      });

      // Payment tampered webhook check
      const payu = new PayUFinanceService({
        logger,
        payuProvider: {
          id: 'payu',
          resolveConfig: async () => ({ key: 'k1', salt: 's1', baseUrl: 'https://test.payu.in' }),
        },
        models: { User: { findByPk: async () => null }, WalletTopUp: {}, PaymentGatewayConfig: {} },
      });
      const valid = await payu.applyVerifiedPayUCallback({ status: 'success', hash: 'bad_hash', key: 'k1' }, 'wtu_1234567890');
      assert.equal(valid, false);

      // Integrations checks (SMS missing key + Maps non-OK)
      await sendSms('9876543210', 'OTP 123456', 'tpl-1', logger);
      const geocoder = new ReverseGeocoder({
        apiKey: () => 'fake-maps-key',
        fetchFn: async () => ({ ok: false, status: 403 }),
        logger,
      });
      await geocoder.lookup(28.61, 77.21);

      // Portal audit middleware + setAuditDiff check
      const app = express();
      app.use(express.json());
      const adminTok = jwt.sign({ id: 'local-ADM-7', sub: 'local-ADM-7', role: 'SUPER_ADMIN', roles: ['SUPER_ADMIN'] }, process.env.JWT_SECRET);
      app.use(requestRewriteMiddleware(logger));
      app.use(createAuthMiddleware({ securityFlags: {}, rbacLoader: null, logger }));

      app.post('/data/admin/wallet/adjust', (req, res) => {
        setAuditDiff({
          action: 'adjust_wallet_balance',
          targetId: String(req.body.userId),
          before: { walletBalance: 100 },
          after: { walletBalance: 250, password: 'should_redact' },
        });
        res.json({ ok: true });
      });
      app.get('/data/admin/users', (_req, res) => res.json({ users: [] }));
      app.post('/data/admin/login', (_req, res) => res.json({ ok: true }));

      await requestApp(app, 'POST', '/data/admin/wallet/adjust', {
        headers: { Authorization: `Bearer ${adminTok}` },
        body: { userId: 'USR-42', amount: 150 },
      });
      await requestApp(app, 'GET', '/data/admin/users', { headers: { Authorization: `Bearer ${adminTok}` } });
      await requestApp(app, 'POST', '/data/admin/login', { body: { email: 'admin@example.com' } });

      await logger.flush();

      const walletText = fs.readFileSync(path.join(tmpDir, 'wallet', `wallet-${d}.log`), 'utf8');
      assert.match(walletText, /\[WALLET\] DEBIT userId=USR-42 amount=₹120\.50 before=₹500\.00 after=₹379\.50 reason="Booking wallet hold" ref=BK-42/);

      const paymentText = fs.readFileSync(path.join(tmpDir, 'payment', `payment-${d}.log`), 'utf8');
      assert.match(paymentText, /Callback checksum missing or invalid \(tampered\)/);

      const intText = fs.readFileSync(path.join(tmpDir, 'integrations', `integrations-${d}.log`), 'utf8');
      assert.match(intText, /\[sendSms\] SMS_API_KEY is not configured/);
      assert.match(intText, /\[Maps\] Geocode failed http=403/);

      const auditText = fs.readFileSync(path.join(tmpDir, 'audit', `audit-${d}.log`), 'utf8');
      assert.match(auditText, /\[AUDIT\] actor=local-ADM-7 role=SUPER_ADMIN action="adjust_wallet_balance" target=USR-42 status=200/);
      assert.match(auditText, /before=\{"walletBalance":100\}/);
      assert.ok(!auditText.includes('should_redact'));
      assert.ok(!auditText.includes('/data/admin/users'));
      assert.ok(!auditText.includes('/data/admin/login'));
    } finally {
      if (prevJwt === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevJwt;
      if (prevSafe === undefined) delete process.env.SAFE_TEST_MODE;
      else process.env.SAFE_TEST_MODE = prevSafe;
      if (prevSmsKey === undefined) delete process.env.SMS_API_KEY;
      else process.env.SMS_API_KEY = prevSmsKey;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
