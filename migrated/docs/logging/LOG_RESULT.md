# Phase 10 Step 5 — Logging Overhaul Verification & Result Report

**Date:** 2026-12-23  
**Branch:** `migration/nodejs-express`  
**Audit Baseline (`Step 1`):** Disposable clone `jakhar_audit_log_559802` (`step1_audit_metrics.json`, `9.6s` active + `10m 01.6s` idle)  
**Post-Overhaul Re-Audit (`Step 5`):** Identical workload on disposable clone `jakhar_reaudit_log_690690` (`step5_audit_metrics.json`, `13.2s` active + `10m 05.8s` idle)

---

## 1. Before vs. After Volume Comparison (Exact Measured Workload)

Workload exercised in both runs: startup & OCPP WS `1.6` (`CP001`), `2.0.1` (`CHG-A1`), `2.1` (`ST-NEW-108`) connections, `/health` + `/health/ready` + `/health/live` polling every `15s` (`80+` idle probes), `/docs/`, public & authenticated HTTP API calls, `?token=<JWT>` query parameter request, auth failures (`401` + `400` Zod/AJV), admin wallet adjustment, PayU top-up initiation + tampered webhook, OCPP commands (`GetConfiguration`, `GetVariables`, offline `ClearCache`), simulated charger fault (`OverCurrentFailure`), full `1.6` charging start -> `MeterValues` -> stop -> invoice lifecycle, charger `Heartbeat` every `30s` (`60` beats during 10-min idle), and `60s`/`5m` cron ticks.

### A. 10-Minute Idle Window (`~602–606s`, 3 Connected Chargers + 15s Health Probes + Crons)

| Metric | Before (Step 1) | After (Step 5) | Delta |
|---|---:|---:|---:|
| Idle log lines | `168` (`100` `system`, `60` `charger-logs`, `8` `payment`) | **`1`** (`cron` real pending item `found=1`) | **-99.4%** |
| Idle bytes written | `20,564 B` (`20.08 KB`) | **`113 B` (`0.11 KB`)** | **-99.45%** |
| Extrapolated idle rate (3 chargers) | `120.2 KB/hr` | **`0.66 KB/hr`** | **-99.5%** |
| Extrapolated idle rate at 100 chargers | **>2.2 MB/hr** (`~12,000` lines/hr) | **`~0 KB/hr` pure idle noise** *(1 hourly cron idle summary/hr when completely idle)* | **-99.9%+** |
| Idle `/health*` `[API HIT]` lines | `80` (`40` `/health/ready`, `40` `/health/live`) | **`0`** *(1 startup `[HEALTH] readiness state changed -> pass` line only)* | **-100%** |
| Idle OCPP `Heartbeat` frame lines | `60` (`20 x 3` chargers) | **`0`** *(counted in memory; suppressed unless debug/`LOG_RAW_FRAMES`)* | **-100%** |
| Idle cron `found 0` lines | `27` (`20` fail-safe + `4` booking + `3` top-up) | **`0`** | **-100%** |

### B. Full Session Total (`Active Burst + 10-Min Idle + Clean Shutdown`)

| Metric | Before (Step 1) | After (Step 5) | Delta |
|---|---:|---:|---:|
| Total session lines | `250` (`82` active + `168` idle) | **`96`** (`93` active + `1` idle + `2` close) | **-61.6%** |
| Total session bytes | `32,426 B` (`31.67 KB`) | **`16,374 B` (`15.99 KB`)** | **-49.5%** |
| Console `stdout` / `stderr` lines | `226 stdout` / `18 stderr` | **`81 stdout` / `16 stderr`** | **-64.2% stdout** |
| `[API HIT]` spam lines | `105` | **`0`** | **-100%** |
| Full raw OCPP frame dumps (`LOG_RAW_FRAMES=false`) | `76` | **`0`** *(1-line compact `[INBOUND]`/`[OUTBOUND]` summaries instead)* | **-100%** |
| Raw JWTs leaked in query logs | `1` (`token=eyJ...` verbatim) | **`0`** | **-100%** |

---

## 2. Per-Category Breakdown & New Files Created (`Step 5`)

In the controlled re-audit (`13.2s` active burst + `10m 05.8s` idle + graceful close), **`23` structured files** were created cleanly across all `11` categories and per-charger subdirectories:

