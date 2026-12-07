import { query } from './pool.js';

export const AUTO_HEAL_STATEMENTS = [
  // DefaultSequelizeInstance.initializeSequelize() auto-heal columns
  'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "currentSessionId" VARCHAR(255);',
  'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "currentPower" DOUBLE PRECISION;',
  'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "linkedTxDbId" INTEGER;',
  'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "finalMeterReceived" BOOLEAN DEFAULT false;',
  'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "reversed" BOOLEAN DEFAULT false;',
  'ALTER TABLE "SupportTickets" ADD COLUMN IF NOT EXISTS "adminId" VARCHAR(255);',
  'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "stationOwnerType" VARCHAR(50) DEFAULT \'JAKHAR\';',
  'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "landOwnerType" VARCHAR(50) DEFAULT \'JAKHAR\';',
  'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "landOwnerId" VARCHAR(255);',
  'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "ownershipModel" VARCHAR(50) DEFAULT \'MODEL_A\';',
  'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "agreementReference" VARCHAR(255);',
  'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "sacCode" VARCHAR(50) DEFAULT \'998714\';',
  'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "cmsCommissionRate" DOUBLE PRECISION DEFAULT 5.00;',
  'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "landRentAmount" DOUBLE PRECISION DEFAULT 0;',
  'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "landRentBasis" VARCHAR(50) DEFAULT \'FIXED_MONTHLY\';',
  'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "landRentCollectionRole" VARCHAR(50) DEFAULT \'AGENT\';',
  'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "defaultRentBasis" VARCHAR(50) DEFAULT \'FIXED_MONTHLY\';',
  'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "defaultRentAmount" DOUBLE PRECISION DEFAULT 0.00;',
  'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "defaultRentCollectionRole" VARCHAR(50) DEFAULT \'JAKHAR_COLLECTS\';',
  'ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "supplierLegalName" VARCHAR(255);',
  'ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "supplierGstin" VARCHAR(50);',
  'ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "supplierAddress" VARCHAR(500);',
  'ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "supplierState" VARCHAR(100);',
  'ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "customerGstin" VARCHAR(50);',
  'ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "placeOfSupply" VARCHAR(100);',
  'ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "sacCode" VARCHAR(50) DEFAULT \'998714\';',
  'ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "isInterState" BOOLEAN DEFAULT false;',
  'ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "cgstAmount" DOUBLE PRECISION DEFAULT 0;',
  'ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "sgstAmount" DOUBLE PRECISION DEFAULT 0;',
  'ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "igstAmount" DOUBLE PRECISION DEFAULT 0;',
  'ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "narration" TEXT;',
  'ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "ownershipModel" VARCHAR(50) DEFAULT \'MODEL_A\';',
  'ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "invoiceType" VARCHAR(50) DEFAULT \'CHARGING_INVOICE\';',
  'ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "settlementType" VARCHAR(50) DEFAULT \'STATION_OWNER\';',
  'ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "landOwnerId" VARCHAR(255);',
  'ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "totalChargingUnits" DOUBLE PRECISION DEFAULT 0;',
  'ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "cmsCommissionAmount" DOUBLE PRECISION DEFAULT 0;',
  'ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "landRentDeduction" DOUBLE PRECISION DEFAULT 0;',
  'ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "operatingExpenseDeduction" DOUBLE PRECISION DEFAULT 0;',
  'ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "taxDeduction" DOUBLE PRECISION DEFAULT 0;',
  'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "adminId" VARCHAR(255);',
  'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "adminCommissionAmount" DOUBLE PRECISION;',
  'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "ownerCommissionAmount" DOUBLE PRECISION;',
  'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "adminCommissionRate" DOUBLE PRECISION;',
  'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "ownerCommissionRate" DOUBLE PRECISION;',

  // citrineOSServer.ts Chargers table auto-heal
  'ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "latitude" FLOAT;',
  'ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "longitude" FLOAT;',
  'ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "numberOfConnectors" INTEGER;',
  'ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "connectors" JSONB;',
  'ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "taxType" VARCHAR(255);',
  'ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "taxValue" FLOAT;',
  'ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "idleFee" FLOAT;',
  'ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "gracePeriod" INTEGER;',
  'ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "timeBasedPricing" BOOLEAN;',
  'ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "pricingModel" VARCHAR(255);',
  'ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "currency" VARCHAR(255);',

  // EvAppDataApi.ts reconcileOrphanedSessionsOnStartup() Bookings columns
  'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "linkedTxDbId" INTEGER;',
  'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "finalMeterReceived" BOOLEAN DEFAULT false;',
  'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "reversed" BOOLEAN DEFAULT false;',
];

export async function runAutoHeal(logger = console, queryFn = query) {
  if (process.env.READ_ONLY_DB === 'true') {
    logger.warn?.('READ_ONLY_DB=true: skipping startup auto-heal ALTER TABLE.');
    return { skipped: true, applied: 0, errors: [] };
  }

  let applied = 0;
  const errors = [];
  for (const sql of AUTO_HEAL_STATEMENTS) {
    try {
      await queryFn(sql);
      applied++;
    } catch (err) {
      errors.push({ sql, message: err?.message || String(err) });
      logger.warn?.('Auto-heal statement skipped/failed:', err?.message || err);
    }
  }
  return { skipped: false, applied, errors };
}
