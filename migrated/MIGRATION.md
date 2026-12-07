# Migration Blueprint — CitrineOS + Jakhar EV Platform

> **Phase:** 1 (Auto-Discovery)  
> **Target Stack:** Node.js 20+ LTS (ESM JavaScript) · Express 4.x · PostgreSQL via `pg` (raw SQL, pooled, no ORM) · `ws` + `socket.io` · Native PM2 (no Docker)  
> **Source Root:** `d:\Node\JAKHAR_JS` (`@citrineos/workspace` v2.0.0-alpha2)

---

## 1. Detected Source Stack & Dependency Map

### Source Stack
- **Monorepo:** `pnpm` workspace (`packages/base`, `packages/core`, `apps/Server`, plus separate Next.js 15 frontend `apps/operator-ui` — frontend excluded from backend migration).
- **Language / Runtime:** TypeScript 6.0 (ESM), Node.js (`.nvmrc` / Docker `node:24.16.0`; local `v26.13.0`, uses `crypto.argon2` from Node >= 24.7).
- **HTTP Framework:** Fastify 5.8.x (`@fastify/cors`, `@fastify/formbody`, `@fastify/multipart`, `@fastify/static`, `@fastify/auth`, `@fastify/swagger`, `@fastify/swagger-ui`, `@fastify/type-provider-json-schema-to-ts`).
- **Database / ORM:** PostgreSQL 16 + PostGIS 3.5 (`sequelize` 6.37 + `sequelize-typescript` 2.1.6 + `pg` 8.11.3; `drizzle-orm` 0.45 optional for `SecurityEvents`; `sqlite3` listed in deps, unused in Postgres configs).
- **Message Broker & Cache:** RabbitMQ (`amqplib` 0.10.x, `headers` exchange `citrineos`), Cache (`MemoryCache` default in `local.ts`/`docker.ts`/`config.json`, optional `redis` 4.x).
- **WebSockets:** Dual stack — `ws` 8.x (raw OCPP 1.6 / 2.0.1 / 2.1 on ports `8081`, `8082`, optional TLS `8443`/`8444` + `@fastify/websocket` for `/data/ev/charging/:bookingId/socket` on port `8080`) AND `socket.io` 4.8.3 (on port `8080`, path `/socket.io`, namespaces `/`, `/live-sessions`, `/overview`, `/station-screen`).
- **Containers (to remove):** `docker-compose.yml`, `docker-compose.local-dev.yml`, `apps/Server/deploy.Dockerfile`, `apps/Server/docker-compose.yml` (services: `citrine`, `citrine-ui`, `amqp-broker`, `ocpp-db`, `minio`, `minio-init`, `graphql-engine` Hasura).

### Dependency Map (Source → Target)

| Domain | Source Library | Target Equivalent (Node 20+ ESM) |
|---|---|---|
| HTTP Server | `fastify` ^5.8.5 | `express` ^4.21.x |
| CORS | `@fastify/cors` | `cors` |
| Body Parsing | built-in JSON + `@fastify/formbody` | `express.json({ limit: '20mb' })` + `express.urlencoded({ extended: true, limit: '20mb' })` |
| Multipart Uploads | `@fastify/multipart` | `multer` (disk/memory with MIME, ext & 20MB limits) |
| Static Files | `@fastify/static` | `express.static` + fallback placeholder middleware |
| Schema Validation | `@fastify/type-provider-json-schema-to-ts` + `ajv` + `ajv-formats` + `zod` | `ajv` + `ajv-formats` + `zod` (Express validation middleware) |
| Swagger / OpenAPI | `@fastify/swagger` + `@fastify/swagger-ui` | `swagger-ui-express` + OpenAPI 3 generator from route registry |
| Database / ORM | `sequelize`, `sequelize-typescript`, `drizzle-orm` | `pg` (`pg.Pool`, parameterized raw SQL, explicit `BEGIN`/`COMMIT`/`ROLLBACK` + `SELECT ... FOR UPDATE`) |
| Decimal / Money Math | `big.js` (`Money`), IEEE-754 numbers | `decimal.js` + `pg` numeric/decimal type parser (keep as string/Decimal, no float drift) |
| OCPP WebSocket | `ws` + `@fastify/websocket` | `ws` (`WebSocketServer` with `noServer: true` on `http`/`https` servers + `/data/ev/charging/:bookingId/socket` upgrade handler on main HTTP server) |
| Realtime Socket | `socket.io` ^4.8.3 | `socket.io` ^4.8.x (attached to main `http.Server` on `8080`) |
| Message Broker | `amqplib` ^0.10.3 | `amqplib` ^0.10.x (keep exact `headers` exchange & queues) |
| Cache | `MemoryCache` / `redis` ^4.x | `MemoryCache` / `redis` ^4.x |
| Auth / Crypto | `jsonwebtoken`, `bcryptjs`, `node:crypto` (`argon2`, `pbkdf2`, `aes-256-gcm`), `jwks-rsa` | `jsonwebtoken`, `bcryptjs`, `argon2` (or `node:crypto` `argon2` when >=24.7), `jwks-rsa` |
| Logging | `tslog` | Custom structured logger matching `[timestamp] [LEVEL] [LoggerName] args` + 4 daily rotating folders (`system`, `charging`, `charger-logs`, `payment`) |
| External SDKs | `nodemailer`, `firebase-admin`, `playwright`, `pdfkit`, `qrcode`, `@aws-sdk/client-s3`, `@google-cloud/storage`, `acme-client`, `jsrsasign`, `pkijs`, `asn1js`, `node-cron` | Keep same native JS libraries (`nodemailer`, `firebase-admin`, `playwright`, `qrcode`, `@aws-sdk/client-s3`, `@google-cloud/storage`, `acme-client`, `jsrsasign`, `pkijs`, `asn1js`, `node-cron` / `setInterval`) |
| Process Manager | Docker + `nodemon` | `pm2` (`ecosystem.config.js`) |

---

## 2. Directory Tree & Module Responsibilities

### Source Structure (`d:\Node\JAKHAR_JS`)
- `apps/Server/src/`
  - `index.ts`: Loads `.env` (`apps/Server/.env`, CWD), loads `BootstrapConfig` & `SystemConfig`, starts `CitrineOSServer`.
  - `citrineOSServer.ts`: Central orchestrator — Fastify setup, CORS, static `/uploads`, Socket.IO (`/`, `/live-sessions`, `/overview`), logger transports, `ApiAuthPlugin`, AJV, Swagger, `RepositoryStore`, RabbitMQ, `WebsocketNetworkConnection`, module initialization, health endpoints, startup self-healing, graceful shutdown.
  - `config/`: `index.ts`, `config.loader.ts` (`LocalStorage`/`S3Storage`/`GcpCloudStorage`), `envs/{local,docker,swarm.docker}.ts`, `sequelize.bridge.config.ts`.
  - `health/HealthCheckService.ts`: Liveness & readiness probes (WS servers, RabbitMQ, Cache, DB pool).
  - `stationBookmarkRoutes.ts`: EV user station bookmarks (`/api/ev/bookmarks*`).
  - `stationOwner/routes.ts`: Station owner portal APIs (`/api/station-owner/*`, `/api/settlements/*`) + 5-second expired-booking & live-session interval.
  - `technician/routes.ts`: Technician portal APIs (`/api/technician/*`, `/data/superadmin/users/{technicians,admins}/:id/activity-logs`).
  - `stationScreen/{StationScreenApi,StationScreenSocket}.ts`: Kiosk screen status API + `/station-screen` Socket.IO namespace.
  - `apps/Server/migrations/`: 100+ Sequelize TS migrations (core OCPP + Jakhar EV + `/v1/auth` tables).
  - `apps/Server/rbac-rules.json`: Role-based access rules per URL pattern & HTTP method.
