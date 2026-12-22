import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultConfig } from '../src/common/config/defaultConfig.js';
import { OCPPVersion, OCPP_CallAction, RegistrationStatusEnum } from '../src/common/config/constants.js';
import { setDbPool } from '../src/common/db/index.js';
import { MemoryCache } from '../src/common/integrations/cache.js';
import { LocalStorage } from '../src/common/integrations/storage.js';
import { RepositoryStore } from '../src/common/models/index.js';
import {
  MessageRouterImpl,
  WebhookDispatcher,
  ConfigurationModule,
  EVDriverModule,
  CertificatesModule,
  MonitoringModule,
  ReportingModule,
  SmartChargingModule,
  TenantModule,
  SampleAisModule,
  TransactionsModule,
  CostCalculator,
  OcppCacheNamespace,
  verifyZeroDivergence,
  clearAllPredictiveAutoStopTimers,
} from '../src/ocpp/index.js';

const silentLogger = {
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  fatal: () => {},
  getSubLogger() {
    return this;
  },
};

function createTestInfrastructure(sqlInterceptor = null) {
  const queries = [];
  const mockPool = {
    query: async (sql, params = []) => {
      queries.push({ sql, params });
      if (sqlInterceptor) {
        const custom = await sqlInterceptor(sql, params, queries);
        if (custom !== undefined) return custom;
      }
      if (sql.includes('FROM "ChargingStations"') && sql.includes('"ocppConnectionName" = $1')) {
        return {
          rows: [
            {
              id: 77,
              ocppConnectionName: params[0],
              tenantId: params[1] || 1,
              isOnline: true,
              use16StatusNotification0: false,
            },
          ],
        };
      }
      if (sql.includes('FROM "ChargingStationSequences"')) {
        return { rows: [{ id: 9, value: 10 }] };
      }
      if (sql.includes('UPDATE "ChargingStationSequences"')) {
        return { rows: [{ id: 9, value: 11 }] };
      }
      if (sql.includes('FROM "Boots"')) {
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO "Boots"') || sql.includes('UPDATE "Boots"')) {
        return {
          rows: [
            {
              id: params[0] || 'CP001',
              tenantId: 1,
              status: RegistrationStatusEnum.Accepted,
              heartbeatInterval: 60,
            },
          ],
        };
      }
      if (sql.includes('FROM "Evses"')) {
        return { rows: [{ id: 101, evseTypeId: 1, stationId: 77, tenantId: 1 }] };
      }
      if (sql.includes('FROM "Connectors"')) {
        return { rows: [{ id: 201, connectorId: 1, evseId: 101, status: 'Available', tenantId: 1 }] };
      }
      return { rows: [] };
    },
    connect: async () => ({
      query: async (sql, params = []) => mockPool.query(sql, params),
      release: () => {},
    }),
  };
  setDbPool(mockPool);

  const sentCalls = [];
  const sentResponses = [];
  const handler = {
    init: async () => {},
    subscribe: async () => true,
    unsubscribe: async () => true,
    handle: () => {},
    shutdown: async () => {},
    get module() {
      return null;
    },
    set module(_) {},
  };
  const sender = {
    send: async (msg) => {
      sentCalls.push(msg);
      return { success: true };
    },
    sendRequest: async (msg) => {
      sentCalls.push(msg);
      return { success: true };
    },
    sendResponse: async (msg, payload) => {
      sentResponses.push({ msg, payload });
      return { success: true };
    },
    shutdown: async () => {},
  };

  return { queries, sentCalls, sentResponses, handler, sender };
}

