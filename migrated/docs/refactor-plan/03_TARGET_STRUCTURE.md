# 03 — Target Domain-Driven Module Structure

**Goal:** Reorganize `migrated/src/` from horizontal technical layers (`routes/`, `services/jakhar-*`, `models/`) into clean, domain-owned modules while keeping 100% identical public URLs, HTTP statuses, request/response shapes, DB queries, logs, and middleware order.

---

## 1. Proposed Top-Level Folder Structure (`migrated/src/`)

```text
src/
├── app.js                         # Express app factory, middleware chain, startup self-heal & cron wiring
├── server.js                      # Bootstraps config, DB, cache, RMQ, OCPP WS, HTTP, Socket.IO, graceful shutdown
├── common/                        # Shared infrastructure only (zero business-domain logic)
│   ├── assets/                    # Static logos & TLS/ACME certificate assets (src/assets/*)
│   ├── config/                    # Env, BootstrapConfig, SystemConfig, BrandConfig, RBAC rules, Swagger spec
│   ├── db/                        # pg.Pool, sqlBuilder, autoHeal, health check service
│   ├── middleware/                # botShield, requestRewrite, authMiddleware, upload, responseWrapper, errorHandler, validate, trafficRecord
│   ├── models/                    # BaseRepository, appModels registry (ex-JakharModels), shared domain model definitions
│   ├── integrations/              # storage (local/S3/GCP), email + emailTemplates, sms, firebase, queue (RMQ), cache
│   ├── utils/                     # logger, decimal, crypto, escape, rateLimiter, safeMode, trafficRecorder, validation
│   ├── cron/                      # Cron scheduler & job orchestrator (delegating to domain services)
│   ├── realtime/                  # Socket.IO server & liveSessionEmitter hub
│   └── docs/                      # Swagger UI router & public health/stub router
├── auth/                          # Auth V1, Legacy EV & Portal auth, OTP, MPIN, Social OIDC, sessions, RBAC
├── ocpp/                          # Core OCPP 1.6/2.0.1/2.1 router, WS transport, 9 modules, OCPP repos & schemas
├── ev-app/                        # EV Consumer APIs (/v1/stations, /data/ev/*), bookings, live charging, wallet, vehicles, bookmarks, notifications
├── payments/                      # PayU, JigroPay, payouts, settlement math, financialUtils, GST/PDF/HTML invoices
├── superadmin/                    # SuperAdmin-exclusive routes, approvals, masters, finance views, systemConfig
├── admin/                         # Admin portal routes, dashboard/auth, stations/chargers, finance, users, reports, website/public
├── station-owner/                 # Station Owner portal APIs (/api/station-owner/*, /api/settlements/*, /data/station-owner/*)
├── technician/                    # Technician app APIs (/api/technician/*) + superadmin tech/admin activity logs
├── crm/                           # CRM onboarding, charger requests, partner requests, support tickets (/data/crm*, /api/crm*, /data/crm-requests*)
└── station-screen/                # Station kiosk APIs (/api/station-screen/*)
```

---

## 2. Dependency & Naming Rules

### Allowed Dependency Matrix (Acyclic DAG)

| Module | May Import From | Must NEVER Import From |
|---|---|---|
| `common/` | Node built-ins, `npm` packages, internal `common/*` submodules | Any domain module (`auth`, `ocpp`, `ev-app`, `payments`, `admin`, `superadmin`, `station-owner`, `technician`, `crm`, `station-screen`) |
| `auth/` | `common/` | `ev-app`, `ocpp`, `payments`, `admin`, `superadmin`, `station-owner`, `technician`, `crm`, `station-screen` |
| `payments/` | `common/` | `ocpp`, `ev-app`, `admin`, `superadmin`, `station-owner`, `technician`, `crm` |
| `ocpp/` | `common/`, `common/hooks` (`appHooks` interface registered at startup) | `ev-app/`, `admin/`, `station-owner/` directly (must invoke via `appHooks`!) |
| `ev-app/` | `common/`, `payments/` (`InvoiceService`, `financialUtils`), `ocpp/` (outbound `sendCall` & `CacheNamespace` via DI) | `admin/`, `superadmin/`, `station-owner/`, `technician/`, `crm/` |
| `station-screen/` | `common/`, `ev-app/` (metric helpers if needed via DI) | `admin/`, `superadmin/`, `payments/`, `crm/` |
| `technician/` | `common/` | `ev-app/`, `admin/`, `superadmin/`, `station-owner/`, `crm/` |
| `station-owner/` | `common/`, `auth/` (`LegacyPortalAuthService`), `payments/` (`financialUtils`, `settlementUtils`), `ev-app/` (`calculateSessionMetrics`), `admin/` (shared charger `dispatchChangeAvailability` helper moved to `ocpp/` or `common/`) | `superadmin/`, `crm/`, `technician/` |
| `crm/` | `common/`, `auth/` (`LegacyPortalAuthService`), `payments/` (`financialUtils`) | `superadmin/`, `station-owner/`, `technician/` |
| `admin/` | `common/`, `auth/`, `payments/`, `ev-app/` (`EvStationService` helpers), `ocpp/` (outbound `ChangeAvailability` via DI) | `superadmin/` |
| `superadmin/` | `common/`, `admin/` (reuses shared station/charger/user/finance services), `crm/` (charger/onboarding approvals), `technician/` (activity logs) | `ev-app/` directly |

