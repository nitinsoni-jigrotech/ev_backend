# Migration Progress

Branch: `migration/nodejs-express`

## Phase 10 Logging Overhaul (Steps 1–5 + Follow-Up Items 0–6 Complete)

| Step | Scope | Key Commits | Status |
|---|---|---|---|
| **Step 1** | Controlled live + idle 10-min log audit (`docs/logging/LOG_AUDIT.md`) | `f4a707a` | Done (CI `51055097062`) |
| **Step 2** | Structured logger & 11-category + per-charger layout design (`docs/logging/LOG_DESIGN.md`) | `6fbadb2` | Done (CI `51057470310`) |
| **Step 3a** | Core async `AppLogger`, redaction, daily/size rotation, gzip, retention, dedupe (`src/common/utils/logger.js`, `tests/logging-core.test.js`) | `5099de3` | Done (CI `51060050172`) |
| **Step 3b** | `http/`, `auth/`, `error/`, `system/` + `AsyncLocalStorage` context (`tests/logging-http-auth.test.js`) | `fd9156b`, `e7f20c7` | Done (CI `51111504470`) |
| **Step 3c** | `charging/`, `payment/`, `wallet/`, `cron/`, `integrations/`, `audit/` (`tests/logging-domains.test.js`) | `8515fd0` | Done (CI `51118604272`) |
| **Step 3d** | Per-charger `chargers/<id>/*`, `_faults.log`, 13 fault detectors, Heartbeat suppression, `commands.log` (`tests/logging-chargers-faults.test.js`) | `1848f2d` | Done (CI `51125048014`) |
| **Step 3e** | Remove `[START_TX_DEBUG]`/`[STOP_TX_DEBUG]` banners & direct `console.*`, mask ticket email PII, route OCPP errors cleanly | `6da700b` | Done (CI `51254260089`) |
| **Step 4** | CLI inspection tools `logs:tail`, `logs:charger`, `logs:faults`, `logs:errors`, `logs:cleanup`, `logs:stats` (`infra/scripts/logs-cli.js`, `tests/logging-tools.test.js`) | `f57e163` | Done (CI `51256146924`) |
| **Step 5** | Live 10-min re-audit (`docs/logging/LOG_RESULT.md`), `defaultConfig.js` fix, `.env.example`, `RUN_GUIDE.md`, `PROGRESS.md`, `FINAL_REPORT.md` | `2782f9b`, `2fa29cd` | Done (CI `51283249674`) |
| **Item 0** | Charger disconnect reasons (who, close codes, tx context, reconnect, flapping, `_rejected.log`, admin disconnect) | `1f3bc0a` | Done (CI `51322011049`) |
| **Item 1** | Fix `RabbitMQConnectionManager` listener leak (flat across 50 connect/disconnect cycles) | `35b0630` | Done (CI `51335349523`) |
| **Item 2** | Uniform UTC ISO-Z timestamps & canonical `"time"` JSON field (`tests/logging-timestamps.test.js`) | `4a04e36` | Done (CI `51337657081`) |
| **Item 3** | Sequential `--test-concurrency=1`, `0` local skips, explicit `(CI-only skip: ...)` labels | `b942e17` | Done (CI `51514316868`) |
| **Item 4** | Collapse high-frequency numbered lines via `LOG_SUMMARY_INTERVAL_SEC` & `normalizeMessageForDedupe` | `307912b` | Done (CI `51519473991`) |
| **Item 6** | Completeness check: status transitions, Boot fw/reason/serial/changed, `summary.json`/`--summary`, `LOG_CLOCK_DRIFT_SEC`, `[SESSION SUMMARY]`, `[CMD]` source+payload, charger CRUD/approval audit diffs, `logs:trace`, `--timeline`, `[STARTUP CONFIG]`, `LOG_MAX_TOTAL_GB`, integration/security telemetry | `2b13919` | Done (CI `51530170442`) |
| **Item 5/Final** | Final 10-min benchmark (`-68.5%` overall, `-99.9%+` 100-charger idle), `.env.example`, `LOG_RESULT.md`, `RUN_GUIDE.md`, `PROGRESS.md`, `FINAL_REPORT.md` | *(this commit)* | Done |

## Phase 9 Refactor Execution (Phases 0–5 Complete)

| Phase | Scope | Key Commits | Status |
|---|---|---|---|
| **Part 1** | OCPP/charger fixes (`1A–1D`), 7 preserved OCPP bug fixes, safety-net baseline & characterization tests | `d96d88f` .. `b9fbd7b` | Done (CI green) |
| **Phase 0** | Re-baseline `phase8-ocpp-modules-parity.mjs`, fix `clear-cache` route, `INTENTIONAL_DEVIATIONS.md` | `fc0a0ea`, `06eb5c3`, `e8fe8f4` | Done (CI green) |
| **Phase 1** | `brandConfig.js` (env + DB fallback, parity defaults) + byte-for-byte snapshot tests | `6241d2e` | Done (CI green) |
| **Phase 2** | Brand parameterization (Groups 2.1–2.4), neutral identifiers (`createAppModels`, `__appSocketIo`, `appHooks`, `EvCmsServer`), `PHASE2_BRAND_SCAN_REPORT.md` | `4135a61`, `d824c21`, `4d29b51`, `07a406a`, `ee4de48`, `b51d849` | Done (CI green) |
| **Phase 3** | Domain-by-domain restructure (`common`, `crm`, `station-screen`, `technician`, `station-owner`, `admin`, `superadmin`, `payments`, `auth`, `ev-app`, `ocpp`) | `2d42d5a`, `95bc196`, `dfab851`, `bead97a`, `54b099d`, `0dedbd0`, `5b4cf89`, `622afc4`, `d4a76c3`, `f86e4c9`, `f21c374`, `aecac7a` | Done (CI green) |
| **Phase 4** | Neutral env-driven DB/user/vhost/bucket/PM2 defaults (`4a`) + removal of 140 transition shims & canonical test/tool imports (`4b`) | `59b1356`, `2e90757` | Done (CI green) |
| **Phase 5** | Final docs (`README.md`, `RUN_GUIDE.md`, `INTENTIONAL_DEVIATIONS.md`, `PROGRESS.md`, `FINAL_REPORT.md`), final gate, secret scan, `git ls-files` audit | *(this commit)* | Done |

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
| parity-verification | done | End-to-end mocked suite (`tests/parity/parity-e2e.test.js`, `tests/parity-verification.test.js`) + Phase 4 dual-server parity suite (`tests/parity/dual-server-parity.mjs`) run against cloned DBs (`jakhar_parity_old` vs `jakhar_parity_new`): Group 5 fixed -> 139 tested, 137 matches, 2 old-source-quirk diffs (`tests/parity/PARITY_REPORT.md`) |

---

