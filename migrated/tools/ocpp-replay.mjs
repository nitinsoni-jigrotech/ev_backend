#!/usr/bin/env node
/**
 * OCPP Frame Recording Replayer & Comparator
 *
 * Reads an NDJSON file recorded by tools/ocpp-record-proxy.mjs, replays every
 * charger->server Call against the NEW server (or any OCPP WS target), and diffs
 * each CallResult / CallError against the recorded server->charger response.
 *
 * Usage:
 *   node tools/ocpp-replay.mjs --file ocpp-frames-recording.ndjson --target ws://127.0.0.1:9081
 */

import fs from 'node:fs';
import { WebSocket } from 'ws';

function parseArgs(argv) {
  const opts = {
    file: 'ocpp-frames-recording.ndjson',
    target: 'ws://127.0.0.1:9081',
    password: process.env.OCPP_SIM_PASSWORD || '',
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--file' && argv[i + 1]) opts.file = argv[++i];
    else if (a === '--target' && argv[i + 1]) opts.target = argv[++i];
    else if (a === '--password' && argv[i + 1]) opts.password = argv[++i];
    else if (a === '--json') opts.json = true;
  }
  return opts;
}

const VOLATILE_KEYS = new Set(['currentTime', 'timestamp', 'transactionId', 'generatedAt']);
function normalizeValue(val) {
  if (Array.isArray(val)) return val.map(normalizeValue);
  if (val && typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val).sort()) {
      if (VOLATILE_KEYS.has(k)) {
        out[k] = typeof val[k];
      } else {
        out[k] = normalizeValue(val[k]);
      }
    }
    return out;
  }
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(val)) return '<ISO>';
  return val;
}

function stableJson(val) {
  return JSON.stringify(normalizeValue(val));
}

const opts = parseArgs(process.argv.slice(2));
const rawLines = fs.readFileSync(opts.file, 'utf8').split(/\r?\n/).filter(Boolean);
const events = rawLines.map((l) => JSON.parse(l));

// Group recorded server responses by msgId
const expectedByMsgId = new Map();
const sessions = new Map();

for (const ev of events) {
  const f = ev.frame;
  if (!Array.isArray(f)) continue;
  if (ev.direction === 'server->charger' && (f[0] === 3 || f[0] === 4)) {
    expectedByMsgId.set(f[1], f);
  }
  if (ev.direction === 'charger->server' && f[0] === 2) {
    const sessionKey = `${ev.protocol}::${ev.path}`;
    if (!sessions.has(sessionKey)) {
      sessions.set(sessionKey, { protocol: ev.protocol, path: ev.path, calls: [] });
    }
    sessions.get(sessionKey).calls.push(ev);
  }
}

const targetBase = new URL(opts.target);
const diffs = [];
let compared = 0;

for (const sess of sessions.values()) {
  const wsUrl = new URL(targetBase.toString());
  wsUrl.pathname = `${targetBase.pathname.replace(/\/$/, '')}${sess.path}`;
  const stationId = decodeURIComponent(sess.path.split('/').filter(Boolean).pop() || '');
  const headers = opts.password
    ? { Authorization: `Basic ${Buffer.from(`${stationId}:${opts.password}`).toString('base64')}` }
    : {};

  const ws = await new Promise((resolve, reject) => {
    const client = new WebSocket(wsUrl.toString(), sess.protocol, { headers, handshakeTimeout: 10_000 });
    client.once('open', () => resolve(client));
    client.once('error', reject);
  });

  const pending = new Map();
  ws.on('message', (raw) => {
    const f = JSON.parse(String(raw));
    if ((f[0] === 3 || f[0] === 4) && pending.has(f[1])) {
      const p = pending.get(f[1]);
      pending.delete(f[1]);
      clearTimeout(p.t);
      p.resolve(f);
    } else if (f[0] === 2) {
      ws.send(JSON.stringify([3, f[1], { status: 'Accepted' }]));
    }
  });

  for (const callEv of sess.calls) {
    const [, msgId, action, payload] = callEv.frame;
    const expected = expectedByMsgId.get(msgId);
    const actual = await new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        pending.delete(msgId);
        reject(new Error(`Timeout replaying ${action} (${msgId})`));
      }, 15_000);
      pending.set(msgId, { resolve, t });
      ws.send(JSON.stringify([2, msgId, action, payload]));
    });

    compared += 1;
    if (expected) {
      const expType = expected[0];
      const actType = actual[0];
      const expNorm = expType === 3 ? stableJson(expected[2]) : `${expected[2]}:${expected[3]}`;
      const actNorm = actType === 3 ? stableJson(actual[2]) : `${actual[2]}:${actual[3]}`;
      if (expType !== actType || expNorm !== actNorm) {
        diffs.push({
          protocol: sess.protocol,
          path: sess.path,
          action,
          msgId,
          expected,
          actual,
        });
      }
    }
  }

  await new Promise((resClose) => {
    ws.once('close', resClose);
    ws.close(1000);
  });
}

if (opts.json) {
  console.log(JSON.stringify({ compared, diffCount: diffs.length, diffs }, null, 2));
} else {
  console.log(`[ocpp-replay] Replayed ${compared} calls across ${sessions.size} session(s); diffs=${diffs.length}`);
  for (const d of diffs) {
    console.error(`  DIFF [${d.protocol}] ${d.action} (${d.msgId}):\n    expected: ${JSON.stringify(d.expected)}\n    actual:   ${JSON.stringify(d.actual)}`);
  }
}

process.exit(diffs.length === 0 ? 0 : 1);
