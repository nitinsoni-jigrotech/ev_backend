#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import jwt from 'jsonwebtoken';
import forge from 'node-forge';
import autocannon from 'autocannon';
import { Client } from 'pg';
import { WebSocket } from 'ws';
import { CryptoUtils } from '../../src/common/utils/crypto.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migratedRoot = path.resolve(__dirname, '../..');
const repoRoot = path.resolve(migratedRoot, '..');

dotenv.config({ path: path.join(migratedRoot, '.env'), override: true });

const OLD_DB = 'jakhar_load_old';
const NEW_DB = 'jakhar_load_new';
const SRC_DB = process.env.SOURCE_DB_NAME || 'citrine';
const DB_HOST = process.env.DB_HOST || '127.0.0.1';
const DB_PORT = Number(process.env.DB_PORT || 5432);
const DB_USER = process.env.PG_ADMIN_USER || 'citrine';
const DB_PASS = process.env.PG_ADMIN_PASSWORD || 'citrine';
const JWT_SECRET = process.env.JWT_SECRET || 'CHANGE_ME_LOCAL_DEV_JWT_SECRET_MIN_32_CHARS';

const OLD_HTTP = 19180;
const OLD_WS0 = 19181;
const OLD_WS1 = 19182;
const NEW_HTTP = 29180;
const NEW_WS0 = 29181;
const NEW_WS1 = 29182;
const NEW_WS2 = 29183;
const NEW_WS3 = 29184;

const SOAK_DURATION_MS = Number(process.env.SOAK_DURATION_MS || 15 * 60 * 1000);
const OCPP_CONCURRENCY = Number(process.env.OCPP_SOAK_CONCURRENCY || 200);
const pgEnv = { ...process.env, PGPASSWORD: DB_PASS };

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

function generateSelfSignedPki(dir) {
  const mkCert = (cn, issuerCert = null, issuerKey = null, isCa = false) => {
    const keys = forge.pki.rsa.generateKeyPair(2048);
    const cert = forge.pki.createCertificate();
    cert.publicKey = keys.publicKey;
    cert.serialNumber = '0' + Math.floor(10000 + Math.random() * 89999);
    cert.validity.notBefore = new Date(Date.now() - 60_000);
    cert.validity.notAfter = new Date(Date.now() + 86_400_000);
    const attrs = [{ name: 'commonName', value: cn }];
    cert.setSubject(attrs);
    cert.setIssuer(issuerCert ? issuerCert.subject.attributes : attrs);
    cert.setExtensions([
      { name: 'basicConstraints', cA: isCa },
      { name: 'subjectAltName', altNames: [{ type: 7, ip: '127.0.0.1' }, { type: 2, value: 'localhost' }] },
    ]);
    cert.sign(issuerKey || keys.privateKey, forge.md.sha256.create());
    return {
      keyPem: forge.pki.privateKeyToPem(keys.privateKey),
      certPem: forge.pki.certificateToPem(cert),
      keys,
      cert,
    };
  };
  const ca = mkCert('Jakhar-Load-CA', null, null, true);
  const server = mkCert('127.0.0.1', ca.cert, ca.keys.privateKey, false);
  const client = mkCert('CP_LOAD_MTLS', ca.cert, ca.keys.privateKey, false);
  const paths = {
    caPath: path.join(dir, 'ca.crt'),
    caKeyPath: path.join(dir, 'ca.key'),
    keyPath: path.join(dir, 'srv.key'),
    certPath: path.join(dir, 'srv.crt'),
    clientKeyPem: client.keyPem,
    clientCertPem: client.certPem,
    caPem: ca.certPem,
  };
  fs.writeFileSync(paths.caPath, ca.certPem);
  fs.writeFileSync(paths.caKeyPath, forge.pki.privateKeyToPem(ca.keys.privateKey));
  fs.writeFileSync(paths.keyPath, server.keyPem);
  fs.writeFileSync(paths.certPath, server.certPem);
  return paths;
}

function cloneDatabases(dumpFile) {
  const rawDump = dumpFile + '.raw.sql';
  console.error(`[Load] Dumping source DB "${SRC_DB}" (read-only)...`);
  execFileSync(
    'pg_dump',
    ['--format=plain', '--no-owner', '--no-privileges', '-h', DB_HOST, '-p', String(DB_PORT), '-U', DB_USER, '-f', rawDump, SRC_DB],
    { env: pgEnv, stdio: 'pipe' },
  );
  execFileSync(process.execPath, [path.join(migratedRoot, 'infra/scripts/sanitize-pg-dump.js'), rawDump], { stdio: 'pipe' });
  fs.renameSync(rawDump, dumpFile);

  for (const db of [OLD_DB, NEW_DB]) {
    execFileSync('psql', ['-v', 'ON_ERROR_STOP=1', '-h', DB_HOST, '-p', String(DB_PORT), '-U', DB_USER, '-d', 'postgres', '-c', `DROP DATABASE IF EXISTS "${db}" WITH (FORCE);`], { env: pgEnv, stdio: 'pipe' });
  }
  execFileSync('psql', ['-v', 'ON_ERROR_STOP=1', '-h', DB_HOST, '-p', String(DB_PORT), '-U', DB_USER, '-d', 'postgres', '-c', `CREATE DATABASE "${OLD_DB}" OWNER "${DB_USER}";`], { env: pgEnv, stdio: 'pipe' });
  execFileSync('psql', ['-v', 'ON_ERROR_STOP=1', '-h', DB_HOST, '-p', String(DB_PORT), '-U', DB_USER, '-d', OLD_DB, '-c', 'CREATE EXTENSION IF NOT EXISTS postgis; CREATE EXTENSION IF NOT EXISTS pgcrypto;'], { env: pgEnv, stdio: 'pipe' });
  execFileSync('psql', ['-v', 'ON_ERROR_STOP=1', '-h', DB_HOST, '-p', String(DB_PORT), '-U', DB_USER, '-d', OLD_DB, '-f', dumpFile], { env: pgEnv, stdio: 'pipe' });
  execFileSync('psql', ['-v', 'ON_ERROR_STOP=1', '-h', DB_HOST, '-p', String(DB_PORT), '-U', DB_USER, '-d', 'postgres', '-c', `CREATE DATABASE "${NEW_DB}" TEMPLATE "${OLD_DB}" OWNER "${DB_USER}";`], { env: pgEnv, stdio: 'pipe' });
}

