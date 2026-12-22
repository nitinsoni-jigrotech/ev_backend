import path from 'node:path';
import { queryOne } from '../../common/db/index.js';
import express from 'express';
import { isElevatedRole, isOwnershipChecksEnabled } from '../../common/config/index.js';
import { validateSchema } from '../../common/middleware/validate.js';
import { escapeHtml } from '../../common/utils/escape.js';
import { asyncHandler, resolveCallerUserId, sendFirstExistingHtml } from '../../common/http/routeUtils.js';

export function createPayuRouter(container) {
  const router = express.Router();
  const { payuFinanceService, models } = container;

  const requireUserId = (req) => {
    const caller = resolveCallerUserId(req);
    const enforceStrict = isOwnershipChecksEnabled() || process.env.SECURITY_REQUIRE_AUTH_WALLET === 'true';
    if (enforceStrict) {
      if (!caller) return null;
      if (req.body?.userId && String(req.body.userId) !== String(caller) && !isElevatedRole(req)) {
        const err = new Error('Forbidden');
        err.statusCode = 403;
        throw err;
      }
      return caller;
    }
    return caller || req.body?.userId || null;
  };

  router.post(
    '/data/ev/payu/initiate',
    asyncHandler(async (req, res) => {
      const userId = requireUserId(req);
      if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });
      const result = await payuFinanceService.initiatePayU(userId, req.body || {});
      return res.json({ success: true, data: result });
    }),
  );

  const handlePayuSuccessRoute = asyncHandler(async (req, res) => {
    const payload = { ...(req.query || {}), ...(req.body || {}) };
    const html = await payuFinanceService.handlePayUSuccess(payload);
    res.type('text/html');
    return res.send(html);
  });
  router.get('/data/ev/payu/success', handlePayuSuccessRoute);
  router.post('/data/ev/payu/success', handlePayuSuccessRoute);

  const handlePayuFailureRoute = asyncHandler(async (req, res) => {
    const payload = { ...(req.query || {}), ...(req.body || {}) };
    const html = await payuFinanceService.handlePayUFailure(payload);
    res.type('text/html');
    return res.send(html);
  });
  router.get('/data/ev/payu/failure', handlePayuFailureRoute);
  router.post('/data/ev/payu/failure', handlePayuFailureRoute);

  router.post(
    '/data/ev/payu/webhook',
    asyncHandler(async (req, res) => {
      const out = await payuFinanceService.handlePayUWebhook(req.body || {});
      return res.status(200).json(out);
    }),
  );

  router.get(
    '/data/ev/payu/verify/:txnid',
    asyncHandler(async (req, res) => {
      if (isOwnershipChecksEnabled()) {
        const topUp = req.params.txnid.startsWith('bkp')
          ? await queryOne('SELECT "userId" FROM "Payments" WHERE "id" = $1', [req.params.txnid])
          : await models.WalletTopUp.findByPk(req.params.txnid).catch(() => null);
        const caller = resolveCallerUserId(req);
        if (topUp && caller && topUp.userId && String(topUp.userId) !== String(caller) && !isElevatedRole(req)) {
          return res.status(403).json({ success: false, message: 'Forbidden' });
        }
      }
      const out = await payuFinanceService.verifyPayUTopUp(req.params.txnid);
      return res.json(out);
    }),
  );

  router.post(
    '/data/ev/payu/sdk/verify',
    asyncHandler(async (req, res) => {
      const out = await payuFinanceService.handlePayUSdkVerify(req.body || {});
      return res.json(out);
    }),
  );

  router.post(
    '/data/ev/payu/sdk/hash',
    asyncHandler(async (req, res) => {
      const out = await payuFinanceService.generatePayUSdkHash(req.body || {});
      return res.json(out);
    }),
  );

  router.post(
    '/data/ev/payu/payout/transfer',
    validateSchema({
      body: {
        type: 'object',
        required: ['amount', 'beneficiaryName', 'accountNumber', 'ifsc'],
        properties: {
          amount: { type: 'number', minimum: 1 },
          beneficiaryName: { type: 'string', minLength: 1 },
          accountNumber: { type: 'string', minLength: 9 },
          ifsc: { type: 'string', minLength: 11, maxLength: 11 },
          settlementId: { type: 'string' },
          paymentMode: { type: 'string' },
          phone: { type: 'string' },
          email: { type: 'string' },
        },
      },
    }),
    asyncHandler(async (req, res) => {
      const userId = requireUserId(req);
      if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });
      const out = await payuFinanceService.initiatePayoutTransfer(userId, req.body || {});
      return res.json(out);
    }),
  );

  router.get(
    '/data/ev/payu/payout/status/:payoutId',
    asyncHandler(async (req, res) => res.json(await payuFinanceService.getPayoutStatus(req.params.payoutId))),
  );

  router.get(
    '/data/ev/payu/payout/balance',
    asyncHandler(async (_req, res) => res.json(await payuFinanceService.getPayoutBalance())),
  );

  router.post(
    '/data/ev/payu/payout/webhook',
    asyncHandler(async (req, res) => res.status(200).json(await payuFinanceService.handlePayoutWebhook(req.body || {}))),
  );

  // Unified payment gateways & JigroPay
  router.get(
    '/data/ev/payment-gateways',
    asyncHandler(async (_req, res) => {
      const gateways = await payuFinanceService.getActiveGateways();
      return res.json(gateways);
    }),
  );

  router.post(
    '/data/ev/payment/initiate',
    asyncHandler(async (req, res) => {
      const userId = requireUserId(req);
      if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });
      const out = await payuFinanceService.initiateUnifiedPayment(userId, req.body || {});
      return res.json(out);
    }),
  );

  router.get(
    '/data/ev/admin/payment-gateways',
    asyncHandler(async (_req, res) => res.json(await payuFinanceService.listAdminGateways())),
  );

  router.put(
    '/data/ev/admin/payment-gateways/:id',
    asyncHandler(async (req, res) => res.json(await payuFinanceService.updateAdminGateway(req.params.id, req.body || {}))),
  );
  router.patch(
    '/data/ev/admin/payment-gateways/:id',
    asyncHandler(async (req, res) => res.json(await payuFinanceService.updateAdminGateway(req.params.id, req.body || {}))),
  );

  router.post(
    '/data/ev/admin/payment-gateways/reorder',
    asyncHandler(async (req, res) => res.json(await payuFinanceService.reorderAdminGateways(req.body?.orders || req.body))),
  );

  router.post(
    '/data/ev/jigropay/webhook',
    asyncHandler(async (req, res) => {
      const out = await payuFinanceService.handleJigroPayWebhook(req.body || {});
      return res.status(200).json(out);
    }),
  );

  const handleJigroPayVerify = asyncHandler(async (req, res) => {
    const { txnid } = req.params;
    const topUp = await models.WalletTopUp.findByPk(txnid);
    if (!topUp) {
      return res.status(404).json({ success: false, error: `Transaction ${txnid} not found` });
    }
    if (isOwnershipChecksEnabled()) {
      const caller = resolveCallerUserId(req);
      if (caller && topUp.userId && String(topUp.userId) !== String(caller) && !isElevatedRole(req)) {
        return res.status(403).json({ success: false, message: 'Forbidden' });
      }
    }
    const out = await payuFinanceService.verifyJigroPayTopUp(txnid);
    return res.json(out);
  });
  router.get('/data/ev/jigropay/verify/:txnid', handleJigroPayVerify);
  router.post('/data/ev/jigropay/verify/:txnid', handleJigroPayVerify);

  const reconcileHandler = asyncHandler(async (_req, res) => {
    const [out, bookings] = await Promise.all([
      payuFinanceService.reconcilePendingTopUps(), payuFinanceService.reconcilePendingBookingPayments?.(),
    ]);
    return res.json(bookings?.count ? { ...out, bookingPayments: bookings } : out);
  });
  router.get('/data/ev/payment/cron/reconcile-pending', reconcileHandler);
  router.post('/data/ev/payment/cron/reconcile-pending', reconcileHandler);

  // Payment tester static HTML helpers
  router.get(
    '/payment_tester.html',
    asyncHandler(async (_req, res) => {
      const candidates = [
        path.resolve(process.cwd(), 'apps/Server/public/payment_tester.html'),
        path.resolve(process.cwd(), 'public/payment_tester.html'),
        path.resolve(process.cwd(), 'payment_tester.html'),
      ];
      return sendFirstExistingHtml(res, candidates, () =>
        res.status(404).json({ error: 'payment_tester.html file not found on server disk.' }),
      );
    }),
  );
  router.get('/payment_tester', (_req, res) => res.location('/payment_tester.html').status(302).end());
  router.get('/payu-test', (_req, res) =>
    res.type('text/html').send(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>PayU Payment Gateway — Interactive Tester</title></head>
<body><h1>PayU Payment Gateway Interactive Tester</h1><p>Use /data/ev/payu/initiate to test sandbox checkout.</p></body>
</html>`),
  );
  router.get('/payout-test', (_req, res) =>
    res.type('text/html').send(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>PayU Payout — Interactive Testing Dashboard</title></head>
<body><h1>PayU Payout Interactive Testing Dashboard</h1><p>Use /data/ev/payu/payout/* endpoints to test payouts.</p></body>
</html>`),
  );

  router.get('/payment-success', (req, res) => {
    const txnid = escapeHtml(String(req.query?.txnid || 'N/A'));
    const status = escapeHtml(String(req.query?.status || 'success'));
    return res.type('text/html').send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Payment Successful</title>
  <script>
    (function() {
      try { window.close(); } catch(e) {}
      try { if (window.Android && window.Android.close) window.Android.close(); } catch(e) {}
      try { if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.close) window.webkit.messageHandlers.close.postMessage(''); } catch(e) {}
    })();
  </script>
</head>
<body style="background:#050806;color:#fff;font-family:sans-serif;display:flex;justify-content:center;align-items:center;min-height:100vh;margin:0;">
  <div style="text-align:center;padding:40px;max-width:420px;">
    <h1>Payment Successful</h1>
    <p>Transaction ID: ${txnid}</p>
    <p>Status: ${status}</p>
    <a href="#" onclick="window.close(); return false;">Close Window</a>
  </div>
</body>
</html>`);
  });

  router.get('/payment-failed', (req, res) => {
    const txnid = escapeHtml(String(req.query?.txnid || 'N/A'));
    const reason = escapeHtml(String(req.query?.reason || 'Payment failed at gateway'));
    return res.type('text/html').send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Payment Failed</title>
  <script>
    (function() {
      try { window.close(); } catch(e) {}
      try { if (window.Android && window.Android.close) window.Android.close(); } catch(e) {}
      try { if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.close) window.webkit.messageHandlers.close.postMessage(''); } catch(e) {}
    })();
  </script>
</head>
<body style="background:#0a0607;color:#fff;font-family:sans-serif;display:flex;justify-content:center;align-items:center;min-height:100vh;margin:0;">
  <div style="text-align:center;padding:40px;max-width:420px;">
    <h1>Payment Failed</h1>
    <p>Transaction ID: ${txnid}</p>
    <p>Reason: ${reason}</p>
    <a href="#" onclick="window.close(); return false;">Close Window</a>
  </div>
</body>
</html>`);
  });

  return router;
}
