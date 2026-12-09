# Ground-Truth Route Inventory Diff (`apps/Server` vs `migrated/`)

Generated from live runtime introspection of **apps/Server (Fastify)** vs **migrated/ (Express 4)** running against identical read-only cloned `citrine` databases.

> Why earlier parity missed gaps: `swagger_output.json` only contained **156 paths / 176 operations**, whereas the live Fastify server actually registers **1,117 core HTTP/WS method+path routes** (887 paths / 1,107 operations in Fastify live `/docs/json` + non-Swagger routes).

## Summary Counts

| Metric | Old Fastify (`apps/Server`) | New Express (`migrated/`) |
|---|---:|---:|
| Raw Framework Registrations (`onRoute` / `_router.stack`) | 1823 | 1262 |
| Normalized Core Routes (excl. auto-HEAD, `/docs/*`, `/socket.io*`, `*`) | **1117** | **1317** (before: 1256) |
| Live `/docs/json` OpenAPI Paths / Ops | 887 paths / 1107 ops | 156 paths (from stale `swagger_output.json`; updated in Step C) |
| Missing in New (`METHOD + normalizedPath`) | **0** (before: **61**) | Verified by `tests/route-coverage.test.js` |
| Only in New (`METHOD + normalizedPath`) | — | **200** |

## Aliases, Rewrites, Static & WebSockets

- **URL Rewrites (`onRequest`):** `ALL /user/bookings`, `ALL /api/v1/user/bookings`, `ALL /v1/user/bookings` -> `/data/ev/bookings` (present in both `citrineOSServer.ts` and `legacyAliasMiddleware.js`).
- **Static Uploads (`/uploads/*`):** Served via `@fastify/static` + image placeholder 302 redirect in Old; served via `express.static` middleware + placeholder 302 fallback in New.
- **WebSockets / Socket.IO:** `/data/ev/charging/:bookingId/socket` (WS upgrade), `/socket.io/*` (`/`, `/live-sessions`, `/overview`, `/station-screen`), OCPP WS ports `8081`/`8082`/`8443`/`8444`.

## 1. Routes in Old Server Missing in New (61)

### CRM Onboarding & Charger Request (/data/admin/crm/*) (3)

| Method | Raw Path (Old) | Normalized Path | Tags / Notes |
|---|---|---|---|
| `POST` | `/data/admin/crm/chargers/request` | `/data/admin/crm/chargers/request` | Crm |
| `PUT` | `/data/admin/crm/onboarding/:id` | `/data/admin/crm/onboarding/:param` | Crm |
| `POST` | `/data/admin/crm/onboarding/submit` | `/data/admin/crm/onboarding/submit` | Crm |

### Admin Activity Logs (/data/admin/settings/*) (1)

| Method | Raw Path (Old) | Normalized Path | Tags / Notes |
|---|---|---|---|
| `GET` | `/data/admin/settings/activity-logs` | `/data/admin/settings/activity-logs` | — |

### Legacy Portal Auth / Profile / Generic OTP (/data/auth/*) (9)

| Method | Raw Path (Old) | Normalized Path | Tags / Notes |
|---|---|---|---|
| `GET` | `/data/auth/activity-logs` | `/data/auth/activity-logs` | — |
| `POST` | `/data/auth/login` | `/data/auth/login` | Auth |
| `POST` | `/data/auth/logout` | `/data/auth/logout` | — |
| `POST` | `/data/auth/password/change` | `/data/auth/password/change` | — |
| `GET` | `/data/auth/profile` | `/data/auth/profile` | — |
| `PUT` | `/data/auth/profile/update` | `/data/auth/profile/update` | — |
| `POST` | `/data/auth/resend-otp` | `/data/auth/resend-otp` | Auth |
| `POST` | `/data/auth/send-otp-generic` | `/data/auth/send-otp-generic` | Auth, OTP |
| `POST` | `/data/auth/verify-otp-generic` | `/data/auth/verify-otp-generic` | Auth, OTP |

### Payment Gateway Admin PATCH (/data/ev/admin/payment-gateways/:id) (1)

