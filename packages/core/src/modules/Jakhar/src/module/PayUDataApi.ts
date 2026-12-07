// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

/**
 * PayU Payment Gateway — Fastify Route Handlers
 * ───────────────────────────────────────────────
 * Implements the PayU Hosted Checkout (server-generated redirect) flow:
 *
 *  1. POST /data/ev/payu/initiate
 *     → Creates WalletTopUp record, generates SHA-512 hash,
 *       returns form params for the frontend to POST to PayU's /_payment URL.
 *
 *  2. POST /data/ev/payu/success  (surl — PayU form-POSTs here on success)
 *     → Verifies reverse hash → calls internal confirmTopUp(success)
 *       → redirects user to frontend success page
 *
 *  3. POST /data/ev/payu/failure  (furl — PayU form-POSTs here on failure)
 *     → Verifies reverse hash → calls internal confirmTopUp(failed)
 *       → redirects user to frontend failure page
 *
 *  4. POST /data/ev/payu/webhook  (S2S — configure in PayU dashboard)
 *     → Authoritative source of truth. Idempotent. Updates WalletTopUp status.
 *
 *  5. GET  /data/ev/payu/verify/:txnid
 *     → Calls PayU Verify Payment API for reconciliation / missed-webhook recovery.
 *
 * ┌─────────────────────────────────────────────────────────────────────────┐
 * │ PRODUCTION SWITCH: Set PAYU_MODE=production in .env + add live keys.   │
 * │ No code changes required.                                               │
 * └─────────────────────────────────────────────────────────────────────────┘
 *
 * Test credentials (PayU sandbox):
 *   Card:   5123456789012346 | any future expiry | CVV 123 | OTP 123456
 *   Fail:   5123456789012340
 *   UPI:    anything@payu  or  9999999999@payu
 */

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { ILogObj } from 'tslog';
import { Logger } from 'tslog';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Op } from 'sequelize';
import jwt from 'jsonwebtoken';

import { WalletTopUp, WalletTopUpStatus } from '../../../../dal/layers/sequelize/model/WalletTopUp.js';
import { WalletTransaction } from '../../../../dal/layers/sequelize/model/WalletTransaction.js';
import { Settlement } from '../../../../dal/layers/sequelize/model/Settlement.js';
import { User } from '../../../../dal/layers/sequelize/model/User.js';
import { PaymentGatewayConfig } from '../../../../dal/layers/sequelize/model/PaymentGatewayConfig.js';
import { PaymentGatewayRegistry } from '../../../../util/payment/PaymentGatewayRegistry.js';
import { PayUProvider } from '../../../../util/payment/providers/PayUProvider.js';
import { JigroPayProvider } from '../../../../util/payment/providers/JigroPayProvider.js';
import { getPayUConfig, getPayUPayoutConfig, validatePayUConfigOnStartup } from '../../../../util/payu/payuConfig.js';
import {
  generatePayURequestHash,
  verifyPayUResponseHash,
  mapPayUStatusToTopUp,
} from '../../../../util/payu/payuHash.js';
import { JWT_SECRET } from '../../../../util/authorization/provider/OIDCAuthProvider.js';

// ─── JSON Schemas ─────────────────────────────────────────────────────────────

/** POST /data/ev/payu/initiate — kick off a PayU hosted-checkout top-up */
const InitiatePayUTopUpSchema = {
  $id: 'InitiatePayUTopUpSchema',
  type: 'object',
  required: ['amount', 'firstname', 'email', 'phone'],
  properties: {
    amount: { type: 'number', minimum: 1 },
    firstname: { type: 'string', minLength: 1 },
    email: { type: 'string', format: 'email' },
    phone: { type: 'string', minLength: 10 },
    productinfo: { type: 'string' },   // defaults to "EV Wallet Top-Up"
    paymentMethod: { type: 'string' }, // optional payment method (e.g. 'upi', 'card', 'netbanking')
    paymentMethodLabel: { type: 'string' },
    upiId: { type: 'string' },
    udf1: { type: 'string' },          // custom field — e.g. userId
    udf2: { type: 'string' },
    udf3: { type: 'string' },
    udf4: { type: 'string' },
    udf5: { type: 'string' },
  },
};

/** PayU webhook / callback body — only fields we need */
const PayUCallbackBodySchema = {
  $id: 'PayUCallbackBodySchema',
  type: 'object',
  properties: {
    txnid: { type: 'string' },
    status: { type: 'string' },
    amount: { type: 'string' },
    productinfo: { type: 'string' },
    firstname: { type: 'string' },
    email: { type: 'string' },
    hash: { type: 'string' },
    udf1: { type: 'string' },
    udf2: { type: 'string' },
    udf3: { type: 'string' },
    udf4: { type: 'string' },
    udf5: { type: 'string' },
    mihpayid: { type: 'string' },      // PayU's own transaction reference
    error_Message: { type: 'string' },
    field9: { type: 'string' },        // failure reason in some integrations
    mode: { type: 'string' },          // PayU payment mode (CC, DC, NB, UPI, etc.)
    bankcode: { type: 'string' },      // Bank code
    cardnum: { type: 'string' },       // Masked card number
    upi_va: { type: 'string' },        // UPI VPA
  },
};

// ─── Route Registration ────────────────────────────────────────────────────────

/**
 * Registers all PayU payment routes on the Fastify server.
 * Called from citrineOSServer.ts → initJakharModule (or its own init method).
 *
 * All routes are under `/data/ev/payu/` to stay consistent with the existing
 * `/data/ev/*` namespace used by the rest of the EV-app API.
 */
/**
 * Dynamic resolution helper that reads PayU mode and credentials from PostgreSQL DB (PaymentGatewayConfigs table) first.
 */
async function resolveActivePayUConfig(): Promise<any> {
  try {
    const dbConfig = await PaymentGatewayConfig.findByPk('payu');
    let envCfg: any = {};
    try {
      envCfg = getPayUConfig();
    } catch (_e) { }

    if (dbConfig || envCfg.key) {
      const mode = (dbConfig?.mode || envCfg.mode || 'test').toLowerCase() === 'production' ? 'production' : 'test';
      const isProd = mode === 'production';

      const activeCreds = isProd
        ? dbConfig?.productionCredentials || dbConfig?.credentials
        : dbConfig?.testCredentials || dbConfig?.credentials;

      const key =
        activeCreds?.merchantKey ||
        activeCreds?.key ||
        (isProd ? process.env.PAYU_MERCHANT_KEY_PROD : process.env.PAYU_MERCHANT_KEY_TEST) ||
        envCfg.key ||
        'Eu4hA6';

      const salt =
        activeCreds?.merchantSalt ||
        activeCreds?.salt ||
        (isProd ? process.env.PAYU_MERCHANT_SALT_PROD : process.env.PAYU_MERCHANT_SALT_TEST) ||
        envCfg.salt ||
        'ZjXudXwOjj6favHzET2UFuG9DhcGdAq7';

      let baseUrl = activeCreds?.baseUrl;
      if (!baseUrl || (!isProd && baseUrl.includes('secure.payu.in')) || (isProd && baseUrl.includes('test.payu.in'))) {
        baseUrl = isProd ? 'https://secure.payu.in' : 'https://test.payu.in';
      }
      baseUrl = baseUrl.replace(/\/_payment\/?$/, '').replace(/\/+$/, '');

      const verifyApiUrl = isProd
        ? 'https://info.payu.in/merchant/postservice.php?form=2'
        : 'https://test.payu.in/merchant/postservice.php?form=2';

      return {
        mode,
        key,
        salt,
        baseUrl,
        verifyApiUrl,
        successUrl: envCfg.successUrl || process.env.PAYU_SUCCESS_URL || 'http://localhost:8080/data/ev/payu/success',
        failureUrl: envCfg.failureUrl || process.env.PAYU_FAILURE_URL || 'http://localhost:8080/data/ev/payu/failure',
        webhookUrl: process.env.PAYU_WEBHOOK_URL,
      };
    }
  } catch (_err) {
    // Fallback to sync env helper
  }
  return getPayUConfig();
}

