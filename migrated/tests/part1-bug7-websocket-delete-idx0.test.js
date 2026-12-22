import assert from 'node:assert/strict';
import nodeTest from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { ConfigStoreFactory, createDefaultConfig, defineConfig, loadBootstrapConfig } from '../src/common/config/index.js';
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

nodeTest('Bug #7 unit: DELETE /data/ocpprouter/websocket removes websocket at index 0 cleanly', async () => {
  const sysCfg = defineConfig(createDefaultConfig({ ...process.env, JWT_SECRET: 'bug7-unit-secret-32-chars-minimum' }), process.env);
  const firstId = sysCfg.util.networkConnection.websocketServers[0].id;
  const initialCount = sysCfg.util.networkConnection.websocketServers.length;
  assert.ok(initialCount >= 2);

  let savedCfg = null;
  const origFactory = ConfigStoreFactory.getInstance;
  ConfigStoreFactory.getInstance = () => ({
    saveConfig: async (cfg) => { savedCfg = cfg; },
    fetchConfig: async () => sysCfg,
  });

  try {
    const container = buildRouteContainer({
      skipFirebaseInit: true,
      skipAuthEnvLog: true,
      skipEventListeners: true,
      systemConfig: sysCfg,
    });
    const app = express();
    app.use(express.json());
    app.use(createOcppRouter(container));

    const delRes = await requestApp(app, 'DELETE', `/data/ocpprouter/websocket?id=${encodeURIComponent(firstId)}`);
    assert.equal(delRes.status, 200);
    assert.equal(
      sysCfg.util.networkConnection.websocketServers.length,
      initialCount - 1,
      `Expected index-0 websocket ${firstId} to be deleted (count ${initialCount} -> ${initialCount - 1})`,
    );
    assert.equal(
      sysCfg.util.networkConnection.websocketServers.some((w) => w.id === firstId),
      false,
      `Deleted id ${firstId} must not remain in websocketServers`,
    );
    assert.ok(savedCfg, 'ConfigStoreFactory.saveConfig must be called when index-0 websocket is removed');
  } finally {
    ConfigStoreFactory.getInstance = origFactory;
  }
});

nodeTest('Bug #7 clone: DELETE /data/ocpprouter/websocket removes index-0 websocket in live server', async (t) => {
  const cfg = resolveDbConnection();
  const ts = String(Date.now()).slice(-6);
  const tempDb = `jakhar_bug7_${ts}`;
  const tempVhost = `bug7_${ts}`;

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

    const httpPort = 29270;
    const wsPort0 = 29271;
    const wsPort1 = 29272;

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
      AMQP_EXCHANGE: `bug7_ex_${ts}`,
      JWT_SECRET: cfg.merged.JWT_SECRET || 'bug7-test-secret-32-chars-minimum',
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

    const beforeRes = await fetch(`http://127.0.0.1:${httpPort}/data/ocpprouter/websocket`, {
      headers: { Authorization: `Bearer ${saTok}` },
    });
    const beforeList = await beforeRes.json();
    assert.ok(beforeList.length >= 2);
    const firstId = beforeList[0].id;

    const delRes = await fetch(`http://127.0.0.1:${httpPort}/data/ocpprouter/websocket?id=${encodeURIComponent(firstId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${saTok}` },
    });
    assert.equal(delRes.status, 200);

    const afterRes = await fetch(`http://127.0.0.1:${httpPort}/data/ocpprouter/websocket`, {
      headers: { Authorization: `Bearer ${saTok}` },
    });
    const afterList = await afterRes.json();
    assert.equal(afterList.length, beforeList.length - 1, `Expected index-0 websocket ${firstId} deleted`);
    assert.equal(afterList.some((w) => w.id === firstId), false);
  } finally {
    if (server) await server.shutdown().catch(() => {});
    if (pool) await pool.end().catch(() => {});
    dropTempDatabase({ tempDb, ...cfg });
    await cleanupTempRabbitVhost(cfg.amqpUrl, tempVhost);
  }
});
