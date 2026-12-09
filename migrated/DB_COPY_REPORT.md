# Database Exact Copy & Checksum Report

Generated: 2026-12-09T09:30:10.760Z
Source DB (read-only): `citrine` on `127.0.0.1:5432`
Target DB (fresh recreate): `jakhar_ev_new` on `127.0.0.1:5432`

## Summary
- **Total Public Tables Compared:** 116 (`0` mismatches)
- **Total Sequences Verified/Synced:** 53 (`0` mismatches)
- **Key Table Ordered MD5 Checksums Compared:** 17 (`0` mismatches)
- **Verification Status:** PASSED (EXACT MATCH)

## Key Tables Row Counts & Ordered MD5 Checksums

| Table | Old Count | New Count | Old MD5 | New MD5 | Status |
|---|---:|---:|---|---|---|
| `Users` | 49 | 49 | `bb7a72632bf978c12f162906ce934166` | `bb7a72632bf978c12f162906ce934166` | MATCH |
| `AuthIdentities` | 13 | 13 | `674f4ed90dcb34e4ae28dea6c135020d` | `674f4ed90dcb34e4ae28dea6c135020d` | MATCH |
| `AuthSessions` | 39 | 39 | `d888f56ba6e55a26485a74a593ab17d9` | `d888f56ba6e55a26485a74a593ab17d9` | MATCH |
| `AuthMpinCredentials` | 15 | 15 | `90322dd2fd00764f781afaa93134d703` | `90322dd2fd00764f781afaa93134d703` | MATCH |
| `Stations` | 19 | 19 | `23aea3efaf350a8c0106cec41cf1e001` | `23aea3efaf350a8c0106cec41cf1e001` | MATCH |
| `Chargers` | 15 | 15 | `ba0ad9aadf3fdc3426bed7ab05cb5663` | `ba0ad9aadf3fdc3426bed7ab05cb5663` | MATCH |
| `Bookings` | 504 | 504 | `30d26a3a472137f798cb66c65320404b` | `30d26a3a472137f798cb66c65320404b` | MATCH |
| `Payments` | 0 | 0 | `MISSING_TABLE` | `MISSING_TABLE` | MATCH |
| `WalletTransactions` | 1209 | 1209 | `f4f466be10df962f7399886d0d74bb58` | `f4f466be10df962f7399886d0d74bb58` | MATCH |
| `WalletTopUps` | 176 | 176 | `936d454d574fc8c74ec07800b884f78d` | `936d454d574fc8c74ec07800b884f78d` | MATCH |
| `Settlements` | 9 | 9 | `9ef7c62be3f619baddaf12348950ac62` | `9ef7c62be3f619baddaf12348950ac62` | MATCH |
| `Invoices` | 498 | 498 | `0f8fb798e9010316fa1a300483d215e4` | `0f8fb798e9010316fa1a300483d215e4` | MATCH |
| `Refunds` | 438 | 438 | `99f60ac3eb020859e674989b5b78c814` | `99f60ac3eb020859e674989b5b78c814` | MATCH |
| `Offers` | 0 | 0 | `ba2b45bdc11e2a4a6e86aab2ac693cbb` | `ba2b45bdc11e2a4a6e86aab2ac693cbb` | MATCH |
| `PaymentGatewayConfigs` | 2 | 2 | `1b183b3a8035401507bad92def744cae` | `1b183b3a8035401507bad92def744cae` | MATCH |
| `RoleConfigs` | 0 | 0 | `ba2b45bdc11e2a4a6e86aab2ac693cbb` | `ba2b45bdc11e2a4a6e86aab2ac693cbb` | MATCH |
| `AppVersionConfigs` | 1 | 1 | `b3d4f85fe255c8681253beffa9514863` | `b3d4f85fe255c8681253beffa9514863` | MATCH |

## All Public Table Row Counts

