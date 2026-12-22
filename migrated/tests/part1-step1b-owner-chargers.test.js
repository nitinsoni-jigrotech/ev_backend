import assert from 'node:assert/strict';
import nodeTest from 'node:test';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { buildRouteContainer } from '../src/common/http/routeUtils.js';
import { createDefaultConfig, defineConfig, loadBootstrapConfig } from '../src/common/config/index.js';
import { CitrineExpressServer } from '../src/server.js';
import { Op } from '../src/common/db/index.js';
import {
  cloneTempDatabase,
  dropTempDatabase,
  resolveDbConnection,
  setupTempRabbitVhost,
  cleanupTempRabbitVhost,
} from '../tools/cloneTempDb.mjs';

nodeTest('Step 1B unit: StationOwnerService avoids string PK / string stationId 22P02 crashes on integer columns', async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'step1b-test-secret-32-chars-minimum';
  const container = buildRouteContainer({
    skipFirebaseInit: true,
    skipAuthEnvLog: true,
    skipEventListeners: true,
  });

  const capturedReqCreates = [];
  const capturedApprovalCreates = [];
  const capturedCsWheres = [];

  container.models.StationOwnerChargerRequest.create = async (payload) => {
    capturedReqCreates.push(payload);
    return { id: 101, ...payload };
  };
  container.models.ApprovalRequest.create = async (payload) => {
    capturedApprovalCreates.push(payload);
    return payload;
  };
  container.models.User.findAll = async () => [];
  container.models.User.findOne = async () => ({ id: 'OWN_001', role: 'STATION_OWNER' });

  await container.stationOwnerService.createChargerDirect({
    ownerId: 'OWN_001',
    stationId: 'STN-TEST-18',
    chargerType: 'DC Fast',
    connectorType: 'CCS2',
    manufacturer: 'ABB',
    modelName: 'Terra 60',
    serialNumber: 'SN-UNIT-1',
    capacity: '60 kW',
    maxCurrent: '100 A',
    connectivityType: '4G',
  });

  assert.equal(capturedReqCreates.length, 1);
  assert.equal(capturedReqCreates[0].id, undefined, 'createChargerDirect must not force string id CHG-REQ-... into SERIAL integer PK');
  assert.equal(capturedReqCreates[0].stationId, null, 'createChargerDirect must not pass non-numeric string stationId into integer column');

  await container.stationOwnerService.requestCharger({
    user: { id: 'OWN_001', role: 'STATION_OWNER' },
    body: {
      stationId: 'STN-TEST-18',
      chargerType: 'DC Fast',
      connectorType: 'CCS2',
      manufacturer: 'ABB',
      modelName: 'Terra 60',
      serialNumber: 'SN-UNIT-2',
      capacity: '60 kW',
      maxCurrent: '100 A',
      connectivityType: '4G',
    },
  });

  assert.equal(capturedReqCreates.length, 2);
  assert.equal(capturedReqCreates[1].id, undefined, 'requestCharger must not force string id CHG-REQ-... into SERIAL integer PK');
  assert.equal(capturedReqCreates[1].stationId, null, 'requestCharger must not pass non-numeric string stationId into integer column');
  assert.equal(capturedApprovalCreates[0].details.stationId, 'STN-TEST-18', 'ApprovalRequest details must preserve string stationId');

  // updateCharger must not put string charger.id into integer ChargingStations.id filter
  container.models.Charger.findOne = async () => ({
    id: 'CP180',
    ocppId: 'CP180',
    stationId: 'STN-TEST-18',
    power: 60,
    status: 'offline',
  });
  container.models.Charger.updateByPk = async (_id, patch) => ({ id: 'CP180', ocppId: 'CP180', ...patch });
  container.models.ChargingStation.updateAll = async (_patch, where) => {
    capturedCsWheres.push(where);
    return [];
  };

  await container.stationOwnerService.updateCharger('CP180', null, {
    power: 120,
    model: 'Terra 120',
    status: 'Online',
  });

  assert.equal(capturedCsWheres.length, 1);
  const orClauses = capturedCsWheres[0][Op.or] || [];
  const hasStringIdClause = orClauses.some((c) => Object.prototype.hasOwnProperty.call(c, 'id') && typeof c.id === 'string' && !/^\d+$/.test(c.id));
  assert.equal(hasStringIdClause, false, `ChargingStations.updateAll must not compare integer id against string 'CP180': ${JSON.stringify(orClauses)}`);
});

