// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { Sequelize, Transaction } from 'sequelize';
import { QueryTypes } from 'sequelize';
import type { ILogObj, Logger } from 'tslog';
import {
  JWT_SECRET,
  OIDCAuthProvider,
} from '../../../../util/authorization/provider/OIDCAuthProvider.js';
import { sendOtp } from '../../../../util/email/sendEmail.js';
import { AUTH_V1, BLOCKED_STATUSES } from './constants.js';
import {
  generateOpaqueToken,
  generateOtp,
  otpVerifier,
  pseudonymize,
  safeEqualHex,
  sha256Hex,
} from './crypto.js';
import { isRealEmail, normalizeEmail } from './email.js';
import { AuthError, Errors } from './errors.js';
import { assertAcceptableNewMpin, hashMpin, legacyMpinMatches, verifyMpinHash } from './mpin.js';
import { legacyMobileForms, normalizeIndianMobile } from './phone.js';
import type { NormalizedMobile } from './phone.js';
import type { AuthRateLimiter, RateLimitRule } from './rateLimiter.js';
import type { SmsProvider } from './smsProvider.js';

export interface RequestMeta {
  requestId: string;
  ip: string;
}

/** Fields of every response that carries a token pair. Durations are integer seconds from issuance. */
export interface TokenPairResponse {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresIn: number;
  refreshTokenExpiresIn: number;
}

export interface HomeResponse extends TokenPairResponse {
  nextStep: 'HOME';
}

export interface SetupRequiredResponse {
  nextStep: 'SETUP';
  setupToken: string;
  needsName: boolean;
  needsEmail: boolean;
  needsMpin: boolean;
}

export interface AuthContext {
  userId: string;
  sessionId: string;
  sessionCreatedAt: Date;
  sessionExpiresAt: Date;
  user: UserRow;
}

interface UserRow {
  id: string;
  name: string | null;
  email: string | null;
  mobile: string | null;
  role: string | null;
  status: string | null;
  tenantId: number | null;
  /** Legacy SHA-256 PIN hash; verify-only. */
  mpin: string | null;
  /** True when either the legacy PIN or an Argon2id credential exists. */
  mpinSet: boolean;
  currentSessionId: string | null;
}

export interface AuthV1Deps {
  sequelize: Sequelize;
  limiter: AuthRateLimiter;
  sms: SmsProvider;
  pepper: string;
  logger: Logger<ILogObj>;
  /** national number -> fixed OTP. Never sends an SMS. Empty unless explicitly configured. */
  testNumbers: ReadonlyMap<string, string>;
}

type Outcome<T> = { ok: true; value: T } | { ok: false; error: AuthError };

interface AuditFields {
  userId?: string;
  sessionId?: string;
  requestId?: string;
  reasonCode?: string;
}
/** Events raised inside a transaction; written only after it ends (never on a second connection). */
type AuditBuffer = Array<[string, AuditFields]>;

const USER_COLUMNS = `u."id", u."name", u."email", u."mobile", u."role", u."status", u."tenantId", u."mpin", u."currentSessionId",
  (u."mpin" IS NOT NULL OR EXISTS (SELECT 1 FROM "AuthMpinCredentials" c WHERE c."userId" = u."id" AND c."hash" IS NOT NULL)) AS "mpinSet"`;

export function isBlockedStatus(status: string | null | undefined): boolean {
  return BLOCKED_STATUSES.has(String(status ?? '').toLowerCase());
}

export type AccountState = 'PENDING_SETUP' | 'ACTIVE' | 'LOCKED' | 'DISABLED';

/**
 * The single completeness rule: a real email AND an MPIN AND an allowed account.
 * Derived from canonical columns on every read, never stored, so it cannot drift.
 */
export function accountStatusOf(user: Pick<UserRow, 'status' | 'mpinSet' | 'email' | 'name'>): AccountState {
  const status = String(user.status ?? '').toLowerCase();
  if (status === 'blocked' || status === 'suspended') return 'LOCKED';
  if (isBlockedStatus(user.status)) return 'DISABLED';
  const hasName = Boolean(user.name && user.name.trim() !== '');
  return hasName && isRealEmail(user.email) && user.mpinSet ? 'ACTIVE' : 'PENDING_SETUP';
}

/** A token-pair response has no `nextStep`: that field belongs to OTP verification only. */
function tokenPairOf({ accessToken, refreshToken, accessTokenExpiresIn, refreshTokenExpiresIn }: HomeResponse): TokenPairResponse {
  return { accessToken, refreshToken, accessTokenExpiresIn, refreshTokenExpiresIn };
}

export class AuthV1Service {
  constructor(private readonly deps: AuthV1Deps) {}

  private get sequelize() {
    return this.deps.sequelize;
  }

  private query<T extends object>(sql: string, bind: Record<string, unknown>, transaction?: Transaction): Promise<T[]> {
    return this.sequelize.query<T>(sql, { bind, type: QueryTypes.SELECT, transaction });
  }

  private async exec(sql: string, bind: Record<string, unknown>, transaction?: Transaction): Promise<void> {
    await this.sequelize.query(sql, { bind, transaction });
  }

  private hashed(value: string): string {
    return pseudonymize(this.deps.pepper, value);
  }

  // ── OTP request ──────────────────────────────────────────────────────────────

  /** `purpose` LOGIN (default) or MPIN_RESET. Same generic response either way: no enumeration. */
  async requestOtp(input: { mobile: string; purpose?: 'LOGIN' | 'MPIN_RESET' }, meta: RequestMeta) {
    const mobile = normalizeIndianMobile(input.mobile);
    if (!mobile) throw new AuthError('AUTH_VALIDATION_FAILED', 400, 'Please enter a valid mobile number');
    const purpose = input.purpose ?? 'LOGIN';

    const phoneKey = this.hashed(mobile.e164);
    // A configured test number (AUTH_V1_TEST_NUMBERS) sends no SMS, so the per-number cooldown and
    // send caps are skipped for it to let QA rerun flows. IP/device caps still apply to everyone.
    const testCode = this.deps.testNumbers.get(mobile.national);
    if (!testCode) {
      await this.deps.limiter.cooldown(`rl:otp:cooldown:${purpose}:${phoneKey}`, AUTH_V1.OTP_RESEND_COOLDOWN_SECONDS);
    }

    const rules: RateLimitRule[] = [
      ...(testCode
        ? []
        : AUTH_V1.RATE_LIMITS.otpRequestPhone.map((r, i) => ({ ...r, key: `rl:otp:send:phone:${i}:${phoneKey}` }))),
      ...AUTH_V1.RATE_LIMITS.otpRequestIp.map((r, i) => ({ ...r, key: `rl:otp:send:ip:${i}:${this.hashed(meta.ip)}` })),
    ];
    await this.deps.limiter.enforce(rules);

    const challengeId = crypto.randomUUID();
    const code = testCode ?? generateOtp();

    // Newest challenge wins: explicitly supersede any pending one so an old code can never verify.
    await this.sequelize.transaction(async (t) => {
      await this.exec(
        `UPDATE "AuthChallenges" SET "supersededAt" = NOW()
          WHERE "destinationNormalized" = $dest AND "purpose" = $purpose
            AND "consumedAt" IS NULL AND "supersededAt" IS NULL AND "invalidatedAt" IS NULL`,
        { dest: mobile.e164, purpose },
        t,
      );
      await this.exec(
        `INSERT INTO "AuthChallenges"
           ("id","channel","purpose","destinationNormalized","verifier","maxAttempts","expiresAt","sendStatus")
         VALUES ($id, 'SMS', $purpose, $dest, $verifier, $maxAttempts,
                 NOW() + make_interval(secs => CAST($ttl AS DOUBLE PRECISION)), $sendStatus)`,
        {
          id: challengeId,
          purpose,
          dest: mobile.e164,
          verifier: otpVerifier(this.deps.pepper, challengeId, code),
          maxAttempts: AUTH_V1.OTP_MAX_ATTEMPTS,
          ttl: AUTH_V1.OTP_TTL_SECONDS,
          sendStatus: testCode ? 'SENT' : 'CREATED',
        },
        t,
      );
    });

    let sendStatus: 'SENT' | 'FAILED' | 'UNKNOWN' = 'SENT';
    if (!testCode) {
      const result = await this.deps.sms.sendOtp({
        destination: mobile.national,
        code,
        idempotencyKey: challengeId,
      });
      sendStatus = result.accepted ? 'SENT' : result.ambiguous ? 'UNKNOWN' : 'FAILED';
      await this.exec(
        `UPDATE "AuthChallenges"
            SET "sendStatus" = $status, "providerMessageId" = $msgId,
                "invalidatedAt" = CASE WHEN $failed THEN NOW() ELSE "invalidatedAt" END
          WHERE "id" = $id`,
        {
          id: challengeId,
          status: sendStatus,
          msgId: result.providerMessageId ?? null,
          failed: sendStatus === 'FAILED',
        },
      );
    }

    await this.audit('OTP_REQUESTED', { requestId: meta.requestId, reasonCode: sendStatus });
    if (sendStatus === 'FAILED') throw Errors.otpSendFailed();

    return {
      challengeId,
      expiresIn: AUTH_V1.OTP_TTL_SECONDS,
      resendAvailableIn: AUTH_V1.OTP_RESEND_COOLDOWN_SECONDS,
    };
  }

  // ── OTP verify: consume challenge, find/create user, then session or setup token ──

