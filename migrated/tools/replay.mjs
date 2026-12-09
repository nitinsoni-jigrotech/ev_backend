#!/usr/bin/env node
/**
 * Deterministic Record-and-Replay Diff Runner for Migrated Express Server.
 *
 * Replays an NDJSON traffic recording (from record-old-proxy.mjs or Old server)
 * against a fresh clone of the real-data DB (jakhar_ev_new) running the New server
 * (or against --url), tracks __TOKEN_*__ placeholders & Idempotency-Key mappings
 * across requests, diffs status + relevant headers + full body (ignoring only
 * timestamps, volatile IDs and tokens), and outputs migrated/REPLAY_REPORT.md.
 *
 * Never mutates jakhar_ev_new or citrine.
 *
 * Usage:
 *   node tools/replay.mjs --file recordings/old-2026-12-09.ndjson
 *   node tools/replay.mjs --file recordings/old-2026-12-09.ndjson --url http://127.0.0.1:8080
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migratedRoot = path.resolve(__dirname, '..');

const {
  resolveDbConnection,
  cloneTempDatabase,
  dropTempDatabase,
  setupTempRabbitVhost,
  cleanupTempRabbitVhost,
} = await import(pathToFileURL(path.join(__dirname, 'cloneTempDb.mjs')).href);

const TOKEN_PLACEHOLDER_RE = /__TOKEN_[0-9a-f]{12}__/g;
const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VOLATILE_KEY_SET = new Set([
  'createdat',
  'updatedat',
  'expiresat',
  'issuedat',
  'timestamp',
  'ts',
  'requestid',
  'traceid',
  'correlationid',
  'latencyms',
  'expiresin',
  'expiresinseconds',
  'token',
  'accesstoken',
  'refreshtoken',
  'setuptoken',
  'temptoken',
  'biometrictoken',
  'jti',
  'sessionid',
  'otpid',
  'id',
  'txnid',
]);

function parseArgs(argv) {
  const opts = {
    file: null,
    url: null,
    sourceDb: null,
    report: path.join(migratedRoot, 'REPLAY_REPORT.md'),
    port: 28090,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--file' && argv[i + 1]) opts.file = argv[++i];
    else if (arg === '--url' && argv[i + 1]) opts.url = argv[++i];
    else if (arg === '--source-db' && argv[i + 1]) opts.sourceDb = argv[++i];
    else if (arg === '--report' && argv[i + 1]) opts.report = argv[++i];
    else if (arg === '--port' && argv[i + 1]) opts.port = Number(argv[++i]);
  }
  return opts;
}

export function findLatestRecording(recordingsDir = path.join(migratedRoot, 'recordings')) {
  if (!fs.existsSync(recordingsDir)) return null;
  const files = fs
    .readdirSync(recordingsDir)
    .filter((f) => f.endsWith('.ndjson'))
    .map((f) => ({
      full: path.join(recordingsDir, f),
      mtime: fs.statSync(path.join(recordingsDir, f)).mtimeMs,
    }))
    .sort((a, b) => b.mtime - a.mtime);
  return files[0]?.full || null;
}

export function loadNdjson(filePath) {
  const abs = path.isAbsolute(filePath) ? filePath : path.resolve(migratedRoot, filePath);
  const raw = fs.readFileSync(abs, 'utf8');
  return raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line, idx) => {
      try {
        return JSON.parse(line);
      } catch (err) {
        throw new Error(`Invalid JSON on line ${idx + 1} of ${abs}: ${err.message}`);
      }
    });
}

export function substitutePlaceholders(value, tokenMap) {
  if (typeof value === 'string') {
    return value.replace(TOKEN_PLACEHOLDER_RE, (m) => tokenMap.get(m) || m);
  }
  if (Array.isArray(value)) {
    return value.map((item) => substitutePlaceholders(item, tokenMap));
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = substitutePlaceholders(v, tokenMap);
    }
    return out;
  }
  return value;
}

export function captureTokenMappings(recordedVal, liveVal, tokenMap) {
  if (typeof recordedVal === 'string' && typeof liveVal === 'string') {
    if (/^__TOKEN_[0-9a-f]{12}__$/.test(recordedVal) && liveVal && !liveVal.startsWith('__TOKEN_')) {
      tokenMap.set(recordedVal, liveVal);
    }
    return;
  }
  if (Array.isArray(recordedVal) && Array.isArray(liveVal)) {
    const len = Math.min(recordedVal.length, liveVal.length);
    for (let i = 0; i < len; i++) {
      captureTokenMappings(recordedVal[i], liveVal[i], tokenMap);
    }
    return;
  }
  if (recordedVal && liveVal && typeof recordedVal === 'object' && typeof liveVal === 'object') {
    for (const key of Object.keys(recordedVal)) {
      if (Object.prototype.hasOwnProperty.call(liveVal, key)) {
        captureTokenMappings(recordedVal[key], liveVal[key], tokenMap);
      }
    }
  }
}

export function normalizeValue(val, key = '') {
  if (val === null || val === undefined) return val;
  const lowerKey = String(key || '').toLowerCase();
  if (typeof val === 'string') {
    if (/^__TOKEN_[0-9a-f]{12}__$/.test(val) || VOLATILE_KEY_SET.has(lowerKey) && val.length > 0) {
      if (lowerKey === 'id' || VOLATILE_KEY_SET.has(lowerKey)) return '__VOLATILE__';
    }
    if (ISO_TS_RE.test(val)) return '__TIMESTAMP__';
    if (UUID_RE.test(val)) return '__UUID__';
    if (/^eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\./.test(val)) return '__JWT__';
    return val.replace(TOKEN_PLACEHOLDER_RE, '__JWT__');
  }
  if (typeof val === 'number') {
    if (VOLATILE_KEY_SET.has(lowerKey)) return '__VOLATILE_NUM__';
    return val;
  }
  if (Array.isArray(val)) {
    return val.map((v) => normalizeValue(v, key));
  }
  if (typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val).sort()) {
      out[k] = normalizeValue(val[k], k);
    }
    return out;
  }
  return val;
}

export function diffValues(expected, actual, currentPath = '$') {
  const diffs = [];
  if (expected === actual) return diffs;
  if (typeof expected !== typeof actual || (expected === null) !== (actual === null) || Array.isArray(expected) !== Array.isArray(actual)) {
    diffs.push({ path: currentPath, expected, actual });
    return diffs;
  }
  if (Array.isArray(expected)) {
    if (expected.length !== actual.length) {
      diffs.push({ path: `${currentPath}.length`, expected: expected.length, actual: actual.length });
    }
    const len = Math.min(expected.length, actual.length);
    for (let i = 0; i < len; i++) {
      diffs.push(...diffValues(expected[i], actual[i], `${currentPath}[${i}]`));
      if (diffs.length >= 25) break;
    }
    return diffs;
  }
  if (expected && typeof expected === 'object') {
    const allKeys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
    for (const k of allKeys) {
      if (!Object.prototype.hasOwnProperty.call(expected, k)) {
        diffs.push({ path: `${currentPath}.${k}`, expected: '<missing>', actual: actual[k] });
      } else if (!Object.prototype.hasOwnProperty.call(actual, k)) {
        diffs.push({ path: `${currentPath}.${k}`, expected: expected[k], actual: '<missing>' });
      } else {
        diffs.push(...diffValues(expected[k], actual[k], `${currentPath}.${k}`));
      }
      if (diffs.length >= 25) break;
    }
    return diffs;
  }
  diffs.push({ path: currentPath, expected, actual });
  return diffs;
}

function normalizeHeaderValue(name, val) {
  if (val === undefined || val === null) return null;
  const s = Array.isArray(val) ? val.join(', ') : String(val);
  if (name === 'content-type') return s.split(';')[0].trim().toLowerCase();
  return s.trim();
}

export function compareRecordedEntry(entry, liveRes) {
  const issues = [];
  if (entry.status !== liveRes.status) {
    issues.push({ kind: 'status', expected: entry.status, actual: liveRes.status });
  }

  for (const hdr of ['content-type', 'location', 'cache-control']) {
    const expH = normalizeHeaderValue(hdr, entry.responseHeaders?.[hdr]);
    const actH = normalizeHeaderValue(hdr, liveRes.headers?.[hdr]);
    if (expH && expH !== actH) {
      issues.push({ kind: `header:${hdr}`, expected: expH, actual: actH });
    }
  }

  const normExp = normalizeValue(entry.responseBody ?? null);
  const normAct = normalizeValue(liveRes.body ?? null);
  const bodyDiffs = diffValues(normExp, normAct);
  for (const d of bodyDiffs) {
    issues.push({ kind: 'body', ...d });
  }

  return {
    matched: issues.length === 0,
    issues,
  };
}

export async function replayRecording({
  entries,
  baseUrl,
  fetchImpl = fetch,
}) {
  const tokenMap = new Map();
  const idempotencyMap = new Map();
  const runSalt = crypto.randomBytes(4).toString('hex');
  const results = [];

  for (let idx = 0; idx < entries.length; idx++) {
    const entry = entries[idx];
    const reqHeaders = {};
    for (const [k, v] of Object.entries(entry.headers || {})) {
      const lower = k.toLowerCase();
      if (['host', 'content-length', 'connection', 'accept-encoding'].includes(lower)) continue;
      if (v === '[REDACTED]') continue;
      if (lower === 'idempotency-key' || lower === 'x-idempotency-key') {
        const keyStr = String(v);
        if (!idempotencyMap.has(keyStr)) {
          idempotencyMap.set(keyStr, `replay-${runSalt}-${idx}-${crypto.randomUUID().slice(0, 8)}`);
        }
        reqHeaders[k] = idempotencyMap.get(keyStr);
        continue;
      }
      reqHeaders[k] = substitutePlaceholders(String(v), tokenMap);
    }

    const method = String(entry.method || 'GET').toUpperCase();
    let reqBody;
    if (method !== 'GET' && method !== 'HEAD' && entry.body !== null && entry.body !== undefined) {
      if (entry.body === '[MULTIPART_OMITTED]') {
        results.push({
          index: idx + 1,
          method,
          url: entry.url,
          skipped: true,
          reason: 'multipart upload payload omitted during recording',
          matched: true,
          issues: [],
        });
        continue;
      }
      const substituted = substitutePlaceholders(entry.body, tokenMap);
      if (typeof substituted === 'string') {
        reqBody = substituted;
      } else {
        reqBody = JSON.stringify(substituted);
        if (!Object.keys(reqHeaders).some((h) => h.toLowerCase() === 'content-type')) {
          reqHeaders['content-type'] = 'application/json';
        }
      }
    }

    const targetUrl = new URL(entry.url, baseUrl).toString();
    const t0 = Date.now();
    const res = await fetchImpl(targetUrl, {
      method,
      headers: reqHeaders,
      body: reqBody,
      redirect: 'manual',
    });
    const latencyMs = Date.now() - t0;

    const rawText = await res.text();
    let parsedBody = rawText;
    try {
      parsedBody = rawText ? JSON.parse(rawText) : null;
    } catch {
      // keep raw text
    }

    const liveHeaders = {};
    res.headers.forEach((val, key) => {
      liveHeaders[key.toLowerCase()] = val;
    });

    captureTokenMappings(entry.responseBody, parsedBody, tokenMap);

    const cmp = compareRecordedEntry(entry, {
      status: res.status,
      headers: liveHeaders,
      body: parsedBody,
    });

    results.push({
      index: idx + 1,
      method,
      url: entry.url,
      expectedStatus: entry.status,
      actualStatus: res.status,
      latencyMs,
      skipped: false,
      matched: cmp.matched,
      issues: cmp.issues,
    });
  }

  const executed = results.filter((r) => !r.skipped);
  const matched = executed.filter((r) => r.matched).length;
  return {
    total: results.length,
    executed: executed.length,
    skipped: results.length - executed.length,
    matched,
    mismatched: executed.length - matched,
    results,
  };
}

export function formatReplayReport(summary, meta = {}) {
  const lines = [
    '# Replay Report (`REPLAY_REPORT.md`)',
    '',
    `- **Generated at:** ${new Date().toISOString()}`,
    `- **Recording file:** \`${meta.recordingFile || 'N/A'}\``,
    `- **Target URL:** \`${meta.baseUrl || 'N/A'}\``,
    `- **Total entries:** ${summary.total}`,
    `- **Executed:** ${summary.executed} | **Skipped (multipart):** ${summary.skipped}`,
    `- **Matched:** ${summary.matched} | **Mismatched:** ${summary.mismatched}`,
    '',
    '## Per-Request Results',
    '',
    '| # | Method | URL | Old Status | New Status | Result | Notes |',
    '|---|--------|-----|------------|------------|--------|-------|',
  ];

  for (const r of summary.results) {
    const statusText = r.skipped ? 'SKIPPED' : (r.matched ? 'PASS' : 'DIFF');
    const notes = r.skipped
      ? r.reason
      : r.issues.slice(0, 3).map((i) => `${i.kind}${i.path ? `(${i.path})` : ''}`).join('; ') || 'ok';
    lines.push(`| ${r.index} | ${r.method} | \`${r.url}\` | ${r.expectedStatus ?? '-'} | ${r.actualStatus ?? '-'} | ${statusText} | ${notes.replace(/\|/g, '\\|')} |`);
  }

  const diffs = summary.results.filter((r) => !r.matched && !r.skipped);
  if (diffs.length > 0) {
    lines.push('', '## Detailed Mismatches', '');
    for (const r of diffs) {
      lines.push(`### #${r.index} \`${r.method} ${r.url}\``, '');
      for (const i of r.issues) {
        lines.push(`- **${i.kind}**${i.path ? ` at \`${i.path}\`` : ''}: expected \`${JSON.stringify(i.expected)}\`, actual \`${JSON.stringify(i.actual)}\``);
      }
      lines.push('');
    }
  }

  return lines.join('\n') + '\n';
}

async function spawnNewWorker({ tempDb, httpPort, ws0Port, ws1Port, amqpUrl, exchange, env }) {
  const workerPath = path.join(migratedRoot, 'tests/parity/_newServerWorker.mjs');
  const child = spawn(process.execPath, [workerPath], {
    cwd: migratedRoot,
    env: {
      ...env,
      DB_NAME: tempDb,
      PARITY_NEW_HTTP_PORT: String(httpPort),
      PARITY_NEW_WS_PORT_0: String(ws0Port),
      PARITY_NEW_WS_PORT_1: String(ws1Port),
      AMQP_URL: amqpUrl,
      AMQP_EXCHANGE: exchange,
      SAFE_TEST_MODE: 'true',
      TRAFFIC_RECORD: 'false',
      PARITY_CONFIG_DIR: path.join(migratedRoot, 'tests/parity/.tmp-replay-new-cfg'),
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('Timed out waiting for New server worker to become ready'));
    }, 60000);
    child.stdout.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      if (text.includes('PARITY_NEW_READY')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    child.stderr.on('data', (c) => process.stderr.write(`[new-worker-err] ${c.toString('utf8')}`));
    child.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`New server worker exited prematurely with code ${code}`));
    });
  });

  return child;
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isCli) {
  const opts = parseArgs(process.argv.slice(2));
  const recFile = opts.file || findLatestRecording();
  if (!recFile) {
    console.error('No recording file specified (--file) and none found in migrated/recordings/.');
    process.exit(1);
  }
  const entries = loadNdjson(recFile);
  if (entries.length === 0) {
    console.error(`Recording file "${recFile}" contains 0 entries.`);
    process.exit(1);
  }

  let tempDb = null;
  let rabbitVhost = null;
  let newWorker = null;
  const dbCfg = resolveDbConnection();

  try {
    let baseUrl = opts.url;
    if (!baseUrl) {
      const suffix = String(Date.now()).slice(-8);
      tempDb = `jakhar_replay_${suffix}`;
      rabbitVhost = `replay_${suffix}`;
      console.log(`[replay] Cloning temp DB "${tempDb}" from "${opts.sourceDb || dbCfg.sourceDb}"...`);
      cloneTempDatabase({ tempDb, sourceDb: opts.sourceDb || dbCfg.sourceDb, ...dbCfg });
      const amqpUrl = await setupTempRabbitVhost(dbCfg.amqpUrl, rabbitVhost);
      newWorker = await spawnNewWorker({
        tempDb,
        httpPort: opts.port,
        ws0Port: opts.port + 1,
        ws1Port: opts.port + 2,
        amqpUrl,
        exchange: rabbitVhost,
        env: dbCfg.merged,
      });
      baseUrl = `http://127.0.0.1:${opts.port}`;
    }

    const summary = await replayRecording({ entries, baseUrl });
    const reportMd = formatReplayReport(summary, { recordingFile: recFile, baseUrl });
    fs.writeFileSync(opts.report, reportMd, 'utf8');
    console.log(`[replay] Done: ${summary.matched}/${summary.executed} matched (${summary.mismatched} mismatched, ${summary.skipped} skipped).`);
    console.log(`[replay] Report written to ${opts.report}`);
    if (summary.mismatched > 0) process.exitCode = 1;
  } finally {
    if (newWorker) {
      try {
        newWorker.stdin.write('STOP\n');
        await new Promise((r) => setTimeout(r, 1000));
        if (!newWorker.killed) newWorker.kill();
      } catch {
        // ignore
      }
    }
    if (tempDb) dropTempDatabase({ tempDb, ...dbCfg });
    if (rabbitVhost) await cleanupTempRabbitVhost(dbCfg.amqpUrl, rabbitVhost);
  }
}
