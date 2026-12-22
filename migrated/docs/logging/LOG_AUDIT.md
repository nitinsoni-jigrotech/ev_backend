# Phase 10 Step 1 — Logging Audit Report

**Date:** 2026-12-22  
**Branch:** `migration/nodejs-express`  
**Audit Scope:** Read-only measurement and static source audit of `migrated/src/` (`common/utils/logger.js` + all domain callers) with zero code modifications.

---

## 1. Empirical Measurement Summary

### A. Controlled Live Server Session (`9.6s` Active Traffic + `10m 01.6s` Real Idle Window)

Run on disposable DB clone (`jakhar_audit_log_559802`) + isolated RabbitMQ vhost (`audit_log_559802`) with HTTP traffic, OCPP `1.6` (`CP001`), `2.0.1` (`CHG-A1`), `2.1` (`ST-NEW-108`), charging start -> `MeterValues` -> stop -> finalize, test PayU/JigroPay webhooks, auth failures, cron timers (`5s`/`15s`/`60s`/`5m`), 15s `/health/{ready,live}` probes, and 30s charger `Heartbeat` + WS `ping`:

| Folder | Active Burst (`9.6s`) | 10-Min Idle (`601.6s`) | Total (`611.2s`) | Idle Rate (`/min`) | Extrapolated Idle Size (`/hr`) | At 100 Chargers Idle (`/hr`, est.) |
|---|---:|---:|---:|---:|---:|---:|
| `system/` | 37 lines (3,843 B) | 100 lines (8,560 B) | 137 lines (12,403 B) | 9.97 lines/min | **50.0 KB/hr** | ~50 KB/hr (+ HTTP traffic) |
| `charger-logs/` | 16 lines (4,489 B) | 60 lines (11,160 B) | 76 lines (15,649 B) | 5.98 lines/min | **65.2 KB/hr** | **~2.17 MB/hr** (12,000 lines/hr) |
| `charging/` | 19 lines (2,302 B) | 0 lines (0 B) | 19 lines (2,302 B) | 0.00 lines/min | **0.0 KB/hr** | Scales with active sessions + debug errors |
| `payment/` | 10 lines (1,228 B) | 8 lines (844 B) | 18 lines (2,072 B) | 0.80 lines/min | **4.9 KB/hr** | ~5 KB/hr + misclassified webhooks |
| **Total** | **82 lines (11.6 KB)** | **168 lines (20.1 KB)** | **250 lines (31.7 KB)** | **16.75 lines/min** | **120.1 KB/hr** | **>2.2 MB/hr pure idle noise** |

*Captured `stdout`: 226 lines; `stderr`: 18 lines; `[API HIT]` count: 105; `[RAW/COMMAND/RESPONSE]` OCPP frame lines: 76; `[CRON]/[PAYMENT CRON]` idle lines: 28.*

### B. Full-Day Historical Sample (`2026-12-21` Logs from Parity/Load Runs)

| File (`logs/`) | Size | Total Lines | Non-Timestamp Continuation Lines | Stack-Trace Lines (`at ` / `"stack"`) | Error Lines | Key Pathology Observed |
|---|---:|---:|---:|---:|---:|---|
| `charger-logs/charger-log-2026-12-21.log` | 2,133,467 B (2.03 MB) | 7,748 | 0 | 0 | 27 | Raw full JSON frames (`[RAW INBOUND]` / `[OCPP COMMAND]` / `[CHARGER RESPONSE]`) |
| `charging/charging-2026-12-21.log` | 1,392,634 B (1.33 MB) | 12,432 | **4,669 (37.5%)** | **447** | 694 | Multi-line pretty `JSON.stringify(obj, null, 2)` dumps + `Error.stack` blocks; `55x` identical repeated errors |
| `system/system-2026-12-21.log` | 982,665 B (960 KB) | 8,948 | 60 | 0 | 45 | Health/docs `[API HIT]` flood + `27x` identical `No connection found` errors |
| `payment/payment-2026-12-21.log` | 140,638 B (137 KB) | 631 | 6 | 2 | 4 | Misclassified `WebhookDispatcher` OCPP errors (`No ChargingStation found`) routed to `payment/` |

---

## 2. Log Pattern Audit Table

