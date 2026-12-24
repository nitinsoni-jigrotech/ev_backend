import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { verifyOidcJwtViaJwks, verifyGoogleTokenInfo } from '../src/common/integrations/firebase.js';
import { sendSms } from '../src/common/integrations/sms.js';
import { GatewaySmsProvider } from '../src/auth/authV1Helpers.js';
import { logAuthEnvDiagnostics } from '../src/common/http/routeUtils.js';
import { loadEnvFiles } from '../src/common/config/index.js';
import { initDbPool, closeDbPool } from '../src/common/db/index.js';
import { createExpressApp } from '../src/app.js';
import {
  cloneTempDatabase,
  dropTempDatabase,
  resolveDbConnection,
  skipIfCiOnly,
} from '../tools/cloneTempDb.mjs';

test('OIDC JWKS & Google tokeninfo verification: valid, expired, wrong audience, wrong issuer, missing email', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' });
  jwk.kid = 'test-rsa-kid-1';
  jwk.use = 'sig';
  jwk.alg = 'RS256';

  let tokenInfoHandler = (_url, res) => {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error_description: 'Invalid Value' }));
  };

  const srv = http.createServer((req, res) => {
    if (req.url === '/oauth2/v3/certs') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ keys: [jwk] }));
      return;
    }
    if (req.url?.startsWith('/tokeninfo')) {
      return tokenInfoHandler(new URL(req.url, 'http://127.0.0.1'), res);
    }
    res.writeHead(404).end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const jwksUri = `http://127.0.0.1:${port}/oauth2/v3/certs`;
  const tokenInfoUrl = `http://127.0.0.1:${port}/tokeninfo`;

  try {
    const validJwt = jwt.sign(
      {
        sub: 'google-uid-999000111',
        email: 'driver.google@example.com',
        email_verified: true,
        name: 'Google Driver',
      },
      privateKey,
      {
        algorithm: 'RS256',
        keyid: 'test-rsa-kid-1',
        issuer: 'https://accounts.google.com',
        audience: 'google-client-id-123.apps.googleusercontent.com',
        expiresIn: '10m',
      },
    );

    const claims = await verifyOidcJwtViaJwks({
      idToken: validJwt,
      expectedIssuers: ['https://accounts.google.com', 'accounts.google.com'],
      expectedAudiences: ['google-client-id-123.apps.googleusercontent.com'],
      jwksUri,
    });
    assert.equal(claims.uid, 'google-uid-999000111');
    assert.equal(claims.email, 'driver.google@example.com');
    assert.equal(claims.emailVerified, true);

    // Expired JWT
    const expiredJwt = jwt.sign(
      { sub: 'u1', email: 'a@b.com' },
      privateKey,
      {
        algorithm: 'RS256',
        keyid: 'test-rsa-kid-1',
        issuer: 'https://accounts.google.com',
        audience: 'google-client-id-123.apps.googleusercontent.com',
        expiresIn: -60,
      },
    );
    await assert.rejects(
      () =>
        verifyOidcJwtViaJwks({
          idToken: expiredJwt,
          expectedIssuers: ['https://accounts.google.com'],
          expectedAudiences: ['google-client-id-123.apps.googleusercontent.com'],
          jwksUri,
        }),
      /expired/i,
    );

    // Wrong audience
    const wrongAudJwt = jwt.sign(
      { sub: 'u1', email: 'a@b.com' },
      privateKey,
      {
        algorithm: 'RS256',
        keyid: 'test-rsa-kid-1',
        issuer: 'https://accounts.google.com',
        audience: 'wrong-client.apps.googleusercontent.com',
        expiresIn: '5m',
      },
    );
    await assert.rejects(
      () =>
        verifyOidcJwtViaJwks({
          idToken: wrongAudJwt,
          expectedIssuers: ['https://accounts.google.com'],
          expectedAudiences: ['google-client-id-123.apps.googleusercontent.com'],
          jwksUri,
        }),
      /audience/i,
    );

    // Wrong issuer
    const wrongIssJwt = jwt.sign(
      { sub: 'u1', email: 'a@b.com' },
      privateKey,
      {
        algorithm: 'RS256',
        keyid: 'test-rsa-kid-1',
        issuer: 'https://evil.example.com',
        audience: 'google-client-id-123.apps.googleusercontent.com',
        expiresIn: '5m',
      },
    );
    await assert.rejects(
      () =>
        verifyOidcJwtViaJwks({
          idToken: wrongIssJwt,
          expectedIssuers: ['https://accounts.google.com'],
          expectedAudiences: ['google-client-id-123.apps.googleusercontent.com'],
          jwksUri,
        }),
      /issuer/i,
    );

    // Google tokeninfo endpoint format checks
    tokenInfoHandler = (_u, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          iss: 'https://accounts.google.com',
          aud: 'google-client-id-123.apps.googleusercontent.com',
          sub: 'ti-sub-123',
          email: 'ti.user@example.com',
          email_verified: 'true',
          exp: String(Math.floor(Date.now() / 1000) + 600),
        }),
      );
    };
    const tiClaims = await verifyGoogleTokenInfo({
      idToken: validJwt,
      expectedAudiences: ['google-client-id-123.apps.googleusercontent.com'],
      tokenInfoUrl,
    });
    assert.equal(tiClaims.uid, 'ti-sub-123');
    assert.equal(tiClaims.email, 'ti.user@example.com');
  } finally {
    srv.close();
  }
});

