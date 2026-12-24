import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AppLogger,
  createLogger,
  runWithLogContext,
  setAuditDiff,
} from '../src/common/utils/logger.js';
import {
  checkChargerClockDrift,
  completeCommand,
  emitSessionSummary,
  recordCommandStart,
  recordSessionEndOrigin,
  resetFaultDetectorStateForTests as resetDetectorState,
  resolveSessionEndOrigin,
  trackBootLoop,
  trackHeartbeatCount,
} from '../src/ocpp/utils/chargerFaultDetector.js';
import { StatusNotificationService } from '../src/ocpp/transactions/StatusNotificationService.js';
import { AuthRateLimiter, MemoryRateLimitStore } from '../src/common/utils/rateLimiter.js';
import { PayUFinanceService } from '../src/payments/services/PayUFinanceService.js';
import { ReverseGeocoder } from '../src/ev-app/stations/ReverseGeocoder.js';
import { runLogsCli, todayDateStr } from '../infra/scripts/logs-cli.js';
import { requestRewriteMiddleware } from '../src/common/middleware/requestRewrite.js';

describe('Phase 10 Item 6 — Logging Completeness Check', () => {
  let tmpDir;
  let origEnv;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-complete-'));
    origEnv = {
      LOG_CLOCK_DRIFT_SEC: process.env.LOG_CLOCK_DRIFT_SEC,
      LOG_LOGIN_FAIL_THRESHOLD: process.env.LOG_LOGIN_FAIL_THRESHOLD,
      LOG_LOGIN_FAIL_WINDOW_MIN: process.env.LOG_LOGIN_FAIL_WINDOW_MIN,
      PAYU_KEY: process.env.PAYU_KEY,
      PAYU_SALT: process.env.PAYU_SALT,
      SAFE_TEST_MODE: process.env.SAFE_TEST_MODE,
      LOG_LEVEL: process.env.LOG_LEVEL,
    };
    resetDetectorState();
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(origEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    resetDetectorState();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('logs StatusNotification transitions (previous -> new) with errorCode/info and updates quiet summary', async () => {
    const logger = new AppLogger({ logDir: tmpDir, dedupeWindowSec: 60 });
    const statusSvc = new StatusNotificationService(
      {},
      { createOrUpdateDeviceModelByStationId: async () => {} },
      {
        readChargingStationByStationId: async () => ({
          id: 1,
          ocppConnectionName: 'CP-ST-1',
          evses: [{ id: 10, evseTypeId: 1, connectors: [{ connectorId: 1, status: 'Available', evseTypeConnectorId: 1 }] }],
        }),
        addStatusNotificationToChargingStation: async () => {},
        createOrUpdateConnector: async () => {},
      },
      { get: async () => JSON.stringify({ allowUnknownChargingStations: true }) },
      logger,
    );

    await statusSvc.processOcpp16StatusNotification(1, 'CP-ST-1', {
      connectorId: 1,
      status: 'Preparing',
      errorCode: 'NoError',
      info: 'Cable plugged',
    });
    await statusSvc.processOcpp16StatusNotification(1, 'CP-ST-1', {
      connectorId: 1,
      status: 'Charging',
      errorCode: 'NoError',
    });
    await statusSvc.processOcpp16StatusNotification(1, 'CP-ST-1', {
      connectorId: 1,
      status: 'Faulted',
      errorCode: 'OverCurrentFailure',
      info: 'Trip on DC output',
    });
    await logger.flush();

    const statusFile = path.join(tmpDir, 'chargers', 'CP-ST-1', `status-${todayDateStr()}.log`);
    assert.ok(fs.existsSync(statusFile), 'Expected chargers/CP-ST-1/status-YYYY-MM-DD.log');
    const txt = fs.readFileSync(statusFile, 'utf8');
    assert.match(txt, /\[STATUS\] connector=1 Available -> Preparing errorCode=NoError info="Cable plugged"/);
    assert.match(txt, /\[STATUS\] connector=1 Preparing -> Charging errorCode=NoError/);
    assert.match(txt, /\[STATUS\] connector=1 Charging -> Faulted errorCode=OverCurrentFailure info="Trip on DC output"/);

    // Heartbeat updates quiet summary.json WITHOUT adding per-heartbeat log lines
    trackHeartbeatCount(logger, 'CP-ST-1');
    trackHeartbeatCount(logger, 'CP-ST-1');
    await logger.flush();
    const connFile = path.join(tmpDir, 'chargers', 'CP-ST-1', `connection-${todayDateStr()}.log`);
    assert.equal(fs.existsSync(connFile), false, 'Heartbeat must NOT write per-heartbeat log lines at info level');

    const lines = [];
    const code = await runLogsCli(['charger', 'CP-ST-1', '--summary'], {
      logDir: tmpDir,
      out: (s) => lines.push(s),
      err: (s) => lines.push(s),
    });
    assert.equal(code, 0);
    const out = lines.join('\n');
    assert.match(out, /Charger Summary: CP-ST-1/);
    assert.match(out, /heartbeatCount=2/);
    assert.match(out, /connector=1 status=Faulted prev=Charging errorCode=OverCurrentFailure/);
  });

  it('logs BootNotification reason, vendor, model, serial, fw and detects firmware changed', async () => {
    const logger = new AppLogger({ logDir: tmpDir, dedupeWindowSec: 0 });
    trackBootLoop(logger, 'CP-BOOT-1', 'ocpp1.6', {
      status: 'Accepted',
      reason: 'PowerUp',
      vendor: 'Delta',
      model: 'DC60',
      serial: 'SN-1001',
      firmware: '1.2.0',
    });
    trackBootLoop(logger, 'CP-BOOT-1', 'ocpp1.6', {
      status: 'Accepted',
      reason: 'FirmwareUpdate',
      vendor: 'Delta',
      model: 'DC60',
      serial: 'SN-1001',
      firmware: '1.3.5',
    });
    await logger.flush();

    const connFile = path.join(tmpDir, 'chargers', 'CP-BOOT-1', `connection-${todayDateStr()}.log`);
    const content = fs.readFileSync(connFile, 'utf8');
    assert.match(content, /BootNotification protocol=ocpp1\.6 status=Accepted reason=PowerUp vendor=Delta model=DC60 serial=SN-1001 fw=1\.2\.0/);
    assert.match(content, /reason=FirmwareUpdate.*fw=1\.3\.5 firmware changed \(1\.2\.0 -> 1\.3\.5\)/);
  });

  it('warns CLOCK_DRIFT when charger timestamp exceeds LOG_CLOCK_DRIFT_SEC and skips within threshold', async () => {
    process.env.LOG_CLOCK_DRIFT_SEC = '30';
    const logger = new AppLogger({ logDir: tmpDir, dedupeWindowSec: 0 });

    const okTriggered = checkChargerClockDrift(logger, 'CP-CLK-1', new Date(Date.now() - 5000).toISOString(), { action: 'Heartbeat' });
    const badTriggered = checkChargerClockDrift(logger, 'CP-CLK-1', new Date(Date.now() - 180_000).toISOString(), { action: 'StatusNotification' });
    await logger.flush();

    assert.equal(okTriggered, false);
    assert.equal(badTriggered, true);
    const faultsFile = path.join(tmpDir, 'chargers', 'CP-CLK-1', `faults-${todayDateStr()}.log`);
    const faultsText = fs.readFileSync(faultsFile, 'utf8');
    assert.match(faultsText, /code=CLOCK_DRIFT/);
    assert.match(faultsText, /exceeds LOG_CLOCK_DRIFT_SEC=30s/);
  });

  it('emits full [SESSION SUMMARY] on transaction end with start/stop/meter/energy/cost/endedBy across charging and charger transactions', async () => {
    const logger = new AppLogger({ logDir: tmpDir, dedupeWindowSec: 0 });
    recordSessionEndOrigin('BK-SUM-1', 'user stop');
    const endedBy = resolveSessionEndOrigin({ bookingId: 'BK-SUM-1', transactionId: '8801', stopReason: 'Remote' });
    assert.equal(endedBy, 'user stop');

    emitSessionSummary(logger, {
      txId: '8801',
      bookingId: 'BK-SUM-1',
      chargerId: 'CP-SUM-1',
      userId: 'USR-101',
      idTag: 'TAG-101',
      startTime: '2026-12-24T04:00:00.000Z',
      stopTime: '2026-12-24T04:45:00.000Z',
      meterStart: 10000,
      meterStop: 25500,
      energyKwh: 15.5,
      cost: 295.4,
      stopReason: 'Remote',
      endedBy,
    });
    await logger.flush();

    const chgLog = path.join(tmpDir, 'charging', `charging-${todayDateStr()}.log`);
    const cpTxLog = path.join(tmpDir, 'chargers', 'CP-SUM-1', `transactions-${todayDateStr()}.log`);
    for (const file of [chgLog, cpTxLog]) {
      const text = fs.readFileSync(file, 'utf8');
      assert.match(text, /\[SESSION SUMMARY\] txId=8801 booking=BK-SUM-1 charger=CP-SUM-1 user=USR-101 idTag=TAG-101/);
      assert.match(text, /startTime=2026-12-24T04:00:00\.000Z stopTime=2026-12-24T04:45:00\.000Z/);
      assert.match(text, /meterStart=10000 meterStop=25500 energy=15\.500kWh cost=₹295\.40 stopReason=Remote endedBy="user stop"/);
    }
  });

  it('logs complete [CMD] entries with who, source, action, payload summary, result, latency and Timeout', async () => {
    const logger = new AppLogger({ logDir: tmpDir, dedupeWindowSec: 0 });
    await runWithLogContext({ requestId: 'req-cmd-1', userId: 'OWN-42', source: 'owner' }, async () => {
      recordCommandStart('msg-cmd-1', {
        action: 'RemoteStartTransaction',
        payload: { connectorId: 1, idTag: 'TAG1' },
        chargerId: 'CP-CMD-1',
        logger,
      });
      completeCommand(logger, 'msg-cmd-1', {
        chargerId: 'CP-CMD-1',
        action: 'RemoteStartTransaction',
        result: 'Accepted',
        latencyMs: 37,
      });
    });

    await new Promise((resolve) => {
      recordCommandStart('msg-cmd-timeout', {
        who: 'ADM-9',
        source: 'admin',
        action: 'Reset',
        payload: { type: 'Hard' },
        chargerId: 'CP-CMD-1',
        logger,
        timeoutMs: 25,
        onTimeout: () => resolve(),
      });
    });
    await logger.flush();

    const cmdFile = path.join(tmpDir, 'chargers', 'CP-CMD-1', `commands-${todayDateStr()}.log`);
    const txt = fs.readFileSync(cmdFile, 'utf8');
    assert.match(txt, /\[CMD\] who=OWN-42 action=RemoteStartTransaction msgId=msg-cmd-1 result=Accepted latency=37ms source=owner payload=\{"connectorId":1,"idTag":"TAG1"\}/);
    assert.match(txt, /\[CMD\] who=ADM-9 action=Reset msgId=msg-cmd-timeout result=Timeout latency=\d+ms source=admin payload=\{"type":"Hard"\}/);
  });

  it('writes [AUDIT] before/after entries for portal charger CRUD and approval actions', async () => {
    const logger = new AppLogger({ logDir: tmpDir, dedupeWindowSec: 0 });
    const mw = requestRewriteMiddleware(logger);

    const listeners = {};
    const res = {
      statusCode: 200,
      on: (ev, cb) => { listeners[ev] = cb; },
    };
    const req = {
      method: 'PUT',
      originalUrl: '/data/admin/chargers/CHG-77',
      headers: {},
      user: { id: 'ADM-1', role: 'ADMIN' },
      body: { status: 'Maintenance' },
    };

    mw(req, res, () => {
      setAuditDiff({
        action: 'update_charger',
        targetId: 'CHG-77',
        before: { status: 'online', power: 60 },
        after: { status: 'Maintenance', power: 60 },
      });
      listeners.finish();
    });
    await logger.flush();

    const auditFile = path.join(tmpDir, 'audit', `audit-${todayDateStr()}.log`);
    const txt = fs.readFileSync(auditFile, 'utf8');
    assert.match(txt, /\[AUDIT\] actor=ADM-1 role=ADMIN action="update_charger" target=CHG-77 status=200 before=\{"status":"online","power":60\} after=\{"status":"Maintenance","power":60\}/);
  });

  it('logs security events (repeated login failures + rate-limit hits), integration failures, and disk safety threshold', async () => {
    process.env.LOG_LOGIN_FAIL_THRESHOLD = '3';
    process.env.LOG_LOGIN_FAIL_WINDOW_MIN = '10';
    const rootLogger = createLogger({ logDir: tmpDir });
    const logger = new AppLogger({ logDir: tmpDir, dedupeWindowSec: 0, maxTotalGb: 0.000001 });

    // 3 auth failures trigger repeated-login-failures alert
    for (let i = 0; i < 3; i += 1) {
      logger.logTo('auth', 'warn', `[AUTH FAILURE] POST /data/auth/login status=401 email=u***@example.com ip=10.0.0.5 attempt=${i + 1}`);
    }

    // Rate limit 429 trigger logs [SECURITY] [RATE_LIMIT] via getRootLogger()
    const limiter = new AuthRateLimiter(new MemoryRateLimitStore());
    await assert.rejects(async () => {
      for (let i = 0; i < 2; i += 1) {
        await limiter.enforce('login:9999999999', [{ windowSeconds: 60, max: 1 }]);
      }
    }, (err) => err.statusCode === 429);

    // Integration failures log provider error + latency
    process.env.PAYU_KEY = 'test-payu-key';
    process.env.PAYU_SALT = 'test-payu-salt';
    const payu = new PayUFinanceService({
      logger,
      models: { PaymentGatewayConfig: { findByPk: async () => null, findOne: async () => null } },
      fetch: async () => { throw new Error('PayU connection reset'); },
    });
    await assert.rejects(() => payu.fetchPayUVerification('TXN-INTEG-1'));

    const geocoder = new ReverseGeocoder({
      logger,
      apiKey: () => 'test-maps-key',
      fetchFn: async () => ({ ok: false, status: 503 }),
    });
    await geocoder.lookup(28.61, 77.23);

    // Trigger enough bytes to cross ~1KB disk safety limit
    for (let i = 0; i < 25; i += 1) {
      logger.logTo('system', 'info', `Padding diagnostic event line index=${i} payload=1234567890abcdef1234567890abcdef`);
    }
    await rootLogger.flush();
    await logger.flush();

    const authTxt = fs.readFileSync(path.join(tmpDir, 'auth', `auth-${todayDateStr()}.log`), 'utf8');
    assert.match(authTxt, /\[SECURITY\] Repeated login failures count=3 window=10m/);
    assert.match(authTxt, /\[SECURITY\] \[RATE_LIMIT\] Rate limit exceeded/);

    const integTxt = fs.readFileSync(path.join(tmpDir, 'integrations', `integrations-${todayDateStr()}.log`), 'utf8');
    assert.match(integTxt, /\[PayU Verify\] Failed txnid=TXN-INTEG-1 latency=\d+ms error=PayU connection reset/);
    assert.match(integTxt, /\[Maps\] Geocode failed http=503 latency=\d+ms/);

    const errTxt = fs.readFileSync(path.join(tmpDir, 'error', `error-${todayDateStr()}.log`), 'utf8');
    assert.match(errTxt, /\[SECURITY\] Repeated login failures count=3/);

    const sysTxt = fs.readFileSync(path.join(tmpDir, 'system', `system-${todayDateStr()}.log`), 'utf8');
    assert.match(sysTxt, /\[DISK SAFETY\] LOG_DIR .* exceeds LOG_MAX_TOTAL_GB=/);
  });
});
