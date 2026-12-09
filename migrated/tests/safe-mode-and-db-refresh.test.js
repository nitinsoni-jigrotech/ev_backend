import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { resolveRefreshConfig } from '../infra/scripts/db-refresh.js';
import { sendSms } from '../src/utils/sms.js';
import { sendEmailCustom } from '../src/utils/email.js';
import { sendPushNotification } from '../src/utils/firebase.js';
import { JigroPayProvider } from '../src/services/jakhar-finance/paymentGateways.js';
import { PayUFinanceService } from '../src/services/jakhar-finance/PayUFinanceService.js';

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

  it('suppresses real SMS, Email, FCM, JigroPay & PayU outbound HTTP in SAFE_TEST_MODE=true with masked logs', async () => {
    process.env.SAFE_TEST_MODE = 'true';
    process.env.SMS_API_KEY = 'real_key_should_not_fire';
    process.env.EMAIL_USER = 'real@example.com';
    process.env.EMAIL_PASS = 'real_pass';

    const logs = [];
    const origInfo = console.info;
    console.info = (...args) => logs.push(args.join(' '));
    let fetchCalled = false;
    const mockFetch = async () => {
      fetchCalled = true;
      throw new Error('Should never fetch in SAFE_TEST_MODE');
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
      const tok = await jgp.getAuthToken({ memberCode: 'MEM12345678', mode: 'test' });
      assert.equal(tok, 'safe-mode-jigropay-token');

      const payuSvc = new PayUFinanceService({
        fetch: mockFetch,
        logger: { info: (...a) => logs.push(a.join(' ')), warn: () => {}, error: () => {} },
      });
      const verRes = await payuSvc.verifyPayUTopUp('wtu_safe_mode_test_1234');
      assert.equal(verRes.safeMode, true);

      assert.equal(fetchCalled, false);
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
