# 04 — Regression Safety Net & Verification Gates

**Purpose:** Prove mechanically after every fix, de-branding group, and module move that zero working routes, HTTP statuses, JSON shapes, OCPP frames, DB writes, log formats, or middleware behaviors regressed.

---

## 1. Frozen Baseline Artifacts (Captured Before Step 1)

| Baseline Artifact | Source / Command | What It Freezes |
|---|---|---|
| **Route Inventory (`method + path`)** | `tests/route-inventory-new.json` (`1,317` Express routes) & `tests/route-inventory-old.json` (`1,117` Fastify routes) | Exact Express route stack order, HTTP methods, and paths |
| **OpenAPI Spec** | `src/config/swagger-spec.json` (`1,032` paths, `1,317` operations) + `node infra/scripts/generate-swagger.js` | Swagger `/docs` & `/docs/json` contract |
| **Golden OCPP Frames & DB Deltas** | `tools/ocpp-golden.mjs` -> `OCPP_FRAME_DIFF.md` (`57/57` steps, 14-table DB deltas, RMQ queues) | Inbound & outbound OCPP 1.6 / 2.0.1 / 2.1 frames & DB deltas |
| **Charging E2E & Connection Layer** | `tools/ocpp-charging-e2e.mjs` -> `OCPP_CHARGING_E2E_DIFF.md` (`19` flows + `12` WS/TLS/mTLS/heal checks) | Start/stop/pause/resume/live/LiveWS/invoice/refund/overshoot/crons/Socket.IO |
| **OCPP 9-Module Parity** | `tests/parity/phase8-ocpp-modules-parity.mjs` (`112/112` checks) | Per-module OCPP parity + EV charging E2E |
| **PayU & Wallet Parity** | `tests/parity/phase8-payu-wallet-parity.mjs` | PayU checkout/webhooks, wallet concurrency, overshoot, settlements |
| **Full Dual-Server Parity** | `tests/parity/dual-server-parity.mjs` (`696` checks) | HTTP status, JSON body, headers, Socket.IO, WS frames vs Old Fastify |
| **448-Route Mutating Fuzz** | `tests/parity/fuzz-mutating-parity.mjs` (`448` routes) | Status + body + 32-table DB row deltas vs Old Fastify |
| **Record-Replay Recordings** | `tools/record-old-proxy.mjs` + `tools/replay.mjs` (`logs/phase8-old.ndjson`) | Real traffic deterministic replay |
| **DB Schema & Table Checksums** | `pg_dump --schema-only jakhar_ev_new` + 17-table MD5 checksums (`DB_COPY_REPORT.md`) | Schema structure & untouched `jakhar_ev_new` / `citrine` |
| **Lint & Unit Suite** | `npm run lint` (`188` JS files) + `npm test` (`138` tests / `55` suites) | Syntax, unit contracts, security flags, route coverage, clone tests |

---

## 2. Mandatory Per-Step Verification Gates

| Check | Command | Pass Criterion | When Required |
|---|---|---|---|
| **1. Syntax & Lint** | `npm run lint` | `0` syntax errors across all JS files | Every commit |
| **2. Route Inventory Diff = 0** | `node tests/parity/dump-route-inventory.mjs` (or `node --test tests/route-coverage.test.js`) | `0` missing Old routes, `0` unintended New route additions/removals, middleware order unchanged | Every router/move/brand commit |
| **3. Unit & Clone Tests** | `npm test` (with `DB_PORT=5434` / `CLONE_SOURCE_DB=jakhar_ev_new`) | `138/138` (plus new characterization tests) pass, `0` skipped, `0` failed | Every commit |
| **4. OCPP Golden Diff = 0** | `node tools/ocpp-golden.mjs` | `57/57` exact frame matches, `0` unintended DB delta changes | Every `ocpp`, `common`, or `ev-app` step |
| **5. Charging E2E & Modules** | `node tools/ocpp-charging-e2e.mjs` & `node tests/parity/phase8-ocpp-modules-parity.mjs` | `19/19` + `12/12` + `112/112` pass | Every `ocpp`, `ev-app`, `payments`, `station-screen`, or `common` step |
| **6. Dual-Server Parity** | `node tests/parity/dual-server-parity.mjs` (+ `fuzz-mutating-parity.mjs` on route/service changes) | `0` new regressions vs frozen baseline (`680/696` or better as Broken items are fixed) | Before/after each domain move & brand batch |
| **7. Live Boot & Shutdown** | Boot `node src/server.js` on disposable clone (`9080/9081/9082`) -> `/health/ready`, `/docs`, `tools/ocpp-sim.mjs` -> `SIGINT` | `/health/ready` `pass`, `/docs` `200`, exit code `0` | After `common/`, `ocpp/`, `auth/`, and final step |
| **8. GitHub Actions CI** | `.github/workflows/ci.yml` | `Gitleaks` (0 leaks), `lint`, `npm test`, fresh `infra/sql` boot smoke test green | Every push |

---

## 3. Characterization Tests Required BEFORE Moving Weakly-Covered Areas

These tests MUST be added and passing before refactoring or moving the corresponding domain:

1. **Admin & StationOwner `ChangeAvailability` Live Dispatch:** Verify `PUT /data/admin/chargers/:id/status` and `POST /api/station-owner/chargers/:id/status` send real OCPP `ChangeAvailability` frames over WS to a connected charger (`ocppSync.dispatched === true`).
2. **StationOwner Charger Direct Create & Request:** Verify `POST /api/station-owner/chargers`, `POST /api/station-owner/chargers/request`, `GET /api/station-owner/chargers/requests`, and `PUT /api/station-owner/chargers/:id` succeed without `INTEGER` PK / `ChargingStations.id` type errors.
3. **Charger Approval -> OCPP Provisioning (`NEW_CHARGER`, `Charger Request`, `CRM-CHG-*`):** Verify approving a multi-gun charger request creates `Chargers`, `ChargingStations`, `Evses`, and `Connectors` rows for all guns (`1..numGuns`) and resolves numeric `ChargingStations.id` properly.
4. **Admin Connector & Tariff CRUD:** Verify `POST /data/admin/connectors` (including existing `evseTypeId=1` idempotency), `POST/PUT/DELETE /data/admin/tariffs`, and `DELETE /data/admin/tariff/:id` soft-delete.
5. **OCPP Broken/Partial Edge Cases (Baseline Lock):** Characterization tests for `CostCalculator` (`INR`), `PUT /data/*/systemConfig` schema validation, `getReport` / `getMonitoringReport` omitted optional arrays, `sendLocalList` 2.0.1/2.1, `reserveNow` 2.1, `getConfiguration` 1.6 payload, and `DELETE /data/ocpprouter/websocket` index `0`.
6. **BrandConfig Parity Snapshot Tests:** Golden snapshot tests asserting exact byte/JSON/HTML/PDF/SMS/email output of `InvoiceService`, `AdminFinanceService.downloadAdminBookingInvoice`, `emailTemplates`, `OtpService`, `GatewaySmsProvider`, `WebsitePublicService`, and `swaggerRouter` under default parity `BrandConfig` vs overridden `BRAND_*` env vars.
7. **Technician & StationScreen Isolation Tests:** Verify `TechnicianService` station assignment scoping, `POST /api/technician/faults/action`, `GET /api/technician/stations/:id`, and `StationScreenService` status/full-details against disposable clone data.
8. **001_schema.sql Fresh-DB Parity Test:** Boot server against a fresh DB created solely from `001_schema.sql` + `002_seed_defaults.sql` and run `createCharger`, `requestCharger`, `createAdminTariff`, and `createAdminConnector`.
