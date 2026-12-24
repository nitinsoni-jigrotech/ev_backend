import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migratedRoot = path.resolve(__dirname, '..');

const { validateTargetDatabaseConfig } = await import(
  pathToFileURL(path.join(migratedRoot, 'infra/scripts/create-new-db.js')).href
);

export function loadEnvMap(envPath = path.join(migratedRoot, '.env')) {
  const out = {};
  if (!fs.existsSync(envPath)) return out;
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

export function resolveDbConnection(env = process.env) {
  const fileEnv = loadEnvMap();
  const merged = { ...fileEnv, ...env };
  const target = validateTargetDatabaseConfig(merged);
  const sourceDb = merged.CLONE_SOURCE_DB || target.targetDb || 'jakhar_ev_new';
  const amqpUrl = merged.AMQP_URL || 'amqp://guest:guest@127.0.0.1:5672';
  return {
    host: target.host,
    port: target.port,
    user: target.adminUser,
    password: target.adminPassword,
    appUser: target.targetUser,
    appPassword: target.targetPass,
    adminDb: target.adminDb,
    sourceDb,
    amqpUrl,
    merged,
  };
}

export function assertSafeTempDbName(tempDb, sourceDb = 'jakhar_ev_new') {
  if (!tempDb || !/^[a-zA-Z0-9_]+$/.test(tempDb)) {
    throw new Error(`Invalid temp DB name: "${tempDb}"`);
  }
  if (tempDb === 'citrine' || tempDb === 'jakhar_ev_new' || tempDb === sourceDb || tempDb === 'postgres') {
    throw new Error(`Refusing to modify protected database "${tempDb}"`);
  }
}

export function cloneTempDatabase({ tempDb, sourceDb, host, port, user, password, appUser, adminDb }) {
  const cfg = resolveDbConnection();
  const effSource = sourceDb || cfg.sourceDb;
  const effHost = host || cfg.host;
  const effPort = Number(port || cfg.port);
  const effAdminUser = user || cfg.user;
  const effAdminPass = password ?? cfg.password;
  const effAppUser = appUser || cfg.appUser || effAdminUser;
  const effAdminDb = adminDb || cfg.adminDb || 'postgres';

  assertSafeTempDbName(tempDb, effSource);

  const pgEnv = { ...process.env, PGPASSWORD: effAdminPass };
  const tmpDump = path.join(os.tmpdir(), `${tempDb}_${Date.now()}.sql`);

  try {
    execFileSync(
      'pg_dump',
      [
        '--format=plain',
        '--no-owner',
        '--no-privileges',
        '-h',
        effHost,
        '-p',
        String(effPort),
        '-U',
        effAdminUser,
        '-f',
        tmpDump,
        effSource,
      ],
      { env: pgEnv, stdio: 'pipe', timeout: 120000 },
    );

    execFileSync(
      process.execPath,
      [path.join(migratedRoot, 'infra/scripts/sanitize-pg-dump.js'), tmpDump],
      { stdio: 'pipe', cwd: migratedRoot },
    );

    execFileSync(
      'psql',
      ['-q', '-v', 'ON_ERROR_STOP=1', '-h', effHost, '-p', String(effPort), '-U', effAdminUser, '-d', effAdminDb, '-c', `DROP DATABASE IF EXISTS "${tempDb}" WITH (FORCE);`],
      { env: pgEnv, stdio: 'pipe' },
    );

    execFileSync(
      'psql',
      ['-q', '-v', 'ON_ERROR_STOP=1', '-h', effHost, '-p', String(effPort), '-U', effAdminUser, '-d', effAdminDb, '-c', `CREATE DATABASE "${tempDb}" OWNER "${effAppUser}";`],
      { env: pgEnv, stdio: 'pipe' },
    );

    execFileSync(
      'psql',
      ['-q', '-v', 'ON_ERROR_STOP=1', '-h', effHost, '-p', String(effPort), '-U', effAdminUser, '-d', tempDb, '-c', 'CREATE EXTENSION IF NOT EXISTS postgis; CREATE EXTENSION IF NOT EXISTS citext; CREATE EXTENSION IF NOT EXISTS pgcrypto;'],
      { env: pgEnv, stdio: 'pipe' },
    );

    execFileSync(
      'psql',
      ['-q', '-v', 'ON_ERROR_STOP=1', '-h', effHost, '-p', String(effPort), '-U', effAdminUser, '-d', tempDb, '-f', tmpDump],
      { env: pgEnv, stdio: 'pipe', timeout: 120000 },
    );

    if (effAppUser && effAppUser !== effAdminUser) {
      execFileSync(
        'psql',
        [
          '-q',
          '-v',
          'ON_ERROR_STOP=1',
          '-h',
          effHost,
          '-p',
          String(effPort),
          '-U',
          effAdminUser,
          '-d',
          tempDb,
          '-c',
          `GRANT USAGE, CREATE ON SCHEMA public TO "${effAppUser}"; GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO "${effAppUser}"; GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO "${effAppUser}";`,
        ],
        { env: pgEnv, stdio: 'pipe' },
      );
    }
  } finally {
    if (fs.existsSync(tmpDump)) {
      try { fs.unlinkSync(tmpDump); } catch { /* ignore */ }
    }
  }
  return tempDb;
}

export function dropTempDatabase({ tempDb, host, port, user, password, adminDb }) {
  if (!tempDb) return;
  assertSafeTempDbName(tempDb);
  const cfg = resolveDbConnection();
  const pgEnv = { ...process.env, PGPASSWORD: password ?? cfg.password };
  try {
    execFileSync(
      'psql',
      ['-q', '-v', 'ON_ERROR_STOP=1', '-h', host || cfg.host, '-p', String(port || cfg.port), '-U', user || cfg.user, '-d', adminDb || cfg.adminDb || 'postgres', '-c', `DROP DATABASE IF EXISTS "${tempDb}" WITH (FORCE);`],
      { env: pgEnv, stdio: 'pipe' },
    );
  } catch {
    // best-effort cleanup
  }
}

export async function setupTempRabbitVhost(baseAmqpUrl, vhostName) {
  try {
    const parsed = new URL(baseAmqpUrl);
    const user = decodeURIComponent(parsed.username || 'guest');
    const pass = decodeURIComponent(parsed.password || 'guest');
    const host = parsed.hostname || '127.0.0.1';
    const auth = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
    const mgmtBase = `http://${host}:15672/api`;

    await fetch(`${mgmtBase}/vhosts/${encodeURIComponent(vhostName)}`, {
      method: 'PUT',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(3000),
    });
    await fetch(`${mgmtBase}/permissions/${encodeURIComponent(vhostName)}/${encodeURIComponent(user)}`, {
      method: 'PUT',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ configure: '.*', write: '.*', read: '.*' }),
      signal: AbortSignal.timeout(3000),
    });
    const out = new URL(baseAmqpUrl);
    out.pathname = `/${vhostName}`;
    return out.toString();
  } catch {
    return baseAmqpUrl;
  }
}

export async function cleanupTempRabbitVhost(baseAmqpUrl, vhostName) {
  if (!vhostName) return;
  try {
    const parsed = new URL(baseAmqpUrl);
    const user = decodeURIComponent(parsed.username || 'guest');
    const pass = decodeURIComponent(parsed.password || 'guest');
    const host = parsed.hostname || '127.0.0.1';
    const auth = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
    await fetch(`http://${host}:15672/api/vhosts/${encodeURIComponent(vhostName)}`, {
      method: 'DELETE',
      headers: { Authorization: auth },
      signal: AbortSignal.timeout(3000),
    }).catch(() => {});
  } catch {
    // ignore
  }
}

export function skipIfCiOnly(t, reason, err = null, env = process.env) {
  const details = err?.message || (typeof err === 'string' ? err : '');
  const label = `(CI-only skip: ${reason}${details ? ` — ${details}` : ''})`;
  if (String(env?.CI || '').toLowerCase() === 'true') {
    t.skip(label);
    return true;
  }
  const error = err instanceof Error ? err : new Error(label);
  error.message = `Local run must not skip DB-clone/parity tests (${reason}): ${error.message}`;
  throw error;
}
