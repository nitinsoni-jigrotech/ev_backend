# CitrineOS - Flutter Developer API Guide

> **Backend Base URL:** `http://<SERVER_IP>:8080`
> **Operator UI URL:** `http://<SERVER_IP>:3000`
> **Keycloak URL:** `http://<SERVER_IP>:8085`
> **GraphQL (Hasura):** `http://<SERVER_IP>:8090/v1/graphql`
> **Swagger UI:** `http://<SERVER_IP>:8080/docs`

---

## ⚠️ Important Note for Flutter Developer

CitrineOS has **two auth modes**. The APIs below depend on which mode is active:

| Mode | When Used | Login Method |
|:---|:---|:---|
| **Generic (Local Bypass)** | Development/Testing | NextAuth Credentials (email + password from `.env`) |
| **Keycloak (OIDC)** | Production | Keycloak OAuth2 login via browser |

---

## 🔐 Section 1: Authentication APIs (Login / Register / Token)

These APIs are **NOT** part of the 145 backend APIs. They are handled by **NextAuth (UI Server)** and **Keycloak (Identity Server)**.

### 🟢 Mode A: Generic Auth (Development) — Login APIs

| # | Method | URL | Role | Description |
|:---:|:---:|:---|:---:|:---|
| 1 | `GET` | `/api/auth/csrf` | 👤 Public | Get CSRF token (required before login POST) |
| 2 | `POST` | `/api/auth/callback/generic` | 👤 Public | Login with email + password |
| 3 | `GET` | `/api/auth/session` | 👤 Logged In | Get current user session & token |
| 4 | `POST` | `/api/auth/signout` | 👤 Logged In | Logout / destroy session |

**Base URL for above:** `http://<SERVER_IP>:3000`

#### Flutter cURL Example — Generic Login:
```bash
# Step 1: Get CSRF token
GET http://<IP>:3000/api/auth/csrf
# Response: { "csrfToken": "abc123..." }

# Step 2: Login
POST http://<IP>:3000/api/auth/callback/generic
Content-Type: application/x-www-form-urlencoded
Body: csrfToken=abc123...&username=admin@citrineos.com&password=admin123
```

> **⚠️ Generic mode does NOT have user registration.** Only one admin user exists, configured via environment variables (`NEXT_PUBLIC_ADMIN_EMAIL` and `ADMIN_PASSWORD`).

---

### 🔵 Mode B: Keycloak Auth (Production) — Login, Register & Token APIs

**Keycloak Base URL:** `http://<SERVER_IP>:8085`

| # | Method | URL | Role | Description |
|:---:|:---:|:---|:---:|:---|
| 1 | `POST` | `/realms/citrineos/protocol/openid-connect/token` | 👤 Public | **Login** — Get access token with username/password |
| 2 | `POST` | `/realms/citrineos/protocol/openid-connect/token` | 👤 Public | **Refresh Token** — Get new access token using refresh token |
| 3 | `GET` | `/realms/citrineos/protocol/openid-connect/userinfo` | 🔒 Bearer | **Get User Info** — Get logged-in user's profile |
| 4 | `POST` | `/realms/citrineos/protocol/openid-connect/logout` | 🔒 Bearer | **Logout** — Invalidate session |
| 5 | `POST` | `/admin/realms/citrineos/users` | 🛡️ Admin | **Create User** — Register a new user |
| 6 | `GET` | `/admin/realms/citrineos/users` | 🛡️ Admin | **List Users** — Get all registered users |
| 7 | `GET` | `/admin/realms/citrineos/users/{userId}` | 🛡️ Admin | **Get User** — Get specific user details |
| 8 | `PUT` | `/admin/realms/citrineos/users/{userId}` | 🛡️ Admin | **Update User** — Update user profile |
| 9 | `DELETE` | `/admin/realms/citrineos/users/{userId}` | 🛡️ Admin | **Delete User** — Remove a user |
| 10 | `PUT` | `/admin/realms/citrineos/users/{userId}/reset-password` | 🛡️ Admin | **Reset Password** — Change user's password |