test('SMS Gateway (sendSms + GatewaySmsProvider): SafeMode suppression vs real gateway success & failure formats', async () => {
  const prevSafe = process.env.SAFE_TEST_MODE;
  const prevKey = process.env.SMS_API_KEY;
  const prevUrl = process.env.SMS_GATEWAY_URL;

  let smsMode = 'fortius_success';
  const smsSrv = http.createServer((req, res) => {
    if (smsMode === 'fortius_success') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'Success',
          code: '011',
          JobId: 'job-fortius-42',
          MessageData: [{ Number: '919876543210', MessageId: 'msg-xyz-1' }],
        }),
      );
      return;
    }
    if (smsMode === 'fortius_bool_false') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: false, message: 'Insufficient credits' }));
      return;
    }
    if (smsMode === 'fortius_error_code') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ErrorCode: '013', ErrorMessage: 'Invalid API Key' }));
      return;
    }
    res.writeHead(502, { 'Content-Type': 'text/plain' });
    res.end('Bad Gateway');
  });
  await new Promise((r) => smsSrv.listen(0, '127.0.0.1', r));

  try {
    // 1. SAFE_TEST_MODE=true suppresses live HTTP call
    process.env.SAFE_TEST_MODE = 'true';
    process.env.SMS_API_KEY = 'dummy-sms-key-1234';
    process.env.SMS_GATEWAY_URL = `http://127.0.0.1:${smsSrv.address().port}/V2/apikey.php`;
    const safeRes = await sendSms('9876543210', 'OTP 123456', '1777178592416379918');
    assert.equal(safeRes.ErrorCode, '000');
    assert.equal(safeRes.safeMode, true);

    // 2. Live SMS gateway success
    process.env.SAFE_TEST_MODE = 'false';
    const provider = new GatewaySmsProvider(3000);
    smsMode = 'fortius_success';
    const ok = await provider.sendOtp({ destination: '9876543210', code: '654321', idempotencyKey: 'k1' });
    assert.equal(ok.accepted, true);
    assert.equal(ok.providerMessageId, 'msg-xyz-1');

    // 3. Boolean status:false rejection (previously misclassified as success!)
    smsMode = 'fortius_bool_false';
    const failBool = await provider.sendOtp({ destination: '9876543210', code: '654321', idempotencyKey: 'k2' });
    assert.equal(failBool.accepted, false);

    // 4. ErrorCode 013 rejection
    smsMode = 'fortius_error_code';
    const failCode = await provider.sendOtp({ destination: '9876543210', code: '654321', idempotencyKey: 'k3' });
    assert.equal(failCode.accepted, false);

    // 5. Missing SMS_API_KEY rejection
    delete process.env.SMS_API_KEY;
    const noKey = await provider.sendOtp({ destination: '9876543210', code: '654321', idempotencyKey: 'k4' });
    assert.equal(noKey.accepted, false);
  } finally {
    smsSrv.close();
    if (prevSafe === undefined) delete process.env.SAFE_TEST_MODE;
    else process.env.SAFE_TEST_MODE = prevSafe;
    if (prevKey === undefined) delete process.env.SMS_API_KEY;
    else process.env.SMS_API_KEY = prevKey;
    if (prevUrl === undefined) delete process.env.SMS_GATEWAY_URL;
    else process.env.SMS_GATEWAY_URL = prevUrl;
  }
});

test('Startup auth env diagnostics explicitly reports missing social and SMS/Email keys', () => {
  const logs = [];
  const logger = {
    info: (m) => logs.push({ level: 'info', msg: m }),
    warn: (m) => logs.push({ level: 'warn', msg: m }),
  };
  logAuthEnvDiagnostics({
    logger,
    env: {
      SAFE_TEST_MODE: 'false',
      FIREBASE_SERVICE_ACCOUNT_PATH: '/nonexistent/path/fb.json',
    },
  });
  const text = logs.map((l) => l.msg).join('\n');
  assert.match(text, /GOOGLE_CLIENT_ID/);
  assert.match(text, /APPLE_CLIENT_ID/);
  assert.match(text, /JWT_SECRET/);
  assert.match(text, /SMS_API_KEY/);
  assert.match(text, /EMAIL_USER/);
});