### Naming Conventions
- **Zero brand names** in folders, filenames, classes, or exported symbols (`Jakhar*` -> domain name or `App*`; `CitrineExpressServer` -> `EvCmsServer` with temporary re-export alias).
- **Domain file pattern:** `<domain>/<feature>.routes.js`, `<domain>/<Feature>Service.js`, `<domain>/<Feature>Repository.js`, `<domain>/index.js`.
- **Target max file size:** `<= 600` lines per service/router file; split multi-concern files into feature-sized modules.

---

## 3. Complete Current-to-Target File Mapping (`145` Entries in `migrated/src/`)

### A. Entrypoints, Health, Config, DB, Middleware, Models, Utils (`common/` & root)

| Current Path (`src/...`) | Target Path (`src/...`) | Reason |
|---|---|---|
| `app.js` | `app.js` | Root Express assembly + middleware order |
| `server.js` | `server.js` | Root server lifecycle (`EvCmsServer`) |
| `assets/*` | `common/assets/*` | Static logos & TLS/ACME certs |
| `config/index.js` | `common/config/index.js` | Shared config loader & exports |
| `config/bootstrapConfig.js` | `common/config/bootstrapConfig.js` | DB & storage bootstrap config |
| `config/defaultConfig.js` | `common/config/defaultConfig.js` | SystemConfig defaults |
| `config/defineConfig.js` | `common/config/defineConfig.js` | Env override merger |
| `config/configStore.js` | `common/config/configStore.js` | Local `config.json` store |
| `config/constants.js` | `common/config/constants.js` | OCPP enums & EventGroup |
| `config/systemConfigSchema.js` | `common/config/systemConfigSchema.js` | Zod SystemConfig schema |
| `config/rbacRules.js` | `common/config/rbacRules.js` | RBAC URL matcher & loader |
| `config/authV1Constants.js` | `auth/authV1Constants.js` | Auth V1 constants belong in `auth/` |
| `config/swagger-spec.json` | `common/docs/swagger-spec.json` | Generated OpenAPI spec |
| *(new)* | `common/config/brandConfig.js` | Centralized white-label env + DB brand config |
| `db/index.js` | `common/db/index.js` | DB barrel |
| `db/pool.js` | `common/db/pool.js` | `pg.Pool`, `withTransaction`, advisory locks |
| `db/sqlBuilder.js` | `common/db/sqlBuilder.js` | Parameterized SQL builder |
| `db/autoHeal.js` | `common/db/autoHeal.js` | Startup additive `ALTER TABLE` |
| `health/HealthCheckService.js` | `common/docs/HealthCheckService.js` | Liveness & readiness probes |
| `routes/healthRouter.js` | `common/docs/healthRouter.js` | `/health*`, `/status`, simulator HTML, stubs |
| `routes/swaggerRouter.js` | `common/docs/swaggerRouter.js` | `/docs` Swagger UI & `/docs/json` |
| `routes/index.js` | `routes/index.js` *(thin domain router registry)* | Mounts each domain's router in identical order |
| `routes/routeUtils.js` | `common/http/routeUtils.js` *(shared helpers)* + `container.js` *(DI assembly)* | Separates Express helpers from cross-domain DI wiring |
| `middleware/index.js` | `common/middleware/index.js` | Middleware barrel |
| `middleware/botShield.js` | `common/middleware/botShield.js` | Blocks `.env`/scanner probes |
| `middleware/requestRewrite.js` | `common/middleware/requestRewrite.js` | Legacy `/user/bookings` URL rewrites |
| `middleware/authMiddleware.js` | `common/middleware/authMiddleware.js` | JWT `jwt.verify` & RBAC guard |
| `middleware/upload.js` | `common/middleware/upload.js` | Multer 20MB upload & `/uploads` fallback |
| `middleware/responseWrapper.js` | `common/middleware/responseWrapper.js` | `/data/ev/*` `GlobalResponse` wrapper |
| `middleware/errorHandler.js` | `common/middleware/errorHandler.js` | Centralized 404 & error envelopes |
| `middleware/validate.js` | `common/middleware/validate.js` | AJV schema validation middleware |
| `middleware/trafficRecord.js` | `common/middleware/trafficRecord.js` | Redacted traffic recording hook |
| `models/index.js` | `common/models/index.js` | Model/repository barrel |
| `models/BaseRepository.js` | `common/models/BaseRepository.js` | Shared CRUD SQL repository |
| `models/jakhar/JakharModels.js` | `common/models/appModels.js` *(+ split domain repos)* | De-brand `createJakharModels` -> `createAppModels`; move `ApprovalRequestRepository` hook to `admin/` |
| `utils/index.js` | `common/utils/index.js` | Utils barrel |
| `utils/logger.js` | `common/utils/logger.js` | Daily categorized file logger |
| `utils/decimal.js` | `common/utils/decimal.js` | `Decimal`, `round2`, `Money`, `Currency` |
| `utils/escape.js` | `common/utils/escape.js` | `escapeHtml` XSS helper |
| `utils/crypto.js` | `common/utils/crypto.js` | Argon2id, PBKDF2, AES-GCM, HMAC |
| `utils/rateLimiter.js` | `common/utils/rateLimiter.js` | SimpleRateLimiter |
| `utils/safeMode.js` | `common/utils/safeMode.js` | `SAFE_TEST_MODE` guards & masking |
| `utils/trafficRecorder.js` | `common/utils/trafficRecorder.js` | NDJSON traffic redactor |
| `utils/validation.js` | `common/utils/validation.js` | `GlobalResponse`, `normalizeIndianMobile`, etc. |
| `utils/cache.js` | `common/integrations/cache.js` | `MemoryCache` & `RedisCache` |
| `utils/queue.js` | `common/integrations/queue.js` | `RabbitMQ` sender/receiver/channel manager |
| `utils/storage.js` | `common/integrations/storage.js` | Local / S3 / GCP file storage |
| `utils/sms.js` | `common/integrations/sms.js` | Fortius SMS gateway |
| `utils/email.js` | `common/integrations/email.js` | Nodemailer SMTP client |
| `utils/emailTemplates.js` | `common/integrations/emailTemplates.js` | HTML email templates (using `BrandConfig`) |
| `utils/firebase.js` | `common/integrations/firebase.js` | Firebase Admin FCM + OIDC JWKS verifier |
| `utils/meterValueUtils.js` | `ocpp/transactions/meterValueUtils.js` | OCPP MeterValues parser (OCPP-specific) |
| `utils/ocppValidator.js` | `ocpp/validation/ocppValidator.js` | AJV OCPP schema validator |
| `utils/payu.js` | `payments/payu/payuCrypto.js` | PayU SHA-512 hash & payout URLs |
| `websockets/index.js` | `common/realtime/index.js` | WebSocket upgrade dispatcher |
| `websockets/socketIoServer.js` | `common/realtime/socketIoServer.js` | Socket.IO namespaces (`/`, `/live-sessions`, `/overview`, `/station-screen`) |
| `websockets/evLiveChargingWs.js` | `ev-app/charging/evLiveChargingWs.js` | EV live telemetry WS `/data/ev/charging/:bookingId/socket` |
| `websockets/WebsocketNetworkConnection.js` | `ocpp/transport/WebsocketNetworkConnection.js` | OCPP WS server (9081/9082/9443/9444) |
| `websockets/authenticator.js` | `ocpp/transport/authenticator.js` | OCPP WS Security Profile filters |
| `websockets/TlsCertificateManager.js` | `ocpp/transport/TlsCertificateManager.js` | OCPP TLS/mTLS cert loader & reloader |

