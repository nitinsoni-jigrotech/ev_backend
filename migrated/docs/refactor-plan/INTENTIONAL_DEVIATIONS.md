# Intentional Deviations from Legacy Server (`apps/Server` / `packages/*`)

**Branch:** `migration/nodejs-express`  
**Last Updated:** 2026-12-22  

This document records every intentional behavioral difference between the legacy Fastify/TypeScript server (`apps/Server`) and the migrated Express server (`migrated/`), along with its rationale and commit hash.

---

## 1. Seven Preserved OCPP Bugs Fixed (Decision `D3`)

| # | Area | Legacy Behavior | Migrated Behavior | Commit | Rationale |
|---|---|---|---|---|---|
| 1 | OCPP 2.1 `ReserveNow` (`POST /ocpp/2.1/evdriver/reserveNow`) | Hardcoded `OCPPVersion.OCPP2_0_1` -> failed on `ocpp2.1` chargers (`Requested protocol: 'ocpp2.0.1', connection protocol: 'ocpp2.1'`) | Dispatches using requested `protocol` (`ocpp2.1`), charger receives `ReserveNow` and responds `Accepted` | `c3a1631` | Fixes broken OCPP 2.1 reservations |
| 2 | OCPP 2.0.1 / 2.1 `SendLocalList` (`POST /ocpp/{2.0.1,2.1}/evdriver/sendLocalList`) | Returned `LocalListAuthorization is not associated to Authorization!` and never sent frame | Persists `LocalListVersions` via `LocalAuthListService` and dispatches `SendLocalList` over WS | `94c38ea` | Fixes broken OCPP 2.x local auth list updates |
| 3 | OCPP 1.6 `SignedUpdateFirmware` (`POST /ocpp/1.6/configuration/signedUpdateFirmware`) | Unconditionally threw `500 Invalid message format` | Validates payload, maps action in `OCPP1_6_CALL_ACTIONS`, and dispatches `SignedUpdateFirmware` | `0d9cdcf` | Enables signed firmware updates on OCPP 1.6 chargers |
| 4 | OCPP 2.0.1 / 2.1 `GetReport` & `GetMonitoringReport` | Crashed `500 Cannot read properties of undefined (reading 'length')` when optional arrays were omitted; ignored `identifiers[1..n]` | Defaults `componentVariable` / `monitoringCriteria` to `[]` and loops across all `identifiers` | `83442cc` | Fixes OCPP 2.x spec-compliant optional-array calls |
| 5 | OCPP 1.6 `GetConfiguration` payload serialization | Returned `"[object Object]"` via `String({ batch, message, ocppConnectionName })` | Serializes response payload with `JSON.stringify(...)` | `7a2d826` | Returns parseable JSON instead of `[object Object]` |
| 6 | OCPP Data `GET /data/evdriver/localListVersion` | Queried `Authorizations` with `{}` -> crashed `500 More than one value found for query` | Queries `localAuthListRepository` scoped by `ocppConnectionName` (`404` when missing) | `7f18618` | Fixes broken station local list version lookup |
| 7 | OCPP Router `DELETE /data/ocpprouter/websocket?id=0` | `if (existingConfigIndex)` treated index `0` as falsy and silently skipped deletion | Uses `existingConfigIndex !== -1` with `ServerNetworkProfiles` repo fallback | `45526e3` | Fixes inability to delete the primary/index-0 websocket config |

---

## 2. Other Intentional Fixes & Deviations

| Area | Legacy Behavior | Migrated Behavior | Commit(s) | Rationale |
|---|---|---|---|---|
| **`INR` Currency in `CostCalculator`** | `CURRENCY_CODES` only allowed `['USD','EUR','CAD','GBP']`, throwing `Unsupported currency code: INR` | Added `'INR'` (scale `2`) to `CURRENCY_CODES` in [decimal.js](file:///d:/Node/JAKHAR_JS/migrated/src/common/utils/decimal.js); proven not to alter `financialUtils` or booking pricing | `d96d88f` | Platform tariffs default to `'INR'` |
| **`PUT /data/*/systemConfig` Validation** | Accepted arbitrary `{ bogusField: 123 }` with `200` and overwrote `systemConfig` | Validates body with Zod `systemConfigSchema`, returning `400` on invalid config | `d96d88f` | Prevents runtime config corruption |
| **Active-Transaction Lookup & 2.0.1 Refund Finalization** | Legacy OCPP 2.0.1 `TransactionEvent(Ended)` left booking unrefunded (`4598.08` in parity run) | Resolves active transaction cleanly across identifiers and finalizes/refunds `₹248.08` -> `4846.16` | `fc0a0ea` (verified in `phase8-ocpp-modules-parity.mjs`) | Prevents stuck sessions and missing user wallet refunds |
| **Empty `Tariffs` Handling** | Empty/missing tariff rows caused calculation/listing errors on fallback paths | Returns safe defaults/empty arrays without crashing station/cost paths | Baseline migration + `d96d88f` | Graceful degradation when stations have no active tariff row |
| **Extra Tenant Routes (`GET/POST /data/tenant/tenant`)** | Returned `404 Route not found` | Implemented in [ocpp.routes.js](file:///d:/Node/JAKHAR_JS/migrated/src/ocpp/routes/ocpp.routes.js) returning/creating `Tenants` rows | Baseline migration | Kept intentionally for tenant management API completeness |
| **Charger Status OCPP Dispatch & Approval Provisioning** | `Admin` / `Owner` status routes had broken `ocppSendCall=null`; `StationOwner` `22P02` integer PK crashes; charger approvals swallowed `Connectors` errors silently | Wired `ocppSendCall` + `liveSessionEmitter` (`29f6a55`), fixed integer PK/`stationId` (`187bcf4`), and shared `provisionOcppCoreForApprovedCharger` with retry-once + error logging (`ae71728`) | `29f6a55`, `187bcf4`, `ae71728` | Ensures live charger sync and complete `ChargingStations`/`Evses`/`Connectors` provisioning |
| **`POST /data/ev/charger/:chargerId/clear-cache`** | Legacy returned `ocppVersion`, `confirmation`, and `502` on rejection | Re-aligned in Express to include `ocppVersion`, `confirmation`, `'Cannot clear cache: ...'` (`400`), and `502` on rejection | `06eb5c3` | Restores full legacy contract parity |
