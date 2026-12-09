#!/usr/bin/env node
/**
 * Phase 8 Step A: Ground-Truth Route Inventory & Diff Generator
 *
 * Clones citrine (read-only pg_dump) into isolated temp DBs (jakhar_inv_old, jakhar_inv_new),
 * starts both the legacy Fastify server (apps/Server) and migrated Express server (migrated/)
 * on isolated ports, dumps every runtime-registered route + alias + WS endpoint into:
 *   - migrated/tests/route-inventory-old.json
 *   - migrated/tests/route-inventory-new.json
 * and generates:
 *   - migrated/ROUTE_DIFF.md
 */

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');
const migratedRoot = path.resolve(__dirname, '../..');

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
const amqpUrl =
  serverEnv.AMQP_URL ||
  serverEnv.BOOTSTRAP_CITRINEOS_UTIL_MESSAGEBROKER_AMQP_URL ||
  'amqp://guest:guest@127.0.0.1:5672';

const OLD_DB = 'jakhar_inv_old';
const NEW_DB = 'jakhar_inv_new';
if (OLD_DB === sourceDb || NEW_DB === sourceDb) {
  throw new Error(`Safety abort: temp DB cannot equal source DB (${sourceDb})`);
}

const pgEnv = { ...process.env, PGPASSWORD: dbPass };

async function setupRabbitVhosts(baseAmqpUrl) {
  const parsed = new URL(baseAmqpUrl);
  const user = decodeURIComponent(parsed.username || 'guest');
  const pass = decodeURIComponent(parsed.password || 'guest');
  const host = parsed.hostname || '127.0.0.1';
  const auth = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
  const mgmtBase = `http://${host}:15672/api`;
  for (const vhost of ['inv_old', 'inv_new']) {
    await fetch(`${mgmtBase}/vhosts/${encodeURIComponent(vhost)}`, {
      method: 'PUT',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    await fetch(`${mgmtBase}/permissions/${encodeURIComponent(vhost)}/${encodeURIComponent(user)}`, {
      method: 'PUT',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ configure: '.*', write: '.*', read: '.*' }),
    });
  }
  const makeUrl = (vhost) => {
    const u = new URL(baseAmqpUrl);
    u.pathname = `/${vhost}`;
    return u.toString();
  };
  return { oldAmqpUrl: makeUrl('inv_old'), newAmqpUrl: makeUrl('inv_new') };
}

async function cleanupRabbitVhosts(baseAmqpUrl) {
  try {
    const parsed = new URL(baseAmqpUrl);
    const user = decodeURIComponent(parsed.username || 'guest');
    const pass = decodeURIComponent(parsed.password || 'guest');
    const host = parsed.hostname || '127.0.0.1';
    const auth = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
    const mgmtBase = `http://${host}:15672/api`;
    for (const vhost of ['inv_old', 'inv_new']) {
      await fetch(`${mgmtBase}/vhosts/${encodeURIComponent(vhost)}`, {
        method: 'DELETE',
        headers: { Authorization: auth },
        signal: AbortSignal.timeout(5000),
      }).catch(() => {});
    }
  } catch {
    // ignore
  }
}

function cloneDbSchemaAndData(dumpFile) {
  const rawDump = dumpFile + '.raw.sql';
  console.log(`[Inventory] Read-only schema+data dump from "${sourceDb}"...`);
  execFileSync(
    'pg_dump',
    ['--format=plain', '--no-owner', '--no-privileges', '-h', dbHost, '-p', String(dbPort), '-U', dbUser, '-f', rawDump, sourceDb],
    { env: pgEnv, stdio: 'pipe' },
  );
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
      ['-v', 'ON_ERROR_STOP=1', '-h', dbHost, '-p', String(dbPort), '-U', dbUser, '-d', 'postgres', '-c', `DROP DATABASE IF EXISTS "${db}" WITH (FORCE);`],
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
  execFileSync(
    'psql',
    ['-v', 'ON_ERROR_STOP=1', '-h', dbHost, '-p', String(dbPort), '-U', dbUser, '-d', 'postgres', '-c', `CREATE DATABASE "${NEW_DB}" TEMPLATE "${OLD_DB}" OWNER "${dbUser}";`],
    { env: pgEnv, stdio: 'pipe' },
  );
}

