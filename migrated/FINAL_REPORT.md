# Final Migration, Phase 6 & Phase 7 Verification Report (`migrated/`)

## Phase 10 Follow-Up Verification on 24 December 2026 (Items 0–6)

Completed all Phase 10 follow-up improvements without altering API URLs, response shapes, status codes, middleware order, OCPP frames, or business logic:
- **Charger Disconnect Telemetry & Listener Hygiene (`1f3bc0a`, `35b0630`, `4a04e36`, `b942e17`, `307912b`):** Full disconnect reason attribution (`who`, close code + meaning, durations, last msg/hb, IP, protocol, active tx/booking, next action, reconnect summary, flapping `CHARGER_FLAPPING`, `_rejected.log`), RabbitMQ listener leak fix (`MaxListenersExceededWarning` eliminated across 50 connect/disconnect cycles), uniform UTC ISO-Z timestamps & `"time"` JSON field, sequential `--test-concurrency=1` with `0` local skips & explicit `(CI-only skip: ...)` markers, and normalized collapsing of high-frequency numbered lines via `LOG_SUMMARY_INTERVAL_SEC`.
- **Completeness & Traceability (`2b13919` + final 10-min benchmark):** Status transition logs (`previous -> new`), BootNotification `reason`/`vendor`/`model`/`serial`/`fw` + `firmware changed`, quiet per-charger `summary.json` (`--summary`), `LOG_CLOCK_DRIFT_SEC` warnings, `[SESSION SUMMARY]`, `[CMD]` `source` + `payload`, charger CRUD/approval `[AUDIT]` `before`/`after` diffs, `npm run logs:trace -- <id>`, `logs:charger -- <name> --timeline`, `[STARTUP CONFIG]`, security repeated-login & rate-limit alerts, integration error+latency logs, and `LOG_MAX_TOTAL_GB` disk budget safety.
- **Verified Gate:** `npm run lint` (`221` JS files OK), `npm run test:parity` (`6/6`), local sequential `tests/*.test.js` (`204/204` pass, `0` fail, `0` skipped on PG `5434`), `ocpp-golden.mjs` (`57/57`, `Diffs=0`), `ocpp-charging-e2e.mjs` (`OldvsNewDiffs=0`), `phase8-ocpp-modules-parity.mjs` (`112/112`), live boot smoke (`/health/ready`, `/docs`, `/socket.io`, OCPP WS), and 10-minute session benchmark (`189.0 -> 59.59 KB/hr` total `-68.5%`, `250 -> 60` lines `-76.0%`, `0` secret leaks).

---

## Phase 10 Logging Overhaul Verification on 23 December 2026

Phase 10 overhauled logging cleanly across all 11 domains and per-charger directories (`src/common/utils/logger.js`, `src/ocpp/utils/chargerFaultDetector.js`, `infra/scripts/logs-cli.js`, plus domain wiring) with zero changes to API URLs, response shapes, status codes, middleware order, OCPP frames, or business logic.

