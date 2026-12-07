-- Fix schema drift: add EV onboarding columns declared on the User model
-- but missing from the live Users table. Safe + idempotent (IF NOT EXISTS).
ALTER TABLE "Users"
  ADD COLUMN IF NOT EXISTS "accountType"  VARCHAR(255),
  ADD COLUMN IF NOT EXISTS "countryCode"  VARCHAR(255),
  ADD COLUMN IF NOT EXISTS "referralCode" VARCHAR(255),
  ADD COLUMN IF NOT EXISTS "latitude"     DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "longitude"    DOUBLE PRECISION;
