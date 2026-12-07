// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
'use strict';

import { QueryInterface } from 'sequelize';

/**
 * Migration: Add commissionGstRate to Bookings and Tenants tables.
 *
 * Prevents PostgreSQL runtime errors:
 * - column "commissionGstRate" of relation "Bookings" does not exist
 * - column "commissionGstRate" of relation "Tenants" does not exist
 */
export default {
  up: async (queryInterface: QueryInterface) => {
    // 1. Bookings table
    await queryInterface.sequelize.query(`
      ALTER TABLE "Bookings"
        ADD COLUMN IF NOT EXISTS "commissionGstRate" DOUBLE PRECISION DEFAULT 18.0;
    `);

    // 2. Tenants table
    await queryInterface.sequelize.query(`
      ALTER TABLE "Tenants"
        ADD COLUMN IF NOT EXISTS "commissionGstRate" DOUBLE PRECISION DEFAULT 18.0;
    `);

    // 3. Backfill existing rows where commissionGstRate is NULL
    await queryInterface.sequelize.query(`
      UPDATE "Bookings"
      SET "commissionGstRate" = 18.0
      WHERE "commissionGstRate" IS NULL;
    `);

    await queryInterface.sequelize.query(`
      UPDATE "Tenants"
      SET "commissionGstRate" = 18.0
      WHERE "commissionGstRate" IS NULL;
    `);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`
      ALTER TABLE "Bookings" DROP COLUMN IF EXISTS "commissionGstRate";
    `);
    await queryInterface.sequelize.query(`
      ALTER TABLE "Tenants" DROP COLUMN IF EXISTS "commissionGstRate";
    `);
  }
};
