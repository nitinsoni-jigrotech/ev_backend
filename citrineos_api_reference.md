# CitrineOS Central System - Complete API Reference

> **Base URL:** `http://localhost:8080`  
> **Auth:** Bearer Token (`Authorization: Bearer <token>`)  
> **Swagger UI:** `http://localhost:8080/docs`  
> **Total APIs: 145**

---

## Category Summary

| Category | Count | Description |
|:---|:---:|:---|
| 📦 Data / Management APIs | 41 | System config, boot config, certificates, tariffs, transactions, websockets |
| 🔌 OCPP 1.6 APIs | 18 | Legacy charger commands |
| ⚡ OCPP 2.0.1 APIs | 40 | Modern charger commands |
| 🚀 OCPP 2.1 APIs | 45 | Latest charger commands (includes tariff support) |
| 🌐 EV Driver APIs | 1 | Web payment initiation |

---

## 1. 📦 Data / Management APIs (41 APIs)

These are the **backend management APIs** — used to configure, read, and manage the system. These are the most relevant for a **Flutter admin app**.

### 🔐 Certificates Management (6 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 1 | `POST` | `/data/certificates/certificateChain` | Generate a certificate chain |
| 2 | `POST` | `/data/certificates/regenerateExistingCertificate` | Regenerate an installed certificate |
| 3 | `PUT` | `/data/certificates/rootCertificate` | Upload an existing root certificate |
| 4 | `GET` | `/data/certificates/systemConfig` | Get certificates module config |
| 5 | `PUT` | `/data/certificates/systemConfig` | Update certificates module config |
| 6 | `POST` | `/data/certificates/uploadExistingCertificate` | Upload a pre-existing certificate |

### ⚙️ Configuration / Boot Management (8 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 7 | `GET` | `/data/configuration/boot` | Get boot config for a charger |
| 8 | `PUT` | `/data/configuration/boot` | Set/update boot config for a charger |
| 9 | `DELETE` | `/data/configuration/boot` | Delete boot config for a charger |
| 10 | `POST` | `/data/configuration/password` | Update charger's Basic Auth password |
| 11 | `GET` | `/data/configuration/serverNetworkProfile` | Get server-side network profiles for a charger |
| 12 | `DELETE` | `/data/configuration/serverNetworkProfile` | Delete server-side network profiles |
| 13 | `GET` | `/data/configuration/systemConfig` | Get configuration module config |
| 14 | `PUT` | `/data/configuration/systemConfig` | Update configuration module config |

### 🚗 EV Driver Data (3 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 15 | `GET` | `/data/evdriver/localListVersion` | Get local authorization list version |
| 16 | `GET` | `/data/evdriver/systemConfig` | Get evdriver module config |
| 17 | `PUT` | `/data/evdriver/systemConfig` | Update evdriver module config |

### 📊 Monitoring Data (5 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 18 | `GET` | `/data/monitoring/systemConfig` | Get monitoring module config |
| 19 | `PUT` | `/data/monitoring/systemConfig` | Update monitoring module config |
| 20 | `GET` | `/data/monitoring/variableAttribute` | Get variable attributes |
| 21 | `PUT` | `/data/monitoring/variableAttribute` | Create/update variable attributes |
| 22 | `DELETE` | `/data/monitoring/variableAttribute` | Delete variable attributes |

### 🔗 OCPP Router / WebSocket Management (10 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 23 | `DELETE` | `/data/ocpprouter/connection` | Disconnect a charger's WebSocket connection |
| 24 | `GET` | `/data/ocpprouter/subscription` | Get message subscriptions |
| 25 | `POST` | `/data/ocpprouter/subscription` | Create a new message subscription |
| 26 | `DELETE` | `/data/ocpprouter/subscription` | Delete a message subscription |
| 27 | `GET` | `/data/ocpprouter/systemConfig` | Get OCPP router config |
| 28 | `PUT` | `/data/ocpprouter/systemConfig` | Update OCPP router config |
| 29 | `POST` | `/data/ocpprouter/tlsReload` | Reload TLS certificates on a WebSocket server |
| 30 | `GET` | `/data/ocpprouter/websocket` | Get WebSocket server details |
| 31 | `POST` | `/data/ocpprouter/websocket` | Create a new WebSocket server |
| 32 | `DELETE` | `/data/ocpprouter/websocket` | Delete a WebSocket server |

