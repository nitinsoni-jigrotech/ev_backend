# Jakhar EV Backend — Local Run Guide (`migrated/`)

Is guide mein simple Hinglish mein step-by-step bataya gaya hai ki naye migrated backend (`Node.js ESM + Express 4 + PostgreSQL`) ko bina Docker ke apne Windows/Linux machine par kaise setup, start, verify, aur cleanly stop karna hai.

> **Important:** Yeh setup sirf naye database (`jakhar_ev_new`) aur Isolated RabbitMQ vhost (`/jakhar_ev_new`) par chalta hai. Purana `citrine` DB aur `apps/Server/` code kabhi touch nahi hota.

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
   - `logs/` (4 sub-folders ke saath: `system`, `charging`, `charger-logs`, `payment`), `uploads/`, aur `data/` directories create karta hai.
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

Console ke alawa daily log files **`migrated/logs/`** ke andar 4 alag folders mein likhi jaati hain:

| Folder | Kya Log Hota Hai |
|---|---|
| `migrated/logs/system/` | Server boot, DB/RabbitMQ connect, startup auto-heal, cron jobs, graceful shutdown, warnings/errors |
| `migrated/logs/charging/` | EV booking create/start/stop/cancel, charging telemetry, auto-stop aur reconciliation |
| `migrated/logs/charger-logs/` | Raw inbound/outbound OCPP frames (`BootNotification`, `Heartbeat`, `MeterValues`, `TransactionEvent`) |
| `migrated/logs/payment/` | PayU/JigroPay checkout initiate, webhooks, checksum verification, wallet credit, settlements/payouts |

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