  async verifyOtp(
    input: { challengeId: string; otp: string },
    meta: RequestMeta,
  ): Promise<HomeResponse | SetupRequiredResponse> {
    await this.deps.limiter.enforce([
      ...AUTH_V1.RATE_LIMITS.otpVerifyIp.map((r, i) => ({ ...r, key: `rl:otp:verify:ip:${i}:${this.hashed(meta.ip)}` })),
      ...AUTH_V1.RATE_LIMITS.otpVerifyChallenge.map((r, i) => ({
        ...r,
        key: `rl:otp:verify:challenge:${i}:${input.challengeId}`,
      })),
    ]);

    type Verified =
      | { kind: 'session'; response: HomeResponse; userId: string; sessionId: string }
      | { kind: 'setup'; response: SetupRequiredResponse; userId: string };

    const audits: AuditBuffer = [];
    const outcome = await this.sequelize.transaction(async (t): Promise<Outcome<Verified>> => {
      const consumed = await this.consumeChallenge(t, input, 'LOGIN', meta, audits);
      if (!consumed.ok) return consumed;

      const resolved = await this.resolveUser(consumed.value.mobile, t, true);
      if (!resolved.ok) return resolved;
      const { user } = resolved.value;

      if (isBlockedStatus(user.status)) return { ok: false, error: Errors.accountLocked() };

      const needsName = !user.name || user.name.trim() === '';
      const needsEmail = !isRealEmail(user.email);
      const needsMpin = !user.mpinSet;
      if (needsName || needsEmail || needsMpin) {
        // No session until name, email and MPIN exist: issue only a one-time, setup-scoped token.
        const setupToken = await this.issueOneTimeToken(t, user.id, AUTH_V1.SETUP_SCOPE, AUTH_V1.SETUP_TOKEN_TTL_SECONDS);
        return {
          ok: true,
          value: {
            kind: 'setup',
            userId: user.id,
            response: { nextStep: 'SETUP', setupToken, needsName, needsEmail, needsMpin },
          },
        };
      }

      const session = await this.createSession(user, t);
      return {
        ok: true,
        value: {
          kind: 'session',
          userId: user.id,
          sessionId: session.sessionId,
          response: session.response,
        },
      };
    });

    await this.flushAudits(audits);
    if (!outcome.ok) throw outcome.error;

    const { value } = outcome;
    if (value.kind === 'session') {
      OIDCAuthProvider.clearSessionCache(value.userId, value.sessionId);
      await this.audit('OTP_VERIFIED', { userId: value.userId, requestId: meta.requestId });
      await this.audit('SESSION_CREATED', {
        userId: value.userId,
        sessionId: value.sessionId,
        requestId: meta.requestId,
        reasonCode: 'OTP_LOGIN',
      });
    } else {
      const reasons: string[] = [];
      if (value.response.needsName) reasons.push('NAME');
      if (value.response.needsEmail) reasons.push('EMAIL');
      if (value.response.needsMpin) reasons.push('MPIN');
      await this.audit('OTP_VERIFIED', {
        userId: value.userId,
        requestId: meta.requestId,
        reasonCode: reasons.length > 0 ? `SETUP_${reasons.join('_')}` : 'SETUP',
      });
    }
    return value.response;
  }

  /**
   * Row-lock the challenge and check it: unknown / wrong purpose -> invalid, used / superseded /
   * expired -> expired, wrong code -> counted and committed (we return, never throw), correct
   * code -> consumed. Shared by login OTP and MPIN-reset OTP.
   */
  private async consumeChallenge(
    t: Transaction,
    input: { challengeId: string; otp: string },
    purpose: 'LOGIN' | 'MPIN_RESET',
    meta: RequestMeta,
    audits: AuditBuffer,
  ): Promise<Outcome<{ mobile: NormalizedMobile }>> {
    const rows = await this.query<{
      id: string;
      destinationNormalized: string;
      verifier: string;
      purpose: string;
      attemptCount: number;
      maxAttempts: number;
      consumedAt: Date | null;
      invalidatedAt: Date | null;
      supersededAt: Date | null;
      isExpired: boolean;
    }>(
      `SELECT "id","destinationNormalized","verifier","purpose","attemptCount","maxAttempts",
              "consumedAt","invalidatedAt","supersededAt", ("expiresAt" <= NOW()) AS "isExpired"
         FROM "AuthChallenges" WHERE "id" = $id FOR UPDATE`,
      { id: input.challengeId },
      t,
    );
    const challenge = rows[0];
    if (!challenge || challenge.purpose !== purpose) return { ok: false, error: Errors.otpInvalid() };
    if (challenge.consumedAt || challenge.supersededAt || challenge.invalidatedAt || challenge.isExpired) {
      return { ok: false, error: Errors.otpExpired() };
    }
    if (challenge.attemptCount >= challenge.maxAttempts) {
      return { ok: false, error: Errors.otpAttemptsExceeded() };
    }

    const attempts = challenge.attemptCount + 1;
    const matches = safeEqualHex(otpVerifier(this.deps.pepper, challenge.id, input.otp), challenge.verifier);
    if (!matches) {
      const exhausted = attempts >= challenge.maxAttempts;
      await this.exec(
        `UPDATE "AuthChallenges"
            SET "attemptCount" = $attempts,
                "invalidatedAt" = CASE WHEN $exhausted THEN NOW() ELSE "invalidatedAt" END
          WHERE "id" = $id`,
        { id: challenge.id, attempts, exhausted },
        t,
      );
      audits.push(['OTP_FAILED', { requestId: meta.requestId, reasonCode: 'MISMATCH' }]);
      return { ok: false, error: exhausted ? Errors.otpAttemptsExceeded() : Errors.otpInvalid() };
    }

    await this.exec(
      `UPDATE "AuthChallenges" SET "consumedAt" = NOW(), "attemptCount" = $attempts WHERE "id" = $id`,
      { id: challenge.id, attempts },
      t,
    );
    const mobile = normalizeIndianMobile(challenge.destinationNormalized);
    if (!mobile) return { ok: false, error: Errors.otpInvalid() };
    return { ok: true, value: { mobile } };
  }

  /** Opaque one-time token (setup / reset). Older unused tokens of the same scope are voided. */
  private async issueOneTimeToken(t: Transaction, userId: string, scope: string, ttlSeconds: number): Promise<string> {
    const token = generateOpaqueToken(32);
    await this.exec(
      `UPDATE "AuthSetupTokens" SET "consumedAt" = NOW()
        WHERE "userId" = $userId AND "scope" = $scope AND "consumedAt" IS NULL`,
      { userId, scope },
      t,
    );
    await this.exec(
      `INSERT INTO "AuthSetupTokens" ("id","userId","tokenHash","scope","expiresAt")
       VALUES ($id, $userId, $hash, $scope, NOW() + make_interval(secs => CAST($ttl AS DOUBLE PRECISION)))`,
      { id: crypto.randomUUID(), userId, hash: sha256Hex(token), scope, ttl: ttlSeconds },
      t,
    );
    return token;
  }

  /** Atomically burn a one-time token; returns the owning user or undefined if invalid/used/expired. */
  private async consumeOneTimeToken(t: Transaction, token: string, scope: string): Promise<string | undefined> {
    const rows = await this.query<{ userId: string }>(
      `UPDATE "AuthSetupTokens" SET "consumedAt" = NOW()
        WHERE "tokenHash" = $hash AND "scope" = $scope AND "consumedAt" IS NULL AND "expiresAt" > NOW()
        RETURNING "userId"`,
      { hash: sha256Hex(token), scope },
      t,
    );
    return rows[0]?.userId;
  }

  /**
   * Find-or-create, serialised per phone number by a transaction-scoped advisory lock, with the
   * UNIQUE(type, valueNormalized) index as the final guard against duplicates.
   * With `create=false` (MPIN reset) an unknown number is reported as an invalid OTP, never created.
   */
  private async resolveUser(
    mobile: NormalizedMobile,
    t: Transaction,
    create: boolean,
  ): Promise<Outcome<{ user: UserRow; isNewUser: boolean }>> {
    await this.exec(`SELECT pg_advisory_xact_lock(hashtext($k))`, { k: `auth:phone:${mobile.e164}` }, t);

    const linked = await this.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM "AuthIdentities" i JOIN "Users" u ON u."id" = i."userId"
        WHERE i."type" = 'PHONE' AND i."valueNormalized" = $value`,
      { value: mobile.e164 },
      t,
    );
    if (linked[0]) return { ok: true, value: { user: linked[0], isNewUser: false } };

    // Pre-existing EV account created by the legacy flows: link it, do not duplicate it.
    const [national, e164, prefixed] = legacyMobileForms(mobile);
    const legacy = await this.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM "Users" u
        WHERE u."mobile" IN ($a, $b, $c) ORDER BY u."createdAt" ASC LIMIT 2`,
      { a: national, b: e164, c: prefixed },
      t,
    );
    if (legacy.length > 1) {
      this.deps.logger.warn('auth-v1: multiple legacy users share one mobile; linking the oldest', {
        phone: this.hashed(mobile.e164),
      });
    }

    let user = legacy[0];
    let isNewUser = false;
    if (user) {
      // Only EV accounts may sign in through the EV auth core.
      if (user.role !== 'EV_USER') return { ok: false, error: Errors.accountLocked() };
    } else {
      if (!create) return { ok: false, error: Errors.otpInvalid() };
      const id = crypto.randomUUID();
      await this.exec(
        `INSERT INTO "Users" ("id","name","mobile","countryCode","accountType","role","status","tenantId","walletBalance","createdAt","updatedAt")
         VALUES ($id, '', $mobile, '+91', 'Individual', 'EV_USER', 'Active', 1, 0, NOW(), NOW())`,
        { id, mobile: mobile.national },
        t,
      );
      user = { id, name: '', email: null, mobile: mobile.national, role: 'EV_USER', status: 'Active', tenantId: 1, mpin: null, mpinSet: false, currentSessionId: null };
      isNewUser = true;
    }

