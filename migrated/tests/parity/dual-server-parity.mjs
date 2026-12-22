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
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');
const migratedRoot = path.resolve(__dirname, '../..');
const reportDir = process.env.PARITY_REPORT_DIR ? path.resolve(process.env.PARITY_REPORT_DIR) : __dirname;
fs.mkdirSync(reportDir, { recursive: true });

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

const serverEnv = { ...parseEnvFile(path.join(repoRoot, 'apps/Server/.env')), ...process.env };
const dbHost = serverEnv.DB_HOST || serverEnv.BOOTSTRAP_CITRINEOS_DATABASE_HOST || '127.0.0.1';
const dbPort = Number(serverEnv.DB_PORT || serverEnv.BOOTSTRAP_CITRINEOS_DATABASE_PORT || 5432);
const sourceDb = serverEnv.CLONE_SOURCE_DB || serverEnv.DB_NAME || serverEnv.BOOTSTRAP_CITRINEOS_DATABASE_NAME || 'citrine';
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
        signal: AbortSignal.timeout(5000),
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

function spawnServer(scriptRelPath, readyMarker, extraEnv, onSpawn) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(repoRoot, scriptRelPath)], {
      cwd: migratedRoot,
      env: { ...process.env, ...extraEnv },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    const handle = { child, getLogs: () => ({ stdout, stderr }) };
    if (onSpawn) onSpawn(handle);
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch {}
      reject(new Error(`Timeout waiting for ${scriptRelPath} (${readyMarker}).\nSTDOUT:\n${stdout.slice(-2000)}\nSTDERR:\n${stderr.slice(-2000)}`));
    }, 150000);

    const onEarlyExit = (code) => {
      clearTimeout(timer);
      reject(new Error(`${scriptRelPath} exited early (${code}).\nSTDOUT:\n${stdout.slice(-2000)}\nSTDERR:\n${stderr.slice(-2000)}`));
    };
    const onData = (chunk) => {
      stdout += chunk.toString();
      if (stdout.length > 16000) stdout = stdout.slice(-16000);
      if (stdout.includes(readyMarker)) {
        clearTimeout(timer);
        child.off('exit', onEarlyExit);
        resolve(handle);
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', (d) => {
      stderr += d.toString();
      if (stderr.length > 16000) stderr = stderr.slice(-16000);
    });
    child.stdin?.on('error', () => {});
    child.once('exit', onEarlyExit);
  });
}

async function stopServer(handle) {
  if (!handle?.child || handle.child.exitCode !== null || handle.child.killed) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try { handle.child.kill('SIGKILL'); } catch {}
      resolve();
    }, 8000);
    handle.child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      if (handle.child.stdin && handle.child.stdin.writable && !handle.child.stdin.destroyed) {
        handle.child.stdin.write('STOP\n');
      } else {
        handle.child.kill('SIGTERM');
      }
    } catch {
      try { handle.child.kill('SIGTERM'); } catch {}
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
  'periodEnd',
  'cutoffDate',
  'approvedAt',
  'executedAt',
  'generatedAt',
  'sentAt',
  'expenseDate',
]);