nodeTest('Step 1B clone: StationOwner createChargerDirect, requestCharger, and updateCharger work end-to-end against Postgres clone', async (t) => {
  const cfg = resolveDbConnection();
  const ts = String(Date.now()).slice(-6);
  const tempDb = `jakhar_step1b_${ts}`;
  const tempVhost = `step1b_${ts}`;

  try {
    cloneTempDatabase({ tempDb, sourceDb: cfg.sourceDb || 'jakhar_ev_new', ...cfg });
  } catch (err) {
    t.skip(`Local clone source DB unavailable (${cfg.host}:${cfg.port}/${cfg.sourceDb}): ${err.message}`);
    return;
  }

  let server = null;
  let pool = null;
  try {
    await setupTempRabbitVhost(cfg.amqpUrl, tempVhost);
    const parsedAmqp = new URL(cfg.amqpUrl);
    const vhostUrl = `${parsedAmqp.protocol}//${parsedAmqp.username}:${parsedAmqp.password}@${parsedAmqp.host}/${tempVhost}`;

    const httpPort = 29190;
    const wsPort0 = 29191;
    const wsPort1 = 29192;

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
      AMQP_EXCHANGE: `step1b_ex_${ts}`,
      JWT_SECRET: cfg.merged.JWT_SECRET || 'step1b-test-secret-32-chars-minimum',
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
    const ownUser = (await pool.query(`SELECT id, email, role FROM "Users" WHERE role = 'STATION_OWNER' LIMIT 1`)).rows[0];
    const secret = workerEnv.JWT_SECRET;
    const ownTok = jwt.sign({ id: ownUser.id, sub: ownUser.id, userId: ownUser.id, role: ownUser.role, email: ownUser.email }, secret, { expiresIn: '1h' });

    // 1. POST /api/station-owner/chargers (createChargerDirect)
    const directRes = await fetch(`http://127.0.0.1:${httpPort}/api/station-owner/chargers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerId: ownUser.id,
        stationId: 'STN-TEST-18',
        chargerType: 'DC Fast',
        connectorType: 'CCS2',
        manufacturer: 'ABB',
        modelName: 'Terra 60',
        serialNumber: 'SN-CLONE-1',
        numGuns: 2,
        capacity: '60 kW',
        maxCurrent: '100 A',
        connectivityType: '4G',
      }),
    });
    const directBody = await directRes.json();
    assert.equal(directRes.status, 200, `createChargerDirect failed (${directRes.status}): ${JSON.stringify(directBody)}`);
    assert.equal(typeof directBody.id, 'number');

    // 2. POST /api/station-owner/chargers/request (requestCharger)
    const reqRes = await fetch(`http://127.0.0.1:${httpPort}/api/station-owner/chargers/request`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stationId: 'STN-TEST-18',
        chargerType: 'AC Fast',
        connectorType: 'Type 2',
        manufacturer: 'Delta',
        modelName: 'AC Max',
        serialNumber: 'SN-CLONE-2',
        numGuns: 1,
        capacity: '22 kW',
        maxCurrent: '32 A',
        connectivityType: 'WiFi',
      }),
    });
    const reqBody = await reqRes.json();
    assert.equal(reqRes.status, 200, `requestCharger failed (${reqRes.status}): ${JSON.stringify(reqBody)}`);
    assert.equal(typeof reqBody.requestId, 'number');

    const aprRows = await pool.query(`SELECT details FROM "ApprovalRequests" WHERE type = 'Charger Request' ORDER BY "createdAt" DESC LIMIT 1`);
    assert.equal(aprRows.rows[0].details.stationId, 'STN-TEST-18');

    // 3. PUT /api/station-owner/chargers/CP007 (has ChargingStations row in jakhar_ev_new)
    const updRes = await fetch(`http://127.0.0.1:${httpPort}/api/station-owner/chargers/CP007`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ownTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'Step1B-Model', status: 'Online', power: 90 }),
    });
    const updBody = await updRes.json();
    assert.equal(updRes.status, 200, `updateCharger failed (${updRes.status}): ${JSON.stringify(updBody)}`);

    const csRow = (await pool.query(`SELECT "isOnline" FROM "ChargingStations" WHERE "ocppConnectionName" = 'CP007'`)).rows[0];
    assert.equal(csRow.isOnline, true, 'ChargingStations.isOnline should be updated even when Charger.id is string CP007');
  } finally {
    if (server) await server.shutdown().catch(() => {});
    if (pool) await pool.end().catch(() => {});
    dropTempDatabase({ tempDb, ...cfg });
    await cleanupTempRabbitVhost(cfg.amqpUrl, tempVhost);
  }
});
