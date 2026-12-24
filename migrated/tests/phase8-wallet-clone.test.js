import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import nodeTest from 'node:test';
import { once } from 'node:events';
import express from 'express';
import pg from 'pg';
import { resolveDbConnection, assertSafeTempDbName, cloneTempDatabase, dropTempDatabase, skipIfCiOnly } from '../tools/cloneTempDb.mjs';
import { setDbPool } from '../src/common/db/index.js';
import { ensureStartupSchemaAndCrons } from '../src/app.js';
import { createEvRouter } from '../src/ev-app/routes/ev.routes.js';
import { createPayuRouter } from '../src/payments/routes/payments.routes.js';
import { PayUFinanceService } from '../src/payments/services/PayUFinanceService.js';
import { EvBookingChargingService } from '../src/ev-app/charging/EvBookingChargingService.js';

nodeTest('phase 8 real-data clone payment and wallet reconciliation', async (t) => {
  const cfg = resolveDbConnection();
  let database = process.env.PHASE8_TEST_DB;
  let autoCloned = false;
  if (!database) {
    const candidate = `jakhar_phase8_auto_${Date.now()}`;
    try {
      cloneTempDatabase({ tempDb: candidate, sourceDb: cfg.database || 'jakhar_ev_new', ...cfg });
      database = candidate;
      autoCloned = true;
    } catch (err) {
      skipIfCiOnly(t, `requires local ${cfg.sourceDb || 'jakhar_ev_new'} DB for PHASE8 clone test`, err);
      return;
    }
  }
  assertSafeTempDbName(database);
  assert.match(database, /^jakhar_phase8_[a-z0-9_]+$/);
  const pool = new pg.Pool({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password, database });
  setDbPool(pool);
  process.env.SAFE_TEST_MODE = 'true';
  process.env.ALLOW_PROD_PAYMENTS = 'false';
  process.env.READ_ONLY_DB = 'false';
  let server;
  const logger = {
    info: (message) => { if (String(message).includes('CRON]')) console.log(message); },
    error: (message) => console.error(message),
    warn: () => {},
  };
  try {
    await ensureStartupSchemaAndCrons({ logger, startCrons: false });
    const user = (await pool.query('SELECT "id" FROM "Users" WHERE "walletBalance" IS NOT NULL ORDER BY "walletBalance" DESC LIMIT 1')).rows[0];
    assert.ok(user, 'Cloned user required');
    const logBalance = async () => Number((await pool.query('SELECT "walletBalance" FROM "Users" WHERE "id" = $1', [user.id])).rows[0].walletBalance);
    const ledger = async (reference) => (await pool.query(
      'SELECT "type", "amount", "status" FROM "WalletTransactions" WHERE "reference" = $1', [reference],
    )).rows;
    const { key, salt } = { key: 'dummy_key', salt: 'dummy_salt' };
    const replies = new Map();
    const payuFinanceService = new PayUFinanceService({
      logger,
      payuProvider: { id: 'payu', resolveConfig: async () => ({
        key, salt, mode: 'test', baseUrl: 'https://test.payu.in', verifyApiUrl: 'https://test.payu.in/merchant/postservice.php?form=2',
      }) },
      fetch: async (url, options) => {
        assert.equal(new URL(url).host, 'test.payu.in');
        const form = new URLSearchParams(options.body);
        const id = form.get('var1');
        assert.equal(form.get('hash'), createHash('sha512').update([key, 'verify_payment', id, salt].join('|')).digest('hex'));
        const details = replies.get(id) ?? { status: 'Not Found', mihpayid: 'Not Found' };
        return Response.json(details === 'malformed' ? { status: 0, msg: 'invalid gateway response' }
          : { status: details.status === 'Not Found' ? 0 : 1, transaction_details: { [id]: details } });
      },
    });
    const models = payuFinanceService.models;
    const evBookingService = new EvBookingChargingService({ models, logger });
    const app = express();
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    app.use((req, _res, next) => { req.user = { id: user.id, role: 'EV_USER' }; next(); });
    const container = { models, payuFinanceService, evBookingService, logger };
    app.use(createPayuRouter(container), createEvRouter(container));
    app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json(error.details || { error: error.message }));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const http = (path, body) => fetch(origin + path, body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const initTopUp = async () => {
      const response = await http('/data/ev/payu/initiate', { amount: 25 });
      assert.equal(response.status, 200);
      return (await response.json()).data;
    };
    const init = await initTopUp();
    const before = await logBalance();
    const topId = init.topUpId;
    const verify = (id) => http('/data/ev/payu/verify/' + id);
    const topStatus = async (id) => (await models.WalletTopUp.findByPk(id)).status;
    assert.equal((await verify(topId)).status, 200);
    assert.equal(await topStatus(topId), 'processing');
    replies.set(topId, 'malformed');
    assert.equal((await verify(topId)).status, 502);
    assert.equal(await topStatus(topId), 'processing');
    replies.set(topId, { status: 'pending', amount: '25.00' });
    assert.equal((await verify(topId)).status, 200);
    assert.equal(await topStatus(topId), 'pending');
    assert.equal(await logBalance(), before);
    const sdk = init.sdkData;
    const callback = {
      status: 'success', key, txnid: topId, amount: '25.00', productinfo: sdk.productInfo,
      firstname: sdk.firstName, email: sdk.email, mihpayid: 'sim-success',
    };
    callback.hash = createHash('sha512')
      .update([salt, 'success', '', '', '', '', '', '', '', '', '', '',
        callback.email, callback.firstname, callback.productinfo, callback.amount, topId, key].join('|')).digest('hex');
    const webhook = (body) => http('/data/ev/payu/webhook', body);
    assert.equal((await (await webhook({ ...callback, amount: '26.00' })).json()).status, 'checksum_failed');
    assert.equal(await topStatus(topId), 'pending');
    const unsigned = { ...callback, hash: undefined };
    assert.equal((await http('/data/ev/payu/success', unsigned)).status, 200);
    assert.equal(await logBalance(), before);
    replies.set(topId, { status: 'success', amt: '25.00', mihpayid: 'sim-success' });
    const concurrent = await Promise.all([verify(topId), webhook(callback), webhook(callback)]);
    assert.ok(concurrent.every((response) => response.status === 200));
    assert.equal(await logBalance(), before + 25);
    assert.equal(await topStatus(topId), 'success');
    assert.deepEqual((await ledger(topId)).map((r) => [r.type, Number(r.amount), r.status]), [['credit', 25, 'Success']]);
    const failed = await initTopUp();
    replies.set(failed.topUpId, { status: 'failure', error_Message: 'Bank Declined' });
    await pool.query('UPDATE "WalletTopUps" SET "createdAt" = NOW() - INTERVAL \'11 minutes\' WHERE "id" = $1', [failed.topUpId]);

    const createPending = async (amount) => {
      const id = 'phase8-' + randomUUID();
      await pool.query(
        'INSERT INTO "Bookings" ("id","userId","status","paymentStatus","amount","amountReserved","startTime","createdAt","updatedAt") VALUES ($1,$2,\'upcoming\',\'pending\',$3,$3,NOW(),NOW(),NOW())',
        [id, user.id, amount],
      );
      return id;
    };
    const bookingId = await createPending(10);
    const pay = (id, method) => http('/data/ev/bookings/' + id + '/pay', { method });
    const checkout = async () => {
      const response = await pay(bookingId, 'payu');
      assert.equal(response.status, 200, await response.clone().text());
      return (await response.json()).data;
    };
    const [bkPayment, repeat] = await Promise.all([checkout(), checkout()]);
    assert.equal(bkPayment.paymentId, repeat.paymentId);
    assert.equal((await pay(bookingId, 'wallet')).status, 409);
    replies.set(bkPayment.paymentId, { status: 'failure', error_Message: 'Declined' });
    await pool.query('UPDATE "Payments" SET "createdAt" = NOW() - INTERVAL \'11 minutes\' WHERE "id" = $1', [bkPayment.paymentId]);
    const cron = await http('/data/ev/payment/cron/reconcile-pending', {});
    assert.equal(cron.status, 200);
    const cronData = await cron.json();
    assert.equal(cronData.reconciledFailed, 1);
    assert.equal(cronData.bookingPayments.updated, 1);
    assert.equal(await topStatus(failed.topUpId), 'failed');
    assert.equal((await ledger(failed.topUpId))[0].status, 'Failed');
    const retry = await checkout();
    assert.notEqual(retry.paymentId, bkPayment.paymentId);
    replies.set(retry.paymentId, { status: 'success', amt: '10.00', mihpayid: 'sim-booking' });
    await Promise.all([verify(retry.paymentId), verify(retry.paymentId)]);
    assert.equal((await models.Booking.findByPk(bookingId)).paymentStatus, 'completed');
    assert.equal((await pool.query('SELECT status FROM "Payments" WHERE id = $1', [retry.paymentId])).rows[0].status, 'success');
    assert.equal(await logBalance(), before + 25);

    const walletId = await createPending(7);
    const debit = await Promise.all([pay(walletId, 'wallet'), pay(walletId, 'wallet')]);
    assert.ok(debit.every((response) => response.status === 200));
    assert.deepEqual((await ledger(walletId)).map((r) => [r.type, Number(r.amount), r.status]), [['debit', 7, 'Success']]);
    assert.equal(await logBalance(), before + 18);
    await evBookingService.cancelBooking(walletId, user.id);
    assert.equal(await logBalance(), before + 25);
    assert.deepEqual((await ledger(walletId)).map((r) => [r.type, Number(r.amount)]).sort(), [['credit', 7], ['debit', 7]]);
    console.log('Wallet balance deltas: initial 0, successful top-up +25, failed and pending +0, PayU booking +0, wallet booking -7, cancellation +7');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    setDbPool(null);
    await pool.end();
    if (autoCloned) {
      dropTempDatabase({ tempDb: database, ...cfg });
    }
  }
});