| File (`<LOG_DIR>/...`) | Lines | Bytes | Rate over Total Window (`/hr`) | Notes |
|---|---:|---:|---:|---|
| `chargers/CP001/frames-2026-12-23.log` | 12 | 1,865 | 10.58 KB/hr | Compact 1-line Call/CallResult summaries (`0` raw Heartbeats) |
| `chargers/CP001/commands-2026-12-23.log` | 3 | 536 | 3.04 KB/hr | `GetConfiguration`, `RemoteStartTransaction`, `RemoteStopTransaction` |
| `chargers/CP001/connection-2026-12-23.log` | 4 | 530 | 3.01 KB/hr | Connect (with `remoteIp`), close `1006`, BootNotification, close `1000` |
| `chargers/CP001/transactions-2026-12-23.log` | 2 | 273 | 1.55 KB/hr | `StartTransaction(1.6)` + `StopTransaction(1.6)` kWh & stop reason |
| `chargers/CP001/faults-2026-12-23.log` | 1 | 244 | 1.38 KB/hr | `OverCurrentFailure` on connector 2 |
| `chargers/CHG-A1/{connection,frames,commands}-2026-12-23.log` | 7 | 1,059 | 6.01 KB/hr | 2.0.1 connect, BootNotification, `GetVariables` |
| `chargers/OFFLINE_CHARGER_AUDIT/{commands,faults}-2026-12-23.log` | 2 | 653 | 3.71 KB/hr | Failed outbound `ClearCache` (`COMMAND_REJECTED`) attributed to `SA_001` |
| `chargers/ST-NEW-108/{connection,frames}-2026-12-23.log` | 3 | 459 | 2.60 KB/hr | 2.1 connect + BootNotification |
| `chargers/_faults.log` | 2 | 590 | 3.35 KB/hr | Fleet-wide combined fault feed |
| `http/http-2026-12-23.log` | 17 | 3,156 | 17.91 KB/hr | Status + latency + `userId` (`0` `/health*`, `0` `/docs*`, `?token=` stripped) |
| `charging/charging-2026-12-23.log` | 10 | 1,817 | 10.31 KB/hr | `[OCPP AMQP]`, `[AUTO-STOP-GRACE]`, `[CHARGING]` booking/start/stop |
| `payment/payment-2026-12-23.log` | 9 | 1,493 | 8.47 KB/hr | PayU startup checks, top-up initiate, tampered webhook, invoice generated |
| `auth/auth-2026-12-23.log` | 6 | 1,086 | 6.16 KB/hr | `[AUTH ENV]` diagnostics & `[AUTH FAILURE]` 401/400 events |
| `system/system-2026-12-23.log` | 11 | 979 | 5.56 KB/hr | DB pool, WS ports, module init, `[HEALTH]` transition, startup self-heal |
| `wallet/wallet-2026-12-23.log` | 2 | 613 | 3.48 KB/hr | Wallet debit/credit with `before`, `after`, `reason`, `ref` |
| `integrations/integrations-2026-12-23.log` | 2 | 340 | 1.93 KB/hr | `[SAFE_MODE] would send FCM push` with masked target ID |
| `audit/audit-2026-12-23.log` | 1 | 312 | 1.77 KB/hr | `[AUDIT] actor=SA_001 action="adjust_wallet_balance"` with before/after diff |
| `error/error-2026-12-23.log` | 1 | 256 | 1.45 KB/hr | Centralized copy of `error`-level charger fault (`[src=faults]`) |
| `cron/cron-2026-12-23.log` | 1 | 113 | 0.64 KB/hr | Only genuine pending work (`found=1`); `0` empty cron spam lines |
| **Total (23 files)** | **96** | **16,374** | **92.95 KB/hr** | *(Legacy flat `charger-logs/` removed by default)* |

---

## 3. Sample Log Lines Captured Live (Every Category)

