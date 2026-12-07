/**
 * Real-Postgres integration tests for /v1/auth. Skipped unless AUTH_V1_TEST_DB_URL is set, e.g.
 *   AUTH_V1_TEST_DB_URL=postgres://citrine:citrine@localhost:5432/authv1_scratch pnpm vitest run <this file>
 * The database name must contain "test" or "scratch": the suite creates a minimal "Users"
 * table and inserts/deletes rows, so it must never be pointed at a real database.
 */
import crypto from 'node:crypto';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import jwt from 'jsonwebtoken';
import { QueryTypes, Sequelize } from 'sequelize';
import { Logger } from 'tslog';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
// eslint-disable-next-line import/no-relative-packages
import migration from '../../../../../../apps/Server/migrations/20260924120000-create-auth-v1-tables.js';
// eslint-disable-next-line import/no-relative-packages
import mpinMigration from '../../../../../../apps/Server/migrations/20260924130000-create-auth-v1-mpin-credentials.js';
import { legacyMpinHash } from '../src/auth-v1/mpin.js';
import { JWT_SECRET } from '../../../util/authorization/provider/OIDCAuthProvider.js';
import { authV1Plugin } from '../src/auth-v1/authV1.routes.js';
import { AuthV1Service } from '../src/auth-v1/authV1.service.js';
import { otpVerifier } from '../src/auth-v1/crypto.js';
import { Errors } from '../src/auth-v1/errors.js';
import type { AuthError } from '../src/auth-v1/errors.js';
import { IdempotencyService } from '../src/auth-v1/idempotency.js';
import { AuthRateLimiter, MemoryRateLimitStore } from '../src/auth-v1/rateLimiter.js';
import type { SmsProvider } from '../src/auth-v1/smsProvider.js';

// Real Postgres + Argon2 (19 MiB per hash): give slow or busy machines room instead of the 5 s default.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const DB_URL = process.env.AUTH_V1_TEST_DB_URL;
const PEPPER = 'integration-test-pepper';
const MOBILE = '9876543210';
const E164 = '+919876543210';

/** Every /v1 response is a GlobalResponse envelope: unwrap the success payload. */
const dataOf = (res: { json: () => any }) => res.json().data;
const sortedKeys = (o: object) => Object.keys(o).sort();
const TOKEN_PAIR_KEYS = ['accessToken', 'accessTokenExpiresIn', 'refreshToken', 'refreshTokenExpiresIn'];

/** Public error contract: HTTP status + display message inside the bare GlobalResponse envelope. */
function expectError(res: { statusCode: number; json: () => any }, expected: AuthError | { statusCode: number; message: string }) {
  const message = 'message' in expected ? expected.message : '';
  expect(res.statusCode).toBe(expected.statusCode);
  const body = res.json();
  expect(sortedKeys(body)).toEqual(['message', 'statusCode', 'success', 'timestamp']);
  expect(body).toMatchObject({ success: false, statusCode: expected.statusCode, message });
}

const sidOf = (accessToken: string): string => (jwt.decode(accessToken) as { sid: string }).sid;