describe('services/core-ocpp module', () => {
  const caches = [];
  const cleanups = [];

  afterEach(async () => {
    clearAllPredictiveAutoStopTimers();
    for (const c of caches.splice(0)) {
      c._timeouts?.forEach?.((t) => clearTimeout(t));
      c._timeouts?.clear?.();
    }
    for (const fn of cleanups.splice(0)) {
      await fn();
    }
  });

  it('MessageRouterImpl + WebhookDispatcher: registers connection, handles BootNotification Call, correlates CallResult, enforces sendCall lock & priority override', async () => {
    const config = createDefaultConfig({
      NODE_ENV: 'test',
      PORT: '8080',
      DATABASE_URL: 'postgresql://u:p@localhost:5432/jakhar_ev_new',
    });
    const { handler, sender } = createTestInfrastructure();
    const cache = new MemoryCache();
    caches.push(cache);
    const repos = new RepositoryStore(silentLogger);
    const dispatcher = new WebhookDispatcher(
      repos.ocppMessageRepository,
      repos.subscriptionRepository,
      silentLogger,
    );
    const outboundMessages = [];
    const networkHook = async (_id, raw) => {
      outboundMessages.push(JSON.parse(raw));
      return true;
    };

    const router = new MessageRouterImpl(
      config,
      cache,
      sender,
      handler,
      dispatcher,
      networkHook,
      silentLogger,
      null,
      repos.locationRepository,
    );
    cleanups.push(() => router.shutdown());

    const reg = await router.registerConnection(1, 'CP001', OCPPVersion.OCPP2_0_1);
    assert.equal(reg, true);

    // Inbound BootNotification CALL passes AJV & dispatches to sender.sendRequest
    const bootCall = JSON.stringify([
      2,
      'msg-boot-1',
      OCPP_CallAction.BootNotification,
      {
        reason: 'PowerUp',
        chargingStation: { model: 'X1', vendorName: 'Jakhar' },
      },
    ]);
    const ok = await router.onMessage('1:CP001', bootCall, new Date(), OCPPVersion.OCPP2_0_1);
    assert.equal(ok, true);

    // Invalid payload triggers FormatViolation CALLERROR via networkHook
    const invalidCall = JSON.stringify([2, 'msg-bad-1', OCPP_CallAction.BootNotification, {}]);
    const invalidOk = await router.onMessage('1:CP001', invalidCall, new Date(), OCPPVersion.OCPP2_0_1);
    assert.equal(invalidOk, false);
    assert.ok(outboundMessages.some((m) => m[0] === 4 && m[1] === 'msg-bad-1' && m[2] === 'FormatViolation'));

    // MeterValues tolerates minor schema deviation in OCPP 1.6
    const meterCall = JSON.stringify([
      2,
      'msg-mv-1',
      OCPP_CallAction.MeterValues,
      { connectorId: 1, meterValue: [{ timestamp: new Date().toISOString(), sampledValue: [{ value: '1250' }] }] },
    ]);
    const mvOk = await router.onMessage('1:CP001', meterCall, new Date(), OCPPVersion.OCPP1_6);
    assert.equal(mvOk, true);

    // sendCall acquires lock -> second normal command throws RetryMessageError, RemoteStopTransaction overrides lock
    const txNamespace = `${OcppCacheNamespace.Transactions}1:CP001`;
    await cache.set('corr-lock', 'ChangeAvailability@2026-01-01T00:00:00.000Z', txNamespace);
    await assert.rejects(
      () =>
        router.sendCall(
          'CP001',
          1,
          OCPPVersion.OCPP2_0_1,
          OCPP_CallAction.GetVariables,
          { getVariableData: [{ component: { name: 'AuthCtrlr' }, variable: { name: 'Enabled' } }] },
        ),
      /Call already in progress/,
    );

    const priorityRes = await router.sendCall(
      'CP001',
      1,
      OCPPVersion.OCPP1_6,
      OCPP_CallAction.RemoteStopTransaction,
      { transactionId: 42 },
      'corr-stop-priority',
    );
    assert.equal(priorityRes.success, true);

    // CallResult clears transaction lock when matching cached correlationId
    await cache.set('corr-stop-1', 'RemoteStopTransaction@2026-01-01T00:00:00.000Z', txNamespace);
    const callResOk = await router.onMessage(
      '1:CP001',
      JSON.stringify([3, 'corr-stop-1', { status: 'Accepted' }]),
      new Date(),
      OCPPVersion.OCPP1_6,
    );
    assert.equal(callResOk, true);
    const remainingLock = await cache.get('corr-stop-1', txNamespace);
    assert.equal(remainingLock, null);

    await router.deregisterConnection(1, 'CP001');
  });

  it('ConfigurationModule: handles OCPP 2.0.1 BootNotification, OCPP 1.6 BootNotification, Heartbeat & DataTransfer', async () => {
    const config = createDefaultConfig({ NODE_ENV: 'test', PORT: '8080', DATABASE_URL: 'postgresql://u:p@localhost:5432/jakhar_ev_new' });
    const cache = new MemoryCache();
    caches.push(cache);
    const { handler, sender, sentResponses } = createTestInfrastructure();
    const repos = new RepositoryStore(silentLogger);
    const mod = new ConfigurationModule(config, cache, sender, handler, silentLogger, null, repos);
    cleanups.push(() => mod.shutdown());

    await mod.handle({
      action: OCPP_CallAction.BootNotification,
      protocol: OCPPVersion.OCPP2_0_1,
      state: 1,
      origin: 'cs',
      context: { tenantId: 1, ocppConnectionName: 'CP001', correlationId: 'c1', timestamp: new Date().toISOString() },
      payload: { reason: 'PowerUp', chargingStation: { model: 'M1', vendorName: 'V1' } },
    });
    assert.equal(sentResponses[0].payload.status, RegistrationStatusEnum.Accepted);
    assert.equal(typeof sentResponses[0].payload.interval, 'number');

    await mod.handle({
      action: OCPP_CallAction.BootNotification,
      protocol: OCPPVersion.OCPP1_6,
      state: 1,
      origin: 'cs',
      context: { tenantId: 1, ocppConnectionName: 'CP001', correlationId: 'c2', timestamp: new Date().toISOString() },
      payload: { chargePointModel: 'M1', chargePointVendor: 'V1' },
    });
    assert.equal(sentResponses[1].payload.status, 'Accepted');

    await mod.handle({
      action: OCPP_CallAction.Heartbeat,
      protocol: OCPPVersion.OCPP2_0_1,
      state: 1,
      origin: 'cs',
      context: { tenantId: 1, ocppConnectionName: 'CP001', correlationId: 'c3', timestamp: new Date().toISOString() },
      payload: {},
    });
    assert.ok(sentResponses[2].payload.currentTime);

    await mod.handle({
      action: OCPP_CallAction.DataTransfer,
      protocol: OCPPVersion.OCPP2_0_1,
      state: 1,
      origin: 'cs',
      context: { tenantId: 1, ocppConnectionName: 'CP001', correlationId: 'c4', timestamp: new Date().toISOString() },
      payload: { vendorId: 'Jakhar', messageId: 'Ping', data: '{}' },
    });
    assert.equal(sentResponses[3].payload.status, 'Accepted');
  });

  it('EVDriverModule: validates OCPP 2.1 prepaid NoCredit vs positive balance & handles OCPP 1.6 RemoteStartTransaction rejection', async () => {
    const config = createDefaultConfig({ NODE_ENV: 'test', PORT: '8080', DATABASE_URL: 'postgresql://u:p@localhost:5432/jakhar_ev_new' });
    const cache = new MemoryCache();
    caches.push(cache);

    const { handler, sender, sentResponses } = createTestInfrastructure((sql, params) => {
      if (sql.includes('FROM "Authorizations"')) {
        if (String(params[1] || '').includes('00000000')) {
          return {
            rows: [
              {
                id: 11,
                idToken: '00000000',
                idTokenType: 'ISO14443',
                status: 'Accepted',
                isPrepaid: true,
                prepaidBalance: 0,
              },
            ],
          };
        }
        return {
          rows: [
            {
              id: 12,
              idToken: 'AABBCCDD',
              idTokenType: 'ISO14443',
              status: 'Accepted',
              isPrepaid: true,
              prepaidBalance: 250,
            },
          ],
        };
      }
      if (sql.includes('FROM "Bookings"')) {
        return { rows: [] };
      }
      return undefined;
    });

    const repos = new RepositoryStore(silentLogger);
    const mod = new EVDriverModule(config, cache, sender, handler, silentLogger, null, repos);
    cleanups.push(() => mod.shutdown());

    // Zero-balance prepaid token in OCPP 2.1 -> NoCredit
    await mod.handle({
      action: OCPP_CallAction.Authorize,
      protocol: OCPPVersion.OCPP2_1,
      state: 1,
      origin: 'cs',
      context: { tenantId: 1, ocppConnectionName: 'CP001', correlationId: 'auth-1', timestamp: new Date().toISOString() },
      payload: { idToken: { idToken: '00000000', type: 'ISO14443' } },
    });
    assert.equal(sentResponses[0].payload.idTokenInfo.status, 'NoCredit');

    // Positive-balance prepaid token in OCPP 2.1 -> Accepted
    await mod.handle({
      action: OCPP_CallAction.Authorize,
      protocol: OCPPVersion.OCPP2_1,
      state: 1,
      origin: 'cs',
      context: { tenantId: 1, ocppConnectionName: 'CP001', correlationId: 'auth-2', timestamp: new Date().toISOString() },
      payload: { idToken: { idToken: 'AABBCCDD', type: 'ISO14443' } },
    });
    assert.equal(sentResponses[1].payload.idTokenInfo.status, 'Accepted');

    // OCPP 1.6 RemoteStartTransaction rejection does not crash and logs/completes cleanly
    await mod.handle({
      action: OCPP_CallAction.RemoteStartTransaction,
      protocol: OCPPVersion.OCPP1_6,
      state: 2,
      origin: 'cs',
      context: { tenantId: 1, ocppConnectionName: 'CP001', correlationId: 'rst-1', timestamp: new Date().toISOString() },
      payload: { status: 'Rejected' },
    });
    assert.equal(sentResponses.length, 2);
  });

  it('CertificatesModule: rejects malformed CSR with FormatViolation and handles DeleteCertificate', async () => {
    const config = createDefaultConfig({ NODE_ENV: 'test', PORT: '8080', DATABASE_URL: 'postgresql://u:p@localhost:5432/jakhar_ev_new' });
    const cache = new MemoryCache();
    caches.push(cache);
    const { handler, sender, sentResponses } = createTestInfrastructure();
    const repos = new RepositoryStore(silentLogger);
    const storage = new LocalStorage('/tmp/jakhar-test-storage');
    const mod = new CertificatesModule(config, cache, sender, handler, storage, null, silentLogger, null, repos);
    cleanups.push(() => mod.shutdown());

    await mod.handle({
      action: OCPP_CallAction.SignCertificate,
      protocol: OCPPVersion.OCPP2_0_1,
      state: 1,
      origin: 'cs',
      context: { tenantId: 1, ocppConnectionName: 'CP001', correlationId: 'cert-1', timestamp: new Date().toISOString() },
      payload: { csr: 'NOT_A_VALID_PEM_CSR' },
    });
    assert.equal(sentResponses.length, 1);
    assert.equal(sentResponses[0].payload.name, 'OcppError');
    assert.equal(sentResponses[0].payload._errorCode, 'FormatViolation');
  });

  it('MonitoringModule & ReportingModule: handle NotifyEvent, ClearVariableMonitoring, NotifyReport completion & SecurityEventNotification', async () => {
    const config = createDefaultConfig({ NODE_ENV: 'test', PORT: '8080', DATABASE_URL: 'postgresql://u:p@localhost:5432/jakhar_ev_new' });
    const cache = new MemoryCache();
    caches.push(cache);
    const { handler, sender, sentResponses } = createTestInfrastructure((sql) => {
      if (sql.includes('INSERT INTO "EventData"')) return { rows: [{ id: 1 }] };
      if (sql.includes('INSERT INTO "SecurityEvents"')) return { rows: [{ id: 2 }] };
      if (sql.includes('FROM "VariableMonitorings"')) return { rows: [] };
      if (sql.includes('FROM "Components"')) return { rows: [] };
      if (sql.includes('FROM "Variables"')) return { rows: [] };
      return undefined;
    });
    const repos = new RepositoryStore(silentLogger);
    const monitoringMod = new MonitoringModule(config, cache, sender, handler, silentLogger, null, repos);
    const reportingMod = new ReportingModule(config, cache, sender, handler, silentLogger, null, repos);
    cleanups.push(() => monitoringMod.shutdown(), () => reportingMod.shutdown());

    await monitoringMod.handle({
      action: OCPP_CallAction.NotifyEvent,
      protocol: OCPPVersion.OCPP2_0_1,
      state: 1,
      origin: 'cs',
      context: { tenantId: 1, ocppConnectionName: 'CP001', correlationId: 'mon-1', timestamp: new Date().toISOString() },
      payload: {
        generatedAt: new Date().toISOString(),
        seqNo: 0,
        eventData: [
          {
            eventId: 1,
            timestamp: new Date().toISOString(),
            trigger: 'Alerting',
            actualValue: '10',
            eventNotificationType: 'CustomMonitor',
            component: { name: 'Connector' },
            variable: { name: 'CurrentImport' },
          },
        ],
      },
    });
    assert.equal(sentResponses.length, 1);

    await reportingMod.handle({
      action: OCPP_CallAction.NotifyReport,
      protocol: OCPPVersion.OCPP2_0_1,
      state: 1,
      origin: 'cs',
      context: { tenantId: 1, ocppConnectionName: 'CP001', correlationId: 'rep-1', timestamp: new Date().toISOString() },
      payload: {
        requestId: 55,
        generatedAt: new Date().toISOString(),
        seqNo: 0,
        tbc: false,
      },
    });
    assert.equal(sentResponses.length, 2);
    const status = await cache.get('55', 'CP001');
    assert.equal(status, 'complete');

    await reportingMod.handle({
      action: OCPP_CallAction.SecurityEventNotification,
      protocol: OCPPVersion.OCPP2_0_1,
      state: 1,
      origin: 'cs',
      context: { tenantId: 1, ocppConnectionName: 'CP001', correlationId: 'sec-1', timestamp: new Date().toISOString() },
      payload: { type: 'FirmwareUpdated', timestamp: new Date().toISOString() },
    });
    assert.equal(sentResponses.length, 3);
  });

  it('SmartChargingModule & TenantModule & SampleAisModule: NotifyEVChargingNeeds rejection when missing tx & Tenant/SampleAis init', async () => {
    const config = createDefaultConfig({ NODE_ENV: 'test', PORT: '8080', DATABASE_URL: 'postgresql://u:p@localhost:5432/jakhar_ev_new' });
    const cache = new MemoryCache();
    caches.push(cache);
    const { handler, sender, sentResponses } = createTestInfrastructure((sql) => {
      if (sql.includes('FROM "Transactions"')) return { rows: [] };
      return undefined;
    });
    const repos = new RepositoryStore(silentLogger);
    const smartMod = new SmartChargingModule(config, cache, sender, handler, silentLogger, null, repos);
    const tenantMod = new TenantModule(config, cache, sender, handler, silentLogger, null, repos);
    const aisMod = new SampleAisModule();
    cleanups.push(() => smartMod.shutdown(), () => tenantMod.shutdown());

    await smartMod.handle({
      action: OCPP_CallAction.NotifyEVChargingNeeds,
      protocol: OCPPVersion.OCPP2_0_1,
      state: 1,
      origin: 'cs',
      context: { tenantId: 1, ocppConnectionName: 'CP001', correlationId: 'sc-1', timestamp: new Date().toISOString() },
      payload: {
        evseId: 1,
        chargingNeeds: {
          requestedEnergyTransfer: 'DC',
          dcChargingParameters: { evMaxCurrent: 120, evMaxVoltage: 400 },
        },
      },
    });
    assert.equal(sentResponses[0].payload.status, 'Rejected');
    assert.ok(tenantMod.tenantRepository);
    assert.match(await aisMod.getHello(), /SampleAisModule/);
  });

  it('TransactionsModule & CostCalculator: 1.6 Start->Meter->Stop->finalizeBooking refund & idempotency, GetTariffs NoTariff, and INR bug preservation', async () => {
    const config = createDefaultConfig({ NODE_ENV: 'test', PORT: '8080', DATABASE_URL: 'postgresql://u:p@localhost:5432/jakhar_ev_new' });
    const cache = new MemoryCache();
    caches.push(cache);

    const bookingState = {
      id: 'BK-100',
      tenantId: 1,
      stationId: 'ST-1',
      chargerId: 'CP001',
      connectorId: '1',
      userId: 'U-100',
      status: 'active',
      amount: 118,
      amountReserved: 118,
      ratePerKwh: 10,
      gstPercent: 18,
      sessionCharge: 0,
      convenienceFee: 0,
      energy: 0,
      finalMeterReceived: false,
      startTime: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
    };
    const userState = { id: 'U-100', walletBalance: 500 };
    const createdRefunds = [];
    const createdWalletTxs = [];

    const { handler, sender, sentResponses } = createTestInfrastructure((sql, params) => {
      if (sql.includes('INSERT INTO "Transactions"')) {
        return { rows: [{ id: 5001, transactionId: '1001', tenantId: 1, connectorId: 201, evseId: 101, isActive: true, totalKwh: 0 }] };
      }
      if (sql.includes('INSERT INTO "StartTransactions"')) {
        return { rows: [{ id: 6001, transactionDatabaseId: 5001, meterStart: 1000 }] };
      }
      if (sql.includes('FROM "StartTransactions"')) {
        return { rows: [{ id: 6001, transactionDatabaseId: 5001, meterStart: 1000 }] };
      }
      if (sql.includes('INSERT INTO "StopTransactions"')) {
        return { rows: [{ id: 7001, transactionDatabaseId: 5001, meterStop: 6000 }] };
      }
      if (sql.includes('FROM "Transactions"')) {
        return { rows: [{ id: 5001, transactionId: '1001', ocppConnectionName: 'CP001', connectorId: 201, isActive: true, meterStart: 1, totalKwh: 5 }] };
      }
      if (sql.includes('FROM "Authorizations"')) {
        return { rows: [{ id: 1, idToken: 'TAG1', status: 'Accepted', concurrentTransaction: true, tenantId: 1 }] };
      }
      if (sql.includes('FROM "Bookings"') && sql.includes('SELECT')) {
        return { rows: [{ ...bookingState }] };
      }
      if (sql.includes('UPDATE "Bookings"')) {
        if (sql.includes('"finalMeterReceived" = $')) {
          bookingState.finalMeterReceived = true;
          bookingState.energy = 5;
          bookingState.status = 'completed';
          bookingState.actualAmount = 59;
          bookingState.refundedAmount = 59;
        }
        return { rows: [{ ...bookingState }] };
      }
      if (sql.includes('FROM "Tenants"')) {
        return { rows: [{ id: 1, commissionRate: 10, adminCommissionRate: 5, gatewayCommissionRate: 2, commissionGstRate: 18 }] };
      }
      if (sql.includes('FROM "Stations"')) {
        return { rows: [{ id: 'ST-1', name: 'Test Station', city: 'Jaipur', ownerId: 'OWN-1' }] };
      }
      if (sql.includes('FROM "Refunds"')) {
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO "Refunds"')) {
        createdRefunds.push(params);
        return { rows: [{ id: 'REF-1', amount: 59 }] };
      }
      if (sql.includes('FROM "Users"')) {
        return { rows: [{ ...userState }] };
      }
      if (sql.includes('UPDATE "Users"')) {
        userState.walletBalance = Number(params[0]);
        return { rows: [{ ...userState }] };
      }
      if (sql.includes('INSERT INTO "WalletTransactions"')) {
        createdWalletTxs.push(params);
        return { rows: [{ id: 'WTX-1' }] };
      }
      if (sql.includes('FROM "Tariffs"')) {
        return { rows: [{ id: 9, pricePerKwh: 0.25, currency: 'USD' }] };
      }
      if (sql.includes('JOIN "Tariffs"')) {
        return { rows: [] };
      }
      return undefined;
    });

    const repos = new RepositoryStore(silentLogger);
    const storage = new LocalStorage('/tmp/jakhar-test-storage');
    const txMod = new TransactionsModule(config, cache, storage, sender, handler, silentLogger, null, repos);
    cleanups.push(() => txMod.shutdown());

    // StartTransaction
    await txMod.handle({
      action: OCPP_CallAction.StartTransaction,
      protocol: OCPPVersion.OCPP1_6,
      state: 1,
      origin: 'cs',
      context: { tenantId: 1, ocppConnectionName: 'CP001', correlationId: 'stx-1', timestamp: new Date().toISOString() },
      payload: { connectorId: 1, idTag: 'TAG1', meterStart: 1000, timestamp: new Date().toISOString() },
    });
    assert.equal(sentResponses[0].payload.idTagInfo.status, 'Accepted');
    assert.equal(sentResponses[0].payload.transactionId, 1001);

    // Finalize booking directly -> computes 5 kWh * ₹10 + 18% GST = ₹59, refunds ₹59 to wallet!
    await txMod._finalizeBooking(1, 'CP001', '1001', 5, 1, 5001);
    assert.equal(bookingState.finalMeterReceived, true);
    assert.equal(userState.walletBalance, 559);
    assert.equal(createdRefunds.length, 1);
    assert.equal(createdWalletTxs.length, 1);

    // Zero-divergence check on calculated financials
    const zd = verifyZeroDivergence({
      grandTotal: 59,
      superAdminCommission: 5.9,
      adminCommission: 0,
      landOwnerCommission: 0,
      gatewayFee: 1.3924,
      ownerCommission: 59 - 5.9 - 1.3924,
    });
    assert.equal(zd.isZeroDivergence, true);

    // Replay / duplicate _finalizeBooking at <= 5 kWh is BLOCKED by finalMeterReceived guard
    await txMod._finalizeBooking(1, 'CP001', '1001', 5, 1, 5001);
    assert.equal(userState.walletBalance, 559);
    assert.equal(createdRefunds.length, 1);

    // GetTariffs -> NoTariff when no connector/driver tariffs exist
    const tariffRes = await txMod._handleGetTariffs({
      action: OCPP_CallAction.GetTariffs,
      protocol: OCPPVersion.OCPP2_1,
      state: 1,
      origin: 'cs',
      context: { tenantId: 1, ocppConnectionName: 'CP001', correlationId: 'gt-1', timestamp: new Date().toISOString() },
      payload: { evseId: 0 },
    });
    assert.equal(tariffRes.status, 'NoTariff');

    // CostCalculator USD & INR calculation (Step 1D fix)
    const calc = new CostCalculator(repos.tariffRepository, txMod._transactionService, silentLogger);
    const usdCost = await calc.calculateTotalCost(1, 201, 4);
    assert.equal(usdCost, 1);

    const calcInr = new CostCalculator(
      { findByConnectorId: async () => ({ id: 10, pricePerKwh: 15, currency: 'INR' }) },
      txMod._transactionService,
      silentLogger,
    );
    assert.equal(await calcInr.calculateTotalCost(1, 201, 2), 30);
  });
});
