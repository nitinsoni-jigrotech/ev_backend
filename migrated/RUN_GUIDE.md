# EV Charging Backend — Local Run Guide (`migrated/`)

Is guide mein simple Hinglish mein step-by-step bataya gaya hai ki naye migrated backend (`Node.js ESM + Express 4 + PostgreSQL`) ko bina Docker ke apne Windows/Linux machine par kaise setup, start, verify, aur cleanly stop karna hai.

> **Important:** Yeh setup env-configured database (`DB_NAME`, default `ev_cms`, current local `.env` mein `jakhar_ev_new`) aur Isolated RabbitMQ vhost (`AMQP_URL`) par chalta hai. Purana `citrine` DB aur `apps/Server/` code kabhi touch nahi hota.
> **Domain Layout:** Code `src/` ke andar domain folders mein organized hai (`common`, `ocpp`, `auth`, `ev-app`, `payments`, `admin`, `superadmin`, `station-owner`, `technician`, `station-screen`, `crm`), aur `src/common/config/brandConfig.js` saari brand settings (`BRAND_*` env + DB `SystemSettings` fallback) manage karta hai.

---

## 1. Prerequisites (Kya-Kya Install Hona Chahiye)

Start karne se pehle check karein ki aapke system par yeh services installed aur running hain:

- **Node.js (>= 20 LTS, Node 24+ recommended):**
  ```powershell
  node -v
  npm -v
  ```
- **PostgreSQL 16+ with PostGIS 3.5+:**
  - Windows par `C:\Program Files\PostgreSQL\16\bin` aapke `PATH` mein hona chahiye taaki `psql` aur `pg_dump` chal sakein.
  - Check service: `Get-Service postgresql*` (status `Running` hona chahiye).
- **RabbitMQ 3.12+:**
  - AMQP port `5672` aur Management UI `http://127.0.0.1:15672` running hona chahiye.
- **Redis 7+ *(Optional)*:**
  - Local `.env` mein `REDIS_HOST` aur `REDIS_URL` blank hain, toh server bina Redis ke automatically in-memory `MemoryCache` use karega.
- **PM2 *(Optional)*:**
  - Agar background daemon ki tarah chalana ho: `npm install -g pm2`.

---

## 2. First-Time Setup (Pehli Baar Kaise Ready Karein)

1. Naye folder mein jaayein aur dependencies check karein (agar `node_modules` missing ho toh `npm install` chalayein):
   ```powershell
   cd d:\Node\JAKHAR_JS\migrated
   npm install
   ```
