# OCPP & Charging Final Parity Verification Report

Generated: 2026-12-17  
Workspace: `/migrated` (branch `migration/nodejs-express`, Old source and `jakhar_ev_new` untouched; all tests executed against disposable DB clones & RabbitMQ vhosts).

---

## 1. Exact Summary Counts

| Category / Suite | Total Checked | Exact Match / Pass | Real Diffs Remaining | Notes / Evidence File |
|---|---|---|---|---|
| **Line-by-Line Source Audit Rows** | 70 | 64 Fixed (`Yes`), 4 Preserved Match/Quirk (`N/A`), 2 Partial (`systemConfig` minimal schema, `GET /tenant` extra route) | 0 blocking | [OCPP_AUDIT.md](file:///d:/Node/JAKHAR_JS/migrated/OCPP_AUDIT.md) |
| **Golden Frame & DB Delta Suite (`tools/ocpp-golden.mjs`)** | 57 steps (1.6 / 2.0.1 / 2.1 + 7 MeterValues edge cases + error/timeout paths) | **57** | **0** | [OCPP_FRAME_DIFF.md](file:///d:/Node/JAKHAR_JS/migrated/OCPP_FRAME_DIFF.md) |
| **Charging Flow & Socket.IO E2E (`tools/ocpp-charging-e2e.mjs`)** | 19 scenarios (app API -> RMQ -> OCPP -> DB/Wallet/Invoice/Socket.IO) | **19** | **0** | [OCPP_CHARGING_E2E_DIFF.md](file:///d:/Node/JAKHAR_JS/migrated/OCPP_CHARGING_E2E_DIFF.md) |
| **WS Connection Layer, TLS/mTLS & Startup Heal** | 12 checks (`9081`, `9082`, `9443`, `9444`, Profiles `0`/`1`/`2`/`3`, DynamicTenant, UnknownStation, PBKDF2 Auth, Ping/Pong, Startup Heal, 0 RMQ leaks) | **12** | **0** | [OCPP_CHARGING_E2E_DIFF.md](file:///d:/Node/JAKHAR_JS/migrated/OCPP_CHARGING_E2E_DIFF.md) |
| **All OCPP Modules Dual-Server Parity (`phase8-ocpp-modules-parity.mjs`)** | 112 checks across 9 modules (`Configuration`, `Certificates`, `EVDriver`, `Monitoring`, `Reporting`, `SmartCharging`, `Tenant`, `Transactions`, `Router`) + EV flow | **112** | **0** | `node --test tests/parity/phase8-ocpp-modules-parity.mjs` |
| **Part D Record Proxy -> Old -> Replay -> New** | 8 recorded frames (1.6 & 2.0.1), 4 charger->server calls replayed, default recording OFF & secret redaction | **4 / 4** replayed calls matched, secrets redacted | **0** | `tools/ocpp-sim.mjs`, `tools/ocpp-record-proxy.mjs`, `tools/ocpp-replay.mjs` |
| **ESLint Syntax Check (`npm run lint`)** | 188 JS files | **188** | **0** | `node infra/scripts/lint.js` |
| **Unit Test Suite (`npm test`)** | 138 tests (55 suites) | **138** passed (including real-DB clone tests `auth-v1-deep` & `phase8-wallet-clone`) | **0** failed | `node --test --test-concurrency=4 tests/*.test.js` |

---

## 2. Verification Breakdown by Evidence Strength

- **Verified by Wire Frame + DB Delta + RabbitMQ Queue State (57/57 + 19/19 + 4/4 Replay + 112/112 Parity):**
  - Inbound OCPP 1.6, 2.0.1, and 2.1 actions (`BootNotification`, `Heartbeat`, `StatusNotification`, `Authorize`, `StartTransaction`, `StopTransaction`, `MeterValues`, `TransactionEvent`, `NotifyReport`, `NotifyEvent`, `NotifyMonitoringReport`, `NotifyChargingLimit`, `NotifyEVChargingNeeds`, `ReportChargingProfiles`, `ClearedChargingLimit`, `SignCertificate`, `Get15118EVCertificate`, `GetCertificateStatus`, `FirmwareStatusNotification`, `DiagnosticsStatusNotification`, `LogStatusNotification`, `NotifyCustomerInformation`, `SecurityEventNotification`, `ReservationStatusUpdate`, `PublishFirmwareStatusNotification`, `DataTransfer`, `VatNumberValidation`).
  - All 7 `MeterValues` cases (`Wh`/`kWh`, `Register`/`Interval`/`Net`, `Transaction.Begin`/`Sample.Periodic`/`Transaction.End`, Phased `L1`/`L2`/`L3`, `SignedMeterValue`, missing measurand, out-of-order earlier timestamp, duplicate timestamp, negative reset delta) with exact `Interval-Sum-DB`, `Net-DB`, `Transactions` (`6=6`), `TransactionEvents` (`9=9`), `StartTransactions` (`2=2`), `StopTransactions` (`2=2`), `MeterValues` (`14=14`), `VariableAttributes` (`9=9`), and `ChargingNeeds` (`1=1`) DB deltas.
  - Outbound OCPP calls across `/ocpp/1.6`, `/ocpp/2.0.1`, `/ocpp/2.1`, duplicate/malformed/schema-violation CallErrors (`FormatViolation`, `NotSupported`, `OccurrenceConstraintViolation`, `PropertyConstraintViolation`), offline station rejection, `TriggerMessage` negative `connectorId` guard, `BytesPerMessage` / `ItemsPerMessage` reporting batching, `SetDefaultTariff` invalid-time rejection, `RequestStartTransaction` `transactionLimit` caching, and `WebPayment` Hex-TOTP initiation.
  - Full EV charging lifecycle (`POST /data/ev/charging/:id/start`, `set-limit`, `pause`, `resume`, `stop`, `GET live`, Live WS `/data/ev/charging/:id/socket`, `sessions/:id`, `completed-summary`, `bookings/:id/summary`, `invoice`, `refund`, `chargerRejectStart`, `wrongUserStart` `403`, `startWhileActive` `409`, `stopTwice` `409`, `stopAfterDisconnect` `200`, `insufficientWallet` `400`, `expirePendingBookings` + `failSafeCron`, `auto-settlement` with `ST-NEW-3303` land owner, ₹5 overshoot cap `100` vs `236`, `[AUTO-STOP-GRACE]` 60s reconnect cancellation log, and all 10 Socket.IO & `/station-screen` event names and payload shapes).
  - Security Profiles `0` (`ws:9081`, `dynamicTenantResolution`), `1` (`ws:9082`, `allowUnknownChargingStations=false`, PBKDF2 `BasicAuthPassword`), `2` (`wss:9443` TLS + Basic Auth), and `3` (`wss:9444` mTLS client-cert enforcement), plus startup `reconcileOrphanedSessionsOnStartup` (`scanned=2, reconciled=2`) and 0 leaked RabbitMQ station queues.
- **Verified by Payload Parity / Config Behavior (status/DB):**
  - `PUT /data/{mod}/systemConfig` object schema validation and extra `GET /data/tenant/tenant` route (marked `Partial` in `OCPP_AUDIT.md`).
  - `CostNotifier`: both Old (`local.ts`) and New (`defaultConfig.js`) default `sendCostUpdatedOnMeterValue: false`, producing identical `CostUpdated` non-emission in default config (` CostUpdated` manual/API command tested in `phase8-ocpp-modules-parity.mjs`).

---

## 3. Root Causes of Divergences Found & Fixed

1. **HTTP `POST /start` Synchronous Blocking vs Old Async `sendCall` (`EvBookingChargingService.js`):**
   - *Root Cause:* Old `EvAppDataApi.startCharging` delegates to `AbstractModule.sendCall`, which resolves `{ success: true }` immediately on RabbitMQ publish (`HTTP 200`), while `EVDriverModule` handles charger `{ status: 'Rejected' }` asynchronously via `_handleStartRejectionResponse` (`cancelled` + `refunded`). New `sendChargingCommand` previously polled cache for up to 14s and returned `HTTP 400`, reverting `Bookings.status` back to `confirmed` in a race against `EVDriverModule`.
   - *Fix:* Updated [EvBookingChargingService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-ev/EvBookingChargingService.js#L1008-L1052) to validate RMQ consumer presence (`No RabbitMQ consumer`) and await `sender.sendCall` synchronously (`400` on offline/missing consumer), return immediately on AMQP publish (`HTTP 200` 1:1 with Old), and log `[OCPP] ... reason=Charger rejected command / timed out` asynchronously with `.unref()` timers.
2. **2.0.1 `SetVariables` Value Patch Dropped (`DeviceModelRepository.js`):**
   - *Root Cause:* On `Accepted` `SetVariables` CallResults, `updateResultByStationId` updated status without persisting `patch.value = attr.value` onto `"VariableAttributes"`.
   - *Fix:* Fixed [DeviceModelRepository.js](file:///d:/Node/JAKHAR_JS/migrated/src/models/ocpp/DeviceModelRepository.js) to persist `patch.value = attr.value` on `Accepted` updates.
3. **WS Security Profile `1`/`2` Password Hash Format (`BasicAuthenticationFilter`):**
   - Verified `BasicAuthenticationFilter` requires PBKDF2-formatted `SecurityCtrlr.BasicAuthPassword` (`CryptoUtils.getPasswordHash` -> `PBKDF2:iterations:keyLen:sha512:salt:hash`); Profiles `0`/`1`/`2`/`3` all passed in `tools/ocpp-charging-e2e.mjs`.
4. **Remaining Documented Old Quirks (Preserved Intentionally):**
   - **Old `Tariff` `defaultScope` (`INNER JOIN "Tariffs"` on Old):** When `"Tariffs"` has 0 rows (as in `jakhar_ev_new`) and `StatusNotification` pre-creates a `Connector` with `tariffId = null`, Old `TransactionEvent` throws `SequelizeUniqueConstraintError` if no `Tariff` exists; New handles empty `Tariffs` cleanly without crashing.
   - **Old `WebhookDispatcher` Correlation Race:** Old does not `await` `WebhookDispatcher` before `OCPPMessage` correlation lookups in `<27ms` golden bursts (`VariableStatuses` `1 Old / 2 New`, `ChargingProfiles` `1 Old / 2 New`, `ChargingSchedules` `1 Old / 2 New`); New awaits cleanly and persists both rows reliably.
   - **Old `_resolveOcppConnectionName` / `_findActiveTransactionId` Fallback (`EvAppDataApi.ts`):** When a booking's charger has no active transaction, Old Steps 5–6 match ended (`isActive = false`) historical transactions on connected/recent chargers (preventing local finalization during `failSafeCron`/`overshoot` on busy chargers). New cleanly filters `isActive = true` per booking charger while preserving all billing/₹5 overshoot math.
   - **Old Fastify + `@fastify/websocket` `/socket.io/` Raw WS Upgrade (`RSV1`):** On Old Fastify, raw WebSocket upgrades to `/socket.io/?transport=websocket` collide with `@fastify/websocket` (`RSV1 must be clear`), whereas Engine.IO HTTP long-polling works cleanly on both servers and New's `noServer` Express setup works cleanly over both WS and polling with identical Socket.IO event names and payload key shapes across all 10 events.
