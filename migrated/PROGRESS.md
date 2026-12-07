# Migration Progress

Branch: `migration/nodejs-express`

## Module Status

| Module | Status | Notes |
|---|---|---|
| infra/scaffold | done | package.json, .gitignore, PROGRESS.md, copied assets/schemas/rbac-rules |
| config | done | Bootstrap/SystemConfig, env overrides, RBAC loader; 7/7 tests pass |
| db | done | pg.Pool (OID 1700 string), sqlBuilder, advisory locks, auto-heal; 7/7 tests pass |
| utils | done | Logger, decimal/Money, crypto (native argon2), XSS escape, cache, RabbitMQ, storage, SMS/Email, PayU hash, OCPPValidator, Totp, AppVersion, ReverseGeocoder; 9/9 tests pass |
| models | done | Raw SQL repositories (OCPP RepositoryStore + Jakhar/Technician/StationOwner/AuthV1 + hooks); 5/5 tests pass |
| middleware | done | Bot shield, CORS, rewrite, strict jwt.verify + RBAC, upload, GlobalResponse, error/404, AJV; 5/5 tests pass |
| services/core-ocpp | done | OCPP router, WebhookDispatcher, Certificates, Configuration, EVDriver, Monitoring, Reporting, SmartCharging, Tenant, Transactions, CostCalculator/Notifier; 7/7 tests pass |
| services/jakhar-auth | done | AuthV1, OtpService, LegacyPortalAuthService, LegacyEvAuthService, PasswordValidator (`tests/services-jakhar-auth.test.js`) |
| services/jakhar-finance | done | financialUtils, settlementUtils, PaymentGateways, PayUFinanceService, InvoiceService (`tests/services-jakhar-finance.test.js`) |
| services/jakhar-ev | done | EvStationService, EvBookingChargingService, EvWalletService, EvConsumerService, EvNotificationService, ReverseGeocoder, stationsV1 (`tests/services-jakhar-ev.test.js`) |
| services/jakhar-admin | done | AdminDataApi, JakharDataApi, StationOwner, Technician, StationScreen, Cron jobs |
| routes | done | All Express routers (OCPP Data/Message, AuthV1, EV, PayU, Admin, SuperAdmin, CRM, Owner, Tech, Screen, Bookmarks, Health) |
| websockets | done | OCPP WebSocketNetworkConnection (ws), Socket.IO (/socket.io), EV Live Charging WS |
| app-entry | done | Express app assembly, startup self-healing, graceful shutdown |
| infra-native | done | .env.example, ecosystem.config.js (single fork, `APP_NAME=all`), start/stop scripts (`sh`/`ps1`), Nginx WS/Socket.IO config, `create-new-db` (`pg_dump --schema-only` + manual opt-in data copy), `001_schema.sql`, `002_seed_defaults.sql`, `003_optional_data_copy_post.sql`, port & native setup docs in `README.md`, `initDbPool`/graceful shutdown fixes (`tests/infra-native.test.js` 9/9 pass) |
| parity-verification | done | End-to-end API, AuthV1, EV/PayU/Invoice, Portal, Source Bugs & WS parity suite (`tests/parity/parity-e2e.test.js`, `tests/parity-verification.test.js`), plus `RepositoryStore`, `evRouter /v1/stations` & `ocppRouter` wiring fixes |

---

## Phase 3 Verification & Sandbox Notes
- **Mocked / Skipped Live Services (no live PostgreSQL, RabbitMQ, Redis, Nginx, or PM2 daemon in sandbox):**
  - `create-new-db` SQL provisioning (`CREATE DATABASE`, `CREATE EXTENSION postgis`, `001_schema.sql`, `002_seed_defaults.sql`) verified against a mocked `pg.Client` (`tests/infra-native.test.js`). Live `psql` / `pg_dump --schema-only` / manual opt-in `--data-only` execution requires a running PostgreSQL+PostGIS server.
  - RabbitMQ (`amqp://127.0.0.1:5672/jakhar_ev_new`) and Redis were not started in the sandbox; health/shutdown tests ran with `connectBroker: false` and `MemoryCache`.
  - Sandbox blocks outbound loopback TCP `fetch()` (`EACCES 127.0.0.1:<port>`), so `/health`, `/health/live`, and `/health/ready` were verified against live `CitrineExpressServer` instances (`httpServer` + `WebsocketNetworkConnection` bound on ephemeral ports) via in-process `invokeExpressApp`, plus a spawned child process verifying `SIGINT` graceful shutdown (`503` readiness transition, socket/DB pool closure, exit code `0`).
  - Windows WSL `bash -n` returned `Bash/E_ACCESSDENIED` in sandbox and Git Bash was not installed; `.sh` scripts (`start.sh`, `stop.sh`, `create-new-db.sh`) were verified for LF line endings (`\n`) rather than executed on Linux.
  - PowerShell script syntax (`start.ps1`, `stop.ps1`, `create-new-db.ps1`) verified with `[System.Management.Automation.Language.Parser]::ParseFile`.
  - `nginx -t` and `pm2 startOrReload` were not executed live (no Nginx/PM2 daemon running in sandbox).

