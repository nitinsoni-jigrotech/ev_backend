import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import nodeTest from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  BRAND_DEFAULTS,
  formatSmsTemplate,
  getBrandConfig,
  resolveRuntimeBrandConfig,
} from '../src/common/config/index.js';
import { loadBaseSwaggerSpec, buildOpenApiSpec } from '../src/common/docs/swaggerRouter.js';
import {
  PRIVACY_CONTENT,
  SUPPORT_CONTACT,
  TERMS_CONTENT,
} from '../src/ev-app/consumer/EvConsumerService.js';
import { renderInvoiceHtml } from '../src/payments/invoices/invoiceTemplate.js';
import * as emailTemplates from '../src/common/integrations/emailTemplates.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migratedRoot = path.resolve(__dirname, '..');
const sha256 = (v) => crypto.createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex');

nodeTest('Phase 1: getBrandConfig defaults reproduce exact current brand values and support env overrides', () => {
  const def = getBrandConfig({});
  assert.equal(def.brandName, BRAND_DEFAULTS.brandName);
  assert.equal(def.legalName, "JAKHAR'S POWER POINT");
  assert.equal(def.gstin, '08AAHCJ4532A1ZX');
  assert.equal(def.smsSenderId, 'JIGTEC');
  assert.equal(def.smsDltOtpTemplateId, '1777178592416379918');
  assert.deepEqual(def.legacyQrHosts, ['jakhar', 'jakharpowerpoint.com']);

  const formatted = formatSmsTemplate(def.smsOtpTemplateLogin, { otp: '123456', minutes: 5 });
  assert.equal(
    formatted,
    'Dear customer, Your jakhars power point App login OTP is: 123456  This OTP is valid for 5 minutes. Do not share it with anyone JIGROTECH SOLUTIONS',
  );

  const custom = getBrandConfig({
    BRAND_NAME: 'Acme EV',
    BRAND_LEGAL_NAME: 'ACME MOBILITY PVT LTD',
    BRAND_GSTIN: '27AAACR5055K1Z7',
    SUPPORT_EMAIL: 'help@acmeev.com',
    LEGACY_QR_HOSTS: 'acmeev.com,old.example.com',
    SWAGGER_TITLE: 'Acme EV API',
  });
  assert.equal(custom.brandName, 'Acme EV');
  assert.equal(custom.legalName, 'ACME MOBILITY PVT LTD');
  assert.equal(custom.gstin, '27AAACR5055K1Z7');
  assert.equal(custom.supportEmail, 'help@acmeev.com');
  assert.deepEqual(custom.legacyQrHosts, ['acmeev.com', 'old.example.com']);
  assert.equal(custom.appName, 'Acme EV API');
});

nodeTest('Phase 1: resolveRuntimeBrandConfig prefers DB settings and falls back to env defaults on missing/failing DB', async () => {
  const fromDb = await resolveRuntimeBrandConfig({
    env: { SUPPORT_EMAIL: 'env@acme.com', PLAY_STORE_URL: 'https://play.google.com/env' },
    models: {
      WebsiteContactInfo: {
        findByPk: async () => ({
          email: 'db-support@acme.com',
          phone: '+91-9999999999',
          workingHours: '24x7',
          termsConditions: 'DB Terms',
        }),
      },
      AppVersionConfig: {
        findByPk: async () => ({ playStoreUrl: 'https://play.google.com/db' }),
      },
    },
  });
  assert.equal(fromDb.supportEmail, 'db-support@acme.com');
  assert.equal(fromDb.supportPhone, '+91-9999999999');
  assert.equal(fromDb.supportHours, '24x7');
  assert.equal(fromDb.termsConditions, 'DB Terms');
  assert.equal(fromDb.playStoreUrl, 'https://play.google.com/db');

  const fallback = await resolveRuntimeBrandConfig({
    env: { SUPPORT_EMAIL: 'env@acme.com', PLAY_STORE_URL: 'https://play.google.com/env' },
    models: {
      WebsiteContactInfo: { findByPk: async () => { throw new Error('DB down'); }, findOne: async () => null },
      AppVersionConfig: { findByPk: async () => null, findOne: async () => null },
    },
  });
  assert.equal(fallback.supportEmail, 'env@acme.com');
  assert.equal(fallback.playStoreUrl, 'https://play.google.com/env');
});

nodeTest('Phase 1: byte-for-byte brand snapshot parity against safety-net-baseline.json before replacements', () => {
  const baseline = JSON.parse(fs.readFileSync(path.join(migratedRoot, 'tests/safety-net-baseline.json'), 'utf8'));
  const snaps = baseline.brandParitySnapshots;

  const invoiceHtml = renderInvoiceHtml({
    invoiceNumber: 'INV-2026-0001',
    invoiceDate: '2026-01-15',
    customerName: 'Test User',
    customerEmail: 'test@example.com',
    stationName: 'Test Station',
    sessionId: 'SESS-001',
    energyKwh: 10.5,
    ratePerKwh: 18.5,
    subtotal: 194.25,
    gstAmount: 34.97,
    totalAmount: 229.22,
  });
  assert.equal(sha256(invoiceHtml), snaps.invoiceHtmlSha256);
  assert.equal(sha256(emailTemplates.getWelcomeEmailTemplate({ name: 'Test User', email: 'test@example.com', role: 'EV_USER' })), snaps.welcomeEmailSha256);
  assert.equal(sha256(emailTemplates.getOtpVerificationTemplate({ name: 'Test User', otp: '123456', validityMinutes: 10 })), snaps.otpEmailSha256);
  assert.equal(sha256(emailTemplates.getMpinResetVerificationTemplate({ name: 'Test User', otp: '654321', validityMinutes: 10 })), snaps.mpinEmailSha256);
  assert.equal(sha256(emailTemplates.getInvoiceEmailTemplate({ name: 'Test User', invoiceNumber: 'INV-2026-0001', amount: '229.22', date: '2026-01-15' })), snaps.invoiceEmailSha256);
  assert.equal(sha256(SUPPORT_CONTACT), snaps.supportContactSha256);
  assert.equal(sha256(TERMS_CONTENT), snaps.termsContentSha256);
  assert.equal(sha256(PRIVACY_CONTENT), snaps.privacyContentSha256);

  const spec = buildOpenApiSpec(loadBaseSwaggerSpec());
  assert.equal(spec.info?.title, baseline.openapi.title);
  assert.equal(sha256(spec), baseline.openapi.specSha256);
});
