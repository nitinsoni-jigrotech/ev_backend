# Phase 10 Step 2 — Structured Logger Architecture & Design

**Date:** 2026-12-22  
**Branch:** `migration/nodejs-express`  
**Target Implementation:** [src/common/utils/logger.js](file:///d:/Node/JAKHAR_JS/migrated/src/common/utils/logger.js) + domain integrations (Step 3) + CLI inspection tools (Step 4).

---

## 1. Design Goals & Non-Regression Guarantees

1. **Zero behavioral drift:** No changes to HTTP routes, payloads, status codes, middleware order, OCPP call/response frames, or business transactions.
2. **Non-blocking & fault-tolerant:** Async buffered file appends with backpressure bounds (`LOG_BUFFER_MAX`); logging never throws or stalls event-loop/request handling. On `EACCES`/`ENOSPC`/unwritable `LOG_DIR`, emits one console warning and degrades cleanly to console-only mode.
3. **Zero PII & secret leaks:** Central redaction pipeline inside the logger catches tokens, JWTs, API keys, OTPs, passwords, PayU salts/hashes, cards, bank accounts, Authorization/Cookie headers, query `?token=`, and masks phones/emails regardless of caller.
4. **Backward-compatible grep tokens & `SAFE_MODE`:** Preserves `[OCPP]`, `[AUTO-STOP-GRACE]`, `[AUTH FAILURE]`, `[CRON]`, and exact `[SAFE_MODE] would send ...` lines required by ops workflows and automated tests.

---

## 2. Log Format, Context Propagation & Levels

### A. Line Format (`LOG_FORMAT=text` | `json`)
- **Human-readable (`text`, default locally):**
  ```text
  [2026-12-22T12:20:01.123Z] [INFO] [charging] [req=req-9f12a userId=USR-1 stationId=ST-1 chargerId=CP001 bookingId=BK-9 txId=42] Session started
  ```
- **JSON (`LOG_FORMAT=json`, or `DEPLOYMENT_TARGET=cloud` when `LOG_FORMAT` unset):**
  Single-line NDJSON object containing:
  `{ time, level, category, logger, reqId, userId, stationId, chargerId, bookingId, transactionId, message, meta?, stack? }`
- **Single-line rule:** Non-error objects serialize compactly on **one line** (bounded depth/size; no `JSON.stringify(obj, null, 2)` multi-line dumps). Stack traces appear **only** once in `error/` (or fatal charger errors) instead of multi-line escaped JSON blobs across operational logs.

### B. Correlation & Context (`AsyncLocalStorage`)
- Export `logContextStorage` and `runWithLogContext(ctx, fn)` / `updateLogContext(patch)` / `getLogContext()` from `logger.js`.
- Middleware binds `{ requestId: req.headers['x-request-id'] || randomUUID() }` at request ingress and enriches `{ userId }` after JWT verification, propagating automatically across async services, DB calls, and error handlers.
- OCPP WS/router and booking/transaction handlers bind `{ correlationId, chargerId, stationId, bookingId, transactionId }` per frame/operation.

### C. Levels & Env Configuration
| Env Variable | Default | Description |
|---|---|---|
| `LOG_LEVEL` | `info` | Minimum level (`error`, `warn`, `info`, `debug`). `debug` only enabled when explicitly requested. |
| `LOG_LEVEL_<CAT>` | *(inherits `LOG_LEVEL`)* | Per-category override: `LOG_LEVEL_SYSTEM`, `LOG_LEVEL_ERROR`, `LOG_LEVEL_HTTP`, `LOG_LEVEL_AUTH`, `LOG_LEVEL_CHARGING`, `LOG_LEVEL_PAYMENT`, `LOG_LEVEL_WALLET`, `LOG_LEVEL_CRON`, `LOG_LEVEL_INTEGRATIONS`, `LOG_LEVEL_AUDIT`, `LOG_LEVEL_OCPP`. |
| `LOG_FORMAT` | `text` (`json` if cloud) | `text` or `json` output format. |
| `LOG_DIR` | `./logs` | Base directory for rotated category & per-charger logs. |
| `LOG_RETENTION_DAYS` | `14` | Auto-purge `.log` / `.log.gz` files older than N days on startup & daily rotation. |
| `LOG_MAX_SIZE_MB` | `25` | Rotate active file when exceeding N MB (`<file>.1.log` -> gzip if `LOG_COMPRESS=true`). |
| `LOG_COMPRESS` | `true` | Gzip rotated and previous-day `.log` files into `.log.gz` asynchronously. |
| `LOG_RAW_FRAMES` | `false` | When `true`, write full OCPP payloads to `chargers/<id>/frames.log`. |
| `LOG_FRAMES_FOR` | `""` | Comma-separated charger IDs (e.g. `CP001,CP002`) allowed full payloads while global `LOG_RAW_FRAMES=false`. |
| `LOG_SLOW_MS` | `1000` | Latency threshold (ms) above which `http/` also emits a `WARN` slow-request line. |
| `LOG_DEDUPE_WINDOW_SEC` | `60` | Window for collapsing identical consecutive lines and repeated identical charger faults. |
| `LOG_MAX_CHARGER_DIRS` | `1000` | Cap on unique `chargers/<id>` directories created on disk (prevents unbounded folder creation from unknown IDs). |
| `LOG_BUFFER_MAX` | `5000` | Max queued lines in async writer; drops oldest `debug` lines under backpressure. |

---

## 3. Target Folder Layout & Legacy Mapping

```text
<LOG_DIR>/
├── system/system-YYYY-MM-DD.log                 # startup, shutdown, config, health state changes, DB/AMQP/cache
├── error/error-YYYY-MM-DD.log                   # every ERROR/FATAL + unhandledRejection/uncaughtException (single stack trace + source category + reqId)
├── http/http-YYYY-MM-DD.log                     # access log on res.finish (skips /health*, /docs*, static /uploads, OPTIONS; slow > LOG_SLOW_MS -> WARN)
├── auth/auth-YYYY-MM-DD.log                     # login, OTP req/verify, MPIN, refresh, logout, brute-force/rate-limit, RBAC denies
├── charging/charging-YYYY-MM-DD.log             # booking -> start, set-limit, pause, resume, stop, finalize, refund, overshoot, auto-stop, grace timers
├── payment/payment-YYYY-MM-DD.log               # PayU/JigroPay initiate, redirect, webhook (valid/tampered/replayed), verify, topup, refund, settlement
├── wallet/wallet-YYYY-MM-DD.log                 # every wallet debit & credit (before/after balance, delta, reason, referenceId)
├── cron/cron-YYYY-MM-DD.log                     # 1 line per cron run ONLY on work/failure (found N, updated M); 1 hourly idle summary
├── integrations/integrations-YYYY-MM-DD.log     # SMS, email, FCM, Google Maps, S3 calls (outcome, latency, error) + [SAFE_MODE]
├── audit/audit-YYYY-MM-DD.log                   # admin, superadmin, station-owner & technician write mutations (actor, action, targetId, diff summary)
└── chargers/
    ├── _faults.log                              # combined fault & alarm feed across all chargers (daily rotated)
    └── <sanitizedOcppConnectionName>/           # per-charger folder (path-traversal sanitized, capped by LOG_MAX_CHARGER_DIRS)
        ├── connection-YYYY-MM-DD.log            # connect, close(code,reason), reconnect, WS auth failure, subprotocol, pong timeout, remote IP
        ├── frames-YYYY-MM-DD.log                # compact 1-line summary per Call (action, result, latency); full payload ONLY if LOG_RAW_FRAMES=true, LOG_FRAMES_FOR match, or CallError/rejected
        ├── faults-YYYY-MM-DD.log                # charger faults & alarms with severity, code, component/connector, repeated xN dedupe
        ├── transactions-YYYY-MM-DD.log          # tx start, stop, meter summary, energy kWh, cost, stopReason
        └── commands-YYYY-MM-DD.log              # outbound commands from API/admin/owner/ev-app (actor, action, result, latency, timeout/reject reason)
```

### Legacy 4-Folder Mapping
- `system/` -> `system/` *(preserved)* + split `error/`, `http/`, `auth/`, `cron/`, `integrations/`, `audit/`
- `charging/` -> `charging/` *(preserved)* + per-charger `chargers/<id>/transactions-YYYY-MM-DD.log`
- `payment/` -> `payment/` *(preserved)* + explicit `wallet/` ledger log (`WebhookDispatcher` OCPP errors moved out to `error/` & `chargers/`)
- `charger-logs/` -> **replaced by** `chargers/<ocppConnectionName>/{connection,frames,faults,transactions,commands}-YYYY-MM-DD.log` + `chargers/_faults.log` *(optional `LOG_LEGACY_COMPAT=true` can mirror to `charger-logs/` when explicitly opted in; off by default to guarantee zero duplicate writes)*.

---

## 4. Rotation, Compression, Retention & Async Buffer

1. **Active daily file:** `<dir>/<stream>-YYYY-MM-DD.log` (or `chargers/_faults.log` / `_faults-YYYY-MM-DD.log`; `_faults.log` kept at top level for instant `tail` and rotated when > `LOG_MAX_SIZE_MB` or on date rollover).
2. **Size-cap rotation:** Track byte counts per active file handle; when `bytes + chunk.length > LOG_MAX_SIZE_MB * 1024 * 1024`, rename active file to `<base>.<seq>.log` (creating fresh file) and enqueue gzip if `LOG_COMPRESS=true`.
3. **Async buffered writer:** Writes enqueue into an in-memory bounded ring/array flushed on `setImmediate` / sequential stream worker using `fs.promises.appendFile` / `WriteStream`. Calls never await disk I/O. If queue hits `LOG_BUFFER_MAX`, drop oldest `debug` entries first (incrementing dropped counter), then oldest `info`, preserving `warn`/`error`/`fault`.
4. **Error fallback:** On disk error (`EACCES`, `EROFS`, `ENOSPC`), disable file transport automatically until writable check recovers, emit one `WARN` to `stderr`, and continue serving requests safely.
5. **Retention & gzip:** Runs once non-blocking after startup and on daily midnight rollover (plus on-demand via `npm run logs:cleanup`): gzips previous-day `.log` files if `LOG_COMPRESS=true` and deletes `.log` / `.log.gz` files older than `LOG_RETENTION_DAYS`.

---

## 5. Redaction & PII Masking Engine

Applied centrally to **every** log message, template metadata, HTTP URL/query, and OCPP/HTTP object before formatting:
1. **Query string secrets:** Scrub `?token=...`, `access_token=...`, `refreshToken=...`, `code=...`, `key=...`, `salt=...`, `hash=...`, `password=...`, `otp=...`, `sig=...` -> `<redacted>`.
2. **Headers & bearer tokens:** Mask `Authorization: Bearer ...`, `Cookie`, `Set-Cookie`, raw JWTs matching `eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*` -> `eyJ...<redacted>`.
3. **Sensitive keys inside objects / JSON strings:** Case-insensitive match on `password`, `passwordHash`, `mpin`, `mpinHash`, `otp`, `otpCode`, `token`, `accessToken`, `refreshToken`, `idToken`, `tempToken`, `secret`, `apiKey`, `apikey`, `salt`, `merchantSalt`, `secretKey`, `hash`, `cardNumber`, `cvv`, `accountNumber`, `bankAccount`, `ifsc` -> `[REDACTED]` (preserving safe last-4/prefix only when using explicit `maskToken`).
4. **Card / Bank / Phone / Email patterns in free text:**
   - Email strings -> `a***@domain.com`
   - 10–13 digit phone numbers in auth/user/SMS strings (`phone=...`, `mobile=...`, `to=...`) -> `98******10`
   - Credit/debit card PAN patterns (13–19 digits with card context) & 128-hex PayU SHA512 hashes -> `[REDACTED_HASH]` / `****1234`

---

## 6. Deduplication, Rate Limiting & Heartbeat Suppression

- **Consecutive & windowed deduper (`LOG_DEDUPE_WINDOW_SEC`):** Key = `(category, level, normalizedSignature)`. Identical repeated lines within the window are suppressed and flushed cleanly when the window closes or a different line arrives:
  `Has no configuration slots configured (repeated 4 times in 12s)`
- **Fault deduper:** `faults.log` and `chargers/_faults.log` track `(chargerId, faultCode, connectorId, component)` first-seen vs repeated counts within `LOG_DEDUPE_WINDOW_SEC`, logging `status=first_seen` on initial hit and `status=repeated xN` on window summary.
- **Heartbeat & ping/pong counters:** Per-charger in-memory counters track heartbeat frequency & timestamps; normal `Heartbeat` `Call`/`CallResult` and WS `ping`/`pong` are **never** logged per event unless `LOG_RAW_FRAMES=true`, `LOG_FRAMES_FOR` matches, or `LOG_LEVEL_OCPP=debug`. Only pong-timeout disconnects or anomalous silent gaps are logged.
- **Cron quiet mode:** Periodic cron jobs emit **zero** lines when `found === 0 && updated === 0 && errors === 0`. An hourly idle heartbeat summary is written once per hour per idle job (`[CRON] hourly idle summary: failSafe=60 runs (0 stopped), paymentReconcile=12 runs (0 updated)`).

---

## 7. Fault Detection Rules (`chargers/<id>/faults.log` + `chargers/_faults.log` + `error/`)

Triggered cleanly from OCPP handlers, router, transport, and EV session handlers without altering OCPP protocol responses:
1. OCPP 1.6 `StatusNotification` with `errorCode !== 'NoError'` or `status IN ('Faulted', 'Unavailable')`
2. OCPP 2.x `NotifyEvent` with faulted/alarm/alert event data or `Trigger` state
3. OCPP `SecurityEventNotification` (any severity)
4. Inbound `CallError` from charger or validation/schema rejection (`OCPP SCHEMA FAILED`, rejected `CallResult`)
5. Outbound command timeout or offline/rejected send failure
6. Charger disconnect/offline while transaction or active EV booking is ongoing (`unexpected_disconnect_during_tx`, `offline_during_active_session`)
7. Pong timeout termination on WS socket
8. MeterValue anomalies: negative energy/power, meter reset (`current < previous`), abnormal energy jump (`> threshold kWh` in single interval), or stuck meter across multiple consecutive active intervals
9. Repeated `BootNotification` reboot loop (`>= 3` boots from same charger within 5 minutes)
10. `FirmwareStatusNotification` / `DiagnosticsStatusNotification` / `LogStatusNotification` failure statuses (`InstallationFailed`, `DownloadFailed`, `UploadFailed`, `InvalidSignature`, `Rejected`)
11. Certificate errors (`SignCertificate` / `InstallCertificate` / `DeleteCertificate` / TLS/mTLS failure)
12. Tariff or session `CostCalculator` failures
13. Repeated `Authorize` / `StartTransaction` rejections (`Invalid`, `Blocked`, `Expired`, `ConcurrentTx`)
