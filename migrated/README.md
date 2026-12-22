# CitrineOS + EV Charging Backend (Node.js ESM + Express 4 + pg)

Pure JavaScript (ESM) migration of the CitrineOS + EV Charging backend targeting native OS execution without Docker or ORMs, organized by domain under `migrated/src/`.

---

## Prerequisites
- **Node.js**: >= 20 LTS (Node 24+ recommended for native `crypto.argon2` support)
- **PostgreSQL**: 16+ with **PostGIS** 3.5+ extension enabled
- **RabbitMQ**: 3.12+ (isolated vhost `/jakhar_ev_new` & exchange `jakhar_ev_new`; optional for degraded HTTP-only local runs)
- **Redis**: 7+ (optional; falls back to in-memory `MemoryCache` when `REDIS_HOST` / `REDIS_URL` are omitted)
- **PM2**: Single-process daemon manager (`npm install -g pm2`, `APP_NAME=all`)
- **Nginx**: Native reverse proxy with WebSocket and Socket.IO upgrade headers
- **Hasura / MinIO** *(optional)*: Only needed if running `apps/operator-ui` GraphQL/S3 features natively

---

## Explicit Port Mapping

| Port | Env Var | Protocol / Surface | Details |
|---|---|---|---|
| **8080** | `PORT` | HTTP + Socket.IO + EV Live WS | Express REST API (`/data/*`, `/ocpp/*`, `/v1/*`, `/api/*`, `/health*`, `/docs`, `/uploads/*`), Socket.IO (`/socket.io/` namespaces `/`, `/live-sessions`, `/overview`, `/station-screen`), and EV Live Charging WebSocket (`/data/ev/charging/:bookingId/socket`). |
| **8081** | `WS_PORT_0` | OCPP WebSocket (`ws://`) | Security Profile `0` (plain WS, `allowUnknownChargingStations: true`, subprotocols `ocpp2.1`, `ocpp2.0.1`, `ocpp1.6`). |
| **8082** | `WS_PORT_1` | OCPP WebSocket (`ws://`) | Security Profile `1` (Basic Auth against `SecurityCtrlr.BasicAuthPassword`, `allowUnknownChargingStations: false`). |
| **8443** *(optional)* | `WS_PORT_2` | OCPP TLS WebSocket (`wss://`) | Enabled when `WS_TLS_ENABLED=true` with `WS_TLS_KEY_PATH` and `WS_TLS_CERT_CHAIN_PATH` (Security Profile `2`). |
| **8444** *(optional)* | `WS_PORT_3` | OCPP mTLS WebSocket (`wss://`) | Enabled when `WS_MTLS_ENABLED=true` with `WS_MTLS_CA_KEY_PATH` and `WS_ROOT_CA_PATH` (Security Profile `3`). |
| **8085** *(config)* | `OCPI_PORT` | OCPI config port | Reserved in `systemConfig.ocpiServer.port`. |

**Nginx & Companion Service Ports:**
- Nginx reverse proxy (`infra/nginx/jakhar-ev.conf`): `80` -> `127.0.0.1:8080` (API + `/socket.io/` + `/data/ev/charging/*/socket`), `9081` -> `127.0.0.1:8081`, `9082` -> `127.0.0.1:8082` (or terminate TLS on `443`/`8443`/`8444`).
- PostgreSQL + PostGIS: `5432` (`DB_NAME=jakhar_ev_new`).
- RabbitMQ: `5672` (AMQP), `15672` (Management UI).
- Redis *(optional)*: `6379`.
- Hasura GraphQL Engine *(optional, for `operator-ui`)*: `8090`.
- MinIO *(optional, if using S3 storage)*: `9000` (API), `9001` (Console).

---

