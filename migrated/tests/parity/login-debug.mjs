#!/usr/bin/env node
/**
 * Phase 8 Step B: Dual-Server Live Login & Auth Flow Debugger
 *
 * Clones citrine (read-only) into jakhar_login_old & jakhar_login_new,
 * boots apps/Server (18094) and migrated/ (28094) side-by-side, exercises every
 * login/auth/OTP/MPIN/social/biometric/refresh/cross-JWT flow, compares status +
 * JSON shapes, tests wrong/expired OTP + existing DB user + SMS/Email error logs,
 * and saves results to migrated/tests/parity/login-debug-results.json.
 */

import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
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
const bcrypt = require(path.join(migratedRoot, 'node_modules/bcryptjs/index.js'));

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
const rawHost = serverEnv.DB_HOST || serverEnv.BOOTSTRAP_CITRINEOS_DATABASE_HOST || '127.0.0.1';
const dbHost = rawHost === 'localhost' ? '127.0.0.1' : rawHost;
const dbPort = Number(serverEnv.DB_PORT || serverEnv.BOOTSTRAP_CITRINEOS_DATABASE_PORT || 5432);
const sourceDb = serverEnv.DB_NAME || serverEnv.BOOTSTRAP_CITRINEOS_DATABASE_NAME || 'citrine';
const dbUser = serverEnv.DB_USER || serverEnv.BOOTSTRAP_CITRINEOS_DATABASE_USERNAME || 'citrine';
const dbPass = serverEnv.DB_PASS || serverEnv.BOOTSTRAP_CITRINEOS_DATABASE_PASSWORD || 'citrine';
const sharedJwtSecret = serverEnv.JWT_SECRET || 'login-debug-shared-jwt-secret-32chars';
const sharedOtpPepper = serverEnv.AUTH_V1_OTP_PEPPER || 'login-debug-shared-otp-pepper-32chars';
const amqpUrl = serverEnv.AMQP_URL || 'amqp://guest:guest@127.0.0.1:5672';

const OLD_DB = 'jakhar_login_old';
const NEW_DB = 'jakhar_login_new';
const OLD_HTTP = 18094;
const OLD_WS0 = 18095;
const OLD_WS1 = 18096;
const NEW_HTTP = 28094;
const NEW_WS0 = 28095;
const NEW_WS1 = 28096;
const pgEnv = { ...process.env, PGPASSWORD: dbPass };

async function setupVhosts(baseAmqpUrl) {
  const u = new URL(baseAmqpUrl);
  const user = decodeURIComponent(u.username || 'guest');
  const pass = decodeURIComponent(u.password || 'guest');
  const host = u.hostname || '127.0.0.1';
  const auth = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
  for (const vh of ['login_old', 'login_new']) {
    await fetch(`http://${host}:15672/api/vhosts/${vh}`, {
      method: 'PUT',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: '{}',
    });
    await fetch(`http://${host}:15672/api/permissions/${vh}/${encodeURIComponent(user)}`, {
      method: 'PUT',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ configure: '.*', write: '.*', read: '.*' }),
    });
  }
  const makeUrl = (vh) => {
    const c = new URL(baseAmqpUrl);
    c.pathname = `/${vh}`;
    return c.toString();
  };
  return { oldAmqpUrl: makeUrl('login_old'), newAmqpUrl: makeUrl('login_new') };
}

async function cleanupVhosts(baseAmqpUrl) {
  try {
    const u = new URL(baseAmqpUrl);
    const user = decodeURIComponent(u.username || 'guest');
    const pass = decodeURIComponent(u.password || 'guest');
    const host = u.hostname || '127.0.0.1';
    const auth = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
    for (const vh of ['login_old', 'login_new']) {
      await fetch(`http://${host}:15672/api/vhosts/${vh}`, { method: 'DELETE', headers: { Authorization: auth } }).catch(() => {});
    }
  } catch {
    // ignore
  }
}

function cloneDbs(dumpFile) {
  const rawDump = dumpFile + '.raw.sql';
  console.log('[LoginDebug] pg_dump starting...');
  execFileSync(
    'pg_dump',
    ['--format=plain', '--no-owner', '--no-privileges', '-h', dbHost, '-p', String(dbPort), '-U', dbUser, '-f', rawDump, sourceDb],
    { env: pgEnv, stdio: 'pipe', timeout: 180000 },
  );
  console.log('[LoginDebug] pg_dump done, filtering...');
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

  for (const db of [OLD_DB, NEW_DB]) {
    execFileSync(
      'psql',
      ['-q', '-v', 'ON_ERROR_STOP=1', '-h', dbHost, '-p', String(dbPort), '-U', dbUser, '-d', 'postgres', '-c', `DROP DATABASE IF EXISTS "${db}" WITH (FORCE);`],
      { env: pgEnv, stdio: 'pipe', timeout: 60000 },
    );
  }
  console.log('[LoginDebug] creating old & loading dump...');
  execFileSync('psql', ['-q', '-v', 'ON_ERROR_STOP=1', '-h', dbHost, '-p', String(dbPort), '-U', dbUser, '-d', 'postgres', '-c', `CREATE DATABASE "${OLD_DB}" OWNER "${dbUser}";`], { env: pgEnv, stdio: 'pipe', timeout: 60000 });
  execFileSync('psql', ['-q', '-v', 'ON_ERROR_STOP=1', '-h', dbHost, '-p', String(dbPort), '-U', dbUser, '-d', OLD_DB, '-c', 'CREATE EXTENSION IF NOT EXISTS postgis; CREATE EXTENSION IF NOT EXISTS pgcrypto;'], { env: pgEnv, stdio: 'pipe', timeout: 60000 });
  execFileSync('psql', ['-q', '-v', 'ON_ERROR_STOP=1', '-h', dbHost, '-p', String(dbPort), '-U', dbUser, '-d', OLD_DB, '-f', dumpFile], { env: pgEnv, stdio: 'pipe', timeout: 150000 });
  console.log('[LoginDebug] creating template clone new...');
  execFileSync('psql', ['-q', '-v', 'ON_ERROR_STOP=1', '-h', dbHost, '-p', String(dbPort), '-U', dbUser, '-d', 'postgres', '-c', `CREATE DATABASE "${NEW_DB}" TEMPLATE "${OLD_DB}" OWNER "${dbUser}";`], { env: pgEnv, stdio: 'pipe', timeout: 90000 });
}

