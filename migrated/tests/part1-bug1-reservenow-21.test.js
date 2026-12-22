import assert from 'node:assert/strict';
import nodeTest from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { WebSocket } from 'ws';
import { OCPPVersion } from '../src/common/config/index.js';
import { buildRouteContainer } from '../src/common/http/routeUtils.js';
import { createOcppRouter } from '../src/ocpp/routes/ocpp.routes.js';
import { createDefaultConfig, defineConfig, loadBootstrapConfig } from '../src/common/config/index.js';
import { CitrineExpressServer } from '../src/server.js';
import { invokeExpressApp as requestApp } from './helpers/httpMock.js';
import {
  cloneTempDatabase,
  dropTempDatabase,
  resolveDbConnection,
  setupTempRabbitVhost,
  cleanupTempRabbitVhost,
} from '../tools/cloneTempDb.mjs';

nodeTest('Bug #1 unit: POST /ocpp/2.1/evdriver/reserveNow dispatches with OCPP2_1 protocol instead of hardcoded OCPP2_0_1', async () => {
  const sendCalls = [];
  const container = buildRouteContainer({
    skipFirebaseInit: true,
    skipAuthEnvLog: true,
    skipEventListeners: true,
    ocppModules: {
      evdriver: {
        sendCall: async (id, tenantId, protocol, action, payload, callbackUrl) => {
          sendCalls.push({ id, tenantId, protocol, action, payload, callbackUrl });
          return { success: true, payload: 'ok' };
        },
      },
    },
  });
  container.repositories.reservationRepository = {
    createOrUpdateReservation: async () => ({ id: 1 }),
  };

  const app = express();
  app.use(express.json());
  app.use(createOcppRouter(container));

  const res = await requestApp(app, 'POST', '/ocpp/2.1/evdriver/reserveNow?identifier=CP210&tenantId=1', {
    body: {
      id: 77,
      expiryDateTime: new Date(Date.now() + 600_000).toISOString(),
      idToken: { idToken: 'TAG1', type: 'ISO14443' },
    },
  });

  assert.equal(res.status, 200);
  assert.equal(sendCalls.length, 1);
  assert.equal(sendCalls[0].protocol, OCPPVersion.OCPP2_1, `Expected OCPP2_1 protocol, got ${sendCalls[0].protocol}`);
});

nodeTest('Bug #1 clone: OCPP 2.1 WebSocket charger receives ReserveNow over /ocpp/2.1/evdriver/reserveNow', async (t) => {
  const cfg = resolveDbConnection();
  const ts = String(Date.now()).slice(-6);
  const tempDb = `jakhar_bug1_${ts}`;
  const tempVhost = `bug1_${ts}`;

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

    const httpPort = 29210;
    const wsPort0 = 29211;
    const wsPort1 = 29212;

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
      AMQP_EXCHANGE: `bug1_ex_${ts}`,
      JWT_SECRET: cfg.merged.JWT_SECRET || 'bug1-test-secret-32-chars-minimum',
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
    const stationId = `CP21_B1_${ts}`;
    await pool.query(
      `INSERT INTO "ChargingStations" ("ocppConnectionName", "isOnline", protocol, "tenantId", "createdAt", "updatedAt")
       VALUES ($1, true, 'ocpp2.1', 1, NOW(), NOW())`,
      [stationId],
    );
    const saUser = (await pool.query(`SELECT id, email, role FROM "Users" WHERE role IN ('SUPER_ADMIN','SUPERADMIN') LIMIT 1`)).rows[0];
    const saTok = jwt.sign({ id: saUser.id, sub: saUser.id, userId: saUser.id, role: saUser.role, email: saUser.email }, workerEnv.JWT_SECRET, { expiresIn: '1h' });

    const receivedCalls = [];
    ws = new WebSocket(`ws://127.0.0.1:${wsPort0}/${stationId}`, 'ocpp2.1');
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString('utf8'));
      if (m[0] === 2) {
        receivedCalls.push({ action: m[2], payload: m[3] });
        ws.send(JSON.stringify([3, m[1], { status: 'Accepted' }]));
      }
    });
    await new Promise((resolve, reject) => {
      const tmo = setTimeout(() => reject(new Error('BootNotification timeout')), 10_000);
      const onMsg = (raw) => {
        const m = JSON.parse(raw.toString('utf8'));
        if (m[1] === 'boot-b1') {
          clearTimeout(tmo);
          ws.off('message', onMsg);
          resolve();
        }
      };
      ws.on('message', onMsg);
      ws.send(JSON.stringify([2, 'boot-b1', 'BootNotification', { reason: 'PowerUp', chargingStation: { model: 'M21', vendorName: 'Test' } }]));
    });

    const reserveWait = new Promise((resolve, reject) => {
      const tmo = setTimeout(() => reject(new Error('ReserveNow WS timeout')), 5_000);
      const onMsg = (raw) => {
        const m = JSON.parse(raw.toString('utf8'));
        if (m[0] === 2 && m[2] === 'ReserveNow') {
          clearTimeout(tmo);
          ws.off('message', onMsg);
          resolve(m);
        }
      };
      ws.on('message', onMsg);
    });

    const resp = await fetch(`http://127.0.0.1:${httpPort}/ocpp/2.1/evdriver/reserveNow?identifier=${stationId}&tenantId=1`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${saTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 77,
        expiryDateTime: new Date(Date.now() + 600_000).toISOString(),
        idToken: { idToken: 'TAG1', type: 'ISO14443' },
      }),
    });
    const body = await resp.json();
    assert.equal(resp.status, 200);
    assert.equal(body[0].success, true, `Expected ReserveNow 2.1 dispatch success, got: ${JSON.stringify(body)}`);
    await reserveWait;
    assert.ok(receivedCalls.some((c) => c.action === 'ReserveNow'), 'Charger connected on ocpp2.1 must receive ReserveNow Call');
  } finally {
    if (ws) { try { ws.close(); } catch {} }
    if (server) await server.shutdown().catch(() => {});
    if (pool) await pool.end().catch(() => {});
    dropTempDatabase({ tempDb, ...cfg });
    await cleanupTempRabbitVhost(cfg.amqpUrl, tempVhost);
  }
});
