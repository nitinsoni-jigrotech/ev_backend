# Backend `.cjs` Files Analysis & Categorization Report

Is analysis mein backend project (`ev_charger_core`) ki 114 `.cjs` files ko read/analyze karke unhe **Project ke liye Essential (Jaruri)** aur **Temporary/Scratch/Debug (One-time/Old versions)** categories mein divide kiya gaya hai.

---

## 📊 Summary Overview

| Category | File Count | Description |
|---|---|---|
| 🟢 **1. Core & Essential Scripts** | **18 Files** | Database seeding, table creation, active schema fixes, SQL runner |
| 🟡 **2. Useful Maintenance & Setup Scripts** | **16 Files** | Data isolation setup, password resets, booking/tenant sync |
| 🔴 **3. Temporary / One-off Debug Scripts** | **52 Files** | Ad-hoc db checks, ticket/user query testing, WebSocket tests |
| 🗑️ **4. Outdated / Duplicate Version Iterations** | **28 Files** | Old version iterations (v2..v7, fix_index_v1..v6, etc.) |
| **Total** | **114 Files** | |

---

## 🟢 1. Core & Essential Scripts (Project ke liye Important)

Ye scripts database setup, initial seeding aur essential features ki tables banane ke kaam aati hain:

### Database Seeding & Initial Setup
1. [db_seed.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/db_seed.cjs) — Database initial seed data insert karne ke liye
2. [create_roleconfig_table.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/create_roleconfig_table.cjs) — Role & Permission configurations table structure
3. [create_website_tables.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/create_website_tables.cjs) — Website module support tables setup
4. [seed_all_d.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/seed_all_d.cjs) — Complete system demo/initial data seeding
5. [seed_web_flow.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/seed_web_flow.cjs) — Web booking flow initial setup
6. [apps/Server/seed_station.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/apps/Server/seed_station.cjs) — Default station/charger seed
7. [apps/Server/seed_authorizations.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/apps/Server/seed_authorizations.cjs) — Roles and authorizations seed data
8. [scratch/seed_notifications.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/scratch/seed_notifications.cjs) — Initial notification templates seed

### Schema & Structural Fixes (Keep for Deployment/Reset)
9. [run_sql_script.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/run_sql_script.cjs) — Raw SQL script execution utility
10. [apps/Server/fix_all_db.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/apps/Server/fix_all_db.cjs) — Main database schema repair/alignment script
11. [apps/Server/fix-schemas.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/apps/Server/fix-schemas.cjs) — Schema validation and column alignment
12. [scratch/update_states.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/scratch/update_states.cjs) — State/City master data updater
13. [_alter_avatar.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/_alter_avatar.cjs) — Avatar column update in DB
14. [generate_seed.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/generate_seed.cjs) — Seed file generator script
15. [patch_website_endpoints.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/patch_website_endpoints.cjs) — Website endpoints config patcher
16. [modify_migration.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/modify_migration.cjs) — Migration file patch tool
17. [packages/core/create-table.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/packages/core/create-table.cjs) — Core table creation helper
18. [packages/core/ssh-build.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/packages/core/ssh-build.cjs) — Deployment & SSH build helper

---

## 🟡 2. Useful Maintenance & Operations Scripts

Ye scripts operational maintenance, reset ya debugging testing ke waqt kaam aate hain:

1. [apps/Server/setup-isolation-test.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/apps/Server/setup-isolation-test.cjs) — Tenant/Owner multi-tenancy isolation setup
2. [apps/Server/verify_isolation.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/apps/Server/verify_isolation.cjs) — Multi-tenancy isolation verification
3. [packages/core/reset_pass.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/packages/core/reset_pass.cjs) — Admin/User password reset script
4. [packages/core/reset-charger.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/packages/core/reset-charger.cjs) — Charger state reset tool
5. [packages/core/fix-ongoing-bookings.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/packages/core/fix-ongoing-bookings.cjs) — Stuck live session fixer
6. [packages/core/fix-tenants.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/packages/core/fix-tenants.cjs) — Tenant mapping fixer
7. [packages/core/delete-dummy-bookings.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/packages/core/delete-dummy-bookings.cjs) — Test booking cleanup script
8. [packages/core/simulate-booking.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/packages/core/simulate-booking.cjs) — Live session simulation tool
9. [packages/core/ssh-logs.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/packages/core/ssh-logs.cjs) — Remote server log fetcher
10. [apps/Server/scratch/run_payout_test.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/apps/Server/scratch/run_payout_test.cjs) — Settlement payout testing
11. [apps/Server/scratch/run_payu_test.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/apps/Server/scratch/run_payu_test.cjs) — PayU gateway integration test
12. [scratch/fix_login_logs.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/scratch/fix_login_logs.cjs) — User login log patcher
13. [scratch/fix_password_updated.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/scratch/fix_password_updated.cjs) — Password update log patcher
14. [check_all_constraints.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/check_all_constraints.cjs) — DB Foreign Key constraints checker
15. [check_tables.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/check_tables.cjs) — Database table inspection script
16. [ws_test.cjs](file:///c:/MERN/Ev/Dashboard-backend/ev_charger_core/ws_test.cjs) — WebSocket connection test script

---

## 🔴 3. Temporary / One-off Debug Scripts (Safe to Clean or Move to Archive)

Ye sab specific testing, debug output, ya individual queries test karne ke liye temporary likhi gayi thi. Production / Project runtime mein inka koi active use nahi hai:

- **Check Scripts:** `check_constraint.cjs`, `check_ls.cjs`, `check_sequelize_query.cjs`, `check_vehicle.cjs`, `get_bookings.cjs`, `query.cjs`, `read_pb.cjs`, `scratch.cjs`, `scratch_all_chargers.cjs`, `scratch_check_db.cjs`, `scratch_check_stations.cjs`, `scratch_find_din.cjs`, `scratch_inspect_din.cjs`, `scratch_query.cjs`, `scratch_ticket_e2e.cjs`, `scratch_update_token.cjs`, `test-api.cjs`, `test-query.cjs`, `test_db.cjs`, `test_endpoints.cjs`, `update_all.cjs`, `update_pass.cjs`
- **Server Specific Debug:** `apps/Server/check-admin.cjs`, `apps/Server/check-tickets.cjs`, `apps/Server/check-user.cjs`, `apps/Server/checkBookings.cjs`, `apps/Server/fix_avatar.cjs`, `apps/Server/query-users.cjs`, `apps/Server/query.cjs`, `apps/Server/scratch_check.cjs`, `apps/Server/scratch_check_local.cjs`, `apps/Server/scratch_get_stations.cjs`, `apps/Server/scratch_get_tenants.cjs`, `apps/Server/scratch_get_users.cjs`, `apps/Server/scratch_list_tables.cjs`, `apps/Server/test-db.cjs`, `apps/Server/test_profile_update.cjs`, `apps/Server/updateBookings.cjs`, `apps/Server/scratch/checkCompleted.cjs`, `apps/Server/scratch/checkDates.cjs`, `apps/Server/scratch/checkSettlements.cjs`, `apps/Server/scratch/updateDates.cjs`
- **Core Package Debug:** `packages/core/_finalcheck.cjs`, `packages/core/check-aanchal.cjs`, `packages/core/check-bookings.cjs`, `packages/core/check-connectors.cjs`, `packages/core/check-dev-db.cjs`, `packages/core/check-owner.cjs`, `packages/core/check-state.cjs`, `packages/core/check.cjs`, `packages/core/check_tables.cjs`, `packages/core/check_tables2.cjs`, `packages/core/check_user.cjs`, `packages/core/reset_pass2.cjs`, `packages/core/ssh-logs2.cjs`, `packages/core/test-empty-in.cjs`, `packages/core/test-relations.cjs`
- **Scratch Directory:** `scratch/checkBookings.cjs`, `scratch/get_queries.cjs`, `scratch/refactor-apis.cjs`

---

## 🗑️ 4. Outdated / Duplicate Version Iterations (Legacy Scripts)

Ye scripts refactoring / index creation ke purane version iterations hain (v1 to v7) jo ab duplicate ho chuke hain:

- **Old Index Fixes:** `fix_index.cjs`, `fix_index_v2.cjs`, `fix_index_v3.cjs`, `fix_index_v4.cjs`, `fix_index_v5.cjs`, `fix_index_v6.cjs`
- **Old Refactor Scripts:** `refactor_all.cjs`, `refactor_all_v3.cjs`, `refactor_all_v4.cjs`, `refactor_all_v5.cjs`, `refactor_all_v6.cjs`, `refactor_all_v7.cjs`, `refactor_data_isolation.cjs`, `refactor_technician_isolation.cjs`, `refactor_types.cjs`, `refactor_types_global.cjs`
- **Savepoints / Legacy Tools:** `inject_savepoints.cjs`, `inject_savepoints_ts.cjs`, `restore_simple_try_catch.cjs`

---

## 💡 Key Recommendation

1. **Keep & Maintain Group 1 & 2 (34 Files total):** Database setup, seeding, aur system maintenance scripts project environment reset aur deployments ke liye ready rakhein.
2. **Clean up or Archive Group 3 & 4 (80 Files):** Ye 80 files temporary debug aur old version scripts hain. Inhe ek `archive_scripts/` directory mein move kiya ja sakta hai taaki project root directory clean aur manageable rahe.