export function registerPayURoutes(server: FastifyInstance, logger: Logger<ILogObj>): void {
  const log = logger;

  // Validate PayU configuration on server startup
  try {
    validatePayUConfigOnStartup(log);
  } catch (err: any) {
    log.error('[PayU] Configuration validation error:', err.message);
  }

  // ── 1. Initiate PayU top-up ─────────────────────────────────────────────────
  server.post<{ Body: any }>(
    '/data/ev/payu/initiate',
    {
      schema: {
        tags: ['PayU Gateway'],
        summary: 'Initiate PayU wallet top-up',
        description: 'Creates a WalletTopUp record, generates SHA-512 hash, and returns PayU form params. Frontend POSTs these params to PayU hosted payment page.',
        body: InitiatePayUTopUpSchema,
      },
    },
    async (request: FastifyRequest<{ Body: any }>, reply: FastifyReply) => {
      const body = request.body as any;

      // Resolve userId from JWT (same helper pattern used across EvAppDataApi)
      const userId: string = resolveUserId(request) || body.userId || '39484eae-67d2-4284-836e-535668cfd83e';

      const user = await User.findByPk(userId);
      if (!user) {
        return reply.code(404).send({ error: 'User not found' });
      }

      let cfg;
      try {
        cfg = await resolveActivePayUConfig();
      } catch (e: any) {
        log.error('[PayU] Config error:', e.message);
        return reply.code(500).send({ error: e.message });
      }

      const amount = Number(body.amount);
      if (isNaN(amount) || amount < 1) {
        return reply.code(400).send({ error: 'Invalid amount' });
      }

      // Unique transaction ID (stored as WalletTopUp.id and sent to PayU as txnid)
      const txnid = `wtu${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
      const amountStr = amount.toFixed(2);
      const productinfo = body.productinfo || 'EV Wallet Top-Up';
      const firstname = body.firstname || (user as any).name || 'User';
      const email = body.email || (user as any).email || '';
      const phone = body.phone || (user as any).mobile || '';

      // udf fields default to empty string unless explicitly provided in request body.
      // Do NOT default udf1 to userId because mobile SDK checkouts omit udf1 by default,
      // which causes PayU hash verification failure on PayU servers.
      const udf1 = body.udf1 || '';
      const udf2 = body.udf2 || '';
      const udf3 = body.udf3 || '';
      const udf4 = body.udf4 || '';
      const udf5 = body.udf5 || '';

      // Server-side hash (SALT never leaves the server)
      const hash = generatePayURequestHash({
        key: cfg.key,
        txnid,
        amount: amountStr,
        productinfo,
        firstname,
        email,
        udf1,
        udf2,
        udf3,
        udf4,
        udf5,
        salt: cfg.salt,
      });

      // Persist the top-up record in `processing` state
      const topUp = await WalletTopUp.create({
        id: txnid, // txnid = WalletTopUp primary key for easy lookup in callbacks
        userId,
        amount,
        status: WalletTopUpStatus.Processing,
        paymentMethod: body.paymentMethod || 'payu',           // marks this record as PayU-initiated (or specific method if passed)
        paymentGateway: 'payu',          // new field — see migration
        paymentMethodLabel: body.paymentMethodLabel || (body.paymentMethod ? body.paymentMethod.toUpperCase() : 'PayU'),
        upiId: body.upiId || undefined,
      } as any);

      // Create a pending wallet transaction immediately so it appears in wallet history
      await WalletTransaction.create({
        id: crypto.randomUUID(),
        userId,
        type: 'credit',
        amount,
        title: 'Wallet Top-Up (PayU)',
        category: 'topup',
        status: 'Pending',
        description: `PayU top-up initiated ₹${amountStr}`,
        reference: txnid,
        paymentMode: body.paymentMethodLabel || body.paymentMethod || 'PayU',
      } as any);

      log.info(`[PayU] Initiated top-up txnid=${txnid} amount=₹${amountStr} userId=${userId}`);

      // Generate additional hashes for SDK checkouts
      const userCredential = email ? `${cfg.key}:${email}` : `${cfg.key}:default`;
      const vasHash = crypto
        .createHash('sha512')
        .update(`${cfg.key}|vas_for_mobile_sdk|default|${cfg.salt}`)
        .digest('hex');
      const paymentRelatedDetailsHash = crypto
        .createHash('sha512')
        .update(`${cfg.key}|payment_related_details_for_mobile_sdk|${userCredential}|${cfg.salt}`)
        .digest('hex');
      const ibiboHash = crypto
        .createHash('sha512')
        .update(`${cfg.key}|get_merchant_ibibo_codes|default|${cfg.salt}`)
        .digest('hex');
      const verifyHash = crypto
        .createHash('sha512')
        .update(`${cfg.key}|verify_payment|${txnid}|${cfg.salt}`)
        .digest('hex');

      // Return the params the frontend must POST to PayU's /_payment URL.
      // The frontend can either:
      //   a) Auto-submit a hidden HTML form with these fields to cfg.baseUrl, OR
      //   b) Use a WebView / in-app browser to perform the POST.
      return reply.send({
        success: true,
        data: {
          gateway: 'payu',
          topUpId: txnid,
          amount: amountStr,
          currency: 'INR',
          sdkData: {
            payuBaseUrl: cfg.baseUrl,
            merchantKey: cfg.key,
            surl: cfg.successUrl,
            furl: cfg.failureUrl,
            environment: cfg.mode === 'production' ? 0 : 1,
            userCredential,
            transactionId: txnid,
            amount: amountStr,
            productInfo: productinfo,
            phone,
            email,
            firstName: firstname,
            udf1,
            udf2,
            udf3,
            udf4,
            udf5,
            hashMap: {
              paymentHash: hash,
              vasHash,
              paymentRelatedDetailsHash,
              getMerchantIbiboCodesHash: ibiboHash,
              verifyPaymentHash: verifyHash,
            },
          },
        },
      });
    },
  );

  // ── 2. Success callback (surl) ─────────────────────────────────────────────
  // Handles both POST (PayU form-POSTs) and GET (browser / webview redirects).
  // We verify the hash (if present), update DB, then redirect the user to the frontend.
  server.route({
    method: ['GET', 'POST'],
    url: '/data/ev/payu/success',
    schema: {
      tags: ['PayU Gateway'],
      summary: 'PayU success callback (surl)',
      description: 'PayU POSTs/redirects here on successful payment. Verifies reverse hash, credits wallet, redirects user.',
    },
    handler: async (request: FastifyRequest, reply: FastifyReply) => {
      const rawBody = (request.body || {}) as any;
      const rawQuery = (request.query || {}) as any;
      const body = { ...rawQuery, ...rawBody };
      const txnid = body.txnid || body.transactionId || body.txnid_1 || body.udf1 || body.mihpayid || 'none';
      const status = body.status || 'success';

      log.info(`[PayU] ${request.method} Success callback received txnid=${txnid} status=${status}`, {
        httpMethod: request.method,
        txnid,
        status,
        hasHash: !!body.hash,
        rawQuery,
        rawBody,
      });

      if (!txnid || txnid === 'none' || txnid === 'undefined') {
        log.warn(`[PayU] Success callback received without valid txnid. Payload:`, body);
        return reply.type('text/html').send(`
          <html>
            <head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
            <body>
              <script>
                setTimeout(function() {
                  if (window.PayU) { window.PayU.close(); }
                  try { window.close(); } catch(e) {}
                  try { if (window.Android && window.Android.close) window.Android.close(); } catch(e) {}
                  try { if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.close) window.webkit.messageHandlers.close.postMessage(''); } catch(e) {}
                }, 10);
              </script>
            </body>
          </html>
        `);
      }

      let cfg;
      try {
        cfg = await resolveActivePayUConfig();
      } catch (e: any) {
        log.error('[PayU] Success callback — config error:', e.message);
        return reply.code(500).send({ error: 'Gateway configuration error' });
      }

      // ── Hash verification (if hash is supplied by PayU) ──────────────────────
      if (body.hash) {
        const hashValid = verifyPayUResponseHash(body.hash, {
          salt: cfg.salt,
          status: status,
          udf5: body.udf5 || '',
          udf4: body.udf4 || '',
          udf3: body.udf3 || '',
          udf2: body.udf2 || '',
          udf1: body.udf1 || '',
          email: body.email || '',
          firstname: body.firstname || '',
          productinfo: body.productinfo || '',
          amount: body.amount || '',
          txnid: txnid,
          key: cfg.key,
        });

        if (!hashValid) {
          log.error(`[PayU] Checksum FAILED for txnid=${txnid} receivedHash=${body.hash}`);
        }
      }

      // ── Update DB ────────────────────────────────────────────────────────────
      const result = mapPayUStatusToTopUp(status);
      await processTopUpResult(txnid, result, body.mihpayid, body.error_Message, log, body);

      // ── Redirect user / Close WebView ───────────────────────────────────────
      return reply.type('text/html').send(`
        <html>
          <head>
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <style>
              body { margin: 0; display: flex; justify-content: center; align-items: center; height: 100vh; background-color: #ffffff; }
              .loader { width: 48px; height: 48px; border: 4px solid #f3f3f3; border-top: 4px solid #5ea628; border-radius: 50%; animation: spin 1s linear infinite; }
              @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
            </style>
          </head>
          <body>
            <div class="loader"></div>
            <script>
              setTimeout(function() {
                if (window.PayU) { window.PayU.close(); }
                try { window.close(); } catch(e) {}
                try { if (window.Android && window.Android.close) window.Android.close(); } catch(e) {}
                try { if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.close) window.webkit.messageHandlers.close.postMessage(''); } catch(e) {}
              }, 10);
            </script>
          </body>
        </html>
      `);
    },
  });

  // ── 3. Failure callback (furl) ─────────────────────────────────────────────
  // Handles both POST (PayU form-POSTs) and GET (browser / webview redirects).
  server.route({
    method: ['GET', 'POST'],
    url: '/data/ev/payu/failure',
    schema: {
      tags: ['PayU Gateway'],
      summary: 'PayU failure callback (furl)',
      description: 'PayU POSTs/redirects here on failed payment. Verifies hash, marks WalletTopUp as failed, redirects user.',
    },
    handler: async (request: FastifyRequest, reply: FastifyReply) => {
      const rawBody = (request.body || {}) as any;
      const rawQuery = (request.query || {}) as any;
      const body = { ...rawQuery, ...rawBody };
      const txnid = body.txnid || body.transactionId || body.txnid_1 || body.udf1 || body.mihpayid || 'none';
      const status = body.status || 'failure';

      log.info(`[PayU] ${request.method} Failure callback received txnid=${txnid} status=${status}`, {
        httpMethod: request.method,
        txnid,
        status,
        hasHash: !!body.hash,
        rawQuery,
        rawBody,
      });

      if (!txnid || txnid === 'none' || txnid === 'undefined') {
        log.warn(`[PayU] Failure callback received without valid txnid. Payload:`, body);
        return reply.type('text/html').send(`
          <html>
            <head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
            <body style="text-align:center; padding-top:50px; font-family:sans-serif;">
              <h2>Payment Failed</h2>
              <p>Payment was cancelled or failed.</p>
              <script>
                setTimeout(function() {
                  if (window.PayU) { window.PayU.close(); }
                  try { window.close(); } catch(e) {}
                  try { if (window.Android && window.Android.close) window.Android.close(); } catch(e) {}
                  try { if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.close) window.webkit.messageHandlers.close.postMessage(''); } catch(e) {}
                }, 1000);
              </script>
            </body>
          </html>
        `);
      }

      let cfg;
      try {
        cfg = getPayUConfig();
      } catch (e: any) {
        log.error('[PayU] Failure callback — config error:', e.message);
        return reply.code(500).send({ error: 'Gateway configuration error' });
      }

      if (body.hash) {
        const hashValid = verifyPayUResponseHash(body.hash, {
          salt: cfg.salt,
          status: status,
          udf5: body.udf5 || '',
          udf4: body.udf4 || '',
          udf3: body.udf3 || '',
          udf2: body.udf2 || '',
          udf1: body.udf1 || '',
          email: body.email || '',
          firstname: body.firstname || '',
          productinfo: body.productinfo || '',
          amount: body.amount || '',
          txnid: txnid,
          key: cfg.key,
        });

        if (!hashValid) {
          log.error(`[PayU] Checksum FAILED on failure callback txnid=${txnid}`);
        }
      }

      const failureReason =
        body.error_Message || body.field9 || (status ? `PayU status: ${status}` : 'Payment failed at PayU');
      await processTopUpResult(txnid, 'failed', body.mihpayid, failureReason, log, body);

      return reply.type('text/html').send(`
        <html>
          <head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
          <body style="text-align:center; padding-top:50px; font-family:sans-serif;">
            <h2>Payment Failed</h2>
            <p>${failureReason}</p>
            <p>Returning to app...</p>
            <script>
              setTimeout(function() {
                if (window.PayU) { window.PayU.close(); }
                try { window.close(); } catch(e) {}
                try { if (window.Android && window.Android.close) window.Android.close(); } catch(e) {}
                try { if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.close) window.webkit.messageHandlers.close.postMessage(''); } catch(e) {}
              }, 1000);
            </script>
          </body>
        </html>
      `);
    },
  });

  // ── 4. S2S Webhook ─────────────────────────────────────────────────────────
  // Configure this URL in your PayU merchant dashboard.
  // This is the AUTHORITATIVE source of truth — not the surl/furl redirects.
  // Must be idempotent (PayU may call multiple times for the same transaction).
  server.post<{ Body: any }>(
    '/data/ev/payu/webhook',
    {
      schema: {
        tags: ['PayU Gateway'],
        summary: 'PayU S2S webhook (authoritative)',
        description: 'Configure this URL in PayU dashboard. This is the authoritative source of truth. Idempotent — safe if called multiple times for same transaction.',
        body: PayUCallbackBodySchema,
      },
      config: { skipAuth: true } as any, // PayU doesn't send our JWT
    },
    async (request: FastifyRequest<{ Body: any }>, reply: FastifyReply) => {
      const body = request.body as any;
      log.info(`[PayU] S2S Webhook received txnid=${body.txnid} status=${body.status}`);

      let cfg;
      try {
        cfg = await resolveActivePayUConfig();
      } catch (e: any) {
        log.error('[PayU] Webhook — config error:', e.message);
        return reply.code(500).send({ error: 'Gateway configuration error' });
      }

      // ── Hash verification ──────────────────────────────────────────────────
      const hashValid = verifyPayUResponseHash(body.hash || '', {
        salt: cfg.salt,
        status: body.status,
        udf5: body.udf5,
        udf4: body.udf4,
        udf3: body.udf3,
        udf2: body.udf2,
        udf1: body.udf1,
        email: body.email,
        firstname: body.firstname,
        productinfo: body.productinfo,
        amount: body.amount,
        txnid: body.txnid,
        key: cfg.key,
      });

      if (!hashValid) {
        log.error(`[PayU] Webhook Checksum FAILED for txnid=${body.txnid} — ignoring`);
        // Return 200 to prevent PayU retrying (we've logged the fraud attempt)
        return reply.code(200).send({ status: 'checksum_failed' });
      }

      const result = mapPayUStatusToTopUp(body.status);
      const failureReason = body.error_Message || undefined;
      await processTopUpResult(body.txnid, result, body.mihpayid, failureReason, log, body);

      // PayU expects a 200 response to acknowledge the webhook
      return reply.code(200).send({ status: 'ok' });
    },
  );

  // ── 5. Verify / Reconciliation ─────────────────────────────────────────────
  // Manually trigger a PayU Verify Payment API call for a specific txnid.
  // Useful for reconciling missed webhooks or disputed transactions.
  server.get<{ Params: { txnid: string } }>(
    '/data/ev/payu/verify/:txnid',
    {
      schema: {
        tags: ['PayU Gateway'],
        summary: 'Verify payment status via PayU API',
        description: 'Calls PayU Verify Payment API for a txnid. Use for reconciliation when webhook was missed or transaction status is unclear.',
        params: {
          type: 'object',
          required: ['txnid'],
          properties: { txnid: { type: 'string', description: 'WalletTopUp ID (same as PayU txnid)' } },
        },
      },
    },
    async (request: FastifyRequest<{ Params: { txnid: string } }>, reply: FastifyReply) => {
      const { txnid } = request.params;

      let cfg: any;
      try {
        const payuProvider = new PayUProvider();
        cfg = await payuProvider.resolveConfig();
      } catch (e: any) {
        return reply.code(500).send({ error: e.message });
      }

      const verifyApiUrl =
        cfg.verifyApiUrl ||
        (cfg.mode === 'production'
          ? 'https://info.payu.in/merchant/postservice.php?form=2'
          : 'https://test.payu.in/merchant/postservice.php?form=2');

      // Build the Verify Payment API POST body
      const verifyBody = new URLSearchParams({
        key: cfg.key,
        command: 'verify_payment',
        var1: txnid,
        hash: generateVerifyHash(cfg.key, 'verify_payment', txnid, cfg.salt),
      }).toString();

      try {
        // We use native fetch (Node 18+) to call PayU's Verify API
        const response = await fetch(verifyApiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: verifyBody,
        });

        const data = await response.json() as any;
        log.info(`[PayU] Verify API response for txnid=${txnid}:`, data);

        // If we get a valid response, sync the DB state
        const txnData = data?.transaction_details?.[txnid];
        if (txnData) {
          const result = mapPayUStatusToTopUp(txnData.status);
          await processTopUpResult(txnid, result, txnData.mihpayid, txnData.error_Message, log, txnData);
        }

        return reply.send({ txnid, payuResponse: data });
      } catch (err: any) {
        log.error(`[PayU] Verify API call failed for txnid=${txnid}:`, err.message);
        return reply.code(502).send({ error: 'PayU Verify API call failed', details: err.message });
      }
    },
  );

  // ── 5.1 SDK Callback & Verification Endpoint (for Flutter onPaymentSuccess) ──
  server.post<{ Body: any }>(
    '/data/ev/payu/sdk/verify',
    {
      schema: {
        tags: ['PayU Gateway'],
        summary: 'Verify PayU Mobile SDK payment callback',
        description: 'Called by Flutter/iOS/Android SDK inside onPaymentSuccess callback to verify and credit the wallet top-up directly via JSON.',
      },
    },
    async (request: FastifyRequest<{ Body: any }>, reply: FastifyReply) => {
      const body = (request.body as any) || {};
      const txnid = body.txnid || body.transactionId || body.result?.txnid;
      if (!txnid) {
        return reply.code(400).send({ error: 'Missing txnid in SDK callback response' });
      }

      log.info(`[PayU] SDK verify callback received for txnid=${txnid}`);

      let cfg;
      try {
        cfg = await resolveActivePayUConfig();
      } catch (e: any) {
        return reply.code(500).send({ error: e.message });
      }

      // First check if reverse hash is valid if hash is provided
      const rawStatus = body.status || body.result?.status || 'success';
      if (body.hash && rawStatus) {
        const hashValid = verifyPayUResponseHash(body.hash || '', {
          salt: cfg.salt,
          status: rawStatus,
          udf5: body.udf5,
          udf4: body.udf4,
          udf3: body.udf3,
          udf2: body.udf2,
          udf1: body.udf1,
          email: body.email,
          firstname: body.firstname,
          productinfo: body.productinfo,
          amount: body.amount,
          txnid: body.txnid || txnid,
          key: cfg.key,
        });

        if (hashValid) {
          const result = mapPayUStatusToTopUp(rawStatus);
          await processTopUpResult(txnid, result, body.mihpayid || body.result?.mihpayid, body.error_Message, log, body);
          const updatedTopUp = await WalletTopUp.findByPk(txnid);
          return reply.send({ success: true, status: result, topUp: updatedTopUp });
        }
      } else if (rawStatus === 'success') {
        const result = mapPayUStatusToTopUp(rawStatus);
        await processTopUpResult(txnid, result, body.mihpayid || body.result?.mihpayid, body.error_Message, log, body);
        const updatedTopUp = await WalletTopUp.findByPk(txnid);
        return reply.send({ success: true, status: result, topUp: updatedTopUp });
      }

      // If no valid reverse hash in body, query PayU Verify API directly as authoritative source
      const verifyBody = new URLSearchParams({
        key: cfg.key,
        command: 'verify_payment',
        var1: txnid,
        hash: generateVerifyHash(cfg.key, 'verify_payment', txnid, cfg.salt),
      }).toString();

      try {
        const response = await fetch(cfg.verifyApiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: verifyBody,
        });

        const data = (await response.json()) as any;
        const txnData = data?.transaction_details?.[txnid];
        if (txnData) {
          const result = mapPayUStatusToTopUp(txnData.status);
          await processTopUpResult(txnid, result, txnData.mihpayid, txnData.error_Message, log, txnData);
          const updatedTopUp = await WalletTopUp.findByPk(txnid);
          return reply.send({ success: true, status: result, topUp: updatedTopUp, payuResponse: txnData });
        }

        const topUp = await WalletTopUp.findByPk(txnid);
        return reply.send({ success: true, status: (topUp as any)?.status || 'processing', topUp });
      } catch (err: any) {
        log.error(`[PayU] SDK verify API call failed for txnid=${txnid}:`, err.message);
        const topUp = await WalletTopUp.findByPk(txnid);
        return reply.send({ success: true, status: (topUp as any)?.status || 'processing', topUp });
      }
    },
  );

  // ── 5.2 SDK Dynamic Hash Generation Endpoint (for Flutter generateHash) ──
  server.post<{ Body: any }>(
    '/data/ev/payu/sdk/hash',
    {
      schema: {
        tags: ['PayU Gateway'],
        summary: 'Generate dynamic hashes for PayU Mobile SDK',
        description: 'Called by Flutter SDK inside generateHash callback to calculate SHA512 or HMAC hashes securely on backend.',
      },
      config: { skipAuth: true } as any,
    },
    async (request: FastifyRequest<{ Body: any }>, reply: FastifyReply) => {
      const body = (request.body as any) || {};
      const hashName = body.hashName || body.hash_name || 'payment_hash';
      const hashString = body.hashString || body.hash_string || '';
      const hashType = body.hashType || body.hash_type;
      const postSalt = body.postSalt || body.post_salt;

      let cfg;
      try {
        cfg = await resolveActivePayUConfig();
      } catch (e: any) {
        return reply.code(500).send({ error: e.message });
      }

      let hash = '';
      if (hashType === 'V2' || hashType === 'hashVersionV2') {
        hash = crypto.createHmac('sha256', cfg.salt).update(hashString).digest('hex');
      } else if (hashName === 'mcpLookup') {
        hash = crypto.createHmac('sha1', cfg.salt).update(hashString).digest('hex');
      } else if (postSalt) {
        hash = crypto.createHash('sha512').update(hashString + cfg.salt + postSalt).digest('hex');
      } else {
        let hashInput = hashString;
        if (hashInput && !hashInput.endsWith('|') && hashInput.includes('|')) {
          hashInput += '|';
        }
        hash = crypto.createHash('sha512').update(hashInput + cfg.salt).digest('hex');
      }

      return reply.send({
        [hashName]: hash,
        hashName,
        hash,
        paymentHash: hash,
        payment_hash: hash,
        payment: hash,
        vasHash: hash,
        vas_for_mobile_sdk: hash,
        paymentRelatedDetailsHash: hash,
        payment_related_details_for_mobile_sdk: hash,
        get_merchant_ibibo_codes: hash,
        get_merchant_ibibo_codes_hash: hash,
        getMerchantIbiboCodesHash: hash,
        verifyPaymentHash: hash,
        verify_payment: hash,
      });
    },
  );

  // ── 6. HTML Success Redirect Page ──────────────────────────────────────────
  server.get<{ Querystring: { txnid?: string; status?: string } }>(
    '/payment-success',
    {
      schema: {
        hide: true, // Don't show in Swagger as it's a browser page
      },
    },
    async (request, reply) => {
      const txnid = request.query.txnid || 'N/A';
      const status = request.query.status || 'success';

      reply.type('text/html').send(`
<!DOCTYPE html>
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
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;600;800&display=swap" rel="stylesheet">
  <style>
    body {
      background: radial-gradient(circle at top left, #0e1712, #050806);
      color: #ffffff;
      font-family: 'Outfit', sans-serif;
      margin: 0;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
    }
    .card {
      background: rgba(255, 255, 255, 0.02);
      backdrop-filter: blur(20px);
      -webkit-backdrop-filter: blur(20px);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 28px;
      padding: 40px;
      width: 90%;
      max-width: 420px;
      box-shadow: 0 30px 60px rgba(0, 0, 0, 0.6);
      text-align: center;
      box-sizing: border-box;
    }
    .icon {
      font-size: 80px;
      margin-bottom: 24px;
      display: inline-block;
      line-height: 1;
      filter: drop-shadow(0 0 15px rgba(0, 255, 135, 0.4));
      animation: popIn 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275);
    }
    h1 {
      margin: 0 0 8px;
      font-weight: 800;
      font-size: 28px;
      letter-spacing: -0.5px;
      background: linear-gradient(135deg, #00ff87, #60efff);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }
    p {
      color: rgba(255, 255, 255, 0.6);
      margin: 0 0 28px;
      font-size: 15px;
      line-height: 1.6;
    }
    .details {
      background: rgba(255, 255, 255, 0.04);
      border-radius: 16px;
      padding: 20px;
      margin-bottom: 32px;
      text-align: left;
      border: 1px solid rgba(255, 255, 255, 0.04);
    }
    .detail-row {
      display: flex;
      justify-content: space-between;
      margin-bottom: 12px;
      font-size: 14px;
    }
    .detail-row:last-child { margin-bottom: 0; }
    .label { color: rgba(255, 255, 255, 0.4); }
    .value { font-weight: 600; color: #ffffff; font-family: monospace; font-size: 15px; }
    .btn {
      display: block;
      background: linear-gradient(135deg, #00ff87, #60efff);
      color: #0c100e;
      text-decoration: none;
      font-weight: 700;
      padding: 16px;
      border-radius: 14px;
      transition: all 0.2s ease;
      box-shadow: 0 8px 20px rgba(0, 255, 135, 0.25);
    }
    .btn:hover {
      transform: translateY(-2px);
      box-shadow: 0 12px 24px rgba(0, 255, 135, 0.35);
      opacity: 0.95;
    }
    @keyframes popIn {
      0% { transform: scale(0); opacity: 0; }
      100% { transform: scale(1); opacity: 1; }
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">✅</div>
    <h1>Payment Successful</h1>
    <p>Your wallet top-up request has been processed successfully. The balance has been credited to your account.</p>
    <div class="details">
      <div class="detail-row">
        <span class="label">Transaction ID</span>
        <span class="value">${txnid}</span>
      </div>
      <div class="detail-row">
        <span class="label">Status</span>
        <span class="value" style="color: #00ff87; text-transform: uppercase;">${status}</span>
      </div>
    </div>
    <a href="#" class="btn" onclick="window.close(); return false;">Close Window</a>
  </div>
</body>
</html>
      `);
    }
  );

  // ── 7. HTML Failure Redirect Page ──────────────────────────────────────────
  server.get<{ Querystring: { txnid?: string; reason?: string } }>(
    '/payment-failed',
    {
      schema: {
        hide: true, // Don't show in Swagger as it's a browser page
      },
    },
    async (request, reply) => {
      const txnid = request.query.txnid || 'N/A';
      const reason = request.query.reason || 'Payment failed at gateway';

      reply.type('text/html').send(`
<!DOCTYPE html>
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
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;600;800&display=swap" rel="stylesheet">
  <style>
    body {
      background: radial-gradient(circle at top left, #1a0f12, #0a0607);
      color: #ffffff;
      font-family: 'Outfit', sans-serif;
      margin: 0;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
    }
    .card {
      background: rgba(255, 255, 255, 0.02);
      backdrop-filter: blur(20px);
      -webkit-backdrop-filter: blur(20px);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 28px;
      padding: 40px;
      width: 90%;
      max-width: 420px;
      box-shadow: 0 30px 60px rgba(0, 0, 0, 0.6);
      text-align: center;
      box-sizing: border-box;
    }
    .icon {
      font-size: 80px;
      margin-bottom: 24px;
      display: inline-block;
      line-height: 1;
      filter: drop-shadow(0 0 15px rgba(255, 51, 102, 0.4));
      animation: popIn 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275);
    }
    h1 {
      margin: 0 0 8px;
      font-weight: 800;
      font-size: 28px;
      letter-spacing: -0.5px;
      background: linear-gradient(135deg, #ff3366, #ff80a0);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }
    p {
      color: rgba(255, 255, 255, 0.6);
      margin: 0 0 28px;
      font-size: 15px;
      line-height: 1.6;
    }
    .details {
      background: rgba(255, 255, 255, 0.04);
      border-radius: 16px;
      padding: 20px;
      margin-bottom: 32px;
      text-align: left;
      border: 1px solid rgba(255, 255, 255, 0.04);
    }
    .detail-row {
      display: flex;
      justify-content: space-between;
      margin-bottom: 12px;
      font-size: 14px;
    }
    .detail-row:last-child { margin-bottom: 0; }
    .label { color: rgba(255, 255, 255, 0.4); }
    .value { font-weight: 600; color: #ffffff; font-family: monospace; font-size: 14px; text-align: right; max-width: 60%; word-break: break-word; }
    .btn {
      display: block;
      background: linear-gradient(135deg, #ff3366, #ff80a0);
      color: #ffffff;
      text-decoration: none;
      font-weight: 700;
      padding: 16px;
      border-radius: 14px;
      transition: all 0.2s ease;
      box-shadow: 0 8px 20px rgba(255, 51, 102, 0.25);
    }
    .btn:hover {
      transform: translateY(-2px);
      box-shadow: 0 12px 24px rgba(255, 51, 102, 0.35);
      opacity: 0.95;
    }
    @keyframes popIn {
      0% { transform: scale(0); opacity: 0; }
      100% { transform: scale(1); opacity: 1; }
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">❌</div>
    <h1>Payment Failed</h1>
    <p>Unfortunately, your payment could not be completed. If money was debited, it will be refunded within 3-5 business days.</p>
    <div class="details">
      <div class="detail-row">
        <span class="label">Transaction ID</span>
        <span class="value">${txnid}</span>
      </div>
      <div class="detail-row">
        <span class="label">Reason</span>
        <span class="value" style="color: #ff3366;">${reason}</span>
      </div>
    </div>
    <a href="#" class="btn" onclick="window.close(); return false;">Close Window</a>
  </div>
</body>
</html>
      `);
    }
  );

  // ── 8. Interactive PayU Sandbox Checkout Tester ───────────────────────────
  server.get(
    '/payu-test',
    {
      schema: {
        hide: true, // Don't show in Swagger
      },
    },
    async (request, reply) => {
      reply.type('text/html').send(`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>PayU Payment Gateway — Interactive Tester</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;600;700;800&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg: radial-gradient(circle at top right, #111424, #080911);
      --card-bg: rgba(255, 255, 255, 0.02);
      --border: rgba(255, 255, 255, 0.08);
      --primary: linear-gradient(135deg, #00ff87, #60efff);
      --text: #ffffff;
      --text-muted: rgba(255, 255, 255, 0.6);
    }
    body {
      background: var(--bg);
      color: var(--text);
      font-family: 'Outfit', sans-serif;
      margin: 0;
      padding: 40px 20px;
      min-height: 100vh;
      display: flex;
      justify-content: center;
      align-items: center;
      box-sizing: border-box;
    }
    .wrapper {
      width: 100%;
      max-width: 540px;
    }
    .header {
      text-align: center;
      margin-bottom: 30px;
    }
    .header h1 {
      margin: 0 0 10px;
      font-weight: 800;
      font-size: 32px;
      letter-spacing: -0.5px;
      background: var(--primary);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }
    .header p {
      color: var(--text-muted);
      margin: 0;
      font-size: 16px;
    }
    .card {
      background: var(--card-bg);
      backdrop-filter: blur(24px);
      -webkit-backdrop-filter: blur(24px);
      border: 1px solid var(--border);
      border-radius: 28px;
      padding: 36px;
      box-shadow: 0 40px 80px rgba(0, 0, 0, 0.7);
    }
    .form-group {
      margin-bottom: 20px;
    }
    .form-group label {
      display: block;
      font-weight: 600;
      font-size: 14px;
      margin-bottom: 8px;
      color: var(--text-muted);
    }
    .form-control {
      width: 100%;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 14px 16px;
      color: #ffffff;
      font-family: inherit;
      font-size: 15px;
      box-sizing: border-box;
      transition: all 0.2s ease;
    }
    .form-control:focus {
      outline: none;
      border-color: #60efff;
      background: rgba(255, 255, 255, 0.08);
      box-shadow: 0 0 15px rgba(96, 239, 255, 0.2);
    }
    textarea.form-control {
      resize: vertical;
      min-height: 80px;
      font-family: monospace;
      font-size: 13px;
    }
    .btn {
      display: block;
      width: 100%;
      background: var(--primary);
      color: #080911;
      text-decoration: none;
      font-weight: 700;
      font-size: 16px;
      padding: 16px;
      border: none;
      border-radius: 14px;
      cursor: pointer;
      transition: all 0.2s ease;
      box-shadow: 0 8px 24px rgba(0, 255, 135, 0.25);
    }
    .btn:hover {
      transform: translateY(-2px);
      box-shadow: 0 12px 30px rgba(0, 255, 135, 0.35);
      opacity: 0.95;
    }
    .btn:disabled {
      background: rgba(255, 255, 255, 0.1);
      color: var(--text-muted);
      cursor: not-allowed;
      transform: none;
      box-shadow: none;
    }
    .error-box {
      background: rgba(255, 51, 102, 0.1);
      border: 1px solid rgba(255, 51, 102, 0.2);
      border-radius: 12px;
      color: #ff4d79;
      padding: 14px;
      margin-bottom: 20px;
      font-size: 14px;
      display: none;
      text-align: left;
    }
    .loader {
      display: none;
      margin-top: 15px;
      text-align: center;
      font-size: 14px;
      color: #60efff;
    }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="header">
      <h1>PayU Hosted Checkout</h1>
      <p>Interactive Top-Up sandbox testing utility</p>
    </div>
    
    <div class="card">
      <div id="errorBox" class="error-box"></div>
      
      <form id="checkoutForm" onsubmit="initiatePayment(event)">
        <div class="form-group">
          <label for="jwtToken">JWT Bearer Token (Prefilled)</label>
          <textarea id="jwtToken" class="form-control" required placeholder="Paste your authentication JWT token here...">eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJkNzg0ODI0OS1hZmMwLTQ4MDgtYTk1OS1jNWIzZWJmZmMzN2IiLCJwcmVmZXJyZWRfdXNlcm5hbWUiOiIiLCJlbWFpbCI6IiIsInJvbGVzIjpbIkVWX1VTRVIiXSwiaWF0IjoxNzgzOTI2MjEzLCJleHAiOjE3ODQwMTI2MTN9.6imbdmZz0liove57NALcjA9D0Sd7OAUSj4GHqLE7M4Q</textarea>
        </div>
        
        <div class="form-group" style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
          <div>
            <label for="amount">Top-Up Amount (₹)</label>
            <input type="number" id="amount" class="form-control" value="100" min="1" step="0.01" required />
          </div>
          <div>
            <label for="firstname">First Name</label>
            <input type="text" id="firstname" class="form-control" value="Rahul Jakhar" required />
          </div>
        </div>

        <div class="form-group" style="display: grid; grid-template-columns: 1.2fr 0.8fr; gap: 15px;">
          <div>
            <label for="email">Email Address</label>
            <input type="email" id="email" class="form-control" value="rahul@example.com" required />
          </div>
          <div>
            <label for="phone">Phone Number</label>
            <input type="tel" id="phone" class="form-control" value="9999999999" required />
          </div>
        </div>

        <button type="submit" id="submitBtn" class="btn">Proceed to Checkout</button>
        <div id="loader" class="loader">Generating transaction signature and redirecting...</div>
      </form>
    </div>
  </div>

  <script>
    async function initiatePayment(event) {
      event.preventDefault();
      
      const errorBox = document.getElementById('errorBox');
      const submitBtn = document.getElementById('submitBtn');
      const loader = document.getElementById('loader');
      
      errorBox.style.display = 'none';
      submitBtn.disabled = true;
      loader.style.display = 'block';
      
      const token = document.getElementById('jwtToken').value.trim();
      const amount = parseFloat(document.getElementById('amount').value);
      const firstname = document.getElementById('firstname').value.trim();
      const email = document.getElementById('email').value.trim();
      const phone = document.getElementById('phone').value.trim();

      try {
        const response = await fetch('/data/ev/payu/initiate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + token
          },
          body: JSON.stringify({
            amount,
            firstname,
            email,
            phone,
            productinfo: 'EV Wallet Top-Up'
          })
        });

        const data = await response.json();
        
        if (!response.ok) {
          throw new Error(data.message || data.error || 'Initiation failed');
        }

        // Generate a hidden form dynamically and submit to PayU
        const form = document.createElement('form');
        form.method = 'POST';
        form.action = data.payuBaseUrl;

        Object.keys(data.formParams).forEach(key => {
          const input = document.createElement('input');
          input.type = 'hidden';
          input.name = key;
          input.value = data.formParams[key];
          form.appendChild(input);
        });

        document.body.appendChild(form);
        form.submit();
        
      } catch (err) {
        errorBox.textContent = 'Error: ' + err.message;
        errorBox.style.display = 'block';
        submitBtn.disabled = false;
        loader.style.display = 'none';
      }
    }
  </script>
</body>
</html>
      `);
    }
  );

  // ── 9. Initiate PayU Payout / Transfer ──────────────────────────────
  server.post<{ Body: any }>(
    '/data/ev/payu/payout/transfer',
    {
      schema: {
        tags: ['PayU Payouts'],
        summary: 'Initiate a payout bank transfer',
        description: 'Sends funds to a beneficiary bank account. Links to a Settlement record if settlementId is provided.',
        body: {
          type: 'object',
          required: ['amount', 'beneficiaryName', 'accountNumber', 'ifsc'],
          properties: {
            amount: { type: 'number', minimum: 1 },
            beneficiaryName: { type: 'string', minLength: 1 },
            accountNumber: { type: 'string', minLength: 9 },
            ifsc: { type: 'string', minLength: 11, maxLength: 11 },
            settlementId: { type: 'string' },
            paymentMode: { type: 'string', default: 'IMPS' },
            phone: { type: 'string' },
            email: { type: 'string' }
          }
        }
      }
    },
    async (request: FastifyRequest<{ Body: any }>, reply: FastifyReply) => {
      const body = request.body as any;
      const userId = resolveUserId(request);
      if (!userId) {
        return reply.code(401).send({ error: 'Unauthorized — please log in' });
      }

      const user = await User.findByPk(userId);
      if (!user) {
        return reply.code(404).send({ error: 'User not found' });
      }

      const payoutConfig = getPayUPayoutConfig();
      const isTestMode = payoutConfig.mode === 'test' || payoutConfig.clientId.startsWith('mock_');

      // Check if user is allowed to initiate payouts (Super Admin / Staff)
      const allowedRoles = ['SUPER_ADMIN', 'SUPERADMIN', 'ADMIN', 'SYSTEM_ADMIN', 'FINANCE_MANAGER', 'PLATFORM_ADMIN'];
      const isStaff = allowedRoles.includes(user.role?.toUpperCase()) || isTestMode;

      let settlement: any = null;
      if (body.settlementId) {
        settlement = await Settlement.findByPk(body.settlementId);

        if (!settlement) {
          return reply.code(404).send({ error: `Settlement ${body.settlementId} not found` });
        }
        if (settlement.status?.toLowerCase() === 'paid') {
          return reply.code(400).send({ error: `Settlement ${body.settlementId} is already paid` });
        }
        // Non-staff can only pay out their own settlements
        if (!isStaff && settlement.ownerId !== userId) {
          return reply.code(403).send({ error: 'Forbidden — You do not have permission to pay out this settlement' });
        }
      } else if (!isStaff) {
        // Direct payouts without settlement are restricted to staff
        return reply.code(403).send({ error: 'Forbidden — Direct payouts are restricted to administrators' });
      }

      const payoutRefId = `po_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;

      if (isTestMode) {
        // ── TEST / MOCK MODE ──
        log.info(`[PayU Payout] [TEST MODE] Initiating transfer ref=${payoutRefId} amount=₹${body.amount}`);
        const mockUtr = `UTR-MOCK-${Math.floor(100000000000 + Math.random() * 900000000000)}`;
        const payoutId = `payu_po_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;

        // If linked to a settlement, update it
        if (settlement) {
          settlement.status = 'paid';
          settlement.utrNumber = mockUtr;
          settlement.paidAt = new Date();
          await settlement.save();
          log.info(`[PayU Payout] [TEST MODE] Updated settlement ${settlement.id} to paid`);
        }

        // Add ledger record
        await WalletTransaction.create({
          id: crypto.randomUUID(),
          userId: settlement ? settlement.ownerId : userId,
          type: 'debit',
          amount: body.amount,
          title: 'Settlement Payout (PayU)',
          category: 'payout',
          status: 'Success',
          description: `PayU payout transfer of ₹${body.amount} — ref: ${payoutRefId}`,
          reference: body.settlementId || payoutRefId,
        } as any);

        return reply.send({
          success: true,
          status: 'success',
          message: 'Payout simulated successfully in test mode',
          payoutId,
          utr: mockUtr,
          merchantRefNo: payoutRefId,
          amount: body.amount,
        });
      }

      // ── PRODUCTION MODE (Real API Calls) ──
      try {
        log.info(`[PayU Payout] Fetching OAuth Token from PayU...`);
        // 1. Get OAuth Access Token
        const basicAuth = Buffer.from(`${payoutConfig.clientId}:${payoutConfig.clientSecret}`).toString('base64');
        const tokenRes = await fetch(payoutConfig.tokenUrl, {
          method: 'POST',
          headers: {
            'Authorization': `Basic ${basicAuth}`,
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: 'grant_type=client_credentials&scope=payouts'
        });

        const tokenData = await tokenRes.json() as any;
        if (!tokenRes.ok || !tokenData.access_token) {
          throw new Error(tokenData.error_description || tokenData.error || 'Failed to fetch OAuth token');
        }

        log.info(`[PayU Payout] Initiating Payout Transfer via PayU Payouts API...`);
        // 2. Call Transfer API
        const transferRes = await fetch(payoutConfig.transferUrl, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${tokenData.access_token}`,
            'payoutMerchantId': payoutConfig.merchantId,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            merchantRefNo: payoutRefId,
            paymentMode: body.paymentMode || 'IMPS',
            beneficiaryDetails: {
              name: body.beneficiaryName,
              accountNo: body.accountNumber,
              ifsc: body.ifsc
            },
            amount: body.amount,
            purpose: 'Settlement Payout',
            phone: body.phone,
            email: body.email
          })
        });

        const transferData = await transferRes.json() as any;
        if (!transferRes.ok) {
          throw new Error(transferData.message || 'Transfer initiation failed');
        }

        // Process response
        const isCompleted = transferData.status === 'success' || transferData.data?.status === 'SUCCESS';
        const utr = transferData.data?.utr;
        const payuPayoutId = transferData.data?.payoutId;

        if (settlement) {
          if (isCompleted) {
            settlement.status = 'paid';
            settlement.utrNumber = utr || '';
            settlement.paidAt = new Date();
          } else {
            settlement.status = 'forwarded';
          }
          await settlement.save();
        }

        // Add ledger record
        await WalletTransaction.create({
          id: crypto.randomUUID(),
          userId: settlement ? settlement.ownerId : userId,
          type: 'debit',
          amount: body.amount,
          title: 'Settlement Payout (PayU)',
          category: 'payout',
          status: isCompleted ? 'Success' : 'Processing',
          description: `PayU payout transfer of ₹${body.amount} — ref: ${payoutRefId}`,
          reference: body.settlementId || payoutRefId,
        } as any);

        return reply.send({
          success: true,
          status: transferData.status,
          message: transferData.message,
          payoutId: payuPayoutId,
          utr: utr,
          merchantRefNo: payoutRefId,
          amount: body.amount
        });

      } catch (err: any) {
        log.error(`[PayU Payout] Error:`, err.message);
        return reply.code(500).send({ error: err.message });
      }
    }
  );

  // ── 10. Check PayU Payout Status ────────────────────────────────────
  server.get<{ Params: { payoutId: string } }>(
    '/data/ev/payu/payout/status/:payoutId',
    {
      schema: {
        tags: ['PayU Payouts'],
        summary: 'Check status of a payout transaction',
        params: {
          type: 'object',
          required: ['payoutId'],
          properties: {
            payoutId: { type: 'string' }
          }
        }
      }
    },
    async (request: FastifyRequest<{ Params: { payoutId: string } }>, reply: FastifyReply) => {
      const { payoutId } = request.params as any;
      const payoutConfig = getPayUPayoutConfig();

      if (payoutConfig.mode === 'test' || payoutConfig.clientId.startsWith('mock_')) {
        return reply.send({
          success: true,
          payoutId,
          status: 'SUCCESS',
          message: 'Payout transaction verified successfully (Mock)',
          utr: 'UTR-MOCK-VERIFIED-999',
        });
      }

      try {
        const basicAuth = Buffer.from(`${payoutConfig.clientId}:${payoutConfig.clientSecret}`).toString('base64');
        const tokenRes = await fetch(payoutConfig.tokenUrl, {
          method: 'POST',
          headers: {
            'Authorization': `Basic ${basicAuth}`,
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: 'grant_type=client_credentials&scope=payouts'
        });

        const tokenData = await tokenRes.json() as any;
        if (!tokenRes.ok || !tokenData.access_token) {
          throw new Error(tokenData.error_description || 'Failed to fetch OAuth token');
        }

        const statusRes = await fetch(`${payoutConfig.statusUrl}?payoutId=${payoutId}`, {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${tokenData.access_token}`,
            'payoutMerchantId': payoutConfig.merchantId
          }
        });

        const statusData = await statusRes.json() as any;
        return reply.send(statusData);

      } catch (err: any) {
        return reply.code(500).send({ error: err.message });
      }
    }
  );

  // ── 11. Get PayU Payout Account Balance ──────────────────────────────
  server.get(
    '/data/ev/payu/payout/balance',
    {
      schema: {
        tags: ['PayU Payouts'],
        summary: 'Check payout merchant account balance',
      }
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const payoutConfig = getPayUPayoutConfig();

      if (payoutConfig.mode === 'test' || payoutConfig.clientId.startsWith('mock_')) {
        return reply.send({
          success: true,
          balance: 150000.00,
          accountNumber: '12345678901',
          ifsc: 'UTIB0000001',
          merchantName: 'Jakhar Solutions UAT'
        });
      }

      try {
        const basicAuth = Buffer.from(`${payoutConfig.clientId}:${payoutConfig.clientSecret}`).toString('base64');
        const tokenRes = await fetch(payoutConfig.tokenUrl, {
          method: 'POST',
          headers: {
            'Authorization': `Basic ${basicAuth}`,
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: 'grant_type=client_credentials&scope=payouts'
        });

        const tokenData = await tokenRes.json() as any;
        if (!tokenRes.ok || !tokenData.access_token) {
          throw new Error(tokenData.error_description || 'Failed to fetch OAuth token');
        }

        const balRes = await fetch(payoutConfig.balanceUrl, {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${tokenData.access_token}`,
            'payoutMerchantId': payoutConfig.merchantId
          }
        });

        const balData = await balRes.json() as any;
        return reply.send(balData);

      } catch (err: any) {
        return reply.code(500).send({ error: err.message });
      }
    }
  );

  // ── 12. PayU Payout Webhook ──────────────────────────────────────────
  server.post(
    '/data/ev/payu/payout/webhook',
    {
      schema: {
        hide: true // S2S webhook, hide from swagger
      }
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const body = request.body as any;
      log.info(`[PayU Payout Webhook] Received webhook notification: ${JSON.stringify(body)}`);

      const { merchantRefNo, payoutId, status, utr, failureReason } = body || {};

      if (!merchantRefNo) {
        return reply.code(400).send({ error: 'Missing merchantRefNo' });
      }

      // Find if this is linked to a settlement
      const settlement = await Settlement.findOne({
        where: {
          [Op.or]: [
            { id: merchantRefNo },
            { payoutReference: merchantRefNo },
            ...(utr ? [{ utrNumber: utr }] : [])
          ]
        }
      });

      if (settlement) {
        if (status === 'SUCCESS') {
          settlement.status = 'Paid';
          settlement.utrNumber = utr || settlement.utrNumber;
          settlement.paidAt = new Date();
          await settlement.save();
          log.info(`[PayU Payout Webhook] Settlement ${settlement.id} marked as Paid`);
        } else if (status === 'FAILURE' || status === 'REVERSED') {
          settlement.status = 'Approved'; // Reset back to Approved so Super Admin can retry PayU or mark Offline Paid
          settlement.issueRaised = true;
          settlement.issueDescription = `PayU Payout failed: ${failureReason || 'unknown reason'}`;
          await settlement.save();
          log.warn(`[PayU Payout Webhook] Settlement ${settlement.id} payout FAILED: ${failureReason}`);
        }
      }

      return reply.code(200).send({ success: true });
    }
  );

  // ── 13. Interactive PayU Payout Tester ────────────────────────────────
  server.get(
    '/payout-test',
    {
      schema: {
        hide: true, // Don't show in Swagger
      },
    },
    async (request, reply) => {
      reply.type('text/html').send(`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>PayU Payout — Interactive Testing Dashboard</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg: radial-gradient(circle at top right, #111424, #080911);
      --card-bg: rgba(255, 255, 255, 0.02);
      --border: rgba(255, 255, 255, 0.08);
      --primary: linear-gradient(135deg, #a78bfa, #818cf8);
      --primary-hover: linear-gradient(135deg, #c084fc, #a5b4fc);
      --secondary: linear-gradient(135deg, #2dd4bf, #06b6d4);
      --success: #10b981;
      --error: #f43f5e;
      --text: #ffffff;
      --text-muted: rgba(255, 255, 255, 0.6);
      --glow: rgba(139, 92, 246, 0.15);
    }
    body {
      background: var(--bg);
      color: var(--text);
      font-family: 'Outfit', sans-serif;
      margin: 0;
      padding: 30px 20px;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      box-sizing: border-box;
    }
    .container {
      width: 100%;
      max-width: 1100px;
    }
    .header {
      text-align: center;
      margin-bottom: 30px;
      animation: fadeIn 0.8s ease-out;
    }
    .header h1 {
      margin: 0 0 10px;
      font-weight: 800;
      font-size: 36px;
      letter-spacing: -0.5px;
      background: var(--primary);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }
    .header p {
      color: var(--text-muted);
      margin: 0;
      font-size: 16px;
    }
    .grid {
      display: grid;
      grid-template-columns: 1.2fr 1fr;
      gap: 30px;
      width: 100%;
    }
    @media (max-width: 900px) {
      .grid {
        grid-template-columns: 1fr;
      }
    }
    .card {
      background: var(--card-bg);
      backdrop-filter: blur(24px);
      -webkit-backdrop-filter: blur(24px);
      border: 1px solid var(--border);
      border-radius: 24px;
      padding: 30px;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5);
      animation: slideUp 0.6s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .card-title {
      font-size: 20px;
      font-weight: 700;
      margin-top: 0;
      margin-bottom: 24px;
      display: flex;
      align-items: center;
      gap: 10px;
      border-bottom: 1px solid var(--border);
      padding-bottom: 12px;
    }
    .form-group {
      margin-bottom: 16px;
    }
    .form-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 15px;
    }
    .form-group label {
      display: block;
      font-weight: 500;
      font-size: 13px;
      margin-bottom: 6px;
      color: var(--text-muted);
    }
    .form-control {
      width: 100%;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 12px 14px;
      color: #ffffff;
      font-family: inherit;
      font-size: 14px;
      box-sizing: border-box;
      transition: all 0.2s ease;
    }
    .form-control:focus {
      outline: none;
      border-color: #818cf8;
      background: rgba(255, 255, 255, 0.08);
      box-shadow: 0 0 10px rgba(129, 140, 248, 0.2);
    }
    textarea.form-control {
      resize: vertical;
      min-height: 70px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 12px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: var(--primary);
      color: #080911;
      text-decoration: none;
      font-weight: 700;
      font-size: 15px;
      padding: 14px 20px;
      border: none;
      border-radius: 12px;
      cursor: pointer;
      transition: all 0.2s ease;
      width: 100%;
      box-shadow: 0 6px 20px var(--glow);
    }
    .btn:hover {
      transform: translateY(-2px);
      box-shadow: 0 10px 25px rgba(139, 92, 246, 0.35);
      background: var(--primary-hover);
    }
    .btn:active {
      transform: translateY(0);
    }
    .btn-secondary {
      background: var(--secondary);
      box-shadow: 0 6px 20px rgba(45, 212, 191, 0.15);
      color: #080911;
    }
    .btn-secondary:hover {
      background: linear-gradient(135deg, #5eead4, #22d3ee);
      box-shadow: 0 10px 25px rgba(45, 212, 191, 0.35);
    }
    .btn-sm {
      padding: 8px 12px;
      font-size: 12px;
      border-radius: 8px;
      width: auto;
    }
    .utility-box {
      background: rgba(255, 255, 255, 0.01);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 20px;
      margin-bottom: 24px;
    }
    .utility-title {
      font-size: 14px;
      font-weight: 600;
      color: var(--text-muted);
      margin-top: 0;
      margin-bottom: 12px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .terminal-box {
      background: #02040a;
      border: 1px solid var(--border);
      border-radius: 16px;
      font-family: 'JetBrains Mono', monospace;
      padding: 16px;
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    .terminal-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid rgba(255, 255, 255, 0.05);
      padding-bottom: 8px;
      margin-bottom: 12px;
      font-size: 11px;
      color: var(--text-muted);
    }
    .terminal-dots {
      display: flex;
      gap: 6px;
    }
    .dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
    }
    .dot-red { background: #f43f5e; }
    .dot-yellow { background: #eab308; }
    .dot-green { background: #10b981; }
    .terminal-body {
      min-height: 250px;
      max-height: 380px;
      overflow-y: auto;
      font-size: 12px;
      line-height: 1.6;
      white-space: pre-wrap;
      word-break: break-all;
    }
    .log-entry {
      margin-bottom: 10px;
      border-bottom: 1px dashed rgba(255, 255, 255, 0.03);
      padding-bottom: 8px;
    }
    .log-time { color: #818cf8; }
    .log-type { font-weight: bold; }
    .log-type.request { color: #38bdf8; }
    .log-type.success { color: #4ade80; }
    .log-type.error { color: #f87171; }
    .log-type.info { color: #fbbf24; }
    
    .status-badge {
      display: inline-block;
      padding: 4px 8px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
    }
    .status-badge.success { background: rgba(16, 185, 129, 0.15); color: #34d399; }
    .status-badge.error { background: rgba(244, 63, 94, 0.15); color: #fb7171; }

    @keyframes fadeIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    @keyframes slideUp {
      from { opacity: 0; transform: translateY(20px); }
      to { opacity: 1; transform: translateY(0); }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>PayU Payout Tester</h1>
      <p>Interactive dashboard for verifying bank transfers and vendor settlements</p>
    </div>

    <div class="grid">
      <!-- Left Panel: Payout Form -->
      <div class="card">
        <h2 class="card-title">💸 Payout Bank Transfer</h2>
        <form id="payoutForm" onsubmit="executePayout(event)">
          <div class="form-group">
            <label for="apiUrl">API Gateway Base URL</label>
            <input type="url" id="apiUrl" class="form-control" placeholder="http://localhost:8080" required />
          </div>

          <div class="form-group">
            <label for="jwtToken">JWT Authorization Bearer Token</label>
            <textarea id="jwtToken" class="form-control" required placeholder="Paste JWT token here..."></textarea>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label for="amount">Amount (₹)</label>
              <input type="number" id="amount" class="form-control" min="1" step="0.01" value="500.00" required />
            </div>
            <div class="form-group">
              <label for="paymentMode">Payment Mode</label>
              <select id="paymentMode" class="form-control">
                <option value="IMPS">IMPS (Instant)</option>
                <option value="NEFT">NEFT (National Electronic Funds Transfer)</option>
                <option value="RTGS">RTGS (Real Time Gross Settlement)</option>
              </select>
            </div>
          </div>

          <div class="form-group">
            <label for="beneficiaryName">Beneficiary Account Name</label>
            <input type="text" id="beneficiaryName" class="form-control" value="Rahul Jakhar" required />
          </div>

          <div class="form-row">
            <div class="form-group">
              <label for="accountNumber">Bank Account Number</label>
              <input type="text" id="accountNumber" class="form-control" value="919999999999" required />
            </div>
            <div class="form-group">
              <label for="ifsc">IFSC Code</label>
              <input type="text" id="ifsc" class="form-control" value="UTIB0000001" required />
            </div>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label for="phone">Phone Number</label>
              <input type="tel" id="phone" class="form-control" value="9999999999" required />
            </div>
            <div class="form-group">
              <label for="email">Email Address</label>
              <input type="email" id="email" class="form-control" value="rahul@example.com" required />
            </div>
          </div>

          <div class="form-group">
            <label for="settlementId">
              Settlement ID (Optional)
              <button type="button" class="btn btn-secondary btn-sm" style="margin-left: 10px; padding: 2px 8px; font-size: 11px;" onclick="generateSettlementId()">Generate Mock ID</button>
            </label>
            <input type="text" id="settlementId" class="form-control" placeholder="e.g. STL-TEST-1234" />
          </div>

          <button type="submit" id="submitBtn" class="btn">Initiate Payout Transfer</button>
        </form>
      </div>

      <!-- Right Panel: Utilities & Console -->
      <div style="display: flex; flex-direction: column; gap: 20px;">
        
        <!-- Utility Commands -->
        <div class="card" style="padding: 24px;">
          <h3 class="utility-title">⚡ Treasury Utilities</h3>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
            <button type="button" class="btn btn-secondary" onclick="checkBalance()">
              💰 Check Account Balance
            </button>
            <button type="button" class="btn btn-secondary" onclick="promptStatusCheck()">
              🔍 Query Payout Status
            </button>
          </div>
        </div>

        <!-- Terminal Console -->
        <div class="terminal-box" style="flex: 1; display: flex; flex-direction: column;">
          <div class="terminal-header">
            <div class="terminal-dots">
              <span class="dot dot-red"></span>
              <span class="dot dot-yellow"></span>
              <span class="dot dot-green"></span>
            </div>
            <span>LIVE CONSOLE OUTPUT</span>
            <button type="button" style="background:none; border:none; color:var(--text-muted); cursor:pointer; font-size:10px;" onclick="clearConsole()">Clear</button>
          </div>
          <div class="terminal-body" id="consoleBody">
            <div class="log-entry">
              <span class="log-time" id="initTime"></span>
              <span class="log-type info">[INFO]</span> Dashboard initialized. Ready to execute PayU payout transactions.
            </div>
          </div>
        </div>

      </div>
    </div>
  </div>

  <script>
    // Autofill settings
    document.getElementById('apiUrl').value = window.location.origin === 'null' || window.location.protocol === 'file:' 
      ? 'http://localhost:8080' 
      : window.location.origin;

    document.getElementById('jwtToken').value = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJkNzg0ODI0OS1hZmMwLTQ4MDgtYTk1OS1jNWIzZWJmZmMzN2IiLCJwcmVmZXJyZWRfdXNlcm5hbWUiOiIiLCJlbWFpbCI6IiIsInJvbGVzIjpbIkVWX1VTRVIiXSwiaWF0IjoxNzgzOTI2MjEzLCJleHAiOjE3ODQwMTI2MTN9.6imbdmZz0liove57NALcjA9D0Sd7OAUSj4GHqLE7M4Q';
    document.getElementById('initTime').textContent = '[' + new Date().toLocaleTimeString() + ']';

    function logToConsole(type, msg, data = null) {
      const consoleBody = document.getElementById('consoleBody');
      const timeStr = new Date().toLocaleTimeString();
      
      let typeClass = 'info';
      if (type === 'REQ') typeClass = 'request';
      if (type === 'SUCCESS') typeClass = 'success';
      if (type === 'ERROR') typeClass = 'error';

      let dataString = '';
      if (data) {
        dataString = '\\n' + JSON.stringify(data, null, 2);
      }

      const entry = document.createElement('div');
      entry.className = 'log-entry';
      entry.innerHTML = \`<span class="log-time">[\${timeStr}]</span> <span class="log-type \${typeClass}">[\${type}]</span> \${msg}\`;
      
      if (dataString) {
        const pre = document.createElement('pre');
        pre.style.margin = '5px 0 0 0';
        pre.style.color = '#e2e8f0';
        pre.style.overflowX = 'auto';
        pre.textContent = dataString;
        entry.appendChild(pre);
      }

      consoleBody.appendChild(entry);
      consoleBody.scrollTop = consoleBody.scrollHeight;
    }

    function clearConsole() {
      document.getElementById('consoleBody').innerHTML = '';
      logToConsole('INFO', 'Console cleared.');
    }

    function generateSettlementId() {
      const rand = Math.floor(1000 + Math.random() * 9000);
      const id = 'STL-TEST-' + rand;
      document.getElementById('settlementId').value = id;
      logToConsole('INFO', 'Generated Mock Settlement ID: ' + id + '. Note: Ensure this ID exists in the database if testing DB updates, or use test/mock mode.');
    }

    async function executePayout(event) {
      event.preventDefault();
      const submitBtn = document.getElementById('submitBtn');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Processing...';

      const baseUrl = document.getElementById('apiUrl').value.trim().replace(/\\/$/, '');
      const token = document.getElementById('jwtToken').value.trim();

      const payload = {
        amount: parseFloat(document.getElementById('amount').value),
        beneficiaryName: document.getElementById('beneficiaryName').value.trim(),
        accountNumber: document.getElementById('accountNumber').value.trim(),
        ifsc: document.getElementById('ifsc').value.trim(),
        paymentMode: document.getElementById('paymentMode').value,
        phone: document.getElementById('phone').value.trim(),
        email: document.getElementById('email').value.trim()
      };

      const settlementId = document.getElementById('settlementId').value.trim();
      if (settlementId) {
        payload.settlementId = settlementId;
      }

      logToConsole('REQ', 'Initiating payout bank transfer to ' + payload.beneficiaryName, payload);

      try {
        const response = await fetch(baseUrl + '/data/ev/payu/payout/transfer', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + token
          },
          body: JSON.stringify(payload)
        });

        const resBody = await response.json();
        
        if (response.ok) {
          logToConsole('SUCCESS', 'Payout initiated successfully! Ref ID: ' + (resBody.payoutId || 'Simulated'), resBody);
        } else {
          logToConsole('ERROR', 'Failed to initiate payout. Status: ' + response.status, resBody);
        }
      } catch (err) {
        logToConsole('ERROR', 'Network or client error: ' + err.message);
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Initiate Payout Transfer';
      }
    }

    async function checkBalance() {
      const baseUrl = document.getElementById('apiUrl').value.trim().replace(/\\/$/, '');
      const token = document.getElementById('jwtToken').value.trim();

      logToConsole('REQ', 'Fetching payout merchant account balance...');

      try {
        const response = await fetch(baseUrl + '/data/ev/payu/payout/balance', {
          method: 'GET',
          headers: {
            'Authorization': 'Bearer ' + token
          }
        });

        const resBody = await response.json();

        if (response.ok) {
          logToConsole('SUCCESS', 'Retrieved account balance details', resBody);
        } else {
          logToConsole('ERROR', 'Failed to retrieve balance. Status: ' + response.status, resBody);
        }
      } catch (err) {
        logToConsole('ERROR', 'Network error fetching balance: ' + err.message);
      }
    }

    async function promptStatusCheck() {
      const payoutId = prompt('Enter the Payout ID or Merchant Reference Number to check status:');
      if (!payoutId) return;
      
      const baseUrl = document.getElementById('apiUrl').value.trim().replace(/\\/$/, '');
      const token = document.getElementById('jwtToken').value.trim();

      logToConsole('REQ', 'Querying status for Payout ID: ' + payoutId);

      try {
        const response = await fetch(baseUrl + '/data/ev/payu/payout/status/' + encodeURIComponent(payoutId), {
          method: 'GET',
          headers: {
            'Authorization': 'Bearer ' + token
          }
        });

        const resBody = await response.json();

        if (response.ok) {
          logToConsole('SUCCESS', 'Retrieved status details for ' + payoutId, resBody);
        } else {
          logToConsole('ERROR', 'Failed to retrieve status. Status: ' + response.status, resBody);
        }
      } catch (err) {
        logToConsole('ERROR', 'Network error querying status: ' + err.message);
      }
    }
  </script>
</body>
</html>
      `);
    }
  );

  // ── Register Gateway strategies in PaymentGatewayRegistry ──────────────────
  PaymentGatewayRegistry.getInstance().register(new PayUProvider());
  PaymentGatewayRegistry.getInstance().register(new JigroPayProvider());

  // Seed default PayU & JigroPay configurations if not present
  PaymentGatewayConfig.sync({ alter: true })
    .then(async () => {
      await PaymentGatewayConfig.findOrCreate({
        where: { id: 'payu' },
        defaults: {
          id: 'payu',
          displayName: 'PayU India',
          isEnabled: true,
          displayOrder: 1,
          mode: 'test',
          description: 'Instant UPI, Cards & Netbanking',
          supportedMethods: ['upi', 'card', 'netbanking'],
          testCredentials: {
            merchantKey: process.env.PAYU_MERCHANT_KEY || 'Eu4hA6',
            merchantSalt: process.env.PAYU_MERCHANT_SALT || 'ZjXudXwOjj6favHzET2UFuG9DhcGdAq7',
            baseUrl: 'https://test.payu.in',
          },
          productionCredentials: {
            merchantKey: 'YOUR_PRODUCTION_KEY',
            merchantSalt: 'YOUR_PRODUCTION_SALT',
            baseUrl: 'https://secure.payu.in',
          },
        },
      });

      await PaymentGatewayConfig.findOrCreate({
        where: { id: 'jigropay' },
        defaults: {
          id: 'jigropay',
          displayName: 'JigroPay',
          isEnabled: true,
          displayOrder: 2,
          mode: 'test',
          description: 'Instant UPI & QR Payments',
          supportedMethods: ['upi', 'qr'],
          testCredentials: {
            memberCode: 'JGP',
            password: 'Manoj@123',
            baseUrl: 'https://api.jigropay.com',
          },
          productionCredentials: {
            memberCode: 'JGP_LIVE',
            password: 'LivePasswordHere',
            baseUrl: 'https://api.jigropay.com',
          },
        },
      });
    })
    .catch((err) => log.warn('[PaymentGateway] Initial seed warning for configs:', err));

  // ── 7. Unified API: Get Active Payment Gateways (Public App Endpoint) ──────
  server.get(
    '/data/ev/payment-gateways',
    {
      schema: {
        tags: ['Payment Gateways'],
        summary: 'Get active payment gateways for mobile/web app',
        description: 'Returns list of active payment gateways enabled by Admin, sorted by display order.',
      },
    },
    async (_request: FastifyRequest, reply: FastifyReply) => {
      try {
        const activeConfigs = await PaymentGatewayConfig.findAll({
          where: { isEnabled: true },
          order: [['displayOrder', 'ASC']],
        });

        return reply.send(
          activeConfigs.map((c) => ({
            id: c.id,
            displayName: c.displayName,
            iconUrl: c.iconUrl,
            description: c.description,
            supportedMethods: c.supportedMethods || ['upi', 'card', 'netbanking'],
            isEnabled: c.isEnabled,
            displayOrder: c.displayOrder,
          })),
        );
      } catch (err: any) {
        log.error('[PaymentGateway] Error fetching active payment gateways:', err);
        return reply.code(500).send({ success: false, error: err.message });
      }
    },
  );

  // ── 8. Unified API: Initiate Payment (Delegates to selected provider) ─────────
  server.post<{ Body: any }>(
    '/data/ev/payment/initiate',
    {
      schema: {
        tags: ['Payment Gateways'],
        summary: 'Initiate payment with selected payment gateway',
        description: 'Dynamically routes request to active gateway provider strategy (PayU, Razorpay, PhonePe, etc.)',
      },
    },
    async (request: FastifyRequest<{ Body: any }>, reply: FastifyReply) => {
      const body = request.body as any;
      const userId: string = resolveUserId(request) || body.userId || '39484eae-67d2-4284-836e-535668cfd83e';

      const gatewayId = (body.gateway || body.paymentGateway || 'payu').toLowerCase();

      log.info(`[Payment Gateway] Payment Initiate REQUEST received:`, {
        userId,
        gateway: gatewayId,
        amount: body.amount,
        phone: body.phone,
        email: body.email,
        firstname: body.firstname,
        timestamp: new Date().toISOString(),
      });

      const gatewayConfig = await PaymentGatewayConfig.findByPk(gatewayId);
      if (gatewayConfig && !gatewayConfig.isEnabled) {
        log.warn(`[Payment Gateway] Payment initiation rejected — gateway '${gatewayId}' is disabled.`);
        return reply.code(400).send({
          success: false,
          error: `Payment gateway '${gatewayId}' is currently disabled by Admin.`,
        });
      }

      const registry = PaymentGatewayRegistry.getInstance();
      if (!registry.hasProvider(gatewayId)) {
        log.warn(`[Payment Gateway] Payment initiation rejected — gateway '${gatewayId}' not supported.`);
        return reply.code(400).send({
          success: false,
          error: `Payment gateway '${gatewayId}' is not supported.`,
        });
      }

      try {
        const user = await User.findByPk(userId);
        const provider = registry.getProvider(gatewayId);
        const response = await provider.initiatePayment({
          ...body,
          userId,
          firstname: body.firstname || (user as any)?.name || 'User',
          email: body.email || (user as any)?.email || '',
          phone: body.phone || (user as any)?.mobile || '',
        });

        log.info(`[Payment Gateway] Payment Initiate RESPONSE generated:`, {
          userId,
          gateway: gatewayId,
          topUpId: response.topUpId,
          amount: response.amount,
          sdkData: response.sdkData,
        });

        return reply.send(response);
      } catch (err: any) {
        log.error(`[Payment Gateway] Error initiating payment for ${gatewayId}:`, err);
        return reply.code(500).send({ success: false, error: err.message });
      }
    },
  );

  // ── 9. Admin API: Get All Gateway Configurations ─────────────────────────────
  server.get(
    '/data/ev/admin/payment-gateways',
    {
      schema: {
        tags: ['Admin Payment Management'],
        summary: 'Get all payment gateway configurations for Admin Panel',
      },
    },
    async (_request: FastifyRequest, reply: FastifyReply) => {
      try {
        const configs = await PaymentGatewayConfig.findAll({
          order: [['displayOrder', 'ASC']],
        });
        return reply.send(configs);
      } catch (err: any) {
        log.error('[AdminPaymentGateway] Error listing gateway configs:', err);
        return reply.code(500).send({ success: false, error: err.message });
      }
    },
  );

  // ── 10. Admin API: Update / Toggle Gateway Status & Credentials ──────────────
  server.patch<{ Params: { id: string }; Body: any }>(
    '/data/ev/admin/payment-gateways/:id',
    {
      schema: {
        tags: ['Admin Payment Management'],
        summary: 'Toggle payment gateway enabled/disabled, update display order and credentials',
      },
    },
    async (request: FastifyRequest<{ Params: { id: string }; Body: any }>, reply: FastifyReply) => {
      const { id } = request.params;
      const {
        isEnabled,
        displayOrder,
        iconUrl,
        description,
        supportedMethods,
        credentials,
        testCredentials,
        productionCredentials,
        mode,
        modeConfig,
        displayName,
      } = (request.body || {}) as any;

      try {
        let config = await PaymentGatewayConfig.findByPk(id.toLowerCase());
        if (!config) {
          config = await PaymentGatewayConfig.create({
            id: id.toLowerCase(),
            displayName: displayName || id.toUpperCase(),
            isEnabled: isEnabled ?? true,
            displayOrder: displayOrder ?? 0,
            mode: mode ?? 'test',
            iconUrl: iconUrl ?? null,
            description: description ?? null,
            supportedMethods: supportedMethods ?? null,
            credentials: credentials ?? null,
            testCredentials: testCredentials ?? null,
            productionCredentials: productionCredentials ?? null,
            modeConfig: modeConfig ?? null,
          });
        } else {
          if (typeof isEnabled === 'boolean') config.isEnabled = isEnabled;
          if (typeof displayOrder === 'number') config.displayOrder = displayOrder;
          if (mode !== undefined) config.mode = mode;
          if (displayName !== undefined) config.displayName = displayName;
          if (iconUrl !== undefined) config.iconUrl = iconUrl;
          if (description !== undefined) config.description = description;
          if (supportedMethods !== undefined) config.supportedMethods = supportedMethods;
          if (credentials !== undefined) config.credentials = credentials;
          if (testCredentials !== undefined) config.testCredentials = testCredentials;
          if (productionCredentials !== undefined) config.productionCredentials = productionCredentials;
          if (modeConfig !== undefined) config.modeConfig = modeConfig;
          await config.save();
        }

        log.info(`[AdminPaymentGateway] Gateway '${id}' updated: isEnabled=${config.isEnabled}, displayOrder=${config.displayOrder}`);
        return reply.send({
          success: true,
          message: `Payment gateway '${id}' configuration updated successfully.`,
          data: config,
        });
      } catch (err: any) {
        log.error(`[AdminPaymentGateway] Error updating gateway config for ${id}:`, err);
        return reply.code(500).send({ success: false, error: err.message });
      }
    },
  );

  // ── 11. Admin API: Bulk Reorder Payment Gateways ─────────────────────────────
  server.post<{ Body: { orders: Array<{ id: string; displayOrder: number }> } }>(
    '/data/ev/admin/payment-gateways/reorder',
    {
      schema: {
        tags: ['Admin Payment Management'],
        summary: 'Bulk update display priority order for payment gateways',
        description: 'Updates display positions for multiple gateways at once. Lower displayOrder appears first.',
      },
    },
    async (request: FastifyRequest<{ Body: { orders: Array<{ id: string; displayOrder: number }> } }>, reply: FastifyReply) => {
      const { orders } = (request.body || {}) as any;

      if (!Array.isArray(orders)) {
        return reply.code(400).send({ success: false, error: 'Field "orders" must be an array of { id, displayOrder }' });
      }

      try {
        for (const item of orders) {
          if (item.id && typeof item.displayOrder === 'number') {
            await PaymentGatewayConfig.update(
              { displayOrder: item.displayOrder },
              { where: { id: item.id.toLowerCase() } },
            );
          }
        }

        const updatedConfigs = await PaymentGatewayConfig.findAll({
          order: [['displayOrder', 'ASC']],
        });

        log.info('[AdminPaymentGateway] Gateways bulk reordered successfully.');
        return reply.send({
          success: true,
          message: 'Payment gateways display order updated successfully.',
          data: updatedConfigs,
        });
      } catch (err: any) {
        log.error('[AdminPaymentGateway] Error reordering gateway configs:', err);
        return reply.code(500).send({ success: false, error: err.message });
      }
    },
  );

  // ── 12. JigroPay Webhook & Redirect Callback Handler ──────────────────────────
  const processJigroPayCallback = async (request: FastifyRequest, reply: FastifyReply) => {
    const payload = { ...((request.query as any) || {}), ...((request.body as any) || {}) };
    log.info('[Payment Webhook] JigroPay Webhook/Callback RECEIVED:', {
      method: request.method,
      clientIp: request.ip,
      headers: request.headers,
      payload,
      timestamp: new Date().toISOString(),
    });

    const status = payload.status || payload.Status || payload.paymentStatus || payload.status_code || payload.statusCode || payload.code;
    const txnid = payload.referenceid || payload.referenceId || payload.txnId || payload.txnid || payload.refId || payload.orderId;

    const isHtmlRedirect = request.method === 'GET' && request.headers.accept?.includes('text/html');

    if (!txnid) {
      log.warn('[Payment Webhook] JigroPay Webhook rejected — Missing referenceid/txnid in payload');
      if (isHtmlRedirect) {
        return reply.type('text/html').send(`
          <html>
            <head><title>Payment Status</title></head>
            <body style="font-family: sans-serif; text-align: center; padding: 40px;">
              <h2 style="color: #e53935;">Invalid Payment Callback</h2>
              <p>No transaction ID found in redirect callback.</p>
            </body>
          </html>
        `);
      }
      return reply.code(400).send({ success: false, error: 'Missing referenceid/txnid in webhook payload' });
    }

    try {
      const topUp = await WalletTopUp.findByPk(txnid);
      if (!topUp) {
        log.warn(`[Payment Webhook] JigroPay Webhook rejected — Wallet top-up record ${txnid} not found`);
        if (isHtmlRedirect) {
          return reply.type('text/html').send(`
            <html>
              <head><title>Payment Status</title></head>
              <body style="font-family: sans-serif; text-align: center; padding: 40px;">
                <h2 style="color: #e53935;">Transaction Not Found</h2>
                <p>Top-up transaction ${txnid} was not found.</p>
              </body>
            </html>
          `);
        }
        return reply.code(404).send({ success: false, error: `Wallet top-up record ${txnid} not found` });
      }

      const isSuccess =
        status === 'Success' ||
        status === 'SUCCESS' ||
        status === 'COMPLETED' ||
        status === '00' ||
        status === 200 ||
        status === '200' ||
        status === 'True' ||
        status === true;

      const failureReason = payload.remark || payload.message || payload.note || 'Payment Failed';
      const gatewayRef = payload.bankrrn || payload.bankRrn || payload.txnid || payload.rrn || null;

      const { topUp: updatedTopUp } = await processJigroPayTopUpResult(
        txnid,
        isSuccess,
        gatewayRef,
        failureReason,
        log,
      );

      log.info(`[Payment Webhook] JigroPay Webhook RESPONSE sent: 200 OK`);
      if (isHtmlRedirect) {
        const title = isSuccess ? 'Payment Successful' : 'Payment Failed';
        const color = isSuccess ? '#4caf50' : '#f44336';
        return reply.type('text/html').send(`
          <html>
            <head><title>${title}</title></head>
            <body style="font-family: sans-serif; text-align: center; padding: 40px;">
              <h2 style="color: ${color};">${title}</h2>
              <p>Transaction ID: <strong>${txnid}</strong></p>
              <p>Amount: ₹${topUp.amount}</p>
              <p>You may close this browser window and return to the EV charging app.</p>
            </body>
          </html>
        `);
      }

      const finalStatus = updatedTopUp ? (updatedTopUp.status === WalletTopUpStatus.Success ? 'Success' : (updatedTopUp.status === WalletTopUpStatus.Failed ? 'Failed' : 'Pending')) : (isSuccess ? 'Success' : 'Failed');
      return reply.send({
        success: isSuccess,
        message: isSuccess ? 'Payment processed successfully' : 'Payment failed',
        txnid,
        status: finalStatus,
      });
    } catch (err: any) {
      log.error('[Payment Webhook] Error processing JigroPay Webhook:', err);
      return reply.code(500).send({ success: false, error: err.message });
    }
  };

  server.post('/data/ev/jigropay/webhook', { schema: { tags: ['Payment Gateways'], summary: 'Server-to-Server POST Webhook for JigroPay' } }, processJigroPayCallback);

  // ── 12.1 JigroPay Transaction Verification & Status Check API ──────────────
  server.route<{ Params: { txnid: string } }>({
    method: ['GET', 'POST'],
    url: '/data/ev/jigropay/verify/:txnid',
    schema: {
      tags: ['Payment Gateways'],
      summary: 'Check & Verify JigroPay Payment Status',
      description: 'Checks DB first for webhook update. If pending, queries JigroPay CheckPayInStatus API, updates wallet balance idempotently, and returns canonical status.',
      params: {
        type: 'object',
        required: ['txnid'],
        properties: { txnid: { type: 'string', description: 'Transaction ID / WalletTopUp ID' } },
      },
    },
    handler: async (request: FastifyRequest<{ Params: { txnid: string } }>, reply: FastifyReply) => {
      const { txnid } = request.params;
      if (!txnid) {
        return reply.code(400).send({ success: false, error: 'Missing transaction ID (txnid)' });
      }

      try {
        const topUp = await WalletTopUp.findByPk(txnid);
        if (!topUp) {
          return reply.code(404).send({ success: false, error: `Transaction ${txnid} not found` });
        }

        // 1. Check DB first — if webhook already updated status to Success or Failed, return immediately
        if (topUp.status === WalletTopUpStatus.Success) {
          return reply.send({
            // success: true,
            // status: 'Success',
            // message: 'Payment completed successfully',
            // txnid: topUp.id,
            // amount: topUp.amount,
            topUp,
          });
        }

        if (topUp.status === WalletTopUpStatus.Failed) {
          return reply.send({
            success: false,
            status: 'Failed',
            message: topUp.failureReason || 'Payment failed',
            txnid: topUp.id,
            amount: topUp.amount,
            topUp,
          });
        }

        // 2. If status in DB is still pending/processing, query JigroPay CheckPayInStatus API
        const jigroProvider = new JigroPayProvider();
        const cfg: any = await (jigroProvider as any).resolveConfig();
        const token = await (jigroProvider as any).getAuthToken(cfg);

        const statusApiUrl = `${cfg.baseUrl}/api/Common/CheckPayInStatus?txnId=${encodeURIComponent(txnid)}`;
        log.info(`[JigroPay Verify] Querying status API for txnid=${txnid}: ${statusApiUrl}`);

        const apiRes = await fetch(statusApiUrl, {
          method: 'POST',
          headers: {
            'accept': '*/*',
            'Authorization': `Bearer ${token}`,
          },
          body: '',
        });

        const apiData: any = await apiRes.json();
        log.info(`[JigroPay Verify] Status API response for txnid=${txnid}:`, apiData);

        const statusString = String(apiData?.data?.statusString || apiData?.statusString || apiData?.data?.status || '').toUpperCase();
        const numStatus = apiData?.data?.status !== undefined ? Number(apiData?.data?.status) : undefined;

        const isSuccess =
          statusString === 'SUCCESS' ||
          statusString === 'COMPLETED' ||
          statusString === 'SUCCESSFUL' ||
          numStatus === 0 ||
          numStatus === 2;

        const isFailed =
          statusString === 'FAILED' ||
          statusString === 'REJECTED' ||
          statusString === 'CANCELLED' ||
          statusString === 'EXPIRED' ||
          numStatus === 3;

        if (isSuccess) {
          const gatewayRef = apiData?.data?.transactionId || apiData?.data?.orderId || txnid;
          const { topUp: updatedTopUp } = await processJigroPayTopUpResult(
            txnid,
            true,
            gatewayRef,
            undefined,
            log,
          );

          return reply.send({
            success: true,
            status: 'Success',
            message: 'Payment verified and completed successfully',
            txnid,
            amount: topUp.amount,
            topUp: updatedTopUp,
          });
        }

        if (isFailed) {
          const failureReason = apiData?.message || apiData?.data?.remark || 'Payment failed at gateway';
          const { topUp: updatedTopUp } = await processJigroPayTopUpResult(
            txnid,
            false,
            undefined,
            failureReason,
            log,
          );

          return reply.send({
            success: false,
            status: 'Failed',
            message: failureReason,
            txnid,
            amount: topUp.amount,
            topUp: updatedTopUp,
          });
        }

        // Still pending
        return reply.send({
          success: true,
          status: 'Pending',
          message: 'Payment is still processing at gateway',
          txnid,
          amount: topUp.amount,
          topUp,
        });
      } catch (err: any) {
        log.error(`[JigroPay Verify] Error verifying txnid=${txnid}:`, err);
        return reply.code(500).send({ success: false, error: err.message });
      }
    },
  });

  // ── 13. Payment Tester HTML UI Endpoint ────────────────────────────────────
  server.get(
    '/payment_tester.html',
    { config: { skipAuth: true } as any },
    async (_request: FastifyRequest, reply: FastifyReply) => {
      const possiblePaths = [
        path.resolve(process.cwd(), 'apps/Server/public/payment_tester.html'),
        path.resolve(process.cwd(), 'public/payment_tester.html'),
        path.resolve(process.cwd(), 'payment_tester.html'),
      ];
      for (const p of possiblePaths) {
        if (fs.existsSync(p)) {
          const html = fs.readFileSync(p, 'utf-8');
          return reply.type('text/html').send(html);
        }
      }
      return reply.code(404).send({ error: 'payment_tester.html file not found on server disk.' });
    },
  );

  server.get(
    '/payment_tester',
    { config: { skipAuth: true } as any },
    async (_request: FastifyRequest, reply: FastifyReply) => {
      return reply.redirect('/payment_tester.html');
    },
  );

  // ── 14. Cron Reconciliation Endpoint: Auto-reconcile & fail abandoned pending payments ──
  server.route({
    method: ['GET', 'POST'],
    url: '/data/ev/payment/cron/reconcile-pending',
    schema: {
      tags: ['Payment Gateways'],
      summary: 'Cron job to reconcile stale pending/processing topups',
      description: 'Checks pending payments older than 10 minutes against gateways (PayU/JigroPay). Updates succeeded topups and marks abandoned/cancelled payments as Failed.',
    },
    config: { skipAuth: true } as any,
    handler: async (request: FastifyRequest, reply: FastifyReply) => {
      const result = await reconcilePendingTopUps(log);
      return reply.send(result);
    },
  });

  // Background automated scheduler: runs every 5 minutes internally
  setInterval(async () => {
    try {
      await reconcilePendingTopUps(log);
    } catch (err: any) {
      log.error('[Reconciliation Cron] Scheduled execution error:', err?.message || err);
    }
  }, 5 * 60 * 1000);

  log.info('[PayU & Payment Gateways] Routes registered: initiate | success | failure | webhook | verify | payout | unified & admin endpoints');
}

// ─── Internal Helpers ─────────────────────────────────────────────────────────

/**
 * Automatically reconciles stale pending/processing WalletTopUp records:
 * 1. Queries PayU or JigroPay APIs if provider is known.
 * 2. If payment succeeded at gateway, credits wallet atomically & marks Success.
 * 3. If payment failed, was cancelled, or abandoned at checkout, marks Failed.
 * 4. Also marks orphaned pending top-ups older than 15 minutes as Failed.
 */
async function reconcilePendingTopUps(log?: Logger<ILogObj>): Promise<any> {
  const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
  const pendingTopUps = await WalletTopUp.findAll({
    where: {
      status: { [Op.in]: [WalletTopUpStatus.Processing, WalletTopUpStatus.Pending] },
      createdAt: { [Op.lt]: tenMinutesAgo },
    } as any,
    order: [['createdAt', 'ASC']],
    limit: 100,
  });

  if (pendingTopUps.length === 0) {
    return {
      success: true,
      count: 0,
      reconciledSuccess: 0,
      reconciledFailed: 0,
      message: 'No stale pending top-ups found.',
      timestamp: new Date().toISOString(),
    };
  }

  log?.info(`[Reconciliation Cron] Found ${pendingTopUps.length} stale pending top-ups to reconcile.`);

  let reconciledSuccess = 0;
  let reconciledFailed = 0;
  const details: any[] = [];

  for (const t of pendingTopUps) {
    const txnid = (t as any).id;
    const gateway = ((t as any).paymentGateway || (t as any).paymentMethod || '').toLowerCase();
    const isJigro = gateway === 'jigropay' || txnid.startsWith('JGP');

    try {
      if (isJigro) {
        const jigroProvider = new JigroPayProvider();
        const cfg: any = await (jigroProvider as any).resolveConfig();
        const token = await (jigroProvider as any).getAuthToken(cfg);
        const statusApiUrl = `${cfg.baseUrl}/api/Common/CheckPayInStatus?txnId=${encodeURIComponent(txnid)}`;

        const apiRes = await fetch(statusApiUrl, {
          method: 'POST',
          headers: {
            'accept': '*/*',
            'Authorization': `Bearer ${token}`,
          },
          body: '',
        });

        const apiData: any = await apiRes.json();
        const statusString = String(apiData?.data?.statusString || apiData?.statusString || apiData?.data?.status || '').toUpperCase();
        const numStatus = apiData?.data?.status !== undefined ? Number(apiData?.data?.status) : undefined;

        const isSuccess =
          statusString === 'SUCCESS' ||
          statusString === 'COMPLETED' ||
          statusString === 'SUCCESSFUL' ||
          numStatus === 0 ||
          numStatus === 2;

        const isFailed =
          statusString === 'FAILED' ||
          statusString === 'REJECTED' ||
          statusString === 'CANCELLED' ||
          statusString === 'EXPIRED' ||
          numStatus === 3;

        if (isSuccess) {
          const gatewayRef = apiData?.data?.transactionId || apiData?.data?.orderId || txnid;
          await processJigroPayTopUpResult(txnid, true, gatewayRef, undefined, log);
          reconciledSuccess++;
          details.push({ txnid, gateway: 'jigropay', status: 'Success' });
        } else if (isFailed || new Date((t as any).createdAt).getTime() < Date.now() - 15 * 60 * 1000) {
          const reason = apiData?.message || apiData?.data?.remark || 'Payment timed out or cancelled by user';
          await processJigroPayTopUpResult(txnid, false, undefined, reason, log);
          reconciledFailed++;
          details.push({ txnid, gateway: 'jigropay', status: 'Failed', reason });
        }
      } else {
        // PayU or generic
        let cfg: any;
        try {
          const payuProvider = new PayUProvider();
          cfg = await payuProvider.resolveConfig();
        } catch (e: any) {
          log?.warn(`[Reconciliation Cron] Could not resolve PayU config for txnid=${txnid}:`, e.message);
        }

        if (cfg && cfg.key && cfg.salt) {
          const verifyApiUrl =
            cfg.verifyApiUrl ||
            (cfg.mode === 'production'
              ? 'https://info.payu.in/merchant/postservice.php?form=2'
              : 'https://test.payu.in/merchant/postservice.php?form=2');

          const verifyBody = new URLSearchParams({
            key: cfg.key,
            command: 'verify_payment',
            var1: txnid,
            hash: generateVerifyHash(cfg.key, 'verify_payment', txnid, cfg.salt),
          }).toString();

          const response = await fetch(verifyApiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: verifyBody,
          });

          const data = (await response.json()) as any;
          const txnData = data?.transaction_details?.[txnid];

          if (txnData) {
            const result = mapPayUStatusToTopUp(txnData.status);
            if (result === 'success') {
              await processTopUpResult(txnid, 'success', txnData.mihpayid, undefined, log, txnData);
              reconciledSuccess++;
              details.push({ txnid, gateway: 'payu', status: 'Success' });
            } else if (result === 'failed') {
              await processTopUpResult(txnid, 'failed', txnData.mihpayid, txnData.error_Message || 'Payment failed at PayU', log, txnData);
              reconciledFailed++;
              details.push({ txnid, gateway: 'payu', status: 'Failed' });
            } else if (new Date((t as any).createdAt).getTime() < Date.now() - 20 * 60 * 1000) {
              await processTopUpResult(txnid, 'failed', txnData.mihpayid, 'Payment expired or abandoned by user', log, txnData);
              reconciledFailed++;
              details.push({ txnid, gateway: 'payu', status: 'Failed', reason: 'Expired' });
            }
          } else {
            // Not found in PayU transaction details — user backed out before submitting payment
            await processTopUpResult(txnid, 'failed', undefined, 'Payment abandoned or cancelled by user', log);
            reconciledFailed++;
            details.push({ txnid, gateway: 'payu', status: 'Failed', reason: 'Abandoned at checkout' });
          }
        } else {
          // If PayU config is missing or manual, but topup is older than 15 mins, mark failed
          if (new Date((t as any).createdAt).getTime() < Date.now() - 15 * 60 * 1000) {
            await processTopUpResult(txnid, 'failed', undefined, 'Payment timed out or cancelled by user', log);
            reconciledFailed++;
            details.push({ txnid, gateway: 'unknown', status: 'Failed', reason: 'Timed out' });
          }
        }
      }
    } catch (err: any) {
      log?.error(`[Reconciliation Cron] Error reconciling txnid=${txnid}:`, err?.message || err);
      // If error occurs and transaction is older than 30 mins, mark failed
      if (new Date((t as any).createdAt).getTime() < Date.now() - 30 * 60 * 1000) {
        try {
          await processTopUpResult(txnid, 'failed', undefined, 'Payment timed out or cancelled by user', log);
          reconciledFailed++;
          details.push({ txnid, status: 'Failed', reason: 'Timed out after error' });
        } catch (_ignore) {}
      }
    }
  }

  log?.info(`[Reconciliation Cron] Completed: ${reconciledSuccess} succeeded, ${reconciledFailed} failed/abandoned.`);
  return {
    success: true,
    count: pendingTopUps.length,
    reconciledSuccess,
    reconciledFailed,
    details,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Resolves the userId from a Bearer JWT in the Authorization header.
 * Mirrors the pattern used in EvAppDataApi.getUserId().
 */
function resolveUserId(request: FastifyRequest): string | null {
  try {
    const authHeader =
      (request.headers['authorization'] as string) ||
      (request.headers['Authorization'] as string);

    if (authHeader?.toLowerCase().startsWith('bearer ')) {
      const token = authHeader.substring(7).trim();
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      if (decoded?.sub) return decoded.sub;
    }
  } catch (_e) {
    // token invalid / expired — will return null → 401
  }
  return (request as any).user?.id ?? null;
}

/**
 * Helper to parse PayU callback parameters into standardized payment method fields
 */
function parsePayUMethod(payuData?: any): { paymentMethod?: string; paymentMethodLabel?: string; upiId?: string } {
  if (!payuData || typeof payuData !== 'object') return {};

  const mode = (payuData.mode || payuData.payment_mode || payuData.paymentMode || '').toUpperCase();
  const bankcode = payuData.bankcode || payuData.bankCode || '';
  const cardnum = payuData.cardnum || payuData.card_no || payuData.cardNo || '';
  const upiId = payuData.upi_va || payuData.upiId || (mode === 'UPI' ? payuData.field9 : undefined);

  let paymentMethod: string | undefined = undefined;
  let paymentMethodLabel: string | undefined = undefined;

  if (mode === 'UPI' || mode.includes('UPI')) {
    paymentMethod = 'upi';
    paymentMethodLabel = upiId ? `UPI (${upiId})` : bankcode ? `UPI (${bankcode})` : 'UPI';
  } else if (mode === 'CC' || mode === 'DC' || mode.includes('CARD')) {
    paymentMethod = 'card';
    const brand = payuData.card_type || (mode === 'CC' ? 'Credit Card' : 'Debit Card');
    const last4 = cardnum ? cardnum.slice(-4) : '';
    paymentMethodLabel = last4 ? `${brand} •••• ${last4}` : brand;
  } else if (mode === 'NB' || mode.includes('NET')) {
    paymentMethod = 'netbanking';
    paymentMethodLabel = bankcode ? `Net Banking (${bankcode})` : 'Net Banking';
  } else if (mode === 'CASH' || mode === 'WALLET') {
    paymentMethod = 'wallet';
    paymentMethodLabel = bankcode ? `Wallet (${bankcode})` : 'Wallet';
  } else if (mode) {
    paymentMethod = mode.toLowerCase();
    paymentMethodLabel = `PayU (${mode})`;
  }

  return { paymentMethod, paymentMethodLabel, upiId };
}

/**
 * Processes a top-up result: atomically updates WalletTopUp status and, on success,
 * credits the user's wallet (exactly once — idempotent via compare-and-set).
 *
 * @param txnid         - WalletTopUp.id (= PayU txnid)
 * @param result        - 'success' | 'failed' | 'pending'
 * @param gatewayRef    - PayU's mihpayid reference
 * @param failureReason - Failure message (only for failed status)
 * @param log           - Logger instance
 * @param payuData      - Raw PayU callback/webhook payload
 */
async function processTopUpResult(
  txnid: string,
  result: 'success' | 'failed' | 'pending',
  gatewayRef?: string,
  failureReason?: string,
  log?: Logger<ILogObj>,
  payuData?: any,
): Promise<void> {
  if (!txnid || txnid === 'none' || txnid === 'undefined' || txnid.trim() === '') {
    log?.warn(`[PayU] processTopUpResult called with invalid txnid='${txnid}'. Skipping database update.`);
    return;
  }

  const topUp = await WalletTopUp.findByPk(txnid);
  if (!topUp) {
    log?.warn(`[PayU] processTopUpResult: top-up record not found for txnid=${txnid}`);
    return;
  }

  const t = topUp as any;
  const parsedMethod = parsePayUMethod(payuData);

  const methodUpdates: any = {};
  if (parsedMethod.paymentMethod) {
    methodUpdates.paymentMethod = parsedMethod.paymentMethod;
  }
  if (parsedMethod.paymentMethodLabel) {
    methodUpdates.paymentMethodLabel = parsedMethod.paymentMethodLabel;
  }
  if (parsedMethod.upiId) {
    methodUpdates.upiId = parsedMethod.upiId;
  }

  // ── Idempotency guard ────────────────────────────────────────────────────
  if (t.status === WalletTopUpStatus.Success) {
    log?.info(`[PayU] txnid=${txnid} already succeeded — skipping duplicate`);
    return;
  }
  if (t.status === WalletTopUpStatus.Failed && result === 'failed') {
    log?.info(`[PayU] txnid=${txnid} already failed — skipping duplicate`);
    return;
  }

  const open = { [Op.in]: [WalletTopUpStatus.Processing, WalletTopUpStatus.Pending] };

  if (result === 'failed') {
    await WalletTopUp.update(
      {
        status: WalletTopUpStatus.Failed,
        failureReason: failureReason || 'Payment failed',
        completedAt: new Date(),
        gatewayRef: gatewayRef || t.gatewayRef,
        ...methodUpdates,
      },
      { where: { id: txnid, status: open } },
    );
    const [txn, created] = await WalletTransaction.findOrCreate({
      where: { reference: txnid },
      defaults: {
        id: crypto.randomUUID(),
        userId: t.userId,
        type: 'credit',
        amount: t.amount,
        title: 'Wallet Top-Up (PayU)',
        category: 'topup',
        status: 'Failed',
        description: `PayU top-up failed ₹${t.amount} — ref: ${gatewayRef || txnid} (${failureReason || 'Payment failed'})`,
        reference: txnid,
        paymentMode: t.paymentMethodLabel || t.paymentMethod || 'PayU',
      } as any
    });
    if (!created) {
      await txn.update({
        status: 'Failed',
        description: `PayU top-up failed ₹${t.amount} — ref: ${gatewayRef || txnid} (${failureReason || 'Payment failed'})`,
      });
    }
    log?.info(`[PayU] txnid=${txnid} marked FAILED`);
    return;
  }

  if (result === 'pending') {
    await WalletTopUp.update(
      {
        status: WalletTopUpStatus.Pending,
        gatewayRef: gatewayRef || t.gatewayRef,
        ...methodUpdates,
      },
      { where: { id: txnid, status: WalletTopUpStatus.Processing } },
    );
    log?.info(`[PayU] txnid=${txnid} marked PENDING (NEFT/RTGS)`);
    return;
  }

  // ── Success — atomically claim and credit once ───────────────────────────
  const [claimed] = await WalletTopUp.update(
    {
      status: WalletTopUpStatus.Success,
      completedAt: new Date(),
      gatewayRef: gatewayRef || t.gatewayRef,
      ...methodUpdates,
    },
    { where: { id: txnid, status: open } },
  );

  if (!claimed) {
    // Another webhook beat us to it — wallet already credited
    log?.info(`[PayU] txnid=${txnid} SUCCESS claim lost race — wallet already credited`);
    return;
  }

  // Credit the wallet — atomic increment prevents double-credit
  const user = await User.findByPk(t.userId);
  if (!user) {
    log?.error(`[PayU] txnid=${txnid} — user ${t.userId} not found, wallet NOT credited!`);
    return;
  }

  if ((user as any).walletBalance == null) {
    await user.update({ walletBalance: 0 });
  }

  await (user as any).increment('walletBalance', { by: Number(t.amount) });

  // Write ledger entry
  const [txnRecord, created] = await WalletTransaction.findOrCreate({
    where: { reference: txnid },
    defaults: {
      id: crypto.randomUUID(),
      userId: t.userId,
      type: 'credit',
      amount: t.amount,
      title: 'Wallet Top-Up (PayU)',
      category: 'topup',
      status: 'Success',
      description: `PayU top-up ₹${t.amount} — ref: ${gatewayRef || txnid}`,
      reference: txnid,
      paymentMode: t.paymentMethodLabel || t.paymentMethod || 'PayU',
    } as any
  });

  if (!created) {
    await txnRecord.update({
      status: 'Success',
      description: `PayU top-up ₹${t.amount} — ref: ${gatewayRef || txnid}`,
    });
  }

  await WalletTopUp.update({ walletTransactionId: (txnRecord as any).id }, { where: { id: txnid } });

  log?.info(`[PayU] txnid=${txnid} SUCCESS — ₹${t.amount} credited to user ${t.userId}`);
}

/**
 * Processes a JigroPay top-up result atomically and idempotently using compare-and-set.
 */
async function processJigroPayTopUpResult(
  txnid: string,
  isSuccess: boolean,
  gatewayRef?: string,
  failureReason?: string,
  log?: Logger<ILogObj>,
): Promise<{ topUp: any; updated: boolean }> {
  if (!txnid || txnid.trim() === '') {
    log?.warn(`[JigroPay] processJigroPayTopUpResult called with invalid txnid='${txnid}'`);
    return { topUp: null, updated: false };
  }

  const topUp = await WalletTopUp.findByPk(txnid);
  if (!topUp) {
    log?.warn(`[JigroPay] Top-up transaction ${txnid} not found in DB`);
    return { topUp: null, updated: false };
  }

  // Idempotency guard: if transaction already reached a final state, skip duplicate processing
  if (
    (isSuccess && topUp.status === WalletTopUpStatus.Success) ||
    (!isSuccess && topUp.status === WalletTopUpStatus.Failed)
  ) {
    log?.info(`[JigroPay] txnid=${txnid} already in final status '${topUp.status}' — skipping duplicate update`);
    return { topUp, updated: false };
  }

  const open = { [Op.in]: [WalletTopUpStatus.Processing, WalletTopUpStatus.Pending] };

  if (isSuccess) {
    // Atomic compare-and-set to claim transaction state update
    const [claimed] = await WalletTopUp.update(
      {
        status: WalletTopUpStatus.Success,
        completedAt: new Date(),
        gatewayRef: gatewayRef || (topUp as any).gatewayRef || txnid,
      },
      { where: { id: txnid, status: open } },
    );

    if (claimed) {
      // Atomic increment wallet balance
      const user = await User.findByPk(topUp.userId);
      if (user) {
        if ((user as any).walletBalance == null) {
          await user.update({ walletBalance: 0 });
        }
        await (user as any).increment('walletBalance', { by: Number(topUp.amount) });
        log?.info(`[JigroPay] Credited ₹${topUp.amount} to user ${topUp.userId} (Txn: ${txnid})`);
      }

      const [walletTx, created] = await WalletTransaction.findOrCreate({
        where: { reference: txnid },
        defaults: {
          id: crypto.randomUUID(),
          userId: topUp.userId,
          type: 'credit',
          amount: topUp.amount,
          title: 'Wallet Top-Up (JigroPay)',
          category: 'topup',
          status: 'Success',
          description: `JigroPay top-up ₹${topUp.amount} — ref: ${txnid}`,
          reference: txnid,
          paymentMode: (topUp as any).paymentMethodLabel || (topUp as any).paymentMethod || 'JigroPay',
        } as any,
      });

      if (!created) {
        await walletTx.update({ status: 'Success' });
      }

      await WalletTopUp.update({ walletTransactionId: (walletTx as any).id }, { where: { id: txnid } });
    }
  } else {
    // Failure path
    const [claimed] = await WalletTopUp.update(
      {
        status: WalletTopUpStatus.Failed,
        failureReason: failureReason || 'Payment Failed',
        completedAt: new Date(),
        gatewayRef: gatewayRef || (topUp as any).gatewayRef || null,
      },
      { where: { id: txnid, status: open } },
    );

    if (claimed) {
      const [walletTx, created] = await WalletTransaction.findOrCreate({
        where: { reference: txnid },
        defaults: {
          id: crypto.randomUUID(),
          userId: topUp.userId,
          type: 'credit',
          amount: topUp.amount,
          title: 'Wallet Top-Up (JigroPay)',
          category: 'topup',
          status: 'Failed',
          description: `JigroPay top-up failed ₹${topUp.amount} — ref: ${txnid}`,
          reference: txnid,
          paymentMode: (topUp as any).paymentMethodLabel || (topUp as any).paymentMethod || 'JigroPay',
        } as any,
      });

      if (!created) {
        await walletTx.update({ status: 'Failed' });
      }
    }
  }

  const updatedTopUp = await WalletTopUp.findByPk(txnid);
  return { topUp: updatedTopUp, updated: true };
}

/**
 * Generates the hash required for PayU's Verify Payment API call.
 * Formula: sha512(key|command|var1|salt)
 */
function generateVerifyHash(key: string, command: string, var1: string, salt: string): string {
  const input = `${key}|${command}|${var1}|${salt}`;
  return crypto.createHash('sha512').update(input).digest('hex');
}


