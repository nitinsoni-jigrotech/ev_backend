# 02 — Branding & White-Label Audit

**Scope:** Full scan of `migrated/` (source code, file/folder names, `package.json`, `ecosystem.config.js`, `.env*`, `infra/`, SQL scripts, Swagger, emails, SMS templates, PDFs/HTML invoices, QR code parsing, logs, docs, tests) and live read-only inspection of `jakhar_ev_new`.

---

## 1. Summary Counts by Type

| Category / Type | Distinct Locations | Safe to Change Now | Must NOT Change Directly / Needs Migration |
|---|---:|---:|---:|
| **Code identifiers & folder/file names** (`createJakharModels`, `jakhar-*`, `CitrineExpressServer`, `__jakharSocketIo`, `CitrineOS Logger`) | 22 | 22 (via staged refactor) | 0 (once internal imports updated) |
| **User-visible text** (invoices, PDFs, HTML emails, OTP SMS copy, support/terms/privacy fallback, station fallback names, `Renozix Hub`, `devcharge.in`) | 29 | 27 | 2 (DLT SMS copy tied to `SMS_TEMPLATE_ID=1777178592416379918` + `SMS_SENDER_ID=JIGTEC`) |
| **Config / Infra / Env / Packaging** (`package.json`, `ecosystem.config.js`, `jakhar-ev.conf`, `DB_NAME`, `DB_USER`, `AMQP_URL`/`AMQP_EXCHANGE`, S3 bucket, `INSTANCE_IDENTIFIER`, `swagger` title) | 19 | 16 | 3 (`CITRINEOS_*` env prefix compat, live `jakhar_ev_new` DB/vhost until cutover) |
| **DB schema / enum values & historical data rows** (`WebsiteContactInfo`, `AppVersionConfigs`, `PaymentGatewayConfigs`, `Stations`, `Users`, `Invoices`, `Chargers`, `EvNotifications`) | 18 | 4 (admin-editable `WebsiteContactInfo`, `AppVersionConfigs`, `PaymentGatewayConfigs` displayName) | 14 (existing column names, `JAKHAR` / `JAKHAR_COLLECTS` enum discriminators, historical `Invoices`/`Bookings`/`Users` rows, `SequelizeMeta`) |
| **Total distinct audit items** | **88** | **69** | **19** |

---

## 2. Branding Occurrences Inventory

### A. Code Identifiers, File Names, Folder Names & Config Keys

