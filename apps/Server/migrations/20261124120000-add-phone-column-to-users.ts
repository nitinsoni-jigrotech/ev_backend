// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
'use strict';

import { QueryInterface } from 'sequelize';

/**
 * Migration: Add missing columns and tables across Users, WebsiteQueries, WebsiteContactInfo, Stations, Chargers, and StationExpenses.
 *
 * Prevents PostgreSQL runtime errors:
 * - column "phone" of relation "Users" does not exist
 * - column "phone" of relation "WebsiteQueries" does not exist
 * - column "phone" of relation "WebsiteContactInfo" does not exist
 * - column "customSessionFeeBeneficiary" of relation "Stations" does not exist
 * - column "customConvenienceFeeBeneficiary" of relation "Stations" does not exist
 * - column "location" of relation "Stations" does not exist
 * - column "chargerType" of relation "Chargers" does not exist
 * - relation "StationExpenses" does not exist
 */
export default {
  up: async (queryInterface: QueryInterface) => {
    // 1. Users table: phone
    await queryInterface.sequelize.query(`
      ALTER TABLE "Users"
        ADD COLUMN IF NOT EXISTS "phone" VARCHAR(50);
    `);
    await queryInterface.sequelize.query(`
      UPDATE "Users"
      SET "phone" = "mobile"
      WHERE "phone" IS NULL AND "mobile" IS NOT NULL;
    `);

    // 1b. WebsiteQueries & WebsiteContactInfo tables: phone
    await queryInterface.sequelize.query(`
      ALTER TABLE "WebsiteQueries"
        ADD COLUMN IF NOT EXISTS "phone" VARCHAR(50);
      ALTER TABLE "WebsiteContactInfo"
        ADD COLUMN IF NOT EXISTS "phone" VARCHAR(50);
    `);

    // 2. Stations table: customSessionFeeBeneficiary, customConvenienceFeeBeneficiary, location
    await queryInterface.sequelize.query(`
      ALTER TABLE "Stations"
        ADD COLUMN IF NOT EXISTS "customSessionFeeBeneficiary" VARCHAR(50) DEFAULT 'superadmin',
        ADD COLUMN IF NOT EXISTS "customConvenienceFeeBeneficiary" VARCHAR(50) DEFAULT 'superadmin',
        ADD COLUMN IF NOT EXISTS "location" VARCHAR(255);
    `);

    // 3. Chargers table: chargerType
    await queryInterface.sequelize.query(`
      ALTER TABLE "Chargers"
        ADD COLUMN IF NOT EXISTS "chargerType" VARCHAR(100);
    `);
    await queryInterface.sequelize.query(`
      UPDATE "Chargers"
      SET "chargerType" = "type"
      WHERE "chargerType" IS NULL AND "type" IS NOT NULL;
    `);

    // 4. StationExpenses table
    await queryInterface.sequelize.query(`
      CREATE TABLE IF NOT EXISTS "StationExpenses" (
        "id" VARCHAR(255) PRIMARY KEY,
        "stationId" VARCHAR(255) NOT NULL,
        "category" VARCHAR(100) NOT NULL,
        "amount" DOUBLE PRECISION DEFAULT 0,
        "expenseDate" TIMESTAMP WITH TIME ZONE NOT NULL,
        "responsibleParty" VARCHAR(50) DEFAULT 'JAKHAR',
        "paidByParty" VARCHAR(50) DEFAULT 'JAKHAR',
        "receiptUrl" VARCHAR(500),
        "remarks" TEXT,
        "status" VARCHAR(50) DEFAULT 'RECORDED',
        "tenantId" VARCHAR(100),
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
      );
    `);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`
      ALTER TABLE "Users" DROP COLUMN IF EXISTS "phone";
      ALTER TABLE "WebsiteQueries" DROP COLUMN IF EXISTS "phone";
      ALTER TABLE "WebsiteContactInfo" DROP COLUMN IF EXISTS "phone";
    `);
    await queryInterface.sequelize.query(`
      ALTER TABLE "Stations" 
        DROP COLUMN IF EXISTS "customSessionFeeBeneficiary",
        DROP COLUMN IF EXISTS "customConvenienceFeeBeneficiary",
        DROP COLUMN IF EXISTS "location";
    `);
    await queryInterface.sequelize.query(`
      ALTER TABLE "Chargers" DROP COLUMN IF EXISTS "chargerType";
    `);
    await queryInterface.sequelize.query(`
      DROP TABLE IF EXISTS "StationExpenses";
    `);
  }
};