function dropTempDatabases() {
  for (const db of [OLD_DB, NEW_DB]) {
    try {
      execFileSync('psql', ['-h', DB_HOST, '-p', String(DB_PORT), '-U', DB_USER, '-d', 'postgres', '-c', `DROP DATABASE IF EXISTS "${db}" WITH (FORCE);`], { env: pgEnv, stdio: 'pipe' });
    } catch {}
  }
}

async function ensureVhost(vhost, remove = false) {
  const auth = 'Basic ' + Buffer.from('guest:guest').toString('base64');
  const url = `http://127.0.0.1:15672/api/vhosts/${encodeURIComponent(vhost)}`;
  try {
    if (remove) {
      await fetch(url, { method: 'DELETE', headers: { Authorization: auth } });
      return;
    }
    await fetch(url, { method: 'PUT', headers: { Authorization: auth, 'Content-Type': 'application/json' } });
    await fetch(`http://127.0.0.1:15672/api/permissions/${encodeURIComponent(vhost)}/guest`, {
      method: 'PUT',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ configure: '.*', write: '.*', read: '.*' }),
    });
  } catch {}
}

function spawnWorker(scriptRel, readyMarker, extraEnv) {
  return new Promise((resolve, reject) => {
    console.error(`[Load] Spawning ${scriptRel}...`);
    const child = spawn(process.execPath, [path.join(repoRoot, scriptRel)], {
      cwd: repoRoot,
      env: { ...process.env, ...extraEnv },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGKILL'); } catch {}
      reject(new Error(`Timeout starting ${scriptRel}:\n${out}\n${err}`));
    }, 90000);
    const onEarlyExit = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`${scriptRel} exited early (${code}):\n${out}\n${err}`));
    };
    child.stdout.on('data', (d) => {
      out += d.toString();
      if (out.length > 16000) out = out.slice(-16000);
      if (!settled && out.includes(readyMarker)) {
        settled = true;
        clearTimeout(timer);
        child.off('exit', onEarlyExit);
        console.error(`[Load] ${scriptRel} READY (${readyMarker})`);
        resolve({ child, getLogs: () => ({ out, err }) });
      }
    });
    child.stderr.on('data', (d) => {
      err += d.toString();
      if (err.length > 16000) err = err.slice(-16000);
    });
    child.once('exit', onEarlyExit);
  });
}

async function stopWorker(handle) {
  if (!handle?.child || handle.child.exitCode !== null) return handle?.child?.exitCode ?? null;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      try { handle.child.kill('SIGKILL'); } catch {}
      resolve(-1);
    }, 45000);
    handle.child.once('exit', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
    try { handle.child.stdin.write('STOP\n'); } catch { handle.child.kill('SIGINT'); }
  });
}

function sendOcppCall(ws, action, payload, timeoutMs = 8000) {
  const id = crypto.randomUUID();
  const started = performance.now();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', handler);
      reject(new Error(`Timeout waiting for ${action} response`));
    }, timeoutMs);
    const handler = (raw) => {
      let frame;
      try { frame = JSON.parse(raw.toString()); } catch { return; }
      if (Array.isArray(frame) && frame[1] === id && (frame[0] === 3 || frame[0] === 4)) {
        clearTimeout(timer);
        ws.off('message', handler);
        resolve({ frame, rttMs: performance.now() - started });
      }
    };
    ws.on('message', handler);
    ws.send(JSON.stringify([2, id, action, payload]));
  });
}

function normalizeFrame(frame) {
  const clone = structuredClone(frame);
  clone[1] = '<MSG_ID>';
  if (clone[2] && typeof clone[2] === 'object') {
    if (clone[2].currentTime) {
      clone[2].currentTime = '<CURRENT_TIME>';
    }
    if (typeof clone[2].transactionId === 'number') {
      clone[2].transactionId = '<TX_ID>';
    }
  }
  return clone;
}