## Phase 4 Parity Fix Progress
- **Group 1 (Done):**
  - Fixed `TenantModule` empty-actions wildcard RabbitMQ queue binding (`src/utils/queue.js`, `src/services/core-ocpp/base.js`) and isolated dual-server parity RabbitMQ vhosts (`parity_old`/`parity_new` in `tests/parity/dual-server-parity.mjs`) — OCPP 2.0.1 `BootNotification` + `Heartbeat` on `CHG-A2` now succeed on both servers (`[3, ..., Accepted]`, only `currentTime` differs by ms).
  - Fixed `AuthV1Service` dependency wiring (`limiter`, `sms`, `AUTH_V1_TEST_NUMBERS` in `src/routes/routeUtils.js`, fallback normalization in `src/services/jakhar-auth/AuthV1Service.js`) — `POST /v1/auth/otp/request` + full `/v1/auth` flow now match (`200`).
  - Fixed `GET /data/ev/invoices` (`models.Invoice` instead of undefined `models.BookingInvoice`, returning array matching `EvAppDataApi.ts` in `src/routes/evRouter.js`) — now matches (`200`).
  - Fixed `POST /data/public/queries` 500 (`id: crypto.randomUUID()` + 400 required-field validation in `src/services/jakhar-admin/PortalCrmSupportService.js`) — no longer 500 (returns `200`; Old Fastify returns `404`).
- **Group 2 (Done):**
  - Mounted `GET`/`PUT /data/{ocpprouter,certificates,configuration,evdriver,monitoring,transactions}/systemConfig` in `src/routes/ocppRouter.js` wired with merged `{ ...bootstrapConfig, ...systemConfig }` (`src/server.js`, `src/routes/routeUtils.js`) — all 6 routes now return `200` with full `SystemConfig` (remaining field diffs belong to Group 5/test-env noise).
  - Mounted `/data/configuration/boot` (and `/password`), `/data/monitoring/variableAttribute`, and `/data/transactions/transaction` in `src/routes/ocppRouter.js` supporting `ocppConnectionName` query param and Fastify empty `200` response when transaction is not found — all 3 now match (`200`).
  - Mounted `/data/superadmin/masters/locations` (`GET`/`POST`/`PUT /:id`/`DELETE /:id`) in `src/routes/superadminRouter.js` — now matches (`200`).
  - Parity after Group 2: `139` tested, `77` matches, `62` mismatches (`npm test`: `99/99` pass).
- **Group 3 (Done):**
  - Aligned bot shield (`src/middleware/botShield.js` -> `403 { error: "Forbidden", message: "Access Denied" }`), uploads fallback (`src/middleware/upload.js` -> empty `302` with `Location`), and auth middleware (`src/middleware/authMiddleware.js` -> `401 { error: "Unauthorized", message: "Missing or invalid authorization header" }`, removing accidental `/data/public/*` exclusion so `GET /data/public/contact-info` returns `401` matching `ApiAuthPlugin.ts`).
  - Preserved Fastify `onRequest` URL rewrite behavior in `src/middleware/requestRewrite.js` and scoped `Cache-Control: no-store` in `src/routes/authRouter.js` to `/auth`, `/users`, `/mpin` (`/user/bookings`, `/api/v1/user/bookings`, `/v1/user/bookings` now match Old `404`).
  - Gated `GET /data/ev/bookings/:id` & `/:id/detail` ownership check behind `SECURITY_REQUIRE_BOOKING_OWNERSHIP` in `src/services/jakhar-ev/EvBookingChargingService.js` (`200` matching Old `EvAppDataApi.ts`).
  - Preserved source bugs: `GET /api/station-owner/stations/requests` (`src/routes/stationOwnerRouter.js` -> `500 { message: "request is not defined" }`) and `GET /data/evdriver/localListVersion` (`src/routes/ocppRouter.js` -> `500` `"More than one value found..."` + `src/middleware/errorHandler.js` Fastify 500 JSON shape).
  - Aligned AJV schema error formatting (`body`/`querystring`/`params` prefix in `src/middleware/validate.js`) and wired schemas on `POST /data/ev/qr/scan` and `GET /data/ev/policy` (`src/routes/evRouter.js`) — both now match `400` validation errors identically.
  - Updated unit test assertions (`tests/middleware.test.js`, `tests/routes.test.js`, `tests/parity/parity-e2e.test.js`, `tests/infra-native.test.js`). Parity after Group 3: `139` tested, `88` matches, `51` mismatches (`npm test`: `99/99` pass).
- **Group 4 (Done):**
  - Aligned `GET /data/sampleAis/hello` (`src/routes/healthRouter.js` -> `{ success: true, message: "Hello from Sample AIS (CitrineOS core module)" }`), `POST /ocpp/*` array response `[...]` (`src/routes/ocppRouter.js`, `tests/routes.test.js`), `GET /data/ocpprouter/websocket` reading `systemConfig.util.networkConnection.websocketServers`, and `notFoundHandler` removing `Cache-Control` (`src/middleware/errorHandler.js` -> `/v1/auth/session` 404 match).
  - Implemented `getSuperadminFinanceWallets()` and `getSuperadminFinanceRefunds()` in `src/services/jakhar-admin/AdminFinanceService.js` wired to `src/routes/superadminRouter.js` matching `DataApi.ts` (`{ platformWallet, userAggregates, transactions }` and `{ stats, data }`).
  - Exposed `SUPPORT_CONTACT`, `TERMS_CONTENT`, `PRIVACY_CONTENT` on `EvConsumerService` instances (`src/services/jakhar-ev/EvConsumerService.js`), matched `GET /data/ev/wallet/payment-methods` (`src/services/jakhar-ev/EvWalletService.js`), `GET /data/ev/settings` (`src/services/jakhar-auth/LegacyEvAuthService.js`, `src/routes/authRouter.js`), and notification `GlobalResponse.success(...)` messages (`src/routes/evRouter.js`).
  - Aligned `GET /data/ev/stations`, `stations/:id/chargers`, `stations/:id/slots` (`src/services/jakhar-ev/EvStationService.js`, `src/routes/evRouter.js`) and `GET /data/ev/bookings`, `bookings/:id`, `bookings/:id/detail`, `sessions/:id/completed-summary` (`src/services/jakhar-ev/EvBookingChargingService.js`).
  - Parity after Group 4: `139` tested, `106` matches, `33` mismatches (`npm test`: `99/99` pass).
