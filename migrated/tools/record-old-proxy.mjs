#!/usr/bin/env node
/**
 * Dev-Only Zero-Edit Recording Proxy for the Old Fastify Server.
 *
 * Wraps the Old server cleanly from outside apps/Server/ so zero source files
 * in the legacy repo are touched:
 *   - Records every HTTP request/response (headers, body, status, latency)
 *     into redacted NDJSON via src/utils/trafficRecorder.js when TRAFFIC_RECORD=true
 *     (or --record is passed).
 *   - Forwards WebSocket / Socket.IO upgrade frames transparently.
 *   - With --spawn-old, clones a temporary DB from jakhar_ev_new (never mutating
 *     jakhar_ev_new or citrine), spawns apps/Server cleanly via _oldServerWorker.mjs,
 *     and tears everything down on Ctrl+C / SIGTERM.
 *
 * Usage:
 *   node tools/record-old-proxy.mjs --spawn-old --port 8090 --record
 *   node tools/record-old-proxy.mjs --target http://127.0.0.1:8080 --port 8090 --record
 */

import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migratedRoot = path.resolve(__dirname, '..');

const { createTrafficRecorder, isTrafficRecordEnabled } = await import(
  pathToFileURL(path.join(migratedRoot, 'src/common/utils/trafficRecorder.js')).href
);
const {
  resolveDbConnection,
  cloneTempDatabase,
  dropTempDatabase,
  setupTempRabbitVhost,
  cleanupTempRabbitVhost,
} = await import(pathToFileURL(path.join(__dirname, 'cloneTempDb.mjs')).href);

function parseArgs(argv) {
  const opts = {
    port: 8090,
    host: '127.0.0.1',
    target: null,
    spawnOld: false,
    oldInternalPort: 18098,
    sourceDb: null,
    recordFile: null,
    record: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port' && argv[i + 1]) opts.port = Number(argv[++i]);
    else if (arg === '--host' && argv[i + 1]) opts.host = argv[++i];
    else if (arg === '--target' && argv[i + 1]) opts.target = argv[++i];
    else if (arg === '--spawn-old') opts.spawnOld = true;
    else if (arg === '--old-port' && argv[i + 1]) opts.oldInternalPort = Number(argv[++i]);
    else if (arg === '--source-db' && argv[i + 1]) opts.sourceDb = argv[++i];
    else if (arg === '--record-file' && argv[i + 1]) opts.recordFile = argv[++i];
    else if (arg === '--record') opts.record = true;
  }
  return opts;
}

function tryParseJson(buf) {
  if (!buf || buf.length === 0) return null;
  const str = buf.toString('utf8');
  try {
    return JSON.parse(str);
  } catch {
    return str.length > 8192 ? `${str.slice(0, 8192)}...` : str;
  }
}

export function createRecordingProxyServer({
  targetUrl,
  recorder = null,
  recordEnabled = false,
  serverLabel = 'old',
}) {
  const target = new URL(targetUrl);
  const clientMod = target.protocol === 'https:' ? https : http;

  const server = http.createServer((req, res) => {
    const startNs = process.hrtime.bigint();
    const reqChunks = [];
    req.on('data', (chunk) => reqChunks.push(chunk));
    req.on('end', () => {
      const reqBuf = Buffer.concat(reqChunks);
      const fwdHeaders = { ...req.headers, host: target.host };

      const proxyReq = clientMod.request(
        {
          hostname: target.hostname,
          port: target.port || (target.protocol === 'https:' ? 443 : 80),
          path: req.url,
          method: req.method,
          headers: fwdHeaders,
        },
        (proxyRes) => {
          const resChunks = [];
          proxyRes.on('data', (chunk) => resChunks.push(chunk));
          proxyRes.on('end', () => {
            const resBuf = Buffer.concat(resChunks);
            const latencyMs = Number(process.hrtime.bigint() - startNs) / 1e6;

            if (recordEnabled && recorder) {
              try {
                const reqCt = String(req.headers['content-type'] || '').toLowerCase();
                const resCt = String(proxyRes.headers['content-type'] || '').toLowerCase();
                recorder.record({
                  server: serverLabel,
                  method: req.method,
                  url: req.url,
                  headers: req.headers,
                  body: reqCt.includes('multipart/') ? '[MULTIPART_OMITTED]' : tryParseJson(reqBuf),
                  status: proxyRes.statusCode,
                  responseHeaders: proxyRes.headers,
                  responseBody: resCt.includes('application/octet-stream') || resCt.includes('image/')
                    ? `[BINARY:${resBuf.length}]`
                    : tryParseJson(resBuf),
                  latencyMs: Number(latencyMs.toFixed(2)),
                });
              } catch {
                // recording failure must never break traffic forwarding
              }
            }

            const outHeaders = { ...proxyRes.headers };
            delete outHeaders['transfer-encoding'];
            outHeaders['content-length'] = String(resBuf.length);
            res.writeHead(proxyRes.statusCode || 502, outHeaders);
            res.end(resBuf);
          });
        },
      );

      proxyReq.on('error', (err) => {
        if (!res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: `Proxy upstream error: ${err.message}` }));
        }
      });

      if (reqBuf.length > 0) proxyReq.write(reqBuf);
      proxyReq.end();
    });
  });

  // Transparent TCP tunnel for WebSocket / Socket.IO upgrades
  server.on('upgrade', (req, socket, head) => {
    const upstreamPort = Number(target.port || (target.protocol === 'https:' ? 443 : 80));
    const upstream = net.connect(upstreamPort, target.hostname, () => {
      const headerLines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const k = req.rawHeaders[i];
        const v = k.toLowerCase() === 'host' ? target.host : req.rawHeaders[i + 1];
        headerLines.push(`${k}: ${v}`);
      }
      upstream.write(`${headerLines.join('\r\n')}\r\n\r\n`);
      if (head && head.length > 0) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
  });

  return server;
}

