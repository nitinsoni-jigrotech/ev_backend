import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AppLogger, runWithLogContext } from '../src/common/utils/logger.js';
import { AbstractModule } from '../src/ocpp/base.js';
import { OCPPVersion, RegistrationStatusEnum } from '../src/common/config/constants.js';
import { MessageRouterImpl } from '../src/ocpp/router/MessageRouterImpl.js';
import { StatusNotificationService } from '../src/ocpp/transactions/StatusNotificationService.js';
import { CostCalculator } from '../src/ocpp/transactions/CostCalculator.js';
import {
  checkCertificateError,
  checkFirmwareDiagnosticsFailure,
  checkNotifyEventFault,
  checkSecurityEventFault,
  getHeartbeatStats,
  recordAuthRejection,
  resetFaultDetectorStateForTests,
  trackBootLoop,
  trackMeterAnomaly,
  trackPongTimeout,
} from '../src/ocpp/utils/chargerFaultDetector.js';

function todayStr() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function makeMemoryCache() {
  const map = new Map();
  return {
    async get(k, ns = '') { return map.get(`${ns}:${k}`) ?? null; },
    async set(k, v, ns = '') { map.set(`${ns}:${k}`, v); return true; },
    async setIfNotExist(k, v, ns = '') {
      const fk = `${ns}:${k}`;
      if (map.has(fk)) return false;
      map.set(fk, v);
      return true;
    },
    async remove(k, ns = '') { return map.delete(`${ns}:${k}`); },
    async exists(k, ns = '') { return map.has(`${ns}:${k}`); },
    async existsAnyInNamespace(ns = '') {
      const p = `${ns}:`;
      for (const k of map.keys()) if (k.startsWith(p)) return true;
      return false;
    },
  };
}