#### Flutter cURL Example — Keycloak Login (Get Token):
```bash
POST http://<IP>:8085/realms/citrineos/protocol/openid-connect/token
Content-Type: application/x-www-form-urlencoded
Body: grant_type=password&client_id=citrineos-ui&client_secret=<secret>&username=admin&password=admin123
# Response: { "access_token": "...", "refresh_token": "...", "expires_in": 300 }
```

#### Flutter cURL Example — Create New User (Admin Only):
```bash
POST http://<IP>:8085/admin/realms/citrineos/users
Authorization: Bearer <admin_access_token>
Content-Type: application/json
Body:
{
  "username": "newuser",
  "email": "newuser@example.com",
  "firstName": "New",
  "lastName": "User",
  "enabled": true,
  "credentials": [{ "type": "password", "value": "password123", "temporary": false }]
}
```

#### Flutter cURL Example — Refresh Token:
```bash
POST http://<IP>:8085/realms/citrineos/protocol/openid-connect/token
Content-Type: application/x-www-form-urlencoded
Body: grant_type=refresh_token&client_id=citrineos-ui&client_secret=<secret>&refresh_token=<refresh_token>
```

---

## 🛡️ Section 2: Role-Based API Access (Admin vs User)

CitrineOS has **two roles** defined in `HasuraRole`:
- **`admin`** — Full system access (manage chargers, configs, users, certificates)
- **`user`** — Limited access (start/stop charging, view transactions, view tariffs)

### 🛡️ ADMIN ONLY APIs (System Management — 34 APIs)

These APIs should only be accessible to Admin users in your Flutter app.

| Category | APIs | Endpoints |
|:---|:---:|:---|
| 🔐 Certificate Management | 6 | `/data/certificates/*` |
| ⚙️ Boot Config | 3 | `/data/configuration/boot` (GET/PUT/DELETE) |
| 🔑 Charger Password | 1 | `/data/configuration/password` |
| 🌐 Network Profiles | 2 | `/data/configuration/serverNetworkProfile` (GET/DELETE) |
| 📊 System Configs (All Modules) | 10 | `/data/*/systemConfig` (GET/PUT for each module) |
| 🔗 WebSocket Management | 6 | `/data/ocpprouter/websocket*` |
| 📡 Subscriptions | 3 | `/data/ocpprouter/subscription` (GET/POST/DELETE) |
| 🔌 Connection Management | 1 | `/data/ocpprouter/connection` (DELETE) |
| 🗺️ WebSocket Mapping | 2 | `/data/ocpprouter/websocketMapping` (PUT/DELETE) |

### 🛡️ ADMIN ONLY — OCPP Charger Commands (Admin sends to charger)

| Category | v1.6 | v2.0.1 | v2.1 | Endpoints |
|:---|:---:|:---:|:---:|:---|
| Reset Charger | 1 | 1 | 1 | `*/configuration/reset` |
| Update Firmware | 2 | 1 | 1 | `*/configuration/updateFirmware` |
| Display Messages | — | 3 | 3 | `*/configuration/*DisplayMessage*` |
| Publish Firmware | — | 2 | 2 | `*/configuration/*publishFirmware` |
| Network Profile | — | 1 | 1 | `*/configuration/setNetworkProfile` |
| Trigger Message | 1 | 1 | 1 | `*/configuration/triggerMessage` |
| Data Transfer | 1 | 1 | 1 | `*/configuration/dataTransfer` |
| Change Config (1.6) | 2 | — | — | `*/configuration/changeConfiguration`, `getConfiguration` |
| Certificates | — | 4 | 4 | `*/certificates/*` |
| Monitoring | — | 6 | 6 | `*/monitoring/*` |
| Reporting | 1 | 5 | 5 | `*/reporting/*` |
| Smart Charging | 3 | 5 | 5 | `*/smartcharging/*` |
| Cost/Tariff | — | 2 | 3 | `*/transactions/costUpdated`, `getTransactionStatus`, `setDefaultTariff` |
| Availability | 1 | 1 | 1 | `*/configuration/changeAvailability` |

---

### 👤 USER (EV Driver) APIs — For Mobile App End Users

These are the APIs that a **normal EV driver / end user** will use from the Flutter app.

