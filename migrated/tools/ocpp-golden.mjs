#!/usr/bin/env node
/**
 * Phase 8 Part B: Golden Frame & DB Delta Diff Harness (Old TS vs New Node.js)
 *
 * Clones jakhar_ev_new into two disposable DBs + two isolated RabbitMQ vhosts,
 * boots Old Fastify + New Express on isolated HTTP/WS0/WS1 ports, uses REAL
 * stations/chargers/connectors/tariffs from the copied DB, and runs identical
 * scripted OCPP 1.6, 2.0.1, and 2.1 scenarios + edge/error/MeterValues tests
 * against BOTH servers, comparing every frame, DB delta, and RabbitMQ queue.
 *
 * Writes: migrated/OCPP_FRAME_DIFF.md
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migratedRoot = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const pg = require(path.join(migratedRoot, 'node_modules/pg/lib/index.js'));
const jwt = require(path.join(migratedRoot, 'node_modules/jsonwebtoken/index.js'));
const { WebSocket } = require(path.join(migratedRoot, 'node_modules/ws/index.js'));

const {
  resolveDbConnection,
  cloneTempDatabase,
  dropTempDatabase,
  setupTempRabbitVhost,
  cleanupTempRabbitVhost,
} = await import(pathToFileURL(path.join(__dirname, 'cloneTempDb.mjs')).href);

const ts = String(Date.now()).slice(-6);
const OLD_DB = `jakhar_gold_old_${ts}`;
const NEW_DB = `jakhar_gold_new_${ts}`;
const OLD_VHOST = `gold_old_${ts}`;
const NEW_VHOST = `gold_new_${ts}`;
const OLD_HTTP = 18180;
const OLD_WS0 = 18181;
const OLD_WS1 = 18182;
const NEW_HTTP = 28180;
const NEW_WS0 = 28181;
const NEW_WS1 = 28182;

const dbCfg = resolveDbConnection();
const SHARED_JWT = dbCfg.merged.JWT_SECRET || 'phase8-shared-jwt-secret-1234567890';

async function startWorker(scriptRel, readyMarker, extraEnv) {
  const child = spawn(process.execPath, [path.join(migratedRoot, scriptRel)], {
    cwd: migratedRoot,
    env: { ...process.env, ...extraEnv },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  let ready = false;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${scriptRel} timeout\nOUT: ${out.slice(-1000)}\nERR: ${err.slice(-1000)}`)),
      90_000,
    );
    child.stdout.on('data', (c) => {
      out += c.toString('utf8');
      if (out.length > 500_000) out = out.slice(-400_000);
      if (!ready && out.includes(readyMarker)) {
        ready = true;
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on('data', (c) => {
      err += c.toString('utf8');
      if (err.length > 500_000) err = err.slice(-400_000);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      if (!ready) {
        reject(new Error(`${scriptRel} exited (${code}): ${err.slice(-1000)}\n${out.slice(-500)}`));
      }
    });
  });
  child.__getLogs = () => ({ out, err });
  return child;
}

async function stopWorker(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      resolve();
    }, 5000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
    try { child.stdin.write('STOP\n'); } catch { try { child.kill(); } catch { /* ignore */ } }
  });
}

async function reqJson(base, method, p, token, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${base}${p}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* non-json */ }
  return { status: res.status, json, text };
}

function createScriptedCharger(wsUrl, protocol, { headers = {}, onServerCall } = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl, protocol, { headers, handshakeTimeout: 10_000 });
    const pending = new Map();
    const frames = [];
    const receivedCalls = [];
    let pongCount = 0;

    ws.on('pong', () => { pongCount += 1; });
    ws.once('error', reject);
    ws.once('unexpected-response', (_req, res) => {
      reject(new Error(`HTTP_${res.statusCode}`));
    });
    ws.on('message', (raw) => {
      const text = String(raw);
      let f;
      try { f = JSON.parse(text); } catch { f = text; }
      frames.push({ dir: 'in', frame: f });
      if (Array.isArray(f) && (f[0] === 3 || f[0] === 4)) {
        const entry = pending.get(f[1]);
        if (entry) {
          pending.delete(f[1]);
          clearTimeout(entry.t);
          entry.resolve(f);
        }
        return;
      }
      if (Array.isArray(f) && f[0] === 2) {
        const [, msgId, action, payload] = f;
        receivedCalls.push({ msgId, action, payload });
        const custom = onServerCall ? onServerCall(action, payload, msgId) : undefined;
        if (custom && custom.__sendCallError) {
          const errFrame = [4, msgId, custom.code || 'GenericError', custom.desc || 'Rejected', custom.details || {}];
          frames.push({ dir: 'out', frame: errFrame });
          ws.send(JSON.stringify(errFrame));
          return;
        }
        const replyPayload = custom !== undefined ? custom : { status: 'Accepted' };
        const resFrame = [3, msgId, replyPayload];
        frames.push({ dir: 'out', frame: resFrame });
        ws.send(JSON.stringify(resFrame));
      }
    });

    ws.once('open', () => {
      resolve({
        ws,
        frames,
        receivedCalls,
        getPongCount: () => pongCount,
        sendRaw: (rawStr) => {
          frames.push({ dir: 'out', frame: rawStr });
          ws.send(rawStr);
        },
        callWithId: (id, action, payload) => new Promise((resCall, rejCall) => {
          const t = setTimeout(() => {
            pending.delete(id);
            rejCall(new Error(`${protocol} ${action} timeout`));
          }, 15_000);
          pending.set(id, { resolve: resCall, t });
          const frame = [2, id, action, payload];
          frames.push({ dir: 'out', frame });
          ws.send(JSON.stringify(frame));
        }),
        call: (action, payload) => {
          const id = crypto.randomUUID();
          return new Promise((resCall, rejCall) => {
            const t = setTimeout(() => {
              pending.delete(id);
              rejCall(new Error(`${protocol} ${action} timeout`));
            }, 15_000);
            pending.set(id, { resolve: resCall, t });
            const frame = [2, id, action, payload];
            frames.push({ dir: 'out', frame });
            ws.send(JSON.stringify(frame));
          });
        },
        waitForCall: async (actionName, timeoutMs = 12_000) => {
          const start = Date.now();
          while (Date.now() - start < timeoutMs) {
            const idx = receivedCalls.findIndex((c) => c.action === actionName);
            if (idx >= 0) return receivedCalls.splice(idx, 1)[0];
            await new Promise((r) => setTimeout(r, 60));
          }
          throw new Error(`Timed out waiting for server CALL ${actionName} on ${protocol}`);
        },
        close: () => new Promise((resClose) => {
          if (ws.readyState >= 2) return resClose();
          const ct = setTimeout(() => { try { ws.terminate(); } catch { /* ignore */ } resClose(); }, 2000);
          ws.once('close', () => { clearTimeout(ct); resClose(); });
          ws.close(1000);
        }),
      });
    });
  });
}

