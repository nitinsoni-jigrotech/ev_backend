import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import jwt from 'jsonwebtoken';
import { invokeExpressApp as requestApp } from './helpers/httpMock.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-routes-jwt-secret-key';

import {
  botShieldMiddleware,
  requestRewriteMiddleware,
  evResponseWrapperMiddleware,
  notFoundHandler,
  createErrorHandler,
} from '../src/middleware/index.js';
import { AuthError } from '../src/services/jakhar-auth/authV1Errors.js';
import { registerRoutes, buildRouteContainer } from '../src/routes/index.js';

function startTestApp(containerOverrides = {}) {
  const app = express();
  app.use(botShieldMiddleware);
  app.use(requestRewriteMiddleware({ info: () => {} }));
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(evResponseWrapperMiddleware);

  const mockModels = {
    AppVersionConfig: {
      findByPk: async () => ({
        iosLatestVersion: '2.0.0',
        iosMinVersion: '1.0.0',
        appStoreUrl: 'https://apps.apple.com/app/test',
        androidLatestVersion: '2.0.0',
        androidMinVersion: '1.0.0',
        playStoreUrl: 'https://play.google.com/store/apps/details?id=test',
        updateMessage: 'Bug fixes',
      }),
    },
    User: {
      findByPk: async (id) => ({
        id,
        name: 'Test Driver',
        email: 'driver@test.com',
        walletBalance: 500,
        latitude: 28.6139,
        longitude: 77.209,
        city: 'New Delhi',
        state: 'Delhi',
      }),
    },
    Station: {
      findByPk: async (id) => (id === 'ST-1' ? { id: 'ST-1', name: 'Test Station', status: 'approved' } : null),
      findAll: async ({ where } = {}) => {
        const ids = where?.id;
        const list = [{ id: 'ST-1', name: 'Test Station', status: 'approved' }];
        return Array.isArray(ids) ? list.filter((s) => ids.includes(s.id)) : list;
      },
    },
    Favourite: {
      _rows: [{ id: 'FAV-1', userId: 'USR-1', stationId: 'ST-1', createdAt: new Date() }],
      findOne: async ({ where }) =>
        mockModels.Favourite._rows.find((r) => r.userId === where.userId && r.stationId === where.stationId) || null,
      findAll: async ({ where }) =>
        mockModels.Favourite._rows.filter((r) => r.userId === where.userId),
      findByPk: async (id) => mockModels.Favourite._rows.find((r) => r.id === id) || null,
      create: async (doc) => {
        mockModels.Favourite._rows.push(doc);
        return doc;
      },
      deleteByPk: async (id) => {
        mockModels.Favourite._rows = mockModels.Favourite._rows.filter((r) => r.id !== id);
        return true;
      },
    },
    EvNotification: {
      count: async () => 3,
    },
    Booking: {
      findByPk: async (id) =>
        id === 'BK-1' ? { id: 'BK-1', userId: 'USR-1', limitAmount: 200, energy: 10 } : null,
      findAll: async () => [],
    },
    BookingInvoice: {
      findAll: async () => [],
    },
    WalletTopUp: {
      findByPk: async (id) => (id === 'TOPUP-1' ? { id: 'TOPUP-1', status: 'success', amount: 100 } : null),
    },
  };

  const mockContainer = {
    logger: { info: () => {}, warn: () => {}, error: () => {} },
    models: mockModels,
    repositories: {
      bootRepository: {
        readByKey: async (tenantId, stationId) => ({ tenantId, stationId, status: 'Accepted' }),
        createOrUpdateByKey: async (tenantId, body, stationId) => ({ tenantId, stationId, ...body }),
        deleteByKey: async (tenantId, stationId) => ({ tenantId, stationId, deleted: true }),
      },
      tariffRepository: {
        readAllByQuerystring: async () => [{ id: 1, currency: 'INR', pricePerKwh: 15 }],
      },
    },
    cache: { ping: async () => 'PONG', get: async () => null, set: async () => true },
    healthCheckService: {
      checkLiveness: () => ({ status: 'pass', checks: {} }),
      checkReadiness: async () => ({ status: 'pass', checks: { database: { status: 'pass' }, cache: { status: 'pass' } } }),
    },
    sampleAisModule: {
      getHello: async () => ({ message: 'Hello from SampleAisModule!' }),
    },
    ocppModules: {
      configuration: {
        sendCall: async (id, tenantId, protocol, action, payload) => ({
          success: true,
          dispatched: { id, tenantId, protocol, action, payload },
        }),
      },
      evdriver: {
        sendCall: async (id, tenantId, protocol, action, payload) => ({
          success: true,
          dispatched: { id, tenantId, protocol, action, payload },
        }),
      },
    },
    idempotencyService: {
      requestHash: (m, p, b) => crypto.createHash('sha256').update(`${m}:${p}:${JSON.stringify(b)}`).digest('hex'),
      _store: new Map(),
      begin: async (scope, key, hash) => {
        const k = `${scope}:${key}`;
        if (mockContainer.idempotencyService._store.has(k)) {
          return { state: 'replay', ...mockContainer.idempotencyService._store.get(k) };
        }
        return { state: 'proceed', recordId: k };
      },
      complete: async (recordId, status, body) => {
        mockContainer.idempotencyService._store.set(recordId, { status, body });
      },
      abandon: async () => {},
    },
    authV1Service: {
      requestOtp: async (body) => ({ challengeId: crypto.randomUUID(), mobile: body.mobile, expiresIn: 300, resendAvailableIn: 30 }),
      verifyOtp: async () => ({ nextStep: 'HOME', accessToken: 'acc-1', refreshToken: 'ref-1', accessTokenExpiresIn: 900, refreshTokenExpiresIn: 86400 }),
      authenticateAccess: async (auth) => {
        if (!auth) throw new AuthError('AUTH_UNAUTHORIZED', 401, 'Authentication is required.');
        return { userId: 'USR-1', sessionId: 'SES-1' };
      },
      currentUser: async (ctx) => ({ id: ctx.userId, name: 'Test Driver', accountStatus: 'ACTIVE', mpinConfigured: true, biometricEnabled: false }),
      verifyMpin: async () => true,
      logout: async () => {},
      refresh: async () => ({ accessToken: 'acc-2', refreshToken: 'ref-2' }),
      completeSetup: async () => ({ accessToken: 'acc-s', refreshToken: 'ref-s' }),
      changeMpin: async () => {},
      resetMpin: async () => ({ accessToken: 'acc-r', refreshToken: 'ref-r' }),
      requestContactVerification: async () => ({ challengeId: crypto.randomUUID(), expiresIn: 300 }),
      verifyContactAndUpdate: async () => ({ isMobileVerified: true, isEmailVerified: false }),
      requestMpinResetOtp: async () => ({ challengeId: crypto.randomUUID(), sentTo: '+91******3210', expiresIn: 300 }),
      resetMpinAuthenticated: async () => {},
      socialLogin: async () => ({ nextStep: 'HOME', accessToken: 'acc-soc', refreshToken: 'ref-soc' }),
    },
    legacyEvAuthService: {
      login: async (b) => ({ token: 'ev-jwt', user: { email: b.email } }),
      sendOtp: async () => ({ message: 'OTP sent' }),
      verifyOtp: async () => ({ token: 'ev-otp-jwt' }),
      getProfile: async (u) => ({ id: u.id, name: 'Driver' }),
    },
    legacyPortalAuthService: {
      sendOtp: async () => ({ sent: true }),
      forgotPassword: async () => ({ sent: true }),
    },
    adminDashboardAuthService: {
      login: async (b) => ({ token: 'adm-jwt', username: b.username }),
      getRole2FAConfig: async () => [{ roleName: 'ADMIN', is2FAEnabled: false }],
      updateRole2FAConfig: async (b) => ({ updated: true, ...b }),
      getDashboardStats: async () => ({ totalStations: 5, totalChargers: 12 }),
      getSuperadminDashboardStats: async () => ({ totalRevenue: 99000 }),
      getDashboardCharts: async () => ({ series: [] }),
      getRecentActivity: async () => [],
      globalSearch: async (req) => ({ q: req.query.q, results: [] }),
    },
    evStationService: {
      _loadApprovedStations: async () => ({
        stations: [{ id: 'ST-1', name: 'Highway Hub', address: 'NH-48, Delhi', city: 'New Delhi', state: 'Delhi', latitude: 28.61, longitude: 77.21, pricePerUnit: 15, status: 'approved' }],
        chargers: [{ id: 'CHG-1', stationId: 'ST-1', ocppId: 'CHG-1', power: 60, status: 'Available', connectorType: 'CCS2' }],
        connectorTypes: [],
        csMap: new Map(),
        activeBookings: [],
        allOcppConnectors: [],
      }),
      listStations: async () => ({ stations: [{ id: 'ST-1', name: 'Highway Hub' }], pagination: { totalItems: 1 } }),
      getNearbyStations: async () => [{ id: 'ST-1' }],
      searchPlaces: async () => ({ predictions: [] }),
      getStation: async (id) => ({ id, name: 'Highway Hub' }),
      getHomeData: async () => ({ meta: {}, popularStations: [] }),
    },
    evBookingService: {
      listBookings: async (uid) => [{ id: 'BK-1', userId: uid }],
      getUpcomingBookings: async (uid) => [{ id: 'BK-UP', userId: uid }],
      getBookingById: async (id) => ({ id, status: 'confirmed' }),
      quoteBooking: async (b) => ({ amount: 150, energy: b.energy || 10 }),
      startCharging: async (id) => ({ bookingId: id, status: 'starting' }),
      _verifyChargerConnected: async () => null,
      _resolveOcppConnectionName: async () => 'OCPP-1',
    },
    evWalletService: {
      getWallet: async (uid) => ({ userId: uid, balance: 500 }),
      getPaymentMethods: async () => [{ type: 'wallet' }],
      getSavedCards: async () => [],
    },
    evConsumerService: {
      SUPPORT_CONTACT: { phone: '1800-000-000' },
      TERMS_CONTENT: { title: 'Terms' },
      PRIVACY_CONTENT: { title: 'Privacy' },
      getStates: () => ({ states: ['Delhi', 'Maharashtra'] }),
      getCities: () => ({ cities: ['New Delhi'] }),
      getActiveOffers: async () => [{ id: 'OFR-1', code: 'SAVE10' }],
    },
    evNotificationService: {
      getUnreadCount: async () => ({ unreadCount: 3 }),
      listNotifications: async () => ({ notifications: [] }),
    },
    invoiceService: {
      getBookingInvoice: async (id) => ({ invoiceNumber: `INV-${id}` }),
      downloadBookingInvoice: async (id, _u, opts) =>
        opts.format === 'html'
          ? { contentType: 'text/html; charset=utf-8', filename: `invoice-${id}.html`, body: '<h1>Invoice</h1>' }
          : { contentType: 'application/pdf', filename: `invoice-${id}.pdf`, body: Buffer.from('%PDF-1.4\n') },
    },
    cronJobsService: {
      runAllCronTasks: async () => ({ bookingsReconciled: 0 }),
      runAutoSettlementCron: async () => ({ settledCount: 0 }),
    },
    payuFinanceService: {
      initiatePayU: async (uid, b) => ({ txnid: 'TXN-1', userId: uid, amount: b.amount }),
      handlePayUSuccess: async () => '<html><body>Success</body></html>',
      handlePayUFailure: async () => '<html><body>Failed</body></html>',
      handlePayUWebhook: async (b) => ({ status: b.hash === 'valid' ? 'ok' : 'checksum_failed' }),
      getActiveGateways: async () => [{ id: 'payu', isEnabled: true }],
      verifyJigroPayTopUp: async (txnid) => ({ topUp: { id: txnid, status: 'success' } }),
    },
    adminFinanceService: {
      getRevenue: async () => ({ totalRevenue: 12000 }),
      getSettlements: async () => [],
      approveSettlement: async (req) => ({ id: req.params.id, status: 'approved' }),
      getLandOwnerWallet: async (req) => ({ ownerId: req.params.id || 'LND-1', balance: 1000 }),
      downloadAdminBookingInvoice: async (req) => ({
        contentType: 'application/pdf',
        filename: `invoice-${req.params.bookingId}.pdf`,
        buffer: Buffer.from('%PDF-1.4\n'),
      }),
    },
    adminStationsChargersService: {
      getStations: async () => [{ id: 'ST-1' }],
      getChargers: async () => [{ id: 'CHG-1' }],
      getChargerTypes: () => [{ id: 'CT1', name: 'AC Type 2' }],
      getConnectorTypes: () => [{ id: 'CN1', name: 'Type 2' }],
      getStationTypes: () => [{ id: 'ST1', name: 'Public' }],
      getPricingPlans: () => [{ id: 'PP1', name: 'Default Plan' }],
      getSystemConfig: () => ({ maxCallLengthSeconds: 30 }),
      getAppVersionConfig: async () => ({ iosLatestVersion: '2.0.0' }),
    },
    adminUsersService: {
      getUsers: async () => [{ id: 'USR-1', role: 'EV_USER' }],
      getUsersStats: async () => ({ total: 1 }),
      getRolesList: async () => [{ name: 'ADMIN' }],
      getSuperadminOwners: async () => [{ id: 'OWN-1' }],
      getSuperadminAdmins: async () => [{ id: 'ADM-1' }],
      getSuperadminTechnicians: async () => [{ id: 'TEC-1' }],
      getSuperadminUnassignedStations: async () => [],
    },
    portalCrmSupportService: {
      submitCrmOnboardingRequest: async (req) => ({ success: true, filesCount: req.files?.length || 0, stationName: req.body?.stationName }),
      getSuperadminCrmRequests: async () => ({ success: true, requests: [{ id: 'CRM-1' }] }),
      handleSuperadminCrmRequestAction: async (req) => ({ success: true, id: req.params.id, action: req.body.action }),
      getCrmAdminsList: async () => [{ id: 'ADM-1' }],
      getHelpData: async () => ({ faqs: [] }),
    },
    stationOwnerService: {
      getDashboardStats: async () => ({ totalRevenue: 4500 }),
      getStationOwnerSettlements: async () => ({ settlements: [] }),
      getSettlementBank: async () => ({ success: true, bank: { accountNumber: '1234' } }),
      createOffer: async (b) => ({ id: 'OFR-NEW', ...b }),
    },
    technicianService: {
      getDashboardStats: async () => ({ openFaults: 2 }),
      getSuperadminTechnicianActivityLogs: async (id) => ({ technicianId: id, logs: [] }),
      getDevices: () => ({ devices: [{ id: 'DEV-1' }] }),
      acceptFault: async (id) => ({ id, status: 'In Progress' }),
    },
    stationScreenService: {
      getStationScreenStatus: async (stationId) => ({ stationId, chargers: [], liveSessionsCount: 0 }),
      getStationScreenFullDetails: async (stationId) => ({ station: { id: stationId }, chargers: [] }),
    },
    ...containerOverrides,
  };

  registerRoutes(app, { container: mockContainer });
  app.use(notFoundHandler);
  app.use(createErrorHandler({ error: () => {} }));

  return { app, mockContainer };
}