| Method | Raw Path (Old) | Normalized Path | Tags / Notes |
|---|---|---|---|
| `PATCH` | `/data/ev/admin/payment-gateways/:id` | `/data/ev/admin/payment-gateways/:param` | Admin Payment Management |

### EV App OTP Login (/data/ev/auth/login-otp) (1)

| Method | Raw Path (Old) | Normalized Path | Tags / Notes |
|---|---|---|---|
| `POST` | `/data/ev/auth/login-otp` | `/data/ev/auth/login-otp` | — |

### Live Charging WebSocket Upgrade (/data/ev/charging/:bookingId/socket) (1)

| Method | Raw Path (Old) | Normalized Path | Tags / Notes |
|---|---|---|---|
| `GET` | `/data/ev/charging/:bookingId/socket` | `/data/ev/charging/:param/socket` | WebSocket upgrade |

### SuperAdmin Masters, Offers, Settings, Support & Tickets (/data/superadmin/*) (42)

| Method | Raw Path (Old) | Normalized Path | Tags / Notes |
|---|---|---|---|
| `GET` | `/data/superadmin/masters/charger-types` | `/data/superadmin/masters/charger-types` | Masters |
| `POST` | `/data/superadmin/masters/charger-types` | `/data/superadmin/masters/charger-types` | Masters |
| `GET` | `/data/superadmin/masters/commissions` | `/data/superadmin/masters/commissions` | Masters |
| `POST` | `/data/superadmin/masters/commissions` | `/data/superadmin/masters/commissions` | Masters |
| `DELETE` | `/data/superadmin/masters/commissions/:id` | `/data/superadmin/masters/commissions/:param` | Masters |
| `PUT` | `/data/superadmin/masters/commissions/:id` | `/data/superadmin/masters/commissions/:param` | Masters |
| `GET` | `/data/superadmin/masters/connector-types` | `/data/superadmin/masters/connector-types` | Masters |
| `POST` | `/data/superadmin/masters/connector-types` | `/data/superadmin/masters/connector-types` | Masters |
| `GET` | `/data/superadmin/masters/document-types` | `/data/superadmin/masters/document-types` | Masters |
| `POST` | `/data/superadmin/masters/document-types` | `/data/superadmin/masters/document-types` | Masters |
| `DELETE` | `/data/superadmin/masters/document-types/:id` | `/data/superadmin/masters/document-types/:param` | Masters |
| `PUT` | `/data/superadmin/masters/document-types/:id` | `/data/superadmin/masters/document-types/:param` | Masters |
| `GET` | `/data/superadmin/masters/notification-templates` | `/data/superadmin/masters/notification-templates` | Masters |
| `POST` | `/data/superadmin/masters/notification-templates` | `/data/superadmin/masters/notification-templates` | Masters |
| `DELETE` | `/data/superadmin/masters/notification-templates/:id` | `/data/superadmin/masters/notification-templates/:param` | Masters |
| `PUT` | `/data/superadmin/masters/notification-templates/:id` | `/data/superadmin/masters/notification-templates/:param` | Masters |
| `GET` | `/data/superadmin/masters/offer-categories` | `/data/superadmin/masters/offer-categories` | Masters |
| `POST` | `/data/superadmin/masters/offer-categories` | `/data/superadmin/masters/offer-categories` | Masters |
| `DELETE` | `/data/superadmin/masters/offer-categories/:id` | `/data/superadmin/masters/offer-categories/:param` | Masters |
| `PUT` | `/data/superadmin/masters/offer-categories/:id` | `/data/superadmin/masters/offer-categories/:param` | Masters |
| `GET` | `/data/superadmin/masters/pricing-plans` | `/data/superadmin/masters/pricing-plans` | Masters |
| `POST` | `/data/superadmin/masters/pricing-plans` | `/data/superadmin/masters/pricing-plans` | Masters |
| `GET` | `/data/superadmin/masters/station-types` | `/data/superadmin/masters/station-types` | Masters |
| `POST` | `/data/superadmin/masters/station-types` | `/data/superadmin/masters/station-types` | Masters |
| `GET` | `/data/superadmin/masters/support-categories` | `/data/superadmin/masters/support-categories` | Masters |
| `POST` | `/data/superadmin/masters/support-categories` | `/data/superadmin/masters/support-categories` | Masters |
| `DELETE` | `/data/superadmin/masters/support-categories/:id` | `/data/superadmin/masters/support-categories/:param` | Masters |
| `PUT` | `/data/superadmin/masters/support-categories/:id` | `/data/superadmin/masters/support-categories/:param` | Masters |
| `GET` | `/data/superadmin/masters/vehicle/brands` | `/data/superadmin/masters/vehicle/brands` | Masters |
| `POST` | `/data/superadmin/masters/vehicle/brands` | `/data/superadmin/masters/vehicle/brands` | Masters |
| `DELETE` | `/data/superadmin/masters/vehicle/brands/:id` | `/data/superadmin/masters/vehicle/brands/:param` | Masters |
| `PUT` | `/data/superadmin/masters/vehicle/brands/:id` | `/data/superadmin/masters/vehicle/brands/:param` | Masters |
| `GET` | `/data/superadmin/masters/vehicle/models` | `/data/superadmin/masters/vehicle/models` | Masters |
| `POST` | `/data/superadmin/masters/vehicle/models` | `/data/superadmin/masters/vehicle/models` | Masters |
| `DELETE` | `/data/superadmin/masters/vehicle/models/:id` | `/data/superadmin/masters/vehicle/models/:param` | Masters |
| `PUT` | `/data/superadmin/masters/vehicle/models/:id` | `/data/superadmin/masters/vehicle/models/:param` | Masters |
| `GET` | `/data/superadmin/offers` | `/data/superadmin/offers` | Offers |
| `GET` | `/data/superadmin/settings/activity-logs` | `/data/superadmin/settings/activity-logs` | — |
| `GET` | `/data/superadmin/settings/station` | `/data/superadmin/settings/station` | Settings |
| `PUT` | `/data/superadmin/settings/station` | `/data/superadmin/settings/station` | Settings |
| `GET` | `/data/superadmin/support/help` | `/data/superadmin/support/help` | Support |
| `DELETE` | `/data/superadmin/tickets/:id` | `/data/superadmin/tickets/:param` | Tickets |

