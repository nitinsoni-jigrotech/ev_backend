import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import { getSecurityFlags, isOwnershipChecksEnabled } from '../src/common/config/index.js';
import { setDbPool } from '../src/common/db/index.js';
import { clearSessionCache, createAuthMiddleware } from '../src/common/middleware/authMiddleware.js';
import { createEvRouter } from '../src/ev-app/routes/ev.routes.js';
import { createPayuRouter } from '../src/payments/routes/payments.routes.js';
import { EvBookingChargingService } from '../src/ev-app/charging/EvBookingChargingService.js';
import { EvConsumerService } from '../src/ev-app/consumer/EvConsumerService.js';
import { EvWalletService } from '../src/ev-app/wallet/EvWalletService.js';
import { InvoiceService } from '../src/payments/invoices/InvoiceService.js';
import { PaymentGatewayRegistry, PayUProvider } from '../src/payments/gateways/paymentGateways.js';
import { PayUFinanceService } from '../src/payments/services/PayUFinanceService.js';
import { LegacyEvAuthService } from '../src/auth/services/LegacyEvAuthService.js';
import { invokeExpressApp } from './helpers/httpMock.js';

const SECURITY_ENV_KEYS = [
  'SECURITY_REQUIRE_AUTH_UPLOAD',
  'SECURITY_REQUIRE_AUTH_CRM',
  'SECURITY_REQUIRE_AUTH_INVOICES',
  'SECURITY_REQUIRE_AUTH_WALLET',
  'SECURITY_REQUIRE_AUTH_PAYMENT_GATEWAYS_ADMIN',
  'SECURITY_REQUIRE_AUTH_POLICY_WRITE',
  'SECURITY_REQUIRE_OWNERSHIP_CHECKS',
  'SECURITY_REQUIRE_BOOKING_OWNERSHIP',
  'SECURITY_HIDE_PAYU_SALT',
  'AUTH_DISABLE_LEGACY_BIOMETRIC_LOGIN',
  'PAYU_MERCHANT_KEY',
  'PAYU_MERCHANT_SALT',
  'PAYU_MODE',
];

function createDomainApp(envOverride = {}, extraState = {}) {
  const securityFlags = getSecurityFlags({ ...process.env, ...envOverride });
  const app = express();
  app.use(express.json());
  app.use(
    createAuthMiddleware({
      systemConfig: { util: { authProvider: { localByPass: false } } },
      rbacLoader: null,
      logger: { info: () => {}, warn: () => {}, error: () => {} },
      securityFlags,
    }),
  );

  // Stub upload, CRM, policy, invoice-admin endpoints behind auth middleware
  app.post('/upload', (_req, res) => res.json({ uploaded: true }));
  app.post('/data/crm/upload', (_req, res) => res.json({ crmUploaded: true }));
  app.get('/data/crm/leads', (_req, res) => res.json({ leads: [] }));
  app.get('/data/crm-requests', (_req, res) => res.json({ requests: [] }));
  app.get('/data/admin/bookings/:bookingId/invoice/download', (_req, res) => res.send('PDF_BYTES'));
  app.get('/data/ev/policy', (_req, res) => res.json({ terms: 'v1' }));
  app.put('/data/ev/policy', (_req, res) => res.json({ updated: true }));

  const models = extraState.models;
  const evBookingService = new EvBookingChargingService({ models, logger: console });
  const evConsumerService = new EvConsumerService({ models, logger: console, sendEmailCustomFn: async () => {} });
  const evWalletService = new EvWalletService({ models, logger: console, sendEmailCustomFn: async () => {} });
  const invoiceService = new InvoiceService({ models, logger: console });

  const registry = new PaymentGatewayRegistry();
  registry.register(
    new PayUProvider({
      models,
      logger: console,
      getPayUConfigFn: () => ({
        key: 'TEST_PAYU_KEY_DEV',
        salt: 'TEST_SECRET_SALT_VALUE',
        mode: 'test',
        baseUrl: 'https://test.payu.in/_payment',
        verifyUrl: 'https://test.payu.in/merchant/postservice?form=2',
        successUrl: 'http://localhost:8080/data/ev/payu/success',
        failureUrl: 'http://localhost:8080/data/ev/payu/failure',
      }),
    }),
  );
  const payuFinanceService = new PayUFinanceService({
    models,
    registry,
    logger: console,
    fetchFn: async () => ({ ok: true, json: async () => ({ status: 1, transaction_details: {} }) }),
  });

  app.use(
    createEvRouter({
      models,
      evStationService: {},
      evBookingService,
      evWalletService,
      evConsumerService,
      evNotificationService: {},
      invoiceService,
      cronJobsService: {},
    }),
  );
  app.use(createPayuRouter({ payuFinanceService, models }));

  app.use((err, _req, res, _next) => {
    const code = err.statusCode || err.status || 500;
    res.status(code).json({ success: false, message: err.message, code: err.code || 'ERROR' });
  });

  return app;
}

