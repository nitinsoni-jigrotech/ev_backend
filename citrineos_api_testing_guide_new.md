# CitrineOS Core: Complete API testing & Integration Workflow Guide

This guide provides a comprehensive, step-by-step walkthrough to test the CitrineOS REST APIs. It is structured as a **continuous lifecycle flow**, mimicking a real-world EV charging station integration: from initial system configurations, booting a charger, authorizing drivers, starting transactions, to monitoring variables and security certificates.

---

## 🛠️ API Authentication & Environment Setup

CitrineOS REST APIs run on **Port 8080** by default. To explore the interactive OpenAPI schema, navigate to:
👉 **Swagger UI:** `http://localhost:8080/docs`

### 1. Local Development (Local Bypass Mode)
If `util.authProvider.localByPass` is set to `true` in your configuration (`local.json` or environment configs), **no login/token is required**. You can execute any API call directly.

### 2. Production Environment (OIDC / JWT Mode)
If local bypass is disabled, CitrineOS uses an OpenID Connect (OIDC) provider (like Keycloak). Before sending requests, obtain a Bearer JWT Token from your OIDC Identity Provider (IdP):

**cURL to Get Token:**
```bash
curl -X POST "http://<idp-host>/realms/<realm-name>/protocol/openid-connect/token" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=password" \
  -d "client_id=<client-id>" \
  -d "client_secret=<client-secret>" \
  -d "username=<admin-user>" \
  -d "password=<admin-password>"
```

Add the returned `access_token` in the **Authorization Header** for all subsequent requests:
```http
Authorization: Bearer <your_access_token>
```

---

## 🚀 Step-by-Step Continuous Testing Flow

Follow this sequence to test your system end-to-end.

---

### Phase 1: Infrastructure Setup (Pre-requisites)

Before connecting any charging stations, configure the server mappings and boot parameters in the CitrineOS database.

#### 1.1 View / Update System Configuration
Retrieve or update the system-wide configuration schema for a module.
*   **Method:** `GET` or `PUT`
*   **Endpoint:** `/data/configuration/systemConfig` (or any module prefix like `/data/tenant/systemConfig`)
*   **cURL Example (GET):**
    ```bash
    curl -X GET "http://localhost:8080/data/configuration/systemConfig"
    ```

#### 1.2 View Configured WebSocket Server Profiles
Get list of ports and security profiles configured for incoming charging station connections.
*   **Method:** `GET`
*   **Endpoint:** `/data/ocpprouter/websocket`
*   **cURL Example:**
    ```bash
    curl -X GET "http://localhost:8080/data/ocpprouter/websocket"
    ```

#### 1.3 Map WebSocket Path to a Tenant
Route charging stations connecting to a specific URL path to a specific tenant ID.
*   **Method:** `PUT`
*   **Endpoint:** `/data/ocpprouter/websocketMapping`
*   **Query Parameters:**
    *   `id`: Websocket config ID (e.g., `0`)
    *   `path`: Connection path segment (e.g., `tenant-a`)
    *   `tenantId`: Tenant ID number (e.g., `1`)
*   **cURL Example:**
    ```bash
    curl -X PUT "http://localhost:8080/data/ocpprouter/websocketMapping?id=0&path=tenant-a&tenantId=1"
    ```

#### 1.4 Register Charging Station Boot Settings
Tell CitrineOS how to respond (e.g., Accept, Pending, Rejected) when a specific charging station connects and sends its `BootNotification`.
*   **Method:** `PUT`
*   **Endpoint:** `/data/configuration/boot`
*   **Query Parameters:**
    *   `tenantId`: `1`
    *   `ocppConnectionName`: Unique ID of the charger (e.g., `Station01`)
*   **Request Body (JSON):**
    ```json
    {
      "status": "Accepted",
      "currentTime": "2026-06-15T12:00:00Z",
      "interval": 60
    }
    ```
*   **cURL Example:**
    ```bash
    curl -X PUT "http://localhost:8080/data/configuration/boot?tenantId=1&ocppConnectionName=Station01" \
      -H "Content-Type: application/json" \
      -d '{
        "status": "Accepted",
        "currentTime": "2026-06-15T12:00:00.000Z",
        "interval": 60
      }'
    ```

---

### Phase 2: Connecting the Charging Station (Boot & Reset)

Once a charger connects to CitrineOS on `ws://localhost:8081/1/Station01`, you can trigger messages or administrative actions.

