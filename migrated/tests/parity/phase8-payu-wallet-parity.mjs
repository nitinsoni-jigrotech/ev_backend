#!/usr/bin/env node
/**
 * Phase 8 Parts B & C: Old vs New PayU Test-Mode & Full Wallet Ledger Parity
 *
 * Clones jakhar_ev_new into two isolated DBs (jakhar_pw_old_<ts>, jakhar_pw_new_<ts>)
 * and boots Old Fastify + New Express with identical PayU test credentials.
 * Compares every PayU & Wallet operation (status, balances, ledger rows, parallel idempotency).
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migratedRoot = path.resolve(__dirname, '../..');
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
} = await import(pathToFileURL(path.join(migratedRoot, 'tools/cloneTempDb.mjs')).href);

const ts = String(Date.now()).slice(-6);
const OLD_DB = `jakhar_pw_old_${ts}`;
const NEW_DB = `jakhar_pw_new_${ts}`;
const OLD_HTTP = 18092;
const OLD_WS0 = 18093;
const OLD_WS1 = 18094;
const NEW_HTTP = 28092;
const NEW_WS0 = 28093;
const NEW_WS1 = 28094;

const dbCfg = resolveDbConnection();
const SHARED_JWT = dbCfg.merged.JWT_SECRET || 'phase8-shared-jwt-secret-1234567890';
const PAYU_KEY = dbCfg.merged.PAYU_MERCHANT_KEY_TEST || dbCfg.merged.PAYU_MERCHANT_KEY;
const PAYU_SALT = dbCfg.merged.PAYU_MERCHANT_SALT_TEST || dbCfg.merged.PAYU_MERCHANT_SALT;
assert.ok(PAYU_KEY && PAYU_SALT, 'PayU test key and salt required in .env');

function reverseHash({ salt, status, email = '', firstname = '', productinfo = '', amount, txnid, key, udf1 = '', udf2 = '', udf3 = '', udf4 = '', udf5 = '' }) {
  const tokens = [salt, status, '', '', '', '', '', udf5, udf4, udf3, udf2, udf1, email, firstname, productinfo, amount, txnid, key];
  return crypto.createHash('sha512').update(tokens.join('|')).digest('hex');
}

async function startWorker(scriptRel, readyMarker, extraEnv) {
  const child = spawn(process.execPath, [path.join(migratedRoot, scriptRel)], {
    cwd: migratedRoot,
    env: { ...process.env, ...extraEnv },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${scriptRel} timeout\n${out.slice(-800)}\n${err.slice(-800)}`)), 90000);
    child.stdout.on('data', (c) => {
      out += c.toString('utf8');
      if (out.includes(readyMarker)) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on('data', (c) => { err += c.toString('utf8'); });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`${scriptRel} exited (${code}): ${err.slice(-1000)}\n${out.slice(-500)}`));
    });
  });
  return child;
}

async function stopWorker(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} resolve(); }, 5000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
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
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, json, text };
}

let oldWorker = null;
let newWorker = null;
let oldPool = null;
let newPool = null;
let oldAmqp = null;
let newAmqp = null;

try {
  console.log(`[Phase8 PayU+Wallet] Cloning ${OLD_DB} and ${NEW_DB} from jakhar_ev_new...`);
  cloneTempDatabase({ tempDb: OLD_DB, sourceDb: 'jakhar_ev_new', ...dbCfg });
  cloneTempDatabase({ tempDb: NEW_DB, sourceDb: 'jakhar_ev_new', ...dbCfg });
  oldAmqp = await setupTempRabbitVhost(dbCfg.amqpUrl, `pw_old_${ts}`);
  newAmqp = await setupTempRabbitVhost(dbCfg.amqpUrl, `pw_new_${ts}`);

  const commonEnv = {
    DB_HOST: dbCfg.host,
    DB_PORT: String(dbCfg.port),
    DB_USER: dbCfg.user,
    DB_PASS: dbCfg.password,
    JWT_SECRET: SHARED_JWT,
    SAFE_TEST_MODE: 'true',
    PAYOUT_ENABLED: 'false',
    PAYU_MODE: 'test',
    ALLOW_PROD_PAYMENTS: 'false',
    PAYU_MERCHANT_KEY_TEST: PAYU_KEY,
    PAYU_MERCHANT_SALT_TEST: PAYU_SALT,
    PAYU_MERCHANT_KEY: PAYU_KEY,
    PAYU_MERCHANT_SALT: PAYU_SALT,
    PAYU_MERCHANT_KEY_PROD: '',
    PAYU_MERCHANT_SALT_PROD: '',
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
    AMQP_EXCHANGE: `pw_old_${ts}`,
    PAYU_SUCCESS_URL: `http://localhost:${OLD_HTTP}/data/ev/payu/success`,
    PAYU_FAILURE_URL: `http://localhost:${OLD_HTTP}/data/ev/payu/failure`,
    PAYU_WEBHOOK_URL: `http://localhost:${OLD_HTTP}/data/ev/payu/webhook`,
    PARITY_CONFIG_DIR: path.join(migratedRoot, 'tests/parity/.tmp-pw-old-cfg'),
  });

  newWorker = await startWorker('tests/parity/_newServerWorker.mjs', 'PARITY_NEW_READY', {
    ...commonEnv,
    DB_NAME: NEW_DB,
    PARITY_NEW_HTTP_PORT: String(NEW_HTTP),
    PARITY_NEW_WS_PORT_0: String(NEW_WS0),
    PARITY_NEW_WS_PORT_1: String(NEW_WS1),
    AMQP_URL: newAmqp,
    AMQP_EXCHANGE: `pw_new_${ts}`,
    PUBLIC_API_URL: `http://localhost:${NEW_HTTP}`,
    BACKEND_URL: `http://localhost:${NEW_HTTP}`,
    PAYU_SUCCESS_URL: `http://localhost:${NEW_HTTP}/data/ev/payu/success`,
    PAYU_FAILURE_URL: `http://localhost:${NEW_HTTP}/data/ev/payu/failure`,
    PAYU_WEBHOOK_URL: `http://localhost:${NEW_HTTP}/data/ev/payu/webhook`,
    PARITY_CONFIG_DIR: path.join(migratedRoot, 'tests/parity/.tmp-pw-new-cfg'),
  });

  oldPool = new pg.Pool({ host: dbCfg.host, port: dbCfg.port, database: OLD_DB, user: dbCfg.user, password: dbCfg.password });
  newPool = new pg.Pool({ host: dbCfg.host, port: dbCfg.port, database: NEW_DB, user: dbCfg.user, password: dbCfg.password });

  const oldBase = `http://127.0.0.1:${OLD_HTTP}`;
  const newBase = `http://127.0.0.1:${NEW_HTTP}`;

  const evUser = (await oldPool.query(`SELECT id, name, email, mobile, "walletBalance", "currentSessionId" FROM "Users" WHERE role = 'EV_USER' AND status = 'Active' ORDER BY COALESCE("walletBalance", 0) DESC LIMIT 1`)).rows[0];
  const saUser = (await oldPool.query(`SELECT id, role, email, "currentSessionId" FROM "Users" WHERE role = 'SUPER_ADMIN' LIMIT 1`)).rows[0];
  let landOwner = (await oldPool.query(`SELECT id, role, email, "currentSessionId" FROM "Users" WHERE role = 'LAND_OWNER' LIMIT 1`)).rows[0];
  const pairRow = (await oldPool.query(`
    SELECT c.id AS charger_id, c."ocppId" AS ocpp_id, s.id AS station_id, cs."ocppConnectionName" AS conn_name, cs.protocol AS protocol
      FROM "Chargers" c
      JOIN "Stations" s ON s.id = c."stationId"
      JOIN "ChargingStations" cs ON cs."ocppConnectionName" = COALESCE(c."ocppId", c.id)
     WHERE s.status = 'approved'
     LIMIT 1
  `)).rows[0];
  assert.ok(pairRow, 'Real approved station+charger+ChargingStation required');
  const station = (await oldPool.query('SELECT * FROM "Stations" WHERE id = $1', [pairRow.station_id])).rows[0];
  const charger = (await oldPool.query('SELECT * FROM "Chargers" WHERE id = $1', [pairRow.charger_id])).rows[0];
  let ownUser = (station?.ownerId ? (await oldPool.query(`SELECT id, role, email, "currentSessionId" FROM "Users" WHERE id = $1`, [station.ownerId])).rows[0] : null)
    || (await oldPool.query(`SELECT id, role, email, "currentSessionId" FROM "Users" WHERE role = 'STATION_OWNER' LIMIT 1`)).rows[0];
  const connName = pairRow.conn_name;
  const proto = pairRow.protocol || 'ocpp1.6';

  assert.ok(evUser && saUser && ownUser && station && charger, 'Required real entities must exist in copied DB');
  if (!landOwner) landOwner = ownUser;

  const sign = (u, role) => jwt.sign(
    { id: u.id, sub: u.id, role, roles: [role], email: u.email, sid: u.currentSessionId || 'pw-sid-1' },
    SHARED_JWT,
    { expiresIn: '2h' },
  );
  const evTok = sign(evUser, 'EV_USER');
  const saTok = sign(saUser, 'SUPER_ADMIN');
  const ownTok = sign(ownUser, 'STATION_OWNER');

  const getBal = async (pool, userId) => Number((await pool.query('SELECT "walletBalance" FROM "Users" WHERE id = $1', [userId])).rows[0].walletBalance || 0);
  const getTxns = async (pool, ref) => (await pool.query('SELECT type, amount, category, status, title FROM "WalletTransactions" WHERE reference = $1 ORDER BY "createdAt" ASC', [ref])).rows;

  // Ensure enough balance & online charger for booking/overshoot tests in BOTH clones identically
  for (const pool of [oldPool, newPool]) {
    await pool.query('UPDATE "Users" SET "walletBalance" = 2000, email = COALESCE(NULLIF(email, \'\'), \'evtest@jakhar.in\'), mobile = COALESCE(NULLIF(mobile, \'\'), \'9999999999\') WHERE id = $1', [evUser.id]);
    await pool.query('UPDATE "Chargers" SET status = \'online\' WHERE id = $1', [charger.id]);
    await pool.query('UPDATE "ChargingStations" SET "isOnline" = true WHERE "ocppConnectionName" = $1', [connName]);
    await pool.query('UPDATE "Stations" SET "ownershipModel" = \'MODEL_C\', "landOwnerId" = $1, "landRentBasis" = \'PER_KWH\', "landRentAmount" = 1.5 WHERE id = $2', [landOwner.id, station.id]);
    await pool.query('UPDATE "Users" SET "walletBalance" = 0 WHERE id = $1', [landOwner.id]);
  }

  // Connect real OCPP WS for connName on BOTH Old and New and send BootNotification + StatusNotification(Available)
  const connectOcpp = (wsPort) => new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${wsPort}/${encodeURIComponent(connName)}`, proto);
    const t = setTimeout(() => reject(new Error(`WS boot timeout on ${wsPort}`)), 15000);
    let stage = 'boot';
    ws.on('open', () => {
      const payload = proto === 'ocpp1.6'
        ? { chargePointModel: 'PW', chargePointVendor: 'Jakhar' }
        : { reason: 'PowerUp', chargingStation: { model: 'PW', vendorName: 'Jakhar' } };
      ws.send(JSON.stringify([2, 'pw-boot-' + wsPort, 'BootNotification', payload]));
    });
    ws.on('message', (raw) => {
      const f = JSON.parse(String(raw));
      if (f[0] === 3 && stage === 'boot' && f[1] === 'pw-boot-' + wsPort) {
        stage = 'status';
        const tsIso = new Date().toISOString();
        const stPayload = proto === 'ocpp1.6'
          ? { connectorId: 1, status: 'Available', errorCode: 'NoError', timestamp: tsIso }
          : { evseId: 1, connectorId: 1, connectorStatus: 'Available', timestamp: tsIso };
        ws.send(JSON.stringify([2, 'pw-status-' + wsPort, 'StatusNotification', stPayload]));
      } else if (f[0] === 3 && stage === 'status' && f[1] === 'pw-status-' + wsPort) {
        clearTimeout(t);
        resolve(ws);
      }
    });
    ws.on('error', (e) => { clearTimeout(t); reject(e); });
  });
  const [wsOld, wsNew] = await Promise.all([connectOcpp(OLD_WS0), connectOcpp(NEW_WS0)]);

  // 1. PayU Initiate + Real test.payu.in verify_payment + Tampered/Valid/Replay Webhook + SURL/FURL
  console.log('--- 1. PayU Test-Mode Old vs New Comparison ---');
  const payuBody = { amount: 50, firstname: evUser.name || 'Test User', email: evUser.email || 'evtest@jakhar.in', phone: evUser.mobile || '9999999999' };
  const [pInitOld, pInitNew] = await Promise.all([
    reqJson(oldBase, 'POST', '/data/ev/payu/initiate', evTok, payuBody),
    reqJson(newBase, 'POST', '/data/ev/payu/initiate', evTok, payuBody),
  ]);
  assert.equal(pInitOld.status, 200, JSON.stringify(pInitOld));
  assert.equal(pInitNew.status, 200, JSON.stringify(pInitNew));
  const oData = pInitOld.json?.data?.sdkData ? pInitOld.json.data : pInitOld.json?.data?.data;
  const nData = pInitNew.json?.data?.sdkData ? pInitNew.json.data : pInitNew.json?.data?.data;
  console.log('PAYU_INIT_SHAPE:', { oldKeys: Object.keys(pInitOld.json || {}), oldDataKeys: Object.keys(pInitOld.json?.data || {}), newKeys: Object.keys(pInitNew.json || {}), newDataKeys: Object.keys(pInitNew.json?.data || {}) });
  const oSdk = oData?.sdkData;
  const nSdk = nData?.sdkData;
  assert.ok(oSdk && nSdk, `Missing sdkData: old=${JSON.stringify(pInitOld.json)} new=${JSON.stringify(pInitNew.json)}`);
  assert.equal(oSdk.payuBaseUrl, 'https://test.payu.in');
  assert.equal(nSdk.payuBaseUrl, 'https://test.payu.in');
  assert.equal(oSdk.environment, 1);
  assert.equal(nSdk.environment, 1);
  assert.equal(oSdk.merchantKey, PAYU_KEY);
  assert.equal(nSdk.merchantKey, PAYU_KEY);

  // Verify request hash formula matches Old vs New when given identical inputs
  const expectedReqHash = crypto.createHash('sha512')
    .update(`${PAYU_KEY}|${nSdk.transactionId}|${nSdk.amount}|${nSdk.productInfo}|${nSdk.firstName}|${nSdk.email}|${nSdk.udf1}|${nSdk.udf2}|${nSdk.udf3}|${nSdk.udf4}|${nSdk.udf5}||||||${PAYU_SALT}`)
    .digest('hex');
  assert.equal(nSdk.hashMap.paymentHash, expectedReqHash);

  // Real call to test.payu.in verify_payment on BOTH Old & New
  const [vOld, vNew] = await Promise.all([
    reqJson(oldBase, 'GET', `/data/ev/payu/verify/${oData.topUpId}`, evTok),
    reqJson(newBase, 'GET', `/data/ev/payu/verify/${nData.topUpId}`, evTok),
  ]);
  assert.equal(vOld.status, 200);
  assert.equal(vNew.status, 200);
  const vOldBody = vOld.json?.payuResponse ? vOld.json : vOld.json?.data;
  const vNewBody = vNew.json?.payuResponse ? vNew.json : vNew.json?.data;
  assert.equal(vOldBody.payuResponse.transaction_details[oData.topUpId].status, 'Not Found');
  assert.equal(vNewBody.payuResponse.transaction_details[nData.topUpId].status, 'Not Found');
  assert.equal(await getBal(oldPool, evUser.id), 2000);
  assert.equal(await getBal(newPool, evUser.id), 2000);

  // Tampered + Valid + Replay PayU webhook on BOTH Old & New
  const makeCb = (sdk, status, amtOverride) => {
    const payload = {
      txnid: sdk.transactionId,
      status,
      amount: amtOverride || sdk.amount,
      productinfo: sdk.productInfo,
      firstname: sdk.firstName,
      email: sdk.email,
      key: PAYU_KEY,
      mihpayid: 'MIH-PW-' + sdk.transactionId,
    };
    payload.hash = reverseHash({ salt: PAYU_SALT, ...payload });
    return payload;
  };
  const oBadWh = await reqJson(oldBase, 'POST', '/data/ev/payu/webhook', null, { ...makeCb(oSdk, 'success'), hash: '0'.repeat(128) });
  const nBadWh = await reqJson(newBase, 'POST', '/data/ev/payu/webhook', null, { ...makeCb(nSdk, 'success'), hash: '0'.repeat(128) });
  const whStatus = (r) => r.json?.status ?? r.json?.data?.status;
  assert.equal(whStatus(oBadWh), 'checksum_failed', JSON.stringify(oBadWh));
  assert.equal(whStatus(nBadWh), 'checksum_failed', JSON.stringify(nBadWh));

  const oWhPayload = makeCb(oSdk, 'success');
  const nWhPayload = makeCb(nSdk, 'success');
  const [oWhAll, nWhAll] = await Promise.all([
    Promise.all([reqJson(oldBase, 'POST', '/data/ev/payu/webhook', null, oWhPayload), reqJson(oldBase, 'POST', '/data/ev/payu/webhook', null, oWhPayload)]),
    Promise.all([reqJson(newBase, 'POST', '/data/ev/payu/webhook', null, nWhPayload), reqJson(newBase, 'POST', '/data/ev/payu/webhook', null, nWhPayload)]),
  ]);
  assert.ok(oWhAll.every((r) => r.status === 200 && whStatus(r) === 'ok'), JSON.stringify(oWhAll));
  assert.ok(nWhAll.every((r) => r.status === 200 && whStatus(r) === 'ok'), JSON.stringify(nWhAll));
  assert.equal(await getBal(oldPool, evUser.id), 2050);
  assert.equal(await getBal(newPool, evUser.id), 2050);
  console.log('PAYU_COMPARE: initiate + real verify_payment + tampered + parallel webhook OK (both 2000 -> 2050)');

  // PayU Failure SURL/FURL on BOTH
  const [pFailOld, pFailNew] = await Promise.all([
    reqJson(oldBase, 'POST', '/data/ev/payu/initiate', evTok, payuBody),
    reqJson(newBase, 'POST', '/data/ev/payu/initiate', evTok, payuBody),
  ]);
  const fSdkO = (pFailOld.json?.data?.sdkData ? pFailOld.json.data : pFailOld.json?.data?.data).sdkData;
  const fSdkN = (pFailNew.json?.data?.sdkData ? pFailNew.json.data : pFailNew.json?.data?.data).sdkData;
  const [fOld, fNew] = await Promise.all([
    reqJson(oldBase, 'POST', '/data/ev/payu/failure', null, makeCb(fSdkO, 'failure')),
    reqJson(newBase, 'POST', '/data/ev/payu/failure', null, makeCb(fSdkN, 'failure')),
  ]);
  assert.equal(fOld.status, 200);
  assert.equal(fNew.status, 200);
  assert.equal((await oldPool.query('SELECT status FROM "WalletTopUps" WHERE id = $1', [fSdkO.transactionId])).rows[0].status, 'failed');
  assert.equal((await newPool.query('SELECT status FROM "WalletTopUps" WHERE id = $1', [fSdkN.transactionId])).rows[0].status, 'failed');
  assert.equal(await getBal(oldPool, evUser.id), 2050);
  assert.equal(await getBal(newPool, evUser.id), 2050);
  console.log('PAYU_FAILURE: both failed with zero balance change (2050)');

  // 2. Wallet Top-up Success, Failure, Pending, Parallel Double-Confirm
  console.log('--- 2. Wallet Top-Up Lifecycle & Parallel Confirm Old vs New ---');
  const [wSuccO, wSuccN] = await Promise.all([
    reqJson(oldBase, 'POST', '/data/ev/wallet/topup/initiate', evTok, { amount: 100, paymentMethod: 'upi', upiId: 'test@upi' }),
    reqJson(newBase, 'POST', '/data/ev/wallet/topup/initiate', evTok, { amount: 100, paymentMethod: 'upi', upiId: 'test@upi' }),
  ]);
  const wSuccOId = (wSuccO.json?.data?.topUp || wSuccO.json?.data?.data?.topUp).id;
  const wSuccNId = (wSuccN.json?.data?.topUp || wSuccN.json?.data?.data?.topUp).id;
  const [cO, cN] = await Promise.all([
    Promise.all([
      reqJson(oldBase, 'POST', `/data/ev/wallet/topup/${wSuccOId}/confirm`, evTok, { result: 'success' }),
      reqJson(oldBase, 'POST', `/data/ev/wallet/topup/${wSuccOId}/confirm`, evTok, { result: 'success' }),
      reqJson(oldBase, 'POST', `/data/ev/wallet/topup/${wSuccOId}/confirm`, evTok, { result: 'success' }),
    ]),
    Promise.all([
      reqJson(newBase, 'POST', `/data/ev/wallet/topup/${wSuccNId}/confirm`, evTok, { result: 'success' }),
      reqJson(newBase, 'POST', `/data/ev/wallet/topup/${wSuccNId}/confirm`, evTok, { result: 'success' }),
      reqJson(newBase, 'POST', `/data/ev/wallet/topup/${wSuccNId}/confirm`, evTok, { result: 'success' }),
    ]),
  ]);
  assert.ok(cO.every((r) => r.status === 200));
  assert.ok(cN.every((r) => r.status === 200));
  assert.equal(await getBal(oldPool, evUser.id), 2150);
  assert.equal(await getBal(newPool, evUser.id), 2150);
  assert.equal((await getTxns(oldPool, wSuccOId)).length, 1);
  assert.equal((await getTxns(newPool, wSuccNId)).length, 1);

  const [wPendO, wPendN] = await Promise.all([
    reqJson(oldBase, 'POST', '/data/ev/wallet/topup/initiate', evTok, { amount: 40, paymentMethod: 'upi', status: 'pending' }),
    reqJson(newBase, 'POST', '/data/ev/wallet/topup/initiate', evTok, { amount: 40, paymentMethod: 'upi', status: 'pending' }),
  ]);
  assert.equal(wPendO.status, 200);
  assert.equal(wPendN.status, 200);
  assert.equal(await getBal(oldPool, evUser.id), 2150);
  assert.equal(await getBal(newPool, evUser.id), 2150);

  const [wFailO, wFailN] = await Promise.all([
    reqJson(oldBase, 'POST', '/data/ev/wallet/topup/initiate', evTok, { amount: 40, paymentMethod: 'upi', status: 'failed' }),
    reqJson(newBase, 'POST', '/data/ev/wallet/topup/initiate', evTok, { amount: 40, paymentMethod: 'upi', status: 'failed' }),
  ]);
  assert.equal(wFailO.status, 200);
  assert.equal(wFailN.status, 200);
  assert.equal(await getBal(oldPool, evUser.id), 2150);
  assert.equal(await getBal(newPool, evUser.id), 2150);
  console.log('WALLET_TOPUP: success+3x parallel confirm (2050->2150, 1 ledger row), pending (+0), failed (+0) MATCH');

  // 3. Booking Debit & Cancellation Refund (including parallel cancel idempotency)
  console.log('--- 3. Booking Debit & Parallel Cancel Refund Old vs New ---');
  const futureStart = new Date(Date.now() + 2 * 3600_000).toISOString();
  const [bkCreateO, bkCreateN] = await Promise.all([
    reqJson(oldBase, 'POST', '/data/ev/bookings', evTok, { stationId: station.id, chargerId: charger.id, connectorId: 1, amount: 100, startTime: futureStart }),
    reqJson(newBase, 'POST', '/data/ev/bookings', evTok, { stationId: station.id, chargerId: charger.id, connectorId: 1, amount: 100, startTime: futureStart }),
  ]);
  assert.equal(bkCreateO.status, 200, JSON.stringify(bkCreateO));
  assert.equal(bkCreateN.status, 200, JSON.stringify(bkCreateN));
  const bkOId = bkCreateO.json.data.booking.id;
  const bkNId = bkCreateN.json.data.booking.id;
  assert.equal(await getBal(oldPool, evUser.id), 2050);
  assert.equal(await getBal(newPool, evUser.id), 2050);

  const [cancelO] = await Promise.all([
    reqJson(oldBase, 'POST', `/data/ev/bookings/${bkOId}/cancel`, evTok, {}),
  ]);
  const cancelN = await Promise.all([
    reqJson(newBase, 'POST', `/data/ev/bookings/${bkNId}/cancel`, evTok, {}),
    reqJson(newBase, 'POST', `/data/ev/bookings/${bkNId}/cancel`, evTok, {}),
  ]);
  assert.equal(cancelO.status, 200);
  assert.equal(cancelN.filter((r) => r.status === 200).length, 1);
  assert.equal(await getBal(oldPool, evUser.id), 2150);
  assert.equal(await getBal(newPool, evUser.id), 2150);
  assert.deepEqual((await getTxns(oldPool, bkOId)).map((t) => [t.type, Number(t.amount)]), [['debit', 100], ['credit', 100]]);
  assert.deepEqual((await getTxns(newPool, bkNId)).map((t) => [t.type, Number(t.amount)]), [['debit', 100], ['credit', 100]]);
  console.log('BOOKING_DEBIT_CANCEL: debit -100 (2150->2050), parallel cancel on New refund +100 once (2050->2150) MATCH');

  // 4. Booking Pay (method=wallet) parallel idempotency + Overshoot (> Rs 5) + Land-Owner Credit
  console.log('--- 4. Wallet Pay + Overshoot (> Rs 5) + Land-Owner Credit Old vs New ---');
  const ovOId = 'pw-ov-old-' + ts;
  const ovNId = 'pw-ov-new-' + ts;
  for (const [pool, id] of [[oldPool, ovOId], [newPool, ovNId]]) {
    await pool.query(
      `INSERT INTO "Bookings" ("id","userId","stationId","chargerId","status","paymentStatus","amount","amountReserved","ratePerKwh","gstPercent","sessionCharge","convenienceFee","energy","startTime","createdAt","updatedAt")
       VALUES ($1,$2,$3,$4,'upcoming','pending',50,50,20,18,0,0,0,NOW(),NOW(),NOW())`,
      [id, evUser.id, station.id, charger.id],
    );
  }
  const payO = await reqJson(oldBase, 'POST', `/data/ev/bookings/${ovOId}/pay`, evTok, { method: 'wallet' });
  const payN = await Promise.all([
    reqJson(newBase, 'POST', `/data/ev/bookings/${ovNId}/pay`, evTok, { method: 'wallet' }),
    reqJson(newBase, 'POST', `/data/ev/bookings/${ovNId}/pay`, evTok, { method: 'wallet' }),
  ]);
  assert.equal(payO.status, 200);
  assert.ok(payN.every((r) => r.status === 200));
  assert.equal(await getBal(oldPool, evUser.id), 2100);
  assert.equal(await getBal(newPool, evUser.id), 2100);

  // Simulate active session with 5 kWh delivered -> 5 * 20 * 1.18 = 118.00 actual vs 50.00 reserved -> 68.00 overshoot debit!
  // Plus MODEL_C land rent: 5 * 1.5 * 1.18 = 8.85 land-owner credit!
  for (const [pool, id] of [[oldPool, ovOId], [newPool, ovNId]]) {
    await pool.query(`UPDATE "Transactions" SET "isActive" = false, "ocppConnectionName" = 'pw-none-' || "id" WHERE "ocppConnectionName" = $1`, [connName]);
    await pool.query(`UPDATE "Bookings" SET "status" = 'active', "isLive" = true, "energy" = 5 WHERE "id" = $1`, [id]);
  }
  const stopO = await reqJson(oldBase, 'POST', `/data/ev/charging/${ovOId}/stop`, evTok, {});
  const stopN = await Promise.all([
    reqJson(newBase, 'POST', `/data/ev/charging/${ovNId}/stop`, evTok, {}),
    reqJson(newBase, 'POST', `/data/ev/charging/${ovNId}/stop`, evTok, {}),
  ]);
  assert.equal(stopO.status, 200);
  assert.equal(stopN.filter((r) => r.status === 200).length, 1);

  const oldEvBalAfterOv = await getBal(oldPool, evUser.id);
  const newEvBalAfterOv = await getBal(newPool, evUser.id);
  const oldLoBalAfterOv = await getBal(oldPool, landOwner.id);
  const newLoBalAfterOv = await getBal(newPool, landOwner.id);
  const ovOBk = (await oldPool.query('SELECT id, "ownerId", status, "actualAmount", "landOwnerCommissionAmount", "ownerCommissionAmount" FROM "Bookings" WHERE id = $1', [ovOId])).rows[0];
  const ovNBk = (await newPool.query('SELECT id, "ownerId", status, "actualAmount", "landOwnerCommissionAmount", "ownerCommissionAmount" FROM "Bookings" WHERE id = $1', [ovNId])).rows[0];
  assert.equal(ovNBk.ownerId, ovOBk.ownerId, 'New booking must record station ownerId like Old');
  console.log(`OVERSHOOT_AND_LANDOWNER: oldEvBal=${oldEvBalAfterOv} newEvBal=${newEvBalAfterOv} | oldLoBal=${oldLoBalAfterOv} newLoBal=${newLoBalAfterOv} | ownerId=${ovNBk.ownerId}`);
  assert.equal(oldEvBalAfterOv, 2032);
  assert.equal(newEvBalAfterOv, 2032);
  assert.equal(oldLoBalAfterOv, newLoBalAfterOv);
  assert.ok(newLoBalAfterOv > 0, 'Land owner must be credited');

  // 5. Settlement Credit/Debit & Payout Old vs New
  console.log('--- 5. Settlement Credit/Debit & Payout Old vs New ---');
  for (const pool of [oldPool, newPool]) {
    await pool.query('UPDATE "Users" SET "accountHolder" = \'Owner Test\', "bankName" = \'HDFC\', "accountNumber" = \'123456789012\', "ifsc" = \'HDFC0001234\' WHERE id = $1', [ownUser.id]);
    await pool.query('UPDATE "Bookings" SET "endTime" = NOW() - INTERVAL \'10 days\', "createdAt" = NOW() - INTERVAL \'10 days\' WHERE id IN ($1, $2)', [ovOId, ovNId]);
  }
  const [balO, balN] = await Promise.all([
    reqJson(oldBase, 'GET', '/api/settlements/my', ownTok),
    reqJson(newBase, 'GET', '/api/settlements/my', ownTok),
  ]);
  assert.equal(balO.status, 200, JSON.stringify(balO));
  assert.equal(balN.status, 200, JSON.stringify(balN));
  const availO = Number(balO.json?.summary?.availableBalance ?? balO.json?.data?.summary?.availableBalance ?? 0);
  const availN = Number(balN.json?.summary?.availableBalance ?? balN.json?.data?.summary?.availableBalance ?? 0);
  console.log('SETTLEMENT_BALANCE:', { availO, availN });
  assert.equal(availO, availN, 'Owner available settlement balance must match Old vs New');
  const reqAmt = Math.min(50, Math.floor(availN));
  assert.ok(reqAmt >= 10, `Expected cleared owner availableBalance >= 10, got ${availN}`);
  const [setO, setN] = await Promise.all([
    reqJson(oldBase, 'POST', '/api/settlements/request', ownTok, { amount: reqAmt, payoutMethod: 'BANK_TRANSFER', stationId: station.id }),
    reqJson(newBase, 'POST', '/api/settlements/request', ownTok, { amount: reqAmt, payoutMethod: 'BANK_TRANSFER', stationId: station.id }),
  ]);
  const sRowO = setO.json?.settlement || setO.json?.data?.settlement;
  const sRowN = setN.json?.settlement || setN.json?.data?.settlement;
  console.log('SETTLEMENT_REQUEST:', { oldStatus: setO.status, newStatus: setN.status, oldAmt: sRowO?.netPayable, newAmt: sRowN?.netPayable, oldErr: setO.json?.message, newErr: setN.json?.message });
  assert.equal(setO.status, 200);
  assert.equal(setN.status, 200);
  assert.equal(Number(sRowO.netPayable), Number(sRowN.netPayable));
  const [balO2, balN2] = await Promise.all([
    reqJson(oldBase, 'GET', '/api/settlements/my', ownTok),
    reqJson(newBase, 'GET', '/api/settlements/my', ownTok),
  ]);
  const availO2 = Number(balO2.json?.summary?.availableBalance ?? balO2.json?.data?.summary?.availableBalance ?? 0);
  const availN2 = Number(balN2.json?.summary?.availableBalance ?? balN2.json?.data?.summary?.availableBalance ?? 0);
  assert.equal(availO2, availN2, 'Available balance after settlement debit must match');
  assert.equal(Number((availN - availN2).toFixed(2)), reqAmt, 'Settlement request must debit available balance exactly');

  const [poO, poN] = await Promise.all([
    reqJson(oldBase, 'POST', '/data/ev/payu/payout/transfer', saTok, {
      amount: Number(sRowO.netPayable),
      beneficiaryName: 'Owner Test',
      accountNumber: '123456789012',
      ifsc: 'HDFC0001234',
      settlementId: sRowO.id,
    }),
    reqJson(newBase, 'POST', '/data/ev/payu/payout/transfer', saTok, {
      amount: Number(sRowN.netPayable),
      beneficiaryName: 'Owner Test',
      accountNumber: '123456789012',
      ifsc: 'HDFC0001234',
      settlementId: sRowN.id,
    }),
  ]);
  assert.equal(poO.status, 200);
  assert.equal(poN.status, 200);
  assert.equal(poO.json.status ?? poO.json.data?.status, poN.json.status ?? poN.json.data?.status);
  console.log('SETTLEMENT_PAYOUT:', { oldStatus: poO.json.status ?? poO.json.data?.status, newStatus: poN.json.status ?? poN.json.data?.status, amount: sRowN.netPayable });

  // 6. Manual reconcile-pending cron route Old vs New
  console.log('--- 6. Manual reconcile-pending Old vs New ---');
  const [recInitO, recInitN] = await Promise.all([
    reqJson(oldBase, 'POST', '/data/ev/payu/initiate', evTok, payuBody),
    reqJson(newBase, 'POST', '/data/ev/payu/initiate', evTok, payuBody),
  ]);
  const recOId = (recInitO.json?.data?.sdkData ? recInitO.json.data : recInitO.json?.data?.data).topUpId;
  const recNId = (recInitN.json?.data?.sdkData ? recInitN.json.data : recInitN.json?.data?.data).topUpId;
  await oldPool.query(`UPDATE "WalletTopUps" SET "createdAt" = NOW() - INTERVAL '15 minutes', "updatedAt" = NOW() - INTERVAL '15 minutes' WHERE id = $1`, [recOId]);
  await newPool.query(`UPDATE "WalletTopUps" SET "createdAt" = NOW() - INTERVAL '15 minutes', "updatedAt" = NOW() - INTERVAL '15 minutes' WHERE id = $1`, [recNId]);
  const [recO, recN] = await Promise.all([
    reqJson(oldBase, 'POST', '/data/ev/payment/cron/reconcile-pending', null, {}),
    reqJson(newBase, 'POST', '/data/ev/payment/cron/reconcile-pending', null, {}),
  ]);
  assert.equal(recO.status, 200);
  assert.equal(recN.status, 200);
  const recCountO = recO.json?.data?.count ?? recO.json?.count ?? recO.json?.checked ?? recO.json?.data?.checked ?? 0;
  const recCountN = recN.json?.data?.count ?? recN.json?.count ?? recN.json?.checked ?? recN.json?.data?.checked ?? 0;
  console.log('RECONCILE_PENDING:', { old: recO.json, new: recN.json });
  assert.ok(recCountN >= 1 && recCountO >= 1, `Expected both crons to inspect >=1 pending row: old=${recCountO}, new=${recCountN}`);

  console.log('\nALL PHASE 8 PAYU + WALLET OLD VS NEW PARITY CHECKS PASSED!');
  wsOld.close();
  wsNew.close();
} finally {
  await stopWorker(oldWorker);
  await stopWorker(newWorker);
  await oldPool?.end().catch(() => {});
  await newPool?.end().catch(() => {});
  dropTempDatabase({ tempDb: OLD_DB, ...dbCfg });
  dropTempDatabase({ tempDb: NEW_DB, ...dbCfg });
  await cleanupTempRabbitVhost(dbCfg.amqpUrl, `pw_old_${ts}`);
  await cleanupTempRabbitVhost(dbCfg.amqpUrl, `pw_new_${ts}`);
}