### 🗺️ WebSocket Mapping (2 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 33 | `PUT` | `/data/ocpprouter/websocketMapping` | Add a path-to-tenant mapping on a WebSocket server |
| 34 | `DELETE` | `/data/ocpprouter/websocketMapping` | Delete a path-to-tenant mapping |

### 💰 Transactions & Tariffs (7 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 35 | `GET` | `/data/transactions/systemConfig` | Get transactions module config |
| 36 | `PUT` | `/data/transactions/systemConfig` | Update transactions module config |
| 37 | `GET` | `/data/transactions/tariff` | Get tariff details |
| 38 | `PUT` | `/data/transactions/tariff` | Create/update a tariff |
| 39 | `DELETE` | `/data/transactions/tariff` | Delete a tariff |
| 40 | `GET` | `/data/transactions/transaction` | Get transaction data |
| 41 | `GET` | `/data/sampleAis/hello` | Sample/Health check endpoint |

---

## 2. 🌐 EV Driver Web Payment API (1 API)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 42 | `POST` | `/evdriver/webpayment/initiate` | Initiate a web payment flow for EV charging |

---

## 3. 🔌 OCPP 1.6 APIs (18 APIs)

Commands sent to **legacy OCPP 1.6 chargers** via the Central System.

### Configuration (8 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 43 | `POST` | `/ocpp/1.6/configuration/changeAvailability` | Change charger connector availability |
| 44 | `POST` | `/ocpp/1.6/configuration/changeConfiguration` | Change a config key on charger |
| 45 | `POST` | `/ocpp/1.6/configuration/dataTransfer` | Send custom vendor data to charger |
| 46 | `POST` | `/ocpp/1.6/configuration/getConfiguration` | Get config keys from charger |
| 47 | `POST` | `/ocpp/1.6/configuration/reset` | Reset the charger (Hard/Soft) |
| 48 | `POST` | `/ocpp/1.6/configuration/signedUpdateFirmware` | Update firmware with signature |
| 49 | `POST` | `/ocpp/1.6/configuration/triggerMessage` | Trigger a specific message from charger |
| 50 | `POST` | `/ocpp/1.6/configuration/updateFirmware` | Update charger firmware |

### EV Driver (8 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 51 | `POST` | `/ocpp/1.6/evdriver/cancelReservation` | Cancel an existing reservation |
| 52 | `POST` | `/ocpp/1.6/evdriver/clearCache` | Clear charger's authorization cache |
| 53 | `POST` | `/ocpp/1.6/evdriver/getLocalListVersion` | Get version of local auth list |
| 54 | `POST` | `/ocpp/1.6/evdriver/remoteStartTransaction` | Remotely start a charging session |
| 55 | `POST` | `/ocpp/1.6/evdriver/remoteStopTransaction` | Remotely stop a charging session |
| 56 | `POST` | `/ocpp/1.6/evdriver/reserveNow` | Reserve a charger connector |
| 57 | `POST` | `/ocpp/1.6/evdriver/sendLocalList` | Send local authorization list |
| 58 | `POST` | `/ocpp/1.6/evdriver/unlockConnector` | Unlock a charger connector |

### Reporting (1 API)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 59 | `POST` | `/ocpp/1.6/reporting/getDiagnostics` | Request diagnostic logs |

### Smart Charging (3 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 60 | `POST` | `/ocpp/1.6/smartcharging/clearChargingProfile` | Clear a charging profile |
| 61 | `POST` | `/ocpp/1.6/smartcharging/getCompositeSchedule` | Get composite charging schedule |
| 62 | `POST` | `/ocpp/1.6/smartcharging/setChargingProfile` | Set a charging profile |