```text
[system]       [2026-12-23T05:28:25.229Z] [INFO] [system] PostgreSQL pool connected to "jakhar_reaudit_log_690690" at 127.0.0.1:5434
[error]        [2026-12-23T05:28:31.830Z] [ERROR] [error] [chargerId=CP001] [src=faults] [FAULT] charger=CP001 severity=error code=OverCurrentFailure component=Connector connector=2 status=first_seen status=Faulted errorCode=OverCurrentFailure info=Audit simulated fault
[http]         [2026-12-23T05:28:28.089Z] [INFO] [http] [req=9dc97f00-bdf0-4fc9-851f-3057b12f5af1] GET /data/ev/stations/filter status=200 latency=67.8ms userId=anon
[auth]         [2026-12-23T05:28:28.102Z] [WARN] [auth] [req=d412d98d-34d2-4c81-9503-fbf3b6eaf722] [AUTH FAILURE] GET /api/admin/dashboard/stats status=401 reason=invalid token ip=127.0.0.1
[charging]     [2026-12-23T05:28:32.189Z] [INFO] [charging] [req=81af299a-3786-4337-9c61-ec9cd5cdd6a8 userId=ca300ed9-cd5f-4e72-977a-cd95592671b9 stationId=STN-200FT-BYPASS chargerId=CP001 bookingId=7f7b5f77-e2bc-4389-b130-c15fa6b5ad89] [CHARGING] Booking created booking=7f7b5f77-e2bc-4389-b130-c15fa6b5ad89 station=STN-200FT-BYPASS charger=CP001 reserved=₹200.00
[payment]      [2026-12-23T05:28:28.371Z] [WARN] [payment] [req=944af8ac-6f81-4f0b-8bd0-725e5d93b1b8] [PayU Webhook] Callback checksum missing or invalid (tampered) txnid=AUDI...XN-1
[wallet]       [2026-12-23T05:28:28.301Z] [INFO] [wallet] [req=5801b7f4-b890-4281-80ad-d83d4da1aa4a userId=ca300ed9-cd5f-4e72-977a-cd95592671b9] [WALLET] DEBIT userId=ca300ed9-cd5f-4e72-977a-cd95592671b9 amount=₹50.00 before=₹5000.00 after=₹4950.00 reason="Admin wallet adjust (Recharge)" ref=WTX-1798003708272
[cron]         [2026-12-23T05:38:28.931Z] [INFO] [cron] [CRON] job=payment_topup_reconcile found=1 updated=0 success=0 failed=0
[integrations] [2026-12-23T05:28:32.369Z] [INFO] [integrations] [req=2760254b-4e47-4f9d-b690-068f101ddf97 userId=ca300ed9-cd5f-4e72-977a-cd95592671b9] [SAFE_MODE] would send FCM push to ca30...71b9 (title=Charging Started Alert)
[audit]        [2026-12-23T05:28:28.305Z] [INFO] [audit] [req=5801b7f4-b890-4281-80ad-d83d4da1aa4a userId=SA_001] [AUDIT] actor=SA_001 role=SUPER_ADMIN action="adjust_wallet_balance" target=ca300ed9-cd5f-4e72-977a-cd95592671b9 status=200 before={"walletBalance":5000} after={"walletBalance":4950,"type":"Recharge","amount":50}
[chargers/_faults]     [2026-12-23T05:28:31.830Z] [ERROR] [faults] [chargerId=CP001] [FAULT] charger=CP001 severity=error code=OverCurrentFailure component=Connector connector=2 status=first_seen status=Faulted errorCode=OverCurrentFailure info=Audit simulated fault
[chargers/connection]  [2026-12-23T05:28:28.521Z] [INFO] [chargers] [chargerId=CP001] Successfully connected new charging station 1:CP001 (ocpp1.6) remoteIp=127.0.0.1
[chargers/frames]      [2026-12-23T05:28:32.483Z] [INFO] [chargers] [chargerId=CP001] [INBOUND] Call action=MeterValues msgId=4059627c-dae5-4f3b-bd7d-3d489155f904
[chargers/faults]      [2026-12-23T05:28:32.082Z] [WARN] [faults] [req=689d8346-fa05-4967-af31-6cf2d579a6bb userId=SA_001 chargerId=OFFLINE_CHARGER_AUDIT] [FAULT] charger=OFFLINE_CHARGER_AUDIT severity=warn code=COMMAND_REJECTED component=ClearCache status=first_seen Outbound ClearCache result=Failed reason=No connection found for identifier: 1:OFFLINE_CHARGER_AUDIT
[chargers/transactions][2026-12-23T05:28:32.795Z] [INFO] [chargers] [chargerId=CP001] StopTransaction(1.6) txId=10 totalKwh=0.500 meterStop=1500 reason=Remote
[chargers/commands]    [2026-12-23T05:28:32.082Z] [WARN] [chargers] [req=689d8346-fa05-4967-af31-6cf2d579a6bb userId=SA_001 chargerId=OFFLINE_CHARGER_AUDIT] [CMD] who=SA_001 action=ClearCache msgId=ab71c66a-80f1-4996-b134-c9bacb70291c result=Failed latency=0ms reason="No connection found for identifier: 1:OFFLINE_CHARGER_AUDIT"
```

