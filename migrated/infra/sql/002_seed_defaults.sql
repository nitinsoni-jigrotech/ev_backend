-- ============================================================================
-- CitrineOS + Jakhar EV Platform — Idempotent Default Seed Data (New DB Only)
-- ============================================================================

INSERT INTO "Tenants" ("id", "name", "isUserTenant", "createdAt", "updatedAt")
VALUES (1, 'Default Tenant', FALSE, NOW(), NOW())
ON CONFLICT ("id") DO NOTHING;

SELECT setval(pg_get_serial_sequence('"Tenants"', 'id'), GREATEST(1, (SELECT COALESCE(MAX("id"), 1) FROM "Tenants")));

INSERT INTO "AppVersionConfigs" ("id", "iosLatestVersion", "iosMinVersion", "androidLatestVersion", "androidMinVersion", "isForceUpdate", "createdAt", "updatedAt")
VALUES ('default', '1.0.0', '1.0.0', '1.0.0', '1.0.0', FALSE, NOW(), NOW())
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "RoleConfigs" ("roleName", "twoFactorEnabled", "enable2FA", "is2faEnabled", "updatedAt") VALUES
  ('SUPER_ADMIN', FALSE, FALSE, FALSE, NOW()),
  ('ADMIN', FALSE, FALSE, FALSE, NOW()),
  ('STATION_OWNER', FALSE, FALSE, FALSE, NOW()),
  ('TECHNICIAN', FALSE, FALSE, FALSE, NOW()),
  ('LAND_OWNER', FALSE, FALSE, FALSE, NOW()),
  ('EV_USER', FALSE, FALSE, FALSE, NOW())
ON CONFLICT ("roleName") DO NOTHING;

INSERT INTO "PaymentGatewayConfigs" ("id", "displayName", "description", "supportedMethods", "isEnabled", "displayOrder", "createdAt", "updatedAt") VALUES
  ('payu', 'PayU', 'PayU Hosted & SDK Checkout', '["upi","card","netbanking"]'::jsonb, TRUE, 1, NOW(), NOW()),
  ('jigropay', 'JigroPay', 'JigroPay UPI & PG', '["upi","card","netbanking"]'::jsonb, TRUE, 2, NOW(), NOW())
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "WebsiteContactInfo" ("id", "email", "phone", "address", "createdAt", "updatedAt")
VALUES ('default', 'support@jakharpowerpoint.com', '+91-0000000000', 'India', NOW(), NOW())
ON CONFLICT ("id") DO NOTHING;
