# Login & Authentication Debug Report (`migrated/`)

**Date:** 2026-12-09  
**Harness:** [login-debug.mjs](file:///d:/Node/JAKHAR_JS/migrated/tests/parity/login-debug.mjs)  
**Results JSON:** [login-debug-results.json](file:///d:/Node/JAKHAR_JS/migrated/tests/parity/login-debug-results.json)  
**Servers Compared:** Old Fastify (`apps/Server`, port `18094`, cloned DB `jakhar_login_old`) vs New Express (`migrated/`, port `28094`, cloned DB `jakhar_login_new`, identical `JWT_SECRET`, `AUTH_V1_OTP_PEPPER`, and RabbitMQ isolation)

---

## 1. Executive Summary

- **Total Live Auth & Session Checks Executed:** **45** (`45/45` statusMatch, **`44/45`** identical HTTP status codes, **`1`** intentional fix of an Old Fastify exclusion bug on `/data/ev/auth/login-otp`).
- **Pre-existing Real DB Users Verified:** Real `citrine` admin `AD_001` (`POST /data/auth/login`, `POST /data/admin/auth/password/forgot`) and EV driver `70d46b0a-1057-40f2-8b2d-88034eee1833` (`POST /data/ev/auth/login`), plus seeded SHA-256, bcrypt, blocked, MPIN, and `/v1` users.
- **Cross-Server JWT Compatibility Verified:**
  - Old `/data/auth/login` JWT accepted (`200 OK`) on New `GET /data/auth/profile`.
  - Old `/v1/auth` `accessToken` accepted (`200 OK`) on New `GET /v1/users/me` when sharing `"Users"."currentSessionId"` and `"AuthSessions"`.
- **Auth Failure Logging Added:** `20+` `[AUTH FAILURE]` structured warn logs verified across portal, admin, EV, MPIN, OTP, social, and `/v1` guards/routes.
- **SMS & Email Failure Visibility Verified:** Covered by unit test (`SMS_API_KEY` unset -> `[sendSms] SMS_API_KEY is not configured`; `EMAIL_USER`/`EMAIL_PASS` unset -> `[sendEmailCustom]` + `[EMAIL] OTP dispatch failed`).

---

## 2. Root Causes Found & Fixed in `migrated/`

| # | Bug / Root Cause | Affected Flow(s) | Fix Applied |
|---|---|---|---|
| 1 | **`normalizeIndianMobile()` returns `{ e164, national }`, not a string** | `POST /data/ev/auth/signup` (`500`: `value too long for type character varying(50)` because `sqlBuilder.js` serialized `{e164, national}` JSON to `phone` `varchar(50)`), `register` (`.slice` on object), `updateProfile`, `resetPasswordWithOtp`, `forgotMpin`, `sendPasswordOtp`, `sendMpinOtp`, `biometricLogin` | Extracted `?.national` string consistently across [LegacyEvAuthService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-auth/LegacyEvAuthService.js), updated `_findUserByPhone()` to return normalized national string, and updated `profileImage`/`isMobileVerified`/`isEmailVerified` columns to match actual PostgreSQL `"Users"` columns. |
| 2 | **Missing 12 Auth/Portal/OTP/ActivityLog Routes in Express** | `POST /data/auth/login`, `logout`, `password/change`, `GET /data/auth/profile`, `PUT /data/auth/profile/update`, `POST /data/auth/resend-otp`, `send-otp-generic`, `verify-otp-generic`, `GET /data/auth/activity-logs`, `GET /data/admin/settings/activity-logs`, `GET /data/superadmin/settings/activity-logs`, `POST /data/ev/auth/login-otp` | Registered all 12 routes in [authRouter.js](file:///d:/Node/JAKHAR_JS/migrated/src/routes/authRouter.js), [adminRouter.js](file:///d:/Node/JAKHAR_JS/migrated/src/routes/adminRouter.js), and [superadminRouter.js](file:///d:/Node/JAKHAR_JS/migrated/src/routes/superadminRouter.js), aligned `"ActivityLogs"` integer PK insert in [LegacyPortalAuthService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-auth/LegacyPortalAuthService.js), and aligned `"OtpVerifications"` / `"AuthMpinCredentials"` / `"Users"` columns. |
| 3 | **Schema Column Mismatches vs PostgreSQL `"Users"` & `"OtpVerifications"`** | `LoginSessions`, `OtpVerifications`, `Users`, `AuthMpinCredentials` queries (`passwordHash`, `mpinHash`, `failedAttempts`, `verifiedAt`, `phoneVerified`, `emailVerified`, `googleId`, `appleId`) | Updated repositories and auth services ([LegacyEvAuthService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-auth/LegacyEvAuthService.js), [LegacyPortalAuthService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-auth/LegacyPortalAuthService.js), [OtpService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-auth/OtpService.js), [AdminDashboardAuthService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-admin/AdminDashboardAuthService.js)) to target the actual database columns. |
| 4 | **Legacy EV MPIN Restricted to 6 Digits + Wrong MPIN Returned `401`** | `POST /data/ev/security/mpin/set`, `verify`, `update`, `forgot` (`Old=200` on 4-digit PIN `'4829'`, `New=400`; wrong MPIN `Old=400`, `New=401`) | Added `assertAcceptableLegacyMpin()` (accepting 4 or 6 digits per `SetMpinSchema`) + `confirmMpin` validation and returned `400 'Incorrect M-PIN'` matching Old `EvAppDataApi.ts`. Kept strict 6-digit policy on `/v1/auth/mpin/*`. |
| 5 | **Test OTP Bypass Ran Before DB Expiry Check** | `POST /data/ev/auth/verify-otp` (`EXPIRED OTP` returned `200` when mobile was also in `AUTH_V1_TEST_NUMBERS`) | Updated [OtpService.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-auth/OtpService.js) `verifyOtp()` to query active `OtpVerifications` and enforce `expiresAt` (`400 OTP_EXPIRED`) before evaluating `_isTestBypass()`. |
| 6 | **`/data/ev/auth/register` Omitted `accountType` Validation** | `POST /data/ev/auth/register` missing `accountType` returned `400` on Old `RegisterUserSchema` vs `200` on New | Enforced `accountType` (`'Individual' | 'Enterprise'`), `fullName`, and `enterpriseName` validation matching `EvAppDataApi.ts`. |
| 7 | **401 Envelope Shapes & Auth Failure Logging** | `POST /data/auth/login` (`401`), `GET /data/auth/profile` (`401`), `authMiddleware.js`, `errorHandler.js` | Matched Old 401 bodies (`{ error: 'Unauthorized', message: ... }`) and added `[AUTH FAILURE]` warn logging across [authMiddleware.js](file:///d:/Node/JAKHAR_JS/migrated/src/middleware/authMiddleware.js), [errorHandler.js](file:///d:/Node/JAKHAR_JS/migrated/src/middleware/errorHandler.js), [authRouter.js](file:///d:/Node/JAKHAR_JS/migrated/src/routes/authRouter.js), and auth services. |

---

## 3. JWT, Secret & Session Verification

- **Signing / Verification Parity:**
  - Portal & Legacy EV JWTs use `HS256` with `getJwtSecret()` (`JWT_SECRET`) and carry `id`/`sub`, `roles`, `tenant_id`, and `sessionId`.
  - `/v1` access tokens use `HS256`, `getJwtSecret()`, `issuer: 'citrineos-auth-v1'`, `audience: 'citrineos-ev-app'`, `scope: 'auth-v1:access'`, `sid` (= `AuthSessions.id`), and `sessionId` (`Users.currentSessionId`).
- **Dual-Server Cross-JWT Proof:**
  - Check #6 (`Old /data/auth/login` token -> New `GET /data/auth/profile`): `200 === 200`.
  - Check #38 (`Old /v1` accessToken -> New `GET /v1/users/me`): `200 === 200`.

---

## 4. Documented Old Server Quirks (Preserved / Noted)

1. **`POST /data/ev/auth/login-otp` (Check #30, `Old 401` vs `New 200`):** Old `ApiAuthPlugin.isExcludedRoute()` lists `/data/auth/login-otp` publicly but omits `/data/ev/auth/login-otp`, causing Old to reject unauthenticated OTP login requests with `401`. New treats `/data/ev/auth/login-otp` as public (`200 OK`) alongside `/data/auth/login-otp`.
2. **`POST /data/auth/password/change` on bcrypt accounts:** Old `ApiAuthPlugin.ts:1003` hashes `currentPassword` only with SHA-256 on password change (`400` when the stored user password uses `$2b$` bcrypt). New's `verifyPassword()` supports bcrypt, SHA-256, and legacy hashes; both Old & New pass `200 OK` for SHA-256 accounts (`AD_001`, `DBG_ADM_SHA`).
3. **`POST /data/ev/auth/send-otp` with `{ phone }` vs `{ mobile }`:** Old `EvAppDataApi.ts:4223` checks `body.value || body.email || body.mobile` (ignoring `body.phone` despite `SendOtpSchema` declaring `phone`). New accepts both `mobile` and `phone` (`200 OK` on valid 10-digit Indian mobile).

---

## 5. Flow-by-Flow Parity Matrix (45 / 45 Checks Passed)

| # | Flow / Check | Old | New | Result |
|---:|---|---:|---:|---|
| 1 | `POST /data/auth/login` (valid bcrypt admin) | 200 | 200 | Match |
| 2 | `POST /data/auth/login` (wrong password) | 401 | 401 | Match |
| 3 | `POST /data/auth/login` (blocked user) | 403 | 403 | Match |
| 4 | `GET /data/auth/profile` (unauthenticated) | 401 | 401 | Match |
| 5 | `GET /data/auth/profile` (authenticated) | 200 | 200 | Match |
| 6 | Cross-JWT: Old `/data/auth/login` -> New `/data/auth/profile` | 200 | 200 | Match |
| 7 | `PUT /data/auth/profile/update` | 200 | 200 | Match |
| 8 | `GET /data/auth/activity-logs` | 200 | 200 | Match |
| 9 | `POST /data/auth/login` (SHA-256 admin) | 200 | 200 | Match |
| 10 | `POST /data/auth/password/change` (SHA-256 admin) | 200 | 200 | Match |
| 11 | `POST /data/auth/logout` | 200 | 200 | Match |
| 12 | `POST /data/auth/send-otp-generic` (phone) | 200 | 200 | Match |
| 13 | `POST /data/auth/verify-otp-generic` (wrong OTP) | 400 | 400 | Match |
| 14 | `POST /data/auth/login-otp` (test bypass `9999999999:123456`) | 200 | 200 | Match |
| 15 | `POST /data/admin/auth/login` (valid) | 200 | 200 | Match |
| 16 | `POST /data/admin/auth/login` (wrong password) | 401 | 401 | Match |
| 17 | `POST /data/admin/auth/password/forgot` | 200 | 200 | Match |
| 18 | `POST /data/ev/auth/login` (EV user SHA-256 pw) | 200 | 200 | Match |
| 19 | `POST /data/ev/auth/login` (wrong password) | 401 | 401 | Match |
| 20 | `POST /data/ev/security/mpin/set` (4-digit MPIN) | 200 | 200 | Match |
| 21 | `POST /data/ev/security/mpin/verify` (valid) | 200 | 200 | Match |
| 22 | `POST /data/ev/security/mpin/verify` (wrong MPIN) | 400 | 400 | Match |
| 23 | `POST /data/ev/auth/signup` | 200 | 200 | Match |
| 24 | `POST /data/ev/auth/send-otp` (`mobile: 9876598001`) | 200 | 200 | Match |
| 25 | `POST /data/ev/auth/verify-otp` (WRONG OTP) | 400 | 400 | Match |
| 26 | `POST /data/ev/auth/verify-otp` (EXPIRED OTP) | 400 | 400 | Match |
| 27 | `POST /data/ev/auth/register` (missing `accountType`) | 400 | 400 | Match |
| 28 | `POST /data/ev/auth/register` (`Individual` + verified OTPs) | 200 | 200 | Match |
| 29 | `POST /data/ev/security/biometric/login` (enabled user) | 200 | 200 | Match |
| 30 | `POST /data/ev/auth/login-otp` (Old `isExcludedRoute` omission) | 401 | 200 | Documented Old Bug Fix |
| 31 | `POST /v1/auth/otp/request` (`9999999999`) | 200 | 200 | Match |
| 32 | `POST /v1/auth/otp/verify` (WRONG OTP) | 401 | 401 | Match |
| 33 | `POST /v1/auth/otp/verify` (VALID OTP -> `SETUP`) | 200 | 200 | Match |
| 34 | `POST /v1/auth/mpin/setup` (6-digit) | 200 | 200 | Match |
| 35 | `POST /v1/mpin/verify` | 200 | 200 | Match |
| 36 | `POST /v1/auth/token/refresh` | 200 | 200 | Match |
| 37 | `POST /v1/auth/otp/request` (existing `DBG_EV_1`) | 200 | 200 | Match |
| 38 | Cross-JWT: Old `/v1` `accessToken` -> New `/v1/users/me` | 200 | 200 | Match |
| 39 | `POST /v1/auth/otp/request` (expiry test setup) | 200 | 200 | Match |
| 40 | `POST /v1/auth/otp/verify` (EXPIRED OTP) | 401 | 401 | Match |
| 41 | `POST /v1/auth/social/google` (invalid `idToken`) | 401 | 401 | Match |
| 42 | `POST /v1/auth/social/apple` (invalid `idToken`) | 401 | 401 | Match |
| 43 | `POST /data/auth/login` (real DB admin `AD_001`, wrong pw) | 401 | 401 | Match |
| 44 | `POST /data/admin/auth/password/forgot` (real DB admin `AD_001`) | 200 | 200 | Match |
| 45 | `POST /data/ev/auth/login` (real DB EV user `70d46b0a-...`, wrong pw) | 401 | 401 | Match |

---

## 6. Phase 9 Deep Check: Real-App Google, Apple, Phone OTP, MPIN, Refresh & Logout Audit

**Verification Test:** [auth-v1-deep.test.js](file:///d:/Node/JAKHAR_JS/migrated/tests/auth-v1-deep.test.js) (4/4 suites passed against local RS256 JWKS, Google `tokeninfo`, Fortius SMS mock formats, and temporary DB clone of real `jakhar_ev_new` with `AuthIdentities`: `GOOGLE=9`, `PHONE=3`, `APPLE=1`).

### A. Line-by-Line Root Causes Found for Real-App `/v1` Failures

| # | Flow | Exact Root Cause Found | Fix Applied |
|---|---|---|---|
| 1 | **`POST /v1/auth/social/google` & `/v1/auth/social/apple`** | **Firebase Admin SDK never initialized at startup or inside `AuthV1Service.socialLogin()`.** Old Fastify loaded `packages/core/src/util/firebase/firebase.ts` via `EvAppDataApi.ts`, which initialized `firebase-admin` on boot from `firebaseServiceAccount.json`. In `migrated/`, `AuthV1Service.js:1652` called `getAuth().verifyIdToken()` without calling `initFirebase()`. Worse, `firebase-admin` v12+ throws `{ name: 'Error', code: 'app/no-app' }` (not `FirebaseAppError`), so `AuthV1Service` silently swallowed the missing-app error and returned `401 AUTH_SOCIAL_TOKEN_INVALID` instead of verifying tokens (or returning `503 AUTH_SOCIAL_UNAVAILABLE`). | Called `initFirebase()` at server startup ([server.js](file:///d:/Node/JAKHAR_JS/migrated/src/server.js) + [routeUtils.js](file:///d:/Node/JAKHAR_JS/migrated/src/routes/routeUtils.js)) and inside `AuthV1Service.socialLogin()` with fallback path `../packages/core/src/util/firebase/firebaseServiceAccount.json`, fixed `error?.code === 'app/no-app' || code.startsWith('app/')` -> `503 AUTH_SOCIAL_UNAVAILABLE`, and added explicit failure reason logs. |
| 2 | **Direct Google/Apple OIDC ID Tokens (`accounts.google.com` / `appleid.apple.com`)** | Old `authV1.service.ts` and earlier New `AuthV1Service.js` only accepted Firebase Auth ID tokens (`verifyIdToken`), rejecting raw Google Sign-In OAuth ID tokens or Apple identity tokens without logging why. Also `GOOGLE_CLIENT_ID`, `GOOGLE_WEB_CLIENT_ID`, `APPLE_CLIENT_ID`, and `APPLE_BUNDLE_ID` are missing in both `.env` files. | Added `verifyOidcJwtViaJwks()` & `verifyGoogleTokenInfo()` in [firebase.js](file:///d:/Node/JAKHAR_JS/migrated/src/utils/firebase.js) + issuer routing in [AuthV1Service.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-auth/AuthV1Service.js). When `GOOGLE_CLIENT_ID`/`APPLE_CLIENT_ID` is unset and a direct OIDC token arrives, logs a clear 1-line warning naming the missing env var. |
| 3 | **Phone OTP (`SMS`) response parsing & `SAFE_TEST_MODE=true`** | In [sms.js](file:///d:/Node/JAKHAR_JS/migrated/src/utils/sms.js), boolean JSON failure (`{"status":false,"message":"Insufficient credits"}`) previously evaluated `isSuccess = true` because `'"status":"false"'` only checked string `"false"`. Under `SAFE_TEST_MODE=true` (local default), real SMS sends are intentionally suppressed (`[SAFE_MODE] would send SMS ...`), so live phone OTP login requires `AUTH_V1_TEST_NUMBERS` (e.g. `6350481444:123456`) unless `SAFE_TEST_MODE=false`. | Fixed boolean/status/code failure detection in [sms.js](file:///d:/Node/JAKHAR_JS/migrated/src/utils/sms.js), extracted `providerMessageId`, masked phone logs in [authV1Helpers.js](file:///d:/Node/JAKHAR_JS/migrated/src/services/jakhar-auth/authV1Helpers.js), and added `[AUTH ENV]` startup notice for `SAFE_TEST_MODE=true`. |
| 4 | **Cross-server JWT secret difference (`JWT_SECRET`)** | Old `apps/Server/.env` omits `JWT_SECRET`, so Old falls back to `'citrineos-default-secret-key-change-me-in-production'`, while `migrated/.env` uses a distinct generated 43-char `JWT_SECRET`. Existing tokens minted by Old fail with `401` on live New unless `JWT_SECRET` matches between servers. | Logged `[AUTH ENV]` checks and documented `JWT_SECRET` alignment requirement in [LOGIN_DEBUG.md](file:///d:/Node/JAKHAR_JS/migrated/LOGIN_DEBUG.md). |

### B. Required Env Keys per Flow (`migrated/.env` vs `apps/Server/.env`)

| Flow | Required Env Keys | Old `apps/Server/.env` | New `migrated/.env` | Startup / Request Log Behavior When Missing |
|---|---|---|---|---|
| **Google Social (`/v1/auth/social/google`)** | `FIREBASE_SERVICE_ACCOUNT_PATH` (Firebase tokens); `GOOGLE_CLIENT_ID` / `GOOGLE_WEB_CLIENT_ID` (optional direct Google OAuth tokens) | `FIREBASE_SERVICE_ACCOUNT_PATH` unset (auto-loaded `packages/core/src/util/firebase/firebaseServiceAccount.json`); `GOOGLE_CLIENT_ID` unset | `FIREBASE_SERVICE_ACCOUNT_PATH` set (valid JSON); `GOOGLE_CLIENT_ID` / `GOOGLE_WEB_CLIENT_ID` missing | Startup `[AUTH ENV]` warns if Firebase unreadable or `GOOGLE_CLIENT_ID` missing; request logs `code=... reason=...` |
| **Apple Social (`/v1/auth/social/apple`)** | `FIREBASE_SERVICE_ACCOUNT_PATH` (Firebase tokens); `APPLE_CLIENT_ID` / `APPLE_BUNDLE_ID` (optional direct Apple tokens) | Unset (auto-loaded Firebase file) | `FIREBASE_SERVICE_ACCOUNT_PATH` set; `APPLE_CLIENT_ID` / `APPLE_BUNDLE_ID` missing | Startup `[AUTH ENV]` warns if `APPLE_CLIENT_ID` missing; request logs `code=... reason=...` |
| **Phone OTP (`/v1/auth/otp/request`, `/verify`)** | `SMS_API_KEY`, `SMS_GATEWAY_URL`, `SMS_SENDER_ID`, `AUTH_V1_OTP_PEPPER`, `SAFE_TEST_MODE`, `AUTH_V1_TEST_NUMBERS` | `SMS_API_KEY`/`SMS_GATEWAY_URL`/`AUTH_V1_OTP_PEPPER` unset (fell back to hardcoded defaults in `sendSms.ts`); `AUTH_V1_TEST_NUMBERS` set | All SMS keys, `AUTH_V1_OTP_PEPPER`, `AUTH_V1_TEST_NUMBERS`, `SAFE_TEST_MODE=true` set | Startup `[AUTH ENV]` logs `SAFE_TEST_MODE=true` test-number notice, or warns if `SMS_API_KEY`/`SMS_GATEWAY_URL` missing when `SAFE_TEST_MODE=false`; request logs `[sendSms] SMS_API_KEY is not configured` |
| **MPIN (`/v1/auth/mpin/*`, `/v1/mpin/*`)** | `JWT_SECRET`, `AUTH_V1_OTP_PEPPER` | `JWT_SECRET` unset (default string); `AUTH_V1_OTP_PEPPER` unset | Both set (`JWT_SECRET` differs from Old fallback) | Startup `[AUTH ENV]` warns if `JWT_SECRET` or `AUTH_V1_OTP_PEPPER` missing; `MPIN_RESET` via email warns if `EMAIL_USER`/`EMAIL_PASS` missing |
| **Refresh & Logout (`/v1/auth/token/refresh`, `/v1/auth/logout`)** | `JWT_SECRET` | Unset (default string) | Set (different value from Old default) | Startup `[AUTH ENV]` warns if `JWT_SECRET` missing; `[AUTH FAILURE]` logs `status=401 code=... reason=...` |

### C. Deep Check Results on `jakhar_ev_new` Real-Data Temp Clone & Mock Endpoints

| Check | Coverage Scope | Result |
|---|---|---|
| Google OIDC RS256 + local JWKS (`valid`, `expired`, `wrong aud`, `wrong iss`, `missing email`) | RSA-2048 signed JWT + mock JWKS + mock `tokeninfo` + real DB `GOOGLE` identity lookup | **Pass** (`200` on existing real `GOOGLE` user; `401` on bad `aud`/`iss`/`expired`/no `email`) |
| Apple OIDC RS256 + local JWKS (`existing real APPLE identity`, omitted email) | Signed Apple JWT + real DB `APPLE` `AuthIdentities` lookup (`nextStep=HOME`) | **Pass** (`200`) |
| SMS Provider (`Fortius Success`, `status:false`, `ErrorCode:013`, missing `SMS_API_KEY`, `SAFE_TEST_MODE=true`) | Mock HTTP gateway + `GatewaySmsProvider` + `sendSms` | **Pass** |
| Existing real DB Phone OTP -> Verify -> `/v1/users/me` -> Refresh -> Logout -> Revoked check | Cloned `jakhar_ev_new` user `6350481444` (`85daea75-...`) | **Pass** (`200` -> `200` -> `200` -> `200` -> `200` -> `401` post-logout) |
| Startup Auth Env Diagnostics | Missing `GOOGLE_CLIENT_ID`, `APPLE_CLIENT_ID`, `JWT_SECRET`, `SMS_API_KEY`, `EMAIL_USER` | **Pass** (explicit `[AUTH ENV]` logs verified) |