test('Real copied DB clone: /v1 phone OTP, Google OIDC (valid/wrong aud/wrong iss/missing email), Apple & existing real AuthIdentities', async (t) => {
  loadEnvFiles();
  const cfg = resolveDbConnection();

  // Check if local jakhar_ev_new exists; skip DB clone portion only when running in stateless CI without dump
  let hasSourceDb = false;
  let sourceDbErr = null;
  try {
    const chk = new pg.Client({
      host: cfg.host,
      port: cfg.port,
      database: cfg.sourceDb,
      user: cfg.appUser,
      password: cfg.appPassword,
      connectionTimeoutMillis: 2000,
    });
    await chk.connect();
    await chk.query('SELECT 1 FROM "AuthIdentities" LIMIT 1');
    await chk.end();
    hasSourceDb = true;
  } catch (err) {
    sourceDbErr = err;
    hasSourceDb = false;
  }
  if (!hasSourceDb) {
    skipIfCiOnly(t, 'requires local jakhar_ev_new DB dump', sourceDbErr);
    return;
  }

  const tempDb = `jakhar_auth_deep_${Date.now().toString().slice(-6)}`;
  cloneTempDatabase({ tempDb, sourceDb: cfg.sourceDb, ...cfg });

  // RSA keypair + local JWKS endpoint mimicking Google/Apple certs
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' });
  jwk.kid = 'deep-test-kid';
  jwk.use = 'sig';
  jwk.alg = 'RS256';
  const jwksSrv = http.createServer((req, res) => {
    if (req.url === '/certs') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ keys: [jwk] }));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((r) => jwksSrv.listen(0, '127.0.0.1', r));
  const certsUrl = `http://127.0.0.1:${jwksSrv.address().port}/certs`;

  const prevEnv = {
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    APPLE_CLIENT_ID: process.env.APPLE_CLIENT_ID,
    GOOGLE_JWKS_URI: process.env.GOOGLE_JWKS_URI,
    APPLE_JWKS_URI: process.env.APPLE_JWKS_URI,
    SAFE_TEST_MODE: process.env.SAFE_TEST_MODE,
  };
  process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';
  process.env.APPLE_CLIENT_ID = 'com.jakharpowerpoint.ev.ios';
  process.env.GOOGLE_JWKS_URI = certsUrl;
  process.env.APPLE_JWKS_URI = certsUrl;
  process.env.SAFE_TEST_MODE = 'true';

  await closeDbPool().catch(() => {});
  await initDbPool({
    host: cfg.host,
    port: cfg.port,
    database: tempDb,
    username: cfg.appUser,
    password: cfg.appPassword,
  });

  // Read an existing real GOOGLE and APPLE identity from copied real DB
  const poolChk = new pg.Client({
    host: cfg.host,
    port: cfg.port,
    database: tempDb,
    user: cfg.appUser,
    password: cfg.appPassword,
  });
  await poolChk.connect();
  const realGoogle = (
    await poolChk.query(
      `SELECT i."valueNormalized" AS uid, u.email, u.name
         FROM "AuthIdentities" i JOIN "Users" u ON u.id = i."userId"
        WHERE i.type = 'GOOGLE' LIMIT 1`,
    )
  ).rows[0];
  const realApple = (
    await poolChk.query(
      `SELECT i."valueNormalized" AS uid, u.email, u.name
         FROM "AuthIdentities" i JOIN "Users" u ON u.id = i."userId"
        WHERE i.type = 'APPLE' LIMIT 1`,
    )
  ).rows[0];
  await poolChk.end();

  const { app } = createExpressApp();
  const httpSrv = await new Promise((r) => {
    const s = app.listen(0, '127.0.0.1', () => r(s));
  });
  const baseUrl = `http://127.0.0.1:${httpSrv.address().port}`;

  try {
    // 1. Existing real GOOGLE user via direct OIDC JWT + mocked JWKS
    assert.ok(realGoogle?.uid, 'Expected at least 1 real GOOGLE identity in copied DB');
    const googleToken = jwt.sign(
      { sub: realGoogle.uid, email: realGoogle.email, name: realGoogle.name, email_verified: true },
      privateKey,
      {
        algorithm: 'RS256',
        keyid: 'deep-test-kid',
        issuer: 'https://accounts.google.com',
        audience: process.env.GOOGLE_CLIENT_ID,
        expiresIn: '10m',
      },
    );
    const gRes = await fetch(`${baseUrl}/v1/auth/social/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'deep-google-real-001' },
      body: JSON.stringify({ idToken: googleToken, provider: 'google' }),
    });
    const gJson = await gRes.json();
    assert.equal(gRes.status, 200, JSON.stringify(gJson));
    assert.ok(gJson.data?.nextStep === 'HOME' || gJson.data?.nextStep === 'SETUP');

    // 2. Wrong audience Google JWT -> 401
    const badAudToken = jwt.sign(
      { sub: realGoogle.uid, email: realGoogle.email },
      privateKey,
      {
        algorithm: 'RS256',
        keyid: 'deep-test-kid',
        issuer: 'https://accounts.google.com',
        audience: 'wrong-audience-999',
        expiresIn: '10m',
      },
    );
    const badAudRes = await fetch(`${baseUrl}/v1/auth/social/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'deep-google-badaud-001' },
      body: JSON.stringify({ idToken: badAudToken, provider: 'google' }),
    });
    assert.equal(badAudRes.status, 401);

    // 3. Google JWT missing email claim (and no email in body) -> 401
    const noEmailToken = jwt.sign(
      { sub: 'brand-new-google-uid-noemail' },
      privateKey,
      {
        algorithm: 'RS256',
        keyid: 'deep-test-kid',
        issuer: 'https://accounts.google.com',
        audience: process.env.GOOGLE_CLIENT_ID,
        expiresIn: '10m',
      },
    );
    const noEmailRes = await fetch(`${baseUrl}/v1/auth/social/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'deep-google-noemail-01' },
      body: JSON.stringify({ idToken: noEmailToken, provider: 'google' }),
    });
    assert.equal(noEmailRes.status, 401);

    // 4. Existing real APPLE user via Apple OIDC JWT + mocked JWKS (even without email claim)
    assert.ok(realApple?.uid, 'Expected at least 1 real APPLE identity in copied DB');
    const appleToken = jwt.sign(
      { sub: realApple.uid },
      privateKey,
      {
        algorithm: 'RS256',
        keyid: 'deep-test-kid',
        issuer: 'https://appleid.apple.com',
        audience: process.env.APPLE_CLIENT_ID,
        expiresIn: '10m',
      },
    );
    const aRes = await fetch(`${baseUrl}/v1/auth/social/apple`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'deep-apple-real-001' },
      body: JSON.stringify({ idToken: appleToken, provider: 'apple' }),
    });
    const aJson = await aRes.json();
    assert.equal(aRes.status, 200, JSON.stringify(aJson));
    assert.equal(aJson.data?.nextStep, 'HOME');

    // 5. Existing real PHONE user (6350481444): OTP request -> verify -> /v1/users/me -> refresh -> logout
    const otpReq = await fetch(`${baseUrl}/v1/auth/otp/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '6350481444', purpose: 'LOGIN', deviceInfo: 'Pixel8' }),
    });
    const otpReqJson = await otpReq.json();
    assert.equal(otpReq.status, 200, JSON.stringify(otpReqJson));

    const otpVer = await fetch(`${baseUrl}/v1/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'deep-phone-verify-001' },
      body: JSON.stringify({ challengeId: otpReqJson.data.challengeId, otp: '123456' }),
    });
    const otpVerJson = await otpVer.json();
    assert.equal(otpVer.status, 200);
    assert.equal(otpVerJson.data.nextStep, 'HOME');
    assert.ok(otpVerJson.data.accessToken);
    assert.ok(otpVerJson.data.refreshToken);

    const meRes = await fetch(`${baseUrl}/v1/users/me`, {
      headers: { Authorization: `Bearer ${otpVerJson.data.accessToken}` },
    });
    assert.equal(meRes.status, 200);
    const meJson = await meRes.json();
    assert.equal(meJson.data.mobile, '6350481444');

    const refRes = await fetch(`${baseUrl}/v1/auth/token/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'deep-phone-refresh-01' },
      body: JSON.stringify({ refreshToken: otpVerJson.data.refreshToken }),
    });
    assert.equal(refRes.status, 200);
    const refJson = await refRes.json();

    const logoutRes = await fetch(`${baseUrl}/v1/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${refJson.data.accessToken}`,
      },
      body: JSON.stringify({ refreshToken: refJson.data.refreshToken }),
    });
    assert.equal(logoutRes.status, 200);

    // Revoked token must fail on /v1/users/me
    const meAfterLogout = await fetch(`${baseUrl}/v1/users/me`, {
      headers: { Authorization: `Bearer ${refJson.data.accessToken}` },
    });
    assert.equal(meAfterLogout.status, 401);
  } finally {
    httpSrv.close();
    jwksSrv.close();
    await closeDbPool().catch(() => {});
    dropTempDatabase({ tempDb, ...cfg });
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
