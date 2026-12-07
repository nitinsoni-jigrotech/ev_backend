# Super Admin & Admin API Integration Plan

This plan addresses the massive requirement to synchronize the backend APIs with the complex UI dashboards for the EV Charging Platform. We will fix the data schemas for existing APIs (Section 2) and create the missing APIs (Section 3).

## Proposed Changes

### 1. Section 2: Fixing Existing APIs

We will update the existing endpoints in `packages/core/src/modules/Jakhar/src/module/DataApi.ts` and `AdminDataApi.ts` to return the detailed fields expected by the UI.

#### [MODIFY] `DataApi.ts` (Super Admin) & `AdminDataApi.ts` (Admin)
- **Users Data**: 
  - `getStationOwners`: Add `stationsCount` to the owner objects (aggregated from DB or realistically mocked if relation is pending).
  - `getAdmins`: Inject `systemPermissions: '40/40 access'` to admin user objects.
  - `getTechnicians`: Add `rating` (e.g. 4.8), `jobsAssigned`, and `jobsCompleted` to technician objects.
  - `getUsers` (Admin): Include `bookingsCount` and map the `Booking` model to the user response.
- **Dashboards (`/dashboard/stats`, `/dashboard/charts`)**:
  - Overhaul the response to include the 11+ metrics, pie chart distributions (City Usage), bar charts (Top Stations), and refund trend arrays needed to populate the UI.
- **Approvals (`/approvals`)**:
  - Enhance the generic list to return typed objects (`Refund`, `Wallet`, `Station`) so the UI tabs can segregate them properly.
- **Stations (`/stations`)**:
  - Include related `Chargers` data, total capacity, and proper naming structures instead of just location IDs.
- **System Settings (`/systemConfig`)**:
  - Create a nested schema structure reflecting the complex UI form for system settings (e.g., pricing margins, notification rules).

---

### 2. Section 3: Creating Missing APIs

We will expose the existing database models (`Booking`, `Refund`, `Settlement`, `Offer`, `SupportTicket`, etc.) through new Fastify endpoints using the `@AsDataEndpoint` decorator. 

#### [MODIFY] `DataApi.ts` & `AdminDataApi.ts` (Shared Routes)

**A. Operations endpoints**
- `GET /chargers` - Comprehensive Charger Management.
- `GET /sessions/live` - Live ongoing charging sessions.
- `GET /stations/faulted` - Stations with active faults/errors.
- `GET /stations/inactive` - Offline or disabled stations.
- `GET /bookings` - Centralized Bookings list.

**B. Finance & Engagements endpoints**
- `GET /finance/revenue` & `/finance/wallet` - Revenue and wallet ledger management.
- `GET /settlements` - Station owner payout settlements.
- `GET /refunds` - User refund requests.
- `GET /commission-rules` - Platform commission splits and rules.
- `GET /offers` - Promotional offers management.
- `GET /support-tickets` - End-user & owner support tickets.
- `GET /notifications` - Admin system notifications.

**C. Analytics & System endpoints**
- `GET /reports/:type` - Aggregated reports (Charging, Users, City).
- `GET /admin-requests` - Internal admin request center.
- `GET /master-db/:table` - Master database for UI dropdowns (Station Types, Vehicle Models).
- `GET /roles` - Roles & Permissions manager list.
- `GET /audit-logs` - System audit logs.

> [!NOTE]
> Since building highly complex multi-table SQL aggregations for purely UI-driven charts can block development, we will utilize a hybrid approach: **Direct DB queries where data exists**, and **robust, structure-perfect mock data** where the underlying relations aren't fully populated yet. This will immediately unblock your frontend UI without crashing it.

## User Review Required

> [!IMPORTANT]
> Because there are over 25 APIs to update/create, I will implement these in a single massive update across the `DataApi.ts` and `AdminDataApi.ts` files to unblock your UI as fast as possible. 
> 
> **Question**: Do you want me to mock the complex dashboard/chart statistics heavily so the UI looks beautiful immediately, or do you strictly want me to query the exact `Station` / `Booking` tables even if the database is currently empty (which might leave the UI looking blank)? I highly recommend the hybrid approach (Real lists + beautifully mocked analytics) to unblock UI testing.

Please approve this plan so I can begin generating and wiring the APIs!
