// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { QueryInterface } from 'sequelize';

/**
 * Argon2id MPIN credential + lockout state for /v1/auth. Additive: the legacy
 * "Users"."mpin" column (4-digit SHA-256) is left as is and stays verify-only.
 * "hash" is NULL for a legacy user who has only ever failed/verified against the old hash
 * (the row then just carries the failure counter / lock).
 */
const UP: string[] = [
  `CREATE TABLE IF NOT EXISTS "AuthMpinCredentials" (
    "userId" VARCHAR(255) PRIMARY KEY REFERENCES "Users"("id") ON DELETE CASCADE,
    "hash" TEXT,
    "configuredAt" TIMESTAMPTZ,
    "failCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK ("configuredAt" IS NULL OR "hash" IS NOT NULL)
  )`,
];

const DOWN: string[] = [`DROP TABLE IF EXISTS "AuthMpinCredentials"`];

export default {
  up: async (queryInterface: QueryInterface) => {
    for (const sql of UP) await queryInterface.sequelize.query(sql);
  },
  down: async (queryInterface: QueryInterface) => {
    for (const sql of DOWN) await queryInterface.sequelize.query(sql);
  },
};
