import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import forge from 'node-forge';
import express from 'express';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { WebSocket } from 'ws';
import { AppLogger } from '../src/common/utils/logger.js';
import { OCPPVersion, createDefaultConfig, defineConfig, loadBootstrapConfig } from '../src/common/config/index.js';
import { createAuthMiddleware } from '../src/common/middleware/authMiddleware.js';
import { createOcppRouter } from '../src/ocpp/routes/ocpp.routes.js';
import {
  Authenticator,
  BasicAuthenticationFilter,
  ConnectedStationFilter,
  NetworkProfileFilter,
  UnknownStationFilter,
} from '../src/ocpp/transport/authenticator.js';
import { WebsocketNetworkConnection } from '../src/ocpp/transport/WebsocketNetworkConnection.js';
import { resetFaultDetectorStateForTests } from '../src/ocpp/utils/chargerFaultDetector.js';
import { CitrineExpressServer } from '../src/server.js';
import {
  cleanupTempRabbitVhost,
  cloneTempDatabase,
  dropTempDatabase,
  resolveDbConnection,
  setupTempRabbitVhost,
  skipIfCiOnly,
} from '../tools/cloneTempDb.mjs';

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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
    async updateExpiration() { return true; },
  };
}

function makeWsConfig(port, overrides = {}) {
  return {
    id: overrides.id || `ws-${port}`,
    host: '127.0.0.1',
    port,
    pingInterval: overrides.pingInterval ?? 60,
    protocols: overrides.protocols || [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP1_6],
    securityProfile: overrides.securityProfile ?? 0,
    allowUnknownChargingStations: overrides.allowUnknownChargingStations ?? true,
    ignoreAuthenticationHeaders: overrides.ignoreAuthenticationHeaders ?? false,
    tenantId: overrides.tenantId ?? 1,
    dynamicTenantResolution: overrides.dynamicTenantResolution ?? false,
    ...overrides,
  };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
    s.on('error', reject);
  });
}

function generateSelfSignedCert(tmpDir) {
  const keyPath = path.join(tmpDir, 'srv.key');
  const certPath = path.join(tmpDir, 'srv.crt');
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 60_000);
  cert.validity.notAfter = new Date(Date.now() + 86_400_000);
  const attrs = [{ name: 'commonName', value: '127.0.0.1' }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  fs.writeFileSync(keyPath, forge.pki.privateKeyToPem(keys.privateKey));
  fs.writeFileSync(certPath, forge.pki.certificateToPem(cert));
  return { keyPath, certPath };
}

