# Phase 2 Brand Scan Report

**Date:** 2026-12-21  
**Branch:** `migration/nodejs-express`  
**Scope:** Scan of `migrated/src/` for `"Jakhar"`, `"jakhar"`, `"JAKHAR"`, `"Renozix"`, `"devcharge.in"`, `"JIGROTECH"`, and `"08AAHCJ"` after Phase 2 commits (`4135a61`, `d824c21`, `4d29b51`, `07a406a`).

---

## Summary

- **Missed occurrences in `migrated/src/`:** **0**
- **All remaining occurrences in `migrated/src/` (97 matches across 29 files)** are **intentionally kept** for one of four explicit architectural reasons below.

---

## Remaining Occurrences Grouped by Reason (Intentionally Kept)

| Group | Files (`count`) | Exact Reason Kept | Planned Action |
|---|---|---|---|
| **1. Centralized Parity Defaults (`brandConfig.js`)** | `src/config/brandConfig.js` (24) | Holds `BRAND_DEFAULTS` so unconfigured environments reproduce legacy output byte-for-byte (including DLT-locked SMS strings & GSTIN). | Keep as env defaults; override per deployment in `.env`. |
| **2. DB / Vhost / S3 Defaults (Phase 4 Env Naming)** | `src/config/bootstrapConfig.js` (3), `src/config/defaultConfig.js` (2), `src/utils/storage.js` (2) | Global rules forbid changing real DB/user/vhost defaults before Phase 4 (`Steps 6 & 7`). | Move to neutral env defaults in **Phase 4**. |
| **3. Immutable DB Enum Discriminators (`'JAKHAR'` / `'JAKHAR_COLLECTS'`)** | `src/db/autoHeal.js` (3), `AdminFinanceService.js`, `AdminStationsChargersService.js`, `financialUtils.js`, `financialBridge.js` | Live `jakhar_ev_new` stores `'JAKHAR'` / `'JAKHAR_COLLECTS'` on 19 stations and 52 users; dual-read `'JAKHAR' \| 'PLATFORM'` is active while preserving DB defaults. | Keep permanently for backward data compatibility. |
| **4. Folder Paths & Transition Aliases (Phases 3 & 4)** | `src/models/index.js`, `JakharModels.js`, `routes/*.js`, `services/core-ocpp/**`, `services/jakhar-*/**`, `websockets/*.js`, `invoiceTemplate.js`, `server.js` | Phase 2 cannot mix folder moves with logic/brand changes (`jakhar-admin/`, `jakhar-auth/`, `jakhar-ev/`, `jakhar-finance/`, `models/jakhar/`). Temporary aliases (`createJakharModels`, `registerJakharHooks`, `getJakharHooks`, `DEFAULT_JAKHAR_LOGO`, `__jakharSocketIo` fallback, `CitrineExpressServer`) keep tests passing until folders/shims are cleaned up. | Folders move in **Phase 3**; transition shims/aliases removed in **Phase 4**. |
| **5. Infra, Packaging & Docs (Phases 4 & 5)** | `package.json`, `ecosystem.config.js`, `infra/nginx/jakhar-ev.conf`, `infra/scripts/*`, `README.md`, `RUN_GUIDE.md`, `FINAL_REPORT.md`, `PROGRESS.md` | Outside `src/` brand replacement; governed by Phase 4 (env/PM2/DB naming) and Phase 5 (final docs). | Update in **Phase 4** and **Phase 5**. |

---

## Missed Occurrences

None (`0` missed in `migrated/src/`).
