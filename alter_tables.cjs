const { Client } = require('pg');

async function alterTables() {
  const client = new Client({
    connectionString: 'postgresql://citrine:citrine@localhost:5432/citrine'
  });

  try {
    await client.connect();
    console.log('Connected to database to alter columns');

    const queries = [
      // 1. Alter Users table
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "fcmToken" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "mobile" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "password" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "avatar" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "status" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "walletBalance" DOUBLE PRECISION DEFAULT 0;',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "address" TEXT;',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "city" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "state" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "businessName" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "vehicles" INTEGER DEFAULT 0;',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "tenantId" INTEGER;',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "otp" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "otpExpiresAt" TIMESTAMP WITH TIME ZONE;',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "accountType" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "countryCode" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "referralCode" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "latitude" DOUBLE PRECISION;',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "longitude" DOUBLE PRECISION;',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "mpin" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "biometricEnabled" BOOLEAN DEFAULT false;',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "fcmToken" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "userId" VARCHAR(255) UNIQUE;',
      'ALTER TABLE "TechnicianUsers" ADD COLUMN IF NOT EXISTS "fcmToken" VARCHAR(255);',
      'ALTER TABLE "TechnicianUsers" ADD COLUMN IF NOT EXISTS "status" VARCHAR(255) DEFAULT \'Available\';',

      // 2. Alter Stations table
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "pincode" VARCHAR(255);',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "rating" DOUBLE PRECISION DEFAULT 0;',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "reviewCount" INTEGER DEFAULT 0;',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "pricePerUnit" DOUBLE PRECISION DEFAULT 0;',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "currency" VARCHAR(255) DEFAULT \'INR\';',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "connectorTypes" VARCHAR(255);',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "maxPower" DOUBLE PRECISION DEFAULT 0;',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "image" TEXT;',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "isFastCharging" BOOLEAN DEFAULT false;',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "sector" VARCHAR(255);',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "contactNumber" VARCHAR(255);',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "priceDC" DOUBLE PRECISION DEFAULT 18;',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "priceAC" DOUBLE PRECISION DEFAULT 12;',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "parkingFeePerHour" DOUBLE PRECISION DEFAULT 20;',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "sessionFee" DOUBLE PRECISION DEFAULT 20;',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "convenienceFee" DOUBLE PRECISION DEFAULT 15;',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "gstPercent" INTEGER DEFAULT 18;',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "isOpen" BOOLEAN DEFAULT true;',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "openTime" VARCHAR(255);',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "closeTime" VARCHAR(255);',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "totalSlots" INTEGER DEFAULT 20;',
      'ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "availableSlots" INTEGER DEFAULT 0;',

      // 3. Alter Chargers table
      'ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "connectorType" VARCHAR(255);',
      'ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255);',
      'ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "pricePerUnit" DOUBLE PRECISION DEFAULT 0;',
      'ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "totalSlots" INTEGER DEFAULT 1;',
      'ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "availableSlots" INTEGER DEFAULT 1;',
      'ALTER TABLE "Chargers" ADD COLUMN IF NOT EXISTS "powerLabel" VARCHAR(255);',

      // 4. Alter Bookings table
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "vehicleId" VARCHAR(255);',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "bookingCode" VARCHAR(255);',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "energyCharge" DOUBLE PRECISION DEFAULT 0;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "sessionCharge" DOUBLE PRECISION DEFAULT 0;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "convenienceFee" DOUBLE PRECISION DEFAULT 0;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "ratePerKwh" DOUBLE PRECISION DEFAULT 0;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "reservedUntil" TIMESTAMP WITH TIME ZONE;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "currentCost" DOUBLE PRECISION DEFAULT 0;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "connectorType" VARCHAR(255);',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "connectorName" VARCHAR(255);',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "power" DOUBLE PRECISION;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "chargePercent" INTEGER DEFAULT 0;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "isLive" BOOLEAN DEFAULT false;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "isPaused" BOOLEAN DEFAULT false;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "initialBattery" INTEGER;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "finalBattery" INTEGER;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "avgPower" DOUBLE PRECISION;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "maxPower" DOUBLE PRECISION;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "durationMinutes" INTEGER;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "efficiency" INTEGER;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "amountReserved" DOUBLE PRECISION DEFAULT 0;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "actualAmount" DOUBLE PRECISION DEFAULT 0;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "refundedAmount" DOUBLE PRECISION DEFAULT 0;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "gstAmount" DOUBLE PRECISION DEFAULT 0;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "gstPercent" INTEGER DEFAULT 18;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "paidFrom" VARCHAR(255) DEFAULT \'wallet\';',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "paymentStatus" VARCHAR(255) DEFAULT \'pending\';',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "estimatedStayMinutes" INTEGER;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "confirmedAt" TIMESTAMP WITH TIME ZONE;',
      'ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "rating" INTEGER;',

      // 5. Alter StationOwnerUsers table for OTP
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "otp" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "otpExpiresAt" TIMESTAMP WITH TIME ZONE;',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "stationId" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "businessType" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "cinNumber" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "industryType" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "pincode" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "state" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "city" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "agreementAccepted" BOOLEAN;',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "panCard" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "aadhaarCard" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "addressProof" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "photo" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "identityProof" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "gstCertificate" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "incorporationCertificate" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "tradeLicense" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "contactPersons" JSONB;',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "accountType" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "branchName" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "micrCode" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "cancelledCheque" VARCHAR(255);',
      'ALTER TABLE "StationOwnerUsers" ADD COLUMN IF NOT EXISTS "upiId" VARCHAR(255);',

      // 6. Alter TechnicianUsers table for OTP
      'ALTER TABLE "TechnicianUsers" ADD COLUMN IF NOT EXISTS "otp" VARCHAR(255);',
      'ALTER TABLE "TechnicianUsers" ADD COLUMN IF NOT EXISTS "otpExpiresAt" TIMESTAMP WITH TIME ZONE;',

      // 7. Alter Invoices table for refundAmount and chargingQuantity
      'ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "refundAmount" DOUBLE PRECISION DEFAULT 0;',
      'ALTER TABLE "Invoices" ADD COLUMN IF NOT EXISTS "chargingQuantity" DOUBLE PRECISION DEFAULT 0;',

      // 8. Alter Offers table for basicInfo, discount, eligibility, and schedule JSON columns
      'ALTER TABLE "Offers" ADD COLUMN IF NOT EXISTS "basicInfo" JSON;',
      'ALTER TABLE "Offers" ADD COLUMN IF NOT EXISTS "discount" JSON;',
      'ALTER TABLE "Offers" ADD COLUMN IF NOT EXISTS "eligibility" JSON;',
      'ALTER TABLE "Offers" ADD COLUMN IF NOT EXISTS "schedule" JSON;',

      // 9. Alter WebsiteContactInfo table for policy pages
      'ALTER TABLE "WebsiteContactInfo" ADD COLUMN IF NOT EXISTS "termsConditions" JSON;',
      'ALTER TABLE "WebsiteContactInfo" ADD COLUMN IF NOT EXISTS "privacyPolicy" JSON;',
      'ALTER TABLE "WebsiteContactInfo" ADD COLUMN IF NOT EXISTS "refundPolicy" JSON;'
    ];

    for (const query of queries) {
      try {
        console.log(`Running query: ${query}`);
        await client.query(query);
      } catch (queryErr) {
        console.warn(`[WARN] Query failed: ${query} - Error: ${queryErr.message}`);
      }
    }

    console.log('ALTERING SCHEMAS PROCESS COMPLETED!');
  } catch (err) {
    console.error('Error altering table schemas:', err);
  } finally {
    await client.end();
  }
}

alterTables();
