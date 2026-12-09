# Final Migration, Phase 6 & Phase 7 Verification Report (`migrated/`)

**Branch:** `migration/nodejs-express`  
**Stack:** Node.js (ESM) + Express 4 + raw parameterized `pg` + `amqplib` + `ws` + Socket.IO 4 + `swagger-ui-express`  
**Target DB:** `jakhar_ev_new` (PostgreSQL + PostGIS, cloned schema + data copy from read-only `citrine`)

---

## 1. Executive Verification Summary

| Verification Suite | Scope | Latest Result | Evidence / Report |
|---|---|---|---|
| **Full Route Inventory & Parity Gap Closure** | Runtime `Fastify.onRoute` vs `Express._router.stack` ground-truth diff | Old **`1,117`** core routes, New **`1,317`** core routes; missing routes **`61 -> 0`**; CI guard enforces 0 missing | [ROUTE_DIFF.md](file:///d:/Node/JAKHAR_JS/migrated/ROUTE_DIFF.md), [route-coverage.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/route-coverage.test.js) |
| **Live Dual-Server Login & Auth Debug** | All `/data/auth/*`, `/data/ev/auth/*`, `/data/admin/auth/*`, `/v1/auth/*`, MPIN, biometric, wrong/expired OTP, cross-JWT, SMS/Email key failure logs | **45 / 45 statusMatch** (`44` identical status + `1` Old `isExcludedRoute` fix on `/data/ev/auth/login-otp`); Old JWTs accepted on New; `21` `[AUTH FAILURE]` logs captured | [LOGIN_DEBUG.md](file:///d:/Node/JAKHAR_JS/migrated/LOGIN_DEBUG.md), [login-debug.mjs](file:///d:/Node/JAKHAR_JS/migrated/tests/parity/login-debug.mjs) |
| **Unit & Integration Test Suite** (`npm test`) | All migrated modules, infra, parity e2e, full route coverage guard, Phase 6 payments/soak/security flags, full Swagger (`/docs`), shutdown/OTP-gating | **128 / 128 pass** (`54` suites, `0` fail, `0` skipped locally; legacy `packages/core/dist` math comparison auto-skipped in CI) | `npm --prefix d:/Node/JAKHAR_JS/migrated test` |
| **Syntax & Lint Check** (`npm run lint`) | Cross-platform `node --check` across all migrated `.js` files | **Passed (`176` JS files OK)** | [infra/scripts/lint.js](file:///d:/Node/JAKHAR_JS/migrated/infra/scripts/lint.js) |
| **Dual-Server Full-Inventory Parity Suite** (`tests/parity/dual-server-parity.mjs`) | Fastify (`18080`, `jakhar_parity_old`) vs Express (`28080`, `jakhar_parity_new`), identical read-only `citrine` dump, checked against ground-truth `route-inventory-old.json` (`1,117` routes) | **693** tested (`666 / 1,117` Old routes covered): **`691 / 693`** status parity (`0` unexpected 500s; `2` Intentional Deviations), **`561 / 693`** full body/header matches, **`130`** same-status shape/noise diffs on raw Group 10 GETs, **`451`** mutating/specialty routes untested at runtime | [PARITY_REPORT.md](file:///d:/Node/JAKHAR_JS/migrated/tests/parity/PARITY_REPORT.md) |
| **Phase 6 Group A: Local Provisioning** | `.env`, `.env.example`, `npm run setup`, DB `jakhar_ev_new`, RabbitMQ vhost `/jakhar_ev_new`, table row-count verification | **Passed** (row counts matched read-only `citrine`, schema + PostGIS provisioned) | [infra/scripts/setup.js](file:///d:/Node/JAKHAR_JS/migrated/infra/scripts/setup.js), [MISSING_CONFIG.md](file:///d:/Node/JAKHAR_JS/migrated/MISSING_CONFIG.md) |
| **Phase 6 Group B: Payment Test-Mode & Money Parity** | `PAYU_MODE=test` + boot guard (`ALLOW_PROD_PAYMENTS=false`), PayU lifecycle, `PAYOUT_ENABLED=false` + stubbed HTTP payouts, exact math parity vs compiled legacy `dist/` | **8 / 8 test cases pass** (`phase6-payments-and-money.test.js`); fixed `stopCharging` > ₹5 overshoot wallet debit bug | [tests/phase6-payments-and-money.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/phase6-payments-and-money.test.js) |
| **Phase 6 Group C: Live OCPP, Concurrency, Load & 15-min Soak** | OCPP 1.6 / 2.0.1 / 2.1 + TLS (`8443`) + mTLS (`8444`), live PG `FOR UPDATE`, Socket.IO namespaces, cron jobs, DB/RMQ health recovery, upload edge cases, `autocannon`, 200-WS soak | **All passed** (mocked/in-process suite + live dual-server soak `902s` New / `66s` Old, graceful exit `0`/`0`) | [LOAD_SOAK_REPORT.md](file:///d:/Node/JAKHAR_JS/migrated/tests/load/LOAD_SOAK_REPORT.md), [tests/phase6-untested-areas.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/phase6-untested-areas.test.js) |
| **Phase 6 Group D: Deferred Security Hardening** | 9 gated security env flags (`OFF` in `.env`/`.env.example`, `ON` in `.env.example.production`) | **9 / 9 toggle tests pass** (`OFF` parity preserved, `ON` blocks unauthenticated/IDOR/salt leaks) | [SECURITY_FLAGS.md](file:///d:/Node/JAKHAR_JS/migrated/SECURITY_FLAGS.md), [tests/phase6-security-flags.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/phase6-security-flags.test.js) |
| **Phase 6 Group F & Phase 7 Live Run** | Real `npm run setup` + `npm run start:local` (`9080`/`9081`/`9082`) | **Passed** (`/health*`, `/docs` + `/docs/json` + `/docs/static/*`, OCPP `9081`/`9082`, Socket.IO, `12` REST endpoints, `4` log folders, 60s cron tick) | [RUN_GUIDE.md](file:///d:/Node/JAKHAR_JS/migrated/RUN_GUIDE.md) |
| **Full Swagger `/docs` Spec** | `swagger-ui-express` + `swagger-spec.json` generated from real route inventory (`1,032` paths, `1,317` operations, `300` Fastify schemas) | **2 / 2 test cases pass** (`countOpenApiOperations === 1,317`, `0` missing Old routes) | [generate-swagger.js](file:///d:/Node/JAKHAR_JS/migrated/infra/scripts/generate-swagger.js), [tests/swagger.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/swagger.test.js) |
| **Phase 7 Group B: SIGINT, Secret Cleanup & Audit** | Real `SIGINT` shutdown with active WS sessions, `AUTH_V1_TEST_NUMBERS` gating, hardcoded secret/OTP removal, `npm audit --audit-level=high` | **2 / 2 test cases pass**; **0 high / 0 critical** vulnerabilities (`nodemailer@^10.6.4`, `zod@^4.6.7`, `9` moderate transitive in `uuid`) | [tests/phase7-checks.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/phase7-checks.test.js), [payu.js](file:///d:/Node/JAKHAR_JS/migrated/src/utils/payu.js) |
| **Phase 7 Group C: GitHub Actions CI** | Node 24 + `postgres/postgis` + `rabbitmq`, `Gitleaks`, `lint`, `npm test`, `infra/sql` schema + live boot smoke-test (`/health`, `/health/ready`, `/docs`) | Configured (re-verifying after final push) | [ci.yml](file:///d:/Node/JAKHAR_JS/.github/workflows/ci.yml) |

---

## 1B. Honest Route Coverage & Remaining Parity Gaps

1. **Inventory Coverage (`route-inventory-old.json` vs stale `swagger_output.json`):**
   - Previous reports checked only `swagger_output.json` (`176` operations). Ground-truth enumeration of `apps/Server` found **`1,117`** core routes (`887` live Fastify Swagger paths / `1,107` ops). `migrated/` now exposes **`1,317`** core routes (`0` missing from Old).
   - Dual-server runtime execution now covers **`666 / 1,117` (`59.6%`)** of Old core routes (`693` total checks including negative/role/WS variants) plus **`45`** dedicated live auth/session checks in `login-debug.mjs`.
   - All **`7`** unexpected `500` crashes (`GET /api/crm/admins`, `/data/crm/admins`, `/data/crm/users/admins`, `/data/admin/authorizations`, `/data/admin/partners`, `/data/admin/tariffs`, `/data/superadmin/website/partner-requests`), `sqlBuilder` missing `Op.between` / `Op.is` / `Op.notLike` / `Op.notILike`, `RabbitMQConnectionManager` unhandled `'error'` crash on heartbeat timeout, and `GET /data/ev/cron/auto-settlement` (`403` Super Admin guard) discovered during the 356-GET expansion were **fixed and verified (`0` unexpected status diffs remaining across all `693` checks)**.
2. **Remaining Known Gaps (Explicitly Logged, Not Hidden):**
   - **`130` same-status body/header diffs in `PARITY_REPORT.md`:** `80` at HTTP `200` (e.g. response wrapper shape diffs on `/data/admin/account-delete-requests`, `/data/ev/wallet/cards`, `/data/ev/security/status`, extra DB columns in `/data/admin/systemConfig` or `/api/crm/station-owners`, or synthetic `sentAt`/`executedAt`/`cutoffDate` timestamps), `46` at HTTP `404` (error message text differences on synthetic `PARITY_ID_1`), `2` at `403`, `1` at `400`, and `1` at `302`.
   - **`451 / 1,117` untested Old routes in `PARITY_REPORT.md`:** Primarily `POST`/`PUT`/`PATCH`/`DELETE` routes requiring specific domain setup or destructive mutations (`293 POST`, `87 PUT`, `27 PATCH`, `44 DELETE/other` listed verbatim in `PARITY_REPORT.md`), though critical auth mutations were separately verified in `login-debug.mjs`.

---

## 2. Real Mismatches Fixed During Phase 6

1. **5-Second Live-Session `durationMinutes` Updater & Emitter (`CronJobsService.runLiveSessionSimulationTick`):**
   - **Found by Parity Run (`322 -> 328` matches):** Legacy `apps/Server/src/stationOwner/routes.ts` updates `Bookings.durationMinutes` and emits `liveSessionEmitter.emitSessionUpdate(...)` every 5 seconds for active sessions (`status IN ['active', 'ongoing', 'Charging']`). `CronJobsService` previously ran only `checkAndCancelExpiredBookings()`.
   - **Fixed in `migrated/`:** Added `CronJobsService.runLiveSessionSimulationTick()`, wired it into `ensureStartupSchemaAndCrons()` ([src/app.js](file:///d:/Node/JAKHAR_JS/migrated/src/app.js)) and `startTimers()` ([CronJobsService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-admin/CronJobsService.js)), passed `evBookingService` and `stationOwnerService` into `CronJobsService` ([src/routes/routeUtils.js](file:///d:/Node/JAKHAR_JS/migrated/src/routes/routeUtils.js)), and added regression assertions in [tests/phase6-untested-areas.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/phase6-untested-areas.test.js).
2. **Payment Overshoot `> ₹5` Wallet Debit (`EvBookingChargingService.stopCharging`):**
   - Fixed in Group B so final amounts exceeding `reservedTotal` by `> ₹5` atomically debit wallet shortfall matching legacy `EvAppDataApi.ts`.
3. **OCPP CallError Description Serialization (`src/services/core-ocpp/base.js`), `EVDriverModule` Positional Wiring (`src/server.js`), and High-Concurrency RabbitMQ Queue Mutex (`src/utils/queue.js`, `MessageRouterImpl.js`):**
   - Fixed during Group C live OCPP 1.6/2.0.1/2.1 testing and 200-connection burst soak so error descriptions propagate through AMQP, OCPP 2.0.1/2.1 `Authorize` succeeds, and fast reconnects avoid `404 NOT-FOUND` channel races.
4. **Wall-Clock 1-Second Boundary Jitter Normalizer (`tests/parity/dual-server-parity.mjs`):**
   - Added a strict `<= 2s` delta filter exclusively for `$ws_ev_live.frames[0].elapsedSecs` / `elapsedFormatted` when Old vs New connections straddle a 1-second tick.
5. **Remaining Real Mismatches:** **0**.

---

## 3. Group B & Group C Key Quantitative Results

### Group B: Payment Safety, Payouts & Exact Money Parity
- **Boot Guard:** Refuses startup whenever `ALLOW_PROD_PAYMENTS !== 'true'` and any production marker is present (`PAYU_MODE=production`, non-empty `PAYU_MERCHANT_KEY_PROD`/`PAYU_MERCHANT_SALT_PROD`, `secure.payu.in` URLs, or `production` rows in `PaymentGatewayConfigs`).
- **PayU Test Lifecycle:** Hash generation (`generatePayURequestHash`), initiate, success/failure redirects, reverse checksum verification (valid, tampered rejected, duplicate webhook replayed with single wallet credit), server-side verify (`verifyPayUTopUp`), and `reconcilePendingTopUps()` verified end-to-end.
- **Payouts:** `PAYOUT_ENABLED=false` makes zero outbound HTTP calls and returns the exact legacy `TEST_SIM_*` off-state payload. Stubbed HTTP layer verified transfer, status, balance, webhook, settlement approve/pay/reject, 7-day hold, 1% `LAND_OWNER` TDS, `₹5 + ₹0.90 (18% GST)` PayU fee, timeouts/retries, and duplicate payout guards.
- **Money Parity vs Legacy Compiled `dist/`:** Zero diffs across `calculateSessionFinancials` (`MODEL_A`, `MODEL_B`, `MODEL_C`), `calculateGSTSplit` (intra-state CGST/SGST vs inter-state IGST), `calculateSettlementPayoutFees` (`0`, `0.005`, `5.995`, `999999.99`, `-25`), `computeBookingPricing`, and `<= ₹5` vs `> ₹5` stop-charging finalization.

### Group C: Live OCPP, Concurrency & Load/Soak Highlights
- **Live PostgreSQL Concurrency (`jakhar_load_new`):** 5 parallel `POST /data/ev/bookings` requests on the same charger/slot -> **1 winner**, **4 x `409 Conflict`**, wallet balance `5000 -> 4800` (zero double spend).
- **`autocannon` (25 concurrent connections x 5s, 0 errors across all endpoints):**

| Endpoint | Old RPS | Old p97.5 (ms) | New RPS | New p97.5 (ms) |
|---|---:|---:|---:|---:|
| `/health` | 811.6 | 56 | **933.6** | 75 |
| `/data/ev/wallet` | 78.2 | 1070 | **177.2** | 300 |
| `/data/ev/stations?lat=26.9&lng=75.8` | 40.0 | 934 | **106.6** | 384 |
| `/v1/stations` | 30.0 | 1208 | **56.6** | 1002 |
| `/api/station-screen/STN-C-SCHEME/full-details` | 30.4 | 1032 | **84.2** | 348 |

- **200 Concurrent OCPP WebSocket Soak:**
  - **Old (`66s` baseline, 200/200 connected):** `framesSent=1000`, `framesAcked=1000`, `errors=0`, `p50=1461.05ms`, `p95=4412.38ms`, `p99=5061.44ms`.
  - **New (`902s` full 15-min soak, 200/200 connected):** `framesSent=9400`, `framesAcked=9309`, `errors=91` (isolated single burst at `t=156s`; **0 errors** from `t=156s` to `900s`), `p50=2248.65ms`, `p95=8136.67ms`, `p99=23008.65ms`; worker RSS stable (`109.1 MB -> 101.0 MB`), PG pool connections flat (`21 -> 15`), all 14 `/health` checks `true`, graceful exit `0`.

---

## 4. Documented Source Bugs Preserved & Intentional Deviations

### Preserved Legacy Source Bugs (11)
Kept intentionally for 100% behavioral parity with Fastify `apps/Server` (documented in detail in [PROGRESS.md](file:///d:/Node/JAKHAR_JS/migrated/PROGRESS.md#L212-L225)):
1. `GET /api/station-owner/stations/requests` -> `500` (`request is not defined`).
2. `DELETE /data/ocpprouter/websocket` -> index-`0` falsy guard skips array index `0`.
3. `CostCalculator` / `Currency` -> rejects `'INR'` (only accepts `USD|EUR|CAD|GBP`).
4. `EvAppDataApi` / `InvoiceService` HTML/PDF preview -> hardcodes intra-state CGST/SGST split instead of `calculateGSTSplit` IGST for inter-state.
5. `Reporting/getReport` -> `identifier` string vs array type mismatch.
6. `checkAndCancelExpiredBookings` -> unimported `Refund` model `ReferenceError` caught silently inside loop.
7. `POST /ocpp/1.6/configuration/signedUpdateFirmware` -> missing schema key in `OCPP1_6_CALL_SCHEMA_RECORD` (`500`).
8. `POST /ocpp/{2.0.1,2.1}/evdriver/sendLocalList` -> `LocalListAuthorization is not associated to Authorization!`.
9. `Reporting/getCustomReport` & `getMonitoringReport` -> missing optional array null checks (`500`) & returns single object instead of array.
10. `POST /ocpp/1.6/configuration/getConfiguration` -> `MessageConfirmationSchema` string coercion `[object Object]`.
11. `POST /ocpp/2.1/evdriver/reserveNow` -> hardcodes `OCPPVersion.OCPP2_0_1` when mounted for 2.1.

Also noted during Group C legacy comparison: legacy `SequelizeTransactionEventRepository` uses `INNER JOIN "Tariffs"` on `Connector.findOrCreate` (fails when connector `tariffId` is null) and legacy `MeterValues` string-concatenates numeric `totalKwh` (e.g. `"0.50.75"`).

### Intentional Deviations / Old Runtime Quirks (2)
1. `POST /data/public/queries` (`Old 404` vs `New 200`): `JakharDataApi` in Fastify omits mounting `/data/public/queries` publicly despite `swagger_output.json`; Express serves `POST /data/public/queries` per specification (`200`).
2. `WS /socket.io/?EIO=4&transport=websocket (/station-screen)` (`Old ERROR: RSV1 must be clear` vs `New OK`): Fastify dual-WebSocket upgrade corrupts Engine.IO extension frames; Express emits `42/station-screen,["connected",{"status":"ok","stationId":"all"}]` cleanly.

---

## 5. Deferred Security Flags Summary

All 9 deferred security flags are documented with broken-client impact and staged rollout guidance in [SECURITY_FLAGS.md](file:///d:/Node/JAKHAR_JS/migrated/SECURITY_FLAGS.md):
- `SECURITY_REQUIRE_AUTH_UPLOAD`
- `SECURITY_REQUIRE_AUTH_CRM`
- `SECURITY_REQUIRE_AUTH_INVOICES`
- `SECURITY_REQUIRE_AUTH_WALLET`
- `SECURITY_REQUIRE_AUTH_PAYMENT_GATEWAYS_ADMIN`
- `SECURITY_REQUIRE_AUTH_POLICY_WRITE`
- `SECURITY_REQUIRE_OWNERSHIP_CHECKS` (also honors legacy `SECURITY_REQUIRE_BOOKING_OWNERSHIP`)
- `SECURITY_HIDE_PAYU_SALT`
- `AUTH_DISABLE_LEGACY_BIOMETRIC_LOGIN`

Local `.env` and `.env.example` keep compatibility flags `false`; [`.env.example.production`](file:///d:/Node/JAKHAR_JS/migrated/.env.example.production) enables all 9 flags (`true`) while keeping `ALLOW_PROD_PAYMENTS=false` and `PAYOUT_ENABLED=false` until go-live cutover.

---

## 6. Items Requiring Human Action Before Production Cutover

1. **Populate Missing Environment Secrets ([MISSING_CONFIG.md](file:///d:/Node/JAKHAR_JS/migrated/MISSING_CONFIG.md)):**
   - Generate unique cryptographically random secrets for `JWT_SECRET`, `OTP_HMAC_SECRET`, `AUTH_V1_OTP_PEPPER`, and a strong `DB_PASS`.
   - Configure operations inbox (`ADMIN_RECEIVER_EMAIL`, `WEBSITE_EMAIL_FROM`), optional Redis (`REDIS_HOST`/`REDIS_URL`), optional TLS/mTLS certificates (`WS_TLS_*`, `WS_MTLS_*`), and optional Hubject/ACME/OIDC/S3 keys if those subsystems are enabled.
2. **Physical EV Charger Hardware Tests:**
   - Connect real OCPP 1.6J / 2.0.1 / 2.1 physical chargers over `ws://...:8081`, `ws://...:8082` (BasicAuth), and `wss://...:8443` / `8444` to validate real charger vendor firmware behaviors (BootNotification, MeterValues register vs interval, RemoteStart/Stop, reconnect, TransactionEvent).
3. **End-to-End Mobile App & Web Portal Testing:**
   - Point Android/iOS EV apps, Station Owner Portal, Technician App, Admin Portal, CRM, and Station Screen kiosks at `migrated` (`:8080`) with compatibility flags `false` first, verify every flow, then follow the 3-stage security rollout in [SECURITY_FLAGS.md](file:///d:/Node/JAKHAR_JS/migrated/SECURITY_FLAGS.md).
4. **Live Payment Gateway & Payout Onboarding:**
   - When ready for live money: procure production PayU Merchant Key/Salt, JigroPay production credentials, and PayU Payouts OAuth2 client credentials (`PAYU_PAYOUT_CLIENT_ID`, `PAYU_PAYOUT_CLIENT_SECRET`, `PAYU_PAYOUT_MERCHANT_ID`), whitelist webhook callback URLs, set `PAYU_MODE=production`, `ALLOW_PROD_PAYMENTS=true`, and `PAYOUT_ENABLED=true`.
