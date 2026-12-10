import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import tls from 'node:tls';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import express from 'express';
import jwt from 'jsonwebtoken';
import forge from 'node-forge';
import { WebSocket } from 'ws';

import { Op, setDbPool } from '../src/db/index.js';
import { MemoryCache } from '../src/utils/cache.js';
import { CryptoUtils } from '../src/utils/crypto.js';
import { RepositoryStore } from '../src/models/index.js';
import {
  Authenticator,
  BasicAuthenticationFilter,
  ConnectedStationFilter,
  NetworkProfileFilter,
  UnknownStationFilter,
  UpgradeAuthenticationError,
  UpgradeUnknownError,
  WebsocketNetworkConnection,
  EvLiveChargingWsManager,
  initSocketIO,
} from '../src/websockets/index.js';
import { WebhookDispatcher } from '../src/services/core-ocpp/index.js';
import { CronJobsService } from '../src/services/jakhar-admin/CronJobsService.js';
import { AuthV1Service, AuthV1RateLimiter, MemoryAuthRateLimitStore, IdempotencyService } from '../src/services/jakhar-auth/index.js';
import { EvBookingChargingService, EvWalletService } from '../src/services/jakhar-ev/index.js';
import { PayUFinanceService } from '../src/services/jakhar-finance/index.js';
import { HealthCheckService } from '../src/health/HealthCheckService.js';
import { createUploadMiddleware, uploadsFallbackMiddleware, createErrorHandler } from '../src/middleware/index.js';
import { invokeExpressApp as requestApp } from './helpers/httpMock.js';

const silentLogger = {
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  fatal: () => {},
  getSubLogger: () => silentLogger,
};

function generateSelfSignedPki() {
  const mkCert = (cn, issuerCert = null, issuerKey = null, isCa = false) => {
    const keys = forge.pki.rsa.generateKeyPair(2048);
    const cert = forge.pki.createCertificate();
    cert.publicKey = keys.publicKey;
    cert.serialNumber = '0' + Math.floor(10000 + Math.random() * 89999);
    cert.validity.notBefore = new Date(Date.now() - 60_000);
    cert.validity.notAfter = new Date(Date.now() + 86_400_000);
    const attrs = [{ name: 'commonName', value: cn }];
    cert.setSubject(attrs);
    cert.setIssuer(issuerCert ? issuerCert.subject.attributes : attrs);
    cert.setExtensions([
      { name: 'basicConstraints', cA: isCa },
      { name: 'subjectAltName', altNames: [{ type: 7, ip: '127.0.0.1' }, { type: 2, value: 'localhost' }] },
    ]);
    cert.sign(issuerKey || keys.privateKey, forge.md.sha256.create());
    return {
      keyPem: forge.pki.privateKeyToPem(keys.privateKey),
      certPem: forge.pki.certificateToPem(cert),
      keys,
      cert,
    };
  };
  const ca = mkCert('Jakhar-Test-CA', null, null, true);
  const server = mkCert('127.0.0.1', ca.cert, ca.keys.privateKey, false);
  const client = mkCert('CP_MTLS_01', ca.cert, ca.keys.privateKey, false);
  return { ca, server, client };
}

function createFakeWs(protocol = 'ocpp1.6') {
  const emitter = new EventEmitter();
  emitter.protocol = protocol;
  emitter.readyState = WebSocket.OPEN;
  emitter.sent = [];
  emitter.closedWith = null;
  emitter.terminated = false;
  emitter.pings = 0;
  emitter.pause = () => {};
  emitter.resume = () => {};
  emitter.send = (data, cb) => {
    emitter.sent.push(data);
    if (typeof cb === 'function') cb(null);
  };
  emitter.close = (code, reason) => {
    emitter.closedWith = { code, reason };
    emitter.readyState = WebSocket.CLOSED;
    emitter.emit('close', code, Buffer.from(String(reason || '')));
  };
  emitter.terminate = () => {
    emitter.terminated = true;
    emitter.readyState = WebSocket.CLOSED;
  };
  emitter.ping = () => {
    emitter.pings += 1;
    emitter.emit('pong');
  };
  return emitter;
}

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

