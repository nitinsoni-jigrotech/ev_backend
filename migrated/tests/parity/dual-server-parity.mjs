#!/usr/bin/env node
/**
 * Phase 4 Dual-Server Parity Harness
 *
 * Clones the source PostgreSQL database (read-only pg_dump) into two isolated
 * parity databases (jakhar_parity_old, jakhar_parity_new), boots the old Fastify
 * server (apps/Server) and new Express server (migrated) on separate ports, sends
 * identical HTTP + WebSocket requests sourced from swagger_output.json,
 * postman_collection.json, EV_Auth_v1.postman_collection.json, and Vitest specs,
 * and diffs status, headers, JSON bodies, and WebSocket frames.
 *
 * Usage:
 *   node migrated/tests/parity/dual-server-parity.mjs
 */

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');
const migratedRoot = path.resolve(__dirname, '../..');

const require = createRequire(import.meta.url);
const pg = require(path.join(migratedRoot, 'node_modules/pg/lib/index.js'));
const jwt = require(path.join(migratedRoot, 'node_modules/jsonwebtoken/index.js'));
const { WebSocket } = require(path.join(migratedRoot, 'node_modules/ws/index.js'));

const OLD_HTTP = 18080;
const OLD_WS0 = 18081;
const OLD_WS1 = 18082;
const NEW_HTTP = 28080;
const NEW_WS0 = 28081;
const NEW_WS1 = 28082;

const OLD_DB = 'jakhar_parity_old';
const NEW_DB = 'jakhar_parity_new';

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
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

const serverEnv = parseEnvFile(path.join(repoRoot, 'apps/Server/.env'));
const dbHost = serverEnv.DB_HOST || serverEnv.BOOTSTRAP_CITRINEOS_DATABASE_HOST || '127.0.0.1';
const dbPort = Number(serverEnv.DB_PORT || serverEnv.BOOTSTRAP_CITRINEOS_DATABASE_PORT || 5432);
const sourceDb = serverEnv.DB_NAME || serverEnv.BOOTSTRAP_CITRINEOS_DATABASE_NAME || 'citrine';
const dbUser = serverEnv.DB_USER || serverEnv.BOOTSTRAP_CITRINEOS_DATABASE_USERNAME || 'citrine';
const dbPass = serverEnv.DB_PASS || serverEnv.BOOTSTRAP_CITRINEOS_DATABASE_PASSWORD || 'citrine';
const sharedJwtSecret = serverEnv.JWT_SECRET || 'parity-shared-jwt-secret-1234567890';
const sharedOtpPepper = serverEnv.AUTH_V1_OTP_PEPPER || 'parity-shared-otp-pepper';
const amqpUrl =
  serverEnv.AMQP_URL ||
  serverEnv.BOOTSTRAP_CITRINEOS_UTIL_MESSAGEBROKER_AMQP_URL ||
  'amqp://guest:guest@127.0.0.1:5672';

if (OLD_DB === sourceDb || NEW_DB === sourceDb) {
  throw new Error(`Safety abort: parity DBs must never match source DB (${sourceDb})`);
}

const pgEnv = { ...process.env, PGPASSWORD: dbPass };

async function setupParityRabbitVhosts(baseAmqpUrl) {
  const parsed = new URL(baseAmqpUrl);
  const user = decodeURIComponent(parsed.username || 'guest');
  const pass = decodeURIComponent(parsed.password || 'guest');
  const host = parsed.hostname || '127.0.0.1';
  const auth = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
  const mgmtBase = `http://${host}:15672/api`;

  for (const vhost of ['parity_old', 'parity_new']) {
    const vRes = await fetch(`${mgmtBase}/vhosts/${encodeURIComponent(vhost)}`, {
      method: 'PUT',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (!vRes.ok && vRes.status !== 204) {
      throw new Error(`Failed creating RabbitMQ vhost ${vhost}: ${vRes.status}`);
    }
    const pRes = await fetch(`${mgmtBase}/permissions/${encodeURIComponent(vhost)}/${encodeURIComponent(user)}`, {
      method: 'PUT',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ configure: '.*', write: '.*', read: '.*' }),
    });
    if (!pRes.ok && pRes.status !== 204) {
      throw new Error(`Failed setting RabbitMQ permissions on ${vhost}: ${pRes.status}`);
    }
  }
  const makeUrl = (vhost) => {
    const u = new URL(baseAmqpUrl);
    u.pathname = `/${vhost}`;
    return u.toString();
  };
  return { oldAmqpUrl: makeUrl('parity_old'), newAmqpUrl: makeUrl('parity_new') };
}

async function cleanupParityRabbitVhosts(baseAmqpUrl) {
  try {
    const parsed = new URL(baseAmqpUrl);
    const user = decodeURIComponent(parsed.username || 'guest');
    const pass = decodeURIComponent(parsed.password || 'guest');
    const host = parsed.hostname || '127.0.0.1';
    const auth = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
    const mgmtBase = `http://${host}:15672/api`;
    for (const vhost of ['parity_old', 'parity_new']) {
      await fetch(`${mgmtBase}/vhosts/${encodeURIComponent(vhost)}`, {
        method: 'DELETE',
        headers: { Authorization: auth },
      }).catch(() => {});
    }
  } catch {
    // ignore cleanup error
  }
}

function cloneDatabase(dumpFile) {
  const rawDump = dumpFile + '.raw.sql';
  console.log(`[Parity] Dumping source DB "${sourceDb}" (read-only)...`);
  execFileSync(
    'pg_dump',
    ['--format=plain', '--no-owner', '--no-privileges', '-h', dbHost, '-p', String(dbPort), '-U', dbUser, '-f', rawDump, sourceDb],
    { env: pgEnv, stdio: 'pipe' },
  );

  // Strip PG18-only SET transaction_timeout (for PG16 server compatibility) and duplicate Sequelize alter constraints (Offers_code_key1..N)
  const lines = fs.readFileSync(rawDump, 'utf8').split(/\r?\n/);
  const filtered = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^SET transaction_timeout\s*=/.test(line)) continue;
    if (/^CREATE EXTENSION IF NOT EXISTS postgis\b/.test(line)) continue;
    if (
      /^ALTER TABLE ONLY public\."(?:Offers|Users)"$/.test(line) &&
      i + 1 < lines.length &&
      /^\s+ADD CONSTRAINT "(?:Offers_code_key|Users_[^"]+_key)\d+" UNIQUE /.test(lines[i + 1])
    ) {
      i += 1;
      continue;
    }
    filtered.push(line);
  }
  fs.writeFileSync(dumpFile, filtered.join('\n'), 'utf8');
  fs.unlinkSync(rawDump);

  console.log(`[Parity] Provisioning & restoring "${OLD_DB}" from dump...`);
  for (const targetDb of [OLD_DB, NEW_DB]) {
    execFileSync(
      'psql',
      ['-v', 'ON_ERROR_STOP=1', '-h', dbHost, '-p', String(dbPort), '-U', dbUser, '-d', 'postgres', '-c', `DROP DATABASE IF EXISTS "${targetDb}" WITH (FORCE);`],
      { env: pgEnv, stdio: 'pipe' },
    );
  }
  execFileSync(
    'psql',
    ['-v', 'ON_ERROR_STOP=1', '-h', dbHost, '-p', String(dbPort), '-U', dbUser, '-d', 'postgres', '-c', `CREATE DATABASE "${OLD_DB}" OWNER "${dbUser}";`],
    { env: pgEnv, stdio: 'pipe' },
  );
  execFileSync(
    'psql',
    ['-v', 'ON_ERROR_STOP=1', '-h', dbHost, '-p', String(dbPort), '-U', dbUser, '-d', OLD_DB, '-c', 'CREATE EXTENSION IF NOT EXISTS postgis; CREATE EXTENSION IF NOT EXISTS pgcrypto;'],
    { env: pgEnv, stdio: 'pipe' },
  );
  execFileSync(
    'psql',
    ['-v', 'ON_ERROR_STOP=1', '-h', dbHost, '-p', String(dbPort), '-U', dbUser, '-d', OLD_DB, '-f', dumpFile],
    { env: pgEnv, stdio: 'pipe' },
  );

  console.log(`[Parity] Cloning identical "${NEW_DB}" from "${OLD_DB}" template...`);
  execFileSync(
    'psql',
    ['-v', 'ON_ERROR_STOP=1', '-h', dbHost, '-p', String(dbPort), '-U', dbUser, '-d', 'postgres', '-c', `CREATE DATABASE "${NEW_DB}" TEMPLATE "${OLD_DB}" OWNER "${dbUser}";`],
    { env: pgEnv, stdio: 'pipe' },
  );
}