#### 2.1 Trigger Boot Notification
Ask the charging station to immediately send a new `BootNotification` message to the CSMS.
*   **Method:** `POST`
*   **Endpoint:** `/ocpp/2.0.1/configuration/triggerMessage`
*   **Query Parameters:**
    *   `identifier`: `Station01` (Charging Station ID)
    *   `tenantId`: `1`
*   **Request Body (JSON):**
    ```json
    {
      "requestedMessage": "BootNotification"
    }
    ```
*   **cURL Example:**
    ```bash
    curl -X POST "http://localhost:8080/ocpp/2.0.1/configuration/triggerMessage?identifier=Station01&tenantId=1" \
      -H "Content-Type: application/json" \
      -d '{
        "requestedMessage": "BootNotification"
      }'
    ```

#### 2.2 Reset Charging Station
Forcibly restart a charging station.
*   **Method:** `POST`
*   **Endpoint:** `/ocpp/2.0.1/configuration/reset`
*   **Query Parameters:**
    *   `identifier`: `Station01`
    *   `tenantId`: `1`
*   **Request Body (JSON):**
    ```json
    {
      "type": "Immediate"
    }
    ```
*   **cURL Example:**
    ```bash
    curl -X POST "http://localhost:8080/ocpp/2.0.1/configuration/reset?identifier=Station01&tenantId=1" \
      -H "Content-Type: application/json" \
      -d '{
        "type": "Immediate"
      }'
    ```

#### 2.3 Set Basic Auth Password on Station
Updates the basic authorization password for the charging station in the DB and triggers a `SetVariables` message to notify the physical charger.
*   **Method:** `POST`
*   **Endpoint:** `/data/configuration/password`
*   **Query Parameters:**
    *   `tenantId`: `1`
*   **Request Body (JSON):**
    ```json
    {
      "ocppConnectionName": "Station01",
      "password": "NewSecureBasicAuthPassword123",
      "setOnCharger": true
    }
    ```
*   **cURL Example:**
    ```bash
    curl -X POST "http://localhost:8080/data/configuration/password?tenantId=1" \
      -H "Content-Type: application/json" \
      -d '{
        "ocppConnectionName": "Station01",
        "password": "NewSecureBasicAuthPassword123",
        "setOnCharger": true
      }'
    ```

#### 2.4 Force Disconnect WebSocket Connection
Forcefully close a station's active WebSocket connection and mark it offline.
*   **Method:** `DELETE`
*   **Endpoint:** `/data/ocpprouter/connection`
*   **Query Parameters:**
    *   `tenantId`: `1`
    *   `ocppConnectionName`: `Station01`
*   **cURL Example:**
    ```bash
    curl -X DELETE "http://localhost:8080/data/ocpprouter/connection?tenantId=1&ocppConnectionName=Station01"
    ```

---

### Phase 3: EV Driver Authorization & Whitelist Management

Simulate driver authorization profiles and push lists to the charging station for offline usage.

#### 3.1 Send Local Authorization Whitelist (SendLocalList)
Push a list of valid authorization RFID/tokens down to the charging station.
*   **Method:** `POST`
*   **Endpoint:** `/ocpp/2.0.1/evdriver/sendLocalList`
*   **Query Parameters:**
    *   `identifier`: `Station01`
    *   `tenantId`: `1`
*   **Request Body (JSON):**
    ```json
    {
      "versionNumber": 1,
      "updateType": "Full",
      "localAuthorizationList": [
        {
          "idToken": {
            "idToken": "RFID_CARD_TOKEN_999",
            "type": "ISO14443"
          },
          "idTokenInfo": {
            "status": "Accepted",
            "expiryDate": "2028-12-31T23:59:59Z"
          }
        }
      ]
    }
    ```
*   **cURL Example:**
    ```bash
    curl -X POST "http://localhost:8080/ocpp/2.0.1/evdriver/sendLocalList?identifier=Station01&tenantId=1" \
      -H "Content-Type: application/json" \
      -d '{
        "versionNumber": 1,
        "updateType": "Full",
        "localAuthorizationList": [
          {
            "idToken": {
              "idToken": "RFID_CARD_TOKEN_999",
              "type": "ISO14443"
            },
            "idTokenInfo": {
              "status": "Accepted",
              "expiryDate": "2028-12-31T23:59:59Z"
            }
          }
        ]
      }'
    ```

#### 3.2 Read Local Authorization List Version
Get the version of the local authorization list stored on the station from the database cache.
*   **Method:** `GET`
*   **Endpoint:** `/data/evdriver/localListVersion`
*   **Query Parameters:**
    *   `tenantId`: `1`
    *   `ocppConnectionName`: `Station01`
