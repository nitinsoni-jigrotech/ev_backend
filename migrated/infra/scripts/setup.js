#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Client } from 'pg';
import { createNewDatabase, validateTargetDatabaseConfig } from './create-new-db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migratedRoot = path.resolve(__dirname, '../..');

function ensureEnvFile() {
  const envPath = path.join(migratedRoot, '.env');
  const examplePath = path.join(migratedRoot, '.env.example');
  if (!fs.existsSync(envPath)) {
    if (!fs.existsSync(examplePath)) {
      throw new Error('Neither .env nor .env.example found in migrated root.');
    }
    fs.copyFileSync(examplePath, envPath);
    console.log('[setup] Created .env from .env.example — fill in DB_PASS / JWT_SECRET / credentials as needed.');
  }
  dotenv.config({ path: envPath, override: false });
}

function ensureDirectories() {
  const dirs = [
    'logs',
    'logs/system',
    'logs/charging',
    'logs/charger-logs',
    'logs/payment',
    'uploads',
    'data',
  ];
  for (const rel of dirs) {
    fs.mkdirSync(path.join(migratedRoot, rel), { recursive: true });
  }
}

function runPgTool(cmd, args, password) {
  const env = { ...process.env };
  if (password) env.PGPASSWORD = password;
  execFileSync(cmd, args, { env, stdio: 'inherit', cwd: migratedRoot });
}

async function ensureDatabase() {
  const cfg = validateTargetDatabaseConfig(process.env);
  const adminClient = new Client({
    host: cfg.host,
    port: cfg.port,
    user: cfg.adminUser,
    password: cfg.adminPassword,
    database: cfg.adminDb,
  });

  await adminClient.connect();
  let dbExists = false;
  try {
    const dbRes = await adminClient.query('SELECT 1 FROM pg_database WHERE datname = $1', [cfg.targetDb]);
    dbExists = dbRes.rowCount > 0;
  } finally {
    await adminClient.end();
  }

  let tableCount = 0;
  if (dbExists) {
    const checkClient = new Client({
      host: cfg.host,
      port: cfg.port,
      user: cfg.adminUser,
      password: cfg.adminPassword,
      database: cfg.targetDb,
    });
    await checkClient.connect();
    try {
      await checkClient.query('CREATE EXTENSION IF NOT EXISTS postgis;');
      await checkClient.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
      const r = await checkClient.query(
        "SELECT count(*)::int AS cnt FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'spatial_ref_sys'",
      );
      tableCount = r.rows[0]?.cnt || 0;
    } finally {
      await checkClient.end();
    }
  }

  if (!dbExists || tableCount === 0) {
    const usePgDump = process.env.USE_PG_DUMP_SCHEMA === 'true' && process.env.SOURCE_DB_NAME;
    if (usePgDump) {
      const srcDb = process.env.SOURCE_DB_NAME;
      const srcHost = process.env.SOURCE_DB_HOST || cfg.host;
      const srcPort = String(process.env.SOURCE_DB_PORT || cfg.port);
      const srcUser = process.env.SOURCE_DB_USER || cfg.adminUser;
      const srcPass = process.env.SOURCE_DB_PASS || cfg.adminPassword;
      const dumpFile = path.join(migratedRoot, 'infra', 'sql', 'generated_schema_dump.sql');

      await createNewDatabase({ skipSchemaLoad: true, skipSeed: true });
      runPgTool(
        'pg_dump',
        ['--schema-only', '--no-owner', '--no-privileges', '-h', srcHost, '-p', srcPort, '-U', srcUser, '-d', srcDb, '-f', dumpFile],
        srcPass,
      );
      execFileSync(process.execPath, [path.join(__dirname, 'sanitize-pg-dump.js'), dumpFile], {
        stdio: 'inherit',
        cwd: migratedRoot,
      });
      runPgTool(
        'psql',
        ['-v', 'ON_ERROR_STOP=1', '-h', cfg.host, '-p', String(cfg.port), '-U', cfg.adminUser, '-d', cfg.targetDb, '-f', dumpFile],
        cfg.adminPassword,
      );
      runPgTool(
        'psql',
        [
          '-v',
          'ON_ERROR_STOP=1',
          '-h',
          cfg.host,
          '-p',
          String(cfg.port),
          '-U',
          cfg.adminUser,
          '-d',
          cfg.targetDb,
          '-f',
          path.join(migratedRoot, 'infra', 'sql', '002_seed_defaults.sql'),
        ],
        cfg.adminPassword,
      );
      runPgTool(
        'psql',
        [
          '-v',
          'ON_ERROR_STOP=1',
          '-h',
          cfg.host,
          '-p',
          String(cfg.port),
          '-U',
          cfg.adminUser,
          '-d',
          cfg.targetDb,
          '-c',
          `GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO "${cfg.targetUser}"; GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO "${cfg.targetUser}";`,
        ],
        cfg.adminPassword,
      );
      console.log(`[setup] Provisioned "${cfg.targetDb}" from read-only pg_dump schema of "${srcDb}".`);
    } else {
      await createNewDatabase();
      console.log(`[setup] Provisioned "${cfg.targetDb}" from infra/sql/001_schema.sql + 002_seed_defaults.sql.`);
    }
  } else {
    console.log(`[setup] Database "${cfg.targetDb}" already exists (${tableCount} tables) with PostGIS enabled.`);
  }

  return cfg;
}