describe('logging charger disconnect reasons, rejections, reconnects, and flapping (Phase 10 Item 0)', () => {
  it('logs rich disconnect reason lines for clean close, abrupt kill, network error, ping timeout, duplicate replace, server shutdown, and admin forced disconnect', async () => {
    resetFaultDetectorStateForTests();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-disc-'));
    const prevThreshold = process.env.LOG_FLAP_THRESHOLD;
    const prevWindow = process.env.LOG_FLAP_WINDOW_MIN;
    process.env.LOG_FLAP_THRESHOLD = '3';
    process.env.LOG_FLAP_WINDOW_MIN = '5';

    const logger = new AppLogger({ logDir: tmpDir, dedupeWindowSec: 0 });
    const cache = makeMemoryCache();
    const port = await freePort();
    const routerMock = {
      onMessageCalls: [],
      async registerConnection() { return true; },
      async deregisterConnection() { return true; },
      onMessage(id, msg, ts, proto) {
        this.onMessageCalls.push({ id, msg, ts, proto });
      },
      async doesChargingStationExistByStationId(_t, id) {
        return ['CP-DISC-1', 'CP-PING', 'CP-DUP', 'CP-ADMIN', 'CP-SHUT', 'CP-FLAP'].includes(id);
      },
    };

    const netConn = new WebsocketNetworkConnection(
      { util: { networkConnection: { websocketServers: [makeWsConfig(port, { pingInterval: 60 })] } } },
      cache,
      null,
      routerMock,
      null,
      logger,
      routerMock.doesChargingStationExistByStationId,
      null,
      null,
      { deferStart: true },
    );
    await netConn.start();

    try {
      // 1. Clean close (1000) after sending BootNotification + Heartbeat
      const wsClean = new WebSocket(`ws://127.0.0.1:${port}/CP-DISC-1`, 'ocpp1.6');
      await new Promise((r) => wsClean.once('open', r));
      wsClean.send(JSON.stringify([2, 'm-boot-1', 'BootNotification', { chargePointVendor: 'V', chargePointModel: 'M' }]));
      wsClean.send(JSON.stringify([2, 'm-hb-1', 'Heartbeat', {}]));
      await new Promise((r) => setTimeout(r, 40));
      const closedCleanP = new Promise((r) => wsClean.once('close', r));
      wsClean.close(1000, 'Planned maintenance');
      await closedCleanP;
      await new Promise((r) => setTimeout(r, 30));

      // 2. Abrupt socket kill (1006) + reconnect metrics
      const wsAbrupt = new WebSocket(`ws://127.0.0.1:${port}/CP-DISC-1`, 'ocpp1.6');
      await new Promise((r) => wsAbrupt.once('open', r));
      wsAbrupt.send(JSON.stringify([2, 'm-stat-1', 'StatusNotification', { connectorId: 1, errorCode: 'NoError', status: 'Available' }]));
      await new Promise((r) => setTimeout(r, 40));
      const closedAbruptP = new Promise((r) => wsAbrupt.once('close', r));
      wsAbrupt._socket.destroy();
      await closedAbruptP;
      await new Promise((r) => setTimeout(r, 40));

      // 3. Network error (ECONNRESET)
      const wsNetErr = new WebSocket(`ws://127.0.0.1:${port}/CP-DISC-1`, 'ocpp1.6');
      await new Promise((r) => wsNetErr.once('open', r));
      await new Promise((r) => setTimeout(r, 30));
      const srvWs = netConn._identifierConnections.get('1:CP-DISC-1');
      assert.ok(srvWs);
      const netErrClosedP = new Promise((r) => wsNetErr.once('close', r));
      const fakeErr = Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
      srvWs.emit('error', fakeErr);
      await netErrClosedP;
      await new Promise((r) => setTimeout(r, 40));

      // 4. Duplicate connection replacing stale socket handle
      const wsDup1 = new WebSocket(`ws://127.0.0.1:${port}/CP-DUP`, 'ocpp1.6');
      await new Promise((r) => wsDup1.once('open', r));
      await new Promise((r) => setTimeout(r, 30));
      // Simulate stale socket replacement by clearing Connections cache entry (e.g. expired TTL) then connecting again
      await cache.remove('1:CP-DUP', 'Connections');
      const dup1Closed = new Promise((r) => wsDup1.once('close', r));
      const wsDup2 = new WebSocket(`ws://127.0.0.1:${port}/CP-DUP`, 'ocpp1.6');
      await new Promise((r) => wsDup2.once('open', r));
      await dup1Closed;
      await new Promise((r) => setTimeout(r, 30));
      wsDup2.close(1000, 'done');
      await new Promise((r) => wsDup2.once('close', r));

      // 5. Admin forced disconnect via DELETE /data/ocpprouter/connection with JWT userId
      const wsAdmin = new WebSocket(`ws://127.0.0.1:${port}/CP-ADMIN`, 'ocpp1.6');
      await new Promise((r) => wsAdmin.once('open', r));
      await new Promise((r) => setTimeout(r, 30));
      const app = express();
      app.use(express.json());
      const jwtSecret = 'test-secret-admin-disc-minimum-32-chars';
      const origJwt = process.env.JWT_SECRET;
      process.env.JWT_SECRET = jwtSecret;
      app.use(createAuthMiddleware({ systemConfig: {}, rbacLoader: { getRequiredRoles: () => [] }, logger }));
      app.use('/', createOcppRouter({ networkConnection: netConn, ocppModules: {}, repositories: {}, systemConfig: {} }));
      const adminToken = jwt.sign({ id: 'local-ADM-77', role: 'SUPER_ADMIN' }, jwtSecret);
      const httpSrv = app.listen(0, '127.0.0.1');
      await new Promise((r) => httpSrv.once('listening', r));
      const httpPort = httpSrv.address().port;
      const adminClosedP = new Promise((r) => wsAdmin.once('close', r));
      const delRes = await fetch(`http://127.0.0.1:${httpPort}/data/ocpprouter/connection?ocppConnectionName=CP-ADMIN&tenantId=1`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(delRes.status, 200);
      await adminClosedP;
      httpSrv.closeIdleConnections?.();
      httpSrv.closeAllConnections?.();
      await new Promise((resolve) => httpSrv.close(resolve));
      if (origJwt === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = origJwt;

      // 6. Flapping: 4 abrupt disconnects (> LOG_FLAP_THRESHOLD=3) -> CHARGER_FLAPPING fault
      for (let i = 0; i < 4; i++) {
        const wsF = new WebSocket(`ws://127.0.0.1:${port}/CP-FLAP`, 'ocpp1.6');
        await new Promise((r) => wsF.once('open', r));
        await new Promise((r) => setTimeout(r, 20));
        const cp = new Promise((r) => wsF.once('close', r));
        wsF._socket.destroy();
        await cp;
        await new Promise((r) => setTimeout(r, 20));
      }

      // 7. Ping-pong timeout on short pingInterval server
      const pingPort = await freePort();
      const netConnPing = new WebsocketNetworkConnection(
        { util: { networkConnection: { websocketServers: [makeWsConfig(pingPort, { id: 'ws-ping', pingInterval: 0.08 })] } } },
        cache,
        null,
        routerMock,
        null,
        logger,
        routerMock.doesChargingStationExistByStationId,
        null,
        null,
        { deferStart: true },
      );
      await netConnPing.start();
      try {
        const sock = net.connect(pingPort, '127.0.0.1');
        sock.resume();
        sock.on('error', () => {});
        await new Promise((r) => sock.once('connect', r));
        const key = Buffer.from('pingtest12345678').toString('base64');
        sock.write(
          `GET /CP-PING HTTP/1.1\r\nHost: 127.0.0.1:${pingPort}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Protocol: ocpp1.6\r\n\r\n`,
        );
        // Raw TCP socket never responds with Pong -> triggers server pong timeout
        await Promise.race([
          new Promise((r) => sock.once('close', r)),
          new Promise((r) => setTimeout(r, 2000)),
        ]);
        sock.destroy();
        await new Promise((r) => setTimeout(r, 40));
      } finally {
        await netConnPing.shutdown();
      }

      // 8. Server shutdown with an active idle charger (CP-SHUT)
      const wsShut = new WebSocket(`ws://127.0.0.1:${port}/CP-SHUT`, 'ocpp1.6');
      await new Promise((r) => wsShut.once('open', r));
      await new Promise((r) => setTimeout(r, 30));
      await netConn.shutdown();
      wsShut.terminate();

      await logger.flush();

      const d = todayStr();
      const discConn = fs.readFileSync(path.join(tmpDir, 'chargers', 'CP-DISC-1', `connection-${d}.log`), 'utf8');
      assert.match(discConn, /who="charger"/);
      assert.match(discConn, /code=1000 \(normal closure\)/);
      assert.match(discConn, /reason="Planned maintenance"/);
      assert.match(discConn, /connectedFor=\d+/);
      assert.match(discConn, /lastMsg=.*Heartbeat/);
      assert.match(discConn, /lastHeartbeat=/);
      assert.match(discConn, /remoteIp=127\.0\.0\.1/);
      assert.match(discConn, /protocol=ocpp1\.6/);
      assert.match(discConn, /securityProfile=0/);
      assert.match(discConn, /tenant=1/);
      assert.match(discConn, /code=1006 \(abnormal closure, no close frame, likely network or power loss\)/);
      assert.match(discConn, /reconnected=true offlineFor=\d+s reconnects1h=/);
      assert.match(discConn, /who="network error \(ECONNRESET\)"/);

      const dupConn = fs.readFileSync(path.join(tmpDir, 'chargers', 'CP-DUP', `connection-${d}.log`), 'utf8');
      assert.match(dupConn, /who="replaced by a newer connection from the same charger"/);

      const adminConn = fs.readFileSync(path.join(tmpDir, 'chargers', 'CP-ADMIN', `connection-${d}.log`), 'utf8');
      assert.match(adminConn, /who="admin\/API forced disconnect \(userId=local-ADM-77\)"/);
      assert.match(adminConn, /reason="Disconnected by admin request"/);

      const pingConn = fs.readFileSync(path.join(tmpDir, 'chargers', 'CP-PING', `connection-${d}.log`), 'utf8');
      assert.match(pingConn, /who="ping-pong timeout"/);

      const shutConn = fs.readFileSync(path.join(tmpDir, 'chargers', 'CP-SHUT', `connection-${d}.log`), 'utf8');
      assert.match(shutConn, /who="server shutdown"/);
      assert.match(shutConn, /code=1001 \(endpoint going away/);

      const combinedFaults = fs.readFileSync(path.join(tmpDir, 'chargers', '_faults.log'), 'utf8');
      assert.match(combinedFaults, /CP-DISC-1.*1006/);
      assert.match(combinedFaults, /CP-DISC-1.*ECONNRESET/);
      assert.match(combinedFaults, /CP-DUP.*DUPLICATE_CONNECTION_REPLACED/);
      assert.match(combinedFaults, /CP-PING.*PING_PONG_TIMEOUT/);
      assert.match(combinedFaults, /charger=CP-FLAP.*code=CHARGER_FLAPPING/);
      assert.doesNotMatch(combinedFaults, /code=1000.*Planned maintenance/);
      assert.doesNotMatch(combinedFaults, /CP-SHUT/);
    } finally {
      await netConn.shutdown().catch(() => {});
      if (prevThreshold === undefined) delete process.env.LOG_FLAP_THRESHOLD;
      else process.env.LOG_FLAP_THRESHOLD = prevThreshold;
      if (prevWindow === undefined) delete process.env.LOG_FLAP_WINDOW_MIN;
      else process.env.LOG_FLAP_WINDOW_MIN = prevWindow;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('logs rejected connection attempts to charger connection.log when known and _rejected.log when unknown or TLS failed', async () => {
    resetFaultDetectorStateForTests();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-rej-'));
    const logger = new AppLogger({ logDir: tmpDir, dedupeWindowSec: 0 });
    const cache = makeMemoryCache();
    await cache.set(`ws-ten:badseg`, '1', 'TenantPathMapping');

    const locRepo = {
      async doesChargingStationExistByStationId(_t, id) {
        return id === 'KNOWN-CP-1';
      },
    };
    const devRepo = {
      async readAllByQuerystring(_t, q) {
        if (q.variable_name === 'BasicAuthPassword' && q.ocppConnectionName === 'KNOWN-CP-1') {
          const { CryptoUtils } = await import('../src/common/utils/crypto.js');
          return [{ value: CryptoUtils.getPasswordHash('goodpass123') }];
        }
        return [];
      },
    };
    const auth = new Authenticator(
      new UnknownStationFilter(locRepo, logger),
      new ConnectedStationFilter(cache, logger),
      new NetworkProfileFilter(devRepo, logger),
      new BasicAuthenticationFilter(devRepo, logger),
      logger,
    );

    const pAuth = await freePort();
    const pSub = await freePort();
    const pTenant = await freePort();
    const pTls = await freePort();
    const { keyPath, certPath } = generateSelfSignedCert(tmpDir);

    const netConn = new WebsocketNetworkConnection(
      {
        util: {
          networkConnection: {
            websocketServers: [
              makeWsConfig(pAuth, { id: 'ws-auth', securityProfile: 1, allowUnknownChargingStations: false }),
              makeWsConfig(pSub, { id: 'ws-sub', securityProfile: 0, protocols: [OCPPVersion.OCPP2_0_1], forceProtocol: OCPPVersion.OCPP2_0_1, allowUnknownChargingStations: true }),
              makeWsConfig(pTenant, { id: 'ws-ten', securityProfile: 0, tenantId: undefined, dynamicTenantResolution: true, tenantPathMapping: { validseg: 1 }, allowUnknownChargingStations: true }),
              makeWsConfig(pTls, { id: 'ws-tls', securityProfile: 2, tlsKeyFilePath: keyPath, tlsCertificateChainFilePath: certPath, allowUnknownChargingStations: true }),
            ],
          },
        },
      },
      cache,
      auth,
      { async registerConnection() { return true; }, async deregisterConnection() { return true; } },
      { async getFile(p) { return fs.readFileSync(p); } },
      logger,
      locRepo.doesChargingStationExistByStationId,
      null,
      null,
      { deferStart: true },
    );
    await netConn.start();

    try {
      // 1. Unknown station -> MUST go to chargers/_rejected.log and MUST NOT create chargers/UNKNOWN_SCANNER_XYZ
      await new Promise((resolve) => {
        const wsU = new WebSocket(`ws://127.0.0.1:${pAuth}/UNKNOWN_SCANNER_XYZ`, 'ocpp1.6');
        wsU.once('error', () => resolve());
        wsU.once('unexpected-response', (_req, res) => { res?.resume?.(); wsU.terminate(); resolve(); });
      });

      // 2. Known station + bad BasicAuth password -> chargers/KNOWN-CP-1/connection.log
      await new Promise((resolve) => {
        const basic = Buffer.from('KNOWN-CP-1:wrongpass').toString('base64');
        const wsB = new WebSocket(`ws://127.0.0.1:${pAuth}/KNOWN-CP-1`, 'ocpp1.6', {
          headers: { Authorization: `Basic ${basic}` },
        });
        wsB.once('error', () => resolve());
        wsB.once('unexpected-response', (_req, res) => { res?.resume?.(); wsB.terminate(); resolve(); });
      });

      // 3. Duplicate connection rejection via ConnectedStationFilter (valid KNOWN-CP-1)
      const okBasic = Buffer.from('KNOWN-CP-1:goodpass123').toString('base64');
      const wsGood = new WebSocket(`ws://127.0.0.1:${pAuth}/KNOWN-CP-1`, 'ocpp1.6', {
        headers: { Authorization: `Basic ${okBasic}` },
      });
      await new Promise((r) => wsGood.once('open', r));
      await new Promise((resolve) => {
        const wsDupRej = new WebSocket(`ws://127.0.0.1:${pAuth}/KNOWN-CP-1`, 'ocpp1.6', {
          headers: { Authorization: `Basic ${okBasic}` },
        });
        wsDupRej.once('error', () => resolve());
        wsDupRej.once('unexpected-response', (_req, res) => { res?.resume?.(); wsDupRej.terminate(); resolve(); });
      });
      wsGood.close(1000, 'done');
      await new Promise((r) => wsGood.once('close', r));

      // 4. Wrong subprotocol (request ocpp1.6 against forced 2.0.1)
      await new Promise((resolve) => {
        const wsS = new WebSocket(`ws://127.0.0.1:${pSub}/KNOWN-CP-1`, 'ocpp1.6');
        wsS.once('error', () => resolve());
        wsS.once('unexpected-response', (_req, res) => { res?.resume?.(); wsS.terminate(); resolve(); });
        wsS.once('close', () => resolve());
      });

      // 5. Tenant mismatch
      await new Promise((resolve) => {
        const wsT = new WebSocket(`ws://127.0.0.1:${pTenant}/unknownseg/STRANGER_TEN`, 'ocpp1.6');
        wsT.once('error', () => resolve());
        wsT.once('unexpected-response', (_req, res) => { res?.resume?.(); wsT.terminate(); resolve(); });
      });

      // 6. TLS handshake error (send plaintext HTTP bytes to wss port -> tlsClientError)
      await new Promise((resolve) => {
        const rawSock = net.connect(pTls, '127.0.0.1', () => {
          rawSock.write('GET /CP1 HTTP/1.1\r\n\r\n');
        });
        rawSock.resume();
        rawSock.once('close', () => resolve());
        rawSock.once('error', () => resolve());
        setTimeout(() => { rawSock.destroy(); resolve(); }, 1000).unref();
      });

      await new Promise((r) => setTimeout(r, 80));
      await logger.flush();

      const d = todayStr();
      assert.equal(fs.existsSync(path.join(tmpDir, 'chargers', 'UNKNOWN_SCANNER_XYZ')), false, 'Unknown station must not create a per-charger directory');
      const rejectedLog = fs.readFileSync(path.join(tmpDir, 'chargers', '_rejected.log'), 'utf8');
      assert.match(rejectedLog, /UNKNOWN_SCANNER_XYZ.*Unknown identifier/);
      assert.match(rejectedLog, /STRANGER_TEN.*no valid tenant path/);
      assert.match(rejectedLog, /TLS handshake error/);

      const knownConn = fs.readFileSync(path.join(tmpDir, 'chargers', 'KNOWN-CP-1', `connection-${d}.log`), 'utf8');
      assert.match(knownConn, /Connection rejected.*Unauthorized KNOWN-CP-1/);
      assert.match(knownConn, /Connection rejected.*already connected identifier 1:KNOWN-CP-1/);
      assert.match(knownConn, /Connection rejected.*Protocol mismatch/);
    } finally {
      await netConn.shutdown().catch(() => {});
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('logs active txId/bookingId/userId and next action on unexpected disconnect and prevTx state on reconnect against disposable PG clone', async (t) => {
    resetFaultDetectorStateForTests();
    const cfg = resolveDbConnection();
    const ts = String(Date.now()).slice(-6);
    const tempDb = `jakhar_disc_tx_${ts}`;
    const tempVhost = `disc_tx_${ts}`;

    try {
      cloneTempDatabase({ tempDb, sourceDb: cfg.sourceDb || 'jakhar_ev_new', ...cfg });
    } catch (err) {
      skipIfCiOnly(t, `requires local ${cfg.sourceDb || 'jakhar_ev_new'} DB`, err);
      return;
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-disc-db-'));
    const logger = new AppLogger({ logDir: tmpDir, dedupeWindowSec: 0 });
    let server = null;
    let pool = null;
    let ws = null;
    let wsRe = null;
    try {
      await setupTempRabbitVhost(cfg.amqpUrl, tempVhost);
      const parsedAmqp = new URL(cfg.amqpUrl);
      const vhostUrl = `${parsedAmqp.protocol}//${parsedAmqp.username}:${parsedAmqp.password}@${parsedAmqp.host}/${tempVhost}`;
      const httpPort = await freePort();
      const wsPort0 = await freePort();
      const wsPort1 = await freePort();

      const bootstrapConfig = loadBootstrapConfig(process.env);
      bootstrapConfig.database.host = cfg.host;
      bootstrapConfig.database.port = cfg.port;
      bootstrapConfig.database.database = tempDb;
      bootstrapConfig.database.username = cfg.user;
      bootstrapConfig.database.password = cfg.password;

      const workerEnv = {
        ...process.env,
        HOST: '127.0.0.1',
        PORT: String(httpPort),
        WS_PORT_0: String(wsPort0),
        WS_PORT_1: String(wsPort1),
        AMQP_URL: vhostUrl,
        AMQP_EXCHANGE: `disc_tx_ex_${ts}`,
        JWT_SECRET: cfg.merged.JWT_SECRET || 'disc-tx-test-secret-minimum-32-chars',
        SAFE_TEST_MODE: 'true',
        READ_ONLY_DB: 'false',
        LOG_DIR: tmpDir,
        LOG_DEDUPE_WINDOW_SEC: '0',
      };
      const rawSys = createDefaultConfig(workerEnv);
      for (const s of rawSys.util.networkConnection.websocketServers) s.host = '127.0.0.1';
      const systemConfig = defineConfig(rawSys, workerEnv);

      server = new CitrineExpressServer({
        bootstrapConfig,
        systemConfig,
        logger,
        startCrons: false,
        exitOnSignal: false,
        registerSignals: false,
        runStartupTasks: false,
      });
      await server.start();

      pool = new pg.Pool({ host: cfg.host, port: cfg.port, database: tempDb, user: cfg.user, password: cfg.password });
      const evUser = (await pool.query(`SELECT id FROM "Users" WHERE role = 'EV_USER' OR role = 'USER' LIMIT 1`)).rows[0]
        || (await pool.query(`SELECT id FROM "Users" LIMIT 1`)).rows[0];
      const bookingId = 'bk-disc-test-001';
      const txId = '991100';
      await pool.query(
        `INSERT INTO "Transactions" ("tenantId","ocppConnectionName","transactionId","isActive","createdAt","updatedAt")
         VALUES (1,'CP001',$1,true,NOW(),NOW()) ON CONFLICT DO NOTHING`,
        [txId],
      );
      await pool.query(
        `INSERT INTO "Bookings" (id,"userId","stationId","chargerId",status,"createdAt","updatedAt")
         VALUES ($1,$2,'CP001','CP001','active',NOW(),NOW()) ON CONFLICT DO NOTHING`,
        [bookingId, evUser.id],
      );

      ws = new WebSocket(`ws://127.0.0.1:${wsPort0}/CP001`, 'ocpp1.6');
      await new Promise((resolve, reject) => {
        ws.once('open', resolve);
        ws.once('error', reject);
      });
      ws.on('error', () => {});
      // Ensure server finished _onConnection + _registerWebsocketEvents by exchanging one Heartbeat
      await new Promise((resolve) => {
        const t = setTimeout(resolve, 2000);
        ws.on('message', function onHb() {
          clearTimeout(t);
          ws.off('message', onHb);
          resolve();
        });
        ws.send(JSON.stringify([2, 'hb-disc-tx-1', 'Heartbeat', {}]));
      });
      const cp = new Promise((r) => ws.once('close', r));
      ws._socket.destroy();
      await cp;
      for (let i = 0; i < 40; i += 1) {
        const stillCached = await server.cache.get('1:CP001', 'Connections').catch(() => null);
        if (!stillCached) break;
        await new Promise((r) => setTimeout(r, 50));
      }
      await new Promise((r) => setTimeout(r, 50));

      wsRe = new WebSocket(`ws://127.0.0.1:${wsPort0}/CP001`, 'ocpp1.6');
      await new Promise((resolve, reject) => {
        wsRe.once('open', resolve);
        wsRe.once('error', reject);
      });
      wsRe.on('error', () => {});
      await new Promise((r) => setTimeout(r, 120));
      const reClosedP = new Promise((r) => wsRe.once('close', r));
      wsRe.close(1000, 'cleanup');
      await reClosedP;
      await logger.flush();

      const d = todayStr();
      const connLog = fs.readFileSync(path.join(tmpDir, 'chargers', 'CP001', `connection-${d}.log`), 'utf8');
      assert.match(connLog, /tx=txId=991100 bookingId=bk-disc-test-001/);
      assert.match(connLog, new RegExp(`userId=${evUser.id}`));
      assert.match(connLog, /next="grace timer started/);
      assert.match(connLog, /reconnected=true.*prevTx=.*resumed/);
    } finally {
      try { ws?.terminate?.(); } catch {}
      try { wsRe?.terminate?.(); } catch {}
      if (server) await server.shutdown().catch(() => {});
      await logger.shutdown?.().catch(() => {});
      if (pool) await pool.end().catch(() => {});
      dropTempDatabase({ tempDb, ...cfg });
      await cleanupTempRabbitVhost(cfg.amqpUrl, tempVhost).catch(() => {});
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