| Table | Old Count | New Count | Match |
|---|---:|---:|---|
| `AccountDeleteRequests` | 5 | 5 | MATCH |
| `ActivityLogs` | 50 | 50 | MATCH |
| `AppVersionConfigs` | 1 | 1 | MATCH |
| `ApprovalRequests` | 0 | 0 | MATCH |
| `AsyncJobStatuses` | 0 | 0 | MATCH |
| `AuthAuditEvents` | 308 | 308 | MATCH |
| `AuthChallenges` | 0 | 0 | MATCH |
| `AuthIdempotencyRecords` | 0 | 0 | MATCH |
| `AuthIdentities` | 13 | 13 | MATCH |
| `AuthMpinCredentials` | 15 | 15 | MATCH |
| `AuthRefreshTokens` | 89 | 89 | MATCH |
| `AuthSessions` | 39 | 39 | MATCH |
| `AuthSetupTokens` | 0 | 0 | MATCH |
| `Authorizations` | 406 | 406 | MATCH |
| `Bookings` | 504 | 504 | MATCH |
| `Boots` | 15 | 15 | MATCH |
| `Certificates` | 0 | 0 | MATCH |
| `ChangeConfigurations` | 0 | 0 | MATCH |
| `ChargerTypes` | 56 | 56 | MATCH |
| `Chargers` | 15 | 15 | MATCH |
| `ChargingNeeds` | 0 | 0 | MATCH |
| `ChargingProfiles` | 85 | 85 | MATCH |
| `ChargingSchedules` | 85 | 85 | MATCH |
| `ChargingStationNetworkProfiles` | 0 | 0 | MATCH |
| `ChargingStationSecurityInfos` | 0 | 0 | MATCH |
| `ChargingStationSequences` | 7 | 7 | MATCH |
| `ChargingStations` | 27 | 27 | MATCH |
| `CommissionHistories` | 0 | 0 | MATCH |
| `CommissionRules` | 0 | 0 | MATCH |
| `ComponentVariables` | 9 | 9 | MATCH |
| `Components` | 2 | 2 | MATCH |
| `CompositeSchedules` | 0 | 0 | MATCH |
| `ConnectorTypes` | 62 | 62 | MATCH |
| `Connectors` | 52 | 52 | MATCH |
| `CrmOnboardingRequests` | 0 | 0 | MATCH |
| `DeleteCertificateAttempts` | 0 | 0 | MATCH |
| `DocumentTypes` | 0 | 0 | MATCH |
| `EvNotifications` | 699 | 699 | MATCH |
| `EventData` | 0 | 0 | MATCH |
| `EvseTypes` | 4 | 4 | MATCH |
| `Evses` | 35 | 35 | MATCH |
| `Favourites` | 3 | 3 | MATCH |
| `GovernmentEnergyRates` | 0 | 0 | MATCH |
| `InstallCertificateAttempts` | 0 | 0 | MATCH |
| `InstalledCertificates` | 0 | 0 | MATCH |
| `Invoices` | 498 | 498 | MATCH |
| `LatestStatusNotifications` | 51 | 51 | MATCH |
| `LocalListAuthorizations` | 0 | 0 | MATCH |
| `LocalListVersionAuthorizations` | 0 | 0 | MATCH |
| `LocalListVersions` | 0 | 0 | MATCH |
| `LocationMasters` | 0 | 0 | MATCH |
| `Locations` | 17 | 17 | MATCH |
| `LoginSessions` | 157 | 157 | MATCH |
| `MessageInfos` | 0 | 0 | MATCH |
| `MeterValues` | 4310 | 4310 | MATCH |
| `NotificationTemplates` | 0 | 0 | MATCH |
| `Notifications` | 0 | 0 | MATCH |
| `OCPPMessages` | 29435 | 29435 | MATCH |
| `OfferCategories` | 0 | 0 | MATCH |
| `Offers` | 0 | 0 | MATCH |
| `OtpVerifications` | 48 | 48 | MATCH |
| `PaymentGatewayConfigs` | 2 | 2 | MATCH |
| `Ratings` | 107 | 107 | MATCH |
| `Refunds` | 438 | 438 | MATCH |
| `Reservations` | 0 | 0 | MATCH |
| `RoleConfigs` | 0 | 0 | MATCH |
| `Roles` | 5 | 5 | MATCH |
| `SalesTariffs` | 0 | 0 | MATCH |
| `SavedCards` | 0 | 0 | MATCH |
| `SecurityEvents` | 0 | 0 | MATCH |
| `SendLocalListAuthorizations` | 0 | 0 | MATCH |
| `SendLocalLists` | 0 | 0 | MATCH |
| `SequelizeMeta` | 138 | 138 | MATCH |
| `ServerNetworkProfiles` | 4 | 4 | MATCH |
| `SetNetworkProfiles` | 0 | 0 | MATCH |
| `Settlements` | 9 | 9 | MATCH |
| `StartTransactions` | 421 | 421 | MATCH |
| `StationExpenses` | 0 | 0 | MATCH |
| `StationOwnerChargerRequests` | 0 | 0 | MATCH |
| `StationOwnerDismissedNotifications` | 39 | 39 | MATCH |
| `StationOwnerMaintenanceRequests` | 0 | 0 | MATCH |
| `StationOwnerRequests` | 0 | 0 | MATCH |
| `StationSettings` | 0 | 0 | MATCH |
| `Stations` | 19 | 19 | MATCH |
| `StatusNotifications` | 3016 | 3016 | MATCH |
| `StopTransactions` | 388 | 388 | MATCH |
| `Subscriptions` | 0 | 0 | MATCH |
| `SupportCategories` | 0 | 0 | MATCH |
| `SupportTickets` | 9 | 9 | MATCH |
| `Tariffs` | 0 | 0 | MATCH |
| `TechnicianFaults` | 2 | 2 | MATCH |
| `TechnicianInspectionChecklists` | 0 | 0 | MATCH |
| `TechnicianInventoryParts` | 5 | 5 | MATCH |
| `TechnicianInventoryRequests` | 0 | 0 | MATCH |
| `TechnicianInventoryUsages` | 0 | 0 | MATCH |
| `TechnicianServiceReports` | 1 | 1 | MATCH |
| `TenantPartners` | 0 | 0 | MATCH |
| `Tenants` | 1 | 1 | MATCH |
| `TransactionEvents` | 2 | 2 | MATCH |
| `Transactions` | 423 | 423 | MATCH |
| `Users` | 49 | 49 | MATCH |
| `VariableAttributes` | 18 | 18 | MATCH |
| `VariableCharacteristics` | 0 | 0 | MATCH |
| `VariableMonitoringStatuses` | 0 | 0 | MATCH |
| `VariableMonitorings` | 0 | 0 | MATCH |
| `VariableStatuses` | 0 | 0 | MATCH |
| `Variables` | 6 | 6 | MATCH |
| `VehicleBrands` | 0 | 0 | MATCH |
| `VehicleModels` | 0 | 0 | MATCH |
| `Vehicles` | 26 | 26 | MATCH |
| `WalletTopUps` | 176 | 176 | MATCH |
| `WalletTransactions` | 1209 | 1209 | MATCH |
| `WebsiteBlogs` | 0 | 0 | MATCH |
| `WebsiteContactInfo` | 1 | 1 | MATCH |
| `WebsiteQueries` | 0 | 0 | MATCH |
| `orphaned_telemetry` | 54 | 54 | MATCH |

