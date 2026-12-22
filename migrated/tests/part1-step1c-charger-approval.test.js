import assert from 'node:assert/strict';
import nodeTest from 'node:test';
import jwt from 'jsonwebtoken';
import pg from 'pg';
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

nodeTest('Step 1C unit: charger approval provisioning logs clear error, retries once, and createAdminConnector honors evseId & cs.id', async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'step1c-test-secret-32-chars-minimum';
  const errors = [];
  const logger = {
    info: () => {},
    warn: (...a) => errors.push(a.join(' ')),
    error: (...a) => errors.push(a.join(' ')),
  };

  const container = buildRouteContainer({
    skipFirebaseInit: true,
    skipAuthEnvLog: true,
    skipEventListeners: true,
    logger,
  });

  // 1. AdminUsersService._provisionOcppRecordsForCharger retry-once + clear error logging + integer ChargingStations.id
  let attempt = 0;
  const executedSql = [];
  const fakeQueryFn = async (sql, params) => {
    executedSql.push({ sql, params });
    if (attempt === 0 && sql.includes('"ChargingStations"')) {
      attempt += 1;
      throw new Error('simulated transient DB error');
    }
    if (sql.includes('SELECT id FROM "ChargingStations"')) return { rows: [{ id: 77 }] };
    if (sql.includes('INSERT INTO "ChargingStations"')) return { rows: [{ id: 77 }] };
    if (sql.includes('SELECT id FROM "Evses"')) return { rows: [{ id: 88 }] };
    if (sql.includes('INSERT INTO "Evses"')) return { rows: [{ id: 88 }] };
    return { rows: [] };
  };

  await container.adminUsersService._provisionOcppRecordsForCharger(
    'CHG-UNIT-1C',
    'STN-TEST-18',
    'CCS2',
    2,
    { queryFn: fakeQueryFn },
  );

  assert.equal(attempt, 1, 'Transient failure on OCPP provisioning must trigger retry');
  assert.ok(
    errors.some((line) => line.includes('CHG-UNIT-1C') && line.includes('simulated transient DB error')),
    `Expected clear error log containing CHG-UNIT-1C & cause, got: ${JSON.stringify(errors)}`,
  );

  const connInserts = executedSql.filter((q) => q.sql.includes('INSERT INTO "Connectors"'));
  assert.ok(connInserts.length >= 2, 'Expected Connector inserts for each gun');
  for (const ins of connInserts) {
    assert.equal(
      ins.params.includes('STN-TEST-18'),
      false,
      `Connectors insert must NOT pass string app stationId STN-TEST-18 as integer FK: ${JSON.stringify(ins.params)}`,
    );
  }

  // 2. createAdminConnector must derive evseTypeId from evseId and NOT let body.stationId string overwrite cs.id
  const createdEvses = [];
  const createdConns = [];
  const repos = container.adminStationsChargersService.repos;
  repos.ChargingStation.findOne = async () => ({ id: 55, ocppConnectionName: 'CHG-CONN-U', tenantId: 1 });
  repos.Evse.findOne = async () => null;
  repos.Evse.create = async (payload) => {
    createdEvses.push(payload);
    return { id: 902, ...payload };
  };
  repos.Connector.findOne = async () => null;
  repos.Connector.create = async (payload) => {
    createdConns.push(payload);
    return { id: 302, ...payload };
  };

  await container.adminStationsChargersService.createAdminConnector({
    ocppConnectionName: 'CHG-CONN-U',
    stationId: 'STN-TEST-18',
    evseId: '2',
    connectorId: 2,
    type: 'CCS2',
  });

  assert.equal(createdEvses[0].evseTypeId, 2, 'evseTypeId must follow numeric evseId instead of hardcoding 1');
  assert.equal(createdConns[0].stationId, 55, 'Connector.stationId must stay integer ChargingStations.id, not body.stationId string');
});

