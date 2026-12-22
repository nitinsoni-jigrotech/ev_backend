import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { AUTH_V1, BLOCKED_STATUSES } from '../authV1Constants.js';
import { getJwtSecret } from '../../common/config/index.js';
import { query, queryAll, withTransaction } from '../../common/db/index.js';
import { clearSessionCache } from '../../common/middleware/authMiddleware.js';
import {
  generateOpaqueToken,
  generateOtp,
  otpVerifier,
  pseudonymize,
  safeEqualHex,
  sha256Hex,
} from '../../common/utils/crypto.js';
import { sendOtp } from '../../common/integrations/email.js';
import { initFirebase, verifyGoogleTokenInfo, verifyOidcJwtViaJwks } from '../../common/integrations/firebase.js';
import { AuthError, Errors } from '../authV1Errors.js';
import {
  assertAcceptableNewMpin,
  compileNamedSql,
  hashMpin,
  isRealEmail,
  legacyMobileForms,
  legacyMpinMatches,
  normalizeEmail,
  normalizeIndianMobile,
  verifyMpinHash,
} from '../authV1Helpers.js';

const USER_COLUMNS = `u."id", u."name", u."email", u."mobile", u."role", u."status", u."tenantId", u."mpin", u."currentSessionId",
  (u."mpin" IS NOT NULL OR EXISTS (SELECT 1 FROM "AuthMpinCredentials" c WHERE c."userId" = u."id" AND c."hash" IS NOT NULL)) AS "mpinSet"`;

export function isBlockedStatus(status) {
  return BLOCKED_STATUSES.has(String(status ?? '').toLowerCase());
}

export function accountStatusOf(user) {
  const status = String(user?.status ?? '').toLowerCase();
  if (status === 'blocked' || status === 'suspended') return 'LOCKED';
  if (isBlockedStatus(user?.status)) return 'DISABLED';
  const hasName = Boolean(user?.name && user.name.trim() !== '');
  return hasName && isRealEmail(user?.email) && user?.mpinSet ? 'ACTIVE' : 'PENDING_SETUP';
}

function tokenPairOf({
  accessToken,
  refreshToken,
  accessTokenExpiresIn,
  refreshTokenExpiresIn,
}) {
  return { accessToken, refreshToken, accessTokenExpiresIn, refreshTokenExpiresIn };
}

export class AuthV1Service {
  constructor(deps = {}) {
    this.deps = {
      ...deps,
      limiter: deps.limiter || deps.rateLimiter,
      sms: deps.sms || deps.smsProvider,
    };
  }

  async _query(sql, bind = {}, tx = null) {
    const compiled = compileNamedSql(sql, bind);
    return queryAll(compiled.sql, compiled.params, tx);
  }

  async _exec(sql, bind = {}, tx = null) {
    const compiled = compileNamedSql(sql, bind);
    await query(compiled.sql, compiled.params, tx);
  }

  _hashed(value) {
    return pseudonymize(this.deps.pepper, value);
  }

