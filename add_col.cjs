const { Client } = require('pg');

async function run() {
  const client = new Client({
    connectionString: 'postgres://citrine:citrine@157.20.51.180:5432/citrine'
  });
  try {
    await client.connect();
    console.log('Connected!');
    
    const queries = [
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "altPhone" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "accountType" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "countryCode" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "referralCode" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "latitude" FLOAT;',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "longitude" FLOAT;',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "mpin" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "biometricEnabled" BOOLEAN DEFAULT false;',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "permissionsMatrix" JSONB;',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "company" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "gstin" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "pan" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "accountHolder" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "bankName" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "accountNumber" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "ifsc" VARCHAR(255);',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "bookingEvents" BOOLEAN DEFAULT true;',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "chargingEvents" BOOLEAN DEFAULT true;',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "settlementUpdates" BOOLEAN DEFAULT true;',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "chargerFaults" BOOLEAN DEFAULT true;',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "customerReviews" BOOLEAN DEFAULT true;',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "is2FAEnabled" BOOLEAN DEFAULT false;',
      'ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "lastLogin" TIMESTAMP WITH TIME ZONE;'
    ];
    
    for (let q of queries) {
      await client.query(q);
    }
    
    console.log('All missing columns added');
  } catch(e) {
    console.error(e);
  } finally {
    await client.end();
  }
}
run();