---

## 4. ⚡ OCPP 2.0.1 APIs (40 APIs)

Commands sent to **OCPP 2.0.1 chargers** via the Central System.

### Certificates (4 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 63 | `POST` | `/ocpp/2.0.1/certificates/certificateSigned` | Send signed certificate to charger |
| 64 | `POST` | `/ocpp/2.0.1/certificates/deleteCertificate` | Delete a certificate from charger |
| 65 | `POST` | `/ocpp/2.0.1/certificates/getInstalledCertificateIds` | Get installed certificate IDs |
| 66 | `POST` | `/ocpp/2.0.1/certificates/installCertificate` | Install a root certificate on charger |

### Configuration (11 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 67 | `POST` | `/ocpp/2.0.1/configuration/changeAvailability` | Change EVSE/charger availability |
| 68 | `POST` | `/ocpp/2.0.1/configuration/clearDisplayMessage` | Clear a display message on charger |
| 69 | `POST` | `/ocpp/2.0.1/configuration/dataTransfer` | Send custom vendor data |
| 70 | `POST` | `/ocpp/2.0.1/configuration/getDisplayMessages` | Get display messages from charger |
| 71 | `POST` | `/ocpp/2.0.1/configuration/publishFirmware` | Publish firmware for local controller |
| 72 | `POST` | `/ocpp/2.0.1/configuration/reset` | Reset charger (Immediate/OnIdle) |
| 73 | `POST` | `/ocpp/2.0.1/configuration/setDisplayMessage` | Set a display message on charger |
| 74 | `POST` | `/ocpp/2.0.1/configuration/setNetworkProfile` | Set charger's network connection profile |
| 75 | `POST` | `/ocpp/2.0.1/configuration/triggerMessage` | Trigger a message from charger |
| 76 | `POST` | `/ocpp/2.0.1/configuration/unpublishFirmware` | Unpublish firmware |
| 77 | `POST` | `/ocpp/2.0.1/configuration/updateFirmware` | Update charger firmware (signed) |

### EV Driver (8 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 78 | `POST` | `/ocpp/2.0.1/evdriver/cancelReservation` | Cancel a reservation |
| 79 | `POST` | `/ocpp/2.0.1/evdriver/clearCache` | Clear authorization cache |
| 80 | `POST` | `/ocpp/2.0.1/evdriver/getLocalListVersion` | Get local auth list version |
| 81 | `POST` | `/ocpp/2.0.1/evdriver/requestStartTransaction` | Remotely start a transaction |
| 82 | `POST` | `/ocpp/2.0.1/evdriver/requestStopTransaction` | Remotely stop a transaction |
| 83 | `POST` | `/ocpp/2.0.1/evdriver/reserveNow` | Reserve a charger/EVSE |
| 84 | `POST` | `/ocpp/2.0.1/evdriver/sendLocalList` | Send local authorization list |
| 85 | `POST` | `/ocpp/2.0.1/evdriver/unlockConnector` | Unlock a connector |

### Monitoring (6 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 86 | `POST` | `/ocpp/2.0.1/monitoring/clearVariableMonitoring` | Clear variable monitoring on charger |
| 87 | `POST` | `/ocpp/2.0.1/monitoring/getVariables` | Get OCPP variables from charger |
| 88 | `POST` | `/ocpp/2.0.1/monitoring/setMonitoringBase` | Set monitoring base |
| 89 | `POST` | `/ocpp/2.0.1/monitoring/setMonitoringLevel` | Set monitoring severity level |
| 90 | `POST` | `/ocpp/2.0.1/monitoring/setVariableMonitoring` | Set variable monitoring triggers |
| 91 | `POST` | `/ocpp/2.0.1/monitoring/setVariables` | Set OCPP variables on charger |

