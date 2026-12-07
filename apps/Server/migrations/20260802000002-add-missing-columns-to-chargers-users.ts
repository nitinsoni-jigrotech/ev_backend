import { QueryInterface } from 'sequelize';

export default {
  up: async (queryInterface: QueryInterface) => {
    // Add columns to Chargers table safely using IF NOT EXISTS
    const chargerQueries = `
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "currency" VARCHAR(255);
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "idleFee" DOUBLE PRECISION;
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "gracePeriod" DOUBLE PRECISION;
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "timeBasedPricing" BOOLEAN;
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "taxType" VARCHAR(255);
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "taxValue" DOUBLE PRECISION;
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "latitude" DOUBLE PRECISION;
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "longitude" DOUBLE PRECISION;

      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "manufacturer" VARCHAR(255);
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "model" VARCHAR(255);
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "serialNumber" VARCHAR(255);
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "installationDate" VARCHAR(255);
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "description" VARCHAR(255);
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "outputType" VARCHAR(255);
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "connectorStandard" VARCHAR(255);
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "ipRating" VARCHAR(255);
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "ikRating" VARCHAR(255);
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "minTemp" DOUBLE PRECISION;
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "maxTemp" DOUBLE PRECISION;
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "efficiency" DOUBLE PRECISION;
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "coolingType" VARCHAR(255);
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "noiseLevel" VARCHAR(255);
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "additionalFeatures" VARCHAR(255);
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "inputVoltage" DOUBLE PRECISION;
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "frequency" DOUBLE PRECISION;
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "phaseType" VARCHAR(255);
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "powerFactor" DOUBLE PRECISION;
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "powerEfficiency" DOUBLE PRECISION;
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "baySpot" VARCHAR(255);
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "address" VARCHAR(255);
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "floorLevel" VARCHAR(255);
      ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "pricingModel" VARCHAR(255);
    `;

    // Add columns to Users table safely
    const userQueries = `
      ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "assignedAdminId" VARCHAR(255);
      ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "createdBy" VARCHAR(255);
      ALTER TABLE "Users" ALTER COLUMN "assignedAdminId" TYPE VARCHAR(255) USING "assignedAdminId"::text;
      ALTER TABLE "Users" ALTER COLUMN "createdBy" TYPE VARCHAR(255) USING "createdBy"::text;
    `;

    await queryInterface.sequelize.query(chargerQueries);
    await queryInterface.sequelize.query(userQueries);
  },

  down: async (queryInterface: QueryInterface) => {
    // In down migration, we can drop the columns if we rollback
    // Omitting DROP columns because there are too many and rollback might lose data.
    // Usually it's better to just log or selectively drop.
    console.log("Rolling back these columns is skipped to prevent accidental data loss.");
  },
};