- `packages/base/src/`
  - `config/`: `bootstrap.config.ts`, `defineConfig.ts`, `types.ts`, `BootConfig.ts`, `ConfigStore.ts`.
  - `interfaces/`: `AbstractModuleApi` (`AsDataEndpoint`, `AsMessageEndpoint`), `AbstractModule`, `AbstractMessageRouter`, `INetworkConnection`, `ICache`, `IFileStorage`, `IMessageSender`/`Handler`, DTOs.
  - `money/`: `Currency.ts`, `Money.ts` (`big.js`).
  - `ocpp/`: OCPP `1.6`, `2.0.1`, `2.1` JSON schemas, RPC message builders (`Call`, `CallResult`, `CallError`), `OCPPValidator`.
  - `util/`: `MeterValueUtils.ts`, `request.ts`.
- `packages/core/src/`
  - `dal/`: 108 Sequelize models + 22 repositories (`RepositoryStore`) + optional Drizzle `SecurityEvent` + `CryptoUtils`/`Pbkdf2`.
  - `util/`: `authorization/` (`ApiAuthPlugin`, `OIDCAuthProvider`, `LocalByPassAuthProvider`, `RbacRulesLoader`, `UrlMatcher`, `OidcTokenProvider`), `networkconnection/` (`WebsocketNetworkConnection`, `TlsCertificateManager`, `Authenticator` + 4 filters), `queue/rabbit-mq/`, `cache/` (`MemoryCache`, `RedisCache`), `payment/` (`PayUProvider`, `JigroPayProvider`, `PaymentGatewayRegistry`), `payu/`, `otp/`, `sms/`, `email/`, `firebase/`, `files/`, `certificate/` (`ACME`, `Hubject`), `authorizer/`, `security/`, `totp/`, `vatProvider/`, `simpleRateLimiter.ts`, `appVersion.ts`, `liveSessionEmitter.ts`.
  - `modules/`: `Certificates`, `Configuration`, `EVDriver`, `Monitoring`, `OcppRouter` (`MessageRouterImpl`, `WebhookDispatcher`, `AdminApi`), `Reporting`, `SampleAis`, `SmartCharging`, `Tenant`, `Transactions` (`CostCalculator`, `CostNotifier`, `Scheduler`, `TransactionService`, `StatusNotificationService`), `Jakhar` (`auth-v1`, `AdminDataApi`, `DataApi`, `EvAppDataApi`, `EvAppNotificationApi`, `PayUDataApi`, `financialUtils`, `settlementUtils`, `GlobalResponse`, `GlobalValidator`, `HttpError`, `ReverseGeocoder`, `invoiceTemplate`, `pdfGenerator`, `stationsV1`, `passwordValidator`).
- `apps/operator-ui/`: Next.js 15 / Refine / React 19 UI (not migrated; consumes this server + Hasura).

### Target Structure (`/migrated`)
```
/migrated
├── package.json              # Node 20+ ESM, express, pg, ws, socket.io, amqplib, decimal.js, etc.
├── ecosystem.config.js       # PM2 process definition
├── .env.example              # All env variables documented
├── MIGRATION.md / PROGRESS.md / README.md
├── infra/
│   ├── nginx.conf            # Reverse proxy + WS/Socket.IO upgrade headers
│   ├── sql/                  # Consolidated PostgreSQL schema + migration runner
│   └── scripts/              # Native start/stop/migrate scripts (Windows & Linux)
└── src/
    ├── config/               # Bootstrap & System config loader, env overrides, rbac-rules
    ├── db/                   # pg.Pool, transaction helper, advisory locks, raw SQL query builders
    ├── utils/                # Logger, decimal math, crypto, OTP, SMS, email, FCM, S3/GCP/Local, Swagger, RateLimiter, liveSessionEmitter
    ├── models/               # SQL table repositories & mappers (OCPP + Jakhar + AuthV1)
    ├── middleware/           # Bot shield, CORS, body/multipart, auth/RBAC, GlobalResponse, error handler
    ├── services/             # OCPP handlers, CostCalculator, CostNotifier, TransactionService, financialUtils, settlementUtils, AuthV1, PayU/JigroPay, PDF/Invoice, Cron jobs
    ├── routes/               # Express routers for all Data/Message/Jakhar/AuthV1/Owner/Tech/Screen/Bookmark/Health APIs
    ├── websockets/           # OCPP WebSocketNetworkConnection (ws), Socket.IO (/socket.io), EV Live Socket (/data/ev/charging/:bookingId/socket)
    └── app.js / server.js    # Express app assembly, graceful shutdown, startup self-healing
```

---

## 3. Exact Middleware Execution Order

In the Fastify source, hooks and plugins execute in this exact sequence on incoming HTTP requests:

1. **Bot Shield (`onRequest` #1 — `ApiAuthPlugin.ts`)**: Rejects `403` if URL contains `.env`, `phpmyadmin`, `cgi-bin`, `wp-admin`, `setup.php`, `.git`, `config.json`, `eval-using-main-module`, `actuator`.
2. **CORS (`@fastify/cors`)**: `origin: '*'`, `methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']`.
3. **Socket.IO Hijack & Path Rewrite (`onRequest` #2 — `citrineOSServer.ts:288-308`)**:
   - Paths starting with `/socket.io` are hijacked directly to `io.engine.handleRequest(req, res)`.
   - Logs `[API HIT] <METHOD> <URL>`.
   - Rewrites exact paths `/user/bookings`, `/api/v1/user/bookings`, `/v1/user/bookings` → `/data/ev/bookings?<query>`.
4. **Global Auth & RBAC (`onRequest` #3 — `ApiAuthPlugin.ts`)**:
   - Skips `OPTIONS` and `isExcludedRoute(url, method)`.
   - Runs `authenticateToken` (JWT verify -> `currentSessionId` single-session check -> `User.status` check) and `authorizeUser` (`rbac-rules.json` role/method/path match).
   - *(Note: Legacy code fell back to `jwt.decode` on signature failure; migrated code enforces signature verification — see Security Fixes.)*
5. **Body / Multipart / Static Parsing**:
   - JSON (`bodyLimit: 20MB`), URL-encoded form (`@fastify/formbody`, for PayU callbacks), Multipart (`20MB` max fileSize), Static `/uploads/*` across upload roots.
6. **Validation (`Ajv` / Route `preValidation`)**:
   - Per-route JSON Schema validation (`@fastify/type-provider-json-schema-to-ts` / `OCPPValidator` AJV).
   - `/v1/*` routes (`authV1.routes.ts`) additionally enforce `Idempotency-Key` (`^[A-Za-z0-9_-]{16,128}$`), per-route `bodyLimit` (4KB/8KB), `authenticateAccess`/`authenticateSetup`, and `AuthRateLimiter`.
7. **Route Handler Execution**:
   - `AsDataEndpoint` routes optionally attach `@fastify/auth` `preHandler` if `Authorization` header schema is declared.
8. **Response Serialization (`preSerialization` — `EvAppDataApi.ts:2441-2459`)**:
   - For `/data/ev/*` object payloads (non-Buffer): if not already `{ success, statusCode }`, wraps `statusCode >= 400` in `GlobalResponse.error(...)` and `< 400` in `GlobalResponse.success('Success', payload)`.
   - Other routes return their raw JSON/HTML/buffer payloads directly.
9. **Error Handling (`setErrorHandler` + `AsDataEndpoint` catch)**:
   - `/data/ev/*`: catches thrown/validation errors and sends `GlobalResponse.error(msg, statusCode, error.validation)` (`EvAppDataApi.ts:2462-2469`).
   - `/v1/*`: `AuthError` serialized via `toGlobalResponse` (`authV1.routes.ts`).
   - `AsDataEndpoint` routes: `err.statusCode || 500` sending `err` (`AbstractModuleApi.ts:268`).
10. **Not Found Handler (`setNotFoundHandler` — `citrineOSServer.ts:238-262`)**:
    - Missing `/uploads/*` image extensions (`.png|jpg|jpeg|webp|gif|svg`) → `302` redirect to Unsplash placeholder (`station`/`charger` vs `profile`/`avatar`).
    - Other `/uploads/*` → `404 { success: false, statusCode: 404, message, error: 'Not Found' }`.
    - All other unknown routes → `404 { message: 'Route METHOD:URL not found', error: 'Not Found', statusCode: 404 }`.

---

## 4. Full API Inventory

### 4.1 Core & Health Endpoints (`citrineOSServer.ts`, `SampleAis`)
| Method | Path | Auth | Request / Notes | Responses |
|---|---|---|---|---|
| `GET` | `/health`, `/health/live` | Public | Liveness check (`notReadyThresholdSeconds: 60`) | `200`/`503` `application/health+json` `{ status, checks }` |
| `GET` | `/health/ready` | Public | Checks WS servers, RabbitMQ, Cache, DB pool | `200`/`503` `application/health+json` `{ status, checks }` |
| `GET` | `/docs` (and `/docs/*`) | Public | Swagger UI (when `util.swagger` enabled) | `200` HTML/JSON |
| `GET` | `/uploads/*` | Public | Static uploaded files (`kyc,bank,charger,profile,vehicles,stations`) | `200` file / `302` image placeholder / `404` |
| `GET` | `/advanced_simulator` | Auth | Serves `advanced_simulator.html` | `200` `text/html` / `404` |
| `GET` | `/api/Common/CheckAppVersion` | Public | Query: `platform` (`ios`\|`android`)*, `version?`, `buildNumber?`. Rate limit 10/min/IP | `200 { data }`, `400 { error, message }`, `429`, `500` |
| `GET` | `/data/sampleAis/hello` | Auth | None | `200 { success: true, message }` |
| `GET` | `/data/configuration/bootNotification`, `/data/evdriver/authorize`, `/data/transactions/transactionEvent`, `/data/certificates/getCertificateStatus`, `/data/tenant/systemConfig` | Auth | Compatibility stubs | `200 {}` |
| `GET` | `/data/monitoring/notifyEvent` | Auth | Compatibility stub | `200 []` |

### 4.2 CitrineOS OCPP Data APIs (`/data/<module>/*`)
All `@AsDataEndpoint` modules with endpoints also expose `GET` & `PUT /data/<prefix>/systemConfig` (except `JakharDataApi`, `EvAppDataApi`, `EvAppNotificationApi`, `SmartCharging`, `Tenant`, `Reporting`, `SampleAis`).

- **Certificates (`/data/certificates`)**:
  - `POST /certificateChain` (`?tenantId`, body `{ commonName, organizationName, selfSigned, ... }`) → `200 Certificate[]`
  - `PUT /rootCertificate` (body `{ certificateType, ocppConnectionName, tenantId, callbackUrl?, fileId? }`) → `200 { success: true }`
  - `POST /uploadExistingCertificate` (`?identifier&tenantId&callbackUrl`, body `{ certificate, certificateType, filePath? }`) → `200 InstalledCertificate[]`
  - `POST /regenerateExistingCertificate` (`?identifier&tenantId&callbackUrl`, body `{ installedCertificateId, validBefore? }`) → `200 InstalledCertificate`
- **Configuration (`/data/configuration`)**:
  - `GET|PUT|DELETE /boot` (`?ocppConnectionName&tenantId`, PUT body `BootConfigSchema`) → `200 Boot|BootConfig`
  - `POST /password` (`?tenantId&callbackUrl`, body `{ ocppConnectionName, password?, setOnCharger? }`) → `200 IMessageConfirmation`
  - `GET|DELETE /serverNetworkProfile` (`?ocppConnectionName&tenantId` [+ `&configurationSlot[]` on DELETE]) → `200`
- **EVDriver (`/data/evdriver` & `/evdriver`)**:
  - `GET /data/evdriver/localListVersion` (`?ocppConnectionName&tenantId`) → `200 LocalListVersion`
  - `POST /evdriver/webpayment/initiate` (body `{ identifier, evseId, totp, maxCost?, maxTime?, maxEnergy?, timeout?, tenantId? }`) → `200 { success, stationId, evseId, timeout, limits }` / `401` / `503`
- **Monitoring (`/data/monitoring`)**:
  - `PUT /variableAttribute` (`?tenantId&ocppConnectionName&setOnCharger`, body `ReportDataType`) → `200 VariableAttribute[]`
  - `GET|DELETE /variableAttribute` (`?ocppConnectionName&tenantId&...`) → `200 VariableAttribute[]` / string
- **OcppRouter (`/data/ocpprouter`)**:
  - `POST /tlsReload` (`?serverId`) → `200`
  - `POST|GET|DELETE /subscription` → `200 number | Subscription[] | boolean` / `400`
  - `GET|POST|DELETE /websocket` → `200 WebsocketServerConfig([])` / `400` / `404`
  - `PUT|DELETE /websocketMapping` (`?id&path&tenantId`) → `200 WebsocketServerConfig` / `400` / `404`
  - `DELETE /connection` (`?ocppConnectionName&tenantId`) → `200`
- **Transactions (`/data/transactions`)**:
  - `GET /transaction` (`?ocppConnectionName&transactionId&tenantId`) → `200 Transaction`
  - `GET|PUT|DELETE /tariff` (`?tenantId&id?`, PUT body `TariffSchema`) → `200 Tariff([])` / string

### 4.3 CitrineOS OCPP Message APIs (`POST /ocpp/<version>/<module>/<action>`)
All accept query `?identifier=<id|id[]>&tenantId=<1>&callbackUrl?=<url>` and return `200 MessageConfirmation[]` (`[{ success, payload? }]`).

- **1.6 (`/ocpp/1.6/...`)**:
  - `/configuration/`: `triggerMessage`, `changeConfiguration`, `getConfiguration`, `reset`, `changeAvailability`, `updateFirmware`, `signedUpdateFirmware`, `dataTransfer`
  - `/evdriver/`: `remoteStartTransaction`, `remoteStopTransaction`, `unlockConnector`, `clearCache`, `cancelReservation`, `reserveNow`, `sendLocalList`, `getLocalListVersion`
  - `/reporting/`: `getDiagnostics`
  - `/smartcharging/`: `setChargingProfile`, `clearChargingProfile`, `getCompositeSchedule`
- **2.0.1 & 2.1 (`/ocpp/{2.0.1|2.1}/...`)**:
  - `/certificates/`: `certificateSigned`, `installCertificate`, `getInstalledCertificateIds`, `deleteCertificate`
  - `/configuration/`: `setNetworkProfile` (`?websocketServerConfigId`), `clearDisplayMessage`, `getDisplayMessages`, `publishFirmware`, `setDisplayMessage`, `unpublishFirmware`, `updateFirmware`, `reset`, `changeAvailability`, `triggerMessage`, `dataTransfer`
  - `/evdriver/`: `requestStartTransaction`, `requestStopTransaction`, `cancelReservation`, `reserveNow`, `unlockConnector`, `clearCache`, `sendLocalList`, `getLocalListVersion`, `notifyWebPaymentStarted` (2.1 only)
  - `/monitoring/`: `setVariableMonitoring`, `clearVariableMonitoring`, `setMonitoringLevel`, `setMonitoringBase`, `setVariables`, `getVariables`
  - `/reporting/`: `getBaseReport`, `getReport`, `getMonitoringReport`, `getLog`, `customerInformation`
  - `/smartcharging/`: `clearChargingProfile`, `getChargingProfiles`, `setChargingProfile`, `clearedChargingLimit`, `getCompositeSchedule`
  - `/transactions/`: `costUpdated`, `getTransactionStatus`, `setDefaultTariff` (2.1 only)

### 4.4 Auth & Generic OTP APIs (`/v1/*`, `/data/auth/*`, `/auth/*`)
- **Auth V1 (`/v1/*`, self-authenticated, `GlobalResponse` envelope, `Idempotency-Key` on mutating auth flows)**:
  - `POST /v1/auth/otp/request` (`{ mobile, purpose? }`) → `200 { challengeId, expiresIn, resendAvailableIn }`
  - `POST /v1/auth/otp/verify` (`{ challengeId, otp }`) → `200 { nextStep: 'HOME'|'SETUP', ...tokens|setupToken }`
  - `POST /v1/auth/mpin/setup`, `POST /v1/mpin/setup` (`setupToken` + `{ name?, email?, mpin }`) → `200 tokenPair`
  - `POST /v1/auth/token/refresh` (`{ refreshToken }`) → `200 tokenPair`
  - `POST /v1/auth/logout` → `200`
  - `POST /v1/auth/mpin/change`, `POST /v1/mpin/change` (`{ currentMpin, newMpin }`) → `200`
  - `POST /v1/auth/mpin/reset` (`{ challengeId, otp, mpin }`) → `200 tokenPair`
  - `POST /v1/mpin/verify` (`{ mpin }`) → `200`
  - `POST /v1/mpin/reset/request` → `200 { challengeId, sentTo, expiresIn }`
  - `POST /v1/mpin/reset` (`{ challengeId, otp, newMpin }`) → `200`
  - `POST /v1/user/contact/request` (`{ contactType, contactValue }`) → `200 { challengeId, expiresIn }`
  - `POST /v1/user/contact/verify` (`{ challengeId, otp }`) → `200 { isMobileVerified?, isEmailVerified? }`
  - `GET /v1/users/me` → `200` user profile
  - `POST /v1/auth/social/google`, `POST /v1/auth/social/apple` (`{ idToken, email?, fullName?, provider?, fcmToken? }`) → `200`
- **Legacy Auth & Generic OTP (`ApiAuthPlugin` & `OtpController`)**:
  - `POST /data/auth/login` (`{ username, password }`) → `200 { token, user }` or `{ require2FA: true, tempToken }`
  - `POST /data/auth/verify-otp`, `POST /data/auth/resend-otp`, `POST /data/auth/login-otp`, `POST /data/ev/auth/login-otp`, `POST /data/auth/send-otp`
  - `GET /data/auth/profile`, `PUT /data/auth/profile/update`, `POST /data/auth/password/change`, `POST /data/auth/logout`, `GET /data/auth/activity-logs`, `GET /data/admin/settings/activity-logs`, `GET /data/superadmin/settings/activity-logs`
  - `POST /data/admin/auth/password/forgot`, `POST /data/admin/auth/password/reset`
  - `POST /auth/send-otp`, `POST /data/auth/send-otp-generic`, `POST /auth/verify-otp`, `POST /data/auth/verify-otp-generic`

### 4.5 EV Driver App APIs (`/data/ev/*`, `/v1/stations`, `/api/ev/bookmarks*`)
*(All `/data/ev/*` object responses wrapped by `preSerialization` into `GlobalResponse`; auth/status codes preserve `EvAppDataApi` & `EvAppNotificationApi` contracts.)*
- **Discovery & Map**: `GET /v1/stations`, `GET /data/ev/stations`, `GET /data/ev/stations/nearby`, `GET /data/ev/stations/search`, `GET /data/ev/stations/filter`, `GET /data/ev/stations/:id`, `GET /data/ev/stations/:id/chargers`, `GET /data/ev/stations/:id/slots`, `GET /data/ev/chargers/:ocppConnectionName/raw-logs`, `GET /data/ev/places/search`, `POST /data/ev/route/plan`, `POST /data/ev/qr/scan`, `GET /data/ev/home`, `GET /data/ev/search`.
- **Legacy EV Auth & Security**: `POST /data/ev/auth/{login,google,apple,signout,signup,register,send-otp,verify-otp}`, `GET|PUT /data/ev/profile(/:userId)`, `POST /data/ev/profile/change-password`, `DELETE /data/ev/profile/delete-account`, `POST /data/ev/account/delete-request`, `POST /data/ev/profile/password/{send-otp,reset}`, `POST /data/ev/security/mpin/{set,verify,update,send-otp,forgot}`, `GET /data/ev/security/status`, `PUT /data/ev/user/fcm-token`, `POST /data/ev/security/biometric`, `POST /data/ev/security/biometric/login`.
- **Bookings & Live Charging**: `GET /data/ev/bookings` (+ `/user/bookings`, `/api/v1/user/bookings`, `/v1/user/bookings` rewrites), `GET /data/ev/bookings/{upcoming,current,cancelled,history}`, `GET /data/ev/bookings/:id`, `GET /data/ev/bookings/:id/detail`, `GET /data/ev/bookings/item/:id`, `POST /data/ev/bookings/quote`, `POST /data/ev/bookings`, `PUT|POST /data/ev/bookings/:id/cancel`, `POST /data/ev/bookings/:id/rebook`, `GET /data/ev/bookings/:id/review`, `POST /data/ev/bookings/:id/pay`, `GET /data/ev/sessions/:id`, `GET /data/ev/sessions/:id/completed-summary`, `GET /data/ev/bookings/:id/summary`, `POST /data/ev/charging/:bookingId/{set-limit,start,pause,resume,stop}`, `GET /data/ev/charging/:bookingId/live`, `POST /data/ev/charger/:chargerId/clear-cache`.
- **Wallet, Cards, Refunds, Invoices**: `GET /data/ev/wallet`, `POST /data/ev/wallet/add`, `GET /data/ev/wallet/payment-methods`, `GET|POST /data/ev/wallet/cards`, `DELETE /data/ev/wallet/cards/:id`, `POST /data/ev/wallet/topup/initiate`, `GET /data/ev/wallet/topup/:id`, `PUT /data/ev/wallet/topup/:id/status`, `POST /data/ev/wallet/topup/:id/confirm`, `GET /data/ev/wallet/topups`, `GET /data/ev/bookings/:id/refund`, `GET /data/ev/refunds`, `GET /data/ev/refunds/item/:id`, `GET /data/ev/invoices(/user/:userId|/:userId)`, `GET /data/ev/invoices/booking/:bookingId` (+ aliases `/bookings/:bookingId/invoice`, `/invoices/:bookingId/view`, `/invoices/view/:bookingId`), `GET|POST .../download`.
- **Vehicles, Offers, Support, Ratings, Favourites, Bookmarks, Notifications, Reference, Policy**:
  - `POST|GET /data/ev/vehicles`, `GET /data/ev/vehicles/:userId`, `GET /data/ev/vehicles/item/:id`, `PUT|DELETE /data/ev/vehicles/:id`, `PUT /data/ev/vehicles/:id/active`
  - `GET /data/ev/offers`, `POST /data/ev/offers/apply`
  - `GET|POST /data/ev/support`, `POST /data/ev/support/:id/reply`, `GET /data/ev/support/item/:id`, `PUT /data/ev/support/:id/{status,resolve}`
  - `POST /data/ev/ratings`, `GET /data/ev/ratings/station/:stationId`, `POST /data/ev/ratings/:id/{like,dislike}`
  - `GET /data/ev/favourites`, `GET /data/ev/favourites/check/:stationId`, `POST /data/ev/favourites`, `DELETE /data/ev/favourites/:id`
  - `POST|GET /api/ev/bookmarks`, `DELETE /api/ev/bookmarks/:id`, `GET /api/ev/bookmarks/check/:stationId`
  - `GET /data/ev/notifications`, `GET /data/ev/notifications/unread-count`, `PUT /data/ev/notifications/read-all`, `DELETE /data/ev/notifications/delete-all`, `PUT /data/ev/notifications/item/:id/read`, `DELETE /data/ev/notifications/item/:id`, `POST /data/ev/notifications`
  - `GET /data/ev/reference/{states,cities,vehicle-brands,vehicle-models,vehicle-types,charging-types,battery-capacities,ticket-categories,ticket-subcategories}`
  - `GET /data/ev/settings`, `GET /data/ev/info/{support,terms,privacy}`, `GET|PUT /data/ev/policy`
  - `GET /data/ev/cron/{run,booking-automation,auto-settlement}`

### 4.6 Payment Gateways (`PayUDataApi.ts`)
- `POST /data/ev/payu/initiate`, `GET|POST /data/ev/payu/{success,failure}`, `POST /data/ev/payu/webhook`, `GET /data/ev/payu/verify/:txnid`, `POST /data/ev/payu/sdk/{verify,hash}`, `GET /payment-{success,failed}`, `GET /payu-test`, `GET /payout-test`, `GET /payment_tester(.html)`
- `POST /data/ev/payu/payout/transfer`, `GET /data/ev/payu/payout/status/:payoutId`, `GET /data/ev/payu/payout/balance`, `POST /data/ev/payu/payout/webhook`
- `GET /data/ev/payment-gateways`, `POST /data/ev/payment/initiate`, `GET|PATCH /data/ev/admin/payment-gateways(/:id)`, `POST /data/ev/admin/payment-gateways/reorder`
- `POST /data/ev/jigropay/webhook`, `GET|POST /data/ev/jigropay/verify/:txnid`
- `GET|POST /data/ev/payment/cron/reconcile-pending`

### 4.7 Admin, SuperAdmin, CRM, Public Website & Uploads (`DataApi.ts`, `AdminDataApi.ts`)
- **Uploads (`POST`)**: `/data/upload`, `/data/superadmin/upload`, `/data/admin/upload`, `/api/station-owner/upload`, `/api/technician/upload`, `/data/crm/upload`, `/api/crm/upload`, `/upload`, `/api/upload`, `/data/crm/onboarding/upload`, `/api/crm/onboarding/upload`.
- **Admin/SuperAdmin (`/data/admin/*`, `/data/superadmin/*`)**: Dashboard stats/charts/recent-activity, Approvals (`GET /approvals`, `POST /approvals/:id/action`), Users CRUD/suspend/reset/deactivate/permissions (`ev`, `owners`/`station-owners`, `admins`, `technicians`, `land-owners`), Land-owner wallet/settlements/bookings/sessions, Expenses CRUD, Invoices & invoice download, Stations & Chargers CRUD/status/QR/purge-data, Bookings/Live sessions/Refunds/Wallet adjust & bank-refund/Revenue/Reports/Settlements (`approve`/`pay`/`reject`), Commission config, Offers/Campaigns/Notifications, Support tickets, Masters (`charger-types`, `connector-types`, `station-types`, `pricing-plans`, `notification-templates`, `locations`, `document-types`, `support-categories`, `vehicle/{brands,models}`, `offer-categories`, `commissions`), Gov energy rates, Roles & 2FA config, Blogs, Website queries/partner-requests, Public contact-info/policy, App version config (`GET|PUT /data/admin/app-version`), Account delete requests, Global search.
- **CRM Onboarding (`/data|api/crm/*`, `/data|api/crm-requests*`, `/data/{admin,superadmin}/crm-requests*`)**: Submit onboarding, update onboarding/station/owner/charger, list requests/rejections/owners/stations/chargers, charger requests, approve/reject actions.

### 4.8 Station Owner, Technician & Station Screen (`apps/Server/src/*`)
- **Station Owner (56 routes)**: `/api/station-owner/auth/profile`, `/settings/{activity-logs,devices,devices/:deviceId,profile,change-password}`, `/profile`, `/dashboard/{stats,customer-visits,charger-performance,recent-activity,live-sessions}`, `/ev-users`, `/live-sessions`, `/stations`, `/stations/request`, `/requests/station`, `/stations/requests`, `/chargers` (`GET`, `POST`, `POST /request`, `GET /requests`, `POST /:id/status`, `GET /:id/details`, `PUT /:id`), `/bookings` (`GET`, `GET /:id`, `POST /:id/cancel`, `POST /:id/reschedule`, `POST /reschedule`), `/settlements` (`GET`, `GET /:id`, `POST /request`, `POST /:id/raise-issue`), `/api/settlements/{my,request,:id/raise-issue,bank}`, `/reports/generate`, `/support/ticket`, `/support/tickets`, `/maintenance/request`, `/notifications` (`GET`, `POST /read-all`, `POST /:id/dismiss`), `/sessions/:id/stop`, `/live-sessions/:id/{start,stop}`, `/live-sessions/report-issue`, `/marketing/offers` (`GET`, `POST`, `PUT|PATCH|DELETE /:id`).
- **Technician (31 routes)**: `/api/technician/settings/{profile,change-password,activity-logs,devices,devices/:deviceId}`, `/data/superadmin/users/{technicians,admins}/:id/activity-logs`, `/api/technician/stations(/:id)`, `/dashboard-stats`, `/faults` (`GET`, `GET /:id`, `POST /action`, `POST /:id/{accept,complete,resolve,escalate}`, `POST /escalate`), `/history(/:id)`, `/checklist`, `/reports`, `/inventory` (`GET`, `POST /request`, `POST /usage`), `/support` (`GET`, `POST`), `/notifications` (`GET`, `POST /read-all`, `POST /:id/dismiss`).
- **Station Screen (2 routes)**: `GET /api/station-screen/:station_id/status` (`?charger_id`), `GET /api/station-screen/:station_id/full-details`.

---

## 5. WebSocket & Real-Time Protocols

1. **OCPP Charger WebSockets (`ws` — `WebsocketNetworkConnection.ts`)**:
   - **Ports / Profiles:**
     - `0.0.0.0:8081` (securityProfile `0`, no basic auth, `allowUnknownChargingStations: true`, `pingInterval: 60s`)
     - `0.0.0.0:8082` (securityProfile `1`, BasicAuth against `SecurityCtrlr.BasicAuthPassword`, `allowUnknownChargingStations: false`, `pingInterval: 60s`)
     - `0.0.0.0:8443` (securityProfile `2`, TLS + BasicAuth, configured in `docker.ts` only)
     - `0.0.0.0:8444` (securityProfile `3`, mTLS, configured in `docker.ts` only)
   - **Subprotocols:** `['ocpp2.1', 'ocpp2.0.1', 'ocpp1.6']` (closes `1002` if unsupported).
   - **Path:** Last segment = `ocppConnectionName`; if `dynamicTenantResolution`, second-to-last segment resolves `tenantId` via `CacheNamespace.TenantPathMapping` (else `tenantId: 1`).
   - **Frames:** OCPP JSON-RPC `[2, msgId, action, payload]` (Call), `[3, msgId, payload]` (CallResult), `[4, msgId, code, desc, details]` (CallError). Ping/pong keepalive every `pingInterval` seconds; cache TTL `pingInterval * 3`.
2. **Socket.IO Server (`socket.io` on port `8080`, path `/socket.io`)**:
   - **Namespaces & Rooms:**
     - `/` (default): auto-joins `'live-sessions'` & `'overview'`.
     - `/live-sessions`: optional JWT auth; joins `'superadmin'`, `'admin:<userId>'`, or `'owner:<userId>'`.
     - `/overview`: optional JWT auth.
     - `/station-screen` (`StationScreenSocket.ts`): reads `station_id`/`stationId` from query/auth (default `'all'`), joins `'station:<stationId>'`, emits `'connected'` `{ status: 'ok', stationId }`.
   - **Events Emitted (via `liveSessionEmitter` bridge & direct `io.emit` in `stationOwner/routes.ts`)**:
     - `session_start`, `session_update`, `session_end`, `station_status_change`, `charger_connected`, `charger_disconnected`, `offer_notification`, `offer_created`, `booking_created`, `new_notification`.
     - On `/station-screen` room `station:<stationId>`: `charging_start`, `charging_update`, `charging_end`, `status_update`.
3. **EV App Live Charging WebSocket (`ws` on port `8080`, path `/data/ev/charging/:bookingId/socket`)**:
   - Auth via `Authorization` header or `?token=` JWT (must match `booking.userId`).
   - Pushes initial telemetry, `5s` DB poll, and `liveSessionEmitter` `'session_update'` payloads (`EvAppDataApi.formatLiveTelemetryPayload`).

---

## 6. Database Schema, Transactions, Calculation & Timezone Logic

### Schema Overview (PostgreSQL + PostGIS)
- **OCPP / Core Tables (36):** `Tenants`, `TenantPartners`, `AsyncJobStatuses`, `Authorizations`, `LocalListAuthorizations`, `LocalListVersions`, `LocalListVersionAuthorizations`, `SendLocalLists`, `SendLocalListAuthorizations`, `Boots`, `ChangeConfigurations`, `Certificates`, `InstalledCertificates`, `InstallCertificateAttempts`, `DeleteCertificateAttempts`, `ChargingNeeds`, `ChargingProfiles`, `ChargingSchedules`, `CompositeSchedules`, `SalesTariffs`, `ChargingStationSecurityInfos`, `ChargingStationSequences`, `Components`, `Variables`, `ComponentVariables`, `EvseTypes`, `VariableAttributes`, `VariableCharacteristics`, `VariableStatuses`, `Locations` (`GEOMETRY(Point)`), `ChargingStations` (`GEOMETRY(Point)`), `Evses`, `Connectors`, `ServerNetworkProfiles`, `SetNetworkProfiles`, `ChargingStationNetworkProfiles`, `StatusNotifications`, `LatestStatusNotifications`, `MessageInfos`, `OCPPMessages`, `Reservations`, `SecurityEvents`, `Subscriptions`, `Tariffs`, `Transactions`, `TransactionEvents`, `StartTransactions`, `StopTransactions`, `MeterValues`, `VariableMonitorings`, `VariableMonitoringStatuses`, `EventData`.
- **Jakhar EV / Admin / CRM / Portal Tables (43):** `Users`, `Stations`, `StationExpenses`, `StationSettings`, `Chargers`, `ChargerTypes`, `ConnectorTypes`, `Bookings`, `Payments`, `PaymentGatewayConfigs`, `WalletTopUps`, `WalletTransactions`, `SavedCards`, `Invoices`, `Settlements`, `Refunds`, `Offers`, `OfferCategories`, `CommissionRules`, `SupportTickets`, `SupportCategories`, `DocumentTypes`, `Notifications`, `EvNotifications`, `NotificationTemplates`, `Vehicles`, `VehicleBrands`, `VehicleModels`, `Ratings`, `Favourites`, `ApprovalRequests`, `CrmOnboardingRequests`, `ActivityLogs`, `OtpVerifications`, `AppVersionConfigs`, `GovernmentEnergyRates`, `LocationMasters`, `Roles`, `RoleConfigs`, `AccountDeleteRequests`, `orphaned_telemetry`, `WebsiteBlogs`, `WebsiteContactInfo`, `WebsitePartnerRequests`, `WebsiteQueries`, `LoginSessions`.
- **Technician & StationOwner Tables:** `TechnicianFaults`, `TechnicianInspectionChecklists`, `TechnicianInventoryParts`, `TechnicianInventoryRequests`, `TechnicianInventoryUsages`, `TechnicianServiceReports`, `StationOwnerChargerRequests`, `StationOwnerMaintenanceRequests`, `StationOwnerRequests` (plus shared `Users`, `Bookings`, `Settlements`, `SupportTickets`, `EvNotifications`).
- **Auth V1 Tables (8):** `AuthIdentities`, `AuthChallenges`, `AuthSessions`, `AuthRefreshTokens`, `AuthSetupTokens`, `AuthIdempotencyRecords`, `AuthAuditEvents`, `AuthMpinCredentials`.

### Transactions & Concurrency Guards
- `POST /data/ev/bookings`: `FOR UPDATE` on `Chargers`, overlap query, atomic `Offers.usedCount + 1`, atomic `UPDATE "Users" SET "walletBalance" = "walletBalance" - $1 WHERE id = $2 AND "walletBalance" >= $1`.
- Booking finalization (`TransactionsModule._finalizeBooking` & `EvAppDataApi.safeFinalizeBookingWithRefund`): `FOR UPDATE` on `Bookings`, `finalMeterReceived` idempotency guard, `Refund` duplicate guard, atomic wallet refund / overshoot debit, Land Owner rent credit/adjustment.
- Top-up confirmation: `UPDATE "WalletTopUps" SET status = 'success' ... WHERE id = $1 AND status IN ('processing', 'pending')` before crediting `Users.walletBalance`.
- Auth V1: `pg_advisory_xact_lock` on phone/social identity creation, `AuthIdempotencyRecords` replay store, single active session unique partial index `AuthSessions_one_active_per_user_uq`.

### Calculation, Rounding, Decimal & Timezone Logic
- **OCPP `CostCalculator`:** `Money` (`big.js`, `RoundDown`/truncate to `2` decimals; note `Currency` only permits `USD|EUR|CAD|GBP`).
- **`MeterValueUtils`:** Contexts `Transaction.Begin`, `Sample.Periodic`, `Transaction.End`; prioritizes `Register` (`latest - meterStart`) > `Interval` (sum) > `Net`; `WH` scaled by `10^-3`, `KWH` by `10^0`.
- **EV Booking Pricing (`computeBookingPricing`):** `round2(x) = Math.round((x + Number.EPSILON) * 100) / 100`. GST = `18%` default. Reverse pricing derives `energyCharge` from `targetAmount / (1 + gstPercent/100)`.
- **Finalization Overshoot Rule:** If `actual > reservedTotal` by `<= ₹5.00`, cap `actual = reservedTotal` (absorbed); if `> ₹5.00`, debit user wallet (`Overshoot Recovery`).
- **Zero-Divergence Financial Splits (`financialUtils.ts`):** `calculateSessionFinancials` keeps unrounded floats so `superAdmin + admin + owner + landOwner + gateway == grandTotal` within `1e-6`. Effective rates multiply by `(1 + commissionGstRate/100)` (`18%`).
- **Settlements (`settlementUtils.ts`):** `7`-day hold (`SETTLEMENT_HOLD_DAYS`), `1%` TDS for `LAND_OWNER`, PayU payout fee (`₹5` fixed default + `18%` GST = `₹5.90`).
- **Timezones:** OCPP & Auth V1 use UTC ISO strings; `AdminDataApi` `runNotificationScheduleCron` & `runAutoSettlementCron` explicitly use IST (`+05:30`, Monday IST weekday check).

---

## 7. Environment Variables, Background Jobs & Lifecycle Hooks

### Environment Variables
- **Bootstrap & Config:** `APP_NAME` (`all`), `APP_ENV` (`local`|`docker`|`production`), `NODE_ENV`, `DEPLOYMENT_TARGET`, `READ_ONLY_DB`, `CITRINEOS_*` dynamic overrides, `BOOTSTRAP_CITRINEOS_CONFIG_FILENAME`, `BOOTSTRAP_CITRINEOS_CONFIG_DIR`, `BOOTSTRAP_CITRINEOS_DATABASE_{HOST,PORT,NAME,DIALECT,USERNAME,PASSWORD,SYNC,ALTER,FORCE,MAX_RETRIES,RETRY_DELAY,POOL_*,SSL_*}`, `BOOTSTRAP_CITRINEOS_FILE_ACCESS_{TYPE,LOCAL_*,S3_*,GCP_*}`, `CITRINEOS_USE_DRIZZLE_SECURITY_EVENT`, `INSTANCE_IDENTIFIER`.
- **DB Fallback:** `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_DATABASE`, `DB_USER`, `DB_USERNAME`, `DB_PASS`, `DB_PASSWORD`, `DB_DIALECT`.
- **Auth & Security:** `JWT_SECRET`, `JWT_EXPIRES_IN` (`30d`), `AUTH_V1_ENABLED`, `AUTH_V1_OTP_PEPPER`, `AUTH_V1_TRUST_PROXY`, `AUTH_V1_TEST_NUMBERS`, `AUTH_DISABLE_LEGACY_BIOMETRIC_LOGIN`.
- **Comms & Integrations:** `EMAIL_USER`, `EMAIL_PASS`, `EMAIL_FROM`, `EMAIL_FROM_NAME`, `SMS_API_KEY`, `SMS_SENDER_ID`, `GOOGLE_MAPS_API_KEY`, `SOCKET_IO_PATH` (`/socket.io`).
- **Payments:** `PAYU_MODE`, `PAYU_ENVIRONMENT`, `PAYU_MERCHANT_KEY_{TEST,PROD}`, `PAYU_MERCHANT_SALT_{TEST,PROD}`, `PAYU_{SUCCESS,FAILURE,WEBHOOK}_URL`, `FRONTEND_{SUCCESS,FAILURE}_URL`, `PAYU_PAYOUT_{MODE,CLIENT_ID,CLIENT_SECRET,MERCHANT_ID}`, `JIGROPAY_{MEMBER_CODE,API_KEY,SECRET_KEY,BASE_URL}`.

### Background Jobs & Lifecycle Hooks
- **Startup Hooks (`citrineOSServer.ts`):**
  1. `initDb()` + `ALTER TABLE` auto-heal on `Chargers`, `Users`, `Bookings`, `SupportTickets`, `Stations`, `Invoices`, `Settlements` (unless `READ_ONLY_DB=true`).
  2. `_syncWebsocketConfig()` upserts `ServerNetworkProfiles`.
  3. `setTimeout(5000)` → `EvAppDataApi.reconcileOrphanedSessionsOnStartup()`.
  4. `EvAppDataApi` `startBookingReconciliationJob()` runs immediately + every `30m`.
- **Periodic Intervals:**
  - `stationOwner/routes.ts`: `5s` — `checkAndCancelExpiredBookings()` + live session duration/telemetry updates.
  - `AdminDataApi.ts`: `30s` delay then `15s` — `runOfferScheduleCron()` + `runNotificationScheduleCron()`.
  - `EvAppDataApi.ts`: `60s` — `runFailSafeCron()` + `runBookingAutomationCron()` + `runAutoSettlementCron()`; `5s` per open charging WS socket.
  - `PayUDataApi.ts`: `5m` — `reconcilePendingTopUps()`.
  - `WebhookDispatcher.ts`: `3m` — reload `Subscriptions`.
  - `auth-v1/index.ts`: `1h` — `purgeExpired()`.
  - `Transactions` `CostNotifier`: per-transaction `costUpdatedInterval` (`60s`); `predictiveAutoStopTimers` (`setTimeout`); `disconnectGraceTimers` (`60s`).
- **Shutdown Hooks (`SIGINT`, `SIGTERM`, `SIGQUIT`):** Stops health checks (`30s` force exit timer), closes Socket.IO, HTTP server, OCPP WS servers, RabbitMQ channels/connection, DB pool.

---

## 8. Risks, Non-1:1 Mappings & Open Questions

### Non-1:1 Mappings & Technical Risks
1. **No ORM (`pg` raw SQL vs Sequelize/Drizzle):** Must manually map camelCase JS attributes (`"tenantId"`, `"walletBalance"`, etc. — PostgreSQL columns are mixed-case quoted identifiers!) and replicate Sequelize `defaultScope` filters (`status != 'Deleted'`), `BeforeCreate` hooks (`resolveStationId`, `setDefaultTenant`), and `AfterUpdate` hook (`ApprovalRequest` `NEW_CHARGER` → `Charger`/`Evse`/`Connector` creation).
2. **`pg` Numeric Handling:** `pg` returns `DECIMAL`/`NUMERIC`/`BIGINT` as strings by default (`pg` OID 1700/20). Use `decimal.js` for financial/energy math and preserve exact numeric/float formatting expected by existing JSON contracts.
3. **PostGIS `GEOMETRY(Point)`:** `Locations` & `ChargingStations` use PostGIS `POINT` (`docker.ts` uses `postgis/postgis:16-3.5`). Native PostgreSQL requires PostGIS extension enabled, or explicit fallback SQL.
4. **Node 20+ vs `crypto.argon2`:** `auth-v1/mpin.ts` calls `crypto.argon2` (Node >= 24.7). On Node 20/22 LTS, we must use the `argon2` npm package (compatible PHC `$argon2id$v=19$m=19456,t=2,p=1$...` strings).
5. **Fastify Route Quirks in Express:**
   - Wildcard/colon routing, `preSerialization` `/data/ev/*` envelope wrapper, `setNotFoundHandler` `/uploads/*` image redirects, and `20MB` upload limits must be reproduced via Express middleware.
   - `AbstractModuleApi` AJV schema coercion vs Express AJV middleware (strictly preserve OCPP validation tolerance such as skipping `FormatViolation` on `MeterValues`).
6. **Known Security Flaws to Fix in `/migrated` (Without Altering Contracts):**
   - Remove `jwt.decode` fallback in `OIDCAuthProvider`, `technician/routes.ts`, `stationOwner/routes.ts`, and `AdminDataApi._getAdminScopeIds`; enforce `jwt.verify` with required `JWT_SECRET` (no hardcoded `'Mcurve@123'` or default prod fallback).
   - Remove hardcoded Super Admin password bypass (`Super@123`), hardcoded OTP `'123456'` bypass on `/mpin/forgot`, empty/autofill password bypasses, and `/payu-test`/`/payout-test` embedded JWTs.
   - Protect `/data/ev/admin/payment-gateways*`, `/data/ev/wallet/add`, `/data/ev/payu/sdk/hash`, `/data/ev/payu/sdk/verify` (always verify via PayU API/hash), `/data/ev/payu/success` (reject invalid hash), `/data/ev/jigropay/webhook` / `/data/ev/payu/payout/webhook` (signature/verification check), `/data/ev/policy` (`PUT`), `/data/ev/invoices*`, and IDOR endpoints (`profile/:userId`, `cards/:id`, `vehicles/:id`, `notifications/item/:id`, `station-owner/*`).
   - Fix SQL string interpolation (`AdminDataApi.ts` `INSERT INTO` literals), unescaped HTML/email XSS (`PayUDataApi.ts`, `AdminDataApi.ts`, `DataApi.ts`), unrestricted file upload extensions, and mass assignment (`createUser`, `updateUser`).
7. **Known Source Bugs to Preserve (Logged for `PROGRESS.md`):**
   - `stationOwner/routes.ts:2395`: `GET /api/station-owner/stations/requests` references `request` when param is `_request` (throws `500`).
   - `OcppRouter/DataApi.ts:305`: `DELETE /data/ocpprouter/websocket` `if (existingConfigIndex)` skips index `0`.
   - `CostCalculator.ts` / `Currency.ts`: rejects `INR` (supports only `USD|EUR|CAD|GBP`).
   - `EvAppDataApi.ts:13828`: invoice template hardcodes intra-state CGST/SGST split instead of IGST.
   - `Reporting/2/MessageApi.ts`: `getReport` expects single `identifier` while route passes array.

### Questions / Ambiguities Before Phase 2
1. **Security vs. Legacy Unauthenticated Routes:** Some mobile/admin/CRM flows currently rely on excluded routes (e.g., `/data/crm*`, `/upload*`, `/data/ev/stations*`, `/data/ev/invoices*`, `/data/ev/payu/sdk/hash`). Should we keep genuinely public endpoints open (`stations*`, `auth/*`, `public/*`, `payu/success|failure|webhook`, `jigropay/webhook`, `station-screen/*`, `CheckAppVersion`) while locking down admin/CRM/upload/wallet/gateway-config/invoice endpoints behind JWT + RBAC + ownership checks?
2. **Database & Extensions:** Will the native PostgreSQL database have `postgis` installed (for `Locations.coordinates` / `ChargingStations.coordinates`), and should Phase 3 generate a full consolidated DDL script from the 100+ Sequelize migrations?
3. **Node Version & Process Topology:** Target specifies `Node.js 20+ LTS` (whereas `auth-v1` uses Node 24.7+ `crypto.argon2`). Is installing the `argon2` npm package acceptable for Node 20+ compatibility, and should PM2 run the server in single-process `APP_NAME=all` mode (port `8080` + WS `8081`/`8082`, optional `8443`/`8444`) with native RabbitMQ & PostgreSQL?
4. **Phase 4 Parity Data:** There is no `/samples` directory in the repository. Should Phase 4 parity tests use fixtures derived from the existing Vitest tests, `swagger_output.json`, and `postman_collection.json`?