const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function normalizeStringNoise(str, key = '', normalizeEnvNoise = false) {
  let s = str.replace(/https?:\/\/127\.0\.0\.1:(18080|28080)/g, (m) => m.replace(/:(18080|28080)/, ':PORT'));
  s = s
    .replace(/\bpo_[a-f0-9]{16,}\b/gi, '<GEN_PO>')
    .replace(/\bwtu[a-f0-9]{16,}\b/gi, '<GEN_WTU>')
    .replace(/\bpay_[a-f0-9]{16,}\b/gi, '<GEN_PAY>')
    .replace(/\bSET-\d{6}-\d{3}\b/g, '<GEN_SET>')
    .replace(/\b(?:SO|SET)-TK-\d{10,}\b/g, '<GEN_TK>')
    .replace(/\bTicket [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, 'Ticket <GEN_UUID>')
    .replace(/#([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi, '#<GEN_UUID>');
  if (!normalizeEnvNoise) return s;
  if (key === 'database' && /^jakhar_parity_(old|new)$/.test(s)) return '<PARITY_DB>';
  if (key === 'exchange' && /^parity_(old|new)$/.test(s)) return '<PARITY_EXCHANGE>';
  if (key === 'url' && /^amqp:\/\/.*127\.0\.0\.1:5672/.test(s)) return 'amqp://127.0.0.1:5672/<PARITY_VHOST>';
  if (key === 'defaultFilePath' && /jakhar-parity-|(old|new)-cfg/.test(s)) return '<PARITY_TMP_CFG>';
  if (key === 'logoPath') return s.replace(/^.*?(assets[\\/]+logo\.png)$/, '<ASSETS>/logo.png');
  if (key === 'accountKeyFilePath') return s.replace(/^.*?(assets[\\/]+certificates[\\/]+acme_account_key\.pem)$/, '<ASSETS>/certificates/acme_account_key.pem');
  return s;
}

function normalizeValue(val, key = '', volatileIdKeys = false, normalizeEnvNoise = false, extraVolatileKeys = null) {
  if (val === null || val === undefined) return val;
  if (Array.isArray(val)) return val.map((item) => normalizeValue(item, key, volatileIdKeys, normalizeEnvNoise, extraVolatileKeys));
  if (typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val).sort()) {
      const normK = /^wtu[a-f0-9]{16,}$/i.test(k) ? '<VOLATILE_WTU_KEY>' : k;
      out[normK] = normalizeValue(val[k], k, volatileIdKeys, normalizeEnvNoise, extraVolatileKeys);
    }
    return out;
  }
  if (VOLATILE_KEYS.has(key) || (extraVolatileKeys && extraVolatileKeys.includes(key))) return `<VOLATILE:${typeof val}>`;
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
  if (typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1e-9) {
    return out;
  }
  if (typeof a === 'string' && typeof b === 'string' && ISO_TS_RE.test(a) && ISO_TS_RE.test(b)) {
    if (Math.abs(Date.parse(a) - Date.parse(b)) <= 30_000) return out;
  }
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
    if (body instanceof FormData) {
      rawBody = body;
    } else {
      rawBody = typeof body === 'string' ? body : JSON.stringify(body);
      if (!reqHeaders['content-type'] && !reqHeaders['Content-Type']) {
        reqHeaders['content-type'] = 'application/json';
      }
    }
  }
  try {
    const res = await fetch(`${baseUrl}${reqPath}`, {
      method,
      headers: reqHeaders,
      body: rawBody,
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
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
  } catch (err) {
    return {
      status: 0,
      headers: { 'content-type': '', 'cache-control': '', location: '' },
      text: `FETCH_ERROR: ${err?.message || err}`,
      json: null,
    };
  }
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
      const normOld = normalizeValue(oldRes.json, '', Boolean(tc.volatileIds), Boolean(tc.normalizeEnvNoise), tc.volatileKeys || null);
      const normNew = normalizeValue(newRes.json, '', Boolean(tc.volatileIds), Boolean(tc.normalizeEnvNoise), tc.volatileKeys || null);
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
      PARITY_STUB_EXTERNALS: '1',
      SAFE_TEST_MODE: 'true',
      SMS_API_KEY: 'parity_sms_key',
      EMAIL_USER: 'parity@example.com',
      EMAIL_PASS: 'paritypass',
      AMQP_URL: amqpUrl,
    };

    const { oldAmqpUrl, newAmqpUrl } = await setupParityRabbitVhosts(amqpUrl);
    console.log('[Parity] Starting Old Server (Fastify) on 18080 and New Server (Express) on 28080...');
    await Promise.all([
      spawnServer('migrated/tests/parity/_oldServerWorker.mjs', 'PARITY_OLD_READY', {
        ...commonChildEnv,
        AMQP_URL: oldAmqpUrl,
        DB_NAME: OLD_DB,
        PARITY_OLD_HTTP_PORT: String(OLD_HTTP),
        PARITY_OLD_WS_PORT_0: String(OLD_WS0),
        PARITY_OLD_WS_PORT_1: String(OLD_WS1),
        AMQP_EXCHANGE: 'parity_old',
        PARITY_CONFIG_DIR: path.join(tmpDir, 'old-cfg'),
      }, (h) => { oldHandle = h; }),
      spawnServer('migrated/tests/parity/_newServerWorker.mjs', 'PARITY_NEW_READY', {
        ...commonChildEnv,
        AMQP_URL: newAmqpUrl,
        DB_NAME: NEW_DB,
        PARITY_NEW_HTTP_PORT: String(NEW_HTTP),
        PARITY_NEW_WS_PORT_0: String(NEW_WS0),
        PARITY_NEW_WS_PORT_1: String(NEW_WS1),
        AMQP_EXCHANGE: 'parity_new',
        PARITY_CONFIG_DIR: path.join(tmpDir, 'new-cfg'),
      }, (h) => { newHandle = h; }),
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
      const mkReq = () => (typeof tc.body === 'function' ? { ...tc, body: tc.body() } : tc);
      const [oldRes, newRes] = await Promise.all([
        sendHttp(oldBase, mkReq()),
        sendHttp(newBase, mkReq()),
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

    // --- Group 6: Mutating Endpoints Parity (Bookings, Wallet, Payments, Settlements, Admin, OCPP CRUD) ---
    const evUserId = seed.evUser?.id || 'DRV_001';
    const runPerServerCase = async (name, source, swaggerKey, method, buildReq, opts = {}) => {
      const oReq = buildReq('old');
      const nReq = buildReq('new');
      const [oldRes, newRes] = await Promise.all([
        sendHttp(oldBase, { method, ...oReq }),
        sendHttp(newBase, { method, ...nReq }),
      ]);
      const tc = { ...opts, volatileIds: opts.volatileIds ?? false };
      const diffs = compareResponses(tc, oldRes, newRes);
      record(name, source, method, nReq.reqPath, swaggerKey, diffs, oldRes, newRes);
      return { oldRes, newRes };
    };

    // 6.1 Bookings Quote, Create, Pay, Cancel, Rebook, Pause, Set-Limit
    await runHttpCase({
      name: 'Mutate EV POST /data/ev/bookings/quote',
      source: 'Group6/Bookings',
      method: 'POST',
      reqPath: '/data/ev/bookings/quote',
      headers: evHeaders,
      body: { stationId: stId, chargerId: chgId, estimatedStayMinutes: 60 },
      volatileKeys: ['reservedUntil'],
    });

    const futureSlot1 = new Date(Date.now() + 3 * 3600_000).toISOString();
    const mutBkRes = await runHttpCase({
      name: 'Mutate EV POST /data/ev/bookings (future slot)',
      source: 'Group6/Bookings',
      method: 'POST',
      reqPath: '/data/ev/bookings',
      headers: evHeaders,
      body: { stationId: stId, chargerId: chgId, userId: evUserId, connectorId: '1', estimatedStayMinutes: 60, startTime: futureSlot1 },
      volatileIds: true,
      volatileKeys: ['bookingCode', 'reservedUntil', 'reference', 'transactionId'],
    });
    const oldCreatedBkId = mutBkRes.oldRes.json?.data?.id || mutBkRes.oldRes.json?.data?.booking?.id;
    const newCreatedBkId = mutBkRes.newRes.json?.data?.id || mutBkRes.newRes.json?.data?.booking?.id;
    if (oldCreatedBkId && newCreatedBkId) {
      await runPerServerCase(
        'Mutate EV POST /data/ev/bookings/:id/pay',
        'Group6/Bookings',
        null,
        'POST',
        (side) => ({
          reqPath: `/data/ev/bookings/${encodeURIComponent(side === 'old' ? oldCreatedBkId : newCreatedBkId)}/pay`,
          headers: evHeaders,
          body: { paymentMethod: 'wallet' },
        }),
        { volatileIds: true, volatileKeys: ['bookingCode', 'transactionId', 'reference'] },
      );
      await runPerServerCase(
        'Mutate EV POST /data/ev/bookings/:id/cancel',
        'Group6/Bookings',
        null,
        'POST',
        (side) => ({
          reqPath: `/data/ev/bookings/${encodeURIComponent(side === 'old' ? oldCreatedBkId : newCreatedBkId)}/cancel`,
          headers: evHeaders,
          body: { reason: 'Parity cancellation test' },
        }),
        { volatileIds: true, volatileKeys: ['bookingCode', 'refundId', 'reference'] },
      );
      const futureSlot2 = new Date(Date.now() + 5 * 3600_000).toISOString();
      await runPerServerCase(
        'Mutate EV POST /data/ev/bookings/:id/rebook',
        'Group6/Bookings',
        null,
        'POST',
        (side) => ({
          reqPath: `/data/ev/bookings/${encodeURIComponent(side === 'old' ? oldCreatedBkId : newCreatedBkId)}/rebook`,
          headers: evHeaders,
          body: { startTime: futureSlot2, estimatedStayMinutes: 60 },
        }),
        { volatileIds: true, volatileKeys: ['bookingCode', 'reservedUntil'] },
      );
    }

    await runHttpCase({
      name: 'Mutate EV POST /data/ev/charging/:bookingId/set-limit',
      source: 'Group6/Charging',
      method: 'POST',
      reqPath: `/data/ev/charging/${encodeURIComponent(bkId)}/set-limit`,
      headers: evHeaders,
      body: { limitAmount: 250 },
    });
    await runHttpCase({
      name: 'Mutate EV POST /data/ev/charging/:bookingId/pause',
      source: 'Group6/Charging',
      method: 'POST',
      reqPath: `/data/ev/charging/${encodeURIComponent(bkId)}/pause`,
      headers: evHeaders,
      body: {},
    });

    // 6.2 Wallet, TopUps, Cards, PayU, Admin Wallet Adjust
    await runHttpCase({
      name: 'Mutate EV POST /data/ev/wallet/add',
      source: 'Group6/Wallet',
      method: 'POST',
      reqPath: '/data/ev/wallet/add',
      headers: evHeaders,
      body: { amount: 50, description: 'Parity direct wallet add' },
      volatileIds: true,
      volatileKeys: ['transactionId', 'reference'],
    });

    const topupInit = await runHttpCase({
      name: 'Mutate EV POST /data/ev/wallet/topup/initiate',
      source: 'Group6/Wallet',
      method: 'POST',
      reqPath: '/data/ev/wallet/topup/initiate',
      headers: evHeaders,
      body: { amount: 100, paymentMethod: 'upi' },
      volatileIds: true,
      volatileKeys: ['topUpId', 'txnid', 'orderId', 'gatewayRef'],
    });
    const oldTopupId = topupInit.oldRes.json?.data?.id || topupInit.oldRes.json?.data?.topUpId || topupInit.oldRes.json?.id;
    const newTopupId = topupInit.newRes.json?.data?.id || topupInit.newRes.json?.data?.topUpId || topupInit.newRes.json?.id;
    if (oldTopupId && newTopupId) {
      await runPerServerCase(
        'Mutate EV GET /data/ev/wallet/topup/:id',
        'Group6/Wallet',
        null,
        'GET',
        (side) => ({
          reqPath: `/data/ev/wallet/topup/${encodeURIComponent(side === 'old' ? oldTopupId : newTopupId)}`,
          headers: evHeaders,
        }),
        { volatileIds: true, volatileKeys: ['topUpId', 'txnid', 'orderId'] },
      );
      await runPerServerCase(
        'Mutate EV POST /data/ev/wallet/topup/:id/confirm',
        'Group6/Wallet',
        null,
        'POST',
        (side) => ({
          reqPath: `/data/ev/wallet/topup/${encodeURIComponent(side === 'old' ? oldTopupId : newTopupId)}/confirm`,
          headers: evHeaders,
          body: { status: 'success', gatewayRef: 'PARITY-GW-REF-1' },
        }),
        { volatileIds: true, volatileKeys: ['topUpId', 'txnid', 'orderId', 'transactionId', 'reference'] },
      );
    }

    const cardSave = await runHttpCase({
      name: 'Mutate EV POST /data/ev/wallet/cards',
      source: 'Group6/Wallet',
      method: 'POST',
      reqPath: '/data/ev/wallet/cards',
      headers: evHeaders,
      body: { type: 'card', last4: '4242', brand: 'VISA', expiryMonth: 12, expiryYear: 2029, holderName: 'Parity Card Holder' },
      volatileIds: true,
    });
    const oldCardId = cardSave.oldRes.json?.data?.card?.id || cardSave.oldRes.json?.data?.id;
    const newCardId = cardSave.newRes.json?.data?.card?.id || cardSave.newRes.json?.data?.id;
    if (oldCardId && newCardId) {
      await runPerServerCase(
        'Mutate EV DELETE /data/ev/wallet/cards/:id',
        'Group6/Wallet',
        null,
        'DELETE',
        (side) => ({
          reqPath: `/data/ev/wallet/cards/${encodeURIComponent(side === 'old' ? oldCardId : newCardId)}`,
          headers: evHeaders,
        }),
        { volatileIds: true, volatileKeys: ['message'] },
      );
    }

    const payuInit = await runHttpCase({
      name: 'Mutate EV POST /data/ev/payu/initiate',
      source: 'Group6/Payments',
      method: 'POST',
      reqPath: '/data/ev/payu/initiate',
      headers: evHeaders,
      body: { amount: 150, productinfo: 'Parity Wallet Topup', firstname: 'Parity', email: 'parity@example.com', phone: '9999999999' },
      volatileIds: true,
      volatileKeys: ['txnid', 'transactionId', 'topUpId', 'paymentHash', 'verifyPaymentHash', 'hash', 'surl', 'furl'],
    });
    const oldPayuTxn = payuInit.oldRes.json?.data?.data?.topUpId || payuInit.oldRes.json?.data?.topUpId || payuInit.oldRes.json?.txnid;
    const newPayuTxn = payuInit.newRes.json?.data?.data?.topUpId || payuInit.newRes.json?.data?.topUpId || payuInit.newRes.json?.txnid;
    if (oldPayuTxn && newPayuTxn) {
      await runPerServerCase(
        'Mutate EV GET /data/ev/payu/verify/:txnid',
        'Group6/Payments',
        null,
        'GET',
        (side) => ({
          reqPath: `/data/ev/payu/verify/${encodeURIComponent(side === 'old' ? oldPayuTxn : newPayuTxn)}`,
          headers: evHeaders,
        }),
        { volatileIds: true, volatileKeys: ['txnid', 'gatewayRef', 'mihpayid'] },
      );
    }
    await runHttpCase({
      name: 'Mutate EV POST /data/ev/payu/sdk/hash',
      source: 'Group6/Payments',
      method: 'POST',
      reqPath: '/data/ev/payu/sdk/hash',
      headers: evHeaders,
      body: { txnid: 'TXN_PARITY_HASH_1', amount: '100.00', productinfo: 'Wallet Topup', firstname: 'Parity', email: 'parity@example.com' },
      volatileKeys: ['hash'],
    });
    await runHttpCase({
      name: 'Mutate EV POST /data/ev/payu/webhook (invalid hash guard)',
      source: 'Group6/Payments',
      method: 'POST',
      reqPath: '/data/ev/payu/webhook',
      body: { txnid: 'TXN_PARITY_MISSING', status: 'failure', amount: '100.00', hash: 'invalid_parity_hash' },
    });
    await runHttpCase({
      name: 'Mutate EV POST /data/ev/payment/initiate',
      source: 'Group6/Payments',
      method: 'POST',
      reqPath: '/data/ev/payment/initiate',
      headers: evHeaders,
      body: { amount: 120, gateway: 'payu' },
      volatileIds: true,
      volatileKeys: ['txnid', 'transactionId', 'topUpId', 'paymentHash', 'verifyPaymentHash', 'hash', 'surl', 'furl', 'orderId'],
    });
    await runHttpCase({
      name: 'Mutate Admin POST /data/admin/wallet/adjust',
      source: 'Group6/Wallet',
      method: 'POST',
      reqPath: '/data/admin/wallet/adjust',
      headers: adminHeaders,
      body: { userId: evUserId, amount: 10, type: 'credit', remarks: 'Parity admin credit' },
      volatileIds: true,
      volatileKeys: ['reference'],
    });

    // 6.3 Consumer EV Mutations (Ratings, Favourites, Offers, Vehicles, Support)
    await runHttpCase({
      name: 'Mutate EV POST /data/ev/ratings',
      source: 'Group6/EV',
      method: 'POST',
      reqPath: '/data/ev/ratings',
      headers: evHeaders,
      body: { stationId: stId, bookingId: bkId, rating: 5, comment: 'Parity rating comment' },
      volatileIds: true,
    });
    const favAdd = await runHttpCase({
      name: 'Mutate EV POST /data/ev/favourites',
      source: 'Group6/EV',
      method: 'POST',
      reqPath: '/data/ev/favourites',
      headers: evHeaders,
      body: { stationId: stId },
      volatileIds: true,
    });
    const oldFavId = favAdd.oldRes.json?.data?.id || favAdd.oldRes.json?.data?.favourite?.id;
    const newFavId = favAdd.newRes.json?.data?.id || favAdd.newRes.json?.data?.favourite?.id;
    if (oldFavId && newFavId) {
      await runPerServerCase(
        'Mutate EV DELETE /data/ev/favourites/:id',
        'Group6/EV',
        null,
        'DELETE',
        (side) => ({ reqPath: `/data/ev/favourites/${encodeURIComponent(side === 'old' ? oldFavId : newFavId)}`, headers: evHeaders }),
        { volatileIds: true, volatileKeys: ['message'] },
      );
    }
    await runHttpCase({
      name: 'Mutate EV POST /data/ev/offers/apply (unknown code)',
      source: 'Group6/EV',
      method: 'POST',
      reqPath: '/data/ev/offers/apply',
      headers: evHeaders,
      body: { code: 'PARITY_UNKNOWN_CODE' },
    });
    const vehSave = await runHttpCase({
      name: 'Mutate EV POST /data/ev/vehicles',
      source: 'Group6/EV',
      method: 'POST',
      reqPath: '/data/ev/vehicles',
      headers: evHeaders,
      body: { vehicleNumber: 'RJ14PARITY99', brand: 'Tata', model: 'Nexon EV', vehicleType: '4 Wheeler' },
      volatileIds: true,
    });
    const oldVehId = vehSave.oldRes.json?.data?.vehicle?.id || vehSave.oldRes.json?.data?.id;
    const newVehId = vehSave.newRes.json?.data?.vehicle?.id || vehSave.newRes.json?.data?.id;
    if (oldVehId && newVehId) {
      await runPerServerCase(
        'Mutate EV PUT /data/ev/vehicles/:id',
        'Group6/EV',
        null,
        'PUT',
        (side) => ({
          reqPath: `/data/ev/vehicles/${encodeURIComponent(side === 'old' ? oldVehId : newVehId)}`,
          headers: evHeaders,
          body: { model: 'Nexon EV Max' },
        }),
        { volatileIds: true, volatileKeys: ['message'] },
      );
      await runPerServerCase(
        'Mutate EV DELETE /data/ev/vehicles/:id',
        'Group6/EV',
        null,
        'DELETE',
        (side) => ({
          reqPath: `/data/ev/vehicles/${encodeURIComponent(side === 'old' ? oldVehId : newVehId)}`,
          headers: evHeaders,
        }),
        { volatileIds: true, volatileKeys: ['message'] },
      );
    }

    const tktCreate = await runHttpCase({
      name: 'Mutate EV POST /data/ev/support',
      source: 'Group6/EV',
      method: 'POST',
      reqPath: '/data/ev/support',
      headers: evHeaders,
      body: { category: 'Charging Issue', subCategory: 'Charger not starting', description: 'Parity support ticket test' },
      volatileIds: true,
      volatileKeys: ['ticketCode'],
    });
    const oldTktId = tktCreate.oldRes.json?.data?.id || tktCreate.oldRes.json?.data?.ticket?.id;
    const newTktId = tktCreate.newRes.json?.data?.id || tktCreate.newRes.json?.data?.ticket?.id;
    if (oldTktId && newTktId) {
      await runPerServerCase(
        'Mutate EV POST /data/ev/support/:id/reply',
        'Group6/EV',
        null,
        'POST',
        (side) => ({
          reqPath: `/data/ev/support/${encodeURIComponent(side === 'old' ? oldTktId : newTktId)}/reply`,
          headers: evHeaders,
          body: { message: 'Parity reply text' },
        }),
        { volatileIds: true, volatileKeys: ['message'] },
      );
    }

    // 6.4 Admin, SuperAdmin & Owner Mutations (Settlements, Locations, Offers, Settings)
    await runHttpCase({
      name: 'Mutate Admin POST /data/admin/marketing/offers',
      source: 'Group6/Admin',
      swaggerKey: 'POST /data/admin/marketing/offers',
      method: 'POST',
      reqPath: '/data/admin/marketing/offers',
      headers: adminHeaders,
      body: { code: 'PARITY50', title: 'Parity 50 Off', discountType: 'flat', value: 50, status: 'active' },
      volatileIds: true,
    });
    await runHttpCase({
      name: 'Mutate Admin PUT /data/admin/settings/profile',
      source: 'Group6/Admin',
      swaggerKey: 'PUT /data/admin/settings/profile',
      method: 'PUT',
      reqPath: '/data/admin/settings/profile',
      headers: adminHeaders,
      body: { name: seed.adminUser?.name || 'Super Admin', phone: seed.adminUser?.mobile || '9898989898' },
      volatileIds: true,
    });
    await runHttpCase({
      name: 'Mutate Admin PUT /data/admin/website/contact-info',
      source: 'Group6/Admin',
      swaggerKey: 'PUT /data/admin/website/contact-info',
      method: 'PUT',
      reqPath: '/data/admin/website/contact-info',
      headers: adminHeaders,
      body: { phone: '+91 9216075705', email: 'support@jakharsev.com', address: 'Jaipur, Rajasthan' },
      volatileIds: true,
    });

    const locCreate = await runHttpCase({
      name: 'Mutate SuperAdmin POST /data/superadmin/masters/locations',
      source: 'Group6/Admin',
      method: 'POST',
      reqPath: '/data/superadmin/masters/locations',
      headers: superHeaders,
      body: { city: 'ParityTown', state: 'Rajasthan', status: 'Active' },
      volatileIds: true,
    });
    const oldLocId = locCreate.oldRes.json?.data?.id || locCreate.oldRes.json?.id;
    const newLocId = locCreate.newRes.json?.data?.id || locCreate.newRes.json?.id;
    if (oldLocId && newLocId) {
      await runPerServerCase(
        'Mutate SuperAdmin DELETE /data/superadmin/masters/locations/:id',
        'Group6/Admin',
        null,
        'DELETE',
        (side) => ({
          reqPath: `/data/superadmin/masters/locations/${encodeURIComponent(side === 'old' ? oldLocId : newLocId)}`,
          headers: superHeaders,
        }),
        { volatileIds: true, volatileKeys: ['message'] },
      );
    }

    const setReq = await runHttpCase({
      name: 'Mutate Owner POST /api/station-owner/settlements/request',
      source: 'Group6/Settlements',
      method: 'POST',
      reqPath: '/api/station-owner/settlements/request',
      headers: ownerHeaders,
      body: { amount: 100, notes: 'Parity owner settlement request' },
      volatileIds: true,
      volatileKeys: ['period'],
    });
    const oldSetId = setReq.oldRes.json?.data?.id || setReq.oldRes.json?.settlement?.id || setReq.oldRes.json?.id;
    const newSetId = setReq.newRes.json?.data?.id || setReq.newRes.json?.settlement?.id || setReq.newRes.json?.id;
    if (oldSetId && newSetId) {
      await runPerServerCase(
        'Mutate SuperAdmin POST /data/superadmin/settlements/:id/approve',
        'Group6/Settlements',
        null,
        'POST',
        (side) => ({
          reqPath: `/data/superadmin/settlements/${encodeURIComponent(side === 'old' ? oldSetId : newSetId)}/approve`,
          headers: superHeaders,
          body: {},
        }),
        { volatileIds: true, volatileKeys: ['approvedAt', 'period'] },
      );
    }

    // 6.5 OCPP Configuration & Tariff CRUD
    await runHttpCase({
      name: 'Mutate OCPP PUT /data/configuration/boot',
      source: 'Group6/OCPP',
      swaggerKey: 'PUT /data/configuration/boot',
      method: 'PUT',
      reqPath: '/data/configuration/boot?ocppConnectionName=CP_PARITY_BOOT&tenantId=1',
      headers: adminHeaders,
      body: { heartbeatInterval: 60, bootRetryInterval: 15, status: 'Accepted', getBaseReportOnPending: true },
    });
    await runHttpCase({
      name: 'Mutate OCPP DELETE /data/configuration/boot',
      source: 'Group6/OCPP',
      swaggerKey: 'DELETE /data/configuration/boot',
      method: 'DELETE',
      reqPath: '/data/configuration/boot?ocppConnectionName=CP_PARITY_BOOT&tenantId=1',
      headers: adminHeaders,
    });
    await runHttpCase({
      name: 'Mutate OCPP PUT /data/transactions/tariff',
      source: 'Group6/OCPP',
      swaggerKey: 'PUT /data/transactions/tariff',
      method: 'PUT',
      reqPath: '/data/transactions/tariff?tenantId=1',
      headers: adminHeaders,
      body: { id: 999001, currency: 'INR', pricePerKwh: 18 },
    });
    await runHttpCase({
      name: 'Mutate OCPP DELETE /data/transactions/tariff',
      source: 'Group6/OCPP',
      swaggerKey: 'DELETE /data/transactions/tariff',
      method: 'DELETE',
      reqPath: '/data/transactions/tariff?id=999001&tenantId=1',
      headers: adminHeaders,
    });
    await runHttpCase({
      name: 'Mutate OCPP POST /data/ocpprouter/tlsReload',
      source: 'Group6/OCPP',
      swaggerKey: 'POST /data/ocpprouter/tlsReload',
      method: 'POST',
      reqPath: '/data/ocpprouter/tlsReload',
      headers: adminHeaders,
      body: {},
    });

    // --- Group 7: All Remaining OCPP 1.6 / 2.0.1 / 2.1 Action Endpoints (98 Swagger Ops) ---
    const basePkg = await import(pathToFileURL(path.join(repoRoot, 'packages/base/dist/index.js')).href);
    const ocppVerSchemas = {
      '1.6': basePkg.OCPP1_6,
      '2.0.1': basePkg.OCPP2_0_1,
      '2.1': basePkg.OCPP2_1,
    };
    const synthOcppBody = (schema, defs = {}, depth = 0) => {
      if (!schema || depth > 12) return 'parity';
      if (schema.$ref) {
        const refName = schema.$ref.replace('#/definitions/', '').replace('#/$defs/', '');
        return synthOcppBody(defs[refName] || {}, defs, depth + 1);
      }
      if (schema.allOf) {
        let merged = {};
        for (const s of schema.allOf) {
          const v = synthOcppBody(s, defs, depth + 1);
          if (v && typeof v === 'object' && !Array.isArray(v)) merged = { ...merged, ...v };
        }
        return merged;
      }
      if (schema.oneOf) return synthOcppBody(schema.oneOf[0], defs, depth + 1);
      if (schema.anyOf) return synthOcppBody(schema.anyOf[0], defs, depth + 1);
      if (schema.enum && schema.enum.length) return schema.enum[0];
      if (schema.const !== undefined) return schema.const;
      if (schema.type === 'string') {
        if (schema.format === 'date-time') return '2026-12-08T10:00:00Z';
        if (schema.format === 'uri') return 'https://example.com/firmware';
        return 'parity';
      }
      if (schema.type === 'integer' || schema.type === 'number') {
        if (schema.maximum !== undefined && schema.maximum < 1) return schema.maximum;
        return Math.max(1, schema.minimum ?? 1);
      }
      if (schema.type === 'boolean') return true;
      if (schema.type === 'array') {
        const min = Math.max(1, schema.minItems || 1);
        return Array.from({ length: min }, () => synthOcppBody(schema.items || {}, defs, depth + 1));
      }
      const obj = {};
      const reqFields = schema.required || [];
      const props = schema.properties || {};
      for (const k of reqFields) {
        obj[k] = synthOcppBody(props[k] || {}, defs, depth + 1);
      }
      return obj;
    };

    const swaggerPre = JSON.parse(fs.readFileSync(path.join(repoRoot, 'swagger_output.json'), 'utf8'));
    const ocppUntestedPaths = Object.keys(swaggerPre.paths || {})
      .filter((p) => p.startsWith('/ocpp/') && swaggerPre.paths[p]?.post && !testedSwaggerKeys.has(`POST ${p}`))
      .sort();

    for (const ocppPath of ocppUntestedPaths) {
      const [, , ver, , act] = ocppPath.split('/');
      const ns = ocppVerSchemas[ver] || {};
      const schemaKey = Object.keys(ns).find((sk) => sk.toLowerCase() === `${act.toLowerCase()}requestschema`);
      const schema = schemaKey ? ns[schemaKey] : null;
      const body = schema ? synthOcppBody(schema, schema.definitions || schema.$defs || {}) : {};
      await runHttpCase({
        name: `OCPP ${ver} POST ${ocppPath}`,
        source: 'Group7/OCPP',
        swaggerKey: `POST ${ocppPath}`,
        method: 'POST',
        reqPath: `${ocppPath}?identifier=CP_PARITY_MISSING&tenantId=1`,
        headers: adminHeaders,
        body,
      });
    }

    // --- Group 8: Remaining 23 Untested Swagger Operations (Data/Router/Certificates/WebPayment/Admin) ---
    for (const sysMod of ['ocpprouter', 'certificates', 'configuration', 'evdriver', 'monitoring', 'transactions']) {
      const [cfgOld, cfgNew] = await Promise.all([
        sendHttp(oldBase, { method: 'GET', reqPath: `/data/${sysMod}/systemConfig`, headers: adminHeaders }),
        sendHttp(newBase, { method: 'GET', reqPath: `/data/${sysMod}/systemConfig`, headers: adminHeaders }),
      ]);
      await runPerServerCase(
        `Group8 PUT /data/${sysMod}/systemConfig`,
        'Group8/Swagger',
        `PUT /data/${sysMod}/systemConfig`,
        'PUT',
        (side) => ({
          reqPath: `/data/${sysMod}/systemConfig`,
          headers: adminHeaders,
          body: side === 'old' ? cfgOld.json : cfgNew.json,
        }),
      );
    }

    await runHttpCase({
      name: 'Group8 POST /evdriver/webpayment/initiate',
      source: 'Group8/Swagger',
      swaggerKey: 'POST /evdriver/webpayment/initiate',
      method: 'POST',
      reqPath: '/evdriver/webpayment/initiate',
      headers: adminHeaders,
      body: { identifier: ocppName, evseId: 1, totp: '123456', tenantId: 1 },
    });

    const { oldRes: subPostOld, newRes: subPostNew } = await runHttpCase({
      name: 'Group8 POST /data/ocpprouter/subscription',
      source: 'Group8/Swagger',
      swaggerKey: 'POST /data/ocpprouter/subscription',
      method: 'POST',
      reqPath: '/data/ocpprouter/subscription?tenantId=1',
      headers: adminHeaders,
      body: { ocppConnectionName: ocppName, onConnect: true, url: 'http://127.0.0.1:18099/sub' },
      volatileIds: true,
    });
    const oldSubId = typeof subPostOld.json === 'number' ? subPostOld.json : subPostOld.json?.id ?? 999999;
    const newSubId = typeof subPostNew.json === 'number' ? subPostNew.json : subPostNew.json?.id ?? 999999;
    await runPerServerCase(
      'Group8 DELETE /data/ocpprouter/subscription',
      'Group8/Swagger',
      'DELETE /data/ocpprouter/subscription',
      'DELETE',
      (side) => ({
        reqPath: `/data/ocpprouter/subscription?id=${encodeURIComponent(side === 'old' ? oldSubId : newSubId)}&tenantId=1`,
        headers: adminHeaders,
      }),
    );

    await runHttpCase({
      name: 'Group8 POST /data/ocpprouter/websocket',
      source: 'Group8/Swagger',
      swaggerKey: 'POST /data/ocpprouter/websocket',
      method: 'POST',
      reqPath: '/data/ocpprouter/websocket',
      headers: adminHeaders,
      body: {
        id: 'ws-parity-temp',
        host: '127.0.0.1',
        port: 18089,
        pingInterval: 60,
        protocol: 'ocpp2.0.1',
        securityProfile: 0,
        allowUnknownChargingStations: false,
        tenantId: 1,
      },
    });
    await runHttpCase({
      name: 'Group8 PUT /data/ocpprouter/websocketMapping',
      source: 'Group8/Swagger',
      swaggerKey: 'PUT /data/ocpprouter/websocketMapping',
      method: 'PUT',
      reqPath: '/data/ocpprouter/websocketMapping?id=ws-parity-temp&path=parity-path&tenantId=1',
      headers: adminHeaders,
    });
    await runHttpCase({
      name: 'Group8 DELETE /data/ocpprouter/websocketMapping',
      source: 'Group8/Swagger',
      swaggerKey: 'DELETE /data/ocpprouter/websocketMapping',
      method: 'DELETE',
      reqPath: '/data/ocpprouter/websocketMapping?id=ws-parity-temp&path=parity-path&tenantId=1',
      headers: adminHeaders,
    });
    await runHttpCase({
      name: 'Group8 DELETE /data/ocpprouter/websocket',
      source: 'Group8/Swagger',
      swaggerKey: 'DELETE /data/ocpprouter/websocket',
      method: 'DELETE',
      reqPath: '/data/ocpprouter/websocket?id=ws-parity-temp',
      headers: adminHeaders,
    });
    await runHttpCase({
      name: 'Group8 DELETE /data/ocpprouter/connection',
      source: 'Group8/Swagger',
      swaggerKey: 'DELETE /data/ocpprouter/connection',
      method: 'DELETE',
      reqPath: '/data/ocpprouter/connection?ocppConnectionName=CP_PARITY_MISSING&tenantId=1',
      headers: adminHeaders,
    });

    await runHttpCase({
      name: 'Group8 POST /data/certificates/certificateChain',
      source: 'Group8/Swagger',
      swaggerKey: 'POST /data/certificates/certificateChain',
      method: 'POST',
      reqPath: '/data/certificates/certificateChain?tenantId=1',
      headers: adminHeaders,
      body: {
        keyLength: 2048,
        organizationName: 'Parity Org',
        commonName: 'Parity Root',
        selfSigned: true,
        countryName: 'US',
        signatureAlgorithm: 'ECDSA',
      },
      volatileIds: true,
      volatileKeys: ['certificateFileHash', 'certificateFileId', 'privateKeyFileId', 'serialNumber', 'validBefore', 'signedBy'],
    });
    await runHttpCase({
      name: 'Group8 PUT /data/certificates/rootCertificate',
      source: 'Group8/Swagger',
      swaggerKey: 'PUT /data/certificates/rootCertificate',
      method: 'PUT',
      reqPath: '/data/certificates/rootCertificate',
      headers: adminHeaders,
      body: { certificateType: 'V2GRootCertificate', ocppConnectionName: 'CP_PARITY_MISSING', tenantId: 1 },
    });
    await runHttpCase({
      name: 'Group8 POST /data/certificates/uploadExistingCertificate',
      source: 'Group8/Swagger',
      swaggerKey: 'POST /data/certificates/uploadExistingCertificate',
      method: 'POST',
      reqPath: '/data/certificates/uploadExistingCertificate?identifier=CP_PARITY_MISSING&tenantId=1',
      headers: adminHeaders,
      body: { certificateType: 'V2GRootCertificate', certificate: 'parity-invalid-pem' },
    });
    await runHttpCase({
      name: 'Group8 POST /data/certificates/regenerateExistingCertificate',
      source: 'Group8/Swagger',
      swaggerKey: 'POST /data/certificates/regenerateExistingCertificate',
      method: 'POST',
      reqPath: '/data/certificates/regenerateExistingCertificate?identifier=CP_PARITY_MISSING&tenantId=1',
      headers: adminHeaders,
      body: { installedCertificateId: 999999, validBefore: '2027-12-08T10:00:00Z' },
    });

    await runHttpCase({
      name: 'Group8 POST /data/configuration/password',
      source: 'Group8/Swagger',
      swaggerKey: 'POST /data/configuration/password',
      method: 'POST',
      reqPath: '/data/configuration/password?tenantId=1',
      headers: adminHeaders,
      body: { ocppConnectionName: ocppName, setOnCharger: true, password: 'ValidPassword123456!' },
    });
    await runHttpCase({
      name: 'Group8 DELETE /data/configuration/serverNetworkProfile',
      source: 'Group8/Swagger',
      swaggerKey: 'DELETE /data/configuration/serverNetworkProfile',
      method: 'DELETE',
      reqPath: '/data/configuration/serverNetworkProfile?ocppConnectionName=CP_PARITY_MISSING&configurationSlot=1&configurationSlot=2&tenantId=1',
      headers: adminHeaders,
    });

    await runHttpCase({
      name: 'Group8 PUT /data/monitoring/variableAttribute',
      source: 'Group8/Swagger',
      swaggerKey: 'PUT /data/monitoring/variableAttribute',
      method: 'PUT',
      reqPath: '/data/monitoring/variableAttribute?ocppConnectionName=CP_PARITY_MISSING&tenantId=1',
      headers: adminHeaders,
      body: {
        component: { name: 'ParityComp' },
        variable: { name: 'ParityVar' },
        variableAttribute: [{ type: 'Actual', value: 'test' }],
      },
    });
    await runHttpCase({
      name: 'Group8 DELETE /data/monitoring/variableAttribute',
      source: 'Group8/Swagger',
      swaggerKey: 'DELETE /data/monitoring/variableAttribute',
      method: 'DELETE',
      reqPath: '/data/monitoring/variableAttribute?ocppConnectionName=CP_PARITY_MISSING&tenantId=1&component_name=ParityComp&variable_name=ParityVar',
      headers: adminHeaders,
    });

    await runHttpCase({
      name: 'Group8 PUT /data/admin/website/queries/:id/resolve',
      source: 'Group8/Swagger',
      swaggerKey: 'PUT /data/admin/website/queries/:id/resolve',
      method: 'PUT',
      reqPath: '/data/admin/website/queries/00000000-0000-4000-8000-000000000000/resolve',
      headers: adminHeaders,
      body: { resolutionNote: 'Parity test resolve' },
    });

    // --- Group 9: Untested Mutating Endpoints (Uploads, Settlements, Payouts, CRUD Mutations) ---
    // 9.1 Uploads (multipart FormData + missing-file 400 validation)
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const makeUploadForm = (folder = 'stations') => {
      const fd = new FormData();
      fd.append('folder', folder);
      fd.append('file', new Blob([pngBytes], { type: 'image/png' }), 'parity-probe.png');
      return fd;
    };
    const uploadedPaths = [];
    for (const [uPath, uHeaders] of [
      ['/data/upload', adminHeaders],
      ['/data/admin/upload', adminHeaders],
      ['/data/superadmin/upload', superHeaders],
      ['/api/station-owner/upload', ownerHeaders],
      ['/api/technician/upload', techHeaders],
      ['/data/crm/upload', adminHeaders],
    ]) {
      const { oldRes: upOld, newRes: upNew } = await runHttpCase({
        name: `Group9 Upload POST ${uPath}`,
        source: 'Group9/Uploads',
        method: 'POST',
        reqPath: uPath,
        headers: uHeaders,
        body: () => makeUploadForm('stations'),
        volatileIds: true,
        volatileKeys: ['url', 'fileUrl', 'filename', 'fileName', 'path', 'documentUrl', 'filePath', 'fullUrl', 'link', 'location', 'uri'],
      });
      for (const r of [upOld, upNew]) {
        const u = r?.json?.url || r?.json?.fileUrl || r?.json?.data?.url;
        if (typeof u === 'string' && u.startsWith('/uploads/')) uploadedPaths.push(u);
      }
    }
    await runHttpCase({
      name: 'Group9 Upload POST /upload (no file 400)',
      source: 'Group9/Uploads',
      method: 'POST',
      reqPath: '/upload',
      headers: adminHeaders,
      body: {},
    });

    // 9.2 PayU Payouts, Verify (stubbed happy-path), JigroPay, Payment Gateways & Reconcile
    await runHttpCase({
      name: 'Group9 Payments GET /data/ev/payu/verify/:txnid (stubbed happy path)',
      source: 'Group9/Payouts',
      method: 'GET',
      reqPath: '/data/ev/payu/verify/wtu_stub_parity_001',
      headers: evHeaders,
    });
    await runHttpCase({
      name: 'Group9 Payouts GET /data/ev/payu/payout/balance',
      source: 'Group9/Payouts',
      method: 'GET',
      reqPath: '/data/ev/payu/payout/balance',
      headers: adminHeaders,
    });
    await runHttpCase({
      name: 'Group9 Payouts POST /data/ev/payu/payout/transfer (validation 400)',
      source: 'Group9/Payouts',
      method: 'POST',
      reqPath: '/data/ev/payu/payout/transfer',
      headers: evHeaders,
      body: {
        amount: 100,
        transferMode: 'IMPS',
        beneficiaryName: 'Parity Beneficiary',
        accountNumber: '123456789012',
        ifscCode: 'HDFC0001234',
      },
    });
    await runHttpCase({
      name: 'Group9 Payouts POST /data/ev/payu/payout/transfer (stubbed happy path)',
      source: 'Group9/Payouts',
      method: 'POST',
      reqPath: '/data/ev/payu/payout/transfer',
      headers: evHeaders,
      body: {
        amount: 100,
        paymentMode: 'IMPS',
        beneficiaryName: 'Parity Beneficiary',
        accountNumber: '123456789012',
        ifsc: 'HDFC0001234',
      },
      volatileIds: true,
      volatileKeys: ['merchantRefNo', 'merchantRefId', 'transferId', 'payoutId', 'utr'],
    });
    await runHttpCase({
      name: 'Group9 Payouts GET /data/ev/payu/payout/status/:payoutId',
      source: 'Group9/Payouts',
      method: 'GET',
      reqPath: '/data/ev/payu/payout/status/PARITY_PAYOUT_001',
      headers: adminHeaders,
    });
    await runHttpCase({
      name: 'Group9 Payouts POST /data/ev/payu/payout/webhook',
      source: 'Group9/Payouts',
      method: 'POST',
      reqPath: '/data/ev/payu/payout/webhook',
      body: { merchantRefId: 'PARITY_NONE_REF', event: 'TRANSFER_SUCCESS', payuRefId: 'PARITY_PAYOUT_001' },
    });
    await runHttpCase({
      name: 'Group9 Payments GET /data/ev/jigropay/verify/:txnid (missing 404)',
      source: 'Group9/Payouts',
      method: 'GET',
      reqPath: '/data/ev/jigropay/verify/wtu_missing_jigro',
      headers: evHeaders,
    });
    await runHttpCase({
      name: 'Group9 Payments POST /data/ev/jigropay/webhook',
      source: 'Group9/Payouts',
      method: 'POST',
      reqPath: '/data/ev/jigropay/webhook',
      body: { orderId: 'wtu_missing_jigro', status: 'SUCCESS' },
    });
    await runHttpCase({
      name: 'Group9 Payments POST /data/ev/payment/cron/reconcile-pending',
      source: 'Group9/Payouts',
      method: 'POST',
      reqPath: '/data/ev/payment/cron/reconcile-pending',
      headers: adminHeaders,
      body: {},
    });
    const { oldRes: gwOld } = await runHttpCase({
      name: 'Group9 Gateways GET /data/ev/admin/payment-gateways',
      source: 'Group9/Payouts',
      method: 'GET',
      reqPath: '/data/ev/admin/payment-gateways',
      headers: adminHeaders,
    });
    const firstGwId = Array.isArray(gwOld.json) ? gwOld.json[0]?.id : gwOld.json?.gateways?.[0]?.id;
    if (firstGwId) {
      await runHttpCase({
        name: 'Group9 Gateways PUT /data/ev/admin/payment-gateways/:id',
        source: 'Group9/Payouts',
        method: 'PUT',
        reqPath: `/data/ev/admin/payment-gateways/${encodeURIComponent(firstGwId)}`,
        headers: adminHeaders,
        body: { isEnabled: true },
      });
    }

    // 9.3 Settlements Lifecycle (Bank Update, Reject, Raise Issue)
    await runHttpCase({
      name: 'Group9 Settlements PUT /api/settlements/bank (validation 400)',
      source: 'Group9/Settlements',
      method: 'PUT',
      reqPath: '/api/settlements/bank',
      headers: ownerHeaders,
      body: {
        bankAccountName: 'Parity Partner Bank',
        bankAccountNumber: '987654321098',
        bankIfsc: 'ICIC0001234',
        bankName: 'ICICI Bank',
      },
    });
    await runHttpCase({
      name: 'Group9 Settlements PUT /api/settlements/bank (valid update)',
      source: 'Group9/Settlements',
      method: 'PUT',
      reqPath: '/api/settlements/bank',
      headers: ownerHeaders,
      body: {
        accountHolder: 'Parity Partner Bank',
        accountNumber: '987654321098',
        ifsc: 'ICIC0001234',
        bankName: 'ICICI Bank',
      },
    });
    const { oldRes: sReq2Old, newRes: sReq2New } = await runHttpCase({
      name: 'Group9 Settlements POST /api/settlements/request (for reject)',
      source: 'Group9/Settlements',
      method: 'POST',
      reqPath: '/api/settlements/request',
      headers: ownerHeaders,
      body: { amount: 10, paymentMode: 'BANK_TRANSFER' },
      volatileIds: true,
      volatileKeys: ['settlementId', 'referenceNo', 'period'],
    });
    const oldSet2Id = sReq2Old.json?.settlement?.id || sReq2Old.json?.id;
    const newSet2Id = sReq2New.json?.settlement?.id || sReq2New.json?.id;
    if (oldSet2Id && newSet2Id) {
      await runPerServerCase(
        'Group9 Settlements POST /api/settlements/:id/raise-issue',
        'Group9/Settlements',
        null,
        'POST',
        (side) => ({
          reqPath: `/api/settlements/${encodeURIComponent(side === 'old' ? oldSet2Id : newSet2Id)}/raise-issue`,
          headers: ownerHeaders,
          body: { reason: 'Delayed payout', description: 'Parity raise issue check' },
        }),
        { volatileIds: true },
      );
      await runPerServerCase(
        'Group9 Settlements POST /data/superadmin/settlements/:id/reject',
        'Group9/Settlements',
        null,
        'POST',
        (side) => ({
          reqPath: `/data/superadmin/settlements/${encodeURIComponent(side === 'old' ? oldSet2Id : newSet2Id)}/reject`,
          headers: superHeaders,
          body: { reason: 'Parity rejection verification' },
        }),
        { volatileIds: true, volatileKeys: ['rejectedAt', 'period'] },
      );
    }

    // 9.4 Admin / SuperAdmin / Owner / Technician / CRM CRUD Mutations
    const { oldRes: govCreateOld, newRes: govCreateNew } = await runHttpCase({
      name: 'Group9 CRUD POST /data/admin/government-rates',
      source: 'Group9/CRUD',
      method: 'POST',
      reqPath: '/data/admin/government-rates',
      headers: adminHeaders,
      body: { state: 'Rajasthan', category: 'Public EV', tariffPerUnit: 8.5, gstPercent: 18 },
      volatileIds: true,
    });
    const oldGovId = govCreateOld.json?.id || govCreateOld.json?.rate?.id;
    const newGovId = govCreateNew.json?.id || govCreateNew.json?.rate?.id;
    if (oldGovId && newGovId) {
      await runPerServerCase(
        'Group9 CRUD PUT /data/admin/government-rates/:id',
        'Group9/CRUD',
        null,
        'PUT',
        (side) => ({
          reqPath: `/data/admin/government-rates/${encodeURIComponent(side === 'old' ? oldGovId : newGovId)}`,
          headers: adminHeaders,
          body: { tariffPerUnit: 9.0 },
        }),
        { volatileIds: true },
      );
      await runPerServerCase(
        'Group9 CRUD DELETE /data/admin/government-rates/:id',
        'Group9/CRUD',
        null,
        'DELETE',
        (side) => ({
          reqPath: `/data/admin/government-rates/${encodeURIComponent(side === 'old' ? oldGovId : newGovId)}`,
          headers: adminHeaders,
        }),
      );
    }

    const { oldRes: expCreateOld, newRes: expCreateNew } = await runHttpCase({
      name: 'Group9 CRUD POST /data/superadmin/expenses',
      source: 'Group9/CRUD',
      method: 'POST',
      reqPath: '/data/superadmin/expenses',
      headers: superHeaders,
      body: { stationId: stId, title: 'Parity Grid Bill', category: 'Electricity', amount: 1500, month: '2026-12' },
      volatileIds: true,
      volatileKeys: ['expenseDate'],
    });
    const oldExpId = expCreateOld.json?.id || expCreateOld.json?.expense?.id;
    const newExpId = expCreateNew.json?.id || expCreateNew.json?.expense?.id;
    if (oldExpId && newExpId) {
      await runPerServerCase(
        'Group9 CRUD PUT /data/superadmin/expenses/:id',
        'Group9/CRUD',
        null,
        'PUT',
        (side) => ({
          reqPath: `/data/superadmin/expenses/${encodeURIComponent(side === 'old' ? oldExpId : newExpId)}`,
          headers: superHeaders,
          body: { amount: 1650 },
        }),
        { volatileIds: true },
      );
      await runPerServerCase(
        'Group9 CRUD DELETE /data/superadmin/expenses/:id',
        'Group9/CRUD',
        null,
        'DELETE',
        (side) => ({
          reqPath: `/data/superadmin/expenses/${encodeURIComponent(side === 'old' ? oldExpId : newExpId)}`,
          headers: superHeaders,
        }),
      );
    }

    await runHttpCase({
      name: 'Group9 CRUD POST /data/superadmin/marketing/notifications (validation 400)',
      source: 'Group9/CRUD',
      method: 'POST',
      reqPath: '/data/superadmin/marketing/notifications',
      headers: superHeaders,
      body: {
        title: 'Parity Push Broadcast',
        message: 'Missing required schema fields',
        targetAudience: 'all',
      },
    });
    await runHttpCase({
      name: 'Group9 CRUD POST /data/superadmin/marketing/notifications (FCM stub happy path)',
      source: 'Group9/CRUD',
      method: 'POST',
      reqPath: '/data/superadmin/marketing/notifications',
      headers: superHeaders,
      body: {
        campaignName: 'Parity Campaign',
        title: 'Parity Push Broadcast',
        audience: 'all',
        message: 'Testing stubbed FCM & notification dispatch',
      },
      volatileIds: true,
      volatileKeys: ['sentCount', 'notificationId', 'sentAt'],
    });

    const { oldRes: ownOffOld, newRes: ownOffNew } = await runHttpCase({
      name: 'Group9 CRUD POST /api/station-owner/marketing/offers',
      source: 'Group9/CRUD',
      method: 'POST',
      reqPath: '/api/station-owner/marketing/offers',
      headers: ownerHeaders,
      body: {
        code: `PARITYOWN${Date.now().toString().slice(-5)}`,
        title: 'Owner Parity Offer',
        discountType: 'flat',
        discountValue: 20,
        minAmount: 100,
      },
      volatileIds: true,
    });
    const oldOwnOffId = ownOffOld.json?.id || ownOffOld.json?.offer?.id;
    const newOwnOffId = ownOffNew.json?.id || ownOffNew.json?.offer?.id;
    if (oldOwnOffId && newOwnOffId) {
      await runPerServerCase(
        'Group9 CRUD PUT /api/station-owner/marketing/offers/:id',
        'Group9/CRUD',
        null,
        'PUT',
        (side) => ({
          reqPath: `/api/station-owner/marketing/offers/${encodeURIComponent(side === 'old' ? oldOwnOffId : newOwnOffId)}`,
          headers: ownerHeaders,
          body: { discountValue: 25 },
        }),
        { volatileIds: true },
      );
      await runPerServerCase(
        'Group9 CRUD DELETE /api/station-owner/marketing/offers/:id',
        'Group9/CRUD',
        null,
        'DELETE',
        (side) => ({
          reqPath: `/api/station-owner/marketing/offers/${encodeURIComponent(side === 'old' ? oldOwnOffId : newOwnOffId)}`,
          headers: ownerHeaders,
        }),
      );
    }

    await runHttpCase({
      name: 'Group9 CRUD POST /api/station-owner/support/ticket',
      source: 'Group9/CRUD',
      method: 'POST',
      reqPath: '/api/station-owner/support/ticket',
      headers: ownerHeaders,
      body: { stationId: stId, subject: 'Owner parity ticket', category: 'Hardware', message: 'Check meter' },
      volatileIds: true,
    });
    await runHttpCase({
      name: 'Group9 CRUD POST /api/technician/checklist (validation 400)',
      source: 'Group9/CRUD',
      method: 'POST',
      reqPath: '/api/technician/checklist',
      headers: techHeaders,
      body: { stationId: stId, chargerId: chgId, items: [{ label: 'Earthing OK', checked: true }], notes: 'Parity OK' },
      volatileIds: true,
    });
    await runHttpCase({
      name: 'Group9 CRUD POST /api/technician/checklist (valid submit)',
      source: 'Group9/CRUD',
      method: 'POST',
      reqPath: '/api/technician/checklist',
      headers: techHeaders,
      body: { faultId: 'FLT-PARITY-NONE', technicianId: seed.techUser?.id || 'TEC_001', items: ['Earthing OK', 'MCB Tested'] },
      volatileIds: true,
      volatileKeys: ['completedAt'],
    });
    await runHttpCase({
      name: 'Group9 CRUD POST /api/technician/inventory/request (validation 400)',
      source: 'Group9/CRUD',
      method: 'POST',
      reqPath: '/api/technician/inventory/request',
      headers: techHeaders,
      body: { itemName: 'CCS2 Gun Sensor', quantity: 2, urgency: 'Normal' },
    });
    await runHttpCase({
      name: 'Group9 CRUD POST /api/technician/inventory/request (valid submit)',
      source: 'Group9/CRUD',
      method: 'POST',
      reqPath: '/api/technician/inventory/request',
      headers: techHeaders,
      body: {
        partName: 'CCS2 Gun Sensor',
        quantity: 2,
        priority: 'Normal',
        reason: 'Stock replacement',
        technicianId: seed.techUser?.id || 'TEC_001',
      },
      volatileIds: true,
    });

    await runHttpCase({
      name: 'Group9 CRUD POST /data/crm/onboarding (missing mandatory 400)',
      source: 'Group9/CRUD',
      method: 'POST',
      reqPath: '/data/crm/onboarding',
      headers: adminHeaders,
      body: {
        ownerName: 'Parity CRM Owner',
        ownerPhone: '9876500001',
        ownerEmail: 'crm-parity@example.com',
        stationName: 'Parity CRM Station',
        city: 'Jaipur',
      },
    });
    const { oldRes: crmOld, newRes: crmNew } = await runHttpCase({
      name: 'Group9 CRUD POST /data/crm/onboarding (valid submit)',
      source: 'Group9/CRUD',
      method: 'POST',
      reqPath: '/data/crm/onboarding',
      headers: adminHeaders,
      body: {
        ownerName: 'Parity CRM Owner',
        ownerPhone: '9876500001',
        ownerEmail: 'crm-parity@example.com',
        stationName: 'Parity CRM Station',
        stationType: 'Public',
        businessType: 'Commercial',
        stationContactNumber: '9876500001',
        address: '123 MI Road',
        timeZone: 'Asia/Kolkata',
        city: 'Jaipur',
      },
      volatileIds: true,
      volatileKeys: ['requestId'],
    });
    const oldCrmId = crmOld.json?.request?.id || crmOld.json?.id;
    const newCrmId = crmNew.json?.request?.id || crmNew.json?.id;
    if (oldCrmId && newCrmId) {
      await runPerServerCase(
        'Group9 CRUD POST /data/crm/onboarding/:id/reject',
        'Group9/CRUD',
        null,
        'POST',
        (side) => ({
          reqPath: `/data/crm/onboarding/${encodeURIComponent(side === 'old' ? oldCrmId : newCrmId)}/reject`,
          headers: superHeaders,
          body: { reason: 'Parity CRM reject check' },
        }),
        { volatileIds: true },
      );
    }

    for (const rel of uploadedPaths) {
      try { fs.rmSync(path.join(repoRoot, rel.replace(/^\//, '')), { force: true }); } catch {}
      try { fs.rmSync(path.join(migratedRoot, rel.replace(/^\//, '')), { force: true }); } catch {}
    }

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
    ).filter((d) => {
      const elapsedDelta = Math.abs(
        Number(liveOld?.frames?.[0]?.elapsedSecs ?? 0) - Number(liveNew?.frames?.[0]?.elapsedSecs ?? 0),
      );
      if (elapsedDelta <= 2 && (d.path === '$ws_ev_live.frames[0].elapsedSecs' || d.path === '$ws_ev_live.frames[0].elapsedFormatted')) {
        return false;
      }
      return true;
    });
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

    // --- Group 10: Newly Migrated Routes + Remaining Safe GET Inventory Probes ---
    const oldInventory = JSON.parse(
      fs.readFileSync(path.join(migratedRoot, 'tests/route-inventory-old.json'), 'utf8'),
    );

    const resolveInvPath = (tplPath) => {
      return tplPath.replace(/:([A-Za-z0-9_]+)/g, (_m, param) => {
        const lower = param.toLowerCase();
        if (lower.includes('station')) return encodeURIComponent(stId);
        if (lower.includes('charger')) return encodeURIComponent(chgId);
        if (lower.includes('booking') || lower.includes('session')) return encodeURIComponent(bkId);
        if (lower.includes('invoice')) return encodeURIComponent(invId);
        if (lower.includes('tenant')) return '1';
        if (lower.includes('txnid')) return 'wtu_stub_parity_001';
        if (lower.includes('owner')) return encodeURIComponent(seed.ownerUser?.id || 'OWN_PARITY');
        if (lower.includes('tech')) return encodeURIComponent(seed.techUser?.id || 'TEC_PARITY');
        if (lower.includes('admin')) return encodeURIComponent(seed.adminUser?.id || 'ADM_PARITY');
        if (lower.includes('user')) return encodeURIComponent(seed.evUser?.id || 'EV_PARITY');
        if (lower.includes('ocpp') || lower.includes('chargebox')) return encodeURIComponent(ocppName);
        if (tplPath.includes('/stations')) return encodeURIComponent(stId);
        if (tplPath.includes('/chargers')) return encodeURIComponent(chgId);
        if (tplPath.includes('/bookings') || tplPath.includes('/sessions')) return encodeURIComponent(bkId);
        if (tplPath.includes('/invoices')) return encodeURIComponent(invId);
        if (tplPath.includes('/owners')) return encodeURIComponent(seed.ownerUser?.id || 'OWN_PARITY');
        if (tplPath.includes('/technicians')) return encodeURIComponent(seed.techUser?.id || 'TEC_PARITY');
        return 'PARITY_ID_1';
      });
    };

    const pickHeadersForRoute = (p) => {
      if (p.startsWith('/api/station-owner/') || p.startsWith('/data/station-owner/')) return ownerHeaders;
      if (p.startsWith('/api/technician/') || p.startsWith('/data/technician/')) return techHeaders;
      if ((p.startsWith('/data/ev/') || p.startsWith('/api/ev/') || p.startsWith('/v1/')) && !p.includes('/admin/')) {
        return evHeaders;
      }
      return superHeaders;
    };

    const isRouteCovered = (route) => {
      const segs = route.normalizedPath.split('/');
      return results.some((r) => {
        if (String(r.method).toUpperCase() !== route.method.toUpperCase()) return false;
        const rSegs = String(r.path || '').split('?')[0].split('/');
        if (rSegs.length !== segs.length) return false;
        return segs.every((s, idx) => s === ':param' || s === rSegs[idx]);
      });
    };

    // Explicit checks for newly-migrated non-GET routes (Group 1 + Group 2)
    for (const tc of [
      {
        name: 'Group10 Newly Migrated GET /payment-success',
        source: 'Group10/Inventory',
        method: 'GET',
        reqPath: '/payment-success?txnid=PARITY_PAY_001&amount=100',
        ignoreBodyDiff: true,
      },
      {
        name: 'Group10 Newly Migrated GET /payment-failed',
        source: 'Group10/Inventory',
        method: 'GET',
        reqPath: '/payment-failed?txnid=PARITY_PAY_001&error_Message=Cancelled',
        ignoreBodyDiff: true,
      },
      {
        name: 'Group10 Newly Migrated POST /data/admin/crm/chargers/request (400 validation)',
        source: 'Group10/Inventory',
        method: 'POST',
        reqPath: '/data/admin/crm/chargers/request',
        headers: adminHeaders,
        body: {},
      },
      {
        name: 'Group10 Newly Migrated POST /data/admin/crm/onboarding/submit (400 validation)',
        source: 'Group10/Inventory',
        method: 'POST',
        reqPath: '/data/admin/crm/onboarding/submit',
        headers: adminHeaders,
        body: {},
      },
      {
        name: 'Group10 Newly Migrated PUT /data/admin/crm/onboarding/:id (not found)',
        source: 'Group10/Inventory',
        method: 'PUT',
        reqPath: '/data/admin/crm/onboarding/PARITY_CRM_NONE',
        headers: adminHeaders,
        body: { status: 'Pending' },
      },
      {
        name: 'Group10 Newly Migrated DELETE /data/superadmin/support/tickets/:id (not found)',
        source: 'Group10/Inventory',
        method: 'DELETE',
        reqPath: '/data/superadmin/support/tickets/PARITY_TKT_NONE',
        headers: superHeaders,
      },
      {
        name: 'Group10 Newly Migrated PATCH /data/ev/admin/payment-gateways/:id',
        source: 'Group10/Inventory',
        method: 'PATCH',
        reqPath: '/data/ev/admin/payment-gateways/PARITY_PG_NONE',
        headers: superHeaders,
        body: { isEnabled: false },
      },
    ]) {
      await runHttpCase(tc);
    }

    // Remaining uncovered safe GET routes across Old Fastify ground-truth inventory
    const remainingGetRoutes = oldInventory.routes.filter(
      (r) =>
        r.method === 'GET' &&
        !r.path.includes('*') &&
        !r.isWebsocket &&
        !/\/(logs\/stream|logs\/tail)$/i.test(r.path) &&
        !isRouteCovered(r),
    );
    console.log(`[Parity] Probing ${remainingGetRoutes.length} remaining uncovered GET routes from Old inventory...`);
    for (const r of remainingGetRoutes) {
      const concretePath = resolveInvPath(r.path);
      const isBinaryDownload = /\/(download|pdf|export|excel|csv)$/i.test(r.path);
      await runHttpCase({
        name: `Group10 GET ${r.path}`,
        source: 'Group10/InventoryGET',
        method: 'GET',
        reqPath: concretePath,
        headers: pickHeadersForRoute(r.path),
        volatileIds: true,
        normalizeEnvNoise: true,
        ...(r.path === '/data/station-owner/dashboard/stats' ? { volatileKeys: ['commission'] } : {}),
        ignoreBodyDiff: isBinaryDownload || r.path === '/data/ev/charging/:bookingId/socket' || r.path === '/advanced_simulator',
      });
    }

    // --- Full Route Inventory & Swagger Coverage ---
    const fullSwaggerPath = path.join(migratedRoot, 'src/common/docs/swagger-spec.json');
    const swagger = JSON.parse(fs.readFileSync(fullSwaggerPath, 'utf8'));
    const allSwaggerOps = [];
    for (const [p, methods] of Object.entries(swagger.paths || {})) {
      for (const m of Object.keys(methods)) {
        if (['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'trace'].includes(m)) {
          allSwaggerOps.push(normalizeSwaggerKey(m, p));
        }
      }
    }
    const coveredOldRoutes = oldInventory.routes.filter((r) => isRouteCovered(r));
    const uncoveredOldRoutes = oldInventory.routes.filter((r) => !isRouteCovered(r));
    const coveredSwaggerOps = allSwaggerOps.filter((op) => {
      const [m, p] = op.split(' ');
      return isRouteCovered({ method: m, normalizedPath: p.replace(/:([A-Za-z0-9_]+)/g, ':param').replace(/\{[^}]+\}/g, ':param') });
    });
    const untestedSwagger = allSwaggerOps.filter((op) => !coveredSwaggerOps.includes(op));

    const matches = results.filter((r) => r.match);
    const mismatches = results.filter((r) => !r.match);

    const report = {
      generatedAt: new Date().toISOString(),
      summary: {
        totalTested: results.length,
        matches: matches.length,
        mismatches: mismatches.length,
        oldInventoryTotal: oldInventory.routes.length,
        oldInventoryCovered: coveredOldRoutes.length,
        oldInventoryUncovered: uncoveredOldRoutes.length,
        swaggerTotalOperations: allSwaggerOps.length,
        swaggerTested: coveredSwaggerOps.length,
        swaggerUntested: untestedSwagger.length,
      },
      mismatches,
      matches: matches.map((m) => ({ name: m.name, source: m.source, method: m.method, path: m.path, oldStatus: m.oldStatus, newStatus: m.newStatus })),
      uncoveredOldRoutes: uncoveredOldRoutes.map((r) => `${r.method} ${r.path}`),
      untestedSwagger,
    };

    const jsonReportPath = path.join(reportDir, 'PARITY_REPORT.json');
    const mdReportPath = path.join(reportDir, 'PARITY_REPORT.md');
    fs.writeFileSync(jsonReportPath, JSON.stringify(report, null, 2), 'utf8');

    const mdLines = [
      '# Dual-Server Full-Inventory Parity Report',
      '',
      `Generated: ${report.generatedAt}`,
      `Old Server: Fastify (\`apps/Server\`, port \`${OLD_HTTP}\`, DB \`${OLD_DB}\`)`,
      `New Server: Express (\`migrated\`, port \`${NEW_HTTP}\`, DB \`${NEW_DB}\`)`,
      '',
      '## Summary',
      `- **Total Endpoints & WS Flows Tested:** ${report.summary.totalTested}`,
      `- **Matches:** ${report.summary.matches}`,
      `- **Mismatches:** ${report.summary.mismatches}`,
      `- **Old Fastify Core Inventory Coverage:** ${report.summary.oldInventoryCovered} / ${report.summary.oldInventoryTotal} (${report.summary.oldInventoryUncovered} remaining mutating/specialty operations untested here)`,
      `- **OpenAPI Spec Operations Covered (of ${report.summary.swaggerTotalOperations}):** ${report.summary.swaggerTested} (${report.summary.swaggerUntested} untested)`,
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

    mdLines.push('## Remaining Uncovered Old Inventory Routes', '');
    for (const u of report.uncoveredOldRoutes) {
      mdLines.push(`- \`${u}\``);
    }
    fs.writeFileSync(mdReportPath, mdLines.join('\n') + '\n', 'utf8');

    console.log('\n================ PARITY SUMMARY ================');
    console.log(`Total Tested:          ${report.summary.totalTested}`);
    console.log(`Matches:               ${report.summary.matches}`);
    console.log(`Mismatches:            ${report.summary.mismatches}`);
    console.log(`Old Inventory Covered: ${report.summary.oldInventoryCovered} / ${report.summary.oldInventoryTotal} (${report.summary.oldInventoryUncovered} uncovered)`);
    console.log(`OpenAPI Covered:       ${report.summary.swaggerTested} / ${report.summary.swaggerTotalOperations}`);
    console.log(`Report written to ${mdReportPath}`);
  } catch (err) {
    console.error('[Parity] Error during execution:', err);
    if (oldHandle?.getLogs) {
      const l = oldHandle.getLogs();
      console.error('[Parity] OLD TAIL STDOUT:\n', l.stdout.slice(-1500), '\nOLD TAIL STDERR:\n', l.stderr.slice(-1500));
    }
    if (newHandle?.getLogs) {
      const l = newHandle.getLogs();
      console.error('[Parity] NEW TAIL STDOUT:\n', l.stdout.slice(-1500), '\nNEW TAIL STDERR:\n', l.stderr.slice(-1500));
    }
    throw err;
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