### PayU Browser Payment Redirects (/payment-success, /payment-failed) (2)

| Method | Raw Path (Old) | Normalized Path | Tags / Notes |
|---|---|---|---|
| `GET` | `/payment-failed` | `/payment-failed` | — |
| `GET` | `/payment-success` | `/payment-success` | — |

### Static Uploads Serving (/uploads/*) (1)

| Method | Raw Path (Old) | Normalized Path | Tags / Notes |
|---|---|---|---|
| `GET` | `/uploads/*` | `/uploads/*` | — |

## 2. Routes Only in New Server (200)

Most of these come from mounting Admin/CRM/Masters/Tickets/Users sub-routers on both `/data/admin` and `/data` (or `/api/crm*` and `/data/crm*` aliases), plus CitrineOS OCPP 2.1 notification/reporting variants:

- **`/api/crm-requests*` (6):** `PATCH /api/crm-requests/:id`, `POST /api/crm-requests/:id`, `PUT /api/crm-requests/:id`, `PATCH /api/crm-requests/:id/update`, `POST /api/crm-requests/:id/update`, `PUT /api/crm-requests/:id/update`
- **`/api/crm*` (13):** `GET /api/crm/charger-requests/:id/feedback`, `GET /api/crm/charger-requests/:id/rejection-reason`, `GET /api/crm/requests/:id/rejection-feedback`, `GET /api/crm/requests/:id/rejection-reason`, `PATCH /api/crm/requests/:id/update`, `PUT /api/crm/requests/:id/update`, `PATCH /api/crm/station-owners/:id`, `POST /api/crm/station-owners/:id`, `PUT /api/crm/station-owners/:id`, `GET /api/crm/station-owners/:id/edit-details`, `GET /api/crm/station-owners/:id/form-data`, `PATCH /api/crm/station-owners/:id/update`, `POST /api/crm/station-owners/:id/update`
- **`/data/admin*` (70):** `GET /data/admin/approvals/:id`, `GET /data/admin/audit-logs`, `POST /data/admin/charger-requests/:id/approve`, `POST /data/admin/charger-requests/:id/reject`, `GET /data/admin/finance/revenue-details`, `GET /data/admin/masters/charger-types`, `POST /data/admin/masters/charger-types`, `GET /data/admin/masters/commissions`, `POST /data/admin/masters/commissions`, `DELETE /data/admin/masters/commissions/:id`, `PUT /data/admin/masters/commissions/:id`, `GET /data/admin/masters/connector-types`, `POST /data/admin/masters/connector-types`, `GET /data/admin/masters/document-types`, `POST /data/admin/masters/document-types`, `DELETE /data/admin/masters/document-types/:id`, `PUT /data/admin/masters/document-types/:id`, `GET /data/admin/masters/locations`, `POST /data/admin/masters/locations`, `DELETE /data/admin/masters/locations/:id`, `PUT /data/admin/masters/locations/:id`, `GET /data/admin/masters/notification-templates`, `POST /data/admin/masters/notification-templates`, `DELETE /data/admin/masters/notification-templates/:id`, `PUT /data/admin/masters/notification-templates/:id`, `GET /data/admin/masters/offer-categories`, `POST /data/admin/masters/offer-categories`, `DELETE /data/admin/masters/offer-categories/:id`, `PUT /data/admin/masters/offer-categories/:id`, `GET /data/admin/masters/pricing-plans`, `POST /data/admin/masters/pricing-plans`, `GET /data/admin/masters/station-types`, `POST /data/admin/masters/station-types`, `GET /data/admin/masters/support-categories`, `POST /data/admin/masters/support-categories`, `DELETE /data/admin/masters/support-categories/:id`, `PUT /data/admin/masters/support-categories/:id`, `GET /data/admin/masters/vehicle/brands`, `POST /data/admin/masters/vehicle/brands`, `DELETE /data/admin/masters/vehicle/brands/:id`, `PUT /data/admin/masters/vehicle/brands/:id`, `GET /data/admin/masters/vehicle/models`, `POST /data/admin/masters/vehicle/models`, `DELETE /data/admin/masters/vehicle/models/:id`, `PUT /data/admin/masters/vehicle/models/:id`, `GET /data/admin/roles`, `POST /data/admin/settings/roles`, `PUT /data/admin/settings/roles/:id`, `POST /data/admin/settings/roles/:id/permissions`, `GET /data/admin/stations/faulted`, `GET /data/admin/stations/inactive`, `GET /data/admin/support/help`, `POST /data/admin/tickets`, `DELETE /data/admin/tickets/:id`, `POST /data/admin/tickets/:id/in-progress`, `POST /data/admin/tickets/:id/reassign`, `POST /data/admin/tickets/:id/resolve`, `POST /data/admin/users/:id/permissions`, `GET /data/admin/users/admins`, `DELETE /data/admin/users/admins/:id`, `POST /data/admin/users/admins/:id/deactivate`, `POST /data/admin/users/check-exists`, `POST /data/admin/users/owners/:id/reset`, `POST /data/admin/users/owners/:id/suspend`, `POST /data/admin/users/station-owners/:id/reset`, `POST /data/admin/users/station-owners/:id/suspend`, `DELETE /data/admin/users/technicians/:id`, `POST /data/admin/users/technicians/:id/deactivate`, `GET /data/admin/website/partner-requests`, `DELETE /data/admin/website/partner-requests/:id`
- **`/data/approvals*` (2):** `GET /data/approvals`, `POST /data/approvals/:id/action`
- **`/data/chargers*` (8):** `GET /data/chargers`, `DELETE /data/chargers/:id`, `DELETE /data/chargers/:id/purge-data`, `POST /data/chargers/:id/purge-data`, `POST /data/chargers/:id/status`, `PUT /data/chargers/:id/status`, `GET /data/chargers/next-id`, `GET /data/chargers/status`
- **`/data/configuration*` (4):** `DELETE /data/configuration/bootConfig`, `GET /data/configuration/bootConfig`, `PUT /data/configuration/bootConfig`, `POST /data/configuration/passwordType`
- **`/data/connectors*` (1):** `POST /data/connectors`
- **`/data/crm-requests*` (3):** `PATCH /data/crm-requests/:id/update`, `POST /data/crm-requests/:id/update`, `PUT /data/crm-requests/:id/update`
- **`/data/crm*` (12):** `GET /data/crm/charger-requests/:id/feedback`, `GET /data/crm/charger-requests/:id/rejection-reason`, `GET /data/crm/requests/:id/rejection-reason`, `PATCH /data/crm/requests/:id/update`, `PUT /data/crm/requests/:id/update`, `PATCH /data/crm/station-owners/:id`, `POST /data/crm/station-owners/:id`, `PUT /data/crm/station-owners/:id`, `GET /data/crm/station-owners/:id/edit-details`, `GET /data/crm/station-owners/:id/form-data`, `PATCH /data/crm/station-owners/:id/update`, `POST /data/crm/station-owners/:id/update`
- **`/data/dashboard*` (1):** `GET /data/dashboard/recent-activity`
- **`/data/ev*` (1):** `PUT /data/ev/admin/payment-gateways/:id`
- **`/data/government-rates*` (4):** `GET /data/government-rates`, `POST /data/government-rates`, `DELETE /data/government-rates/:id`, `PUT /data/government-rates/:id`
- **`/data/marketing*` (1):** `GET /data/marketing/offers`
- **`/data/monitoring*` (3):** `DELETE /data/monitoring/variableAttributeType`, `GET /data/monitoring/variableAttributeType`, `PUT /data/monitoring/variableAttributeType`
- **`/data/public*` (3):** `GET /data/public/contact-info`, `POST /data/public/partner-requests`, `POST /data/public/queries`
- **`/data/requests*` (1):** `GET /data/requests`
- **`/data/settings*` (2):** `GET /data/settings/devices`, `DELETE /data/settings/devices/:deviceId`
- **`/data/settlements*` (1):** `GET /data/settlements`
- **`/data/stations*` (11):** `GET /data/stations`, `POST /data/stations`, `DELETE /data/stations/:id`, `GET /data/stations/:id`, `PUT /data/stations/:id`, `POST /data/stations/:id/forward`, `GET /data/stations/:id/qr`, `POST /data/stations/:id/request-changes`, `GET /data/stations/faulted`, `GET /data/stations/inactive`, `GET /data/stations/unassigned`
- **`/data/superadmin*` (12):** `GET /data/superadmin/bookings/:id`, `GET /data/superadmin/chargers/status`, `GET /data/superadmin/finance/revenue-summary`, `GET /data/superadmin/global-search`, `GET /data/superadmin/settlements/:id`, `DELETE /data/superadmin/users/:id`, `POST /data/superadmin/users/station-owners/:id/reset`, `POST /data/superadmin/users/station-owners/:id/suspend`, `GET /data/superadmin/users/stats`, `GET /data/superadmin/website/queries`, `DELETE /data/superadmin/website/queries/:id`, `PUT /data/superadmin/website/queries/:id/resolve`
- **`/data/support-tickets*` (2):** `DELETE /data/support-tickets/:id`, `POST /data/support-tickets/:id/reply`
- **`/data/systemConfig*` (2):** `GET /data/systemConfig`, `PUT /data/systemConfig`
- **`/data/tenant*` (2):** `GET /data/tenant/tenant`, `POST /data/tenant/tenant`
- **`/data/tickets*` (10):** `GET /data/tickets`, `POST /data/tickets`, `DELETE /data/tickets/:id`, `GET /data/tickets/:id`, `POST /data/tickets/:id/close`, `POST /data/tickets/:id/in-progress`, `POST /data/tickets/:id/message`, `POST /data/tickets/:id/reassign`, `POST /data/tickets/:id/resolve`, `POST /data/tickets/:id/respond`
- **`/data/transactions*` (1):** `GET /data/transactions/transactionType`
- **`/data/users*` (20):** `GET /data/users`, `POST /data/users`, `DELETE /data/users/:id`, `GET /data/users/:id`, `PUT /data/users/:id`, `POST /data/users/:id/block`, `GET /data/users/:id/bookings`, `POST /data/users/:id/force-logout`, `POST /data/users/:id/permissions`, `POST /data/users/:id/reset-mpin`, `GET /data/users/:id/security`, `GET /data/users/:id/sessions`, `GET /data/users/:id/tickets`, `GET /data/users/:id/vehicles`, `GET /data/users/:id/wallet`, `GET /data/users/ev`, `POST /data/users/owners/:id/reset`, `POST /data/users/owners/:id/suspend`, `DELETE /data/users/technicians/:id`, `POST /data/users/technicians/:id/deactivate`
- **`/ocpp/2.0.1*` (1):** `POST /ocpp/2.0.1/monitoring/getMonitoringReport`
- **`/ocpp/2.1*` (3):** `POST /ocpp/2.1/evdriver/initiateWebPayment`, `POST /ocpp/2.1/evdriver/notifyWebPaymentStarted`, `POST /ocpp/2.1/monitoring/getMonitoringReport`

