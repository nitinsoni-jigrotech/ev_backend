-- ============================================================================
-- CitrineOS + Jakhar EV Platform — Idempotent Default Seed Data (New DB Only)
-- ============================================================================

INSERT INTO "Tenants" ("id", "name", "isUserTenant")
VALUES (1, 'Default Tenant', FALSE)
ON CONFLICT ("id") DO NOTHING;

SELECT setval(pg_get_serial_sequence('"Tenants"', 'id'), GREATEST(1, (SELECT COALESCE(MAX("id"), 1) FROM "Tenants")));

INSERT INTO "AppVersionConfigs" ("id", "iosLatestVersion", "iosMinVersion", "androidLatestVersion", "androidMinVersion", "isForceUpdate")
VALUES ('default', '1.0.0', '1.0.0', '1.0.0', '1.0.0', FALSE)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "RoleConfigs" ("roleName", "twoFactorEnabled", "enable2FA", "is2faEnabled") VALUES
  ('SUPER_ADMIN', FALSE, FALSE, FALSE),
  ('ADMIN', FALSE, FALSE, FALSE),
  ('STATION_OWNER', FALSE, FALSE, FALSE),
  ('TECHNICIAN', FALSE, FALSE, FALSE),
  ('LAND_OWNER', FALSE, FALSE, FALSE),
  ('EV_USER', FALSE, FALSE, FALSE)
ON CONFLICT ("roleName") DO NOTHING;

INSERT INTO "PaymentGatewayConfigs" ("id", "displayName", "description", "supportedMethods", "isEnabled", "displayOrder") VALUES
  ('payu', 'PayU', 'PayU Hosted & SDK Checkout', '["upi","card","netbanking"]'::jsonb, TRUE, 1),
  ('jigropay', 'JigroPay', 'JigroPay UPI & PG', '["upi","card","netbanking"]'::jsonb, TRUE, 2)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "WebsiteContactInfo" ("id", "email", "phone", "address", "socialLinks")
VALUES ('default', 'support@jakharpowerpoint.com', '+91-0000000000', 'India', '{}'::jsonb)
ON CONFLICT ("id") DO NOTHING;