## Sequences

| Sequence | Old Value | New Value | Match |
|---|---|---|---|
| `ActivityLogs_id_seq` | `215 (called=true)` | `215 (called=true)` | MATCH |
| `Authorizations_id_seq` | `517 (called=true)` | `517 (called=true)` | MATCH |
| `Certificates_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `ChangeConfigurations_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `ChargingNeeds_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `ChargingProfiles_databaseId_seq` | `85 (called=true)` | `85 (called=true)` | MATCH |
| `ChargingSchedules_databaseId_seq` | `93 (called=true)` | `93 (called=true)` | MATCH |
| `ChargingStationSecurityInfos_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `ChargingStationSequences_id_seq` | `7 (called=true)` | `7 (called=true)` | MATCH |
| `ChargingStations_id_seq` | `29 (called=true)` | `29 (called=true)` | MATCH |
| `Components_id_seq` | `3 (called=true)` | `3 (called=true)` | MATCH |
| `CompositeSchedules_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `Connectors_id_seq` | `75 (called=true)` | `75 (called=true)` | MATCH |
| `DeleteCertificateAttempts_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `EventData_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `EvseTypes_databaseId_seq` | `4 (called=true)` | `4 (called=true)` | MATCH |
| `Evses_id_seq` | `40 (called=true)` | `40 (called=true)` | MATCH |
| `InstallCertificateAttempts_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `InstalledCertificates_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `LatestStatusNotifications_id_seq` | `3014 (called=true)` | `3014 (called=true)` | MATCH |
| `LocalListAuthorizations_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `LocalListVersions_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `Locations_id_seq` | `17 (called=true)` | `17 (called=true)` | MATCH |
| `MessageInfos_databaseId_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `MeterValues_id_seq` | `4310 (called=true)` | `4310 (called=true)` | MATCH |
| `OCPPMessages_id_seq` | `29498 (called=true)` | `29498 (called=true)` | MATCH |
| `Reservations_databaseId_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `SalesTariffs_databaseId_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `SecurityEvents_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `SendLocalLists_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `SetNetworkProfiles_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `StartTransactions_id_seq` | `421 (called=true)` | `421 (called=true)` | MATCH |
| `StationOwnerChargerRequests_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `StationOwnerMaintenanceRequests_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `StationOwnerRequests_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `StatusNotifications_id_seq` | `3016 (called=true)` | `3016 (called=true)` | MATCH |
| `StopTransactions_id_seq` | `389 (called=true)` | `389 (called=true)` | MATCH |
| `Subscriptions_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `Tariffs_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `TechnicianInspectionChecklists_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `TechnicianInventoryParts_id_seq` | `5 (called=true)` | `5 (called=true)` | MATCH |
| `TechnicianInventoryRequests_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `TechnicianInventoryUsages_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `TenantPartners_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `Tenants_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `TransactionEvents_id_seq` | `4 (called=true)` | `4 (called=true)` | MATCH |
| `Transactions_id_seq` | `423 (called=true)` | `423 (called=true)` | MATCH |
| `VariableAttributes_id_seq` | `18 (called=true)` | `18 (called=true)` | MATCH |
| `VariableCharacteristics_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `VariableMonitoringStatuses_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `VariableMonitorings_databaseId_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `VariableStatuses_id_seq` | `1 (called=false)` | `1 (called=false)` | MATCH |
| `Variables_id_seq` | `8 (called=true)` | `8 (called=true)` | MATCH |