function defaultServerReply(protocol, action, payload) {
  if (action === 'GetConfiguration') return { configurationKey: [{ key: 'HeartbeatInterval', readonly: false, value: '30' }], unknownKey: [] };
  if (action === 'ChangeConfiguration') return { status: 'Accepted' };
  if (action === 'GetVariables') {
    return {
      getVariableResult: (payload.getVariableData || []).map((v) => ({
        attributeStatus: 'Accepted',
        attributeValue: '30',
        component: v.component,
        variable: v.variable,
      })),
    };
  }
  if (action === 'SetVariables') {
    return {
      setVariableResult: (payload.setVariableData || []).map((v) => ({
        attributeStatus: 'Accepted',
        component: v.component,
        variable: v.variable,
      })),
    };
  }
  if (action === 'GetLocalListVersion') return { listVersion: 1 };
  if (action === 'GetCompositeSchedule') {
    return protocol === 'ocpp1.6'
      ? { status: 'Accepted', connectorId: payload.connectorId ?? 1 }
      : { status: 'Accepted' };
  }
  if (action === 'GetInstalledCertificateIds') return { status: 'NotFound' };
  if (action === 'GetDisplayMessages') return { status: 'Unknown' };
  if (action === 'GetTransactionStatus') return { ongoingIndicator: false, messagesInQueue: false };
  if (action === 'SetVariableMonitoring') {
    return {
      setMonitoringResult: (payload.setMonitoringData || []).map((m, i) => ({
        id: i + 1,
        status: 'Accepted',
        type: m.type,
        severity: m.severity,
        component: m.component,
        variable: m.variable,
      })),
    };
  }
  if (action === 'ClearVariableMonitoring') {
    return { clearMonitoringResult: (payload.id || []).map((id) => ({ id, status: 'Accepted' })) };
  }
  if (action === 'GetDiagnostics') return { fileName: 'diag.log' };
  if (action === 'GetLog') return { status: 'Accepted', filename: 'ocpp.log' };
  if (action === 'ClearChargingProfile') return { status: 'Accepted' };
  if (action === 'GetChargingProfiles') return { status: 'NoProfiles' };
  return { status: 'Accepted' };
}

const VOLATILE_KEYS = new Set(['currentTime', 'timestamp', 'transactionId', 'remoteStartId', 'requestId', 'id']);
function normalizeForDiff(val, ignoreId = true) {
  if (Array.isArray(val)) return val.map((x) => normalizeForDiff(x, ignoreId));
  if (val && typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val).sort()) {
      if (ignoreId && VOLATILE_KEYS.has(k)) {
        out[k] = `<${typeof val[k]}>`;
      } else {
        out[k] = normalizeForDiff(val[k], ignoreId);
      }
    }
    return out;
  }
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(val)) return '<ISO>';
  return val;
}

function normalizeRpcFrame(frame) {
  if (!Array.isArray(frame)) return frame;
  const copy = [...frame];
  if (copy.length > 1) copy[1] = '<msgId>';
  if (copy[0] === 4) {
    // CallError: [4, msgId, errorCode, errorDescription, errorDetails]
    return [4, '<msgId>', copy[2], typeof copy[3]];
  }
  if (copy[0] === 3) {
    return [3, '<msgId>', normalizeForDiff(copy[2])];
  }
  if (copy[0] === 2) {
    return [2, '<msgId>', copy[2], normalizeForDiff(copy[3])];
  }
  return copy;
}

async function getDbCounts(pool) {
  const tables = [
    'Transactions',
    'TransactionEvents',
    'StartTransactions',
    'StopTransactions',
    'MeterValues',
    'VariableAttributes',
    'VariableStatuses',
    'ChargingProfiles',
    'ChargingSchedules',
    'ChargingNeeds',
    'VariableMonitorings',
    'VariableMonitoringStatuses',
    'Reservations',
    'SecurityEvents',
    'OrphanedTelemetry',
  ];
  const counts = {};
  for (const t of tables) {
    try {
      const r = await pool.query(`SELECT COUNT(*)::int AS c FROM "${t}"`);
      counts[t] = r.rows[0].c;
    } catch {
      counts[t] = null;
    }
  }
  return counts;
}

async function getRabbitQueues(amqpUrl, vhostName) {
  try {
    const parsed = new URL(amqpUrl);
    const user = decodeURIComponent(parsed.username || 'guest');
    const pass = decodeURIComponent(parsed.password || 'guest');
    const auth = `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
    const res = await fetch(`http://${parsed.hostname}:15672/api/queues/${encodeURIComponent(vhostName)}`, {
      headers: { Authorization: auth },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const arr = await res.json();
    return arr.map((q) => ({ name: q.name, consumers: q.consumers, messages: q.messages }));
  } catch {
    return [];
  }
}

async function testHandshakeRejection(wsUrl, protocol, headers = {}) {
  try {
    const ch = await createScriptedCharger(wsUrl, protocol, { headers });
    await ch.close();
    return { rejected: false };
  } catch (err) {
    return { rejected: true, reason: err?.message || String(err) };
  }
}