*   **cURL Example:**
    ```bash
    curl -X GET "http://localhost:8080/data/evdriver/localListVersion?tenantId=1&ocppConnectionName=Station01"
    ```

#### 3.3 Clear Charger Authorization Cache
Clear the offline authorization cache memory on the charging station.
*   **Method:** `POST`
*   **Endpoint:** `/ocpp/2.0.1/evdriver/clearCache`
*   **Query Parameters:**
    *   `identifier`: `Station01`
    *   `tenantId`: `1`
*   **cURL Example:**
    ```bash
    curl -X POST "http://localhost:8080/ocpp/2.0.1/evdriver/clearCache?identifier=Station01&tenantId=1"
    ```

---

### Phase 4: Remote Charging Operations & Transactions

Control the lifecycle of transactions and connectors remotely.

#### 4.1 Remote Start Transaction (RequestStartTransaction)
Send a command to the charging station to remotely begin a charging session.
*   **Method:** `POST`
*   **Endpoint:** `/ocpp/2.0.1/evdriver/requestStartTransaction`
*   **Query Parameters:**
    *   `identifier`: `Station01`
    *   `tenantId`: `1`
*   **Request Body (JSON):**
    ```json
    {
      "remoteStartId": 12345,
      "idToken": {
        "idToken": "RFID_CARD_TOKEN_999",
        "type": "ISO14443"
      },
      "evseId": 1
    }
    ```
*   **cURL Example:**
    ```bash
    curl -X POST "http://localhost:8080/ocpp/2.0.1/evdriver/requestStartTransaction?identifier=Station01&tenantId=1" \
      -H "Content-Type: application/json" \
      -d '{
        "remoteStartId": 12345,
        "idToken": {
          "idToken": "RFID_CARD_TOKEN_999",
          "type": "ISO14443"
        },
        "evseId": 1
      }'
    ```

#### 4.2 Remote Stop Transaction (RequestStopTransaction)
Send a command to stop an ongoing transaction on the charger.
*   **Method:** `POST`
*   **Endpoint:** `/ocpp/2.0.1/evdriver/requestStopTransaction`
*   **Query Parameters:**
    *   `identifier`: `Station01`
    *   `tenantId`: `1`
*   **Request Body (JSON):**
    ```json
    {
      "transactionId": "transaction-99999"
    }
    ```
*   **cURL Example:**
    ```bash
    curl -X POST "http://localhost:8080/ocpp/2.0.1/evdriver/requestStopTransaction?identifier=Station01&tenantId=1" \
      -H "Content-Type: application/json" \
      -d '{
        "transactionId": "transaction-99999"
      }'
    ```

#### 4.3 Unlock EVSE Connector
Unlock a physical connector slot if a cable gets stuck.
*   **Method:** `POST`
*   **Endpoint:** `/ocpp/2.0.1/evdriver/unlockConnector`
*   **Query Parameters:**
    *   `identifier`: `Station01`
    *   `tenantId`: `1`
*   **Request Body (JSON):**
    ```json
    {
      "evseId": 1,
      "connectorId": 1
    }
    ```
*   **cURL Example:**
    ```bash
    curl -X POST "http://localhost:8080/ocpp/2.0.1/evdriver/unlockConnector?identifier=Station01&tenantId=1" \
      -H "Content-Type: application/json" \
      -d '{
        "evseId": 1,
        "connectorId": 1
      }'
    ```

#### 4.4 Reserve EVSE Connector (ReserveNow)
Reserve a connector slot for a driver in advance.
*   **Method:** `POST`
*   **Endpoint:** `/ocpp/2.0.1/evdriver/reserveNow`
*   **Query Parameters:**
    *   `identifier`: `Station01`
    *   `tenantId`: `1`
*   **Request Body (JSON):**
    ```json
    {
      "id": 111,
      "expiryDateTime": "2026-06-15T13:00:00Z",
      "idToken": {
        "idToken": "RFID_CARD_TOKEN_999",
        "type": "ISO14443"
      },
      "evseId": 1
    }
    ```
*   **cURL Example:**
    ```bash
    curl -X POST "http://localhost:8080/ocpp/2.0.1/evdriver/reserveNow?identifier=Station01&tenantId=1" \
      -H "Content-Type: application/json" \
      -d '{
        "id": 111,
        "expiryDateTime": "2026-06-15T13:00:00Z",
        "idToken": {
          "idToken": "RFID_CARD_TOKEN_999",
          "type": "ISO14443"
        },
        "evseId": 1
      }'
    ```