## Architecture (Domain-Modular Layout)
- `src/common/`: Cross-cutting infrastructure — `config/` (`brandConfig.js`, `bootstrapConfig.js`, `defaultConfig.js`, `rbac-rules.json`), `db/` (`pg` pool, `sqlBuilder`, `autoHeal`), `models/` (`BaseRepository`, `appModels.js`), `middleware/` (`botShield`, `requestRewrite`, `authMiddleware`, `upload`, `responseWrapper`, `errorHandler`, `validate`), `http/` (`routeUtils`, `HealthCheckService`), `docs/` (`swaggerRouter.js`, `swagger-spec.json`), `integrations/` (`cache`, `queue`, `storage`, `email`, `sms`, `firebase`), `realtime/` (`socketIoServer.js`), `cron/` (`CronJobsService.js`), `utils/` (`logger`, `decimal`, `crypto`, `escape`, `rateLimiter`, `safeMode`, `trafficRecorder`, `validation`)
- `src/ocpp/`: OCPP 1.6 / 2.0.1 / 2.1 modules (`certificates`, `configuration`, `evdriver`, `monitoring`, `reporting`, `smartcharging`, `tenant`, `transactions`, `router`), `routes/` (`ocpp.routes.js`, `ocppActionDispatch.js`), `transport/` (`WebsocketNetworkConnection`, `authenticator`, `TlsCertificateManager`), `repositories/`, `schemas/`, `validation/` (`ocppValidator.js`), `utils/` (`meterValueUtils.js`)
- `src/auth/`: `/v1/auth` OTP/MPIN/Refresh (`AuthV1Service`), `OtpService`, `LegacyPortalAuthService`, `LegacyEvAuthService`, `auth.routes.js`
- `src/ev-app/`: Station discovery (`EvStationService`, `stationsV1`, `ReverseGeocoder`), bookings & live charging (`EvBookingChargingService`, `evLiveChargingWs`), wallet (`EvWalletService`), consumer (`EvConsumerService`), notifications (`EvNotificationService`), `ev.routes.js`
- `src/payments/`: `PayUFinanceService`, `paymentGateways` (PayU & JigroPay), `payuCrypto`, `settlement/` (`financialUtils`, `settlementUtils`), `invoices/` (`InvoiceService`, `invoiceTemplate`, `pdfGenerator`), `payments.routes.js`
- `src/admin/`: `AdminDashboardAuthService`, `AdminStationsChargersService`, `AdminUsersService`, `AdminFinanceService`, `PortalCrmSupportService`, `admin.routes.js`
- `src/superadmin/`: `superadmin.routes.js` (SuperAdmin masters, approvals, finance, roles)
- `src/station-owner/`: `StationOwnerService`, `stationOwner.routes.js`
- `src/technician/`: `TechnicianService`, `technician.routes.js`
- `src/station-screen/`: `StationScreenService`, `stationScreen.routes.js`
- `src/crm/`: `crm.routes.js`
- `src/routes/index.js`, `src/app.js`, `src/server.js`: Central route registry (preserving exact mount order), Express assembly, startup self-healing, health probes, and graceful shutdown

### Brand Configuration (`BRAND_*`) & Neutral Infra Defaults
- Non-secret brand identity (`BRAND_NAME`, `BRAND_LEGAL_NAME`, `BRAND_SHORT_NAME`, `BRAND_TAGLINE`, `BRAND_FOOTER_TEXT`, `SUPPORT_EMAIL`, `SUPPORT_PHONE`, `WEBSITE_URL`, `PUBLIC_API_URL`, `COMPANY_ADDRESS`, `COMPANY_GSTIN`, `COMPANY_PAN`, `INVOICE_PREFIX`, `EMAIL_FROM`, `EMAIL_FROM_NAME`, `PAYU_MERCHANT_NAME`, `APP_NAME_DISPLAY`, `DEFAULT_STATION_LABEL`, etc.) is loaded via `src/common/config/brandConfig.js` (`getBrandConfig()` / `resolveRuntimeBrandConfig()`), with optional runtime DB `SystemSettings` overrides and env fallback.
- Database (`DB_NAME`, `DB_USER`), RabbitMQ (`AMQP_URL`, `AMQP_EXCHANGE`), S3 bucket (`BOOTSTRAP_CITRINEOS_FILE_ACCESS_S3_DEFAULT_BUCKET_NAME`), and PM2 process name (`PM2_APP_NAME`) all resolve from environment variables with neutral defaults (`ev_cms`, `ev_cms_user`, `ev-cms-bucket`, `ev-cms-server`).

---

## Native Dependency Setup (No Docker)

### 1. PostgreSQL 16+ with PostGIS 3.5+
**Linux (Ubuntu/Debian):**
```bash
sudo apt update
sudo apt install -y postgresql postgresql-16-postgis-3 postgresql-client-16
sudo systemctl enable --now postgresql
```
**Windows:**
- Install PostgreSQL 16+ from EDB installer, then run **Application Stack Builder** -> Spatial Extensions -> **PostGIS 3.5 Bundle** for PostgreSQL 16.
- Add `C:\Program Files\PostgreSQL\16\bin` to `PATH` so `psql` and `pg_dump` are available.

