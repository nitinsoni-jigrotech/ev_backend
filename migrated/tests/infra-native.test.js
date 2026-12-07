import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  validateTargetDatabaseConfig,
  createNewDatabase,
} from '../infra/scripts/create-new-db.js';
import ecosystemConfig from '../ecosystem.config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migratedRoot = path.resolve(__dirname, '..');

describe('infra-native module', () => {
  it('validates .env.example targets jakhar_ev_new and avoids legacy citrine DB or real secrets', () => {
    const envExample = fs.readFileSync(path.join(migratedRoot, '.env.example'), 'utf8');
    assert.match(envExample, /DB_NAME=jakhar_ev_new/);
    assert.match(envExample, /DB_USER=jakhar_ev_user/);
    assert.match(envExample, /JWT_SECRET=CHANGE_ME_/);
    assert.match(envExample, /AMQP_URL=amqp:\/\/guest:guest@127\.0\.0\.1:5672\/jakhar_ev/);
    assert.doesNotMatch(envExample, /^DB_NAME=citrine$/m);
    assert.doesNotMatch(envExample, /^BOOTSTRAP_CITRINEOS_DATABASE_NAME=citrine$/m);
  });

  it('validates ecosystem.config.js targets src/server.js in fork mode', () => {
    assert.ok(Array.isArray(ecosystemConfig.apps));
    assert.equal(ecosystemConfig.apps.length, 1);
    const app = ecosystemConfig.apps[0];
    assert.equal(app.name, 'jakhar-ev-server');
    assert.equal(app.script, './src/server.js');
    assert.equal(app.exec_mode, 'fork');
    assert.equal(app.kill_timeout, 30000);
    assert.equal(app.env_production.NODE_ENV, 'production');
  });

  it('validates Nginx configuration covers HTTP, Socket.IO, EV live WS, OCPP WS, and 20MB limit', () => {
    const nginxConf = fs.readFileSync(
      path.join(migratedRoot, 'infra/nginx/jakhar-ev.conf'),
      'utf8',
    );
    assert.match(nginxConf, /client_max_body_size 20m;/);
    assert.match(nginxConf, /location \/socket\.io\//);
    assert.match(nginxConf, /location ~ \^\/data\/ev\/charging\/\[\^\/\]\+\/socket\$/);
    assert.match(nginxConf, /proxy_set_header Upgrade \$http_upgrade;/);
    assert.match(nginxConf, /server 127\.0\.0\.1:8080;/);
    assert.match(nginxConf, /server 127\.0\.0\.1:8081;/);
    assert.match(nginxConf, /server 127\.0\.0\.1:8082;/);
  });

  it('validates 001_schema.sql and 002_seed_defaults.sql contain Core OCPP, Jakhar, and AuthV1 tables', () => {
    const schemaSql = fs.readFileSync(
      path.join(migratedRoot, 'infra/sql/001_schema.sql'),
      'utf8',
    );
    const seedSql = fs.readFileSync(
      path.join(migratedRoot, 'infra/sql/002_seed_defaults.sql'),
      'utf8',
    );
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

  it('checks README.md and platform helper scripts exist', () => {
    for (const rel of [
      'README.md',
      'infra/scripts/create-new-db.ps1',
      'infra/scripts/create-new-db.sh',
    ]) {
      const content = fs.readFileSync(path.join(migratedRoot, rel), 'utf8');
      assert.ok(content.length > 20, `${rel} should be non-empty`);
    }
  });
});