| Log Line Pattern | Source File (:Line) | Freq (`/min`) | Size (`/hr`) | Useful / Noise | Action | Reason |
|---|---|---|---|---|---|---|
| `[API HIT] GET /health`, `/health/live`, `/health/ready`, `/docs*`, `OPTIONS` | [requestRewrite.js](file:///d:/Node/JAKHAR_JS/migrated/src/common/middleware/requestRewrite.js#L6) | `8.00/min` (idle probes every 15s) | ~40 KB/hr | **Noise** | **Drop** | LB health checks, Swagger docs fetches, and CORS `OPTIONS` flood `system/` & console continuously. |
| `[API HIT] <METHOD> <rawUrl>` (remaining endpoints) | [requestRewrite.js](file:///d:/Node/JAKHAR_JS/migrated/src/common/middleware/requestRewrite.js#L6) | Per HTTP request (`~1.5+/min`) | ~15–200 KB/hr | **Noise / Incomplete** | **Move & Reduce** | Missing status code, latency, `userId`, `requestId`; scattered across `system/`, `charging/`, `payment/` via keyword match; **leaks `?token=<JWT>` in `rawUrl`**. Replace with structured `http/` access log on `res.finish` (path only, no query secrets). |
| `[RAW INBOUND FROM CHARGER] ... Action: Heartbeat \| Frame: {}` | [MessageRouterImpl.js](file:///d:/Node/JAKHAR_JS/migrated/src/ocpp/router/MessageRouterImpl.js#L492) | `6.00/min` (3 chargers @ 30s) | ~65 KB/hr (`~2.2 MB/hr` @ 100 chargers) | **Noise** | **Reduce (Count/Debug)** | Logs `Frame: {}` for every charger heartbeat. Count per charger, only log at `debug` or when `LOG_RAW_FRAMES=true`. |
| `[RAW INBOUND FROM CHARGER]` / `[OCPP COMMAND OUTBOUND]` / `[CHARGER RESPONSE RECEIVED]` (non-Heartbeat full JSON) | [MessageRouterImpl.js](file:///d:/Node/JAKHAR_JS/migrated/src/ocpp/router/MessageRouterImpl.js#L359), [MessageRouterImpl.js](file:///d:/Node/JAKHAR_JS/migrated/src/ocpp/router/MessageRouterImpl.js#L492), [MessageRouterImpl.js](file:///d:/Node/JAKHAR_JS/migrated/src/ocpp/router/MessageRouterImpl.js#L574) | `~10+/min` active | ~150+ KB/hr+ | **Partial** | **Reduce & Move** | Full payloads inflate logs and risk leaking tags/tokens; move per charger to `chargers/<id>/frames.log` (compact 1-line summary by default; full payload only when `LOG_RAW_FRAMES=true`, `LOG_FRAMES_FOR` matches, or `CallError`/rejected). |
| WebSocket protocol `ping` / `pong` | [WebsocketNetworkConnection.js](file:///d:/Node/JAKHAR_JS/migrated/src/ocpp/transport/WebsocketNetworkConnection.js#L403-L415) | Per `pingInterval` (`60s`) | 0 B currently; ping timeouts unlogged (`ws.terminate()` silent on line 461!) | **Useful on Timeout** | **Move** | Keep ping/pong itself silent (counted in memory), but log pong timeout disconnects & close events to `chargers/<id>/connection.log` & `chargers/_faults.log`. |
| `[CRON] Running fail-safe auto-stop scan for active sessions...` | [CronJobsService.js](file:///d:/Node/JAKHAR_JS/migrated/src/common/cron/CronJobsService.js#L66) | `1.00–2.00/min` (every 60s) | ~6.5 KB/hr | **Noise** | **Reduce** | Prints unconditionally even when `0` active sessions exist. Emit to `cron/` only when work/error occurs, plus 1 hourly idle summary. |
| `[PAYMENT CRON] Found 0 pending top-ups, updated 0` / `[BOOKING PAYMENT CRON] Found 0 pending payments, updated 0` | [PayUFinanceService.js](file:///d:/Node/JAKHAR_JS/migrated/src/payments/services/PayUFinanceService.js#L565), [PayUFinanceService.js](file:///d:/Node/JAKHAR_JS/migrated/src/payments/services/PayUFinanceService.js#L1212) | `0.40/min` (every 5m) | ~2.5 KB/hr | **Noise** | **Reduce** | Always prints `Found 0 ... updated 0`. Log only when `pending > 0` or failure, plus hourly idle summary in `cron/`. |
| `this.logger.debug('[Reconcile] No stale bookings found.')` & OCPP `*_Module.js` `this._logger.debug(..., message)` | [CronJobsService.js](file:///d:/Node/JAKHAR_JS/migrated/src/common/cron/CronJobsService.js#L823), [TransactionsModule.js](file:///d:/Node/JAKHAR_JS/migrated/src/ocpp/transactions/TransactionsModule.js#L494) (+60 calls across modules) | `0–50/min` if debug enabled | Heavy multi-line JSON | **Noise / Mixed** | **Reduce / Gate** | Passes full nested `message` objects causing multi-line `JSON.stringify(..., null, 2)` explosions (`4,669` continuation lines in 1 day). Keep strictly `debug` and compact single-line. |
| `[START_TX_DEBUG] ===== OCPP 1.6 StartTransaction RECEIVED =====` / `[START_TX_DEBUG]` / `[STOP_TX_DEBUG]` | [TransactionsModule.js](file:///d:/Node/JAKHAR_JS/migrated/src/ocpp/transactions/TransactionsModule.js#L1811), [TransactionsModule.js](file:///d:/Node/JAKHAR_JS/migrated/src/ocpp/transactions/TransactionsModule.js#L1901), [TransactionsModule.js](file:///d:/Node/JAKHAR_JS/migrated/src/ocpp/transactions/TransactionsModule.js#L2027), [TransactionsModule.js](file:///d:/Node/JAKHAR_JS/migrated/src/ocpp/transactions/TransactionsModule.js#L2095) | Per 1.6 tx | ~2 KB/hr | **Debug Leftover** | **Drop / Demote** | Banner `=====` at `info` level is a debug leftover; replace with structured `charging/` & `chargers/<id>/transactions.log` lifecycle entry (`debug` for diagnostic leftovers). |
| `Has no configuration slots configured` | [authenticator.js](file:///d:/Node/JAKHAR_JS/migrated/src/ocpp/transport/authenticator.js#L231) | Per WS connection (`4` at startup/audit) | ~2 KB/hr | **Noise (repeated)** | **Reduce** | Emits uncontextualized `warn` (`Has no configuration slots configured <username>`). Deduplicate and lower to `debug` when profile=0/no auth required. |
| `WebhookDispatcher` error (`No ChargingStation found...`) | [WebhookDispatcher.js](file:///d:/Node/JAKHAR_JS/migrated/src/ocpp/router/WebhookDispatcher.js#L153) | Per OCPP message in audit | ~5 KB/hr | **Useful (Misrouted)** | **Move** | Keyword `webhook` in `classifyLog` routed OCPP webhook errors into `payment/` instead of `error/` / `chargers/`. |
| `[AUTH FAILURE] ... token=` / `email=` / `phone=` / `identifier=` | [authMiddleware.js](file:///d:/Node/JAKHAR_JS/migrated/src/common/middleware/authMiddleware.js#L228-L311), [LegacyPortalAuthService.js](file:///d:/Node/JAKHAR_JS/migrated/src/auth/services/LegacyPortalAuthService.js#L164-L366), [AdminDashboardAuthService.js](file:///d:/Node/JAKHAR_JS/migrated/src/admin/services/AdminDashboardAuthService.js#L355) | Per failed auth | Variable | **Useful (PII/Secret Leak)** | **Move & Redact** | Must move to `auth/` with central + caller redaction so `?token=`, raw `email`, and raw `phone` never appear in plaintext. |
| `Error` stack traces formatted as `JSON.stringify({ message, stack }, null, 2)` | [logger.js](file:///d:/Node/JAKHAR_JS/migrated/src/common/utils/logger.js#L16-L18) | Per error | **447 stack lines / day** | **Useful (Verbose)** | **Reduce & Move** | Spams multi-line escaped `\n` JSON into `charging/`/`system/`. Write single clean entry (one stack trace) to unified `error/` category. |
| `[AUTO-STOP-GRACE]`, `[OCPP]`, `[SAFE_MODE]`, startup/DB/AMQP/shutdown banners | [EvBookingChargingService.js](file:///d:/Node/JAKHAR_JS/migrated/src/ev-app/charging/EvBookingChargingService.js#L2472), [server.js](file:///d:/Node/JAKHAR_JS/migrated/src/server.js#L430) | Low | ~2 KB/hr | **Useful** | **Keep & Route** | Valuable operational events; route to proper domain folders (`charging/`, `integrations/`, `system/`, `chargers/<id>/`) while keeping grep prefixes (`[OCPP]`, `[AUTO-STOP-GRACE]`, `[SAFE_MODE]`, `[AUTH FAILURE]`, `[CRON]`). |

---

## 3. Specific Checklist Findings

1. **Health-check & polling hits:**
   - Verified `80` lines during 10-min idle (`40x` `/health/ready`, `40x` `/health/live`, plus `/docs*` and `OPTIONS`) printed via `[API HIT]` in `requestRewrite.js:6` directly into `system-*.log` and `stdout`.
2. **`[API HIT]` for every request (and scattered routing):**
   - `requestRewrite.js:6` logs `[API HIT] ${req.method} ${rawUrl}` before auth, body parsing, or routing. Because `classifyLog()` matches substrings globally across folders, `/data/admin/*`, `/data/auth/*`, `/health*` land in `system/`, `/ocpp/*` & `/data/ev/charging/*` land in `charging/`, and `/data/ev/payu/*` lands in `payment/`.
3. **Idle Cron spam (`found 0`):**
   - `CronJobsService.js:66`: `[CRON] Running fail-safe auto-stop scan for active sessions...` printed `20` times in 10 minutes (fired cleanly alongside `5s` / `60s` timers -> 2x/min or 1x/min depending on timer overlap) with `0` active sessions.
   - `PayUFinanceService.js:565,1212`: `[BOOKING PAYMENT CRON] Found 0 pending payments, updated 0` (`4x` in 10 min) and `[PAYMENT CRON] Found 0 pending top-ups, updated 0` (`3x` in 10 min) logged at `INFO` to `payment-*.log`.
4. **OCPP `ping`/`pong` & `Heartbeat` spam:**
   - Every `Heartbeat` emits a full `[RAW INBOUND FROM CHARGER] ... Action: Heartbeat | MsgId: <UUID> | Frame: {}` (~186 B/line) into `charger-logs-*.log`. With 3 test chargers at 30s interval this was `60` lines (`11.16 KB` / 10 min). WebSocket `ping`/`pong` (`WebsocketNetworkConnection.js:403-415`) produces zero spam today, **however pong-timeout termination (`ws.terminate()` at line 461) is completely unlogged**.
5. **Duplicate lines & cross-folder misrouting:**
   - Keyword-based `classifyLog()` (`logger.js:23-62`) misroutes OCPP `WebhookDispatcher` logs into `payment-*.log` (`4x` errors in `payment-2026-12-21.log`) and `[AUTH FAILURE] POST /v1/auth/...` into `system/` instead of `auth/`.
   - App errors with `"payment"` or `"charging"` in message text go to `payment/` or `charging/` instead of an `error/` category, AND global error handler (`errorHandler.js:18`) logs `Unhandled error` again at route layer after service-layer `logger.error(...)`.
   - `logger.js` writes synchronously with `fs.appendFileSync` on every call with zero size cap, zero compression, zero retention cleanup, and zero dedupe.
6. **Repeated identical errors:**
   - `charging-2026-12-21.log`: `47x` identical `[MonitoringModule] Failed handling message`, `47x` `[SmartChargingModule] OCPP 1.6 GetCompositeSchedule failed`, `45x` `Missing schedule in response`, `40x` `[CertificatesModule] Sign certificate failed`.
   - `system-2026-12-21.log`: `27x` identical `[ConfigurationModule] Failed sending call. No connection found for identifier: 1:CHG-A1`.
7. **Full request / response bodies & multi-line dumps:**
   - `formatArg()` (`logger.js:17-20`) uses `JSON.stringify(val, null, 2)`, expanding every object/Error argument across 5–40 lines (`4,669` non-timestamp continuation lines in `charging-2026-12-21.log`).
   - `MessageRouterImpl.js:359,492,574` logs full unredacted OCPP `Payload:` / `Frame:` / `Response Payload:` JSON at `INFO` level for every message.
8. **Debug leftovers:**
   - `TransactionsModule.js:1811,1901,2027,2095`: `[START_TX_DEBUG] ===== OCPP 1.6 StartTransaction RECEIVED =====`, `[START_TX_DEBUG]`, `[STOP_TX_DEBUG]`.
   - 60+ `this._logger.debug(..., message)` calls across OCPP modules pass full raw OCPP message objects.
   - 11 direct `console.error`/`console.warn`/`console.info` calls bypass `AppLogger` in `sms.js`, `email.js`, `authV1Helpers.js`, `safeMode.js`, `defineConfig.js`, and `server.js`.
9. **Stack traces printed multi-line / twice:**
   - `logger.js:17` dumps `{ message, stack }` via `JSON.stringify(..., null, 2)` inline inside log files (`447` stack lines in `charging-2026-12-21.log`).
   - Callers such as `TransactionsModule.js`, `MessageRouterImpl.js`, and `errorHandler.js` log caught errors inside inner catch blocks and rethrow to outer catch blocks (`WebhookDispatcher` / `globalErrorHandler`), emitting redundant error + stack entries.
10. **Secrets & PII leaks found in code + live run:**
    - **RAW JWT leaked to log file & console:** Verified live in `system-2026-12-22.log`: `[API HIT] GET /data/ev/stations/filter?token=eyJhbGciOiJIUzI1NiJ9.LEAKED_QUERY_TOKEN.SIG` (also leaked on any `?token=` failure in `authMiddleware.js:228,239,254,273,311`).
    - **Unmasked email PII** logged in `AdminDashboardAuthService.js:355,367,508`, `LegacyPortalAuthService.js:164,176,181,187`, `PortalCrmSupportService.js:397`, `OtpService.js:214`, `email.js:73,99`.
    - **Unmasked phone PII** logged in `LegacyPortalAuthService.js:362,366` and `LegacyEvAuthService.js:190` (`identifier=${emailOrPhone}`).
    - **Logger has ZERO built-in central redaction**: any object/string containing `token`, `authorization`, `otp`, `password`, `salt`, `hash`, `card`, or `accountNumber` passed to `logger.*` is serialized verbatim to disk.