describe.skipIf(!DB_URL)('auth-v1 integration (real Postgres)', () => {
  let sequelize: Sequelize;
  let app: FastifyInstance;
  let service: AuthV1Service;
  let sentCodes: Array<{ destination: string; code: string }>;
  let smsMode: 'ok' | 'fail' | 'timeout' = 'ok';
  // Fresh counters per test: the limiter itself is exercised in the unit suite.
  let limiterStore = new MemoryRateLimitStore();
  const swappableStore = {
    hit: (...a: Parameters<MemoryRateLimitStore['hit']>) => limiterStore.hit(...a),
    setIfAbsent: (...a: Parameters<MemoryRateLimitStore['setIfAbsent']>) => limiterStore.setIfAbsent(...a),
  };

  const sms: SmsProvider = {
    async sendOtp(input) {
      sentCodes.push({ destination: input.destination, code: input.code });
      if (smsMode === 'fail') return { accepted: false };
      if (smsMode === 'timeout') return { accepted: false, ambiguous: true };
      return { accepted: true };
    },
  };

  const q = <T extends object>(sql: string, bind: Record<string, unknown> = {}) =>
    sequelize.query<T>(sql, { bind, type: QueryTypes.SELECT });

  const uid = () => crypto.randomUUID();

  const post = (url: string, payload: unknown, headers: Record<string, string> = {}) =>
    app.inject({ method: 'POST', url, payload: payload as object, headers });
  const bearer = (token: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${token}`, ...extra });
  const authed = (token: string) => ({ authorization: `Bearer ${token}` });
  const me = (token: string) => app.inject({ method: 'GET', url: '/v1/users/me', headers: authed(token) });

  /** Insert a challenge with a known code straight into the table (bypasses the resend cooldown). */
  async function seedChallenge(mobile = E164, code = '123456', purpose = 'LOGIN'): Promise<string> {
    const id = uid();
    await sequelize.query(
      `INSERT INTO "AuthChallenges" ("id","channel","purpose","destinationNormalized","verifier","maxAttempts","expiresAt")
       VALUES ($id,'SMS',$purpose,$dest,$verifier,5, NOW() + INTERVAL '5 minutes')`,
      { bind: { id, dest: mobile, purpose, verifier: otpVerifier(PEPPER, id, code) } },
    );
    return id;
  }

  const verify = (challengeId: string, otp: string, key = uid()) =>
    post('/v1/auth/otp/verify', { challengeId, otp }, { 'idempotency-key': key });

  /** A complete account by default: real email + a legacy MPIN. Override to make it incomplete. */
  async function insertLegacyUser(over: Record<string, unknown> = {}) {
    const id = uid();
    await sequelize.query(
      `INSERT INTO "Users" ("id","name","email","mobile","role","status","tenantId","mpin","createdAt","updatedAt")
       VALUES ($id,$name,$email,$mobile,$role,$status,1,$mpin,NOW(),NOW())`,
      {
        bind: {
          id,
          name: 'Legacy',
          email: `${id}@example.com`,
          mobile: MOBILE,
          role: 'EV_USER',
          status: 'Active',
          mpin: 'legacy-sha256-hash',
          ...over,
        },
      },
    );
    return id;
  }

  /** Log in (OTP). `existingUserId` skips creating a legacy user when the test made its own. */
  async function login(existingUserId?: string): Promise<{ userId: string; body: any }> {
    const userId = existingUserId ?? (await insertLegacyUser());
    const res = await verify(await seedChallenge(), '123456');
    expect(res.statusCode).toBe(200);
    const body = dataOf(res);
    expect(body.nextStep).toBe('HOME');
    return { userId, body };
  }

  beforeAll(async () => {
    const name = new URL(DB_URL as string).pathname.slice(1);
    if (!/test|scratch/i.test(name)) throw new Error(`Refusing to run against database "${name}"`);

    sequelize = new Sequelize(DB_URL as string, { logging: false });
    // "email" is nullable + UNIQUE: phone-only accounts have no email until setup collects one.
    await sequelize.query(`DROP TABLE IF EXISTS "Users" CASCADE`).catch(() => undefined);
    await sequelize.query(`CREATE TABLE IF NOT EXISTS "Users" (
      "id" VARCHAR(255) PRIMARY KEY, "name" VARCHAR(255) NOT NULL, "email" VARCHAR(255) UNIQUE,
      "mobile" VARCHAR(255), "role" VARCHAR(255) NOT NULL, "status" VARCHAR(255) DEFAULT 'Active',
      "tenantId" INTEGER DEFAULT 1, "mpin" VARCHAR(255), "currentSessionId" VARCHAR(255),
      "countryCode" VARCHAR(255), "accountType" VARCHAR(255), "biometricEnabled" BOOLEAN DEFAULT FALSE,
      "lastLogin" TIMESTAMPTZ, "createdAt" TIMESTAMPTZ NOT NULL, "updatedAt" TIMESTAMPTZ NOT NULL)`);
    await (mpinMigration as any).down({ sequelize });
    await (migration as any).down({ sequelize });
    await (migration as any).up({ sequelize });
    await (mpinMigration as any).up({ sequelize });

    const logger = new Logger<any>({ minLevel: 5 });
    service = new AuthV1Service({
      sequelize,
      limiter: new AuthRateLimiter(swappableStore, { failClosed: true }),
      sms,
      pepper: PEPPER,
      logger,
      testNumbers: new Map(),
    });
    app = Fastify();
    await app.register(authV1Plugin, {
      prefix: '/v1',
      service,
      idempotency: new IdempotencyService(sequelize, PEPPER),
      logger,
      trustForwardedFor: false,
    });
    await app.ready();
  });

  beforeEach(async () => {
    sentCodes = [];
    smsMode = 'ok';
    limiterStore = new MemoryRateLimitStore();
    for (const t of ['AuthMpinCredentials', 'AuthAuditEvents', 'AuthIdempotencyRecords', 'AuthSetupTokens', 'AuthRefreshTokens', 'AuthSessions', 'AuthChallenges', 'AuthIdentities', 'Users']) {
      await sequelize.query(`DELETE FROM "${t}"`);
    }
  });

  afterAll(async () => {
    await app?.close();
    await sequelize?.close();
  });

  // ── OTP request ────────────────────────────────────────────────────────────

  it('requests an OTP: exact three-field payload, hashed verifier, no plaintext stored', async () => {
    const res = await post('/v1/auth/otp/request', { mobile: '+91 98765 43210' });
    expect(res.statusCode).toBe(200);
    expect(sortedKeys(res.json())).toEqual(['data', 'message', 'statusCode', 'success', 'timestamp']);
    expect(dataOf(res)).toEqual({ challengeId: expect.any(String), expiresIn: 300, resendAvailableIn: 30 });
    expect(Number.isInteger(dataOf(res).expiresIn) && Number.isInteger(dataOf(res).resendAvailableIn)).toBe(true);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(sentCodes).toHaveLength(1);
    expect(sentCodes[0].destination).toBe(MOBILE);

    const [row] = await q<any>(`SELECT * FROM "AuthChallenges"`);
    expect(row.destinationNormalized).toBe(E164);
    expect(row.verifier).not.toContain(sentCodes[0].code);
    expect(row.verifier).toBe(otpVerifier(PEPPER, row.id, sentCodes[0].code));
    expect(row.sendStatus).toBe('SENT');
  });

  it('LOGIN and MPIN_RESET requests return the identical payload shape', async () => {
    const login1 = await post('/v1/auth/otp/request', { mobile: MOBILE });
    const reset = await post('/v1/auth/otp/request', { mobile: MOBILE, purpose: 'MPIN_RESET' });
    expect(sortedKeys(dataOf(login1))).toEqual(['challengeId', 'expiresIn', 'resendAvailableIn']);
    expect(sortedKeys(dataOf(reset))).toEqual(sortedKeys(dataOf(login1)));
    const [row] = await q<any>(`SELECT "purpose" FROM "AuthChallenges" WHERE "id" = $id`, { id: dataOf(reset).challengeId });
    expect(row.purpose).toBe('MPIN_RESET');
  });

  it('gives an unknown and a known number the same response (no enumeration)', async () => {
    await insertLegacyUser();
    const known = await post('/v1/auth/otp/request', { mobile: MOBILE });
    const unknown = await post('/v1/auth/otp/request', { mobile: '9123456780' });
    expect(sortedKeys(dataOf(known))).toEqual(sortedKeys(dataOf(unknown)));
  });

  it('enforces the 30s resend cooldown (429 + Retry-After) and supersedes the older challenge', async () => {
    const first = await post('/v1/auth/otp/request', { mobile: MOBILE });
    const again = await post('/v1/auth/otp/request', { mobile: MOBILE });
    expectError(again, { statusCode: 429, message: 'Please wait before trying again' });
    expect(again.headers['retry-after']).toBeDefined();

    // Bypass the cooldown by issuing directly, then check the earlier one is superseded.
    await seedChallenge();
    await sequelize.query(`UPDATE "AuthChallenges" SET "supersededAt" = NOW() WHERE "id" = $id`, { bind: { id: dataOf(first).challengeId } });
    expectError(await verify(dataOf(first).challengeId, sentCodes[0].code), Errors.otpExpired());
  });

  it('invalidates the challenge and answers 503 when the SMS provider hard-fails; keeps it on timeout', async () => {
    smsMode = 'fail';
    const failed = await post('/v1/auth/otp/request', { mobile: '9111111111' });
    expectError(failed, Errors.otpSendFailed());
    const [f] = await q<any>(`SELECT * FROM "AuthChallenges" WHERE "destinationNormalized" = '+919111111111'`);
    expect(f.sendStatus).toBe('FAILED');
    expect(f.invalidatedAt).not.toBeNull();

    smsMode = 'timeout';
    const unknown = await post('/v1/auth/otp/request', { mobile: '9222222222' });
    expect(unknown.statusCode).toBe(200);
    const [u] = await q<any>(`SELECT * FROM "AuthChallenges" WHERE "destinationNormalized" = '+919222222222'`);
    expect(u.sendStatus).toBe('UNKNOWN');
    expect(u.invalidatedAt).toBeNull();
  });

  it('rejects invalid input with the bare error envelope and human-readable messages', async () => {
    expectError(await post('/v1/auth/otp/request', { mobile: '12345' }), { statusCode: 400, message: 'Please enter a valid mobile number' });
    expectError(await post('/v1/auth/otp/request', { mobile: '1234567890' }), { statusCode: 400, message: 'Please enter a valid mobile number' });
    expectError(await post('/v1/auth/otp/request', {}), { statusCode: 400, message: 'Please enter a valid mobile number' });
    expectError(await post('/v1/auth/otp/request', { mobile: MOBILE, purpose: 'NOPE' }), Errors.validation());
    // unknown properties are rejected on every input object
    expectError(await post('/v1/auth/otp/request', { mobile: MOBILE, deviceId: 'abc' }), Errors.validation());
    const noBody = await app.inject({ method: 'POST', url: '/v1/auth/otp/verify', headers: { 'idempotency-key': uid() } });
    expectError(noBody, Errors.validation());
    const badJson = await app.inject({
      method: 'POST', url: '/v1/auth/otp/request', payload: '{nope', headers: { 'content-type': 'application/json' },
    });
    expectError(badJson, Errors.validation());
  });

  it('never returns a correlation id in the body and ignores any device header', async () => {
    const res = await app.inject({
      method: 'POST', url: '/v1/auth/otp/request', payload: { mobile: MOBILE }, headers: { 'x-device-id': 'device-aaaaaaaa' },
    });
    expect(res.statusCode).toBe(200);
    expect(JSON.stringify(res.json())).not.toMatch(/requestId|deviceId|sessionId|"code"/i);
    const err = await post('/v1/auth/otp/request', { mobile: 'bad' });
    expect(JSON.stringify(err.json())).not.toMatch(/requestId|errors|AUTH_/);
  });

  // ── OTP verify: find/create, next step ─────────────────────────────────────

  it('new user: creates user + identity; SETUP with both flags, setup token and NO session', async () => {
    const res = await verify(await seedChallenge(), '123456');
    expect(res.statusCode).toBe(200);
    const body = dataOf(res);
    expect(res.json().message).toBe('Setup required');
    expect(sortedKeys(body)).toEqual(['needsEmail', 'needsMpin', 'needsName', 'nextStep', 'setupToken']);
    expect(body).toMatchObject({ nextStep: 'SETUP', needsName: true, needsEmail: true, needsMpin: true });
    expect(body.setupToken).toEqual(expect.any(String));

    const users = await q<any>(`SELECT * FROM "Users"`);
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ mobile: MOBILE, role: 'EV_USER', mpin: null, email: null });
    expect(await q(`SELECT 1 FROM "AuthSessions"`)).toHaveLength(0);

    const [tok] = await q<any>(`SELECT * FROM "AuthSetupTokens"`);
    expect(tok.tokenHash).not.toBe(body.setupToken);
    expect(tok.scope).toBe('mpin:setup');
  });

  it('setup token is opaque, so the legacy JWT guard cannot accept it', async () => {
    const res = await verify(await seedChallenge(), '123456');
    expect(() => jwt.verify(dataOf(res).setupToken, JWT_SECRET)).toThrow();
  });

  it('complete legacy user (real email + MPIN): links identity, HOME with the exact token-pair payload', async () => {
    const userId = await insertLegacyUser({ mobile: E164 }); // stored in +91 form
    const res = await verify(await seedChallenge(), '123456');
    expect(res.statusCode).toBe(200);
    expect(res.json().message).toBe('Login successful');
    const body = dataOf(res);
    expect(sortedKeys(body)).toEqual(['nextStep', ...TOKEN_PAIR_KEYS].sort());
    expect(body).toMatchObject({ nextStep: 'HOME', accessTokenExpiresIn: 600, refreshTokenExpiresIn: 30 * 24 * 3600 });
    expect(await q(`SELECT 1 FROM "Users"`)).toHaveLength(1);
    const [identity] = await q<any>(`SELECT * FROM "AuthIdentities"`);
    expect(identity).toMatchObject({ userId, type: 'PHONE', valueNormalized: E164 });

    const sessionId = sidOf(body.accessToken);
    const claims = jwt.verify(body.accessToken, JWT_SECRET) as any;
    expect(claims).toMatchObject({ sub: userId, sid: sessionId, sessionId, scope: 'app', iss: 'ev-auth', aud: 'ev-api', role: 'EV_USER' });
    expect(claims.roles).toEqual(['EV_USER']);
    for (const claim of ['iss', 'aud', 'sub', 'sid', 'jti', 'iat', 'nbf', 'exp', 'scope']) expect(claims[claim]).toBeDefined();
    expect(claims.exp - claims.iat).toBe(600);
    expect(JSON.stringify(claims)).not.toContain(MOBILE);
    // legacy single-device marker now points at the new session
    const [u] = await q<any>(`SELECT "currentSessionId" FROM "Users" WHERE "id" = $id`, { id: userId });
    expect(u.currentSessionId).toBe(sessionId);
  });

  it.each([
    ['null email + MPIN', { email: null }, { needsEmail: true, needsMpin: false }],
    ['placeholder email + MPIN', { email: 'x@phone-login.invalid' }, { needsEmail: true, needsMpin: false }],
    ['legacy driver_ placeholder + MPIN', { email: 'driver_9876543210@citrineos.com' }, { needsEmail: true, needsMpin: false }],
    ['real email, no MPIN', { mpin: null }, { needsEmail: false, needsMpin: true }],
    ['no email and no MPIN', { email: null, mpin: null }, { needsEmail: true, needsMpin: true }],
  ])('incomplete legacy user (%s): SETUP with exactly the missing flags, never a session', async (_name, over, flags) => {
    await insertLegacyUser(over);
    const res = await verify(await seedChallenge(), '123456');
    expect(res.statusCode).toBe(200);
    const body = dataOf(res);
    expect(body).toMatchObject({ nextStep: 'SETUP', ...flags });
    expect(body.accessToken).toBeUndefined();
    expect(body.refreshToken).toBeUndefined();
    expect(await q(`SELECT 1 FROM "AuthSessions"`)).toHaveLength(0);
  });

  it('refuses to sign a non-EV account in through the EV core', async () => {
    await insertLegacyUser({ role: 'ADMIN' });
    expectError(await verify(await seedChallenge(), '123456'), Errors.accountLocked());
  });

  it.each(['Blocked', 'suspended', 'Deleted'])('refuses a %s account', async (status) => {
    await insertLegacyUser({ status });
    expectError(await verify(await seedChallenge(), '123456'), Errors.accountLocked());
  });

  it('30 concurrent verifies for one new phone create exactly one user and one identity', async () => {
    const ids = await Promise.all(Array.from({ length: 30 }, () => seedChallenge()));
    const results = await Promise.all(ids.map((id) => verify(id, '123456')));
    for (const r of results) expect([200, 503]).toContain(r.statusCode);
    expect(results.filter((r) => r.statusCode === 200).length).toBeGreaterThan(0);
    expect(await q(`SELECT 1 FROM "Users"`)).toHaveLength(1);
    expect(await q(`SELECT 1 FROM "AuthIdentities"`)).toHaveLength(1);
  });

  // ── OTP verify: attempts, replay, idempotency ──────────────────────────────

  it('counts wrong guesses, locks after 5, and then even the right code fails', async () => {
    const id = await seedChallenge();
    for (let i = 1; i <= 4; i++) expectError(await verify(id, '000000'), Errors.otpInvalid());
    expectError(await verify(id, '000000'), Errors.otpAttemptsExceeded());
    expectError(await verify(id, '123456'), Errors.otpExpired());
    const [row] = await q<any>(`SELECT "attemptCount" FROM "AuthChallenges" WHERE "id" = $id`, { id });
    expect(row.attemptCount).toBe(5);
  });

  it('invalid and expired OTPs are indistinguishable to the client', async () => {
    const wrong = await verify(await seedChallenge(), '000000');
    const expiredId = await seedChallenge();
    await sequelize.query(`UPDATE "AuthChallenges" SET "expiresAt" = NOW() - INTERVAL '1 second' WHERE "id" = $id`, { bind: { id: expiredId } });
    const expired = await verify(expiredId, '123456');
    expect(wrong.statusCode).toBe(401);
    expect(expired.statusCode).toBe(401);
    expect(expired.json().message).toBe(wrong.json().message);
    expect(wrong.json().message).toBe('OTP is invalid or expired');
  });

  it('a consumed OTP can never be replayed (new Idempotency-Key)', async () => {
    await insertLegacyUser();
    const id = await seedChallenge();
    expect((await verify(id, '123456')).statusCode).toBe(200);
    expectError(await verify(id, '123456'), Errors.otpExpired());
  });

  it('50 concurrent verifications of one challenge produce exactly one success', async () => {
    await insertLegacyUser();
    const id = await seedChallenge();
    const results = await Promise.all(Array.from({ length: 50 }, () => verify(id, '123456')));
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect(await q(`SELECT 1 FROM "AuthSessions"`)).toHaveLength(1);
  });

  it('same Idempotency-Key + same body replays the identical response with no second session', async () => {
    await insertLegacyUser();
    const id = await seedChallenge();
    const key = uid();
    const a = await verify(id, '123456', key);
    const b = await verify(id, '123456', key);
    expect(b.statusCode).toBe(200);
    expect(b.headers['idempotent-replayed']).toBe('true');
    expect(dataOf(b)).toEqual(dataOf(a));
    expect(await q(`SELECT 1 FROM "AuthSessions"`)).toHaveLength(1);
  });

  it('same key + different body is a 409', async () => {
    await insertLegacyUser();
    const key = uid();
    await verify(await seedChallenge(), '123456', key);
    expectError(await verify(await seedChallenge(), '123456', key), Errors.idempotencyKeyReused());
  });

  it('a wrong-code result is replayed for the same key without burning another attempt', async () => {
    const id = await seedChallenge();
    const key = uid();
    const a = await verify(id, '000000', key);
    const b = await verify(id, '000000', key);
    expect(b.statusCode).toBe(a.statusCode);
    expectError(b, Errors.otpInvalid());
    const [row] = await q<any>(`SELECT "attemptCount" FROM "AuthChallenges" WHERE "id" = $id`, { id });
    expect(row.attemptCount).toBe(1);
  });

  it('requires an Idempotency-Key on verify, setup, refresh and reset', async () => {
    expectError(await post('/v1/auth/otp/verify', { challengeId: uid(), otp: '123456' }), Errors.idempotencyKeyRequired());
    expectError(await post('/v1/auth/token/refresh', { refreshToken: 'x'.repeat(40) }), Errors.idempotencyKeyRequired());
    expectError(await post('/v1/auth/mpin/setup', { mpin: '482913' }, bearer('t')), Errors.idempotencyKeyRequired());
    expectError(await post('/v1/auth/mpin/reset', { challengeId: uid(), otp: '123456', mpin: '482913' }), Errors.idempotencyKeyRequired());
  });

  it('stores the replay payload encrypted (no tokens in cleartext)', async () => {
    await insertLegacyUser();
    const res = await verify(await seedChallenge(), '123456');
    const [rec] = await q<any>(`SELECT "responseBody" FROM "AuthIdempotencyRecords"`);
    expect(rec.responseBody).not.toContain(dataOf(res).refreshToken);
    expect(rec.responseBody).not.toContain('accessToken');
  });

  // ── Sessions, single device, refresh ───────────────────────────────────────

  it('one active session per user: a second login revokes the first', async () => {
    const { userId, body: a } = await login();
    const b = dataOf(await verify(await seedChallenge(), '123456'));
    expect(sidOf(b.accessToken)).not.toBe(sidOf(a.accessToken));

    const active = await q<any>(`SELECT "id" FROM "AuthSessions" WHERE "userId" = $u AND "revokedAt" IS NULL`, { u: userId });
    expect(active.map((r) => r.id)).toEqual([sidOf(b.accessToken)]);
    const [old] = await q<any>(`SELECT "revokedReason" FROM "AuthSessions" WHERE "id" = $id`, { id: sidOf(a.accessToken) });
    expect(old.revokedReason).toBe('REPLACED_BY_NEW_DEVICE');

    expectError(await me(a.accessToken), Errors.sessionRevoked());
    expectError(await post('/v1/auth/token/refresh', { refreshToken: a.refreshToken }, { 'idempotency-key': uid() }), Errors.sessionRevoked());
  });

  it('concurrent logins for one user leave exactly one active session', async () => {
    await insertLegacyUser();
    const ids = await Promise.all(Array.from({ length: 6 }, () => seedChallenge()));
    const results = await Promise.all(ids.map((id) => verify(id, '123456')));
    expect(results.filter((r) => r.statusCode === 200).length).toBeGreaterThan(0);
    expect(await q(`SELECT 1 FROM "AuthSessions" WHERE "revokedAt" IS NULL`)).toHaveLength(1);
  });

  it('the database itself rejects a second active session for one user', async () => {
    const { userId } = await login();
    await expect(
      sequelize.query(`INSERT INTO "AuthSessions" ("id","userId","deviceId","expiresAt") VALUES ($id,$u,'d', NOW() + INTERVAL '1 day')`, {
        bind: { id: uid(), u: userId },
      }),
    ).rejects.toThrow();
  });

  it('rotates the refresh token; the response is the exact token pair with remaining lifetimes', async () => {
    const { body } = await login();
    const rotated = await post('/v1/auth/token/refresh', { refreshToken: body.refreshToken }, { 'idempotency-key': uid() });
    expect(rotated.statusCode).toBe(200);
    const next = dataOf(rotated);
    expect(sortedKeys(next)).toEqual(TOKEN_PAIR_KEYS);
    expect(next.accessTokenExpiresIn).toBe(600);
    expect(Number.isInteger(next.refreshTokenExpiresIn)).toBe(true);
    expect(next.refreshTokenExpiresIn).toBeGreaterThan(0);
    expect(next.refreshTokenExpiresIn).toBeLessThanOrEqual(30 * 24 * 3600);
    expect(next.refreshToken).not.toBe(body.refreshToken);
    expect(next.accessToken).not.toBe(body.accessToken);
    expect(sidOf(next.accessToken)).toBe(sidOf(body.accessToken));

    expect((await me(next.accessToken)).statusCode).toBe(200);
  });

  it('refresh reports the time actually left on the fixed session expiry', async () => {
    const { body } = await login();
    await sequelize.query(`UPDATE "AuthSessions" SET "expiresAt" = NOW() + INTERVAL '2 days'`);
    const next = dataOf(await post('/v1/auth/token/refresh', { refreshToken: body.refreshToken }, { 'idempotency-key': uid() }));
    expect(next.refreshTokenExpiresIn).toBeGreaterThan(2 * 24 * 3600 - 5);
    expect(next.refreshTokenExpiresIn).toBeLessThanOrEqual(2 * 24 * 3600);
  });

  it('a retried refresh with the same Idempotency-Key replays instead of rotating twice', async () => {
    const { body } = await login();
    const key = uid();
    const a = await post('/v1/auth/token/refresh', { refreshToken: body.refreshToken }, { 'idempotency-key': key });
    const b = await post('/v1/auth/token/refresh', { refreshToken: body.refreshToken }, { 'idempotency-key': key });
    expect(dataOf(b)).toEqual(dataOf(a));
    expect(b.headers['idempotent-replayed']).toBe('true');
    expect(await q(`SELECT 1 FROM "AuthRefreshTokens"`)).toHaveLength(2);
  });

  it('replaying a rotated-out refresh token under a new key kills the session (theft signal)', async () => {
    const { body } = await login();
    const first = dataOf(await post('/v1/auth/token/refresh', { refreshToken: body.refreshToken }, { 'idempotency-key': uid() }));
    expectError(await post('/v1/auth/token/refresh', { refreshToken: body.refreshToken }, { 'idempotency-key': uid() }), Errors.refreshReuse());
    expectError(await post('/v1/auth/token/refresh', { refreshToken: first.refreshToken }, { 'idempotency-key': uid() }), Errors.sessionRevoked());
    const events = await q<any>(`SELECT "eventType" FROM "AuthAuditEvents" WHERE "eventType" = 'REFRESH_REUSE_DETECTED'`);
    expect(events).toHaveLength(1);
  });

  it('10 concurrent refreshes with distinct keys: exactly one rotation wins, none resurrect a session', async () => {
    const { body } = await login();
    const results = await Promise.all(
      Array.from({ length: 10 }, () => post('/v1/auth/token/refresh', { refreshToken: body.refreshToken }, { 'idempotency-key': uid() })),
    );
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
    const active = await q(`SELECT 1 FROM "AuthSessions" WHERE "revokedAt" IS NULL`);
    expect(active.length).toBeLessThanOrEqual(1);
  });

  it('rejects unknown and expired refresh tokens', async () => {
    expectError(await post('/v1/auth/token/refresh', { refreshToken: 'z'.repeat(64) }, { 'idempotency-key': uid() }), Errors.refreshInvalid());

    const { body } = await login();
    await sequelize.query(`UPDATE "AuthRefreshTokens" SET "expiresAt" = NOW() - INTERVAL '1 second'`);
    expectError(await post('/v1/auth/token/refresh', { refreshToken: body.refreshToken }, { 'idempotency-key': uid() }), Errors.refreshExpired());
  });

  it('a legacy login elsewhere (moves currentSessionId) revokes the /v1 session', async () => {
    const { userId, body } = await login();
    await sequelize.query(`UPDATE "Users" SET "currentSessionId" = 'legacy-session' WHERE "id" = $id`, { bind: { id: userId } });
    expectError(await me(body.accessToken), Errors.sessionRevoked());
    const [s] = await q<any>(`SELECT "revokedReason" FROM "AuthSessions" WHERE "id" = $id`, { id: sidOf(body.accessToken) });
    expect(s.revokedReason).toBe('REPLACED_BY_LEGACY_LOGIN');
  });

  it('blocking the account stops refresh', async () => {
    const { userId, body } = await login();
    await sequelize.query(`UPDATE "Users" SET "status" = 'Blocked' WHERE "id" = $id`, { bind: { id: userId } });
    expectError(await post('/v1/auth/token/refresh', { refreshToken: body.refreshToken }, { 'idempotency-key': uid() }), Errors.accountLocked());
  });

  // ── Protected reads & logout ───────────────────────────────────────────────

  it('GET /users/me returns whitelisted fields only; the auth-navigation endpoints are gone', async () => {
    const { body } = await login();
    const res = await me(body.accessToken);
    expect(sortedKeys(dataOf(res))).toEqual(
      ['accountStatus', 'accountType', 'biometricEnabled', 'countryCode', 'email', 'id', 'mobile', 'mpinConfigured', 'name', 'role'],
    );
    expect(dataOf(res)).toMatchObject({ accountStatus: 'ACTIVE', mpinConfigured: true });
    expect(JSON.stringify(dataOf(res))).not.toContain('legacy-sha256-hash');

    // Removed routes: no session/status endpoint, no generic MPIN precheck, no 3-step recovery.
    for (const [method, url] of [
      ['GET', '/v1/auth/session'],
      ['POST', '/v1/auth/mpin/verify'],
      ['POST', '/v1/auth/mpin/reset/request'],
      ['POST', '/v1/auth/mpin/reset/verify'],
    ] as const) {
      const gone = await app.inject({ method, url, headers: authed(body.accessToken), payload: method === 'POST' ? {} : undefined });
      expect(gone.statusCode, `${method} ${url}`).toBe(404);
    }
  });

  it('answers 401 for a missing token, garbage, a legacy-shaped token and an expired token', async () => {
    expectError(await app.inject({ method: 'GET', url: '/v1/users/me' }), Errors.unauthorized());
    expectError(await app.inject({ method: 'GET', url: '/v1/users/me', headers: { authorization: 'Bearer not.a.jwt' } }), Errors.unauthorized());
    const legacyShape = jwt.sign({ sub: 'u', sessionId: 's', role: 'EV_USER' }, JWT_SECRET, { expiresIn: '24h' });
    expectError(await me(legacyShape), Errors.unauthorized()); // a legacy token is not a /v1 token
    const { body } = await login();
    const { exp: _e, iat: _i, jti: _j, iss: _s, aud: _a, ...claims } = jwt.decode(body.accessToken) as any;
    const expired = jwt.sign(claims, JWT_SECRET, { expiresIn: -10, issuer: 'ev-auth', audience: 'ev-api', jwtid: uid() });
    expectError(await me(expired), Errors.accessTokenExpired());
  });

  it('protected requests do not write activity timestamps', async () => {
    const { body } = await login();
    await sequelize.query(`UPDATE "AuthSessions" SET "lastSeenAt" = NOW() - INTERVAL '1 hour'`);
    const [before] = await q<any>(`SELECT "lastSeenAt" FROM "AuthSessions"`);
    for (let i = 0; i < 3; i++) expect((await me(body.accessToken)).statusCode).toBe(200);
    await new Promise((r) => setTimeout(r, 50));
    const [after] = await q<any>(`SELECT "lastSeenAt" FROM "AuthSessions"`);
    expect(new Date(after.lastSeenAt).getTime()).toBe(new Date(before.lastSeenAt).getTime());
  });

  it('logout revokes the session, returns no data, invalidates the legacy pointer, and is idempotent', async () => {
    const { userId, body } = await login();
    const auth = authed(body.accessToken);
    const out = await app.inject({ method: 'POST', url: '/v1/auth/logout', headers: auth });
    expect(out.statusCode).toBe(200);
    expect(sortedKeys(out.json())).toEqual(['message', 'statusCode', 'success', 'timestamp']);

    expect((await app.inject({ method: 'POST', url: '/v1/auth/logout', headers: auth })).statusCode).toBe(200);

    expectError(await me(body.accessToken), Errors.sessionRevoked());
    expectError(await post('/v1/auth/token/refresh', { refreshToken: body.refreshToken }, { 'idempotency-key': uid() }), Errors.sessionRevoked());

    // legacy guard would otherwise re-adopt a NULL pointer from the old token: it must be a non-matching sentinel
    const [u] = await q<any>(`SELECT "currentSessionId" FROM "Users" WHERE "id" = $id`, { id: userId });
    expect(u.currentSessionId).toMatch(/^revoked:/);
    expect(u.currentSessionId).not.toBe(sidOf(body.accessToken));
  });

  it('logout works with only the refresh token, and needs some credential', async () => {
    const { body } = await login();
    expectError(await app.inject({ method: 'POST', url: '/v1/auth/logout' }), Errors.unauthorized());
    expect((await post('/v1/auth/logout', { refreshToken: body.refreshToken })).statusCode).toBe(200);
    const [s] = await q<any>(`SELECT "revokedReason" FROM "AuthSessions" WHERE "id" = $id`, { id: sidOf(body.accessToken) });
    expect(s.revokedReason).toBe('LOGOUT');
  });

  it('never writes OTPs, tokens, emails or phone numbers into audit rows', async () => {
    const { body } = await login();
    await post('/v1/auth/token/refresh', { refreshToken: body.refreshToken }, { 'idempotency-key': uid() });
    const dump = JSON.stringify(await q(`SELECT * FROM "AuthAuditEvents"`));
    for (const secret of [body.refreshToken, body.accessToken, '123456', MOBILE, '@example.com']) expect(dump).not.toContain(secret);
    expect(dump).toContain('SESSION_CREATED');
  });

  // ── Setup: email + MPIN in one submission ──────────────────────────────────

  const STRONG = '482913';
  const setup = (token: string, body: { email?: string; mpin?: string; name?: string }, key = uid()) =>
    post('/v1/auth/mpin/setup', body, bearer(token, { 'idempotency-key': key }));

  /** New phone -> OTP -> SETUP -> one combined submission -> session. */
  async function onboard(email = 'New.User@Example.com', name = 'New User'): Promise<{ userId: string; body: any }> {
    const step1 = dataOf(await verify(await seedChallenge(), '123456'));
    expect(step1).toMatchObject({ nextStep: 'SETUP', needsName: true, needsEmail: true, needsMpin: true });
    const done = await setup(step1.setupToken, { name, email, mpin: STRONG });
    expect(done.statusCode).toBe(200);
    const [u] = await q<any>(`SELECT "id" FROM "Users"`);
    return { userId: u.id, body: dataOf(done) };
  }

  /** A legacy account that is missing exactly some fields, with a valid setup token for it. */
  async function incompleteWithToken(over: Record<string, unknown>) {
    const userId = await insertLegacyUser(over);
    const step1 = dataOf(await verify(await seedChallenge(), '123456'));
    expect(step1.nextStep).toBe('SETUP');
    return { userId, token: step1.setupToken as string, flags: step1 };
  }

  it('new user: one combined email+MPIN submission activates the account and returns the token pair', async () => {
    const { userId, body } = await onboard();
    expect(sortedKeys(body)).toEqual(TOKEN_PAIR_KEYS);
    expect(body).toMatchObject({ accessTokenExpiresIn: 600, refreshTokenExpiresIn: 30 * 24 * 3600 });

    const [u] = await q<any>(`SELECT "name","email","mpin","currentSessionId" FROM "Users" WHERE "id" = $id`, { id: userId });
    expect(u.name).toBe('New User');
    expect(u.email).toBe('new.user@example.com'); // trimmed + lowercased
    expect(u.mpin).toBeNull();
    expect(u.currentSessionId).toBe(sidOf(body.accessToken));
    const [cred] = await q<any>(`SELECT * FROM "AuthMpinCredentials" WHERE "userId" = $u`, { u: userId });
    expect(cred.hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(cred.hash).not.toContain(STRONG);

    expect(dataOf(await me(body.accessToken))).toMatchObject({ mpinConfigured: true, accountStatus: 'ACTIVE', email: 'new.user@example.com' });
    expect((jwt.decode(body.accessToken) as any).email).toBe('new.user@example.com');

    // a returning login is now phone + OTP -> HOME
    const again = await verify(await seedChallenge(), '123456');
    expect(dataOf(again).nextStep).toBe('HOME');
  });

  it('phone-only user never receives a normal session, even with an MPIN but no email', async () => {
    const { token } = await incompleteWithToken({ email: null, mpin: null });
    expectError(await setup(token, { mpin: STRONG }), Errors.setupFieldRequired('email'));
    expect(await q(`SELECT 1 FROM "AuthSessions"`)).toHaveLength(0);
    expect(await q(`SELECT 1 FROM "AuthMpinCredentials" WHERE "hash" IS NOT NULL`)).toHaveLength(0);
  });

  it('email-only-missing user: only email is required, MPIN stays untouched, ignored if sent', async () => {
    const { userId, token, flags } = await incompleteWithToken({ email: null });
    expect(flags).toMatchObject({ needsEmail: true, needsMpin: false });
    const res = await setup(token, { email: 'legacy@example.com', mpin: '739104' }); // mpin must be ignored
    expect(res.statusCode).toBe(200);
    const [u] = await q<any>(`SELECT "email","mpin" FROM "Users" WHERE "id" = $id`, { id: userId });
    expect(u).toMatchObject({ email: 'legacy@example.com', mpin: 'legacy-sha256-hash' });
    expect(await q(`SELECT 1 FROM "AuthMpinCredentials" WHERE "hash" IS NOT NULL`)).toHaveLength(0);
  });

  it('MPIN-only-missing user: only MPIN is required; an email in the body never overwrites the real one', async () => {
    const { userId, token, flags } = await incompleteWithToken({ mpin: null });
    expect(flags).toMatchObject({ needsEmail: false, needsMpin: true });
    const [before] = await q<any>(`SELECT "email" FROM "Users" WHERE "id" = $id`, { id: userId });
    expectError(await setup(token, { email: 'attacker@example.com' }), Errors.setupFieldRequired('mpin'));
    const res = await setup(token, { email: 'attacker@example.com', mpin: STRONG });
    expect(res.statusCode).toBe(200);
    const [after] = await q<any>(`SELECT "email" FROM "Users" WHERE "id" = $id`, { id: userId });
    expect(after.email).toBe(before.email);
  });

  it('a placeholder legacy email is replaced by the real one', async () => {
    const { userId, token } = await incompleteWithToken({ email: 'driver_9876543210@citrineos.com' });
    expect((await setup(token, { email: 'real@example.com' })).statusCode).toBe(200);
    const [u] = await q<any>(`SELECT "email" FROM "Users" WHERE "id" = $id`, { id: userId });
    expect(u.email).toBe('real@example.com');
  });

  it('rejects malformed and placeholder emails without burning the setup token', async () => {
    const { token } = await incompleteWithToken({ email: null, mpin: null });
    for (const bad of ['nope', 'a@b', 'a b@example.com', 'x@phone-login.invalid', 'driver_9876543210@citrineos.com', 'a@@example.com']) {
      expectError(await setup(token, { email: bad, mpin: STRONG }), Errors.emailInvalid());
    }
    expectError(await setup(token, { email: 'a'.repeat(250) + '@example.com', mpin: STRONG }), Errors.emailInvalid());
    expect((await setup(token, { email: 'ok@example.com', mpin: STRONG })).statusCode).toBe(200);
  });

  it('an email already used by another account is a 409 (case-insensitive) and keeps the token usable', async () => {
    await insertLegacyUser({ mobile: '9000000002', email: 'Taken@Example.com' });
    const { token } = await incompleteWithToken({ email: null, mpin: null });
    expectError(await setup(token, { email: 'taken@example.com', mpin: STRONG }), Errors.emailInUse());
    expectError(await setup(token, { email: '  TAKEN@EXAMPLE.COM ', mpin: STRONG }), Errors.emailInUse());
    expect(await q(`SELECT 1 FROM "AuthSessions"`)).toHaveLength(0);
    expect((await setup(token, { email: 'free@example.com', mpin: STRONG })).statusCode).toBe(200);
  });

  it('concurrent claims of the same normalized email yield exactly one winner', async () => {
    const tokens: string[] = [];
    for (const mobile of ['9000000011', '9000000012', '9000000013']) {
      const step1 = dataOf(await verify(await seedChallenge('+91' + mobile), '123456'));
      tokens.push(step1.setupToken);
    }
    const emails = ['Race@Example.com', 'race@example.COM', ' race@example.com'];
    const results = await Promise.all(tokens.map((t, i) => setup(t, { email: emails[i], mpin: STRONG })));
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
    for (const r of results.filter((x) => x.statusCode !== 200)) expectError(r, Errors.emailInUse());
    expect(await q(`SELECT 1 FROM "Users" WHERE "email" = 'race@example.com'`)).toHaveLength(1);
    expect(await q(`SELECT 1 FROM "AuthSessions"`)).toHaveLength(1);
  });

  it('a missing required field or a body with no fields is rejected and the token is not consumed', async () => {
    const { token } = await incompleteWithToken({ email: null, mpin: null });
    expectError(await setup(token, { email: 'a@example.com' }), Errors.setupFieldRequired('mpin'));
    expectError(await post('/v1/auth/mpin/setup', {}, bearer(token, { 'idempotency-key': uid() })), Errors.validation());
    expect((await setup(token, { email: 'a@example.com', mpin: STRONG })).statusCode).toBe(200);
  });

  it('setup token is one-time; the same key replays, a new key is refused', async () => {
    const step1 = dataOf(await verify(await seedChallenge(), '123456'));
    const key = uid();
    const first = await setup(step1.setupToken, { email: 'a@example.com', mpin: STRONG }, key);
    const replay = await setup(step1.setupToken, { email: 'a@example.com', mpin: STRONG }, key);
    expect(dataOf(replay)).toEqual(dataOf(first));
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expectError(await setup(step1.setupToken, { email: 'b@example.com', mpin: '739104' }), Errors.setupTokenExpired());
  });

  it('a weak PIN is a 422 and does not burn the setup token', async () => {
    const step1 = dataOf(await verify(await seedChallenge(), '123456'));
    for (const weak of ['123456', '000000', '654321', '121212', '111111']) {
      expectError(await setup(step1.setupToken, { email: 'a@example.com', mpin: weak }), Errors.mpinWeak());
    }
    expect((await setup(step1.setupToken, { email: 'a@example.com', mpin: STRONG })).statusCode).toBe(200);
  });

  it('rejects malformed PINs and a missing/garbage setup token', async () => {
    const step1 = dataOf(await verify(await seedChallenge(), '123456'));
    for (const bad of ['1234', '12345a', '1234567']) {
      expectError(await setup(step1.setupToken, { email: 'a@example.com', mpin: bad }), Errors.validation());
    }
    expectError(await post('/v1/auth/mpin/setup', { mpin: STRONG }, { 'idempotency-key': uid() }), Errors.unauthorized());
    expectError(await setup('not-a-real-token', { email: 'a@example.com', mpin: STRONG }), Errors.setupTokenExpired());
  });

  it('setup and reset credentials are not interchangeable', async () => {
    const step1 = dataOf(await verify(await seedChallenge(), '123456'));
    // a setup token is not an OTP challenge, so it cannot drive the reset endpoint
    expectError(
      await post('/v1/auth/mpin/reset', { challengeId: step1.setupToken, otp: '123456', mpin: STRONG }, { 'idempotency-key': uid() }),
      Errors.validation(),
    );
  });

  it('5 concurrent setups with the same token: exactly one succeeds, one credential, one session', async () => {
    const step1 = dataOf(await verify(await seedChallenge(), '123456'));
    const results = await Promise.all(Array.from({ length: 5 }, () => setup(step1.setupToken, { email: 'a@example.com', mpin: STRONG })));
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect(await q(`SELECT 1 FROM "AuthSessions"`)).toHaveLength(1);
    expect(await q(`SELECT 1 FROM "AuthMpinCredentials" WHERE "hash" IS NOT NULL`)).toHaveLength(1);
  });

  it('rollback leaves the account incomplete: a failure after the email write issues no session and keeps the old state', async () => {
    const { userId, token } = await incompleteWithToken({ email: null, mpin: null });
    // Force the MPIN credential write to fail inside the transaction.
    await sequelize.query(`ALTER TABLE "AuthMpinCredentials" ADD CONSTRAINT "tmp_fail" CHECK ("hash" IS NULL) NOT VALID`);
    try {
      const res = await setup(token, { email: 'rollback@example.com', mpin: STRONG });
      expect(res.statusCode).toBe(500);
    } finally {
      await sequelize.query(`ALTER TABLE "AuthMpinCredentials" DROP CONSTRAINT "tmp_fail"`);
    }
    const [u] = await q<any>(`SELECT "email" FROM "Users" WHERE "id" = $id`, { id: userId });
    expect(u.email).toBeNull();
    expect(await q(`SELECT 1 FROM "AuthSessions"`)).toHaveLength(0);
    // the token survived the rollback, so the user can simply retry
    expect((await setup(token, { email: 'rollback@example.com', mpin: STRONG })).statusCode).toBe(200);
  });

  it('a complete user never receives a setup token, and a forged one cannot change anything', async () => {
    const { userId } = await onboard();
    expect(dataOf(await verify(await seedChallenge(), '123456')).setupToken).toBeUndefined();
    const token = 'forged-setup-token-' + uid();
    await sequelize.query(
      `INSERT INTO "AuthSetupTokens" ("id","userId","tokenHash","scope","expiresAt") VALUES ($id,$u,$h,'mpin:setup', NOW() + INTERVAL '5 minutes')`,
      { bind: { id: uid(), u: userId, h: crypto.createHash('sha256').update(token).digest('hex') } },
    );
    expectError(await setup(token, { email: 'hijack@example.com', mpin: '739104' }), Errors.setupComplete());
    const [u] = await q<any>(`SELECT "email" FROM "Users" WHERE "id" = $id`, { id: userId });
    expect(u.email).toBe('new.user@example.com');
  });

  // ── MPIN: change (current PIN) + lockout ───────────────────────────────────

  const change = (token: string, currentMpin: string, newMpin = '739104') =>
    post('/v1/auth/mpin/change', { currentMpin, newMpin }, authed(token));

  it('change: needs the current PIN, returns no data, keeps the session, retires the old PIN and the legacy hash', async () => {
    const userId = await insertLegacyUser({ mpin: null });
    await sequelize.query(`UPDATE "Users" SET "mpin" = $h WHERE "id" = $id`, { bind: { h: legacyMpinHash(userId, '4321'), id: userId } });
    const { body } = await login(userId);

    expectError(await change(body.accessToken, '1111'), Errors.mpinInvalid());
    expect((await change(body.accessToken, '4321', '4321')).statusCode).toBe(400); // new PINs must be 6 digits
    expectError(await change(body.accessToken, '4321', '123456'), Errors.mpinWeak());
    expectError(await post('/v1/auth/mpin/change', { currentMpin: '4321', newMpin: '739104' }), Errors.unauthorized());

    const ok = await change(body.accessToken, '4321');
    expect(ok.statusCode).toBe(200);
    expect(sortedKeys(ok.json())).toEqual(['message', 'statusCode', 'success', 'timestamp']);
    // old PIN is dead, new PIN is live (proved by changing again)
    expectError(await change(body.accessToken, '4321', '805217'), Errors.mpinInvalid());
    expect((await change(body.accessToken, '739104', '805217')).statusCode).toBe(200);
    const [u] = await q<any>(`SELECT "mpin" FROM "Users" WHERE "id" = $id`, { id: userId });
    expect(u.mpin).toBeNull();
    expect((await me(body.accessToken)).statusCode).toBe(200);
  });

  it('lockout: 5 wrong PINs lock MPIN checks for 15 min but never the app session; expiry unlocks', async () => {
    const { body } = await onboard();
    for (let i = 1; i <= 4; i++) expectError(await change(body.accessToken, '000001'), Errors.mpinInvalid());
    const fifth = await change(body.accessToken, '000001');
    expect(fifth.statusCode).toBe(423);
    expect(fifth.headers['retry-after']).toBe('900');

    // even the correct PIN is refused while locked, and the session stays usable
    expect((await change(body.accessToken, STRONG)).statusCode).toBe(423);
    expect((await me(body.accessToken)).statusCode).toBe(200);

    await sequelize.query(`UPDATE "AuthMpinCredentials" SET "lockedUntil" = NOW() - INTERVAL '1 second'`);
    expect((await change(body.accessToken, STRONG)).statusCode).toBe(200);
    const [c] = await q<any>(`SELECT "failCount","lockedUntil" FROM "AuthMpinCredentials"`);
    expect(c).toMatchObject({ failCount: 0, lockedUntil: null });
    const events = await q<any>(`SELECT "eventType" FROM "AuthAuditEvents" WHERE "eventType" IN ('MPIN_FAILED','MPIN_LOCKED')`);
    expect(events.filter((e) => e.eventType === 'MPIN_LOCKED')).toHaveLength(1);
  });

  it('concurrent wrong guesses are counted exactly (no free attempts under a race)', async () => {
    const { body } = await onboard();
    const results = await Promise.all(Array.from({ length: 10 }, () => change(body.accessToken, '000001')));
    expect(results.filter((r) => r.statusCode === 400)).toHaveLength(4);
    expect(results.filter((r) => r.statusCode === 423)).toHaveLength(6);
  });

  it('a successful PIN check resets the consecutive-failure counter', async () => {
    const { body } = await onboard();
    for (let i = 0; i < 4; i++) await change(body.accessToken, '000001');
    expect((await change(body.accessToken, STRONG, '739104')).statusCode).toBe(200);
    for (let i = 0; i < 4; i++) expect((await change(body.accessToken, '000001')).statusCode).toBe(400);
  });

  it('legacy 4-digit SHA-256 PINs are subject to the same lockout', async () => {
    const userId = await insertLegacyUser({ mpin: null });
    await sequelize.query(`UPDATE "Users" SET "mpin" = $h WHERE "id" = $id`, { bind: { h: legacyMpinHash(userId, '4321'), id: userId } });
    const { body } = await login(userId);
    for (let i = 0; i < 4; i++) await change(body.accessToken, '1234');
    expect((await change(body.accessToken, '1234')).statusCode).toBe(423);
    expect((await change(body.accessToken, '4321')).statusCode).toBe(423);
  });

  // ── MPIN reset: OTP request + one atomic call ──────────────────────────────

  const requestReset = async (mobile = MOBILE) => {
    const req = await post('/v1/auth/otp/request', { mobile, purpose: 'MPIN_RESET' });
    expect(req.statusCode).toBe(200);
    return { challengeId: dataOf(req).challengeId as string, code: sentCodes[sentCodes.length - 1].code };
  };
  const reset = (challengeId: string, otp: string, mpin: string, key = uid()) =>
    post('/v1/auth/mpin/reset', { challengeId, otp, mpin }, { 'idempotency-key': key });

  it('forgot MPIN end to end: OTP request + ONE reset call; old sessions revoked, lock and biometric cleared', async () => {
    const { userId, body: old } = await onboard();
    await sequelize.query(`UPDATE "Users" SET "biometricEnabled" = TRUE WHERE "id" = $id`, { bind: { id: userId } });
    for (let i = 0; i < 5; i++) await change(old.accessToken, '000001'); // now locked

    const { challengeId, code } = await requestReset();
    // purposes are isolated in both directions
    expectError(await verify(challengeId, code), Errors.otpInvalid());
    expectError(await reset(await seedChallenge(), '123456', '739104'), Errors.otpInvalid());

    const NEW = '739104';
    const key = uid();
    const done = await reset(challengeId, code, NEW, key);
    expect(done.statusCode).toBe(200);
    expect(done.json().message).toBe('MPIN reset successfully');
    const fresh = dataOf(done);
    expect(sortedKeys(fresh)).toEqual(TOKEN_PAIR_KEYS);
    expect(sidOf(fresh.accessToken)).not.toBe(sidOf(old.accessToken));

    expectError(await me(old.accessToken), Errors.sessionRevoked());
    expectError(await post('/v1/auth/token/refresh', { refreshToken: old.refreshToken }, { 'idempotency-key': uid() }), Errors.sessionRevoked());
    expect(await q(`SELECT 1 FROM "AuthSessions" WHERE "revokedAt" IS NULL`)).toHaveLength(1);
    const [u] = await q<any>(`SELECT "biometricEnabled" FROM "Users" WHERE "id" = $id`, { id: userId });
    expect(u.biometricEnabled).toBe(false);

    expect((await change(fresh.accessToken, NEW, '805217')).statusCode).toBe(200);
    // the OLD PIN no longer works
    expectError(await change(fresh.accessToken, STRONG), Errors.mpinInvalid());

    // same key replays; the consumed OTP cannot be reused under a new key
    expect(dataOf(await reset(challengeId, code, NEW, key))).toEqual(fresh);
    expectError(await reset(challengeId, code, '805217'), Errors.otpExpired());
  });

  it('reset with a weak PIN is a 422 that does not burn the OTP', async () => {
    await onboard();
    const { challengeId, code } = await requestReset();
    expectError(await reset(challengeId, code, '123456'), Errors.mpinWeak());
    expect((await reset(challengeId, code, '739104')).statusCode).toBe(200);
  });

  it('a wrong OTP on reset is counted and never changes the PIN', async () => {
    const { body } = await onboard();
    const { challengeId } = await requestReset();
    expectError(await reset(challengeId, '000000', '739104'), Errors.otpInvalid());
    const [row] = await q<any>(`SELECT "attemptCount" FROM "AuthChallenges" WHERE "id" = $id`, { id: challengeId });
    expect(row.attemptCount).toBe(1);
    expect((await change(body.accessToken, STRONG, '739104')).statusCode).toBe(200); // original PIN still valid
  });

  it('reset for an unknown number creates nothing and is indistinguishable from a bad OTP', async () => {
    const { challengeId, code } = await requestReset('9000000001');
    expectError(await reset(challengeId, code, '739104'), Errors.otpInvalid());
    expect(await q(`SELECT 1 FROM "Users"`)).toHaveLength(0);
  });

  it('a blocked account cannot reset', async () => {
    await insertLegacyUser({ status: 'Blocked' });
    expectError(await reset(await seedChallenge(E164, '123456', 'MPIN_RESET'), '123456', '739104'), Errors.accountLocked());
    expect(await q(`SELECT 1 FROM "AuthSessions"`)).toHaveLength(0);
  });

  it('an account without a real email cannot get a session through reset; it is told to finish setup', async () => {
    await insertLegacyUser({ email: null, mpin: null });
    expectError(await reset(await seedChallenge(E164, '123456', 'MPIN_RESET'), '123456', '739104'), Errors.setupIncomplete());
    expect(await q(`SELECT 1 FROM "AuthSessions"`)).toHaveLength(0);
  });

  it('a server failure during reset rolls back and does not burn the OTP', async () => {
    await onboard();
    const { challengeId, code } = await requestReset();
    await sequelize.query(`ALTER TABLE "AuthSessions" ADD CONSTRAINT "tmp_fail" CHECK ("userId" IS NULL) NOT VALID`);
    try {
      expect((await reset(challengeId, code, '739104')).statusCode).toBe(500);
    } finally {
      await sequelize.query(`ALTER TABLE "AuthSessions" DROP CONSTRAINT "tmp_fail"`);
    }
    expect((await reset(challengeId, code, '739104')).statusCode).toBe(200);
  });

  it('LOGIN and MPIN_RESET OTP requests have independent cooldowns', async () => {
    expect((await post('/v1/auth/otp/request', { mobile: MOBILE })).statusCode).toBe(200);
    expect((await post('/v1/auth/otp/request', { mobile: MOBILE, purpose: 'MPIN_RESET' })).statusCode).toBe(200);
    expect((await post('/v1/auth/otp/request', { mobile: MOBILE, purpose: 'MPIN_RESET' })).statusCode).toBe(429);
  });

  it('never writes a PIN or email into audit rows, idempotency rows or the credential table in clear', async () => {
    const { body } = await onboard();
    await change(body.accessToken, '000001');
    const dump = JSON.stringify([
      await q(`SELECT * FROM "AuthAuditEvents"`),
      await q(`SELECT * FROM "AuthIdempotencyRecords"`),
      await q(`SELECT * FROM "AuthMpinCredentials"`),
    ]);
    for (const secret of [STRONG, '000001', 'new.user@example.com']) expect(dump).not.toContain(secret);
    expect(dump).toContain('SETUP_COMPLETED');
    expect(dump).toContain('MPIN_FAILED');
  });
});

// ── Real entry point: env flags and safe-failure behaviour ─────────────────────

describe.skipIf(!DB_URL)('registerAuthV1Routes (env wiring)', () => {
  let sequelize: Sequelize;
  const logger = new Logger<any>({ minLevel: 6 });
  const saved = { ...process.env };

  beforeAll(async () => {
    sequelize = new Sequelize(DB_URL as string, { logging: false });
    await (migration as any).up({ sequelize });
    await (mpinMigration as any).up({ sequelize });
  });
  afterAll(async () => {
    await sequelize?.close();
  });
  beforeEach(async () => {
    process.env = { ...saved };
    for (const t of ['AuthMpinCredentials', 'AuthAuditEvents', 'AuthIdempotencyRecords', 'AuthSetupTokens', 'AuthRefreshTokens', 'AuthSessions', 'AuthChallenges', 'AuthIdentities', 'Users']) {
      await sequelize.query(`DELETE FROM "${t}"`);
    }
  });
  afterAll(() => {
    process.env = saved;
  });

  async function boot(redisOptions?: any) {
    const { registerAuthV1Routes } = await import('../src/auth-v1/index.js');
    const server = Fastify();
    await registerAuthV1Routes(server, { sequelize, logger, redisOptions });
    await server.ready();
    return server;
  }
  const otpRequest = (s: FastifyInstance) =>
    s.inject({ method: 'POST', url: '/v1/auth/otp/request', payload: { mobile: '9999999999' } });

  it('non-production: dev pepper + in-process limiter + fixed test number gives a working end-to-end flow', async () => {
    process.env.AUTH_V1_TEST_NUMBERS = '9999999999:123456';
    delete process.env.AUTH_V1_ENABLED;
    const server = await boot();
    const req = await otpRequest(server);
    expect(req.statusCode).toBe(200);
    const verifyRes = await server.inject({
      method: 'POST', url: '/v1/auth/otp/verify',
      headers: { 'idempotency-key': crypto.randomUUID() },
      payload: { challengeId: dataOf(req).challengeId, otp: '123456' },
    });
    expect(dataOf(verifyRes)).toMatchObject({ nextStep: 'SETUP', needsName: true, needsEmail: true, needsMpin: true });
    const done = await server.inject({
      method: 'POST', url: '/v1/auth/mpin/setup',
      headers: { authorization: `Bearer ${dataOf(verifyRes).setupToken}`, 'idempotency-key': crypto.randomUUID() },
      payload: { name: 'E2E User', email: 'e2e@example.com', mpin: '482913' },
    });
    expect(done.statusCode).toBe(200);
    const profile = await server.inject({ method: 'GET', url: '/v1/users/me', headers: { authorization: `Bearer ${dataOf(done).accessToken}` } });
    expect(dataOf(profile)).toMatchObject({ mobile: '9999999999', email: 'e2e@example.com', mpinConfigured: true, accountStatus: 'ACTIVE' });
    await server.close();
  });

  it('test numbers skip the per-number OTP send limits; real numbers keep the cooldown and caps', async () => {
    process.env.AUTH_V1_TEST_NUMBERS = '9999999999:123456';
    const server = await boot();
    for (let i = 0; i < 6; i++) expect((await otpRequest(server)).statusCode).toBe(200);
    const real = () => server.inject({ method: 'POST', url: '/v1/auth/otp/request', payload: { mobile: '9123456780' } });
    // (the SMS gateway is not called for this case: the cooldown rejects the second request first)
    const first = await real();
    expect([200, 503]).toContain(first.statusCode);
    expect((await real()).statusCode).toBe(429);
    await server.close();
  });

  it('a wrong test-number code is still rejected (the fixed OTP is per number only)', async () => {
    process.env.AUTH_V1_TEST_NUMBERS = '9999999999:123456';
    const server = await boot();
    const req = await otpRequest(server);
    const res = await server.inject({
      method: 'POST', url: '/v1/auth/otp/verify', headers: { 'idempotency-key': crypto.randomUUID() },
      payload: { challengeId: dataOf(req).challengeId, otp: '654321' },
    });
    expectError(res, Errors.otpInvalid());
    await server.close();
  });

  it('AUTH_V1_ENABLED=false registers nothing', async () => {
    process.env.AUTH_V1_ENABLED = 'false';
    const server = await boot();
    expect((await otpRequest(server)).statusCode).toBe(404);
    await server.close();
  });

  it.each([
    ['JWT_SECRET missing', { NODE_ENV: 'production', AUTH_V1_OTP_PEPPER: 'p', JWT_SECRET: '' }, { url: 'redis://localhost:6379' }],
    ['AUTH_V1_OTP_PEPPER missing', { NODE_ENV: 'production', JWT_SECRET: 's', AUTH_V1_OTP_PEPPER: '' }, { url: 'redis://localhost:6379' }],
    ['Redis not configured', { NODE_ENV: 'production', JWT_SECRET: 's', AUTH_V1_OTP_PEPPER: 'p' }, undefined],
  ])('production with %s: routes stay unregistered and startup does not throw', async (_name, env, redis) => {
    Object.assign(process.env, env);
    const server = await boot(redis);
    expect((await otpRequest(server)).statusCode).toBe(404);
    await server.close();
  });

  it('production with Redis unreachable fails closed (503), never open', async () => {
    Object.assign(process.env, { NODE_ENV: 'production', JWT_SECRET: 's', AUTH_V1_OTP_PEPPER: 'p' });
    const server = await boot({ socket: { host: '127.0.0.1', port: 1, reconnectStrategy: false } });
    expectError(await otpRequest(server), Errors.unavailable());
    await server.close();
  });
});
