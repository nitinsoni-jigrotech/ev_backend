import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {
  AppLogger,
  round2,
  Money,
  Currency,
  escapeHtml,
  Pbkdf2,
  hashMpin,
  verifyMpinHash,
  isWeakMpin,
  encryptPayload,
  decryptPayload,
  MeterValueUtils,
  SimpleRateLimiter,
  MemoryCache,
  generatePayURequestHash,
  verifyPayUResponseHash,
  mapPayUStatusToTopUp,
  OCPPValidator,
  getOtpVerificationTemplate,
  TotpUtil,
  buildCheckAppVersionResult,
  parseGoogleLocation,
  GlobalResponse,
} from '../src/common/utils/index.js';
import { OCPPVersion, OCPP_CallAction } from '../src/common/config/constants.js';

describe('utils module', () => {
  it('writes daily categorized log files cleanly via async buffered sink', async () => {
    const tmpLogDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jakhar-logs-'));
    const logger = new AppLogger({ name: 'TestLogger', minLevel: 'debug', logDir: tmpLogDir });
    logger.info('BootNotification received');
    logger.info('PayU payment webhook received');
    logger.info('RAW INBOUND OCPP frame');
    await logger.flush();

    const now = new Date();
    const d = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    assert.ok(fs.existsSync(path.join(tmpLogDir, 'charging', `charging-${d}.log`)));
    assert.ok(fs.existsSync(path.join(tmpLogDir, 'payment', `payment-${d}.log`)));
    assert.ok(fs.existsSync(path.join(tmpLogDir, 'chargers', '_unassigned', `frames-${d}.log`)));
    assert.equal(fs.existsSync(path.join(tmpLogDir, 'charger-logs')), false);
    fs.rmSync(tmpLogDir, { recursive: true, force: true });
  });

  it('performs decimal-safe Money and round2 calculations', () => {
    assert.equal(round2('10.005'), 10.01);
    const m = Money.of('12.345', Currency.of('USD')).multiply('2').roundToCurrencyScale();
    assert.equal(m.toNumber(), 24.69); // Big.js round(2, 0) truncates 24.690 -> 24.69
    const m2 = Money.of('10.009', Currency.of('USD')).roundToCurrencyScale();
    assert.equal(m2.toNumber(), 10); // RoundDown toward zero
    assert.equal(Currency.of('INR').code, 'INR');
    assert.throws(() => Currency.of('XYZ'), /Unsupported currency code/);
  });

  it('escapes HTML/XSS in templates and strings', () => {
    assert.equal(escapeHtml('<script>alert("xss")</script>'), '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
    const html = getOtpVerificationTemplate({ name: '<img onerror=alert(1)>', otp: '123456' });
    assert.ok(!html.includes('<img onerror'));
    assert.ok(html.includes('&lt;img onerror=alert(1)&gt;'));
  });

  it('hashes & verifies MPIN with native Node 24 crypto.argon2 and encrypts idempotency payloads', async () => {
    const hash = await hashMpin('739152');
    assert.match(hash, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    assert.equal(await verifyMpinHash(hash, '739152'), true);
    assert.equal(await verifyMpinHash(hash, '000000'), false);
    assert.equal(isWeakMpin('123456'), true);
    assert.equal(isWeakMpin('739152'), false);

    const pbk = Pbkdf2.hashPassword('ChargerSecret123');
    assert.equal(Pbkdf2.verifyPassword('ChargerSecret123', pbk), true);
    assert.equal(Pbkdf2.verifyPassword('wrong', pbk), false);

    const enc = encryptPayload('pepper-secret', JSON.stringify({ token: 'abc' }));
    assert.equal(decryptPayload('pepper-secret', enc), '{"token":"abc"}');
  });

  it('calculates total kWh in MeterValueUtils for Register, Interval, Phased, and Wh/kWh', () => {
    const kwh = MeterValueUtils.getTotalKwh(
      [
        {
          timestamp: '2026-01-01T10:00:00Z',
          sampledValue: [{ value: 1000, context: 'Transaction.Begin', unitOfMeasure: { unit: 'Wh' } }],
        },
        {
          timestamp: '2026-01-01T10:15:00Z',
          sampledValue: [{ value: 6500, context: 'Transaction.End', unitOfMeasure: { unit: 'Wh' } }],
        },
      ],
      0,
    );
    assert.equal(kwh, 5.5);

    const phased = MeterValueUtils.getTotalKwh(
      [
        {
          timestamp: '2026-01-01T10:00:00Z',
          sampledValue: [
            { value: 1, measurand: 'Energy.Active.Import.Interval', phase: 'L1', unitOfMeasure: { unit: 'kWh' } },
            { value: 2, measurand: 'Energy.Active.Import.Interval', phase: 'L2', unitOfMeasure: { unit: 'kWh' } },
          ],
        },
      ],
      3,
    );
    assert.equal(phased, 6);
  });

  it('enforces SimpleRateLimiter and MemoryCache TTL & onChange', async () => {
    const rl = new SimpleRateLimiter(2, 60_000);
    assert.equal(rl.hit('1.2.3.4', 1000).allowed, true);
    assert.equal(rl.hit('1.2.3.4', 1001).allowed, true);
    assert.equal(rl.hit('1.2.3.4', 1002).allowed, false);

    const cache = new MemoryCache();
    assert.equal(await cache.setIfNotExist('k', 'v1', 'ns', 5), true);
    assert.equal(await cache.setIfNotExist('k', 'v2', 'ns', 5), false);
    assert.equal(await cache.get('k', 'ns'), 'v1');
    const waitPromise = cache.onChange('watch', 2, 'ns');
    await cache.set('watch', 'updated', 'ns', 5);
    assert.equal(await waitPromise, 'updated');
    await cache.disconnect();
  });

  it('computes and verifies PayU request & reverse hashes', () => {
    const reqHash = generatePayURequestHash({
      key: 'testKey',
      txnid: 'TXN123',
      amount: '100.00',
      productinfo: 'Wallet TopUp',
      firstname: 'Ravi',
      email: 'ravi@example.com',
      salt: 'testSalt',
    });
    assert.equal(reqHash.length, 128);

    const reverseStr = 'testSalt|success|||||||||||ravi@example.com|Ravi|Wallet TopUp|100.00|TXN123|testKey';
    const respHash = crypto.createHash('sha512').update(reverseStr).digest('hex');
    assert.equal(
      verifyPayUResponseHash(respHash, {
        salt: 'testSalt',
        status: 'success',
        email: 'ravi@example.com',
        firstname: 'Ravi',
        productinfo: 'Wallet TopUp',
        amount: '100.00',
        txnid: 'TXN123',
        key: 'testKey',
      }),
      true,
    );
    assert.equal(verifyPayUResponseHash('0'.repeat(128), {
      salt: 'testSalt',
      status: 'success',
      email: 'ravi@example.com',
      firstname: 'Ravi',
      productinfo: 'Wallet TopUp',
      amount: '100.00',
      txnid: 'TXN123',
      key: 'testKey',
    }), false);
    assert.equal(mapPayUStatusToTopUp('userCancelled'), 'failed');
  });

  it('validates OCPP 1.6 and 2.0.1 requests via OCPPValidator', () => {
    const v = new OCPPValidator();
    const ok = v.validateOCPPRequest(OCPP_CallAction.Heartbeat, {}, OCPPVersion.OCPP2_0_1);
    assert.equal(ok.isValid, true);
    const bad = v.validateOCPPRequest(OCPP_CallAction.BootNotification, {}, OCPPVersion.OCPP1_6);
    assert.equal(bad.isValid, false);
  });

  it('validates TOTP, AppVersion, GoogleLocation, and GlobalResponse', () => {
    const step = BigInt(Math.floor(Date.now() / 1000 / 30));
    const buf = Buffer.alloc(8);
    buf.writeBigUInt64BE(step);
    const hmac = crypto.createHmac('sha1', Buffer.from('my-shared-secret', 'utf8')).update(buf).digest();
    const off = hmac[hmac.length - 1] & 0x0f;
    const code = String(
      (((hmac[off] & 0x7f) << 24) |
        ((hmac[off + 1] & 0xff) << 16) |
        ((hmac[off + 2] & 0xff) << 8) |
        (hmac[off + 3] & 0xff)) %
        1000000,
    ).padStart(6, '0');
    assert.equal(TotpUtil.validate('my-shared-secret', code), true);

    const ver = buildCheckAppVersionResult(
      {
        androidMinVersion: '1.2.0',
        androidLatestVersion: '1.5.0',
        androidLatestBuild: 15,
        androidMaintenanceMode: false,
        iosMinVersion: '1.0.0',
        iosLatestVersion: '1.5.0',
        iosLatestBuild: 15,
        iosMaintenanceMode: false,
        isForceUpdate: false,
        updateMessage: 'Please update',
      },
      'android',
      '1.1.0',
    );
    assert.equal(ver.action, 'force_update');
    assert.equal(ver.forceUpdate, true);

    const geo = parseGoogleLocation({
      results: [
        {
          formatted_address: 'Jaipur, Rajasthan, India',
          address_components: [
            { long_name: 'Jaipur Nagar Nigam', types: ['locality'] },
            { long_name: 'Rajasthan', types: ['administrative_area_level_1'] },
          ],
        },
      ],
    });
    assert.equal(geo.city, 'Jaipur');
    assert.equal(geo.state, 'Rajasthan');

    const resp = GlobalResponse.success('OK', { a: 1 });
    assert.equal(resp.success, true);
    assert.equal(resp.statusCode, 200);
    assert.deepEqual(resp.data, { a: 1 });
  });
});