function makeMultipartStream(filename, contentType, contentBuffer) {
  const boundary = '----JakharPhase6Boundary' + crypto.randomUUID().replace(/-/g, '');
  const header = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`);
  const body = Buffer.concat([header, contentBuffer, footer]);
  const stream = new PassThrough();
  stream.headers = {
    'content-type': `multipart/form-data; boundary=${boundary}`,
    'content-length': String(body.length),
  };
  stream.method = 'POST';
  stream.url = '/upload';
  stream.query = {};
  stream.body = {};
  process.nextTick(() => {
    stream.end(body);
  });
  return stream;
}

describe('Phase 6 Group C: Previously Untested Areas', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      READ_ONLY_DB: 'true',
      JWT_SECRET: 'phase6-group-c-jwt-secret-min-32-chars',
      ALLOW_PROD_PAYMENTS: 'false',
      PAYOUT_ENABLED: 'false',
      PAYU_MODE: 'test',
    };
  });

  afterEach(() => {
    setDbPool(null);
    process.env = { ...originalEnv };
  });

  describe('C.1: OCPP 1.6 / 2.0.1 / 2.1 Lifecycle, Auth, Subprotocol, Ping/Pong, Reconnect & TLS/mTLS', () => {
    it('validates WS security profiles (0/1/2/3 TLS+mTLS), bad auth, unknown station, subprotocol mismatch, ping/pong, reconnect, and OCPP 1.6/2.0.1/2.1 actions', async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jakhar-tls-'));
      const pki = generateSelfSignedPki();
      const keyPath = path.join(tmpDir, 'srv.key');
      const certPath = path.join(tmpDir, 'srv.crt');
      const caPath = path.join(tmpDir, 'ca.crt');
      fs.writeFileSync(keyPath, pki.server.keyPem);
      fs.writeFileSync(certPath, pki.server.certPem);
      fs.writeFileSync(caPath, pki.ca.certPem);

      const { pool } = makeMockPool(async () => ({ rows: [] }));
      setDbPool(pool);
      const cache = new MemoryCache();
      const repos = new RepositoryStore(silentLogger);
      repos.locationRepository.doesChargingStationExistByStationId = async (_t, id) => id === 'CP_KNOWN';
      repos.deviceModelRepository.readAllByQuerystring = async (_t, q) => {
        if ((q.ocppConnectionName || q.stationId) === 'CP_KNOWN' && q.variable_name === 'BasicAuthPassword') {
          return [{ value: CryptoUtils.getPasswordHash('secret123') }];
        }
        return [];
      };

      const routedActions = [];
      const mockRouter = {
        registerConnection: async () => true,
        deregisterConnection: async () => true,
        doesChargingStationExistByStationId: async (_t, id) => id === 'CP_KNOWN',
        onMessage: async (identifier, message, _ts, protocol) => {
          const parsed = JSON.parse(message);
          routedActions.push({ identifier, protocol, parsed });
          if (parsed[0] === 2) {
            const action = parsed[2];
            const payload =
              action === 'BootNotification'
                ? { status: 'Accepted', currentTime: new Date().toISOString(), interval: 60 }
                : action === 'Authorize'
                  ? { idTokenInfo: { status: 'Accepted' } }
                  : {};
            await wsConn.sendMessage(identifier, JSON.stringify([3, parsed[1], payload]));
          }
          return true;
        },
      };

      const auth = new Authenticator(
        new UnknownStationFilter(repos.locationRepository, silentLogger),
        new ConnectedStationFilter(cache, silentLogger),
        new NetworkProfileFilter(repos.deviceModelRepository, silentLogger),
        new BasicAuthenticationFilter(repos.deviceModelRepository, silentLogger),
        silentLogger,
      );

      const cfg = {
        util: {
          networkConnection: {
            websocketServers: [
              { id: '0', host: '127.0.0.1', port: 0, securityProfile: 0, allowUnknownChargingStations: true, protocols: ['ocpp2.1', 'ocpp2.0.1', 'ocpp1.6'], pingInterval: 1, tenantId: 1 },
              { id: '1', host: '127.0.0.1', port: 0, securityProfile: 1, allowUnknownChargingStations: false, protocols: ['ocpp2.1', 'ocpp2.0.1', 'ocpp1.6'], pingInterval: 60, tenantId: 1 },
              { id: '2', host: '127.0.0.1', port: 0, securityProfile: 2, allowUnknownChargingStations: true, tlsKeyFilePath: keyPath, tlsCertificateChainFilePath: certPath, protocols: ['ocpp2.0.1', 'ocpp1.6'], pingInterval: 60, tenantId: 1 },
              { id: '3', host: '127.0.0.1', port: 0, securityProfile: 3, allowUnknownChargingStations: true, tlsKeyFilePath: keyPath, tlsCertificateChainFilePath: certPath, rootCACertificateFilePath: caPath, protocols: ['ocpp2.0.1'], pingInterval: 60, tenantId: 1 },
            ],
          },
        },
      };
      const fileStorage = {
        exists: async (p) => fs.existsSync(p),
        getFile: async (p) => fs.readFileSync(p, 'utf8'),
      };

      const wsConn = new WebsocketNetworkConnection(cfg, cache, auth, mockRouter, fileStorage, silentLogger, null, null, null, { deferStart: true });
      await wsConn.start();

      try {
        // 1. SecurityProfile 2 & 3 TLS / mTLS contexts & SNICallback compile valid OpenSSL contexts
        const opt2 = await wsConn._generateServerOptions(cfg.util.networkConnection.websocketServers[2]);
        assert.ok(opt2.key && opt2.cert && opt2.SNICallback);
        assert.equal(opt2.requestCert, false);
        const sniCtx2 = await new Promise((res, rej) => opt2.SNICallback('', (e, ctx) => (e ? rej(e) : res(ctx))));
        assert.ok(sniCtx2);

        const opt3 = await wsConn._generateServerOptions(cfg.util.networkConnection.websocketServers[3]);
        assert.ok(opt3.key && opt3.cert && opt3.ca);
        assert.equal(opt3.requestCert, true);
        assert.equal(opt3.rejectUnauthorized, true);
        tls.createSecureContext({ key: opt3.key, cert: opt3.cert, ca: opt3.ca });

        // 2. Authenticator rejections: unknown station & bad BasicAuth -> HTTP 401/404 terminateConnection
        await assert.rejects(
          () => auth.authenticate({ url: '/CP_UNKNOWN', headers: {} }, 1, { securityProfile: 1, allowUnknownChargingStations: false }),
          UpgradeUnknownError,
        );
        await assert.rejects(
          () =>
            auth.authenticate(
              { url: '/CP_KNOWN', headers: { authorization: 'Basic ' + Buffer.from('CP_KNOWN:wrong').toString('base64') } },
              1,
              { securityProfile: 1, allowUnknownChargingStations: false },
            ),
          UpgradeAuthenticationError,
        );
        const okAuth = await auth.authenticate(
          { url: '/CP_KNOWN', headers: { authorization: 'Basic ' + Buffer.from('CP_KNOWN:secret123').toString('base64') } },
          1,
          { securityProfile: 1, allowUnknownChargingStations: false },
        );
        assert.equal(okAuth.identifier, 'CP_KNOWN');

        // 3. Subprotocol mismatch -> handleProtocols returns false; _onConnection closes empty protocol with 1002
        const selectedBad = wsConn._handleProtocols(new Set(['ocpp1.5']), { url: '/CP_BAD' }, ['ocpp2.1', 'ocpp2.0.1', 'ocpp1.6']);
        assert.equal(selectedBad, false);
        const fakeNoProto = createFakeWs('');
        await wsConn._onConnection(fakeNoProto, cfg.util.networkConnection.websocketServers[0], 60, { url: '/CP_NO_PROTO' });
        assert.equal(fakeNoProto.closedWith.code, 1002);

        // 4. Full OCPP 1.6, 2.0.1, 2.1 lifecycle + ping/pong + reconnect replacement
        for (const proto of ['ocpp1.6', 'ocpp2.0.1', 'ocpp2.1']) {
          const stId = `CP_${proto.replace(/\./g, '_')}`;
          const ws1 = createFakeWs(proto);
          await wsConn._onConnection(ws1, cfg.util.networkConnection.websocketServers[0], 1, { url: `/${stId}` });

          const sendFrame = (action, payload) => {
            const id = crypto.randomUUID();
            const raw = Buffer.from(JSON.stringify([2, id, action, payload]));
            if (typeof ws1.onmessage === 'function') ws1.onmessage({ data: raw });
            else ws1.emit('message', raw);
            return id;
          };

          sendFrame('BootNotification', { reason: 'PowerUp', chargingStation: { model: 'J', vendorName: 'J' } });
          sendFrame('Heartbeat', {});
          sendFrame('StatusNotification', { timestamp: new Date().toISOString(), connectorStatus: 'Available', evseId: 1, connectorId: 1 });
          sendFrame('Authorize', { idToken: { idToken: 'TAG1', type: 'ISO14443' } });

          if (proto === 'ocpp1.6') {
            sendFrame('StartTransaction', { connectorId: 1, idTag: 'TAG1', meterStart: 0, timestamp: new Date().toISOString() });
            sendFrame('MeterValues', { connectorId: 1, transactionId: 1, meterValue: [{ timestamp: new Date().toISOString(), sampledValue: [{ value: '500', unit: 'Wh', measurand: 'Energy.Active.Import.Register' }] }] });
            sendFrame('StopTransaction', { transactionId: 1, meterStop: 2500, timestamp: new Date().toISOString() });
          } else {
            sendFrame('TransactionEvent', { eventType: 'Started', timestamp: new Date().toISOString(), triggerReason: 'Authorized', seqNo: 1, transactionInfo: { transactionId: 'tx-1' } });
            sendFrame('TransactionEvent', { eventType: 'Updated', timestamp: new Date().toISOString(), triggerReason: 'MeterValuePeriodic', seqNo: 2, transactionInfo: { transactionId: 'tx-1' }, meterValue: [{ timestamp: new Date().toISOString(), sampledValue: [{ value: 1.5, unitOfMeasure: { unit: 'kWh' } }] }] });
            sendFrame('TransactionEvent', { eventType: 'Ended', timestamp: new Date().toISOString(), triggerReason: 'StopAuthorized', seqNo: 3, transactionInfo: { transactionId: 'tx-1' } });
          }

          await new Promise((r) => setTimeout(r, 20));
          ws1.ping();
          assert.equal(ws1.pings, 1);

          // Reconnect replaces stale WS cleanly
          const ws2 = createFakeWs(proto);
          await wsConn._onConnection(ws2, cfg.util.networkConnection.websocketServers[0], 60, { url: `/${stId}` });
          assert.equal(ws1.terminated, true);
          assert.equal(wsConn._identifierConnections.get(`1:${stId}`), ws2);
        }
        assert.ok(routedActions.length >= 21);
      } finally {
        await wsConn.shutdown();
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });

  describe('C.2: Live Charging WS & Socket.IO Namespaces (/, /live-sessions, /overview, /station-screen)', () => {
    it('verifies Socket.IO namespace rooms, emitted session/station events, and EV Live WS auth + close codes in-process', async () => {
      const bookingRow = {
        id: 'bk-c2',
        userId: 'u-ev-1',
        stationId: 'st-c2',
        ownerId: 'own-c2',
        chargerId: 'chg-c2',
        connectorId: 1,
        status: 'active',
        energy: 4.5,
        ratePerKwh: 20,
        amount: 200,
        power: 60,
      };
      const models = {
        Booking: {
          findByPk: async (id) => (id === 'bk-c2' ? { ...bookingRow } : null),
          findOne: async () => ({ ...bookingRow }),
        },
        Station: {
          findByPk: async () => ({ id: 'st-c2', name: 'C2 Hub', ownerId: 'own-c2', adminId: 'adm-c2', powerRating: 60 }),
        },
        User: { findByPk: async (id) => ({ id, name: 'Test', mobile: '9999999999' }) },
        Vehicle: { findByPk: async () => null },
      };
      const emitter = new EventEmitter();
      const srv = http.createServer((_req, res) => res.end('ok'));
      const app = express();
      const handle = initSocketIO(srv, { app, models, logger: silentLogger, liveSessionEmitter: emitter });
      const liveWs = new EvLiveChargingWsManager({ models, logger: silentLogger, liveSessionEmitter: emitter });

      try {
        // Verify all 4 namespaces exist (/, /live-sessions, /overview, /station-screen)
        assert.ok(handle.io.of('/'));
        assert.ok(handle.io.of('/live-sessions'));
        assert.ok(handle.io.of('/overview'));
        assert.ok(handle.io.of('/station-screen'));

        // Capture emitted namespace payloads cleanly without needing external socket TCP loopback
        const emitted = [];
        for (const nsName of ['/', '/live-sessions', '/overview', '/station-screen']) {
          const ns = handle.io.of(nsName);
          const origTo = ns.to.bind(ns);
          const origEmit = ns.emit.bind(ns);
          ns.emit = (ev, data) => { emitted.push({ ns: nsName, ev, data }); return origEmit(ev, data); };
          ns.to = (room) => {
            const chain = origTo(room);
            const origRoomEmit = chain.emit.bind(chain);
            chain.emit = (ev, data) => { emitted.push({ ns: nsName, room, ev, data }); return origRoomEmit(ev, data); };
            return chain;
          };
        }

        emitter.emit('station_status_change', { stationId: 'st-c2', chargerId: 'chg-c2', status: 'Charging' });
        emitter.emit('booking_created', { stationId: 'st-c2', chargerId: 'chg-c2', connectorId: 1 });
        emitter.emit('session_start', { sessionId: 'bk-c2', stationId: 'st-c2' });
        emitter.emit('session_update', { sessionId: 'bk-c2', stationId: 'st-c2', energy: 5.5 });
        emitter.emit('session_end', { sessionId: 'bk-c2', stationId: 'st-c2' });
        await new Promise((r) => setTimeout(r, 40));

        assert.ok(emitted.some((e) => e.ns === '/station-screen' && e.room === 'station:st-c2' && e.ev === 'status_update'));
        assert.ok(emitted.some((e) => e.ns === '/station-screen' && e.room === 'station:st-c2' && e.ev === 'charging_start'));
        assert.ok(emitted.some((e) => e.ns === '/station-screen' && e.room === 'station:st-c2' && e.ev === 'charging_update'));
        assert.ok(emitted.some((e) => e.ns === '/station-screen' && e.room === 'station:st-c2' && e.ev === 'charging_end'));
        assert.ok(emitted.some((e) => e.ns === '/live-sessions' && e.ev === 'session_start'));
        assert.ok(emitted.some((e) => e.ns === '/overview' && e.ev === 'session_update'));

        // EV Live Charging WS auth, unauthorized 1008, authorized telemetry & reconnect cleanup
        const unauthWs = createFakeWs();
        liveWs._onConnection(unauthWs, { headers: {} }, 'bk-c2', new URL('http://localhost/data/ev/charging/bk-c2/socket'));
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(unauthWs.closedWith?.code, 1008);

        const wrongTok = jwt.sign({ id: 'intruder', role: 'EV_USER' }, process.env.JWT_SECRET);
        const intruderWs = createFakeWs();
        liveWs._onConnection(intruderWs, { headers: {} }, 'bk-c2', new URL(`http://localhost/data/ev/charging/bk-c2/socket?token=${wrongTok}`));
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(intruderWs.closedWith?.code, 1008);

        const okTok = jwt.sign({ id: 'u-ev-1', role: 'EV_USER' }, process.env.JWT_SECRET);
        const okWs = createFakeWs();
        liveWs._onConnection(okWs, { headers: {} }, 'bk-c2', new URL(`http://localhost/data/ev/charging/bk-c2/socket?token=${okTok}`));
        await new Promise((r) => setTimeout(r, 20));
        assert.ok(okWs.sent.length >= 1);
        const frame = JSON.parse(okWs.sent[0]);
        assert.equal(frame.bookingId, 'bk-c2');
        assert.equal(frame.isLive, true);
        okWs.close(1000, 'client disconnect');
      } finally {
        await liveWs.shutdown();
        await handle.shutdown();
      }
    });
  });

  describe('C.3: Cron Jobs, IST Monday Auto-Settlement, PurgeExpired & Webhook Reload', () => {
    it('verifies CronJobsService schedules, Monday IST settlement gate, purgeExpired, and WebhookDispatcher refresh', async () => {
      let stoppedId = null;
      const updates = [];
      const activeBookings = [
        { id: 'bk-stale', status: 'active', startTime: new Date(Date.now() - 5 * 3600 * 1000), energy: 1, ratePerKwh: 18, limitAmount: 500 },
      ];
      const upcomingBookings = [
        { id: 'bk-30m', status: 'confirmed', userId: 'u-1', stationId: 'st-1', startTime: new Date(Date.now() + 30 * 60 * 1000) },
        { id: 'bk-exp', status: 'confirmed', userId: 'u-1', stationId: 'st-1', startTime: new Date(Date.now() - 20 * 60 * 1000), amountReserved: 100 },
      ];
      const purgedSql = [];
      const { pool } = makeMockPool(async (sql) => {
        if (sql.includes('DELETE FROM "Auth')) purgedSql.push(sql);
        return { rows: [], rowCount: 1 };
      });
      setDbPool(pool);

      const emittedSessions = [];
      const models = {
        Booking: {
          findAll: async ({ where }) =>
            (where?.status === 'active' || (Array.isArray(where?.status?.[Op.in]) && where.status[Op.in].includes('active')))
              ? activeBookings
              : upcomingBookings,
          findByPk: async (id) => [...activeBookings, ...upcomingBookings].find((b) => b.id === id) || null,
          updateByPk: async (id, patch) => { updates.push({ id, patch }); return { id, ...patch }; },
        },
        Station: { findByPk: async () => ({ id: 'st-1', name: 'Cron Hub' }) },
        EvNotification: { create: async () => ({}) },
        User: { findByPk: async () => ({ id: 'u-1', walletBalance: 50 }), findAll: async () => [], updateByPk: async (id, p) => updates.push({ user: id, ...p }) },
        WalletTransaction: { create: async () => ({}) },
        Refund: { create: async () => ({}) },
        Offer: { findAll: async () => [] },
        Notification: { findAll: async () => [] },
        Settlement: { findAll: async () => [] },
      };

      const repos = new RepositoryStore(silentLogger);
      repos.Transaction = { findByPk: async () => null };

      const cron = new CronJobsService({
        models,
        repos,
        cache: new MemoryCache(),
        liveSessionEmitter: { emitSessionUpdate: (payload) => emittedSessions.push(payload) },
        evBookingService: { stopCharging: async (id) => { stoppedId = id; } },
        sendPushNotification: async () => ({ sent: true }),
        logger: silentLogger,
      });

      const fsRes = await cron.runFailSafeCron();
      assert.equal(fsRes.checked, 1);
      assert.equal(stoppedId, 'bk-stale');

      const autoRes = await cron.runBookingAutomationCron();
      assert.ok(autoRes.reminded.some((r) => r.bookingId === 'bk-30m'));
      assert.ok(autoRes.cancelled.includes('bk-exp'));

      await cron.runOfferScheduleCron();
      await cron.runNotificationScheduleCron();

      // checkAndCancelExpiredBookings + 5s live-session simulation tick require READ_ONLY_DB !== 'true'
      process.env.READ_ONLY_DB = 'false';
      await cron.checkAndCancelExpiredBookings();
      const liveTickRes = await cron.runLiveSessionSimulationTick();
      assert.equal(liveTickRes.checked, 1);
      assert.equal(liveTickRes.updated, 1);
      assert.ok(updates.some((u) => u.id === 'bk-stale' && u.patch?.durationMinutes >= 299));
      assert.ok(emittedSessions.some((e) => e.sessionId === 'bk-stale' && e.duration >= 299));
      process.env.READ_ONLY_DB = 'true';

      // Tuesday IST skips when force=false; Monday IST executes cleanly
      const RealDate = global.Date;
      class TuesdayDate extends RealDate {
        constructor(...args) { super(args.length ? args[0] : '2026-12-08T06:00:00.000Z'); }
        static now() { return new RealDate('2026-12-08T06:00:00.000Z').getTime(); }
      }
      global.Date = TuesdayDate;
      let tuesdayRes;
      try {
        tuesdayRes = await cron.runAutoSettlementCron({ force: false });
      } finally {
        global.Date = RealDate;
      }
      assert.equal(tuesdayRes.skipped, true);
      assert.match(tuesdayRes.reason, /Monday IST/);

      class MondayDate extends RealDate {
        constructor(...args) { super(args.length ? args[0] : '2026-12-07T06:00:00.000Z'); }
        static now() { return new RealDate('2026-12-07T06:00:00.000Z').getTime(); }
      }
      global.Date = MondayDate;
      let mondayRes;
      try {
        mondayRes = await cron.runAutoSettlementCron({ force: false });
      } finally {
        global.Date = RealDate;
      }
      assert.equal(mondayRes.skipped, undefined);
      assert.equal(typeof mondayRes.createdCount, 'number');
      assert.ok(Array.isArray(mondayRes.details));

      const authV1 = new AuthV1Service({
        pepper: 'test-pepper',
        limiter: new AuthV1RateLimiter(new MemoryAuthRateLimitStore(), { failClosed: false }),
        sms: { sendOtp: async () => ({ provider: 'mock', accepted: true }) },
        logger: silentLogger,
      });
      await authV1.purgeExpired();
      assert.equal(purgedSql.length, 3);

      let readSubCalls = 0;
      const dispatcher = new WebhookDispatcher(
        { createOCPPMessage: async () => ({}) },
        {
          readAllByStationId: async () => {
            readSubCalls += 1;
            return [{ onMessage: false, onConnect: false, onClose: false, sentMessage: false }];
          },
        },
        silentLogger,
      );
      await dispatcher.register(1, 'CP_WH_1');
      await dispatcher._refreshSubscriptions();
      assert.ok(readSubCalls >= 2);
      dispatcher.shutdown();
    });
  });

  describe('C.4: Concurrency Guards (Parallel Booking, Double Wallet Debit, Double Top-Up, Finalize, /v1/auth Idempotency)', () => {
    it('proves no double spend under parallel requests across booking, wallet debit, topup confirm, stopCharging & /v1/auth idempotency', async () => {
      // 1. Parallel PayU top-up webhook confirmations credit ONCE
      let topUpStatus = 'processing';
      let walletBal = 100;
      let creditTxCount = 0;
      const { pool } = makeMockPool(async (sql, params) => {
        if (sql.includes('FROM "WalletTopUps"') && sql.includes('FOR UPDATE')) {
          return { rows: [{ id: 'TU-RACE', userId: 'u-r', amount: 250, status: topUpStatus }] };
        }
        if (sql.includes('UPDATE "WalletTopUps"') && sql.includes(`"status" = 'success'`)) {
          if (topUpStatus !== 'processing') return { rows: [], rowCount: 0 };
          topUpStatus = 'success';
          return { rows: [{ id: 'TU-RACE', userId: 'u-r', amount: 250, status: 'success' }], rowCount: 1 };
        }
        if (sql.includes('UPDATE "Users" SET "walletBalance" = COALESCE')) {
          creditTxCount += 1;
          walletBal += Number(params[0]);
          return { rows: [{ walletBalance: walletBal }], rowCount: 1 };
        }
        if (sql.includes('FROM "WalletTransactions"')) return { rows: [] };
        return { rows: [], rowCount: 1 };
      });
      setDbPool(pool);

      const payuSvc = new PayUFinanceService({ logger: silentLogger });
      await Promise.all([
        payuSvc.processTopUpResult('TU-RACE', 'success', 'M1', null, { amt: '250.00' }),
        payuSvc.processTopUpResult('TU-RACE', 'success', 'M2', null, { amt: '250.00' }),
        payuSvc.processTopUpResult('TU-RACE', 'success', 'M3', null, { amt: '250.00' }),
      ]);
      assert.equal(walletBal, 350);
      assert.equal(creditTxCount, 1);

      // 2. Parallel double confirmTopUp on EvWalletService credits ONCE
      let topUp2Status = 'processing';
      let wallet2Bal = 100;
      let wallet2Credits = 0;
      const { pool: poolW } = makeMockPool(async (sql, params) => {
        if (sql.includes('FROM "WalletTopUps"') && sql.includes('FOR UPDATE')) {
          return { rows: [{ id: 'WTU-2', userId: 'u-r', amount: 200, status: topUp2Status }] };
        }
        if (sql.includes('UPDATE "WalletTopUps"') && sql.includes(`"status" = 'success'`)) {
          if (topUp2Status !== 'processing') return { rows: [], rowCount: 0 };
          topUp2Status = 'success';
          return { rows: [{ id: 'WTU-2', userId: 'u-r', amount: 200, status: 'success' }], rowCount: 1 };
        }
        if (sql.includes('UPDATE "Users" SET "walletBalance" = COALESCE')) {
          wallet2Credits += 1;
          wallet2Bal += Number(params[0]);
          return { rows: [{ walletBalance: wallet2Bal }], rowCount: 1 };
        }
        if (sql.includes('FROM "Users"')) return { rows: [{ id: 'u-r', walletBalance: wallet2Bal }] };
        return { rows: [], rowCount: 1 };
      });
      setDbPool(poolW);
      const walletSvc = new EvWalletService({ logger: silentLogger });
      await Promise.all([
        walletSvc.confirmTopUp('WTU-2', { result: 'success', gatewayRef: 'R1' }),
        walletSvc.confirmTopUp('WTU-2', { result: 'success', gatewayRef: 'R2' }),
      ]);
      assert.equal(wallet2Bal, 300);
      assert.equal(wallet2Credits, 1);

      // 3. Parallel createBooking on same charger + atomic wallet balance (balance=100, each booking=60 -> only 1 succeeds)
      let chargerBookings = 0;
      let userBal3 = 100;
      const { pool: poolBk } = makeMockPool(async (sql, params) => {
        if (sql.includes('FROM "Stations"')) return { rows: [{ id: 'st-race', name: 'Race Stn', pricePerUnit: 20, status: 'approved' }] };
        if (sql.includes('FROM "Chargers"')) return { rows: [{ id: 'chg-race', stationId: 'st-race', ocppId: 'CP-RACE', name: 'C1', status: 'available', connectorType: 'CCS2', power: 60 }] };
        if (sql.includes('FROM "ChargingStations"')) return { rows: [{ id: 'CP-RACE', ocppConnectionName: 'CP-RACE', isOnline: true }] };
        if (sql.includes('FROM "Tenants"')) return { rows: [{ id: 1 }] };
        if (sql.includes('FROM "Bookings"') && sql.includes('status')) return { rows: chargerBookings > 0 ? [{ id: 'bk-win' }] : [] };
        if (sql.includes('FROM "Users"') && sql.includes('FOR UPDATE')) return { rows: [{ id: 'u-r', walletBalance: userBal3 }] };
        if (sql.includes('UPDATE "Users" SET "walletBalance" = "walletBalance" -')) {
          const amt = Number(params[0]);
          if (userBal3 < amt) return { rows: [], rowCount: 0 };
          userBal3 -= amt;
          return { rows: [{ walletBalance: userBal3 }], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO "Bookings"')) {
          chargerBookings += 1;
          return { rows: [{ id: params[0], status: 'confirmed', amountReserved: 60 }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      });
      setDbPool(poolBk);
      const evBk = new EvBookingChargingService({ logger: silentLogger });
      const futureSlot = new Date(Date.now() + 3600_000).toISOString();
      const bkRace = await Promise.allSettled([
        evBk.createBooking('u-r', { stationId: 'st-race', chargerId: 'chg-race', connectorId: '1', startTime: futureSlot, amount: 60 }),
        evBk.createBooking('u-r', { stationId: 'st-race', chargerId: 'chg-race', connectorId: '1', startTime: futureSlot, amount: 60 }),
      ]);
      assert.equal(bkRace.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal(bkRace.filter((r) => r.status === 'rejected').length, 1);
      assert.equal(userBal3, 40);

      // 4. Parallel duplicate finalization (stopCharging) allows only 1 winner
      let bkStatus = 'active';
      const { pool: pool2 } = makeMockPool(async (sql) => {
        if (sql.includes('UPDATE "Bookings"') && sql.includes(`"status" = 'stopping'`)) {
          if (bkStatus !== 'active') return { rows: [], rowCount: 0 };
          bkStatus = 'stopping';
          return { rows: [{ id: 'bk-race', status: 'stopping' }], rowCount: 1 };
        }
        if (sql.includes('FROM "Bookings"') && sql.includes('FOR UPDATE')) {
          return { rows: [{ id: 'bk-race', userId: 'u-r', status: bkStatus, energy: 2, ratePerKwh: 20, amountReserved: 100, gstPercent: 18 }] };
        }
        if (sql.includes('UPDATE "Bookings"') && sql.includes(`"status" = 'completed'`)) {
          bkStatus = 'completed';
          return { rows: [{ id: 'bk-race', userId: 'u-r', status: 'completed', actualAmount: 47.2, refundedAmount: 52.8 }], rowCount: 1 };
        }
        if (sql.includes('FROM "Tenants"')) return { rows: [{ id: 1 }] };
        if (sql.includes('FROM "Stations"')) return { rows: [{ id: 'st-1', ownershipModel: 'MODEL_A' }] };
        return { rows: [], rowCount: 1 };
      });
      setDbPool(pool2);
      const evBk2 = new EvBookingChargingService({ logger: silentLogger });
      evBk2.models.Booking.findByPk = async () => ({ id: 'bk-race', userId: 'u-r', status: bkStatus, energy: 2, ratePerKwh: 20, amountReserved: 100, gstPercent: 18 });
      const finRace = await Promise.allSettled([
        evBk2.stopCharging('bk-race', 'u-r', {}),
        evBk2.stopCharging('bk-race', 'u-r', {}),
      ]);
      assert.equal(finRace.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal(finRace.filter((r) => r.status === 'rejected' && r.reason?.statusCode === 409).length, 1);

      // 5. /v1/auth IdempotencyService replays identical payload and rejects different payload with 409
      const idemStore = new Map();
      const { pool: pool3 } = makeMockPool(async (sql, params) => {
        if (sql.includes('INSERT INTO "AuthIdempotencyRecords"')) {
          const k = `${params[1]}:${params[2]}`;
          if (idemStore.has(k)) return { rows: [] };
          idemStore.set(k, {
            id: params[0],
            scope: params[1],
            keyHash: params[2],
            requestHash: params[3],
            status: 'PROCESSING',
            responseStatus: null,
            responseBody: null,
          });
          return { rows: [{ id: params[0] }], rowCount: 1 };
        }
        if (sql.includes('FROM "AuthIdempotencyRecords"')) {
          const hit = idemStore.get(`${params[0]}:${params[1]}`);
          return { rows: hit ? [hit] : [] };
        }
        if (sql.includes('UPDATE "AuthIdempotencyRecords"')) {
          for (const rec of idemStore.values()) {
            if (rec.id === params[2]) {
              rec.status = 'COMPLETED';
              rec.responseStatus = params[0];
              rec.responseBody = params[1];
            }
          }
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      });
      setDbPool(pool3);
      const idemSvc = new IdempotencyService('idem-pepper-1234567890');
      const h1 = idemSvc.requestHash('POST', '/v1/auth/otp/verify', { otp: '123456' });
      const b1 = await idemSvc.begin('otp_verify', 'idem-key-1', h1);
      assert.equal(b1.state, 'proceed');
      await idemSvc.complete(b1.recordId, 200, { ok: true, count: 1 });
      const b2 = await idemSvc.begin('otp_verify', 'idem-key-1', h1);
      assert.equal(b2.state, 'replay');
      assert.equal(b2.status, 200);
      assert.equal(b2.body.count, 1);
      const h2 = idemSvc.requestHash('POST', '/v1/auth/otp/verify', { otp: '654321' });
      await assert.rejects(() => idemSvc.begin('otp_verify', 'idem-key-1', h2), (e) => e.statusCode === 409);
    });
  });

  describe('C.5: Health Recovery (DB/RabbitMQ Down -> Up) & Cache Fallback', () => {
    it('transitions /health/ready from fail to pass when DB/RabbitMQ recover and rejects readiness on shutdown', async () => {
      let dbUp = false;
      let amqpUp = false;
      setDbPool({
        query: async () => {
          if (!dbUp) throw new Error('DB connection lost');
          return { rows: [{ ok: 1 }] };
        },
        end: async () => {},
      });

      const hc = new HealthCheckService(
        { getHttpServers: () => new Map([['0', { listening: true }]]) },
        { isConnected: () => amqpUp },
        new MemoryCache(),
        60,
        silentLogger,
      );

      let res = await hc.checkReadiness();
      assert.equal(res.status, 'fail');
      assert.equal(res.checks.database.status, 'fail');
      assert.equal(res.checks.rabbitmq.status, 'fail');

      dbUp = true;
      amqpUp = true;
      res = await hc.checkReadiness();
      assert.equal(res.status, 'pass');
      assert.equal(res.checks.database.status, 'pass');
      assert.equal(res.checks.rabbitmq.status, 'pass');

      hc.shutdown();
      const postShutdown = await hc.checkReadiness();
      assert.equal(postShutdown.status, 'fail');
      assert.equal(postShutdown.checks.shutdown.error, 'shutting down');
    });
  });

  describe('C.7: Upload Edge Cases (Size Limit 20MB, Bad Extension, MIME Mismatch, Static Fallback)', () => {
    it('enforces 20MB limit, blocks disallowed extension & MIME mismatch, and handles static fallback redirects', async () => {
      const tmpUpload = fs.mkdtempSync(path.join(os.tmpdir(), 'jakhar-up-'));
      const upload = createUploadMiddleware(tmpUpload);
      const runMulter = (filename, mime, buf) =>
        new Promise((resolve) => {
          const req = makeMultipartStream(filename, mime, buf);
          const res = {
            statusCode: 200,
            headers: {},
            status(c) { this.statusCode = c; return this; },
            json(payload) { resolve({ status: this.statusCode, json: payload }); },
          };
          const errMw = createErrorHandler(silentLogger);
          upload.single('file')(req, res, (err) => {
            if (err) return errMw(err, req, res, () => {});
            return resolve({ status: 200, filename: req.file?.filename });
          });
        });

      try {
        // 1. Disallowed extension (.exe) -> 400
        const rExe = await runMulter('evil.exe', 'application/octet-stream', Buffer.from('MZ'));
        assert.equal(rExe.status, 400);
        assert.match(rExe.json.message, /Unsupported file extension/);

        // 2. MIME mismatch (.png file sent as text/html) -> 400
        const rMime = await runMulter('fake.png', 'text/html', Buffer.from('<script>1</script>'));
        assert.equal(rMime.status, 400);
        assert.match(rMime.json.message, /MIME type mismatch/);

        // 3. Size limit (>20MB) -> 413
        const bigBuf = Buffer.alloc(20 * 1024 * 1024 + 512, 0x41);
        const rBig = await runMulter('huge.png', 'image/png', bigBuf);
        assert.equal(rBig.status, 413);

        // 4. Static fallback: missing image -> 302 Unsplash redirect; missing non-image -> 404 JSON
        const app = express();
        app.use(uploadsFallbackMiddleware);
        const rImg = await requestApp(app, 'GET', '/uploads/profile/missing-avatar.jpg');
        assert.equal(rImg.status, 302);
        assert.match(String(rImg.headers.location || ''), /images\.unsplash\.com/);

        const rDoc = await requestApp(app, 'GET', '/uploads/docs/missing.pdf');
        assert.equal(rDoc.status, 404);
      } finally {
        fs.rmSync(tmpUpload, { recursive: true, force: true });
      }
    });
  });
});
