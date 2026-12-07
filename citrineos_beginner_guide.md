# CitrineOS: Beginner-friendly Architecture, APIs, and Code Flow Guide

Agar aap ek beginner hain aur CitrineOS-core ke codebase ko pehli baar dekh rahe hain, to ye guide aapko iske design pattern, code structure, APIs aur complete execution flow ko easily samajhne me help karegi.

---

## 1. Project Overview & Architecture Flow

CitrineOS ek modular, open-source server runtime hai jo **Electric Vehicle (EV) Charging Infrastructure** ko manage karne ke liye use hota hai. Ye **OCPP (Open Charge Point Protocol) 1.6 and 2.0.1** standard par kaam karta hai.

### Architecture Components:
*   **Charging Stations (Chargers):** Ye humare system se WebSocket connection ke throw connect hote hain (OCPP 1.6 or 2.0.1 messages send/receive karne ke liye).
*   **CitrineOS Server (Core Engine):** WebSocket connections ko handle karta hai, message routing karta hai aur APIs expose karta hai.
*   **RabbitMQ (Message Broker):** Alag-alag modules ke beech asynchronous communication (inter-module communication) ke liye message queues manage karta hai.
*   **PostgreSQL / PostGIS (Database):** Charging station details, location data, boot settings, transaction records, aur variable attributes ko store karta hai.
*   **Hasura GraphQL Engine:** Database ke upar GraphQL API layers provide karta hai jise Operator UI efficiently use karta hai read queries ke liye.
*   **Operator UI (Next.js + Refine):** Web interface jahan se operators chargers, locations aur transactions ko monitor/manage kar sakte hain.

### High-Level Flow Diagram:

```mermaid
graph TD
    A[Charging Station] <-->|WebSocket| B(CitrineOS OCPP Router)
    B <-->|RabbitMQ Broker| C{Functional Modules}
    C <-->|Sequelize DAL| D[(PostgreSQL Database)]
    E[Operator UI] <-->|GraphQL| F(Hasura GraphQL Engine)
    F <--> D
    E <-->|REST API| G(CitrineOS HTTP REST APIs)
    G <--> C
```

---

## 2. Core Concepts: Decorators & Monorepo Structure

CitrineOS TypeScript decorators ka use karta hai taaki APIs aur OCPP message handlers ko easily identify aur register kiya ja sake. 3 main decorators hain jinhe aapko samajhna zaroori hai:

*   **`@AsHandler(protocols, action)`:**
    *   **Kaise kaam karta hai?** Kisi module ke andar jab koi function OCPP message (e.g., `BootNotification` or `Heartbeat`) handle karne ke liye likha jata hai, to uske upar ye decorator lagaya jata hai.
    *   **Kahan use hota hai?** Core logic file (`module.ts`) ke andar handler methods par.
*   **`@AsMessageEndpoint(action, method, schema)`:**
    *   **Kaise kaam karta hai?** REST API endpoints jo charging station ko command/request send karte hain (jaise reset request bhejna), unhe register karne ke liye.
*   **`@AsDataEndpoint(namespace, method, querySchema, bodySchema)`:**
    *   **Kaise kaam karta hai?** Standard CRUD operations ke liye jo database tables (jaise locations, configurations, boot settings) ke data ko manipulate karte hain.

### Directory Structure (Monorepo):
```
citrineos-core/
├── apps/
│   ├── Server/          # OCPP Server entry point, Node configuration, DB Migrations
│   └── operator-ui/     # Next.js UI dashboard for Operators
├── packages/
│   ├── base/            # Common TypeScript types, interfaces, decorators, JSON schemas
│   └── core/            # Core business logic. Subdivided into DAL and Modules
│       ├── src/dal/     # Data Access Layer (Sequelize models & repositories)
│       └── src/modules/ # OCPP functional blocks (e.g. Transactions, Configuration)
```

---

## 3. Modules & APIs Use Cases

CitrineOS me business logic ko OCPP ke functional blocks ke hisaab se distribute kiya gaya hai. Har module me 2 tarah ki APIs hoti hain:
1.  **Data API:** DB me settings/records create, read, update, delete karne ke liye.
2.  **Message API:** Station ko active OCPP commands bejhne ke liye.

| Module Name | Purpose / Use Case (Kya kaam karta hai) | Key Data API & Kahan use hoti hai | Key Message API (Commands sent to Station) |
| :--- | :--- | :--- | :--- |
| **OcppRouter (AdminApi)** | Active connections aur message routing ko manage karta hai. | `/subscriptions` manage karna, Server network profiles register karna. | `/admin/disconnect` (WS Connection cut karne ke liye). |
| **Configuration** | Charger ke boot hone ka behavior set karna aur variables configure karna. | `/data/bootconfig` (Register/update boot settings), `/data/networkprofile`. | `/ocpp/configuration/reset` (Charger restart karna), `/ocpp/configuration/setvariables`. |
| **Transactions** | Meter values, start/stop charging transactions ko record aur track karna. | `/data/transactions` (Transactions list aur history view karne ke liye). | `/ocpp/transactions/gettransactionstatus` (Transaction status update pull karna). |
| **EVDriver** | EV Driver authorization, RFID cards, reservations, connector locks handle karna. | `/data/authorization` (Whitelist check/update), `/data/reservations`. | `/ocpp/evdriver/authorize` (Authorize card), `/ocpp/evdriver/unlockconnector`. |
| **Monitoring** | Variable monitoring aur events alert configure karna. | `/data/monitoring` (Monitoring rules database me insert karna). | `/ocpp/monitoring/setvariablemonitoring` (Charger ko custom limits monitor karne bolna). |
| **Reporting** | Diagnostic logs aur charger capability reports fetch karna. | No direct Data API table dependencies. | `/ocpp/reporting/getbasereport` (Charger se configuration report mangwana). |
| **Certificates** | Secure TLS connections aur digital certificates manage karna. | `/data/certificates` (CA certificates, certificates validation status in DB). | `/ocpp/certificates/installcertificate` (New security keys install karna). |
| **SmartCharging** | Charger ka charging profiles aur load balancing set karna. | `/data/chargingprofiles` (DB limits save karna). | `/ocpp/smartcharging/setchargingprofile` (Current limits apply karna). |
| **Tenant** | Multi-tenant organization boundaries manage karna. | `/data/tenants` (Organisations create and list). | No OCPP Message endpoints (internal only). |

