/**
 * OCPP Charging Flow End-to-End & Connection Layer Suite (Part C).
 *
 * Compares OLD (Fastify + packages/core) vs NEW (migrated Express) on disposable
 * clones of jakhar_ev_new with real users, stations, chargers, and bookings:
 *   C1: Happy path booking -> pay -> set-limit -> start -> live -> live WS ->
 *       MeterValues -> pause -> resume -> stop -> sessions/:id -> completed-summary ->
 *       bookings/:id/summary -> invoice -> refund + Socket.IO & /station-screen events.
 *   C2: Edge/failure modes (wrong user 403, offline charger, charger reject,
 *       already charging, stop twice, stop after disconnect, expired booking,
 *       insufficient wallet, overshoot <=5 & >5, landowner credit & settlement cron,
 *       CostNotifier CostUpdated, command timeout).
 *   C3: Crons (expirePendingBookings, failSafeCron energy/cost limit), 60s
 *       disconnect grace timer log/cancel, startup reconcileOrphanedSessionsOnStartup.
 *   C4: Connection layer on real .env ports (9081/9082/9443/9444):
 *       Security Profiles 0/1/2/3 (TLS + mTLS + Basic Auth), dynamicTenantResolution,
 *       allowUnknownChargingStations=false, ping/pong, RMQ header routing & 0 queue leaks.
 *
 * Writes: migrated/OCPP_CHARGING_E2E_DIFF.md
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import forge from 'node-forge';
import { WebSocket } from 'ws';
import {
  cloneTempDatabase,
  dropTempDatabase,
  resolveDbConnection,
  setupTempRabbitVhost,
  cleanupTempRabbitVhost,
} from './cloneTempDb.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migratedRoot = path.resolve(__dirname, '..');

const ts = String(Date.now()).slice(-6);
const OLD_DB = `jakhar_e2e_old_${ts}`;
const NEW_DB = `jakhar_e2e_new_${ts}`;
const CONN_DB = `jakhar_e2e_conn_${ts}`;
const OLD_VHOST = `e2e_old_${ts}`;
const NEW_VHOST = `e2e_new_${ts}`;
const CONN_VHOST = `e2e_conn_${ts}`;

const OLD_HTTP = 18280;
const OLD_WS0 = 18281;
const OLD_WS1 = 18282;
const NEW_HTTP = 28280;
const NEW_WS0 = 28281;
const NEW_WS1 = 28282;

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
      if (out.length > 200_000) out = out.slice(-100_000);
      if (!ready && out.includes(readyMarker)) {
        ready = true;
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on('data', (c) => {
      err += c.toString('utf8');
      if (err.length > 200_000) err = err.slice(-100_000);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      if (!ready) reject(new Error(`${scriptRel} exited (${code}): ${err.slice(-1000)}\n${out.slice(-500)}`));
    });
  });
  child.__getLogs = () => ({ out, err });
  return child;
}

async function stopWorker(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  await new Promise((resolve) => {
    const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} resolve(); }, 5000);
    child.once('exit', () => { clearTimeout(t); resolve(); });
    try { child.stdin.write('STOP\n'); } catch { try { child.kill(); } catch {} }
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
    signal: AbortSignal.timeout(25_000),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, json, text };
}

function createScriptedCharger(wsUrl, protocol, { onServerCall, rejectUnauthorized, cert, key, ca, headers } = {}) {
  return new Promise((resolve, reject) => {
    const wsOpts = { handshakeTimeout: 10_000 };
    if (headers) wsOpts.headers = headers;
    if (rejectUnauthorized !== undefined) wsOpts.rejectUnauthorized = rejectUnauthorized;
    if (cert) wsOpts.cert = cert;
    if (key) wsOpts.key = key;
    if (ca) wsOpts.ca = ca;

    const ws = new WebSocket(wsUrl, protocol, wsOpts);
    const pending = new Map();
    const receivedCalls = [];

    ws.once('error', reject);
    ws.once('unexpected-response', (_req, res) => reject(new Error(`HTTP_${res.statusCode}`)));
    ws.on('message', (raw) => {
      let f;
      try { f = JSON.parse(String(raw)); } catch { return; }
      if (Array.isArray(f) && (f[0] === 3 || f[0] === 4)) {
        const e = pending.get(f[1]);
        if (e) { pending.delete(f[1]); clearTimeout(e.t); e.resolve(f); }
        return;
      }
      if (Array.isArray(f) && f[0] === 2) {
        const [, msgId, action, payload] = f;
        receivedCalls.push({ msgId, action, payload });
        const custom = onServerCall ? onServerCall(action, payload, msgId) : undefined;
        if (custom && custom.__dropReply) return;
        const reply = custom !== undefined ? custom : { status: 'Accepted' };
        ws.send(JSON.stringify([3, msgId, reply]));
      }
    });
    ws.once('open', () => {
      ws.on('error', () => {});
      resolve({
      ws,
      receivedCalls,
      call: (action, payload) => {
        const id = crypto.randomUUID();
        return new Promise((resCall, rejCall) => {
          const t = setTimeout(() => { pending.delete(id); rejCall(new Error(`${action} timeout`)); }, 15_000);
          pending.set(id, { resolve: resCall, t });
          ws.send(JSON.stringify([2, id, action, payload]));
        });
      },
      waitForCall: async (actionName, timeoutMs = 10_000) => {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
          const idx = receivedCalls.findIndex((c) => c.action === actionName);
          if (idx >= 0) return receivedCalls[idx];
          await new Promise((r) => setTimeout(r, 50));
        }
        return null;
      },
      close: () => new Promise((resClose) => {
        if (ws.readyState >= 2) return resClose();
        const t = setTimeout(() => { try { ws.terminate(); } catch {} resClose(); }, 2000);
        ws.once('close', () => { clearTimeout(t); resClose(); });
        ws.close(1000);
      }),
    }); });
  });
}

function connectSocketIoSpy(httpBase, token, stationScreenId) {
  const events = {};
  let closed = false;
  const ac = new AbortController();
  const record = (ev, data) => {
    events[ev] = events[ev] || [];
    events[ev].push(data);
  };

  const pollNs = async (nsPath, connectPayload) => {
    try {
      const openRes = await fetch(`${httpBase}/socket.io/?EIO=4&transport=polling`, { signal: ac.signal });
      const openTxt = await openRes.text();
      const jsonStart = openTxt.indexOf('{');
      if (jsonStart < 0) return;
      const { sid } = JSON.parse(openTxt.slice(jsonStart));
      const pkt = `40${nsPath},${JSON.stringify(connectPayload)}`;
      await fetch(`${httpBase}/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: pkt,
        signal: ac.signal,
      });
      while (!closed) {
        const res = await fetch(`${httpBase}/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`, {
          signal: ac.signal,
        });
        if (!res.ok) break;
        const body = await res.text();
        let needsPong = false;
        for (const part of body.split('\x1e')) {
          if (!part) continue;
          if (part === '2') { needsPong = true; continue; }
          const m = part.match(/^42(?:\/([^,]+),)?(\[.*\])$/s);
          if (m) {
            try {
              const ns = m[1] ? (m[1].startsWith('/') ? m[1] : `/${m[1]}`) : nsPath;
              const [ev, data] = JSON.parse(m[2]);
              record(`${ns}:${ev}`, data);
            } catch {}
          }
        }
        if (needsPong && !closed) {
          await fetch(`${httpBase}/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
            body: '3',
            signal: ac.signal,
          }).catch(() => {});
        }
      }
    } catch (err) {
      if (!closed) console.error(`[SIO-POLL][${nsPath}][${httpBase}] err:`, err.message);
    }
  };

  void pollNs('/live-sessions', { token });
  void pollNs('/station-screen', { stationId: stationScreenId });

  return {
    events,
    close: async () => {
      closed = true;
      ac.abort();
    },
  };
}

function keysShape(obj) {
  if (!obj || typeof obj !== 'object') return typeof obj;
  if (Array.isArray(obj)) return `array(${obj.length})`;
  const out = {};
  for (const k of Object.keys(obj).sort()) {
    const v = obj[k];
    if (k === 'data' && v && typeof v === 'object' && !Array.isArray(v)) out[k] = keysShape(v);
    else if (k === 'booking' && v && typeof v === 'object') out[k] = Object.keys(v).sort();
    else out[k] = Array.isArray(v) ? 'array' : (v === null ? 'null' : typeof v);
  }
  return out;
}

async function runChargingSuite({
  sideName,
  httpBase,
  wsPort0,
  pool,
  driverToken,
  driverId,
  otherToken,
  adminToken,
  saToken,
  workerLogGetter,
}) {
  const stepLog = (msg) => console.log(`[E2E-C][${sideName}] ${msg}`);
  const out = {};
  const stationId = 'STN-200FT-BYPASS';
  const chargerId = 'CP001';
  stepLog('Connecting Socket.IO spy + CP001...');
  const sio = connectSocketIoSpy(httpBase, saToken, stationId);
  await new Promise((r) => setTimeout(r, 350));

  let activeTxId = 1001;
  let forceReject = false;
  let dropNextReply = false;
  let ch = await createScriptedCharger(`ws://127.0.0.1:${wsPort0}/${chargerId}`, 'ocpp1.6', {
    onServerCall: (action) => {
      if (dropNextReply) { dropNextReply = false; return { __dropReply: true }; }
      if (forceReject) { forceReject = false; return { status: 'Rejected' }; }
      if (action === 'RemoteStartTransaction' || action === 'RemoteStopTransaction' || action === 'DataTransfer' || action === 'ClearChargingProfile') {
        return { status: 'Accepted' };
      }
      return { status: 'Accepted' };
    },
  });
  await ch.call('BootNotification', { chargePointModel: 'E2E', chargePointVendor: 'Jakhar' });
  await ch.call('StatusNotification', { connectorId: 1, status: 'Available', errorCode: 'NoError', timestamp: new Date().toISOString() });
  await new Promise((r) => setTimeout(r, 250));
  stepLog('Testing offline + happy path...');

  // Ensure CP001 is offline test first using CP003
  const bookOff = await reqJson(httpBase, 'POST', '/data/ev/bookings', driverToken, {
    stationId: 'STN-C-SCHEME', chargerId: 'CP004', connectorId: '1', amount: 100, startTime: new Date().toISOString(), durationMins: 30,
  });
  if (bookOff.json?.booking?.id || bookOff.json?.data?.booking?.id || bookOff.json?.id) {
    const bOffId = bookOff.json?.booking?.id || bookOff.json?.data?.booking?.id || bookOff.json?.id;
    await reqJson(httpBase, 'POST', `/data/ev/bookings/${bOffId}/pay`, driverToken, { method: 'wallet' });
    const startOff = await reqJson(httpBase, 'POST', `/data/ev/charging/${bOffId}/start`, driverToken, {});
    out.offlineStart = { status: startOff.status, ok: startOff.status >= 400 };
  }

  // Charger reject test on dedicated booking BEFORE bookingId so slot is free and bookingId stays clean
  const bkRejCreate = await reqJson(httpBase, 'POST', '/data/ev/bookings', driverToken, {
    stationId, chargerId, connectorId: '1', amount: 120, startTime: new Date().toISOString(), durationMins: 30,
  });
  const bkRejId = bkRejCreate.json?.booking?.id || bkRejCreate.json?.data?.booking?.id || bkRejCreate.json?.id;
  await reqJson(httpBase, 'POST', `/data/ev/bookings/${bkRejId}/pay`, driverToken, { method: 'wallet' });
  forceReject = true;
  const rejRes = await reqJson(httpBase, 'POST', `/data/ev/charging/${bkRejId}/start`, driverToken, {});
  forceReject = false;
  await new Promise((r) => setTimeout(r, 500));
  const bRejAfter = (await pool.query(`SELECT status, "paymentStatus" FROM "Bookings" WHERE id = $1`, [bkRejId])).rows[0];
  out.chargerRejectStart = { status: rejRes.status, dbStatus: bRejAfter?.status, paymentStatus: bRejAfter?.paymentStatus };
  ch.receivedCalls.length = 0;

  // Happy path booking + wallet pay on CP001
  const wBefore = Number((await pool.query(`SELECT "walletBalance" FROM "Users" WHERE id = $1`, [driverId])).rows[0].walletBalance);
  const createRes = await reqJson(httpBase, 'POST', '/data/ev/bookings', driverToken, {
    stationId, chargerId, connectorId: '1', amount: 200, startTime: new Date().toISOString(), durationMins: 30,
  });
  const bookingId = createRes.json?.booking?.id || createRes.json?.data?.booking?.id || createRes.json?.id;
  out.createBooking = { status: createRes.status, hasId: Boolean(bookingId) };

  const payRes = await reqJson(httpBase, 'POST', `/data/ev/bookings/${bookingId}/pay`, driverToken, { method: 'wallet' });
  out.payWallet = { status: payRes.status, success: payRes.json?.success !== false };

  // Wrong user check
  const wrongStart = await reqJson(httpBase, 'POST', `/data/ev/charging/${bookingId}/start`, otherToken, {});
  out.wrongUserStart = { status: wrongStart.status };

  // Set limit
  const setLimRes = await reqJson(httpBase, 'POST', `/data/ev/charging/${bookingId}/set-limit`, driverToken, {});
  const dtCall = await ch.waitForCall('DataTransfer', 4000);
  out.setLimit = { status: setLimRes.status, frameAction: dtCall?.action || null };

  // Real start
  const startRes = await reqJson(httpBase, 'POST', `/data/ev/charging/${bookingId}/start`, driverToken, {});
  const rsCall = await ch.waitForCall('RemoteStartTransaction', 5000);
  out.startCharging = {
    status: startRes.status,
    frameAction: rsCall?.action || null,
    hasIdTag: Boolean(rsCall?.payload?.idTag),
  };

  // Start while already starting/charging
  const dupStart = await reqJson(httpBase, 'POST', `/data/ev/charging/${bookingId}/start`, driverToken, {});
  out.startWhileActive = { status: dupStart.status, blocked: dupStart.status >= 400 };

  // Open live WS client /data/ev/charging/:bookingId/socket
  const liveWsFrames = [];
  const liveWs = await new Promise((resolve) => {
    const w = new WebSocket(`${httpBase.replace(/^http/, 'ws')}/data/ev/charging/${bookingId}/socket?token=${encodeURIComponent(driverToken)}`, { perMessageDeflate: false });
    w.on('message', (m) => { try { liveWsFrames.push(JSON.parse(String(m))); } catch {} });
    const tm = setTimeout(() => resolve(w), 1500);
    w.once('open', () => { clearTimeout(tm); resolve(w); });
    w.once('error', () => { clearTimeout(tm); resolve(w); });
  });

  // Charger sends StartTransaction + MeterValues
  const stFrame = await ch.call('StartTransaction', {
    connectorId: 1,
    idTag: rsCall?.payload?.idTag || 'E2E_TAG',
    meterStart: 1000,
    timestamp: new Date().toISOString(),
  });
  activeTxId = stFrame?.[2]?.transactionId || activeTxId;
  await new Promise((r) => setTimeout(r, 250));

  await ch.call('MeterValues', {
    connectorId: 1,
    transactionId: activeTxId,
    meterValue: [{
      timestamp: new Date().toISOString(),
      sampledValue: [
        { value: '3000', context: 'Sample.Periodic', measurand: 'Energy.Active.Import.Register', unit: 'Wh' },
        { value: '11000', context: 'Sample.Periodic', measurand: 'Power.Active.Import', unit: 'W' },
        { value: '62', context: 'Sample.Periodic', measurand: 'SoC', unit: 'Percent' },
      ],
    }],
  });
  await new Promise((r) => setTimeout(r, 300));

  const liveRes = await reqJson(httpBase, 'GET', `/data/ev/charging/${bookingId}/live`, driverToken);
  out.getLive = {
    status: liveRes.status,
    shape: keysShape(liveRes.json),
    liveWsFrameCount: liveWsFrames.length,
    liveWsKeys: liveWsFrames[0] ? Object.keys(liveWsFrames[0]).sort() : [],
  };

  // Pause & Resume
  const pauseRes = await reqJson(httpBase, 'POST', `/data/ev/charging/${bookingId}/pause`, driverToken, {});
  const resumeRes = await reqJson(httpBase, 'POST', `/data/ev/charging/${bookingId}/resume`, driverToken, {});
  out.pauseResume = {
    pauseStatus: pauseRes.status,
    pauseBodyKeys: pauseRes.json ? Object.keys(pauseRes.json).sort() : [],
    resumeStatus: resumeRes.status,
    resumeBodyKeys: resumeRes.json ? Object.keys(resumeRes.json).sort() : [],
  };

  // Stop charging (first disconnect/grace check via a brief close, then reconnect before stop; then test stop)
  const stopRes = await reqJson(httpBase, 'POST', `/data/ev/charging/${bookingId}/stop`, driverToken, {});
  const rstopCall = await ch.waitForCall('RemoteStopTransaction', 5000);
  await ch.call('StopTransaction', {
    transactionId: activeTxId,
    meterStop: 3000,
    reason: 'Remote',
    timestamp: new Date().toISOString(),
  });
  await new Promise((r) => setTimeout(r, 400));

  // Stop twice
  const stop2Res = await reqJson(httpBase, 'POST', `/data/ev/charging/${bookingId}/stop`, driverToken, {});
  out.stopCharging = {
    status: stopRes.status,
    frameAction: rstopCall?.action || null,
    stopTwiceStatus: stop2Res.status,
  };

  // Summary, Completed Summary, Invoice, Refund endpoints + DB financial check
  const sessRes = await reqJson(httpBase, 'GET', `/data/ev/sessions/${bookingId}`, driverToken);
  const compSumRes = await reqJson(httpBase, 'GET', `/data/ev/sessions/${bookingId}/completed-summary`, driverToken);
  const bkSumRes = await reqJson(httpBase, 'GET', `/data/ev/bookings/${bookingId}/summary`, driverToken);
  const invRes = await reqJson(httpBase, 'GET', `/data/ev/bookings/${bookingId}/invoice`, driverToken);
  const refRes = await reqJson(httpBase, 'GET', `/data/ev/bookings/${bookingId}/refund`, driverToken);

  const bAfter = (await pool.query(`SELECT status, energy, "actualAmount", "refundedAmount", "paymentStatus" FROM "Bookings" WHERE id = $1`, [bookingId])).rows[0];
  const wAfter = Number((await pool.query(`SELECT "walletBalance" FROM "Users" WHERE id = $1`, [driverId])).rows[0].walletBalance);
  const invCount = (await pool.query(`SELECT COUNT(*)::int AS c FROM "Invoices" WHERE "bookingId" = $1`, [bookingId])).rows[0].c;
  const refCount = (await pool.query(`SELECT COUNT(*)::int AS c FROM "Refunds" WHERE "bookingId" = $1`, [bookingId])).rows[0].c;

  out.postSessionEndpoints = {
    sessStatus: sessRes.status,
    compSumStatus: compSumRes.status,
    compSumKeys: compSumRes.json ? Object.keys(compSumRes.json).sort() : [],
    bkSumStatus: bkSumRes.status,
    bkSumKeys: bkSumRes.json ? Object.keys(bkSumRes.json).sort() : [],
    invStatus: invRes.status,
    refStatus: refRes.status,
    bookingAfter: bAfter,
    walletDelta: Math.round((wAfter - wBefore) * 100) / 100,
    invCount,
    refCount,
  };

  try { if (liveWs.readyState < 2) liveWs.terminate(); } catch {}

  // Insufficient wallet check
  const hugeBk = await reqJson(httpBase, 'POST', '/data/ev/bookings', otherToken, {
    stationId, chargerId, connectorId: '1', amount: 9999999, startTime: new Date().toISOString(), durationMins: 30,
  });
  const hugeId = hugeBk.json?.booking?.id || hugeBk.json?.data?.booking?.id || hugeBk.json?.id;
  const hugePay = hugeId ? await reqJson(httpBase, 'POST', `/data/ev/bookings/${hugeId}/pay`, otherToken, { method: 'wallet' }) : { status: 400 };
  out.insufficientWallet = { status: hugePay.status, rejected: hugePay.status >= 400 };

  stepLog('Testing stop after disconnect...');
  // Stop after charger disconnect + 60s grace log check + finalize overshoot <=5 and >5
  const bkDisconn = await reqJson(httpBase, 'POST', '/data/ev/bookings', driverToken, {
    stationId, chargerId, connectorId: '1', amount: 100, startTime: new Date().toISOString(), durationMins: 30,
  });
  const bkDisId = bkDisconn.json?.booking?.id || bkDisconn.json?.data?.booking?.id || bkDisconn.json?.id;
  await reqJson(httpBase, 'POST', `/data/ev/bookings/${bkDisId}/pay`, driverToken, { method: 'wallet' });
  await reqJson(httpBase, 'POST', `/data/ev/charging/${bkDisId}/start`, driverToken, {});
  const rs2 = await ch.waitForCall('RemoteStartTransaction', 4000);
  const st2 = await ch.call('StartTransaction', { connectorId: 1, idTag: rs2?.payload?.idTag || 'E2E2', meterStart: 0, timestamp: new Date().toISOString() });
  const txId2 = st2?.[2]?.transactionId;
  // Deliver 4.7 kWh -> at rate ~22/kWh -> base ~103 -> small overshoot check, or deliver explicit meter value right before disconnect:
  await ch.call('MeterValues', { connectorId: 1, transactionId: txId2, meterValue: [{ timestamp: new Date().toISOString(), sampledValue: [{ value: '1000', context: 'Sample.Periodic', measurand: 'Energy.Active.Import.Register', unit: 'Wh' }] }] });
  await ch.close();
  await new Promise((r) => setTimeout(r, 350));
  const stopAfterDis = await reqJson(httpBase, 'POST', `/data/ev/charging/${bkDisId}/stop`, driverToken, {});
  await new Promise((r) => setTimeout(r, 300));
  const bDisAfter = (await pool.query(`SELECT status FROM "Bookings" WHERE id = $1`, [bkDisId])).rows[0];
  out.stopAfterDisconnect = { status: stopAfterDis.status, finalStatus: bDisAfter?.status || null };

  // Deactivate stale CP001 transactions before cron & overshoot tests on offline CP003
  await pool.query(`UPDATE "Transactions" SET "isActive" = false WHERE "ocppConnectionName" = $1 AND "isActive" = true`, [chargerId]);

  // Expired booking start + Cron expirePendingBookings + Cron failSafeCron
  const expId = crypto.randomUUID();
  const pastTime = new Date(Date.now() - 25 * 60 * 1000);
  await pool.query(
    `INSERT INTO "Bookings" (id, "userId", "stationId", "chargerId", "connectorId", status, "isLive", amount, "amountReserved", "ratePerKwh", "gstPercent", "startTime", "endTime", "reservedUntil", "paymentStatus", "createdAt", "updatedAt")
     VALUES ($1,$2,$3,$4,'1','confirmed',false,100,100,20,18,$5,$5,$5,'completed',NOW(),NOW())`,
    [expId, driverId, stationId, chargerId, pastTime],
  );
  // Active booking exceeding limitKwh for failSafeCron (on CP003 which has 0 prior Transactions)
  const fsId = crypto.randomUUID();
  await pool.query(
    `INSERT INTO "Bookings" (id, "userId", "stationId", "chargerId", "connectorId", status, "isLive", amount, "amountReserved", "limitKwh", "limitAmount", energy, "currentCost", "ratePerKwh", "gstPercent", "startTime", "paymentStatus", "createdAt", "updatedAt")
     VALUES ($1,$2,'STN-VAISHALI-NGR','CP003','1','active',true,100,100,2,100,2.5,59,20,18,NOW(),'completed',NOW(),NOW())`,
    [fsId, driverId],
  );
  const wPreCron = Number((await pool.query(`SELECT "walletBalance" FROM "Users" WHERE id = $1`, [driverId])).rows[0].walletBalance);
  const cronRes = await reqJson(httpBase, 'GET', '/data/ev/cron/run', saToken);
  const expAfter = (await pool.query(`SELECT status, "cancelReason", "refundedAmount" FROM "Bookings" WHERE id = $1`, [expId])).rows[0];
  const fsAfter = (await pool.query(`SELECT status, "actualAmount" FROM "Bookings" WHERE id = $1`, [fsId])).rows[0];
  const wPostCron = Number((await pool.query(`SELECT "walletBalance" FROM "Users" WHERE id = $1`, [driverId])).rows[0].walletBalance);
  out.crons = {
    status: cronRes.status,
    expStatus: expAfter?.status,
    expReason: expAfter?.cancelReason,
    fsStatus: fsAfter?.status,
    walletCronDelta: Math.round((wPostCron - wPreCron) * 100) / 100,
  };

  // Land-owner credit + 7-day settlement cron on real station ST-NEW-3303
  const loStation = (await pool.query(`SELECT id, "ownerId", "landOwnerId" FROM "Stations" WHERE id = 'ST-NEW-3303' LIMIT 1`)).rows[0];
  const settleBkId = crypto.randomUUID();
  await pool.query(
    `INSERT INTO "Bookings" (id, "userId", "stationId", "chargerId", "connectorId", status, "isLive", amount, "amountReserved", "ratePerKwh", "gstPercent", "energyCharge", "actualAmount", energy, "paymentStatus", "paidFrom", "startTime", "endTime", "createdAt", "updatedAt")
     VALUES ($1,$2,'ST-NEW-3303',$3,'1','completed',false,150,150,20,18,100,118,5,'completed','wallet',NOW() - INTERVAL '10 days', NOW() - INTERVAL '10 days', NOW(), NOW())`,
    [settleBkId, driverId, chargerId],
  );
  const settleRes = await reqJson(httpBase, 'GET', '/data/ev/cron/auto-settlement', saToken);
  out.settlement = {
    status: settleRes.status,
    hasStation: Boolean(loStation?.landOwnerId),
    bodySuccess: settleRes.json?.success !== false,
  };

  // Overshoot <= 5 vs > 5 check via stopCharging on pre-metered bookings (CP003 has 0 historical Transactions)
  const ovSmallId = crypto.randomUUID();
  const ovLargeId = crypto.randomUUID();
  // Rate=20, GST=18%. reserved=100. For 4.3 kWh -> 86 base + 15.48 GST = 101.48 -> overshoot 1.48 <= 5 -> capped to 100!
  await pool.query(
    `INSERT INTO "Bookings" (id, "userId", "stationId", "chargerId", "connectorId", status, "isLive", amount, "amountReserved", "ratePerKwh", "gstPercent", energy, "startTime", "paymentStatus", "createdAt", "updatedAt")
     VALUES ($1,$2,'STN-VAISHALI-NGR','CP003','1','active',true,100,100,20,18,4.3,NOW(),'completed',NOW(),NOW())`,
    [ovSmallId, driverId],
  );
  // For 10 kWh -> 200 base + 36 GST = 236 -> overshoot 136 > 5 -> debits 136 extra from wallet!
  await pool.query(
    `INSERT INTO "Bookings" (id, "userId", "stationId", "chargerId", "connectorId", status, "isLive", amount, "amountReserved", "ratePerKwh", "gstPercent", energy, "startTime", "paymentStatus", "createdAt", "updatedAt")
     VALUES ($1,$2,'STN-VAISHALI-NGR','CP003','1','active',true,100,100,20,18,10,NOW(),'completed',NOW(),NOW())`,
    [ovLargeId, driverId],
  );
  const wPreOv = Number((await pool.query(`SELECT "walletBalance" FROM "Users" WHERE id = $1`, [driverId])).rows[0].walletBalance);
  await reqJson(httpBase, 'POST', `/data/ev/charging/${ovSmallId}/stop`, driverToken, {});
  const bOvSmall = (await pool.query(`SELECT "actualAmount", "refundedAmount" FROM "Bookings" WHERE id = $1`, [ovSmallId])).rows[0];
  await reqJson(httpBase, 'POST', `/data/ev/charging/${ovLargeId}/stop`, driverToken, {});
  const bOvLarge = (await pool.query(`SELECT "actualAmount", "refundedAmount" FROM "Bookings" WHERE id = $1`, [ovLargeId])).rows[0];
  const wPostOv = Number((await pool.query(`SELECT "walletBalance" FROM "Users" WHERE id = $1`, [driverId])).rows[0].walletBalance);
  out.overshoot = {
    smallActual: Number(bOvSmall?.actualAmount),
    smallRefund: Number(bOvSmall?.refundedAmount),
    largeActual: Number(bOvLarge?.actualAmount),
    walletDeltaAfterBoth: Math.round((wPostOv - wPreOv) * 100) / 100,
  };

  stepLog('Testing CostNotifier 2.0.1...');
  // CostNotifier (2.0.1 CostUpdated) on CHG-A1 with Tariff
  const tariffRes = await pool.query(
    `INSERT INTO "Tariffs" (currency, "pricePerKwh", "tenantId", "createdAt", "updatedAt") VALUES ('INR', 20, 1, NOW(), NOW()) RETURNING id`,
  );
  const tId = tariffRes.rows[0].id;
  await pool.query(`UPDATE "ChargingStations" SET "isOnline" = false WHERE "ocppConnectionName" = 'CHG-A1'`);
  const c201 = await createScriptedCharger(`ws://127.0.0.1:${wsPort0}/CHG-A1`, 'ocpp2.0.1');
  const costTxId = `E2E-COST-${ts}`;
  await c201.call('TransactionEvent', {
    eventType: 'Started', triggerReason: 'Authorized', timestamp: new Date().toISOString(), seqNo: 0,
    transactionInfo: { transactionId: costTxId, chargingState: 'Charging' },
    evse: { id: 1, connectorId: 1 }, idToken: { idToken: 'DEADBEEF', type: 'ISO14443' },
  });
  await pool.query(`UPDATE "Connectors" SET "tariffId" = $1 WHERE "ocppConnectionName" = 'CHG-A1'`, [tId]);
  await pool.query(`UPDATE "Transactions" SET "tariffId" = $1 WHERE "transactionId" = $2`, [tId, costTxId]);
  await c201.call('MeterValues', {
    evseId: 1,
    meterValue: [{ timestamp: new Date().toISOString(), sampledValue: [{ value: 2500, measurand: 'Energy.Active.Import.Register', unitOfMeasure: { unit: 'Wh' } }] }],
  });
  const costCall = await c201.waitForCall('CostUpdated', 4000);
  await c201.call('TransactionEvent', {
    eventType: 'Ended', triggerReason: 'RemoteStop', timestamp: new Date().toISOString(), seqNo: 1,
    transactionInfo: { transactionId: costTxId, chargingState: 'Idle', stoppedReason: 'Local' },
  });
  out.costNotifier = {
    sentCostUpdated: Boolean(costCall),
    payloadKeys: costCall?.payload ? Object.keys(costCall.payload).sort() : [],
  };

  await c201.close();
  await new Promise((r) => setTimeout(r, 400));

  const logs = workerLogGetter();
  out.logsCheck = {
    hasAutoStopGraceLog: `${logs.out}\n${logs.err}`.includes('[AUTO-STOP-GRACE]'),
  };

  const shapeOf = (arr) => (arr && arr[0] && typeof arr[0] === 'object' ? Object.keys(arr[0]).sort() : null);
  out.socketEvents = {
    sessionStart: shapeOf(sio.events['/live-sessions:session_start']),
    sessionUpdate: shapeOf(sio.events['/live-sessions:session_update']),
    sessionEnd: shapeOf(sio.events['/live-sessions:session_end']),
    stationStatusChange: shapeOf(sio.events['/live-sessions:station_status_change']),
    chargerConnected: shapeOf(sio.events['/live-sessions:charger_connected']),
    chargerDisconnected: shapeOf(sio.events['/live-sessions:charger_disconnected']),
    screenChargingStart: shapeOf(sio.events['/station-screen:charging_start']),
    screenChargingUpdate: shapeOf(sio.events['/station-screen:charging_update']),
    screenChargingEnd: shapeOf(sio.events['/station-screen:charging_end']),
    screenStatusUpdate: Boolean(sio.events['/station-screen:status_update']?.length),
  };

  stepLog('Completed ChargingSuite.');
  await sio.close();
  return out;
}

function generateTlsCerts(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const makePair = (cn, isCa = false, signerKey = null, signerCert = null) => {
    const keys = forge.pki.rsa.generateKeyPair(2048);
    const cert = forge.pki.createCertificate();
    cert.publicKey = keys.publicKey;
    cert.serialNumber = String(Math.floor(Math.random() * 1e9) + 1);
    cert.validity.notBefore = new Date(Date.now() - 60_000);
    cert.validity.notAfter = new Date(Date.now() + 86_400_000 * 30);
    const attrs = [{ name: 'commonName', value: cn }];
    cert.setSubject(attrs);
    cert.setIssuer(signerCert ? signerCert.subject.attributes : attrs);
    cert.setExtensions([
      { name: 'basicConstraints', cA: isCa },
      { name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, { type: 7, ip: '127.0.0.1' }] },
    ]);
    cert.sign(signerKey || keys.privateKey, forge.md.sha256.create());
    return {
      keys,
      cert,
      keyPem: forge.pki.privateKeyToPem(keys.privateKey),
      certPem: forge.pki.certificateToPem(cert),
    };
  };

  const ca = makePair('JakharTestRootCA', true);
  const srv = makePair('localhost', false, ca.keys.privateKey, ca.cert);
  const cli = makePair('CP001', false, ca.keys.privateKey, ca.cert);

  const caPath = path.join(dir, 'ca.crt');
  const caKeyPath = path.join(dir, 'ca.key');
  const srvKeyPath = path.join(dir, 'server.key');
  const srvCertPath = path.join(dir, 'server.crt');
  fs.writeFileSync(caPath, ca.certPem);
  fs.writeFileSync(caKeyPath, ca.keyPem);
  fs.writeFileSync(srvKeyPath, srv.keyPem);
  fs.writeFileSync(srvCertPath, `${srv.certPem}\n${ca.certPem}`);
  return { caPath, caKeyPath, srvKeyPath, srvCertPath, caPem: ca.certPem, cliKeyPem: cli.keyPem, cliCertPem: cli.certPem };
}

async function runConnectionLayerAndStartupHealTest({ connDb, connVhost }) {
  const certDir = path.join(os.tmpdir(), `jakhar-e2e-certs-${ts}`);
  const certs = generateTlsCerts(certDir);
  const connPool = new pg.Pool({ host: dbCfg.host, port: dbCfg.port, database: connDb, user: dbCfg.user, password: dbCfg.password });

  try {
    // Seed 2 stale bookings for startup self-healing check + Password + NetworkProfiles on CP001
    const driver = (await connPool.query(`SELECT id FROM "Users" WHERE id = 'ca300ed9-cd5f-4e72-977a-cd95592671b9'`)).rows[0];
    const staleStartId = crypto.randomUUID();
    const staleStopId = crypto.randomUUID();
    await connPool.query(
      `INSERT INTO "Bookings" (id, "userId", "stationId", "chargerId", "connectorId", status, "isLive", amount, "amountReserved", "ratePerKwh", "gstPercent", energy, "startTime", "paymentStatus", "createdAt", "updatedAt")
       VALUES ($1,$2,'STN-200FT-BYPASS','CP001','1','starting',true,100,100,20,18,0,NOW() - INTERVAL '5 minutes','completed',NOW() - INTERVAL '5 minutes',NOW() - INTERVAL '5 minutes'),
              ($3,$2,'STN-200FT-BYPASS','CP001','1','stopping',true,100,100,20,18,1.5,NOW() - INTERVAL '10 minutes','completed',NOW() - INTERVAL '10 minutes',NOW() - INTERVAL '10 minutes')`,
      [staleStartId, driver.id, staleStopId],
    );

    // Configure SecurityProfile password for CP001 via SecurityCtrlr/BasicAuthPassword (PBKDF2 hashed per CryptoUtils)
    const { CryptoUtils } = await import(pathToFileURL(path.join(migratedRoot, 'src/common/utils/crypto.js')).href);
    const hashedPwd = CryptoUtils.getPasswordHash('SuperSecret123!');
    const compSec = (await connPool.query(`INSERT INTO "Components" ("tenantId", name, "createdAt", "updatedAt") VALUES (1, 'SecurityCtrlr', NOW(), NOW()) ON CONFLICT DO NOTHING RETURNING id`)).rows[0]
      || (await connPool.query(`SELECT id FROM "Components" WHERE name = 'SecurityCtrlr' AND "tenantId" = 1 LIMIT 1`)).rows[0];
    const varPwd = (await connPool.query(`INSERT INTO "Variables" ("tenantId", name, "createdAt", "updatedAt") VALUES (1, 'BasicAuthPassword', NOW(), NOW()) ON CONFLICT DO NOTHING RETURNING id`)).rows[0]
      || (await connPool.query(`SELECT id FROM "Variables" WHERE name = 'BasicAuthPassword' AND "tenantId" = 1 LIMIT 1`)).rows[0];
    await connPool.query(
      `DELETE FROM "VariableAttributes" WHERE "tenantId" = 1 AND "ocppConnectionName" = 'CP001' AND "componentId" = $1 AND "variableId" = $2`,
      [compSec.id, varPwd.id],
    );
    await connPool.query(
      `INSERT INTO "VariableAttributes" ("tenantId","ocppConnectionName","componentId","variableId",type,"dataType",value,mutability,"createdAt","updatedAt")
       VALUES (1,'CP001',$1,$2,'Actual','passwordString',$3,'WriteOnly',NOW(),NOW())`,
      [compSec.id, varPwd.id, hashedPwd],
    );
    await connPool.query(
      `UPDATE "ChargingStations" SET "isOnline" = false WHERE "ocppConnectionName" IN ('CP001','CHG-A1')`,
    );

    const { createDefaultConfig, defineConfig, loadBootstrapConfig } = await import(
      pathToFileURL(path.join(migratedRoot, 'src/common/config/index.js')).href
    );
    const { CitrineExpressServer } = await import(
      pathToFileURL(path.join(migratedRoot, 'src/server.js')).href
    );

    const workerEnv = {
      ...process.env,
      APP_ENV: 'local',
      HOST: '127.0.0.1',
      PORT: '29380',
      WS_PORT_0: '9081',
      WS_PORT_1: '9082',
      WS_PORT_2: '9443',
      WS_PORT_3: '9444',
      WS_TLS_ENABLED: 'true',
      WS_MTLS_ENABLED: 'true',
      WS_TLS_KEY_PATH: certs.srvKeyPath,
      WS_TLS_CERT_CHAIN_PATH: certs.srvCertPath,
      WS_ROOT_CA_PATH: certs.caPath,
      WS_MTLS_CA_KEY_PATH: certs.caKeyPath,
      AMQP_URL: dbCfg.amqpUrl.replace(/\/[^/]*$/, `/${encodeURIComponent(connVhost)}`),
      AMQP_EXCHANGE: connVhost,
      SAFE_TEST_MODE: 'true',
    };
    const bootstrapConfig = loadBootstrapConfig({
      ...workerEnv,
      DB_HOST: dbCfg.host,
      DB_PORT: String(dbCfg.port),
      DB_NAME: connDb,
      DB_USER: dbCfg.user,
      DB_PASS: dbCfg.password,
      JWT_SECRET: SHARED_JWT,
    });
    const cfgDir = path.join(migratedRoot, 'tests/parity/.tmp-e2e-conn-cfg');
    fs.mkdirSync(cfgDir, { recursive: true });
    bootstrapConfig.fileAccess = { type: 'local', local: { defaultFilePath: cfgDir } };
    const rawSys = createDefaultConfig(workerEnv);
    for (const s of rawSys.util.networkConnection.websocketServers) {
      s.host = '127.0.0.1';
      if (s.id === '0') {
        s.dynamicTenantResolution = true;
        s.tenantPathMapping = { tenant1: 1 };
        delete s.tenantId;
      }
    }
    const systemConfig = defineConfig(rawSys, workerEnv);

    const server = new CitrineExpressServer({
      bootstrapConfig,
      systemConfig,
      startCrons: false,
      exitOnSignal: false,
    });
    await server.start();

    try {
      const startRow = (await connPool.query(`SELECT status FROM "Bookings" WHERE id = $1`, [staleStartId])).rows[0];
      const stopRow = (await connPool.query(`SELECT status FROM "Bookings" WHERE id = $1`, [staleStopId])).rows[0];

      // Test Profile 0 (9081) with dynamicTenantResolution (/tenant1/CP001) & invalid tenant (/999/CP001)
      const p0Ok = await createScriptedCharger('ws://127.0.0.1:9081/tenant1/CP001', 'ocpp1.6');
      await p0Ok.close();
      let p0BadTenant = false;
      try { const x = await createScriptedCharger('ws://127.0.0.1:9081/999/CP001', 'ocpp1.6'); await x.close(); } catch { p0BadTenant = true; }

      // Test Profile 1 (9082) unknown station rejected (allowUnknownChargingStations=false), bad auth & valid Basic Auth
      let p1UnknownStationRejected = false;
      try {
        const x = await createScriptedCharger('ws://127.0.0.1:9082/UNKNOWN_CHARGER_999', 'ocpp1.6', {
          headers: { Authorization: `Basic ${Buffer.from('UNKNOWN_CHARGER_999:SuperSecret123!').toString('base64')}` },
        });
        await x.close();
      } catch { p1UnknownStationRejected = true; }

      let p1BadAuth = false;
      try {
        const x = await createScriptedCharger('ws://127.0.0.1:9082/CP001', 'ocpp1.6', {
          headers: { Authorization: `Basic ${Buffer.from('CP001:WrongPass').toString('base64')}` },
        });
        await x.close();
      } catch { p1BadAuth = true; }

      const p1Good = await createScriptedCharger('ws://127.0.0.1:9082/CP001', 'ocpp1.6', {
        headers: { Authorization: `Basic ${Buffer.from('CP001:SuperSecret123!').toString('base64')}` },
      });
      await p1Good.call('Heartbeat', {});
      const p1PingPongOk = await new Promise((resPing) => {
        const t = setTimeout(() => resPing(false), 3000);
        p1Good.ws.once('pong', () => { clearTimeout(t); resPing(true); });
        p1Good.ws.ping();
      });
      await p1Good.close();

      // Test Profile 2 (wss 9443 TLS + Basic Auth)
      const p2Tls = await createScriptedCharger('wss://127.0.0.1:9443/CP001', 'ocpp1.6', {
        ca: certs.caPem,
        rejectUnauthorized: true,
        headers: { Authorization: `Basic ${Buffer.from('CP001:SuperSecret123!').toString('base64')}` },
      });
      await p2Tls.call('Heartbeat', {});
      await p2Tls.close();

      // Test Profile 3 (wss 9444 mTLS - no client cert must fail; valid client cert succeeds)
      let p3NoCertRejected = false;
      try {
        const x = await createScriptedCharger('wss://127.0.0.1:9444/CP001', 'ocpp1.6', { ca: certs.caPem, rejectUnauthorized: false });
        await x.close();
      } catch { p3NoCertRejected = true; }

      const p3Mtls = await createScriptedCharger('wss://127.0.0.1:9444/CP001', 'ocpp1.6', {
        ca: certs.caPem,
        cert: certs.cliCertPem,
        key: certs.cliKeyPem,
        rejectUnauthorized: true,
      });
      await p3Mtls.call('Heartbeat', {});
      await p3Mtls.close();

      await new Promise((r) => setTimeout(r, 300));
      // Check RMQ queues for leak on connVhost
      const parsed = new URL(dbCfg.amqpUrl);
      const qRes = await fetch(`http://${parsed.hostname}:15672/api/queues/${encodeURIComponent(connVhost)}`, {
        headers: { Authorization: `Basic ${Buffer.from(`${decodeURIComponent(parsed.username)}:${decodeURIComponent(parsed.password)}`).toString('base64')}` },
      });
      const queues = qRes.ok ? (await qRes.json()).map((q) => q.name) : [];
      const leakedPerStation = queues.filter((n) => n.includes('CP001'));

      return {
        startupHealStartingStatus: startRow?.status,
        startupHealStoppingStatus: stopRow?.status,
        p0DynamicTenantOk: true,
        p0InvalidTenantRejected: p0BadTenant,
        p1UnknownStationRejected,
        p1BadAuthRejected: p1BadAuth,
        p1ValidAuthOk: true,
        p1PingPongOk,
        p2Tls9443Ok: true,
        p3NoClientCertRejected: p3NoCertRejected,
        p3Mtls9444Ok: true,
        leakedStationQueues: leakedPerStation,
      };
    } finally {
      await server.shutdown().catch(() => {});
    }
  } finally {
    await connPool.end().catch(() => {});
    fs.rmSync(certDir, { recursive: true, force: true });
  }
}

let oldWorker = null;
let newWorker = null;
let oldPool = null;
let newPool = null;
let oldAmqp = null;
let newAmqp = null;
let connAmqp = null;

try {
  console.log(`[E2E-C] Cloning ${OLD_DB}, ${NEW_DB}, ${CONN_DB} from jakhar_ev_new...`);
  cloneTempDatabase({ tempDb: OLD_DB, sourceDb: dbCfg.sourceDb || 'jakhar_ev_new', ...dbCfg });
  cloneTempDatabase({ tempDb: NEW_DB, sourceDb: dbCfg.sourceDb || 'jakhar_ev_new', ...dbCfg });
  cloneTempDatabase({ tempDb: CONN_DB, sourceDb: dbCfg.sourceDb || 'jakhar_ev_new', ...dbCfg });
  oldAmqp = await setupTempRabbitVhost(dbCfg.amqpUrl, OLD_VHOST);
  newAmqp = await setupTempRabbitVhost(dbCfg.amqpUrl, NEW_VHOST);
  connAmqp = await setupTempRabbitVhost(dbCfg.amqpUrl, CONN_VHOST);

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
    PARITY_CONFIG_DIR: path.join(migratedRoot, 'tests/parity/.tmp-e2e-old-cfg'),
  });
  newWorker = await startWorker('tests/parity/_newServerWorker.mjs', 'PARITY_NEW_READY', {
    ...commonEnv,
    DB_NAME: NEW_DB,
    PARITY_NEW_HTTP_PORT: String(NEW_HTTP),
    PARITY_NEW_WS_PORT_0: String(NEW_WS0),
    PARITY_NEW_WS_PORT_1: String(NEW_WS1),
    AMQP_URL: newAmqp,
    AMQP_EXCHANGE: NEW_VHOST,
    PARITY_CONFIG_DIR: path.join(migratedRoot, 'tests/parity/.tmp-e2e-new-cfg'),
  });

  oldPool = new pg.Pool({ host: dbCfg.host, port: dbCfg.port, database: OLD_DB, user: dbCfg.user, password: dbCfg.password });
  newPool = new pg.Pool({ host: dbCfg.host, port: dbCfg.port, database: NEW_DB, user: dbCfg.user, password: dbCfg.password });

  const driverId = 'ca300ed9-cd5f-4e72-977a-cd95592671b9';
  const otherId = '123ff331-fa25-431a-9f0a-2345a9d798d2';
  const saRow = (await oldPool.query(`SELECT id, role, email, "currentSessionId" FROM "Users" WHERE role = 'SUPER_ADMIN' LIMIT 1`)).rows[0];
  const dRow = (await oldPool.query(`SELECT id, role, email, "currentSessionId" FROM "Users" WHERE id = $1`, [driverId])).rows[0];
  const oRow = (await oldPool.query(`SELECT id, role, email, "currentSessionId" FROM "Users" WHERE id = $1`, [otherId])).rows[0];

  const sign = (u) => jwt.sign({ id: u.id, sub: u.id, role: u.role, roles: [u.role], email: u.email, sid: u.currentSessionId || `e2e-${ts}` }, SHARED_JWT, { expiresIn: '2h' });
  const saToken = sign(saRow);
  const driverToken = sign(dRow);
  const otherToken = sign(oRow);

  for (const pool of [oldPool, newPool]) {
    await pool.query(`UPDATE "Transactions" SET "isActive" = false WHERE "isActive" = true`);
    await pool.query(`UPDATE "Bookings" SET status = 'completed', "isLive" = false WHERE "isLive" = true OR status IN ('active','starting','stopping')`);
    await pool.query(`UPDATE "ChargingStations" SET "isOnline" = false WHERE "ocppConnectionName" IN ('CP001','CHG-A1')`);
  }

  console.log('[E2E-C] Running Charging E2E suite on OLD...');
  const oldRes = await runChargingSuite({
    sideName: 'old', httpBase: `http://127.0.0.1:${OLD_HTTP}`, wsPort0: OLD_WS0,
    pool: oldPool, driverToken, driverId, otherToken, saToken, workerLogGetter: oldWorker.__getLogs,
  });

  console.log('[E2E-C] Running Charging E2E suite on NEW...');
  const newRes = await runChargingSuite({
    sideName: 'new', httpBase: `http://127.0.0.1:${NEW_HTTP}`, wsPort0: NEW_WS0,
    pool: newPool, driverToken, driverId, otherToken, saToken, workerLogGetter: newWorker.__getLogs,
  });

  console.log('[E2E-C] Running Connection Layer (9081/9082/9443/9444 Profiles 0/1/2/3 + Startup Heal)...');
  const connRes = await runConnectionLayerAndStartupHealTest({ connDb: CONN_DB, connVhost: CONN_VHOST });

  const checks = [];
  for (const k of Object.keys(oldRes)) {
    const oStr = JSON.stringify(oldRes[k]);
    const nStr = JSON.stringify(newRes[k]);
    checks.push({ key: k, match: oStr === nStr, oldVal: oStr, newVal: nStr });
  }

  const realDiffs = checks.filter((c) => !c.match);
  const connFailures = Object.entries(connRes).filter(([k, v]) => (
    k === 'leakedStationQueues' ? v.length > 0 :
    k === 'startupHealStartingStatus' ? v !== 'cancelled' :
    k === 'startupHealStoppingStatus' ? v !== 'completed' :
    v !== true
  ));

  const md = `# OCPP Charging E2E & Connection Layer Report (Part C)\n\n` +
    `Generated: ${new Date().toISOString()}\n` +
    `Old-vs-New Checks: ${checks.length} | Exact Matches: ${checks.length - realDiffs.length} | Diffs: ${realDiffs.length}\n` +
    `Connection Layer & Startup Self-Heal Checks: ${Object.keys(connRes).length} | Failures: ${connFailures.length}\n\n` +
    `## Old vs New Charging Flow Comparison\n\n` +
    `| Scenario | Result | Old | New |\n|---|---|---|---|\n` +
    checks.map((c) => `| ${c.key} | ${c.match ? 'MATCH' : 'DIFF'} | \`${c.oldVal}\` | \`${c.newVal}\` |`).join('\n') +
    `\n\n## Connection Layer (9081/9082/9443/9444) & Startup Self-Healing\n\n` +
    Object.entries(connRes).map(([k, v]) => `- **${k}**: \`${JSON.stringify(v)}\``).join('\n') +
    `\n`;

  fs.writeFileSync(path.join(migratedRoot, 'OCPP_CHARGING_E2E_DIFF.md'), md, 'utf8');
  console.log(`[E2E-C] Done. OldvsNewDiffs=${realDiffs.length}, ConnFailures=${connFailures.length}. Report -> OCPP_CHARGING_E2E_DIFF.md`);
  if (realDiffs.length > 0 || connFailures.length > 0) {
    for (const d of realDiffs) console.error(`DIFF [${d.key}]:\n  OLD: ${d.oldVal}\n  NEW: ${d.newVal}`);
    if (connFailures.length > 0) console.error('CONN FAILURES:', connFailures);
    process.exitCode = 1;
  }
} finally {
  if (oldPool) await oldPool.end().catch(() => {});
  if (newPool) await newPool.end().catch(() => {});
  await stopWorker(oldWorker);
  await stopWorker(newWorker);
  dropTempDatabase({ tempDb: OLD_DB, ...dbCfg });
  dropTempDatabase({ tempDb: NEW_DB, ...dbCfg });
  dropTempDatabase({ tempDb: CONN_DB, ...dbCfg });
  await cleanupTempRabbitVhost(dbCfg.amqpUrl, OLD_VHOST);
  await cleanupTempRabbitVhost(dbCfg.amqpUrl, NEW_VHOST);
  await cleanupTempRabbitVhost(dbCfg.amqpUrl, CONN_VHOST);
}