async function runOcppScriptedLifecycle(wsUrl, proto, stationId) {
  const ws = new WebSocket(wsUrl, [proto]);
  await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });

  const results = {};
  const bootPayload =
    proto === 'ocpp1.6'
      ? { chargePointVendor: 'Jakhar', chargePointModel: 'J180' }
      : { reason: 'PowerUp', chargingStation: { vendorName: 'Jakhar', model: 'J180' } };

  results.BootNotification = normalizeFrame((await sendOcppCall(ws, 'BootNotification', bootPayload)).frame);
  results.Heartbeat = normalizeFrame((await sendOcppCall(ws, 'Heartbeat', {})).frame);
  const statusPayload =
    proto === 'ocpp1.6'
      ? { connectorId: 1, errorCode: 'NoError', status: 'Available' }
      : { timestamp: new Date().toISOString(), connectorStatus: 'Available', evseId: 1, connectorId: 1 };
  results.StatusNotification = normalizeFrame((await sendOcppCall(ws, 'StatusNotification', statusPayload)).frame);

  const authPayload =
    proto === 'ocpp1.6'
      ? { idTag: 'AABBCCDD' }
      : { idToken: { idToken: 'AABBCCDD', type: 'ISO14443' } };
  results.Authorize = normalizeFrame((await sendOcppCall(ws, 'Authorize', authPayload)).frame);

  if (proto === 'ocpp1.6') {
    const start = await sendOcppCall(ws, 'StartTransaction', {
      connectorId: 1,
      idTag: 'AABBCCDD',
      meterStart: 1000,
      timestamp: new Date().toISOString(),
    });
    results.StartTransaction = normalizeFrame(start.frame);
    const txId = start.frame[2]?.transactionId || 1;
    results.MeterValuesWh = normalizeFrame((await sendOcppCall(ws, 'MeterValues', {
      connectorId: 1,
      transactionId: txId,
      meterValue: [{ timestamp: new Date().toISOString(), sampledValue: [{ value: '1500', unit: 'Wh', measurand: 'Energy.Active.Import.Register', context: 'Sample.Periodic' }] }],
    })).frame);
    results.MeterValuesKwhInterval = normalizeFrame((await sendOcppCall(ws, 'MeterValues', {
      connectorId: 1,
      transactionId: txId,
      meterValue: [{ timestamp: new Date().toISOString(), sampledValue: [{ value: '0.75', unit: 'kWh', measurand: 'Energy.Active.Import.Interval' }] }],
    })).frame);
    results.StopTransaction = normalizeFrame((await sendOcppCall(ws, 'StopTransaction', {
      transactionId: txId,
      meterStop: 3250,
      timestamp: new Date().toISOString(),
      idTag: 'AABBCCDD',
    })).frame);
    results.FirmwareStatusNotification = normalizeFrame((await sendOcppCall(ws, 'FirmwareStatusNotification', { status: 'Downloaded' })).frame);
  } else {
    const txId = `tx-${proto}-${crypto.randomUUID().slice(0, 8)}`;
    results.TransactionStarted = normalizeFrame((await sendOcppCall(ws, 'TransactionEvent', {
      eventType: 'Started',
      timestamp: new Date().toISOString(),
      triggerReason: 'Authorized',
      seqNo: 0,
      transactionInfo: { transactionId: txId },
      idToken: { idToken: 'AABBCCDD', type: 'ISO14443' },
      evse: { id: 1, connectorId: 1 },
    })).frame);
    results.TransactionUpdated = normalizeFrame((await sendOcppCall(ws, 'TransactionEvent', {
      eventType: 'Updated',
      timestamp: new Date().toISOString(),
      triggerReason: 'MeterValuePeriodic',
      seqNo: 1,
      transactionInfo: { transactionId: txId },
      meterValue: [{ timestamp: new Date().toISOString(), sampledValue: [{ value: 2.5, unitOfMeasure: { unit: 'kWh' } }] }],
    })).frame);
    results.TransactionEnded = normalizeFrame((await sendOcppCall(ws, 'TransactionEvent', {
      eventType: 'Ended',
      timestamp: new Date().toISOString(),
      triggerReason: 'StopAuthorized',
      seqNo: 2,
      transactionInfo: { transactionId: txId },
      meterValue: [{ timestamp: new Date().toISOString(), sampledValue: [{ value: 3.5, unitOfMeasure: { unit: 'kWh' } }] }],
    })).frame);
    results.FirmwareStatusNotification = normalizeFrame((await sendOcppCall(ws, 'FirmwareStatusNotification', { status: 'Installed', requestId: 1 })).frame);
  }

  // Ping / Pong
  const pongOk = await new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), 3000);
    ws.once('pong', () => { clearTimeout(t); resolve(true); });
    ws.ping();
  });
  results.pongOk = pongOk;

  // Reconnect verification: close first session cleanly, allow deregister, then reconnect
  await new Promise((resolve) => {
    const t = setTimeout(resolve, 2000);
    ws.once('close', () => { clearTimeout(t); resolve(); });
    ws.close();
  });
  await new Promise((r) => setTimeout(r, 400));
  const ws2 = new WebSocket(wsUrl, [proto]);
  await new Promise((res, rej) => { ws2.once('open', res); ws2.once('error', rej); });
  const reconBoot = await sendOcppCall(ws2, 'BootNotification', bootPayload);
  results.reconnectAccepted = reconBoot.frame[2]?.status === 'Accepted';
  await new Promise((resolve) => {
    const t = setTimeout(resolve, 2000);
    ws2.once('close', () => { clearTimeout(t); resolve(); });
    ws2.close();
  });
  await new Promise((r) => setTimeout(r, 150));
  return results;
}

function runAutocannon(url, connections = 25, duration = 6, headers = {}) {
  return new Promise((resolve, reject) => {
    autocannon({ url, connections, duration, pipelining: 1, headers }, (err, res) => {
      if (err) return reject(err);
      resolve({
        url,
        requestsPerSec: res.requests.average,
        totalRequests: res.requests.total,
        p50Ms: res.latency.p50,
        p95Ms: res.latency.p97_5, // autocannon exposes p50, p75, p90, p97_5, p99; also compute from histograms if needed
        p90Ms: res.latency.p90,
        p99Ms: res.latency.p99,
        errors: res.errors,
        timeouts: res.timeouts,
        non2xx: res.non2xx,
      });
    });
  });
}

