import assert from 'node:assert/strict';
import nodeTest from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { WebSocket } from 'ws';
import { createDefaultConfig, defineConfig, loadBootstrapConfig } from '../src/common/config/index.js';
import { buildRouteContainer } from '../src/common/http/routeUtils.js';
import { createOcppRouter } from '../src/ocpp/routes/ocpp.routes.js';
import { CitrineExpressServer } from '../src/server.js';
import { invokeExpressApp as requestApp } from './helpers/httpMock.js';
import {
  cloneTempDatabase,
  dropTempDatabase,
  resolveDbConnection,
  setupTempRabbitVhost,
  cleanupTempRabbitVhost,
} from '../tools/cloneTempDb.mjs';

nodeTest('Bug #5 unit: OCPP 1.6 GetConfiguration serializes payload with JSON.stringify instead of [object Object]', async () => {
  const container = buildRouteContainer({
    skipFirebaseInit: true,
    skipAuthEnvLog: true,
    skipEventListeners: true,
    ocppModules: {
      configuration: {
        sendCall: async () => ({ success: true, payload: 'dispatched' }),
      },
    },
  });

  // 1. Success path
  container.repositories.locationRepository = {
    readChargingStationByStationId: async () => ({ id: 1, ocppConnectionName: 'CP16' }),
  };
  container.repositories.changeConfigurationRepository = {
    readOnlyOneByQuery: async () => null,
  };

  const app = express();
  app.use(express.json());
  app.use(createOcppRouter(container));

  const okRes = await requestApp(app, 'POST', '/ocpp/1.6/configuration/getConfiguration?identifier=CP16&tenantId=1', {
    body: { key: ['HeartbeatInterval'] },
  });
  assert.equal(okRes.status, 200);
  assert.notEqual(okRes.json[0].payload, '[object Object]', 'Payload must not serialize to [object Object]');
  const parsedOk = JSON.parse(okRes.json[0].payload);
  assert.equal(parsedOk.ocppConnectionName, 'CP16');
  assert.equal(parsedOk.batch, '[0:1]');
  assert.equal(parsedOk.message, 'dispatched');

  // 2. Missing station path
  container.repositories.locationRepository.readChargingStationByStationId = async () => null;
  const missRes = await requestApp(app, 'POST', '/ocpp/1.6/configuration/getConfiguration?identifier=CP_MISS&tenantId=1', {
    body: { key: ['HeartbeatInterval'] },
  });
  assert.equal(missRes.status, 200);
  assert.equal(missRes.json[0].success, false);
  const parsedMiss = JSON.parse(missRes.json[0].payload);
  assert.equal(parsedMiss.ocppConnectionName, 'CP_MISS');
  assert.match(parsedMiss.message, /not found/);
});