## 3. Client / App / Postman Route Coverage

- **`apps/operator-ui/src` REST paths (4):** `/api/auth/callback`, `/api/auth/signin`, `/ocpprouter/connection?ocppConnectionName=`, `/ocpprouter/systemConfig`
  - Note: `apps/operator-ui` primarily uses Hasura GraphQL + CitrineOS admin `/ocpprouter/*` and NextAuth `/api/auth/*`; backend CitrineOS paths are present in New.
- **Mobile / Flutter API Docs (`*flutter*.md`, `EV_CHARGING_API*`, `citrineos_api*` — 176 distinct paths):** Includes `/payment-success` (currently missing in New!).
- **`postman_collection.json` (6 endpoints):** `GET /data/ev/charging//live`, `GET /data/ev/charging//past`, `POST /data/ev/bookings`, `POST /data/ev/charging//resume`, `POST /data/ev/charging//start`, `POST /data/ev/charging//stop`
- **`postman/EV_Auth_v1.postman_collection.json` (10 endpoints):** `GET /v1/auth/session`, `GET /v1/users/me`, `POST /v1/auth/logout`, `POST /v1/auth/mpin/change`, `POST /v1/auth/mpin/reset`, `POST /v1/auth/mpin/setup`, `POST /v1/auth/mpin/verify`, `POST /v1/auth/otp/request`, `POST /v1/auth/otp/verify`, `POST /v1/auth/token/refresh`