---

## 4. Lines & Leaks Removed vs. Any Leftover Noise

### Removed Noise & Leaks (`0` Occurrences Remaining)
1. **Health & Docs polling spam:** `-84` idle `/health/*` lines & `-4` active `/health` / `/docs` hits (`0` remaining in HTTP logs).
2. **`[API HIT]` pre-routing noise & raw `?token=<JWT>` URL leaks:** `-105` lines removed (`http/` logs clean pathname without secret query params).
3. **30s `Heartbeat` & WS ping/pong spam:** `-60` lines in 10-min idle (`~12,000` lines/hr eliminated at 100 chargers).
4. **Idle cron `found 0` spam:** `-27` lines removed across fail-safe auto-stop & PayU crons (`cron/` now emits only on non-zero work/errors or hourly idle summary).
5. **Debug leftovers & multi-line JSON/stack dumps:** Removed `[START_TX_DEBUG]`/`[STOP_TX_DEBUG]` banners and 2-space pretty `JSON.stringify` dumps (`4,669` continuation lines + `447` duplicated stack lines in historical `2026-12-21` logs eliminated).
6. **Direct `console.*` calls & cross-domain misrouting:** Fixed `WebhookDispatcher` misrouting OCPP errors into `payment/`, isolated `auth/` PII-masked logs, separated `wallet/` & `audit/`, and verified `npm run logs:stats`, `npm run logs:faults -- --since 24h`, `npm run logs:errors -- --since 24h`, and `npm run logs:charger -- CP001` against the captured directory.

### Minor Remaining Startup Items (Expected / Low-Noise)
- **Module boot timers (`8x Initialized in <ms>...` across `system/` & `charging/`):** Emits once per process startup; zero impact during steady-state idle.
- **`[PayU] <URL> port mismatch` (`5x` lines in `payment/`):** Fires once at boot when HTTP port overrides `.env` callback URLs (as in multi-port local testing), providing useful configuration feedback with zero steady-state noise.

---

## 5. Automated Logging Test Suites Added (`Step 3a–Step 5`)

- [tests/logging-core.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/logging-core.test.js): Central redaction (JWTs, OTPs, passwords, PayU hashes/salts, phone & email masking), window dedupe, size-cap rotation + gzip compression + retention cleanup, bounded backpressure buffer, unwritable `LOG_DIR` console fallback, `text` vs `json` formatting.
- [tests/logging-http-auth.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/logging-http-auth.test.js): `http/` request logging, `/health*`/`/docs*`/`OPTIONS` skipping, `?token=` stripping, `LOG_SLOW_MS` warning, `auth/` failure/PII masking, centralized `error/` stack capture.
- [tests/logging-domains.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/logging-domains.test.js): `charging/`, `payment/`, `wallet/` ledger transitions, `cron/` idle suppression + hourly idle summary, `integrations/` `[SAFE_MODE]`, `audit/` diff capture.
- [tests/logging-chargers-faults.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/logging-chargers-faults.test.js): Per-charger directory sanitization (`../` traversal blocked), `LOG_MAX_CHARGER_DIRS` cap, `LOG_RAW_FRAMES` / `LOG_FRAMES_FOR` frame gating, Heartbeat suppression, actor-attributed `commands.log` (`ADM-401`, `OWN-202`, `EV-909`), and all 13 fault detection triggers via OCPP 1.6 / 2.0.1 / 2.1 simulators.
- [tests/logging-tools.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/logging-tools.test.js): `logs:tail`, `logs:charger` (`--date`, `--faults`, `--frames`), `logs:faults`, `logs:errors`, `logs:cleanup`, `logs:stats`.