- **Group 5 (Done):**
  - **Real Payload / Query / Config Bugs Fixed (`migrated/src/`):**
    - `src/models/BaseRepository.js` & `src/db/sqlBuilder.js`: Added Sequelize compatibility for `options.order` (in addition to `orderBy`) and `options.attributes` (including `[col, alias]` pairs), fixing DB row ordering and identical IEEE-754 summation across `GET /data/admin/finance/{revenue,settlements,wallets,refunds}`, `GET /data/superadmin/finance/settlements`, `GET /data/admin/operations/bookings`, and `GET /data/admin/operations/tickets`.
    - `src/models/jakhar/JakharModels.js` & `src/services/jakhar-admin/StationScreenService.js`: Added explicit Sequelize-equivalent `defaultColumns` for `User`, `Station`, and `Charger` plus `StationOwner/Booking` column subset for `getStationScreenFullDetails`, eliminating undeclared PG-only column leakage (`aadhaarCard`, `chargerType`, etc.) on `GET /data/ev/stations/:id/chargers`, `GET /data/ev/bookings/:id`, `GET /data/admin/requests`, `GET /api/station-owner/{stations,chargers}`, and `GET /api/station-screen/:station_id/full-details`.
    - `src/websockets/evLiveChargingWs.js`: Fixed `formatLiveTelemetryPayload()` reading `metrics.chargingTimeSecs` (`undefined` -> `0`) instead of `metrics.elapsedSecs` (`22` / `"00:22"`).
    - `src/config/{constants.js,bootstrapConfig.js,defaultConfig.js}`: Matched Old `SystemConfig` fields (`database.pool: {}`, `modules.transactions.requests` duplicate `MeterValues`, `acme.email`, `HUBJECT_DEFAULT_*`, `ignoreAuthenticationHeaders: false`, omitted `rbacRulesFileName`).
    - `src/routes/evRouter.js` & `src/services/jakhar-ev/EvStationService.js`: Fixed `GET /v1/stations` (`status: 'approved'` = 12), `GET /data/ev/stations` (user lat/lng fallback, `status ILIKE 'approved'`, `createdAt DESC` = 13, 5-min active booking window), `GET /data/ev/stations/filter` (exact `filterHomeStations` pagination/projection with default limit 10 + `GlobalResponse`), `GET /data/ev/stations/:id` (full `GlobalResponse` + `chargers[].connectors[]` + `pricingDetails` + `reviews`), `GET /data/ev/stations/:id/slots` (`AVAILABLE`/`RESERVED` uppercase), and `GET /data/ev/home` (`Station`/`Charger` attributes + `'Home data fetched successfully'`), plus updating `EvStationService.scanQrCode` & `tests/services-jakhar-ev.test.js` (`qr.data`).
    - `src/services/jakhar-admin/PortalCrmSupportService.js`: Aligned `getSupportTickets` role (`ADMIN`), status, and priority normalization with `AdminDataApi.ts`.
  - **Environment / Test-Noise Normalizer (`tests/parity/dual-server-parity.mjs`) & Harness Fixes (`tests/parity/_oldServerWorker.mjs`):**
    - Normalized verified environment/test noise only: volatile timestamps (`currentTime`, `lastLogin`), host HTTP ports in URLs (`18080`/`28080`), test-isolated config/websocket values (`centralSystem.port`, WS ports `18081/18082` vs `28081/28082`, `database.database`, `amqp.{url,exchange}`, temp `defaultFilePath`, asset paths `logoPath`/`accountKeyFilePath`).
    - Ordered read-only `GET /data/admin/website/queries` before mutating `POST /data/public/queries`; canonicalized `repoRoot` with `fs.realpathSync.native()` in `_oldServerWorker.mjs` and passed `{ perMessageDeflate: false }` in `testSocketIoStationScreen`.
  - **Remaining 2 Non-Payload / Old-Source-Quirk Diffs (Zero Real Mismatches on New):**
    1. `POST /data/public/queries` (`Old 404` vs `New 200`): `JakharDataApi` uses `EventGroup.Tenant`, so Fastify does not bind `@AsDataEndpoint('public/queries')` at `/data/public/queries` (swagger specifies `/data/public/queries`, New returns `200`).
    2. `Socket.IO /station-screen connect frame` (`Old ERROR: Invalid WebSocket frame: RSV1 must be clear` vs `New OK`): Old Fastify dual WS upgrade handler corrupts raw Engine.IO WS frames; New emits `42/station-screen,["connected",{"status":"ok","stationId":"all"}]` cleanly.
  - Parity after Group 5: `139` tested, `137` matches, `2` old-source-quirk diffs (`0` real payload mismatches; `npm test`: `99/99` pass).
- **Group 6 (Done):**
  - Expanded `tests/parity/dual-server-parity.mjs` with `extraVolatileKeys` support and 34 mutating endpoint scenarios against the two isolated cloned DBs (`jakhar_parity_old` vs `jakhar_parity_new`): Bookings (`quote`, `create`, `pay`, `cancel`, `rebook`), Charging (`set-limit`, `pause`), Wallet (`add`, `topup/initiate`, `topup/confirm`, `cards` POST/DELETE), Payments (`payu/initiate`, `payu/verify/:txnid`, `payu/sdk/hash`, `payu/webhook`, `payment/initiate`, `admin/wallet/adjust`), EV (`ratings`, `favourites`, `offers/apply`, `vehicles` CRUD, `support` POST + `:id/reply`), Admin (`marketing/offers`, `settings/profile`, `website/contact-info`), SuperAdmin (`masters/locations` CRUD), Station Owner (`settlements/request` + SuperAdmin `approve`), and OCPP CRUD (`boot` PUT/DELETE, `tariff` PUT/DELETE, `tlsReload` POST).
  - **Mutating Endpoint Fixes (`migrated/src/`):**
    - `src/services/jakhar-ev/EvWalletService.js`: Added `EvWalletService.formatCard` (used in `saveCard` and `getPaymentMethods`), mapped `holderName` column on `SavedCard`, and aligned `addToWallet`, `saveCard`, `deleteCard`, and `initiateTopUp` `GlobalResponse` payloads.
    - `src/services/jakhar-ev/EvConsumerService.js`: Wrapped `saveVehicle`, `deleteVehicle`, `rateStation`, `addFavourite`, `removeFavourite`, `createTicket`, and `replyTicket` in exact `GlobalResponse.success(...)` payloads matching `EvAppDataApi.ts`; removed `userId` from `replyTicket` message entries.
    - `src/routes/evRouter.js` & `src/routes/adminRouter.js` & `src/routes/ocppRouter.js`: Added `validateSchema` middleware matching Fastify AJV schemas on `POST /data/ev/wallet/cards`, `POST /data/ev/support`, `POST /data/admin/marketing/offers`, and `POST /data/ocpprouter/tlsReload`; matched `DELETE /data/transactions/tariff` text response.
    - `src/services/jakhar-admin/PortalCrmSupportService.js`: Generated UUID `id` on `createOffer` and whitelisted `WebsiteContactInfo` columns in `updateWebsiteContactInfo`.
    - `src/models/ocpp/CoreRepositories.js`: Added `TariffRepository.createOrUpdateTariff`, `upsertTariff` defaults, and `formatTariff()` to match Sequelize decimal (`parseFloat`) and `validFrom` serialization.
    - `src/middleware/errorHandler.js`: Aligned Fastify AJV `FST_ERR_VALIDATION` 400 shape for non-`/data/ev/` and non-`/v1/` routes.
    - `src/routes/payuRouter.js`, `src/services/jakhar-finance/PaymentGateways.js`, & `src/services/jakhar-finance/PayUFinanceService.js`: Matched `POST /data/ev/payu/initiate` `{ success: true, data: result }` wrapper, gated `merchantSalt` omission behind `SECURITY_HIDE_PAYU_SALT === 'true'`, and added `FinanceError(..., details)` `502` handling on `verifyPayUTopUp`.
    - `src/routes/stationOwnerRouter.js`: Matched `400`/`401`/`403` `{ message }` error shape for `/api/settlements/request` and `/api/station-owner/settlements/request`.
  - **Final Parity after Group 6:** `173` endpoints & WS flows tested, `171` matches, `2` old-source-quirk diffs (`POST /data/public/queries` Old `404` vs New `200`, `Socket.IO /station-screen` Old RSV1 frame error vs New `OK`), `0` real mismatches (`npm test`: `99/99` pass).
