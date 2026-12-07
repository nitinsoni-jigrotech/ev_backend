// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { QueryInterface } from 'sequelize';

/**
 * Tables for the /v1/auth core (phone OTP -> user/identity -> session -> refresh rotation).
 * Everything is additive: nothing here alters "Users" or any legacy auth table.
 */
const UP: string[] = [
  `CREATE TABLE IF NOT EXISTS "AuthIdentities" (
    "id" UUID PRIMARY KEY,
    "userId" VARCHAR(255) NOT NULL REFERENCES "Users"("id") ON DELETE CASCADE,
    "type" VARCHAR(16) NOT NULL CHECK ("type" IN ('PHONE', 'EMAIL', 'GOOGLE', 'APPLE')),
    "valueNormalized" VARCHAR(255) NOT NULL,
    "verifiedAt" TIMESTAMPTZ,
    "isPrimary" BOOLEAN NOT NULL DEFAULT FALSE,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  // The final guard against two concurrent verifications creating the same identity.
  `CREATE UNIQUE INDEX IF NOT EXISTS "AuthIdentities_type_value_uq"
     ON "AuthIdentities" ("type", "valueNormalized")`,
  `CREATE INDEX IF NOT EXISTS "AuthIdentities_userId_idx" ON "AuthIdentities" ("userId")`,

  `CREATE TABLE IF NOT EXISTS "AuthChallenges" (
    "id" UUID PRIMARY KEY,
    "channel" VARCHAR(16) NOT NULL CHECK ("channel" IN ('SMS', 'EMAIL')),
    "purpose" VARCHAR(32) NOT NULL CHECK ("purpose" IN ('LOGIN', 'MPIN_RESET', 'CONTACT_VERIFY')),
    "destinationNormalized" VARCHAR(255) NOT NULL,
    "verifier" VARCHAR(128) NOT NULL,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL,
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "consumedAt" TIMESTAMPTZ,
    "invalidatedAt" TIMESTAMPTZ,
    "supersededAt" TIMESTAMPTZ,
    "providerMessageId" VARCHAR(255),
    "sendStatus" VARCHAR(16) NOT NULL DEFAULT 'CREATED'
      CHECK ("sendStatus" IN ('CREATED', 'SENT', 'FAILED', 'UNKNOWN')),
    "userId" VARCHAR(255) REFERENCES "Users"("id") ON DELETE CASCADE,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS "AuthChallenges_dest_purpose_created_idx"
     ON "AuthChallenges" ("destinationNormalized", "purpose", "createdAt" DESC)`,
  `CREATE INDEX IF NOT EXISTS "AuthChallenges_userId_purpose_idx"
     ON "AuthChallenges" ("userId", "purpose")`,
  `CREATE INDEX IF NOT EXISTS "AuthChallenges_expiresAt_idx" ON "AuthChallenges" ("expiresAt")`,

  // Stable session identity. Refresh-token rotation history lives in "AuthRefreshTokens".
  `CREATE TABLE IF NOT EXISTS "AuthSessions" (
    "id" UUID PRIMARY KEY,
    "userId" VARCHAR(255) NOT NULL REFERENCES "Users"("id") ON DELETE CASCADE,
    "deviceId" VARCHAR(255) NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "lastSeenAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "revokedAt" TIMESTAMPTZ,
    "revokedReason" VARCHAR(64)
  )`,
  // One active (non-revoked) session per user, enforced by the database.
  `CREATE UNIQUE INDEX IF NOT EXISTS "AuthSessions_one_active_per_user_uq"
     ON "AuthSessions" ("userId") WHERE "revokedAt" IS NULL`,

  `CREATE TABLE IF NOT EXISTS "AuthRefreshTokens" (
    "id" UUID PRIMARY KEY,
    "sessionId" UUID NOT NULL REFERENCES "AuthSessions"("id") ON DELETE CASCADE,
    "tokenHash" VARCHAR(64) NOT NULL,
    "rotatedFrom" UUID,
    "issuedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "usedAt" TIMESTAMPTZ,
    "revokedAt" TIMESTAMPTZ
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "AuthRefreshTokens_tokenHash_uq"
     ON "AuthRefreshTokens" ("tokenHash")`,
  `CREATE INDEX IF NOT EXISTS "AuthRefreshTokens_sessionId_idx" ON "AuthRefreshTokens" ("sessionId")`,

  // One-time, setup-scoped credential issued instead of a session while MPIN is missing.
  `CREATE TABLE IF NOT EXISTS "AuthSetupTokens" (
    "id" UUID PRIMARY KEY,
    "userId" VARCHAR(255) NOT NULL REFERENCES "Users"("id") ON DELETE CASCADE,
    "tokenHash" VARCHAR(64) NOT NULL,
    "scope" VARCHAR(32) NOT NULL DEFAULT 'mpin:setup',
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "consumedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "AuthSetupTokens_tokenHash_uq" ON "AuthSetupTokens" ("tokenHash")`,
  `CREATE INDEX IF NOT EXISTS "AuthSetupTokens_userId_idx" ON "AuthSetupTokens" ("userId")`,

  // "responseBody" holds the AES-GCM encrypted replay payload (it contains live tokens).
  `CREATE TABLE IF NOT EXISTS "AuthIdempotencyRecords" (
    "id" UUID PRIMARY KEY,
    "scope" VARCHAR(64) NOT NULL,
    "keyHash" VARCHAR(64) NOT NULL,
    "requestHash" VARCHAR(64) NOT NULL,
    "status" VARCHAR(16) NOT NULL CHECK ("status" IN ('PROCESSING', 'COMPLETED')),
    "responseStatus" INTEGER,
    "responseBody" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "expiresAt" TIMESTAMPTZ NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "AuthIdempotencyRecords_scope_key_uq"
     ON "AuthIdempotencyRecords" ("scope", "keyHash")`,
  `CREATE INDEX IF NOT EXISTS "AuthIdempotencyRecords_expiresAt_idx" ON "AuthIdempotencyRecords" ("expiresAt")`,

  // No OTP / MPIN / token / Authorization header / provider secret is ever written here.
  `CREATE TABLE IF NOT EXISTS "AuthAuditEvents" (
    "id" UUID PRIMARY KEY,
    "eventType" VARCHAR(64) NOT NULL,
    "userId" VARCHAR(255),
    "sessionId" UUID,
    "deviceId" VARCHAR(255),
    "requestId" VARCHAR(128),
    "reasonCode" VARCHAR(64),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS "AuthAuditEvents_user_created_idx"
     ON "AuthAuditEvents" ("userId", "createdAt" DESC)`,
];

const DOWN: string[] = [
  `DROP TABLE IF EXISTS "AuthAuditEvents"`,
  `DROP TABLE IF EXISTS "AuthIdempotencyRecords"`,
  `DROP TABLE IF EXISTS "AuthSetupTokens"`,
  `DROP TABLE IF EXISTS "AuthRefreshTokens"`,
  `DROP TABLE IF EXISTS "AuthSessions"`,
  `DROP TABLE IF EXISTS "AuthChallenges"`,
  `DROP TABLE IF EXISTS "AuthIdentities"`,
];

export default {
  up: async (queryInterface: QueryInterface) => {
    for (const sql of UP) {
      await queryInterface.sequelize.query(sql);
    }
  },

  down: async (queryInterface: QueryInterface) => {
    for (const sql of DOWN) {
      await queryInterface.sequelize.query(sql);
    }
  },
};