describe('logging per-charger folders, frames gating, commands log, and all 13 fault triggers (Phase 10 Step 3d)', () => {
  it('suppresses Heartbeats, gates raw frames via LOG_FRAMES_FOR, and logs CallError/timeout/rejected commands to commands.log + faults.log', async () => {
    resetFaultDetectorStateForTests();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-ocpp-'));
    try {
      const logger = new AppLogger({ logDir: tmpDir, dedupeWindowSec: 0, rawFrames: false, framesFor: 'CP-RAW' });
      const cache = makeMemoryCache();
      const fakeRepo = {
        doesChargingStationExistByStationId: async () => true,
        updateChargingStationTimestamp: async () => {},
      };
      const router = new MessageRouterImpl(
        { maxCallLengthSeconds: 0.06 },
        cache,
        { sendRequest: async () => ({ success: true }), shutdown: async () => {} },
        { subscribe: async () => true, shutdown: async () => {} },
        { dispatchMessageSent: async () => {}, register: () => {}, shutdown: async () => {} },
        async () => true,
        logger,
        null,
        fakeRepo,
        { Charger: { findAll: async () => [] } },
      );
      router._validateCall = () => ({ isValid: true, errors: null });
      router._validateCallResult = () => ({ isValid: true, errors: null });
      router._emitMessage = async () => ({ success: true });

      // 1. Heartbeats counted, NOT logged to frames.log
      for (let i = 0; i < 4; i++) {
        await router._onCall('1:CP-COMPACT', [2, `hb-${i}`, 'Heartbeat', {}], new Date(), OCPPVersion.OCPP1_6);
        await router.sendCallResult(`hb-${i}`, 'CP-COMPACT', 1, OCPPVersion.OCPP1_6, 'Heartbeat', { currentTime: new Date().toISOString() });
      }
      assert.equal(getHeartbeatStats('CP-COMPACT'), 4);

      // 2. Normal call without LOG_FRAMES_FOR -> compact summary ONLY (no frame payload leak)
      await router._onCall(
        '1:CP-COMPACT',
        [2, 'st-1', 'DataTransfer', { vendorId: 'V1', data: 'sensitiveCompactPayload' }],
        new Date(),
        OCPPVersion.OCPP1_6,
      );
      await router.sendCallResult('st-1', 'CP-COMPACT', 1, OCPPVersion.OCPP1_6, 'DataTransfer', { status: 'Accepted' });

      // 3. Call for charger listed in LOG_FRAMES_FOR=CP-RAW -> full frame logged
      await router._onCall(
        '1:CP-RAW',
        [2, 'raw-1', 'DataTransfer', { vendorId: 'V1', data: 'visibleRawPayload' }],
        new Date(),
        OCPPVersion.OCPP1_6,
      );
      await router.sendCallResult('raw-1', 'CP-RAW', 1, OCPPVersion.OCPP1_6, 'DataTransfer', { status: 'Accepted' });

      // 4. Outbound command -> Accepted vs Rejected vs CallError vs Timeout
      await runWithLogContext({ reqId: 'r-cmd', userId: 'ADM-9' }, async () => {
        await router.sendCall('CP-COMPACT', 1, OCPPVersion.OCPP1_6, 'Reset', { type: 'Soft' }, 'cmd-reject-1');
      });
      await router._onCallResult('1:CP-COMPACT', [3, 'cmd-reject-1', { status: 'Rejected' }], new Date(), OCPPVersion.OCPP1_6);

      await router.sendCall('CP-COMPACT', 1, OCPPVersion.OCPP1_6, 'ClearCache', {}, 'cmd-err-1');
      await router._onCallError('1:CP-COMPACT', [4, 'cmd-err-1', 'InternalError', 'Flash fault', { code: 55 }], new Date(), OCPPVersion.OCPP1_6);

      await router.sendCall('CP-COMPACT', 1, OCPPVersion.OCPP1_6, 'TriggerMessage', { requestedMessage: 'BootNotification' }, 'cmd-timeout-1');
      await new Promise((r) => setTimeout(r, 95));

      await router.shutdown();
      await logger.flush();

      const d = todayStr();
      const compactFrames = fs.readFileSync(path.join(tmpDir, 'chargers', 'CP-COMPACT', `frames-${d}.log`), 'utf8');
      assert.ok(!compactFrames.includes('Heartbeat'), 'Heartbeats must not be logged in frames.log');
      assert.ok(!compactFrames.includes('sensitiveCompactPayload'), 'Raw payload must be suppressed when LOG_RAW_FRAMES=false');
      assert.match(compactFrames, /\[INBOUND\] Call action=DataTransfer msgId=st-1/);
      assert.match(compactFrames, /\[CallError\] action=ClearCache msgId=cmd-err-1.*Flash fault/);

      const rawFramesText = fs.readFileSync(path.join(tmpDir, 'chargers', 'CP-RAW', `frames-${d}.log`), 'utf8');
      assert.match(rawFramesText, /visibleRawPayload/);

      const cmdText = fs.readFileSync(path.join(tmpDir, 'chargers', 'CP-COMPACT', `commands-${d}.log`), 'utf8');
      assert.match(cmdText, /action=Reset msgId=cmd-reject-1 result=Rejected/);
      assert.match(cmdText, /action=ClearCache msgId=cmd-err-1 result=CallError\(InternalError\)/);
      assert.match(cmdText, /action=TriggerMessage msgId=cmd-timeout-1 result=Timeout/);

      const faultText = fs.readFileSync(path.join(tmpDir, 'chargers', 'CP-COMPACT', `faults-${d}.log`), 'utf8');
      assert.match(faultText, /COMMAND_REJECTED/);
      assert.match(faultText, /InternalError/);
      assert.match(faultText, /COMMAND_TIMEOUT/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('triggers faults across StatusNotification, NotifyEvent, SecurityEvent, PongTimeout, Meter anomalies, BootLoop, Firmware/Cert/Tariff/Auth', async () => {
    resetFaultDetectorStateForTests();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-faults-'));
    try {
      const logger = new AppLogger({ logDir: tmpDir, dedupeWindowSec: 0 });
      const cid = '../../CP_EVIL';

      // StatusNotification fault (1.6)
      const sns = new StatusNotificationService(
        null,
        null,
        {
          readChargingStationByStationId: async () => ({
            id: 1,
            evses: [{ id: 1, evseTypeId: 1, connectors: [{ connectorId: 1, evseTypeConnectorId: 1 }] }],
          }),
          createOrUpdateConnector: async () => {},
          addStatusNotificationToChargingStation: async () => {},
        },
        makeMemoryCache(),
        logger,
      );
      await sns.processOcpp16StatusNotification(1, cid, {
        connectorId: 1,
        status: 'Faulted',
        errorCode: 'OverCurrentFailure',
        info: 'Amp limit tripped',
      });

      // NotifyEvent, SecurityEvent, PongTimeout
      checkNotifyEventFault(logger, cid, { trigger: 'Alerting', component: { name: 'Connector' }, variable: { name: 'Problem' }, actualValue: 'true', severity: 2 });
      checkSecurityEventFault(logger, cid, { type: 'TamperDetectionActivated', techInfo: 'Door open' });
      trackPongTimeout(logger, cid, 30);

      // Meter anomalies: negative, jump, reset, stuck
      trackMeterAnomaly(logger, cid, { transactionId: 'T1', connectorId: 1, kwhValue: -1.5 });
      trackMeterAnomaly(logger, cid, { transactionId: 'T1', connectorId: 1, kwhValue: 10 });
      trackMeterAnomaly(logger, cid, { transactionId: 'T1', connectorId: 1, kwhValue: 90 });
      trackMeterAnomaly(logger, cid, { transactionId: 'T1', connectorId: 1, kwhValue: 5 });
      for (let i = 0; i < 5; i++) {
        trackMeterAnomaly(logger, cid, { transactionId: 'T2', connectorId: 1, kwhValue: 12.5 });
      }

      // Reboot loop (3 boots in window)
      trackBootLoop(logger, cid, OCPPVersion.OCPP1_6, { vendor: 'V1', model: 'M1', status: RegistrationStatusEnum.Accepted });
      trackBootLoop(logger, cid, OCPPVersion.OCPP1_6, { vendor: 'V1', model: 'M1', status: RegistrationStatusEnum.Accepted });
      trackBootLoop(logger, cid, OCPPVersion.OCPP1_6, { vendor: 'V1', model: 'M1', status: RegistrationStatusEnum.Accepted });

      // Firmware / Diagnostics / Cert / Tariff / Auth rejected
      checkFirmwareDiagnosticsFailure(logger, cid, 'FirmwareStatusNotification', 'InstallationFailed', 'Checksum mismatch');
      checkCertificateError(logger, cid, 'SignCertificate', 'Rejected');
      const costCalc = new CostCalculator({ findByConnectorId: async () => null }, null, logger);
      await costCalc.calculateTotalCost(1, 1, 5.2, cid);
      recordAuthRejection(logger, cid, { idToken: 'BAD_CARD_99', status: 'Blocked', connectorId: 1, protocol: 'ocpp1.6' });

      await logger.flush();
      const d = todayStr();

      // Ensure path traversal sanitized inside chargers/ directory
      assert.equal(fs.existsSync(path.join(tmpDir, 'CP_EVIL')), false);
      const chargerFaultsPath = path.join(tmpDir, 'chargers', 'CP_EVIL', `faults-${d}.log`);
      assert.ok(fs.existsSync(chargerFaultsPath));
      const faultText = fs.readFileSync(chargerFaultsPath, 'utf8');
      const combinedFaults = fs.readFileSync(path.join(tmpDir, 'chargers', '_faults.log'), 'utf8');

      for (const expectedCode of [
        'OverCurrentFailure',
        'Problem',
        'SECURITY_TamperDetectionActivated',
        'PING_PONG_TIMEOUT',
        'METER_NEGATIVE',
        'METER_JUMP',
        'METER_RESET',
        'METER_STUCK',
        'BOOT_LOOP',
        'FIRMWARESTATUSNOTIFICATION_FAILED',
        'CERTIFICATE_ERROR',
        'TARIFF_COST_FAILURE',
        'AUTH_BLOCKED',
      ]) {
        assert.ok(faultText.includes(expectedCode), `Expected charger faults.log to contain ${expectedCode}`);
        assert.ok(combinedFaults.includes(expectedCode), `Expected _faults.log to contain ${expectedCode}`);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('attributes commands.log entries to admin, station-owner, and EV app callers via AbstractModule + MessageRouterImpl', async () => {
    resetFaultDetectorStateForTests();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-cmd-actors-'));
    try {
      const logger = new AppLogger({ logDir: tmpDir, dedupeWindowSec: 0 });
      const cache = makeMemoryCache();
      await cache.set('1:CP-ACT', JSON.stringify({ protocol: OCPPVersion.OCPP1_6 }), 'Connections');

      const fakeRepo = {
        doesChargingStationExistByStationId: async () => true,
        updateChargingStationTimestamp: async () => {},
      };
      const router = new MessageRouterImpl(
        { maxCallLengthSeconds: 5 },
        cache,
        { sendRequest: async () => ({ success: true }), shutdown: async () => {} },
        { subscribe: async () => true, shutdown: async () => {} },
        { dispatchMessageSent: async () => {}, register: () => {}, shutdown: async () => {} },
        async () => true,
        logger,
        null,
        fakeRepo,
        { Charger: { findAll: async () => [] } },
      );
      router._validateCall = () => ({ isValid: true, errors: null });
      router._validateCallResult = () => ({ isValid: true, errors: null });
      router._emitMessage = async () => ({ success: true });

      const mod = new AbstractModule(
        { maxCachingSeconds: 60 },
        cache,
        { subscribe: async () => true, shutdown: async () => {} },
        {
          sendRequest: async (reqMsg) => {
            await router.sendCall(
              reqMsg.context.ocppConnectionName,
              reqMsg.context.tenantId,
              reqMsg.protocol,
              reqMsg.action,
              reqMsg.payload,
              reqMsg.context.correlationId,
            );
            return { success: true };
          },
        },
        'Configuration',
        logger,
        { sanitizeOCPPPayload: (p) => p, validateOCPPRequest: () => ({ isValid: true, errors: null }) },
      );

      for (const [actorId, action, payload, msgId] of [
        ['ADM-401', 'Reset', { type: 'Soft' }, 'adm-reset-1'],
        ['OWN-202', 'UnlockConnector', { connectorId: 1 }, 'own-unlock-1'],
        ['EV-909', 'RemoteStartTransaction', { connectorId: 1, idTag: 'TAG1' }, 'ev-start-1'],
      ]) {
        await runWithLogContext({ reqId: `req-${actorId}`, userId: actorId }, async () => {
          await mod.sendCall('CP-ACT', 1, OCPPVersion.OCPP1_6, action, payload, undefined, msgId);
        });
        await router._onCallResult('1:CP-ACT', [3, msgId, { status: 'Accepted' }], new Date(), OCPPVersion.OCPP1_6);
      }

      await router.shutdown();
      await logger.flush();

      const d = todayStr();
      const cmdText = fs.readFileSync(path.join(tmpDir, 'chargers', 'CP-ACT', `commands-${d}.log`), 'utf8');
      assert.match(cmdText, /\[CMD\] who=ADM-401 action=Reset msgId=adm-reset-1 result=Accepted/);
      assert.match(cmdText, /\[CMD\] who=OWN-202 action=UnlockConnector msgId=own-unlock-1 result=Accepted/);
      assert.match(cmdText, /\[CMD\] who=EV-909 action=RemoteStartTransaction msgId=ev-start-1 result=Accepted/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