| # | Action | v1.6 Endpoint | v2.0.1 Endpoint | v2.1 Endpoint |
|:---:|:---|:---|:---|:---|
| 1 | **Start Charging** | `POST /ocpp/1.6/evdriver/remoteStartTransaction` | `POST /ocpp/2.0.1/evdriver/requestStartTransaction` | `POST /ocpp/2.1/evdriver/requestStartTransaction` |
| 2 | **Stop Charging** | `POST /ocpp/1.6/evdriver/remoteStopTransaction` | `POST /ocpp/2.0.1/evdriver/requestStopTransaction` | `POST /ocpp/2.1/evdriver/requestStopTransaction` |
| 3 | **Reserve Charger** | `POST /ocpp/1.6/evdriver/reserveNow` | `POST /ocpp/2.0.1/evdriver/reserveNow` | `POST /ocpp/2.1/evdriver/reserveNow` |
| 4 | **Cancel Reservation** | `POST /ocpp/1.6/evdriver/cancelReservation` | `POST /ocpp/2.0.1/evdriver/cancelReservation` | `POST /ocpp/2.1/evdriver/cancelReservation` |
| 5 | **Unlock Connector** | `POST /ocpp/1.6/evdriver/unlockConnector` | `POST /ocpp/2.0.1/evdriver/unlockConnector` | `POST /ocpp/2.1/evdriver/unlockConnector` |
| 6 | **View Transactions** | — | `GET /data/transactions/transaction` | `GET /data/transactions/transaction` |
| 7 | **View Tariffs** | — | `GET /data/transactions/tariff` | `GET /data/transactions/tariff` |
| 8 | **Initiate Payment** | — | `POST /evdriver/webpayment/initiate` | `POST /evdriver/webpayment/initiate` |
| 9 | **Clear Auth Cache** | `POST /ocpp/1.6/evdriver/clearCache` | `POST /ocpp/2.0.1/evdriver/clearCache` | `POST /ocpp/2.1/evdriver/clearCache` |

### 👤 USER — GraphQL APIs (via Hasura)

For reading database entities, users should use Hasura GraphQL with `x-hasura-role: user`:

| # | Query | Description |
|:---:|:---|:---|
| 1 | `Locations` | Get all charging locations (name, address, coordinates) |
| 2 | `ChargingStations` | Get charger stations at a location |
| 3 | `Evses` | Get EVSEs (charging points) at a station |
| 4 | `Connectors` | Get connector types and status |
| 5 | `Transactions` | Get user's charging history |
| 6 | `Authorizations` | Get user's RFID/token authorizations |

---

## 📱 Section 3: Flutter Integration Summary

### Authentication Flow for Flutter:

```
┌─────────────┐     ┌──────────────┐     ┌──────────────┐
│ Flutter App  │────▶│   Keycloak   │────▶│  Get Token   │
│  Login Page  │     │  Login Page  │     │ access_token │
└─────────────┘     └──────────────┘     │ refresh_token│
                                          └──────┬───────┘
                                                 │
                                    ┌────────────▼────────────┐
                                    │  Use token to call APIs │
                                    │  Authorization: Bearer  │
                                    └─────────────────────────┘
```

### Role Check in Flutter:

```dart
// After login, decode the JWT token to get roles
final decodedToken = JwtDecoder.decode(accessToken);
final roles = decodedToken['roles'] as List<dynamic>;

final isAdmin = roles.contains('admin');
final isUser = roles.contains('user');

// Show/hide UI based on role
if (isAdmin) {
  // Show: System Config, Charger Management, User Management, Certificates
} else {
  // Show: Start/Stop Charging, Reservations, Transaction History, Tariffs
}
```

### API Call with Auth Header:

```dart
final response = await http.post(
  Uri.parse('http://<IP>:8080/ocpp/2.0.1/evdriver/requestStartTransaction?identifier=cp001&tenantId=1'),
  headers: {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer $accessToken',
  },
  body: jsonEncode({
    "idToken": {"idToken": "AABBCCDD", "type": "ISO14443"},
    "remoteStartId": 1,
    "evseId": 1
  }),
);
```
