// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
'use strict';

import { QueryInterface } from 'sequelize';
import { DataType } from 'sequelize-typescript';

/**
 * Migration: Make 'email' column nullable on 'Users' table and defensively
 * ensure 'countryCode' and 'accountType' columns exist for phone-based EV user onboarding.
 *
 * Phone-only auth (auth-v1) creates EV_USER accounts via mobile + OTP without requiring an email address.
 * Originally 'Users'.'email' had a NOT NULL constraint, causing phone-only signups to fail with:
 * "null value in column 'email' of relation 'Users' violates not-null constraint" (Error 23502).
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
    // 1. Drop NOT NULL constraint on email column
    console.log('[Migration] Making "Users"."email" column nullable...');
    await queryInterface.sequelize.query(`
      ALTER TABLE "Users" ALTER COLUMN "email" DROP NOT NULL;
    `);

    // 2. Defensively ensure countryCode and accountType exist on Users
    await _safeAddColumn(queryInterface, 'Users', 'countryCode', {
      type: DataType.STRING(10),
      allowNull: true,
      defaultValue: '+91',
    });

    await _safeAddColumn(queryInterface, 'Users', 'accountType', {
      type: DataType.STRING(50),
      allowNull: true,
      defaultValue: 'Individual',
    });
  },

  down: async (queryInterface: QueryInterface) => {
    try {
      // Revert: Fill NULL emails with placeholder before restoring NOT NULL
      await queryInterface.sequelize.query(`
        UPDATE "Users" SET "email" = "id" || '@phone-login.invalid' WHERE "email" IS NULL;
        ALTER TABLE "Users" ALTER COLUMN "email" SET NOT NULL;
      `);
    } catch (e: any) {
      console.log(`[Migration] Reverting email NOT NULL skipped or failed: ${e.message}`);
    }
  },
};
