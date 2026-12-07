# CitrineOS + Jakhar EV Backend (Migrated Node.js ESM + Express 4 + pg)

Pure JavaScript (ESM) migration of the CitrineOS + Jakhar EV backend targeting native OS execution without Docker or ORMs.

## Prerequisites
- **Node.js**: >= 20 LTS (Node 24+ recommended for native `crypto.argon2` support)
- **PostgreSQL**: 16+ with **PostGIS** extension enabled
- **RabbitMQ**: 3.12+ (optional for degraded HTTP-only local runs; required for full OCPP broker dispatch)
- **Redis**: 7+ (optional; falls back to in-memory `MemoryCache` when omitted)
- **PM2** (for native daemon process management) & **Nginx** (for production reverse proxy)

## Architecture
- `src/config/`: Zod-validated bootstrap & system configuration, RBAC rules loader (`rbac-rules.json`)
- `src/db/`: Pooled `pg` query/transaction helpers, `pg_advisory_xact_lock`, deterministic SQL builder, startup auto-heal
- `src/models/`: `BaseRepository` and OCPP/Jakhar SQL repositories (`RepositoryStore`, `createJakharModels`)
- `src/middleware/`: Bot shield, path rewrites, strict JWT/session/RBAC guard, Multer uploads, `/data/ev/*` `GlobalResponse` wrapper, global error handler
- `src/services/`:
  - `core-ocpp/`: OCPP 1.6 / 2.0.1 / 2.1 modules, router, validators, cost calculator, transaction engine
  - `jakhar-auth/`: `/v1/auth` OTP/MPIN/Refresh core, legacy portal & EV auth
  - `jakhar-finance/`: GST/commission calculators, settlements, PayU & JigroPay gateways, HTML/PDF invoices
  - `jakhar-ev/`: Station discovery, geospatial search, booking concurrency/wallet guards, live charging, refunds, notifications
  - `jakhar-admin/`: SuperAdmin/Admin/CRM portals, cron automation, StationOwner & Technician portals, StationScreen kiosk API
- `src/routes/`: Modular Express routers covering all CitrineOS + Jakhar REST APIs
- `src/websockets/`: OCPP `ws` server (`WebsocketNetworkConnection`), Socket.IO namespaces (`/`, `/live-sessions`, `/overview`, `/station-screen`), EV Live Charging WS
- `src/app.js` & `src/server.js`: Express assembly, startup self-healing, graceful signal shutdown

## Setup (New Database Only)
1. Copy `.env.example` to `.env` and fill in `JWT_SECRET`, `DB_*`, payment keys, etc.
2. Create the fresh database (`jakhar_ev_new`) and apply consolidated schema + defaults:
   ```bash
   node infra/scripts/create-new-db.js
   ```
   *(The script refuses to target or modify the legacy `citrine` database.)*
3. Install dependencies and verify checks:
   ```bash
   npm install
   npm run lint
   npm test
   ```

## Running Natively
- **Direct / Dev:**
  ```bash
  npm start
  # or with auto-reload:
  npm run dev
  ```
- **Production with PM2:**
  ```bash
  pm2 start ecosystem.config.js --env production
  pm2 save
  ```
- **Nginx:** Copy `infra/nginx/jakhar-ev.conf` into `/etc/nginx/sites-available/`, update `server_name`, and reload Nginx.

## Parity Verification
Run `npm run test:parity` to verify behavioral contracts across the new codebase without modifying legacy state.
