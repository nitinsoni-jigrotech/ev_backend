import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { resolveRefreshConfig } from '../infra/scripts/db-refresh.js';
import { sendSms } from '../src/common/integrations/sms.js';
import { sendEmailCustom } from '../src/common/integrations/email.js';
import { sendPushNotification } from '../src/common/integrations/firebase.js';
import { JigroPayProvider } from '../src/payments/gateways/paymentGateways.js';
import { PayUFinanceService } from '../src/payments/services/PayUFinanceService.js';

describe('Part 0: db:refresh safety guards & SAFE_TEST_MODE=true', () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
  });

  it('refuses db:refresh when target DB_NAME matches old source DB or forbidden name', () => {
    assert.throws(
      () =>
        resolveRefreshConfig({
          DB_NAME: 'citrine',
          DB_USER: 'jakhar_ev_user',
          SOURCE_DB_NAME: 'citrine',
        }),
      /forbidden legacy database/i,
    );

    assert.throws(
      () =>
        resolveRefreshConfig({
          DB_NAME: 'custom_same_db',
          DB_USER: 'jakhar_ev_user',
          SOURCE_DB_NAME: 'custom_same_db',
        }),
      /matches source DB/i,
    );

    const valid = resolveRefreshConfig({
      DB_NAME: 'jakhar_ev_new',
      DB_USER: 'jakhar_ev_user',
      SOURCE_DB_NAME: 'citrine',
    });
    assert.equal(valid.source.database, 'citrine');
    assert.equal(valid.target.targetDb, 'jakhar_ev_new');
  });

  it('suppresses real SMS, email, FCM and payouts while allowing test payment calls', async () => {
    process.env.SAFE_TEST_MODE = 'true';
    process.env.SMS_API_KEY = 'real_key_should_not_fire';
    process.env.EMAIL_USER = 'real@example.com';
    process.env.EMAIL_PASS = 'real_pass';

    const logs = [];
    const origInfo = console.info;
    console.info = (...args) => logs.push(args.join(' '));
    const urls = [];
    const mockFetch = async (url) => {
      urls.push(url);
      return { ok: true, json: async () => url.includes('jigropay')
        ? { token: 'jigro-test-token' }
        : { status: 0, transaction_details: {} } };
    };

    try {
      const smsRes = await sendSms('9876543210', 'Test OTP 123456', 'TMPL1');
      assert.equal(smsRes.ErrorCode, '000');
      assert.equal(smsRes.safeMode, true);

      const emailRes = await sendEmailCustom('driver.name@example.com', 'OTP Verification', '<p>hi</p>');
      assert.equal(emailRes.safeMode, true);

      const fcmRes = await sendPushNotification('fcm_secret_token_abcdef1234', {
        title: 'Charging Started',
        body: 'Session active',
      });
      assert.equal(fcmRes.safeMode, true);

      const jgp = new JigroPayProvider({ fetch: mockFetch });
      const tok = await jgp.getAuthToken({
        memberCode: 'test-member', apiKey: 'test-api-key',
        mode: 'test', baseUrl: 'https://uat.jigropay.example',
      });
      assert.equal(tok, 'jigro-test-token');
      await assert.rejects(jgp.getAuthToken({
        memberCode: 'test-member', apiKey: 'test-api-key',
        mode: 'test', baseUrl: 'https://prod.jigropay.example',
      }), /blocked by ALLOW_PROD_PAYMENTS/);

      const payuSvc = new PayUFinanceService({
        fetch: mockFetch,
        payuProvider: { id: 'payu', resolveConfig: async () => ({
          key: 'test-key', salt: 'test-salt', verifyApiUrl: 'https://test.payu.in/merchant/postservice.php?form=2',
        }) },
        logger: { info: (...a) => logs.push(a.join(' ')), warn: () => {}, error: () => {} },
      });
      const verRes = await payuSvc.verifyPayUTopUp('wtu_safe_mode_test_1234');
      assert.equal(verRes.payuResponse.status, 0);
      await payuSvc.getPayoutBalance();

      assert.deepEqual(urls, [
        'https://uat.jigropay.example/api/Auth/GenerateToken',
        'https://test.payu.in/merchant/postservice.php?form=2',
      ]);
      const joined = logs.join('\n');
      assert.match(joined, /\[SAFE_MODE\] would send SMS to 98\*\*\*\*\*\*10/);
      assert.match(joined, /\[SAFE_MODE\] would send Email to d\*\*\*@example\.com/);
      assert.match(joined, /\[SAFE_MODE\] would send FCM push to fcm_\.\.\.1234/);
      assert.ok(!joined.includes('9876543210'));
      assert.ok(!joined.includes('driver.name@example.com'));
      assert.ok(!joined.includes('fcm_secret_token_abcdef1234'));
    } finally {
      console.info = origInfo;
    }
  });
});