#### 4.5 Cancel Reservation
Cancel a previously created connector reservation.
*   **Method:** `POST`
*   **Endpoint:** `/ocpp/2.0.1/evdriver/cancelReservation`
*   **Query Parameters:**
    *   `identifier`: `Station01`
    *   `tenantId`: `1`
*   **Request Body (JSON):**
    ```json
    {
      "reservationId": 111
    }
    ```
*   **cURL Example:**
    ```bash
    curl -X POST "http://localhost:8080/ocpp/2.0.1/evdriver/cancelReservation?identifier=Station01&tenantId=1" \
      -H "Content-Type: application/json" \
      -d '{
        "reservationId": 111
      }'
    ```

#### 4.6 Query Transaction History from Database
Read transaction records by station ID and transaction ID.
*   **Method:** `GET`
*   **Endpoint:** `/data/transactions/transaction`
*   **Query Parameters:**
    *   `tenantId`: `1`
    *   `ocppConnectionName`: `Station01`
    *   `transactionId`: `transaction-99999`
*   **cURL Example:**
    ```bash
    curl -X GET "http://localhost:8080/data/transactions/transaction?tenantId=1&ocppConnectionName=Station01&transactionId=transaction-99999"
    ```

---

### Phase 5: Smart Charging & Tariff Management

Define financial charging rates and remote smart power configurations.

#### 5.1 Create / Update Billing Tariff
Upsert a charging rate structure in the CitrineOS central database.
*   **Method:** `PUT`
*   **Endpoint:** `/data/transactions/tariff`
*   **Query Parameters:**
    *   `tenantId`: `1`
*   **Request Body (JSON):**
    ```json
    {
      "tariffId": "TARIFF_PEAK_01",
      "currency": "USD",
      "pricePerKwh": 0.35,
      "pricePerSession": 2.50,
      "taxRate": 0.08
    }
    ```
*   **cURL Example:**
    ```bash
    curl -X PUT "http://localhost:8080/data/transactions/tariff?tenantId=1" \
      -H "Content-Type: application/json" \
      -d '{
        "tariffId": "TARIFF_PEAK_01",
        "currency": "USD",
        "pricePerKwh": 0.35,
        "pricePerSession": 2.50,
        "taxRate": 0.08
      }'
    ```

#### 5.2 Set Default Tariff
Propagate a tariff schedule configuration to a connected charging station (OCPP 2.1).
*   **Method:** `POST`
*   **Endpoint:** `/ocpp/2.0.1/transactions/setDefaultTariff`
*   **Query Parameters:**
    *   `identifier`: `Station01`
    *   `tenantId`: `1`
*   **Request Body (JSON):**
    ```json
    {
      "tariff": {
        "tariffId": "TARIFF_PEAK_01",
        "currency": "USD",
        "pricePerKwh": 0.35
      }
    }
    ```
*   **cURL Example:**
    ```bash
    curl -X POST "http://localhost:8080/ocpp/2.0.1/transactions/setDefaultTariff?identifier=Station01&tenantId=1" \
      -H "Content-Type: application/json" \
      -d '{
        "tariff": {
          "tariffId": "TARIFF_PEAK_01",
          "currency": "USD",
          "pricePerKwh": 0.35
        }
      }'
    ```

#### 5.3 Set Charging Profile
Apply a charging schedule limit (e.g., peak hours power caps) to the charging station.
*   **Method:** `POST`
*   **Endpoint:** `/ocpp/2.0.1/smartcharging/setChargingProfile`
*   **Query Parameters:**
    *   `identifier`: `Station01`
    *   `tenantId`: `1`
*   **Request Body (JSON):**
    ```json
    {
      "evseId": 1,
      "chargingProfile": {
        "id": 555,
        "stackLevel": 1,
        "chargingProfilePurpose": "TxProfile",
        "chargingProfileKind": "Absolute",
        "chargingSchedule": [
          {
            "id": 1,
            "chargingRateUnit": "W",
            "chargingSchedulePeriod": [
              {
                "startPeriod": 0,
                "limit": 11000
              }
            ]
          }
        ]
      }
    }
    ```
