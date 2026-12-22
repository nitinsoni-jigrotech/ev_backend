import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createTrafficRecorder, isTrafficRecordEnabled, redactHeaders, redactPayload } from '../src/common/utils/trafficRecorder.js';
import { createTrafficRecordMiddleware } from '../src/common/middleware/trafficRecord.js';
import { createRecordingProxyServer } from '../tools/record-old-proxy.mjs';
import { loadNdjson, replayRecording, formatReplayReport } from '../tools/replay.mjs';

test('Traffic recorder: disabled by default and redacts sensitive fields when enabled', () => {
  assert.equal(isTrafficRecordEnabled({}), false);
  assert.equal(isTrafficRecordEnabled({ TRAFFIC_RECORD: 'false' }), false);
  assert.equal(isTrafficRecordEnabled({ TRAFFIC_RECORD: 'true' }), true);

  const hdrs = redactHeaders({
    authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.payloadpart.sigpart',
    cookie: 'sid=secret',
    'x-api-key': 'k123',
    'content-type': 'application/json',
  });
  assert.match(hdrs.authorization, /^Bearer __TOKEN_[0-9a-f]{12}__$/);
  assert.equal(hdrs.cookie, '[REDACTED]');
  assert.equal(hdrs['x-api-key'], '[REDACTED]');
  assert.equal(hdrs['content-type'], 'application/json');

  const body = redactPayload({
    phone: '9999999999',
    password: 'my-secret-password',
    token: 'eyJhbGciOiJIUzI1NiJ9.payloadpart.sigpart',
    nested: { merchantSalt: 'salt123' },
  });
  assert.equal(body.phone, '9999999999');
  assert.equal(body.password, '[REDACTED]');
  assert.equal(body.nested.merchantSalt, '[REDACTED]');
  assert.match(body.token, /^__TOKEN_[0-9a-f]{12}__$/);
  // Same raw JWT produces exact same correlation placeholder across header and body
  assert.equal(`Bearer ${body.token}`, hdrs.authorization);
});

test('Recording proxy & replay engine: captures redacted NDJSON and diffs replayed responses cleanly', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jakhar-rec-replay-'));
  const recFile = path.join(tmpDir, 'test-old.ndjson');

  // Fake Old server
  const fakeOldToken = 'eyJhbGciOiJIUzI1NiJ9.oldpayload123.oldsig123456';
  const oldServer = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.method === 'POST' && req.url === '/v1/auth/otp/verify') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          data: {
            token: fakeOldToken,
            user: { id: 42, name: 'Test User' },
            issuedAt: '2026-12-09T10:00:00.000Z',
          },
        }));
        return;
      }
      if (req.method === 'GET' && req.url === '/v1/auth/me') {
        const auth = req.headers.authorization || '';
        if (!auth.startsWith('Bearer ')) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: 'Unauthorized' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          data: { id: 42, role: 'ev_user', timestamp: '2026-12-09T10:00:01.000Z' },
        }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false }));
    });
  });

  // Fake New server (different JWT & timestamp, identical contract)
  const fakeNewToken = 'eyJhbGciOiJIUzI1NiJ9.newpayload999.newsig999999';
  let sawMappedNewToken = false;
  let sawNewIdempotencyKey = false;
  const newServer = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.method === 'POST' && req.url === '/v1/auth/otp/verify') {
        sawNewIdempotencyKey = Boolean(req.headers['idempotency-key']) && req.headers['idempotency-key'] !== 'orig-idem-1';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          data: {
            token: fakeNewToken,
            user: { id: 42, name: 'Test User' },
            issuedAt: '2026-12-09T12:34:56.789Z',
          },
        }));
        return;
      }
      if (req.method === 'GET' && req.url === '/v1/auth/me') {
        sawMappedNewToken = req.headers.authorization === `Bearer ${fakeNewToken}`;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          data: { id: 42, role: 'ev_user', timestamp: '2026-12-09T12:34:57.000Z' },
        }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false }));
    });
  });

  await new Promise((r) => oldServer.listen(0, '127.0.0.1', r));
  await new Promise((r) => newServer.listen(0, '127.0.0.1', r));
  const oldPort = oldServer.address().port;
  const newPort = newServer.address().port;

  const recorder = createTrafficRecorder({
    prefix: 'old',
    filePath: recFile,
    env: { TRAFFIC_RECORD: 'true' },
  });
  const proxy = createRecordingProxyServer({
    targetUrl: `http://127.0.0.1:${oldPort}`,
    recorder,
    recordEnabled: true,
    serverLabel: 'old',
  });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  const proxyPort = proxy.address().port;

  try {
    // 1. Send traffic through Old proxy
    const loginRes = await fetch(`http://127.0.0.1:${proxyPort}/v1/auth/otp/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': 'orig-idem-1',
      },
      body: JSON.stringify({ phone: '6350481444', otp: '123456', password: 'do-not-leak-password' }),
    });
    assert.equal(loginRes.status, 200);

    const meRes = await fetch(`http://127.0.0.1:${proxyPort}/v1/auth/me`, {
      headers: { Authorization: `Bearer ${fakeOldToken}` },
    });
    assert.equal(meRes.status, 200);

    // Confirm raw JWT & password never written to NDJSON on disk
    const rawDisk = fs.readFileSync(recFile, 'utf8');
    assert.equal(rawDisk.includes(fakeOldToken), false);
    assert.equal(rawDisk.includes('do-not-leak-password'), false);

    // 2. Replay NDJSON against New server
    const entries = loadNdjson(recFile);
    assert.equal(entries.length, 2);

    const summary = await replayRecording({
      entries,
      baseUrl: `http://127.0.0.1:${newPort}`,
    });
    assert.equal(summary.executed, 2);
    assert.equal(summary.matched, 2, JSON.stringify(summary.results));
    assert.equal(summary.mismatched, 0);
    assert.equal(sawMappedNewToken, true);
    assert.equal(sawNewIdempotencyKey, true);

    const md = formatReplayReport(summary, { recordingFile: recFile, baseUrl: `http://127.0.0.1:${newPort}` });
    assert.match(md, /Matched:\*\* 2 \| \*\*Mismatched:\*\* 0/);
  } finally {
    proxy.close();
    oldServer.close();
    newServer.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Express trafficRecord middleware skips recording unless TRAFFIC_RECORD=true', () => {
  const mw = createTrafficRecordMiddleware({ env: { TRAFFIC_RECORD: 'false' } });
  let nextCalled = false;
  mw({ method: 'GET', originalUrl: '/health', headers: {} }, { json: () => {}, send: () => {} }, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
});
