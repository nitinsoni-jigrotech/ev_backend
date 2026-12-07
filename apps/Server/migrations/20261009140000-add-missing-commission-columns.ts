// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
'use strict';

import { QueryInterface } from 'sequelize';

/**
 * Migration: Add all custom commission rates, fee settings, and financial snapshot columns
 * to Stations, Tenants, and Bookings tables.
 *
 * Prevents PostgreSQL runtime errors such as:
 * - column "hasCustomCommission" does not exist
 * - column "customSuperAdminRate" does not exist
 * - column "superAdminCommissionRate" does not exist
 */

export default {
  up: async (queryInterface: QueryInterface) => {
    // 1. Stations table — Commission & fee override columns
    await queryInterface.sequelize.query(`
      ALTER TABLE "Stations"
        ADD COLUMN IF NOT EXISTS "hasCustomCommission" BOOLEAN DEFAULT false,
        ADD COLUMN IF NOT EXISTS "customSuperAdminRate" DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS "customAdminRate" DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS "customGatewayRate" DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS "stationOwnerShare" DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS "platformCommission" DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS "sessionFee" DOUBLE PRECISION DEFAULT 20.0,
        ADD COLUMN IF NOT EXISTS "sessionFeeType" VARCHAR(20) DEFAULT 'fixed',
        ADD COLUMN IF NOT EXISTS "convenienceFee" DOUBLE PRECISION DEFAULT 15.0,
        ADD COLUMN IF NOT EXISTS "convenienceFeeType" VARCHAR(20) DEFAULT 'fixed',
        ADD COLUMN IF NOT EXISTS "hasCustomSessionFee" BOOLEAN DEFAULT false,
        ADD COLUMN IF NOT EXISTS "customSessionFee" DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS "customSessionFeeType" VARCHAR(20) DEFAULT 'fixed',
        ADD COLUMN IF NOT EXISTS "hasCustomConvenienceFee" BOOLEAN DEFAULT false,
        ADD COLUMN IF NOT EXISTS "customConvenienceFee" DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS "customConvenienceFeeType" VARCHAR(20) DEFAULT 'fixed';
    `);

    // 2. Tenants table — Platform default commission rates & fees
    await queryInterface.sequelize.query(`
      ALTER TABLE "Tenants"
        ADD COLUMN IF NOT EXISTS "superAdminCommissionRate" DOUBLE PRECISION DEFAULT 10,
        ADD COLUMN IF NOT EXISTS "adminCommissionRate" DOUBLE PRECISION DEFAULT 5,
        ADD COLUMN IF NOT EXISTS "gatewayCommissionRate" DOUBLE PRECISION DEFAULT 2,
        ADD COLUMN IF NOT EXISTS "commissionGstRate" DOUBLE PRECISION DEFAULT 18,
        ADD COLUMN IF NOT EXISTS "ownerShareRate" DOUBLE PRECISION DEFAULT 20,
        ADD COLUMN IF NOT EXISTS "sessionFee" DOUBLE PRECISION DEFAULT 20.0,
        ADD COLUMN IF NOT EXISTS "sessionFeeType" VARCHAR(20) DEFAULT 'fixed',
        ADD COLUMN IF NOT EXISTS "convenienceFee" DOUBLE PRECISION DEFAULT 15.0,
        ADD COLUMN IF NOT EXISTS "convenienceFeeType" VARCHAR(20) DEFAULT 'fixed';
    `);

    // 3. Bookings table — Frozen financial snapshot columns
    await queryInterface.sequelize.query(`
      ALTER TABLE "Bookings"
        ADD COLUMN IF NOT EXISTS "adminId" VARCHAR(255),
        ADD COLUMN IF NOT EXISTS "adminCommissionAmount" DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS "ownerCommissionAmount" DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS "adminCommissionRate" DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS "ownerCommissionRate" DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS "superAdminCommissionAmount" DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS "superAdminCommissionRate" DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS "gatewayFeeAmount" DOUBLE PRECISION,
        ADD COLUMN IF NOT EXISTS "gatewayRate" DOUBLE PRECISION;
    `);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`
      ALTER TABLE "Stations"
        DROP COLUMN IF EXISTS "customConvenienceFeeType",
        DROP COLUMN IF EXISTS "customConvenienceFee",
        DROP COLUMN IF EXISTS "hasCustomConvenienceFee",
        DROP COLUMN IF EXISTS "customSessionFeeType",
        DROP COLUMN IF EXISTS "customSessionFee",
        DROP COLUMN IF EXISTS "hasCustomSessionFee",
        DROP COLUMN IF EXISTS "convenienceFeeType",
        DROP COLUMN IF EXISTS "convenienceFee",
        DROP COLUMN IF EXISTS "sessionFeeType",
        DROP COLUMN IF EXISTS "sessionFee",
        DROP COLUMN IF EXISTS "stationOwnerShare",
        DROP COLUMN IF EXISTS "customGatewayRate",
        DROP COLUMN IF EXISTS "customAdminRate",
        DROP COLUMN IF EXISTS "customSuperAdminRate",
        DROP COLUMN IF EXISTS "hasCustomCommission",
        DROP COLUMN IF EXISTS "platformCommission";
    `);

    await queryInterface.sequelize.query(`
      ALTER TABLE "Tenants"
        DROP COLUMN IF EXISTS "commissionGstRate",
        DROP COLUMN IF EXISTS "gatewayCommissionRate",
        DROP COLUMN IF EXISTS "adminCommissionRate",
        DROP COLUMN IF EXISTS "superAdminCommissionRate";
    `);

    await queryInterface.sequelize.query(`
      ALTER TABLE "Bookings"
        DROP COLUMN IF EXISTS "gatewayRate",
        DROP COLUMN IF EXISTS "gatewayFeeAmount",
        DROP COLUMN IF EXISTS "superAdminCommissionRate",
        DROP COLUMN IF EXISTS "superAdminCommissionAmount";
    `);
  }
};