function cleanupDatabases() {
  for (const targetDb of [OLD_DB, NEW_DB]) {
    try {
      execFileSync(
        'psql',
        ['-h', dbHost, '-p', String(dbPort), '-U', dbUser, '-d', 'postgres', '-c', `DROP DATABASE IF EXISTS "${targetDb}" WITH (FORCE);`],
        { env: pgEnv, stdio: 'pipe' },
      );
    } catch {
      // ignore cleanup error
    }
  }
}

function spawnServer(scriptRelPath, readyMarker, extraEnv) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(repoRoot, scriptRelPath)], {
      cwd: repoRoot,
      env: { ...process.env, ...extraEnv },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Timeout waiting for ${scriptRelPath} (${readyMarker}).\nSTDOUT:\n${stdout.slice(-2000)}\nSTDERR:\n${stderr.slice(-2000)}`));
    }, 60000);

    const onData = (chunk) => {
      stdout += chunk.toString();
      if (stdout.includes(readyMarker)) {
        clearTimeout(timer);
        child.stdout.off('data', onData);
        resolve({ child, getLogs: () => ({ stdout, stderr }) });
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`${scriptRelPath} exited early (${code}).\nSTDOUT:\n${stdout.slice(-2000)}\nSTDERR:\n${stderr.slice(-2000)}`));
    });
  });
}

async function stopServer(handle) {
  if (!handle?.child || handle.child.exitCode !== null) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      handle.child.kill('SIGKILL');
      resolve();
    }, 8000);
    handle.child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      handle.child.stdin.write('STOP\n');
    } catch {
      handle.child.kill('SIGTERM');
    }
  });
}

async function inspectSeedIds(dbName) {
  const client = new pg.Client({ host: dbHost, port: dbPort, database: dbName, user: dbUser, password: dbPass });
  await client.connect();
  try {
    const pick = async (sql) => (await client.query(sql).catch(() => ({ rows: [] }))).rows[0] || null;
    const evUser = await pick('SELECT id, role, email, "currentSessionId", "tenantId", "walletBalance" FROM "Users" WHERE role = \'EV_USER\' AND status != \'Deleted\' ORDER BY "createdAt" DESC NULLS LAST LIMIT 1');
    const adminUser = await pick('SELECT id, role, email, "currentSessionId", "tenantId" FROM "Users" WHERE role IN (\'ADMIN\', \'SUPER_ADMIN\') AND status != \'Deleted\' ORDER BY CASE WHEN role=\'SUPER_ADMIN\' THEN 0 ELSE 1 END LIMIT 1');
    const superAdmin = await pick('SELECT id, role, email, "currentSessionId", "tenantId" FROM "Users" WHERE role = \'SUPER_ADMIN\' AND status != \'Deleted\' LIMIT 1');
    const ownerUser = await pick('SELECT id, role, email, "currentSessionId", "tenantId" FROM "Users" WHERE role = \'STATION_OWNER\' AND status != \'Deleted\' LIMIT 1');
    const techUser = await pick('SELECT id, role, email, "currentSessionId", "tenantId" FROM "Users" WHERE role = \'TECHNICIAN\' AND status != \'Deleted\' LIMIT 1');
    const station = await pick('SELECT id, name, "ownerId" FROM "Stations" WHERE COALESCE(status, \'\') != \'Deleted\' LIMIT 1');
    const charger = await pick('SELECT id, "ocppId", "stationId", status FROM "Chargers" WHERE COALESCE(status, \'\') != \'Deleted\' LIMIT 1');
    const booking = await pick('SELECT id, "userId", "stationId", "chargerId", status FROM "Bookings" ORDER BY "createdAt" DESC NULLS LAST LIMIT 1');
    const invoice = await pick('SELECT id, "bookingId", "userId" FROM "Invoices" LIMIT 1');
    const cs = await pick('SELECT id, "ocppConnectionName", "tenantId" FROM "ChargingStations" WHERE "isOnline" = false LIMIT 1')
      || await pick('SELECT id, "ocppConnectionName", "tenantId" FROM "ChargingStations" LIMIT 1');
    const ticket = await pick('SELECT id, "userId" FROM "SupportTickets" LIMIT 1');
    return { evUser, adminUser, superAdmin, ownerUser, techUser, station, charger, booking, invoice, cs, ticket };
  } finally {
    await client.end();
  }
}

function makeToken(userRow, fallbackId, fallbackRole) {
  const id = userRow?.id || fallbackId;
  const role = userRow?.role || fallbackRole;
  const sid = userRow?.currentSessionId || undefined;
  return jwt.sign(
    { id, sub: id, userId: id, role, email: userRow?.email || `${role.toLowerCase()}@parity.local`, ...(sid ? { sessionId: sid } : {}) },
    sharedJwtSecret,
    { expiresIn: '1h' },
  );
}

const VOLATILE_KEYS = new Set([
  'timestamp',
  'createdAt',
  'updatedAt',
  'expiresAt',
  'iat',
  'exp',
  'jti',
  'challengeId',
  'setupToken',
  'accessToken',
  'refreshToken',
  'token',
  'sessionId',
  'currentSessionId',
  'requestId',
  'uptime',
  'currentTime',
  'lastLogin',
]);

function normalizeStringNoise(str, key = '', normalizeEnvNoise = false) {
  let s = str.replace(/https?:\/\/127\.0\.0\.1:(18080|28080)/g, (m) => m.replace(/:(18080|28080)/, ':PORT'));
  if (!normalizeEnvNoise) return s;
  if (key === 'database' && /^jakhar_parity_(old|new)$/.test(s)) return '<PARITY_DB>';
  if (key === 'exchange' && /^parity_(old|new)$/.test(s)) return '<PARITY_EXCHANGE>';
  if (key === 'url' && /^amqp:\/\/.*127\.0\.0\.1:5672/.test(s)) return 'amqp://127.0.0.1:5672/<PARITY_VHOST>';
  if (key === 'defaultFilePath' && /jakhar-parity-|(old|new)-cfg/.test(s)) return '<PARITY_TMP_CFG>';
  if (key === 'logoPath') return s.replace(/^.*?(assets[\\/]+logo\.png)$/, '<ASSETS>/logo.png');
  if (key === 'accountKeyFilePath') return s.replace(/^.*?(assets[\\/]+certificates[\\/]+acme_account_key\.pem)$/, '<ASSETS>/certificates/acme_account_key.pem');
  return s;
}

function normalizeValue(val, key = '', volatileIdKeys = false, normalizeEnvNoise = false) {
  if (val === null || val === undefined) return val;
  if (Array.isArray(val)) return val.map((item) => normalizeValue(item, key, volatileIdKeys, normalizeEnvNoise));
  if (typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val).sort()) {
      out[k] = normalizeValue(val[k], k, volatileIdKeys, normalizeEnvNoise);
    }
    return out;
  }
  if (VOLATILE_KEYS.has(key)) return `<VOLATILE:${typeof val}>`;
  if (volatileIdKeys && (key === 'id' || key === 'bookingId' || key === 'invoiceId')) {
    return `<VOLATILE_ID:${typeof val}>`;
  }
  if (normalizeEnvNoise && key === 'port' && typeof val === 'number') {
    if (val === 18080 || val === 28080) return '<PORT_HTTP>';
    if (val === 18081 || val === 28081) return '<PORT_WS0>';
    if (val === 18082 || val === 28082) return '<PORT_WS1>';
  }
  if (typeof val === 'string') {
    return normalizeStringNoise(val, key, normalizeEnvNoise);
  }
  return val;
}

function diffValues(a, b, pathStr = '$', out = []) {
  if (out.length >= 25) return out;
  if (a === b) return out;
  if (typeof a !== typeof b || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) {
    out.push({ path: pathStr, oldVal: a, newVal: b });
    return out;
  }
  if (Array.isArray(a)) {
    if (a.length !== b.length) {
      out.push({ path: `${pathStr}.length`, oldVal: a.length, newVal: b.length });
    }
    const len = Math.min(a.length, b.length, 10);
    for (let i = 0; i < len; i++) {
      diffValues(a[i], b[i], `${pathStr}[${i}]`, out);
    }
    return out;
  }
  if (typeof a === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of Array.from(keys).sort()) {
      if (!(k in a)) out.push({ path: `${pathStr}.${k}`, oldVal: '<MISSING>', newVal: b[k] });
      else if (!(k in b)) out.push({ path: `${pathStr}.${k}`, oldVal: a[k], newVal: '<MISSING>' });
      else diffValues(a[k], b[k], `${pathStr}.${k}`, out);
    }
    return out;
  }
  out.push({ path: pathStr, oldVal: a, newVal: b });
  return out;
}

async function sendHttp(baseUrl, { method, reqPath, headers = {}, body }) {
  const reqHeaders = { ...headers };
  let rawBody;
  if (body !== undefined) {
    rawBody = typeof body === 'string' ? body : JSON.stringify(body);
    if (!reqHeaders['content-type'] && !reqHeaders['Content-Type']) {
      reqHeaders['content-type'] = 'application/json';
    }
  }
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method,
    headers: reqHeaders,
    body: rawBody,
    redirect: 'manual',
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-json
  }
  return {
    status: res.status,
    headers: {
      'content-type': (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase(),
      'cache-control': res.headers.get('cache-control') || '',
      location: (res.headers.get('location') || '').replace(/127\.0\.0\.1:(18080|28080)/g, '127.0.0.1:PORT'),
    },
    text,
    json,
  };
}

function compareResponses(tc, oldRes, newRes) {
  const diffs = [];
  if (oldRes.status !== newRes.status) {
    diffs.push({ path: '$status', oldVal: oldRes.status, newVal: newRes.status });
  }
  for (const h of ['content-type', 'cache-control', 'location']) {
    if ((oldRes.headers[h] || '') !== (newRes.headers[h] || '')) {
      diffs.push({ path: `$headers.${h}`, oldVal: oldRes.headers[h], newVal: newRes.headers[h] });
    }
  }
  if (!tc.ignoreBodyDiff) {
    if (oldRes.json !== null && newRes.json !== null) {
      const normOld = normalizeValue(oldRes.json, '', Boolean(tc.volatileIds), Boolean(tc.normalizeEnvNoise));
      const normNew = normalizeValue(newRes.json, '', Boolean(tc.volatileIds), Boolean(tc.normalizeEnvNoise));
      diffValues(normOld, normNew, '$body', diffs);
    } else if (oldRes.text !== newRes.text) {
      // Compare prefix for HTML / plain text
      const oSnippet = oldRes.text.slice(0, 300);
      const nSnippet = newRes.text.slice(0, 300);
      if (oSnippet !== nSnippet) {
        diffs.push({ path: '$text', oldVal: oSnippet, newVal: nSnippet });
      }
    }
  }
  return diffs;
}

async function testOcppWs(wsUrl, chargerId) {
  return new Promise((resolve) => {
    const frames = [];
    const ws = new WebSocket(`${wsUrl}/${chargerId}`, ['ocpp2.0.1']);
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      resolve({ error: 'OCPP WS timeout', frames });
    }, 6000);
    let step = 0;
    ws.on('open', () => {
      ws.send(JSON.stringify([2, 'boot-parity-1', 'BootNotification', {
        reason: 'PowerUp',
        chargingStation: { model: 'ParityModel', vendorName: 'ParityVendor' },
      }]));
    });
    ws.on('message', (data) => {
      const parsed = JSON.parse(data.toString());
      frames.push(parsed);
      if (step === 0) {
        step = 1;
        ws.send(JSON.stringify([2, 'hb-parity-1', 'Heartbeat', {}]));
      } else {
        clearTimeout(timer);
        ws.close();
        resolve({ frames });
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      resolve({ error: err.message, frames });
    });
  });
}

async function testSocketIoStationScreen(httpPort) {
  return new Promise((resolve) => {
    const frames = [];
    const ws = new WebSocket(`ws://127.0.0.1:${httpPort}/socket.io/?EIO=4&transport=websocket`, { perMessageDeflate: false });
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      resolve({ error: 'Socket.IO timeout', frames });
    }, 6000);
    ws.on('message', (data) => {
      const msg = data.toString();
      frames.push(msg);
      if (msg.startsWith('0')) {
        // Engine.IO open -> connect /station-screen namespace
        ws.send('40/station-screen,');
      } else if (msg.startsWith('42/station-screen,')) {
        clearTimeout(timer);
        ws.close();
        resolve({ frames });
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      resolve({ error: err.message, frames });
    });
  });
}