### B. `ocpp/` Domain

| Current Path (`src/...`) | Target Path (`src/...`) | Reason |
|---|---|---|
| `schemas/*` | `ocpp/schemas/*` | OCPP 1.6 / 2.0.1 / 2.1 JSON schemas |
| `models/ocpp/RepositoryStore.js` | `ocpp/repositories/RepositoryStore.js` | OCPP repository registry |
| `models/ocpp/CoreRepositories.js` | `ocpp/repositories/CoreRepositories.js` | Auth, Boot, Tariff, Subscription, ServerNetworkProfile |
| `models/ocpp/DeviceModelRepository.js` | `ocpp/repositories/DeviceModelRepository.js` | Component/Variable/Evse/Connector |
| `models/ocpp/ExtendedRepositories.js` | `ocpp/repositories/ExtendedRepositories.js` | Certs, Monitoring, SmartCharging, LocalList, Reservations |
| `models/ocpp/LocationRepository.js` | `ocpp/repositories/LocationRepository.js` | Location & ChargingStation |
| `models/ocpp/TransactionEventRepository.js` | `ocpp/repositories/TransactionEventRepository.js` | Transaction, Start/Stop, MeterValue |
| `routes/ocppRouter.js` | `ocpp/routes/ocppData.routes.js` + `ocpp/routes/ocppMessage.routes.js` | Split Data APIs (`/data/*`) & Message APIs (`/ocpp/*`) |
| `routes/ocppActionDispatch.js` | `ocpp/routes/ocppActionDispatch.js` | Outbound OCPP command controller |
| `services/core-ocpp/index.js` | `ocpp/index.js` | OCPP domain barrel |
| `services/core-ocpp/base.js` | `ocpp/base/AbstractModule.js` + `common/hooks/appHooks.js` | Separate `AbstractModule` from `appHooks` |
| `services/core-ocpp/mappers.js` | `ocpp/base/mappers.js` | OCPP protocol mappers |
| `services/core-ocpp/validators.js` | `ocpp/validation/validators.js` | OCPP business validators |
| `services/core-ocpp/SampleAisModule.js` | `ocpp/SampleAisModule.js` | Sample AIS stub module |
| `services/core-ocpp/router/MessageRouterImpl.js` | `ocpp/router/MessageRouterImpl.js` | OCPP Call/CallResult/CallError router |
| `services/core-ocpp/router/WebhookDispatcher.js` | `ocpp/router/WebhookDispatcher.js` | OCPP webhook dispatcher |
| `services/core-ocpp/certificates/CertificatesModule.js` | `ocpp/certificates/CertificatesModule.js` | Certificates OCPP handlers |
| `services/core-ocpp/certificates/CertificateAuthorityService.js` | `ocpp/certificates/CertificateAuthorityService.js` | CA signing orchestration |
| `services/core-ocpp/certificates/CertificateUtil.js` | `ocpp/certificates/CertificateUtil.js` | X.509 generation helpers |
| `services/core-ocpp/certificates/InstallCertificateHelperService.js` | `ocpp/certificates/InstallCertificateHelperService.js` | Certificate install helpers |
| `services/core-ocpp/certificates/AcmeClient.js` | `ocpp/certificates/AcmeClient.js` | ACME Let's Encrypt client |
| `services/core-ocpp/certificates/HubjectClient.js` | `ocpp/certificates/HubjectClient.js` | Hubject ISO-15118 client |
| `services/core-ocpp/configuration/ConfigurationModule.js` | `ocpp/configuration/ConfigurationModule.js` | Boot, Heartbeat, Config, Display, Firmware |
| `services/core-ocpp/configuration/BootNotificationService.js` | `ocpp/configuration/BootNotificationService.js` | Boot status & blacklist service |
| `services/core-ocpp/configuration/DeviceModelService.js` | `ocpp/configuration/DeviceModelService.js` | Device model query helpers |
| `services/core-ocpp/evdriver/EVDriverModule.js` | `ocpp/evdriver/EVDriverModule.js` | Authorize, RemoteStart/Stop, Reserve, LocalList |
| `services/core-ocpp/evdriver/LocalAuthListService.js` | `ocpp/evdriver/LocalAuthListService.js` | Local auth list persistence |
| `services/core-ocpp/evdriver/RealTimeAuthorizer.js` | `ocpp/evdriver/RealTimeAuthorizer.js` | Real-time token authorization |
| `services/core-ocpp/monitoring/MonitoringModule.js` | `ocpp/monitoring/MonitoringModule.js` | Set/GetVariables & VariableMonitoring |
| `services/core-ocpp/monitoring/MonitoringService.js` | `ocpp/monitoring/MonitoringService.js` | Clear monitoring helper |
| `services/core-ocpp/reporting/ReportingModule.js` | `ocpp/reporting/ReportingModule.js` | Reports, Diagnostics, Logs, SecurityEvents |
| `services/core-ocpp/smartcharging/SmartChargingModule.js` | `ocpp/smartcharging/SmartChargingModule.js` | ChargingProfiles & Schedules |
| `services/core-ocpp/smartcharging/InternalSmartCharging.js` | `ocpp/smartcharging/InternalSmartCharging.js` | Profile validation & conflict resolution |
| `services/core-ocpp/tenant/TenantModule.js` | `ocpp/tenant/TenantModule.js` | Tenant module |
| `services/core-ocpp/transactions/TransactionsModule.js` | `ocpp/transactions/` *(split into 4 files — see §4)* | Inbound Tx, MeterValues, Settlement/AutoStop |
| `services/core-ocpp/transactions/TransactionService.js` | `ocpp/transactions/TransactionService.js` | Transaction authorization & lookups |
| `services/core-ocpp/transactions/StatusNotificationService.js` | `ocpp/transactions/StatusNotificationService.js` | StatusNotification & connector updates |
| `services/core-ocpp/transactions/CostCalculator.js` | `ocpp/transactions/CostCalculator.js` | Tariff cost calculator |
| `services/core-ocpp/transactions/CostNotifier.js` | `ocpp/transactions/CostNotifier.js` | CostUpdated scheduler |
| `services/core-ocpp/transactions/Scheduler.js` | `ocpp/transactions/Scheduler.js` | Periodic CostUpdated timer |
| `services/core-ocpp/transactions/SignedMeterValuesUtil.js` | `ocpp/transactions/SignedMeterValuesUtil.js` | OCPP 2.x signed meter signature verifier |
| `services/core-ocpp/transactions/financialBridge.js` | *(merge into `payments/financialUtils.js`)* | Duplicate of `financialUtils.js` |