describe('Phase 6 Group D: Deferred Security Hardening Flags (OFF vs ON)', () => {
  let booking;
  let vehicle;
  let ticket;
  let topUp;
  let invoice;
  let refund;
  let gatewayRow;
  let users;
  let models;

  beforeEach(() => {
    process.env.JWT_SECRET = 'sec_flags_test_00000000000000000';
    process.env.PAYU_MODE = 'test';
    process.env.PAYU_MERCHANT_KEY = 'TEST_PAYU_KEY_DEV';
    process.env.PAYU_MERCHANT_SALT = 'TEST_SECRET_SALT_VALUE';
    for (const k of SECURITY_ENV_KEYS) {
      if (!k.startsWith('PAYU_')) delete process.env[k];
    }
    clearSessionCache();

    booking = {
      id: 'BK-OWN-1',
      userId: 'USER-A',
      stationId: 'ST-1',
      chargerId: 'CH-1',
      status: 'confirmed',
      paymentStatus: 'completed',
      amount: 100,
      amountReserved: 100,
      createdAt: new Date().toISOString(),
    };
    vehicle = { id: 'VEH-OWN-1', userId: 'USER-A', vehicleNumber: 'RJ14EV0001', status: 'Inactive' };
    ticket = { id: 'TKT-OWN-1', userId: 'USER-A', subject: 'Test', status: 'open', messages: [] };
    topUp = { id: 'TXN-OWN-1', userId: 'USER-A', amount: 250, status: 'processing' };
    invoice = {
      id: 'INV-OWN-1',
      invoiceNumber: 'INV-2026-0001',
      bookingId: 'BK-OWN-1',
      userId: 'USER-A',
      stationId: 'ST-1',
      totalAmount: 100,
      subtotal: 84.75,
      cgstAmount: 7.625,
      sgstAmount: 7.625,
      status: 'issued',
      items: [],
    };
    refund = { id: 'REF-OWN-1', bookingId: 'BK-OWN-1', userId: 'USER-A', amount: 50, status: 'processed' };
    gatewayRow = {
      id: 'payu',
      displayName: 'PayU',
      isEnabled: true,
      displayOrder: 1,
      mode: 'test',
      credentials: { key: 'TEST_PAYU_KEY_DEV', salt: 'TEST_SECRET_SALT_VALUE' },
      testCredentials: { key: 'TEST_PAYU_KEY_DEV', merchantSalt: 'TEST_SECRET_SALT_VALUE' },
    };

    users = {
      'USER-A': { id: 'USER-A', role: 'EV_USER', status: 'Active', walletBalance: 500, currentSessionId: 'sA', tenantId: 1, name: 'Alice', email: 'a@test.com', mobile: '9999999991', biometricEnabled: true },
      'USER-B': { id: 'USER-B', role: 'EV_USER', status: 'Active', walletBalance: 500, currentSessionId: 'sB', tenantId: 1, name: 'Bob', email: 'b@test.com', mobile: '9999999992' },
      'ADMIN-1': { id: 'ADMIN-1', role: 'SUPER_ADMIN', status: 'Active', walletBalance: 0, currentSessionId: 'sAdm', tenantId: 1, name: 'Admin', email: 'adm@test.com' },
      'CRM-1': { id: 'CRM-1', role: 'CRM', status: 'Active', walletBalance: 0, currentSessionId: 'sCrm', tenantId: 1, name: 'CRM' },
    };

    setDbPool({
      query: async (sql, params = []) => {
        if (sql.includes('FROM "Users"') && sql.includes('FOR UPDATE')) {
          const u = users[String(params[0])];
          return { rows: u ? [u] : [], rowCount: u ? 1 : 0 };
        }
        if (sql.includes('FROM "Users"')) {
          const u = users[String(params[0])];
          return { rows: u ? [u] : [], rowCount: u ? 1 : 0 };
        }
        if (sql.includes('UPDATE "Users"') && sql.includes('walletBalance')) {
          const u = users[String(params[1])];
          if (u) u.walletBalance = Number(params[0]);
          return { rows: u ? [u] : [], rowCount: u ? 1 : 0 };
        }
        if (sql.includes('FROM "Refunds"')) return { rows: [refund], rowCount: 1 };
        if (sql.includes('FROM "Invoices"')) return { rows: [invoice], rowCount: 1 };
        if (sql.includes('FROM "Bookings"')) return { rows: [booking], rowCount: 1 };
        if (sql.includes('FROM "Vehicles"')) return { rows: [vehicle], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      },
      connect: async () => ({
        query: async (sql, params = []) => {
          if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 };
          if (sql.includes('FROM "Users"') && sql.includes('FOR UPDATE')) {
            const u = users[String(params[0])];
            return { rows: u ? [u] : [], rowCount: u ? 1 : 0 };
          }
          if (sql.includes('UPDATE "Users"') && sql.includes('walletBalance')) {
            const u = users[String(params[1])];
            if (u) u.walletBalance = Number(params[0]);
            return { rows: u ? [u] : [], rowCount: u ? 1 : 0 };
          }
          return { rows: [], rowCount: 0 };
        },
        release: () => {},
      }),
    });

    models = {
      User: { findByPk: async (id) => users[String(id)] || null },
      Booking: { findByPk: async (id) => (id === booking.id ? booking : null) },
      Station: { findByPk: async () => ({ id: 'ST-1', name: 'Test Station' }) },
      Charger: { findByPk: async () => ({ id: 'CH-1', ocppId: 'CP1' }) },
      Vehicle: {
        findByPk: async (id) => (id === vehicle.id ? vehicle : null),
        findAll: async ({ where }) => (where?.userId === 'USER-A' ? [vehicle] : []),
        updateByPk: async (id, patch) => ({ ...vehicle, ...patch, id }),
        deleteAll: async () => 1,
      },
      SupportTicket: {
        findByPk: async (id) => (id === ticket.id ? ticket : null),
        updateByPk: async (id, patch) => ({ ...ticket, ...patch, id }),
      },
      WalletTopUp: {
        findByPk: async (id) => (id === topUp.id ? topUp : null),
        create: async (row) => row,
      },
      WalletTransaction: { create: async (row) => row },
      Invoice: {
        findAll: async ({ where }) => (where?.userId === 'USER-A' ? [invoice] : []),
        findOne: async () => invoice,
      },
      Refund: { findByPk: async (id) => (id === refund.id ? refund : null) },
      PaymentGatewayConfig: {
        findByPk: async (id) => (id === 'payu' ? gatewayRow : null),
        findAll: async () => [gatewayRow],
      },
    };
  });

  afterEach(() => {
    for (const k of SECURITY_ENV_KEYS) delete process.env[k];
  });

  const tok = (id, role, sid) => jwt.sign({ sub: id, id, role, sid, tenantId: 1 }, process.env.JWT_SECRET);

  it('toggles SECURITY_REQUIRE_AUTH_UPLOAD (including CRM upload independent of CRM flag)', async () => {
    const appOff = createDomainApp({ SECURITY_REQUIRE_AUTH_UPLOAD: 'false', SECURITY_REQUIRE_AUTH_CRM: 'false' }, { models });
    assert.equal((await invokeExpressApp(appOff, 'POST', '/upload')).status, 200);
    assert.equal((await invokeExpressApp(appOff, 'POST', '/data/crm/upload')).status, 200);

    const appOnOnlyUpload = createDomainApp({ SECURITY_REQUIRE_AUTH_UPLOAD: 'true', SECURITY_REQUIRE_AUTH_CRM: 'false' }, { models });
    assert.equal((await invokeExpressApp(appOnOnlyUpload, 'POST', '/upload')).status, 401);
    assert.equal((await invokeExpressApp(appOnOnlyUpload, 'POST', '/data/crm/upload')).status, 401);
    const authed = await invokeExpressApp(appOnOnlyUpload, 'POST', '/upload', { headers: { Authorization: `Bearer ${tok('ADMIN-1', 'SUPER_ADMIN', 'sAdm')}` } });
    assert.equal(authed.status, 200);
  });

  it('toggles SECURITY_REQUIRE_AUTH_CRM', async () => {
    const appOff = createDomainApp({ SECURITY_REQUIRE_AUTH_CRM: 'false' }, { models });
    assert.equal((await invokeExpressApp(appOff, 'GET', '/data/crm/leads')).status, 200);
    assert.equal((await invokeExpressApp(appOff, 'GET', '/data/crm-requests')).status, 200);

    const appOn = createDomainApp({ SECURITY_REQUIRE_AUTH_CRM: 'true' }, { models });
    assert.equal((await invokeExpressApp(appOn, 'GET', '/data/crm/leads')).status, 401);
    assert.equal((await invokeExpressApp(appOn, 'GET', '/data/crm-requests')).status, 401);
    const crmAuthed = await invokeExpressApp(appOn, 'GET', '/data/crm-requests', { headers: { Authorization: `Bearer ${tok('CRM-1', 'CRM', 'sCrm')}` } });
    assert.equal(crmAuthed.status, 200);
  });

  it('toggles SECURITY_REQUIRE_AUTH_INVOICES', async () => {
    const appOff = createDomainApp({ SECURITY_REQUIRE_AUTH_INVOICES: 'false' }, { models });
    assert.equal((await invokeExpressApp(appOff, 'GET', '/data/admin/bookings/BK-OWN-1/invoice/download')).status, 200);

    const appOn = createDomainApp({ SECURITY_REQUIRE_AUTH_INVOICES: 'true' }, { models });
    assert.equal((await invokeExpressApp(appOn, 'GET', '/data/admin/bookings/BK-OWN-1/invoice/download')).status, 401);
    assert.equal((await invokeExpressApp(appOn, 'GET', '/data/ev/invoices/user/USER-A')).status, 401);
    const invAuthed = await invokeExpressApp(appOn, 'GET', '/data/ev/invoices/user/USER-A', {
      headers: { Authorization: `Bearer ${tok('USER-A', 'EV_USER', 'sA')}` },
    });
    assert.equal(invAuthed.status, 200);
  });

  it('toggles SECURITY_REQUIRE_AUTH_WALLET (and blocks unauth hash oracle / userId spoof when true)', async () => {
    const appOff = createDomainApp({ SECURITY_REQUIRE_AUTH_WALLET: 'false' }, { models });
    const offHash = await invokeExpressApp(appOff, 'POST', '/data/ev/payu/sdk/hash', { body: { hashString: 'k|t|1|p|f|e||||||||||' } });
    assert.equal(offHash.status, 200);
    const offAdd = await invokeExpressApp(appOff, 'POST', '/data/ev/wallet/add', {
      headers: { Authorization: `Bearer ${tok('USER-B', 'EV_USER', 'sB')}` },
      body: { amount: 50, userId: 'USER-A' },
    });
    assert.equal(offAdd.status, 200);

    process.env.SECURITY_REQUIRE_AUTH_WALLET = 'true';
    const appOn = createDomainApp({ SECURITY_REQUIRE_AUTH_WALLET: 'true' }, { models });
    assert.equal((await invokeExpressApp(appOn, 'POST', '/data/ev/payu/sdk/hash', { body: { hashString: 'a|b' } })).status, 401);
    assert.equal((await invokeExpressApp(appOn, 'POST', '/data/ev/wallet/add', { body: { amount: 50, userId: 'USER-A' } })).status, 401);
    const spoofAdd = await invokeExpressApp(appOn, 'POST', '/data/ev/wallet/add', {
      headers: { Authorization: `Bearer ${tok('USER-B', 'EV_USER', 'sB')}` },
      body: { amount: 50, userId: 'USER-A' },
    });
    assert.equal(spoofAdd.status, 403);
    const ownAdd = await invokeExpressApp(appOn, 'POST', '/data/ev/wallet/add', {
      headers: { Authorization: `Bearer ${tok('USER-A', 'EV_USER', 'sA')}` },
      body: { amount: 50 },
    });
    assert.equal(ownAdd.status, 200);
  });

  it('toggles SECURITY_REQUIRE_AUTH_PAYMENT_GATEWAYS_ADMIN (public list remains open)', async () => {
    const appOff = createDomainApp({ SECURITY_REQUIRE_AUTH_PAYMENT_GATEWAYS_ADMIN: 'false' }, { models });
    assert.equal((await invokeExpressApp(appOff, 'GET', '/data/ev/admin/payment-gateways')).status, 200);

    const appOn = createDomainApp({ SECURITY_REQUIRE_AUTH_PAYMENT_GATEWAYS_ADMIN: 'true' }, { models });
    assert.equal((await invokeExpressApp(appOn, 'GET', '/data/ev/payment-gateways')).status, 200);
    assert.equal((await invokeExpressApp(appOn, 'GET', '/data/ev/admin/payment-gateways')).status, 401);
    assert.equal(
      (await invokeExpressApp(appOn, 'GET', '/data/ev/admin/payment-gateways', { headers: { Authorization: `Bearer ${tok('ADMIN-1', 'SUPER_ADMIN', 'sAdm')}` } })).status,
      200,
    );
  });

  it('toggles SECURITY_REQUIRE_AUTH_POLICY_WRITE while keeping GET /data/ev/policy public', async () => {
    const appOff = createDomainApp({ SECURITY_REQUIRE_AUTH_POLICY_WRITE: 'false' }, { models });
    assert.equal((await invokeExpressApp(appOff, 'GET', '/data/ev/policy')).status, 200);
    assert.equal((await invokeExpressApp(appOff, 'PUT', '/data/ev/policy', { body: { terms: 'v2' } })).status, 200);

    const appOn = createDomainApp({ SECURITY_REQUIRE_AUTH_POLICY_WRITE: 'true' }, { models });
    assert.equal((await invokeExpressApp(appOn, 'GET', '/data/ev/policy')).status, 200);
    assert.equal((await invokeExpressApp(appOn, 'PUT', '/data/ev/policy', { body: { terms: 'v2' } })).status, 401);
    assert.equal(
      (await invokeExpressApp(appOn, 'PUT', '/data/ev/policy', {
        headers: { Authorization: `Bearer ${tok('ADMIN-1', 'SUPER_ADMIN', 'sAdm')}` },
        body: { terms: 'v2' },
      })).status,
      200,
    );
  });

  it('toggles SECURITY_REQUIRE_OWNERSHIP_CHECKS across bookings, invoices, vehicles, tickets, and refunds', async () => {
    assert.equal(isOwnershipChecksEnabled({}), false);
    const app = createDomainApp({}, { models });
    const hBob = { Authorization: `Bearer ${tok('USER-B', 'EV_USER', 'sB')}` };
    const hAlice = { Authorization: `Bearer ${tok('USER-A', 'EV_USER', 'sA')}` };
    const hAdmin = { Authorization: `Bearer ${tok('ADMIN-1', 'SUPER_ADMIN', 'sAdm')}` };

    // OFF: legacy IDOR behavior allowed (returns 200)
    process.env.SECURITY_REQUIRE_OWNERSHIP_CHECKS = 'false';
    assert.equal((await invokeExpressApp(app, 'GET', '/data/ev/bookings/BK-OWN-1', { headers: hBob })).status, 200);
    assert.equal((await invokeExpressApp(app, 'GET', '/data/ev/bookings/BK-OWN-1/summary', { headers: hBob })).status, 200);
    assert.equal((await invokeExpressApp(app, 'GET', '/data/ev/bookings/BK-OWN-1/refund', { headers: hBob })).status, 200);
    assert.equal((await invokeExpressApp(app, 'GET', '/data/ev/vehicles/USER-A', { headers: hBob })).status, 200);
    assert.equal((await invokeExpressApp(app, 'PUT', '/data/ev/vehicles/VEH-OWN-1/active', { headers: hBob })).status, 200);
    assert.equal((await invokeExpressApp(app, 'GET', '/data/ev/invoices/user/USER-A', { headers: hBob })).status, 200);
    assert.equal((await invokeExpressApp(app, 'GET', '/data/ev/support/item/TKT-OWN-1', { headers: hBob })).status, 200);

    // ON: cross-user blocked 403, owner + admin allowed 200
    process.env.SECURITY_REQUIRE_OWNERSHIP_CHECKS = 'true';
    assert.equal(isOwnershipChecksEnabled(), true);
    assert.equal((await invokeExpressApp(app, 'GET', '/data/ev/bookings/BK-OWN-1', { headers: hBob })).status, 403);
    assert.equal((await invokeExpressApp(app, 'GET', '/data/ev/bookings/BK-OWN-1/summary', { headers: hBob })).status, 403);
    assert.equal((await invokeExpressApp(app, 'GET', '/data/ev/bookings/BK-OWN-1/refund', { headers: hBob })).status, 403);
    assert.equal((await invokeExpressApp(app, 'GET', '/data/ev/sessions/BK-OWN-1/completed-summary', { headers: hBob })).status, 403);
    assert.equal((await invokeExpressApp(app, 'GET', '/data/ev/vehicles/USER-A', { headers: hBob })).status, 403);
    assert.equal((await invokeExpressApp(app, 'PUT', '/data/ev/vehicles/VEH-OWN-1/active', { headers: hBob })).status, 403);
    assert.equal((await invokeExpressApp(app, 'DELETE', '/data/ev/vehicles/VEH-OWN-1', { headers: hBob })).status, 403);
    assert.equal((await invokeExpressApp(app, 'GET', '/data/ev/invoices/user/USER-A', { headers: hBob })).status, 403);
    assert.equal((await invokeExpressApp(app, 'GET', '/data/ev/support/item/TKT-OWN-1', { headers: hBob })).status, 403);
    assert.equal((await invokeExpressApp(app, 'GET', '/data/ev/refunds/item/REF-OWN-1', { headers: hBob })).status, 403);
    assert.equal((await invokeExpressApp(app, 'GET', '/data/ev/payu/verify/TXN-OWN-1', { headers: hBob })).status, 403);

    // Owner and SuperAdmin succeed
    assert.equal((await invokeExpressApp(app, 'GET', '/data/ev/bookings/BK-OWN-1', { headers: hAlice })).status, 200);
    assert.equal((await invokeExpressApp(app, 'GET', '/data/ev/vehicles/USER-A', { headers: hAlice })).status, 200);
    assert.equal((await invokeExpressApp(app, 'GET', '/data/ev/bookings/BK-OWN-1', { headers: hAdmin })).status, 200);
    assert.equal((await invokeExpressApp(app, 'GET', '/data/ev/invoices/user/USER-A', { headers: hAdmin })).status, 200);
  });

  it('toggles SECURITY_HIDE_PAYU_SALT across unified payment initiate and admin gateways list', async () => {
    const app = createDomainApp({}, { models });
    const hAlice = { Authorization: `Bearer ${tok('USER-A', 'EV_USER', 'sA')}` };
    const hAdmin = { Authorization: `Bearer ${tok('ADMIN-1', 'SUPER_ADMIN', 'sAdm')}` };

    process.env.SECURITY_HIDE_PAYU_SALT = 'false';
    const initOff = await invokeExpressApp(app, 'POST', '/data/ev/payment/initiate', {
      headers: hAlice,
      body: { amount: 100, gateway: 'payu' },
    });
    assert.equal(initOff.status, 200);
    assert.equal(initOff.json.sdkData.merchantSalt, 'TEST_SECRET_SALT_VALUE');
    const admOff = await invokeExpressApp(app, 'GET', '/data/ev/admin/payment-gateways', { headers: hAdmin });
    assert.equal(admOff.json[0].credentials.salt, 'TEST_SECRET_SALT_VALUE');

    process.env.SECURITY_HIDE_PAYU_SALT = 'true';
    const initOn = await invokeExpressApp(app, 'POST', '/data/ev/payment/initiate', {
      headers: hAlice,
      body: { amount: 100, gateway: 'payu' },
    });
    assert.equal(initOn.status, 200);
    assert.equal('merchantSalt' in initOn.json.sdkData, false);
    const admOn = await invokeExpressApp(app, 'GET', '/data/ev/admin/payment-gateways', { headers: hAdmin });
    assert.equal(admOn.json[0].credentials.salt, '***');
    assert.equal(admOn.json[0].testCredentials.merchantSalt, '***');
  });

  it('toggles AUTH_DISABLE_LEGACY_BIOMETRIC_LOGIN', async () => {
    const svc = new LegacyEvAuthService({
      logger: console,
      otpService: {},
    });

    process.env.AUTH_DISABLE_LEGACY_BIOMETRIC_LOGIN = 'false';
    const ok = await svc.biometricLogin({ userId: 'USER-A' }, {});
    assert.ok(ok.token);

    process.env.AUTH_DISABLE_LEGACY_BIOMETRIC_LOGIN = 'true';
    await assert.rejects(() => svc.biometricLogin({ userId: 'USER-A' }, {}), {
      statusCode: 403,
      code: 'LEGACY_BIOMETRIC_DISABLED',
    });
  });
});
