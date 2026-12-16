# Mutating & Uncovered Routes Parity Fuzz Report (`MUTATING_FUZZ_REPORT.md`)

- **Generated at:** 2026-12-16T10:47:43.120Z
- **Source DB:** Cloned isolated copies of `jakhar_ev_new` (`jakhar_fuzz_old_008678` vs `jakhar_fuzz_new_008678`, dropped after run)
- **Total Uncovered Old Routes Tested:** **448**
- **Full Triple Match (Status + Normalized Body + DB Row Delta):** **318 / 448**
- **Status + DB Side-Effect Match:** **427 / 448**
- **Status Code Match:** **436 / 448**
- **DB Table Row-Delta Match:** **435 / 448**
- **Server 5xx Counts:** Old=`38` | New=`34`

## Mismatches (Status, Body, or DB Row Delta)

| Route | Old Status | New Status | Old DB Delta | New DB Delta | Body Diff |
|---|---:|---:|---|---|---|
| `POST /api/crm/chargers/request` | 200 | 200 | `{"CrmOnboardingRequests":1}` | `{"CrmOnboardingRequests":1}` | diff |
| `POST /api/crm/chargers/submit` | 200 | 200 | `{"CrmOnboardingRequests":1}` | `{"CrmOnboardingRequests":1}` | diff |
| `POST /api/ev/bookmarks` | 400 | 400 | `{}` | `{}` | diff |
| `POST /api/station-owner/chargers` | 500 | 500 | `{}` | `{}` | diff |
| `PUT /api/station-owner/chargers/:id` | 500 | 404 | `{}` | `{}` | diff |
| `POST /api/station-owner/chargers/request` | 500 | 500 | `{}` | `{}` | diff |
| `POST /api/station-owner/live-sessions/:id/start` | 200 | 200 | `{}` | `{"EvNotifications":1}` | match |
| `POST /api/station-owner/live-sessions/:id/stop` | 200 | 200 | `{}` | `{"EvNotifications":1}` | match |
| `POST /api/station-owner/maintenance/request` | 400 | 400 | `{}` | `{}` | diff |
| `POST /api/station-owner/sessions/:id/stop` | 200 | 200 | `{}` | `{"EvNotifications":1}` | match |
| `POST /auth/send-otp` | 200 | 200 | `{"OtpVerifications":1}` | `{"OtpVerifications":1}` | diff |
| `POST /auth/verify-otp` | 200 | 400 | `{"Users":1}` | `{}` | diff |
| `POST /data/admin/account-delete-requests/:id/approve` | 500 | 500 | `{}` | `{}` | diff |
| `POST /data/admin/account-delete-requests/:id/reject` | 500 | 500 | `{}` | `{}` | diff |
| `POST /data/admin/auth/password/forgot` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/admin/auth/password/reset` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/admin/auth/resend-otp` | 401 | 401 | `{}` | `{}` | diff |
| `POST /data/admin/auth/verify-otp` | 401 | 401 | `{}` | `{}` | diff |
| `POST /data/admin/authorizations` | 200 | 200 | `{}` | `{}` | diff |
| `DELETE /data/admin/authorizations/:id` | 500 | 404 | `{}` | `{}` | diff |
| `POST /data/admin/chargers` | 200 | 200 | `{"Chargers":1}` | `{"Chargers":1}` | diff |
| `POST /data/admin/operations/tickets` | 200 | 200 | `{"SupportTickets":1}` | `{"SupportTickets":1}` | diff |
| `POST /data/admin/partners` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/admin/roles` | 200 | 200 | `{}` | `{}` | diff |
| `PUT /data/admin/settings/roles/2fa` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/admin/stations` | 200 | 200 | `{"Stations":1}` | `{"Stations":1}` | diff |
| `PUT /data/admin/stations/:id` | 500 | 404 | `{}` | `{}` | diff |
| `POST /data/admin/support-tickets` | 200 | 200 | `{"SupportTickets":1}` | `{"SupportTickets":1}` | diff |
| `POST /data/admin/support-tickets/:id/assign` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/admin/support-tickets/:id/reply` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/admin/support-tickets/:id/request-to-superadmin` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/admin/support-tickets/:id/resolve` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/admin/support-tickets/:id/status` | 200 | 200 | `{}` | `{}` | diff |
| `PUT /data/admin/support-tickets/:id/status` | 200 | 200 | `{}` | `{}` | diff |
| `PUT /data/admin/supportTickets/:id` | 200 | 200 | `{}` | `{}` | diff |
| `PUT /data/admin/supportTickets/:id/status` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/admin/tariffs` | 200 | 200 | `{}` | `{}` | diff |
| `DELETE /data/admin/tariffs/:id` | 500 | 500 | `{}` | `{}` | diff |
| `PUT /data/admin/tariffs/:id` | 500 | 500 | `{}` | `{}` | diff |
| `POST /data/admin/tickets/:id/close` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/admin/tickets/:id/respond` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/admin/users/land-owners` | 200 | 200 | `{"Users":1}` | `{"Users":1}` | diff |
| `POST /data/admin/users/owners` | 200 | 200 | `{}` | `{}` | diff |
| `DELETE /data/admin/users/owners/:id` | 404 | 404 | `{}` | `{}` | diff |
| `PUT /data/admin/users/owners/:id` | 404 | 404 | `{}` | `{}` | diff |
| `POST /data/admin/users/station-owners` | 200 | 200 | `{}` | `{}` | diff |
| `DELETE /data/admin/users/station-owners/:id` | 404 | 404 | `{}` | `{}` | diff |
| `POST /data/admin/users/technicians/:id/assign-stations` | 404 | 404 | `{}` | `{}` | diff |
| `POST /data/admin/users/technicians/:id/status` | 404 | 404 | `{}` | `{}` | diff |
| `POST /data/auth/login-otp` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/auth/resend-otp` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/auth/send-otp` | 200 | 429 | `{}` | `{}` | diff |
| `POST /data/auth/send-otp-generic` | 429 | 429 | `{}` | `{}` | diff |
| `POST /data/auth/verify-otp` | 200 | 400 | `{}` | `{}` | diff |
| `POST /data/auth/verify-otp-generic` | 200 | 400 | `{}` | `{}` | diff |
| `POST /data/chargers` | 200 | 200 | `{"Chargers":1}` | `{"Chargers":1}` | diff |
| `POST /data/crm/chargers/request` | 200 | 200 | `{"CrmOnboardingRequests":1}` | `{"CrmOnboardingRequests":1}` | diff |
| `POST /data/crm/chargers/submit` | 200 | 200 | `{"CrmOnboardingRequests":1}` | `{"CrmOnboardingRequests":1}` | diff |
| `POST /data/crm/stations/:stationId/chargers` | 200 | 200 | `{"CrmOnboardingRequests":1}` | `{"CrmOnboardingRequests":1}` | diff |
| `POST /data/crm/stations/:stationId/chargers/request` | 200 | 200 | `{"CrmOnboardingRequests":1}` | `{"CrmOnboardingRequests":1}` | diff |
| `POST /data/ev/admin/payment-gateways/reorder` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/ev/auth/apple` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/ev/auth/google` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/ev/auth/login-otp` | 401 | 400 | `{}` | `{}` | diff |
| `POST /data/ev/auth/register` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/ev/auth/signout` | 401 | 401 | `{}` | `{}` | diff |
| `POST /data/ev/auth/signup` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/ev/auth/verify-otp` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/ev/charger/:chargerId/clear-cache` | 400 | 400 | `{}` | `{}` | diff |
| `GET /data/ev/charging/:bookingId/socket` | 404 | 404 | `{}` | `{}` | diff |
| `POST /data/ev/notifications` | 400 | 400 | `{}` | `{}` | diff |
| `DELETE /data/ev/notifications/delete-all` | 200 | 200 | `{}` | `{}` | diff |
| `PUT /data/ev/notifications/read-all` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/ev/payu/failure` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/ev/payu/sdk/verify` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/ev/payu/success` | 200 | 200 | `{}` | `{}` | diff |
| `PUT /data/ev/policy` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/ev/profile/change-password` | 400 | 400 | `{}` | `{}` | diff |
| `DELETE /data/ev/profile/delete-account` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/ev/profile/password/reset` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/ev/profile/password/send-otp` | 404 | 200 | `{}` | `{"OtpVerifications":1}` | diff |
| `POST /data/ev/security/biometric/login` | 404 | 403 | `{}` | `{}` | diff |
| `POST /data/ev/security/mpin/forgot` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/ev/security/mpin/send-otp` | 404 | 200 | `{}` | `{"OtpVerifications":1}` | diff |
| `POST /data/ev/security/mpin/update` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/ev/security/mpin/verify` | 400 | 400 | `{}` | `{}` | diff |
| `PUT /data/ev/support/:id/resolve` | 200 | 200 | `{"EvNotifications":1}` | `{"EvNotifications":1}` | diff |
| `POST /data/marketing/notifications` | 200 | 200 | `{"Notifications":1,"EvNotifications":42}` | `{"Notifications":1,"EvNotifications":57}` | match |
| `PUT /data/settings/profile` | 500 | 500 | `{"EvNotifications":41}` | `{"EvNotifications":27}` | diff |
| `PUT /data/station-owner/chargers/:id` | 404 | 404 | `{"EvNotifications":1}` | `{}` | match |
| `POST /data/station-owner/marketing/offers` | 200 | 200 | `{"Offers":1}` | `{"Offers":1}` | diff |
| `PUT /data/station-owner/marketing/offers/:id` | 404 | 404 | `{}` | `{}` | diff |
| `POST /data/station-owner/settlements/request` | 410 | 410 | `{}` | `{}` | diff |
| `POST /data/superadmin/charger-requests/:id/approve` | 404 | 404 | `{}` | `{}` | diff |
| `POST /data/superadmin/charger-requests/:id/reject` | 404 | 404 | `{}` | `{}` | diff |
| `POST /data/superadmin/chargers` | 500 | 200 | `{}` | `{"Chargers":1}` | diff |
| `POST /data/superadmin/crm-requests/:id/reject` | 404 | 404 | `{}` | `{}` | diff |
| `POST /data/superadmin/masters/charger-types` | 400 | 400 | `{"EvNotifications":2}` | `{"EvNotifications":41}` | match |
| `POST /data/superadmin/masters/commissions` | 500 | 500 | `{"EvNotifications":37}` | `{"EvNotifications":1}` | match |
| `DELETE /data/superadmin/masters/commissions/:id` | 500 | 500 | `{"EvNotifications":3}` | `{}` | match |
| `POST /data/superadmin/public/partner-requests` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/superadmin/public/queries` | 400 | 400 | `{}` | `{}` | diff |
| `PUT /data/superadmin/settings/profile` | 500 | 500 | `{}` | `{}` | diff |
| `POST /data/superadmin/stations` | 200 | 200 | `{"Stations":1}` | `{"Stations":1}` | diff |
| `POST /data/superadmin/support-tickets` | 200 | 200 | `{"SupportTickets":1}` | `{"SupportTickets":1}` | diff |
| `POST /data/superadmin/support-tickets/:id/assign` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/superadmin/support-tickets/:id/escalate` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/superadmin/support-tickets/:id/in-progress` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/superadmin/support-tickets/:id/reassign` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/superadmin/support-tickets/:id/reply` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/superadmin/support-tickets/:id/request-to-superadmin` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/superadmin/support-tickets/:id/resolve` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/superadmin/support-tickets/:id/status` | 200 | 200 | `{}` | `{}` | diff |
| `PUT /data/superadmin/support-tickets/:id/status` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/superadmin/tickets/:id/in-progress` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/superadmin/tickets/:id/reply` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/superadmin/tickets/:id/resolve` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/superadmin/users` | 400 | 400 | `{}` | `{}` | diff |
| `POST /data/superadmin/users/ev/:id/deactivate` | 404 | 404 | `{}` | `{}` | diff |
| `POST /data/superadmin/users/land-owners` | 500 | 500 | `{}` | `{}` | diff |
| `POST /data/superadmin/users/owners` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/superadmin/users/station-owners` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/support-tickets` | 200 | 200 | `{"SupportTickets":1}` | `{"SupportTickets":1}` | diff |
| `POST /data/support-tickets/:id/escalate` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/support-tickets/:id/in-progress` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/support-tickets/:id/request-to-superadmin` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/support-tickets/:id/resolve` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/support-tickets/:id/status` | 200 | 200 | `{}` | `{}` | diff |
| `PUT /data/support-tickets/:id/status` | 200 | 200 | `{}` | `{}` | diff |
| `POST /data/users/owners` | 200 | 200 | `{}` | `{}` | diff |