---

## Source Bugs
*(Bugs preserved from original source to keep 100% behavioral parity)*

1. `apps/Server/src/stationOwner/routes.ts:2395` — `GET /api/station-owner/stations/requests` defines `_request` parameter and references `request`, causing `ReferenceError` -> `500`.
2. `packages/core/src/modules/OcppRouter/src/module/DataApi.ts:305` — `DELETE /data/ocpprouter/websocket` checks `if (existingConfigIndex)` which skips array index `0`.
3. `packages/core/src/modules/Transactions/src/module/CostCalculator.ts` & `packages/base/src/money/Currency.ts` — `Currency` only permits `USD|EUR|CAD|GBP` and throws on `INR`.
4. `packages/core/src/modules/Jakhar/src/module/EvAppDataApi.ts:13828` — Invoice PDF generator hardcodes intra-state `CGST`/`SGST` split instead of using `financialUtils.calculateGSTSplit` for inter-state `IGST`.
5. `packages/core/src/modules/Reporting/src/module/2/MessageApi.ts` — `getReport` expects single `identifier: string` while `_addMessageRoute` passes `string[]`.
6. `apps/Server/src/stationOwner/routes.ts:6385` — `checkAndCancelExpiredBookings` references `Refund` model which is not imported in that file (caught silently by `.catch(() => {})`).

---

## Security Fixes
*(Applied in `/migrated` without altering public API contracts)*

- `config`: Removed hardcoded fallback `JWT_SECRET` (`getJwtSecret()` requires `JWT_SECRET`), removed hardcoded Hubject client defaults, moved test-OTP bypass behind `ENABLE_TEST_OTP_BYPASS=true` (default `false`), removed hardcoded old DB name (`jakhar_ev_new` via env), added separate RabbitMQ vhost/exchange prefix (`jakhar_ev_new`).
- `db`: Replaced all SQL string interpolation with parameterized `$1, $2...` queries and strict identifier allowlist (`quoteIdent`).
- `utils`: Removed hardcoded Gmail SMTP (`EMAIL_USER`/`EMAIL_PASS`), Fortius SMS (`SMS_API_KEY`), and PayU payout fallback credentials; added `escapeHtml()` XSS protection in all HTML email templates; used Node 24 native `crypto.argon2id` for MPIN hashing.
- `middleware`: Removed `jwt.decode` fallback in `authMiddleware` (`verifyJwtToken` enforces `jwt.verify` with `getJwtSecret()`); added `SECURITY_REQUIRE_AUTH_*` env flags (default `false`) for deferred routes; added upload extension allowlist + 20MB limit; sanitized 5xx errors in production.

---

## Deferred Security Hardening
*(Unauthenticated routes kept compatible for now behind env flags, default `false`/OFF)*

- `SECURITY_REQUIRE_AUTH_UPLOAD=false` — `/upload`, `/api/upload*`, `/data/upload*`, `/data/superadmin/upload`, `/data/admin/upload`, `/api/station-owner/upload`, `/api/technician/upload`, `/data/crm/upload`, `/api/crm/upload`
- `SECURITY_REQUIRE_AUTH_CRM=false` — `/data/crm*`, `/api/crm*`, `/data/crm-requests*`, `/api/crm-requests*`
- `SECURITY_REQUIRE_AUTH_INVOICES=false` — `/data/ev/invoices*`, `/data/admin/bookings/:bookingId/invoice/download`, `*/invoice*`
- `SECURITY_REQUIRE_AUTH_WALLET=false` — `/data/ev/wallet/add`, `/data/ev/payment/initiate`, `/data/ev/payu/initiate`, `/data/ev/payu/sdk/hash` (note: `/payu/sdk/hash` signing oracle and `/wallet/add` userId override)
- `SECURITY_REQUIRE_AUTH_PAYMENT_GATEWAYS_ADMIN=false` — `/data/ev/admin/payment-gateways*`
- `SECURITY_REQUIRE_AUTH_POLICY_WRITE=false` — `PUT /data/ev/policy`
