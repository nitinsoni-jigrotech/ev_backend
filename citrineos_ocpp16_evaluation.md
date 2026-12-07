# CitrineOS Core OCPP 1.6 - Detailed Evaluation Report (Corrected & Verified)

> **Project Target**: [citrineos/citrineos-core](https://github.com/citrineos/citrineos-core)  
> **Evaluation Basis**: OCPP 1.6 Edition 2 FINAL Specification  
> **Status**: Verified against Codebase

---

## 📊 Summary Table of OCPP 1.6 Implementation Status

Here is the verified status of all OCPP 1.6 messages in CitrineOS Core. Several values marked as supported in initial assessments have been corrected after inspecting the handlers.

### 🔌 A. Charge Point to CSMS (CP -> CS) Messages

| OCPP 1.6 Message | Implementation Status | Codebase Handler Location | Notes |
| :--- | :---: | :--- | :--- |
| **Authorize** | ✅ Fully Supported | `EVDriver/src/module/module.ts` -> `_handleOCPP16Authorize` | Verifies idTag against DB, runs custom authorizers. |
| **BootNotification** | ✅ Fully Supported | `Configuration/src/module/module.ts` -> `_handleOcpp16BootNotification` | Registers charger, automatically triggers config sync. |
| **DiagnosticsStatusNotification** | ✅ Fully Supported | `Reporting/src/module/module.ts` -> `_handleDiagnosticsStatusNotification` | Acknowledges the diagnostic file upload status. |
| **FirmwareStatusNotification** | ❌ NOT Supported | *None* | No handler for OCPP 1.6 (only exists for OCPP 2.0.1/2.1). |
| **Heartbeat** | ✅ Fully Supported | `Configuration/src/module/module.ts` -> `_handle16Heartbeat` | Responds with server's current timestamp. |
| **MeterValues** | ✅ Fully Supported | `Transactions/src/module/module.ts` -> `_handleOcpp16MeterValues` | Parses and logs meter readings into database. |
| **StartTransaction** | ✅ Fully Supported | `Transactions/src/module/module.ts` -> `_handleOcpp16StartTransaction` | Handles transaction start, deactivates matching reservations. |
| **StatusNotification** | ✅ Fully Supported | `Transactions/src/module/module.ts` -> `_handleOcpp16StatusNotification` | Updates connector/evse status. |
| **StopTransaction** | ✅ Fully Supported | `Transactions/src/module/module.ts` -> `_handleOcpp16StopTransaction` | Calculates final energy consumed and logs stop details. |

---

### 💻 B. CSMS to Charge Point (CS -> CP) Messages

| OCPP 1.6 Message | Implementation Status | API Endpoint Location | Response Handler Location | Notes |
| :--- | :---: | :--- | :--- | :--- |
| **CancelReservation** | ❌ NOT Supported | *None* | *None* | Only implemented for OCPP 2.0.1. |
| **ChangeAvailability** | ✅ Fully Supported | `Configuration/.../1.6/MessageApi.ts` | `Configuration/.../module.ts` -> `_handleOcpp16ChangeAvailability` | Updates connector availability. |
| **ChangeConfiguration** | ✅ Fully Supported | `Configuration/.../1.6/MessageApi.ts` | `Configuration/.../module.ts` -> `_handleOcpp16ChangeConfiguration` | Updates config parameters in the DB on success. |
| **ClearCache** | ✅ Fully Supported | `EVDriver/.../1.6/MessageApi.ts` | `EVDriver/.../module.ts` -> `_handleOcpp16ClearCache` | Clears local cache. |
| **ClearChargingProfile** | ✅ Fully Supported | `SmartCharging/.../1.6/MessageApi.ts` | `SmartCharging/.../module.ts` -> `_handleOcpp16ClearChargingProfile` | Clears active charge profiles in DB. |
| **GetConfiguration** | ✅ Fully Supported | `Configuration/.../1.6/MessageApi.ts` | `Configuration/.../module.ts` -> `_handleOcpp16GetConfiguration` | Batch-gets and syncs configuration keys. |
| **GetDiagnostics** | ✅ Fully Supported | `Reporting/.../1.6/MessageApi.ts` | `Reporting/.../module.ts` -> `_handleGetDiagnostics` | Triggers diagnostic logs retrieval. |
| **GetLocalListVersion** | ❌ NOT Supported | *None* | *None* | Only implemented for OCPP 2.0.1/2.1. |
| **RemoteStartTransaction** | ✅ Fully Supported | `EVDriver/.../1.6/MessageApi.ts` | `EVDriver/.../module.ts` -> `_handleRemoteStartTransaction` | Triggers charging session from server side. |
| **RemoteStopTransaction** | ✅ Fully Supported | `EVDriver/.../1.6/MessageApi.ts` | `EVDriver/.../module.ts` -> `_handleOcpp16RemoteStopTransaction` | Stops transaction from server side. |
| **ReserveNow** | ❌ NOT Supported | *None* | *None* | Only implemented for OCPP 2.0.1. |
| **Reset** | ✅ Fully Supported | `Configuration/.../1.6/MessageApi.ts` | `Configuration/.../module.ts` -> `_handle16Reset` | Restarts the charger. |
| **SendLocalList** | ❌ NOT Supported | *None* | *None* | Only implemented for OCPP 2.0.1/2.1. |
| **SetChargingProfile** | ✅ Fully Supported | `SmartCharging/.../1.6/MessageApi.ts` | `SmartCharging/.../module.ts` -> `_handleOcpp16SetChargingProfile` | Sends and registers smart charging schedule. |
| **TriggerMessage** | ✅ Fully Supported | `Configuration/.../1.6/MessageApi.ts` | `Configuration/.../module.ts` -> `_handleOcpp16TriggerMessage` | Requests status/boot notification from charger. |
| **UnlockConnector** | ⚠️ Partially Supported | `EVDriver/.../1.6/MessageApi.ts` | ❌ Missing response handler | API endpoint exists to send the message, but response is ignored. |
| **UpdateFirmware** | ⚠️ Partially Supported | `Configuration/.../1.6/MessageApi.ts` | ❌ Missing response handler | API endpoint exists, but response is ignored. |

---

## 🔍 Detailed Analysis of Findings & Key Corrections

1. **Incorrect Claims in Initial Report**:
   - **CancelReservation**: Previously claimed as supported. However, code verification shows no OCPP 1.6 handler or endpoint exists. It is exclusively implemented for OCPP 2.0.1.
   - **SendLocalList & GetLocalListVersion**: These do not have any OCPP 1.6 handlers or endpoints. They are only present for OCPP 2.0.1/2.1 in `EVDriverModule`.
   - **ReserveNow**: Excluded from OCPP 1.6 implementation in EVDriver.

2. **Partial Implementation Gaps (Sending-Only)**:
   - **UnlockConnector & UpdateFirmware**: These are present in the `MessageApi.ts` files for OCPP 1.6 (allowing the CSMS to initiate them via REST API), but their respective module files (`EVDriverModule` and `ConfigurationModule`) lack response handlers (`@AsHandler`) for version `1.6`.

3. **Keycloak and Cache Bypass**:
   - To bypass Keycloak locally for testing these APIs, ensure `util.authProvider.localByPass` is set to `true` in `apps/Server/src/config/envs/local.ts`.

---

## 🛠️ Actions Needed for OCPP 1.6 Compliance

To make CitrineOS fully OCPP 1.6 compliant for certification, the following components must be built:
1. **Response Handlers**: Implement `@AsHandler` decorators for `UnlockConnector` and `UpdateFirmware` responses within the 1.6 flow.
2. **Missing Feature Sets**: Implement `CancelReservation`, `ReserveNow`, `SendLocalList`, and `GetLocalListVersion` for OCPP 1.6 in the respective modules.
3. **FirmwareStatusNotification Handler**: Add a handler for incoming firmware status updates from OCPP 1.6 chargers.
