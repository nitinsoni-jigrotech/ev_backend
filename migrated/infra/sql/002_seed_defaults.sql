-- ============================================================================
-- CitrineOS + Jakhar EV Platform — Idempotent Default Seed Data (New DB Only)
-- ============================================================================

INSERT INTO "Tenants" ("id", "name", "isUserTenant", "createdAt", "updatedAt")
VALUES (1, 'Default Tenant', FALSE, NOW(), NOW())
ON CONFLICT ("id") DO NOTHING;

SELECT setval(pg_get_serial_sequence('"Tenants"', 'id'), GREATEST(1, (SELECT COALESCE(MAX("id"), 1) FROM "Tenants")));

INSERT INTO "AppVersionConfigs" (
  "id", "iosLatestVersion", "iosMinVersion", "androidLatestVersion", "androidMinVersion",
  "isForceUpdate", "updateMessage", "androidLatestBuild", "androidMaintenanceMode",
  "iosLatestBuild", "iosMaintenanceMode", "createdAt", "updatedAt"
)
VALUES (
  'default', '1.0.0', '1.0.0', '1.0.0', '1.0.0',
  FALSE, 'Please update to the latest version.', 1, FALSE,
  1, FALSE, NOW(), NOW()
)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "RoleConfigs" ("roleName", "is2FAEnabled", "createdAt", "updatedAt") VALUES
  ('SUPER_ADMIN', FALSE, NOW(), NOW()),
  ('ADMIN', FALSE, NOW(), NOW()),
  ('STATION_OWNER', FALSE, NOW(), NOW()),
  ('TECHNICIAN', FALSE, NOW(), NOW()),
  ('LAND_OWNER', FALSE, NOW(), NOW()),
  ('EV_USER', FALSE, NOW(), NOW())
ON CONFLICT ("roleName") DO NOTHING;

INSERT INTO "PaymentGatewayConfigs" ("id", "displayName", "description", "supportedMethods", "isEnabled", "displayOrder", "mode", "createdAt", "updatedAt") VALUES
  ('payu', 'PayU', 'PayU Hosted & SDK Checkout', '["upi","card","netbanking"]'::jsonb, TRUE, 1, 'test', NOW(), NOW()),
  ('jigropay', 'JigroPay', 'JigroPay UPI & PG', '["upi","card","netbanking"]'::jsonb, TRUE, 2, 'test', NOW(), NOW())
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "WebsiteContactInfo" ("id", "email", "phone", "location", "createdAt", "updatedAt")
VALUES ('default', 'support@jakharpowerpoint.com', '+91-0000000000', 'India', NOW(), NOW())
ON CONFLICT ("id") DO NOTHING;
