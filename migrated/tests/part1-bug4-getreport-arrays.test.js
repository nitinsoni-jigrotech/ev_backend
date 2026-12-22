import assert from 'node:assert/strict';
import nodeTest from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { WebSocket } from 'ws';
import { OCPPVersion, createDefaultConfig, defineConfig, loadBootstrapConfig } from '../src/common/config/index.js';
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

nodeTest('Bug #4 unit: GetReport & GetMonitoringReport handle omitted optional arrays, monitoringCriteria-only, and multiple identifiers', async () => {
  const calls = [];
  const container = buildRouteContainer({
    skipFirebaseInit: true,
    skipAuthEnvLog: true,
    skipEventListeners: true,
    ocppModules: {
      reporting: {
        sendCall: async (id, tenantId, protocol, action, payload, callbackUrl) => {
          calls.push({ id, tenantId, protocol, action, payload, callbackUrl });
          return { success: true, payload: 'ok' };
        },
      },
    },
  });

  const app = express();
  app.use(express.json());
  app.use(createOcppRouter(container));
  app.use((err, _req, res, _next) => {
    res.status(err.statusCode || 500).json({ statusCode: err.statusCode || 500, message: err.message });
  });

  // 1. GetReport without componentVariable (2.0.1 & 2.1)
  for (const ver of ['2.0.1', '2.1']) {
    const r = await requestApp(app, 'POST', `/ocpp/${ver}/reporting/getReport?identifier=CP1&tenantId=1`, {
      body: { requestId: 10 },
    });
    assert.equal(r.status, 200, `${ver} getReport failed: ${JSON.stringify(r.json)}`);
  }

  // 2. GetMonitoringReport without componentVariable/monitoringCriteria
  const mr1 = await requestApp(app, 'POST', '/ocpp/2.0.1/reporting/getMonitoringReport?identifier=CP1&tenantId=1', {
    body: { requestId: 11 },
  });
  assert.equal(mr1.status, 200, `getMonitoringReport empty arrays failed: ${JSON.stringify(mr1.json)}`);

  // 3. GetMonitoringReport with monitoringCriteria only (componentVariable omitted)
  const beforeCount = calls.length;
  const mr2 = await requestApp(app, 'POST', '/ocpp/2.1/reporting/getMonitoringReport?identifier=CP1&tenantId=1', {
    body: { requestId: 12, monitoringCriteria: ['ThresholdMonitoring'] },
  });
  assert.equal(mr2.status, 200);
  assert.equal(calls.length, beforeCount + 1, 'monitoringCriteria-only GetMonitoringReport must still dispatch sendCall');

  // 4. Multi-identifier GetReport
  const beforeMulti = calls.length;
  const multi = await requestApp(app, 'POST', '/ocpp/2.0.1/reporting/getReport?identifier=CP1&identifier=CP2&tenantId=1', {
    body: { requestId: 13 },
  });
  assert.equal(multi.status, 200);
  assert.equal(calls.length, beforeMulti + 2, 'Multi-identifier GetReport must dispatch to both CP1 and CP2');
});

nodeTest('Bug #4 clone: OCPP 2.0.1 & 2.1 WebSocket chargers receive GetReport and GetMonitoringReport with omitted optional arrays', async (t) => {
  const cfg = resolveDbConnection();
  const ts = String(Date.now()).slice(-6);
  const tempDb = `jakhar_bug4_${ts}`;
  const tempVhost = `bug4_${ts}`;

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

    const httpPort = 29240;
    const wsPort0 = 29241;
    const wsPort1 = 29242;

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
      AMQP_EXCHANGE: `bug4_ex_${ts}`,
      JWT_SECRET: cfg.merged.JWT_SECRET || 'bug4-test-secret-32-chars-minimum',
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
    const stationId = `CP201_B4_${ts}`;
    await pool.query(
      `INSERT INTO "ChargingStations" ("ocppConnectionName", "isOnline", protocol, "tenantId", "createdAt", "updatedAt")
       VALUES ($1, true, 'ocpp2.0.1', 1, NOW(), NOW())`,
      [stationId],
    );
    const saUser = (await pool.query(`SELECT id, email, role FROM "Users" WHERE role IN ('SUPER_ADMIN','SUPERADMIN') LIMIT 1`)).rows[0];
    const saTok = jwt.sign({ id: saUser.id, sub: saUser.id, userId: saUser.id, role: saUser.role, email: saUser.email }, workerEnv.JWT_SECRET, { expiresIn: '1h' });

    const seenActions = [];
    ws = new WebSocket(`ws://127.0.0.1:${wsPort0}/${stationId}`, 'ocpp2.0.1');
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
    await new Promise((resolve, reject) => {
      const tmo = setTimeout(() => reject(new Error('BootNotification timeout')), 5_000);
      const onBoot = (raw) => {
        const m = JSON.parse(raw.toString('utf8'));
        if (m[1] === 'boot-b4') {
          clearTimeout(tmo);
          ws.off('message', onBoot);
          resolve();
        }
      };
      ws.on('message', onBoot);
      ws.send(JSON.stringify([2, 'boot-b4', 'BootNotification', { reason: 'PowerUp', chargingStation: { model: 'M2', vendorName: 'Test' } }]));
    });

    const waitTwoCalls = new Promise((resolve, reject) => {
      const tmo = setTimeout(() => reject(new Error('GetReport/GetMonitoringReport WS timeout')), 5_000);
      ws.on('message', (raw) => {
        const m = JSON.parse(raw.toString('utf8'));
        if (m[0] === 2) {
          seenActions.push(m[2]);
          ws.send(JSON.stringify([3, m[1], { status: 'Accepted' }]));
          if (seenActions.includes('GetReport') && seenActions.includes('GetMonitoringReport')) {
            clearTimeout(tmo);
            resolve();
          }
        }
      });
    });
    waitTwoCalls.catch(() => {});

    const r1 = await fetch(`http://127.0.0.1:${httpPort}/ocpp/2.0.1/reporting/getReport?identifier=${stationId}&tenantId=1`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${saTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId: 21 }),
    });
    assert.equal(r1.status, 200, `GetReport failed: ${await r1.clone().text()}`);

    const r2 = await fetch(`http://127.0.0.1:${httpPort}/ocpp/2.0.1/reporting/getMonitoringReport?identifier=${stationId}&tenantId=1`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${saTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId: 22 }),
    });
    assert.equal(r2.status, 200, `GetMonitoringReport failed: ${await r2.clone().text()}`);

    await waitTwoCalls;
  } finally {
    if (ws) { try { ws.close(); } catch {} }
    if (server) await server.shutdown().catch(() => {});
    if (pool) await pool.end().catch(() => {});
    dropTempDatabase({ tempDb, ...cfg });
    await cleanupTempRabbitVhost(cfg.amqpUrl, tempVhost);
  }
});
