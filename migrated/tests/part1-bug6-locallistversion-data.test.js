import assert from 'node:assert/strict';
import nodeTest from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import pg from 'pg';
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

nodeTest('Bug #6 unit: GET /data/evdriver/localListVersion queries localAuthListRepository scoped by ocppConnectionName', async () => {
  let authQueried = false;
  const capturedQueries = [];
  const container = buildRouteContainer({
    skipFirebaseInit: true,
    skipAuthEnvLog: true,
    skipEventListeners: true,
  });

  container.repositories.authorizationRepository = {
    readAllByQuery: async () => {
      authQueried = true;
      return [{ id: 1 }, { id: 2 }];
    },
  };
  container.repositories.localAuthListRepository = {
    readOnlyOneByQuery: async (tenantId, q) => {
      capturedQueries.push({ tenantId, q });
      const name = q?.where?.ocppConnectionName;
      if (name === 'STN_A') return { id: 10, tenantId: 1, ocppConnectionName: 'STN_A', versionNumber: 3 };
      if (name === 'STN_B') return { id: 11, tenantId: 1, ocppConnectionName: 'STN_B', versionNumber: 5 };
      return null;
    },
    readAllByQuery: async (tenantId, q) => {
      capturedQueries.push({ tenantId, q });
      const rows = [
        { id: 10, tenantId: 1, ocppConnectionName: 'STN_A', versionNumber: 3 },
        { id: 11, tenantId: 1, ocppConnectionName: 'STN_B', versionNumber: 5 },
      ];
      const name = q?.where?.ocppConnectionName;
      return name ? rows.filter((r) => r.ocppConnectionName === name) : rows;
    },
  };

  const app = express();
  app.use(express.json());
  app.use(createOcppRouter(container));
  app.use((err, _req, res, _next) => {
    res.status(err.statusCode || 500).json({ statusCode: err.statusCode || 500, message: err.message });
  });

  const res = await requestApp(app, 'GET', '/data/evdriver/localListVersion?ocppConnectionName=STN_A&tenantId=1');
  assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${JSON.stringify(res.json)}`);
  assert.equal(authQueried, false, 'Must NOT query Authorizations repository');
  assert.equal(res.json.ocppConnectionName, 'STN_A');
  assert.equal(res.json.versionNumber, 3);
  assert.ok(
    capturedQueries.some((c) => c.q?.where?.ocppConnectionName === 'STN_A'),
    `Expected query filtered by ocppConnectionName='STN_A', got ${JSON.stringify(capturedQueries)}`,
  );
});

nodeTest('Bug #6 clone: GET /data/evdriver/localListVersion returns station LocalListVersion row across multiple stations & authorizations', async (t) => {
  const cfg = resolveDbConnection();
  const ts = String(Date.now()).slice(-6);
  const tempDb = `jakhar_bug6_${ts}`;
  const tempVhost = `bug6_${ts}`;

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

    const httpPort = 29260;
    const wsPort0 = 29261;
    const wsPort1 = 29262;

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
      AMQP_EXCHANGE: `bug6_ex_${ts}`,
      JWT_SECRET: cfg.merged.JWT_SECRET || 'bug6-test-secret-32-chars-minimum',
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

    const stA = `CP_B6A_${ts}`;
    const stB = `CP_B6B_${ts}`;
    await pool.query(
      `INSERT INTO "LocalListVersions" ("tenantId", "ocppConnectionName", "versionNumber", "createdAt", "updatedAt")
       VALUES (1, $1, 4, NOW(), NOW()), (1, $2, 9, NOW(), NOW())`,
      [stA, stB],
    );

    const resA = await fetch(`http://127.0.0.1:${httpPort}/data/evdriver/localListVersion?ocppConnectionName=${stA}&tenantId=1`, {
      headers: { Authorization: `Bearer ${saTok}` },
    });
    const bodyA = await resA.json().catch(() => null);
    assert.equal(resA.status, 200, `Expected 200, got ${resA.status}: ${JSON.stringify(bodyA)}`);
    assert.equal(bodyA?.ocppConnectionName, stA);
    assert.equal(bodyA?.versionNumber, 4);

    const resNone = await fetch(`http://127.0.0.1:${httpPort}/data/evdriver/localListVersion?ocppConnectionName=MISSING_${ts}&tenantId=1`, {
      headers: { Authorization: `Bearer ${saTok}` },
    });
    assert.equal(resNone.status, 200);
  } finally {
    if (server) await server.shutdown().catch(() => {});
    if (pool) await pool.end().catch(() => {});
    dropTempDatabase({ tempDb, ...cfg });
    await cleanupTempRabbitVhost(cfg.amqpUrl, tempVhost);
  }
});