2. Check karein ki [`.env`](file:///d:/Node/JAKHAR_JS/migrated/.env) file maujood hai (`DB_NAME=jakhar_ev_new`; default `.env.example` ports `8080`/`8081`/`8082` hain, aur current local `.env` mein custom override `PORT=9080`, `WS_PORT_0=9081`, `WS_PORT_1=9082`, `OCPI_PORT=9085`, `WS_PORT_2=9443`, `WS_PORT_3=9444` set hain).
   - Local testing ke liye `.env` pehle se configured hai.
   - Staging/Production par jaane se pehle [MISSING_CONFIG.md](file:///d:/Node/JAKHAR_JS/migrated/MISSING_CONFIG.md) dekh kar placeholder secrets (`JWT_SECRET`, `OTP_HMAC_SECRET`, `AUTH_V1_OTP_PEPPER`, `DB_PASS`, PayU Payout keys, etc.) replace karein.
3. Setup script chalayein:
   ```powershell
   npm run setup
   ```
   **`npm run setup` ([infra/scripts/setup.js](file:///d:/Node/JAKHAR_JS/migrated/infra/scripts/setup.js)) kya karta hai?**
   - `logs/` (categorized structured folders: `system/`, `error/`, `http/`, `auth/`, `charging/`, `payment/`, `wallet/`, `cron/`, `integrations/`, `audit/`, and `chargers/<id>/`), `uploads/`, aur `data/` directories create karta hai.
   - PostgreSQL mein `jakhar_ev_new` DB + `postgis` + `pgcrypto` extensions check/provision karta hai (legacy `citrine` DB ko kabhi modify nahi karta).
   - RabbitMQ par isolated vhost `/jakhar_ev_new` aur user permissions ensure karta hai.

---

## 3. Server Start Kaise Karein

> **Port Requirement:** Server start karne se pehle ensure karein ki configured ports (`PORT`, `WS_PORT_0`, `WS_PORT_1` — current local `.env` mein `9080`, `9081`, `9082`; default template mein `8080`, `8081`, `8082`) kisi aur app (jaise purana `apps/Server` ya `dist/index.js`) ne pakad na rakhe hon.

### Option A: Direct Local Start (Sabse Aasaan)
```powershell
cd d:\Node\JAKHAR_JS\migrated
npm run start:local
```
- Development auto-reload ke liye `npm run dev` (`node --watch src/server.js`) bhi use kar sakte hain.
- Success par console mein yeh line dikhegi (current local `.env` ke saath `9080`):
  `Server listening on http://0.0.0.0:9080 (tenant=1, ocpp=ocpp2.0.1)`

### Option B: Windows PowerShell Script (`PM2` ya `Node`)
- Direct Node mode:
  ```powershell
  .\infra\scripts\start.ps1 -Mode node
  ```
- PM2 single-process mode ([ecosystem.config.js](file:///d:/Node/JAKHAR_JS/migrated/ecosystem.config.js), `APP_NAME=all`, `PORT=8080`):
  ```powershell
  .\infra\scripts\start.ps1
  ```

### Option C: Linux / macOS Script
```bash
./infra/scripts/start.sh --mode node
# ya PM2 ke saath:
./infra/scripts/start.sh
```

---

## 4. Server Cleanly Stop Kaise Karein

- **Direct `npm run start:local` chal raha hai toh:**
  Usi terminal mein **`Ctrl + C`** (`SIGINT`) dabayein. Force kill (`Stop-Process` / Task Manager End Task) avoid karein taaki open WebSocket connections, RabbitMQ channels, aur PostgreSQL pool cleanly close hon.
  Logs mein yeh lines aayengi:
  - `Graceful shutdown initiated`
  - `Shutdown complete`
- **PM2 mode mein stop karne ke liye:**
  - Windows: `.\infra\scripts\stop.ps1` (aur process list se hatane ke liye `.\infra\scripts\stop.ps1 -Delete`)
  - Linux: `./infra/scripts/stop.sh`

---

## 5. Logs Kahan Milenge

Daily structured log files **`migrated/logs/`** ke andar Section 10 mein bataye `11` category folders aur `chargers/<ocppConnectionName>/` mein likhi jaati hain (purana 4-folder layout sirf tab banta hai jab `LOG_LEGACY_CHARGER_LOGS=true` set ho). Detailed commands ke liye neeche Section 10 dekhein.

PM2 use karne par combined logs `migrated/logs/pm2-out.log` aur `migrated/logs/pm2-error.log` mein milte hain.

---

## 6. Server Sahi Chal Raha Hai Ya Nahi — Verification Checklist

*(Neeche URLs current local `.env` port `9080`/`9081`/`9082` ke hisaab se hain; default `.env.example` par `8080`/`8081`/`8082` use karein.)*

Server start hone ke baad neeche diye checks run karke confirm karein:

1. **Health Probes (`200 OK`, `"status": "pass"`):**
   - `http://127.0.0.1:9080/health`
   - `http://127.0.0.1:9080/health/live`
   - `http://127.0.0.1:9080/health/ready` *(confirms PostgreSQL, Cache/Redis, RabbitMQ, aur WebSocket `9081`/`9082` sab `pass` hain)*
2. **Swagger API Docs (OpenAPI 3.0.3, 176 operations):**
   - Swagger UI (interactive): `http://127.0.0.1:9080/docs` *(default port `8080` par `http://127.0.0.1:8080/docs`)*
   - OpenAPI Spec JSON: `http://127.0.0.1:9080/docs/json`
   - Public by default (same as legacy Fastify); band karne ke liye `.env` mein `SWAGGER_ENABLED=false` set karein.
3. **OCPP WebSocket Ports:**
   - `ws://127.0.0.1:9081/<CHARGER_ID>` (Security Profile `0`, plain WS; subprotocols `ocpp1.6`, `ocpp2.0.1`, `ocpp2.1`)
   - `ws://127.0.0.1:9082/<CHARGER_ID>` (Security Profile `1`, Basic Auth)
   - Optional TLS/mTLS (`WS_TLS_ENABLED=true` / `WS_MTLS_ENABLED=true`): `9443` / `9444` (default `8443` / `8444`)
4. **Socket.IO Namespaces (`http://127.0.0.1:9080/socket.io/`):**
   - `/` (root), `/live-sessions`, `/overview`, `/station-screen`
5. **Quick API Smoke Calls:**
   - App version: `GET http://127.0.0.1:9080/api/Common/CheckAppVersion?platform=android&version=1.0.0`
   - Test OTP login (`/v1/auth` with test number configured in `.env` `AUTH_V1_TEST_NUMBERS`, e.g. `6350481444` + OTP `123456`, header `Idempotency-Key` required on `/verify`): `POST http://127.0.0.1:9080/v1/auth/otp/request` -> `POST /v1/auth/otp/verify`
   - Stations list: `GET http://127.0.0.1:9080/data/ev/stations` (with `Authorization: Bearer <token>`)
   - Booking quote: `POST http://127.0.0.1:9080/data/ev/bookings/quote`
   - Wallet balance: `GET http://127.0.0.1:9080/data/ev/wallet`
   - Station screen status: `GET http://127.0.0.1:9080/api/station-screen/STN-C-SCHEME/full-details`

---

## 7. Payment Test Mode & Payout Safety Note

- Local `.env` mein **`PAYU_MODE=test`**, **`ALLOW_PROD_PAYMENTS=false`**, aur **`PAYOUT_ENABLED=false`** set hai.
- **Boot Guard:** Agar `.env` ya `PaymentGatewayConfigs` DB table mein koi bhi production config (`PAYU_MODE=production`, non-empty `PAYU_MERCHANT_KEY_PROD`/`PAYU_MERCHANT_SALT_PROD`, ya `secure.payu.in`) detect hota hai jab `ALLOW_PROD_PAYMENTS=false` ho, toh server **boot hone se mana kar dega** taaki galti se real paise na kat sakein.
- **Payout Disabled:** `PAYOUT_ENABLED=false` par koi outbound bank payout API call nahi jaati; server legacy compatible `TEST_SIM_*` off-state response deta hai. Production go-live ke waqt hi real credentials add karke explicit flags `true` karein.
- Production hardening flags ke baare mein jaankari ke liye [SECURITY_FLAGS.md](file:///d:/Node/JAKHAR_JS/migrated/SECURITY_FLAGS.md) aur [`.env.example.production`](file:///d:/Node/JAKHAR_JS/migrated/.env.example.production) dekhein.

---

## 8. Troubleshooting (Common Errors & Fixes)

| Issue / Error | Kaaran (Reason) | Fix |
|---|---|---|
| `Error: listen EADDRINUSE: address already in use 0.0.0.0:8080 / 9080 ...` | Purana Fastify server ya koi aur `node.exe` process pehle se in ports par chal raha hai | Check karein: `netstat -ano \| Select-String ':9080\|:9081\|:9082'` (ya `:8080\|:8081\|:8082`). Purana server stop karein ya `.env` mein `PORT`/`WS_PORT_*` change karein, fir `npm run start:local` chalayein. |
| `ECONNREFUSED 127.0.0.1:5432` ya DB auth fail | PostgreSQL service band hai ya `.env` ka `DB_PASS`/`DB_USER` galat hai | `Start-Service postgresql*` chalayein aur `.env` mein `DB_NAME=jakhar_ev_new`, `DB_USER`, `DB_PASS` check karein. Fir `npm run setup` run karein. |
| RabbitMQ connect warning / `404` vhost | RabbitMQ service band hai ya `/jakhar_ev_new` vhost nahi bana | RabbitMQ service start karein (`http://127.0.0.1:15672` khulna chahiye), fir `npm run setup` dobara run karein. |
| Server boot refuses: `Production payment config detected...` | `ALLOW_PROD_PAYMENTS=false` ke bawajood production PayU key/URL ya DB row active hai | Local mein `.env` par `PAYU_MODE=test` aur `PAYU_MERCHANT_KEY_PROD=` blank rakhein (`PaymentGatewayConfigs` table mein bhi `mode='test'` hona chahiye). |
| `401 Unauthorized` / `403 Forbidden` on uploads, CRM, invoices, or wallet | Koi `SECURITY_REQUIRE_*` flag `true` ho gaya hai bina client token bheje | Local legacy app compatibility ke liye `.env` mein sab `SECURITY_*` flags `false` rakhein. Production rollout steps [SECURITY_FLAGS.md](file:///d:/Node/JAKHAR_JS/migrated/SECURITY_FLAGS.md) mein hain. |

---

## 9. Real App Traffic Record & Replay (`record-old-proxy.mjs` + `replay.mjs`)

Agar real mobile app ya browser flow verify karna ho (without synthetic requests), toh Old server par traffic record karke New server par replay karein (dono temporary cloned DBs par chalte hain — `citrine` aur `jakhar_ev_new` kabhi modify nahi hote):

### Step 1: Exact DB Copy Refresh Karna (Optional, Safe)
```powershell
cd d:\Node\JAKHAR_JS\migrated
npm run db:refresh -- --yes
```
Ye `citrine` se read-only `pg_dump` lekar `jakhar_ev_new` ko exact recreate karta hai.

### Step 2: Old Server + Recording Proxy Start Karein
```powershell
cd d:\Node\JAKHAR_JS\migrated
node tools/record-old-proxy.mjs --spawn-old --port 8090 --record
```
- Ye automatically `jakhar_ev_new` ka ek temporary clone banakar Old Fastify server spawn karega aur `http://127.0.0.1:8090` par proxy khol dega (`TRAFFIC_RECORD=true`).
- Mobile app / Postman / browser ko `http://<your-ip>:8090` (ya `adb reverse tcp:8090 tcp:8090` karke `http://127.0.0.1:8090`) par point karein.
- App par **Login (Phone OTP / Google / Apple), Register, Stations, Booking, Wallet Top-Up** flows chalayein. Sab redacted NDJSON `migrated/recordings/old-YYYY-MM-DD.ndjson` mein save hoga (tokens/passwords masked rehte hain).

### Step 3: Recording Band Karein aur Replay Chalayein
- Proxy terminal mein `Ctrl + C` dabayein (temporary DB aur RabbitMQ vhost clean ho jayenge).
- Ab recorded file ko New Express server ke fresh temp DB clone par replay karein:
```powershell
cd d:\Node\JAKHAR_JS\migrated
node tools/replay.mjs --file recordings/old-YYYY-MM-DD.ndjson
```
- Replay automatic session tokens (`__TOKEN_*__`) aur `Idempotency-Key` map karega aur status, headers, aur JSON body diff karke `migrated/REPLAY_REPORT.md` generate karega.

## Phase 8 payment and OCPP checks

Run from `migrated` against a disposable restore of `jakhar_ev_new` with an isolated RabbitMQ vhost and exchange. Keep the protected old and copied databases outside test worker connection settings. The local listeners are HTTP 9080, OCPP 9081 and 9082, and optional TLS listeners 9443 and 9444.

### PayU test checkout

1. Set `SAFE_TEST_MODE=true`, `PAYU_MODE=test`, `ALLOW_PROD_PAYMENTS=false`, and `PAYOUT_ENABLED=false`. Set the test credential pair in the PayU gateway config or through `PAYU_MERCHANT_KEY_TEST` and `PAYU_MERCHANT_SALT_TEST`. Check the startup payment diagnostics.
2. Sign in as an EV user. Start a wallet checkout with `POST /data/ev/payu/initiate` and `{"amount":25}`. Start a booking checkout on an unpaid booking with `POST /data/ev/bookings/<id>/pay` and `{"method":"payu"}`.
3. POST the returned checkout fields to `https://test.payu.in/_payment` from a browser form. Use `merchantKey` as `key`, `transactionId` as `txnid`, `productInfo` as `productinfo`, `firstName` as `firstname`, and `hashMap.paymentHash` as `hash`. Pass `amount`, `email`, `phone`, `surl`, `furl`, and populated UDFs as returned. Complete or fail the payment with PayU's published test options. [PayU hosted checkout sandbox](https://docs.payu.in/docs/payu-hosted-checkout-test-integration)
4. Call `GET /data/ev/payu/verify/<txnid>`. Check `WalletTopUps` and its ledger reference for a wallet transaction, or `Payments` and `Bookings.paymentStatus` for a booking. To trigger both scheduled payment jobs immediately, call `POST /data/ev/payment/cron/reconcile-pending`. The jobs process pending rows older than ten minutes every five minutes.

For a local signed callback, save the checkout response as a private file. Use the test salt associated with that checkout in the current terminal. Run the tamper test before delivering success.

```powershell
node tools/payu-webhook.mjs checkout.json success http://localhost:9080/data/ev/payu/webhook --tamper
node tools/payu-webhook.mjs checkout.json success http://localhost:9080/data/ev/payu/webhook --replay
```

For provider delivery, run `ngrok http 9080` or `cloudflared tunnel --url http://localhost:9080` and use the HTTPS URL for `PAYU_SUCCESS_URL`, `PAYU_FAILURE_URL`, and `PAYU_WEBHOOK_URL`, retaining their `/data/ev/payu/*` paths. Restart the clone worker and register the public webhook URL in the PayU test dashboard. The public callback URL needs to stay active for the duration of the checkout. Close the tunnel when the test ends.

### OCPP simulator

Use a registered charger connection name from your test clone. Choose an existing booking connector and specify its number with `OCPP_SIM_CONNECTOR` if it differs from 1. For Basic authentication use `OCPP_SIM_PASSWORD` in your terminal or pass the password as the fourth argument. Use `OCPP_SIM_URL` to choose the host, tenant path or `wss://` scheme. For a private TLS CA, set Node's `NODE_EXTRA_CA_CERTS` before launching the simulator.

```powershell
node tools/ocpp-sim.mjs 1.6 CHARGER_CONNECTION_NAME 9081
node tools/ocpp-sim.mjs 2.0.1 CHARGER_CONNECTION_NAME 9081
node tools/ocpp-sim.mjs 2.1 CHARGER_CONNECTION_NAME 9081
```

Create the booking from the EV API. Call set-limit, start, pause, resume and stop under `/data/ev/charging/<bookingId>`. Check live HTTP status at `/live` and the live WebSocket at `/socket?token=<EV-user-JWT>`. The simulator prints OCPP frames. The API log shows the matching command ID, and the final hardware event updates the booking, wallet and invoice.

### OCPP Real-Charger Frame Recording & Replay (`ocpp-record-proxy.mjs` + `ocpp-replay.mjs`)

To capture live OCPP WebSocket frames from a real physical charger (or `tools/ocpp-sim.mjs`) against the OLD server and replay/diff every frame against the NEW server (using isolated cloned DBs & vhosts):

1. Start the **OLD** server on an isolated clone (for example HTTP `18080`, WS0 `18081`) and start the **NEW** server on another isolated clone (for example HTTP `9080`, WS0 `9081`).
2. Start the transparent WS recorder proxy in front of the OLD server (**recording is OFF by default; enable explicitly via `OCPP_PROXY_RECORD=true`** — `Authorization` headers, Basic Auth passwords, CSRs, and tokens are redacted before disk write):
   ```powershell
   cd d:\Node\JAKHAR_JS\migrated
   $env:OCPP_PROXY_RECORD = 'true'
   $env:OCPP_RECORD_FILE = 'recordings/ocpp-real-capture.ndjson'
   node tools/ocpp-record-proxy.mjs --listen 9181 --target ws://127.0.0.1:18081
   ```
3. Point your real charger (CSMS URL `ws://<YOUR_PC_IP>:9181/<ocppConnectionName>`, subprotocol `ocpp1.6`, `ocpp2.0.1`, or `ocpp2.1`) or the simulator through the proxy:
   ```powershell
   $env:OCPP_SIM_URL = 'ws://127.0.0.1'
   node tools/ocpp-sim.mjs 1.6 CP001 9181
   ```
   Drive your normal boot/authorize/start/meter/stop flow, then stop the proxy (`Ctrl + C`) so `recordings/ocpp-real-capture.ndjson` flushes cleanly.
4. Replay the recorded charger calls against the **NEW** server and verify zero frame diffs:
   ```powershell
   node tools/ocpp-replay.mjs --file recordings/ocpp-real-capture.ndjson --target ws://127.0.0.1:9081
   ```
   (Add `--password <CHARGER_PASSWORD>` if targeting port `9082` Profile 1 / `9443` Profile 2 Basic Auth.) Non-zero diffs exit with code `1` and print exact expected vs actual frames.

---

## 10. Structured Logging & Inspection CLI (Phase 10)

Logs are written asynchronously under `LOG_DIR` (default `./logs`, daily rotated, gzip-compressed after rollover when `LOG_COMPRESS=true`, auto-purged after `LOG_RETENTION_DAYS`, size-capped at `LOG_MAX_SIZE_MB`). Secrets, tokens, JWTs, OTPs, passwords, PayU hashes/salts, cards/bank fields, query tokens, and phones/emails are centrally redacted before hitting disk.

### A. Domain & Directory Layout
```text
<LOG_DIR>/
├── system/system-YYYY-MM-DD.log                 # startup, shutdown, config, health state transitions, DB/AMQP/cache
├── error/error-YYYY-MM-DD.log                   # centralized error stream (single stack trace, source category, reqId)
├── http/http-YYYY-MM-DD.log                     # HTTP access logs (skips /health*, /docs*, static, OPTIONS; slow > LOG_SLOW_MS warns)
├── auth/auth-YYYY-MM-DD.log                     # login, OTP, MPIN, refresh, logout, rate limits, RBAC denies (masked PII)
├── charging/charging-YYYY-MM-DD.log             # booking -> start, set-limit, pause, resume, stop, finalize, refund, auto-stop
├── payment/payment-YYYY-MM-DD.log               # PayU/JigroPay initiate, redirect, webhook, verify, top-ups, settlements
├── wallet/wallet-YYYY-MM-DD.log                 # wallet debits/credits with before/after balance & reference ID
├── cron/cron-YYYY-MM-DD.log                     # emits only when jobs find/update work or fail, plus hourly idle summary
├── integrations/integrations-YYYY-MM-DD.log     # SMS, Email, FCM, Google Maps, S3 calls & [SAFE_MODE] entries
├── audit/audit-YYYY-MM-DD.log                   # admin/superadmin/owner/technician write mutations (actor, action, target, summary)
└── chargers/
    ├── _faults.log                              # combined fault & alarm feed across all chargers
    ├── _rejected.log                            # rejected connections for unknown chargers / TLS / tenant mismatch
    └── <ocppConnectionName>/                    # sanitized per-charger folder (bounded by LOG_MAX_CHARGER_DIRS)
        ├── connection-YYYY-MM-DD.log            # connect, disconnect reason, close code, boot/fw changes, pong timeout, IP
        ├── status-YYYY-MM-DD.log                # every StatusNotification transition (previous -> new) with errorCode/info
        ├── frames-YYYY-MM-DD.log                # 1-line Call summary by default; full payload for CallError or when enabled
        ├── faults-YYYY-MM-DD.log                # per-charger fault feed (CLOCK_DRIFT, CHARGER_FLAPPING, abnormal disconnects, etc.)
        ├── transactions-YYYY-MM-DD.log          # StartTransaction, StopTransaction & [SESSION SUMMARY] (energy, cost, endedBy)
        ├── commands-YYYY-MM-DD.log              # outbound commands (who, source, action, result, latency, payload, timeout)
        └── summary.json                         # quiet persisted last-seen state (heartbeat count, fw, connector states)
```

*Legacy compatibility:* Preserved grep prefixes (`[OCPP]`, `[AUTO-STOP-GRACE]`, `[AUTH FAILURE]`, `[CRON]`, `[SAFE_MODE]`). Set `LOG_LEGACY_CHARGER_LOGS=true` only if an external tool explicitly reads the old flat `charger-logs/` directory.

### B. How to Find Why a Charger Disconnected, Trace One Booking, & Enable Raw Frames

1. **Find why a charger disconnected (and its full chronological timeline):**
   ```powershell
   cd d:\Node\JAKHAR_JS\migrated
   # Quiet last-seen summary (firmware, IP, heartbeat count, last disconnect reason, connector states):
   npm run logs:charger -- CP001 --summary
   # Merged chronological timeline (connection + status + faults + commands + transactions):
   npm run logs:charger -- CP001 --timeline --date 2026-12-24
   # Focused connection or status history:
   npm run logs:charger -- CP001 --connection --date 2026-12-24
   npm run logs:charger -- CP001 --status --date 2026-12-24
   ```
   - `connection-*.log` records `who=` (`charger` | `server` | `ping-pong timeout` | `replaced by a newer connection` | `server shutdown` | `admin/API forced disconnect (userId=...)` | `network error (...)`), WebSocket close code + human meaning (e.g. `1006 = abnormal closure, no close frame, likely network or power loss`), `connectedFor`, `lastMsg`, `lastHeartbeat`, active transaction (`txId`, `bookingId`, `userId`), and `next=`.
   - On reconnect, it records `offlineFor`, `reconnects1h`, `prevDisconnect`, and whether the previous transaction resumed or was stopped.
   - Repeated disconnects (`> LOG_FLAP_THRESHOLD` within `LOG_FLAP_WINDOW_MIN`) trigger `CHARGER_FLAPPING` in `chargers/<id>/faults-*.log` and `chargers/_faults.log`.
   - Rejected handshakes appear in `chargers/<id>/connection-*.log` (known station) or `chargers/_rejected.log` (unknown station / tenant / TLS handshake failure).

2. **Trace one booking across all categories (`http`, `charging`, `payment`, `wallet`, `chargers`, `audit`, `error`):**
   ```powershell
   npm run logs:trace -- <bookingId|transactionId|txnid|requestId>
   ```
   Prints every matching log line (and correlated request IDs) sorted chronologically across every log category and charger folder.

3. **Turn on raw OCPP JSON frames for one specific charger (without flooding fleet logs):**
   Set `LOG_FRAMES_FOR=CP001,CP002` in `.env` (keep `LOG_RAW_FRAMES=false` globally) and restart/reload. Set `LOG_RAW_FRAMES=true` only during short debugging windows when full frames across all chargers are needed. Heartbeats and WebSocket ping/pong remain suppressed unless `LOG_RAW_FRAMES=true`, `LOG_FRAMES_FOR` matches, or `LOG_LEVEL_OCPP=debug`.

4. **Threshold & safety tuning variables (`.env` defaults):**
   - `LOG_FLAP_THRESHOLD=5` / `LOG_FLAP_WINDOW_MIN=10` (flapping fault detection window)
   - `LOG_SUMMARY_INTERVAL_SEC=60` (collapses numbered high-frequency info updates such as `packet #N` into `[SUMMARY]`)
   - `LOG_CLOCK_DRIFT_SEC=60` (`CLOCK_DRIFT` warning threshold)
   - `LOG_MAX_TOTAL_GB=5` (total `LOG_DIR` disk safety warning threshold)

### C. CLI Log Inspection & Maintenance Commands
```powershell
cd d:\Node\JAKHAR_JS\migrated
npm run logs:tail -- system                      # tail last 100 lines of any category (--lines N, --date YYYY-MM-DD, -f)
npm run logs:charger -- CP001                    # inspect a single charger (--summary, --timeline, --status, --faults, --frames, --commands, --transactions, --connection)
npm run logs:trace -- <id>                       # trace one bookingId, transactionId, txnid, or requestId across all logs chronologically
npm run logs:faults -- --since 24h               # view combined charger faults from chargers/_faults.log
npm run logs:errors -- --since 1h                # group recent error/ entries by normalized message with counts
npm run logs:stats                               # show byte sizes & line counts per category + per-charger breakdown and top noisy lines
npm run logs:cleanup                             # run gzip compression & LOG_RETENTION_DAYS cleanup manually
```

