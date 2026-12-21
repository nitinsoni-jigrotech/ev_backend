# 00 — Phase 9 Refactor & De-Branding Executive Summary

**Branch:** `migration/nodejs-express` | **Status:** Planning Only (Zero source/DB/config edits made)

---

## 1. Key Audit Counts

| Metric | Count | Details |
|---|---:|---|
| **OCPP & Charger Broken Features** | **16** | **9** functional/wiring/schema bugs (Admin & Owner live `ChangeAvailability` unwired, Owner charger create/request `INTEGER` PK crash, Owner update `ChargingStations.id` type error, Admin connector duplicate `evseTypeId`, CRM approval missing OCPP rows, `NEW_CHARGER` gun connector `stationId` type crash, `CostCalculator` rejecting `'INR'`) + **7** preserved Old OCPP bugs (`ReserveNow` 2.1, `SendLocalList` 2.x, `SignedUpdateFirmware` 1.6, `GetReport`/`GetMonitoringReport` `.length` crash, `GetConfiguration` `[object Object]`, `localListVersion` 500, `websocket` delete index 0). Plus **4** Partial & **1** Untested items. |
| **Branding Occurrences (by Type)** | **88** | **22** code identifiers / folder & file names (`jakhar-*`, `createJakharModels`, `__jakharSocketIo`, `CitrineExpressServer`), **29** user-visible texts (invoices, PDFs, emails, SMS, GSTIN `08AAHCJ4532A1ZX`, phones/URLs, `Renozix Hub`, `devcharge.in`), **19** config/infra/env items (`jakhar_ev_new`, `jakhar_ev_user`, `jakhar-ev-server`, Nginx, PM2, S3), **18** DB schema/data items (`WebsiteContactInfo`, `AppVersionConfigs`, `PaymentGatewayConfigs`, `JAKHAR` enums, historical rows). |
| **Source Files/Entries to Map** | **145** | All `143` `.js` files + `schemas/*` + `assets/*` in `migrated/src/` mapped into 11 domain modules (`common`, `auth`, `ocpp`, `ev-app`, `payments`, `admin`, `superadmin`, `station-owner`, `technician`, `crm`, `station-screen`), splitting **15** oversized files (>1,000 lines, up to 6,045 lines), unifying **9** duplicate helpers, and scheduling **50+** dead exports for removal in Step 7. |
| **Ordered Execution Steps** | **22** | Separate, single-commit, `git revert`-reversible steps (`1A–1D`, `2`, `3`, `4A–4B`, `5.1–5.11`, `6`, `7`, `8`). |

---

## 2. Top 10 Risks

1. **Silent `.catch(() => {})` hiding OCPP DB failures** during charger approval (`NEW_CHARGER` / `Charger Request` / `CRM-CHG-*`), leaving approved chargers without OCPP `Evses`/`Connectors`.
2. **DI wiring drops (`ocppSendCall`, `cache`, `io`)** when splitting monolith services (`AdminStationsChargersService`, `StationOwnerService`, `PortalCrmSupportService`).
3. **DLT SMS template rejection** in India if `"jakhars power point ... JIGROTECH SOLUTIONS"` or `SMS_SENDER_ID=JIGTEC` is altered before new DLT approval.
4. **Live `jakhar_ev_new` schema drift vs `001_schema.sql`** (`StationOwnerChargerRequests`, `ChargingStations`, `Connectors`, `Tariffs`, `TechnicianFaults`).
5. **Financial enum breakage** if `'JAKHAR'` / `'JAKHAR_COLLECTS'` values in `Stations` (19 rows) and `Users` (52 rows) are renamed without dual-read support.
6. **Circular imports** between `ocpp/`, `ev-app/`, `payments/`, and `admin/` if `appHooks` / DI boundaries are bypassed.
7. **Express route mount order / error envelope regressions** (`res.locals.errorEnvelopeMode`, `responseWrapper`, AJV schemas) across 1,317 routes.
8. **Mixing file moves and logic edits** in one commit, making `git revert` unsafe.
9. **Breaking existing test imports** (`tests/*.test.js` importing directly from old `src/services/jakhar-*` paths).
10. **Prematurely altering preserved OCPP parity behaviors** without updating parity baselines and confirming client expectations.

---

## 3. Recommended First 5 Steps

1. **Step 1A — Fix Admin & Owner Live `ChangeAvailability` Wiring:** Pass `ocppSendCall`, `liveSessionEmitter`, and shared `adminStationsChargersService` in `routeUtils.js` so `PUT /data/admin/chargers/:id/status` and `POST /api/station-owner/chargers/:id/status` dispatch real OCPP commands to online chargers.
2. **Step 1B — Fix StationOwner Charger CRUD/Request Integer PK Bugs:** Stop passing string `CHG-REQ-...` into `INTEGER` `"StationOwnerChargerRequests"."id"`, and guard `"ChargingStations"."id"` updates against non-numeric strings (`"CP180"`).
3. **Step 1C — Fix Charger Approval OCPP Provisioning & Admin Connector Create:** Resolve numeric `ChargingStations.id` in `AdminUsersService._provisionOcppRecordsForCharger` and `JakharModels._handleNewChargerApproval`, wire OCPP provisioning into `PortalCrmSupportService.handleSuperadminChargerRequestAction`, remove silent `.catch(() => {})`, and fix `POST /data/admin/connectors` `evseTypeId` lookup.
4. **Step 1D — Fix `CostCalculator` (`INR`), `PUT /data/*/systemConfig` Validation, `001_schema.sql` Drift & Approved OCPP Bugs:** Add `'INR'` to `CURRENCY_CODES`, validate `systemConfig` with `systemConfigSchema`, sync `001_schema.sql`, and fix the 7 preserved OCPP bugs (pending decision D3).
5. **Step 2 — Freeze Safety Net & Add Characterization Tests:** Lock baseline route inventory, OpenAPI spec, OCPP golden/E2E baselines, and add characterization + brand snapshot tests before introducing `brandConfig.js` (Step 3) and moving `common/` (Step 5.1).

---

## Plan Documents

- [01_OCPP_FAILURE_REPORT.md](file:///d:/Node/JAKHAR_JS/migrated/docs/refactor-plan/01_OCPP_FAILURE_REPORT.md)
- [02_BRANDING_AUDIT.md](file:///d:/Node/JAKHAR_JS/migrated/docs/refactor-plan/02_BRANDING_AUDIT.md)
- [03_TARGET_STRUCTURE.md](file:///d:/Node/JAKHAR_JS/migrated/docs/refactor-plan/03_TARGET_STRUCTURE.md)
- [04_SAFETY_NET.md](file:///d:/Node/JAKHAR_JS/migrated/docs/refactor-plan/04_SAFETY_NET.md)
- [05_EXECUTION_PLAN.md](file:///d:/Node/JAKHAR_JS/migrated/docs/refactor-plan/05_EXECUTION_PLAN.md)
- [06_RISKS_AND_DECISIONS.md](file:///d:/Node/JAKHAR_JS/migrated/docs/refactor-plan/06_RISKS_AND_DECISIONS.md)
