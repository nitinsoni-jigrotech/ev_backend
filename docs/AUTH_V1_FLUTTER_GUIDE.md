# EV App Auth v1 - Flutter Integration Guide

Date: 2026-09-28 · Audience: Flutter developer · Replaces the 2026-09-25 version

## What changed

The backend has a new sign-in system under `/v1/auth`. Use it for the phone + OTP journey; the old `/data/ev/auth/*` routes still work and were not changed.

- **Phone, email and MPIN are all mandatory** before an account gets a session. The backend decides what is still missing; the app never works it out.
- **New user: 3 screens.** Phone, then OTP, then one setup screen (email + MPIN), then Home.
- **Returning complete user: 2 screens.** Phone, then OTP, then Home.
- **Two tokens.** A short-lived access token and a rotating refresh token. Their lifetimes come back in every token response as integer seconds; do not hard-code them.
- **One active device per user.** Signing in on another phone ends the first phone's session.
- **No account guessing.** Requesting an OTP gives the same answer for known and unknown numbers.
- **Errors are HTTP status + a display `message`.** No error codes, no request ids.

Email is only stored (trimmed, lower-cased, unique). It is not verified.

## Test setup and credentials

There is no API key or client secret. For testing, use a fixed test number, which needs one setting on the backend.

| Item | Value |
| --- | --- |
| Base URL (local) | `http://localhost:8080` |
| Base URL (shared dev/staging) | The URL where this backend build is deployed. Ask the backend owner. |
| Test mobile number | `9999999999` |
| Test OTP (no SMS is sent) | `123456` |
| Test email | any unused address, for example `qa+1@example.com` |
| Test MPIN | `482913` (new PIN for the change test: `739104`) |
| Postman collection | `postman/EV_Auth_v1.postman_collection.json` in the repo |

The test number only works when the backend is started with `AUTH_V1_TEST_NUMBERS="9999999999:123456"`. Without it the OTP is sent by real SMS. Do not enable it in production.

On the local machine the Docker container on port 8080 runs the old build. Run the new backend instead, or `/v1` returns 404.

## Conventions

Every `/v1` request and response is JSON, and every response carries `Cache-Control: no-store`. Requests reject unknown fields with HTTP 400, so send only the fields listed below. There is no device header.

| Header | When | Meaning |
| --- | --- | --- |
| `Idempotency-Key` | otp/verify, mpin/setup, token/refresh, mpin/reset | A new UUID per user action. Resend the same key when you retry after a timeout; use a new key for a new attempt. |
| `Authorization: Bearer ...` | Protected calls | The access token; for `mpin/setup`, the one-time setup token instead. |

Every response uses the same envelope. Successful:

```json
{ "success": true, "statusCode": 200, "message": "OTP sent", "timestamp": "2026-09-28T10:00:00.000Z", "data": { } }
```

Failed (no `data`, no error code):

```json
{ "success": false, "statusCode": 401, "message": "OTP is invalid or expired", "timestamp": "2026-09-28T10:00:00.000Z" }
```

`timestamp` is informational only. Branch on the HTTP status and, after a successful OTP verify, on `nextStep`. **Never compare `message` text.** When a wait helps, a `Retry-After` header (seconds) is sent with the 429/423/503.

Token kinds are not interchangeable:

| Token | Comes from | Use |
| --- | --- | --- |
| `accessToken` (JWT) | verify (HOME), setup, refresh, reset | Protected `/v1` calls and the existing `/data/ev/*` calls |
| `refreshToken` (opaque, single use) | same | `POST /v1/auth/token/refresh` only |
| `setupToken` (opaque, single use, 10 min) | verify (SETUP) | `POST /v1/auth/mpin/setup` only. It cannot open any other API. |

## User flows

```mermaid
sequenceDiagram
  participant App
  participant API as /v1/auth
  App->>API: otp/request (mobile)
  API-->>App: challengeId, expiresIn, resendAvailableIn
  App->>API: otp/verify (challengeId, otp)
  API-->>App: nextStep=SETUP, setupToken, needsEmail, needsMpin
  App->>API: mpin/setup (Bearer setupToken, email + mpin)
  API-->>App: token pair
```

A returning complete user skips the last call: verify already returns `nextStep=HOME` with the token pair.

### 1. New user, or an account missing email and/or MPIN