async function spawnOldWorker({ tempDb, httpPort, ws0Port, ws1Port, amqpUrl, exchange, env }) {
  const workerPath = path.join(migratedRoot, 'tests/parity/_oldServerWorker.mjs');
  const child = spawn(process.execPath, [workerPath], {
    cwd: migratedRoot,
    env: {
      ...env,
      DB_NAME: tempDb,
      PARITY_OLD_HTTP_PORT: String(httpPort),
      PARITY_OLD_WS_PORT_0: String(ws0Port),
      PARITY_OLD_WS_PORT_1: String(ws1Port),
      AMQP_URL: amqpUrl,
      AMQP_EXCHANGE: exchange,
      SAFE_TEST_MODE: 'true',
      PARITY_STUB_EXTERNALS: '1',
      PARITY_CONFIG_DIR: path.join(migratedRoot, 'tests/parity/.tmp-record-old-cfg'),
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('Timed out waiting for Old server worker to become ready'));
    }, 60000);

    const onData = (chunk) => {
      const text = chunk.toString('utf8');
      process.stdout.write(`[old-worker] ${text}`);
      if (text.includes('PARITY_OLD_READY')) {
        clearTimeout(timeout);
        resolve();
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', (c) => process.stderr.write(`[old-worker-err] ${c.toString('utf8')}`));
    child.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Old server worker exited prematurely with code ${code}`));
    });
  });

  return child;
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isCli) {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.spawnOld && !opts.target) {
    console.error('Error: pass either --spawn-old or --target http://127.0.0.1:PORT');
    process.exit(1);
  }

  const recordEnabled = opts.record || isTrafficRecordEnabled(process.env);
  const recorder = recordEnabled
    ? createTrafficRecorder({
        prefix: 'old',
        filePath: opts.recordFile || null,
        env: { ...process.env, TRAFFIC_RECORD: 'true' },
      })
    : null;

  let tempDb = null;
  let rabbitVhost = null;
  let oldWorker = null;
  const dbCfg = resolveDbConnection();

  const cleanup = async () => {
    console.log('\n[record-old-proxy] Shutting down...');
    if (oldWorker) {
      try {
        oldWorker.stdin.write('STOP\n');
        await new Promise((r) => setTimeout(r, 1200));
        if (!oldWorker.killed) oldWorker.kill();
      } catch {
        // ignore
      }
    }
    if (tempDb) {
      dropTempDatabase({ tempDb, ...dbCfg });
      console.log(`[record-old-proxy] Dropped temp DB ${tempDb}`);
    }
    if (rabbitVhost) {
      await cleanupTempRabbitVhost(dbCfg.amqpUrl, rabbitVhost);
    }
    process.exit(0);
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);

  let targetUrl = opts.target;
  if (opts.spawnOld) {
    const suffix = String(Date.now()).slice(-8);
    tempDb = `jakhar_rec_old_${suffix}`;
    rabbitVhost = `rec_old_${suffix}`;
    console.log(`[record-old-proxy] Cloning temp DB "${tempDb}" from "${opts.sourceDb || dbCfg.sourceDb}"...`);
    cloneTempDatabase({ tempDb, sourceDb: opts.sourceDb || dbCfg.sourceDb, ...dbCfg });
    const amqpUrl = await setupTempRabbitVhost(dbCfg.amqpUrl, rabbitVhost);
    oldWorker = await spawnOldWorker({
      tempDb,
      httpPort: opts.oldInternalPort,
      ws0Port: opts.oldInternalPort + 1,
      ws1Port: opts.oldInternalPort + 2,
      amqpUrl,
      exchange: rabbitVhost,
      env: dbCfg.merged,
    });
    targetUrl = `http://127.0.0.1:${opts.oldInternalPort}`;
  }

  const proxy = createRecordingProxyServer({
    targetUrl,
    recorder,
    recordEnabled,
    serverLabel: 'old',
  });

  proxy.listen(opts.port, opts.host, () => {
    console.log(`[record-old-proxy] Listening on http://${opts.host}:${opts.port} -> ${targetUrl}`);
    console.log(`[record-old-proxy] TRAFFIC_RECORD=${recordEnabled} ${recorder ? `-> ${recorder.filePath}` : '(recording OFF)'}`);
  });
}
