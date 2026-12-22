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

nodeTest('Bug #2 unit: POST /ocpp/2.0.1 & 2.1 evdriver/sendLocalList persist and dispatch SendLocalList with correlationId', async () => {
  const persisted = [];
  const calls = [];
  const container = buildRouteContainer({
    skipFirebaseInit: true,
    skipAuthEnvLog: true,
    skipEventListeners: true,
    ocppModules: {
      evdriver: {
        localAuthListService: {
          persistSendLocalListForStationIdAndCorrelationIdAndSendLocalListRequest: async (tenantId, id, correlationId, body) => {
            persisted.push({ tenantId, id, correlationId, body });
            return { id: 1, correlationId };
          },
        },
        sendCall: async (id, tenantId, protocol, action, payload, callbackUrl, correlationId) => {
          calls.push({ id, tenantId, protocol, action, payload, callbackUrl, correlationId });
          return { success: true, payload: correlationId };
        },
      },
    },
  });

  const app = express();
  app.use(express.json());
  app.use(createOcppRouter(container));

  for (const [ver, proto] of [['2.0.1', OCPPVersion.OCPP2_0_1], ['2.1', OCPPVersion.OCPP2_1]]) {
    const res = await requestApp(app, 'POST', `/ocpp/${ver}/evdriver/sendLocalList?identifier=CP201&tenantId=1`, {
      body: { versionNumber: 2, updateType: 'Full' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json[0].success, true, `SendLocalList ${ver} must dispatch cleanly: ${JSON.stringify(res.json)}`);
    const lastCall = calls[calls.length - 1];
    const lastPersist = persisted[persisted.length - 1];
    assert.equal(lastCall.protocol, proto);
    assert.equal(lastCall.action, 'SendLocalList');
    assert.equal(lastCall.correlationId, lastPersist.correlationId);
  }
});

nodeTest('Bug #2 clone: OCPP 2.0.1 and 2.1 WebSocket chargers receive SendLocalList and persist LocalListVersions', async (t) => {
  const cfg = resolveDbConnection();
  const ts = String(Date.now()).slice(-6);
  const tempDb = `jakhar_bug2_${ts}`;
  const tempVhost = `bug2_${ts}`;

  try {
    cloneTempDatabase({ tempDb, sourceDb: cfg.sourceDb || 'jakhar_ev_new', ...cfg });
  } catch (err) {
    t.skip(`Local clone source DB unavailable (${cfg.host}:${cfg.port}/${cfg.sourceDb}): ${err.message}`);
    return;
  }

  let server = null;
  let pool = null;
  const sockets = [];
  try {
    await setupTempRabbitVhost(cfg.amqpUrl, tempVhost);
    const parsedAmqp = new URL(cfg.amqpUrl);
    const vhostUrl = `${parsedAmqp.protocol}//${parsedAmqp.username}:${parsedAmqp.password}@${parsedAmqp.host}/${tempVhost}`;

    const httpPort = 29220;
    const wsPort0 = 29221;
    const wsPort1 = 29222;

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
      AMQP_EXCHANGE: `bug2_ex_${ts}`,
      JWT_SECRET: cfg.merged.JWT_SECRET || 'bug2-test-secret-32-chars-minimum',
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
    const saUser = (await pool.query(`SELECT id, email, role FROM "Users" WHERE role IN ('SUPER_ADMIN','SUPERADMIN') LIMIT 1`)).rows[0];
    const saTok = jwt.sign({ id: saUser.id, sub: saUser.id, userId: saUser.id, role: saUser.role, email: saUser.email }, workerEnv.JWT_SECRET, { expiresIn: '1h' });

    for (const [ver, stationId] of [['2.0.1', `CP201_B2_${ts}`], ['2.1', `CP21_B2_${ts}`]]) {
      const proto = ver === '2.0.1' ? 'ocpp2.0.1' : 'ocpp2.1';
      await pool.query(
        `INSERT INTO "ChargingStations" ("ocppConnectionName", "isOnline", protocol, "tenantId", "createdAt", "updatedAt")
         VALUES ($1, true, $2, 1, NOW(), NOW())`,
        [stationId, proto],
      );

      const ws = new WebSocket(`ws://127.0.0.1:${wsPort0}/${stationId}`, proto);
      sockets.push(ws);
      await new Promise((resolve, reject) => {
        ws.once('open', resolve);
        ws.once('error', reject);
      });
      await new Promise((resolve, reject) => {
        const tmo = setTimeout(() => reject(new Error(`${ver} BootNotification timeout`)), 5_000);
        const onBoot = (raw) => {
          const m = JSON.parse(raw.toString('utf8'));
          if (m[1] === `boot-${ver}`) {
            clearTimeout(tmo);
            ws.off('message', onBoot);
            resolve();
          }
        };
        ws.on('message', onBoot);
        ws.send(JSON.stringify([2, `boot-${ver}`, 'BootNotification', { reason: 'PowerUp', chargingStation: { model: 'M2', vendorName: 'Test' } }]));
      });
      const waitCall = new Promise((resolve, reject) => {
        const tmo = setTimeout(() => reject(new Error(`${ver} SendLocalList WS timeout`)), 5_000);
        ws.on('message', (raw) => {
          const m = JSON.parse(raw.toString('utf8'));
          if (m[0] === 2) {
            ws.send(JSON.stringify([3, m[1], { status: 'Accepted' }]));
            if (m[2] === 'SendLocalList') {
              clearTimeout(tmo);
              resolve(m);
            }
          }
        });
      });

      const resp = await fetch(`http://127.0.0.1:${httpPort}/ocpp/${ver}/evdriver/sendLocalList?identifier=${stationId}&tenantId=1`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${saTok}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ versionNumber: 2, updateType: 'Full' }),
      });
      const body = await resp.json();
      assert.equal(resp.status, 200);
      assert.equal(body[0].success, true, `SendLocalList ${ver} failed: ${JSON.stringify(body)}`);
      await waitCall;

      // Allow _handleSendLocalList callback to persist LocalListVersions
      await new Promise((r) => setTimeout(r, 250));
      const llv = (await pool.query(`SELECT "versionNumber" FROM "LocalListVersions" WHERE "ocppConnectionName" = $1`, [stationId])).rows[0];
      assert.equal(llv?.versionNumber, 2, `Expected LocalListVersions.versionNumber=2 for ${stationId}, got ${JSON.stringify(llv)}`);
    }
  } finally {
    for (const s of sockets) { try { s.close(); } catch {} }
    if (server) await server.shutdown().catch(() => {});
    if (pool) await pool.end().catch(() => {});
    dropTempDatabase({ tempDb, ...cfg });
    await cleanupTempRabbitVhost(cfg.amqpUrl, tempVhost);
  }
});