1. `POST /v1/auth/otp/request` with the mobile number. Start the OTP countdown from `expiresIn` and the resend countdown from `resendAvailableIn` (both seconds).
2. `POST /v1/auth/otp/verify`. The answer has `nextStep: "SETUP"`, a `setupToken`, and two booleans `needsEmail` and `needsMpin`. Keep the setup token in memory only.
3. Show ONE setup screen with exactly the fields whose flag is `true` (email, MPIN, or both). Submit them together: `POST /v1/auth/mpin/setup` with `Bearer <setupToken>` and only the visible fields. The answer is the token pair; store it and go Home.

If setup fails with a field error (400 bad email, 409 email in use, 422 weak MPIN), the setup token is **not** used up: show the message, let the user fix the field, and resubmit with the same token but a new `Idempotency-Key`.

### 2. Returning complete user

Request OTP, then verify OTP. The answer is `nextStep: "HOME"` with the token pair; go Home. No profile or session call is needed.

### 3. App reopen

1. Read the refresh token from secure storage. None: show login.
2. `POST /v1/auth/token/refresh`. Success: keep the new tokens and go Home. Do not call a profile endpoint to decide the route.
3. HTTP 401 or 403 from refresh: clear stored tokens and show login.
4. Network error, timeout or HTTP 5xx: keep the refresh token and show a retry state. Never wipe it on a network failure.

### 4. Change MPIN

`POST /v1/auth/mpin/change` with the current and new PIN. The session stays signed in. A wrong current PIN is HTTP 400; five in a row is HTTP 423 for 15 minutes.

### 5. Forgot MPIN (two calls)

1. `POST /v1/auth/otp/request` with `{ mobile, purpose: "MPIN_RESET" }`. Same response as a login OTP.
2. `POST /v1/auth/mpin/reset` with `{ challengeId, otp, mpin }`. The OTP is verified and the MPIN replaced in one step. All older sessions end, the lock clears, and you get a fresh token pair. Turn the local biometric preference off.

### 6. Sensitive action (payment, start charging)

There is no separate "verify MPIN" endpoint any more. Send the MPIN inside the business request itself, so the server checks it and performs the action in one step. Do not treat any earlier "MPIN OK" as authorization. (The charging/payment endpoints that accept `mpin` are a separate change; until then keep using the existing ones.)

### 7. Logout

`POST /v1/auth/logout` with the access token (or the refresh token in the body). It returns success with no `data`. Clear local tokens whatever the response.

### 8. Signed in on another phone

The next protected call returns HTTP 401 and refresh returns 401. Clear tokens, go to login and say the account was signed in on another device.

## Endpoint reference

Seven auth endpoints plus the profile read, all under `{baseUrl}/v1`. "Idem" means an `Idempotency-Key` header is required.

| Method and path | Auth | Idem | Request body | `data` in the success response |
| --- | --- | --- | --- | --- |
| POST `/auth/otp/request` | none | no | `{ mobile, purpose? }` | `{ challengeId, expiresIn, resendAvailableIn }` |
| POST `/auth/otp/verify` | none | yes | `{ challengeId, otp }` | HOME or SETUP shape (below) |
| POST `/auth/mpin/setup` | Bearer setupToken | yes | `{ email?, mpin? }` (at least one) | token pair |
| POST `/auth/token/refresh` | none | yes | `{ refreshToken }` | token pair |
| POST `/auth/logout` | Bearer access, or refresh token in body | no | optional `{ refreshToken }` | none |
| POST `/auth/mpin/change` | Bearer access | no | `{ currentMpin, newMpin }` | none |
| POST `/auth/mpin/reset` | none | yes | `{ challengeId, otp, mpin }` | token pair |
| GET `/users/me` | Bearer access | no | none | basic profile (not for navigation) |

Field rules:

- `mobile`: a 10-digit Indian mobile starting 6-9. Spaces, `+91`, `91` and a leading `0` are accepted; anything else is HTTP 400.
- `purpose`: `LOGIN` (default) or `MPIN_RESET`.
- `otp`: exactly 6 digits. `challengeId`: the opaque value from the request call.
- `email`: 3 to 254 characters, one `@`, a dotted domain. It is trimmed and lower-cased by the server. Placeholder addresses are rejected.
- `mpin` and `newMpin`: exactly 6 digits, not repeated (`000000`), sequential (`123456`, `654321`), periodic (`121212`) or a common PIN. `currentMpin` accepts 4 to 6 digits because older accounts have a 4-digit PIN.
- Send only the fields the setup response asked for. Fields that are already complete are ignored by the server, never overwritten.