- **Group 7 (Done):**
  - Covered all remaining `98` OCPP `1.6`, `2.0.1`, and `2.1` Swagger action endpoints in `tests/parity/dual-server-parity.mjs` (bringing total Swagger untested from `121` down to `23`) using `@citrineos/base` schema-synthesized request bodies and `tests/parity/_externalStubs.mjs` (deterministic stubbing for PayU Verify/Payout, JigroPay, SMS, Google Maps/Nominatim, Nodemailer, and Firebase Messaging across `_oldServerWorker.mjs` and `_newServerWorker.mjs`).
  - **OCPP Action Fixes (`migrated/src/`):**
    - `src/middleware/validate.js` & `src/routes/ocppRouter.js` & `tests/routes.test.js`: Added OCPP keyword registration (`addOcppKeywords`), cached schema compilation, and request-body schema validation (`400 FST_ERR_VALIDATION`) on all `/ocpp/*` routes.
    - `src/routes/ocppActionDispatch.js` & `src/models/ocpp/RepositoryStore.js`: Implemented Old `MessageApi.ts` controller pre/post-call checks, batching, DB persistence, and preserved source quirks (`1.6` `changeConfiguration`/`getConfiguration`/`signedUpdateFirmware`, `2.0.1`/`2.1` `installCertificate`, `deleteCertificate`, `setNetworkProfile`, `cancelReservation`, `reserveNow`, `sendLocalList`, `setVariables`, `clearVariableMonitoring`, `getVariables`, `setVariableMonitoring`, `getReport`, `getMonitoringReport`, `clearChargingProfile`, `getChargingProfiles`, `setChargingProfile`).
    - `src/models/ocpp/DeviceModelRepository.js`: Removed erroneous `hasTimestamps: false` on `ComponentVariables` so `createdAt`/`updatedAt` auto-populate on `createOrUpdateDeviceModelByStationId`.
  - **Parity after Group 7:** `271` tested, `269` matches, `2` Intentional Deviation / Old Quirk diffs (`0` real mismatches; `npm test`: `99/99` pass; `23/176` Swagger ops remaining).
- **Group 8 (Done):**
  - Covered all remaining `23` Swagger operations (`POST /evdriver/webpayment/initiate`, `OcppRouter` `subscription`/`websocket`/`websocketMapping`/`connection`, `Certificates` `certificateChain`/`rootCertificate`/`uploadExistingCertificate`/`regenerateExistingCertificate`, `Configuration` `password`/`serverNetworkProfile`, `Monitoring` `variableAttribute` PUT/DELETE, `PUT /data/*/systemConfig` x6, and `PUT /data/admin/website/queries/:id/resolve`), reducing `Swagger Untested` to `0 / 176`.
  - **Group 8 Fixes (`migrated/src/`):**
    - `src/routes/ocppRouter.js` & `tests/parity/parity-e2e.test.js`: Added `POST /evdriver/webpayment/initiate` (`TotpUtil`, `WebPaymentsCtrlr.SharedSecret` `503`, cache limits, non-fatal `NotifyWebPaymentStarted`); aligned `POST /data/ocpprouter/subscription` validation & numeric ID response; aligned `POST/DELETE /data/ocpprouter/websocket` (`tenantId` schema, duplicate check, index-0 skip preservation, `200` empty body), `PUT/DELETE /data/ocpprouter/websocketMapping` (`path` query + config/DB/cache sync), and `DELETE /data/ocpprouter/connection`; implemented full `generateCertificateChain`, `installRootCertificate`, `uploadExistingCertificate`, and `regenerateExistingCertificate`; aligned `POST /data/configuration/password` (`16-40` pattern + `{ success, payload }`), `DELETE /data/configuration/serverNetworkProfile` (`ChargingStationNetworkProfiles` destroy count), and `DELETE /data/monitoring/variableAttribute` (`text/plain` delete count).
    - `src/models/ocpp/ExtendedRepositories.js`: Serialized `CertificateRepository.createOrUpdateCertificate` `serialNumber` as string to match Sequelize `BIGINT`.
    - `src/middleware/errorHandler.js`: Aligned non-`/data/ev/` non-`/v1/` 4xx responses with Fastify `{ statusCode, error, message }` shape (without `success: false`).
  - **Parity after Group 8:** `294` tested, `292` matches, `2` Intentional Deviation / Old Quirk diffs (`0` real mismatches; `0 / 176` Swagger untested; `npm test`: `99/99` pass).
- **Group 9 (Done):**
  - Expanded `tests/parity/dual-server-parity.mjs` (`FormData` multipart support and 36 additional mutating Group 9 scenarios against the two isolated cloned DBs with `_externalStubs.mjs` stubbing PayU, JigroPay, SMS, email, and FCM): **Uploads** (`POST /upload`, `/data/upload`, `/data/admin/upload`, `/data/superadmin/upload`, `/api/station-owner/upload`, `/api/technician/upload`, `/data/crm/upload`, plus `POST /upload` no-file `400`), **Payouts & Payment Gateways** (`POST /data/ev/payu/payout/transfer` missing params `400` + valid payout, `POST /data/ev/payu/topup/verify` missing ref `400` + not found `404`, `POST /data/ev/payment-gateway/webhook/jigropay`, `POST /data/ev/payment/verify`, `GET /data/ev/admin/payment-gateways` + `POST .../upsert` + `PUT .../:gateway/toggle` + `DELETE .../:gateway`), **Settlements** (`PUT /api/settlements/bank`, `POST /api/settlements/pay-dues`, `GET /api/settlements/transactions`, `PUT /data/superadmin/settlements/:id/reject`), and **CRUD Mutations** (`POST /data/marketing/notifications`, `POST /data/admin/marketing/notifications`, `POST /data/superadmin/marketing/notifications`, `POST/PUT/DELETE /data/superadmin/expenses`, `POST /data/admin/wallet/credit-user`, `POST /data/admin/requests/:id/action`, `POST/PUT/DELETE /api/station-owner/marketing/offers`, `POST /api/technician/checklist`, `POST /api/technician/inventory/request`, `POST /data/crm/onboarding` missing mandatory `400` + valid multipart).
  - **Group 9 Fixes (`migrated/src/`):**
    - `src/routes/adminRouter.js`, `src/routes/superadminRouter.js`: Returned `{ success: false, message: 'Request must be multipart' }` (`400`) for non-multipart uploads and added `CreateNotificationSchema` `validateSchema` on notification endpoints.
    - `src/routes/payuRouter.js`, `src/services/jakhar-finance/PayUFinanceService.js`: Added `validateSchema` on `POST /data/ev/payu/payout/transfer` and `details` (`errors`) on `FinanceError` for `MISSING_MERCHANT_REF` and `TOPUP_NOT_FOUND`.
    - `src/routes/stationOwnerRouter.js`, `src/services/jakhar-admin/StationOwnerService.js`: Matched `PUT /api/settlements/bank` `400`/`401`/`403` `{ message }` error shape; returned `200` on `POST /api/station-owner/marketing/offers`; whitelisted `OFFER_COLS` and Sequelize defaults in `createOffer` and `updateOffer`.
    - `src/services/jakhar-admin/AdminFinanceService.js`: Wrapped `createStationExpense` return value in `GlobalResponse.success('Expense recorded successfully.', expense)`.
    - `src/services/jakhar-admin/TechnicianService.js`, `src/routes/technicianRouter.js`, `src/routes/crmRouter.js`: Omitted string `id` on auto-increment `TechnicianInspectionChecklist` and `TechnicianInventoryRequest` rows, set `updatedAt` on `TechnicianInventoryRequest.create`, added `validateSchema` on `/api/technician/checklist`, matched `{ message }` `400` error shape on technician routes, and matched `{ success: false, statusCode: 400, error, message }` on `/data/crm/onboarding*`.
  - **Final Parity after Group 9:** `330` endpoints & WS flows tested, `328` matches, `2` Intentional Deviation / Old Quirk diffs (`POST /data/public/queries`, `Socket.IO /station-screen connect frame`), `0` real mismatches, `0 / 176` Swagger untested (`npm test`: `99/99` pass).

