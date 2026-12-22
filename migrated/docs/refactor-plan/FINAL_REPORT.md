# Phase 9 Refactor Execution — Final Report

**Branch:** `migration/nodejs-express`  
**Date:** 2026-12-22  
**Status:** Complete (All Phases 0–5 Passed Full Gate & CI Green)

---

## 1. Per-Phase Execution Summary

| Phase | Step | Commit | Key Outcome | Gate & CI |
|---|---|---|---|---|
| **0 (Prep)** | Re-baseline `phase8-ocpp-modules-parity.mjs` | `fc0a0ea` | Refund polling + Bug #1/#2/#3 fixed assertions | `112/112` parity pass |
| **0 (Prep)** | Fix `POST /data/ev/charger/:chargerId/clear-cache` | `06eb5c3` | Returns `ocppVersion`, `confirmation`, `400` offline | `168/168` + `part0-clear-cache.test.js` |
| **0 (Prep)** | Create `INTENTIONAL_DEVIATIONS.md` | `e8fe8f4` | Documents 7 OCPP fixes + intentional deviations | CI `50790956191` `success` |
| **1 (Brand Layer)** | Add `brandConfig.js` + byte-for-byte snapshot tests | `6241d2e` | Env-first + DB `SystemSettings` fallback with exact defaults | `171/171`, `112/112`, CI `50792227843` `success` |
| **2 (Brand Replace)** | Group 2.1: Invoices, PayU merchant, Email, Wallet, PDF | `4135a61` | Parameterized via `getBrandConfig()` | CI `50794028898` `success` |
| **2 (Brand Replace)** | Group 2.2: SMS, Auth, EV, Admin, Cron, Owner, Tech + `'JAKHAR' \| 'PLATFORM'` dual-read | `d824c21` | Neutralized strings; preserved DLT & DB enums | CI `50795584515` `success` |
| **2 (Brand Replace)** | Group 2.3: Rename `createJakharModels`, `jakharHooks`, `__jakharSocketIo`, `CitrineExpressServer` | `4d29b51` | Neutralized to `createAppModels`, `appHooks`, `__appSocketIo`, `EvCmsServer` | CI `50797115084` `success` |
| **2 (Brand Replace)** | Group 2.4: `core-ocpp` identifiers & `financialBridge.js` dual-read | `07a406a`, `ee4de48` | Completed code identifier de-branding | CI `50799522571` `success` |
| **2 (Brand Replace)** | `PHASE2_BRAND_SCAN_REPORT.md` | `b51d849` | `0` missed in `migrated/src/` | CI `50800896688` `success` |
| **3.1 (`common/`)** | Move 49 shared files into `src/common/` | `2d42d5a` | `assets`, `config`, `cron`, `db`, `docs`, `http`, `integrations`, `middleware`, `models`, `realtime`, `utils` | CI `50801740814` `success` |
| **3.2 (`crm/`)** | Add CRM char tests + move `crm` | `95bc196` | `src/crm/` | CI `50803107724` `success` |
| **3.3 (`station-screen/`)** | Move `station-screen` | `dfab851` | `src/station-screen/` | CI `50804419972` `success` |
| **3.4 (`technician/`)** | Move `technician` | `bead97a` | `src/technician/` | CI `50805990202` `success` |
| **3.5 (`station-owner/`)** | Move `station-owner` | `54b099d`, `0dedbd0` | `src/station-owner/` | CI `50847558943` `success` |
| **3.6 (`admin/`)** | Move `admin` (6 files) | `5b4cf89` | `src/admin/` | CI `50851559695` `success` |
| **3.7 (`superadmin/`)** | Move `superadmin` | `622afc4` | `src/superadmin/` | CI `50855257633` `success` |
| **3.8 (`payments/`)** | Move `payments` (10 files) | `d4a76c3` | `src/payments/` | CI `50973205165` `success` |
| **3.9 (`auth/`)** | Move `auth` (10 files) | `f86e4c9` | `src/auth/` | CI `50974712677` `success` |
| **3.10 (`ev-app/`)** | Move `ev-app` (11 files) | `f21c374` | `src/ev-app/` | CI `50976530437` `success` |
| **3.11 (`ocpp/`)** | Move `ocpp` (46 JS files + `schemas/`) | `aecac7a` | `src/ocpp/` | CI `50978770463` `success` |
| **4a (Env Naming)** | Neutral env-driven defaults (`ev_cms`, `ev_cms_user`, `ev-cms-server`) | `59b1356` | Local `.env` keeps working unchanged | CI `50980701043` `success` |
| **4b (Shims Removal)** | Remove 140 transition shims + update all imports | `2e90757` | Clean domain tree, zero legacy `src/services/` etc. | CI `50984236966` `success` |
| **5 (Docs & Final Gate)** | Update docs + final full gate + secret & `git ls-files` audit | *(HEAD)* | Docs aligned with domain layout | Verified below |

---

## 2. Intentionally Kept `Jakhar` / `jakhar` Occurrences

1. **Brand defaults (`src/common/config/brandConfig.js`):** Kept as `BRAND_DEFAULTS` fallback values so existing deployments without `BRAND_*` env overrides produce byte-for-byte identical invoices, emails, PDFs, QR payloads, and Swagger titles.
2. **DLT-registered SMS templates & sender ID (`brandConfig.js`, `.env.example` `SMS_SENDER_ID=JAKHAR`):** Preserved verbatim per DLT regulatory registration.
3. **DB column/enum values (`'JAKHAR'`, `'JAKHAR_COLLECTS'`):** Preserved in SQL queries and handled via dual-read (`['JAKHAR', 'PLATFORM']`) so existing production rows never break.
4. **Historical docs & CI/test parity fixtures (`docs/refactor-plan/*`, `tests/*.test.js`, `.github/workflows/ci.yml`):** Historical audit records and CI test env vars (`DB_NAME=jakhar_ev_new`) kept intact.
5. **Nginx site filename (`infra/nginx/jakhar-ev.conf`):** Kept to avoid breaking existing server symlink instructions (`infra-native.test.js`).

---

## 3. Items Requiring Manual Action at Cutover

1. **Real Hardware Charger Test:** Test OCPP 1.6, 2.0.1, and 2.1 connect/BootNotification/RemoteStart/MeterValues/StopTransaction on physical chargers.
2. **Mobile App & Portal Smoke Test:** Verify Android/iOS EV app (`/v1/auth`, `/data/ev/*`, PayU SDK, Live WS) and Admin/Owner/Technician portals against the refactored server.
3. **DLT / PayU Template Decisions:** Register neutral DLT SMS templates & PayU merchant display name before overriding `BRAND_NAME` / `SMS_SENDER_ID` in production `.env`.
4. **Real Database & RabbitMQ Rename at Cutover:** Provision `ev_cms` DB/user and `/ev_cms` RabbitMQ vhost (or keep `DB_NAME=jakhar_ev_new` in `.env` during initial cutover).
5. **Production Secrets & Deferred Security Flags:** Populate real `JWT_SECRET`, `OTP_HMAC_SECRET`, `AUTH_V1_OTP_PEPPER`, `PAYU_*_PROD`, and enable `SECURITY_REQUIRE_*` flags per `SECURITY_FLAGS.md`.
