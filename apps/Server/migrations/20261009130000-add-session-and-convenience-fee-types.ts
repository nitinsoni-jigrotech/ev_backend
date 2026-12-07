// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
'use strict';

import { QueryInterface } from 'sequelize';

/**
 * Migration: Add session and convenience fee rate and type configuration columns to Tenants and Stations.
 * Supports both fixed (flat INR) and percentage (%) fee modes globally and per-station.
 */

export default {
  up: async (queryInterface: QueryInterface) => {
    // 1. Tenants (Global Platform Defaults)
    await queryInterface.sequelize.query(`
      ALTER TABLE "Tenants" 
      ADD COLUMN IF NOT EXISTS "sessionFee" DOUBLE PRECISION DEFAULT 20.0,
      ADD COLUMN IF NOT EXISTS "sessionFeeType" VARCHAR(20) DEFAULT 'fixed',
      ADD COLUMN IF NOT EXISTS "convenienceFee" DOUBLE PRECISION DEFAULT 15.0,
      ADD COLUMN IF NOT EXISTS "convenienceFeeType" VARCHAR(20) DEFAULT 'fixed';
    `);

    // 2. Stations (Station-level Custom Overrides & Fee Types)
    await queryInterface.sequelize.query(`
      ALTER TABLE "Stations" 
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
      DROP COLUMN IF EXISTS "sessionFeeType";
    `);

    await queryInterface.sequelize.query(`
      ALTER TABLE "Tenants" 
      DROP COLUMN IF EXISTS "convenienceFeeType",
      DROP COLUMN IF EXISTS "convenienceFee",
      DROP COLUMN IF EXISTS "sessionFeeType",
      DROP COLUMN IF EXISTS "sessionFee";
    `);
  }
};