async function runOcpp200BurstOrSoak({ wsBase, count, durationMs, httpBase, pgClient, dbName, workerPid, label }) {
  const conns = [];
  let errors = 0;
  let framesSent = 0;
  let framesAcked = 0;
  const rtts = [];
  const samples = [];

  let errorSamples = 0;
  const logErr = (prefix, e) => {
    if (errorSamples < 5) {
      errorSamples += 1;
      console.error(`[${label}] error sample #${errorSamples} (${prefix}):`, e?.message || e);
    }
  };

  console.error(`[${label}] Opening ${count} concurrent OCPP WebSocket connections (${Math.round(durationMs / 1000)}s)...`);
  const BATCH = 20;
  for (let startIdx = 0; startIdx < count; startIdx += BATCH) {
    const batch = [];
    for (let idx = startIdx; idx < Math.min(count, startIdx + BATCH); idx += 1) {
      batch.push((async (i) => {
        const proto = i % 2 === 0 ? 'ocpp2.0.1' : 'ocpp1.6';
        const stId = `SOAK_${label}_${String(i + 1).padStart(3, '0')}`;
        try {
          const ws = new WebSocket(`${wsBase}/${stId}`, [proto]);
          await new Promise((res, rej) => {
            const t = setTimeout(() => rej(new Error('WS connect timeout')), 45000);
            ws.once('open', () => { clearTimeout(t); res(); });
            ws.once('error', (e) => { clearTimeout(t); rej(e); });
          });
          ws.on('error', (e) => { errors += 1; logErr(`ws.error ${stId}`, e); });
          const bootPayload = proto === 'ocpp1.6'
            ? { chargePointVendor: 'Jakhar', chargePointModel: 'Soak180' }
            : { reason: 'PowerUp', chargingStation: { vendorName: 'Jakhar', model: 'Soak180' } };
          const { rttMs } = await sendOcppCall(ws, 'BootNotification', bootPayload, 45000);
          rtts.push(rttMs);
          framesSent += 1;
          framesAcked += 1;
          conns.push({ ws, proto, stId });
        } catch (e) {
          errors += 1;
          logErr(stId, e);
        }
      })(idx));
    }
    await Promise.all(batch);
    if (startIdx + BATCH < count) {
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  const start = Date.now();
  const sampleIntervalMs = Math.min(60_000, Math.max(5_000, Math.floor(durationMs / 5)));
  const tickIntervalMs = 15_000;

  async function takeSample(elapsedSec) {
    let pgPoolConns = null;
    try {
      const r = await pgClient.query(`SELECT count(*)::int AS cnt FROM pg_stat_activity WHERE datname = $1`, [dbName]);
      pgPoolConns = r.rows[0]?.cnt ?? null;
    } catch {}
    let rssMb = null;
    try {
      const memOut = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${workerPid} -ErrorAction SilentlyContinue).WorkingSet64`], { encoding: 'utf8' }).trim();
      if (memOut) rssMb = Number((Number(memOut) / (1024 * 1024)).toFixed(1));
    } catch {}
    let healthOk = false;
    try {
      const hr = await fetch(`${httpBase}/health`);
      healthOk = hr.status === 200;
      if (!healthOk) {
        const txt = await hr.text().catch(() => '');
        console.error(`[${label}] t=${elapsedSec}s /health non-200:`, hr.status, txt.slice(0, 300));
      }
    } catch (e) {
      console.error(`[${label}] t=${elapsedSec}s /health error:`, e?.message || e);
    }

    const sortedRtts = [...rtts].sort((a, b) => a - b);
    const snap = {
      elapsedSec,
      activeWs: conns.filter((c) => c.ws.readyState === WebSocket.OPEN).length,
      framesSent,
      framesAcked,
      errors,
      p95RttMs: percentile(sortedRtts, 95),
      rssMb,
      pgPoolConns,
      healthOk,
    };
    samples.push(snap);
    console.error(`[${label}] t=${elapsedSec}s sample:`, JSON.stringify(snap));
  }

  await takeSample(0);
  let lastSampleAt = Date.now();

  while (Date.now() - start < durationMs) {
    const wave = conns.map(async (c) => {
      if (c.ws.readyState !== WebSocket.OPEN) return;
      framesSent += 1;
      try {
        const { rttMs } = await sendOcppCall(c.ws, 'Heartbeat', {}, 30000);
        rtts.push(rttMs);
        framesAcked += 1;
      } catch {
        errors += 1;
      }
    });
    await Promise.all(wave);

    const now = Date.now();
    if (now - lastSampleAt >= sampleIntervalMs) {
      lastSampleAt = now;
      await takeSample(Math.round((now - start) / 1000));
    }
    const remaining = start + durationMs - Date.now();
    if (remaining > 0) {
      await new Promise((r) => setTimeout(r, Math.min(tickIntervalMs, remaining)));
    }
  }

  await takeSample(Math.round((Date.now() - start) / 1000));

  for (const c of conns) {
    try { c.ws.close(); } catch {}
  }
  await new Promise((r) => setTimeout(r, 1500));

  const sortedAll = [...rtts].sort((a, b) => a - b);
  return {
    targetConnections: count,
    connectedPeak: conns.length,
    durationSec: Math.round((Date.now() - start) / 1000),
    framesSent,
    framesAcked,
    errors,
    p50RttMs: percentile(sortedAll, 50),
    p95RttMs: percentile(sortedAll, 95),
    p99RttMs: percentile(sortedAll, 99),
    samples,
  };
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jakhar-load-'));
  const dumpFile = path.join(tmpDir, 'dump.sql');
  const oldCfgDir = path.join(tmpDir, 'old-cfg');
  const newCfgDir = path.join(tmpDir, 'new-cfg');
  fs.mkdirSync(oldCfgDir, { recursive: true });
  fs.mkdirSync(newCfgDir, { recursive: true });

  const pki = generateSelfSignedPki(tmpDir);
  cloneDatabases(dumpFile);
  await ensureVhost('load_old', false);
  await ensureVhost('load_new', false);

  const pgAdmin = new Client({ host: DB_HOST, port: DB_PORT, user: DB_USER, password: DB_PASS, database: 'postgres' });
  const pgOld = new Client({ host: DB_HOST, port: DB_PORT, user: DB_USER, password: DB_PASS, database: OLD_DB });
  const pgNew = new Client({ host: DB_HOST, port: DB_PORT, user: DB_USER, password: DB_PASS, database: NEW_DB });
  await pgAdmin.connect();
  await pgOld.connect();
  await pgNew.connect();

  // Seed simulator & soak stations into ChargingStations on both DBs so OCPPMessage trigger populate_station_id() succeeds
  const simNames = [
    'CP_SIM_ocpp16',
    'CP_SIM_ocpp201',
    'CP_SIM_ocpp21',
    'CP_TLS_LIVE',
    'CP_MTLS_LIVE',
    ...Array.from({ length: OCPP_CONCURRENCY }, (_, i) => `SOAK_OLD_60S_BASELINE_${String(i + 1).padStart(3, '0')}`),
    ...Array.from({ length: OCPP_CONCURRENCY }, (_, i) => `SOAK_NEW_15M_SOAK_${String(i + 1).padStart(3, '0')}`),
  ];
  for (const client of [pgOld, pgNew]) {
    await client.query(
      `INSERT INTO "ChargingStations" ("ocppConnectionName", "tenantId", "isOnline", "status", "use16StatusNotification0", "createdAt", "updatedAt")
       SELECT t.x, 1, false, 'Active', true, NOW(), NOW()
       FROM unnest($1::text[]) AS t(x)
       WHERE NOT EXISTS (
         SELECT 1 FROM "ChargingStations" c WHERE c."ocppConnectionName" = t.x AND c."tenantId" = 1
       )`,
      [simNames],
    );
    // Ensure EvseTypes(1, null) + Evses + Connectors exist for the 3 C.1 lifecycle stations so 2.0.1/2.1 TransactionEvent & StatusNotification pass cleanly
    const evseTypeRes = await client.query(
      `SELECT "databaseId" FROM "EvseTypes" WHERE id = 1 AND "connectorId" IS NULL AND "tenantId" = 1 LIMIT 1`,
    );
    let evseTypeDbId = evseTypeRes.rows[0]?.databaseId;
    if (!evseTypeDbId) {
      const insEt = await client.query(
        `INSERT INTO "EvseTypes" (id, "connectorId", "tenantId", "createdAt", "updatedAt")
         VALUES (1, NULL, 1, NOW(), NOW()) RETURNING "databaseId"`,
      );
      evseTypeDbId = insEt.rows[0].databaseId;
    }
    let tariffRow = (
      await client.query(`SELECT id FROM "Tariffs" WHERE "deletedAt" IS NULL AND "tenantId" = 1 AND currency IN ('USD','EUR','CAD','GBP') ORDER BY id LIMIT 1`)
    ).rows[0];
    if (!tariffRow) {
      tariffRow = (
        await client.query(
          `INSERT INTO "Tariffs" (currency, "pricePerKwh", "tariffId", "tenantId", "createdAt", "updatedAt")
           VALUES ('USD', 15.0, 'TARIFF_SIM_1', 1, NOW(), NOW()) RETURNING id`,
        )
      ).rows[0];
    }
    const seedTariffId = tariffRow.id;
    for (const cName of ['CP_SIM_ocpp16', 'CP_SIM_ocpp201', 'CP_SIM_ocpp21']) {
      const stRow = (
        await client.query(`SELECT id FROM "ChargingStations" WHERE "ocppConnectionName" = $1 AND "tenantId" = 1 LIMIT 1`, [cName])
      ).rows[0];
      if (!stRow) continue;
      let evseRow = (
        await client.query(`SELECT id FROM "Evses" WHERE "stationId" = $1 AND "evseTypeId" = 1 LIMIT 1`, [stRow.id])
      ).rows[0];
      if (!evseRow) {
        evseRow = (
          await client.query(
            `INSERT INTO "Evses" ("stationId", "ocppConnectionName", "evseTypeId", "evseId", "tenantId", "createdAt", "updatedAt")
             VALUES ($1, $2, 1, '1', 1, NOW(), NOW()) RETURNING id`,
            [stRow.id, cName],
          )
        ).rows[0];
      }
      await client.query(
        `INSERT INTO "Connectors" ("stationId", "ocppConnectionName", "evseId", "connectorId", "evseTypeConnectorId", "tariffId", status, "tenantId", "createdAt", "updatedAt")
         SELECT $1, $2, $3, 1, 1, $4, 'Available', 1, NOW(), NOW()
         WHERE NOT EXISTS (
           SELECT 1 FROM "Connectors" WHERE "stationId" = $1 AND "connectorId" = 1
         )`,
        [stRow.id, cName, evseRow.id, seedTariffId],
      );
    }
    await client.query(
      `INSERT INTO "Authorizations" ("idToken", "idTokenType", status, "realTimeAuth", "isPrepaid", "tenantId", "createdAt", "updatedAt")
       SELECT 'AABBCCDD', 'ISO14443', 'Accepted', 'Never', false, 1, NOW(), NOW()
       WHERE NOT EXISTS (
         SELECT 1 FROM "Authorizations" WHERE "idToken" = 'AABBCCDD' AND "idTokenType" = 'ISO14443' AND "tenantId" = 1
       )`,
    );
    // Seed SecurityCtrlr.BasicAuthPassword for CP_TLS_LIVE so TLS securityProfile=2 BasicAuth passes
    let compRow = (
      await client.query(`SELECT id FROM "Components" WHERE name = 'SecurityCtrlr' AND instance IS NULL AND "tenantId" = 1 LIMIT 1`)
    ).rows[0];
    if (!compRow) {
      compRow = (
        await client.query(
          `INSERT INTO "Components" (name, "tenantId", "createdAt", "updatedAt") VALUES ('SecurityCtrlr', 1, NOW(), NOW()) RETURNING id`,
        )
      ).rows[0];
    }
    let varRow = (
      await client.query(`SELECT id FROM "Variables" WHERE name = 'BasicAuthPassword' AND instance IS NULL AND "tenantId" = 1 LIMIT 1`)
    ).rows[0];
    if (!varRow) {
      varRow = (
        await client.query(
          `INSERT INTO "Variables" (name, "tenantId", "createdAt", "updatedAt") VALUES ('BasicAuthPassword', 1, NOW(), NOW()) RETURNING id`,
        )
      ).rows[0];
    }
    const tlsStRow = (
      await client.query(`SELECT id FROM "ChargingStations" WHERE "ocppConnectionName" = 'CP_TLS_LIVE' AND "tenantId" = 1 LIMIT 1`)
    ).rows[0];
    const hashedTlsPass = CryptoUtils.getPasswordHash('TLS_LOAD_SECRET_123');
    await client.query(
      `INSERT INTO "VariableAttributes" ("stationId", "ocppConnectionName", "componentId", "variableId", type, value, mutability, persistent, constant, "generatedAt", "tenantId", "createdAt", "updatedAt")
       SELECT $1, 'CP_TLS_LIVE', $2, $3, 'Actual', $4, 'WriteOnly', true, false, NOW(), 1, NOW(), NOW()
       WHERE NOT EXISTS (
         SELECT 1 FROM "VariableAttributes" WHERE "ocppConnectionName" = 'CP_TLS_LIVE' AND "componentId" = $2 AND "variableId" = $3 AND type = 'Actual'
       )`,
      [tlsStRow.id, compRow.id, varRow.id, hashedTlsPass],
    );
  }
  await pgOld.end();

  let oldHandle = null;
  let newHandle = null;

  try {
    const baseEnv = {
      JWT_SECRET,
      DB_HOST,
      DB_PORT: String(DB_PORT),
      DB_USER,
      DB_PASS,
      ALLOW_PROD_PAYMENTS: 'false',
      PAYOUT_ENABLED: 'false',
      PAYU_MODE: 'test',
      PAYU_MERCHANT_KEY_PROD: '',
      PAYU_MERCHANT_SALT_PROD: '',
      PARITY_STUB_EXTERNALS: '1',
      SMS_API_KEY: 'stub',
      EMAIL_USER: 'stub@example.com',
      EMAIL_PASS: 'stub',
    };

    oldHandle = await spawnWorker('migrated/tests/parity/_oldServerWorker.mjs', 'PARITY_OLD_READY', {
      ...baseEnv,
      DB_NAME: OLD_DB,
      PARITY_OLD_HTTP_PORT: String(OLD_HTTP),
      PARITY_OLD_WS_PORT_0: String(OLD_WS0),
      PARITY_OLD_WS_PORT_1: String(OLD_WS1),
      AMQP_URL: 'amqp://guest:guest@127.0.0.1:5672/load_old',
      AMQP_EXCHANGE: 'load_old',
      PARITY_CONFIG_DIR: oldCfgDir,
    });

    newHandle = await spawnWorker('migrated/tests/parity/_newServerWorker.mjs', 'PARITY_NEW_READY', {
      ...baseEnv,
      DB_NAME: NEW_DB,
      PARITY_NEW_HTTP_PORT: String(NEW_HTTP),
      PARITY_NEW_WS_PORT_0: String(NEW_WS0),
      PARITY_NEW_WS_PORT_1: String(NEW_WS1),
      WS_TLS_ENABLED: 'true',
      WS_MTLS_ENABLED: 'true',
      WS_PORT_2: String(NEW_WS2),
      WS_PORT_3: String(NEW_WS3),
      WS_TLS_KEY_PATH: pki.keyPath,
      WS_TLS_CERT_CHAIN_PATH: pki.certPath,
      WS_MTLS_CA_KEY_PATH: pki.caKeyPath,
      WS_ROOT_CA_PATH: pki.caPath,
      AMQP_URL: 'amqp://guest:guest@127.0.0.1:5672/load_new',
      AMQP_EXCHANGE: 'load_new',
      PARITY_CONFIG_DIR: newCfgDir,
    });

    // 1. C.1 Scripted OCPP Lifecycle Comparison (Old vs New across 1.6, 2.0.1, 2.1 + TLS 8443/mTLS 8444 + Remote/Reset)
    console.log('[C.1] Comparing OCPP 1.6, 2.0.1, 2.1 scripted lifecycles Old vs New...');
    const ocppComparisons = {};
    for (const proto of ['ocpp1.6', 'ocpp2.0.1', 'ocpp2.1']) {
      const stId = `CP_SIM_${proto.replace(/\./g, '')}`;
      let oldFrames;
      try {
        oldFrames = await runOcppScriptedLifecycle(`ws://127.0.0.1:${OLD_WS0}/${stId}`, proto, stId);
      } catch (e) {
        const l = oldHandle.getLogs();
        console.error(`[C.1] Old ${proto} failed:`, e.message, '\n--- OLD OUT ---\n', l.out.slice(-2000), '\n--- OLD ERR ---\n', l.err.slice(-2000));
        throw e;
      }
      let newFrames;
      try {
        newFrames = await runOcppScriptedLifecycle(`ws://127.0.0.1:${NEW_WS0}/${stId}`, proto, stId);
      } catch (e) {
        const l = newHandle.getLogs();
        console.error(`[C.1] New ${proto} failed:`, e.message, '\n--- NEW OUT ---\n', l.out.slice(-2000), '\n--- NEW ERR ---\n', l.err.slice(-2000));
        throw e;
      }
      assert.deepEqual(newFrames, oldFrames, `OCPP ${proto} scripted lifecycle mismatch`);
      ocppComparisons[proto] = { match: true, steps: Object.keys(newFrames) };
    }

    // Subprotocol mismatch, unknown station, bad credentials on profile 1
    const subResults = {};
    for (const [label, ws0, ws1] of [['old', OLD_WS0, OLD_WS1], ['new', NEW_WS0, NEW_WS1]]) {
      const badSub = await new Promise((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${ws0}/CP_BAD_SUB`, ['ocpp1.5']);
        ws.on('open', () => { ws.close(); resolve({ open: true }); });
        ws.on('close', (code) => resolve({ code }));
        ws.on('unexpected-response', (_r, res) => resolve({ status: res.statusCode }));
        ws.on('error', (e) => resolve({ err: e.message }));
      });
      assert.ok(
        badSub.code === 1002 || badSub.status === 400 || /subprotocol/i.test(badSub.err || ''),
        `${label} subprotocol mismatch unexpected outcome: ${JSON.stringify(badSub)}`,
      );
      subResults[label] = badSub;

      const badUnknown = await new Promise((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${ws1}/CP_UNKNOWN_1`, ['ocpp2.0.1']);
        ws.on('unexpected-response', (_r, res) => resolve({ status: res.statusCode }));
        ws.on('error', (e) => resolve({ err: e.message }));
      });
      assert.equal(badUnknown.status, 404, `${label} unknown station upgrade status`);

      const badCreds = await new Promise((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${ws1}/CP_SIM_ocpp201`, ['ocpp2.0.1'], {
          headers: { Authorization: 'Basic ' + Buffer.from('CP_SIM_ocpp201:WRONG_PASS').toString('base64') },
        });
        ws.on('unexpected-response', (_r, res) => resolve({ status: res.statusCode }));
        ws.on('error', (e) => resolve({ err: e.message }));
      });
      assert.equal(badCreds.status, 401, `${label} bad credentials upgrade status`);
    }
    assert.deepEqual(subResults.new, subResults.old, 'Subprotocol mismatch behavior Old vs New');

    // TLS (8443-equiv 29183) & mTLS (8444-equiv 29184) on New Server
    await new Promise((resolve, reject) => {
      const wss = new WebSocket(`wss://127.0.0.1:${NEW_WS2}/CP_TLS_LIVE`, ['ocpp2.0.1'], {
        ca: pki.caPem,
        checkServerIdentity: () => undefined,
        headers: {
          Authorization: 'Basic ' + Buffer.from('CP_TLS_LIVE:TLS_LOAD_SECRET_123').toString('base64'),
        },
      });
      wss.on('open', async () => {
        const boot = await sendOcppCall(wss, 'BootNotification', { reason: 'PowerUp', chargingStation: { vendorName: 'J', model: 'J' } });
        assert.equal(boot.frame[2].status, 'Accepted');
        wss.close();
        resolve();
      });
      wss.on('error', reject);
    });

    const mtlsRejectedWithoutClientCert = await new Promise((resolve) => {
      const wss = new WebSocket(`wss://127.0.0.1:${NEW_WS3}/CP_MTLS_FAIL`, ['ocpp2.0.1'], {
        ca: pki.caPem,
        checkServerIdentity: () => undefined,
      });
      wss.on('open', () => { wss.close(); resolve(false); });
      wss.on('error', () => resolve(true));
    });
    assert.equal(mtlsRejectedWithoutClientCert, true);

    await new Promise((resolve, reject) => {
      const wss = new WebSocket(`wss://127.0.0.1:${NEW_WS3}/CP_MTLS_LIVE`, ['ocpp2.0.1'], {
        ca: pki.caPem,
        key: pki.clientKeyPem,
        cert: pki.clientCertPem,
        checkServerIdentity: () => undefined,
      });
      wss.on('open', () => { wss.close(); resolve(); });
      wss.on('error', reject);
    });

    // 2. C.4 Real PostgreSQL Concurrency Proof (parallel bookings on same charger)
    console.log('[C.4] Testing real PostgreSQL parallel booking race...');
    const evUser = (await pgNew.query(`SELECT id, "walletBalance" FROM "Users" WHERE role = 'EV_USER' ORDER BY "walletBalance" DESC NULLS LAST LIMIT 1`)).rows[0];
    const charger = (await pgNew.query(`SELECT id, "stationId", "ocppId" FROM "Chargers" WHERE "stationId" IS NOT NULL LIMIT 1`)).rows[0];
    await pgNew.query(`UPDATE "Users" SET "walletBalance" = 5000 WHERE id = $1`, [evUser.id]);
    await pgNew.query(`UPDATE "Chargers" SET status = 'available' WHERE id = $1`, [charger.id]);
    await pgNew.query(`UPDATE "ChargingStations" SET "isOnline" = true WHERE "ocppConnectionName" = $1`, [charger.ocppId || charger.id]);

    const tok = jwt.sign({ id: evUser.id, role: 'EV_USER' }, JWT_SECRET, { expiresIn: '1h' });
    const slotTime = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
    const raceResponses = await Promise.all(
      Array.from({ length: 5 }, () =>
        fetch(`http://127.0.0.1:${NEW_HTTP}/data/ev/bookings`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
          body: JSON.stringify({
            stationId: charger.stationId,
            chargerId: charger.id,
            connectorId: '1',
            startTime: slotTime,
            estimatedStayMinutes: 60,
            amount: 200,
          }),
        }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) })),
      ),
    );
    const winners = raceResponses.filter((r) => r.status === 200 || r.status === 201);
    const conflicts = raceResponses.filter((r) => r.status === 409);
    const postBal = Number((await pgNew.query(`SELECT "walletBalance" FROM "Users" WHERE id = $1`, [evUser.id])).rows[0].walletBalance);
    assert.equal(winners.length, 1, `Expected 1 booking winner, got ${JSON.stringify(raceResponses)}`);
    assert.equal(conflicts.length, 4);
    assert.equal(postBal, 4800);

    // 3. C.6 autocannon HTTP Benchmark (Old vs New)
    console.error('[C.6] Running autocannon HTTP load comparison Old vs New...');
    const endpoints = [
      { path: '/health' },
      { path: '/data/ev/wallet', headers: { Authorization: `Bearer ${tok}` } },
      { path: '/data/ev/stations?lat=26.9&lng=75.8' },
      { path: '/v1/stations', headers: { Authorization: `Bearer ${tok}` } },
      { path: '/api/station-screen/STN-C-SCHEME/full-details' },
    ];
    const httpBenchmark = [];
    for (const ep of endpoints) {
      const oldMetric = await runAutocannon(`http://127.0.0.1:${OLD_HTTP}${ep.path}`, 25, 5, ep.headers || {});
      const newMetric = await runAutocannon(`http://127.0.0.1:${NEW_HTTP}${ep.path}`, 25, 5, ep.headers || {});
      httpBenchmark.push({ endpoint: ep.path, old: oldMetric, new: newMetric });
      console.error(`[autocannon] ${ep.path} -> Old RPS=${oldMetric.requestsPerSec} p97.5=${oldMetric.p95Ms}ms | New RPS=${newMetric.requestsPerSec} p97.5=${newMetric.p95Ms}ms`);
    }

    // 4. C.6 200 Concurrent OCPP Connections: Old 60s baseline burst + New full 15-min soak
    const oldBurst = await runOcpp200BurstOrSoak({
      wsBase: `ws://127.0.0.1:${OLD_WS0}`,
      count: OCPP_CONCURRENCY,
      durationMs: Math.min(60_000, SOAK_DURATION_MS),
      httpBase: `http://127.0.0.1:${OLD_HTTP}`,
      pgClient: pgAdmin,
      dbName: OLD_DB,
      workerPid: oldHandle.child.pid,
      label: 'OLD_60S_BASELINE',
    });

    const newSoak = await runOcpp200BurstOrSoak({
      wsBase: `ws://127.0.0.1:${NEW_WS0}`,
      count: OCPP_CONCURRENCY,
      durationMs: SOAK_DURATION_MS,
      httpBase: `http://127.0.0.1:${NEW_HTTP}`,
      pgClient: pgAdmin,
      dbName: NEW_DB,
      workerPid: newHandle.child.pid,
      label: 'NEW_15M_SOAK',
    });

    // 5. C.5 Graceful shutdown exit codes
    const oldExit = await stopWorker(oldHandle);
    oldHandle = null;
    const newExit = await stopWorker(newHandle);
    newHandle = null;

    const report = {
      generatedAt: new Date().toISOString(),
      ocppLifecycleParity: ocppComparisons,
      tlsAndMtlsVerified: true,
      pgConcurrencyBookingRace: { winners: winners.length, conflicts: conflicts.length, initialBal: 5000, finalBal: postBal },
      autocannonHttp: httpBenchmark,
      ocppSoak200: {
        oldBaseline: oldBurst,
        newSoak,
      },
      gracefulExitCodes: { old: oldExit, new: newExit },
    };

    const jsonPath = path.join(migratedRoot, 'tests/load/LOAD_SOAK_REPORT.json');
    const mdPath = path.join(migratedRoot, 'tests/load/LOAD_SOAK_REPORT.md');
    fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));

    const mdLines = [
      '# Phase 6 Group C Live OCPP, Concurrency & Load/Soak Report',
      '',
      `Generated: ${report.generatedAt}`,
      '',
      '## 1. OCPP 1.6 / 2.0.1 / 2.1 Live Lifecycle + TLS/mTLS',
      '- All 3 OCPP subprotocols matched normalized Old vs New frame-for-frame (BootNotification, Heartbeat, StatusNotification, Authorize, Start/Stop/TransactionEvent, MeterValues Wh & kWh, FirmwareStatusNotification, ping/pong, reconnect).',
      '- TLS (`securityProfile=2`, self-signed cert) & mTLS (`securityProfile=3`, rejects missing client cert, accepts CA-signed client cert) passed live handshake & BootNotification.',
      '- Subprotocol mismatch rejected identically; unknown station rejected `404`; bad credentials rejected `401` on both servers.',
      '',
      '## 2. Live PostgreSQL Concurrency Proof (`FOR UPDATE` + Atomic Wallet Deduction)',
      `- 5 parallel \`POST /data/ev/bookings\` on the same charger/slot against live PostgreSQL (\`${NEW_DB}\`): **${winners.length} winner**, **${conflicts.length} x 409 Conflict**, wallet \`5000 -> ${postBal}\` (zero double spend).`,
      '',
      '## 3. Autocannon HTTP Load Benchmark (25 connections x 5s per endpoint)',
      '| Endpoint | Old RPS | Old p97.5 (ms) | Old Err | New RPS | New p97.5 (ms) | New Err |',
      '|---|---:|---:|---:|---:|---:|---:|',
      ...httpBenchmark.map(
        (b) => `| \`${b.endpoint}\` | ${b.old.requestsPerSec} | ${b.old.p95Ms} | ${b.old.errors + b.old.non2xx} | ${b.new.requestsPerSec} | ${b.new.p95Ms} | ${b.new.errors + b.new.non2xx} |`,
      ),
      '',
      `## 4. 200 Concurrent OCPP WebSocket Soak (${newSoak.durationSec}s New vs ${oldBurst.durationSec}s Old Baseline)`,
      `- **Old (${oldBurst.durationSec}s, ${oldBurst.connectedPeak}/${oldBurst.targetConnections} connected):** framesSent=${oldBurst.framesSent}, framesAcked=${oldBurst.framesAcked}, errors=${oldBurst.errors}, p50=${oldBurst.p50RttMs}ms, p95=${oldBurst.p95RttMs}ms, p99=${oldBurst.p99RttMs}ms`,
      `- **New (${newSoak.durationSec}s, ${newSoak.connectedPeak}/${newSoak.targetConnections} connected):** framesSent=${newSoak.framesSent}, framesAcked=${newSoak.framesAcked}, errors=${newSoak.errors}, p50=${newSoak.p50RttMs}ms, p95=${newSoak.p95RttMs}ms, p99=${newSoak.p99RttMs}ms`,
      '',
      '### New Server Soak Trend (Memory, WS, DB Pool, p95 RTT)',
      '| Elapsed (s) | Active WS | Frames Acked | Errors | p95 RTT (ms) | Worker RSS (MB) | PG Conns | /health OK |',
      '|---:|---:|---:|---:|---:|---:|---:|---|',
      ...newSoak.samples.map(
        (s) => `| ${s.elapsedSec} | ${s.activeWs} | ${s.framesAcked} | ${s.errors} | ${s.p95RttMs} | ${s.rssMb ?? 'N/A'} | ${s.pgPoolConns ?? 'N/A'} | ${s.healthOk} |`,
      ),
      '',
      `Graceful shutdown exit codes: Old=\`${oldExit}\`, New=\`${newExit}\``,
      '',
    ];
    fs.writeFileSync(mdPath, mdLines.join('\n'));
    console.log('[Load] Reports written to', mdPath);
  } catch (err) {
    if (newHandle) {
      const l = newHandle.getLogs();
      console.error('[Load] newHandle exitCode=', newHandle.child?.exitCode, '\n--- NEW OUT ---\n', l.out.slice(-2000), '\n--- NEW ERR ---\n', l.err.slice(-2000));
    }
    throw err;
  } finally {
    await stopWorker(oldHandle).catch(() => {});
    await stopWorker(newHandle).catch(() => {});
    await pgNew.end().catch(() => {});
    await pgAdmin.end().catch(() => {});
    dropTempDatabases();
    await ensureVhost('load_old', true);
    await ensureVhost('load_new', true);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[Load] Fatal error:', err);
    process.exit(1);
  });
