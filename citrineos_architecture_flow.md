================================================================================
                    CITRINEOS ARCHITECTURE & DATA FLOW GUIDE
================================================================================

This document is designed for developers (especially freshers) to understand 
how CitrineOS handles data flow, network connectivity, and code execution.

--------------------------------------------------------------------------------
1. 📂 DIRECTORY STRUCTURE & PROJECT DIVISION
--------------------------------------------------------------------------------

CitrineOS is a Monorepo containing the following key directories:

citrineos-core/
├── apps/
│   ├── Server/                  <-- The Central backend system (Fastify Node.js)
│   │   └── src/
│   │       ├── citrineOSServer.ts <-- Backend entry point (starts server)
│   │       └── config/          <-- Local, Docker, and Cloud configurations
│   └── operator-ui/             <-- Frontend admin dashboard (Next.js/React)
│       └── src/
│           ├── app/             <-- Next.js App routes & Page components
│           ├── lib/queries/     <-- GraphQL queries/mutations to Hasura
│           └── lib/providers/   <-- Authentication providers (NextAuth)
├── packages/
│   ├── base/                    <-- Interfaces, Common schemas, Zod validations
│   └── core/                    <-- The core business and database logic
│       └── src/
│           ├── dal/             <-- Data Access Layer (Sequelize Models & Repos)
│           │   └── layers/sequelize/
│           │       ├── model/   <-- Table blueprints (e.g. Transaction.ts)
│           │       └── repository/ <-- SQL query runner functions
│           ├── modules/         <-- OCPP business logic handlers
│           │   ├── Configuration/ <-- Boot notification, network profile configs
│           │   ├── EVDriver/      <-- Authentication, Authorization Whitelists
│           │   ├── Transactions/  <-- Start/Stop transaction, MeterValues
│           │   └── Tenant/        <-- Multi-tenancy configurations
│           └── util/            <-- WebSockets, RabbitMQ, and OIDC Auth plugins
└── docker-compose.yml           <-- Sets up PostgreSQL, RabbitMQ, Hasura in Docker

--------------------------------------------------------------------------------
2. 🔌 CONNECTIVITY ARCHITECTURE (How systems talk to each other)
--------------------------------------------------------------------------------

CitrineOS works by connecting four major components:

  +------------------+                   +------------------+
  |  Admin Dashboard |                   | Electric Charger |
  |  (Next.js UI)    |                   |   (EV Charger)   |
  +--------+---------+                   +--------+---------+
           | (GraphQL HTTP)                       | (Persistent WebSockets)
           | Port 8090                            | Port 8080/8081
           v                                      v
  +------------------+                   +------------------+
  |  Hasura Engine   |                   | CitrineOS Server |
  | (GraphQL Router) |                   |  (Fastify App)   |
  +--------+---------+                   +--------+---------+
           |                                      |
           | (Direct SQL read/write)              | (AMQP Messages)
           |                                      v
           |                             +------------------+
           |                             |  RabbitMQ Broker |
           |                             | (Message Queue)  |
           |                             +--------+---------+
           |                                      |
           v                                      | (DB Sync)
  +--------+--------------------------------------v--+
  |                   PostgreSQL Database              |
  |                      (PostGIS DB)                  |
  +----------------------------------------------------+

* EV Charger connects via WebSocket to CitrineOS Server on Port 8080/8081.
* Admin Dashboard connects via HTTP POST GraphQL queries to Hasura on Port 8090.
* CitrineOS Server uses RabbitMQ to queue messages asynchronously so it never 
  blocks connection when managing multiple chargers.
* Both Hasura and CitrineOS Server share the same PostgreSQL Database.

--------------------------------------------------------------------------------
3. 🔁 DATA FLOW TYPE A: HTTP API REQUEST (Postman / Flutter Client)
--------------------------------------------------------------------------------

When you request data (e.g., retrieving configuration or certificates):

   [Client Request] (e.g., GET http://localhost:8080/data/configuration/bootConfig)
          │
          ▼
   1. [Fastify Web Server] (apps/Server/src/citrineOSServer.ts)
          │  - Receives request.
          ▼
   2. [ApiAuthPlugin] (packages/core/src/util/authorization/ApiAuthPlugin.ts)
          │  - Intercepts request to validate the Bearer token.
          ▼
   3. [Data API Handler] (packages/core/src/modules/Configuration/src/module/DataApi.ts)
          │  - Receives the request and query/body parameters.
          ▼
   4. [Module Logic] (packages/core/src/modules/Configuration/src/module/module.ts)
          │  - Executes business logic, e.g. validates business rules.
          ▼
   5. [Sequelize Repository] (packages/core/src/dal/layers/sequelize/repository/Boot.ts)
          │  - Converts JavaScript logic to raw SQL commands.
          ▼
   6. [Sequelize Model] (packages/core/src/dal/layers/sequelize/model/Boot.ts)
          │  - Matches data types with database fields.
          ▼
   [PostgreSQL Database]

--------------------------------------------------------------------------------
4. 🔁 DATA FLOW TYPE B: OCPP CHARGER MESSAGE (WebSocket)
--------------------------------------------------------------------------------

When an EV Charger sends an OCPP action (e.g. Card Tapped to start charging):

   [EV Charger]
          │ (Sends OCPP payload, e.g., "StartTransaction" via WebSocket)
          ▼
   1. [WebsocketNetworkConnection] (packages/core/src/util/network/WebsocketNetworkConnection.ts)
          │  - Receives raw WebSocket package.
          ▼
   2. [OCPPValidator] (packages/core/src/util/ocpp/OCPPValidator.ts)
          │  - Validates payload structure against OCPP JSON schemas.
          ▼
   3. [MessageRouterImpl] (packages/core/src/util/router/MessageRouterImpl.ts)
          │  - Routes the payload to the respective handler.
          ▼
   4. [Module Message Handler] (packages/core/src/modules/Transactions/src/module/module.ts)
          │  - Processes the "StartTransaction" command.
          │  - Checks authorization status.
          ▼
   5. [Transactions Repository] (packages/core/src/dal/layers/sequelize/repository/Transaction.ts)
          │  - Saves the active transaction record in PostgreSQL database.
          ▼
   [PostgreSQL Database]

--------------------------------------------------------------------------------
5. 🛠️ EXAMPLES OF HOW TO MAKE CHANGES FOR A FRESHER
--------------------------------------------------------------------------------

* SCENARIO 1: You want to add a field (like "phoneNumber") to the Tenants table:
  1. Open Model: `packages/core/src/dal/layers/sequelize/model/Tenant.ts`
  2. Add `@Column` field mapping to Tenant class.
  3. Run database migrations to update PostgreSQL table.

* SCENARIO 2: You want to bypass Auth check for a custom route locally:
  1. Open Server start file: `apps/Server/src/citrineOSServer.ts`
  2. Locate `excludedRoutes` inside the `registerApiAuth` function.
  3. Add your route to the array list.

* SCENARIO 3: You want to modify what data is retrieved by default on Boot:
  1. Open Module Logic: `packages/core/src/modules/Configuration/src/module/module.ts`
  2. Locate `boot` or `onBootNotification` function and modify variables/attributes.
================================================================================