---

## 4. Code Flow Steps (Beginner Level)

Aaiye do basic flow samajhte hain: **Incoming Request Flow** aur **Outgoing Command Flow**.

### Flow A: Incoming Request (Jaise Charger se `BootNotification` Request aana)

1.  **WebSocket Connection:** Charging Station, CitrineOS server ke WebSocket port (e.g., `8081` or `8443`) par ek TCP/WS frame send karta hai.
2.  **Server Parsing:** [WebsocketNetworkConnection](file:///d:/Nest/citrineos-core/packages/core/src/modules/OcppRouter/src/module/router.ts) message receive karke use [MessageRouterImpl.onMessage](file:///d:/Nest/citrineos-core/packages/core/src/modules/OcppRouter/src/module/router.ts#L194) ko deta hai.
3.  **JSON Validation:** [OCPPValidator](file:///d:/Nest/citrineos-core/packages/base/src/interfaces/modules/OCPPValidator.ts) (AJV schemas) se request format validate kiya jata hai.
4.  **Route & Publish to Broker:** `MessageRouterImpl._routeCall` is call ko wrap karke RabbitMQ standard channel me send kar deta hai (topic: `Router_requests`).
5.  **Module Reception:** [ConfigurationModule](file:///d:/Nest/citrineos-core/packages/core/src/modules/Configuration/src/module/module.ts) ke initialization me check hota hai ki use `BootNotification` handling listen karni hai.
6.  **Decorator Match:** [AbstractModule.handle](file:///d:/Nest/citrineos-core/packages/base/src/interfaces/modules/AbstractModule.ts#L114) check karta hai ki kis method par `@AsHandler(..., OCPP_CallAction.BootNotification)` laga hua hai.
7.  **Handler execution:** [ConfigurationModule._handleBootNotification](file:///d:/Nest/citrineos-core/packages/core/src/modules/Configuration/src/module/module.ts#L230) execute hota hai:
    *   Database update hota hai (Sequelize model `ChargingStation`).
    *   Response payload taiyar kiya jata hai.
8.  **Reply Sent:** Server `sendCallResultWithMessage` ke through message WebSocket connection se charger ko waapas bhej deta hai.

---

### Flow B: Outgoing Command (Jaise Operator UI se `Reset` Command bhejna)

1.  **HTTP Request:** Operator UI API endpoint `/ocpp/configuration/reset?tenantId=1&ocppConnectionName=Station1` par HTTP POST hit karta hai.
2.  **Controller Route:** HTTP Server routing control API [ConfigurationOcpp2Api.reset](file:///d:/Nest/citrineos-core/packages/core/src/modules/Configuration/src/module/2/MessageApi.ts) method me trigger hoti hai.
3.  **Send Call Invocation:** Controller class, [ConfigurationModule.sendCall](file:///d:/Nest/citrineos-core/packages/base/src/interfaces/modules/AbstractModule.ts#L273) ko call karti hai jo:
    *   Request schema (ResetRequest) ko validate karta hai.
    *   WebSocket active connection check karta hai.
4.  **WebSocket Broadcast:** `MessageRouterImpl.sendCall` ke throw WebSocket se standard JSON message: `[2, "correlation-uuid-1234", "Reset", { "type": "Immediate" }]` Charger ko send kiya jata hai.
5.  **Response Wait:** Response ke wait ke liye correlation ID cache me save kiya jata hai.
6.  **Callback / Cache Return:** Jab charger response `[3, "correlation-uuid-1234", { "status": "Accepted" }]` deta hai, to use correlate karke endpoint response handle hoti hai.

---

## 5. How to Read and Understand the Code as a Beginner

Codebase ko successfully navigate karne ke liye in steps ko follow karein:

1.  **Database Models Se Shuru Karein:**
    *   `packages/core/src/dal/layers/sequelize/model/` directory me check karein ki data models kaise defined hain.
    *   Models ko dekhne se aapko OCPP concepts (jaise `Boot`, `ChargingStation`, `VariableMonitoring`, `TransactionEvent`) ka relation samajh aayega.
2.  **Interfaces Directory Dekhein:**
    *   `packages/base/src/` ke andar schemas aur standard interfaces ko samjhein. Ye pure application ka blueprint hai.
3.  **Har Module ke `module.ts` ko Samjhein:**
    *   E.g., `packages/core/src/modules/Transactions/src/module/module.ts` ko open karein.
    *   Isme `@AsHandler` annotations ko check karein. Isse aapko pata chalega ki jab charger message bhejta hai to core logic kya run hota hai.
4.  **Swagger Documentation Explore Karein:**
    *   Application run karein (`pnpm run start`) aur [http://localhost:8080/docs](http://localhost:8080/docs) par jaakar saare APIs ko interactively check karein. Khel kar seekhna sabse best hota hai!
5.  **Local Debugging Use Karein:**
    *   `nodemon.json` me inspect flag use kiya gaya hai. Aap VS Code ya Chrome dev tools me debugger ko port `9229` par attach kar sakte hain aur logic step-by-step break-points lagake read kar sakte hain.