**Provision the New Database (`jakhar_ev_new` — Never Touch Legacy DB):**
1. Copy `.env.example` to `.env` and fill in `DB_PASS`, `PG_ADMIN_PASSWORD`, `JWT_SECRET`, etc.
2. Run the native provisioning script (creates role `jakhar_ev_user`, `CREATE DATABASE jakhar_ev_new`, enables `postgis` + `pgcrypto`, loads `infra/sql/001_schema.sql` & `infra/sql/002_seed_defaults.sql`):
   - **Linux / macOS:**
     ```bash
     ./infra/scripts/create-new-db.sh
     ```
   - **Windows (PowerShell):**
     ```powershell
     .\infra\scripts\create-new-db.ps1
     ```
   - **Cross-platform Node entrypoint:**
     ```bash
     node infra/scripts/create-new-db.js
     ```
   *(All scripts explicitly reject `citrine`, `citrine_prod`, and `citrine_old` as target DB names.)*

3. **Optional `pg_dump --schema-only` Load (Read-Only from Existing DB):**
   If you want to mirror exact DDL from an existing PostgreSQL database without touching it:
   ```bash
   # Linux:
   SOURCE_DB_NAME=citrine ./infra/scripts/create-new-db.sh --from-pg-dump
   ```
   ```powershell
   # Windows:
   $env:SOURCE_DB_NAME="citrine"; .\infra\scripts\create-new-db.ps1 -FromPgDump
   ```

4. **Optional Data Copy — MANUAL OPT-IN ONLY:**
   By default, **zero data** is copied from the original database. If you explicitly choose to seed `jakhar_ev_new` with a read-only snapshot from `SOURCE_DB_NAME`:
   ```bash
   # Linux (requires explicit MANUAL_DATA_COPY_CONFIRM=YES):
   SOURCE_DB_NAME=citrine MANUAL_DATA_COPY_CONFIRM=YES ./infra/scripts/create-new-db.sh --copy-data-manual-opt-in
   ```
   ```powershell
   # Windows:
   $env:SOURCE_DB_NAME="citrine"; $env:MANUAL_DATA_COPY_CONFIRM="YES"
   .\infra\scripts\create-new-db.ps1 -CopyDataManualOptIn
   ```
   This exports `pg_dump --data-only --disable-triggers` read-only from `SOURCE_DB_NAME`, imports into `jakhar_ev_new`, and runs `infra/sql/003_optional_data_copy_post.sql` to resynchronize `SERIAL` sequences.

Verify PostGIS in `jakhar_ev_new`:
```bash
psql -U jakhar_ev_user -d jakhar_ev_new -c "SELECT PostGIS_Version();"
```

### 2. RabbitMQ (Separate Vhost & Exchange Prefix)
Isolate the migrated server from any legacy RabbitMQ instance on the same machine by creating a dedicated vhost and exchange prefix (`jakhar_ev_new`):

**Linux (Ubuntu/Debian):**
```bash
sudo apt install -y rabbitmq-server
sudo systemctl enable --now rabbitmq-server
sudo rabbitmq-plugins enable rabbitmq_management
```
**Windows:**
- Install Erlang/OTP + RabbitMQ Server Windows installer (`rabbitmq-service` runs as a Windows service).

**Create Isolated Vhost, User & Permissions:**
```bash
rabbitmqctl add_vhost jakhar_ev_new
rabbitmqctl add_user jakhar_ev CHANGE_ME_RABBITMQ_PASSWORD
rabbitmqctl set_permissions -p jakhar_ev_new jakhar_ev ".*" ".*" ".*"
```
Set in `.env`:
```env
AMQP_URL=amqp://jakhar_ev:CHANGE_ME_RABBITMQ_PASSWORD@127.0.0.1:5672/jakhar_ev_new
AMQP_EXCHANGE=jakhar_ev_new
```
*(If RabbitMQ is stopped, HTTP REST APIs still boot in degraded mode, while `/health/ready` reports `rabbitmq: fail`.)*

### 3. Redis (Optional)
- Leave `REDIS_HOST` and `REDIS_URL` empty in `.env` to use built-in `MemoryCache` (single-process PM2 `instances: 1` shares memory directly).
- If installing Redis natively (`apt install redis-server` or Memurai/WSL Redis on Windows), set `REDIS_HOST=127.0.0.1` and `REDIS_PORT=6379`.