---

## Phase 4 Optimization Notes
- `src/db/pool.js`: Added optional `statementTimeoutMs`, `queryTimeoutMs`, and `allowExitOnIdle` pool config fields; combined `BEGIN ISOLATION LEVEL <level>` into a single DB round-trip in `withTransaction`.
- `src/db/autoHeal.js`: Removed 3 duplicate `Bookings` `ALTER TABLE` statements (`linkedTxDbId`, `finalMeterReceived`, `reversed`).
- `src/models/BaseRepository.js`: Removed duplicate `buildSelect()` call in `count()`; parallelized `findAll()` and `count()` via `Promise.all` in `findAndCountAll()` when not sharing a transaction client.
- `src/health/HealthCheckService.js`: Parallelized `_checkCache()` and `_checkDatabase()` via `Promise.all` in `_checkConnections()`.
- `src/routes/routeUtils.js`, `healthRouter.js`, `payuRouter.js`: Extracted shared async `sendFirstExistingHtml()` using `fs.promises.readFile` for `/advanced_simulator` and `/payment_tester.html`.

---

## Parity Mismatches
*(Observed verbatim by running `node migrated/tests/parity/dual-server-parity.mjs` against `apps/Server` on port `18080` / DB `jakhar_parity_old` and `migrated` on port `28080` / DB `jakhar_parity_new`, both restored from the same read-only `citrine` dump. Full JSON diffs saved in `tests/parity/PARITY_REPORT.md` & `tests/parity/PARITY_REPORT.json`. Not fixed silently — awaiting instruction.)*

### Summary
- **Total Endpoints & WebSocket Flows Tested:** 131 (Swagger + Postman + Vitest + WebSocket/Socket.IO)
- **Matches:** 65
- **Mismatches:** 66
- **Untested Swagger Operations:** 129 / 176 (listed in `tests/parity/PARITY_REPORT.md`)

### 1. New-Server 500s / Runtime Errors (3)
1. `POST /v1/auth/otp/request` — Old `200` (`{ data: { challengeId, expiresIn: 300, resendAvailableIn: 30 } }`) vs New `500` (`Cannot read properties of undefined (reading 'cooldown')`).
2. `GET /data/ev/invoices` — Old `200` (`{ data: [] }`) vs New `500` (`Cannot read properties of undefined (reading 'findAll')`).
3. `POST /data/public/queries` — Old `404` (`Route POST:/data/public/queries not found`) vs New `500` (`null value in column "id" of relation "WebsiteQueries" violates not-null constraint`).

### 2. WebSocket & Socket.IO Frame Mismatches (3)
4. `WS /CP_PARITY_1` (`ws://127.0.0.1:18081` vs `:28081`, OCPP 2.0.1 `BootNotification` + `Heartbeat`) — Old `[3, "boot-parity-1", { status: "Accepted", interval: 60, currentTime }]` vs New `[4, "boot-parity-1", "InternalError", ..., { code: "P0001" }]`.
5. `WS /socket.io/?EIO=4&transport=websocket` (`/station-screen`) — Old errored (`Invalid WebSocket frame: RSV1 must be clear`) vs New emitted `42/station-screen,["connected",{"status":"ok","stationId":"all"}]`.
6. `WS /data/ev/charging/cd6705f8-2dc9-4c74-bf66-f852358820df/socket` — Initial telemetry frame differs on `elapsedSecs` (`22` vs `0`) / `elapsedFormatted` (`"00:22"` vs `"00:00"`).

### 3. Routes Missing on New Server (`200` Old vs `404` New) (10)
7. `GET /data/ocpprouter/systemConfig` — Old `200` vs New `404`.
8. `GET /data/certificates/systemConfig` — Old `200` vs New `404`.
9. `GET /data/configuration/boot?ocppConnectionName=CP180&tenantId=1` — Old `200` vs New `404`.
10. `GET /data/configuration/systemConfig` — Old `200` vs New `404`.
11. `GET /data/evdriver/systemConfig` — Old `200` vs New `404`.
12. `GET /data/monitoring/variableAttribute?ocppConnectionName=CP180&tenantId=1` — Old `200` vs New `404`.
13. `GET /data/monitoring/systemConfig` — Old `200` vs New `404`.
14. `GET /data/transactions/transaction?ocppConnectionName=CP180&transactionId=TX-MISSING&tenantId=1` — Old `200` vs New `404`.
15. `GET /data/transactions/systemConfig` — Old `200` vs New `404`.
16. `GET /data/superadmin/masters/locations` — Old `200 { data: [] }` vs New `404`.