| Check | Verified Result | Report / Evidence |
|---|---|---|
| Controlled 10-Min Live Re-Audit (`Step 1` vs `Step 5`) | 10-min idle volume reduced from `168 lines` (`20,564 B`, `120.2 KB/hr`, `>2.2 MB/hr` @ 100 chargers) to **`1 line` (`113 B`, `0.66 KB/hr`, `-99.5%`)** (`1` legitimate pending-topup `cron/` event; `0` `/health*`, `0` `Heartbeat`, `0` `found 0` cron lines). Full session: `250 -> 96` lines (`-61.6%`), `31.67 KB -> 15.99 KB` (`-49.5%`), `23` structured files across `11` categories + per-charger subdirs, `0` JWT/PII leaks. | [LOG_AUDIT.md](file:///d:/Node/JAKHAR_JS/migrated/docs/logging/LOG_AUDIT.md), [LOG_RESULT.md](file:///d:/Node/JAKHAR_JS/migrated/docs/logging/LOG_RESULT.md), [LOG_DESIGN.md](file:///d:/Node/JAKHAR_JS/migrated/docs/logging/LOG_DESIGN.md) |
| Lint, Unit & Clone Verification | `npm run lint` (`216` JS files OK); sequential `tests/*.test.js` (`0` failures across `60` suites / `187` tests: `186 pass / 1 skip` in `task-3253` and `181 pass / 6 clone skipped` after external SSH tunnel bound `127.0.0.1:5434` in `task-3282`; `173 / 173` non-clone tests pass cleanly in sandboxed CI mode), plus `npm run test:parity` (`6 / 6`), `ocpp-golden.mjs` (`57 / 57`, `Diffs=0`), `ocpp-charging-e2e.mjs` (`OldvsNewDiffs=0`), `phase8-ocpp-modules-parity.mjs` (`112 / 112`), and live boot (`/health/ready`, `/docs`, `1,317` ops). | [tests/logging-core.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/logging-core.test.js), [tests/logging-chargers-faults.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/logging-chargers-faults.test.js), [tests/logging-tools.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/logging-tools.test.js), [tests/config.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/config.test.js) |
| CLI Log Inspection & Maintenance Tools | Added `npm run logs:tail`, `logs:charger`, `logs:faults`, `logs:errors`, `logs:cleanup`, and `logs:stats` with zero new HTTP routes (route inventory diff `= 0`). | [infra/scripts/logs-cli.js](file:///d:/Node/JAKHAR_JS/migrated/infra/scripts/logs-cli.js), [RUN_GUIDE.md](file:///d:/Node/JAKHAR_JS/migrated/RUN_GUIDE.md) |

---

## Phase 8 verification on 16 December 2026

Phase 8 ran against disposable PostgreSQL clones restored from the Docker copy of `jakhar_ev_new` (source copy on `5433` restored to Docker `5434`, `116 / 116` tables, `53 / 53` sequences, and `17 / 17` key-table MD5 checksums matched) and isolated RabbitMQ vhosts. The native Windows PostgreSQL instance on `5432` was left untouched. Test mutations ran only on disposable clones, never on `jakhar_ev_new` or the original legacy database.

| Check | Verified result |
| --- | --- |
| Build & unit checks | Lint passed across `188` JavaScript files (`0` errors). Full suite (`npm test` with `CLONE_SOURCE_DB=jakhar_ev_new`) passed **`138 / 138`** across `55` suites (`0` failed, `0` skipped, including `auth-v1-deep.test.js` `4 / 4` and `phase8-wallet-clone.test.js`). |
| PayU & wallet parity (`phase8-payu-wallet-parity.mjs`) | Passed end-to-end against Old vs New clones: PayU `test.payu.in` initiate + live `verify_payment` + tampered/parallel webhook (`2000 -> 2050`), failure (`2050`), wallet top-up + 3x parallel confirm (`2050 -> 2150`, 1 ledger row), pending/failed (`+0`), booking debit & parallel cancel refund (`-100 / +100`), overshoot `> ₹5` & `MODEL_C` land-owner credit (`oldEvBal=2032, newEvBal=2032 \| oldLoBal=8.85, newLoBal=8.85 \| ownerId=OWN_001`), settlement balance (`2835.18`), settlement request (`50.00`), PayU test payout (`status='success'`), manual `POST /data/ev/payment/cron/reconcile-pending` (`200`, `data.count=1`). |
| OCPP modules & E2E parity (`phase8-ocpp-modules-parity.mjs`) | **`112 / 112` checks passed** across `Router`, `EVFlow`, `Configuration`, `Certificates`, `EVDriver`, `Monitoring`, `Reporting`, `SmartCharging`, `Tenant`, and `Transactions` for OCPP `1.6`, `2.0.1`, and `2.1` (`WebhookDispatcher` callbacks `oldWh=4, newWh=4`, `LiveWS`, `predictive-auto-stop`, invoice `51.92`, wallet `4898.08 -> 4598.08`). |
| Live user smoke (`node src/server.js`) | Booted on `9080`/`9081`/`9082` against disposable clone + temp RMQ vhost: `/health/ready` `pass`, `GET /docs/` `200`, `tools/ocpp-sim.mjs 1.6 CP180 9081` `Accepted: true`, `POST /data/ev/payu/initiate` `200`, `tools/payu-webhook.mjs --tamper` (`checksum_failed`), `--replay` credited `+25` once (`1000 -> 1025`), `POST /data/ev/payment/cron/reconcile-pending` `200 true`, graceful `SIGINT` shutdown. |
| Dual-server parity (`dual-server-parity.mjs`) | **`680 / 696` matched** (`669 / 1,117` Old inventory, `672 / 1,317` OpenAPI). **`16` explained diffs** (`0` unexplained bugs, `0` header diffs). |
| Mutating fuzz (`fuzz-mutating-parity.mjs`) | **`448` uncovered Old routes** (`1,117 / 1,117` Old routes now runtime-exercised): **`318 / 448`** full triple match (status + normalized body + 32-table DB delta), **`427 / 448`** status + DB delta match, **`436 / 448`** status match, **`435 / 448`** DB delta match; `38` Old 500s vs `34` New 500s (**`0` Express-only 500s**). |
| Replay (`tools/replay.mjs`) | **`3 / 3` matched** (`0` mismatched, `0` skipped) replaying redacted recording `logs/phase8-old.ndjson`. [Replay results](REPLAY_REPORT.md) |

### Mutating fuzz breakdown (`448` uncovered Old routes)

| Matching checks | Cases |
| --- | ---: |
| Status, normalized body, and DB row counts | 318 |
| Status and DB row counts only | 109 |
| Status and normalized body only | 8 |
| Status only | 1 |
| DB row counts only | 8 |
| None of the three | 4 |

All `16` remaining `dual-server-parity.mjs` diffs are accounted for: `POST /data/public/queries` (`404` vs `200`, Swagger route), `WS /socket.io/... (/station-screen)` (`RSV1 ERROR` on Old vs `OK` on New), `GET /data/admin/dashboard/recent-activity` (Old mojibake `?120` vs UTF-8 `₹120`), 4 notification endpoints where Old `stationOwner/routes.ts` failed inside `try/catch` due to a broken `../util/firebase/` import fixed in `StationOwnerService`, 3 profile endpoints (`mpin`/`password` redacted in New), 2 Part B top-up verify endpoints (`GET /data/ev/wallet/topups` preserves `status: 'processing'` without clobbering `gatewayRef: 'Not Found'`, shifting `GET /data/admin/approvals` pending count `2 vs 1`), and 4 PayU HTML markup page diffs (`/data/ev/payu/failure`, `/data/ev/payu/success`, `/payout-test`, `/payu-test`, `200` on both). All `12` status diffs in `fuzz-mutating-parity.mjs` are accounted for (`6` intentional hardening/cooldown/bypass gates, `4` Old `500` null/int-PK crashes cleanly returning `404`/`200` in New, and `2` post-delete EV `send-otp` calls returning `200` vs Old `404`).

Live PayU hosted 3-D Secure failure via browser UI and external webhook delivery over a public merchant URL require manual sandbox execution with a tunnel (`ngrok` / `cloudflared`); scripted local signed/tampered/replayed webhooks and direct sandbox API calls passed. See [PAYMENT_DEBUG.md](PAYMENT_DEBUG.md), [OCPP_DEBUG.md](OCPP_DEBUG.md), and [RUN_GUIDE.md](RUN_GUIDE.md).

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
| **Unit & Integration Test Suite** (`npm test`) | All migrated modules, infra, parity e2e, route guard, Phase 6 payments/soak/security flags, Swagger (`/docs`), record-replay, auth-v1 deep, Phase 8 wallet clone | **138 / 138 pass** (`55` suites, `0` fail, `0` skipped) | `npm --prefix d:/Node/JAKHAR_JS/migrated test` |
| **Syntax & Lint Check** (`npm run lint`) | Cross-platform `node --check` across all migrated `.js` files | **Passed (`188` JS files OK)** | [infra/scripts/lint.js](file:///d:/Node/JAKHAR_JS/migrated/infra/scripts/lint.js) |
| **Dual-Server Parity Suite (GET & Core Flows)** (`tests/parity/dual-server-parity.mjs`) | Fastify (`18080`) vs Express (`28080`), identical read-only `citrine` dump, checked against `1,117` Old routes | **696** checks (`669 / 1,117` Old routes): **`680 / 696`** full match (**`0`** unexpected diffs), `16` explained intentional/source-bug/PayU HTML diffs | [PARITY_REPORT.md](file:///d:/Node/JAKHAR_JS/migrated/tests/parity/PARITY_REPORT.md) |
| **448-Route Mutating Parity Fuzzer + DB Row Deltas** (`tests/parity/fuzz-mutating-parity.mjs`) | Schema-derived payloads across all `448` previously uncovered Old routes with 32-table PostgreSQL row-delta comparison on isolated `jakhar_ev_new` clones | **448 / 448** executed (`1,117 / 1,117` Old routes now runtime-exercised!): **`435 / 448`** DB row-delta match, **`436 / 448`** status match, **`427 / 448`** status+DB match, **`318 / 448`** full triple match; **`0` New-only 500s** (`38` Old vs `34` New) | [MUTATING_FUZZ_REPORT.md](file:///d:/Node/JAKHAR_JS/migrated/tests/parity/MUTATING_FUZZ_REPORT.md) |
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

1. **Runtime Coverage Across `1,117` Old Routes (`0` Untested Remaining in Old Inventory; `672 / 1,317` OpenAPI specs tested in `dual-server-parity.mjs` + `448` uncovered Old routes in `fuzz-mutating-parity.mjs`):**
   - **Verified by Status + Body/Header Parity (`dual-server-parity.mjs`):** **`680 / 696`** checks matched full status+body+header (`16` explained diffs: Swagger query route, Old WS `RSV1 ERROR`, Old mojibake `?120`, Old broken Firebase import on 4 notification routes, 3 profile redactions, 2 PayU `Not Found` non-clobber routes, 4 PayU HTML pages).
   - **Verified by Status + Body + 32-Table DB Delta (`fuzz-mutating-parity.mjs` + focused PayU/Wallet/OCPP parity):** **`318 / 448`** fuzz routes achieved full triple match (`status + normalized body + 32-table DB row delta`), plus end-to-end exact DB/balance/ledger/invoice parity in `phase8-payu-wallet-parity.mjs` and `phase8-ocpp-modules-parity.mjs` (`112 / 112` checks).
   - **Verified by Status + DB Row-Delta Only (`fuzz-mutating-parity.mjs`):** **`109 / 448`** fuzz routes matched HTTP status and 32-table DB row deltas while differing on normalized body (mostly synthetic/generated IDs, `stationId`, `chargerId`, and generated reference strings).
   - **Verified by Status / Partial Check Only (`fuzz-mutating-parity.mjs`):** **`9 / 448`** matched HTTP status without DB row-delta match (`8` status+body only, `1` status only); **`12`** had intentional/source-bug status diffs (`8` DB delta matched, `4` differed on all 3).
   - **Verified by Auth & Deep Clone Suites:** `4 / 4` deep suites in `auth-v1-deep.test.js` (`/v1` Google, Apple, Phone OTP, MPIN, Refresh, Logout) + `phase8-wallet-clone.test.js` + `138 / 138` total tests in `npm test`.
   - **Extra `200` Routes in Express (`1,317` total OpenAPI ops vs `1,117` Old routes):** Audited via [audit-extra-routes.js](file:///d:/Node/JAKHAR_JS/migrated/infra/scripts/audit-extra-routes.js); all `200` map to real backward-compatibility dual-prefix handlers (`0` stub responses remaining). Untested extra alias routes rely on their shared underlying controller tested via the canonical Old route (`dual-server-parity.mjs` covers `672 / 1,317` OpenAPI ops directly).
   - **Synthetic Limitation Note:** Real mobile app traffic capture via `record-old-proxy.mjs` + `replay.mjs` matched `3 / 3` cloned GET reads (`REPLAY_REPORT.md`); full device mobile app capture remains ready for manual device testing.
2. **Phase 8 & Part E Fixes Applied:**
   - Resolved PayU test-mode pending bug, added `tools/payu-webhook.mjs` + `POST /data/ev/payment/cron/reconcile-pending`, fixed OCPP start/stop RMQ/protocol/action dispatch + added `tools/ocpp-sim.mjs` (`PAYMENT_DEBUG.md`, `OCPP_DEBUG.md`).
   - Part E parity sweep (`9d16220`) eliminated remaining New-only 500s and aligned `/data/superadmin/*`, `/data/admin/*`, `/data/ev/*`, `sqlBuilder`, `BaseRepository`, `StationOwnerNotification`, and CRM error envelopes (`680 / 696` parity, `318 / 448` fuzz full match, `427 / 448` fuzz status+DB match). Remaining diffs are logged in [PARITY_REPORT.md](file:///d:/Node/JAKHAR_JS/migrated/tests/parity/PARITY_REPORT.md) and [MUTATING_FUZZ_REPORT.md](file:///d:/Node/JAKHAR_JS/migrated/tests/parity/MUTATING_FUZZ_REPORT.md).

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