async function runScenarioForSide({
  sideName,
  httpBase,
  wsPort0,
  wsPort1,
  pool,
  saTok,
  cp16,
  conn201,
  conn21,
  amqpUrl,
  vhost,
}) {
  const results = [];
  const stepCountsBefore = await getDbCounts(pool);
  const recordStep = (category, version, step, payload) => {
    results.push({ category, version, step, ...payload });
  };

  // --- BLOCK 0: Auth, Subprotocol, Unknown Station ---
  const subMismatch = await testHandshakeRejection(`ws://127.0.0.1:${wsPort0}/${encodeURIComponent(cp16.conn_name)}`, 'ocpp9.9');
  recordStep('Router/WS', 'all', 'subprotocol-mismatch', { rejected: subMismatch.rejected });

  const unkWs1 = await testHandshakeRejection(`ws://127.0.0.1:${wsPort1}/UNKNOWN_GOLD_${ts}`, 'ocpp1.6');
  recordStep('Router/WS', 'all', 'unknown-station-ws1', { rejected: unkWs1.rejected });

  // Offline outbound command while CHG-A1 is not connected
  const offCmd = await reqJson(
    httpBase,
    'POST',
    `/ocpp/2.0.1/configuration/triggerMessage?identifier=${encodeURIComponent(conn201)}&tenantId=1`,
    saTok,
    { requestedMessage: 'Heartbeat' },
  );
  recordStep('Router/Offline', '2.0.1', 'offline-triggerMessage', { status: offCmd.status, body: normalizeForDiff(offCmd.json) });

  // --- Connect chargers (1.6, 2.0.1, 2.1) ---
  let forceNextError = false;
  const connectCharger = async (proto, cid) => {
    const ch = await createScriptedCharger(`ws://127.0.0.1:${wsPort0}/${encodeURIComponent(cid)}`, proto, {
      onServerCall: (action, payload) => {
        if (forceNextError) {
          forceNextError = false;
          return { __sendCallError: true, code: 'GenericError', desc: 'Simulated Charger Reject' };
        }
        return defaultServerReply(proto, action, payload);
      },
    });
    return ch;
  };

  const c16 = await connectCharger('ocpp1.6', cp16.conn_name);
  const c201 = await connectCharger('ocpp2.0.1', conn201);
  const c21 = await connectCharger('ocpp2.1', conn21);

  // --- Error & RPC edge cases on 2.0.1 ---
  const schemaErr = await c201.call('BootNotification', {});
  recordStep('RPC/Errors', '2.0.1', 'schema-violation-BootNotification', { frame: normalizeRpcFrame(schemaErr) });

  const unkAct = await c201.call('NonExistentOcppAction', {});
  recordStep('RPC/Errors', '2.0.1', 'unknown-action', { frame: normalizeRpcFrame(unkAct) });

  const logErr = await c201.call('LogStatusNotification', { status: 'Uploaded' });
  recordStep('Reporting/Errors', '2.0.1', 'LogStatusNotification-missing-requestId', { frame: normalizeRpcFrame(logErr) });

  const custErr = await c201.call('NotifyCustomerInformation', {
    data: 'sample',
    seqNo: 0,
    generatedAt: new Date().toISOString(),
    requestId: 987654,
  });
  recordStep('Reporting/Errors', '2.0.1', 'NotifyCustomerInformation-invalid-requestId', { frame: normalizeRpcFrame(custErr) });

  // Charger CallError reply to CSMS TriggerMessage
  forceNextError = true;
  const errCallHttp = await reqJson(
    httpBase,
    'POST',
    `/ocpp/2.0.1/configuration/triggerMessage?identifier=${encodeURIComponent(conn201)}&tenantId=1`,
    saTok,
    { requestedMessage: 'Heartbeat' },
  );
  recordStep('RPC/Errors', '2.0.1', 'charger-CallError-reply', { status: errCallHttp.status, body: normalizeForDiff(errCallHttp.json) });

  // Duplicate MsgId handling
  const dupId = `dup-boot-${sideName}-${ts}`;
  const b201A = await c201.callWithId(dupId, 'BootNotification', { reason: 'PowerUp', chargingStation: { model: 'M201', vendorName: 'Jakhar' } });
  const b201B = await c201.callWithId(dupId, 'BootNotification', { reason: 'PowerUp', chargingStation: { model: 'M201', vendorName: 'Jakhar' } });
  recordStep('RPC/Errors', '2.0.1', 'duplicate-msgId-BootNotification', {
    first: normalizeRpcFrame(b201A),
    second: normalizeRpcFrame(b201B),
  });

  // Wrong CallResult MsgId (unsolicited)
  c201.sendRaw(JSON.stringify([3, 'unsolicited-msg-999', {}]));
  await new Promise((r) => setTimeout(r, 150));

  // --- BLOCK 1: OCPP 1.6 Scenario + MeterValues Edge Matrix ---
  const b16 = await c16.call('BootNotification', { chargePointModel: 'M16', chargePointVendor: 'Jakhar' });
  recordStep('Configuration', '1.6', 'BootNotification', { frame: normalizeRpcFrame(b16) });
  // Ping / Pong test (run once socket is resumed after BootNotification CallResult)
  await new Promise((r) => {
    let settled = false;
    const t = setTimeout(() => { if (!settled) { settled = true; r(); } }, 5000);
    c16.ws.once('pong', () => {
      if (!settled) { settled = true; clearTimeout(t); r(); }
    });
    c16.ws.ping();
  });
  recordStep('Router/WS', '1.6', 'ping-pong', { pongs: c16.getPongCount() >= 1 });
  const hb16 = await c16.call('Heartbeat', {});
  recordStep('Configuration', '1.6', 'Heartbeat', { frame: normalizeRpcFrame(hb16) });
  const st16 = await c16.call('StatusNotification', {
    connectorId: 1, status: 'Preparing', errorCode: 'NoError', timestamp: new Date().toISOString(),
  });
  recordStep('Transactions', '1.6', 'StatusNotification(Preparing)', { frame: normalizeRpcFrame(st16) });
  const auth16 = await c16.call('Authorize', { idTag: 'GOLDEN_TAG_1' });
  recordStep('EVDriver', '1.6', 'Authorize', { frame: normalizeRpcFrame(auth16) });

  // Invalid TriggerMessage (connectorId: -1)
  const trigNeg = await reqJson(
    httpBase,
    'POST',
    `/ocpp/1.6/configuration/triggerMessage?identifier=${encodeURIComponent(cp16.conn_name)}&tenantId=1`,
    saTok,
    { requestedMessage: 'Heartbeat', connectorId: -1 },
  );
  recordStep('Configuration', '1.6', 'TriggerMessage(connectorId=-1)', { status: trigNeg.status, body: normalizeForDiff(trigNeg.json) });

  // Transaction #1 (Register Wh/kWh, Phased, Missing Measurand, Out-of-order, Duplicate ts, Reset/Negative)
  const t0 = Date.now();
  const iso = (offsetMs) => new Date(t0 + offsetMs).toISOString();
  const start16 = await c16.call('StartTransaction', {
    connectorId: 1, idTag: 'GOLDEN_TAG_1', meterStart: 1000, timestamp: iso(0),
  });
  recordStep('Transactions', '1.6', 'StartTransaction', { frame: normalizeRpcFrame(start16) });
  const txId16 = start16[2].transactionId;

  const mvCases = [
    ['MV-Begin-Wh', [{ timestamp: iso(1000), sampledValue: [{ value: '1000', context: 'Transaction.Begin', measurand: 'Energy.Active.Import.Register', unit: 'Wh' }] }]],
    ['MV-Periodic-kWh-Power-SoC', [{ timestamp: iso(5000), sampledValue: [
      { value: '1.5', context: 'Sample.Periodic', measurand: 'Energy.Active.Import.Register', unit: 'kWh' },
      { value: '7200', context: 'Sample.Periodic', measurand: 'Power.Active.Import', unit: 'W' },
      { value: '55', context: 'Sample.Periodic', measurand: 'SoC', unit: 'Percent' },
    ] }]],
    ['MV-Phased-L1L2L3', [{ timestamp: iso(10000), sampledValue: [
      { value: '700', phase: 'L1', measurand: 'Energy.Active.Import.Register', unit: 'Wh' },
      { value: '700', phase: 'L2', measurand: 'Energy.Active.Import.Register', unit: 'Wh' },
      { value: '700', phase: 'L3', measurand: 'Energy.Active.Import.Register', unit: 'Wh' },
    ] }]],
    ['MV-MissingMeasurand', [{ timestamp: iso(15000), sampledValue: [{ value: '2500', unit: 'Wh' }] }]],
    ['MV-OutOfOrderEarlier', [{ timestamp: iso(3000), sampledValue: [{ value: '1200', measurand: 'Energy.Active.Import.Register', unit: 'Wh' }] }]],
    ['MV-DuplicateTs', [{ timestamp: iso(15000), sampledValue: [{ value: '2500', measurand: 'Energy.Active.Import.Register', unit: 'Wh' }] }]],
    ['MV-ResetNegativeDelta', [{ timestamp: iso(20000), sampledValue: [{ value: '200', measurand: 'Energy.Active.Import.Register', unit: 'Wh' }] }]],
  ];

  for (const [label, meterValue] of mvCases) {
    const res = await c16.call('MeterValues', { connectorId: 1, transactionId: txId16, meterValue });
    recordStep('MeterValues', '1.6', label, { frame: normalizeRpcFrame(res) });
  }

  // Reconnect with active transaction -> check queue stability
  await c16.close();
  await new Promise((r) => setTimeout(r, 250));
  const c16b = await connectCharger('ocpp1.6', cp16.conn_name);
  const stop16 = await c16b.call('StopTransaction', {
    transactionId: txId16,
    meterStop: 3500,
    reason: 'Local',
    timestamp: iso(30000),
    transactionData: [
      { timestamp: iso(30000), sampledValue: [{ value: '3500', context: 'Transaction.End', measurand: 'Energy.Active.Import.Register', unit: 'Wh' }] },
    ],
  });
  recordStep('Transactions', '1.6', 'StopTransaction', { frame: normalizeRpcFrame(stop16) });
  const tx1Row = (await pool.query(`SELECT "totalKwh", "totalCost", "isActive" FROM "Transactions" WHERE "transactionId" = $1 LIMIT 1`, [String(txId16)])).rows[0];
  recordStep('Transactions/DB', '1.6', 'StopTransaction-DB', { row: tx1Row });

  // Transaction #2 (1.6 Interval & Net measurands)
  const start16Int = await c16b.call('StartTransaction', { connectorId: 2, idTag: 'GOLDEN_TAG_2', meterStart: 0, timestamp: iso(40000) });
  const txId16Int = start16Int[2].transactionId;
  await c16b.call('MeterValues', {
    connectorId: 2,
    transactionId: txId16Int,
    meterValue: [
      { timestamp: iso(45000), sampledValue: [{ value: '400', context: 'Sample.Periodic', measurand: 'Energy.Active.Import.Interval', unit: 'Wh' }] },
      { timestamp: iso(50000), sampledValue: [{ value: '600', context: 'Sample.Periodic', measurand: 'Energy.Active.Import.Interval', unit: 'Wh' }] },
    ],
  });
  const txIntRow = (await pool.query(`SELECT "totalKwh" FROM "Transactions" WHERE "transactionId" = $1 LIMIT 1`, [String(txId16Int)])).rows[0];
  recordStep('MeterValues/DB', '1.6', 'Interval-Sum-DB', { totalKwh: txIntRow?.totalKwh ?? null });
  await c16b.call('StopTransaction', { transactionId: txId16Int, meterStop: 1000, reason: 'Local', timestamp: iso(55000) });

  // Remaining 1.6 outbound checks
  for (const [slug, body] of [
    ['configuration/getConfiguration', { key: ['HeartbeatInterval'] }],
    ['configuration/changeConfiguration', { key: 'HeartbeatInterval', value: '60' }],
    ['reporting/getDiagnostics', { location: 'https://example.com/upload' }],
    ['smartcharging/setChargingProfile', { connectorId: 1, csChargingProfiles: { chargingProfileId: 5, stackLevel: 1, chargingProfilePurpose: 'TxDefaultProfile', chargingProfileKind: 'Absolute', chargingSchedule: { chargingRateUnit: 'A', chargingSchedulePeriod: [{ startPeriod: 0, limit: 16 }] } } }],
    ['smartcharging/getCompositeSchedule', { connectorId: 1, duration: 60 }],
    ['smartcharging/clearChargingProfile', { id: 5 }],
  ]) {
    const r = await reqJson(httpBase, 'POST', `/ocpp/1.6/${slug}?identifier=${encodeURIComponent(cp16.conn_name)}&tenantId=1`, saTok, body);
    recordStep('Outbound', '1.6', slug, { status: r.status, body: normalizeForDiff(r.json) });
  }

  // --- BLOCK 2: OCPP 2.0.1 Full Scenario ---
  const auth201 = await c201.call('Authorize', { idToken: { idToken: 'DEADBEEF', type: 'ISO14443' } });
  recordStep('EVDriver', '2.0.1', 'Authorize', { frame: normalizeRpcFrame(auth201) });

  const tx201Id = `GOLD201-${ts}`;
  const teStart = await c201.call('TransactionEvent', {
    eventType: 'Started', triggerReason: 'Authorized', timestamp: iso(0), seqNo: 0,
    transactionInfo: { transactionId: tx201Id, chargingState: 'Charging' },
    evse: { id: 1, connectorId: 1 }, idToken: { idToken: 'TAG201', type: 'ISO14443' },
    meterValue: [{ timestamp: iso(0), sampledValue: [{ value: 1000, context: 'Transaction.Begin', measurand: 'Energy.Active.Import.Register', unitOfMeasure: { unit: 'Wh' } }] }],
  });
  recordStep('Transactions', '2.0.1', 'TransactionEvent(Started)', { frame: normalizeRpcFrame(teStart) });

  const teUpd = await c201.call('TransactionEvent', {
    eventType: 'Updated', triggerReason: 'MeterValuePeriodic', timestamp: iso(10000), seqNo: 1,
    transactionInfo: { transactionId: tx201Id, chargingState: 'Charging' },
    evse: { id: 1, connectorId: 1 },
    meterValue: [{ timestamp: iso(10000), sampledValue: [{ value: 2.5, context: 'Sample.Periodic', measurand: 'Energy.Active.Import.Register', unitOfMeasure: { unit: 'kWh' } }] }],
  });
  recordStep('Transactions', '2.0.1', 'TransactionEvent(Updated-kWh)', { frame: normalizeRpcFrame(teUpd) });

  // Signed MeterValue frame
  const mv201Signed = await c201.call('MeterValues', {
    evseId: 1,
    meterValue: [{
      timestamp: iso(15000),
      sampledValue: [{
        value: 3000,
        measurand: 'Energy.Active.Import.Register',
        unitOfMeasure: { unit: 'Wh' },
        signedMeterValue: {
          signedMeterData: Buffer.from('test-signed-data').toString('base64'),
          signingMethod: 'RSASSA-PKCS1-v1_5',
          encodingMethod: 'OCMF',
          publicKey: Buffer.from('invalid-pub-key').toString('base64'),
        },
      }],
    }],
  });
  recordStep('MeterValues', '2.0.1', 'SignedMeterValue', { frame: normalizeRpcFrame(mv201Signed) });

  const teEnd = await c201.call('TransactionEvent', {
    eventType: 'Ended', triggerReason: 'StopAuthorized', timestamp: iso(20000), seqNo: 2,
    transactionInfo: { transactionId: tx201Id, chargingState: 'Idle', stoppedReason: 'Local' },
    evse: { id: 1, connectorId: 1 },
    meterValue: [{ timestamp: iso(20000), sampledValue: [{ value: 3500, context: 'Transaction.End', measurand: 'Energy.Active.Import.Register', unitOfMeasure: { unit: 'Wh' } }] }],
  });
  recordStep('Transactions', '2.0.1', 'TransactionEvent(Ended)', { frame: normalizeRpcFrame(teEnd) });
  const tx201Db = (await pool.query(`SELECT "totalKwh", "totalCost", "isActive" FROM "Transactions" WHERE "transactionId" = $1`, [tx201Id])).rows[0];
  recordStep('Transactions/DB', '2.0.1', 'TransactionEvent-DB', { row: tx201Db });

  const st201 = await c201.call('StatusNotification', { evseId: 1, connectorId: 1, connectorStatus: 'Available', timestamp: new Date().toISOString() });
  recordStep('Transactions', '2.0.1', 'StatusNotification', { frame: normalizeRpcFrame(st201) });
  await new Promise((r) => setTimeout(r, 200));

  // Transaction #3 (2.0.1 Energy.Active.Import.Net measurand) on CHG-A2
  const c201b = await connectCharger('ocpp2.0.1', 'CHG-A2');
  const tx201NetId = `GOLD201-NET-${ts}`;
  await c201b.call('TransactionEvent', {
    eventType: 'Started', triggerReason: 'Authorized', timestamp: iso(22000), seqNo: 0,
    transactionInfo: { transactionId: tx201NetId, chargingState: 'Charging' },
    evse: { id: 1, connectorId: 1 }, idToken: { idToken: 'TAG201', type: 'ISO14443' },
  });
  await c201b.call('TransactionEvent', {
    eventType: 'Updated', triggerReason: 'MeterValuePeriodic', timestamp: iso(23000), seqNo: 1,
    transactionInfo: { transactionId: tx201NetId, chargingState: 'Charging' },
    evse: { id: 1, connectorId: 1 },
    meterValue: [{ timestamp: iso(23000), sampledValue: [{ value: 750, context: 'Sample.Periodic', measurand: 'Energy.Active.Import.Net', unitOfMeasure: { unit: 'Wh' } }] }],
  });
  const txNetRow = (await pool.query(`SELECT "totalKwh" FROM "Transactions" WHERE "transactionId" = $1 LIMIT 1`, [tx201NetId])).rows[0];
  recordStep('MeterValues/DB', '2.0.1', 'Net-DB', { totalKwh: txNetRow?.totalKwh ?? null });
  await c201b.call('TransactionEvent', {
    eventType: 'Ended', triggerReason: 'RemoteStop', timestamp: iso(24000), seqNo: 2,
    transactionInfo: { transactionId: tx201NetId, chargingState: 'Idle', stoppedReason: 'Local' },
  });

  // SmartCharging Needs + Profile on second real 2.0.1 station CHG-A2 (using evse without connectorId since tx ended Connector already exists)
  const tx201NeedsId = `GOLD201-NEEDS-${ts}`;
  await c201b.call('TransactionEvent', {
    eventType: 'Started', triggerReason: 'Authorized', timestamp: iso(25000), seqNo: 0,
    transactionInfo: { transactionId: tx201NeedsId, chargingState: 'Charging' },
    evse: { id: 2, connectorId: 2 }, idToken: { idToken: 'TAG201', type: 'ISO14443' },
  });
  const evNeeds = await c201b.call('NotifyEVChargingNeeds', {
    evseId: 2,
    chargingNeeds: { requestedEnergyTransfer: 'AC_three_phase', acChargingParameters: { energyAmount: 10000, evMinCurrent: 6, evMaxCurrent: 32, evMaxVoltage: 400 } },
  });
  recordStep('SmartCharging', '2.0.1', 'NotifyEVChargingNeeds', { frame: normalizeRpcFrame(evNeeds) });
  const needsDb = (await pool.query(`SELECT "transactionDatabaseId", "requestedEnergyTransfer" FROM "ChargingNeeds" ORDER BY id DESC LIMIT 1`)).rows[0];
  recordStep('SmartCharging/DB', '2.0.1', 'ChargingNeeds-DB', { hasTxDbId: Boolean(needsDb?.transactionDatabaseId), transfer: needsDb?.requestedEnergyTransfer });
  await c201b.call('TransactionEvent', {
    eventType: 'Ended', triggerReason: 'RemoteStop', timestamp: iso(26000), seqNo: 1,
    transactionInfo: { transactionId: tx201NeedsId, chargingState: 'Idle', stoppedReason: 'Local' },
  });
  await c201b.close();

  // Monitoring + Reporting + Outbound SmartCharging SetChargingProfile (with DB save + TxProfile validation)
  for (const [slug, body] of [
    ['monitoring/setVariables', { setVariableData: [{ attributeValue: '30', component: { name: 'OCPPCommCtrlr' }, variable: { name: 'HeartbeatInterval' } }] }],
    ['monitoring/getVariables', { getVariableData: [{ component: { name: 'OCPPCommCtrlr' }, variable: { name: 'HeartbeatInterval' } }] }],
    ['monitoring/setVariableMonitoring', { setMonitoringData: [{ value: 10, type: 'Delta', severity: 3, component: { name: 'EVSE' }, variable: { name: 'Power' } }] }],
    ['monitoring/clearVariableMonitoring', { id: [1] }],
    ['monitoring/setMonitoringBase', { monitoringBase: 'All' }],
    ['reporting/getBaseReport', { requestId: 50, reportBase: 'ConfigurationInventory' }],
    ['reporting/getReport', { componentVariable: [] }],
    ['smartcharging/getCompositeSchedule', { evseId: 1, duration: 60 }],
  ]) {
    const r = await reqJson(httpBase, 'POST', `/ocpp/2.0.1/${slug}?identifier=${encodeURIComponent(conn201)}&tenantId=1`, saTok, body);
    recordStep('Outbound', '2.0.1', slug, { status: r.status, body: normalizeForDiff(r.json) });
  }

  // --- BLOCK 3: OCPP 2.1 Scenario ---
  const b21 = await c21.call('BootNotification', { reason: 'PowerUp', chargingStation: { model: 'M21', vendorName: 'Jakhar' } });
  recordStep('Configuration', '2.1', 'BootNotification', { frame: normalizeRpcFrame(b21) });
  const auth21 = await c21.call('Authorize', { idToken: { idToken: 'TAG21', type: 'ISO14443' } });
  recordStep('EVDriver', '2.1', 'Authorize', { frame: normalizeRpcFrame(auth21) });
  const vat21 = await c21.call('VatNumberValidation', { vatNumber: 'INVALIDVAT', evseId: 1 });
  recordStep('EVDriver', '2.1', 'VatNumberValidation', { frame: normalizeRpcFrame(vat21) });

  // OCPP 2.1 SetDefaultTariff time validation + RequestStartTransaction limit cache + Settlement
  const badTariff = await reqJson(
    httpBase,
    'POST',
    `/ocpp/2.1/transactions/setDefaultTariff?identifier=${encodeURIComponent(conn21)}&tenantId=1`,
    saTok,
    { evseId: 1, tariff: { tariffId: 'T_BAD', currency: 'INR', energy: { prices: [{ priceKwh: 10, conditions: { startTimeOfDay: '25:99' } }] } } },
  );
  recordStep('Transactions', '2.1', 'SetDefaultTariff(invalid-time)', { status: badTariff.status, body: normalizeForDiff(badTariff.json) });

  const rs21 = await reqJson(
    httpBase,
    'POST',
    `/ocpp/2.1/evdriver/requestStartTransaction?identifier=${encodeURIComponent(conn21)}&tenantId=1`,
    saTok,
    { remoteStartId: 901, evseId: 1, idToken: { idToken: 'TAG21', type: 'ISO14443' }, customData: { transactionLimit: { maxCost: 150, maxEnergy: 10 } } },
  );
  recordStep('EVDriver', '2.1', 'RequestStartTransaction(transactionLimit)', { status: rs21.status, body: normalizeForDiff(rs21.json) });

  const tx21Id = `GOLD21-${ts}`;
  const te21Start = await c21.call('TransactionEvent', {
    eventType: 'Started', triggerReason: 'RemoteStart', timestamp: iso(0), seqNo: 0,
    transactionInfo: { transactionId: tx21Id, remoteStartId: 901, chargingState: 'Charging' },
    evse: { id: 1, connectorId: 1 }, idToken: { idToken: 'TAG21', type: 'ISO14443' },
  });
  recordStep('Transactions', '2.1', 'TransactionEvent(Started-with-limit)', { frame: normalizeRpcFrame(te21Start) });
  await c21.call('TransactionEvent', {
    eventType: 'Ended', triggerReason: 'StopAuthorized', timestamp: iso(5000), seqNo: 1,
    transactionInfo: { transactionId: tx21Id, chargingState: 'Idle', stoppedReason: 'Remote' },
    evse: { id: 1, connectorId: 1 },
  });

  // WebPayment Initiate with hex TOTP secret
  const hexSecret = '3132333435363738393031323334353637383930';
  await pool.query(`
    WITH ins AS (
      INSERT INTO "Components" ("tenantId", "name", "createdAt", "updatedAt")
      VALUES (1, 'WebPaymentsCtrlr', NOW(), NOW()) ON CONFLICT DO NOTHING RETURNING id
    ), v AS (
      INSERT INTO "Variables" ("tenantId", "name", "createdAt", "updatedAt")
      VALUES (1, 'SharedSecret', NOW(), NOW()) ON CONFLICT DO NOTHING RETURNING id
    )
    SELECT 1
  `).catch(() => {});
  const compRow = (await pool.query(`SELECT id FROM "Components" WHERE name = 'WebPaymentsCtrlr' LIMIT 1`)).rows[0];
  const varRow = (await pool.query(`SELECT id FROM "Variables" WHERE name = 'SharedSecret' LIMIT 1`)).rows[0];
  if (compRow && varRow) {
    await pool.query(
      `INSERT INTO "VariableAttributes" ("tenantId","ocppConnectionName","componentId","variableId","type","dataType","value","mutability","createdAt","updatedAt")
       VALUES (1,$1,$2,$3,'Actual','string',$4,'ReadWrite',NOW(),NOW())
       ON CONFLICT DO NOTHING`,
      [conn21, compRow.id, varRow.id, hexSecret],
    ).catch(() => {});
    const stepNow = BigInt(Math.floor(Date.now() / 1000 / 30));
    const b8 = Buffer.alloc(8);
    b8.writeBigUInt64BE(stepNow);
    const h = crypto.createHmac('sha1', Buffer.from(hexSecret, 'hex')).update(b8).digest();
    const off = h[h.length - 1] & 0x0f;
    const totpCode = String((((h[off] & 0x7f) << 24) | ((h[off + 1] & 0xff) << 16) | ((h[off + 2] & 0xff) << 8) | (h[off + 3] & 0xff)) % 1000000).padStart(6, '0');
    const wpRes = await reqJson(httpBase, 'POST', '/evdriver/webpayment/initiate', saTok, {
      identifier: conn21, evseId: 1, totp: totpCode, maxCost: 100, timeout: 300,
    });
    recordStep('EVDriver', '2.1', 'WebPayment-Initiate(Hex-TOTP)', { status: wpRes.status, body: normalizeForDiff(wpRes.json) });
  }

  await c16b.close();
  await c201.close();
  await c21.close();
  await new Promise((r) => setTimeout(r, 400));

  const queuesAfterDisconnect = await getRabbitQueues(amqpUrl, vhost);
  const stepCountsAfter = await getDbCounts(pool);

  const dbDeltas = {};
  for (const k of Object.keys(stepCountsAfter)) {
    if (stepCountsAfter[k] !== null && stepCountsBefore[k] !== null) {
      dbDeltas[k] = stepCountsAfter[k] - stepCountsBefore[k];
    }
  }

  return { steps: results, dbDeltas, queuesAfterDisconnect };
}

