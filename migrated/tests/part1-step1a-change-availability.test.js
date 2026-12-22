import assert from 'node:assert/strict';
import path from 'node:path';
import nodeTest from 'node:test';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { WebSocket } from 'ws';
import { CacheNamespace } from '../src/common/integrations/cache.js';
import { createIdentifier } from '../src/ocpp/base.js';
import { buildRouteContainer } from '../src/common/http/routeUtils.js';
import { createDefaultConfig, defineConfig, loadBootstrapConfig } from '../src/common/config/index.js';
import { CitrineExpressServer } from '../src/server.js';
import {
  cloneTempDatabase,
  dropTempDatabase,
  resolveDbConnection,
  setupTempRabbitVhost,
  cleanupTempRabbitVhost,
} from '../tools/cloneTempDb.mjs';

nodeTest('Step 1A unit: buildRouteContainer wires ocppSendCall and shared stationsChargersService to Admin & StationOwner', async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'step1a-test-secret-32-chars-minimum';
  const dispatchedCalls = [];
  const container = buildRouteContainer({
    skipFirebaseInit: true,
    skipAuthEnvLog: true,
    skipEventListeners: true,
    ocppModules: {
      configuration: {
        sendCall: async (id, tenantId, protocol, action, payload, _cb, correlationId) => {
          dispatchedCalls.push({ id, tenantId, protocol, action, payload, correlationId });
          await container.cache.set(
            `change_avail:${correlationId}`,
            JSON.stringify({ status: 'Accepted' }),
            CacheNamespace.Other,
            30,
          );
          return { success: true, payload: 'ok' };
        },
      },
    },
  });

  await container.cache.set(
    createIdentifier(1, 'CP180'),
    JSON.stringify({ protocol: 'ocpp1.6' }),
    CacheNamespace.Connections,
    60,
  );

  // Stub DB models so unit test runs without PG
  container.models.Charger.findByPk = async () => ({ id: 'CP180', ocppId: 'CP180', stationId: 'STN-1', status: 'offline', connectors: [] });
  container.models.Charger.findOne = async () => ({ id: 'CP180', ocppId: 'CP180', stationId: 'STN-1', status: 'offline', connectors: [] });
  container.models.Charger.updateByPk = async (_id, patch) => ({ id: 'CP180', ocppId: 'CP180', stationId: 'STN-1', ...patch });
  container.models.ConnectorType.updateAll = async () => [];
  container.repositories.ChargingStation.updateAll = async () => [];
  container.repositories.Connector.updateAll = async () => [];

  const adminRes = await container.adminStationsChargersService.updateChargerStatus('CP180', { status: 'Online' });
  assert.equal(adminRes.ocppSync.dispatched, true);
  assert.equal(adminRes.ocppSync.chargerResponse, 'Accepted');

  const ownerRes = await container.stationOwnerService.updateChargerStatus('CP180', { status: 'Offline' });
  assert.equal(ownerRes.ocppSync.dispatched, true);
  assert.equal(ownerRes.ocppSync.chargerResponse, 'Accepted');
  assert.equal(dispatchedCalls.length, 2);
  assert.equal(dispatchedCalls[0].action, 'ChangeAvailability');
  assert.equal(dispatchedCalls[1].action, 'ChangeAvailability');
});

nodeTest('Step 1A clone: Admin & StationOwner charger status updates dispatch live OCPP ChangeAvailability over WS', async (t) => {
  const cfg = resolveDbConnection();
  const ts = String(Date.now()).slice(-6);
  const tempDb = `jakhar_step1a_${ts}`;
  const tempVhost = `step1a_${ts}`;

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

    const httpPort = 29180;
    const wsPort0 = 29181;
    const wsPort1 = 29182;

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
      AMQP_EXCHANGE: `step1a_ex_${ts}`,
      JWT_SECRET: cfg.merged.JWT_SECRET || 'step1a-test-secret-32-chars-minimum',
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
    const ownUser = (await pool.query(`SELECT id, email, role FROM "Users" WHERE role = 'STATION_OWNER' LIMIT 1`)).rows[0];
    const secret = workerEnv.JWT_SECRET;
    const saTok = jwt.sign({ id: saUser.id, sub: saUser.id, userId: saUser.id, role: saUser.role, email: saUser.email }, secret, { expiresIn: '1h' });
    const ownTok = jwt.sign({ id: ownUser.id, sub: ownUser.id, userId: ownUser.id, role: ownUser.role, email: ownUser.email }, secret, { expiresIn: '1h' });

    const receivedCalls = [];
    ws = new WebSocket(`ws://127.0.0.1:${wsPort0}/CP180`, 'ocpp1.6');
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
        if (m[1] === 'boot-1a') {
          clearTimeout(tmo);
          ws.off('message', onMsg);
          resolve();
        }
      };
      ws.on('message', onMsg);
      ws.send(JSON.stringify([2, 'boot-1a', 'BootNotification', { chargePointModel: 'M16', chargePointVendor: 'Test' }]));
    });

    const admResp = await fetch(`http://127.0.0.1:${httpPort}/data/admin/chargers/CP180/status`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${saTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Online' }),
    });
    const admJson = await admResp.json();
    assert.equal(admResp.status, 200);
    assert.equal(admJson.ocppSync.dispatched, true, `Admin ChangeAvailability not dispatched: ${JSON.stringify(admJson.ocppSync)}`);
    assert.equal(admJson.ocppSync.chargerResponse, 'Accepted');

    const ownResp = await fetch(`http://127.0.0.1:${httpPort}/api/station-owner/chargers/CP180/status`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Offline' }),
    });
    const ownJson = await ownResp.json();
    assert.equal(ownResp.status, 200);
    assert.equal(ownJson.ocppSync.dispatched, true, `Owner ChangeAvailability not dispatched: ${JSON.stringify(ownJson.ocppSync)}`);
    assert.equal(ownJson.ocppSync.chargerResponse, 'Accepted');

    const caCalls = receivedCalls.filter((c) => c.action === 'ChangeAvailability');
    assert.equal(caCalls.length, 2);
    assert.deepEqual(caCalls[0].payload, { connectorId: 0, type: 'Operative' });
    assert.deepEqual(caCalls[1].payload, { connectorId: 0, type: 'Inoperative' });
  } finally {
    if (ws) { try { ws.close(); } catch {} }
    if (server) await server.shutdown().catch(() => {});
    if (pool) await pool.end().catch(() => {});
    dropTempDatabase({ tempDb, ...cfg });
    await cleanupTempRabbitVhost(cfg.amqpUrl, tempVhost);
  }
});