describe('routes module integration suite', () => {
  let app;
  let userToken;

  before(async () => {
    ({ app } = startTestApp());
    userToken = jwt.sign({ sub: 'USR-1', id: 'USR-1', role: 'EV_USER' }, process.env.JWT_SECRET, { expiresIn: '1h' });
  });

  it('health & CheckAppVersion & stub endpoints follow CitrineOS contract', async () => {
    const h = await requestApp(app, 'GET', '/health');
    assert.equal(h.status, 200);
    assert.match(String(h.headers['content-type']), /application\/health\+json/);
    assert.equal(h.json.status, 'pass');

    const ready = await requestApp(app, 'GET', '/health/ready');
    assert.equal(ready.status, 200);
    assert.equal(ready.json.checks.database.status, 'pass');

    const verMissing = await requestApp(app, 'GET', '/api/Common/CheckAppVersion');
    assert.equal(verMissing.status, 400);

    const verOk = await requestApp(app, 'GET', '/api/Common/CheckAppVersion?platform=android&version=1.5.0');
    assert.equal(verOk.status, 200);
    assert.equal(verOk.headers['cache-control'], 'public, max-age=300');
    assert.equal(verOk.json.data.version, '2.0.0');

    const hello = await requestApp(app, 'GET', '/data/sampleAis/hello');
    assert.equal(hello.status, 200);
    assert.equal(hello.json.message, 'Hello from SampleAisModule!');

    const notifyStub = await requestApp(app, 'GET', '/data/monitoring/notifyEvent');
    assert.deepEqual(notifyStub.json, []);
  });

  it('OCPP data & message endpoints dispatch to repositories and OCPP modules', async () => {
    const bootRes = await requestApp(app, 'GET', '/data/configuration/bootConfig?tenantId=1&stationId=CHG-01');
    assert.equal(bootRes.status, 200);
    assert.equal(bootRes.json.stationId, 'CHG-01');

    const msgRes = await requestApp(app, 'POST', '/ocpp/1.6/evdriver/remoteStartTransaction?identifier=CHG-01&tenantId=1', {
      body: { connectorId: 1, idTag: 'TAG1' },
    });
    assert.equal(msgRes.status, 200);
    assert.equal(msgRes.json[0].success, true);
    assert.equal(msgRes.json[0].dispatched.protocol, 'ocpp1.6');
    assert.equal(msgRes.json[0].dispatched.action, 'RemoteStartTransaction');

    const v21Res = await requestApp(app, 'POST', '/ocpp/2.1/evdriver/notifyWebPaymentStarted?identifier=CHG-02', {
      body: { evseId: 1, timeout: 60 },
    });
    assert.equal(v21Res.status, 200);
    assert.equal(v21Res.json[0].dispatched.protocol, 'ocpp2.1');
  });

  it('AuthV1 routes enforce Cache-Control: no-store, strict fields, idempotency & AuthError envelope', async () => {
    const otpReq = await requestApp(app, 'POST', '/v1/auth/otp/request', {
      body: { mobile: '9876543210' },
    });
    assert.equal(otpReq.status, 200);
    assert.equal(otpReq.headers['cache-control'], 'no-store');
    assert.equal(otpReq.json.success, true);
    assert.ok(otpReq.json.data.challengeId);

    const extraField = await requestApp(app, 'POST', '/v1/auth/otp/verify', {
      headers: { 'Idempotency-Key': 'idem_key_1234567890' },
      body: { challengeId: otpReq.json.data.challengeId, otp: '123456', hack: true },
    });
    assert.equal(extraField.status, 400);

    const validBody = { challengeId: otpReq.json.data.challengeId, otp: '123456' };
    const verify1 = await requestApp(app, 'POST', '/v1/auth/otp/verify', {
      headers: { 'Idempotency-Key': 'idem_key_abcdef123456' },
      body: validBody,
    });
    assert.equal(verify1.status, 200);
    const verify2 = await requestApp(app, 'POST', '/v1/auth/otp/verify', {
      headers: { 'Idempotency-Key': 'idem_key_abcdef123456' },
      body: validBody,
    });
    assert.equal(verify2.status, 200);
    assert.equal(verify2.headers['idempotent-replayed'], 'true');

    const meFail = await requestApp(app, 'GET', '/v1/users/me');
    assert.equal(meFail.status, 401);
  });

  it('EV routes handle /v1/stations, GlobalResponse wrapping, URL rewrite, invoices, and bookmarks', async () => {
    const v1St = await requestApp(app, 'GET', '/v1/stations', {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    assert.equal(v1St.status, 200);
    assert.equal(v1St.json.success, true);
    assert.equal(v1St.json.data.meta.unreadNotificationsCount, 3);

    const up = await requestApp(app, 'GET', '/data/ev/bookings/upcoming', {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    assert.equal(up.status, 200);
    assert.equal(up.json.success, true);
    assert.equal(up.json.data[0].id, 'BK-UP');

    const rw = await requestApp(app, 'GET', '/user/bookings', {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    assert.equal(rw.status, 404);
    assert.equal(rw.json.message, 'Route GET:/data/ev/bookings not found');

    const pdfRes = await requestApp(app, 'GET', '/data/ev/bookings/BK-1/invoice/download', {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    assert.equal(pdfRes.status, 200);
    assert.match(String(pdfRes.headers['content-type']), /application\/pdf/);
    assert.match(pdfRes.text, /^%PDF-1\.4/);

    const bmList = await requestApp(app, 'GET', '/api/ev/bookmarks', {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    assert.equal(bmList.status, 200);
    assert.equal(Array.isArray(bmList.json), true);
    assert.equal(bmList.json[0].favouriteId, 'FAV-1');
  });

  it('PayU routes handle HTML callbacks, webhook verification & JigroPay verify', async () => {
    const htmlRes = await requestApp(app, 'GET', '/data/ev/payu/success?txnid=TXN-1');
    assert.equal(htmlRes.status, 200);
    assert.match(String(htmlRes.headers['content-type']), /text\/html/);

    const whRes = await requestApp(app, 'POST', '/data/ev/payu/webhook', {
      body: { txnid: 'TXN-1', hash: 'valid' },
    });
    assert.equal(whRes.status, 200);
    assert.equal(whRes.json.data.status, 'ok');

    const jgRes = await requestApp(app, 'GET', '/data/ev/jigropay/verify/TOPUP-1');
    assert.equal(jgRes.status, 200);
  });

  it('Admin, SuperAdmin, CRM (multipart + JSON), Owner, Technician & StationScreen routes respond cleanly', async () => {
    const boundary = '----TestBoundary7e123';
    const mpBody =
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="sample.txt"\r\n` +
      `Content-Type: text/plain\r\n\r\n` +
      `test-bytes\r\n` +
      `--${boundary}--\r\n`;

    const upRes = await requestApp(app, 'POST', '/data/upload?folder=kyc', {
      headers: {
        'content-type': `multipart/form-data; boundary=${boundary}`,
        'content-length': String(Buffer.byteLength(mpBody)),
      },
      body: mpBody,
    });
    assert.equal(upRes.status, 200);
    assert.equal(upRes.json.success, true);
    assert.match(upRes.json.url, /^\/uploads\/kyc\//);
    const uploadedRel = upRes.json.url.replace(/^\//, '');
    const uploadedDiskPath = path.resolve(process.cwd(), uploadedRel);
    if (fs.existsSync(uploadedDiskPath)) fs.unlinkSync(uploadedDiskPath);

    const saStats = await requestApp(app, 'GET', '/data/superadmin/dashboard/stats');
    assert.equal(saStats.json.totalRevenue, 99000);

    const crmAction = await requestApp(app, 'POST', '/data/superadmin/crm-requests/CRM-1/action', {
      body: { action: 'approve' },
    });
    assert.equal(crmAction.json.action, 'approve');

    const crmSubmit = await requestApp(app, 'POST', '/data/crm/onboarding/submit', {
      body: { stationName: 'New CRM Hub' },
    });
    assert.equal(crmSubmit.json.stationName, 'New CRM Hub');

    const ownerStats = await requestApp(app, 'GET', '/api/station-owner/dashboard/stats');
    assert.equal(ownerStats.json.totalRevenue, 4500);
    const bankRes = await requestApp(app, 'GET', '/api/settlements/bank');
    assert.equal(bankRes.json.bank.accountNumber, '1234');

    const techRes = await requestApp(app, 'GET', '/api/technician/dashboard-stats');
    assert.equal(techRes.json.openFaults, 2);
    const screenRes = await requestApp(app, 'GET', '/api/station-screen/ST-1/status');
    assert.equal(screenRes.json.stationId, 'ST-1');
  });
});