nodeTest('Bug #5 clone: OCPP 1.6 GetConfiguration over live clone returns JSON payload string (no [object Object])', async (t) => {
  const cfg = resolveDbConnection();
  const ts = String(Date.now()).slice(-6);
  const tempDb = `jakhar_bug5_${ts}`;
  const tempVhost = `bug5_${ts}`;

  try {
    cloneTempDatabase({ tempDb, sourceDb: cfg.sourceDb || 'jakhar_ev_new', ...cfg });
  } catch (err) {
    t.skip(`Local clone source DB unavailable (${cfg.host}:${cfg.port}/${cfg.sourceDb}): ${err.message}`);
    return;
  }

  let server = null;
  let pool = null;
  let ws = null;
  try {
    await setupTempRabbitVhost(cfg.amqpUrl, tempVhost);
    const parsedAmqp = new URL(cfg.amqpUrl);
    const vhostUrl = `${parsedAmqp.protocol}//${parsedAmqp.username}:${parsedAmqp.password}@${parsedAmqp.host}/${tempVhost}`;

    const httpPort = 29250;
    const wsPort0 = 29251;
    const wsPort1 = 29252;

    const bootstrapConfig = loadBootstrapConfig(process.env);
    bootstrapConfig.database.host = cfg.host;
    bootstrapConfig.database.port = cfg.port;
    bootstrapConfig.database.database = tempDb;
    bootstrapConfig.database.username = cfg.user;
    bootstrapConfig.database.password = cfg.password;
    bootstrapConfig.database.sync = false;
    bootstrapConfig.database.alter = false;
    bootstrapConfig.database.force = false;

    const workerEnv = {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(httpPort),
      WS_PORT_0: String(wsPort0),
      WS_PORT_1: String(wsPort1),
      AMQP_URL: vhostUrl,
      AMQP_EXCHANGE: `bug5_ex_${ts}`,
      JWT_SECRET: cfg.merged.JWT_SECRET || 'bug5-test-secret-32-chars-minimum',
      SAFE_TEST_MODE: 'true',
      READ_ONLY_DB: 'false',
    };
    const rawSys = createDefaultConfig(workerEnv);
    for (const wsSrv of rawSys.util.networkConnection.websocketServers) {
      wsSrv.host = '127.0.0.1';
    }
    const systemConfig = defineConfig(rawSys, workerEnv);

    server = new CitrineExpressServer({
      bootstrapConfig,
      systemConfig,
      startCrons: false,
      exitOnSignal: false,
      registerSignals: false,
      runStartupTasks: false,
    });
    await server.start();

    pool = new pg.Pool({ host: cfg.host, port: cfg.port, database: tempDb, user: cfg.user, password: cfg.password });
    const stationId = `CP16_B5_${ts}`;
    await pool.query(
      `INSERT INTO "ChargingStations" ("ocppConnectionName", "isOnline", protocol, "tenantId", "createdAt", "updatedAt")
       VALUES ($1, true, 'ocpp1.6', 1, NOW(), NOW())`,
      [stationId],
    );
    const saUser = (await pool.query(`SELECT id, email, role FROM "Users" WHERE role IN ('SUPER_ADMIN','SUPERADMIN') LIMIT 1`)).rows[0];
    const saTok = jwt.sign({ id: saUser.id, sub: saUser.id, userId: saUser.id, role: saUser.role, email: saUser.email }, workerEnv.JWT_SECRET, { expiresIn: '1h' });

    ws = new WebSocket(`ws://127.0.0.1:${wsPort0}/${stationId}`, 'ocpp1.6');
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
    await new Promise((resolve, reject) => {
      const tmo = setTimeout(() => reject(new Error('BootNotification timeout')), 5_000);
      const onBoot = (raw) => {
        const m = JSON.parse(raw.toString('utf8'));
        if (m[1] === 'boot-b5') {
          clearTimeout(tmo);
          ws.off('message', onBoot);
          resolve();
        }
      };
      ws.on('message', onBoot);
      ws.send(JSON.stringify([2, 'boot-b5', 'BootNotification', { chargePointModel: 'M16', chargePointVendor: 'Test' }]));
    });

    const waitCall = new Promise((resolve, reject) => {
      const tmo = setTimeout(() => reject(new Error('GetConfiguration WS timeout')), 5_000);
      ws.on('message', (raw) => {
        const m = JSON.parse(raw.toString('utf8'));
        if (m[0] === 2) {
          ws.send(JSON.stringify([3, m[1], { configurationKey: [{ key: 'HeartbeatInterval', readonly: false, value: '60' }], unknownKey: [] }]));
          if (m[2] === 'GetConfiguration') {
            clearTimeout(tmo);
            resolve(m);
          }
        }
      });
    });
    waitCall.catch(() => {});

    const resp = await fetch(`http://127.0.0.1:${httpPort}/ocpp/1.6/configuration/getConfiguration?identifier=${stationId}&tenantId=1`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${saTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: ['HeartbeatInterval'] }),
    });
    const body = await resp.json();
    assert.equal(resp.status, 200);
    assert.equal(body[0].success, true);
    const parsed = JSON.parse(body[0].payload);
    assert.equal(parsed.ocppConnectionName, stationId);
    assert.equal(parsed.batch, '[0:1]');
    await waitCall;
  } finally {
    if (ws) { try { ws.close(); } catch {} }
    if (server) await server.shutdown().catch(() => {});
    if (pool) await pool.end().catch(() => {});
    dropTempDatabase({ tempDb, ...cfg });
    await cleanupTempRabbitVhost(cfg.amqpUrl, tempVhost);
  }
});