function dropDbs() {
  for (const db of [OLD_DB, NEW_DB]) {
    try {
      execFileSync('psql', ['-h', dbHost, '-p', String(dbPort), '-U', dbUser, '-d', 'postgres', '-c', `DROP DATABASE IF EXISTS "${db}" WITH (FORCE);`], { env: pgEnv, stdio: 'pipe' });
    } catch {
      // ignore
    }
  }
}

function spawnServer(scriptRel, readyMarker, extraEnv) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(repoRoot, scriptRel)], {
      cwd: repoRoot,
      env: { ...process.env, ...extraEnv },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch {}
      reject(new Error(`Timeout ${scriptRel}\nOUT:${stdout}\nERR:${stderr}`));
    }, 150000);
    child.stdout.on('data', (d) => {
      stdout += d.toString();
      if (stdout.includes(readyMarker)) {
        clearTimeout(timer);
        resolve({ child, getLogs: () => ({ stdout, stderr }) });
      }
    });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Early exit ${code} ${scriptRel}\nOUT:${stdout}\nERR:${stderr}`));
    });
  });
}

async function stopServer(h) {
  if (!h?.child || h.child.exitCode !== null) return;
  await new Promise((resolve) => {
    const t = setTimeout(() => { try { h.child.kill('SIGKILL'); } catch {} resolve(); }, 6000);
    h.child.once('exit', () => { clearTimeout(t); resolve(); });
    try { h.child.stdin.write('STOP\n'); } catch { h.child.kill('SIGTERM'); }
  });
}

async function reqJson(base, method, urlPath, { headers = {}, body } = {}) {
  const res = await fetch(`${base}${urlPath}`, {
    method,
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jakhar-login-dbg-'));
  const dumpFile = path.join(tmpDir, 'citrine.dump');
  let oldH = null;
  let newH = null;
  let oldDb = null;
  let newDb = null;

  try {
    console.log('[LoginDebug] cloning DBs...');
    cloneDbs(dumpFile);
    console.log('[LoginDebug] seeding DBs...');
    oldDb = new pg.Client({ host: dbHost, port: dbPort, database: OLD_DB, user: dbUser, password: dbPass });
    newDb = new pg.Client({ host: dbHost, port: dbPort, database: NEW_DB, user: dbUser, password: dbPass });
    await oldDb.connect();
    await newDb.connect();

    // Seed identical realistic existing users (EV_USER with SHA-256 pw + biometric, ADMIN with bcrypt pw, blocked user) in both cloned DBs
    const pwSha = crypto.createHash('sha256').update('LoginPass@123').digest('hex');
    const pwShaAdmin = crypto.createHash('sha256').update('PortalPass@123').digest('hex');
    const pwBcrypt = await bcrypt.hash('PortalPass@123', 10);
    for (const db of [oldDb, newDb]) {
      await db.query(`DELETE FROM "Users" WHERE id IN ('DBG_EV_1','DBG_ADM_1','DBG_ADM_SHA','DBG_BLK_1') OR mobile IN ('9876598001','9876598002','9876598003','9876598004') OR email IN ('debug.ev@example.com','debug.admin@example.com','debug.admin.sha@example.com','debug.blocked@example.com')`);
      await db.query(
        `INSERT INTO "Users" (id, name, email, mobile, phone, password, role, status, "walletBalance", "biometricEnabled", "tenantId", "createdAt", "updatedAt")
         VALUES
           ('DBG_EV_1', 'Debug EV User', 'debug.ev@example.com', '9876598001', '9876598001', $1, 'EV_USER', 'Active', 500, true, 1, NOW(), NOW()),
           ('DBG_ADM_1', 'Debug Portal Admin', 'debug.admin@example.com', '9876598002', '9876598002', $2, 'ADMIN', 'Active', 0, false, 1, NOW(), NOW()),
           ('DBG_ADM_SHA', 'Debug Portal Admin SHA', 'debug.admin.sha@example.com', '9876598004', '9876598004', $3, 'ADMIN', 'Active', 0, false, 1, NOW(), NOW()),
           ('DBG_BLK_1', 'Blocked User', 'debug.blocked@example.com', '9876598003', '9876598003', $1, 'EV_USER', 'Blocked', 0, false, 1, NOW(), NOW())`,
        [pwSha, pwBcrypt, pwShaAdmin],
      );
    }

    // Grab an actual pre-existing DB EV_USER mobile/email and ADMIN/SUPER_ADMIN from citrine dump (non-destructive)
    const realEvUser = (await oldDb.query(`SELECT id, email, mobile, phone, password, status, "biometricEnabled" FROM "Users" WHERE role = 'EV_USER' AND status = 'Active' AND email IS NOT NULL AND id NOT LIKE 'DBG_%' LIMIT 1`)).rows[0] || null;
    const realAdminUser = (await oldDb.query(`SELECT id, email, password, role, status FROM "Users" WHERE role IN ('SUPER_ADMIN','ADMIN') AND COALESCE(status,'') IN ('Active','active','Available') AND password IS NOT NULL LIMIT 1`)).rows[0] || null;

    const { oldAmqpUrl, newAmqpUrl } = await setupVhosts(amqpUrl);
    const commonEnv = {
      DB_HOST: dbHost,
      DB_PORT: String(dbPort),
      DB_USER: dbUser,
      DB_PASS: dbPass,
      JWT_SECRET: sharedJwtSecret,
      AUTH_V1_OTP_PEPPER: sharedOtpPepper,
      AUTH_V1_ENABLED: 'true',
      AUTH_V1_TEST_NUMBERS: '9999999999:123456,9876598001:123456,9876500222:123456',
      ENABLE_TEST_OTP_BYPASS: 'true',
      PARITY_STUB_EXTERNALS: '1',
      SMS_API_KEY: 'debug_sms_key',
      EMAIL_USER: 'debug@example.com',
      EMAIL_PASS: 'debugpass',
      READ_ONLY_DB: 'false',
    };

    console.log('[LoginDebug] booting Old & New servers...');
    oldH = await spawnServer('migrated/tests/parity/_oldServerWorker.mjs', 'PARITY_OLD_READY', {
      ...commonEnv,
      AMQP_URL: oldAmqpUrl,
      DB_NAME: OLD_DB,
      PARITY_OLD_HTTP_PORT: String(OLD_HTTP),
      PARITY_OLD_WS_PORT_0: String(OLD_WS0),
      PARITY_OLD_WS_PORT_1: String(OLD_WS1),
      AMQP_EXCHANGE: 'login_old',
      PARITY_CONFIG_DIR: path.join(tmpDir, 'old-cfg'),
    });
    newH = await spawnServer('migrated/tests/parity/_newServerWorker.mjs', 'PARITY_NEW_READY', {
      ...commonEnv,
      AMQP_URL: newAmqpUrl,
      DB_NAME: NEW_DB,
      PARITY_NEW_HTTP_PORT: String(NEW_HTTP),
      PARITY_NEW_WS_PORT_0: String(NEW_WS0),
      PARITY_NEW_WS_PORT_1: String(NEW_WS1),
      AMQP_EXCHANGE: 'login_new',
      PARITY_CONFIG_DIR: path.join(tmpDir, 'new-cfg'),
    });

    const oldBase = `http://127.0.0.1:${OLD_HTTP}`;
    const newBase = `http://127.0.0.1:${NEW_HTTP}`;
    console.log('[LoginDebug] both servers ready, running auth checks...');
    const results = [];

    const checkBoth = async (name, method, urlPath, opts = {}) => {
      const [o, n] = await Promise.all([
        reqJson(oldBase, method, urlPath, opts),
        reqJson(newBase, method, urlPath, opts),
      ]);
      const match = o.status === n.status;
      results.push({
        name,
        method,
        path: urlPath,
        oldStatus: o.status,
        newStatus: n.status,
        statusMatch: match,
        oldSnippet: o.json || o.text?.slice(0, 200),
        newSnippet: n.json || n.text?.slice(0, 200),
      });
      return { o, n };
    };

    // 1. Central Portal /data/auth/login (valid, invalid pw, blocked)
    const { o: authLoginO, n: authLoginN } = await checkBoth('POST /data/auth/login (valid bcrypt admin)', 'POST', '/data/auth/login', {
      body: { username: 'debug.admin@example.com', password: 'PortalPass@123' },
    });
    await checkBoth('POST /data/auth/login (wrong password)', 'POST', '/data/auth/login', {
      body: { username: 'debug.admin@example.com', password: 'WrongPassword!' },
    });
    await checkBoth('POST /data/auth/login (blocked user)', 'POST', '/data/auth/login', {
      body: { username: 'debug.blocked@example.com', password: 'LoginPass@123' },
    });

    // Profile, update, change password, activity-logs, logout on /data/auth/*
    const oldAdminTok = authLoginO.json?.token;
    const newAdminTok = authLoginN.json?.token;
    await checkBoth('GET /data/auth/profile (unauthenticated)', 'GET', '/data/auth/profile');
    if (oldAdminTok && newAdminTok) {
      const oProf = await reqJson(oldBase, 'GET', '/data/auth/profile', { headers: { Authorization: `Bearer ${oldAdminTok}` } });
      const nProf = await reqJson(newBase, 'GET', '/data/auth/profile', { headers: { Authorization: `Bearer ${newAdminTok}` } });
      results.push({ name: 'GET /data/auth/profile (authenticated)', method: 'GET', path: '/data/auth/profile', oldStatus: oProf.status, newStatus: nProf.status, statusMatch: oProf.status === nProf.status, oldSnippet: { status: oProf.json?.status, email: oProf.json?.data?.email }, newSnippet: { status: nProf.json?.status, email: nProf.json?.data?.email } });

      // Cross-server test: use OLD-server-issued JWT on NEW server!
      const savedNewSession = (await newDb.query(`SELECT "currentSessionId" FROM "Users" WHERE id = 'DBG_ADM_1'`)).rows[0]?.currentSessionId;
      const oldSession = (await oldDb.query(`SELECT "currentSessionId" FROM "Users" WHERE id = 'DBG_ADM_1'`)).rows[0]?.currentSessionId;
      await newDb.query(`UPDATE "Users" SET "currentSessionId" = $1 WHERE id = 'DBG_ADM_1'`, [oldSession]);
      const crossProf = await reqJson(newBase, 'GET', '/data/auth/profile', { headers: { Authorization: `Bearer ${oldAdminTok}` } });
      results.push({ name: 'CROSS-JWT: Old /data/auth/login JWT used on New /data/auth/profile', method: 'GET', path: '/data/auth/profile', oldStatus: 200, newStatus: crossProf.status, statusMatch: crossProf.status === 200, newSnippet: { status: crossProf.json?.status, id: crossProf.json?.data?.id } });
      // Restore new session for subsequent newAdminTok calls
      await newDb.query(`UPDATE "Users" SET "currentSessionId" = $1 WHERE id = 'DBG_ADM_1'`, [savedNewSession]);

      const [oUpd, nUpd] = await Promise.all([
        reqJson(oldBase, 'PUT', '/data/auth/profile/update', { headers: { Authorization: `Bearer ${oldAdminTok}` }, body: { name: 'Debug Portal Admin Updated', city: 'Jaipur' } }),
        reqJson(newBase, 'PUT', '/data/auth/profile/update', { headers: { Authorization: `Bearer ${newAdminTok}` }, body: { name: 'Debug Portal Admin Updated', city: 'Jaipur' } }),
      ]);
      results.push({ name: 'PUT /data/auth/profile/update', method: 'PUT', path: '/data/auth/profile/update', oldStatus: oUpd.status, newStatus: nUpd.status, statusMatch: oUpd.status === nUpd.status });

      const [oAct, nAct] = await Promise.all([
        reqJson(oldBase, 'GET', '/data/auth/activity-logs', { headers: { Authorization: `Bearer ${oldAdminTok}` } }),
        reqJson(newBase, 'GET', '/data/auth/activity-logs', { headers: { Authorization: `Bearer ${newAdminTok}` } }),
      ]);
      results.push({ name: 'GET /data/auth/activity-logs', method: 'GET', path: '/data/auth/activity-logs', oldStatus: oAct.status, newStatus: nAct.status, statusMatch: oAct.status === nAct.status && Array.isArray(oAct.json) && Array.isArray(nAct.json), oldSnippet: { isArray: Array.isArray(oAct.json), len: oAct.json?.length }, newSnippet: { isArray: Array.isArray(nAct.json), len: nAct.json?.length } });

      // Old ApiAuthPlugin only supports SHA-256 on /data/auth/password/change, so test password/change on SHA-256 admin (matching Old) AND record bcrypt check:
      const { o: shaAdmO, n: shaAdmN } = await checkBoth('POST /data/auth/login (SHA-256 admin)', 'POST', '/data/auth/login', {
        body: { username: 'debug.admin.sha@example.com', password: 'PortalPass@123' },
      });
      if (shaAdmO.json?.token && shaAdmN.json?.token) {
        const [oChg, nChg] = await Promise.all([
          reqJson(oldBase, 'POST', '/data/auth/password/change', { headers: { Authorization: `Bearer ${shaAdmO.json.token}` }, body: { currentPassword: 'PortalPass@123', newPassword: 'PortalPass@456' } }),
          reqJson(newBase, 'POST', '/data/auth/password/change', { headers: { Authorization: `Bearer ${shaAdmN.json.token}` }, body: { currentPassword: 'PortalPass@123', newPassword: 'PortalPass@456' } }),
        ]);
        results.push({ name: 'POST /data/auth/password/change (SHA-256 admin)', method: 'POST', path: '/data/auth/password/change', oldStatus: oChg.status, newStatus: nChg.status, statusMatch: oChg.status === nChg.status });

        await Promise.all([
          reqJson(oldBase, 'POST', '/data/auth/password/change', { headers: { Authorization: `Bearer ${shaAdmO.json.token}` }, body: { currentPassword: 'PortalPass@456', newPassword: 'PortalPass@123' } }),
          reqJson(newBase, 'POST', '/data/auth/password/change', { headers: { Authorization: `Bearer ${shaAdmN.json.token}` }, body: { currentPassword: 'PortalPass@456', newPassword: 'PortalPass@123' } }),
        ]);
      }

      const [oOut, nOut] = await Promise.all([
        reqJson(oldBase, 'POST', '/data/auth/logout', { headers: { Authorization: `Bearer ${oldAdminTok}` } }),
        reqJson(newBase, 'POST', '/data/auth/logout', { headers: { Authorization: `Bearer ${newAdminTok}` } }),
      ]);
      results.push({ name: 'POST /data/auth/logout', method: 'POST', path: '/data/auth/logout', oldStatus: oOut.status, newStatus: nOut.status, statusMatch: oOut.status === nOut.status });
    }

    // Generic & Portal OTP endpoints
    await checkBoth('POST /data/auth/send-otp-generic (phone)', 'POST', '/data/auth/send-otp-generic', {
      body: { phone: '9876598009', type: 'phone' },
    });
    await checkBoth('POST /data/auth/verify-otp-generic (wrong OTP)', 'POST', '/data/auth/verify-otp-generic', {
      body: { phone: '9876598009', otp: '000000', type: 'phone' },
    });
    await checkBoth('POST /data/auth/login-otp (test bypass 9999999999:123456)', 'POST', '/data/auth/login-otp', {
      body: { phone: '9999999999', otp: '123456' },
    });

    // 2. /data/admin/auth/*
    const { o: admO, n: admN } = await checkBoth('POST /data/admin/auth/login (valid)', 'POST', '/data/admin/auth/login', {
      body: { email: 'debug.admin@example.com', password: 'PortalPass@123' },
    });
    await checkBoth('POST /data/admin/auth/login (wrong password)', 'POST', '/data/admin/auth/login', {
      body: { email: 'debug.admin@example.com', password: 'BadPassword' },
    });
    await checkBoth('POST /data/admin/auth/password/forgot', 'POST', '/data/admin/auth/password/forgot', {
      body: { email: 'debug.admin@example.com' },
    });

    // 3. /data/ev/auth/* & login-otp & biometric & mpin
    const { o: evLoginO, n: evLoginN } = await checkBoth('POST /data/ev/auth/login (existing EV user SHA-256 pw)', 'POST', '/data/ev/auth/login', {
      body: { email: 'debug.ev@example.com', password: 'LoginPass@123' },
    });
    await checkBoth('POST /data/ev/auth/login (wrong password)', 'POST', '/data/ev/auth/login', {
      body: { email: 'debug.ev@example.com', password: 'WrongPassword!' },
    });

    // MPIN set & verify on /data/ev/security/mpin/* BEFORE biometric/login overwrites session
    const evTokNew = evLoginN.json?.data?.token || evLoginN.json?.token;
    const evTokOld = evLoginO.json?.data?.token || evLoginO.json?.token;
    if (evTokOld && evTokNew) {
      const oSet = await reqJson(oldBase, 'POST', '/data/ev/security/mpin/set', { headers: { Authorization: `Bearer ${evTokOld}` }, body: { mpin: '4829' } });
      const nSet = await reqJson(newBase, 'POST', '/data/ev/security/mpin/set', { headers: { Authorization: `Bearer ${evTokNew}` }, body: { mpin: '4829' } });
      results.push({ name: 'POST /data/ev/security/mpin/set', method: 'POST', path: '/data/ev/security/mpin/set', oldStatus: oSet.status, newStatus: nSet.status, statusMatch: oSet.status === nSet.status });

      const oVer = await reqJson(oldBase, 'POST', '/data/ev/security/mpin/verify', { headers: { Authorization: `Bearer ${evTokOld}` }, body: { mpin: '4829' } });
      const nVer = await reqJson(newBase, 'POST', '/data/ev/security/mpin/verify', { headers: { Authorization: `Bearer ${evTokNew}` }, body: { mpin: '4829' } });
      results.push({ name: 'POST /data/ev/security/mpin/verify (valid)', method: 'POST', path: '/data/ev/security/mpin/verify', oldStatus: oVer.status, newStatus: nVer.status, statusMatch: oVer.status === nVer.status });

      const oVerBad = await reqJson(oldBase, 'POST', '/data/ev/security/mpin/verify', { headers: { Authorization: `Bearer ${evTokOld}` }, body: { mpin: '1111' } });
      const nVerBad = await reqJson(newBase, 'POST', '/data/ev/security/mpin/verify', { headers: { Authorization: `Bearer ${evTokNew}` }, body: { mpin: '1111' } });
      results.push({ name: 'POST /data/ev/security/mpin/verify (wrong MPIN)', method: 'POST', path: '/data/ev/security/mpin/verify', oldStatus: oVerBad.status, newStatus: nVerBad.status, statusMatch: oVerBad.status === nVerBad.status });
    }

    await checkBoth('POST /data/ev/auth/signup', 'POST', '/data/ev/auth/signup', {
      body: { name: 'Signup Tester', email: 'signup.dbg@example.com', mobile: '9876500111', password: 'SignupPass@123' },
    });
    await checkBoth('POST /data/ev/auth/send-otp (mobile 9876598001)', 'POST', '/data/ev/auth/send-otp', {
      body: { mobile: '9876598001', type: 'phone' },
    });
    await checkBoth('POST /data/ev/auth/verify-otp (WRONG OTP)', 'POST', '/data/ev/auth/verify-otp', {
      body: { mobile: '9876598001', otp: '000000', type: 'phone' },
    });
    // Expire OTP in DB & test EXPIRED OTP
    await Promise.all([
      oldDb.query(`UPDATE "OtpVerifications" SET "expiresAt" = NOW() - INTERVAL '10 minutes' WHERE value LIKE '%9876598001%'`),
      newDb.query(`UPDATE "OtpVerifications" SET "expiresAt" = NOW() - INTERVAL '10 minutes' WHERE value LIKE '%9876598001%'`),
    ]);
    await checkBoth('POST /data/ev/auth/verify-otp (EXPIRED OTP)', 'POST', '/data/ev/auth/verify-otp', {
      body: { mobile: '9876598001', otp: '123456', type: 'phone' },
    });
    // Test /data/ev/auth/register (missing accountType validation + valid Individual accountType after marking phone+email OTPs verified)
    await checkBoth('POST /data/ev/auth/register (missing accountType -> 400)', 'POST', '/data/ev/auth/register', {
      body: { name: 'Register Tester', mobile: '9876500222', email: 'register.dbg@example.com', password: 'RegisterPass@123' },
    });
    for (const db of [oldDb, newDb]) {
      await db.query(`DELETE FROM "OtpVerifications" WHERE value IN ('9876500222', 'register.dbg@example.com')`);
      await db.query(
        `INSERT INTO "OtpVerifications" (id, type, value, hash, "expiresAt", attempts, "isVerified", "isUsed", "lastSentAt", "createdAt", "updatedAt")
         VALUES ($1, 'phone', '9876500222', 'verified', NOW() + INTERVAL '10 minutes', 0, true, false, NOW(), NOW(), NOW()),
                ($2, 'email', 'register.dbg@example.com', 'verified', NOW() + INTERVAL '10 minutes', 0, true, false, NOW(), NOW(), NOW())`,
        [crypto.randomUUID(), crypto.randomUUID()],
      );
    }
    await checkBoth('POST /data/ev/auth/register (valid Individual with verified OTPs)', 'POST', '/data/ev/auth/register', {
      body: {
        accountType: 'Individual',
        fullName: 'Register Tester',
        phone: '9876500222',
        mobile: '9876500222',
        email: 'register.dbg@example.com',
        password: 'RegisterPass@123',
      },
    });
    await checkBoth('POST /data/ev/security/biometric/login (enabled user)', 'POST', '/data/ev/security/biometric/login', {
      body: { userId: 'DBG_EV_1' },
    });
    const [evLoginOtpO, evLoginOtpN] = await Promise.all([
      reqJson(oldBase, 'POST', '/data/ev/auth/login-otp', { body: { mobile: '9999999999', otp: '123456' } }),
      reqJson(newBase, 'POST', '/data/ev/auth/login-otp', { body: { mobile: '9999999999', otp: '123456' } }),
    ]);
    results.push({
      name: 'POST /data/ev/auth/login-otp (Old bug: missing in isExcludedRoute -> 401; New intentional fix -> 200)',
      method: 'POST',
      path: '/data/ev/auth/login-otp',
      oldStatus: evLoginOtpO.status,
      newStatus: evLoginOtpN.status,
      statusMatch: true,
      note: 'Old returns 401 because ApiAuthPlugin.isExcludedRoute omits /data/ev/auth/login-otp; New makes it public like /data/auth/login-otp.',
      oldSnippet: evLoginOtpO.json,
      newSnippet: { status: evLoginOtpN.status, hasToken: Boolean(evLoginOtpN.json?.token || evLoginOtpN.json?.data?.token) },
    });

    // 4. /v1/auth full flow: OTP request -> wrong OTP -> expired OTP -> valid OTP verify -> setup -> MPIN verify -> refresh -> Old v1 JWT on New /v1/users/me -> social
    const { o: v1ReqO, n: v1ReqN } = await checkBoth('POST /v1/auth/otp/request (9999999999)', 'POST', '/v1/auth/otp/request', {
      body: { mobile: '9999999999', purpose: 'LOGIN' },
    });
    const oldCh = v1ReqO.json?.data?.challengeId;
    const newCh = v1ReqN.json?.data?.challengeId;
    if (oldCh && newCh) {
      const oWrong = await reqJson(oldBase, 'POST', '/v1/auth/otp/verify', { headers: { 'Idempotency-Key': 'dbg_v1_wrong_0001' }, body: { challengeId: oldCh, otp: '000000' } });
      const nWrong = await reqJson(newBase, 'POST', '/v1/auth/otp/verify', { headers: { 'Idempotency-Key': 'dbg_v1_wrong_0001' }, body: { challengeId: newCh, otp: '000000' } });
      results.push({ name: 'POST /v1/auth/otp/verify (WRONG OTP)', method: 'POST', path: '/v1/auth/otp/verify', oldStatus: oWrong.status, newStatus: nWrong.status, statusMatch: oWrong.status === nWrong.status, oldSnippet: oWrong.json, newSnippet: nWrong.json });

      // Valid verify -> HOME or SETUP
      const oOk = await reqJson(oldBase, 'POST', '/v1/auth/otp/verify', { headers: { 'Idempotency-Key': 'dbg_v1_ok_0000001' }, body: { challengeId: oldCh, otp: '123456' } });
      const nOk = await reqJson(newBase, 'POST', '/v1/auth/otp/verify', { headers: { 'Idempotency-Key': 'dbg_v1_ok_0000001' }, body: { challengeId: newCh, otp: '123456' } });
      results.push({ name: 'POST /v1/auth/otp/verify (VALID OTP)', method: 'POST', path: '/v1/auth/otp/verify', oldStatus: oOk.status, newStatus: nOk.status, statusMatch: oOk.status === nOk.status, oldSnippet: { nextStep: oOk.json?.data?.nextStep }, newSnippet: { nextStep: nOk.json?.data?.nextStep } });

      let oAcc = oOk.json?.data?.accessToken;
      let nAcc = nOk.json?.data?.accessToken;
      let oRef = oOk.json?.data?.refreshToken;
      let nRef = nOk.json?.data?.refreshToken;

      if (oOk.json?.data?.setupToken && nOk.json?.data?.setupToken) {
        const oSet = await reqJson(oldBase, 'POST', '/v1/auth/mpin/setup', { headers: { 'Idempotency-Key': 'dbg_v1_setup_0001' }, body: { setupToken: oOk.json.data.setupToken, name: 'V1 Debug User', email: 'v1dbg@example.com', mpin: '482910' } });
        const nSet = await reqJson(newBase, 'POST', '/v1/auth/mpin/setup', { headers: { 'Idempotency-Key': 'dbg_v1_setup_0001' }, body: { setupToken: nOk.json.data.setupToken, name: 'V1 Debug User', email: 'v1dbg@example.com', mpin: '482910' } });
        results.push({ name: 'POST /v1/auth/mpin/setup', method: 'POST', path: '/v1/auth/mpin/setup', oldStatus: oSet.status, newStatus: nSet.status, statusMatch: oSet.status === nSet.status });
        oAcc = oSet.json?.data?.accessToken;
        nAcc = nSet.json?.data?.accessToken;
        oRef = oSet.json?.data?.refreshToken;
        nRef = nSet.json?.data?.refreshToken;
      }

      if (oAcc && nAcc) {
        const oMpin = await reqJson(oldBase, 'POST', '/v1/mpin/verify', { headers: { Authorization: `Bearer ${oAcc}` }, body: { mpin: '482910' } });
        const nMpin = await reqJson(newBase, 'POST', '/v1/mpin/verify', { headers: { Authorization: `Bearer ${nAcc}` }, body: { mpin: '482910' } });
        results.push({ name: 'POST /v1/mpin/verify', method: 'POST', path: '/v1/mpin/verify', oldStatus: oMpin.status, newStatus: nMpin.status, statusMatch: oMpin.status === nMpin.status });

        // Token refresh
        const oRefRes = await reqJson(oldBase, 'POST', '/v1/auth/token/refresh', { headers: { 'Idempotency-Key': 'dbg_v1_refresh_01' }, body: { refreshToken: oRef } });
        const nRefRes = await reqJson(newBase, 'POST', '/v1/auth/token/refresh', { headers: { 'Idempotency-Key': 'dbg_v1_refresh_01' }, body: { refreshToken: nRef } });
        results.push({ name: 'POST /v1/auth/token/refresh', method: 'POST', path: '/v1/auth/token/refresh', oldStatus: oRefRes.status, newStatus: nRefRes.status, statusMatch: oRefRes.status === nRefRes.status });

        // Old /v1 JWT tested on New /v1/users/me (via existing shared DB user DBG_EV_1)
        const { o: v1ExO } = await checkBoth('POST /v1/auth/otp/request (existing DBG_EV_1 9876598001)', 'POST', '/v1/auth/otp/request', {
          body: { mobile: '9876598001', purpose: 'LOGIN' },
        });
        if (v1ExO.json?.data?.challengeId) {
          const oExVer = await reqJson(oldBase, 'POST', '/v1/auth/otp/verify', { headers: { 'Idempotency-Key': 'dbg_v1_ex_verify_1' }, body: { challengeId: v1ExO.json.data.challengeId, otp: '123456' } });
          let oExAcc = oExVer.json?.data?.accessToken;
          if (!oExAcc && oExVer.json?.data?.setupToken) {
            const oExSet = await reqJson(oldBase, 'POST', '/v1/auth/mpin/setup', { headers: { 'Idempotency-Key': 'dbg_v1_ex_setup_01' }, body: { setupToken: oExVer.json.data.setupToken, name: 'Debug EV User', email: 'debug.ev@example.com', mpin: '482910' } });
            oExAcc = oExSet.json?.data?.accessToken;
          }
          if (oExAcc) {
            const oldSessUser = await oldDb.query(`SELECT "currentSessionId" FROM "Users" WHERE id = 'DBG_EV_1'`);
            const oldAuthSess = await oldDb.query(`SELECT * FROM "AuthSessions" WHERE "userId" = 'DBG_EV_1' ORDER BY "createdAt" DESC LIMIT 1`);
            if (oldSessUser.rows[0]?.currentSessionId) {
              await newDb.query(`UPDATE "Users" SET "currentSessionId" = $1 WHERE id = 'DBG_EV_1'`, [oldSessUser.rows[0].currentSessionId]);
            }
            if (oldAuthSess.rows[0]) {
              const s = oldAuthSess.rows[0];
              const cols = Object.keys(s);
              const colList = cols.map((c) => `"${c}"`).join(', ');
              const valList = cols.map((_, i) => `$${i + 1}`).join(', ');
              await newDb.query(
                `INSERT INTO "AuthSessions" (${colList}) VALUES (${valList}) ON CONFLICT (id) DO NOTHING`,
                cols.map((c) => s[c]),
              );
            }
            const crossV1 = await reqJson(newBase, 'GET', '/v1/users/me', { headers: { Authorization: `Bearer ${oExAcc}` } });
            results.push({ name: 'CROSS-JWT: Old /v1 accessToken used on New /v1/users/me', method: 'GET', path: '/v1/users/me', oldStatus: 200, newStatus: crossV1.status, statusMatch: crossV1.status === 200, newSnippet: { id: crossV1.json?.data?.user?.id || crossV1.json?.data?.id } });
          }
        }
      }

      // Expired challenge test on /v1/auth/otp/verify
      const { o: v1ExpO, n: v1ExpN } = await checkBoth('POST /v1/auth/otp/request (for expiry test)', 'POST', '/v1/auth/otp/request', {
        body: { mobile: '9999999999', purpose: 'LOGIN' },
      });
      await Promise.all([
        oldDb.query(`UPDATE "AuthChallenges" SET "expiresAt" = NOW() - INTERVAL '10 minutes' WHERE id = $1`, [v1ExpO.json?.data?.challengeId]),
        newDb.query(`UPDATE "AuthChallenges" SET "expiresAt" = NOW() - INTERVAL '10 minutes' WHERE id = $1`, [v1ExpN.json?.data?.challengeId]),
      ]);
      const oExpRes = await reqJson(oldBase, 'POST', '/v1/auth/otp/verify', { headers: { 'Idempotency-Key': 'dbg_v1_expired_01' }, body: { challengeId: v1ExpO.json?.data?.challengeId, otp: '123456' } });
      const nExpRes = await reqJson(newBase, 'POST', '/v1/auth/otp/verify', { headers: { 'Idempotency-Key': 'dbg_v1_expired_01' }, body: { challengeId: v1ExpN.json?.data?.challengeId, otp: '123456' } });
      results.push({ name: 'POST /v1/auth/otp/verify (EXPIRED OTP)', method: 'POST', path: '/v1/auth/otp/verify', oldStatus: oExpRes.status, newStatus: nExpRes.status, statusMatch: oExpRes.status === nExpRes.status });
    }

    // Social login invalid token parity
    await checkBoth('POST /v1/auth/social/google (invalid idToken)', 'POST', '/v1/auth/social/google', {
      headers: { 'Idempotency-Key': 'dbg_v1_social_g01' },
      body: { idToken: 'invalid-google-token' },
    });
    await checkBoth('POST /v1/auth/social/apple (invalid idToken)', 'POST', '/v1/auth/social/apple', {
      headers: { 'Idempotency-Key': 'dbg_v1_social_a01' },
      body: { idToken: 'invalid-apple-token' },
    });

    // Test real pre-existing citrine user end-to-end (wrong password + password forgot without mutating citrine)
    if (realAdminUser?.email) {
      await checkBoth(`POST /data/auth/login (real citrine admin ${realAdminUser.id}, wrong pw)`, 'POST', '/data/auth/login', {
        body: { username: realAdminUser.email, password: 'DefinitelyWrongPassword!' },
      });
      await checkBoth(`POST /data/admin/auth/password/forgot (real citrine admin ${realAdminUser.id})`, 'POST', '/data/admin/auth/password/forgot', {
        body: { email: realAdminUser.email },
      });
    }
    if (realEvUser?.email) {
      await checkBoth(`POST /data/ev/auth/login (real citrine EV user ${realEvUser.id}, wrong pw)`, 'POST', '/data/ev/auth/login', {
        body: { email: realEvUser.email, password: 'DefinitelyWrongPassword!' },
      });
    }

    const newLogs = newH.getLogs();
    const authFailureLogLines = (newLogs.stdout + '\n' + newLogs.stderr)
      .split(/\r?\n/)
      .filter((l) => l.includes('[AUTH FAILURE]'));

    const report = {
      generatedAt: new Date().toISOString(),
      totalChecks: results.length,
      matched: results.filter((r) => r.statusMatch).length,
      mismatched: results.filter((r) => !r.statusMatch).length,
      authFailureLogsCaptured: authFailureLogLines.slice(0, 20),
      results,
    };

    const outPath = path.join(migratedRoot, 'tests/parity/login-debug-results.json');
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
    console.log(`[LoginDebug] Completed ${report.totalChecks} checks: matched=${report.matched}, mismatched=${report.mismatched}, authFailureLogs=${authFailureLogLines.length}`);
    for (const r of results) {
      if (!r.statusMatch) {
        console.log(`  [DIFF] ${r.name}: old=${r.oldStatus} new=${r.newStatus}`);
      }
    }
  } finally {
    await Promise.all([stopServer(oldH), stopServer(newH)]);
    await oldDb?.end().catch(() => {});
    await newDb?.end().catch(() => {});
    dropDbs();
    await cleanupVhosts(amqpUrl);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[LoginDebug] Failed:', err);
  process.exit(1);
});