async function ensureRabbitMqVhost() {
  const amqpUrlStr = process.env.AMQP_URL || 'amqp://guest:guest@127.0.0.1:5672/jakhar_ev_new';
  let parsed;
  try {
    parsed = new URL(amqpUrlStr);
  } catch {
    console.warn('[setup] Skipping RabbitMQ vhost check (invalid AMQP_URL).');
    return;
  }

  const vhost = decodeURIComponent((parsed.pathname || '/').replace(/^\/+/, '')) || '/';
  const user = decodeURIComponent(parsed.username || 'guest');
  const pass = decodeURIComponent(parsed.password || 'guest');
  const host = parsed.hostname || '127.0.0.1';
  const mgmtBase = (process.env.RABBITMQ_MGMT_URL || `http://${host}:15672`).replace(/\/+$/, '');
  const auth = `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;

  try {
    const encodedVhost = encodeURIComponent(vhost);
    const getRes = await fetch(`${mgmtBase}/api/vhosts/${encodedVhost}`, {
      headers: { Authorization: auth },
    });
    if (getRes.status === 404) {
      const putVhost = await fetch(`${mgmtBase}/api/vhosts/${encodedVhost}`, {
        method: 'PUT',
        headers: { Authorization: auth, 'Content-Type': 'application/json' },
      });
      if (!putVhost.ok) {
        throw new Error(`HTTP ${putVhost.status} creating vhost ${vhost}`);
      }
      console.log(`[setup] Created RabbitMQ vhost "${vhost}".`);
    } else if (!getRes.ok) {
      throw new Error(`HTTP ${getRes.status} checking vhost ${vhost}`);
    }

    const permRes = await fetch(
      `${mgmtBase}/api/permissions/${encodedVhost}/${encodeURIComponent(user)}`,
      {
        method: 'PUT',
        headers: { Authorization: auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ configure: '.*', write: '.*', read: '.*' }),
      },
    );
    if (!permRes.ok) {
      throw new Error(`HTTP ${permRes.status} setting permissions for "${user}" on "${vhost}"`);
    }
    console.log(`[setup] RabbitMQ vhost "${vhost}" ready (user=${user}).`);
  } catch (err) {
    console.warn(`[setup] Warning: Could not verify/create RabbitMQ vhost "${vhost}" via ${mgmtBase}: ${err.message}`);
  }
}

async function main() {
  ensureEnvFile();
  ensureDirectories();
  const dbCfg = await ensureDatabase();
  await ensureRabbitMqVhost();
  console.log(`[setup] Complete. Target DB=${dbCfg.targetDb}, user=${dbCfg.targetUser}. Start with: npm run start:local`);
}

main().catch((err) => {
  console.error('[setup] Failed:', err.message || err);
  process.exit(1);
});