**Token pair** (`data` of setup, refresh, reset, and of verify when `nextStep` is `HOME`). All four fields are always present; the two durations are integer seconds counted from the moment of the response:

```json
{
  "accessToken": "<jwt>",
  "refreshToken": "<opaque>",
  "accessTokenExpiresIn": 600,
  "refreshTokenExpiresIn": 2592000
}
```

**Verify with `nextStep: "HOME"`** is the token pair plus `"nextStep": "HOME"`.

**Verify with `nextStep: "SETUP"`** has no tokens:

```json
{ "nextStep": "SETUP", "setupToken": "<opaque>", "needsEmail": true, "needsMpin": true }
```

`nextStep` is always exactly `HOME` or `SETUP`. If a success response is missing a field its `nextStep` requires, treat it as a contract failure, not something to guess around. On refresh, `refreshTokenExpiresIn` is the time actually left on the session, so it shrinks over the 30 days.

Limits to design around:

- OTP request: one per 30 seconds per number, at most 3 per 15 minutes and 10 per day (HTTP 429 with `Retry-After`). The test number skips the per-number limits.
- OTP verify: 5 wrong codes and that code is dead; request a new one.
- MPIN: 5 wrong tries in a row lock MPIN checks for 15 minutes; the user stays signed in.
- Refresh: about 10 per minute per token. One refresh at a time is enough.

## Errors: what the app does

Branch on the HTTP status and the endpoint you called, never on `message`. Show `message` to the user as is.

| HTTP | Typical `message` | App behavior |
| --- | --- | --- |
| 400 | `Please enter a valid mobile number`, `Please enter a valid email address`, `The request is invalid.`, `Email is required` | Field error near the current form. Also a wrong current MPIN (`The MPIN is incorrect.`); never sign the user out for it. |
| 401 on **otp/verify or mpin/reset** | `OTP is invalid or expired` | Stay on the OTP screen and clear the OTP field. Invalid and expired look identical on purpose; offer resend. |
| 401 on **mpin/setup** | `The setup session has expired...` | Setup window (10 min) is over or used. Restart at the phone screen. |
| 401 on **token/refresh** | any | Session is over. Clear tokens and go to login. |
| 401 on a protected call | any | Refresh once, retry the original request once; if refresh also fails, go to login. |
| 403 | `This account is unavailable. Please contact support.` | Blocked account. Show a support screen and clear tokens. |
| 409 on **mpin/setup** | `Email is already in use` | Stay on the setup screen. Other 409s: `Setup is already complete...` (go to login), `Please sign in with an OTP to finish setting up...` (from reset: go to the phone screen), `This Idempotency-Key was already used...` (a bug: new action needs a new key), `This request is already being processed.` (wait `Retry-After`, resend the same key). |
| 422 | `Choose a stronger MPIN` | Show it at the MPIN field. |
| 423 | `Too many incorrect attempts. Try again later or reset your MPIN.` | MPIN checks are locked. Show a timer from `Retry-After` (900 s) and offer Forgot MPIN. |
| 429 | `Please wait before trying again` | Keep the current form. Disable resend for `Retry-After` seconds. |
| 5xx / no network | `Authentication service is temporarily unavailable`, `We could not send the verification code...` | Keep state and offer retry. Retry with the same `Idempotency-Key`. |

The same status can mean different things on different endpoints; you always know which call you made, so use that context.

## Rules for the Flutter client

**Storage**

- Secure storage keys: `access_token` and `refresh_token`. Nothing else.
- Setup token and challenge id: memory only, never written to disk.
- Do not persist onboarding flags, "logged in" booleans, or account state. Backend responses are the only navigation authority.
- Never log or send to analytics: OTP, MPIN, any token, email, or the full mobile number. Clear OTP and MPIN text controllers right after submitting.

**Navigation.** After OTP verify, the only thing that decides the next screen is `nextStep`. After setup, refresh or reset succeeds, go Home. There is no "is this a new user" branch in the app.

**Refreshing tokens**

