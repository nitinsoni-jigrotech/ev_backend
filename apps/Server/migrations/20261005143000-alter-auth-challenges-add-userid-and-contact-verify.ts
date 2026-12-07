// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
'use strict';

import { QueryInterface } from 'sequelize';
import { DataType } from 'sequelize-typescript';

/**
 * Migration: Add 'userId' foreign key column to 'AuthChallenges' and
 * expand 'purpose' CHECK constraint to support 'CONTACT_VERIFY'.
 */

const _safeAddColumn = async (q: QueryInterface, table: string, col: string, opts: any) => {
  try {
    await q.addColumn(table, col, opts);
  } catch (e: any) {
    if (
      e.message?.includes('already exists') ||
      e.message?.includes('duplicate column') ||
      e.message?.includes('already added')
    ) {
      console.log(`[Migration] Column '${col}' already exists on '${table}' — skipping.`);
      return;
    }
    throw e;
  }
};

export default {
  up: async (queryInterface: QueryInterface) => {
    // 1. Add userId column referencing Users table
    await _safeAddColumn(queryInterface, 'AuthChallenges', 'userId', {
      type: DataType.STRING(255),
      allowNull: true,
      references: {
        model: 'Users',
        key: 'id',
      },
      onDelete: 'CASCADE',
    });

    // 2. Expand purpose CHECK constraint to include 'CONTACT_VERIFY'
    await queryInterface.sequelize.query(`
      ALTER TABLE "AuthChallenges" DROP CONSTRAINT IF EXISTS "AuthChallenges_purpose_check";
      ALTER TABLE "AuthChallenges" ADD CONSTRAINT "AuthChallenges_purpose_check"
        CHECK ("purpose" IN ('LOGIN', 'MPIN_RESET', 'CONTACT_VERIFY'));
      CREATE INDEX IF NOT EXISTS "AuthChallenges_userId_purpose_idx"
        ON "AuthChallenges" ("userId", "purpose");
    `);
  },

  down: async (queryInterface: QueryInterface) => {
    try {
      await queryInterface.sequelize.query(`
        DROP INDEX IF EXISTS "AuthChallenges_userId_purpose_idx";
        ALTER TABLE "AuthChallenges" DROP CONSTRAINT IF EXISTS "AuthChallenges_purpose_check";
        ALTER TABLE "AuthChallenges" ADD CONSTRAINT "AuthChallenges_purpose_check"
          CHECK ("purpose" IN ('LOGIN', 'MPIN_RESET'));
      `);
      await queryInterface.removeColumn('AuthChallenges', 'userId');
    } catch (_) {}
  },
};
