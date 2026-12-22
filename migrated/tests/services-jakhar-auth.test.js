import { describe, it, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { setDbPool } from '../src/common/db/index.js';
import {
  AuthV1Service,
  AuthError,
  AuthV1RateLimiter,
  MemoryAuthRateLimitStore,
  IdempotencyService,
  OtpService,
  OtpError,
  LegacyPortalAuthService,
  PortalAuthError,
  LegacyEvAuthService,
  EvAuthError,
  validatePasswordPolicy,
  hashMpin,
  hashOtpValue,
} from '../src/auth/index.js';
import { otpVerifier, sha256Hex } from '../src/common/utils/crypto.js';

const silentLogger = {
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  fatal: () => {},
};

function makeMockPool(handler) {
  const queries = [];
  const pool = {
    query: async (sql, params = []) => {
      queries.push({ sql, params });
      if (handler) {
        const res = await handler(sql, params, queries);
        if (res !== undefined) return res;
      }
      return { rows: [], rowCount: 0 };
    },
    connect: async () => ({
      query: async (sql, params = []) => pool.query(sql, params),
      release: () => {},
    }),
  };
  return { pool, queries };
}

describe('services/jakhar-auth module', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.JWT_SECRET = 'test-jakhar-auth-secret-key-32bytes!!';
    process.env.ENABLE_TEST_OTP_BYPASS = 'false';
    process.env.AUTH_DISABLE_LEGACY_BIOMETRIC_LOGIN = 'false';
  });

  afterEach(() => {
    setDbPool(null);
    process.env = { ...originalEnv };
  });

  describe('validatePasswordPolicy & IdempotencyService', () => {
    it('enforces minimum length and uppercase policy from system-config-data.json', () => {
      assert.throws(() => validatePasswordPolicy(''), /required/i);
      assert.throws(() => validatePasswordPolicy('short1A'), /at least 10 characters/i);
      assert.throws(() => validatePasswordPolicy('alllowercase12'), /uppercase/i);
      assert.doesNotThrow(() => validatePasswordPolicy('ValidPassword12'));
    });

    it('replays identical idempotency requests and throws 409 on payload mismatch', async () => {
      const store = new Map();
      const { pool } = makeMockPool(async (sql, params) => {
        if (sql.includes('INSERT INTO "AuthIdempotencyRecords"')) {
          const k = `${params[1]}:${params[2]}`;
          if (store.has(k)) return { rows: [] };
          store.set(k, {
            id: params[0],
            scope: params[1],
            keyHash: params[2],
            requestHash: params[3],
            status: 'PROCESSING',
            responseStatus: null,
            responseBody: null,
          });
          return { rows: [{ id: params[0] }], rowCount: 1 };
        }
        if (sql.includes('FROM "AuthIdempotencyRecords"')) {
          const rec = store.get(`${params[0]}:${params[1]}`);
          return { rows: rec ? [rec] : [] };
        }
        if (sql.includes('UPDATE "AuthIdempotencyRecords"')) {
          for (const rec of store.values()) {
            if (rec.id === params[2]) {
              rec.status = 'COMPLETED';
              rec.responseStatus = params[0];
              rec.responseBody = params[1];
            }
          }
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      });
      setDbPool(pool);

      const idem = new IdempotencyService('pepper');
      const reqHash = idem.requestHash('POST', '/v1/auth/otp/request', { mobile: '9876543210' });
      const b1 = await idem.begin('otp_request', 'k-1', reqHash);
      assert.equal(b1.state, 'proceed');
      await idem.complete(b1.recordId, 200, { ok: true, n: 1 });

      const b2 = await idem.begin('otp_request', 'k-1', reqHash);
      assert.equal(b2.state, 'replay');
      assert.equal(b2.status, 200);
      assert.deepEqual(b2.body, { ok: true, n: 1 });

      const diffHash = idem.requestHash('POST', '/v1/auth/otp/request', { mobile: '9111111111' });
      await assert.rejects(
        () => idem.begin('otp_request', 'k-1', diffHash),
        (err) => err instanceof AuthError && err.statusCode === 409,
      );
    });
  });

  describe('AuthV1Service', () => {
    it('requests OTP, verifies challenge into SETUP_REQUIRED, rejects weak MPIN in completeSetup, and revokes on refresh reuse', async () => {
      const challenges = new Map();
      const setupTokens = new Map();
      const sessions = new Map();
      const refreshTokens = new Map();
      const users = new Map();
      let smsCalls = 0;

      const { pool } = makeMockPool(async (sql, params) => {
        if (sql.includes('INSERT INTO "AuthChallenges"')) {
          challenges.set(params[0], {
            id: params[0],
            purpose: params[1],
            destinationNormalized: params[2],
            verifier: params[3],
            maxAttempts: params[4],
            attemptCount: 0,
            isExpired: false,
            consumedAt: null,
            invalidatedAt: null,
            supersededAt: null,
          });
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('UPDATE "AuthChallenges"') && sql.includes('sendStatus')) {
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('FROM "AuthChallenges"')) {
          const ch = challenges.get(params[0]);
          return { rows: ch ? [ch] : [] };
        }
        if (sql.includes('UPDATE "AuthChallenges"') && sql.includes('"consumedAt" = NOW()')) {
          const ch = challenges.get(params[0]);
          if (ch) ch.consumedAt = new Date();
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO "AuthIdentities"')) {
          return { rows: [{ id: params[0] }], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO "Users"')) {
          const u = {
            id: params[0],
            email: null,
            mobile: params[1],
            role: 'EV_USER',
            status: 'Active',
            name: '',
            tenantId: 1,
            mpin: null,
            mpinSet: false,
            currentSessionId: null,
          };
          users.set(u.id, u);
          return { rows: [u], rowCount: 1 };
        }
        if (sql.includes('FROM "Users" u') && sql.includes('u."id" =')) {
          const u = users.get(params[0]);
          return { rows: u ? [u] : [] };
        }
        if (sql.includes('FROM "Users" u') && sql.includes('mobile')) {
          const match = [...users.values()].find((u) => params[0]?.includes?.(u.mobile));
          return { rows: match ? [match] : [] };
        }
        if (sql.includes('INSERT INTO "AuthSetupTokens"')) {
          setupTokens.set(params[2], { id: params[0], userId: params[1], tokenHash: params[2], scope: params[3], usedAt: null });
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('UPDATE "AuthSetupTokens"') && sql.includes('"tokenHash"')) {
          const st = setupTokens.get(params[0]);
          if (st && !st.usedAt && st.scope === params[1]) {
            st.usedAt = new Date();
            return { rows: [{ userId: st.userId }] };
          }
          return { rows: [] };
        }
        if (sql.includes('FROM "AuthRefreshTokens" rt JOIN "AuthSessions" s')) {
          const rt = [...refreshTokens.values()].find((r) => r.tokenHash === params[0]);
          if (!rt) return { rows: [] };
          const s = sessions.get(rt.sessionId);
          return {
            rows: [
              {
                tokenId: rt.id,
                sessionId: rt.sessionId,
                userId: s.userId,
                usedAt: rt.usedAt,
                tokenRevokedAt: rt.revokedAt,
                tokenExpired: false,
                sessionRevokedAt: s.revokedAt,
                sessionExpired: false,
                sessionRemaining: 2592000,
              },
            ],
          };
        }
        if (sql.includes('INSERT INTO "AuthSessions"')) {
          sessions.set(params[0], { id: params[0], userId: params[1], revokedAt: null });
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO "AuthRefreshTokens"')) {
          refreshTokens.set(params[0], {
            id: params[0],
            sessionId: params[1],
            tokenHash: params[2],
            usedAt: null,
            revokedAt: null,
          });
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('UPDATE "AuthRefreshTokens" SET "usedAt" = NOW()')) {
          const rt = refreshTokens.get(params[0]);
          if (rt) rt.usedAt = new Date();
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('UPDATE "AuthSessions" SET "revokedAt" = NOW()')) {
          const s = sessions.get(params[1]);
          if (s) s.revokedAt = new Date();
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      });
      setDbPool(pool);

      const limiter = new AuthV1RateLimiter(new MemoryAuthRateLimitStore());
      const svc = new AuthV1Service({
        pepper: 'test-pepper',
        limiter,
        sms: {
          sendOtp: async () => {
            smsCalls += 1;
            return { accepted: true, providerMessageId: 'msg-1' };
          },
        },
        testNumbers: new Map([['9876543210', '654321']]),
      });

      const reqRes = await svc.requestOtp({ mobile: '9876543210', purpose: 'LOGIN' }, { ip: '127.0.0.1', requestId: 'r1' });
      assert.ok(reqRes.challengeId);
      assert.equal(smsCalls, 0); // deterministic test number skipped external SMS

      const verifyRes = await svc.verifyOtp(
        { challengeId: reqRes.challengeId, otp: '654321' },
        { ip: '127.0.0.1', requestId: 'r2' },
      );
      assert.equal(verifyRes.nextStep, 'SETUP');
      assert.equal(verifyRes.needsName, true);
      assert.equal(verifyRes.needsMpin, true);
      assert.ok(verifyRes.setupToken);

      // Weak 6-digit MPIN fails BEFORE completing setup (with 422), 4-digit fails with 400
      await assert.rejects(
        () =>
          svc.completeSetup(
            { setupToken: verifyRes.setupToken, name: 'Test User', email: 'testuser@example.com', mpin: '123456' },
            { ip: '127.0.0.1', requestId: 'r3' },
          ),
        (err) => err instanceof AuthError && err.statusCode === 422,
      );

      // Now simulate an active session refresh + reuse detection
      const sessionId = 'sess-1';
      const userId = 'user-1';
      users.set(userId, {
        id: userId,
        email: 'user1@example.com',
        mobile: '9876543211',
        role: 'ev_driver',
        status: 'Active',
        name: 'User One',
        tenantId: 1,
        mpinSet: true,
        currentSessionId: sessionId,
      });
      sessions.set(sessionId, { id: sessionId, userId, revokedAt: null });
      const rawRt1 = 'refresh-token-one';
      refreshTokens.set('rt-1', {
        id: 'rt-1',
        sessionId,
        tokenHash: sha256Hex(rawRt1),
        usedAt: null,
        revokedAt: null,
      });

      const rotated = await svc.refresh({ refreshToken: rawRt1 }, { ip: '127.0.0.1', requestId: 'r4' });
      assert.ok(rotated.accessToken);
      assert.notEqual(rotated.refreshToken, rawRt1);

      // Replay rawRt1 -> must fail AND revoke the session
      await assert.rejects(
        () => svc.refresh({ refreshToken: rawRt1 }, { ip: '127.0.0.1', requestId: 'r5' }),
        (err) => err instanceof AuthError && err.statusCode === 401,
      );
      assert.ok(sessions.get(sessionId).revokedAt instanceof Date);
    });
  });

  describe('OtpService', () => {
    it('blocks admin roles from OTP login, enforces 30s cooldown & 3-attempt limit, and gates test bypass behind env flag', async () => {
      const otpRows = new Map();
      const fakeOtpRepo = {
        findActiveByValueAndType: async (_t, value, type) => otpRows.get(`${type}:${value}`),
        countAttemptsSince: async () => 0,
        createOrUpdateOtpVerification: async (_t, data) => {
          otpRows.set(`${data.type}:${data.value}`, { ...data });
          return data;
        },
        updateByPk: async (id, patch) => {
          for (const [k, v] of otpRows.entries()) {
            if (v.id === id) {
              const next = { ...v, ...patch };
              otpRows.set(k, next);
              return next;
            }
          }
          return null;
        },
      };

      const { pool } = makeMockPool(async (sql, params) => {
        if (sql.includes('FROM "Users"')) {
          if (params[0] === '9811111111') {
            return { rows: [{ id: 'adm-1', role: 'admin', status: 'Active', phone: '9811111111' }] };
          }
          if (params[0] === '6350481444') {
            return { rows: [{ id: 'ev-bypass', role: 'ev_driver', status: 'Active', phone: '6350481444' }] };
          }
        }
        return { rows: [] };
      });
      setDbPool(pool);

      const sentSms = [];
      const svc = new OtpService({
        otpRepo: fakeOtpRepo,
        sendSms: async (num, msg) => {
          sentSms.push({ num, msg });
          return { ErrorCode: '000' };
        },
        logger: silentLogger,
      });

      // 1. Admin OTP login blocked
      await assert.rejects(
        () => svc.sendOtp({ type: 'phone', value: '9811111111', purpose: 'login' }),
        (err) => err instanceof OtpError && err.statusCode === 403 && err.code === 'ADMIN_OTP_BLOCKED',
      );

      // 2. Test bypass is OFF by default -> bypass code 123456 rejected when not matching real OTP
      await assert.rejects(
        () => svc.verifyOtp({ type: 'phone', value: '6350481444', otp: '123456' }),
        (err) => err instanceof OtpError && err.code === 'OTP_NOT_FOUND',
      );

      // 3. Real OTP send + cooldown enforcement + 3-attempt limit
      const sendRes = await svc.sendOtp({ type: 'phone', value: '9876500001', purpose: 'login' });
      assert.equal(sendRes.sent, true);
      assert.equal(sendRes.otp, undefined); // not leaked when bypass flag is off
      assert.equal(sentSms.length, 1);

      await assert.rejects(
        () => svc.sendOtp({ type: 'phone', value: '9876500001', purpose: 'login' }),
        (err) => err instanceof OtpError && err.statusCode === 429 && err.code === 'OTP_COOLDOWN',
      );

      // Fail 3 times -> 4th throws 429 OTP_MAX_ATTEMPTS
      for (let i = 0; i < 3; i++) {
        await assert.rejects(
          () => svc.verifyOtp({ type: 'phone', value: '9876500001', otp: '000000', purpose: 'login' }),
          (err) => err instanceof OtpError && err.code === 'INVALID_OTP',
        );
      }
      await assert.rejects(
        () => svc.verifyOtp({ type: 'phone', value: '9876500001', otp: '000000', purpose: 'login' }),
        (err) => err instanceof OtpError && err.statusCode === 429 && err.code === 'OTP_MAX_ATTEMPTS',
      );

      // 4. Enable bypass flag WITHOUT AUTH_V1_TEST_NUMBERS -> still rejected
      process.env.ENABLE_TEST_OTP_BYPASS = 'true';
      process.env.AUTH_V1_TEST_NUMBERS = '';
      await assert.rejects(
        () => svc.verifyOtp({ type: 'phone', value: '6350481444', otp: '123456' }),
        (err) => err instanceof OtpError && err.code === 'OTP_NOT_FOUND',
      );

      // 5. Enable bypass flag WITH AUTH_V1_TEST_NUMBERS -> works ONLY for listed number
      process.env.AUTH_V1_TEST_NUMBERS = '6350481444:123456';
      const bypassVerify = await svc.verifyOtp({ type: 'phone', value: '6350481444', otp: '123456' });
      assert.equal(bypassVerify.verified, true);
      assert.equal(bypassVerify.bypassed, true);
    });
  });

  describe('LegacyPortalAuthService', () => {
    it('supports login + 2FA verify-otp flow and rejects hardcoded Super@123 backdoor', async () => {
      const adminHash = await bcrypt.hash('Adm1n#RealPass9', 10);
      const otpStore = new Map();

      const { pool } = makeMockPool(async (sql, params) => {
        if (sql.includes('FROM "Users"')) {
          if (String(params[0]).toLowerCase() === 'admin@jakhar.test' || params[0] === 'admin-1') {
            return {
              rows: [
                {
                  id: 'admin-1',
                  name: 'Portal Admin',
                  email: 'admin@jakhar.test',
                  role: 'admin',
                  status: 'Active',
                  passwordHash: adminHash,
                },
              ],
            };
          }
          return { rows: [] };
        }
        if (sql.includes('FROM "RoleConfigs"')) {
          return { rows: [{ roleName: 'admin', twoFactorEnabled: true }] };
        }
        return { rows: [], rowCount: 1 };
      });
      setDbPool(pool);

      const sentEmails = [];
      const fakeOtpService = new OtpService({
        otpRepo: {
          findActiveByValueAndType: async (_t, v, ty) => otpStore.get(`${ty}:${v}`),
          countAttemptsSince: async () => 0,
          createOrUpdateOtpVerification: async (_t, d) => {
            otpStore.set(`${d.type}:${d.value}`, d);
            return d;
          },
          updateByPk: async (id, patch) => {
            for (const [k, v] of otpStore.entries()) {
              if (v.id === id) {
                const n = { ...v, ...patch };
                otpStore.set(k, n);
                return n;
              }
            }
            return null;
          },
        },
        sendEmailOtp: async (to, otp) => {
          sentEmails.push({ to, otp });
        },
        logger: silentLogger,
      });

      const portal = new LegacyPortalAuthService({ otpService: fakeOtpService, logger: silentLogger });

      // Backdoor rejection for non-existent superadmin
      await assert.rejects(
        () => portal.login({ email: 'divya.shau@jigrotech.com', password: 'Super@123' }),
        (err) => err instanceof PortalAuthError && err.statusCode === 401,
      );

      // Step 1: Login triggers 2FA
      const step1 = await portal.login({ email: 'admin@jakhar.test', password: 'Adm1n#RealPass9' });
      assert.equal(step1.requires2FA, true);
      assert.ok(step1.tempToken);
      assert.equal(sentEmails.length, 1);

      // Step 2: Verify OTP returns JWT + sanitized user
      const step2 = await portal.verifyOtp({ tempToken: step1.tempToken, otp: sentEmails[0].otp });
      assert.ok(step2.token);
      assert.equal(step2.user.email, 'admin@jakhar.test');
      assert.equal(step2.user.passwordHash, undefined);
      const claims = jwt.verify(step2.token, process.env.JWT_SECRET);
      assert.equal(claims.id, 'admin-1');
    });
  });

  describe('LegacyEvAuthService', () => {
    it('guards active bookings on deleteAccount, handles MPIN lockout, and respects AUTH_DISABLE_LEGACY_BIOMETRIC_LOGIN', async () => {
      let activeBookingRow = { id: 'bk-1', status: 'Charging' };
      const encodedMpin = await hashMpin('4829');
      let credRow = { userId: 'ev-1', mpinHash: encodedMpin, failedAttempts: 0, lockedUntil: null };
      const userRow = {
        id: 'ev-1',
        name: 'EV Driver',
        email: 'driver@example.com',
        phone: '9876543210',
        role: 'ev_driver',
        status: 'Active',
        mpinHash: encodedMpin,
        biometricEnabled: true,
        biometricTokenHash: sha256Hex('bio-secret-token'),
      };

      const { pool } = makeMockPool(async (sql, params) => {
        if (sql.includes('FROM "Users"')) {
          return { rows: [userRow] };
        }
        if (sql.includes('FROM "Bookings"')) {
          return { rows: activeBookingRow ? [activeBookingRow] : [] };
        }
        if (sql.includes('FROM "AuthMpinCredentials"')) {
          return { rows: [credRow] };
        }
        if (sql.includes('UPDATE "AuthMpinCredentials"')) {
          if (params.length === 3) {
            credRow = { ...credRow, failedAttempts: params[0], lockedUntil: params[1] };
          } else {
            credRow = { ...credRow, failedAttempts: 0, lockedUntil: null };
          }
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      });
      setDbPool(pool);

      const evAuth = new LegacyEvAuthService({ logger: silentLogger });

      // 1. Delete blocked when active booking exists
      await assert.rejects(
        () => evAuth.deleteAccount({ id: 'ev-1' }),
        (err) => err instanceof EvAuthError && err.statusCode === 409 && err.code === 'ACTIVE_BOOKING_EXISTS',
      );

      // 2. Delete succeeds once active booking completes
      activeBookingRow = null;
      const delRes = await evAuth.deleteAccount({ id: 'ev-1' }, { reason: 'done' });
      assert.equal(delRes.deleted, true);

      // 3. MPIN verify success -> then 5 wrong attempts triggers 429 MPIN_LOCKED
      const okMpin = await evAuth.verifyMpin({ id: 'ev-1' }, { mpin: '4829' });
      assert.equal(okMpin.verified, true);

      for (let i = 0; i < 4; i++) {
        await assert.rejects(
          () => evAuth.verifyMpin({ id: 'ev-1' }, { mpin: '9999' }),
          (err) => err instanceof EvAuthError && err.statusCode === 400 && err.code === 'INVALID_MPIN',
        );
      }
      await assert.rejects(
        () => evAuth.verifyMpin({ id: 'ev-1' }, { mpin: '9999' }),
        (err) => err instanceof EvAuthError && err.statusCode === 429 && err.code === 'MPIN_LOCKED',
      );

      // 4. Biometric login respects AUTH_DISABLE_LEGACY_BIOMETRIC_LOGIN
      const bioOk = await evAuth.biometricLogin({ userId: 'ev-1', biometricToken: 'bio-secret-token' });
      assert.ok(bioOk.token);

      process.env.AUTH_DISABLE_LEGACY_BIOMETRIC_LOGIN = 'true';
      await assert.rejects(
        () => evAuth.biometricLogin({ userId: 'ev-1', biometricToken: 'bio-secret-token' }),
        (err) => err instanceof EvAuthError && err.statusCode === 403 && err.code === 'LEGACY_BIOMETRIC_DISABLED',
      );
    });
  });

  describe('SMS and Email missing-key logging', () => {
    it('logs clear errors instead of hiding failures when SMS_API_KEY or EMAIL_* are missing', async () => {
      const { sendSms } = await import('../src/common/integrations/sms.js');
      const { sendEmailCustom, sendOtp: sendEmailOtp } = await import('../src/common/integrations/email.js');
      const errors = [];
      const origErr = console.error;
      console.error = (...args) => errors.push(args.join(' '));
      try {
        delete process.env.SMS_API_KEY;
        const smsRes = await sendSms('9876543210', 'Test OTP');
        assert.equal(smsRes.ErrorCode, '999');
        assert.match(errors.join('\n'), /\[sendSms\] SMS_API_KEY is not configured/);

        delete process.env.EMAIL_USER;
        delete process.env.EMAIL_PASS;
        await assert.rejects(() => sendEmailCustom('test@example.com', 'Subj', '<p>Hi</p>'), /EMAIL_USER and EMAIL_PASS/);
        await sendEmailOtp('test@example.com', '123456', null, 'Tester');
        assert.match(errors.join('\n'), /\[EMAIL\] OTP dispatch failed/);
      } finally {
        console.error = origErr;
      }
    });
  });
});