1. On a 401 from a protected call, run one refresh at a time. Requests that fail meanwhile wait for the same refresh, then retry once. Never retry a retried request, and never refresh the refresh call itself.
2. Save the new refresh token the moment the response arrives. The old one is single use.
3. Optionally schedule a proactive refresh shortly before `accessTokenExpiresIn` seconds have passed; the 401 handling stays as the fallback.
4. If the refresh call times out, resend the same refresh token with the same `Idempotency-Key`. The server returns the stored answer instead of rotating twice. Do not send the old token under a new key: that looks like token theft and ends the session.
5. On a refresh 401/403, clear tokens once and go to login once. On network/5xx errors keep the tokens.

**Idempotency keys.** Create one UUID per user action and reuse it only to retry that same request after a timeout or network error (the server remembers it for 10 minutes). Once the server has answered, even with an error, use a new key for the next attempt. Retyping a wrong OTP or fixing an email is a new attempt, so it needs a new key.

**Disable only what is in flight.** On the OTP and setup screens disable the button being pressed, not the whole screen, and keep entered digits and the email after an error.

**Biometric stays local.** The device biometric (`local_auth`) may unlock secure storage so the app can use its refresh token; it never proves identity to the server. Never send a "biometric OK" flag. Turn the local preference off after a Forgot MPIN reset.

## What did not change, and what to watch for

The old endpoints under `/data/ev` keep working exactly as before: email and password login, signup, register, Google and Apple sign-in, `send-otp`, `verify-otp`, the 4-digit `security/mpin/*` routes and the biometric routes. Those login methods still return a 24-hour token with no refresh token. Only the phone + OTP journey moves to `/v1`.

- **The `/v1` access token also works on the existing `/data/ev/*` APIs** (bookings, wallet, stations and so on). Send it as `Authorization: Bearer ...` the same way.
- **Old endpoints have their own error format** (`success`, `statusCode`, `message`, sometimes `errors`). On a 401 from an old endpoint, refresh once and retry once. If refresh fails, sign the user out.
- **One device applies across both systems.** Signing in through an old login on another phone also ends the `/v1` session.
- **Use only the `/v1` MPIN endpoints in the new app.** A PIN set, changed or reset through `/v1` is 6 digits and is not visible to the old `/data/ev/security/mpin/*` routes. An existing user's 4-digit PIN still works as the `currentMpin` in `mpin/change` until they change it.
- **Accounts created by the old flows may have no email.** They get `needsEmail: true` at their next `/v1` sign-in. Addresses of the form `driver_<mobile>@citrineos.com` and `*@phone-login.invalid` count as "no email".
- **The old biometric login may be switched off.** The backend has an option to make `POST /data/ev/security/biometric/login` return 403, because it signs a user in from a user id alone. Do not build new features on it.
- **Removed from the earlier draft:** `GET /auth/session`, `POST /auth/mpin/verify`, `POST /auth/mpin/reset/request` and `POST /auth/mpin/reset/verify`. They now return 404.
- **Vehicle is not part of sign-in.** Never block Home on adding a vehicle.

## Flutter checklist

- [ ] New user completes phone, OTP, ONE setup screen (email + MPIN) and lands on Home.
- [ ] Returning complete user completes phone, OTP and lands on Home with no other screen.
- [ ] The setup screen shows exactly the fields whose `needsEmail` / `needsMpin` flag is true.
- [ ] Navigation after verify uses only `nextStep`; no profile or session call decides a route.
- [ ] App reopen with a valid refresh token reaches Home with no OTP and no profile call.
- [ ] A network failure on reopen keeps the refresh token and shows a retry state.
- [ ] Refresh runs one at a time, the new pair is saved at once, and each request is retried at most once.
- [ ] Timeout retries reuse the same `Idempotency-Key`; every new user action gets a new key.
- [ ] OTP and resend countdowns come from `expiresIn` / `resendAvailableIn`; no hard-coded lifetimes.
- [ ] No code branches on `message` text.
- [ ] Wrong MPIN never signs the user out; 423 shows a countdown from `Retry-After`.
- [ ] Forgot MPIN is OTP request + one reset call, and the local biometric preference is turned off afterwards.
- [ ] Only two values are stored securely: access and refresh token.
- [ ] No OTP, MPIN, token, email or full mobile number in logs or analytics.
- [ ] Tested with the Postman collection first, then on an Android and an iOS device.