## 3. Audit of the 200 Extra Routes in Express (`onlyInNew`)

Audited **200** routes present in [route-inventory-new.json](file:///d:/Node/JAKHAR_JS/migrated/tests/route-inventory-new.json) (1317) but not in [route-inventory-old.json](file:///d:/Node/JAKHAR_JS/migrated/tests/route-inventory-old.json) (1117).

- **Fake / Hardcoded Stubs Found in `src/routes/`:** **0** *(removed earlier JSON stubs on `/payu-test` and `/payout-test`, which now return real HTML pages matching `PayUDataApi.ts`)*

| Category | Count | Backing Handler |
|---|---:|---|
| Admin/SuperAdmin Alias | 40 | Real shared service / module handler (no stub data) |
| User/Owner Portal Dual-Prefix Alias | 35 | Real shared service / module handler (no stub data) |
| CRM Portal Dual-Prefix Alias (/api/crm <-> /data/crm) | 34 | Real shared service / module handler (no stub data) |
| Portal / Finance / Website Canonical Alias | 30 | Real shared service / module handler (no stub data) |
| Stations/Chargers Dual-Prefix Alias | 23 | Real shared service / module handler (no stub data) |
| Tickets Dual-Prefix Alias | 17 | Real shared service / module handler (no stub data) |
| CitrineOS Core Route Variant | 13 | Real shared service / module handler (no stub data) |
| OCPP 2.0.1 / 2.1 Parity Route | 4 | Real shared service / module handler (no stub data) |
| Public Website Convenience Route | 3 | Real shared service / module handler (no stub data) |
| Other New Route | 1 | Real shared service / module handler (no stub data) |

All 200 extra entries are dual-prefix backward-compatibility mounts (e.g. `/data/admin/masters/*`, `/api/crm/*`, `/data/crm/*`, `/data/users/*`, `/data/tickets/*`) or convenience aliases sharing the exact same production service handlers rather than unbacked stubs.
