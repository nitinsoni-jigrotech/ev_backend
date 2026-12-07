// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
'use strict';

import { QueryInterface } from 'sequelize';

/**
 * Migration: Add defaultCmsCommissionRate to Tenants and financialStatus to Bookings.
 *
 * Adds:
 * 1. Tenants:
 *    - defaultCmsCommissionRate DOUBLE PRECISION DEFAULT 5.00
 * 2. Bookings:
 *    - financialStatus VARCHAR(50) DEFAULT 'SETTLED'
 */
export default {
  up: async (queryInterface: QueryInterface) => {
    // 1. Tenants table
    await queryInterface.sequelize.query(`
      ALTER TABLE "Tenants"
        ADD COLUMN IF NOT EXISTS "defaultCmsCommissionRate" DOUBLE PRECISION DEFAULT 5.00;
    `);

    // 2. Bookings table
    await queryInterface.sequelize.query(`
      ALTER TABLE "Bookings"
        ADD COLUMN IF NOT EXISTS "financialStatus" VARCHAR(50) DEFAULT 'SETTLED';
    `);

    // 3. Backfill legacy completed bookings where financialStatus is NULL
    await queryInterface.sequelize.query(`
      UPDATE "Bookings"
      SET "financialStatus" = 'SETTLED'
      WHERE "financialStatus" IS NULL;
    `);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`
      ALTER TABLE "Tenants" DROP COLUMN IF EXISTS "defaultCmsCommissionRate";
    `);
    await queryInterface.sequelize.query(`
      ALTER TABLE "Bookings" DROP COLUMN IF EXISTS "financialStatus";
    `);
  }
};