  async requestOtp(input, meta) {
    const mobile = normalizeIndianMobile(input.mobile);
    if (!mobile) {
      throw new AuthError('AUTH_VALIDATION_FAILED', 400, 'Please enter a valid mobile number');
    }
    const purpose = input.purpose ?? 'LOGIN';
    const phoneKey = this._hashed(mobile.e164);
    const testCode = this.deps.testNumbers?.get?.(mobile.national);

    if (!testCode) {
      await this.deps.limiter.cooldown(
        `rl:otp:cooldown:${purpose}:${phoneKey}`,
        AUTH_V1.OTP_RESEND_COOLDOWN_SECONDS,
      );
    }

    const rules = [
      ...(testCode
        ? []
        : AUTH_V1.RATE_LIMITS.otpRequestPhone.map((r, i) => ({
            ...r,
            key: `rl:otp:send:phone:${i}:${phoneKey}`,
          }))),
      ...AUTH_V1.RATE_LIMITS.otpRequestIp.map((r, i) => ({
        ...r,
        key: `rl:otp:send:ip:${i}:${this._hashed(meta.ip)}`,
      })),
    ];
    await this.deps.limiter.enforce(rules);

    const challengeId = crypto.randomUUID();
    const code = testCode ?? generateOtp();

    await withTransaction(async (tx) => {
      await this._exec(
        `UPDATE "AuthChallenges" SET "supersededAt" = NOW()
          WHERE "destinationNormalized" = $dest AND "purpose" = $purpose
            AND "consumedAt" IS NULL AND "supersededAt" IS NULL AND "invalidatedAt" IS NULL`,
        { dest: mobile.e164, purpose },
        tx,
      );
      await this._exec(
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
        tx,
      );
    });

    let sendStatus = 'SENT';
    if (!testCode) {
      const result = await this.deps.sms.sendOtp({
        destination: mobile.national,
        code,
        idempotencyKey: challengeId,
      });
      sendStatus = result.accepted ? 'SENT' : result.ambiguous ? 'UNKNOWN' : 'FAILED';
      await this._exec(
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

    await this._audit('OTP_REQUESTED', { requestId: meta.requestId, reasonCode: sendStatus });
    if (sendStatus === 'FAILED') throw Errors.otpSendFailed();

    return {
      challengeId,
      expiresIn: AUTH_V1.OTP_TTL_SECONDS,
      resendAvailableIn: AUTH_V1.OTP_RESEND_COOLDOWN_SECONDS,
    };
  }

  async verifyOtp(input, meta) {
    await this.deps.limiter.enforce([
      ...AUTH_V1.RATE_LIMITS.otpVerifyIp.map((r, i) => ({
        ...r,
        key: `rl:otp:verify:ip:${i}:${this._hashed(meta.ip)}`,
      })),
      ...AUTH_V1.RATE_LIMITS.otpVerifyChallenge.map((r, i) => ({
        ...r,
        key: `rl:otp:verify:challenge:${i}:${input.challengeId}`,
      })),
    ]);

    const audits = [];
    const outcome = await withTransaction(async (tx) => {
      const consumed = await this._consumeChallenge(tx, input, 'LOGIN', meta, audits);
      if (!consumed.ok) return consumed;

      const resolved = await this._resolveUser(consumed.value.mobile, tx, true);
      if (!resolved.ok) return resolved;
      const { user } = resolved.value;

      if (isBlockedStatus(user.status)) return { ok: false, error: Errors.accountLocked() };

      const needsName = !user.name || user.name.trim() === '';
      const needsEmail = !isRealEmail(user.email);
      const needsMpin = !user.mpinSet;
      if (needsName || needsEmail || needsMpin) {
        const setupToken = await this._issueOneTimeToken(
          tx,
          user.id,
          AUTH_V1.SETUP_SCOPE,
          AUTH_V1.SETUP_TOKEN_TTL_SECONDS,
        );
        return {
          ok: true,
          value: {
            kind: 'setup',
            userId: user.id,
            response: { nextStep: 'SETUP', setupToken, needsName, needsEmail, needsMpin },
          },
        };
      }

      const session = await this._createSession(user, tx);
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

    await this._flushAudits(audits);
    if (!outcome.ok) throw outcome.error;

    const { value } = outcome;
    if (value.kind === 'session') {
      clearSessionCache(value.userId);
      await this._audit('OTP_VERIFIED', { userId: value.userId, requestId: meta.requestId });
      await this._audit('SESSION_CREATED', {
        userId: value.userId,
        sessionId: value.sessionId,
        requestId: meta.requestId,
        reasonCode: 'OTP_LOGIN',
      });
    } else {
      const reasons = [];
      if (value.response.needsName) reasons.push('NAME');
      if (value.response.needsEmail) reasons.push('EMAIL');
      if (value.response.needsMpin) reasons.push('MPIN');
      await this._audit('OTP_VERIFIED', {
        userId: value.userId,
        requestId: meta.requestId,
        reasonCode: reasons.length > 0 ? `SETUP_${reasons.join('_')}` : 'SETUP',
      });
    }
    return value.response;
  }

  async _consumeChallenge(tx, input, purpose, meta, audits) {
    const rows = await this._query(
      `SELECT "id","destinationNormalized","verifier","purpose","attemptCount","maxAttempts",
              "consumedAt","invalidatedAt","supersededAt", ("expiresAt" <= NOW()) AS "isExpired"
         FROM "AuthChallenges" WHERE "id" = $id FOR UPDATE`,
      { id: input.challengeId },
      tx,
    );
    const challenge = rows[0];
    if (!challenge || challenge.purpose !== purpose) return { ok: false, error: Errors.otpInvalid() };
    if (
      challenge.consumedAt ||
      challenge.supersededAt ||
      challenge.invalidatedAt ||
      challenge.isExpired
    ) {
      return { ok: false, error: Errors.otpExpired() };
    }
    if (challenge.attemptCount >= challenge.maxAttempts) {
      return { ok: false, error: Errors.otpAttemptsExceeded() };
    }

    const attempts = challenge.attemptCount + 1;
    const matches = safeEqualHex(
      otpVerifier(this.deps.pepper, challenge.id, input.otp),
      challenge.verifier,
    );
    if (!matches) {
      const exhausted = attempts >= challenge.maxAttempts;
      await this._exec(
        `UPDATE "AuthChallenges"
            SET "attemptCount" = $attempts,
                "invalidatedAt" = CASE WHEN $exhausted THEN NOW() ELSE "invalidatedAt" END
          WHERE "id" = $id`,
        { id: challenge.id, attempts, exhausted },
        tx,
      );
      audits.push(['OTP_FAILED', { requestId: meta.requestId, reasonCode: 'MISMATCH' }]);
      return {
        ok: false,
        error: exhausted ? Errors.otpAttemptsExceeded() : Errors.otpInvalid(),
      };
    }

    await this._exec(
      `UPDATE "AuthChallenges" SET "consumedAt" = NOW(), "attemptCount" = $attempts WHERE "id" = $id`,
      { id: challenge.id, attempts },
      tx,
    );
    const mobile = normalizeIndianMobile(challenge.destinationNormalized);
    if (!mobile) return { ok: false, error: Errors.otpInvalid() };
    return { ok: true, value: { mobile } };
  }

  async _issueOneTimeToken(tx, userId, scope, ttlSeconds) {
    const token = generateOpaqueToken(32);
    await this._exec(
      `UPDATE "AuthSetupTokens" SET "consumedAt" = NOW()
        WHERE "userId" = $userId AND "scope" = $scope AND "consumedAt" IS NULL`,
      { userId, scope },
      tx,
    );
    await this._exec(
      `INSERT INTO "AuthSetupTokens" ("id","userId","tokenHash","scope","expiresAt")
       VALUES ($id, $userId, $hash, $scope, NOW() + make_interval(secs => CAST($ttl AS DOUBLE PRECISION)))`,
      { id: crypto.randomUUID(), userId, hash: sha256Hex(token), scope, ttl: ttlSeconds },
      tx,
    );
    return token;
  }

  async _consumeOneTimeToken(tx, token, scope) {
    const rows = await this._query(
      `UPDATE "AuthSetupTokens" SET "consumedAt" = NOW()
        WHERE "tokenHash" = $hash AND "scope" = $scope AND "consumedAt" IS NULL AND "expiresAt" > NOW()
        RETURNING "userId"`,
      { hash: sha256Hex(token), scope },
      tx,
    );
    return rows[0]?.userId;
  }

  async _resolveUser(mobile, tx, create) {
    await this._exec(
      `SELECT pg_advisory_xact_lock(hashtext($k))`,
      { k: `auth:phone:${mobile.e164}` },
      tx,
    );

    const linked = await this._query(
      `SELECT ${USER_COLUMNS} FROM "AuthIdentities" i JOIN "Users" u ON u."id" = i."userId"
        WHERE i."type" = 'PHONE' AND i."valueNormalized" = $value`,
      { value: mobile.e164 },
      tx,
    );
    if (linked[0]) return { ok: true, value: { user: linked[0], isNewUser: false } };

    const [national, e164, prefixed] = legacyMobileForms(mobile);
    const legacy = await this._query(
      `SELECT ${USER_COLUMNS} FROM "Users" u
        WHERE u."mobile" IN ($a, $b, $c) ORDER BY u."createdAt" ASC LIMIT 2`,
      { a: national, b: e164, c: prefixed },
      tx,
    );
    if (legacy.length > 1) {
      this.deps.logger?.warn?.('auth-v1: multiple legacy users share one mobile; linking the oldest', {
        phone: this._hashed(mobile.e164),
      });
    }

    let user = legacy[0];
    let isNewUser = false;
    if (user) {
      if (user.role !== 'EV_USER') return { ok: false, error: Errors.accountLocked() };
    } else {
      if (!create) return { ok: false, error: Errors.otpInvalid() };
      const id = crypto.randomUUID();
      await this._exec(
        `INSERT INTO "Users" ("id","name","mobile","countryCode","accountType","role","status","tenantId","walletBalance","createdAt","updatedAt")
         VALUES ($id, '', $mobile, '+91', 'Individual', 'EV_USER', 'Active', 1, 0, NOW(), NOW())`,
        { id, mobile: mobile.national },
        tx,
      );
      user = {
        id,
        name: '',
        email: null,
        mobile: mobile.national,
        role: 'EV_USER',
        status: 'Active',
        tenantId: 1,
        mpin: null,
        mpinSet: false,
        currentSessionId: null,
      };
      isNewUser = true;
    }

    const inserted = await this._query(
      `INSERT INTO "AuthIdentities" ("id","userId","type","valueNormalized","verifiedAt","isPrimary")
       VALUES ($id, $userId, 'PHONE', $value, NOW(), TRUE)
       ON CONFLICT ("type","valueNormalized") DO NOTHING RETURNING "id"`,
      { id: crypto.randomUUID(), userId: user.id, value: mobile.e164 },
      tx,
    );
    if (inserted.length === 0) {
      return { ok: false, error: Errors.unavailable() };
    }
    return { ok: true, value: { user, isNewUser } };
  }

  async _createSession(user, tx) {
    await this._exec(
      `UPDATE "AuthRefreshTokens" SET "revokedAt" = NOW()
        WHERE "revokedAt" IS NULL AND "sessionId" IN
              (SELECT "id" FROM "AuthSessions" WHERE "userId" = $userId AND "revokedAt" IS NULL)`,
      { userId: user.id },
      tx,
    );
    await this._exec(
      `UPDATE "AuthSessions" SET "revokedAt" = NOW(), "revokedReason" = 'REPLACED_BY_NEW_DEVICE'
        WHERE "userId" = $userId AND "revokedAt" IS NULL`,
      { userId: user.id },
      tx,
    );

    const sessionId = crypto.randomUUID();
    await this._exec(
      `INSERT INTO "AuthSessions" ("id","userId","deviceId","expiresAt")
       VALUES ($id, $userId, $deviceId, NOW() + make_interval(secs => CAST($ttl AS DOUBLE PRECISION)))`,
      {
        id: sessionId,
        userId: user.id,
        deviceId: 'unknown',
        ttl: AUTH_V1.REFRESH_TOKEN_TTL_SECONDS,
      },
      tx,
    );
    const refreshToken = await this._insertRefreshToken(sessionId, null, tx);
    await this._exec(
      `UPDATE "Users" SET "currentSessionId" = $sid, "lastLogin" = NOW() WHERE "id" = $userId`,
      { sid: sessionId, userId: user.id },
      tx,
    );

    return {
      sessionId,
      response: {
        nextStep: 'HOME',
        accessToken: this._signAccessToken(user, sessionId),
        refreshToken,
        accessTokenExpiresIn: AUTH_V1.ACCESS_TOKEN_TTL_SECONDS,
        refreshTokenExpiresIn: AUTH_V1.REFRESH_TOKEN_TTL_SECONDS,
      },
    };
  }

  async _insertRefreshToken(sessionId, rotatedFrom, tx) {
    const token = generateOpaqueToken(48);
    await this._exec(
      `INSERT INTO "AuthRefreshTokens" ("id","sessionId","tokenHash","rotatedFrom","expiresAt")
       VALUES ($id, $sessionId, $hash, $rotatedFrom,
               (SELECT "expiresAt" FROM "AuthSessions" WHERE "id" = $sessionId))`,
      { id: crypto.randomUUID(), sessionId, hash: sha256Hex(token), rotatedFrom },
      tx,
    );
    return token;
  }

  _signAccessToken(user, sessionId) {
    const email = isRealEmail(user.email) ? user.email : '';
    const role = user.role || 'EV_USER';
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
      getJwtSecret(),
      {
        algorithm: 'HS256',
        expiresIn: AUTH_V1.ACCESS_TOKEN_TTL_SECONDS,
        notBefore: 0,
        issuer: AUTH_V1.ISSUER,
        audience: AUTH_V1.AUDIENCE,
        jwtid: crypto.randomUUID(),
      },
    );
  }

  async _invalidateLegacyPointer(userId, sessionId, tx = null) {
    await this._exec(
      `UPDATE "Users" SET "currentSessionId" = $sentinel WHERE "id" = $userId AND "currentSessionId" = $sid`,
      { sentinel: `revoked:${crypto.randomUUID()}`, userId, sid: sessionId },
      tx,
    );
  }

  async _revokeSession(sessionId, userId, reason, tx) {
    await this._exec(
      `UPDATE "AuthSessions" SET "revokedAt" = NOW(), "revokedReason" = $reason
        WHERE "id" = $id AND "revokedAt" IS NULL`,
      { id: sessionId, reason },
      tx,
    );
    await this._exec(
      `UPDATE "AuthRefreshTokens" SET "revokedAt" = NOW() WHERE "sessionId" = $id AND "revokedAt" IS NULL`,
      { id: sessionId },
      tx,
    );
    await this._invalidateLegacyPointer(userId, sessionId, tx);
  }

  async refresh(input, meta) {
    const tokenHash = sha256Hex(input.refreshToken);
    await this.deps.limiter.enforce([
      ...AUTH_V1.RATE_LIMITS.refreshIp.map((r, i) => ({
        ...r,
        key: `rl:refresh:ip:${i}:${this._hashed(meta.ip)}`,
      })),
      ...AUTH_V1.RATE_LIMITS.refreshToken.map((r, i) => ({
        ...r,
        key: `rl:refresh:token:${i}:${tokenHash.slice(0, 32)}`,
      })),
    ]);

    const outcome = await withTransaction(async (tx) => {
      const rows = await this._query(
        `SELECT rt."id" AS "tokenId", rt."sessionId", s."userId", rt."usedAt", rt."revokedAt" AS "tokenRevokedAt",
                (rt."expiresAt" <= NOW()) AS "tokenExpired",
                s."revokedAt" AS "sessionRevokedAt", (s."expiresAt" <= NOW()) AS "sessionExpired",
                FLOOR(EXTRACT(EPOCH FROM (s."expiresAt" - NOW()))) AS "sessionRemaining"
           FROM "AuthRefreshTokens" rt JOIN "AuthSessions" s ON s."id" = rt."sessionId"
          WHERE rt."tokenHash" = $hash FOR UPDATE OF rt, s`,
        { hash: tokenHash },
        tx,
      );
      const row = rows[0];
      if (!row) return { ok: false, error: Errors.refreshInvalid() };
      if (row.sessionRevokedAt) return { ok: false, error: Errors.sessionRevoked() };

      if (row.usedAt) {
        await this._revokeSession(row.sessionId, row.userId, 'REFRESH_REUSE', tx);
        return { ok: false, error: Errors.refreshReuse(), audit: 'REFRESH_REUSE_DETECTED' };
      }
      if (row.tokenRevokedAt) return { ok: false, error: Errors.sessionRevoked() };
      if (row.tokenExpired || row.sessionExpired) {
        return { ok: false, error: Errors.refreshExpired() };
      }

      const users = await this._query(
        `SELECT ${USER_COLUMNS} FROM "Users" u WHERE u."id" = $id`,
        { id: row.userId },
        tx,
      );
      const user = users[0];
      if (!user || isBlockedStatus(user.status)) {
        await this._revokeSession(row.sessionId, row.userId, 'ACCOUNT_LOCKED', tx);
        return { ok: false, error: Errors.accountLocked() };
      }
      if (user.currentSessionId && user.currentSessionId !== row.sessionId) {
        await this._revokeSession(row.sessionId, row.userId, 'REPLACED_BY_LEGACY_LOGIN', tx);
        return { ok: false, error: Errors.sessionRevoked() };
      }

      await this._exec(
        `UPDATE "AuthRefreshTokens" SET "usedAt" = NOW() WHERE "id" = $id`,
        { id: row.tokenId },
        tx,
      );
      const refreshToken = await this._insertRefreshToken(row.sessionId, row.tokenId, tx);
      await this._exec(
        `UPDATE "AuthSessions" SET "lastSeenAt" = NOW() WHERE "id" = $id`,
        { id: row.sessionId },
        tx,
      );

      return {
        ok: true,
        value: {
          userId: user.id,
          sessionId: row.sessionId,
          response: {
            accessToken: this._signAccessToken(user, row.sessionId),
            refreshToken,
            accessTokenExpiresIn: AUTH_V1.ACCESS_TOKEN_TTL_SECONDS,
            refreshTokenExpiresIn: Math.max(1, Number(row.sessionRemaining)),
          },
        },
      };
    });

    if (!outcome.ok) {
      clearSessionCache();
      if (outcome.audit) await this._audit(outcome.audit, { requestId: meta.requestId });
      throw outcome.error;
    }
    clearSessionCache(outcome.value.userId);
    await this._audit('REFRESH_ROTATED', {
      userId: outcome.value.userId,
      sessionId: outcome.value.sessionId,
      requestId: meta.requestId,
    });
    return outcome.value.response;
  }

  async authenticateAccess(authorization) {
    const token = this._bearer(authorization);
    if (!token) throw Errors.unauthorized();

    let payload;
    try {
      payload = jwt.verify(token, getJwtSecret(), {
        algorithms: ['HS256'],
        issuer: AUTH_V1.ISSUER,
        audience: AUTH_V1.AUDIENCE,
      });
    } catch (e) {
      if (e instanceof jwt.TokenExpiredError || e?.name === 'TokenExpiredError') {
        throw Errors.accessTokenExpired();
      }
      throw Errors.unauthorized();
    }
    if (
      payload.scope !== AUTH_V1.ACCESS_SCOPE ||
      typeof payload.sid !== 'string' ||
      typeof payload.sub !== 'string'
    ) {
      throw Errors.unauthorized();
    }

    const rows = await this._query(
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
      await withTransaction((tx) =>
        this._revokeSession(row.sessionId, row.id, 'REPLACED_BY_LEGACY_LOGIN', tx),
      );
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

  async logout(input, meta) {
    let sessionId;
    const token = this._bearer(input.authorization);
    if (token) {
      try {
        const payload = jwt.verify(token, getJwtSecret(), {
          algorithms: ['HS256'],
          issuer: AUTH_V1.ISSUER,
          audience: AUTH_V1.AUDIENCE,
          ignoreExpiration: true,
        });
        if (typeof payload.sid === 'string') sessionId = payload.sid;
      } catch {
        // fallback to refreshToken
      }
    }
    if (!sessionId && input.refreshToken) {
      const rows = await this._query(
        `SELECT "sessionId" FROM "AuthRefreshTokens" WHERE "tokenHash" = $hash`,
        { hash: sha256Hex(input.refreshToken) },
      );
      sessionId = rows[0]?.sessionId;
    }
    if (!sessionId) throw Errors.unauthorized();

    const revoked = await withTransaction(async (tx) => {
      const rows = await this._query(
        `SELECT "userId" FROM "AuthSessions" WHERE "id" = $id AND "revokedAt" IS NULL FOR UPDATE`,
        { id: sessionId },
        tx,
      );
      if (!rows[0]) return undefined;
      await this._revokeSession(sessionId, rows[0].userId, 'LOGOUT', tx);
      return rows[0].userId;
    });

    if (revoked) {
      clearSessionCache(revoked);
      await this._audit('SESSION_REVOKED', {
        userId: revoked,
        sessionId,
        requestId: meta.requestId,
        reasonCode: 'LOGOUT',
      });
    }
  }

  async currentUser(ctx) {
    const rows = await this._query(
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

  async _checkMpin(tx, user, mpin, meta, audits) {
    await this._exec(
      `INSERT INTO "AuthMpinCredentials" ("userId") VALUES ($userId) ON CONFLICT ("userId") DO NOTHING`,
      { userId: user.id },
      tx,
    );
    const [cred] = await this._query(
      `SELECT "hash", "failCount",
              ("lockedUntil" IS NOT NULL AND "lockedUntil" > NOW()) AS "isLocked",
              CEIL(EXTRACT(EPOCH FROM ("lockedUntil" - NOW()))) AS "lockRemaining"
         FROM "AuthMpinCredentials" WHERE "userId" = $userId FOR UPDATE`,
      { userId: user.id },
      tx,
    );
    if (cred.isLocked) {
      return { ok: false, error: Errors.mpinLocked(Math.max(1, Number(cred.lockRemaining ?? 1))) };
    }

    let matches;
    if (cred.hash) matches = await verifyMpinHash(cred.hash, mpin);
    else if (user.mpin) matches = legacyMpinMatches(user.id, mpin, user.mpin);
    else return { ok: false, error: Errors.mpinNotSet() };

    if (matches) {
      await this._exec(
        `UPDATE "AuthMpinCredentials" SET "failCount" = 0, "lockedUntil" = NULL, "updatedAt" = NOW() WHERE "userId" = $userId`,
        { userId: user.id },
        tx,
      );
      return { ok: true, value: null };
    }

    const failures = cred.failCount + 1;
    const lock = failures >= AUTH_V1.MPIN_MAX_FAILURES;
    await this._exec(
      `UPDATE "AuthMpinCredentials"
          SET "failCount" = CASE WHEN $lock THEN 0 ELSE $failures END,
              "lockedUntil" = CASE WHEN $lock THEN NOW() + make_interval(secs => CAST($secs AS DOUBLE PRECISION)) ELSE "lockedUntil" END,
              "updatedAt" = NOW()
        WHERE "userId" = $userId`,
      { userId: user.id, lock, failures, secs: AUTH_V1.MPIN_LOCK_SECONDS },
      tx,
    );
    audits.push([
      lock ? 'MPIN_LOCKED' : 'MPIN_FAILED',
      {
        userId: user.id,
        requestId: meta.requestId,
        reasonCode: lock ? 'MAX_FAILURES' : 'MISMATCH',
      },
    ]);
    return {
      ok: false,
      error: lock ? Errors.mpinLocked(AUTH_V1.MPIN_LOCK_SECONDS) : Errors.mpinInvalid(),
    };
  }

  async _writeMpinCredential(tx, userId, hash, onlyIfUnset) {
    const rows = await this._query(
      `INSERT INTO "AuthMpinCredentials" ("userId","hash","configuredAt","failCount","lockedUntil","updatedAt")
       VALUES ($userId, $hash, NOW(), 0, NULL, NOW())
       ON CONFLICT ("userId") DO UPDATE
          SET "hash" = EXCLUDED."hash", "configuredAt" = NOW(), "failCount" = 0, "lockedUntil" = NULL, "updatedAt" = NOW()
        ${onlyIfUnset ? `WHERE "AuthMpinCredentials"."hash" IS NULL` : ''}
       RETURNING "userId"`,
      { userId, hash },
      tx,
    );
    return rows.length > 0;
  }

  async _lockedUser(tx, userId) {
    const rows = await this._query(
      `SELECT ${USER_COLUMNS} FROM "Users" u WHERE u."id" = $id FOR UPDATE OF u`,
      { id: userId },
      tx,
    );
    return rows[0];
  }

  async completeSetup(input, meta) {
    await this.deps.limiter.enforce(
      AUTH_V1.RATE_LIMITS.mpinTokenIp.map((r, i) => ({
        ...r,
        key: `rl:mpin:setup:ip:${i}:${this._hashed(meta.ip)}`,
      })),
    );

    let mpinHash;
    let mpinError;
    if (input.mpin !== undefined) {
      try {
        assertAcceptableNewMpin(input.mpin);
        mpinHash = await hashMpin(input.mpin);
      } catch (e) {
        if (!(e instanceof AuthError)) throw e;
        mpinError = e;
      }
    }

    const outcome = await withTransaction(async (tx) => {
      const userId = await this._consumeOneTimeToken(tx, input.setupToken, AUTH_V1.SETUP_SCOPE);
      if (!userId) return { ok: false, error: Errors.setupTokenExpired() };
      const user = await this._lockedUser(tx, userId);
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
        await this._exec(
          `UPDATE "Users" SET "name" = $name, "updatedAt" = NOW() WHERE "id" = $id`,
          { name: trimmed, id: userId },
          tx,
        );
        name = trimmed;
      }

      let email = user.email;
      if (needsEmail) {
        if (input.email === undefined) throw Errors.setupFieldRequired('email');
        const normalized = normalizeEmail(input.email);
        if (!normalized) throw Errors.emailInvalid();
        const taken = await this._query(
          `SELECT "id" FROM "Users" WHERE lower("email") = $email AND "id" <> $id LIMIT 1`,
          { email: normalized, id: userId },
          tx,
        );
        if (taken.length > 0) throw Errors.emailInUse();
        try {
          await this._exec(
            `UPDATE "Users" SET "email" = $email, "updatedAt" = NOW() WHERE "id" = $id`,
            { email: normalized, id: userId },
            tx,
          );
        } catch (e) {
          if (e?.code === '23505' || e?.name === 'SequelizeUniqueConstraintError') {
            throw Errors.emailInUse();
          }
          throw e;
        }
        email = normalized;
      }

      if (needsMpin) {
        if (input.mpin === undefined) throw Errors.setupFieldRequired('mpin');
        if (mpinError) throw mpinError;
        if (!mpinHash) throw Errors.validation();
        if (!(await this._writeMpinCredential(tx, userId, mpinHash, true))) {
          return { ok: false, error: Errors.setupComplete() };
        }
      }

      const session = await this._createSession({ ...user, name, email, mpinSet: true }, tx);
      const fields = [needsName ? 'NAME' : null, needsEmail ? 'EMAIL' : null, needsMpin ? 'MPIN' : null]
        .filter(Boolean)
        .join('+');
      return {
        ok: true,
        value: { userId, sessionId: session.sessionId, fields, response: session.response },
      };
    });
    if (!outcome.ok) throw outcome.error;

    clearSessionCache(outcome.value.userId);
    const ids = { userId: outcome.value.userId, requestId: meta.requestId };
    await this._audit('SETUP_COMPLETED', { ...ids, reasonCode: outcome.value.fields });
    await this._audit('SESSION_CREATED', {
      ...ids,
      sessionId: outcome.value.sessionId,
      reasonCode: 'SETUP',
    });
    return tokenPairOf(outcome.value.response);
  }

  async changeMpin(ctx, input, meta) {
    assertAcceptableNewMpin(input.newMpin);
    if (input.currentMpin === input.newMpin) {
      throw new AuthError(
        'AUTH_MPIN_WEAK',
        422,
        'The new MPIN must be different from the current one.',
      );
    }
    await this.deps.limiter.enforce([
      ...AUTH_V1.RATE_LIMITS.mpinVerifyUser.map((r, i) => ({
        ...r,
        key: `rl:mpin:verify:user:${i}:${ctx.userId}`,
      })),
      ...AUTH_V1.RATE_LIMITS.mpinVerifyIp.map((r, i) => ({
        ...r,
        key: `rl:mpin:verify:ip:${i}:${this._hashed(meta.ip)}`,
      })),
    ]);
    const hash = await hashMpin(input.newMpin);

    const audits = [];
    const outcome = await withTransaction(async (tx) => {
      const user = await this._lockedUser(tx, ctx.userId);
      if (!user) return { ok: false, error: Errors.sessionRevoked() };
      const checked = await this._checkMpin(tx, user, input.currentMpin, meta, audits);
      if (!checked.ok) return checked;
      await this._writeMpinCredential(tx, user.id, hash, false);
      await this._exec(`UPDATE "Users" SET "mpin" = NULL WHERE "id" = $id`, { id: user.id }, tx);
      return { ok: true, value: null };
    });
    await this._flushAudits(audits);
    if (!outcome.ok) throw outcome.error;
    await this._audit('MPIN_CHANGED', {
      userId: ctx.userId,
      sessionId: ctx.sessionId,
      requestId: meta.requestId,
    });
  }

  async resetMpin(input, meta) {
    assertAcceptableNewMpin(input.mpin);
    await this.deps.limiter.enforce([
      ...AUTH_V1.RATE_LIMITS.otpVerifyIp.map((r, i) => ({
        ...r,
        key: `rl:otp:verify:ip:${i}:${this._hashed(meta.ip)}`,
      })),
      ...AUTH_V1.RATE_LIMITS.otpVerifyChallenge.map((r, i) => ({
        ...r,
        key: `rl:otp:verify:challenge:${i}:${input.challengeId}`,
      })),
      ...AUTH_V1.RATE_LIMITS.mpinTokenIp.map((r, i) => ({
        ...r,
        key: `rl:mpin:reset:ip:${i}:${this._hashed(meta.ip)}`,
      })),
    ]);
    const hash = await hashMpin(input.mpin);

    const audits = [];
    const outcome = await withTransaction(async (tx) => {
      const consumed = await this._consumeChallenge(tx, input, 'MPIN_RESET', meta, audits);
      if (!consumed.ok) return consumed;
      const resolved = await this._resolveUser(consumed.value.mobile, tx, false);
      if (!resolved.ok) return resolved;
      const user = await this._lockedUser(tx, resolved.value.user.id);
      if (!user || isBlockedStatus(user.status)) return { ok: false, error: Errors.accountLocked() };
      if (!isRealEmail(user.email)) return { ok: false, error: Errors.setupIncomplete() };

      await this._writeMpinCredential(tx, user.id, hash, false);
      await this._exec(
        `UPDATE "Users" SET "mpin" = NULL, "biometricEnabled" = FALSE WHERE "id" = $id`,
        { id: user.id },
        tx,
      );
      const session = await this._createSession({ ...user, mpinSet: true }, tx);
      return {
        ok: true,
        value: { userId: user.id, sessionId: session.sessionId, response: session.response },
      };
    });
    await this._flushAudits(audits);
    if (!outcome.ok) throw outcome.error;

    clearSessionCache(outcome.value.userId);
    const ids = { userId: outcome.value.userId, requestId: meta.requestId };
    await this._audit('OTP_VERIFIED', { ...ids, reasonCode: 'MPIN_RESET' });
    await this._audit('MPIN_RESET', ids);
    await this._audit('SESSION_CREATED', {
      ...ids,
      sessionId: outcome.value.sessionId,
      reasonCode: 'MPIN_RESET',
    });
    return tokenPairOf(outcome.value.response);
  }

  async verifyMpin(ctx, input, meta) {
    if (!input.mpin || typeof input.mpin !== 'string' || !/^\d{4,6}$/.test(input.mpin)) {
      throw Errors.validation();
    }
    await this.deps.limiter.enforce([
      ...AUTH_V1.RATE_LIMITS.mpinVerifyUser.map((r, i) => ({
        ...r,
        key: `rl:mpin:verify:user:${i}:${ctx.userId}`,
      })),
      ...AUTH_V1.RATE_LIMITS.mpinVerifyIp.map((r, i) => ({
        ...r,
        key: `rl:mpin:verify:ip:${i}:${this._hashed(meta.ip)}`,
      })),
    ]);

    const audits = [];
    const outcome = await withTransaction(async (tx) => {
      const user = await this._lockedUser(tx, ctx.userId);
      if (!user) return { ok: false, error: Errors.sessionRevoked() };

      await this._exec(
        `INSERT INTO "AuthMpinCredentials" ("userId") VALUES ($userId) ON CONFLICT ("userId") DO NOTHING`,
        { userId: user.id },
        tx,
      );
      const [cred] = await this._query(
        `SELECT "hash", "failCount",
                ("lockedUntil" IS NOT NULL AND "lockedUntil" > NOW()) AS "isLocked",
                CEIL(EXTRACT(EPOCH FROM ("lockedUntil" - NOW()))) AS "lockRemaining"
           FROM "AuthMpinCredentials" WHERE "userId" = $userId FOR UPDATE`,
        { userId: user.id },
        tx,
      );
      if (cred.isLocked) {
        return { ok: false, error: Errors.mpinLocked(Math.max(1, Number(cred.lockRemaining ?? 1))) };
      }

      let matches;
      if (cred.hash) matches = await verifyMpinHash(cred.hash, input.mpin);
      else if (user.mpin) matches = legacyMpinMatches(user.id, input.mpin, user.mpin);
      else return { ok: false, error: Errors.mpinNotSet() };

      if (matches) {
        await this._exec(
          `UPDATE "AuthMpinCredentials" SET "failCount" = 0, "lockedUntil" = NULL WHERE "userId" = $userId`,
          { userId: user.id },
          tx,
        );
        audits.push([
          'MPIN_VERIFIED',
          { userId: user.id, sessionId: ctx.sessionId, requestId: meta.requestId },
        ]);
        return { ok: true, value: null };
      }

      const failures = cred.failCount + 1;
      const lock = failures >= AUTH_V1.MPIN_MAX_FAILURES;
      const remaining = Math.max(0, AUTH_V1.MPIN_MAX_FAILURES - failures);
      await this._exec(
        `UPDATE "AuthMpinCredentials"
            SET "failCount" = CASE WHEN $lock THEN 0 ELSE $failures END,
                "lockedUntil" = CASE WHEN $lock THEN NOW() + make_interval(secs => CAST($secs AS DOUBLE PRECISION)) ELSE "lockedUntil" END
          WHERE "userId" = $userId`,
        { userId: user.id, lock, failures, secs: AUTH_V1.MPIN_LOCK_SECONDS },
        tx,
      );
      audits.push([
        lock ? 'MPIN_LOCKED' : 'MPIN_FAILED',
        {
          userId: user.id,
          requestId: meta.requestId,
          reasonCode: lock ? 'MAX_FAILURES' : 'MISMATCH',
        },
      ]);
      return {
        ok: false,
        error: lock
          ? Errors.mpinLocked(AUTH_V1.MPIN_LOCK_SECONDS)
          : Errors.mpinVerifyFailed(remaining),
      };
    });

    await this._flushAudits(audits);
    if (!outcome.ok) throw outcome.error;
  }

  async requestContactVerification(ctx, input, meta) {
    let channel;
    let destNormalized;
    let nationalNumber;

    if (input.contactType === 'mobile') {
      const mobile = normalizeIndianMobile(input.contactValue);
      if (!mobile) {
        throw new AuthError('AUTH_VALIDATION_FAILED', 400, 'Please enter a valid mobile number');
      }
      channel = 'SMS';
      destNormalized = mobile.e164;
      nationalNumber = mobile.national;

      const [a, b, c] = legacyMobileForms(mobile);
      const existing = await this._query(
        `SELECT "id" FROM "Users" WHERE "mobile" IN ($a, $b, $c) AND "id" <> $userId LIMIT 1`,
        { a, b, c, userId: ctx.userId },
      );
      if (existing.length > 0) throw Errors.mobileInUse();
    } else if (input.contactType === 'email') {
      const email = normalizeEmail(input.contactValue);
      if (!email) throw Errors.emailInvalid();
      channel = 'EMAIL';
      destNormalized = email;

      const existing = await this._query(
        `SELECT "id" FROM "Users" WHERE lower("email") = $email AND "id" <> $userId LIMIT 1`,
        { email, userId: ctx.userId },
      );
      if (existing.length > 0) throw Errors.emailInUse();
    } else {
      throw Errors.validation();
    }

    const destKey = this._hashed(destNormalized);
    const testCode = nationalNumber ? this.deps.testNumbers?.get?.(nationalNumber) : undefined;
    if (!testCode) {
      await this.deps.limiter.cooldown(
        `rl:contact:cooldown:${ctx.userId}:${destKey}`,
        AUTH_V1.OTP_RESEND_COOLDOWN_SECONDS,
      );
    }

    const rules = [
      ...AUTH_V1.RATE_LIMITS.otpRequestIp.map((r, i) => ({
        ...r,
        key: `rl:contact:ip:${i}:${this._hashed(meta.ip)}`,
      })),
      { windowSeconds: 15 * 60, max: 5, key: `rl:contact:user:${ctx.userId}` },
    ];
    await this.deps.limiter.enforce(rules);

    const challengeId = crypto.randomUUID();
    const code = channel === 'SMS' && testCode ? testCode : generateOtp();

    await withTransaction(async (tx) => {
      await this._exec(
        `UPDATE "AuthChallenges" SET "supersededAt" = NOW()
          WHERE "userId" = $userId AND "purpose" = 'CONTACT_VERIFY'
            AND "consumedAt" IS NULL AND "supersededAt" IS NULL AND "invalidatedAt" IS NULL`,
        { userId: ctx.userId },
        tx,
      );
      await this._exec(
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
          sendStatus: channel === 'SMS' && testCode ? 'SENT' : 'CREATED',
        },
        tx,
      );
    });

    if (channel === 'SMS' && !testCode && nationalNumber) {
      const result = await this.deps.sms.sendOtp({
        destination: nationalNumber,
        code,
        idempotencyKey: challengeId,
      });
      const sendStatus = result.accepted ? 'SENT' : result.ambiguous ? 'UNKNOWN' : 'FAILED';
      await this._exec(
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
      if (sendStatus === 'FAILED') throw Errors.otpSendFailed();
    } else if (channel === 'EMAIL') {
      try {
        await sendOtp(destNormalized, code, undefined, ctx.user?.name || undefined);
        await this._exec(`UPDATE "AuthChallenges" SET "sendStatus" = 'SENT' WHERE "id" = $id`, {
          id: challengeId,
        });
      } catch (err) {
        this.deps.logger?.error?.('Failed to send contact verification email', {
          message: err?.message,
        });
      }
    }

    await this._audit('CONTACT_OTP_REQUESTED', {
      userId: ctx.userId,
      requestId: meta.requestId,
      reasonCode: channel,
    });
    return {
      challengeId,
      expiresIn: AUTH_V1.OTP_TTL_SECONDS,
    };
  }

  async verifyContactAndUpdate(ctx, input, meta) {
    await this.deps.limiter.enforce([
      ...AUTH_V1.RATE_LIMITS.otpVerifyIp.map((r, i) => ({
        ...r,
        key: `rl:contact:verify:ip:${i}:${this._hashed(meta.ip)}`,
      })),
      ...AUTH_V1.RATE_LIMITS.otpVerifyChallenge.map((r, i) => ({
        ...r,
        key: `rl:contact:verify:challenge:${i}:${input.challengeId}`,
      })),
    ]);

    const audits = [];
    const outcome = await withTransaction(async (tx) => {
      const rows = await this._query(
        `SELECT "id","userId","channel","purpose","destinationNormalized","verifier","attemptCount","maxAttempts",
                "consumedAt","invalidatedAt","supersededAt", ("expiresAt" <= NOW()) AS "isExpired"
           FROM "AuthChallenges" WHERE "id" = $id FOR UPDATE`,
        { id: input.challengeId },
        tx,
      );
      const challenge = rows[0];
      if (!challenge || challenge.purpose !== 'CONTACT_VERIFY') {
        return {
          ok: false,
          error: new AuthError('AUTH_OTP_INVALID', 400, 'Invalid or expired verification challenge.'),
        };
      }
      if (challenge.userId && challenge.userId !== ctx.userId) {
        return { ok: false, error: Errors.challengeForbidden() };
      }
      if (
        challenge.consumedAt ||
        challenge.supersededAt ||
        challenge.invalidatedAt ||
        challenge.isExpired
      ) {
        return {
          ok: false,
          error: new AuthError(
            'AUTH_OTP_EXPIRED',
            400,
            'Verification code has expired or has already been used.',
          ),
        };
      }
      if (challenge.attemptCount >= challenge.maxAttempts) {
        return { ok: false, error: Errors.otpAttemptsExceeded() };
      }

      const attempts = challenge.attemptCount + 1;
      const matches = safeEqualHex(
        otpVerifier(this.deps.pepper, challenge.id, input.otp),
        challenge.verifier,
      );
      if (!matches) {
        const exhausted = attempts >= challenge.maxAttempts;
        await this._exec(
          `UPDATE "AuthChallenges"
              SET "attemptCount" = $attempts,
                  "invalidatedAt" = CASE WHEN $exhausted THEN NOW() ELSE "invalidatedAt" END
            WHERE "id" = $id`,
          { id: challenge.id, attempts, exhausted },
          tx,
        );
        audits.push([
          'CONTACT_OTP_FAILED',
          { userId: ctx.userId, requestId: meta.requestId, reasonCode: 'MISMATCH' },
        ]);
        return {
          ok: false,
          error: exhausted ? Errors.otpAttemptsExceeded() : Errors.otpInvalid(),
        };
      }

      await this._exec(
        `UPDATE "AuthChallenges" SET "consumedAt" = NOW(), "attemptCount" = $attempts WHERE "id" = $id`,
        { id: challenge.id, attempts },
        tx,
      );

      if (challenge.channel === 'SMS') {
        const mobile = normalizeIndianMobile(challenge.destinationNormalized);
        const national = mobile ? mobile.national : challenge.destinationNormalized;
        await this._exec(
          `UPDATE "Users" SET "mobile" = $mobile, "isMobileVerified" = TRUE, "updatedAt" = NOW() WHERE "id" = $id`,
          { id: ctx.userId, mobile: national },
          tx,
        );
        await this._exec(
          `INSERT INTO "AuthIdentities" ("id","userId","type","valueNormalized","verifiedAt","isPrimary")
           VALUES ($id, $userId, 'PHONE', $val, NOW(), TRUE)
           ON CONFLICT ("type","valueNormalized") DO UPDATE
              SET "userId" = $userId, "verifiedAt" = NOW(), "updatedAt" = NOW()`,
          {
            id: crypto.randomUUID(),
            userId: ctx.userId,
            val: challenge.destinationNormalized,
          },
          tx,
        );
        audits.push([
          'CONTACT_VERIFIED',
          { userId: ctx.userId, requestId: meta.requestId, reasonCode: 'SMS' },
        ]);
        return { ok: true, value: { isMobileVerified: true } };
      }

      await this._exec(
        `UPDATE "Users" SET "email" = $email, "isEmailVerified" = TRUE, "updatedAt" = NOW() WHERE "id" = $id`,
        { id: ctx.userId, email: challenge.destinationNormalized },
        tx,
      );
      await this._exec(
        `INSERT INTO "AuthIdentities" ("id","userId","type","valueNormalized","verifiedAt","isPrimary")
         VALUES ($id, $userId, 'EMAIL', $val, NOW(), TRUE)
         ON CONFLICT ("type","valueNormalized") DO UPDATE
            SET "userId" = $userId, "verifiedAt" = NOW(), "updatedAt" = NOW()`,
        {
          id: crypto.randomUUID(),
          userId: ctx.userId,
          val: challenge.destinationNormalized,
        },
        tx,
      );
      audits.push([
        'CONTACT_VERIFIED',
        { userId: ctx.userId, requestId: meta.requestId, reasonCode: 'EMAIL' },
      ]);
      return { ok: true, value: { isEmailVerified: true } };
    });

    await this._flushAudits(audits);
    if (!outcome.ok) throw outcome.error;
    return outcome.value;
  }

  async requestMpinResetOtp(ctx, meta) {
    const [user] = await this._query(
      `SELECT "mobile", "email", "name" FROM "Users" WHERE "id" = $id`,
      { id: ctx.userId },
    );
    if (!user) throw Errors.sessionRevoked();

    let channel;
    let destNormalized;
    let sentTo;
    let nationalNumber;

    if (user.mobile) {
      const mobile = normalizeIndianMobile(user.mobile);
      channel = 'SMS';
      destNormalized = mobile ? mobile.e164 : user.mobile;
      nationalNumber = mobile ? mobile.national : user.mobile;
      const digits = (mobile ? mobile.national : user.mobile).replace(/\D/g, '');
      const last4 = digits.slice(-4);
      sentTo = '*'.repeat(Math.max(4, digits.length - 4)) + last4;
    } else if (user.email && isRealEmail(user.email)) {
      channel = 'EMAIL';
      destNormalized = normalizeEmail(user.email) || user.email;
      const [local, domain] = destNormalized.split('@');
      sentTo = `${local.charAt(0)}***@${domain || ''}`;
    } else {
      throw new AuthError(
        'AUTH_VALIDATION_FAILED',
        400,
        'No registered contact found for this account.',
      );
    }

    const phoneKey = this._hashed(destNormalized);
    const testCode = nationalNumber ? this.deps.testNumbers?.get?.(nationalNumber) : undefined;
    if (!testCode) {
      await this.deps.limiter.cooldown(
        `rl:mpin:reset:cooldown:${ctx.userId}:${phoneKey}`,
        AUTH_V1.OTP_RESEND_COOLDOWN_SECONDS,
      );
    }

    const rules = [
      ...AUTH_V1.RATE_LIMITS.otpRequestIp.map((r, i) => ({
        ...r,
        key: `rl:mpin:reset:ip:${i}:${this._hashed(meta.ip)}`,
      })),
      { windowSeconds: 15 * 60, max: 5, key: `rl:mpin:reset:user:${ctx.userId}` },
    ];
    await this.deps.limiter.enforce(rules);

    const challengeId = crypto.randomUUID();
    const code = channel === 'SMS' && testCode ? testCode : generateOtp();

    await withTransaction(async (tx) => {
      await this._exec(
        `UPDATE "AuthChallenges" SET "supersededAt" = NOW()
          WHERE "userId" = $userId AND "purpose" = 'MPIN_RESET'
            AND "consumedAt" IS NULL AND "supersededAt" IS NULL AND "invalidatedAt" IS NULL`,
        { userId: ctx.userId },
        tx,
      );
      await this._exec(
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
          sendStatus: channel === 'SMS' && testCode ? 'SENT' : 'CREATED',
        },
        tx,
      );
    });

    if (channel === 'SMS' && !testCode && nationalNumber) {
      const result = await this.deps.sms.sendOtp({
        destination: nationalNumber,
        code,
        idempotencyKey: challengeId,
      });
      const sendStatus = result.accepted ? 'SENT' : result.ambiguous ? 'UNKNOWN' : 'FAILED';
      await this._exec(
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
      if (sendStatus === 'FAILED') throw Errors.otpSendFailed();
    } else if (channel === 'EMAIL') {
      try {
        await sendOtp(destNormalized, code, undefined, user.name || undefined);
        await this._exec(`UPDATE "AuthChallenges" SET "sendStatus" = 'SENT' WHERE "id" = $id`, {
          id: challengeId,
        });
      } catch (err) {
        this.deps.logger?.error?.('Failed to send MPIN reset email', { message: err?.message });
      }
    }

    await this._audit('MPIN_RESET_OTP_REQUESTED', {
      userId: ctx.userId,
      requestId: meta.requestId,
      reasonCode: channel,
    });
    return {
      challengeId,
      sentTo,
      expiresIn: AUTH_V1.OTP_TTL_SECONDS,
    };
  }

  async resetMpinAuthenticated(ctx, input, meta) {
    assertAcceptableNewMpin(input.newMpin);
    await this.deps.limiter.enforce([
      ...AUTH_V1.RATE_LIMITS.otpVerifyIp.map((r, i) => ({
        ...r,
        key: `rl:otp:verify:ip:${i}:${this._hashed(meta.ip)}`,
      })),
      ...AUTH_V1.RATE_LIMITS.otpVerifyChallenge.map((r, i) => ({
        ...r,
        key: `rl:otp:verify:challenge:${i}:${input.challengeId}`,
      })),
      ...AUTH_V1.RATE_LIMITS.mpinTokenIp.map((r, i) => ({
        ...r,
        key: `rl:mpin:reset:ip:${i}:${this._hashed(meta.ip)}`,
      })),
    ]);

    const hash = await hashMpin(input.newMpin);
    const audits = [];

    const outcome = await withTransaction(async (tx) => {
      const rows = await this._query(
        `SELECT "id","userId","channel","purpose","destinationNormalized","verifier","attemptCount","maxAttempts",
                "consumedAt","invalidatedAt","supersededAt", ("expiresAt" <= NOW()) AS "isExpired"
           FROM "AuthChallenges" WHERE "id" = $id FOR UPDATE`,
        { id: input.challengeId },
        tx,
      );
      const challenge = rows[0];
      if (!challenge || challenge.purpose !== 'MPIN_RESET') {
        return {
          ok: false,
          error: new AuthError('AUTH_OTP_INVALID', 400, 'Invalid or expired verification challenge.'),
        };
      }
      if (challenge.userId && challenge.userId !== ctx.userId) {
        return { ok: false, error: Errors.challengeForbidden() };
      }
      if (
        challenge.consumedAt ||
        challenge.supersededAt ||
        challenge.invalidatedAt ||
        challenge.isExpired
      ) {
        return {
          ok: false,
          error: new AuthError(
            'AUTH_OTP_EXPIRED',
            400,
            'Verification code has expired or has already been used.',
          ),
        };
      }
      if (challenge.attemptCount >= challenge.maxAttempts) {
        return { ok: false, error: Errors.otpAttemptsExceeded() };
      }

      const attempts = challenge.attemptCount + 1;
      const matches = safeEqualHex(
        otpVerifier(this.deps.pepper, challenge.id, input.otp),
        challenge.verifier,
      );
      if (!matches) {
        const exhausted = attempts >= challenge.maxAttempts;
        await this._exec(
          `UPDATE "AuthChallenges"
              SET "attemptCount" = $attempts,
                  "invalidatedAt" = CASE WHEN $exhausted THEN NOW() ELSE "invalidatedAt" END
            WHERE "id" = $id`,
          { id: challenge.id, attempts, exhausted },
          tx,
        );
        audits.push([
          'MPIN_RESET_OTP_FAILED',
          { userId: ctx.userId, requestId: meta.requestId, reasonCode: 'MISMATCH' },
        ]);
        return {
          ok: false,
          error: exhausted ? Errors.otpAttemptsExceeded() : Errors.otpInvalid(),
        };
      }

      await this._exec(
        `UPDATE "AuthChallenges" SET "consumedAt" = NOW(), "attemptCount" = $attempts WHERE "id" = $id`,
        { id: challenge.id, attempts },
        tx,
      );
      await this._writeMpinCredential(tx, ctx.userId, hash, false);
      await this._exec(
        `UPDATE "AuthMpinCredentials" SET "failCount" = 0, "lockedUntil" = NULL WHERE "userId" = $userId`,
        { userId: ctx.userId },
        tx,
      );
      await this._exec(
        `UPDATE "Users" SET "mpin" = NULL, "biometricEnabled" = FALSE WHERE "id" = $id`,
        { id: ctx.userId },
        tx,
      );
      audits.push([
        'MPIN_RESET',
        { userId: ctx.userId, sessionId: ctx.sessionId, requestId: meta.requestId },
      ]);
      return { ok: true, value: null };
    });

    await this._flushAudits(audits);
    if (!outcome.ok) throw outcome.error;
  }

  async loginWithMpin(input, meta) {
    const mobile = normalizeIndianMobile(input.mobile);
    if (!mobile) {
      throw new AuthError('AUTH_VALIDATION_FAILED', 400, 'Please enter a valid mobile number');
    }

    const phoneKey = this._hashed(mobile.e164);
    await this.deps.limiter.enforce([
      ...AUTH_V1.RATE_LIMITS.mpinVerifyUser.map((r, i) => ({
        ...r,
        key: `rl:mpin:login:user:${i}:${phoneKey}`,
      })),
      ...AUTH_V1.RATE_LIMITS.mpinVerifyIp.map((r, i) => ({
        ...r,
        key: `rl:mpin:login:ip:${i}:${this._hashed(meta.ip)}`,
      })),
    ]);

    const audits = [];
    const outcome = await withTransaction(async (tx) => {
      const resolved = await this._resolveUser(mobile, tx, false);
      if (!resolved.ok) return { ok: false, error: Errors.mpinInvalid() };

      const user = await this._lockedUser(tx, resolved.value.user.id);
      if (!user || isBlockedStatus(user.status)) return { ok: false, error: Errors.accountLocked() };
      if (!isRealEmail(user.email)) return { ok: false, error: Errors.setupIncomplete() };
      if (!user.mpinSet) return { ok: false, error: Errors.mpinNotSet() };

      const checked = await this._checkMpin(tx, user, input.mpin, meta, audits);
      if (!checked.ok) return checked;

      const session = await this._createSession(user, tx);
      return {
        ok: true,
        value: { userId: user.id, sessionId: session.sessionId, response: session.response },
      };
    });

    await this._flushAudits(audits);
    if (!outcome.ok) throw outcome.error;

    clearSessionCache(outcome.value.userId);
    await this._audit('MPIN_LOGIN', { userId: outcome.value.userId, requestId: meta.requestId });
    await this._audit('SESSION_CREATED', {
      userId: outcome.value.userId,
      sessionId: outcome.value.sessionId,
      requestId: meta.requestId,
      reasonCode: 'MPIN_LOGIN',
    });
    return tokenPairOf(outcome.value.response);
  }

  async socialLogin(input, meta) {
    await this.deps.limiter.enforce(
      AUTH_V1.RATE_LIMITS.socialLoginIp.map((r, i) => ({
        ...r,
        key: `rl:social:ip:${i}:${this._hashed(meta.ip)}`,
      })),
    );

    let decodedToken;
    try {
      if (typeof this.deps.verifySocialToken === 'function') {
        decodedToken = await this.deps.verifySocialToken(input.idToken, input.provider);
      } else {
        const unverified = jwt.decode(input.idToken);
        const rawIss = String(unverified?.iss || '');
        const googleClientIds = [
          process.env.GOOGLE_CLIENT_ID,
          process.env.GOOGLE_WEB_CLIENT_ID,
          process.env.GOOGLE_ANDROID_CLIENT_ID,
          process.env.GOOGLE_IOS_CLIENT_ID,
        ].filter(Boolean);
        const appleClientIds = [
          process.env.APPLE_CLIENT_ID,
          process.env.APPLE_BUNDLE_ID,
        ].filter(Boolean);

        const isDirectGoogleIss =
          rawIss === 'https://accounts.google.com' || rawIss === 'accounts.google.com';
        const isDirectAppleIss = rawIss === 'https://appleid.apple.com';

        if (input.provider === 'google' && isDirectGoogleIss) {
          if (typeof this.deps.verifyGoogleOidcToken === 'function') {
            decodedToken = await this.deps.verifyGoogleOidcToken(input.idToken, googleClientIds);
          } else if (process.env.GOOGLE_TOKENINFO_URL) {
            decodedToken = await verifyGoogleTokenInfo({
              idToken: input.idToken,
              expectedAudiences: googleClientIds,
              tokenInfoUrl: process.env.GOOGLE_TOKENINFO_URL,
            });
          } else if (googleClientIds.length > 0) {
            decodedToken = await verifyOidcJwtViaJwks({
              idToken: input.idToken,
              expectedIssuers: ['https://accounts.google.com', 'accounts.google.com'],
              expectedAudiences: googleClientIds,
              jwksUri: process.env.GOOGLE_JWKS_URI || 'https://www.googleapis.com/oauth2/v3/certs',
            });
          } else {
            this.deps.logger?.warn?.(
              `[auth-v1] Social google token has direct Google issuer (${rawIss}) but GOOGLE_CLIENT_ID/GOOGLE_WEB_CLIENT_ID is missing in .env`,
            );
            const app = initFirebase(this.deps.logger);
            if (!app) throw Errors.socialProviderUnavailable();
            const { getAuth } = await import('firebase-admin/auth');
            decodedToken = await getAuth().verifyIdToken(input.idToken);
          }
        } else if (input.provider === 'apple' && isDirectAppleIss) {
          if (typeof this.deps.verifyAppleOidcToken === 'function') {
            decodedToken = await this.deps.verifyAppleOidcToken(input.idToken, appleClientIds);
          } else if (appleClientIds.length > 0) {
            decodedToken = await verifyOidcJwtViaJwks({
              idToken: input.idToken,
              expectedIssuers: ['https://appleid.apple.com'],
              expectedAudiences: appleClientIds,
              jwksUri: process.env.APPLE_JWKS_URI || 'https://appleid.apple.com/auth/keys',
            });
          } else {
            this.deps.logger?.warn?.(
              '[auth-v1] Social apple token has direct Apple issuer (https://appleid.apple.com) but APPLE_CLIENT_ID/APPLE_BUNDLE_ID is missing in .env',
            );
            const app = initFirebase(this.deps.logger);
            if (!app) throw Errors.socialProviderUnavailable();
            const { getAuth } = await import('firebase-admin/auth');
            decodedToken = await getAuth().verifyIdToken(input.idToken);
          }
        } else {
          const app = initFirebase(this.deps.logger);
          if (!app) {
            this.deps.logger?.error?.(
              `[auth-v1] Social ${input.provider} failed: Firebase Admin is not initialized (check FIREBASE_SERVICE_ACCOUNT_PATH in .env).`,
            );
            throw Errors.socialProviderUnavailable();
          }
          const { getAuth } = await import('firebase-admin/auth');
          decodedToken = await getAuth().verifyIdToken(input.idToken);
        }
      }
    } catch (error) {
      if (error instanceof AuthError) throw error;
      const name = error?.name ?? '';
      const code = String(error?.code ?? '');
      if (
        name === 'FirebaseAppError' ||
        name === 'FirebaseError' ||
        code === 'app/no-app' ||
        code.startsWith('app/') ||
        code === 'oidc/missing-audience-config'
      ) {
        this.deps.logger?.error?.(
          `[auth-v1] Social ${input.provider} provider unavailable: code=${code || name} message=${String(error?.message || '').slice(0, 140)}`,
        );
        throw Errors.socialProviderUnavailable();
      }
      this.deps.logger?.warn?.(
        `[auth-v1] Social ${input.provider} token verification failed: code=${code || name || 'unknown'} reason=${String(error?.message || '').slice(0, 140)}`,
      );
      throw Errors.socialTokenInvalid();
    }

    let userEmail =
      decodedToken.email ||
      input.email ||
      (input.provider === 'apple' ? `${decodedToken.uid}@apple.firebase.local` : undefined);
    if (!userEmail) {
      this.deps.logger?.warn?.(
        `[auth-v1] Social ${input.provider} rejected: verified token missing email claim`,
      );
      throw Errors.socialTokenInvalid();
    }
    userEmail = userEmail.trim().toLowerCase();

    const userName = decodedToken.name || input.fullName || userEmail.split('@')[0];
    const picture = decodedToken.picture;

    const outcome = await withTransaction(async (tx) => {
      await this._exec(
        `SELECT pg_advisory_xact_lock(hashtext($k))`,
        { k: `auth:email:${userEmail}` },
        tx,
      );

      const linked = await this._query(
        `SELECT ${USER_COLUMNS} FROM "AuthIdentities" i JOIN "Users" u ON u."id" = i."userId"
          WHERE i."type" = $type AND i."valueNormalized" = $value`,
        { type: input.provider.toUpperCase(), value: decodedToken.uid },
        tx,
      );
      let user = linked[0];

      if (!user) {
        const byEmail = await this._query(
          `SELECT ${USER_COLUMNS} FROM "Users" u WHERE lower(u."email") = $email ORDER BY u."createdAt" ASC LIMIT 1`,
          { email: userEmail },
          tx,
        );
        user = byEmail[0];

        if (user && user.role !== 'EV_USER') return { ok: false, error: Errors.accountLocked() };

        if (!user) {
          const id = crypto.randomUUID();
          await this._exec(
            `INSERT INTO "Users" ("id","name","email","accountType","role","status","tenantId","walletBalance","vehicles","avatar","fcmToken","createdAt","updatedAt")
             VALUES ($id, $name, $email, 'Individual', 'EV_USER', 'Active', 1, 0, 0, $avatar, $fcm, NOW(), NOW())`,
            {
              id,
              name: userName,
              email: userEmail,
              avatar: picture ?? null,
              fcm: input.fcmToken ?? null,
            },
            tx,
          );
          user = {
            id,
            name: userName,
            email: userEmail,
            mobile: null,
            role: 'EV_USER',
            status: 'Active',
            tenantId: 1,
            mpin: null,
            mpinSet: false,
            currentSessionId: null,
          };
        } else {
          const updates = [];
          const binds = { id: user.id };
          if (input.fcmToken) {
            updates.push(`"fcmToken" = $fcm`);
            binds.fcm = input.fcmToken;
          }
          if (updates.length > 0) {
            await this._exec(
              `UPDATE "Users" SET ${updates.join(', ')}, "updatedAt" = NOW() WHERE "id" = $id`,
              binds,
              tx,
            );
          }
        }

        await this._query(
          `INSERT INTO "AuthIdentities" ("id","userId","type","valueNormalized","verifiedAt","isPrimary")
           VALUES ($id, $userId, $type, $value, NOW(), FALSE)
           ON CONFLICT ("type","valueNormalized") DO NOTHING RETURNING "id"`,
          {
            id: crypto.randomUUID(),
            userId: user.id,
            type: input.provider.toUpperCase(),
            value: decodedToken.uid,
          },
          tx,
        );
      } else if (input.fcmToken) {
        await this._exec(
          `UPDATE "Users" SET "fcmToken" = $fcm, "updatedAt" = NOW() WHERE "id" = $id`,
          { id: user.id, fcm: input.fcmToken },
          tx,
        );
      }

      if (isBlockedStatus(user.status)) return { ok: false, error: Errors.accountLocked() };

      if (!isRealEmail(user.email) && isRealEmail(userEmail)) {
        await this._exec(
          `UPDATE "Users" SET "email" = $email, "updatedAt" = NOW() WHERE "id" = $id`,
          { email: userEmail, id: user.id },
          tx,
        );
        user = { ...user, email: userEmail };
      }

      const needsName = !user.name || user.name.trim() === '';
      const needsMpin = !user.mpinSet;
      if (needsName || needsMpin) {
        const setupToken = await this._issueOneTimeToken(
          tx,
          user.id,
          AUTH_V1.SETUP_SCOPE,
          AUTH_V1.SETUP_TOKEN_TTL_SECONDS,
        );
        return {
          ok: true,
          value: {
            kind: 'setup',
            userId: user.id,
            response: {
              nextStep: 'SETUP',
              setupToken,
              needsName,
              needsEmail: false,
              needsMpin,
            },
          },
        };
      }

      const session = await this._createSession({ ...user, email: userEmail, mpinSet: true }, tx);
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

    if (!outcome.ok) throw outcome.error;

    const { value } = outcome;
    if (value.kind === 'session') {
      clearSessionCache(value.userId);
      await this._audit('SOCIAL_LOGIN', {
        userId: value.userId,
        requestId: meta.requestId,
        reasonCode: input.provider.toUpperCase(),
      });
      await this._audit('SESSION_CREATED', {
        userId: value.userId,
        sessionId: value.sessionId,
        requestId: meta.requestId,
        reasonCode: `SOCIAL_${input.provider.toUpperCase()}`,
      });
    } else {
      await this._audit('SOCIAL_LOGIN', {
        userId: value.userId,
        requestId: meta.requestId,
        reasonCode: `${input.provider.toUpperCase()}_SETUP_REQUIRED`,
      });
    }
    return value.response;
  }

  async purgeExpired() {
    await this._exec(`DELETE FROM "AuthChallenges" WHERE "expiresAt" < NOW() - INTERVAL '1 day'`);
    await this._exec(`DELETE FROM "AuthIdempotencyRecords" WHERE "expiresAt" < NOW()`);
    await this._exec(`DELETE FROM "AuthSetupTokens" WHERE "expiresAt" < NOW() - INTERVAL '1 day'`);
  }

  _bearer(authorization) {
    if (!authorization || !String(authorization).toLowerCase().startsWith('bearer ')) return null;
    return String(authorization).substring(7).trim() || null;
  }

  async _flushAudits(entries) {
    for (const [eventType, fields] of entries) await this._audit(eventType, fields);
  }

  async _audit(eventType, fields) {
    try {
      await this._exec(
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
      this.deps.logger?.logTo?.(
        'auth',
        eventType.includes('FAIL') || eventType.includes('DENY') || eventType.includes('LOCK') || eventType.includes('RATE') ? 'warn' : 'info',
        `[AUTH] event=${eventType}${fields.reasonCode ? ` reason=${fields.reasonCode}` : ''}`,
        { userId: fields.userId || undefined, requestId: fields.requestId || undefined },
      );
    } catch (error) {
      const msg = `auth-v1: audit write failed event=${eventType} reason=${error?.name || error?.message}`;
      if (typeof this.deps.logger?.logTo === 'function') this.deps.logger.logTo('auth', 'warn', msg);
      else this.deps.logger?.warn?.('auth-v1: audit write failed', { eventType, reason: error?.name });
    }
  }
}
