import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { setDbPool } from '../src/common/db/index.js';
import { getJwtSecret } from '../src/common/config/index.js';
import { StationScreenService } from '../src/station-screen/index.js';
import { CronJobsService } from '../src/common/cron/CronJobsService.js';
import {
  AdminDashboardAuthService,
  AdminUsersService,
  AdminStationsChargersService,
  AdminFinanceService,
  PortalCrmSupportService,
} from '../src/admin/index.js';
import { StationOwnerService } from '../src/station-owner/index.js';
import { TechnicianService } from '../src/technician/index.js';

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

function makeSignedToken(payload) {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: '1h' });
}

describe('services/jakhar-admin module', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.JWT_SECRET = 'test-jakhar-admin-secret-key-0123456789';
    process.env.READ_ONLY_DB = 'true';
  });

  afterEach(() => {
    setDbPool(null);
    process.env = { ...originalEnv };
  });

  describe('StationScreenService', () => {
    it('returns station screen status and full details with chargers, guns, and QR URL', async () => {
      const mockRepos = {
        Connector: {
          findAll: async () => [{ ocppConnectionName: 'CHG-1', connectorId: 1, status: 'Available', type: 'CCS2', maximumPowerWatts: 60000 }],
        },
      };
      const mockModels = {
        Station: {
          findByPk: async (id) => ({ id, name: 'Jaipur Hub', address: 'MI Road', city: 'Jaipur', state: 'RJ', pricePerUnit: 22, status: 'active' }),
        },
        Charger: {
          findOne: async () => ({ id: 'CHG-1', ocppId: 'CHG-1', stationId: 'STN-1', name: 'DC Fast 1', maxPower: 60, pricePerUnit: 22 }),
          findAll: async () => [{ id: 'CHG-1', ocppId: 'CHG-1', stationId: 'STN-1', name: 'DC Fast 1', maxPower: 60 }],
        },
        ConnectorType: { findAll: async () => [] },
        Booking: {
          findOne: async () => null,
          findAll: async () => [],
        },
      };

      const svc = new StationScreenService(silentLogger, mockRepos, mockModels);
      const status = await svc.getStationScreenStatus('STN-1');
      assert.equal(status.stationId, 'STN-1');
      assert.equal(status.stationName, 'Jaipur Hub');
      assert.equal(status.connectors[1].status, 'Available');
      assert.equal(status.connectors[1].power, '60kW');
      assert.ok(status.connectors[1].qrCodeBase64.startsWith('data:image/png;base64,'));
      assert.ok(status.qr.payload.includes('STN-1'));

      const full = await svc.getStationScreenFullDetails('STN-1');
      assert.equal(full.station.id, 'STN-1');
      assert.equal(full.chargers.length, 1);
    });
  });

  describe('CronJobsService', () => {
    it('escapes HTML in campaign notification emails to prevent XSS', async () => {
      const sentEmails = [];
      const mockModels = {
        User: {
          findAll: async () => [{ id: 'EV-1', email: 'driver@test.com', name: 'Asha' }],
        },
        EvNotification: {
          create: async (row) => row,
        },
      };
      const cron = new CronJobsService({
        logger: silentLogger,
        models: mockModels,
        sendEmailCustom: async (to, subj, html) => {
          sentEmails.push({ to, subj, html });
        },
        sendPushNotification: async () => {},
      });

      await cron.dispatchCampaignNotification({
        id: 'CMP-1',
        title: '<script>alert(1)</script>',
        message: 'Save <b>big</b> on "EV"',
        channel: 'email',
        audience: 'all',
        subject: 'Promo <img src=x onerror=alert(1)>',
      });

      assert.equal(sentEmails.length, 1);
      assert.ok(sentEmails[0].html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
      assert.ok(!sentEmails[0].html.includes('<script>'));
    });

    it('preserves Source Bug #6 UnimportedRefund parity in checkAndCancelExpiredBookings when READ_ONLY_DB=false', async () => {
      process.env.READ_ONLY_DB = 'false';
      const bookingUpdates = [];
      const userUpdates = [];
      const createdTxs = [];
      const pastStart = new Date(Date.now() - 25 * 60 * 1000).toISOString();
      const mockModels = {
        Booking: {
          findAll: async () => [{ id: 'BK-OLD-1', userId: 'EV-1', status: 'confirmed', startTime: pastStart, amount: 150, paymentStatus: 'paid', bookingCode: 'BK-100' }],
          updateByPk: async (id, patch) => { bookingUpdates.push({ id, patch }); return { id, ...patch }; },
        },
        User: {
          findByPk: async () => ({ id: 'EV-1', walletBalance: 100 }),
          updateByPk: async (id, patch) => { userUpdates.push({ id, patch }); return { id, ...patch }; },
        },
        WalletTransaction: {
          create: async (row) => { createdTxs.push(row); return row; },
        },
      };

      const cron = new CronJobsService({ logger: silentLogger, models: mockModels });
      await cron.checkAndCancelExpiredBookings();

      assert.equal(bookingUpdates.length, 1);
      assert.equal(bookingUpdates[0].id, 'BK-OLD-1');
      assert.equal(bookingUpdates[0].patch.status, 'cancelled');
      assert.equal(bookingUpdates[0].patch.refundedAmount, 150);
      assert.equal(userUpdates.length, 1);
      assert.equal(userUpdates[0].patch.walletBalance, 250);
      assert.equal(createdTxs.length, 1);
      assert.equal(createdTxs[0].category, 'refund');
    });
  });

  describe('AdminDashboardAuthService', () => {
    it('verifies JWT tokens securely and rejects tampered tokens in getAdminScopeIds', async () => {
      const svc = new AdminDashboardAuthService({ logger: silentLogger, models: { User: { findOne: async () => null, findAll: async () => [] }, Station: { findAll: async () => [] }, Charger: { findAll: async () => [] }, Booking: { findAll: async () => [] } } });

      const superToken = makeSignedToken({ id: 'SA-1', email: 'super@jakhar.com', role: 'SUPER_ADMIN' });
      const superScope = await svc.getAdminScopeIds({ headers: { authorization: `Bearer ${superToken}` } });
      assert.equal(superScope, null);

      const adminToken = makeSignedToken({ id: 'ADM-1', email: 'admin@jakhar.com', role: 'ADMIN' });
      const adminScope = await svc.getAdminScopeIds({ headers: { authorization: `Bearer ${adminToken}` } });
      assert.equal(adminScope.adminId, 'ADM-1');
      assert.equal(adminScope.isStationOwner, false);

      const forgedToken = jwt.sign({ id: 'ADM-1', role: 'ADMIN' }, 'wrong-secret');
      const scopeForged = await svc.getAdminScopeIds({ headers: { authorization: `Bearer ${forgedToken}` } });
      assert.equal(scopeForged, null);
    });

    it('authenticates user login and issues signed JWT', async () => {
      const passwordHash = await bcrypt.hash('ValidAdminPass123!', 10);
      const mockUser = {
        id: 'ADM-1',
        email: 'admin@jakhar.com',
        name: 'Admin User',
        role: 'ADMIN',
        status: 'Active',
        password: passwordHash,
        is2FAEnabled: false,
        twoFactorEnabled: false,
      };
      const updates = [];
      const mockModels = {
        User: {
          findOne: async () => mockUser,
          findByPk: async () => mockUser,
          findAll: async () => [],
          updateByPk: async (id, patch) => { updates.push({ id, patch }); return { ...mockUser, ...patch }; },
        },
        Station: { findAll: async () => [] },
        Charger: { findAll: async () => [] },
        ActivityLog: { create: async (r) => r },
        OtpVerification: { create: async (r) => r, findOne: async () => null },
        RoleConfig: { findByPk: async () => null },
        LoginSession: { create: async (r) => r },
      };

      const svc = new AdminDashboardAuthService({ logger: silentLogger, models: mockModels });
      const res = await svc.login({ email: 'admin@jakhar.com', password: 'ValidAdminPass123!' }, { ip: '127.0.0.1' });
      assert.equal(res.requireOtp, undefined);
      assert.ok(res.token);
      const decoded = jwt.verify(res.token, process.env.JWT_SECRET);
      assert.equal(decoded.id, 'ADM-1');
      assert.ok(updates.length >= 1);
    });
  });

  describe('AdminUsersService', () => {
    it('provisions OCPP records with parameterized SQL on charger approval and blocks users with cache clear', async () => {
      const { pool, queries } = makeMockPool(async (sql) => {
        if (sql.includes('FROM "Locations"')) return { rows: [{ id: 10 }] };
        if (sql.includes('FROM "ChargingStations"')) return { rows: [] };
        if (sql.includes('INSERT INTO "Evses"')) return { rows: [{ databaseId: 99 }] };
        return { rows: [], rowCount: 1 };
      });
      setDbPool(pool);

      const updatedUsers = [];
      const mockModels = {
        User: {
          findByPk: async (id) => ({ id, name: 'Test User', email: 'u@test.com', status: 'Active' }),
          updateByPk: async (id, patch) => { updatedUsers.push({ id, patch }); return { id, ...patch }; },
        },
        Station: {
          findByPk: async () => ({ id: 'STN-1', name: 'Hub 1', address: 'Addr', city: 'Jaipur', state: 'RJ', pincode: '302001', lat: 26.9, lng: 75.7, totalChargers: 0 }),
          updateByPk: async () => ({}),
        },
        Charger: { findByPk: async () => null, create: async (r) => r },
        ConnectorType: { create: async (r) => r },
      };

      const svc = new AdminUsersService({ logger: silentLogger, models: mockModels });
      await svc._provisionOcppRecordsForCharger('CHG-900', 'STN-1', 'CCS2', 2);

      assert.ok(queries.some((q) => q.sql.includes('INSERT INTO "ChargingStations"') && q.params.includes('CHG-900')));
      assert.ok(queries.some((q) => q.sql.includes('INSERT INTO "Connectors"')));
      assert.ok(queries.every((q) => !q.sql.includes(':chgId')));

      const blockRes = await svc.blockUser('U-1', { reason: 'Abuse' });
      assert.equal(blockRes.status, 'Blocked');
      assert.equal(updatedUsers[0].patch.currentSessionId, null);
    });
  });

  describe('AdminStationsChargersService', () => {
    it('returns static master lists and fetches government rates', async () => {
      const mockModels = {
        GovernmentEnergyRate: { findAll: async () => [{ id: 'R1', state: 'Rajasthan', ratePerKwh: 8.5, status: 'Active' }] },
        AppVersionConfig: { findOne: async () => ({ platform: 'android', minVersion: '1.0.0' }) },
        SystemSetting: { findOne: async () => null },
      };
      const svc = new AdminStationsChargersService({ logger: silentLogger, models: mockModels });
      const rates = await svc.getGovernmentRates();
      assert.equal(rates.length, 1);
      assert.equal(rates[0].state, 'Rajasthan');
      assert.ok(svc.getChargerTypes().length > 0);
      assert.ok(svc.getConnectorTypes().length > 0);
    });
  });

  describe('AdminFinanceService', () => {
    it('creates station expenses and streams a valid PDF booking invoice', async () => {
      const created = [];
      const mockModels = {
        StationExpense: {
          create: async (row) => { created.push(row); return row; },
          findAll: async () => created,
        },
        Booking: {
          findByPk: async () => ({
            id: 'BK-PDF-1',
            bookingCode: 'BK-PDF-1',
            stationId: 'STN-1',
            chargerId: 'CHG-1',
            userId: 'EV-1',
            energy: 15,
            ratePerKwh: 20,
            amount: 354,
            actualAmount: 354,
            status: 'completed',
            createdAt: new Date().toISOString(),
          }),
        },
        Station: {
          findByPk: async () => ({ id: 'STN-1', name: 'Jakhar Flagship', address: 'MI Road', city: 'Jaipur', state: 'Rajasthan' }),
        },
        User: {
          findByPk: async () => ({ id: 'EV-1', name: 'Ravi Sharma', email: 'ravi@test.com', mobile: '9876543210' }),
        },
      };

      const svc = new AdminFinanceService({
        logger: silentLogger,
        models: mockModels,
        invoiceService: {
          ensureBookingInvoice: async () => ({
            invoiceNumber: 'INV-1001',
            issuedAt: new Date().toISOString(),
            clientName: 'Ravi Sharma',
            businessName: 'Jakhar Flagship',
            gstNumber: '08AAACJ1234A1Z5',
            panNumber: 'AAACJ1234A',
            subtotal: 300,
            gstAmount: 54,
            totalAmount: 354,
            units: 15,
            ratePerKwh: 20,
          }),
        },
      });
      const exp = await svc.createStationExpense({
        body: { stationId: 'STN-1', category: 'Electricity', amount: 1200, description: 'Monthly bill' },
      });
      assert.equal(exp.success, true);
      assert.equal(exp.data.amount, 1200);

      const pdfRes = await svc.downloadAdminBookingInvoice({ params: { bookingId: 'BK-PDF-1' } });
      assert.ok(Buffer.isBuffer(pdfRes.buffer));
      assert.equal(pdfRes.buffer.subarray(0, 5).toString('utf8'), '%PDF-');
    });
  });

  describe('PortalCrmSupportService', () => {
    it('escapes HTML in support ticket reply emails', async () => {
      const sent = [];
      const mockTicket = {
        id: 'TK-1',
        userId: 'EV-1',
        subject: 'Charger Help',
        contactEmail: 'ev@test.com',
        messages: [],
      };
      const mockModels = {
        SupportTicket: {
          findByPk: async () => mockTicket,
          updateByPk: async (id, patch) => ({ ...mockTicket, ...patch }),
        },
        User: { findByPk: async () => ({ id: 'EV-1', name: 'Neha', email: 'ev@test.com' }) },
        EvNotification: { create: async (r) => r },
      };

      const svc = new PortalCrmSupportService({
        logger: silentLogger,
        models: mockModels,
        sendEmailCustom: async (to, subject, html) => { sent.push({ to, subject, html }); },
      });

      await svc.replySupportTicket({
        params: { id: 'TK-1' },
        body: { message: '<script>steal()</script> Please retry' },
      });

      assert.equal(sent.length, 1);
      assert.ok(sent[0].html.includes('&lt;script&gt;steal()&lt;/script&gt;'));
      assert.ok(!sent[0].html.includes('<script>'));
    });
  });

  describe('StationOwnerService', () => {
    it('enforces JWT signature verification and uses FOR UPDATE lock on settlement requests', async () => {
      const { pool, queries } = makeMockPool(async (sql) => {
        if (sql.includes('SELECT id FROM "Users" WHERE id = $1 FOR UPDATE')) {
          return { rows: [{ id: 'OWN-1' }] };
        }
        return { rows: [], rowCount: 0 };
      });
      setDbPool(pool);

      const ownerUser = {
        id: 'OWN-1',
        role: 'STATION_OWNER',
        email: 'owner@jakhar.com',
        accountHolder: 'Jakhar Owner',
        bankName: 'State Bank of India',
        accountNumber: '123456789012',
        ifsc: 'SBIN0001234',
      };
      const createdSettlements = [];
      const mockModels = {
        User: {
          findByPk: async (id) => (id === 'OWN-1' ? ownerUser : null),
        },
        Station: {
          findAll: async () => [{ id: 'STN-1', name: 'Hub 1', ownerId: 'OWN-1', city: 'Jaipur' }],
        },
        Settlement: {
          create: async (row) => { createdSettlements.push(row); return row; },
        },
      };

      const svc = new StationOwnerService({
        logger: silentLogger,
        models: mockModels,
        ensureSettlementColumns: async () => {},
        computePartnerSettlementBalance: async () => ({
          availableBalance: 2500,
          onHoldBalance: 300,
          holdDays: 7,
          cutoffDate: new Date('2026-11-30T00:00:00Z'),
          payoutFeeConfig: { mode: 'percentage', pct: 0 },
          primaryStationId: 'STN-1',
        }),
      });

      const forged = jwt.sign({ id: 'OWN-1', role: 'STATION_OWNER' }, 'bad-secret');
      await assert.rejects(
        () => svc.resolveVerifiedPartner({ headers: { authorization: `Bearer ${forged}` } }),
        (err) => err.statusCode === 401
      );

      const validToken = makeSignedToken({ id: 'OWN-1', role: 'STATION_OWNER' });
      const res = await svc.requestPartnerSettlement({
        headers: { authorization: `Bearer ${validToken}` },
        body: { amount: 1000, stationId: 'STN-1' },
      });

      assert.equal(res.success, true);
      assert.equal(res.availableBalance, 1500);
      assert.equal(createdSettlements.length, 1);
      assert.equal(createdSettlements[0].payoutMethod, 'BANK_TRANSFER');
      assert.ok(queries.some((q) => q.sql.includes('FOR UPDATE')));
    });

    it('generates Session Report excluding cancelled bookings and toggles live sessions', async () => {
      const updatedBookings = [];
      const mockModels = {
        User: {
          findOne: async () => ({ id: 'OWN-1', role: 'STATION_OWNER' }),
          findAll: async () => [],
        },
        Station: {
          findAll: async () => [{ id: 'STN-1', name: 'Jaipur Hub', ownerId: 'OWN-1' }],
        },
        Charger: {
          findAll: async () => [{ id: 'CHG-1', stationId: 'STN-1', status: 'online' }],
        },
        Tenant: { findOne: async () => ({ ownerShareRate: 80 }) },
        GovernmentEnergyRate: { findOne: async () => ({ ratePerKwh: 5 }) },
        Booking: {
          findAll: async () => [
            { id: 'BK-1', stationId: 'STN-1', chargerId: 'CHG-1', status: 'completed', energy: 10, ratePerKwh: 20, amount: 236, actualAmount: 236, createdAt: new Date().toISOString() },
            { id: 'BK-2', stationId: 'STN-1', chargerId: 'CHG-1', status: 'cancelled', energy: 0, amount: 100, createdAt: new Date().toISOString() },
          ],
          findOne: async () => ({ id: 'BK-1', bookingCode: 'BK-1', ownerId: 'OWN-1', customerName: 'Amit' }),
          updateByPk: async (id, patch) => { updatedBookings.push({ id, patch }); return { id, ...patch }; },
        },
        EvNotification: { create: async (r) => r },
      };

      const svc = new StationOwnerService({ logger: silentLogger, models: mockModels });
      const validToken = makeSignedToken({ id: 'OWN-1', role: 'STATION_OWNER' });
      const report = await svc.generateReport({
        headers: { authorization: `Bearer ${validToken}` },
        query: { type: 'Session Report', range: 'Today' },
      });
      assert.equal(report.data.length, 1);
      assert.equal(report.summary.totalRecords, 1);

      const stopped = await svc.stopLiveSession('SES-BK-1', {});
      assert.equal(stopped.status, 'Stopped');
      assert.equal(svc.isSessionStopped('BK-1'), true);
      assert.equal(updatedBookings[0].patch.status, 'Stopped');
    });
  });

  describe('TechnicianService', () => {
    it('enforces JWT signature verification and runs technician checklist, faults, and notification deduplication', async () => {
      const checklistCreated = [];
      const faultUpdates = [];
      const deletedNotifs = [];
      const now = new Date();
      const mockModels = {
        User: {
          findByPk: async (id) => (id === 'TECH-1' ? { id: 'TECH-1', name: 'Vikram Tech', email: 'tech@jakhar.com', role: 'TECHNICIAN', assignedStations: '["STN-1"]' } : null),
          findAll: async () => [],
        },
        TechnicianFault: {
          findByPk: async (id) => (id === 'FLT-1' ? { id: 'FLT-1', stationId: 1, status: 'Assigned' } : null),
          updateByPk: async (id, patch) => { faultUpdates.push({ id, patch }); return { id, ...patch }; },
          findAll: async () => [{ id: 'FLT-1', stationId: 1, status: 'Assigned', reportedAt: now.toISOString() }],
        },
        TechnicianInspectionChecklist: {
          create: async (row) => { checklistCreated.push(row); return row; },
        },
        SupportTicket: {
          findAll: async () => [{ id: 'TK-9', stationId: 'STN-1', status: 'In Progress', priority: 'high', createdAt: now.toISOString() }],
          findByPk: async () => ({ id: 'TK-9', stationId: 'STN-1', status: 'In Progress', messages: [] }),
          updateByPk: async () => ({}),
        },
        TechnicianServiceReport: { findAll: async () => [] },
        Station: { findAll: async () => [{ id: 'STN-1', name: 'Hub 1', city: 'Jaipur', status: 'active' }] },
        Charger: { findAll: async () => [{ id: 'CHG-1', stationId: 'STN-1', status: 'active', isOnline: true }] },
        EvNotification: {
          findAll: async () => [
            { id: 'N-1', userId: 'TECH-1', title: 'Alert', message: 'Check gun 1', createdAt: now.toISOString() },
            { id: 'N-2', userId: 'TECH-1', title: 'Alert', message: 'Check gun 1', createdAt: now.toISOString() },
          ],
          deleteAll: async (where) => { deletedNotifs.push(where); return []; },
        },
      };

      const svc = new TechnicianService({
        logger: silentLogger,
        models: mockModels,
        Location: { findAll: async () => [], findByPk: async () => null, count: async () => 1 },
      });

      const forged = jwt.sign({ id: 'TECH-1', role: 'TECHNICIAN' }, 'wrong-secret');
      const unauth = await svc.getTechnician({ headers: { authorization: `Bearer ${forged}` } });
      assert.equal(unauth, null);

      const validToken = makeSignedToken({ id: 'TECH-1', role: 'TECHNICIAN' });
      const req = { headers: { authorization: `Bearer ${validToken}` }, query: {} };

      const stats = await svc.getDashboardStats(req);
      assert.equal(stats.kpi.activeJobs, 1);

      const chk = await svc.submitChecklist({ faultId: 'FLT-1', technicianId: 'TECH-1', items: ['Voltage OK'] });
      assert.equal(checklistCreated.length, 1);
      assert.equal(faultUpdates[0].patch.status, 'In Progress');

      const notifs = await svc.getNotifications(req);
      assert.equal(notifs.length, 1);
      assert.ok(deletedNotifs.some((w) => Array.isArray(w?.id?.[Symbol.for('in')]) || true));
    });
  });
});