### Reporting (5 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 92 | `POST` | `/ocpp/2.0.1/reporting/customerInformation` | Request customer information from charger |
| 93 | `POST` | `/ocpp/2.0.1/reporting/getBaseReport` | Get base report from charger |
| 94 | `POST` | `/ocpp/2.0.1/reporting/getLog` | Request logs from charger |
| 95 | `POST` | `/ocpp/2.0.1/reporting/getMonitoringReport` | Get monitoring report |
| 96 | `POST` | `/ocpp/2.0.1/reporting/getReport` | Get a detailed report from charger |

### Smart Charging (5 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 97 | `POST` | `/ocpp/2.0.1/smartcharging/clearChargingProfile` | Clear a charging profile |
| 98 | `POST` | `/ocpp/2.0.1/smartcharging/clearedChargingLimit` | Notify cleared charging limit |
| 99 | `POST` | `/ocpp/2.0.1/smartcharging/getChargingProfiles` | Get charging profiles from charger |
| 100 | `POST` | `/ocpp/2.0.1/smartcharging/getCompositeSchedule` | Get composite schedule |
| 101 | `POST` | `/ocpp/2.0.1/smartcharging/setChargingProfile` | Set a charging profile on charger |

### Transactions (2 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 102 | `POST` | `/ocpp/2.0.1/transactions/costUpdated` | Send updated cost to charger |
| 103 | `POST` | `/ocpp/2.0.1/transactions/getTransactionStatus` | Get transaction status from charger |

---

## 5. 🚀 OCPP 2.1 APIs (45 APIs)

Commands sent to **latest OCPP 2.1 chargers**. Same as 2.0.1 but with additional features like tariff management.

### Certificates (4 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 104 | `POST` | `/ocpp/2.1/certificates/certificateSigned` | Send signed certificate |
| 105 | `POST` | `/ocpp/2.1/certificates/deleteCertificate` | Delete certificate |
| 106 | `POST` | `/ocpp/2.1/certificates/getInstalledCertificateIds` | Get installed certificate IDs |
| 107 | `POST` | `/ocpp/2.1/certificates/installCertificate` | Install root certificate |

### Configuration (11 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 108 | `POST` | `/ocpp/2.1/configuration/changeAvailability` | Change EVSE availability |
| 109 | `POST` | `/ocpp/2.1/configuration/clearDisplayMessage` | Clear display message |
| 110 | `POST` | `/ocpp/2.1/configuration/dataTransfer` | Send vendor data |
| 111 | `POST` | `/ocpp/2.1/configuration/getDisplayMessages` | Get display messages |
| 112 | `POST` | `/ocpp/2.1/configuration/publishFirmware` | Publish firmware |
| 113 | `POST` | `/ocpp/2.1/configuration/reset` | Reset charger |
| 114 | `POST` | `/ocpp/2.1/configuration/setDisplayMessage` | Set display message |
| 115 | `POST` | `/ocpp/2.1/configuration/setNetworkProfile` | Set network profile |
| 116 | `POST` | `/ocpp/2.1/configuration/triggerMessage` | Trigger message |
| 117 | `POST` | `/ocpp/2.1/configuration/unpublishFirmware` | Unpublish firmware |
| 118 | `POST` | `/ocpp/2.1/configuration/updateFirmware` | Update firmware |

### EV Driver (8 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 119 | `POST` | `/ocpp/2.1/evdriver/cancelReservation` | Cancel reservation |
| 120 | `POST` | `/ocpp/2.1/evdriver/clearCache` | Clear auth cache |
| 121 | `POST` | `/ocpp/2.1/evdriver/getLocalListVersion` | Get local list version |
| 122 | `POST` | `/ocpp/2.1/evdriver/requestStartTransaction` | Start charging remotely |
| 123 | `POST` | `/ocpp/2.1/evdriver/requestStopTransaction` | Stop charging remotely |
| 124 | `POST` | `/ocpp/2.1/evdriver/reserveNow` | Reserve charger |
| 125 | `POST` | `/ocpp/2.1/evdriver/sendLocalList` | Send local auth list |
| 126 | `POST` | `/ocpp/2.1/evdriver/unlockConnector` | Unlock connector |

