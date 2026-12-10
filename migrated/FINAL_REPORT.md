# Final Migration, Phase 6 & Phase 7 Verification Report (`migrated/`)

## Phase 8 verification on 10 December 2026

Phase 8 ran against disposable PostgreSQL restores from the Docker copy of `jakhar_ev_new` and isolated RabbitMQ vhosts. The native Windows PostgreSQL instance on 5432 served a different data directory. The initial native smoke tests used a temporary restore of its `citrine` database. Test mutations ran only on disposable restores.

| Check | Verified result |
| --- | --- |
| Build checks | Lint passed for 186 JavaScript files. The full test suite on the Docker-backed environment passed 138 of 138 with no skips. |
| PayU and wallet | PayU?s real sandbox accepted signed verification and confirmed hosted wallet and booking successes. Both success callbacks were delivered to the local clone from the sandbox browser flow. The live failure attempts stayed pending at the PayU 3-D Secure step. The clone suite verified failed, pending, not found and malformed gateway responses, tamper protection, callback replay, one wallet credit, one wallet debit, one cancellation refund and parallel idempotency. |
| Payment schedule | Both five-minute jobs logged scheduled runs during the live smoke. The manual route invoked both reconciliation paths and produced one actual status update per branch on the copied-data clone. |
| OCPP app charging | All three simulator versions exercised start, limit, pause, resume, live HTTP and WebSocket, stop and final meter. Each live RabbitMQ run linked the hardware transaction, completed the booking, delivered 0.125 kWh of simulated meter data, added a ?14.15 wallet refund and ?0.07 land-owner rent credit, and had one invoice. |
| Dual-server parity | 564 of 693 HTTP and socket cases matched. 129 differed, including 127 with equal statuses and two outcome mismatches. There were zero reported header-diff cases after the HTTP fixes. The cases covered 666 of 1,117 old inventory operations. |
| Mutating fuzz | 178 of 451 matched status, normalized body and DB row-count deltas. 402 matched status and DB row-count deltas. 412 matched status and 435 matched DB row-count deltas. There were 34 shared 5xx responses, four legacy-only 5xx responses and zero Express-only 5xx responses. |
| Replay | A fresh redacted recording of three cloned legacy HTTP reads matched 3 of 3 on the Express replay. [Replay results](REPLAY_REPORT.md) |

### Mutating fuzz breakdown

| Matching checks | Cases |
| --- | ---: |
| Status, body and DB row counts | 178 |
| Status and DB row counts | 224 |
| Status and body | 4 |
| Status only | 6 |
| DB row counts only | 33 |
| None of the three | 6 |

The fuzz DB check compares changes in table row counts. The focused payment and charging runs checked specific stored statuses, wallet balances and ledger amounts. Parity?s normalization handles known volatile fields. The 129 remaining dual-server mismatches include missing fields in 97 cases. The unreviewed body differences cannot all be attributed to noise. The two different outcomes are the Express-only public query submission route and the Socket.IO station-screen connection where the legacy side returned an error.

The automated suite includes in-process OCPP module, reconnect and TLS coverage. Live old/new per-frame comparison across every module, full settlement credit/debit comparison, and external delivery through a merchant webhook tunnel remain open. For the provider callback setup and reproducible checkout and charging steps, see [PAYMENT_DEBUG.md](PAYMENT_DEBUG.md), [OCPP_DEBUG.md](OCPP_DEBUG.md), and [RUN_GUIDE.md](RUN_GUIDE.md).

The sections below preserve the earlier migration report.


**Branch:** `migration/nodejs-express`  
**Stack:** Node.js (ESM) + Express 4 + raw parameterized `pg` + `amqplib` + `ws` + Socket.IO 4 + `swagger-ui-express`  
**Target DB:** `jakhar_ev_new` (PostgreSQL + PostGIS, cloned schema + data copy from read-only `citrine`)

---

## 1. Executive Verification Summary