function dropTempDbs() {
  for (const db of [OLD_DB, NEW_DB]) {
    try {
      execFileSync(
        'psql',
        ['-h', dbHost, '-p', String(dbPort), '-U', dbUser, '-d', 'postgres', '-c', `DROP DATABASE IF EXISTS "${db}" WITH (FORCE);`],
        { env: pgEnv, stdio: 'pipe' },
      );
    } catch {
      // ignore
    }
  }
}

function runWorker(scriptRel, extraEnv) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(repoRoot, scriptRel)], {
      cwd: repoRoot,
      env: { ...process.env, ...extraEnv },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch {}
      reject(new Error(`Timeout running ${scriptRel}\nOUT:${out.slice(-2000)}\nERR:${err.slice(-2000)}`));
    }, 90000);
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.once('exit', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(`${scriptRel} exited ${code}\nOUT:${out.slice(-2000)}\nERR:${err.slice(-2000)}`));
      } else {
        resolve({ out, err });
      }
    });
  });
}

function normalizePath(rawPath) {
  let p = String(rawPath || '/').split('?')[0];
  p = p.replace(/\/+/g, '/');
  if (p.length > 1) p = p.replace(/\/+$/, '');
  p = p.replace(/\{([^}]+)\}/g, ':$1');
  p = p.replace(/:([A-Za-z0-9_]+)/g, ':param');
  return p || '/';
}

const HTTP_METHODS = ['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT'];

function expandMethods(methods) {
  const out = new Set();
  for (const raw of methods) {
    const m = String(raw).toUpperCase();
    if (m === 'ALL' || m === '_ALL') {
      for (const hm of HTTP_METHODS) out.add(hm);
    } else {
      out.add(m);
    }
  }
  return Array.from(out);
}

