import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

import {
  validateTargetDatabaseConfig,
  createNewDatabase,
} from '../infra/scripts/create-new-db.js';
import ecosystemConfig from '../ecosystem.config.js';
import { createDefaultConfig, defineConfig, loadBootstrapConfig } from '../src/common/config/index.js';
import { hasDbPool, setDbPool } from '../src/common/db/index.js';
import { MemoryCache } from '../src/common/integrations/cache.js';
import { CitrineExpressServer } from '../src/server.js';
import { invokeExpressApp as requestApp } from './helpers/httpMock.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migratedRoot = path.resolve(__dirname, '..');

describe('infra-native module', () => {
  it('validates .env.example targets ev_cms, APP_NAME=all, all ports, and avoids legacy citrine DB', () => {
    const envExample = fs.readFileSync(path.join(migratedRoot, '.env.example'), 'utf8');
    assert.match(envExample, /^APP_NAME=all$/m);
    assert.match(envExample, /^PORT=9080$/m);
    assert.match(envExample, /^WS_PORT_0=9081$/m);
    assert.match(envExample, /^WS_PORT_1=9082$/m);
    assert.match(envExample, /^WS_PORT_2=9443$/m);
    assert.match(envExample, /^WS_PORT_3=9444$/m);
    assert.match(envExample, /^DB_NAME=ev_cms$/m);
    assert.match(envExample, /^DB_USER=ev_cms_user$/m);
    assert.match(envExample, /^JWT_SECRET=CHANGE_ME_/m);
    assert.match(envExample, /^AMQP_URL=amqp:\/\/guest:guest@127\.0\.0\.1:5672\/ev_cms$/m);
    assert.match(envExample, /^AMQP_EXCHANGE=ev_cms$/m);
    assert.match(envExample, /^MANUAL_DATA_COPY_CONFIRM=NO$/m);
    assert.doesNotMatch(envExample, /^DB_NAME=citrine$/m);
    assert.doesNotMatch(envExample, /^BOOTSTRAP_CITRINEOS_DATABASE_NAME=citrine$/m);
  });

  it('validates ecosystem.config.js targets src/server.js as single process with APP_NAME=all', () => {
    assert.ok(Array.isArray(ecosystemConfig.apps));
    assert.equal(ecosystemConfig.apps.length, 1);
    const app = ecosystemConfig.apps[0];
    assert.equal(app.name, 'ev-cms-server');
    assert.equal(app.script, './src/server.js');
    assert.equal(app.instances, 1);
    assert.equal(app.exec_mode, 'fork');
    assert.equal(app.kill_timeout, 30000);
    assert.equal(app.env.APP_NAME, 'all');
    assert.equal(app.env_production.APP_NAME, 'all');
    assert.equal(app.env_production.NODE_ENV, 'production');
  });

  it('validates Nginx configuration covers HTTP, Socket.IO, EV live WS, OCPP WS, upgrade headers, and 20MB limit', () => {
    const nginxConf = fs.readFileSync(
      path.join(migratedRoot, 'infra/nginx/jakhar-ev.conf'),
      'utf8',
    );
    assert.match(nginxConf, /client_max_body_size 20m;/);
    assert.match(nginxConf, /location \/socket\.io\//);
    assert.match(nginxConf, /location ~ \^\/data\/ev\/charging\/\[\^\/\]\+\/socket\$/);
    assert.match(nginxConf, /proxy_set_header Upgrade \$http_upgrade;/);
    assert.match(nginxConf, /proxy_set_header Connection \$connection_upgrade;/);
    assert.match(nginxConf, /server 127\.0\.0\.1:8080;/);
    assert.match(nginxConf, /server 127\.0\.0\.1:8081;/);
    assert.match(nginxConf, /server 127\.0\.0\.1:8082;/);
  });

  it('validates 001_schema.sql, 002_seed_defaults.sql, and 003_optional_data_copy_post.sql', () => {
    const schemaSql = fs.readFileSync(
      path.join(migratedRoot, 'infra/sql/001_schema.sql'),
      'utf8',
    );
    const seedSql = fs.readFileSync(
      path.join(migratedRoot, 'infra/sql/002_seed_defaults.sql'),
      'utf8',
    );
    const postCopySql = fs.readFileSync(
      path.join(migratedRoot, 'infra/sql/003_optional_data_copy_post.sql'),
      'utf8',
    );
    assert.match(schemaSql, /CREATE EXTENSION IF NOT EXISTS postgis;/);
    for (const table of [
      '"Tenants"',
      '"ChargingStations"',
      '"Transactions"',
      '"Users"',
      '"Stations"',
      '"Bookings"',
      '"Invoices"',
      '"Settlements"',
      '"AuthIdentities"',
      '"AuthRefreshTokens"',
      '"AuthMpinCredentials"',
    ]) {
      assert.ok(schemaSql.includes(`CREATE TABLE IF NOT EXISTS ${table}`), `Missing DDL for ${table}`);
    }
    assert.match(seedSql, /INSERT INTO "Tenants"/);
    assert.match(seedSql, /INSERT INTO "RoleConfigs"/);
    assert.match(seedSql, /INSERT INTO "PaymentGatewayConfigs"/);
    assert.match(postCopySql, /pg_get_serial_sequence/);
  });

  it('rejects forbidden legacy database names in validateTargetDatabaseConfig', () => {
    for (const badDb of ['citrine', 'citrine_prod', 'citrine_old']) {
      assert.throws(
        () => validateTargetDatabaseConfig({ DB_NAME: badDb }),
        /Refusing to touch forbidden legacy database/,
      );
    }
    assert.throws(
      () => validateTargetDatabaseConfig({ DB_NAME: 'bad; DROP TABLE' }),
      /Invalid DB identifier/,
    );
    const ok = validateTargetDatabaseConfig({
      DB_NAME: 'jakhar_ev_new',
      DB_USER: 'jakhar_ev_user',
      DB_PASS: 'secret123',
    });
    assert.equal(ok.targetDb, 'jakhar_ev_new');
    assert.equal(ok.targetUser, 'jakhar_ev_user');
  });

  it('executes createNewDatabase against a mocked pg Client without touching real PostgreSQL', async () => {
    const executedQueries = [];
    const clientFactory = (cfg) => ({
      cfg,
      async connect() {},
      async query(sql, params = []) {
        executedQueries.push({ db: cfg.database, sql, params });
        if (sql.includes('FROM pg_roles')) return { rowCount: 0, rows: [] };
        if (sql.includes('FROM pg_database')) return { rowCount: 0, rows: [] };
        return { rowCount: 1, rows: [] };
      },
      async end() {},
    });

    const result = await createNewDatabase({
      env: {
        DB_NAME: 'jakhar_ev_new',
        DB_USER: 'jakhar_ev_user',
        DB_PASS: "p@ss'word",
        PG_ADMIN_USER: 'postgres',
      },
      clientFactory,
    });

    assert.deepEqual(result, { created: 'jakhar_ev_new', owner: 'jakhar_ev_user' });
    assert.ok(executedQueries.some((q) => q.sql.includes('CREATE ROLE "jakhar_ev_user"')));
    assert.ok(executedQueries.some((q) => q.sql.includes('CREATE DATABASE "jakhar_ev_new"')));
    assert.ok(executedQueries.some((q) => q.db === 'jakhar_ev_new' && q.sql.includes('CREATE EXTENSION IF NOT EXISTS postgis')));
    assert.ok(
      executedQueries.some(
        (q) => q.db === 'jakhar_ev_new' && q.sql.includes('CREATE TABLE IF NOT EXISTS "AuthIdentities"'),
      ),
    );
    assert.ok(
      executedQueries.some(
        (q) => q.db === 'jakhar_ev_new' && q.sql.includes('INSERT INTO "RoleConfigs"'),
      ),
    );
  });

  it('checks README.md, start/stop scripts, and DB scripts document ports, native setup, pg_dump, and manual opt-in', () => {
    const readme = fs.readFileSync(path.join(migratedRoot, 'README.md'), 'utf8');
    for (const token of ['8080', '8081', '8082', '8443', '8444', 'PostGIS', 'RabbitMQ', 'Hasura', 'MinIO']) {
      assert.ok(readme.includes(token), `README.md missing "${token}"`);
    }

    for (const rel of [
      'infra/scripts/start.ps1',
      'infra/scripts/stop.ps1',
      'infra/scripts/start.sh',
      'infra/scripts/stop.sh',
      'infra/scripts/create-new-db.ps1',
      'infra/scripts/create-new-db.sh',
    ]) {
      const content = fs.readFileSync(path.join(migratedRoot, rel), 'utf8');
      assert.ok(content.length > 50, `${rel} should be non-empty`);
    }

    const dbSh = fs.readFileSync(path.join(migratedRoot, 'infra/scripts/create-new-db.sh'), 'utf8');
    const dbPs1 = fs.readFileSync(path.join(migratedRoot, 'infra/scripts/create-new-db.ps1'), 'utf8');
    assert.match(dbSh, /pg_dump --schema-only/);
    assert.match(dbSh, /MANUAL_DATA_COPY_CONFIRM/);
    assert.match(dbPs1, /pg_dump --schema-only/);
    assert.match(dbPs1, /MANUAL_DATA_COPY_CONFIRM/);
  });

  it('verifies /health, /health/live, /health/ready and graceful shutdown on real servers', async () => {
    process.env.JWT_SECRET = 'infra-health-test-secret';
    setDbPool({
      query: async (sql) => (sql.includes('SELECT 1') ? { rows: [{ ok: 1 }] } : { rows: [] }),
      end: async () => {},
    });

    const bootstrapConfig = loadBootstrapConfig(process.env);
    const systemConfig = defineConfig(createDefaultConfig(process.env), process.env);
    systemConfig.centralSystem.host = '127.0.0.1';
    systemConfig.centralSystem.port = 0;
    systemConfig.util.networkConnection.websocketServers[0].port = 0;
    systemConfig.util.networkConnection.websocketServers[1].port = 0;

    const srv = new CitrineExpressServer({
      bootstrapConfig,
      systemConfig,
      cache: new MemoryCache(),
      connectBroker: false,
      deferWebsocketStart: false,
      initModuleHandlers: false,
      runStartupTasks: false,
      registerSignals: false,
      logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
    });

    await srv.start();
    assert.ok(srv.httpServer.address().port > 0);

    try {
      for (const endpoint of ['/health', '/health/live', '/health/ready']) {
        const res = await requestApp(srv.app, 'GET', endpoint);
        assert.equal(res.status, 200, `${endpoint} should return 200`);
        assert.match(res.headers['content-type'] || '', /application\/health\+json/);
        assert.equal(res.json.status, 'pass');
        if (endpoint === '/health/ready') {
          assert.equal(res.json.checks.database.status, 'pass');
          assert.equal(res.json.checks.cache.status, 'pass');
          assert.equal(res.json.checks['websocket:0'].status, 'pass');
          assert.equal(res.json.checks['websocket:1'].status, 'pass');
        }
      }
    } finally {
      await srv.shutdown();
    }

    assert.equal(srv.httpServer.listening, false);
    for (const wsSrv of srv.networkConnection.getHttpServers().values()) {
      assert.equal(wsSrv.listening, false);
    }
    assert.equal(hasDbPool(), false);
    const readyResAfter = await requestApp(srv.app, 'GET', '/health/ready');
    assert.equal(readyResAfter.status, 503);
    assert.equal(readyResAfter.json.status, 'fail');
    assert.equal(readyResAfter.json.checks.shutdown.error, 'shutting down');
  });

  it('verifies child process starts, serves /health, /health/live, /health/ready, and exits cleanly with code 0 on SIGINT', { timeout: 100000 }, async () => {
    const childCode = `
      import { setDbPool } from './src/common/db/index.js';
      import { createDefaultConfig, defineConfig, loadBootstrapConfig } from './src/common/config/index.js';
      import { MemoryCache } from './src/common/integrations/cache.js';
      import { CitrineExpressServer } from './src/server.js';
      import { invokeExpressApp } from './tests/helpers/httpMock.js';

      process.env.JWT_SECRET = 'child-health-secret';
      setDbPool({
        query: async () => ({ rows: [{ ok: 1 }] }),
        end: async () => {},
      });
      const bootstrapConfig = loadBootstrapConfig(process.env);
      const systemConfig = defineConfig(createDefaultConfig(process.env), process.env);
      systemConfig.centralSystem.host = '127.0.0.1';
      systemConfig.centralSystem.port = 0;
      systemConfig.util.networkConnection.websocketServers[0].port = 0;
      systemConfig.util.networkConnection.websocketServers[1].port = 0;

      const srv = new CitrineExpressServer({
        bootstrapConfig,
        systemConfig,
        cache: new MemoryCache(),
        connectBroker: false,
        initModuleHandlers: false,
        runStartupTasks: false,
        logger: { info: (m) => console.log(m), warn: () => {}, error: (m) => console.error(m) },
      });
      await srv.start();
      const h = await invokeExpressApp(srv.app, 'GET', '/health');
      const hl = await invokeExpressApp(srv.app, 'GET', '/health/live');
      const hr = await invokeExpressApp(srv.app, 'GET', '/health/ready');
      console.log('HEALTH_CHECKS=' + JSON.stringify({ h: h.status, hl: hl.status, hr: hr.status, ready: hr.json.status }));
      process.emit('SIGINT');
    `;

    const child = spawn(process.execPath, ['--input-type=module', '-e', childCode], {
      cwd: migratedRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });

    const exitCode = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error(`Child did not exit cleanly within 90s. stdout=${stdout} stderr=${stderr}`));
      }, 90000);
      child.on('exit', (code) => {
        clearTimeout(timer);
        resolve(code);
      });
    });

    assert.equal(exitCode, 0, `stderr=${stderr}`);
    assert.match(stdout, /"h":200,"hl":200,"hr":200,"ready":"pass"/);
    assert.match(stdout, /Graceful shutdown initiated/);
    assert.match(stdout, /Shutdown complete/);
  });

  it('enforces sequential test runner (--test-concurrency=1) and explicit CI-only skip labeling', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(migratedRoot, 'package.json'), 'utf8'));
    assert.match(pkg.scripts.test, /--test-concurrency=1\b/, 'package.json test script must run clone tests sequentially');

    const testsDir = path.join(migratedRoot, 'tests');
    const files = fs.readdirSync(testsDir).filter((f) => f.endsWith('.test.js'));
    for (const f of files) {
      const src = fs.readFileSync(path.join(testsDir, f), 'utf8');
      if (f !== 'infra-native.test.js' && src.includes('t.skip(')) {
        assert.match(
          src,
          /t\.skip\([^)]*CI-only skip:/,
          `${f} must label any skip explicitly with "(CI-only skip: ...)"`,
        );
      }
      if (/cloneTempDatabase\(/.test(src)) {
        assert.match(src, /skipIfCiOnly\(/, `${f} must guard local clone failures via skipIfCiOnly() so local runs report 0 skipped`);
      }
    }
  });
});