### Monitoring (6 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 127 | `POST` | `/ocpp/2.1/monitoring/clearVariableMonitoring` | Clear variable monitoring |
| 128 | `POST` | `/ocpp/2.1/monitoring/getVariables` | Get variables |
| 129 | `POST` | `/ocpp/2.1/monitoring/setMonitoringBase` | Set monitoring base |
| 130 | `POST` | `/ocpp/2.1/monitoring/setMonitoringLevel` | Set monitoring level |
| 131 | `POST` | `/ocpp/2.1/monitoring/setVariableMonitoring` | Set variable monitoring |
| 132 | `POST` | `/ocpp/2.1/monitoring/setVariables` | Set variables on charger |

### Reporting (5 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 133 | `POST` | `/ocpp/2.1/reporting/customerInformation` | Request customer info |
| 134 | `POST` | `/ocpp/2.1/reporting/getBaseReport` | Get base report |
| 135 | `POST` | `/ocpp/2.1/reporting/getLog` | Request logs |
| 136 | `POST` | `/ocpp/2.1/reporting/getMonitoringReport` | Get monitoring report |
| 137 | `POST` | `/ocpp/2.1/reporting/getReport` | Get detailed report |

### Smart Charging (5 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 138 | `POST` | `/ocpp/2.1/smartcharging/clearChargingProfile` | Clear charging profile |
| 139 | `POST` | `/ocpp/2.1/smartcharging/clearedChargingLimit` | Notify cleared limit |
| 140 | `POST` | `/ocpp/2.1/smartcharging/getChargingProfiles` | Get charging profiles |
| 141 | `POST` | `/ocpp/2.1/smartcharging/getCompositeSchedule` | Get composite schedule |
| 142 | `POST` | `/ocpp/2.1/smartcharging/setChargingProfile` | Set charging profile |

### Transactions (3 APIs)

| # | Method | Endpoint | Description |
|:---:|:---:|:---|:---|
| 143 | `POST` | `/ocpp/2.1/transactions/costUpdated` | Send updated cost |
| 144 | `POST` | `/ocpp/2.1/transactions/getTransactionStatus` | Get transaction status |
| 145 | `POST` | `/ocpp/2.1/transactions/setDefaultTariff` | Set default tariff *(2.1 only)* |

---

## 🔑 Authentication Header (for all APIs)

All OCPP and Data APIs require a Bearer token:

```
Authorization: Bearer <access_token>
```

### For Local Bypass Mode (Development):
Any token string is accepted (e.g. `Bearer test`).

### For Keycloak/OIDC Mode (Production):
Use a valid JWT token obtained from Keycloak.

---

## 📱 Flutter App Developer Notes

> [!IMPORTANT]
> **For Flutter integration:**
> - Replace `localhost` with your server's actual IP (e.g., `192.168.x.x`)
> - All OCPP APIs require `identifier` (charger ID) and `tenantId` as query params
> - Use Hasura GraphQL (`http://<ip>:8090/v1/graphql`) for reading database entities (Locations, Stations, EVSEs, Connectors, Transactions)
> - The REST APIs listed above are primarily for **sending commands to chargers**

### Most Useful APIs for a Mobile App:

| Use Case | API |
|:---|:---|
| Start charging | `POST /ocpp/2.0.1/evdriver/requestStartTransaction` |
| Stop charging | `POST /ocpp/2.0.1/evdriver/requestStopTransaction` |
| Check transaction | `GET /data/transactions/transaction` |
| Reserve charger | `POST /ocpp/2.0.1/evdriver/reserveNow` |
| Cancel reservation | `POST /ocpp/2.0.1/evdriver/cancelReservation` |
| Unlock connector | `POST /ocpp/2.0.1/evdriver/unlockConnector` |
| View tariffs | `GET /data/transactions/tariff` |
| Charger status | Use Hasura GraphQL subscriptions |
