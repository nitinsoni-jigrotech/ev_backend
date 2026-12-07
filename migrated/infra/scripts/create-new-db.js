#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Client } from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migratedRoot = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(migratedRoot, '.env') });

const SAFE_PG_IDENTIFIER = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const FORBIDDEN_LEGACY_DBS = new Set(['citrine', 'citrine_prod', 'citrine_old']);

export function validateTargetDatabaseConfig(env = process.env) {
  const targetDb = env.DB_NAME || env.DB_DATABASE || env.BOOTSTRAP_CITRINEOS_DATABASE_NAME || 'jakhar_ev_new';
  const targetUser = env.DB_USER || env.DB_USERNAME || env.BOOTSTRAP_CITRINEOS_DATABASE_USERNAME || 'jakhar_ev_user';
  const targetPass = env.DB_PASS || env.DB_PASSWORD || env.BOOTSTRAP_CITRINEOS_DATABASE_PASSWORD || '';

  if (FORBIDDEN_LEGACY_DBS.has(String(targetDb).toLowerCase())) {
    throw new Error(`Refusing to touch forbidden legacy database "${targetDb}". Point DB_NAME to a new DB such as jakhar_ev_new.`);
  }
  if (!SAFE_PG_IDENTIFIER.test(targetDb)) {
    throw new Error(`Invalid DB identifier "${targetDb}"`);
  }
  if (!SAFE_PG_IDENTIFIER.test(targetUser)) {
    throw new Error(`Invalid DB user identifier "${targetUser}"`);
  }

  return {
    host: env.DB_HOST || env.BOOTSTRAP_CITRINEOS_DATABASE_HOST || '127.0.0.1',
    port: Number(env.DB_PORT || env.BOOTSTRAP_CITRINEOS_DATABASE_PORT || 5432),
    adminUser: env.PG_ADMIN_USER || 'postgres',
    adminPassword: env.PG_ADMIN_PASSWORD || env.PGPASSWORD || '',
    adminDb: env.PG_ADMIN_DB || 'postgres',
    targetDb,
    targetUser,
    targetPass,
  };
}

export async function createNewDatabase(options = {}) {
  const cfg = validateTargetDatabaseConfig(options.env || process.env);
  const clientFactory = options.clientFactory || ((c) => new Client(c));

  const adminClient = clientFactory({
    host: cfg.host,
    port: cfg.port,
    user: cfg.adminUser,
    password: cfg.adminPassword,
    database: cfg.adminDb,
  });

  await adminClient.connect();
  try {
    const roleCheck = await adminClient.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [cfg.targetUser]);
    if (roleCheck.rowCount === 0 && cfg.targetUser !== cfg.adminUser) {
      await adminClient.query(`CREATE ROLE "${cfg.targetUser}" LOGIN PASSWORD '${cfg.targetPass.replace(/'/g, "''")}'`);
    }

    const dbCheck = await adminClient.query('SELECT 1 FROM pg_database WHERE datname = $1', [cfg.targetDb]);
    if (dbCheck.rowCount === 0) {
      await adminClient.query(`CREATE DATABASE "${cfg.targetDb}" OWNER "${cfg.targetUser}"`);
    }
  } finally {
    await adminClient.end();
  }

  const targetClient = clientFactory({
    host: cfg.host,
    port: cfg.port,
    user: cfg.adminUser,
    password: cfg.adminPassword,
    database: cfg.targetDb,
  });

  await targetClient.connect();
  try {
    await targetClient.query('CREATE EXTENSION IF NOT EXISTS postgis;');
    await targetClient.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');

    const sqlDir = path.join(migratedRoot, 'infra', 'sql');
    if (options.schemaSqlPath) {
      const customSchemaSql = fs.readFileSync(options.schemaSqlPath, 'utf8');
      await targetClient.query(customSchemaSql);
    } else if (!options.skipSchemaLoad) {
      const schemaSql = fs.readFileSync(path.join(sqlDir, '001_schema.sql'), 'utf8');
      await targetClient.query(schemaSql);
    }

    if (!options.skipSeed) {
      const seedSql = fs.readFileSync(path.join(sqlDir, '002_seed_defaults.sql'), 'utf8');
      await targetClient.query(seedSql);
    }

    await targetClient.query(`GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO "${cfg.targetUser}";`);
    await targetClient.query(`GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO "${cfg.targetUser}";`);
  } finally {
    await targetClient.end();
  }

  return { created: cfg.targetDb, owner: cfg.targetUser };
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  const args = new Set(process.argv.slice(2));
  const schemaPathArg = process.argv.find((a) => a.startsWith('--schema-file='))?.split('=')[1];
  createNewDatabase({
    skipSchemaLoad: args.has('--create-db-only'),
    skipSeed: args.has('--skip-seed'),
    schemaSqlPath: schemaPathArg ? path.resolve(schemaPathArg) : undefined,
  })
    .then((res) => {
      console.log(`Database "${res.created}" ready (owner=${res.owner}).`);
    })
    .catch((err) => {
      console.error('Failed to provision new database:', err.message);
      process.exit(1);
    });
}