async function testEvLiveWs(httpPort, bookingId, token) {
  return new Promise((resolve) => {
    const frames = [];
    const ws = new WebSocket(`ws://127.0.0.1:${httpPort}/data/ev/charging/${bookingId}/socket?token=${encodeURIComponent(token)}`);
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      resolve({ error: 'EV Live WS timeout', frames });
    }, 6000);
    ws.on('message', (data) => {
      clearTimeout(timer);
      try {
        frames.push(JSON.parse(data.toString()));
      } catch {
        frames.push(data.toString());
      }
      ws.close();
      resolve({ frames });
    });
    ws.on('close', (code, reason) => {
      if (frames.length === 0) {
        clearTimeout(timer);
        resolve({ closed: { code, reason: reason.toString() }, frames });
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      resolve({ error: err.message, frames });
    });
  });
}

function normalizeSwaggerKey(method, rawPath) {
  const clean = rawPath.split('?')[0].replace(/\{([^}]+)\}/g, ':$1');
  return `${method.toUpperCase()} ${clean}`;
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jakhar-parity-'));
  const dumpFile = path.join(tmpDir, 'citrine.dump');
  let oldHandle = null;
  let newHandle = null;

  try {
    cloneDatabase(dumpFile);
    const seed = await inspectSeedIds(OLD_DB);
    console.log('[Parity] Seeded entities discovered:', JSON.stringify({
      evUser: seed.evUser?.id,
      adminUser: seed.adminUser?.id,
      superAdmin: seed.superAdmin?.id,
      ownerUser: seed.ownerUser?.id,
      techUser: seed.techUser?.id,
      station: seed.station?.id,
      charger: seed.charger?.id,
      booking: seed.booking?.id,
      invoice: seed.invoice?.id,
    }));

    const commonChildEnv = {
      DB_HOST: dbHost,
      DB_PORT: String(dbPort),
      DB_USER: dbUser,
      DB_PASS: dbPass,
      JWT_SECRET: sharedJwtSecret,
      AUTH_V1_OTP_PEPPER: sharedOtpPepper,
      AUTH_V1_ENABLED: 'true',
      AUTH_V1_TEST_NUMBERS: '9999999999:123456',
      ENABLE_TEST_OTP_BYPASS: 'true',
      AMQP_URL: amqpUrl,
    };

    const { oldAmqpUrl, newAmqpUrl } = await setupParityRabbitVhosts(amqpUrl);
    console.log('[Parity] Starting Old Server (Fastify) on 18080 and New Server (Express) on 28080...');
    [oldHandle, newHandle] = await Promise.all([
      spawnServer('migrated/tests/parity/_oldServerWorker.mjs', 'PARITY_OLD_READY', {
        ...commonChildEnv,
        AMQP_URL: oldAmqpUrl,
        DB_NAME: OLD_DB,
        PARITY_OLD_HTTP_PORT: String(OLD_HTTP),
        PARITY_OLD_WS_PORT_0: String(OLD_WS0),
        PARITY_OLD_WS_PORT_1: String(OLD_WS1),
        AMQP_EXCHANGE: 'parity_old',
        PARITY_CONFIG_DIR: path.join(tmpDir, 'old-cfg'),
      }),
      spawnServer('migrated/tests/parity/_newServerWorker.mjs', 'PARITY_NEW_READY', {
        ...commonChildEnv,
        AMQP_URL: newAmqpUrl,
        DB_NAME: NEW_DB,
        PARITY_NEW_HTTP_PORT: String(NEW_HTTP),
        PARITY_NEW_WS_PORT_0: String(NEW_WS0),
        PARITY_NEW_WS_PORT_1: String(NEW_WS1),
        AMQP_EXCHANGE: 'parity_new',
        PARITY_CONFIG_DIR: path.join(tmpDir, 'new-cfg'),
      }),
    ]);

    const oldBase = `http://127.0.0.1:${OLD_HTTP}`;
    const newBase = `http://127.0.0.1:${NEW_HTTP}`;

    const evToken = makeToken(seed.evUser, 'EV-PARITY-1', 'EV_USER');
    const adminToken = makeToken(seed.adminUser, 'ADM-PARITY-1', 'ADMIN');
    const superToken = makeToken(seed.superAdmin || seed.adminUser, 'SA-PARITY-1', 'SUPER_ADMIN');
    const ownerToken = makeToken(seed.ownerUser, 'OWN-PARITY-1', 'STATION_OWNER');
    const techToken = makeToken(seed.techUser, 'TEC-PARITY-1', 'TECHNICIAN');

    const stId = seed.station?.id || 'STN-1';
    const chgId = seed.charger?.id || 'CHG-1';
    const bkId = seed.booking?.id || 'BK-1';
    const invId = seed.invoice?.id || 'INV-1';
    const csId = seed.cs?.id || 1;
    const ocppName = seed.cs?.ocppConnectionName || seed.charger?.ocppId || 'CP_PARITY_1';

    const evHeaders = { Authorization: `Bearer ${evToken}` };
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };
    const superHeaders = { Authorization: `Bearer ${superToken}` };
    const ownerHeaders = { Authorization: `Bearer ${ownerToken}` };
    const techHeaders = { Authorization: `Bearer ${techToken}` };

    const results = [];
    const testedSwaggerKeys = new Set();

    const record = (name, source, method, reqPath, swaggerKey, diffs, oldOut, newOut) => {
      if (swaggerKey) testedSwaggerKeys.add(swaggerKey);
      const passed = diffs.length === 0;
      results.push({
        name,
        source,
        method,
        path: reqPath,
        swaggerKey: swaggerKey || null,
        match: passed,
        oldStatus: oldOut?.status ?? null,
        newStatus: newOut?.status ?? null,
        diffs,
      });
    };

    async function runHttpCase(tc) {
      const [oldRes, newRes] = await Promise.all([
        sendHttp(oldBase, tc),
        sendHttp(newBase, tc),
      ]);
      const diffs = compareResponses(tc, oldRes, newRes);
      record(tc.name, tc.source, tc.method, tc.reqPath, tc.swaggerKey, diffs, oldRes, newRes);
      return { oldRes, newRes };
    }

    const staticCases = [
      // --- Health, Core, Middleware, Bot Shield, 404 ---
      { name: 'GET /health', source: 'Core/Health', method: 'GET', reqPath: '/health' },
      { name: 'GET /health/live', source: 'Core/Health', method: 'GET', reqPath: '/health/live' },
      { name: 'GET /health/ready', source: 'Core/Health', method: 'GET', reqPath: '/health/ready' },
      { name: 'GET /api/Common/CheckAppVersion (missing platform)', source: 'Vitest/AppVersion', method: 'GET', reqPath: '/api/Common/CheckAppVersion' },
      { name: 'GET /api/Common/CheckAppVersion (android)', source: 'Vitest/AppVersion', method: 'GET', reqPath: '/api/Common/CheckAppVersion?platform=android&version=1.0.0' },
      { name: 'GET /data/sampleAis/hello', source: 'Swagger', swaggerKey: 'GET /data/sampleAis/hello', method: 'GET', reqPath: '/data/sampleAis/hello', headers: adminHeaders },
      { name: 'GET /data/configuration/bootNotification', source: 'Core', method: 'GET', reqPath: '/data/configuration/bootNotification', headers: adminHeaders },
      { name: 'GET /data/evdriver/authorize', source: 'Core', method: 'GET', reqPath: '/data/evdriver/authorize', headers: adminHeaders },
      { name: 'GET /data/monitoring/notifyEvent', source: 'Core', method: 'GET', reqPath: '/data/monitoring/notifyEvent', headers: adminHeaders },
      { name: 'GET /data/transactions/transactionEvent', source: 'Core', method: 'GET', reqPath: '/data/transactions/transactionEvent', headers: adminHeaders },
      { name: 'GET /data/certificates/getCertificateStatus', source: 'Core', method: 'GET', reqPath: '/data/certificates/getCertificateStatus', headers: adminHeaders },
      { name: 'GET /data/tenant/systemConfig', source: 'Core', method: 'GET', reqPath: '/data/tenant/systemConfig', headers: adminHeaders, normalizeEnvNoise: true },
      { name: 'Bot shield GET /.env', source: 'Core/Middleware', method: 'GET', reqPath: '/.env' },
      { name: 'Upload fallback 302', source: 'Core/Middleware', method: 'GET', reqPath: '/uploads/stations/nonexistent-parity.png' },
      { name: '404 unknown route', source: 'Core/Middleware', method: 'GET', reqPath: '/nonexistent-parity-route-xyz', headers: evHeaders },
      { name: 'Unauthenticated protected route 401', source: 'Vitest/Auth', method: 'GET', reqPath: '/api/technician/faults' },

      // --- Swagger Core OCPP Data APIs ---
      { name: 'GET /data/ocpprouter/subscription', source: 'Swagger', swaggerKey: 'GET /data/ocpprouter/subscription', method: 'GET', reqPath: `/data/ocpprouter/subscription?ocppConnectionName=${encodeURIComponent(ocppName)}&tenantId=1`, headers: adminHeaders },
      { name: 'GET /data/ocpprouter/websocket', source: 'Swagger', swaggerKey: 'GET /data/ocpprouter/websocket', method: 'GET', reqPath: '/data/ocpprouter/websocket', headers: adminHeaders, normalizeEnvNoise: true },
      { name: 'GET /data/ocpprouter/systemConfig', source: 'Swagger', swaggerKey: 'GET /data/ocpprouter/systemConfig', method: 'GET', reqPath: '/data/ocpprouter/systemConfig', headers: adminHeaders, normalizeEnvNoise: true },
      { name: 'GET /data/certificates/systemConfig', source: 'Swagger', swaggerKey: 'GET /data/certificates/systemConfig', method: 'GET', reqPath: '/data/certificates/systemConfig', headers: adminHeaders, normalizeEnvNoise: true },
      { name: 'GET /data/configuration/boot', source: 'Swagger', swaggerKey: 'GET /data/configuration/boot', method: 'GET', reqPath: `/data/configuration/boot?ocppConnectionName=${encodeURIComponent(ocppName)}&tenantId=1`, headers: adminHeaders },
      { name: 'GET /data/configuration/serverNetworkProfile', source: 'Swagger', swaggerKey: 'GET /data/configuration/serverNetworkProfile', method: 'GET', reqPath: `/data/configuration/serverNetworkProfile?ocppConnectionName=${encodeURIComponent(ocppName)}&tenantId=1`, headers: adminHeaders },
      { name: 'GET /data/configuration/systemConfig', source: 'Swagger', swaggerKey: 'GET /data/configuration/systemConfig', method: 'GET', reqPath: '/data/configuration/systemConfig', headers: adminHeaders, normalizeEnvNoise: true },
      { name: 'GET /data/evdriver/localListVersion', source: 'Swagger', swaggerKey: 'GET /data/evdriver/localListVersion', method: 'GET', reqPath: `/data/evdriver/localListVersion?ocppConnectionName=${encodeURIComponent(ocppName)}&tenantId=1`, headers: adminHeaders },
      { name: 'GET /data/evdriver/systemConfig', source: 'Swagger', swaggerKey: 'GET /data/evdriver/systemConfig', method: 'GET', reqPath: '/data/evdriver/systemConfig', headers: adminHeaders, normalizeEnvNoise: true },
      { name: 'GET /data/monitoring/variableAttribute', source: 'Swagger', swaggerKey: 'GET /data/monitoring/variableAttribute', method: 'GET', reqPath: `/data/monitoring/variableAttribute?ocppConnectionName=${encodeURIComponent(ocppName)}&tenantId=1`, headers: adminHeaders },
      { name: 'GET /data/monitoring/systemConfig', source: 'Swagger', swaggerKey: 'GET /data/monitoring/systemConfig', method: 'GET', reqPath: '/data/monitoring/systemConfig', headers: adminHeaders, normalizeEnvNoise: true },
      { name: 'GET /data/transactions/transaction', source: 'Swagger', swaggerKey: 'GET /data/transactions/transaction', method: 'GET', reqPath: `/data/transactions/transaction?ocppConnectionName=${encodeURIComponent(ocppName)}&transactionId=TX-MISSING&tenantId=1`, headers: adminHeaders },
      { name: 'GET /data/transactions/tariff', source: 'Swagger', swaggerKey: 'GET /data/transactions/tariff', method: 'GET', reqPath: '/data/transactions/tariff?tenantId=1', headers: adminHeaders },
      { name: 'GET /data/transactions/systemConfig', source: 'Swagger', swaggerKey: 'GET /data/transactions/systemConfig', method: 'GET', reqPath: '/data/transactions/systemConfig', headers: adminHeaders, normalizeEnvNoise: true },

      // --- Swagger EV & Public Routes ---
      { name: 'GET /v1/stations', source: 'Vitest', method: 'GET', reqPath: '/v1/stations?page=1&limit=5', headers: evHeaders },
      { name: 'GET /data/ev/stations', source: 'Vitest', method: 'GET', reqPath: '/data/ev/stations', headers: evHeaders },
      { name: 'GET /data/ev/stations/nearby', source: 'Vitest', method: 'GET', reqPath: '/data/ev/stations/nearby?latitude=26.9124&longitude=75.7873&radius=50', headers: evHeaders },
      { name: 'GET /data/ev/stations/search', source: 'Swagger', swaggerKey: 'GET /data/ev/stations/search', method: 'GET', reqPath: '/data/ev/stations/search?q=Jaipur', headers: evHeaders },
      { name: 'GET /data/ev/stations/filter', source: 'Swagger', swaggerKey: 'GET /data/ev/stations/filter', method: 'GET', reqPath: '/data/ev/stations/filter?minPower=10', headers: evHeaders },
      { name: 'GET /data/ev/stations/:id', source: 'Vitest', method: 'GET', reqPath: `/data/ev/stations/${encodeURIComponent(stId)}`, headers: evHeaders },
      { name: 'GET /data/ev/stations/:id/chargers', source: 'Vitest', method: 'GET', reqPath: `/data/ev/stations/${encodeURIComponent(stId)}/chargers`, headers: evHeaders },
      { name: 'GET /data/ev/stations/:id/slots', source: 'Vitest', method: 'GET', reqPath: `/data/ev/stations/${encodeURIComponent(stId)}/slots`, headers: evHeaders },
      { name: 'POST /data/ev/route/plan', source: 'Swagger', swaggerKey: 'POST /data/ev/route/plan', method: 'POST', reqPath: '/data/ev/route/plan', headers: evHeaders, body: { originLat: 26.9124, originLng: 75.7873, destLat: 28.6139, destLng: 77.2090 } },
      { name: 'POST /data/ev/qr/scan (missing qr)', source: 'Swagger', swaggerKey: 'POST /data/ev/qr/scan', method: 'POST', reqPath: '/data/ev/qr/scan', headers: evHeaders, body: { qrCode: chgId } },
      { name: 'GET /data/ev/home', source: 'Vitest', method: 'GET', reqPath: '/data/ev/home', headers: evHeaders },
      { name: 'GET /data/ev/bookings', source: 'Vitest', method: 'GET', reqPath: '/data/ev/bookings', headers: evHeaders },
      { name: 'GET /user/bookings (rewrite)', source: 'Core/Middleware', method: 'GET', reqPath: '/user/bookings', headers: evHeaders },
      { name: 'GET /api/v1/user/bookings (rewrite)', source: 'Core/Middleware', method: 'GET', reqPath: '/api/v1/user/bookings', headers: evHeaders },
      { name: 'GET /v1/user/bookings (rewrite)', source: 'Core/Middleware', method: 'GET', reqPath: '/v1/user/bookings', headers: evHeaders },
      { name: 'GET /data/ev/bookings/upcoming', source: 'Vitest', method: 'GET', reqPath: '/data/ev/bookings/upcoming', headers: evHeaders },
      { name: 'GET /data/ev/bookings/current', source: 'Vitest', method: 'GET', reqPath: '/data/ev/bookings/current', headers: evHeaders },
      { name: 'GET /data/ev/bookings/cancelled', source: 'Vitest', method: 'GET', reqPath: '/data/ev/bookings/cancelled', headers: evHeaders },
      { name: 'GET /data/ev/bookings/history', source: 'Vitest', method: 'GET', reqPath: '/data/ev/bookings/history', headers: evHeaders },
      { name: 'GET /data/ev/bookings/:id', source: 'Vitest', method: 'GET', reqPath: `/data/ev/bookings/${encodeURIComponent(bkId)}`, headers: evHeaders },
      { name: 'GET /data/ev/bookings/:id/detail', source: 'Vitest', method: 'GET', reqPath: `/data/ev/bookings/${encodeURIComponent(bkId)}/detail`, headers: evHeaders },
      { name: 'GET /data/ev/sessions/:id/completed-summary', source: 'Swagger', swaggerKey: 'GET /data/ev/sessions/:id/completed-summary', method: 'GET', reqPath: `/data/ev/sessions/${encodeURIComponent(bkId)}/completed-summary`, headers: evHeaders },
      { name: 'POST /data/ev/bookings/quote', source: 'Vitest', method: 'POST', reqPath: '/data/ev/bookings/quote', headers: evHeaders, body: { stationId: stId, chargerId: chgId, targetAmount: 200 } },
      { name: 'GET /data/ev/wallet', source: 'Vitest', method: 'GET', reqPath: '/data/ev/wallet', headers: evHeaders },
      { name: 'GET /data/ev/wallet/payment-methods', source: 'Vitest', method: 'GET', reqPath: '/data/ev/wallet/payment-methods', headers: evHeaders },
      { name: 'GET /data/ev/invoices', source: 'Vitest', method: 'GET', reqPath: '/data/ev/invoices', headers: evHeaders },
      { name: 'GET /data/ev/invoices/booking/:bookingId', source: 'Vitest', method: 'GET', reqPath: `/data/ev/invoices/booking/${encodeURIComponent(seed.invoice?.bookingId || bkId)}`, headers: evHeaders },
      { name: 'GET /data/ev/vehicles', source: 'Vitest', method: 'GET', reqPath: '/data/ev/vehicles', headers: evHeaders },
      { name: 'GET /data/ev/offers', source: 'Vitest', method: 'GET', reqPath: '/data/ev/offers', headers: evHeaders },
      { name: 'GET /data/ev/support', source: 'Vitest', method: 'GET', reqPath: '/data/ev/support', headers: evHeaders },
      { name: 'GET /data/ev/ratings/station/:id', source: 'Vitest', method: 'GET', reqPath: `/data/ev/ratings/station/${encodeURIComponent(stId)}`, headers: evHeaders },
      { name: 'GET /data/ev/favourites', source: 'Vitest', method: 'GET', reqPath: '/data/ev/favourites', headers: evHeaders },
      { name: 'GET /api/ev/bookmarks', source: 'Vitest', method: 'GET', reqPath: '/api/ev/bookmarks', headers: evHeaders },
      { name: 'GET /data/ev/notifications', source: 'Vitest', method: 'GET', reqPath: '/data/ev/notifications', headers: evHeaders },
      { name: 'GET /data/ev/notifications/unread-count', source: 'Vitest', method: 'GET', reqPath: '/data/ev/notifications/unread-count', headers: evHeaders },
      { name: 'GET /data/ev/reference/states', source: 'Vitest', method: 'GET', reqPath: '/data/ev/reference/states', headers: evHeaders },
      { name: 'GET /data/ev/reference/cities', source: 'Vitest', method: 'GET', reqPath: '/data/ev/reference/cities?state=Rajasthan', headers: evHeaders },
      { name: 'GET /data/ev/reference/vehicle-brands', source: 'Vitest', method: 'GET', reqPath: '/data/ev/reference/vehicle-brands', headers: evHeaders },
      { name: 'GET /data/ev/reference/charging-types', source: 'Vitest', method: 'GET', reqPath: '/data/ev/reference/charging-types', headers: evHeaders },
      { name: 'GET /data/ev/settings', source: 'Vitest', method: 'GET', reqPath: '/data/ev/settings', headers: evHeaders },
      { name: 'GET /data/ev/info/support', source: 'Vitest', method: 'GET', reqPath: '/data/ev/info/support', headers: evHeaders },
      { name: 'GET /data/ev/info/terms', source: 'Vitest', method: 'GET', reqPath: '/data/ev/info/terms', headers: evHeaders },
      { name: 'GET /data/ev/info/privacy', source: 'Vitest', method: 'GET', reqPath: '/data/ev/info/privacy', headers: evHeaders },
      { name: 'GET /data/ev/policy', source: 'Vitest', method: 'GET', reqPath: '/data/ev/policy', headers: evHeaders },
      { name: 'GET /data/ev/payment-gateways', source: 'Vitest', method: 'GET', reqPath: '/data/ev/payment-gateways', headers: evHeaders },
      { name: 'GET /data/public/contact-info', source: 'Swagger', swaggerKey: 'GET /data/public/contact-info', method: 'GET', reqPath: '/data/public/contact-info' },
      { name: 'GET /data/admin/website/queries', source: 'Swagger', swaggerKey: 'GET /data/admin/website/queries', method: 'GET', reqPath: '/data/admin/website/queries', headers: adminHeaders },
      { name: 'POST /data/public/queries', source: 'Swagger', swaggerKey: 'POST /data/public/queries', method: 'POST', reqPath: '/data/public/queries', body: { name: 'Parity Probe', email: 'probe@example.com', phone: '9876543210', subject: 'Parity Query', message: 'Parity query check' }, volatileIds: true },

      // --- Swagger Admin / SuperAdmin / CRM ---
      { name: 'GET /data/admin/chargers/status', source: 'Swagger', swaggerKey: 'GET /data/admin/chargers/status', method: 'GET', reqPath: '/data/admin/chargers/status', headers: adminHeaders },
      { name: 'GET /data/admin/finance/revenue', source: 'Swagger', swaggerKey: 'GET /data/admin/finance/revenue', method: 'GET', reqPath: '/data/admin/finance/revenue', headers: adminHeaders },
      { name: 'GET /data/admin/finance/settlements', source: 'Swagger', swaggerKey: 'GET /data/admin/finance/settlements', method: 'GET', reqPath: '/data/admin/finance/settlements', headers: adminHeaders },
      { name: 'GET /data/admin/finance/wallets', source: 'Swagger', swaggerKey: 'GET /data/admin/finance/wallets', method: 'GET', reqPath: '/data/admin/finance/wallets', headers: adminHeaders },
      { name: 'GET /data/admin/finance/refunds', source: 'Swagger', swaggerKey: 'GET /data/admin/finance/refunds', method: 'GET', reqPath: '/data/admin/finance/refunds', headers: adminHeaders },
      { name: 'GET /data/admin/operations/bookings', source: 'Swagger', swaggerKey: 'GET /data/admin/operations/bookings', method: 'GET', reqPath: '/data/admin/operations/bookings', headers: adminHeaders },
      { name: 'GET /data/admin/operations/live-sessions', source: 'Swagger', swaggerKey: 'GET /data/admin/operations/live-sessions', method: 'GET', reqPath: '/data/admin/operations/live-sessions', headers: adminHeaders },
      { name: 'GET /data/admin/operations/tickets', source: 'Swagger', swaggerKey: 'GET /data/admin/operations/tickets', method: 'GET', reqPath: '/data/admin/operations/tickets', headers: adminHeaders },
      { name: 'GET /data/admin/marketing/offers', source: 'Swagger', swaggerKey: 'GET /data/admin/marketing/offers', method: 'GET', reqPath: '/data/admin/marketing/offers', headers: adminHeaders },
      { name: 'GET /data/admin/marketing/offers/analytics', source: 'Swagger', swaggerKey: 'GET /data/admin/marketing/offers/analytics', method: 'GET', reqPath: '/data/admin/marketing/offers/analytics', headers: adminHeaders },
      { name: 'GET /data/admin/marketing/notifications', source: 'Swagger', swaggerKey: 'GET /data/admin/marketing/notifications', method: 'GET', reqPath: '/data/admin/marketing/notifications', headers: adminHeaders },
      { name: 'GET /data/admin/settings/profile', source: 'Swagger', swaggerKey: 'GET /data/admin/settings/profile', method: 'GET', reqPath: '/data/admin/settings/profile', headers: adminHeaders },
      { name: 'GET /data/admin/requests', source: 'Swagger', swaggerKey: 'GET /data/admin/requests', method: 'GET', reqPath: '/data/admin/requests', headers: adminHeaders },
      { name: 'GET /data/admin/stations/:id/qr', source: 'Swagger', swaggerKey: 'GET /data/admin/stations/:id/qr', method: 'GET', reqPath: `/data/admin/stations/${encodeURIComponent(stId)}/qr`, headers: adminHeaders },
      { name: 'GET /data/admin/app-version', source: 'Vitest/Admin', method: 'GET', reqPath: '/data/admin/app-version', headers: adminHeaders },
      { name: 'GET /data/superadmin/masters/locations', source: 'Swagger', swaggerKey: 'GET /data/superadmin/masters/locations', method: 'GET', reqPath: '/data/superadmin/masters/locations', headers: superHeaders },
      { name: 'GET /data/superadmin/analytics/cities', source: 'Swagger', swaggerKey: 'GET /data/superadmin/analytics/cities', method: 'GET', reqPath: '/data/superadmin/analytics/cities', headers: superHeaders },
      { name: 'GET /data/superadmin/finance/settlements', source: 'Swagger', swaggerKey: 'GET /data/superadmin/finance/settlements', method: 'GET', reqPath: '/data/superadmin/finance/settlements', headers: superHeaders },
      { name: 'GET /data/superadmin/finance/wallets', source: 'Swagger', swaggerKey: 'GET /data/superadmin/finance/wallets', method: 'GET', reqPath: '/data/superadmin/finance/wallets', headers: superHeaders },
      { name: 'GET /data/superadmin/finance/refunds', source: 'Swagger', swaggerKey: 'GET /data/superadmin/finance/refunds', method: 'GET', reqPath: '/data/superadmin/finance/refunds', headers: superHeaders },
      { name: 'GET /data/crm/requests', source: 'Core/CRM', method: 'GET', reqPath: '/data/crm/requests' },

      // --- Station Owner, Technician & Station Screen ---
      { name: 'GET /api/station-owner/profile', source: 'Portal/Owner', method: 'GET', reqPath: '/api/station-owner/profile', headers: ownerHeaders },
      { name: 'GET /api/station-owner/dashboard/stats', source: 'Portal/Owner', method: 'GET', reqPath: '/api/station-owner/dashboard/stats', headers: ownerHeaders },
      { name: 'GET /api/station-owner/stations', source: 'Portal/Owner', method: 'GET', reqPath: '/api/station-owner/stations', headers: ownerHeaders },
      { name: 'GET /api/station-owner/stations/requests (source bug parity)', source: 'SourceBug/Owner', method: 'GET', reqPath: '/api/station-owner/stations/requests', headers: ownerHeaders },
      { name: 'GET /api/station-owner/chargers', source: 'Portal/Owner', method: 'GET', reqPath: '/api/station-owner/chargers', headers: ownerHeaders },
      { name: 'GET /api/station-owner/bookings', source: 'Portal/Owner', method: 'GET', reqPath: '/api/station-owner/bookings', headers: ownerHeaders },
      { name: 'GET /api/station-owner/settlements', source: 'Portal/Owner', method: 'GET', reqPath: '/api/station-owner/settlements', headers: ownerHeaders },
      { name: 'GET /api/station-owner/notifications', source: 'Portal/Owner', method: 'GET', reqPath: '/api/station-owner/notifications', headers: ownerHeaders },
      { name: 'GET /api/technician/stations', source: 'Portal/Tech', method: 'GET', reqPath: '/api/technician/stations', headers: techHeaders },
      { name: 'GET /api/technician/dashboard-stats', source: 'Portal/Tech', method: 'GET', reqPath: '/api/technician/dashboard-stats', headers: techHeaders },
      { name: 'GET /api/technician/faults', source: 'Portal/Tech', method: 'GET', reqPath: '/api/technician/faults', headers: techHeaders },
      { name: 'GET /api/technician/history', source: 'Portal/Tech', method: 'GET', reqPath: '/api/technician/history', headers: techHeaders },
      { name: 'GET /api/technician/checklist', source: 'Portal/Tech', method: 'GET', reqPath: '/api/technician/checklist', headers: techHeaders },
      { name: 'GET /api/technician/inventory', source: 'Portal/Tech', method: 'GET', reqPath: '/api/technician/inventory', headers: techHeaders },
      { name: 'GET /api/technician/notifications', source: 'Portal/Tech', method: 'GET', reqPath: '/api/technician/notifications', headers: techHeaders },
      { name: 'GET /api/station-screen/:station_id/status', source: 'Portal/Screen', method: 'GET', reqPath: `/api/station-screen/${encodeURIComponent(stId)}/status` },
      { name: 'GET /api/station-screen/:station_id/full-details', source: 'Portal/Screen', method: 'GET', reqPath: `/api/station-screen/${encodeURIComponent(stId)}/full-details` },

      // --- OCPP Message APIs (non-connected station behavior parity) ---
      { name: 'POST /ocpp/2.0.1/configuration/triggerMessage', source: 'Swagger', swaggerKey: 'POST /ocpp/2.0.1/configuration/triggerMessage', method: 'POST', reqPath: '/ocpp/2.0.1/configuration/triggerMessage?identifier=CP_PARITY_MISSING&tenantId=1', headers: adminHeaders, body: { requestedMessage: 'Heartbeat' } },
      { name: 'POST /ocpp/1.6/configuration/triggerMessage', source: 'Swagger', swaggerKey: 'POST /ocpp/1.6/configuration/triggerMessage', method: 'POST', reqPath: '/ocpp/1.6/configuration/triggerMessage?identifier=CP_PARITY_MISSING&tenantId=1', headers: adminHeaders, body: { requestedMessage: 'Heartbeat' } },
      { name: 'POST /ocpp/2.1/configuration/triggerMessage', source: 'Swagger', swaggerKey: 'POST /ocpp/2.1/configuration/triggerMessage', method: 'POST', reqPath: '/ocpp/2.1/configuration/triggerMessage?identifier=CP_PARITY_MISSING&tenantId=1', headers: adminHeaders, body: { requestedMessage: 'Heartbeat' } },
      { name: 'POST /ocpp/2.0.1/reporting/getBaseReport', source: 'Swagger', swaggerKey: 'POST /ocpp/2.0.1/reporting/getBaseReport', method: 'POST', reqPath: '/ocpp/2.0.1/reporting/getBaseReport?identifier=CP_PARITY_MISSING&tenantId=1', headers: adminHeaders, body: { requestId: 1, reportBase: 'FullInventory' } },
      { name: 'POST /ocpp/2.0.1/evdriver/getLocalListVersion', source: 'Swagger', swaggerKey: 'POST /ocpp/2.0.1/evdriver/getLocalListVersion', method: 'POST', reqPath: '/ocpp/2.0.1/evdriver/getLocalListVersion?identifier=CP_PARITY_MISSING&tenantId=1', headers: adminHeaders, body: {} },
    ];

    for (const tc of staticCases) {
      await runHttpCase(tc);
    }

    // --- Postman EV_Auth_v1 Sequence (/v1/auth) ---
    const { oldRes: otpReqOld, newRes: otpReqNew } = await runHttpCase({
      name: 'Postman AuthV1 1.1 POST /v1/auth/otp/request',
      source: 'Postman/AuthV1',
      method: 'POST',
      reqPath: '/v1/auth/otp/request',
      body: { mobile: '9999999999' },
    });
    const oldChallenge = otpReqOld.json?.data?.challengeId;
    const newChallenge = otpReqNew.json?.data?.challengeId;
    if (oldChallenge && newChallenge) {
      const wrongKey = `idem-wrong-${Date.now()}`;
      const [wOld, wNew] = await Promise.all([
        sendHttp(oldBase, { method: 'POST', reqPath: '/v1/auth/otp/verify', headers: { 'Idempotency-Key': wrongKey }, body: { challengeId: oldChallenge, otp: '000000' } }),
        sendHttp(newBase, { method: 'POST', reqPath: '/v1/auth/otp/verify', headers: { 'Idempotency-Key': wrongKey }, body: { challengeId: newChallenge, otp: '000000' } }),
      ]);
      record('Postman AuthV1 1.2 POST /v1/auth/otp/verify (wrong OTP)', 'Postman/AuthV1', 'POST', '/v1/auth/otp/verify', null, compareResponses({}, wOld, wNew), wOld, wNew);

      const okKey = `idem-ok-${Date.now()}`;
      const [vOld, vNew] = await Promise.all([
        sendHttp(oldBase, { method: 'POST', reqPath: '/v1/auth/otp/verify', headers: { 'Idempotency-Key': okKey }, body: { challengeId: oldChallenge, otp: '123456' } }),
        sendHttp(newBase, { method: 'POST', reqPath: '/v1/auth/otp/verify', headers: { 'Idempotency-Key': okKey }, body: { challengeId: newChallenge, otp: '123456' } }),
      ]);
      record('Postman AuthV1 1.3 POST /v1/auth/otp/verify (valid OTP)', 'Postman/AuthV1', 'POST', '/v1/auth/otp/verify', null, compareResponses({}, vOld, vNew), vOld, vNew);

      // Idempotency mismatch (Vitest authV1.integration.test.ts)
      const [mOld, mNew] = await Promise.all([
        sendHttp(oldBase, { method: 'POST', reqPath: '/v1/auth/otp/verify', headers: { 'Idempotency-Key': okKey }, body: { challengeId: oldChallenge, otp: '654321' } }),
        sendHttp(newBase, { method: 'POST', reqPath: '/v1/auth/otp/verify', headers: { 'Idempotency-Key': okKey }, body: { challengeId: newChallenge, otp: '654321' } }),
      ]);
      record('Vitest AuthV1 POST /v1/auth/otp/verify (idempotency mismatch 409)', 'Vitest/AuthV1', 'POST', '/v1/auth/otp/verify', null, compareResponses({}, mOld, mNew), mOld, mNew);

      let oldAccess = vOld.json?.data?.accessToken;
      let newAccess = vNew.json?.data?.accessToken;
      let oldRefresh = vOld.json?.data?.refreshToken;
      let newRefresh = vNew.json?.data?.refreshToken;

      if (vOld.json?.data?.nextStep === 'SETUP' && vNew.json?.data?.nextStep === 'SETUP') {
        const setupKey = `idem-setup-${Date.now()}`;
        const [sOld, sNew] = await Promise.all([
          sendHttp(oldBase, { method: 'POST', reqPath: '/v1/auth/mpin/setup', headers: { Authorization: `Bearer ${vOld.json.data.setupToken}`, 'Idempotency-Key': setupKey }, body: { name: 'Parity Driver', email: 'parity.driver@example.com', mpin: '482913' } }),
          sendHttp(newBase, { method: 'POST', reqPath: '/v1/auth/mpin/setup', headers: { Authorization: `Bearer ${vNew.json.data.setupToken}`, 'Idempotency-Key': setupKey }, body: { name: 'Parity Driver', email: 'parity.driver@example.com', mpin: '482913' } }),
        ]);
        record('Postman AuthV1 2.1 POST /v1/auth/mpin/setup', 'Postman/AuthV1', 'POST', '/v1/auth/mpin/setup', null, compareResponses({}, sOld, sNew), sOld, sNew);
        oldAccess = sOld.json?.data?.accessToken;
        newAccess = sNew.json?.data?.accessToken;
        oldRefresh = sOld.json?.data?.refreshToken;
        newRefresh = sNew.json?.data?.refreshToken;
      }

      if (oldAccess && newAccess) {
        const [meOld, meNew] = await Promise.all([
          sendHttp(oldBase, { method: 'GET', reqPath: '/v1/users/me', headers: { Authorization: `Bearer ${oldAccess}` } }),
          sendHttp(newBase, { method: 'GET', reqPath: '/v1/users/me', headers: { Authorization: `Bearer ${newAccess}` } }),
        ]);
        record('Postman AuthV1 3.1 GET /v1/users/me', 'Postman/AuthV1', 'GET', '/v1/users/me', null, compareResponses({ volatileIds: true }, meOld, meNew), meOld, meNew);

        const [sesOld, sesNew] = await Promise.all([
          sendHttp(oldBase, { method: 'GET', reqPath: '/v1/auth/session', headers: { Authorization: `Bearer ${oldAccess}` } }),
          sendHttp(newBase, { method: 'GET', reqPath: '/v1/auth/session', headers: { Authorization: `Bearer ${newAccess}` } }),
        ]);
        record('Postman AuthV1 GET /v1/auth/session', 'Postman/AuthV1', 'GET', '/v1/auth/session', null, compareResponses({ volatileIds: true }, sesOld, sesNew), sesOld, sesNew);

        if (oldRefresh && newRefresh) {
          const [refOld, refNew] = await Promise.all([
            sendHttp(oldBase, { method: 'POST', reqPath: '/v1/auth/token/refresh', body: { refreshToken: oldRefresh } }),
            sendHttp(newBase, { method: 'POST', reqPath: '/v1/auth/token/refresh', body: { refreshToken: newRefresh } }),
          ]);
          record('Postman AuthV1 4.1 POST /v1/auth/token/refresh', 'Postman/AuthV1', 'POST', '/v1/auth/token/refresh', null, compareResponses({ volatileIds: true }, refOld, refNew), refOld, refNew);
          oldAccess = refOld.json?.data?.accessToken || oldAccess;
          newAccess = refNew.json?.data?.accessToken || newAccess;
        }

        const [loOld, loNew] = await Promise.all([
          sendHttp(oldBase, { method: 'POST', reqPath: '/v1/auth/logout', headers: { Authorization: `Bearer ${oldAccess}` }, body: {} }),
          sendHttp(newBase, { method: 'POST', reqPath: '/v1/auth/logout', headers: { Authorization: `Bearer ${newAccess}` }, body: {} }),
        ]);
        record('Postman AuthV1 POST /v1/auth/logout', 'Postman/AuthV1', 'POST', '/v1/auth/logout', null, compareResponses({}, loOld, loNew), loOld, loNew);
      }
    }

    // --- Postman EV Charging Collection (postman_collection.json) ---
    await runHttpCase({
      name: 'Postman EV 1. POST /data/ev/bookings (create)',
      source: 'Postman/EV',
      method: 'POST',
      reqPath: '/data/ev/bookings',
      headers: evHeaders,
      body: { stationId: stId, chargerId: chgId, userId: seed.evUser?.id || 'DRV_001', startTime: new Date(Date.now() + 3600_000).toISOString() },
      volatileIds: true,
    });
    await runHttpCase({ name: 'Postman EV 2. POST /data/ev/charging/:bookingId/start', source: 'Postman/EV', method: 'POST', reqPath: `/data/ev/charging/${encodeURIComponent(bkId)}/start`, headers: evHeaders, body: {} });
    await runHttpCase({ name: 'Postman EV 3. POST /data/ev/charging/:bookingId/stop', source: 'Postman/EV', method: 'POST', reqPath: `/data/ev/charging/${encodeURIComponent(bkId)}/stop`, headers: evHeaders, body: {} });
    await runHttpCase({ name: 'Postman EV 4. POST /data/ev/charging/:bookingId/resume', source: 'Postman/EV', method: 'POST', reqPath: `/data/ev/charging/${encodeURIComponent(bkId)}/resume`, headers: evHeaders, body: {} });
    await runHttpCase({ name: 'Postman EV 5. GET /data/ev/charging/:bookingId/live', source: 'Postman/EV', method: 'GET', reqPath: `/data/ev/charging/${encodeURIComponent(bkId)}/live`, headers: evHeaders });
    await runHttpCase({ name: 'Postman EV 6. GET /data/ev/charging/:bookingId/past', source: 'Postman/EV', method: 'GET', reqPath: `/data/ev/charging/${encodeURIComponent(bkId)}/past`, headers: evHeaders });

    // --- WebSocket & Socket.IO Frame Parity ---
    const knownOcppTarget = seed.cs?.ocppConnectionName || 'CP_PARITY_1';
    const [ocppOld, ocppNew] = await Promise.all([
      testOcppWs(`ws://127.0.0.1:${OLD_WS0}`, knownOcppTarget),
      testOcppWs(`ws://127.0.0.1:${NEW_WS0}`, knownOcppTarget),
    ]);
    const ocppDiffs = diffValues(
      normalizeValue(ocppOld, '', true),
      normalizeValue(ocppNew, '', true),
      '$ws_ocpp',
    );
    results.push({
      name: `WS OCPP 2.0.1 BootNotification + Heartbeat (${knownOcppTarget})`,
      source: 'WebSocket/OCPP',
      method: 'WS',
      path: `/${knownOcppTarget} (8081)`,
      swaggerKey: null,
      match: ocppDiffs.length === 0,
      oldStatus: ocppOld.error ? 'ERROR' : 'OK',
      newStatus: ocppNew.error ? 'ERROR' : 'OK',
      diffs: ocppDiffs,
    });

    const [sioOld, sioNew] = await Promise.all([
      testSocketIoStationScreen(OLD_HTTP),
      testSocketIoStationScreen(NEW_HTTP),
    ]);
    const normalizeSio = (res) => ({
      error: res.error || null,
      connectedFrame: (res.frames || []).find((f) => f.startsWith('42/station-screen,')) || null,
    });
    const sioDiffs = diffValues(normalizeSio(sioOld), normalizeSio(sioNew), '$ws_socketio');
    results.push({
      name: 'Socket.IO /station-screen connect frame',
      source: 'WebSocket/Socket.IO',
      method: 'WS',
      path: '/socket.io/?EIO=4&transport=websocket (/station-screen)',
      swaggerKey: null,
      match: sioDiffs.length === 0,
      oldStatus: sioOld.error ? 'ERROR' : 'OK',
      newStatus: sioNew.error ? 'ERROR' : 'OK',
      diffs: sioDiffs,
    });

    const evLiveToken = makeToken({ id: seed.booking?.userId || seed.evUser?.id, role: 'EV_USER' }, 'EV-PARITY-1', 'EV_USER');
    const [liveOld, liveNew] = await Promise.all([
      testEvLiveWs(OLD_HTTP, bkId, evLiveToken),
      testEvLiveWs(NEW_HTTP, bkId, evLiveToken),
    ]);
    const liveDiffs = diffValues(
      normalizeValue(liveOld, '', true),
      normalizeValue(liveNew, '', true),
      '$ws_ev_live',
    );
    results.push({
      name: 'WS EV Live Charging /data/ev/charging/:bookingId/socket',
      source: 'WebSocket/EVLive',
      method: 'WS',
      path: `/data/ev/charging/${bkId}/socket`,
      swaggerKey: null,
      match: liveDiffs.length === 0,
      oldStatus: liveOld.error ? 'ERROR' : 'OK',
      newStatus: liveNew.error ? 'ERROR' : 'OK',
      diffs: liveDiffs,
    });

    // --- Swagger Untested Inventory ---
    const swagger = JSON.parse(fs.readFileSync(path.join(repoRoot, 'swagger_output.json'), 'utf8'));
    const allSwaggerOps = [];
    for (const [p, methods] of Object.entries(swagger.paths || {})) {
      for (const m of Object.keys(methods)) {
        allSwaggerOps.push(normalizeSwaggerKey(m, p));
      }
    }
    const untestedSwagger = allSwaggerOps.filter((k) => !testedSwaggerKeys.has(k));

    const matches = results.filter((r) => r.match);
    const mismatches = results.filter((r) => !r.match);

    const report = {
      generatedAt: new Date().toISOString(),
      summary: {
        totalTested: results.length,
        matches: matches.length,
        mismatches: mismatches.length,
        swaggerTotalOperations: allSwaggerOps.length,
        swaggerTested: allSwaggerOps.length - untestedSwagger.length,
        swaggerUntested: untestedSwagger.length,
      },
      mismatches,
      matches: matches.map((m) => ({ name: m.name, source: m.source, method: m.method, path: m.path, oldStatus: m.oldStatus, newStatus: m.newStatus })),
      untestedSwagger,
    };

    const jsonReportPath = path.join(__dirname, 'PARITY_REPORT.json');
    const mdReportPath = path.join(__dirname, 'PARITY_REPORT.md');
    fs.writeFileSync(jsonReportPath, JSON.stringify(report, null, 2), 'utf8');

    const mdLines = [
      '# Phase 4 Dual-Server Parity Report',
      '',
      `Generated: ${report.generatedAt}`,
      `Old Server: Fastify (\`apps/Server\`, port \`${OLD_HTTP}\`, DB \`${OLD_DB}\`)`,
      `New Server: Express (\`migrated\`, port \`${NEW_HTTP}\`, DB \`${NEW_DB}\`)`,
      '',
      '## Summary',
      `- **Total Endpoints & WS Flows Tested:** ${report.summary.totalTested}`,
      `- **Matches:** ${report.summary.matches}`,
      `- **Mismatches:** ${report.summary.mismatches}`,
      `- **Swagger Untested Operations:** ${report.summary.swaggerUntested} / ${report.summary.swaggerTotalOperations}`,
      '',
      '## Mismatches (Exact Diffs)',
      '',
    ];

    if (mismatches.length === 0) {
      mdLines.push('None.');
    } else {
      for (const m of mismatches) {
        mdLines.push(`### ${m.name} (\`${m.method} ${m.path}\` — ${m.source})`);
        mdLines.push(`- Old status: \`${m.oldStatus}\` | New status: \`${m.newStatus}\``);
        mdLines.push('```json');
        mdLines.push(JSON.stringify(m.diffs, null, 2));
        mdLines.push('```');
        mdLines.push('');
      }
    }

    mdLines.push('## Untested Swagger Operations', '');
    for (const u of untestedSwagger) {
      mdLines.push(`- \`${u}\``);
    }
    fs.writeFileSync(mdReportPath, mdLines.join('\n') + '\n', 'utf8');

    console.log('\n================ PARITY SUMMARY ================');
    console.log(`Total Tested: ${report.summary.totalTested}`);
    console.log(`Matches:      ${report.summary.matches}`);
    console.log(`Mismatches:   ${report.summary.mismatches}`);
    console.log(`Swagger Untested: ${report.summary.swaggerUntested} / ${report.summary.swaggerTotalOperations}`);
    console.log(`Report written to ${mdReportPath}`);
  } finally {
    await Promise.all([stopServer(oldHandle), stopServer(newHandle)]);
    await cleanupParityRabbitVhosts(amqpUrl);
    cleanupDatabases();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[Parity] Fatal error:', err);
  process.exit(1);
});
