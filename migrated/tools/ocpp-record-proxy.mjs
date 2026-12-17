#!/usr/bin/env node
/**
 * Transparent OCPP WebSocket Proxy & Env-Gated Frame Recorder
 *
 * Charger (or tools/ocpp-sim.mjs) connects to this proxy; the proxy forwards
 * every WebSocket frame (including OCPP subprotocol and path) to the OLD server.
 *
 * Recording is OFF by default and strictly env-gated (OCPP_PROXY_RECORD=true).
 * Authorization headers and passwords are NEVER written to disk or printed to logs.
 *
 * Usage:
 *   OCPP_PROXY_RECORD=true OCPP_RECORD_FILE=frames.ndjson \
 *     node tools/ocpp-record-proxy.mjs --listen 9181 --target ws://127.0.0.1:9081
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';

function parseArgs(argv) {
  const opts = {
    listen: Number(process.env.OCPP_PROXY_PORT || 9181),
    host: process.env.OCPP_PROXY_HOST || '0.0.0.0',
    target: process.env.OCPP_PROXY_TARGET || 'ws://127.0.0.1:9081',
    recordFile: process.env.OCPP_RECORD_FILE || 'ocpp-frames-recording.ndjson',
    record: process.env.OCPP_PROXY_RECORD === 'true',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--listen' && argv[i + 1]) opts.listen = Number(argv[++i]);
    else if (a === '--host' && argv[i + 1]) opts.host = argv[++i];
    else if (a === '--target' && argv[i + 1]) opts.target = argv[++i];
    else if (a === '--out' && argv[i + 1]) opts.recordFile = argv[++i];
  }
  return opts;
}

const REDACTED_KEYS = new Set([
  'authorization',
  'password',
  'basicauthpassword',
  'secret',
  'sharedsecret',
  'token',
  'csr',
]);

function redactFramePayload(val) {
  if (Array.isArray(val)) return val.map(redactFramePayload);
  if (val && typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (REDACTED_KEYS.has(k.toLowerCase())) {
        out[k] = '<REDACTED>';
      } else {
        out[k] = redactFramePayload(v);
      }
    }
    return out;
  }
  return val;
}

const opts = parseArgs(process.argv.slice(2));
const targetUrlBase = new URL(opts.target);
let seq = 0;
let recordStream = null;

if (opts.record) {
  const outPath = path.resolve(opts.recordFile);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  recordStream = fs.createWriteStream(outPath, { flags: 'a' });
  console.log(`[ocpp-record-proxy] Recording ENABLED -> ${outPath} (secrets redacted)`);
} else {
  console.log('[ocpp-record-proxy] Recording OFF (set OCPP_PROXY_RECORD=true to enable)');
}

function recordEvent(entry) {
  if (!opts.record || !recordStream) return;
  seq += 1;
  recordStream.write(`${JSON.stringify({ seq, ts: new Date().toISOString(), ...entry })}\n`);
}

const httpServer = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ status: 'ok', recording: opts.record, target: opts.target }));
});

const wss = new WebSocketServer({
  noServer: true,
  handleProtocols: (protocols) => {
    for (const p of ['ocpp2.1', 'ocpp2.0.1', 'ocpp1.6']) {
      if (protocols.has(p)) return p;
    }
    return protocols.values().next().value || false;
  },
});

httpServer.on('upgrade', (req, socket, head) => {
  const requestedProtos = String(req.headers['sec-websocket-protocol'] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const reqUrl = new URL(req.url || '/', 'http://localhost');
  const upstreamUrl = new URL(targetUrlBase.toString());
  upstreamUrl.pathname =
    `${targetUrlBase.pathname.replace(/\/$/, '')}${reqUrl.pathname}` || '/';
  upstreamUrl.search = reqUrl.search;

  const forwardHeaders = {};
  if (req.headers.authorization) forwardHeaders.Authorization = req.headers.authorization;
  if (req.headers['x-forwarded-for']) forwardHeaders['X-Forwarded-For'] = req.headers['x-forwarded-for'];

  const upstream = new WebSocket(
    upstreamUrl.toString(),
    requestedProtos.length > 0 ? requestedProtos : undefined,
    { headers: forwardHeaders, handshakeTimeout: 10_000 },
  );

  let acceptedByUpstream = false;
  upstream.once('unexpected-response', (_uReq, uRes) => {
    socket.write(`HTTP/1.1 ${uRes.statusCode || 502} ${uRes.statusMessage || 'Bad Gateway'}\r\n\r\n`);
    socket.destroy();
  });

  upstream.once('error', (err) => {
    console.error(`[ocpp-record-proxy] Upstream error (${reqUrl.pathname}): ${err.message}`);
    if (!acceptedByUpstream) {
      socket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
      socket.destroy();
    }
  });

  upstream.once('open', () => {
    acceptedByUpstream = true;
    wss.handleUpgrade(req, socket, head, (client) => {
      const proto = client.protocol || upstream.protocol || 'unknown';
      const safePath = reqUrl.pathname;
      console.log(`[ocpp-record-proxy] Connected ${safePath} (${proto}) -> ${upstreamUrl.host}`);

      const buffer = [];
      client.on('message', (data, isBinary) => {
        const text = isBinary ? data.toString('base64') : data.toString('utf8');
        let frame = null;
        try { frame = JSON.parse(text); } catch { /* raw frame */ }
        recordEvent({
          direction: 'charger->server',
          protocol: proto,
          path: safePath,
          frame: frame ? redactFramePayload(frame) : text,
        });
        if (upstream.readyState === WebSocket.OPEN) upstream.send(data, { binary: isBinary });
        else buffer.push([data, isBinary]);
      });

      while (buffer.length > 0 && upstream.readyState === WebSocket.OPEN) {
        const [d, b] = buffer.shift();
        upstream.send(d, { binary: b });
      }

      upstream.on('message', (data, isBinary) => {
        const text = isBinary ? data.toString('base64') : data.toString('utf8');
        let frame = null;
        try { frame = JSON.parse(text); } catch { /* raw frame */ }
        recordEvent({
          direction: 'server->charger',
          protocol: proto,
          path: safePath,
          frame: frame ? redactFramePayload(frame) : text,
        });
        if (client.readyState === WebSocket.OPEN) client.send(data, { binary: isBinary });
      });

      client.on('ping', (p) => { if (upstream.readyState === WebSocket.OPEN) upstream.ping(p); });
      upstream.on('ping', (p) => { if (client.readyState === WebSocket.OPEN) client.ping(p); });
      client.on('pong', (p) => { if (upstream.readyState === WebSocket.OPEN) upstream.pong(p); });
      upstream.on('pong', (p) => { if (client.readyState === WebSocket.OPEN) client.pong(p); });

      const closeBoth = (code, reason) => {
        const safeCode = code && code >= 1000 && code <= 4999 && code !== 1005 && code !== 1006 ? code : 1000;
        if (client.readyState === WebSocket.OPEN) client.close(safeCode, reason);
        if (upstream.readyState === WebSocket.OPEN) upstream.close(safeCode, reason);
      };
      client.once('close', (c, r) => closeBoth(c, r?.toString()));
      upstream.once('close', (c, r) => closeBoth(c, r?.toString()));
    });
  });
});

httpServer.listen(opts.listen, opts.host, () => {
  console.log(`[ocpp-record-proxy] Listening on ws://${opts.host}:${opts.listen} -> forwarding to ${opts.target}`);
});

function shutdown() {
  if (recordStream) recordStream.end();
  httpServer.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