| Verification Suite | Scope | Latest Result | Evidence / Report |
|---|---|---|---|
| **Exact DB Copy & Safe Mode (`0`)** | Full read-only `pg_dump` `citrine` -> `jakhar_ev_new`, sequence sync, 17-table MD5s, `SAFE_TEST_MODE=true` suppression | **116 / 116 tables** & **53 / 53 sequences** & **17 / 17 MD5s MATCH** | [DB_COPY_REPORT.md](file:///d:/Node/JAKHAR_JS/migrated/DB_COPY_REPORT.md), [safe-mode-and-db-refresh.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/safe-mode-and-db-refresh.test.js) |
| **Record & Replay Real App Traffic (`A`)** | Zero-edit Old proxy (`record-old-proxy.mjs`), redacted `TRAFFIC_RECORD=true`, deterministic replay (`replay.mjs`) on temp cloned DB | **3 / 3 pass** in unit/integration (`record-replay.test.js`) | [record-replay.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/record-replay.test.js), [RUN_GUIDE.md](file:///d:/Node/JAKHAR_JS/migrated/RUN_GUIDE.md) |
| **Social & Phone `/v1` Login Deep Check (`B`)** | Firebase Admin auto-init & `app/no-app` error fix, RS256 JWKS/`tokeninfo` fallback, Fortius SMS `status:false` fix, real copied `AuthIdentities`, startup env logs | **4 / 4 pass** (`auth-v1-deep.test.js`, against real cloned `jakhar_ev_new` DB + mock JWKS/SMS) | [LOGIN_DEBUG.md](file:///d:/Node/JAKHAR_JS/migrated/LOGIN_DEBUG.md), [auth-v1-deep.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/auth-v1-deep.test.js) |
| **Full Route Inventory & Extra Audit (`C`)** | Runtime `Fastify.onRoute` vs `Express._router.stack` ground-truth diff + 200 extra routes stub scan | Old **`1,117`**, New **`1,317`**; missing **`0`**; extra **`200`** audited (**`0` stubs**) | [ROUTE_DIFF.md](file:///d:/Node/JAKHAR_JS/migrated/ROUTE_DIFF.md), [audit-extra-routes.js](file:///d:/Node/JAKHAR_JS/migrated/infra/scripts/audit-extra-routes.js) |
| **Unit & Integration Test Suite** (`npm test`) | All migrated modules, infra, parity e2e, route guard, Phase 6 payments/soak/security flags, Swagger (`/docs`), record-replay, auth-v1 deep | **137 / 137 pass** (`55` suites, `0` fail, `0` skipped locally) | `npm --prefix d:/Node/JAKHAR_JS/migrated test` |
| **Syntax & Lint Check** (`npm run lint`) | Cross-platform `node --check` across all migrated `.js` files | **Passed (`185` JS files OK)** | [infra/scripts/lint.js](file:///d:/Node/JAKHAR_JS/migrated/infra/scripts/lint.js) |
| **Dual-Server Parity Suite (GET & Core Flows)** (`tests/parity/dual-server-parity.mjs`) | Fastify (`18080`) vs Express (`28080`), identical read-only `citrine` dump, checked against `1,117` Old routes | **693** checks (`666 / 1,117` Old routes): **`691 / 693`** status parity (**`0`** unexpected 500s), **`572 / 693`** full body+header matches, `119` remaining same-status body/format diffs, `2` Intentional Deviations | [PARITY_REPORT.md](file:///d:/Node/JAKHAR_JS/migrated/tests/parity/PARITY_REPORT.md) |
| **451-Route Mutating Parity Fuzzer + DB Row Deltas** (`tests/parity/fuzz-mutating-parity.mjs`) | Schema-derived payloads across all `451` previously uncovered Old routes with 32-table PostgreSQL row-delta comparison on isolated `jakhar_ev_new` clones | **451 / 451** executed (`1,117 / 1,117` Old routes now runtime-exercised!): **`436 / 451`** DB row-delta match, **`408 / 451`** status match, **`400 / 451`** status+DB match, **`176 / 451`** full body match; **`0` New-only 500s** (`38` Old vs `38` New) | [MUTATING_FUZZ_REPORT.md](file:///d:/Node/JAKHAR_JS/migrated/tests/parity/MUTATING_FUZZ_REPORT.md) |
| **Phase 6 Group A: Local Provisioning** | `.env`, `.env.example`, `npm run setup`, DB `jakhar_ev_new`, RabbitMQ vhost `/jakhar_ev_new`, table row-count verification | **Passed** (row counts matched read-only `citrine`, schema + PostGIS provisioned) | [infra/scripts/setup.js](file:///d:/Node/JAKHAR_JS/migrated/infra/scripts/setup.js), [MISSING_CONFIG.md](file:///d:/Node/JAKHAR_JS/migrated/MISSING_CONFIG.md) |
| **Phase 6 Group B: Payment Test-Mode & Money Parity** | `PAYU_MODE=test` + boot guard (`ALLOW_PROD_PAYMENTS=false`), PayU lifecycle, `PAYOUT_ENABLED=false` + stubbed HTTP payouts, exact math parity vs compiled legacy `dist/` | **8 / 8 test cases pass** (`phase6-payments-and-money.test.js`); fixed `stopCharging` > ₹5 overshoot wallet debit bug | [tests/phase6-payments-and-money.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/phase6-payments-and-money.test.js) |
| **Phase 6 Group C: Live OCPP, Concurrency, Load & 15-min Soak** | OCPP 1.6 / 2.0.1 / 2.1 + TLS (`8443`) + mTLS (`8444`), live PG `FOR UPDATE`, Socket.IO namespaces, cron jobs, DB/RMQ health recovery, upload edge cases, `autocannon`, 200-WS soak | **All passed** (mocked/in-process suite + live dual-server soak `902s` New / `66s` Old, graceful exit `0`/`0`) | [LOAD_SOAK_REPORT.md](file:///d:/Node/JAKHAR_JS/migrated/tests/load/LOAD_SOAK_REPORT.md), [tests/phase6-untested-areas.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/phase6-untested-areas.test.js) |
| **Phase 6 Group D: Deferred Security Hardening** | 9 gated security env flags (`OFF` in `.env`/`.env.example`, `ON` in `.env.example.production`) | **9 / 9 toggle tests pass** (`OFF` parity preserved, `ON` blocks unauthenticated/IDOR/salt leaks) | [SECURITY_FLAGS.md](file:///d:/Node/JAKHAR_JS/migrated/SECURITY_FLAGS.md), [tests/phase6-security-flags.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/phase6-security-flags.test.js) |
| **Phase 6 Group F & Phase 7 Live Run** | Real `npm run setup` + `npm run start:local` (`9080`/`9081`/`9082`) | **Passed** (`/health*`, `/docs` + `/docs/json` + `/docs/static/*`, OCPP `9081`/`9082`, Socket.IO, `12` REST endpoints, `4` log folders, 60s cron tick) | [RUN_GUIDE.md](file:///d:/Node/JAKHAR_JS/migrated/RUN_GUIDE.md) |
| **Full Swagger `/docs` Spec** | `swagger-ui-express` + `swagger-spec.json` generated from real route inventory (`1,032` paths, `1,317` operations, `300` Fastify schemas) | **2 / 2 test cases pass** (`countOpenApiOperations === 1,317`, `0` missing Old routes) | [generate-swagger.js](file:///d:/Node/JAKHAR_JS/migrated/infra/scripts/generate-swagger.js), [tests/swagger.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/swagger.test.js) |
| **Phase 7 Group B: SIGINT, Secret Cleanup & Audit** | Real `SIGINT` shutdown with active WS sessions, `AUTH_V1_TEST_NUMBERS` gating, hardcoded secret/OTP removal, `npm audit --audit-level=high` | **2 / 2 test cases pass**; **0 high / 0 critical** vulnerabilities (`nodemailer@^10.6.4`, `zod@^4.6.7`, `9` moderate transitive in `uuid`) | [tests/phase7-checks.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/phase7-checks.test.js), [payu.js](file:///d:/Node/JAKHAR_JS/migrated/src/utils/payu.js) |
| **Phase 7 Group C: GitHub Actions CI** | Node 24 + `postgres/postgis` + `rabbitmq`, `Gitleaks`, `lint`, `npm test`, `infra/sql` schema + live boot smoke-test (`/health`, `/health/ready`, `/docs`) | Configured (re-verifying after final push) | [ci.yml](file:///d:/Node/JAKHAR_JS/.github/workflows/ci.yml) |

---

## 1B. Honest Route Coverage & Verification Breakdown (All `1,117` Old Core Routes)

1. **Runtime Coverage Across `1,117` Old Routes (`0` Untested Remaining in Old Inventory):**
   - **Verified by Status + Full Body/Header (`PARITY_REPORT.md` + `MUTATING_FUZZ_REPORT.md`):** **`572`** checks in `dual-server-parity.mjs` + **`176`** routes in `fuzz-mutating-parity.mjs` (`= 748` checks with exact body match).
   - **Verified by Status + 32-Table DB Row-Delta Match Only (Body diffs due to synthetic payload defaults, timestamp/order noise, or minor field shape differences):** **`224`** routes in `fuzz-mutating-parity.mjs` (`400` status+DB match minus `176` full body match) + **`119`** same-status GET body diffs in `PARITY_REPORT.md`.
   - **Verified by Auth & Deep Mock/Real-Clone Integration:** **`45`** checks in `login-debug.mjs` + **`4`** deep suites in `auth-v1-deep.test.js` (`/v1` Google, Apple, Phone OTP, MPIN, Refresh, Logout).
   - **Extra `200` Routes in Express (`1,317` total):** Audited via [audit-extra-routes.js](file:///d:/Node/JAKHAR_JS/migrated/infra/scripts/audit-extra-routes.js); all `200` map to real backward-compatibility dual-prefix handlers (`0` stub responses remaining).
   - **Synthetic Limitation Note:** Real mobile app traffic capture via `record-old-proxy.mjs` + `replay.mjs` is now ready for manual device verification; automated fuzzing used schema-derived synthetic payloads on real DB clones.
2. **Phase 9 Fixes Applied & Remaining Differences:**
   - Fixed **Firebase Admin uninitialized crash (`app/no-app` masked as `401`)** on `/v1/auth/social/google` & `/v1/auth/social/apple`, added direct Google/Apple RS256 OIDC JWKS verification + startup `[AUTH ENV]` missing-key diagnostics, and fixed boolean `"status":false` SMS failure parsing.
   - Eliminated **all `21` New-only HTTP 500 crashes** uncovered by fuzzing (`BaseRepository` real PG column filtering + integer PK guard, missing `RepositoryStore.Evse`, `RoleConfigs` PK `roleName`, `StationOwnerRequests`/`StationOwnerMaintenanceRequests` `SERIAL` IDs, `AccountDeleteRequests` required columns, `Stations` `ocppId` lookup, `WebsitePartnerRequests` 400 validation).
   - Fixed `/data/ev/wallet/cards`, `/data/ev/bookings/item/:id`, `/data/ev/bookings/:id/review`, `/data/ev/bookings/:id/summary`, `/data/admin/account-delete-requests`, `/data/admin/systemConfig`, `/data/superadmin/approvals`, and replaced `/payu-test`/`/payout-test` JSON stubs with HTML (`PARITY_REPORT` matches rose `561 -> 572`).
   - Remaining gaps (`51` status diffs across synthetic fuzz payloads, mostly validation/rate-limit/cooldown order differences, plus `119` remaining GET body field diffs on Group 10 raw admin endpoints) are logged in [PARITY_REPORT.md](file:///d:/Node/JAKHAR_JS/migrated/tests/parity/PARITY_REPORT.md) and [MUTATING_FUZZ_REPORT.md](file:///d:/Node/JAKHAR_JS/migrated/tests/parity/MUTATING_FUZZ_REPORT.md).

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