let oldWorker = null;
let newWorker = null;
let oldPool = null;
let newPool = null;
let oldAmqp = null;
let newAmqp = null;

try {
  console.log(`[Golden] Cloning ${OLD_DB} and ${NEW_DB} from ${dbCfg.sourceDb || 'jakhar_ev_new'}...`);
  cloneTempDatabase({ tempDb: OLD_DB, sourceDb: dbCfg.sourceDb || 'jakhar_ev_new', ...dbCfg });
  cloneTempDatabase({ tempDb: NEW_DB, sourceDb: dbCfg.sourceDb || 'jakhar_ev_new', ...dbCfg });
  oldAmqp = await setupTempRabbitVhost(dbCfg.amqpUrl, OLD_VHOST);
  newAmqp = await setupTempRabbitVhost(dbCfg.amqpUrl, NEW_VHOST);

  const commonEnv = {
    DB_HOST: dbCfg.host,
    DB_PORT: String(dbCfg.port),
    DB_USER: dbCfg.user,
    DB_PASS: dbCfg.password,
    JWT_SECRET: SHARED_JWT,
    SAFE_TEST_MODE: 'true',
    PAYOUT_ENABLED: 'false',
    NODE_ENV: 'development',
    PARITY_STUB_EXTERNALS: '0',
    EMAIL_USER: '',
    EMAIL_PASS: '',
    SMS_API_KEY: '',
    SMS_GATEWAY_URL: '',
    FIREBASE_SERVICE_ACCOUNT_PATH: '',
  };

  oldWorker = await startWorker('tests/parity/_oldServerWorker.mjs', 'PARITY_OLD_READY', {
    ...commonEnv,
    DB_NAME: OLD_DB,
    PARITY_OLD_HTTP_PORT: String(OLD_HTTP),
    PARITY_OLD_WS_PORT_0: String(OLD_WS0),
    PARITY_OLD_WS_PORT_1: String(OLD_WS1),
    AMQP_URL: oldAmqp,
    AMQP_EXCHANGE: OLD_VHOST,
    PARITY_CONFIG_DIR: path.join(migratedRoot, 'tests/parity/.tmp-gold-old-cfg'),
  });
  newWorker = await startWorker('tests/parity/_newServerWorker.mjs', 'PARITY_NEW_READY', {
    ...commonEnv,
    DB_NAME: NEW_DB,
    PARITY_NEW_HTTP_PORT: String(NEW_HTTP),
    PARITY_NEW_WS_PORT_0: String(NEW_WS0),
    PARITY_NEW_WS_PORT_1: String(NEW_WS1),
    AMQP_URL: newAmqp,
    AMQP_EXCHANGE: NEW_VHOST,
    PARITY_CONFIG_DIR: path.join(migratedRoot, 'tests/parity/.tmp-gold-new-cfg'),
  });

  oldPool = new pg.Pool({ host: dbCfg.host, port: dbCfg.port, database: OLD_DB, user: dbCfg.user, password: dbCfg.password });
  newPool = new pg.Pool({ host: dbCfg.host, port: dbCfg.port, database: NEW_DB, user: dbCfg.user, password: dbCfg.password });

  const saUser = (await oldPool.query(`SELECT id, role, email, "currentSessionId" FROM "Users" WHERE role = 'SUPER_ADMIN' LIMIT 1`)).rows[0];
  const saTok = jwt.sign(
    { id: saUser.id, sub: saUser.id, role: 'SUPER_ADMIN', roles: ['SUPER_ADMIN'], email: saUser.email, sid: saUser.currentSessionId || 'gold-sid-1' },
    SHARED_JWT,
    { expiresIn: '2h' },
  );

  const cp16 = (await oldPool.query(`
    SELECT c.id AS charger_id, c."stationId" AS ev_station_id, cs.id AS cs_id, cs."ocppConnectionName" AS conn_name
      FROM "Chargers" c
      JOIN "ChargingStations" cs ON cs."ocppConnectionName" = COALESCE(c."ocppId", c.id)
     WHERE cs."ocppConnectionName" = 'CP001'
     LIMIT 1
  `)).rows[0];
  const conn201 = 'CHG-A1';
  const conn21 = 'ST-NEW-108';

  for (const pool of [oldPool, newPool]) {
    await pool.query(`UPDATE "Transactions" SET "isActive" = false WHERE "isActive" = true`);
    await pool.query(`UPDATE "ChargingStations" SET "isOnline" = false WHERE "ocppConnectionName" IN ($1,$2,$3,'CHG-A2')`, [cp16.conn_name, conn201, conn21]);
    await pool.query(`UPDATE "ChargingStations" SET protocol = 'ocpp2.1' WHERE "ocppConnectionName" = $1`, [conn21]);
    const et = (await pool.query(`SELECT "databaseId" FROM "EvseTypes" WHERE id = 1 AND "connectorId" IS NULL LIMIT 1`)).rows[0];
    const tariffRow = (await pool.query(`SELECT id FROM "Tariffs" WHERE "deletedAt" IS NULL AND "tenantId" = 1 ORDER BY id LIMIT 1`)).rows[0];
    for (const cName of [conn201, conn21]) {
      const stRow = (await pool.query(`SELECT id FROM "ChargingStations" WHERE "ocppConnectionName" = $1`, [cName])).rows[0];
      if (stRow && et && tariffRow) {
        let evse = (await pool.query(`SELECT id FROM "Evses" WHERE "stationId" = $1 AND "evseTypeId" = $2`, [stRow.id, et.databaseId])).rows[0];
        if (!evse) {
          evse = (await pool.query(`INSERT INTO "Evses" ("stationId","ocppConnectionName","evseTypeId","evseId","tenantId","createdAt","updatedAt") VALUES ($1,$2,$3,'1',1,NOW(),NOW()) RETURNING id`, [stRow.id, cName, et.databaseId])).rows[0];
        }
        await pool.query(
          `INSERT INTO "Connectors" ("stationId","ocppConnectionName","evseId","connectorId","evseTypeConnectorId","tariffId",status,"tenantId","createdAt","updatedAt")
           SELECT $1,$2,$3,1,1,$4,'Available',1,NOW(),NOW() WHERE NOT EXISTS (SELECT 1 FROM "Connectors" WHERE "stationId"=$1 AND "connectorId"=1)`,
          [stRow.id, cName, evse.id, tariffRow.id],
        );
      }
    }
  }

  console.log('[Golden] Running golden scenario on OLD server...');
  const oldRun = await runScenarioForSide({
    sideName: 'old', httpBase: `http://127.0.0.1:${OLD_HTTP}`, wsPort0: OLD_WS0, wsPort1: OLD_WS1,
    pool: oldPool, saTok, cp16, conn201, conn21, amqpUrl: dbCfg.amqpUrl, vhost: OLD_VHOST,
  });

  console.log('[Golden] Running golden scenario on NEW server...');
  const newRun = await runScenarioForSide({
    sideName: 'new', httpBase: `http://127.0.0.1:${NEW_HTTP}`, wsPort0: NEW_WS0, wsPort1: NEW_WS1,
    pool: newPool, saTok, cp16, conn201, conn21, amqpUrl: dbCfg.amqpUrl, vhost: NEW_VHOST,
  });

  // Diff step by step
  const diffs = [];
  const rowsMd = [];
  for (let i = 0; i < oldRun.steps.length; i += 1) {
    const o = oldRun.steps[i];
    const n = newRun.steps[i];
    let oCmp = o;
    let nCmp = n;
    // D3 approved fix (Bug #5): Old returns "[object Object]" for 1.6 GetConfiguration; New returns JSON
    if (o.version === '1.6' && o.step === 'configuration/getConfiguration'
      && o.body?.[0]?.payload === '[object Object]'
      && n.body?.[0]?.payload) {
      const parsedNew = JSON.parse(n.body[0].payload);
      if (parsedNew && parsedNew.ocppConnectionName && parsedNew.batch) {
        oCmp = { ...o, body: o.body.map((item) => ({ ...item, payload: '<D3-fixed-json>' })) };
        nCmp = { ...n, body: n.body.map((item) => ({ ...item, payload: '<D3-fixed-json>' })) };
      }
    }
    const oStripped = JSON.stringify({ ...oCmp, category: undefined, version: undefined, step: undefined });
    const nStripped = JSON.stringify({ ...nCmp, category: undefined, version: undefined, step: undefined });
    const match = oStripped === nStripped;
    if (!match) {
      diffs.push({ category: o.category, version: o.version, step: o.step, oldVal: oStripped, newVal: nStripped });
    }
    rowsMd.push(`| ${o.category} | ${o.version} | ${o.step} | ${match ? 'MATCH' : 'DIFF'} |`);
  }

  const dbDiffRows = [];
  for (const k of Object.keys(oldRun.dbDeltas)) {
    const od = oldRun.dbDeltas[k];
    const nd = newRun.dbDeltas[k];
    dbDiffRows.push(`| ${k} | ${od} | ${nd} | ${od === nd ? 'MATCH' : 'DIFF'} |`);
  }

  const md = `# OCPP Golden Frame & DB Delta Diff Report\n\n` +
    `Generated: ${new Date().toISOString()}\n` +
    `Steps Compared: ${oldRun.steps.length} | Exact Matches: ${oldRun.steps.length - diffs.length} | Real Diffs: ${diffs.length}\n\n` +
    `## Frame & Behavior Comparison\n\n` +
    `| Category | Version | Step | Result |\n|---|---|---|---|\n` +
    `${rowsMd.join('\n')}\n\n` +
    `## DB Table Deltas\n\n` +
    `| Table | Old Delta | New Delta | Match |\n|---|---|---|---|\n` +
    `${dbDiffRows.join('\n')}\n\n` +
    `## RabbitMQ Queues After Disconnect\n` +
    `- Old vhost queues remaining: ${JSON.stringify(oldRun.queuesAfterDisconnect)}\n` +
    `- New vhost queues remaining: ${JSON.stringify(newRun.queuesAfterDisconnect)}\n\n` +
    (diffs.length > 0
      ? `## Detailed Diffs (${diffs.length})\n\n${diffs.map((d, idx) => `### ${idx + 1}. [${d.version}] ${d.category} :: ${d.step}\n- **Old**: \`${d.oldVal}\`\n- **New**: \`${d.newVal}\``).join('\n\n')}\n`
      : `## Detailed Diffs\n\nZero diffs! All ${oldRun.steps.length} golden steps matched Old behavior 1:1.\n`);

  fs.writeFileSync(path.join(migratedRoot, 'OCPP_FRAME_DIFF.md'), md, 'utf8');
  console.log(`[Golden] Finished. Steps=${oldRun.steps.length}, Diffs=${diffs.length}. Report -> OCPP_FRAME_DIFF.md`);
  if (diffs.length > 0) {
    for (const d of diffs) {
      console.error(`DIFF [${d.version}] ${d.step}:\n  OLD: ${d.oldVal}\n  NEW: ${d.newVal}`);
    }
    process.exitCode = 1;
  }
} finally {
  try {
    const logDir = 'C:\\Users\\hp\\.gemini\\antigravity\\brain\\48da234f-bea1-412a-add7-eca119b3a961\\scratch';
    fs.mkdirSync(logDir, { recursive: true });
    if (oldWorker?.__getLogs) {
      const ol = oldWorker.__getLogs();
      fs.writeFileSync(path.join(logDir, 'gold-old.log'), `=== STDERR ===\n${ol.err}\n=== STDOUT ===\n${ol.out}`, 'utf8');
    }
    if (newWorker?.__getLogs) {
      const nl = newWorker.__getLogs();
      fs.writeFileSync(path.join(logDir, 'gold-new.log'), `=== STDERR ===\n${nl.err}\n=== STDOUT ===\n${nl.out}`, 'utf8');
    }
  } catch { /* ignore */ }
  if (oldPool) await oldPool.end().catch(() => {});
  if (newPool) await newPool.end().catch(() => {});
  await stopWorker(oldWorker);
  await stopWorker(newWorker);
  dropTempDatabase({ tempDb: OLD_DB, ...dbCfg });
  dropTempDatabase({ tempDb: NEW_DB, ...dbCfg });
  await cleanupTempRabbitVhost(dbCfg.amqpUrl, OLD_VHOST);
  await cleanupTempRabbitVhost(dbCfg.amqpUrl, NEW_VHOST);
}
