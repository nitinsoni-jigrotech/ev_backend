// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
'use strict';

import { QueryInterface } from 'sequelize';

/**
 * Migration: Add Dual-Mode Commission columns and Landowner Financial Snapshot columns
 * to Tenants, Stations, and Bookings tables.
 *
 * Adds:
 * 1. Tenants:
 *    - superAdminCommissionType (PERCENTAGE | PER_KWH)
 *    - superAdminPerKwhRate (INR/kWh)
 *    - adminCommissionType (PERCENTAGE | PER_KWH)
 *    - adminPerKwhRate (INR/kWh)
 * 2. Stations:
 *    - superAdminCommissionType (PERCENTAGE | PER_KWH)
 *    - superAdminPerKwhRate (INR/kWh)
 *    - adminCommissionType (PERCENTAGE | PER_KWH)
 *    - adminPerKwhRate (INR/kWh)
 *    - landRentTransitionDate (Date of mid-month lease term transition)
 * 3. Bookings:
 *    - landOwnerCommissionAmount (Frozen land rent cut)
 *    - financialSnapshot (Full JSON snapshot of immutable session billing)
 */

export default {
  up: async (queryInterface: QueryInterface) => {
    // 1. Tenants table
    await queryInterface.sequelize.query(`
      ALTER TABLE "Tenants"
        ADD COLUMN IF NOT EXISTS "superAdminCommissionType" VARCHAR(20) DEFAULT 'PERCENTAGE',
        ADD COLUMN IF NOT EXISTS "superAdminPerKwhRate" DOUBLE PRECISION DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS "adminCommissionType" VARCHAR(20) DEFAULT 'PERCENTAGE',
        ADD COLUMN IF NOT EXISTS "adminPerKwhRate" DOUBLE PRECISION DEFAULT 0.00;
    `);

    // 2. Stations table
    await queryInterface.sequelize.query(`
      ALTER TABLE "Stations"
        ADD COLUMN IF NOT EXISTS "superAdminCommissionType" VARCHAR(20) DEFAULT 'PERCENTAGE',
        ADD COLUMN IF NOT EXISTS "superAdminPerKwhRate" DOUBLE PRECISION DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS "adminCommissionType" VARCHAR(20) DEFAULT 'PERCENTAGE',
        ADD COLUMN IF NOT EXISTS "adminPerKwhRate" DOUBLE PRECISION DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS "landRentTransitionDate" TIMESTAMP WITH TIME ZONE;
    `);

    // 3. Bookings table
    await queryInterface.sequelize.query(`
      ALTER TABLE "Bookings"
        ADD COLUMN IF NOT EXISTS "landOwnerCommissionAmount" DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS "financialSnapshot" TEXT;
    `);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`
      ALTER TABLE "Bookings"
        DROP COLUMN IF EXISTS "financialSnapshot",
        DROP COLUMN IF EXISTS "landOwnerCommissionAmount";
    `);

    await queryInterface.sequelize.query(`
      ALTER TABLE "Stations"
        DROP COLUMN IF EXISTS "landRentTransitionDate",
        DROP COLUMN IF EXISTS "adminPerKwhRate",
        DROP COLUMN IF EXISTS "adminCommissionType",
        DROP COLUMN IF EXISTS "superAdminPerKwhRate",
        DROP COLUMN IF EXISTS "superAdminCommissionType";
    `);

    await queryInterface.sequelize.query(`
      ALTER TABLE "Tenants"
        DROP COLUMN IF EXISTS "adminPerKwhRate",
        DROP COLUMN IF EXISTS "adminCommissionType",
        DROP COLUMN IF EXISTS "superAdminPerKwhRate",
        DROP COLUMN IF EXISTS "superAdminCommissionType";
    `);
  }
};