### C. `auth/`, `ev-app/`, `payments/`, `admin/`, `superadmin/`, `station-owner/`, `technician/`, `crm/`, `station-screen/`

| Current Path (`src/...`) | Target Path (`src/...`) | Reason |
|---|---|---|
| `routes/authRouter.js` | `auth/routes/auth.routes.js` | Split `/v1/auth/*` vs `/data/auth/*` & `/data/ev/auth/*` |
| `services/jakhar-auth/index.js` | `auth/index.js` | Auth barrel |
| `services/jakhar-auth/AuthV1Service.js` | `auth/services/` *(split V1 phone/social/MPIN/session)* | Oversized (1960 lines) |
| `services/jakhar-auth/authV1Errors.js` | `auth/authV1Errors.js` | Standardized AuthError codes |
| `services/jakhar-auth/authV1Helpers.js` | `auth/authV1Helpers.js` | SMS provider, IdempotencyService, JWT helpers |
| `services/jakhar-auth/LegacyEvAuthService.js` | `auth/services/LegacyEvAuthService.js` | Legacy EV auth, profile, MPIN, biometric |
| `services/jakhar-auth/LegacyPortalAuthService.js` | `auth/services/LegacyPortalAuthService.js` | Legacy portal login/2FA/password |
| `services/jakhar-auth/OtpService.js` | `auth/services/OtpService.js` | OTP generation, hashing, cooldown |
| `services/jakhar-auth/passwordValidator.js` | `auth/passwordValidator.js` | Password policy validation |
| `routes/evRouter.js` | `ev-app/routes/` *(split stations, bookings/charging, wallet/consumer)* | EV App REST endpoints |
| `services/jakhar-ev/index.js` | `ev-app/index.js` | EV App barrel |
| `services/jakhar-ev/EvStationService.js` | `ev-app/stations/` *(split discovery/routing + details/QR)* | Oversized (1815 lines) |
| `services/jakhar-ev/stationsV1.js` | `ev-app/stations/stationsV1.js` | `/v1/stations` mapper |
| `services/jakhar-ev/ReverseGeocoder.js` | `ev-app/stations/ReverseGeocoder.js` | Google Maps/Nominatim geocoder |
| `services/jakhar-ev/referenceData.js` | `ev-app/reference/referenceData.js` | Static states/cities/vehicle models |
| `services/jakhar-ev/EvBookingChargingService.js` | `ev-app/charging/` *(split bookings vs charging/finalization)* | Oversized (2512 lines) |
| `services/jakhar-ev/EvWalletService.js` | `ev-app/wallet/EvWalletService.js` | Wallet balance, top-ups, saved cards |
| `services/jakhar-ev/EvConsumerService.js` | `ev-app/consumer/EvConsumerService.js` | Vehicles, ratings, favourites, support, policy |
| `services/jakhar-ev/EvNotificationService.js` | `ev-app/notifications/EvNotificationService.js` | EV user notifications |
| `routes/payuRouter.js` | `payments/routes/payments.routes.js` | PayU, JigroPay, gateway admin & payouts |
| `services/jakhar-finance/index.js` | `payments/index.js` | Payments barrel |
| `services/jakhar-finance/PayUFinanceService.js` | `payments/services/PayUFinanceService.js` | PayU checkout, verify, webhook, payout |
| `services/jakhar-finance/paymentGateways.js` | `payments/gateways/paymentGateways.js` | Gateway registry, PayU & JigroPay providers |
| `services/jakhar-finance/financialUtils.js` | `payments/settlement/financialUtils.js` | Commission & GST math (single source of truth) |
| `services/jakhar-finance/settlementUtils.js` | `payments/settlement/settlementUtils.js` | Partner balance & payout execution |
| `services/jakhar-finance/InvoiceService.js` | `payments/invoices/InvoiceService.js` | Charging invoice generation & HTML/PDF |
| `services/jakhar-finance/invoiceTemplate.js` | `payments/invoices/invoiceTemplate.js` | HTML invoice template (BrandConfig) |
| `services/jakhar-finance/pdfGenerator.js` | `payments/invoices/pdfGenerator.js` | HTML->PDF / PDFKit wrapper |
| `routes/adminRouter.js` | `admin/routes/admin.routes.js` | Admin portal & `/data/public/*` / `/data/website/*` |
| `routes/superadminRouter.js` | `superadmin/routes/superadmin.routes.js` | SuperAdmin routes |
| `routes/crmRouter.js` | `crm/routes/crm.routes.js` | CRM onboarding & charger request routes |
| `routes/stationOwnerRouter.js` | `station-owner/routes/stationOwner.routes.js` | Station Owner & `/api/settlements/*` routes |
| `routes/technicianRouter.js` | `technician/routes/technician.routes.js` | Technician & activity-log routes |
| `routes/stationScreenRouter.js` | `station-screen/routes/stationScreen.routes.js` | Station screen kiosk routes |
| `services/jakhar-admin/index.js` | *(replaced by each domain's `index.js`)* | Removes catch-all `jakhar-admin` bucket |
| `services/jakhar-admin/AdminDashboardAuthService.js` | `admin/auth/AdminDashboardAuthService.js` + `admin/dashboard/AdminDashboardService.js` | Separates auth/scope from dashboard charts |
| `services/jakhar-admin/AdminStationsChargersService.js` | `admin/stations/` + `admin/chargers/` + `superadmin/masters/` | Splits Stations, Chargers, Operations, Masters |
| `services/jakhar-admin/AdminFinanceService.js` | `admin/finance/` + `superadmin/finance/` + `payments/invoices/` | Splits Admin/SuperAdmin finance & land-owner views |
| `services/jakhar-admin/AdminUsersService.js` | `admin/users/` + `superadmin/approvals/` | Splits User CRUD, Approvals, Roles |
| `services/jakhar-admin/PortalCrmSupportService.js` | `crm/` + `admin/support/` + `admin/reports/` + `admin/website/` + `admin/marketing/` | Breaks up 6,045-line multi-domain monolith |
| `services/jakhar-admin/StationOwnerService.js` | `station-owner/services/` *(split auth, dashboard, assets, settlements, support)* | Breaks up 5,248-line monolith |
| `services/jakhar-admin/TechnicianService.js` | `technician/services/` *(split profile, stations/faults, inventory/history)* | Breaks up 2,877-line monolith |
| `services/jakhar-admin/StationScreenService.js` | `station-screen/StationScreenService.js` | Dedicated domain folder |
| `services/jakhar-admin/CronJobsService.js` | `common/cron/CronJobsService.js` | Cross-domain background jobs |

---

## 4. Oversized File Splits, Multi-Domain Files, Duplicates & Dead Code

### A. Oversized Files (>1,000 lines) & Split Plan

| Current File (Lines) | Domains Mixed | Split Into |
|---|---|---|
| `PortalCrmSupportService.js` (6,045) | CRM, Support, Marketing, Reports, Profile, Website/Public, SuperAdmin Approvals | `crm/CrmOnboardingService.js`, `crm/CrmChargerRequestService.js`, `crm/CrmEntityEditService.js`, `admin/support/SupportTicketService.js`, `admin/marketing/MarketingOfferNotificationService.js`, `admin/reports/AnalyticsReportsService.js`, `admin/website/WebsitePublicService.js` |
| `StationOwnerService.js` (5,248) | Owner Auth, Dashboard, Stations/Chargers, Bookings, Settlements, Support/Offers | `station-owner/OwnerAuthProfileService.js`, `station-owner/OwnerDashboardService.js`, `station-owner/OwnerAssetsService.js`, `station-owner/OwnerSettlementService.js`, `station-owner/OwnerSupportOffersService.js` |
| `TransactionsModule.js` (3,358) | OCPP 1.6/2.x Tx handlers, MeterValues, Booking Finalization, Auto-Stop | `ocpp/transactions/TransactionsModule.js` (handlers), `ocpp/transactions/MeterValueProcessor.js`, `ocpp/transactions/TransactionFinalizer.js`, `ocpp/transactions/PredictiveAutoStop.js` |
| `AdminStationsChargersService.js` (2,977) | Stations, Chargers, Operations/Bookings, Tariffs/Connectors, Masters, SuperAdmin views | `admin/stations/AdminStationService.js`, `admin/chargers/AdminChargerService.js`, `admin/operations/AdminOperationsService.js`, `superadmin/masters/MastersService.js` |
| `TechnicianService.js` (2,877) | Tech Profile, Stations, Faults, Inventory, History, SuperAdmin activity logs | `technician/TechProfileService.js`, `technician/TechFaultsStationsService.js`, `technician/TechInventoryHistoryService.js` |
| `AdminFinanceService.js` (2,688) | Revenue, Settlements, Payouts, Wallet/Refunds, Commission, Expenses, PDF Invoice, LandOwner | `admin/finance/AdminRevenueWalletService.js`, `admin/finance/AdminSettlementService.js`, `admin/finance/CommissionExpenseService.js`, `superadmin/finance/LandOwnerService.js` (reuse `payments/invoices/`) |
| `AdminUsersService.js` (2,521) | EV/Owner/Admin/Tech/LandOwner Users, Approvals, Account Deletes, Roles | `admin/users/UserDirectoryService.js`, `admin/users/PartnerManagementService.js`, `superadmin/approvals/ApprovalsService.js`, `superadmin/roles/RolesPermissionsService.js` |
| `EvBookingChargingService.js` (2,512) | Booking CRUD/Quote/Pay/Cancel vs Live Charging/Stop/Grace/Reconcile | `ev-app/bookings/EvBookingService.js`, `ev-app/charging/EvChargingControlService.js`, `ev-app/charging/EvSessionRecoveryService.js` |
| `AuthV1Service.js` (1,960) | Phone OTP, Social OIDC, MPIN, Sessions/Refresh | `auth/services/AuthV1OtpService.js`, `auth/services/AuthV1SocialService.js`, `auth/services/AuthV1MpinSessionService.js` |
| `EvStationService.js` (1,815) | Geospatial search/route vs Station details/QR/slots | `ev-app/stations/EvStationDiscoveryService.js`, `ev-app/stations/EvStationDetailService.js` |
| `AdminDashboardAuthService.js` (1,812) | Portal login/2FA/RBAC scope vs Dashboard KPIs/charts/search | `admin/auth/AdminPortalAuthService.js`, `admin/dashboard/AdminDashboardService.js` |
| `LegacyEvAuthService.js` (1,345) | EV password/OTP login vs profile/MPIN/biometric | `auth/services/LegacyEvLoginService.js`, `auth/services/LegacyEvCredentialService.js` |
| `CronJobsService.js` (1,341) | Booking expiry, Fail-safe, Auto-settlement, Campaigns, Live ticks | `common/cron/CronJobsService.js` (orchestrator calling domain job methods) |
| `PayUFinanceService.js` (1,267) | PayU checkout/webhooks vs PayU payouts vs Gateway admin | `payments/services/PayUCheckoutService.js`, `payments/services/PayUPayoutService.js`, `payments/services/GatewayAdminService.js` |
| `ocppRouter.js` (1,232) | OCPP `/data/*` CRUD vs `/ocpp/{1.6,2.0.1,2.1}/*` | `ocpp/routes/ocppData.routes.js`, `ocpp/routes/ocppMessage.routes.js` |

### B. Duplicated Code Found (Do Not Fix in Phase 9)

1. `services/core-ocpp/transactions/financialBridge.js` (946 lines) duplicates `services/jakhar-finance/financialUtils.js` (`calculateSessionFinancials`, `resolveCommissionAndFeeRates`, `calculateGSTSplit`).
2. `AdminFinanceService.downloadAdminBookingInvoice` (PDFKit builder) duplicates `InvoiceService` / `pdfGenerator.js` invoice generation logic.
3. `getSizeOfRequest` & `getBatches` duplicated in `routes/ocppActionDispatch.js` and `services/core-ocpp/validators.js`.
4. `legacyMpinHash`, `legacyMpinMatches`, `isWeakMpin` duplicated in `authV1Helpers.js` and `utils/crypto.js`.
5. `isBlockedStatus` & `verifyPassword` duplicated across `AuthV1Service.js`, `LegacyEvAuthService.js`, and `LegacyPortalAuthService.js`.
6. `validatePasswordPolicy` duplicated in `passwordValidator.js` and `utils/validation.js`.
7. `parseGoogleLocation` duplicated in `ReverseGeocoder.js` and `utils/validation.js`.
8. `escapeHtml` duplicated in `invoiceTemplate.js` and `utils/escape.js`.
9. `extractBasicCredentials` duplicated in `utils/ocppValidator.js` and `websockets/authenticator.js`.

### C. Confirmed Dead / Unused Exports (List Only — Delete in Execution Step 7)

- `src/models/jakhar/JakharModels.js`: `runRawQuery` (`0` refs anywhere).
- `src/services/core-ocpp/mappers.js`: 11 unused `*Mapper` exports (`Ocpp16AuthorizationMapper`, `Ocpp16BootMapper`, `Ocpp16ChargingProfileMapper`, `Ocpp16LocationMapper`, `Ocpp16MeterValueMapper`, `Ocpp201AuthorizationMapper`, `Ocpp201BootMapper`, `Ocpp201ChargingProfileMapper`, `Ocpp201LocationMapper`, `Ocpp21AuthorizationMapper`, `Ocpp21TariffMapper` — `0` refs anywhere).
- `src/utils/validation.js`: 8 unused error classes (`HttpError`, `BadRequestError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`, `ValidationError`, `TooManyRequestsError`, `InternalServerError`), `GlobalValidator`, `compareVersions` (`0` refs).
- `src/utils/emailTemplates.js`: `getSalesWelcomeEmailTemplate`, `getMpinResetVerificationTemplate`, `getFollowUpUpdateTemplate`, `getEvCrmPasswordResetTemplate` (`0` refs).
- `src/services/core-ocpp/base.js`: `IDENTIFIER_DELIMITER`, `PATH_DELIMITER`, `sanitizeOCPPPayload`, `OcppValidatorAdapter` (`0` refs).
- `src/services/core-ocpp/validators.js`: 15 unused string/IdToken helpers (`validateASCIIContent`, `validateHTMLContent`, `validateVINIdToken`, etc. — `0` refs).
- `src/utils/rateLimiter.js`: `MemoryRateLimitStore`, `RedisRateLimitStore`, `AuthRateLimiter` (`0` refs; `authV1Helpers.js` defines `AuthV1RateLimiter`).
- `src/websockets/index.js`: `attachHttpUpgrades` (`0` refs).
- `src/db/pool.js` / `sqlBuilder.js`: `createDbPool`, `getPoolStats`, `quoteQualified`, `buildWhere` (`0` refs).

---

## 5. Route Registry & Swagger Generation After Refactor

- `src/routes/index.js` remains the single assembly point calling each domain's `register*Routes(container)` (or `create*Router(container)`) in the **exact same Express mount order** (`health`, `swagger`, `auth`, `payu`, `ev`, `ocpp`, `crm`, `superadmin`, `admin`, `stationOwner`, `technician`, `stationScreen`).
- `tests/parity/dump-route-inventory.mjs` and `tests/route-coverage.test.js` inspect Express's live `app._router.stack`, which is **location-independent**—so moving routers into `<domain>/routes/*.js` preserves the exact 1,317-route inventory automatically.
- `infra/scripts/generate-swagger.js` reads `tests/route-inventory-new.json` and writes `src/common/docs/swagger-spec.json` (update `outSpecPath` in `generate-swagger.js` and `swaggerRouter.js` when `config/swagger-spec.json` moves).