### 4. Status Code, Auth, Middleware & Bug-Preservation Mismatches (10)
17. `GET /.env` — Both `403`, Old `{ message: "Access Denied" }` vs New `{ success: false, statusCode: 403, message: "Forbidden" }`.
18. `GET /uploads/stations/nonexistent-parity.png` — Both `302`, Old empty body/`content-type` vs New `text/plain` `Found. Redirecting to ...`.
19. `GET /api/technician/faults` (unauth) — Both `401`, Old `{ message: "Missing or invalid authorization header" }` vs New `{ success: false, statusCode: 401, message: "Authentication required" }`.
20. `GET /data/evdriver/localListVersion?ocppConnectionName=CP180&tenantId=1` — Old `500` vs New `200 null`.
21. `GET /user/bookings` — Old `404` vs New `200` (Express rewrite works; Fastify `onRequest` rewrite runs after route match).
22. `GET /api/v1/user/bookings` — Old `404` vs New `200`.
23. `GET /v1/user/bookings` — Old `404` vs New `200`.
24. `GET /data/ev/bookings/cd6705f8-2dc9-4c74-bf66-f852358820df` — Old `200` vs New `403 Forbidden` (ownership check on another user's booking).
25. `GET /data/ev/bookings/cd6705f8-2dc9-4c74-bf66-f852358820df/detail` — Old `200` vs New `403 Forbidden`.
26. `GET /data/public/contact-info` — Old `401 Unauthorized` vs New `200`.
27. `GET /api/station-owner/stations/requests` — Old `500 { message: "request is not defined" }` (documented source bug) vs New `200 []`.

### 5. OCPP, EV, Admin, SuperAdmin, Owner & Screen Payload / Ordering Diffs (39)
28. `GET /data/sampleAis/hello` — Old `{ message: "Hello from Sample AIS (CitrineOS core module)", success: true }` vs New `"Hello from SampleAisModule!"`.
29. `GET /data/ocpprouter/websocket` — Old 2 items (`127.0.0.1:18081/18082`) vs New 4 items (`0.0.0.0:8081/8082` + extra fields).
30. `POST /ocpp/2.0.1/configuration/triggerMessage?identifier=CP_PARITY_MISSING&tenantId=1` — Old returns array `[{ success: false, payload }]` vs New returns object `{ success: false, payload }`.
31. `POST /ocpp/1.6/configuration/triggerMessage?identifier=CP_PARITY_MISSING&tenantId=1` — Old array `[...]` vs New object `{...}`.
32. `POST /ocpp/2.1/configuration/triggerMessage?identifier=CP_PARITY_MISSING&tenantId=1` — Old array `[...]` vs New object `{...}`.
33. `POST /ocpp/2.0.1/reporting/getBaseReport?identifier=CP_PARITY_MISSING&tenantId=1` — Old array `[...]` vs New object `{...}`.
34. `POST /ocpp/2.0.1/evdriver/getLocalListVersion?identifier=CP_PARITY_MISSING&tenantId=1` — Old array `[...]` vs New object `{...}`.
35. `GET /v1/stations?page=1&limit=5` — New adds `Cache-Control: no-store`; `totalItems` (`12` vs `16`) and `availabilityLabel` differ.
36. `GET /data/ev/stations` — Old `data: { pagination, stations }` + `message: "Stations fetched successfully"` vs New `data: [...]` + `message: "Success"`.
37. `GET /data/ev/stations/filter?minPower=10` — Old `pageSize: 10, totalItems: 13` vs New `pageSize: 20, totalItems: 16`.
38. `GET /data/ev/stations/STN-C-SCHEME` — `chargers[]`/`connectors[]` schema fields differ (`availabilityLabel`/`chargerId` vs `available`/`availableSlots`).
39. `GET /data/ev/stations/STN-C-SCHEME/chargers` — New includes `chargerType: null`, `online: false`.
40. `GET /data/ev/stations/STN-C-SCHEME/slots` — Old `{ dates: [...] }` (4 slots) vs New `{ chargerId, slots: [...] }` (24 slots).
41. `POST /data/ev/qr/scan` — Both `400`; Old AJV error (`body must have required property 'payload'` + `errors[]`) vs New `{ message: "No QR payload provided" }`.
42. `GET /data/ev/home` — `nearbyStations[].availabilityLabel` slot counts differ (`0/1` vs `0/2`, `0/0` vs `0/20`).
43. `GET /data/ev/bookings` — Old `data: { data: [], pagination: ... }` vs New `data: []`.
44. `GET /data/ev/sessions/cd6705f8-2dc9-4c74-bf66-f852358820df/completed-summary` — New includes extra `Bookings` fields (`actualAmount`, `adminCommissionAmount`, etc.).
45. `GET /data/ev/wallet/payment-methods` — Old `{ moreOptions, recommended, upi }` vs New `{ methods: [...] }`.
46. `GET /data/ev/notifications` — Old `message: "Notifications fetched successfully"` vs New `message: "Success"`.
47. `GET /data/ev/notifications/unread-count` — Old `message: "Unread count fetched"` vs New `message: "Success"`.
48. `GET /data/ev/settings` — Old `{ counts: ... }` vs New `{ biometricEnabled, emailNotifications, hasMpin, ... }`.
49. `GET /data/ev/info/support` — Old includes `data.support: { email, hours, phone }` vs New omits `support`.
50. `GET /data/ev/info/terms` — Old JSON GlobalResponse body vs New empty body `""`.
51. `GET /data/ev/info/privacy` — Old JSON GlobalResponse body vs New empty body `""`.
52. `GET /data/ev/policy` (missing `key`) — Both `400`; Old AJV `{ errors, message: "querystring must have required property 'key'" }` vs New `{ message: "Key parameter is required" }`.
53. `GET /data/admin/finance/revenue` — Minor IEEE-754 float tail diff (`70422.91583999999` vs `70422.91584000005`, `2941.45` vs `2941.4500000000003`).
54. `GET /data/admin/finance/settlements` — Row ordering differs (`amount: 987.17` vs `800`).
55. `GET /data/admin/finance/wallets` — Row ordering differs (`13.94` vs `1315.7`).
56. `GET /data/admin/finance/refunds` — Row ordering differs (`8.23` vs `1315.7`).
57. `GET /data/admin/operations/bookings` — Row ordering differs (`113.94` vs `91.77`).
58. `GET /data/admin/operations/tickets` — Row ordering differs (`assignedTo: TEC_001` vs `null`).
59. `GET /data/admin/settings/profile` — `profile.avatar` host port (`18080` vs `28080`) and `lastLogin` ms diff.
60. `GET /data/admin/requests` — New includes explicit `null` columns (`aadhaarCard`, `addressProof`, etc.) omitted in Old.
61. `GET /data/superadmin/finance/settlements` — Row ordering differs (`987.17` vs `800`).
62. `GET /data/superadmin/finance/wallets` — Old `{ platformWallet, transactions... }` vs New bare array `[...]`.
63. `GET /data/superadmin/finance/refunds` — Old `{ data: [...] }` vs New bare array `[...]`.
64. `GET /api/station-owner/stations` — New includes explicit `null` columns (`aadhaarCard`, etc.) omitted in Old.
65. `GET /api/station-owner/chargers` — New includes `chargerType: "DC"` omitted in Old.
66. `GET /api/station-screen/STN-C-SCHEME/full-details` — `bookings[0]` includes extra DB columns on New (`adminCommissionAmount`, `amountReserved`, etc.).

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
7. `packages/base/src/interfaces/modules/OCPPValidator.ts` — `OCPP1_6_CALL_SCHEMA_RECORD` omits `SignedUpdateFirmware`, causing `sendCall` on `/ocpp/1.6/configuration/signedUpdateFirmware` to throw `Invalid message format` (`500`).
8. `packages/core/src/dal/layers/sequelize/repository/LocalAuthList.ts:39` — `SequelizeLocalAuthListRepository` passes `Authorization.MODEL_NAME` instead of `LocalListVersion.MODEL_NAME`, causing `LocalListAuthorization is not associated to Authorization!` on `POST /ocpp/{2.0.1,2.1}/evdriver/sendLocalList`.
9. `packages/core/src/modules/Reporting/src/module/2/MessageApi.ts:105,178` — `getCustomReport` and `getMonitoringReport` dereference optional arrays (`.length`) without null checks (`500` when omitted) and return a single `IMessageConfirmation` object instead of an array.
10. `packages/base/src/ocpp/persistence/querySchema.ts:63` — `MessageConfirmationSchema` types `payload` as `'string'`, so `POST /ocpp/1.6/configuration/getConfiguration` coerces `{ batch, message, ocppConnectionName }` to `"[object Object]"`.
11. `packages/core/src/modules/EVDriver/src/module/2/MessageApi.ts:315` — `reserveNow` hardcodes `OCPPVersion.OCPP2_0_1` even when mounted for OCPP 2.1.

## Intentional Deviation / Old Quirk
*(Verified differences where New Express behaves cleanly per specification and Old Fastify cannot due to Old runtime quirks)*

1. `POST /data/public/queries` (`Old 404` vs `New 200`): Old `JakharDataApi` inherits `EventGroup.Tenant` rather than mounting `/data/public/queries`, even though `swagger_output.json` specifies `POST /data/public/queries`. New Express serves the route cleanly (`200`).
2. `WS /socket.io/?EIO=4&transport=websocket (/station-screen)` (`Old ERROR: Invalid WebSocket frame: RSV1 must be clear` vs `New OK`): Old Fastify dual-WebSocket upgrade handling corrupts raw Engine.IO compressed/extended frames; New Express emits `42/station-screen,["connected",{"status":"ok","stationId":"all"}]` cleanly.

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
- `SECURITY_HIDE_PAYU_SALT=false` — `POST /data/ev/payu/initiate` (keep `merchantSalt` omitted only when enabled)

---

## Phase 6 Completion Status
- **Group A (Run-Ready Local Setup):** Created `.env` (gitignored), [MISSING_CONFIG.md](file:///d:/Node/JAKHAR_JS/migrated/MISSING_CONFIG.md), `infra/scripts/setup.js` (`npm run setup`), and `npm run start:local`. Provisioned `jakhar_ev_new` (schema + PostGIS + data copy from read-only `citrine`) and RabbitMQ vhost `/jakhar_ev_new` with matching table row counts.
- **Group B (Payment Test-Mode Guard, Payouts & Money Parity):** Added boot refusal guard (`PAYU_MODE=test`, `ALLOW_PROD_PAYMENTS=false`) and `PAYOUT_ENABLED=false` guard; fixed `> ₹5` overshoot wallet debit in `EvBookingChargingService.stopCharging`; verified `7/7` tests in `tests/phase6-payments-and-money.test.js` including exact money math parity against legacy `dist/`.
- **Group C (Untested Areas + Live OCPP + 15-min Soak):** Fixed AMQP `OcppError` description serialization, `EVDriverModule` positional wiring, and RabbitMQ queue/consumer burst race; verified `tests/phase6-untested-areas.test.js` plus live dual-server OCPP 1.6/2.0.1/2.1/TLS/mTLS, PG `FOR UPDATE`, `autocannon`, and 200-WS soak (`tests/load/LOAD_SOAK_REPORT.md`).
- **Group D (Deferred Security Hardening):** Gated all 9 deferred security hardening controls (including `SECURITY_REQUIRE_OWNERSHIP_CHECKS` IDOR enforcement across bookings/invoices/vehicles/support/wallet/verify and `SECURITY_HIDE_PAYU_SALT` masking) behind env flags (`false` in `.env`/`.env.example`, `true` in `.env.example.production`). Documented in `SECURITY_FLAGS.md` and verified (`9/9` pass in `tests/phase6-security-flags.test.js`).
- **Group E (Parity Rerun & Final Report):** Fixed missing 5-second `CronJobsService.runLiveSessionSimulationTick()` durationMinutes loop & added regression test. Re-ran full suite (`121/121` pass across `50` suites) and dual-server parity (`330` tested, `328` matches, `2` documented Intentional Deviations, `0` real mismatches, `0 / 176` Swagger untested). Output [FINAL_REPORT.md](file:///d:/Node/JAKHAR_JS/migrated/FINAL_REPORT.md).
- **Group F (Live Self-Run Verification & Run Guide):** Executed `npm run setup` + `npm run start:local` against live PostgreSQL `jakhar_ev_new` (`113` tables + PostGIS) and RabbitMQ `/jakhar_ev_new` on `.env` ports `9080`/`9081`/`9082` (`8080`/`8081`/`8082` remain held by external legacy `PID 38640`). Verified `/health`, `/health/live`, `/health/ready` (`pass`), OCPP WS `9081` (`ocpp2.0.1` `BootNotification`, `ocpp1.6` `Heartbeat`, invalid subprotocol rejected) & `9082` (`401` BasicAuth gate), Socket.IO `/station-screen` (`connected`), 12 live REST endpoints (`200 OK`), all 4 log folders (`logs/system`, `logs/charging`, `logs/charger-logs`, `logs/payment`), and 60s cron execution. Note: on Windows non-TTY daemon shutdown via `manage_task kill` (and `AttachConsole` across `CREATE_NO_WINDOW`), OS terminates the background process directly; genuine `SIGINT` graceful shutdown (`Graceful shutdown initiated` / `Shutdown complete`, exit `0`) is verified in `tests/infra-native.test.js` (`Ctrl+C` in interactive terminal). Zero leftover `migrated` processes, zero bound `9080/9081/9082` listeners, zero temp DBs. Documented Hinglish guide in [RUN_GUIDE.md](file:///d:/Node/JAKHAR_JS/migrated/RUN_GUIDE.md).

---

## Phase 7 Completion Status
- **Group A (Swagger `/docs` Fix & Verification):** Copied `swagger_output.json` (`156` paths, `176` operations, `245` schemas, `19` tags) to `src/config/swagger-spec.json` and added [swaggerRouter.js](file:///d:/Node/JAKHAR_JS/migrated/src/routes/swaggerRouter.js) (`swagger-ui-express`) serving public `GET /docs`, `/docs/`, `/docs/index.html` (`200 text/html`), `/docs/json` (`200 application/json`), and `/docs/static/*` while respecting `util.swagger` options (`enabled`, `path`, `exposeData`, `exposeMessage`) and `SWAGGER_ENABLED`. Added [swagger.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/swagger.test.js) (`2/2` pass). Live Old (`http://127.0.0.1:8080/docs`, newer external server) vs `swagger_output.json` (`176` ops): New matches `swagger_output.json` (`176` ops) with zero diff.
- **Group B (Remaining Checks, Security Cleanup & Audit):**
  - Added [phase7-checks.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/phase7-checks.test.js) (`2/2` pass): real `SIGINT` graceful shutdown under open OCPP + Socket.IO WS sessions (`Graceful shutdown initiated`, `Shutdown complete`, exit `0`, ports freed) and strict `AUTH_V1_TEST_NUMBERS` gating (`6350481444` / `123456` rejected when unset, accepted when configured).
  - Removed all hardcoded test numbers/OTPs (`6350481444`, `'123456'`), fallback PayU/JigroPay keys/salts in [PaymentGateways.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-finance/PaymentGateways.js), and plaintext prod PayU constants in [payu.js](file:///d:/Node/JAKHAR_JS/migrated/src/utils/payu.js) (replaced with SHA-256 digest checks).
  - Upgraded `nodemailer@^10.6.4` and `zod@^4.6.7` (`zod/v3` compat imports); `npm audit --audit-level=high` reports `0` high and `0` critical vulnerabilities (`9` moderate transitive in `uuid`).
  - Added `npm run lint` ([lint.js](file:///d:/Node/JAKHAR_JS/migrated/infra/scripts/lint.js)) -> `170` JS files syntax OK; `npm test` -> `126/126` pass locally (`52` suites, `0` fail); dual-server parity -> `328/330` matches (`2` documented Intentional Deviations, `0` real mismatches, `0/176` untested); live `npm run start:local` re-verified (`/health*`, `/docs*`, OCPP `9081`/`9082`, Socket.IO, `12` REST endpoints, `4` log folders, 60s cron tick).
- **Group C (GitHub Actions CI — Green):** Created [ci.yml](file:///d:/Node/JAKHAR_JS/.github/workflows/ci.yml) on `migration/nodejs-express` with Node 24, `PostgreSQL+PostGIS` & `RabbitMQ` containers, tracked-secrets check, `Gitleaks` scan (`0` leaks), `npm run lint`, `npm test` (with lazy ACME client init & explicit `t.skip` for gitignored `packages/core/dist`), `infra/sql` schema provisioning + live boot smoke-test (`/health`, `/health/ready`, `/docs`), and `SIGINT` shutdown. Run #3 (`48234679628` on commit `a05334c`) completed with all steps `success`.
- **Group D (Final Docs & Push):** Updated [RUN_GUIDE.md](file:///d:/Node/JAKHAR_JS/migrated/RUN_GUIDE.md) (added `/docs` and `/docs/json` URLs on port `9080`), `PROGRESS.md`, and [FINAL_REPORT.md](file:///d:/Node/JAKHAR_JS/migrated/FINAL_REPORT.md); verified `git status` & `git ls-files` clean (no `.env`, secrets, logs, or dumps tracked in `migrated/`).

---

## Phase 8 Completion Status (Full Route Inventory, Login Debug & Full Swagger)
- **A. Full Route Inventory (`ROUTE_DIFF.md`, `route-coverage.test.js`):** Captured live `apps/Server` Fastify `onRoute` + `printRoutes` (`1,117` core routes) vs `migrated/` Express (`1,317` core routes); closed all **`61`** missing routes (`0` missing remaining) across SuperAdmin masters/offers/settings/help, CRM requests/onboarding, PayU payment-gateways & payment redirects, EV live WS GET, and all 12 Portal Auth / ActivityLog / Generic OTP / `login-otp` routes, plus added CI test [route-coverage.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/route-coverage.test.js).
- **B. Live Login & Auth Debug (`LOGIN_DEBUG.md`):** Fixed `normalizeIndianMobile` object-vs-string `varchar(50)` bug on `signup`/`register`/`updateProfile`, fixed 4-digit EV MPIN & `400 Incorrect M-PIN` parity, enforced DB OTP expiry before `_isTestBypass`, enforced `accountType` on `register`, fixed `"Users"` / `"OtpVerifications"` / `"LoginSessions"` / `"AuthMpinCredentials"` schema column mismatches, added `[AUTH FAILURE]` logging, and verified SMS/Email missing-key error logging. Live dual-server run: **`45 / 45` statusMatch** (`44` identical + `1` Old `isExcludedRoute` fix on `/data/ev/auth/login-otp`, Cross-JWT proven on both `/data/auth/profile` & `/v1/users/me`).
- **C. Full Swagger (`/docs`):** Built [generate-swagger.js](file:///d:/Node/JAKHAR_JS/migrated/infra/scripts/generate-swagger.js) producing [swagger-spec.json](file:///d:/Node/JAKHAR_JS/migrated/src/config/swagger-spec.json) (`1,032` paths, **`1,317` operations** = full New inventory + all `1,117` Old routes + `300` Fastify schemas); updated [swagger.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/swagger.test.js) (`2/2` pass).
- **D. Re-Verification & Honest Reporting:** Fixed 7 newly-found `500`s (`crmRouter` `res` param, `RepositoryStore` `Authorization`/`Tariff`, `JakharModels` `Location`/`TenantPartner`, `WebsitePartnerRequests` table auto-sync), missing `sqlBuilder.js` `Op` operators (`between`, `is`, `notLike`, `notILike`), `queue.js` unhandled `'error'` listener guard, and `GET /data/ev/cron/auto-settlement` `403` `SUPER_ADMIN` guard. Re-verified `npm run lint` (`176` JS files OK), `npm test` (`128/128` pass across `54` suites, `0` skipped), and `dual-server-parity.mjs` (`693` tested, `666/1117` Old inventory covered, `691/693` status parity with `0` unexpected 500s, `561` full matches, `130` same-status body diffs & `451` uncovered routes documented honestly in [PARITY_REPORT.md](file:///d:/Node/JAKHAR_JS/migrated/tests/parity/PARITY_REPORT.md) and [FINAL_REPORT.md](file:///d:/Node/JAKHAR_JS/migrated/FINAL_REPORT.md)).

---

## Phase 9 Completion Status (Exact DB Copy, Record-Replay, `/v1` Login Fixes & 451-Route Mutating Fuzz)
- **Group 0 (`db:refresh` & `SAFE_TEST_MODE=true`):** Read-only `pg_dump` of `citrine` -> cleanly recreated `jakhar_ev_new` (`116/116` tables, `53/53` sequences, `17/17` key table MD5s exact `MATCH` in [DB_COPY_REPORT.md](file:///d:/Node/JAKHAR_JS/migrated/DB_COPY_REPORT.md)), repeatable `npm run db:refresh`, `SAFE_TEST_MODE=true` suppressing outbound SMS/Email/FCM/PayU/JigroPay/Payout (`[SAFE_MODE] would send ...`), `safe-mode-and-db-refresh.test.js` passed (`3/3`).
- **Group A (Record & Replay Real App Traffic):** Added `TRAFFIC_RECORD=true` redacted NDJSON recording middleware (`src/utils/trafficRecorder.js`, `src/middleware/trafficRecord.js`), zero-edit Old proxy launcher (`tools/record-old-proxy.mjs`), temp DB clone helper (`tools/cloneTempDb.mjs`), deterministic replay & diff engine (`tools/replay.mjs`), user instructions in [RUN_GUIDE.md](file:///d:/Node/JAKHAR_JS/migrated/RUN_GUIDE.md), and `tests/record-replay.test.js` (`3/3` pass).
- **Group B (Social & Phone `/v1` Login Deep Check):** Fixed uninitialized Firebase Admin (`app/no-app` masked as `401`) on `/v1/auth/social/google` & `/v1/auth/social/apple`, added RS256 JWKS / Google `tokeninfo` fallback + startup/request `[AUTH ENV]` diagnostics, fixed boolean `"status":false` SMS failure parsing, and verified all flows against real copied `AuthIdentities` + local RS256 JWKS/SMS mocks (`4/4` pass in [auth-v1-deep.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/auth-v1-deep.test.js); updated [LOGIN_DEBUG.md](file:///d:/Node/JAKHAR_JS/migrated/LOGIN_DEBUG.md) & [MISSING_CONFIG.md](file:///d:/Node/JAKHAR_JS/migrated/MISSING_CONFIG.md)).
- **Group C (Extra Routes Audit, 451-Route Mutating Fuzz & Body Fixes):** Audited all `200` extra routes (`0` stubs remaining; [ROUTE_DIFF.md](file:///d:/Node/JAKHAR_JS/migrated/ROUTE_DIFF.md)), fixed `/payu-test`/`/payout-test`, `/data/ev/wallet/cards`, `/data/ev/bookings/item/:id`, `/review`, `/summary`, `/data/admin/account-delete-requests`, `/data/admin/systemConfig`, `/data/superadmin/approvals`, and eliminated all `21` New-only `500` crashes found by `tests/parity/fuzz-mutating-parity.mjs` (`451` routes fuzzed with 32-table DB row deltas: `436/451` DB delta match, `408/451` status match, `0` New-only 500s).
- **Group D (Final Verification, `FINAL_REPORT.md` & CI):** `npm run lint` (`185` JS files OK), `npm test` (`137/137` pass across `55` suites, `0` skipped), `dual-server-parity.mjs` (`693` checks, `691/693` status parity, `572/693` full body matches, `0` unexpected 500s). Updated [FINAL_REPORT.md](file:///d:/Node/JAKHAR_JS/migrated/FINAL_REPORT.md) with honest verified coverage breakdown.