    const inserted = await this.query<{ id: string }>(
      `INSERT INTO "AuthIdentities" ("id","userId","type","valueNormalized","verifiedAt","isPrimary")
       VALUES ($id, $userId, 'PHONE', $value, NOW(), TRUE)
       ON CONFLICT ("type","valueNormalized") DO NOTHING RETURNING "id"`,
      { id: crypto.randomUUID(), userId: user.id, value: mobile.e164 },
      t,
    );
    if (inserted.length === 0) {
      // Someone else linked this number between our read and insert: abort so the client retries.
      return { ok: false, error: Errors.unavailable() };
    }
    return { ok: true, value: { user, isNewUser } };
  }

  // ── Sessions & tokens ────────────────────────────────────────────────────────

  /**
   * One active session per user: revoke everything active, then insert the replacement in the
   * same transaction (the partial unique index rejects any race that slips past).
   * Also points "Users"."currentSessionId" at the new session so the legacy single-device
   * check in OIDCAuthProvider rejects older tokens on /data/ev/* routes too.
   */
  private async createSession(
    user: UserRow,
    t: Transaction,
  ): Promise<{ sessionId: string; response: HomeResponse }> {
    await this.exec(
      `UPDATE "AuthRefreshTokens" SET "revokedAt" = NOW()
        WHERE "revokedAt" IS NULL AND "sessionId" IN
              (SELECT "id" FROM "AuthSessions" WHERE "userId" = $userId AND "revokedAt" IS NULL)`,
      { userId: user.id },
      t,
    );
    await this.exec(
      `UPDATE "AuthSessions" SET "revokedAt" = NOW(), "revokedReason" = 'REPLACED_BY_NEW_DEVICE'
        WHERE "userId" = $userId AND "revokedAt" IS NULL`,
      { userId: user.id },
      t,
    );

    const sessionId = crypto.randomUUID();
    await this.exec(
      `INSERT INTO "AuthSessions" ("id","userId","deviceId","expiresAt")
       VALUES ($id, $userId, $deviceId, NOW() + make_interval(secs => CAST($ttl AS DOUBLE PRECISION)))`,
      // "deviceId" is NOT NULL from the first migration; device identity is not part of the auth contract.
      { id: sessionId, userId: user.id, deviceId: 'unknown', ttl: AUTH_V1.REFRESH_TOKEN_TTL_SECONDS },
      t,
    );
    const refreshToken = await this.insertRefreshToken(sessionId, null, t);
    await this.exec(
      `UPDATE "Users" SET "currentSessionId" = $sid, "lastLogin" = NOW() WHERE "id" = $userId`,
      { sid: sessionId, userId: user.id },
      t,
    );

    return {
      sessionId,
      response: {
        nextStep: 'HOME',
        accessToken: this.signAccessToken(user, sessionId),
        refreshToken,
        accessTokenExpiresIn: AUTH_V1.ACCESS_TOKEN_TTL_SECONDS,
        refreshTokenExpiresIn: AUTH_V1.REFRESH_TOKEN_TTL_SECONDS,
      },
    };
  }

  private async insertRefreshToken(sessionId: string, rotatedFrom: string | null, t: Transaction): Promise<string> {
    const token = generateOpaqueToken(48);
    await this.exec(
      `INSERT INTO "AuthRefreshTokens" ("id","sessionId","tokenHash","rotatedFrom","expiresAt")
       VALUES ($id, $sessionId, $hash, $rotatedFrom,
               (SELECT "expiresAt" FROM "AuthSessions" WHERE "id" = $sessionId))`,
      { id: crypto.randomUUID(), sessionId, hash: sha256Hex(token), rotatedFrom },
      t,
    );
    return token;
  }

  private signAccessToken(user: UserRow, sessionId: string): string {
    const email = isRealEmail(user.email) ? user.email : '';
    const role = user.role || 'EV_USER';
    // `sessionId`, `roles` and `tenant_id` keep the token acceptable to the legacy /data/ev/*
    // guards; `sid`, `scope`, `iss` and `aud` are what /v1 validates. No mobile number is embedded.
    return jwt.sign(
      {
        user_id: user.id,
        sub: user.id,
        preferred_username: user.name || '',
        email,
        roles: [role],
        role,
        tenant_id: String(user.tenantId || 1),
        sessionId,
        sid: sessionId,
        scope: AUTH_V1.ACCESS_SCOPE,
      },
      JWT_SECRET,
      {
        algorithm: 'HS256',
        expiresIn: AUTH_V1.ACCESS_TOKEN_TTL_SECONDS,
        notBefore: 0, // adds nbf = iat; jwt.verify then enforces it (doc 6.1 claim set)
        issuer: AUTH_V1.ISSUER,
        audience: AUTH_V1.AUDIENCE,
        jwtid: crypto.randomUUID(),
      },
    );
  }

  /** Point the legacy single-device marker at a value no token carries, so old tokens are rejected. */
  private async invalidateLegacyPointer(userId: string, sessionId: string, t?: Transaction): Promise<void> {
    await this.exec(
      `UPDATE "Users" SET "currentSessionId" = $sentinel WHERE "id" = $userId AND "currentSessionId" = $sid`,
      { sentinel: `revoked:${crypto.randomUUID()}`, userId, sid: sessionId },
      t,
    );
  }

  private async revokeSession(sessionId: string, userId: string, reason: string, t: Transaction): Promise<void> {
    await this.exec(
      `UPDATE "AuthSessions" SET "revokedAt" = NOW(), "revokedReason" = $reason
        WHERE "id" = $id AND "revokedAt" IS NULL`,
      { id: sessionId, reason },
      t,
    );
    await this.exec(
      `UPDATE "AuthRefreshTokens" SET "revokedAt" = NOW() WHERE "sessionId" = $id AND "revokedAt" IS NULL`,
      { id: sessionId },
      t,
    );
    await this.invalidateLegacyPointer(userId, sessionId, t);
  }

  // ── Refresh (rotation + replay detection) ────────────────────────────────────

  async refresh(input: { refreshToken: string }, meta: RequestMeta): Promise<TokenPairResponse> {
    const tokenHash = sha256Hex(input.refreshToken);
    await this.deps.limiter.enforce([
      ...AUTH_V1.RATE_LIMITS.refreshIp.map((r, i) => ({ ...r, key: `rl:refresh:ip:${i}:${this.hashed(meta.ip)}` })),
      ...AUTH_V1.RATE_LIMITS.refreshToken.map((r, i) => ({ ...r, key: `rl:refresh:token:${i}:${tokenHash.slice(0, 32)}` })),
    ]);

    type Rotated = { response: TokenPairResponse; userId: string; sessionId: string };
    const outcome = await this.sequelize.transaction(async (t): Promise<Outcome<Rotated> & { audit?: string }> => {
      const rows = await this.query<{
        tokenId: string;
        sessionId: string;
        userId: string;
        usedAt: Date | null;
        tokenRevokedAt: Date | null;
        tokenExpired: boolean;
        sessionRevokedAt: Date | null;
        sessionExpired: boolean;
        sessionRemaining: string;
      }>(
        `SELECT rt."id" AS "tokenId", rt."sessionId", s."userId", rt."usedAt", rt."revokedAt" AS "tokenRevokedAt",
                (rt."expiresAt" <= NOW()) AS "tokenExpired",
                s."revokedAt" AS "sessionRevokedAt", (s."expiresAt" <= NOW()) AS "sessionExpired",
                FLOOR(EXTRACT(EPOCH FROM (s."expiresAt" - NOW()))) AS "sessionRemaining"
           FROM "AuthRefreshTokens" rt JOIN "AuthSessions" s ON s."id" = rt."sessionId"
          WHERE rt."tokenHash" = $hash FOR UPDATE OF rt, s`,
        { hash: tokenHash },
        t,
      );
      const row = rows[0];
      if (!row) return { ok: false, error: Errors.refreshInvalid() };
      if (row.sessionRevokedAt) return { ok: false, error: Errors.sessionRevoked() };

      if (row.usedAt) {
        // A rotated-out token came back under a *different* Idempotency-Key: treat as theft.
        await this.revokeSession(row.sessionId, row.userId, 'REFRESH_REUSE', t);
        return { ok: false, error: Errors.refreshReuse(), audit: 'REFRESH_REUSE_DETECTED' };
      }
      if (row.tokenRevokedAt) return { ok: false, error: Errors.sessionRevoked() };
      if (row.tokenExpired || row.sessionExpired) return { ok: false, error: Errors.refreshExpired() };

      const users = await this.query<UserRow>(
        `SELECT ${USER_COLUMNS} FROM "Users" u WHERE u."id" = $id`,
        { id: row.userId },
        t,
      );
      const user = users[0];
      if (!user || isBlockedStatus(user.status)) {
        await this.revokeSession(row.sessionId, row.userId, 'ACCOUNT_LOCKED', t);
        return { ok: false, error: Errors.accountLocked() };
      }
      if (user.currentSessionId && user.currentSessionId !== row.sessionId) {
        // A legacy login on another device moved the single-device pointer.
        await this.revokeSession(row.sessionId, row.userId, 'REPLACED_BY_LEGACY_LOGIN', t);
        return { ok: false, error: Errors.sessionRevoked() };
      }

      await this.exec(`UPDATE "AuthRefreshTokens" SET "usedAt" = NOW() WHERE "id" = $id`, { id: row.tokenId }, t);
      const refreshToken = await this.insertRefreshToken(row.sessionId, row.tokenId, t);
      await this.exec(`UPDATE "AuthSessions" SET "lastSeenAt" = NOW() WHERE "id" = $id`, { id: row.sessionId }, t);

      return {
        ok: true,
        value: {
          userId: user.id,
          sessionId: row.sessionId,
          response: {
            accessToken: this.signAccessToken(user, row.sessionId),
            refreshToken,
            accessTokenExpiresIn: AUTH_V1.ACCESS_TOKEN_TTL_SECONDS,
            // Refresh tokens share the session's fixed expiry, so report what is actually left.
            refreshTokenExpiresIn: Math.max(1, Number(row.sessionRemaining)),
          },
        },
      };
    });

    if (!outcome.ok) {
      OIDCAuthProvider.clearSessionCache();
      if (outcome.audit) await this.audit(outcome.audit, { requestId: meta.requestId });
      throw outcome.error;
    }
    OIDCAuthProvider.clearSessionCache(outcome.value.userId, outcome.value.sessionId);
    await this.audit('REFRESH_ROTATED', {
      userId: outcome.value.userId,
      sessionId: outcome.value.sessionId,
      requestId: meta.requestId,
    });
    return outcome.value.response;
  }

  // ── Access-token authentication for /v1 routes ───────────────────────────────

  async authenticateAccess(authorization: string | undefined): Promise<AuthContext> {
    const token = this.bearer(authorization);
    if (!token) throw Errors.unauthorized();

    let payload: jwt.JwtPayload;
    try {
      payload = jwt.verify(token, JWT_SECRET, {
        algorithms: ['HS256'],
        issuer: AUTH_V1.ISSUER,
        audience: AUTH_V1.AUDIENCE,
      }) as jwt.JwtPayload;
    } catch (e) {
      if (e instanceof jwt.TokenExpiredError) throw Errors.accessTokenExpired();
      throw Errors.unauthorized();
    }
    if (payload.scope !== AUTH_V1.ACCESS_SCOPE || typeof payload.sid !== 'string' || typeof payload.sub !== 'string') {
      throw Errors.unauthorized();
    }

    const rows = await this.query<
      UserRow & { sessionId: string; revokedAt: Date | null; isExpired: boolean; sCreatedAt: Date; sExpiresAt: Date; sessionUserId: string }
    >(
      `SELECT ${USER_COLUMNS}, s."id" AS "sessionId", s."revokedAt", (s."expiresAt" <= NOW()) AS "isExpired",
              s."createdAt" AS "sCreatedAt", s."expiresAt" AS "sExpiresAt", s."userId" AS "sessionUserId"
         FROM "AuthSessions" s JOIN "Users" u ON u."id" = s."userId" WHERE s."id" = $sid`,
      { sid: payload.sid },
    );
    const row = rows[0];
    if (!row || row.sessionUserId !== payload.sub) throw Errors.sessionRevoked();
    if (row.revokedAt) throw Errors.sessionRevoked();
    if (row.isExpired) throw Errors.sessionExpired();
    if (isBlockedStatus(row.status)) throw Errors.accountLocked();

    if (row.currentSessionId && row.currentSessionId !== row.sessionId) {
      await this.sequelize.transaction((t) => this.revokeSession(row.sessionId, row.id, 'REPLACED_BY_LEGACY_LOGIN', t));
      throw Errors.sessionRevoked();
    }

    return {
      userId: row.id,
      sessionId: row.sessionId,
      sessionCreatedAt: row.sCreatedAt,
      sessionExpiresAt: row.sExpiresAt,
      user: row,
    };
  }

  // ── Logout ───────────────────────────────────────────────────────────────────

  /** Revokes the caller's session. Accepts a (possibly expired) access token or the refresh token. */
  async logout(input: { authorization?: string; refreshToken?: string }, meta: RequestMeta): Promise<void> {
    let sessionId: string | undefined;

    const token = this.bearer(input.authorization);
    if (token) {
      try {
        // Expiry is ignored on purpose: signing out only ever reduces access.
        const payload = jwt.verify(token, JWT_SECRET, {
          algorithms: ['HS256'],
          issuer: AUTH_V1.ISSUER,
          audience: AUTH_V1.AUDIENCE,
          ignoreExpiration: true,
        }) as jwt.JwtPayload;
        if (typeof payload.sid === 'string') sessionId = payload.sid;
      } catch {
        // fall through to the refresh token
      }
    }
    if (!sessionId && input.refreshToken) {
      const rows = await this.query<{ sessionId: string }>(
        `SELECT "sessionId" FROM "AuthRefreshTokens" WHERE "tokenHash" = $hash`,
        { hash: sha256Hex(input.refreshToken) },
      );
      sessionId = rows[0]?.sessionId;
    }
    if (!sessionId) throw Errors.unauthorized();

    const revoked = await this.sequelize.transaction(async (t) => {
      const rows = await this.query<{ userId: string }>(
        `SELECT "userId" FROM "AuthSessions" WHERE "id" = $id AND "revokedAt" IS NULL FOR UPDATE`,
        { id: sessionId },
        t,
      );
      if (!rows[0]) return undefined; // already signed out: idempotent
      await this.revokeSession(sessionId as string, rows[0].userId, 'LOGOUT', t);
      return rows[0].userId;
    });

    if (revoked) {
      OIDCAuthProvider.clearSessionCache(revoked);
      await this.audit('SESSION_REVOKED', {
        userId: revoked,
        sessionId,
        requestId: meta.requestId,
        reasonCode: 'LOGOUT',
      });
    }
  }

  // ── Read models ──────────────────────────────────────────────────────────────

  async currentUser(ctx: AuthContext) {
    const rows = await this.query<{
      id: string;
      name: string | null;
      email: string | null;
      mobile: string | null;
      role: string | null;
      countryCode: string | null;
      accountType: string | null;
      biometricEnabled: boolean | null;
    }>(
      `SELECT u."id", u."name", u."email", u."mobile", u."role", u."countryCode", u."accountType", u."biometricEnabled"
         FROM "Users" u WHERE u."id" = $id`,
      { id: ctx.userId },
    );
    const u = rows[0];
    if (!u) throw Errors.sessionRevoked();
    const realEmail = isRealEmail(u.email) ? u.email : null;
    return {
      id: u.id,
      name: u.name || null,
      email: realEmail,
      mobile: u.mobile,
      countryCode: u.countryCode,
      role: u.role,
      accountType: u.accountType,
      accountStatus: accountStatusOf({ ...ctx.user, email: u.email }),
      mpinConfigured: ctx.user.mpinSet,
      biometricEnabled: Boolean(u.biometricEnabled),
    };
  }

  // ── MPIN lifecycle ───────────────────────────────────────────────────────────

  /**
   * Check a PIN inside the caller's transaction, with lockout. The credential row is locked so
   * concurrent guesses are counted exactly. Never throws: the failure counter must commit.
   * A credential with an Argon2id hash wins; otherwise a legacy SHA-256 PIN is honoured.
   * Only MPIN verification locks; the app session is never touched.
   */
  private async checkMpin(t: Transaction, user: UserRow, mpin: string, meta: RequestMeta, audits: AuditBuffer): Promise<Outcome<null>> {
    await this.exec(
      `INSERT INTO "AuthMpinCredentials" ("userId") VALUES ($userId) ON CONFLICT ("userId") DO NOTHING`,
      { userId: user.id },
      t,
    );
    const [cred] = await this.query<{ hash: string | null; failCount: number; isLocked: boolean; lockRemaining: string | null }>(
      `SELECT "hash", "failCount",
              ("lockedUntil" IS NOT NULL AND "lockedUntil" > NOW()) AS "isLocked",
              CEIL(EXTRACT(EPOCH FROM ("lockedUntil" - NOW()))) AS "lockRemaining"
         FROM "AuthMpinCredentials" WHERE "userId" = $userId FOR UPDATE`,
      { userId: user.id },
      t,
    );
    if (cred.isLocked) {
      return { ok: false, error: Errors.mpinLocked(Math.max(1, Number(cred.lockRemaining ?? 1))) };
    }

    let matches: boolean;
    if (cred.hash) matches = await verifyMpinHash(cred.hash, mpin);
    else if (user.mpin) matches = legacyMpinMatches(user.id, mpin, user.mpin);
    else return { ok: false, error: Errors.mpinNotSet() };

    if (matches) {
      await this.exec(
        `UPDATE "AuthMpinCredentials" SET "failCount" = 0, "lockedUntil" = NULL, "updatedAt" = NOW() WHERE "userId" = $userId`,
        { userId: user.id },
        t,
      );
      return { ok: true, value: null };
    }

    const failures = cred.failCount + 1;
    const lock = failures >= AUTH_V1.MPIN_MAX_FAILURES;
    await this.exec(
      `UPDATE "AuthMpinCredentials"
          SET "failCount" = CASE WHEN $lock THEN 0 ELSE $failures END,
              "lockedUntil" = CASE WHEN $lock THEN NOW() + make_interval(secs => CAST($secs AS DOUBLE PRECISION)) ELSE "lockedUntil" END,
              "updatedAt" = NOW()
        WHERE "userId" = $userId`,
      { userId: user.id, lock, failures, secs: AUTH_V1.MPIN_LOCK_SECONDS },
      t,
    );
    audits.push([
      lock ? 'MPIN_LOCKED' : 'MPIN_FAILED',
      { userId: user.id, requestId: meta.requestId, reasonCode: lock ? 'MAX_FAILURES' : 'MISMATCH' },
    ]);
    return { ok: false, error: lock ? Errors.mpinLocked(AUTH_V1.MPIN_LOCK_SECONDS) : Errors.mpinInvalid() };
  }

  private async writeMpinCredential(t: Transaction, userId: string, hash: string, onlyIfUnset: boolean): Promise<boolean> {
    const rows = await this.query<{ userId: string }>(
      `INSERT INTO "AuthMpinCredentials" ("userId","hash","configuredAt","failCount","lockedUntil","updatedAt")
       VALUES ($userId, $hash, NOW(), 0, NULL, NOW())
       ON CONFLICT ("userId") DO UPDATE
          SET "hash" = EXCLUDED."hash", "configuredAt" = NOW(), "failCount" = 0, "lockedUntil" = NULL, "updatedAt" = NOW()
        ${onlyIfUnset ? `WHERE "AuthMpinCredentials"."hash" IS NULL` : ''}
       RETURNING "userId"`,
      { userId, hash },
      t,
    );
    return rows.length > 0;
  }

  private async lockedUser(t: Transaction, userId: string): Promise<UserRow | undefined> {
    const rows = await this.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM "Users" u WHERE u."id" = $id FOR UPDATE OF u`,
      { id: userId },
      t,
    );
    return rows[0];
  }

  /**
   * Finish onboarding with the one-time setup token from OTP verify. Accepts every field that is
   * still missing (email, MPIN) in ONE transaction, so an account is never left half-complete
   * and a session is only issued once both exist. Missing fields are recomputed here from the
   * canonical columns; anything already established is ignored, never overwritten.
   *
   * Field validation failures are thrown inside the transaction, so it rolls back and the setup
   * token is NOT consumed: the user can correct the field and resubmit with the same token.
   */
  async completeSetup(
    input: { setupToken: string; email?: string; mpin?: string; name?: string },
    meta: RequestMeta,
  ): Promise<TokenPairResponse> {
    await this.deps.limiter.enforce(
      AUTH_V1.RATE_LIMITS.mpinTokenIp.map((r, i) => ({ ...r, key: `rl:mpin:setup:ip:${i}:${this.hashed(meta.ip)}` })),
    );

    // Hash outside the transaction (Argon2id is deliberately slow); it is used only if the MPIN is
    // still missing once the user row is locked.
    let mpinHash: string | undefined;
    let mpinError: AuthError | undefined;
    if (input.mpin !== undefined) {
      try {
        assertAcceptableNewMpin(input.mpin);
        mpinHash = await hashMpin(input.mpin);
      } catch (e) {
        if (!(e instanceof AuthError)) throw e;
        mpinError = e;
      }
    }

    type Done = { userId: string; sessionId: string; fields: string; response: HomeResponse };
    const outcome = await this.sequelize.transaction(async (t): Promise<Outcome<Done>> => {
      const userId = await this.consumeOneTimeToken(t, input.setupToken, AUTH_V1.SETUP_SCOPE);
      if (!userId) return { ok: false, error: Errors.setupTokenExpired() };
      const user = await this.lockedUser(t, userId);
      if (!user || isBlockedStatus(user.status)) return { ok: false, error: Errors.accountLocked() };

      const needsName = !user.name || user.name.trim() === '';
      const needsEmail = !isRealEmail(user.email);
      const needsMpin = !user.mpinSet;
      if (!needsName && !needsEmail && !needsMpin) return { ok: false, error: Errors.setupComplete() };

      let name = user.name;
      if (needsName) {
        if (input.name === undefined || typeof input.name !== 'string' || input.name.trim() === '') {
          throw Errors.setupFieldRequired('name');
        }
        const trimmed = input.name.trim();
        if (trimmed.length > 100) throw Errors.validation();
        await this.exec(`UPDATE "Users" SET "name" = $name, "updatedAt" = NOW() WHERE "id" = $id`, { name: trimmed, id: userId }, t);
        name = trimmed;
      }

      let email = user.email;
      if (needsEmail) {
        if (input.email === undefined) throw Errors.setupFieldRequired('email');
        const normalized = normalizeEmail(input.email);
        if (!normalized) throw Errors.emailInvalid();
        const taken = await this.query<{ id: string }>(
          `SELECT "id" FROM "Users" WHERE lower("email") = $email AND "id" <> $id LIMIT 1`,
          { email: normalized, id: userId },
          t,
        );
        if (taken.length > 0) throw Errors.emailInUse();
        try {
          await this.exec(`UPDATE "Users" SET "email" = $email, "updatedAt" = NOW() WHERE "id" = $id`, { email: normalized, id: userId }, t);
        } catch (e) {
          // The unique index is the final guard when two people claim one address at once.
          if ((e as { name?: string })?.name === 'SequelizeUniqueConstraintError') throw Errors.emailInUse();
          throw e;
        }
        email = normalized;
      }

      if (needsMpin) {
        if (input.mpin === undefined) throw Errors.setupFieldRequired('mpin');
        if (mpinError) throw mpinError;
        if (!mpinHash) throw Errors.validation();
        if (!(await this.writeMpinCredential(t, userId, mpinHash, true))) return { ok: false, error: Errors.setupComplete() };
      }

      const session = await this.createSession({ ...user, name, email, mpinSet: true }, t);
      const fields = [needsName ? 'NAME' : null, needsEmail ? 'EMAIL' : null, needsMpin ? 'MPIN' : null].filter(Boolean).join('+');
      return { ok: true, value: { userId, sessionId: session.sessionId, fields, response: session.response } };
    });
    if (!outcome.ok) throw outcome.error;

    OIDCAuthProvider.clearSessionCache(outcome.value.userId, outcome.value.sessionId);
    const ids = { userId: outcome.value.userId, requestId: meta.requestId };
    await this.audit('SETUP_COMPLETED', { ...ids, reasonCode: outcome.value.fields });
    await this.audit('SESSION_CREATED', { ...ids, sessionId: outcome.value.sessionId, reasonCode: 'SETUP' });
    return tokenPairOf(outcome.value.response);
  }

  /** Change PIN after proving the current one. The session stays signed in. */
  async changeMpin(ctx: AuthContext, input: { currentMpin: string; newMpin: string }, meta: RequestMeta): Promise<void> {
    assertAcceptableNewMpin(input.newMpin);
    if (input.currentMpin === input.newMpin) {
      throw new AuthError('AUTH_MPIN_WEAK', 422, 'The new MPIN must be different from the current one.');
    }
    await this.deps.limiter.enforce([
      ...AUTH_V1.RATE_LIMITS.mpinVerifyUser.map((r, i) => ({ ...r, key: `rl:mpin:verify:user:${i}:${ctx.userId}` })),
      ...AUTH_V1.RATE_LIMITS.mpinVerifyIp.map((r, i) => ({ ...r, key: `rl:mpin:verify:ip:${i}:${this.hashed(meta.ip)}` })),
    ]);
    const hash = await hashMpin(input.newMpin);

    const audits: AuditBuffer = [];
    const outcome = await this.sequelize.transaction(async (t): Promise<Outcome<null>> => {
      const user = await this.lockedUser(t, ctx.userId);
      if (!user) return { ok: false, error: Errors.sessionRevoked() };
      const checked = await this.checkMpin(t, user, input.currentMpin, meta, audits);
      if (!checked.ok) return checked;
      await this.writeMpinCredential(t, user.id, hash, false);
      // The legacy hash must not stay usable next to the new credential.
      await this.exec(`UPDATE "Users" SET "mpin" = NULL WHERE "id" = $id`, { id: user.id }, t);
      return { ok: true, value: null };
    });
    await this.flushAudits(audits);
    if (!outcome.ok) throw outcome.error;
    await this.audit('MPIN_CHANGED', { userId: ctx.userId, sessionId: ctx.sessionId, requestId: meta.requestId });
  }

  /**
   * Forgot-MPIN in one atomic step: verify the MPIN_RESET OTP, replace the MPIN, revoke every
   * other session and return exactly one fresh session. Recovery is a risk event: it unlocks the
   * PIN and drops the biometric flag. If any step fails on the server the whole transaction rolls
   * back, so the OTP is not burned; a wrong OTP is counted and committed.
   */
  async resetMpin(input: { challengeId: string; otp: string; mpin: string }, meta: RequestMeta): Promise<TokenPairResponse> {
    assertAcceptableNewMpin(input.mpin); // before the OTP is consumed: a weak PIN never costs an OTP
    await this.deps.limiter.enforce([
      ...AUTH_V1.RATE_LIMITS.otpVerifyIp.map((r, i) => ({ ...r, key: `rl:otp:verify:ip:${i}:${this.hashed(meta.ip)}` })),
      ...AUTH_V1.RATE_LIMITS.otpVerifyChallenge.map((r, i) => ({ ...r, key: `rl:otp:verify:challenge:${i}:${input.challengeId}` })),
      ...AUTH_V1.RATE_LIMITS.mpinTokenIp.map((r, i) => ({ ...r, key: `rl:mpin:reset:ip:${i}:${this.hashed(meta.ip)}` })),
    ]);
    const hash = await hashMpin(input.mpin);

    const audits: AuditBuffer = [];
    const outcome = await this.sequelize.transaction(async (t): Promise<Outcome<{ userId: string; sessionId: string; response: HomeResponse }>> => {
      const consumed = await this.consumeChallenge(t, input, 'MPIN_RESET', meta, audits);
      if (!consumed.ok) return consumed;
      const resolved = await this.resolveUser(consumed.value.mobile, t, false);
      if (!resolved.ok) return resolved;
      const user = await this.lockedUser(t, resolved.value.user.id);
      if (!user || isBlockedStatus(user.status)) return { ok: false, error: Errors.accountLocked() };
      // No session before email and MPIN both exist: unfinished accounts complete setup via login OTP.
      if (!isRealEmail(user.email)) return { ok: false, error: Errors.setupIncomplete() };

      await this.writeMpinCredential(t, user.id, hash, false);
      await this.exec(`UPDATE "Users" SET "mpin" = NULL, "biometricEnabled" = FALSE WHERE "id" = $id`, { id: user.id }, t);
      const session = await this.createSession({ ...user, mpinSet: true }, t);
      return { ok: true, value: { userId: user.id, sessionId: session.sessionId, response: session.response } };
    });
    await this.flushAudits(audits);
    if (!outcome.ok) throw outcome.error;

    OIDCAuthProvider.clearSessionCache(outcome.value.userId, outcome.value.sessionId);
    const ids = { userId: outcome.value.userId, requestId: meta.requestId };
    await this.audit('OTP_VERIFIED', { ...ids, reasonCode: 'MPIN_RESET' });
    await this.audit('MPIN_RESET', ids);
    await this.audit('SESSION_CREATED', { ...ids, sessionId: outcome.value.sessionId, reasonCode: 'MPIN_RESET' });
    return tokenPairOf(outcome.value.response);
  }

  // ── Local Auth Gate: MPIN Verify ───────────────────────────────────────────

  /**
   * Verify the caller's MPIN locally before sensitive actions (payments, charging session, etc.).
   * Read-only validation check: does NOT modify Users.updatedAt or trigger any change events.
   * Lockout after 5 failed attempts (returns 429 with lockout timer).
   */
  async verifyMpin(ctx: AuthContext, input: { mpin: string }, meta: RequestMeta): Promise<void> {
    if (!input.mpin || typeof input.mpin !== 'string' || !/^\d{4,6}$/.test(input.mpin)) {
      throw Errors.validation();
    }
    await this.deps.limiter.enforce([
      ...AUTH_V1.RATE_LIMITS.mpinVerifyUser.map((r, i) => ({ ...r, key: `rl:mpin:verify:user:${i}:${ctx.userId}` })),
      ...AUTH_V1.RATE_LIMITS.mpinVerifyIp.map((r, i) => ({ ...r, key: `rl:mpin:verify:ip:${i}:${this.hashed(meta.ip)}` })),
    ]);

    const audits: AuditBuffer = [];
    const outcome = await this.sequelize.transaction(async (t): Promise<Outcome<null>> => {
      const user = await this.lockedUser(t, ctx.userId);
      if (!user) return { ok: false, error: Errors.sessionRevoked() };

      await this.exec(
        `INSERT INTO "AuthMpinCredentials" ("userId") VALUES ($userId) ON CONFLICT ("userId") DO NOTHING`,
        { userId: user.id },
        t,
      );
      const [cred] = await this.query<{ hash: string | null; failCount: number; isLocked: boolean; lockRemaining: string | null }>(
        `SELECT "hash", "failCount",
                ("lockedUntil" IS NOT NULL AND "lockedUntil" > NOW()) AS "isLocked",
                CEIL(EXTRACT(EPOCH FROM ("lockedUntil" - NOW()))) AS "lockRemaining"
           FROM "AuthMpinCredentials" WHERE "userId" = $userId FOR UPDATE`,
        { userId: user.id },
        t,
      );
      if (cred.isLocked) {
        return { ok: false, error: Errors.mpinLocked(Math.max(1, Number(cred.lockRemaining ?? 1))) };
      }

      let matches: boolean;
      if (cred.hash) matches = await verifyMpinHash(cred.hash, input.mpin);
      else if (user.mpin) matches = legacyMpinMatches(user.id, input.mpin, user.mpin);
      else return { ok: false, error: Errors.mpinNotSet() };

      if (matches) {
        await this.exec(
          `UPDATE "AuthMpinCredentials" SET "failCount" = 0, "lockedUntil" = NULL WHERE "userId" = $userId`,
          { userId: user.id },
          t,
        );
        audits.push(['MPIN_VERIFIED', { userId: user.id, sessionId: ctx.sessionId, requestId: meta.requestId }]);
        return { ok: true, value: null };
      }

      const failures = cred.failCount + 1;
      const lock = failures >= AUTH_V1.MPIN_MAX_FAILURES;
      const remaining = Math.max(0, AUTH_V1.MPIN_MAX_FAILURES - failures);
      await this.exec(
        `UPDATE "AuthMpinCredentials"
            SET "failCount" = CASE WHEN $lock THEN 0 ELSE $failures END,
                "lockedUntil" = CASE WHEN $lock THEN NOW() + make_interval(secs => CAST($secs AS DOUBLE PRECISION)) ELSE "lockedUntil" END
          WHERE "userId" = $userId`,
        { userId: user.id, lock, failures, secs: AUTH_V1.MPIN_LOCK_SECONDS },
        t,
      );
      audits.push([
        lock ? 'MPIN_LOCKED' : 'MPIN_FAILED',
        { userId: user.id, requestId: meta.requestId, reasonCode: lock ? 'MAX_FAILURES' : 'MISMATCH' },
      ]);
      return {
        ok: false,
        error: lock
          ? Errors.mpinLocked(AUTH_V1.MPIN_LOCK_SECONDS)
          : Errors.mpinVerifyFailed(remaining),
      };
    });

    await this.flushAudits(audits);
    if (!outcome.ok) throw outcome.error;
  }

  // ── Profile Contact Verification (Logged-In User) ───────────────────────────

  /**
   * Request an OTP to verify and update a contact field (mobile or email) for a logged-in user.
   */
  async requestContactVerification(
    ctx: AuthContext,
    input: { contactType: 'mobile' | 'email'; contactValue: string },
    meta: RequestMeta,
  ): Promise<{ challengeId: string; expiresIn: number }> {
    let channel: 'SMS' | 'EMAIL';
    let destNormalized: string;
    let nationalNumber: string | undefined;

    if (input.contactType === 'mobile') {
      const mobile = normalizeIndianMobile(input.contactValue);
      if (!mobile) throw new AuthError('AUTH_VALIDATION_FAILED', 400, 'Please enter a valid mobile number');
      channel = 'SMS';
      destNormalized = mobile.e164;
      nationalNumber = mobile.national;

      // Check if another account is already using this mobile number
      const [a, b, c] = legacyMobileForms(mobile);
      const existing = await this.query<{ id: string }>(
        `SELECT "id" FROM "Users" WHERE "mobile" IN ($a, $b, $c) AND "id" <> $userId LIMIT 1`,
        { a, b, c, userId: ctx.userId },
      );
      if (existing.length > 0) {
        throw Errors.mobileInUse();
      }
    } else if (input.contactType === 'email') {
      const email = normalizeEmail(input.contactValue);
      if (!email) throw Errors.emailInvalid();
      channel = 'EMAIL';
      destNormalized = email;

      // Check if another account is already using this email
      const existing = await this.query<{ id: string }>(
        `SELECT "id" FROM "Users" WHERE lower("email") = $email AND "id" <> $userId LIMIT 1`,
        { email, userId: ctx.userId },
      );
      if (existing.length > 0) {
        throw Errors.emailInUse();
      }
    } else {
      throw Errors.validation();
    }

    const destKey = this.hashed(destNormalized);
    const testCode = nationalNumber ? this.deps.testNumbers.get(nationalNumber) : undefined;
    if (!testCode) {
      await this.deps.limiter.cooldown(`rl:contact:cooldown:${ctx.userId}:${destKey}`, AUTH_V1.OTP_RESEND_COOLDOWN_SECONDS);
    }

    const rules: RateLimitRule[] = [
      ...AUTH_V1.RATE_LIMITS.otpRequestIp.map((r, i) => ({ ...r, key: `rl:contact:ip:${i}:${this.hashed(meta.ip)}` })),
      { windowSeconds: 15 * 60, max: 5, key: `rl:contact:user:${ctx.userId}` },
    ];
    await this.deps.limiter.enforce(rules);

    const challengeId = crypto.randomUUID();
    const code = (channel === 'SMS' && testCode) ? testCode : generateOtp();

    await this.sequelize.transaction(async (t) => {
      await this.exec(
        `UPDATE "AuthChallenges" SET "supersededAt" = NOW()
          WHERE "userId" = $userId AND "purpose" = 'CONTACT_VERIFY'
            AND "consumedAt" IS NULL AND "supersededAt" IS NULL AND "invalidatedAt" IS NULL`,
        { userId: ctx.userId },
        t,
      );
      await this.exec(
        `INSERT INTO "AuthChallenges"
           ("id","userId","channel","purpose","destinationNormalized","verifier","maxAttempts","expiresAt","sendStatus")
         VALUES ($id, $userId, $channel, 'CONTACT_VERIFY', $dest, $verifier, $maxAttempts,
                 NOW() + make_interval(secs => CAST($ttl AS DOUBLE PRECISION)), $sendStatus)`,
        {
          id: challengeId,
          userId: ctx.userId,
          channel,
          dest: destNormalized,
          verifier: otpVerifier(this.deps.pepper, challengeId, code),
          maxAttempts: AUTH_V1.OTP_MAX_ATTEMPTS,
          ttl: AUTH_V1.OTP_TTL_SECONDS,
          sendStatus: (channel === 'SMS' && testCode) ? 'SENT' : 'CREATED',
        },
        t,
      );
    });

    if (channel === 'SMS' && !testCode && nationalNumber) {
      const result = await this.deps.sms.sendOtp({
        destination: nationalNumber,
        code,
        idempotencyKey: challengeId,
      });
      const sendStatus = result.accepted ? 'SENT' : result.ambiguous ? 'UNKNOWN' : 'FAILED';
      await this.exec(
        `UPDATE "AuthChallenges"
            SET "sendStatus" = $status, "providerMessageId" = $msgId,
                "invalidatedAt" = CASE WHEN $failed THEN NOW() ELSE "invalidatedAt" END
          WHERE "id" = $id`,
        { id: challengeId, status: sendStatus, msgId: result.providerMessageId ?? null, failed: sendStatus === 'FAILED' },
      );
      if (sendStatus === 'FAILED') throw Errors.otpSendFailed();
    } else if (channel === 'EMAIL') {
      try {
        await sendOtp(destNormalized, code, undefined, ctx.user.name || undefined);
        await this.exec(`UPDATE "AuthChallenges" SET "sendStatus" = 'SENT' WHERE "id" = $id`, { id: challengeId });
      } catch (err) {
        this.deps.logger.error('Failed to send contact verification email', { message: (err as Error).message });
      }
    }

    await this.audit('CONTACT_OTP_REQUESTED', { userId: ctx.userId, requestId: meta.requestId, reasonCode: channel });
    return {
      challengeId,
      expiresIn: AUTH_V1.OTP_TTL_SECONDS,
    };
  }

  /**
   * Verify contact OTP and atomically update the user's profile and verified status.
   */
  async verifyContactAndUpdate(
    ctx: AuthContext,
    input: { challengeId: string; otp: string },
    meta: RequestMeta,
  ): Promise<{ isMobileVerified?: boolean; isEmailVerified?: boolean }> {
    await this.deps.limiter.enforce([
      ...AUTH_V1.RATE_LIMITS.otpVerifyIp.map((r, i) => ({ ...r, key: `rl:contact:verify:ip:${i}:${this.hashed(meta.ip)}` })),
      ...AUTH_V1.RATE_LIMITS.otpVerifyChallenge.map((r, i) => ({
        ...r,
        key: `rl:contact:verify:challenge:${i}:${input.challengeId}`,
      })),
    ]);

    const audits: AuditBuffer = [];
    const outcome = await this.sequelize.transaction(async (t): Promise<Outcome<{ isMobileVerified?: boolean; isEmailVerified?: boolean }>> => {
      const rows = await this.query<{
        id: string;
        userId: string | null;
        channel: string;
        purpose: string;
        destinationNormalized: string;
        verifier: string;
        attemptCount: number;
        maxAttempts: number;
        consumedAt: Date | null;
        invalidatedAt: Date | null;
        supersededAt: Date | null;
        isExpired: boolean;
      }>(
        `SELECT "id","userId","channel","purpose","destinationNormalized","verifier","attemptCount","maxAttempts",
                "consumedAt","invalidatedAt","supersededAt", ("expiresAt" <= NOW()) AS "isExpired"
           FROM "AuthChallenges" WHERE "id" = $id FOR UPDATE`,
        { id: input.challengeId },
        t,
      );
      const challenge = rows[0];
      if (!challenge || challenge.purpose !== 'CONTACT_VERIFY') {
        return { ok: false, error: new AuthError('AUTH_OTP_INVALID', 400, 'Invalid or expired verification challenge.') };
      }
      // Challenge ownership check: challenge MUST belong to the authenticated user!
      if (challenge.userId && challenge.userId !== ctx.userId) {
        return { ok: false, error: Errors.challengeForbidden() };
      }
      if (challenge.consumedAt || challenge.supersededAt || challenge.invalidatedAt || challenge.isExpired) {
        return { ok: false, error: new AuthError('AUTH_OTP_EXPIRED', 400, 'Verification code has expired or has already been used.') };
      }
      if (challenge.attemptCount >= challenge.maxAttempts) {
        return { ok: false, error: Errors.otpAttemptsExceeded() };
      }

      const attempts = challenge.attemptCount + 1;
      const matches = safeEqualHex(otpVerifier(this.deps.pepper, challenge.id, input.otp), challenge.verifier);
      if (!matches) {
        const exhausted = attempts >= challenge.maxAttempts;
        await this.exec(
          `UPDATE "AuthChallenges"
              SET "attemptCount" = $attempts,
                  "invalidatedAt" = CASE WHEN $exhausted THEN NOW() ELSE "invalidatedAt" END
            WHERE "id" = $id`,
          { id: challenge.id, attempts, exhausted },
          t,
        );
        audits.push(['CONTACT_OTP_FAILED', { userId: ctx.userId, requestId: meta.requestId, reasonCode: 'MISMATCH' }]);
        return { ok: false, error: exhausted ? Errors.otpAttemptsExceeded() : Errors.otpInvalid() };
      }

      await this.exec(
        `UPDATE "AuthChallenges" SET "consumedAt" = NOW(), "attemptCount" = $attempts WHERE "id" = $id`,
        { id: challenge.id, attempts },
        t,
      );

      if (challenge.channel === 'SMS') {
        const mobile = normalizeIndianMobile(challenge.destinationNormalized);
        const national = mobile ? mobile.national : challenge.destinationNormalized;
        await this.exec(
          `UPDATE "Users" SET "mobile" = $mobile, "isMobileVerified" = TRUE, "updatedAt" = NOW() WHERE "id" = $id`,
          { id: ctx.userId, mobile: national },
          t,
        );
        await this.exec(
          `INSERT INTO "AuthIdentities" ("id","userId","type","valueNormalized","verifiedAt","isPrimary")
           VALUES ($id, $userId, 'PHONE', $val, NOW(), TRUE)
           ON CONFLICT ("type","valueNormalized") DO UPDATE
              SET "userId" = $userId, "verifiedAt" = NOW(), "updatedAt" = NOW()`,
          { id: crypto.randomUUID(), userId: ctx.userId, val: challenge.destinationNormalized },
          t,
        );
        audits.push(['CONTACT_VERIFIED', { userId: ctx.userId, requestId: meta.requestId, reasonCode: 'SMS' }]);
        return { ok: true, value: { isMobileVerified: true } };
      } else {
        await this.exec(
          `UPDATE "Users" SET "email" = $email, "isEmailVerified" = TRUE, "updatedAt" = NOW() WHERE "id" = $id`,
          { id: ctx.userId, email: challenge.destinationNormalized },
          t,
        );
        await this.exec(
          `INSERT INTO "AuthIdentities" ("id","userId","type","valueNormalized","verifiedAt","isPrimary")
           VALUES ($id, $userId, 'EMAIL', $val, NOW(), TRUE)
           ON CONFLICT ("type","valueNormalized") DO UPDATE
              SET "userId" = $userId, "verifiedAt" = NOW(), "updatedAt" = NOW()`,
          { id: crypto.randomUUID(), userId: ctx.userId, val: challenge.destinationNormalized },
          t,
        );
        audits.push(['CONTACT_VERIFIED', { userId: ctx.userId, requestId: meta.requestId, reasonCode: 'EMAIL' }]);
        return { ok: true, value: { isEmailVerified: true } };
      }
    });

    await this.flushAudits(audits);
    if (!outcome.ok) throw outcome.error;
    return outcome.value;
  }

  // ── MPIN Reset (Authenticated User Only) ──────────────────────────────────

  /**
   * Request OTP for MPIN reset. The backend strictly determines the user and registered
   * contact from the Bearer token, ignoring any contact info or userId passed by the client.
   */
  async requestMpinResetOtp(ctx: AuthContext, meta: RequestMeta): Promise<{ challengeId: string; sentTo: string; expiresIn: number }> {
    // Refresh user row to get current contacts
    const [user] = await this.query<{ mobile: string | null; email: string | null; name: string | null }>(
      `SELECT "mobile", "email", "name" FROM "Users" WHERE "id" = $id`,
      { id: ctx.userId },
    );
    if (!user) throw Errors.sessionRevoked();

    let channel: 'SMS' | 'EMAIL';
    let destNormalized: string;
    let sentTo: string;
    let nationalNumber: string | undefined;

    if (user.mobile) {
      const mobile = normalizeIndianMobile(user.mobile);
      channel = 'SMS';
      destNormalized = mobile ? mobile.e164 : user.mobile;
      nationalNumber = mobile ? mobile.national : user.mobile;
      // Mask: "******3210"
      const digits = (mobile ? mobile.national : user.mobile).replace(/\D/g, '');
      const last4 = digits.slice(-4);
      sentTo = '*'.repeat(Math.max(4, digits.length - 4)) + last4;
    } else if (user.email && isRealEmail(user.email)) {
      channel = 'EMAIL';
      destNormalized = normalizeEmail(user.email) || user.email;
      const [local, domain] = destNormalized.split('@');
      const firstChar = local.charAt(0) || '';
      sentTo = `${firstChar}***@${domain || ''}`;
    } else {
      throw new AuthError('AUTH_VALIDATION_FAILED', 400, 'No registered contact found for this account.');
    }

    const phoneKey = this.hashed(destNormalized);
    const testCode = nationalNumber ? this.deps.testNumbers.get(nationalNumber) : undefined;
    if (!testCode) {
      await this.deps.limiter.cooldown(`rl:mpin:reset:cooldown:${ctx.userId}:${phoneKey}`, AUTH_V1.OTP_RESEND_COOLDOWN_SECONDS);
    }

    const rules: RateLimitRule[] = [
      ...AUTH_V1.RATE_LIMITS.otpRequestIp.map((r, i) => ({ ...r, key: `rl:mpin:reset:ip:${i}:${this.hashed(meta.ip)}` })),
      { windowSeconds: 15 * 60, max: 5, key: `rl:mpin:reset:user:${ctx.userId}` },
    ];
    await this.deps.limiter.enforce(rules);

    const challengeId = crypto.randomUUID();
    const code = (channel === 'SMS' && testCode) ? testCode : generateOtp();

    await this.sequelize.transaction(async (t) => {
      await this.exec(
        `UPDATE "AuthChallenges" SET "supersededAt" = NOW()
          WHERE "userId" = $userId AND "purpose" = 'MPIN_RESET'
            AND "consumedAt" IS NULL AND "supersededAt" IS NULL AND "invalidatedAt" IS NULL`,
        { userId: ctx.userId },
        t,
      );
      await this.exec(
        `INSERT INTO "AuthChallenges"
           ("id","userId","channel","purpose","destinationNormalized","verifier","maxAttempts","expiresAt","sendStatus")
         VALUES ($id, $userId, $channel, 'MPIN_RESET', $dest, $verifier, $maxAttempts,
                 NOW() + make_interval(secs => CAST($ttl AS DOUBLE PRECISION)), $sendStatus)`,
        {
          id: challengeId,
          userId: ctx.userId,
          channel,
          dest: destNormalized,
          verifier: otpVerifier(this.deps.pepper, challengeId, code),
          maxAttempts: AUTH_V1.OTP_MAX_ATTEMPTS,
          ttl: AUTH_V1.OTP_TTL_SECONDS,
          sendStatus: (channel === 'SMS' && testCode) ? 'SENT' : 'CREATED',
        },
        t,
      );
    });

    if (channel === 'SMS' && !testCode && nationalNumber) {
      const result = await this.deps.sms.sendOtp({
        destination: nationalNumber,
        code,
        idempotencyKey: challengeId,
      });
      const sendStatus = result.accepted ? 'SENT' : result.ambiguous ? 'UNKNOWN' : 'FAILED';
      await this.exec(
        `UPDATE "AuthChallenges"
            SET "sendStatus" = $status, "providerMessageId" = $msgId,
                "invalidatedAt" = CASE WHEN $failed THEN NOW() ELSE "invalidatedAt" END
          WHERE "id" = $id`,
        { id: challengeId, status: sendStatus, msgId: result.providerMessageId ?? null, failed: sendStatus === 'FAILED' },
      );
      if (sendStatus === 'FAILED') throw Errors.otpSendFailed();
    } else if (channel === 'EMAIL') {
      try {
        await sendOtp(destNormalized, code, undefined, user.name || undefined);
        await this.exec(`UPDATE "AuthChallenges" SET "sendStatus" = 'SENT' WHERE "id" = $id`, { id: challengeId });
      } catch (err) {
        this.deps.logger.error('Failed to send MPIN reset email', { message: (err as Error).message });
      }
    }

    await this.audit('MPIN_RESET_OTP_REQUESTED', { userId: ctx.userId, requestId: meta.requestId, reasonCode: channel });
    return {
      challengeId,
      sentTo,
      expiresIn: AUTH_V1.OTP_TTL_SECONDS,
    };
  }

  /**
   * Reset MPIN for an authenticated user using the verified OTP challenge.
   * Weak MPIN checked first (422) before consuming OTP. Replay attacks and cross-tenant
   * challenge reuse are strictly rejected.
   */
  async resetMpinAuthenticated(
    ctx: AuthContext,
    input: { challengeId: string; otp: string; newMpin: string },
    meta: RequestMeta,
  ): Promise<void> {
    assertAcceptableNewMpin(input.newMpin); // Rejects 123456, 111111 etc. with 422 before OTP is consumed
    await this.deps.limiter.enforce([
      ...AUTH_V1.RATE_LIMITS.otpVerifyIp.map((r, i) => ({ ...r, key: `rl:otp:verify:ip:${i}:${this.hashed(meta.ip)}` })),
      ...AUTH_V1.RATE_LIMITS.otpVerifyChallenge.map((r, i) => ({ ...r, key: `rl:otp:verify:challenge:${i}:${input.challengeId}` })),
      ...AUTH_V1.RATE_LIMITS.mpinTokenIp.map((r, i) => ({ ...r, key: `rl:mpin:reset:ip:${i}:${this.hashed(meta.ip)}` })),
    ]);

    const hash = await hashMpin(input.newMpin);
    const audits: AuditBuffer = [];

    const outcome = await this.sequelize.transaction(async (t): Promise<Outcome<null>> => {
      const rows = await this.query<{
        id: string;
        userId: string | null;
        channel: string;
        purpose: string;
        destinationNormalized: string;
        verifier: string;
        attemptCount: number;
        maxAttempts: number;
        consumedAt: Date | null;
        invalidatedAt: Date | null;
        supersededAt: Date | null;
        isExpired: boolean;
      }>(
        `SELECT "id","userId","channel","purpose","destinationNormalized","verifier","attemptCount","maxAttempts",
                "consumedAt","invalidatedAt","supersededAt", ("expiresAt" <= NOW()) AS "isExpired"
           FROM "AuthChallenges" WHERE "id" = $id FOR UPDATE`,
        { id: input.challengeId },
        t,
      );
      const challenge = rows[0];
      if (!challenge || challenge.purpose !== 'MPIN_RESET') {
        return { ok: false, error: new AuthError('AUTH_OTP_INVALID', 400, 'Invalid or expired verification challenge.') };
      }
      // Challenge ownership check: challenge MUST belong to the authenticated user!
      if (challenge.userId && challenge.userId !== ctx.userId) {
        return { ok: false, error: Errors.challengeForbidden() };
      }
      if (challenge.consumedAt || challenge.supersededAt || challenge.invalidatedAt || challenge.isExpired) {
        return { ok: false, error: new AuthError('AUTH_OTP_EXPIRED', 400, 'Verification code has expired or has already been used.') };
      }
      if (challenge.attemptCount >= challenge.maxAttempts) {
        return { ok: false, error: Errors.otpAttemptsExceeded() };
      }

      const attempts = challenge.attemptCount + 1;
      const matches = safeEqualHex(otpVerifier(this.deps.pepper, challenge.id, input.otp), challenge.verifier);
      if (!matches) {
        const exhausted = attempts >= challenge.maxAttempts;
        await this.exec(
          `UPDATE "AuthChallenges"
              SET "attemptCount" = $attempts,
                  "invalidatedAt" = CASE WHEN $exhausted THEN NOW() ELSE "invalidatedAt" END
            WHERE "id" = $id`,
          { id: challenge.id, attempts, exhausted },
          t,
        );
        audits.push(['MPIN_RESET_OTP_FAILED', { userId: ctx.userId, requestId: meta.requestId, reasonCode: 'MISMATCH' }]);
        return { ok: false, error: exhausted ? Errors.otpAttemptsExceeded() : Errors.otpInvalid() };
      }

      await this.exec(
        `UPDATE "AuthChallenges" SET "consumedAt" = NOW(), "attemptCount" = $attempts WHERE "id" = $id`,
        { id: challenge.id, attempts },
        t,
      );

      // Write new MPIN credential
      await this.writeMpinCredential(t, ctx.userId, hash, false);
      // Reset lockout and failure counter
      await this.exec(
        `UPDATE "AuthMpinCredentials" SET "failCount" = 0, "lockedUntil" = NULL WHERE "userId" = $userId`,
        { userId: ctx.userId },
        t,
      );
      // Clear legacy SHA-256 PIN and drop biometric flag
      await this.exec(
        `UPDATE "Users" SET "mpin" = NULL, "biometricEnabled" = FALSE WHERE "id" = $id`,
        { id: ctx.userId },
        t,
      );

      audits.push(['MPIN_RESET', { userId: ctx.userId, sessionId: ctx.sessionId, requestId: meta.requestId }]);
      return { ok: true, value: null };
    });

    await this.flushAudits(audits);
    if (!outcome.ok) throw outcome.error;
  }

  /**
   * Direct MPIN login: look up the user by mobile, verify their PIN, and issue a full session.
   * Only available when the account is fully set up (email + MPIN configured).
   * Accounts that never completed setup must use OTP login instead (which then prompts for setup).
   */
  async loginWithMpin(input: { mobile: string; mpin: string }, meta: RequestMeta): Promise<TokenPairResponse> {
    const mobile = normalizeIndianMobile(input.mobile);
    if (!mobile) throw new AuthError('AUTH_VALIDATION_FAILED', 400, 'Please enter a valid mobile number');

    // Enforce per-user and per-IP rate limits using the same rule sets as changeMpin.
    const phoneKey = this.hashed(mobile.e164);
    await this.deps.limiter.enforce([
      ...AUTH_V1.RATE_LIMITS.mpinVerifyUser.map((r, i) => ({ ...r, key: `rl:mpin:login:user:${i}:${phoneKey}` })),
      ...AUTH_V1.RATE_LIMITS.mpinVerifyIp.map((r, i) => ({ ...r, key: `rl:mpin:login:ip:${i}:${this.hashed(meta.ip)}` })),
    ]);

    const audits: AuditBuffer = [];
    const outcome = await this.sequelize.transaction(async (t): Promise<Outcome<{ userId: string; sessionId: string; response: HomeResponse }>> => {
      // Resolve user but never create one: MPIN login is for existing accounts only.
      const resolved = await this.resolveUser(mobile, t, false);
      if (!resolved.ok) return { ok: false, error: Errors.mpinInvalid() }; // don't reveal unknown number

      const user = await this.lockedUser(t, resolved.value.user.id);
      if (!user || isBlockedStatus(user.status)) return { ok: false, error: Errors.accountLocked() };

      // Account must be fully set up before MPIN login is available.
      if (!isRealEmail(user.email)) return { ok: false, error: Errors.setupIncomplete() };
      if (!user.mpinSet) return { ok: false, error: Errors.mpinNotSet() };

      const checked = await this.checkMpin(t, user, input.mpin, meta, audits);
      if (!checked.ok) return checked;

      const session = await this.createSession(user, t);
      return { ok: true, value: { userId: user.id, sessionId: session.sessionId, response: session.response } };
    });

    await this.flushAudits(audits);
    if (!outcome.ok) throw outcome.error;

    OIDCAuthProvider.clearSessionCache(outcome.value.userId, outcome.value.sessionId);
    await this.audit('MPIN_LOGIN', { userId: outcome.value.userId, requestId: meta.requestId });
    await this.audit('SESSION_CREATED', {
      userId: outcome.value.userId,
      sessionId: outcome.value.sessionId,
      requestId: meta.requestId,
      reasonCode: 'MPIN_LOGIN',
    });
    return tokenPairOf(outcome.value.response);
  }

  // ── Social login (Google / Apple via Firebase) ────────────────────────────────

  /**
   * Verify a Firebase ID token (from Google or Apple sign-in on the client), find or create the
   * user by email, link the social identity, and issue a v1 session.
   *
   * The flow mirrors OTP verify: fully-set-up accounts get `nextStep: HOME` with a token pair;
   * accounts missing an MPIN get `nextStep: SETUP` with a one-time setup token.
   */
  async socialLogin(
    input: { idToken: string; provider: 'google' | 'apple'; email?: string; fullName?: string; fcmToken?: string },
    meta: RequestMeta,
  ): Promise<HomeResponse | SetupRequiredResponse> {
    await this.deps.limiter.enforce(
      AUTH_V1.RATE_LIMITS.socialLoginIp.map((r, i) => ({ ...r, key: `rl:social:ip:${i}:${this.hashed(meta.ip)}` })),
    );

    // Dynamically import firebase-admin/auth to avoid hard dependency at module level.
    let decodedToken: { uid: string; email?: string; name?: string; picture?: string };
    try {
      const { getAuth } = await import('firebase-admin/auth');
      decodedToken = await getAuth().verifyIdToken(input.idToken);
    } catch (error) {
      const name = (error as Error).name ?? '';
      // Firebase not initialized at all → provider unavailable; bad token → invalid.
      if (name === 'FirebaseAppError' || name === 'FirebaseError') {
        throw Errors.socialProviderUnavailable();
      }
      throw Errors.socialTokenInvalid();
    }

    // Resolve email: Google always provides one; Apple may use a private relay or hide it entirely.
    let userEmail =
      decodedToken.email || input.email || (input.provider === 'apple' ? `${decodedToken.uid}@apple.firebase.local` : undefined);
    if (!userEmail) throw Errors.socialTokenInvalid();
    userEmail = userEmail.trim().toLowerCase();

    const userName = decodedToken.name || input.fullName || userEmail.split('@')[0];
    const picture = (decodedToken as Record<string, unknown>).picture as string | undefined;

    type SocialResult =
      | { kind: 'session'; response: HomeResponse; userId: string; sessionId: string }
      | { kind: 'setup'; response: SetupRequiredResponse; userId: string };

    const outcome = await this.sequelize.transaction(async (t): Promise<Outcome<SocialResult>> => {
      // Advisory lock on the email to serialise concurrent sign-ups for the same address.
      await this.exec(`SELECT pg_advisory_xact_lock(hashtext($k))`, { k: `auth:email:${userEmail}` }, t);

      // 1. Try existing identity link first (fastest path for returning users).
      const linked = await this.query<UserRow>(
        `SELECT ${USER_COLUMNS} FROM "AuthIdentities" i JOIN "Users" u ON u."id" = i."userId"
          WHERE i."type" = $type AND i."valueNormalized" = $value`,
        { type: input.provider.toUpperCase(), value: decodedToken.uid },
        t,
      );
      let user = linked[0];

      if (!user) {
        // 2. Existing user by email (may have been created by OTP or legacy flows).
        const byEmail = await this.query<UserRow>(
          `SELECT ${USER_COLUMNS} FROM "Users" u WHERE lower(u."email") = $email ORDER BY u."createdAt" ASC LIMIT 1`,
          { email: userEmail },
          t,
        );
        user = byEmail[0];

        if (user && user.role !== 'EV_USER') return { ok: false, error: Errors.accountLocked() };

        if (!user) {
          // 3. Create a new user.
          const id = crypto.randomUUID();
          await this.exec(
            `INSERT INTO "Users" ("id","name","email","accountType","role","status","tenantId","walletBalance","vehicles","avatar","fcmToken","createdAt","updatedAt")
             VALUES ($id, $name, $email, 'Individual', 'EV_USER', 'Active', 1, 0, 0, $avatar, $fcm, NOW(), NOW())`,
            { id, name: userName, email: userEmail, avatar: picture ?? null, fcm: input.fcmToken ?? null },
            t,
          );
          user = { id, name: userName, email: userEmail, mobile: null, role: 'EV_USER', status: 'Active', tenantId: 1, mpin: null, mpinSet: false, currentSessionId: null };
        } else {
          // Update avatar and fcmToken if provided and not already set.
          const updates: string[] = [];
          const binds: Record<string, unknown> = { id: user.id };
          if (input.fcmToken) { updates.push(`"fcmToken" = $fcm`); binds.fcm = input.fcmToken; }
          if (picture && !('avatar' in user)) { updates.push(`"avatar" = $avatar`); binds.avatar = picture; }
          if (updates.length > 0) {
            await this.exec(`UPDATE "Users" SET ${updates.join(', ')}, "updatedAt" = NOW() WHERE "id" = $id`, binds, t);
          }
        }

        // Link the social identity (idempotent via ON CONFLICT).
        await this.query<{ id: string }>(
          `INSERT INTO "AuthIdentities" ("id","userId","type","valueNormalized","verifiedAt","isPrimary")
           VALUES ($id, $userId, $type, $value, NOW(), FALSE)
           ON CONFLICT ("type","valueNormalized") DO NOTHING RETURNING "id"`,
          { id: crypto.randomUUID(), userId: user.id, type: input.provider.toUpperCase(), value: decodedToken.uid },
          t,
        );
      } else {
        // Returning user via identity link; update fcmToken if changed.
        if (input.fcmToken) {
          await this.exec(
            `UPDATE "Users" SET "fcmToken" = $fcm, "updatedAt" = NOW() WHERE "id" = $id`,
            { id: user.id, fcm: input.fcmToken },
            t,
          );
        }
      }

      if (isBlockedStatus(user.status)) return { ok: false, error: Errors.accountLocked() };

      // Social login supplies a verified email, so update it if the user had a placeholder.
      if (!isRealEmail(user.email) && isRealEmail(userEmail)) {
        await this.exec(`UPDATE "Users" SET "email" = $email, "updatedAt" = NOW() WHERE "id" = $id`, { email: userEmail, id: user.id }, t);
        user = { ...user, email: userEmail };
      }

      const needsName = !user.name || user.name.trim() === '';
      const needsMpin = !user.mpinSet;
      if (needsName || needsMpin) {
        const setupToken = await this.issueOneTimeToken(t, user.id, AUTH_V1.SETUP_SCOPE, AUTH_V1.SETUP_TOKEN_TTL_SECONDS);
        return {
          ok: true,
          value: {
            kind: 'setup',
            userId: user.id,
            response: { nextStep: 'SETUP', setupToken, needsName, needsEmail: false, needsMpin },
          },
        };
      }

      const session = await this.createSession({ ...user, email: userEmail, mpinSet: true }, t);
      return {
        ok: true,
        value: { kind: 'session', userId: user.id, sessionId: session.sessionId, response: session.response },
      };
    });

    if (!outcome.ok) throw outcome.error;

    const { value } = outcome;
    if (value.kind === 'session') {
      OIDCAuthProvider.clearSessionCache(value.userId, value.sessionId);
      await this.audit('SOCIAL_LOGIN', { userId: value.userId, requestId: meta.requestId, reasonCode: input.provider.toUpperCase() });
      await this.audit('SESSION_CREATED', {
        userId: value.userId,
        sessionId: value.sessionId,
        requestId: meta.requestId,
        reasonCode: `SOCIAL_${input.provider.toUpperCase()}`,
      });
    } else {
      await this.audit('SOCIAL_LOGIN', {
        userId: value.userId,
        requestId: meta.requestId,
        reasonCode: `${input.provider.toUpperCase()}_SETUP_REQUIRED`,
      });
    }
    return value.response;
  }

  // ── Housekeeping ─────────────────────────────────────────────────────────────

  async purgeExpired(): Promise<void> {
    await this.exec(`DELETE FROM "AuthChallenges" WHERE "expiresAt" < NOW() - INTERVAL '1 day'`, {});
    await this.exec(`DELETE FROM "AuthIdempotencyRecords" WHERE "expiresAt" < NOW()`, {});
    await this.exec(`DELETE FROM "AuthSetupTokens" WHERE "expiresAt" < NOW() - INTERVAL '1 day'`, {});
  }

  private bearer(authorization: string | undefined): string | null {
    if (!authorization || !authorization.toLowerCase().startsWith('bearer ')) return null;
    return authorization.substring(7).trim() || null;
  }

  /** Audit rows carry ids and reason codes only: never OTPs, tokens, PINs or phone numbers. */
  private async flushAudits(entries: AuditBuffer): Promise<void> {
    for (const [eventType, fields] of entries) await this.audit(eventType, fields);
  }

  private async audit(eventType: string, fields: AuditFields): Promise<void> {
    try {
      await this.exec(
        `INSERT INTO "AuthAuditEvents" ("id","eventType","userId","sessionId","requestId","reasonCode")
         VALUES ($id, $eventType, $userId, $sessionId, $requestId, $reasonCode)`,
        {
          id: crypto.randomUUID(),
          eventType,
          userId: fields.userId ?? null,
          sessionId: fields.sessionId ?? null,
          requestId: fields.requestId ?? null,
          reasonCode: fields.reasonCode ?? null,
        },
      );
    } catch (error) {
      this.deps.logger.warn('auth-v1: audit write failed', { eventType, reason: (error as Error).name });
    }
  }
}