| Location | Exact Text | Type | Safe to Change | What Replaces It |
|---|---|---|---|---|
| [package.json](file:///d:/Node/JAKHAR_JS/migrated/package.json#L2-L4) | `"name": "jakhar-ev-server"`, `"description": "Migrated CitrineOS + Jakhar EV Charging Backend..."` | config | Yes | `"ev-cms-server"`, generic description |
| [ecosystem.config.js](file:///d:/Node/JAKHAR_JS/migrated/ecosystem.config.js#L4) | `name: 'jakhar-ev-server'` | config | Yes (coordinate PM2 reload) | `process.env.PM2_APP_NAME \|\| 'ev-cms-server'` |
| [infra/nginx/jakhar-ev.conf](file:///d:/Node/JAKHAR_JS/migrated/infra/nginx/jakhar-ev.conf#L1-L115) | File name `jakhar-ev.conf`, upstreams `jakhar_http_api`, `jakhar_ocpp_ws_*`, `api.jakharpowerpoint.example`, `ocpp*.jakharpowerpoint.example` | file name / config | Yes | `ev-cms.conf`, `ev_http_api`, `ev_ocpp_ws_*`, `api.<brand-domain>` |
| [src/models/jakhar/JakharModels.js](file:///d:/Node/JAKHAR_JS/migrated/src/models/jakhar/JakharModels.js#L150) | Folder `models/jakhar/`, file `JakharModels.js`, `export function createJakharModels` | file name / code identifier | Yes (with test updates) | Domain repositories + `createAppModels` (keep temporary alias during transition) |
| [src/services/jakhar-auth/](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-auth/index.js) | Folder `src/services/jakhar-auth/` | file name (folder) | Yes | `src/auth/` |
| [src/services/jakhar-ev/](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-ev/index.js) | Folder `src/services/jakhar-ev/` | file name (folder) | Yes | `src/ev-app/` |
| [src/services/jakhar-finance/](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-finance/index.js) | Folder `src/services/jakhar-finance/` | file name (folder) | Yes | `src/payments/` |
| [src/services/jakhar-admin/](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-admin/index.js) | Folder `src/services/jakhar-admin/` | file name (folder) | Yes | `src/admin/`, `src/superadmin/`, `src/station-owner/`, `src/technician/`, `src/crm/`, `src/station-screen/` |
| [src/services/core-ocpp/base.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/core-ocpp/base.js#L998-L1012) | `jakharHooks`, `registerJakharHooks`, `getJakharHooks` | code identifier | Yes | `appHooks`, `registerAppHooks`, `getAppHooks` |
| [src/server.js](file:///d:/Node/JAKHAR_JS/migrated/src/server.js#L56) | `class CitrineExpressServer` | code identifier | Yes (keep re-export alias if tests import) | `EvCmsServer` |
| [CronJobsService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-admin/CronJobsService.js#L1213), [PortalCrmSupportService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-admin/PortalCrmSupportService.js#L158), [StationOwnerService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-admin/StationOwnerService.js#L167), [socketIoServer.js](file:///d:/Node/JAKHAR_JS/migrated/src/websockets/socketIoServer.js) | `globalThis.__jakharSocketIo` | code identifier | Yes (update all 4 together) | `globalThis.__appSocketIo` |
| [src/config/defineConfig.js](file:///d:/Node/JAKHAR_JS/migrated/src/config/defineConfig.js#L10-L58) | `return 'citrineos_'`, `CITRINE_ENV_VAR_PREFIX`, `BOOTSTRAP_CITRINEOS_*` | config / code identifier | **No** (for env prefix reading) | Keep `citrineos_` fallback for OCPP config compat; add `APP_` / `CMS_` prefix support |
| [src/config/bootstrapConfig.js](file:///d:/Node/JAKHAR_JS/migrated/src/config/bootstrapConfig.js#L10-L47) | Defaults `'jakhar_ev_new'`, `'jakhar_ev_user'`, `'jakhar-ev-bucket'` | config | Yes (via env) | `env.DB_NAME \|\| 'ev_cms_db'`, `env.DB_USER \|\| 'ev_cms_user'`, `env.S3_BUCKET \|\| 'ev-cms-bucket'` |
| [src/config/defaultConfig.js](file:///d:/Node/JAKHAR_JS/migrated/src/config/defaultConfig.js#L20-L234), [src/server.js](file:///d:/Node/JAKHAR_JS/migrated/src/server.js#L147) | `'amqp://guest:guest@localhost:5672/jakhar_ev_new'`, `'jakhar_ev_new'`, `'citrineos'`, `acme.email: 'test@citrineos.com'` | config | Yes (via env) | `env.AMQP_URL`, `env.AMQP_EXCHANGE \|\| 'ev_cms'`, `env.ACME_EMAIL \|\| brandConfig.supportEmail` |
| [src/utils/storage.js](file:///d:/Node/JAKHAR_JS/migrated/src/utils/storage.js#L49,L94) | `'jakhar-ev-bucket'` | config | Yes (via env) | `config.defaultBucketName \|\| env.S3_DEFAULT_BUCKET \|\| 'ev-cms-bucket'` |
| [src/utils/logger.js](file:///d:/Node/JAKHAR_JS/migrated/src/utils/logger.js#L70,L149) | `'CitrineOS Logger'` | config / log name | Yes (via env) | `options.name \|\| process.env.LOG_APP_NAME \|\| 'EV-CMS Logger'` |
| [src/routes/swaggerRouter.js](file:///d:/Node/JAKHAR_JS/migrated/src/routes/swaggerRouter.js#L76), [generate-swagger.js](file:///d:/Node/JAKHAR_JS/migrated/infra/scripts/generate-swagger.js#L188) | `'CitrineOS Central System API'` | user-visible text / config | Yes | `${brandConfig.appName} API` (env `SWAGGER_TITLE` / `APP_NAME`) |
| [src/config/authV1Constants.js](file:///d:/Node/JAKHAR_JS/migrated/src/config/authV1Constants.js#L10-L18) | `ISSUER: 'ev-auth'`, `AUDIENCE: 'ev-api'`, `SMS_TEMPLATE_ID: '1777178592416379918'` | config / auth / DLT | **No** (for existing tokens & DLT) | Keep `'ev-auth'` / `'ev-api'` (or read `AUTH_JWT_ISSUER` with `'ev-auth'` default). Drive `SMS_TEMPLATE_ID` via env defaulting to `'1777178592416379918'`. |
| [src/services/core-ocpp/certificates/AcmeClient.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/core-ocpp/certificates/AcmeClient.js#L75) | `'/usr/local/apps/citrineos/Server/src/assets/.well-known/acme-challenge'` | config / path | Yes (via env) | `process.env.ACME_CHALLENGE_DIR \|\| path.resolve(process.cwd(), 'data/.well-known/acme-challenge')` |
| [infra/scripts/*.js,ps1,sh](file:///d:/Node/JAKHAR_JS/migrated/infra/scripts/create-new-db.js#L15-L23) | Hardcoded `'jakhar_ev_new'`, `'jakhar_ev_user'`, `'jakhar-db-refresh-'`, `'jakhar-ev-server'` | config / infra | Yes | Read `DB_NAME`, `DB_USER`, `AMQP_VHOST`, `PM2_APP_NAME` from `.env`; keep `'citrine'` in `FORBIDDEN_LEGACY_DBS`. |
| [tests/*.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/config.test.js) | Tests asserting `'jakhar_ev_new'`, `'jakhar_ev_user'`, `'jakhar-ev-server'`, `'CitrineOS Central System API'` | test assertions | Yes (in Step 6) | Update tests alongside identifier & env defaults migration. |

### B. User-Visible Brand Text, Emails, Phones, URLs, Addresses, GSTIN/PAN, Logos

| Location | Exact Text | Type | Safe to Change | What Replaces It |
|---|---|---|---|---|
| [InvoiceService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-finance/InvoiceService.js#L172,L210-L212,L327-L333,L434-L447) | `"JAKHAR'S POWER POINT"`, `GSTIN: '08AAHCJ4532A1ZX'`, `'3/5 A, Indra Nagar Yojna, Kudi, Bhagtasni, Jodhpur, Rajasthan - 342005'`, `'www.jakharspowerpoint.com'`, `'info@jakharspowerpoint.com'`, `'+91 9216075705'`, `'https://api.jakharspowerpoint.com/assets/logo.png'`, `'Jakhar charger'`, `'CitrineOS Charging'` | user-visible text | Yes (via BrandConfig) | `brandConfig.legalName`, `brandConfig.gstin`, `brandConfig.address`, `brandConfig.websiteUrl`, `brandConfig.supportEmail`, `brandConfig.supportPhone`, `brandConfig.logoUrl`, `brandConfig.defaultStationLabel` |
| [invoiceTemplate.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-finance/invoiceTemplate.js#L1,L50-L51,L796-L797) | `DEFAULT_JAKHAR_LOGO` (base64 PNG), `alt="JAKHAR'S POWER POINT"`, `"generated through the Jakhar's Power Point invoicing tool..."`, `"issued by Jakhar's Power Point..."` | user-visible text / asset | Yes (via BrandConfig) | `DEFAULT_BRAND_LOGO` (from `src/assets/logo.png` / `brandConfig.logoUrl`), `brandConfig.legalName` |
| [AdminFinanceService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-admin/AdminFinanceService.js#L2162,L2203-L2320) | `'Jakhar charger'`, `'J'`, `"JAKHAR'S"`, `'POWER POINT'`, `": JAKHAR'S POWER POINT"`, `': 08AAHCJ4532A1ZX'`, `': 3/5 A, Indra Nagar Yojna, Kudi, Jodhpur'`, `'www.jakharspowerpoint.com'`, `'support@jakharspowerpoint.com'`, `'+91 9216075705'`, `'apps/Server/logo_invoice.png'` | user-visible text / PDF | Yes (via BrandConfig) | `brandConfig.*` + `brandConfig.invoiceLogoPath` + `brandConfig.shortMonogram` |
| [src/utils/email.js](file:///d:/Node/JAKHAR_JS/migrated/src/utils/email.js#L22,L54) | `"Jakhar's Power Point"`, `` `Invoice ... from Jakhar's Power Point` `` | user-visible text | Yes (via BrandConfig) | `brandConfig.emailFromName`, `` `Invoice ... from ${brandConfig.brandName}` `` |
| [src/utils/emailTemplates.js](file:///d:/Node/JAKHAR_JS/migrated/src/utils/emailTemplates.js#L8,L22,L29,L37,L111) | `<title>Jakhar's Power Point</title>`, `Jakhar's Power Point — Jigrotech Solutions`, `Welcome to Jakhar's Power Point`, `Welcome to Jakhar's Power Point CRM`, `Thank you for charging with Jakhar's Power Point.` | user-visible text | Yes (via BrandConfig) | `brandConfig.brandName` & `brandConfig.legalFooterName` |
| [src/services/jakhar-auth/OtpService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-auth/OtpService.js#L217) | `` `${otp} is your OTP for Jakhar's Power Point verification...` `` | user-visible text / SMS | **Conditional** (DLT) | `brandConfig.otpSmsTemplate` (default keeps exact DLT string; override via env once new DLT template approved) |
| [src/services/jakhar-auth/authV1Helpers.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-auth/authV1Helpers.js#L51,L210) | `Dear customer, Your jakhars power point App login OTP is: ... JIGROTECH SOLUTIONS`; `/^driver_\d+@citrineos\.com$/i` | user-visible text / SMS / code | **Conditional** (DLT) | `brandConfig.authV1SmsTemplate` (DLT-locked until re-registered); keep `LEGACY_PLACEHOLDER` regex for backward user lookup |
| [src/utils/sms.js](file:///d:/Node/JAKHAR_JS/migrated/src/utils/sms.js#L16,L27) | `senderId = env.SMS_SENDER_ID \|\| 'JIGTEC'`, `baseUrl = env.SMS_GATEWAY_URL \|\| 'https://smsfortius.org/V2/apikey.php'` | config / DLT | **Conditional** (DLT) | Require `SMS_SENDER_ID` & `SMS_GATEWAY_URL` via env (fallback `'JIGTEC'` only if legacy flag set) |
| [AdminStationsChargersService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-admin/AdminStationsChargersService.js#L29-L34,L148-L183,L785,L2103-L2105,L2396) | `"Jakhar's Power Point"`, `'https://cdn.jakharpower.in/logo.svg'`, `'support@jakharpower.in'`, `'com.jigro.hrms'`, `'id6470000000'`, `'Renozix Hub'`, `'ST-JAKHAR-HUB-01'`, `'Jakhar EV Station'`, `'Chaudhary Jakhar'` | user-visible text / fallback | Yes (via BrandConfig) | `brandConfig.brandName`, `brandConfig.logoUrl`, `brandConfig.supportEmail`, `brandConfig.playStoreUrl`, `brandConfig.appStoreUrl`, `'Default EV Hub'`, `'ST-HUB-01'` |
| [AdminUsersService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-admin/AdminUsersService.js#L120,L1519,L1655,L1734) | `Welcome to Jakhar's Power Point EV Portal`, `Account Deactivated - Jakhar's Power Point` | user-visible text | Yes (via BrandConfig) | `brandConfig.brandName` |
| [CronJobsService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-admin/CronJobsService.js#L1197,L1205) | `JAKHAR POWER POINT`, `© 2026 Jakhar Power Point. All rights reserved.` | user-visible text | Yes (via BrandConfig) | `brandConfig.brandName.toUpperCase()`, `brandConfig.copyrightText` |
| [PortalCrmSupportService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-admin/PortalCrmSupportService.js#L369,L385,L884,L900,L2465-L2467,L2575,L2797,L2840-L2880,L6008) | `"Jakhar's Power Point Support"`, `"Jakhar's Power Point EV Network"`, `'admin@evcharger.com'`, `'+91 9876543210'`, `'superadmin@jakhar.com'`, `'support@evcharger.com'`, `'info@jakharspowerpoint.com'` | user-visible text | Yes (via BrandConfig) | `brandConfig.brandName`, `brandConfig.supportEmail`, `brandConfig.supportPhone`, `brandConfig.websiteFromEmail` |
| [StationOwnerService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-admin/StationOwnerService.js#L255,L549,L5097) | `'stationowner@jakhar.com'`, `'Jakhar Station 1'` | user-visible / fallback | Yes | `brandConfig.demoOwnerEmail`, `'Station 1'` |
| [TechnicianService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-admin/TechnicianService.js#L1030,L1332-L2593) | `'Jakhar Power'`, `'support@jakhar.com'` (8 occurrences) | user-visible / fallback | Yes | `brandConfig.brandName`, `brandConfig.supportEmail` |
| [EvStationService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-ev/EvStationService.js#L133-L173,L960,L1229,L1270,L1418) | `'http://dev-api.jakharspowerpoint.com'`, `'https://api.jakharspowerpoint.com/'`, `rawStr.includes('jakhar')`, `'+919876543210'`, `'+91 9216075705'` | config / QR parser / fallback | Yes (`PUBLIC_API_URL`) | `brandConfig.apiBaseUrl`, `brandConfig.legacyApiHosts` (keep `'jakhar'` in QR domain matcher if printed QR stickers exist), `brandConfig.supportPhone` |
| [EvWalletService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-ev/EvWalletService.js#L207) | `"Wallet Recharge Receipt - Jakhar Power Point"` | user-visible text | Yes | `` `Wallet Recharge Receipt - ${brandConfig.brandName}` `` |
| [EvConsumerService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-ev/EvConsumerService.js#L64-L112), [LegacyEvAuthService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-auth/LegacyEvAuthService.js#L1301) | `'support@devcharge.in'`, `'1000-123-4567'` | user-visible text | Yes | `brandConfig.supportEmail`, `brandConfig.supportPhone` |
| [PayUFinanceService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-finance/PayUFinanceService.js#L927) | `merchantName: 'Jakhar Solutions UAT'` | user-visible / gateway payload | Yes | `process.env.PAYU_MERCHANT_NAME \|\| brandConfig.brandName` |
| [evRouter.js](file:///d:/Node/JAKHAR_JS/migrated/src/routes/evRouter.js#L313), [healthRouter.js](file:///d:/Node/JAKHAR_JS/migrated/src/routes/healthRouter.js#L121) | `vendorId: 'CitrineOS'`, `'Hello from Sample AIS (CitrineOS core module)'` | OCPP payload / test stub | **No** (for parity `SetLimit` & `/hello`) | Configurable `OCPP_DATA_TRANSFER_VENDOR_ID` defaulting to `'CitrineOS'` |
| [.env.example](file:///d:/Node/JAKHAR_JS/migrated/.env.example#L139-L145), [.env.example.production](file:///d:/Node/JAKHAR_JS/migrated/.env.example.production#L125) | `EMAIL_FROM=noreply@jakharpowerpoint.com`, `EMAIL_FROM_NAME=Jakhar Power Point`, `SMS_SENDER_ID=JAKHAR`, `INSTANCE_IDENTIFIER=jakhar-ev-1` | config | Yes | Generic placeholders + `BRAND_*` env block |
| [src/assets/logo.png](file:///d:/Node/JAKHAR_JS/migrated/src/assets/logo.png) | Branded PNG image asset | asset | Yes | Replace with new brand PNG or override path via `BRAND_LOGO_PATH` |

---

## 3. Live Database Rows Holding Brand Text (`jakhar_ev_new`)

Inspected read-only on `127.0.0.1:5434` (`jakhar_ev_new`):

| Table & Column | Row Count / Sample | Type | Safe to Change | Migration / Handling |
|---|---|---|---|---|
| `WebsiteContactInfo.termsConditions`, `.privacyPolicy`, `.refundPolicy` | 1 row (`id='1'`): contains `"Jakhar's Power Point"`, `jakharspowerpoint@gmail.com`, `"3/5E, Indra Nagar Yojana, Kudi Bhagtasni Housing Board, Jodhpur, Rajasthan - 342005"` | DB / user-visible text | Yes (via Admin Portal or SQL update) | Move runtime policy & contact info edits to DB `WebsiteContactInfo` / `BrandSettings` with brand-neutral seed in `002_seed_defaults.sql` (replacing `'support@jakharpowerpoint.com'`). |
| `AppVersionConfigs.playStoreUrl` | 1 row (`id='default'`): `'https://play.google.com/store/apps/details?id=com.jigro.hrms'` | DB / URL | Yes (admin-editable) | Admin updates via `PUT /data/admin/app-version` once new Play/App Store IDs exist. |
| `PaymentGatewayConfigs` (`id='jigropay'`) | 1 row: `id='jigropay'`, `displayName='JigroPay'`, `api.jigropay.com` | DB / gateway | **No** for `id='jigropay'` (gateway provider name); `displayName` editable | Keep gateway code `jigropay` (real third-party provider); edit `displayName` via admin if desired. |
| `Stations.stationOwnerType`, `landOwnerType`, `landRentCollectionRole` | 19 rows: `'JAKHAR'`, `'JAKHAR_COLLECTS'` | DB / enum discriminator | **No** (breaks settlement/financial logic!) | Keep `'JAKHAR'` / `'JAKHAR_COLLECTS'` accepted alongside `'PLATFORM'` / `'PLATFORM_COLLECTS'` in `financialUtils.js` / `settlementUtils.js`; never rename existing column values in place without dual-read migration. |
| `Users.defaultRentCollectionRole` | 52 rows: `'JAKHAR_COLLECTS'` | DB / enum discriminator | **No** | Same as above: treat `'JAKHAR_COLLECTS'` and `'PLATFORM_COLLECTS'` identically in code first. |
| `Users.name`, `email`, `businessName`, `company`, `accountName` | 13 `@jigrotech.com` emails, 2 `'Aditya Jakhar'`, 1 `'Jakhar Powerpoint Corp'`, 7 `'Seo Jigro'` | DB / real user records | **No** (real user/test data) | Leave untouched in `jakhar_ev_new`; fresh deployments use `002_seed_defaults.sql` only. |
| `Chargers`, `ChargingStations`, `Evses`, `Connectors`, `Boots`, `VariableAttributes` | `STN-JIGRO-240`, `JigroTech`, `JakharPower`, `JakharSim` | DB / hardware identifiers | **No** (OCPP station IDs!) | Do NOT rename existing `ocppConnectionName` / station IDs; physical chargers connect using those IDs. |
| `Invoices`, `Bookings`, `Ratings`, `Settlements`, `SupportTickets`, `WalletTopUps`, `WalletTransactions`, `EvNotifications`, `OCPPMessages`, `ActivityLogs` | 504+ historical rows referencing `STN-JIGRO-240`, `CitrineOS Charging`, `JigroPay`, `superadmin@jakhar.com` | DB / immutable audit & financial history | **No** | Historical records must remain immutable. |
| `ServerNetworkProfiles` | 4 rows (`id='0'..'3'`): `/usr/local/apps/citrineos/apps/Server/dist/assets/certificates/*.pem` | DB / TLS cert paths | Yes (env override) | `TlsCertificateManager` / `server.js` already honor `WS_TLS_*` env paths; update seed defaults to relative `src/assets/certificates/...`. |
| `SequelizeMeta` | 2 migration names (`...seed-jakhar-admin-users.js`, `...seed-jigropay-gateway-config.js`) | DB / migration history | **No** | Never alter historical migration names. |

---

## 4. Brand Configuration Design (Env vs Runtime DB Settings)

Create `src/common/config/brandConfig.js` (loaded once at boot and read dynamically by services with a helper `getBrandConfig()`):

### A. Static / Deployment-Level Brand Values -> Environment Variables (`.env`)
*(Not secret, set per white-label deployment, require restart or rarely change, or impact legal/tax/infra identity)*

| Env Variable | Current Default (Parity Mode) | Target White-Label Example | Why Env (Not DB) |
|---|---|---|---|
| `BRAND_NAME` | `"Jakhar's Power Point"` | `"Acme EV Charge"` | Used at boot (logs, Swagger, emails before DB ready) & fallback |
| `BRAND_LEGAL_NAME` | `"JAKHAR'S POWER POINT"` | `"Acme Mobility Pvt Ltd"` | Legal entity on GST tax invoices; shouldn't drift casually |
| `BRAND_SHORT_NAME` | `"Jakhar Power Point"` | `"Acme EV"` | Email subjects, copyright line |
| `BRAND_MONOGRAM` | `"J"` | `"A"` | PDF fallback monogram |
| `BRAND_TAGLINE_SUB` | `"POWER POINT"` | `"EV NETWORK"` | PDF fallback sub-banner |
| `BRAND_FOOTER_TEXT` | `"Jakhar's Power Point — Jigrotech Solutions"` | `"Acme EV Charge"` | HTML email footer |
| `BRAND_GSTIN` | `"08AAHCJ4532A1ZX"` | `"27XXXXX0000X1Z5"` | Tax registration; tied to legal entity & state GST split |
| `BRAND_PAN` | `""` | `"XXXXX0000X"` | Tax/TDS legal identifier |
| `BRAND_ADDRESS` | `"3/5 A, Indra Nagar Yojna, Kudi, Bhagtasni, Jodhpur, Rajasthan - 342005"` | `"123 MG Road, Bengaluru"` | Registered tax invoice address |
| `BRAND_STATE` | `"Rajasthan"` | `"Karnataka"` | Used for intra-state vs inter-state IGST determination |
| `INVOICE_PREFIX` | `"INV-"` | `"ACME-INV-"` | Prefix formatting (keep `"INV-"` default for parity) |
| `EMAIL_FROM_NAME` | `"Jakhar's Power Point"` | `"Acme EV Support"` | SMTP `From:` display name |
| `SMS_SENDER_ID` | `"JIGTEC"` | `"ACMEEV"` | Carrier/DLT-registered sender header |
| `SMS_DLT_OTP_TEMPLATE_ID` | `"1777178592416379918"` | New DLT Template ID | Telecom carrier requires exact DLT template ID match |
| `SMS_OTP_TEMPLATE_LOGIN` | `"Dear customer, Your jakhars power point App login OTP is: {{otp}} ... JIGROTECH SOLUTIONS"` | New DLT-approved text | Must match carrier-registered DLT text verbatim |
| `SMS_OTP_TEMPLATE_GENERIC` | `"{{otp}} is your OTP for Jakhar's Power Point verification..."` | New DLT-approved text | Same as above |
| `APP_NAME` (Swagger/UI) | `"CitrineOS Central System API"` | `"Acme EV CMS API"` | Swagger UI title & `AppLogger` name |
| `PUBLIC_API_URL` / `WEBSITE_URL` | `"https://api.jakharspowerpoint.com"` / `"www.jakharspowerpoint.com"` | `"https://api.acmeev.com"` | Deployment domain for links & QR codes |
| `LEGACY_QR_HOSTS` | `"jakhar,jakharpowerpoint.com"` | `"acmeev.com,jakharpowerpoint.com"` | Allows scanning previously printed QR stickers |

### B. Runtime Admin-Editable Brand Values -> DB Settings Table (`BrandSettings` / `WebsiteContactInfo`) with Env Fallback
*(Marketing/support values that operations admins expect to update in Admin Portal without redeploying)*

| Setting Key | Storage | Fallback Order | Why DB + Env Fallback |
|---|---|---|---|
| `supportEmail`, `supportPhone`, `supportHours` | `WebsiteContactInfo` / `BrandSettings` | DB -> `SUPPORT_EMAIL`/`SUPPORT_PHONE` env -> Parity default | Ops team updates support contact info live in Admin Portal |
| `logoUrl`, `invoiceLogoUrl`, `primaryColor` | `BrandSettings` / `GlobalStationSettings` | DB -> `BRAND_LOGO_URL` env -> bundled `src/assets/logo.png` | White-label visual branding updated via Admin settings UI |
| `playStoreUrl`, `appStoreUrl`, `appMinVersion` | `AppVersionConfigs` (already in DB!) | DB -> `PLAY_STORE_URL` / `APP_STORE_URL` env | Already managed by `PUT /data/admin/app-version` |
| `termsConditions`, `privacyPolicy`, `refundPolicy` | `WebsiteContactInfo` (already in DB!) | DB -> `EvConsumerService` BrandConfig template | Legal pages edited via Admin Portal (`PUT /data/admin/website/contact-info`) |
| `notificationTemplates` (email/push copy) | `NotificationTemplates` (already exists!) | DB -> `emailTemplates.js` BrandConfig | Allows editing copy without code deploy |

---

## 5. Things That Must NOT Change (and Safe Migration Paths)

1. **Existing DB Table & Column Names** (`"Users"`, `"Stations"`, `"Chargers"`, `"Bookings"`, `"StationOwnerChargerRequests"`, etc.): Never rename tables/columns—clients, SQL queries, Hasura metadata, and historical backups depend on them.
2. **Existing Financial Enum Values in DB (`Stations.stationOwnerType='JAKHAR'`, `landOwnerType='JAKHAR'`, `landRentCollectionRole='JAKHAR_COLLECTS'`, `Users.defaultRentCollectionRole='JAKHAR_COLLECTS'`)**:
   - *Safe Migration Path:* Update `financialUtils.js`, `settlementUtils.js`, and `AdminStationsChargersService.js` to accept **both** `'JAKHAR'`/`'PLATFORM'` and `'JAKHAR_COLLECTS'`/`'PLATFORM_COLLECTS'` first; only switch default writes for new stations after frontend/BI dashboards support `'PLATFORM'`.
3. **Issued JWT `issuer` & `audience` (`AUTH_V1.ISSUER = 'ev-auth'`, `AUDIENCE = 'ev-api'`)**:
   - *Safe Migration Path:* Keep `'ev-auth'` and `'ev-api'` (already brand-neutral!). If changing in the future, configure `AUTH_JWT_ACCEPTED_ISSUERS` to accept both old and new during a 30-day refresh token rotation window.
4. **DLT SMS Template ID (`1777178592416379918`), Sender ID (`JIGTEC`), and Exact OTP Text**:
   - *Safe Migration Path:* In India, Fortius/TRAI DLT immediately rejects SMS if a single word differs from the registered DLT template. Move templates + IDs to env (`SMS_SENDER_ID`, `SMS_DLT_OTP_TEMPLATE_ID`, `SMS_OTP_TEMPLATE_LOGIN`) with current strings as defaults; switch env values only after the new brand's DLT entity/template is approved.
5. **Stored File Paths & Existing Station/Charger OCPP IDs (`uploads/...`, `STN-JIGRO-240`)**:
   - *Safe Migration Path:* Never rename `uploads/` paths referenced in DB rows or `Chargers.ocppId` / `ChargingStations.ocppConnectionName` wired into physical charger firmware.
6. **Payment Gateway Provider IDs (`payu`, `jigropay`) & Webhook URLs**:
   - *Safe Migration Path:* Keep `id='jigropay'` as the provider key; only parameterize `PAYU_MERCHANT_NAME` and gateway `displayName`.
7. **Safely Renaming the PostgreSQL Database, DB User, and RabbitMQ Vhost via Env**:
   - *Step 1:* Remove all hardcoded `'jakhar_ev_new'` and `'jakhar_ev_user'` fallbacks in `bootstrapConfig.js`, `defaultConfig.js`, `create-new-db.*`, `setup.js`, `db-refresh.js`, and `cloneTempDb.mjs`; require `DB_NAME`, `DB_USER`, `AMQP_URL`, `AMQP_EXCHANGE` (or neutral defaults `ev_cms_db` / `ev_cms_user` / `ev_cms`). Keep `'citrine'` in `FORBIDDEN_LEGACY_DBS`.
   - *Step 2 (Cutover):* On PostgreSQL, provision new role `<NEW_DB_USER>` and new database `<NEW_DB_NAME>` (or `pg_dump` from `jakhar_ev_new` -> restore into `<NEW_DB_NAME>` with PostGIS + sequence sync via `003_optional_data_copy_post.sql`), create RabbitMQ vhost `/<NEW_VHOST>` and permissions, update `.env` (`DB_NAME`, `DB_USER`, `AMQP_URL`, `AMQP_EXCHANGE`), restart PM2, verify `/health/ready`, then archive `jakhar_ev_new` after 7-day soak.