nodeTest('Step 1C clone: NEW_CHARGER, Charger Request, CRM charger approval & createAdminConnector provision OCPP rows', async (t) => {
  const cfg = resolveDbConnection();
  const ts = String(Date.now()).slice(-6);
  const tempDb = `jakhar_step1c_${ts}`;
  const tempVhost = `step1c_${ts}`;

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

    const httpPort = 29200;
    const wsPort0 = 29201;
    const wsPort1 = 29202;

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
      AMQP_EXCHANGE: `step1c_ex_${ts}`,
      JWT_SECRET: cfg.merged.JWT_SECRET || 'step1c-test-secret-32-chars-minimum',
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

    // Seed ApprovalRequests (NEW_CHARGER & Charger Request) and CrmOnboardingRequests (CHARGER)
    const chgA = `CHG-1CA-${ts}`;
    const chgB = `CHG-1CB-${ts}`;
    const chgC = `CHG-1CC-${ts}`;
    const aprA = `APR-1CA-${ts}`;
    const aprB = `APR-1CB-${ts}`;
    const crmC = `CRM-CHG-1C-${ts}`;

    await pool.query(
      `INSERT INTO "ApprovalRequests" (id, title, type, "submittedBy", status, "submittedOn", details, "createdAt", "updatedAt")
       VALUES ($1, 'New Charger A', 'NEW_CHARGER', $2, 'Pending', NOW(), $3::jsonb, NOW(), NOW()),
              ($4, 'Charger Req B', 'Charger Request', $2, 'Pending', NOW(), $5::jsonb, NOW(), NOW())`,
      [
        aprA,
        saUser.id,
        JSON.stringify({ serialNumber: chgA, stationId: 'STN-TEST-18', connectorType: 'CCS2', numGuns: 2, capacity: '60' }),
        aprB,
        JSON.stringify({ chargerId: chgB, stationId: 'STN-TEST-18', connectorType: 'Type 2', numGuns: 2, capacity: '22' }),
      ],
    );

    await pool.query(
      `INSERT INTO "CrmOnboardingRequests" (id, status, "createdStationId", "chargerInfo", "tenantId", "createdAt", "updatedAt")
       VALUES ($1, 'Pending', 'STN-TEST-18', $2::jsonb, 1, NOW(), NOW())`,
      [
        crmC,
        JSON.stringify({
          chargerId: chgC,
          chargerName: 'CRM Charger 1C',
          connectors: [{ plugType: 'CCS2', maxPower: 60 }, { plugType: 'CCS2', maxPower: 60 }],
        }),
      ],
    );

    // Flow A: NEW_CHARGER approval
    const resA = await fetch(`http://127.0.0.1:${httpPort}/data/superadmin/approvals/${aprA}/action`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${saTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'approve' }),
    });
    assert.equal(resA.status, 200);

    const csA = (await pool.query(`SELECT id FROM "ChargingStations" WHERE "ocppConnectionName" = $1`, [chgA])).rows[0];
    assert.ok(csA?.id, `NEW_CHARGER approval must provision ChargingStations row for ${chgA}`);
    const evA = (await pool.query(`SELECT id, "evseTypeId" FROM "Evses" WHERE "stationId" = $1 ORDER BY "evseTypeId"`, [csA.id])).rows;
    assert.equal(evA.length, 2, `NEW_CHARGER must provision 2 Evses linked by stationId=${csA.id}, got ${evA.length}`);
    const conA = (await pool.query(`SELECT "connectorId" FROM "Connectors" WHERE "stationId" = $1 ORDER BY "connectorId"`, [csA.id])).rows;
    assert.equal(conA.length, 2, `NEW_CHARGER must provision 2 Connectors linked by stationId=${csA.id}, got ${conA.length}`);

    // Flow B: Charger Request approval
    const resB = await fetch(`http://127.0.0.1:${httpPort}/data/admin/approvals/${aprB}/action`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${saTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'approve' }),
    });
    assert.equal(resB.status, 200);

    const csB = (await pool.query(`SELECT id FROM "ChargingStations" WHERE "ocppConnectionName" = $1`, [chgB])).rows[0];
    assert.ok(csB?.id, `Charger Request approval must provision ChargingStations row for ${chgB}`);
    const conB = (await pool.query(`SELECT "connectorId" FROM "Connectors" WHERE "stationId" = $1 AND "connectorId" > 0 ORDER BY "connectorId"`, [csB.id])).rows;
    assert.equal(conB.length, 2, `Charger Request approval must provision 2 gun Connectors linked by stationId=${csB.id}, got ${conB.length}`);

    // Flow C: CRM Charger Request approval
    const resC = await fetch(`http://127.0.0.1:${httpPort}/data/superadmin/charger-requests/${crmC}/action`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${saTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'approve' }),
    });
    assert.equal(resC.status, 200);

    const csC = (await pool.query(`SELECT id FROM "ChargingStations" WHERE "ocppConnectionName" = $1`, [chgC])).rows[0];
    assert.ok(csC?.id, `CRM charger approval must provision ChargingStations row for ${chgC}`);
    const conC = (await pool.query(`SELECT "connectorId" FROM "Connectors" WHERE "stationId" = $1 AND "connectorId" > 0 ORDER BY "connectorId"`, [csC.id])).rows;
    assert.equal(conC.length, 2, `CRM charger approval must provision 2 Connectors linked by stationId=${csC.id}, got ${conC.length}`);

    // Flow D: POST /data/admin/connectors with multiple evseIds and string stationId
    const ocppConn = `CHG-CONN-${ts}`;
    const c1 = await fetch(`http://127.0.0.1:${httpPort}/data/admin/connectors`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${saTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ocppConnectionName: ocppConn, evseId: '1', connectorId: 1, stationId: 'STN-TEST-18', type: 'CCS2' }),
    });
    assert.equal(c1.status, 200, `Connector #1 failed: ${await c1.clone().text()}`);

    const c2 = await fetch(`http://127.0.0.1:${httpPort}/data/admin/connectors`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${saTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ocppConnectionName: ocppConn, evseId: '2', connectorId: 2, stationId: 'STN-TEST-18', type: 'CCS2' }),
    });
    assert.equal(c2.status, 200, `Connector #2 failed: ${await c2.clone().text()}`);
  } finally {
    if (server) await server.shutdown().catch(() => {});
    if (pool) await pool.end().catch(() => {});
    dropTempDatabase({ tempDb, ...cfg });
    await cleanupTempRabbitVhost(cfg.amqpUrl, tempVhost);
  }
});
