# CitrineOS & EV Charging Management System (CSMS) — Master Developer Guide

> **Author / Maintainer Reference:** CitrineOS 1.6J + Custom Jakhar Module Architecture  
> **Target Audience:** Core Backend Developers, DevOps, Hardware Engineers, Solution Architects  
> **Tech Stack:** Node.js, TypeScript, Fastify, WebSocket (`ws`), PostgreSQL (Sequelize ORM), Redis, RabbitMQ  

---

## Table of Contents
1. [DOC 1: Poora System Ka Bada Picture (Architecture & Modules)](#doc-1-poora-system-ka-bada-picture)
2. [DOC 2: OCPP 1.6J Ki Basics (Frames & Handlers)](#doc-2-ocpp-16j-ki-basics)
3. [DOC 3: Charger Ka Connection Lifecycle (Handshake, Ping/Pong & Disconnect)](#doc-3-charger-ka-connection-lifecycle)
4. [DOC 4: Poora Charging Session Start Se End Tak (Telemetry & State Machine)](#doc-4-poora-charging-session-start-se-end-tak)
5. [DOC 5: Payment Poora (PayU, JigroPay, Wallet, Billing & Refunds)](#doc-5-payment-poora)
6. [DOC 6: Database Aur Data (PostgreSQL Schema & Session Data Lifecycle)](#doc-6-database-aur-data)
7. [DOC 7: Logs Aur Debugging (Log Routing & Troubleshooting)](#doc-7-logs-aur-debugging)
8. [DOC 8: Risks, Edge Cases & 30 Critical Q&As](#doc-8-risks-edge-cases--30-critical-qas)

---

# DOC 1: Poora System Ka Bada Picture

### A) Ye kya hai (Simple Hinglish me)
Ye project ek **Central System (CSMS - Charging Station Management System)** hai. Jaise mobile tower hazaron mobile phones ko network deta hai, waise hi hamara server sadak par lage hazaron EV Chargers (Tata Power, Statiq, Delta, Exicom, etc.) ko internet ke through control karta hai, live status monitor karta hai, charging shuru/band karwata hai, aur user se paise leta hai.

Hamare project me do main part hain:
1. **Original CitrineOS Core:** Open-source standard OCPP engine jo charger ke raw protocol packets (OCPP 1.6J / 2.0.1) ko handle karta hai.
2. **Jakhar Custom Module (`packages/core/src/modules/Jakhar`):** Hamari custom-built business layer. Isme mobile app ke REST APIs, User Accounts, Wallet Ledger, Booking Engine, Payment Gateways (PayU & JigroPay), Socket.IO live updates, aur Franchise/Land Owner Commission distribution shamil hain.

---

### B) Real Life Example (Smart Shopping Mall & Parking)
- **Charger (Hardware):** Mall ke parking slot me laga automatic charging plug.
- **CitrineOS Core:** Mall ka electrical control panel aur safety breakers.
- **Jakhar Module:** Mall ka Billing Counter, Customer Mobile App aur Account Office jo raseed kaat-ta hai.
- **RabbitMQ:** Mall ke staff ka Walkie-Talkie network jisse information ek department se dusre department instant travel karti hai.
- **Redis:** Security guard ka live visitor clipboard jisme turant dikhta hai ki kaun si car abhi parking me khadi hai.
- **PostgreSQL:** Mall ka permanent Accounts Ledger aur Register jahan har transaction aur invoice saalon tak store rehta hai.

---

### C) Technical Detail: Folder Structure & Components

```
citrineos-core/
├── apps/
│   └── Server/                        <-- Main executable microservice
│       ├── src/citrineOSServer.ts     <-- System bootstrap, logger setup, module initialization
│       └── config.json                <-- Port numbers, log level, DB connection, RabbitMQ configs
├── packages/
│   ├── base/                          <-- TypeScript interfaces, enums, DTOs, OCPP message schemas
│   ├── core/                          <-- Core application business logic
│   │   ├── src/dal/                   <-- Data Access Layer (Sequelize ORM Models & Migrations)
│   │   ├── src/modules/               <-- OCPP feature modules
│   │   │   ├── Certificates/          <-- ISO 15118 & OCPP TLS certificates
│   │   │   ├── Configuration/         <-- BootNotification, ChangeConfiguration, Heartbeat
│   │   │   ├── Monitoring/            <-- Hardware diagnostics & variable monitoring
│   │   │   ├── SmartCharging/         <-- Load balancing & power profile schedules
│   │   │   ├── Transactions/          <-- StartTransaction, StopTransaction, MeterValues, Auto-Stop
│   │   │   └── Jakhar/                <-- CUSTOM MODULE: EV App, Booking, PayU, JigroPay, Wallet
│   │   └── src/util/                  <-- WebSocket connection manager, auth providers, live emitters
│   └── data/                          <-- Low-level database drivers & utilities
```

#### Core Components & Server Ports

| Component | Port / Protocol | Exact File / Line Reference | Role in Charging Session |
|---|---|---|---|
| **Fastify REST API** | `8080` (HTTP) | `apps/Server/src/citrineOSServer.ts` | Mobile App & Admin dashboard REST endpoints (Login, Booking, Wallet, History). |
| **OCPP WebSocket (Plain)** | `8081` (WS) | `apps/Server/config.json` (Profile 0) | Unencrypted charger connection over standard TCP. |
| **OCPP WebSocket (Secure)**| `8082` (WSS) | `apps/Server/config.json` (Profile 1) | TLS-encrypted charger connection using SSL certificates. |
| **OCPI Server** | `8085` (HTTP) | `citrineOSServer.ts` | Roaming integration with third-party networks (e.g. Google Maps, Bolt). |
| **PostgreSQL Database** | `5432` (SQL) | `dal/layers/sequelize/index.ts` | Permanent relational storage for Bookings, Users, Transactions, and Invoices. |
| **RabbitMQ Broker** | `5672` (AMQP) | `citrineos-core/packages/base` | Internal event bus communicating between WebSocket layer and OCPP handlers. |
| **Redis Cache** | `6379` (In-Memory) | `util/networkConnection/WebsocketNetworkConnection.ts` | Fast cache holding active charger connection keys with 180s TTL. |

---

# DOC 2: OCPP 1.6J Ki Basics

### A) Ye kya hai (Simple Hinglish me)
OCPP (Open Charge Point Protocol) charger aur server ke beech baat karne ki language hai. Version 1.6J me **J** ka matlab **JSON over WebSockets** hota hai.
Matlab charger aur server ek dusre ko JSON format me packets bhejte hain.

### B) Frame Types (CALL, CALLRESULT, CALLERROR)
Code me `router.ts` frame parsing karta hai:
- **Type 2 [CALL]:** Request packet. Jo bhejta hai wo samne wale se jawab maangta hai:  
  `[2, "<uniqueMsgId>", "<ActionName>", { <PayloadData> }]`
- **Type 3 [CALLRESULT]:** Success Response. Jo request ke jawab me bheja jata hai:  
  `[3, "<uniqueMsgId>", { <ResponsePayload> }]`
- **Type 4 [CALLERROR]:** Failure / Error Response. Agar request parse nahi hui ya invalid action tha:  
  `[4, "<uniqueMsgId>", "<ErrorCode>", "<ErrorDescription>", { <Details> }]`

---

### C) OCPP Messages Handled in Code (Request & Response)

#### 1. BootNotification
Charger on hone par sabse pehle server ko apna bio-data bhejta hai.
- **Inbound Request:**
  ```json
  [2, "msg-001", "BootNotification", {
    "chargePointVendor": "Delta",
    "chargePointModel": "DC-Fast-60kW",
    "chargePointSerialNumber": "DLT2026001",
    "firmwareVersion": "v1.4.2"
  }]
  ```
- **Outbound Response:**
  ```json
  [3, "msg-001", {
    "status": "Accepted",
    "currentTime": "2026-11-05T10:00:00.000Z",
    "interval": 60
  }]
  ```

#### 2. Heartbeat
Charger server ko batata hai ki wo zinda hai, aur server se current time synchronize karta hai.
- **Inbound Request:** `[2, "msg-002", "Heartbeat", {}]`
- **Outbound Response:** `[3, "msg-002", { "currentTime": "2026-11-05T10:01:00.000Z" }]`

#### 3. StatusNotification
Connector ka physical status update karta hai (`Available`, `Preparing`, `Charging`, `SuspendedEVSE`, `Faulted`).
- **Inbound Request:**
  ```json
  [2, "msg-003", "StatusNotification", {
    "connectorId": 1,
    "errorCode": "NoError",
    "status": "Preparing"
  }]
  ```
- **Outbound Response:** `[3, "msg-003", {}]`

#### 4. Authorize
Charger RFID card ya user identity verify karta hai.
- **Inbound Request:** `[2, "msg-004", "Authorize", { "idTag": "RFID-99081" }]`
- **Outbound Response:** `[3, "msg-004", { "idTagInfo": { "status": "Accepted" } }]`

#### 5. StartTransaction
Car me gun lag chuki hai, relay click hua, aur charging start ho gayi.
- **Inbound Request:**
  ```json
  [2, "msg-005", "StartTransaction", {
    "connectorId": 1,
    "idTag": "BKG-c0a801-4b2a",
    "meterStart": 120500,
    "timestamp": "2026-11-05T10:05:00.000Z"
  }]
  ```
- **Outbound Response:**
  ```json
  [3, "msg-005", {
    "transactionId": 10042,
    "idTagInfo": { "status": "Accepted" }
  }]
  ```

#### 6. MeterValues
Live electricity telemetry (energy, power, voltage, current, battery SoC).
- **Inbound Request:**
  ```json
  [2, "msg-006", "MeterValues", {
    "connectorId": 1,
    "transactionId": 10042,
    "meterValue": [{
      "timestamp": "2026-11-05T10:15:00.000Z",
      "sampledValue": [
        { "value": "135500", "context": "Sample.Periodic", "measurand": "Energy.Active.Import.Register", "unit": "Wh" },
        { "value": "29800", "context": "Sample.Periodic", "measurand": "Power.Active.Import", "unit": "W" },
        { "value": "62", "context": "Sample.Periodic", "measurand": "SoC", "unit": "Percent" }
      ]
    }]
  }]
  ```
- **Outbound Response:** `[3, "msg-006", {}]`

#### 7. StopTransaction
Charging complete ho gayi. Final meter reading aati hai.
- **Inbound Request:**
  ```json
  [2, "msg-007", "StopTransaction", {
    "transactionId": 10042,
    "meterStop": 150500,
    "timestamp": "2026-11-05T10:45:00.000Z",
    "reason": "Remote"
  }]
  ```
- **Outbound Response:** `[3, "msg-007", { "idTagInfo": { "status": "Accepted" } }]`

#### 8. RemoteStartTransaction & RemoteStopTransaction (Server Initiated)
- **RemoteStart (Server $\to$ Charger):**
  ```json
  [2, "cmd-901", "RemoteStartTransaction", {
    "connectorId": 1,
    "idTag": "BKG-c0a801-4b2a"
  }]
  ```
- **RemoteStop (Server $\to$ Charger):**
  ```json
  [2, "cmd-902", "RemoteStopTransaction", {
    "transactionId": 10042
  }]
  ```

---

# DOC 3: Charger Ka Connection Lifecycle

### A) Connection Sequence & Handshake
Jab charger internet se connect hota hai:
1. **HTTP Upgrade Request:** Charger TCP connect karke HTTP GET header bhejta hai:
   - Path: `GET /JGP_STATION_01 HTTP/1.1`
   - Subprotocol: `Sec-WebSocket-Protocol: ocpp1.6`
   - Auth: `Authorization: Basic base64(stationId:password)`
2. **Three Security Filters Execution:**
   - **`UnknownStationFilter`:** Check karta hai ki station DB me registered hai ya nahi. Agar nahi hai to connection close with code `4001`.
   - **`ConnectedStationFilter`:** Check karta hai ki same station ka duplicate connection to nahi aa raha. Agar purana connection stale hai to `staleWs.terminate()` karta hai.
   - **`BasicAuthenticationFilter`:** Credentials check karta hai. Wrong password par code `4003`.
3. **HTTP 101 Switching Protocols:** Server 101 response bhejta hai aur connection WebSocket me upgrade ho jata hai.

---

### B) Keepalive: WebSocket Ping/Pong vs OCPP Heartbeat

| Feature | WebSocket Ping / Pong | OCPP Heartbeat |
|---|---|---|
| **Layer** | Transport Layer (TCP socket level) | Application Layer (OCPP level) |
| **Interval** | 60 Seconds (`WebsocketNetworkConnection.ts`) | 60 Seconds (configured in BootNotification) |
| **Failure Action** | Agar 10s me Pong na aaye to server connection kill kar deta hai. | Connection disconnect nahi hota, sirf station offline mark hota hai. |
| **Payload** | Raw empty ping frame | JSON packet `[2, id, "Heartbeat", {}]` |

---

### C) WebSocket Close Codes Table

| Code | Reason | Meaning | Code Action |
|---|---|---|---|
| **1000** | Normal Closure | Clean disconnect. | Redis session cleanly released. |
| **1001** | Going Away | Server restart ya charger reboot. | Grace timer triggered. |
| **1002** | Protocol Error | Subprotocol negotiate nahi hua. | Rejects malformed connection. |
| **1006** | Abnormal Closure | Network cable cut, router crash, silent TCP drop. | Ping timeout detection cleans stale socket. |
| **4001** | Unknown Station | Station DB me exist nahi karta. | Unauthorized hardware blocked. |
| **4003** | Basic Auth Failed | Password incorrect. | Security authentication failure. |

---

# DOC 4: Poora Charging Session Start Se End Tak

### A) Complete Lifecycle Overview
```
[User App]                  [CSMS Backend]              [Charger (Hardware)]        [EV Car]
    │                              │                              │                     │
    │ 1. Book Slot & Reserve ₹500  │                              │                     │
    ├─────────────────────────────>│                              │                     │
    │                              │ 2. Deduct ₹500 from Wallet   │                     │
    │                              │    Status = 'confirmed'      │                     │
    │ 3. Plug-in Gun               │                              │                     │
    │──────────────────────────────┼─────────────────────────────>│ 4. Cable Plugged    │
    │                              │<─────────────────────────────┤    (Preparing)      │
    │ 5. Tap "Start Charging"      │                              │                     │
    ├─────────────────────────────>│                              │                     │
    │                              │ 6. RemoteStartTransaction    │                     │
    │                              ├─────────────────────────────>│ 7. Lock Connector  │
    │                              │                              ├────────────────────>│
    │                              │<─────────────────────────────┤ 8. StartTransaction │
    │                              │    (meterStart: 120500 Wh)   │    (Charging)       │
    │                              │ 9. Transaction ID = 10042    │                     │
    │                              │    Status = 'active'         │                     │
    │                              │                              │                     │
    │                              │<─────────────────────────────┤ 10. MeterValues     │
    │                              │    (periodic telemetry)      │     (Energy, kW, %) │
    │                              │ 11. Live Cost Calculation    │                     │
    │<─────────────────────────────┤     Emit live update to App  │                     │
    │                              │                              │                     │
    │ 12. Tap "Stop" OR Auto-Stop  │                              │                     │
    ├─────────────────────────────>│                              │                     │
    │                              │ 13. RemoteStopTransaction    │                     │
    │                              ├─────────────────────────────>│ 14. Unlock Gun      │
    │                              │                              │<────────────────────│
    │                              │<─────────────────────────────┤ 15. StopTransaction │
    │                              │    (meterStop: 150500 Wh)    │     (Finishing)     │
    │                              │ 16. _finalizeBooking()       │                     │
    │                              │     Energy = 30.0 kWh        │                     │
    │                              │     Bill = ₹359.90           │                     │
    │                              │     Refund = ₹140.10         │                     │
    │                              │ 17. Wallet Refund & Invoice  │                     │
    │<─────────────────────────────┤                              │                     │
```

---

### B) Key Technical Formulas in Code

#### 1. Energy Delivered Calculation
Meter readings cumulative Wh me aati hain:
$$\text{Energy Delivered (kWh)} = \frac{\text{meterCurrent} - \text{meterStart}}{1000}$$

#### 2. Auto-Stop Calculation (`_evaluatePredictiveAutoStop`)
- **File:** [`packages/core/src/modules/Transactions/src/module/module.ts`](file:///d:/Nest/citrineos-core/packages/core/src/modules/Transactions/src/module/module.ts)
- System har `MeterValues` aane par check karta hai:
  $$\text{Current Cost} = (\text{Energy} \times \text{Rate}) + \text{SessionFee} + \text{ConvenienceFee} + \text{GST}$$
- Agar $\text{Current Cost} \ge \text{amountReserved}$, to backend turant charger ko `RemoteStopTransaction` packet bhej deta hai.

#### 3. Final Bill & Refund Calculation (`_finalizeBooking`)
- **File:** [`packages/core/src/modules/Transactions/src/module/module.ts` Lines 3698-3727](file:///d:/Nest/citrineos-core/packages/core/src/modules/Transactions/src/module/module.ts#L3698-L3727)
  $$\text{consumedBase} = (\text{Energy} \times \text{Rate}) + \text{SessionCharge} + \text{ConvenienceFee}$$
  $$\text{actualAmount} = \text{consumedBase} \times \left(1 + \frac{\text{gstPercent}}{100}\right)$$
  $$\text{refundAmount} = \text{amountReserved} - \text{actualAmount}$$

---

# DOC 5: Payment Poora

### A) Architecture & Providers
Payment do layers me structured hai:
1. **Wallet Top-Up (External Gateways):** User PayU ya JigroPay se wallet me funds load karta hai.
2. **Session Billing (Internal Double-Entry Ledger):** Charging session ke liye `amountReserved` hold hota hai aur bacha hua paisa `Refund` table ke through auto-credit hota hai.

- **Gateways Registered:**
  - **PayU Provider:** [`packages/core/src/util/payment/providers/PayUProvider.ts`](file:///d:/Nest/citrineos-core/packages/core/src/util/payment/providers/PayUProvider.ts)
  - **JigroPay Provider:** [`packages/core/src/util/payment/providers/JigroPayProvider.ts`](file:///d:/Nest/citrineos-core/packages/core/src/util/payment/providers/JigroPayProvider.ts)
  - **Payment Registry:** [`packages/core/src/util/payment/PaymentGatewayRegistry.ts`](file:///d:/Nest/citrineos-core/packages/core/src/util/payment/PaymentGatewayRegistry.ts)

---

### B) Webhook Security & Idempotency Guard
Payment gateway se aane wale webhooks duplicate ho sakte hain ya network me repeat ho sakte hain. Isko prevent karne ke liye **Atomic Compare-and-Set** laga hai ([`PayUDataApi.ts` L3336-L3360](file:///d:/Nest/citrineos-core/packages/core/src/modules/Jakhar/src/module/PayUDataApi.ts#L3336-L3360)):

```typescript
const [claimed] = await WalletTopUp.update(
  {
    status: WalletTopUpStatus.Success,
    completedAt: new Date(),
    gatewayRef: gatewayRef || txnid,
  },
  { where: { id: txnid, status: [WalletTopUpStatus.Processing, WalletTopUpStatus.Pending] } }
);

if (claimed) {
  // Only the first webhook increments wallet
  await (user as any).increment('walletBalance', { by: Number(topUp.amount) });
  await WalletTransaction.findOrCreate({ where: { reference: txnid }, ... });
} else {
  // Duplicate webhook race lost — wallet already credited!
  log?.info(`[Payment] txnid=${txnid} already processed — skipping duplicate update`);
}
```

---

# DOC 6: Database Aur Data

### A) Database Schema & Core Tables

```
                    ┌───────────────────────────┐
                    │     ChargingStations      │
                    │  (ocppConnectionName, PK) │
                    └─────────────┬─────────────┘
                                  │ 1
                                  │
                                  │ *
                    ┌─────────────▼─────────────┐
                    │       Transactions        │
                    │   (transactionId, PK)     │
                    └─────────────┬─────────────┘
                                  │
                                  │ 1:1 link via transactionId
                                  │
┌───────────────────────────┐     │     ┌───────────────────────────┐
│           Users           │     │     │         Bookings          │
│   (walletBalance, PK)     │◄────┴────►│  (amountReserved, actual) │
└─────────────┬─────────────┘           └─────────────┬─────────────┘
              │ 1                                     │ 1
              │                                       │
              │ *                                     │ *
┌─────────────▼─────────────┐           ┌─────────────▼─────────────┐
│    WalletTransactions     │           │          Refunds          │
│ (type: credit/debit)      │           │  (status: 'approved')     │
└───────────────────────────┘           └───────────────────────────┘
```

#### Primary Tables Description

1. **`Bookings` (`Booking.ts`):** Consumer EV App sessions ka record (User ID, Vehicle ID, Reserved Amount, Actual Cost, Refund, Energy delivered, Duration, Commission breakdown).
2. **`Transactions` (`Transaction.ts`):** OCPP protocol session record (Numeric Transaction ID, Station ID, Meter Start, Meter Stop, Stopped Reason).
3. **`ChargingStations` (`ChargingStation.ts`):** Hardware connection record (OCPP Connection Name, Vendor, Serial Number, Online status).
4. **`Stations` (`Station.ts`):** Business physical location record (Name, Address, City, Lat/Lng, Photos, Ratings, pricePerUnit, custom fees).
5. **`Chargers` (`Charger.ts`):** Station ke andar physical charging pillars (Power in kW, AC/DC type, Connector types).
6. **`OCPPMessages` (`OCPPMessage.ts`):** Raw protocol communication audit trail (Action, Payload JSONB, Timestamp, Correlation ID).
7. **`WalletTransactions` (`WalletTransaction.ts`):** Double-entry ledger (User ID, Type: credit/debit, Amount, Category: topup/booking/refund/charge, Reference).
8. **`Refunds` (`Refund.ts`):** Automatic refund audit table (Booking ID, User ID, Amount, Status: approved).

---

# DOC 7: Logs Aur Debugging

### A) Daily Rotated Log Architecture
Logs `apps/Server/logs/` directory ke andar date-wise bante hain:

```
apps/Server/logs/
├── charger-logs/charger-log-YYYY-MM-DD.log   <-- Raw OCPP frames [2, id, action, payload]
├── charging/charging-YYYY-MM-DD.log          <-- Sessions, MeterValues, Finalize, Auto-Stop
├── payment/payment-YYYY-MM-DD.log            <-- PayU, JigroPay, Webhooks, Wallet Ledger
└── system/system-YYYY-MM-DD.log              <-- Server start, DB queries, Fastify, RabbitMQ
```

> **Important Developer Notice:** `apps/Server/src/citrineOSServer.ts` line 1060 par `minLevel` ko hardcode karke `INFO (3)` par clamp kiya hua hai:
> `minLevel: this._config.logLevel < 3 ? 3 : this._config.logLevel`  
> Is wajah se `config.json` me `"logLevel": 2` hone par bhi DEBUG logs console aur file me suppress rehte hain.

---

### B) Top Troubleshooting Guides

#### 1. Charger Disconnect / Offline
- Check `charger-logs/charger-log-YYYY-MM-DD.log`.
- Agar `Close Code 4001`: Station DB me register nahi hai.
- Agar `Close Code 4003`: Basic Auth credentials mismatch hain.
- Agar `Pong timeout`: 4G/network latency high hai, charger ne 10s me Pong reply nahi diya.

#### 2. Session Start Fail
- Check `charging/` log me `RemoteStartTransaction`.
- Agar response `Rejected` aaya: Charger gun car me properly plugged nahi hai (`Preparing` status nahi mila).
- Agar response `Accepted` aaya par car charge nahi hui: Charger ne `StartTransaction` nahi bheja ya emergency button pressed hai.

#### 3. Payment Kat Gaya Par Balance Add Nahi Hua
- Check `payment/` log me Webhook entry.
- Agar `Hash verification FAILED`: PayU SHA-512 salt mismatch hai.
- Solution: Call Verify API: `GET /data/ev/payu/verify/:txnid` ya `/jigropay/verify/:txnid`.

---

# DOC 8: Risks, Edge Cases & 30 Critical Q&As

### A) System Risks & Spec Edge Cases
1. **Aggressive Ping Timeout:** 10s pong timeout cellular networks me accidental disconnect karwa sakta hai.
2. **No Command Offline Queueing:** Offline charger ko `RemoteStart` bhejne par request drop ho jati hai bajaye queue hone ke.
3. **Financials in `NEEDS_REVIEW`:** Agar tenant defaults missing hon to booking settle hone ke bajaye `NEEDS_REVIEW` me chali jati hai aur Land Owner rent ruk jata hai.

---

### B) 30 Critical Questions & Answers

#### Group 1: Hardware & OCPP 1.6 Questions (For Charger Vendors & Technicians)

**Q1: Charger connect hone ke liye WebSocket URL format kya hona chahiye?**  
*Ans:* `ws://<server-ip>:8081/<stationId>` ya SSL par `wss://<domain>:8082/<stationId>` with mandatory header `Sec-WebSocket-Protocol: ocpp1.6`.

**Q2: Charger connect hote hi server 4001 close code kyo bhejta hai?**  
*Ans:* `UnknownStationFilter` reject karta hai kyunki station ID database ki `ChargingStations` table me registered nahi hai.

**Q3: Basic Auth credentials kahan save hote hain?**  
*Ans:* `ChargingStationSecurityInfo` table me. Charger ko `Authorization: Basic base64(stationId:password)` bhejna hota hai.

**Q4: BootNotification me currentTime kis format me aata hai?**  
*Ans:* ISO 8601 UTC format with milliseconds aur 'Z' suffix (e.g. `2026-11-05T10:00:00.000Z`).

**Q5: Charger kitni der me Heartbeat bhejta hai?**  
*Ans:* Default 60 seconds interval me jo server `BootNotificationResponse.interval` me dictate karta hai.

**Q6: WebSocket Ping aur OCPP Heartbeat me kya difference hai?**  
*Ans:* WebSocket Ping transport layer keepalive hai, jabki OCPP Heartbeat application layer status sync hai.

**Q7: Gadi full charge hone par session kaun terminate karta hai?**  
*Ans:* Charger auto-detect karke `StatusNotification(SuspendedEV)` aur `StopTransaction` bhejta hai, ya server predictive cost limit reach hone par `RemoteStopTransaction` bhejta hai.

**Q8: Network disconnect hone par offline charging ka data kaise aayega?**  
*Ans:* Charger offline readings internal memory me store karta hai aur network aate hi historical timestamp ke sath `StopTransaction` bhejta hai. Server backdated sync karta hai.

**Q9: MeterValues me energy kis unit me aani chahiye?**  
*Ans:* Wh (Watt-hours) ya kWh. Server Wh ko `/ 1000` karke kWh me convert karta hai.

**Q10: Same station ka dusra connection aane par purana connection kya hota hai?**  
*Ans:* `ConnectedStationFilter` purane stale socket ko `staleWs.terminate()` karke naye socket ko accept karta hai.

---

#### Group 2: Business, Finance & Client Questions

**Q11: Hamara charging billing model kya hai?**  
*Ans:* Advance Hold Prepaid Model. Booking ke waqt anumanit bill user wallet se hold hota hai aur bacha hua paisa session end par instant refund hota hai.

**Q12: Agar ₹500 hold kiya aur sirf ₹200 ki charging hui, to refund kab milega?**  
*Ans:* `StopTransaction` receive hote hi usi second bache hue ₹300 user ke wallet me auto-refund ho jate hain.

**Q13: Kya user seedhe Debit/Credit card se bina wallet ke charge kar sakta hai?**  
*Ans:* Nahi, user ko pehle wallet top-up karna hota hai taaki charging ke dauran payment gateway failure se session interrupt na ho.

**Q14: Electricity rate per kWh kahan set hota hai?**  
*Ans:* Station model ke `pricePerUnit`, `priceDC`, aur `priceAC` columns me.

**Q15: Tax (GST) aur Service charges kaise calculate hote hain?**  
*Ans:* $\text{Total Bill} = (\text{EnergyCost} + \text{SessionFee} + \text{ConvenienceFee}) \times (1 + \text{GST}\% / 100)$.

**Q16: Franchise aur Land Owner ka commission share kaise nikalta hai?**  
*Ans:* `_finalizeBooking` me Point-in-Time Commission Snapshot calculate hota hai aur Land Owner ke wallet me delta credit ho jata hai.

**Q17: Agar bank se paisa kat gaya par wallet me nahi aaya to kya karein?**  
*Ans:* Verify API call karein: `GET /data/ev/payu/verify/:txnid` ya `/jigropay/verify/:txnid`. Server live gateway se query karke balance add karega.

**Q18: Agar gadi ne limit se ₹2-₹3 jyada bijli le li to kya hoga?**  
*Ans:* Code me ₹5.00 tak ka minor overshoot system wave-off kar deta hai (`actual = reservedTotal`). Major overshoot par extra amount wallet recovery me debit hota hai.

**Q19: Agar charging 0 kWh par band ho jaye to customer se charge lagega?**  
*Ans:* Nahi, session `cancelled` mark hota hai aur 100% reserved amount auto-refund ho jata hai.

**Q20: Kya ek se jyada companies hamare software par apna network chala sakti hain?**  
*Ans:* Haan, system multi-tenant hai jisme har record ke sath `tenantId` linked rehta hai.

---

#### Group 3: Engineering, CTO & DevOps Questions

**Q21: Backend ka tech stack aur architecture kya hai?**  
*Ans:* Node.js, TypeScript, Fastify REST APIs, `ws` WebSocket engine, PostgreSQL with Sequelize ORM, Redis for caching, aur RabbitMQ for microservice queues.

**Q22: Do user ek hi charger ko simultaneously book kar sakte hain?**  
*Ans:* Nahi, database level transaction lock (`Charger.findByPk(..., { lock: t.LOCK.UPDATE })`) race conditions ko block karta hai.

**Q23: StopTransaction packet do baar aane par double refund kaise rukta hai?**  
*Ans:* Idempotency guard: `Booking.finalMeterReceived = true` hone par second packet wallet operations me enter hi nahi karta.

**Q24: Server crash hone par active sessions ka kya hota hai?**  
*Ans:* Server restart par `reconcileOrphanedSessionsOnStartup` hook hung sessions ko scan karke safe finalize karta hai.

**Q25: Raw OCPP frames kahan store hote hain?**  
*Ans:* `apps/Server/logs/charger-logs/` file me aur permanent audit ke liye database ki `OCPPMessages` table me JSONB format me.

**Q26: Active charger connection kahan maintain hoti hai?**  
*Ans:* Redis me key `csms:conn:{stationId}` with 180s TTL aur memory map me active socket reference ke sath.

**Q27: RabbitMQ ya Redis band ho jaye to system chalega?**  
*Ans:* Nahi, dono mandatory core infrastructure components hain.

**Q28: Production me WSS (SSL) kaise handle kiya jata hai?**  
*Ans:* Nginx ya AWS ALB front me SSL terminate karke backend port 8081 par standard WS proxy karta hai.

**Q29: System 1000+ chargers ek sath handle kar sakta hai?**  
*Ans:* Haan, asynchronous non-blocking event-loop aur RabbitMQ distributed queueing model high concurrency support karta hai.

**Q30: Custom code aur standard CitrineOS me clear separation kahan hai?**  
*Ans:* Pure custom business logic, payment providers, aur mobile app APIs `packages/core/src/modules/Jakhar/` module ke andar isolated hain.