### 4. Hasura & MinIO (Only If Using `apps/operator-ui`)
The standalone backend (`migrated`) does **not** require Hasura or MinIO when `BOOTSTRAP_CITRINEOS_FILE_ACCESS_TYPE=local`. If you also run `apps/operator-ui` natively:
- **Hasura GraphQL Engine**:
  1. Run the native `graphql-engine` binary pointing at the **new** DB on port `8090`:
     ```bash
     HASURA_GRAPHQL_DATABASE_URL="postgres://jakhar_ev_user:CHANGE_ME_STRONG_DB_PASSWORD@127.0.0.1:5432/jakhar_ev_new" \
     HASURA_GRAPHQL_ENABLE_CONSOLE=true \
     HASURA_GRAPHQL_SERVER_PORT=8090 \
     graphql-engine serve
     ```
  2. Apply metadata from `apps/Server/hasura-metadata`:
     ```bash
     hasura metadata apply --project apps/Server/hasura-metadata --endpoint http://127.0.0.1:8090
     ```
  3. Point `apps/operator-ui/.env.local` to `NEXT_PUBLIC_API_URL=http://127.0.0.1:8090/v1/graphql` and `NEXT_PUBLIC_CITRINE_CORE_URL=http://127.0.0.1:8080`.
- **MinIO (S3-Compatible Object Storage)**:
  1. Run native MinIO binary (`minio` / `minio.exe`):
     ```bash
     minio server ./minio-data --address :9000 --console-address :9001
     ```
  2. Create bucket `jakhar-ev-bucket` via MinIO Console (`http://127.0.0.1:9001`) or `mc mb`.
  3. Update `.env`:
     ```env
     BOOTSTRAP_CITRINEOS_FILE_ACCESS_TYPE=s3
     BOOTSTRAP_CITRINEOS_FILE_ACCESS_S3_ENDPOINT=http://127.0.0.1:9000
     BOOTSTRAP_CITRINEOS_FILE_ACCESS_S3_FORCE_PATH_STYLE=true
     BOOTSTRAP_CITRINEOS_FILE_ACCESS_S3_DEFAULT_BUCKET_NAME=jakhar-ev-bucket
     BOOTSTRAP_CITRINEOS_FILE_ACCESS_S3_ACCESS_KEY_ID=CHANGE_ME
     BOOTSTRAP_CITRINEOS_FILE_ACCESS_S3_SECRET_ACCESS_KEY=CHANGE_ME
     ```

---

## Running Natively (PM2 Single-Process `APP_NAME=all`)

Install dependencies and run checks:
```bash
npm install
npm run lint
npm test
```

### Linux / macOS
```bash
# Start via PM2 (single fork process, APP_NAME=all):
./infra/scripts/start.sh

# Or direct Node mode (development):
./infra/scripts/start.sh --mode node --env development

# Graceful stop:
./infra/scripts/stop.sh
```

### Windows (PowerShell)
```powershell
# Start via PM2 (single fork process, APP_NAME=all):
.\infra\scripts\start.ps1

# Or direct Node mode (development):
.\infra\scripts\start.ps1 -Mode node -Env development

# Graceful stop:
.\infra\scripts\stop.ps1
```

### Nginx Reverse Proxy
Copy `infra/nginx/jakhar-ev.conf` to `/etc/nginx/sites-available/jakhar-ev.conf`, symlink to `/etc/nginx/sites-enabled/`, update `server_name`, verify upgrade headers (`Upgrade $http_upgrade` & `Connection $connection_upgrade`) on `/socket.io/`, `/data/ev/charging/*/socket`, and OCPP WS ports, then run:
```bash
sudo nginx -t && sudo systemctl reload nginx
```

---

## Health Probes & Graceful Shutdown

- `GET /health` & `GET /health/live`: Returns `200` (`application/health+json`, `{ status: "pass", checks: {} }`), or `503` if readiness has remained failed longer than `notReadyThresholdSeconds` (default `60s`).
- `GET /health/ready`: Checks OCPP WebSocket servers (`8081`, `8082`, optional `8443`/`8444`), RabbitMQ connection (when configured), Cache (`ping`), and PostgreSQL pool (`SELECT 1 AS ok`). Immediately returns `503` (`shutdown: fail`) once graceful shutdown begins.
- **Graceful Shutdown (`SIGINT` / `SIGTERM` / `SIGQUIT`)**:
  Marks health readiness as shutting down (`503`), stops cron timers, closes EV Live WS + Socket.IO + HTTP server (`8080`), closes OCPP WS servers (`8081`/`8082`/`8443`/`8444`), shuts down OCPP modules, drains RabbitMQ channels/connection, disconnects Cache, and closes the PostgreSQL pool within `shutdownGracePeriodSeconds` (`30s`, matching PM2 `kill_timeout: 30000`).

---

## Parity Verification
Run `npm run test:parity` to verify behavioral contracts across the new codebase without modifying legacy state.