*   **cURL Example:**
    ```bash
    curl -X POST "http://localhost:8080/ocpp/2.0.1/smartcharging/setChargingProfile?identifier=Station01&tenantId=1" \
      -H "Content-Type: application/json" \
      -d '{
        "evseId": 1,
        "chargingProfile": {
          "id": 555,
          "stackLevel": 1,
          "chargingProfilePurpose": "TxProfile",
          "chargingProfileKind": "Absolute",
          "chargingSchedule": [
            {
              "id": 1,
              "chargingRateUnit": "W",
              "chargingSchedulePeriod": [
                {
                  "startPeriod": 0,
                  "limit": 11000
                }
              ]
            }
          ]
        }
      }'
    ```

---

### Phase 6: Device Model Variables & Monitoring

Read and configure system parameters (OCPP Device Model variables) on the charger.

#### 6.1 Set Device Model Variables in database
Pre-define variable values in the DB. Use `setOnCharger` to automatically sync it with the physical charger.
*   **Method:** `PUT`
*   **Endpoint:** `/data/monitoring/variableAttribute`
*   **Query Parameters:**
    *   `tenantId`: `1`
    *   `ocppConnectionName`: `Station01`
    *   `setOnCharger`: `true`
*   **Request Body (JSON):**
    ```json
    {
      "component": {
        "name": "AuthCtrlr"
      },
      "variable": {
        "name": "AuthorizeRemoteStart"
      },
      "variableAttribute": [
        {
          "type": "Actual",
          "value": "true"
        }
      ]
    }
    ```
*   **cURL Example:**
    ```bash
    curl -X PUT "http://localhost:8080/data/monitoring/variableAttribute?tenantId=1&ocppConnectionName=Station01&setOnCharger=true" \
      -H "Content-Type: application/json" \
      -d '{
        "component": { "name": "AuthCtrlr" },
        "variable": { "name": "AuthorizeRemoteStart" },
        "variableAttribute": [
          {
            "type": "Actual",
            "value": "true"
          }
        ]
      }'
    ```

#### 6.2 Get Variables from Station
Query actual, configuration, or default attributes directly from the connected station.
*   **Method:** `POST`
*   **Endpoint:** `/ocpp/2.0.1/monitoring/getVariables`
*   **Query Parameters:**
    *   `identifier`: `Station01`
    *   `tenantId`: `1`
*   **Request Body (JSON):**
    ```json
    {
      "getVariableData": [
        {
          "component": {
            "name": "AuthCtrlr"
          },
          "variable": {
            "name": "AuthorizeRemoteStart"
          }
        }
      ]
    }
    ```
*   **cURL Example:**
    ```bash
    curl -X POST "http://localhost:8080/ocpp/2.0.1/monitoring/getVariables?identifier=Station01&tenantId=1" \
      -H "Content-Type: application/json" \
      -d '{
        "getVariableData": [
          {
            "component": { "name": "AuthCtrlr" },
            "variable": { "name": "AuthorizeRemoteStart" }
          }
        ]
      }'
    ```

---

### Phase 7: Station Security & Certificates

Manage certificate signing requests (CSR) and install security keys on the charger.

#### 7.1 Generate Certificate Chain
Generate Root CA, Sub CA, and leaf client certificates for secure communication.
*   **Method:** `POST`
*   **Endpoint:** `/data/certificates/certificateChain`
*   **Query Parameters:**
    *   `tenantId`: `1`
*   **Request Body (JSON):**
    ```json
    {
      "commonName": "citrineos.example.com",
      "organizationName": "CitrineOS",
      "selfSigned": true,
      "keyLength": 2048
    }
    ```
*   **cURL Example:**
    ```bash
    curl -X POST "http://localhost:8080/data/certificates/certificateChain?tenantId=1" \
      -H "Content-Type: application/json" \
      -d '{
        "commonName": "citrineos.example.com",
        "organizationName": "CitrineOS",
        "selfSigned": true,
        "keyLength": 2048
      }'
    ```

#### 7.2 Install Root Certificate on Charger
Push a Root CA certificate to the charging station.
*   **Method:** `PUT`
*   **Endpoint:** `/data/certificates/rootCertificate`
*   **Request Body (JSON):**
    ```json
    {
      "ocppConnectionName": "Station01",
      "tenantId": 1,
      "certificateType": "CSMSRootCertificate",
      "fileId": "YOUR_GENERATED_CERT_FILE_ID"
    }
    ```
*   **cURL Example:**
    ```bash
    curl -X PUT "http://localhost:8080/data/certificates/rootCertificate" \
      -H "Content-Type: application/json" \
      -d '{
        "ocppConnectionName": "Station01",
        "tenantId": 1,
        "certificateType": "CSMSRootCertificate",
        "fileId": "YOUR_GENERATED_CERT_FILE_ID"
      }'
    ```