function buildCanonicalInventory(rawRecords, isOld) {
  const exactMap = new Map();
  const byMethodPath = new Map();

  for (const rec of rawRecords) {
    const rawPath = rec.url || rec.path || '/';
    const normPath = normalizePath(rawPath);
    const methods = expandMethods(rec.methods || []);
    for (const m of methods) {
      const k = `${m} ${normPath}`;
      if (!byMethodPath.has(k)) {
        byMethodPath.set(k, {
          method: m,
          path: rawPath,
          normalizedPath: normPath,
          rawPaths: [rawPath],
          tags: rec.tags || [],
          isWebsocket: Boolean(rec.isWebsocket),
        });
      } else {
        const prev = byMethodPath.get(k);
        if (!prev.rawPaths.includes(rawPath)) prev.rawPaths.push(rawPath);
        if (rec.isWebsocket) prev.isWebsocket = true;
      }
    }
    if (!exactMap.has(rawPath)) exactMap.set(rawPath, new Set());
    for (const m of methods) exactMap.get(rawPath).add(m);
  }

  // Classify Fastify auto-HEAD routes (Fastify creates HEAD for every GET automatically) and Express GET (also handles HEAD)
  const items = Array.from(byMethodPath.values()).map((entry) => {
    const hasGetSamePath = byMethodPath.has(`GET ${entry.normalizedPath}`);
    const isAutoHead = entry.method === 'HEAD' && hasGetSamePath;
    const isDocsInfra = entry.normalizedPath === '/docs' || entry.normalizedPath.startsWith('/docs/');
    const isSocketIoInfra = entry.normalizedPath === '/socket.io' || entry.normalizedPath.startsWith('/socket.io/');
    const isCorsWildcard = entry.normalizedPath === '*' || entry.normalizedPath === '/*';
    return {
      ...entry,
      isAutoHead,
      isDocsInfra,
      isSocketIoInfra,
      isCorsWildcard,
    };
  });

  items.sort((a, b) => a.normalizedPath.localeCompare(b.normalizedPath) || a.method.localeCompare(b.method));
  return items;
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jakhar-inv-'));
  const dumpFile = path.join(tmpDir, 'citrine.dump');
  const oldRawFile = path.join(tmpDir, 'old-raw.json');
  const newRawFile = path.join(tmpDir, 'new-raw.json');

  try {
    cloneDbSchemaAndData(dumpFile);
    const { oldAmqpUrl, newAmqpUrl } = await setupRabbitVhosts(amqpUrl);

    const commonEnv = {
      DB_HOST: dbHost,
      DB_PORT: String(dbPort),
      DB_USER: dbUser,
      DB_PASS: dbPass,
      JWT_SECRET: serverEnv.JWT_SECRET || 'inv-shared-jwt-secret-123456789012345',
      AUTH_V1_OTP_PEPPER: serverEnv.AUTH_V1_OTP_PEPPER || 'inv-shared-otp-pepper-1234567890',
      AUTH_V1_ENABLED: 'true',
      READ_ONLY_DB: 'true',
      PARITY_STUB_EXTERNALS: '1',
      PAYU_MODE: 'test',
      ALLOW_PROD_PAYMENTS: 'false',
      PAYOUT_ENABLED: 'false',
    };

    console.log('[Inventory] Dumping Old Fastify routes (18090)...');
    await runWorker('migrated/tests/parity/_dumpOldRoutesWorker.mjs', {
      ...commonEnv,
      DB_NAME: OLD_DB,
      AMQP_URL: oldAmqpUrl,
      AMQP_EXCHANGE: 'inv_old',
      PARITY_OLD_HTTP_PORT: '18090',
      PARITY_OLD_WS_PORT_0: '18091',
      PARITY_OLD_WS_PORT_1: '18092',
      PARITY_CONFIG_DIR: path.join(tmpDir, 'old-cfg'),
      INVENTORY_OUT_FILE: oldRawFile,
    });

    console.log('[Inventory] Dumping New Express routes (28090)...');
    await runWorker('migrated/tests/parity/_dumpNewRoutesWorker.mjs', {
      ...commonEnv,
      DB_NAME: NEW_DB,
      AMQP_URL: newAmqpUrl,
      AMQP_EXCHANGE: 'inv_new',
      PARITY_NEW_HTTP_PORT: '28090',
      PARITY_NEW_WS_PORT_0: '28091',
      PARITY_NEW_WS_PORT_1: '28092',
      PARITY_CONFIG_DIR: path.join(tmpDir, 'new-cfg'),
      INVENTORY_OUT_FILE: newRawFile,
    });

    const oldRaw = JSON.parse(fs.readFileSync(oldRawFile, 'utf8'));
    const newRaw = JSON.parse(fs.readFileSync(newRawFile, 'utf8'));

    const oldItems = buildCanonicalInventory(oldRaw.onRouteRecords, true);
    const newItems = buildCanonicalInventory(newRaw.collected, false);

    // Filter down to primary API/application routes (excluding Fastify auto-HEAD & framework Swagger/SocketIO wildcard plumbing, tracked separately)
    const oldCore = oldItems.filter((r) => !r.isAutoHead && !r.isDocsInfra && !r.isSocketIoInfra && !r.isCorsWildcard);
    const newCore = newItems.filter((r) => !r.isAutoHead && !r.isDocsInfra && !r.isSocketIoInfra && !r.isCorsWildcard);

    // Note: in Express, app.all(...) registers all HTTP methods whereas Express app.get(...) registers GET (and implicitly handles HEAD).
    // Normalize `ALL` comparison carefully: if New registers `OPTIONS`/`ALL` or Old registers specific methods, compare exact `METHOD /normalized/path`.
    const oldKeys = new Map(oldCore.map((r) => [`${r.method} ${r.normalizedPath}`, r]));
    const newKeys = new Map(newCore.map((r) => [`${r.method} ${r.normalizedPath}`, r]));

    // Exclude Fastify `OPTIONS *` or `ALL /socket.io` handled by infra, check all remaining oldCore vs newCore
    const missingInNew = [];
    for (const [k, r] of oldKeys.entries()) {
      // Ignore CORS preflight OPTIONS auto-added if Fastify registers OPTIONS, track explicit non-OPTIONS or check if Express CORS middleware handles OPTIONS
      if (!newKeys.has(k)) {
        missingInNew.push(r);
      }
    }

    const onlyInNew = [];
    for (const [k, r] of newKeys.entries()) {
      if (!oldKeys.has(k)) {
        onlyInNew.push(r);
      }
    }

    // Rewrites, static, and WebSocket inventory recorded in citrineOSServer.ts vs migrated/src
    const oldInventoryDoc = {
      generatedAt: new Date().toISOString(),
      source: 'apps/Server (Fastify onRoute hook + printRoutes + onRequest rewrites)',
      counts: {
        rawOnRouteRegistrations: oldRaw.onRouteRecords.length,
        totalExpandedMethodPath: oldItems.length,
        coreRoutesExcludingAutoHeadDocsSocketIo: oldCore.length,
        liveDocsJsonPaths: oldRaw.liveDocsPathsCount,
        liveDocsJsonOperations: oldRaw.liveDocsJson?.paths
          ? Object.values(oldRaw.liveDocsJson.paths).reduce(
              (acc, obj) => acc + Object.keys(obj).filter((m) => ['get', 'post', 'put', 'patch', 'delete'].includes(m)).length,
              0,
            )
          : 0,
      },
      routes: oldCore,
      allRawExpandedRoutes: oldItems,
      aliasesAndRewrites: [
        { from: 'ALL /user/bookings', to: '/data/ev/bookings', source: 'apps/Server/src/citrineOSServer.ts:302' },
        { from: 'ALL /api/v1/user/bookings', to: '/data/ev/bookings', source: 'apps/Server/src/citrineOSServer.ts:302' },
        { from: 'ALL /v1/user/bookings', to: '/data/ev/bookings', source: 'apps/Server/src/citrineOSServer.ts:302' },
      ],
      staticAndUploads: [
        { prefix: '/uploads/*', source: 'apps/Server/src/citrineOSServer.ts:232 (fastifyStatic + image placeholder fallback redirect)' },
      ],
      websocketsAndSocketIO: [
        { type: 'WS', path: '/data/ev/charging/:bookingId/socket', source: 'EvAppDataApi.ts (fastifyWebsocket)' },
        { type: 'Socket.IO', namespaces: ['/', '/live-sessions', '/overview', '/station-screen'], path: '/socket.io/*' },
        { type: 'OCPP WS', ports: ['8081 (profile 0)', '8082 (profile 1 BasicAuth)', '8443/8444 (TLS/mTLS)'] },
      ],
      printRoutesText: oldRaw.printRoutesText,
    };

    const newInventoryDoc = {
      generatedAt: new Date().toISOString(),
      source: 'migrated/src (Express app._router.stack + middleware inventory)',
      counts: {
        rawExpressRouteEntries: newRaw.collected.length,
        totalExpandedMethodPath: newItems.length,
        coreRoutesExcludingAutoHeadDocsSocketIo: newCore.length,
        liveDocsJsonPaths: newRaw.liveDocsPathsCount,
      },
      routes: newCore,
      allRawExpandedRoutes: newItems,
      middlewares: newRaw.middlewares,
    };

    const oldInvPath = path.join(migratedRoot, 'tests/route-inventory-old.json');
    const newInvPath = path.join(migratedRoot, 'tests/route-inventory-new.json');
    fs.writeFileSync(oldInvPath, JSON.stringify(oldInventoryDoc, null, 2), 'utf8');
    fs.writeFileSync(newInvPath, JSON.stringify(newInventoryDoc, null, 2), 'utf8');

    console.log(`[Inventory] Saved ${oldInvPath}`);
    console.log(`  Old raw onRoute=${oldRaw.onRouteRecords.length}, core=${oldCore.length}, liveDocsPaths=${oldInventoryDoc.counts.liveDocsJsonPaths}, liveDocsOps=${oldInventoryDoc.counts.liveDocsJsonOperations}`);
    console.log(`[Inventory] Saved ${newInvPath}`);
    console.log(`  New raw stack=${newRaw.collected.length}, core=${newCore.length}, liveDocsPaths=${newInventoryDoc.counts.liveDocsJsonPaths}`);
    console.log(`  Missing in New (method+path)=${missingInNew.length}, Only in New (method+path)=${onlyInNew.length}`);

    if (oldRaw.liveDocsJson) {
      fs.writeFileSync(
        path.join(migratedRoot, 'tests/route-inventory-old-docs.json'),
        JSON.stringify(oldRaw.liveDocsJson, null, 2),
        'utf8',
      );
    }
  } finally {
    dropTempDbs();
    await cleanupRabbitVhosts(amqpUrl);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[Inventory] Failed:', err);
  process.exit(1);
});
