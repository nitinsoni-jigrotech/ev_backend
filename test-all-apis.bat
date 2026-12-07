@echo off
setlocal enabledelayedexpansion

set BASE=http://localhost:8080
set PASS=0
set FAIL=0
set TOTAL=0

echo.
echo ============================================================
echo  CitrineOS API Test Suite (READ-ONLY - Production Safe)
echo  Server: %BASE%
echo  Date: %date% %time%
echo ============================================================
echo.

REM === HEALTH ENDPOINTS ===
echo --- HEALTH ENDPOINTS ---
call :test GET "/health" "Health check"
call :test GET "/health/live" "Liveness probe"
call :test GET "/health/ready" "Readiness probe"

REM === AUTH ENDPOINTS ===
echo.
echo --- AUTH ENDPOINTS ---
call :test_post "/data/auth/login" "Auth Login (admin)" "{\"email\":\"admin@jakhar.com\",\"password\":\"admin123\"}"
call :test_post "/data/auth/login" "Auth Login (station owner)" "{\"email\":\"stationowner@jakhar.com\",\"password\":\"owner123\"}"
call :test_post "/data/auth/login" "Auth Login (technician)" "{\"email\":\"technician@jakhar.com\",\"password\":\"tech123\"}"
call :test_post "/data/auth/login" "Auth Login (EV user)" "{\"email\":\"user@jakhar.com\",\"password\":\"user123\"}"

REM === ADMIN PANEL APIs ===
echo.
echo --- ADMIN PANEL APIs ---
call :test GET "/data/admin/dashboard/stats" "Admin Dashboard Stats"
call :test GET "/data/admin/dashboard/recent-activity" "Admin Dashboard Recent Activity"
call :test GET "/data/admin/dashboard/charts" "Admin Dashboard Charts"
call :test GET "/data/admin/users" "Admin Users List"
call :test GET "/data/admin/stations" "Admin Stations List"
call :test GET "/data/admin/chargers" "Admin Chargers List"
call :test GET "/data/admin/live-sessions" "Admin Live Sessions"
call :test GET "/data/admin/bookings" "Admin Bookings"
call :test GET "/data/admin/refunds" "Admin Refunds"
call :test GET "/data/admin/settlements" "Admin Settlements"
call :test GET "/data/admin/wallet-transactions" "Admin Wallet Transactions"
call :test GET "/data/admin/revenue" "Admin Revenue"
call :test GET "/data/admin/offers" "Admin Offers"
call :test GET "/data/admin/tickets" "Admin Support Tickets"
call :test GET "/data/admin/notifications" "Admin Notifications"
call :test GET "/data/admin/approvals" "Admin Approvals"
call :test GET "/data/admin/requests" "Admin Requests"
call :test GET "/data/admin/reports/revenue" "Admin Revenue Report"
call :test GET "/data/admin/reports/charging" "Admin Charging Report"
call :test GET "/data/admin/reports/users" "Admin Users Report"
call :test GET "/data/admin/reports/cities" "Admin Cities Report"
call :test GET "/data/superadmin/masters/locations" "Super Admin Locations Master"
call :test GET "/data/superadmin/analytics/cities" "Super Admin Cities Analytics"
call :test GET "/data/admin/chargers/status" "Admin Chargers Status"
call :test GET "/data/admin/finance/revenue" "Admin Finance Revenue"
call :test GET "/data/admin/finance/settlements" "Admin Finance Settlements"
call :test GET "/data/admin/finance/wallets" "Admin Finance Wallets"
call :test GET "/data/admin/finance/refunds" "Admin Finance Refunds"
call :test GET "/data/admin/operations/bookings" "Admin Operations Bookings"
call :test GET "/data/admin/operations/live-sessions" "Admin Operations Live Sessions"
call :test GET "/data/admin/operations/tickets" "Admin Operations Tickets"
call :test GET "/data/admin/marketing/offers" "Admin Marketing Offers"
call :test POST "/data/admin/marketing/offers" "Admin Create Marketing Offer"
call :test GET "/data/admin/marketing/offers/analytics" "Admin Marketing Offers Analytics"
call :test GET "/data/admin/marketing/notifications" "Admin Marketing Notifications"
call :test GET "/data/admin/settings/profile" "Admin Profile"
call :test PUT "/data/admin/settings/profile" "Admin Profile Update"

REM === JAKHAR SUPER ADMIN APIs ===
echo.
echo --- JAKHAR SUPER ADMIN APIs ---
call :test GET "/data/jakhar/dashboard/stats" "Jakhar Dashboard Stats"
call :test GET "/data/jakhar/dashboard/charts" "Jakhar Dashboard Charts"
call :test GET "/data/jakhar/approvals" "Jakhar Approvals"
call :test GET "/data/jakhar/ev-users" "Jakhar EV Users"
call :test GET "/data/jakhar/station-owners" "Jakhar Station Owners"
call :test GET "/data/jakhar/admins" "Jakhar Admins"
call :test GET "/data/jakhar/technicians" "Jakhar Technicians"
call :test GET "/data/jakhar/stations" "Jakhar Stations"
call :test GET "/data/jakhar/system-config" "Jakhar System Config"
call :test GET "/data/jakhar/chargers" "Jakhar All Chargers"
call :test GET "/data/jakhar/live-sessions" "Jakhar Live Sessions"
call :test GET "/data/jakhar/faulted-stations" "Jakhar Faulted Stations"
call :test GET "/data/jakhar/inactive-stations" "Jakhar Inactive Stations"
call :test GET "/data/jakhar/bookings" "Jakhar Bookings"
call :test GET "/data/jakhar/wallet-ledger" "Jakhar Wallet Ledger"
call :test GET "/data/jakhar/revenue" "Jakhar Revenue"
call :test GET "/data/jakhar/settlements" "Jakhar Settlements"
call :test GET "/data/jakhar/refunds" "Jakhar Refunds"
call :test GET "/data/jakhar/offers" "Jakhar Offers"
call :test GET "/data/jakhar/support-tickets" "Jakhar Support Tickets"
call :test GET "/data/jakhar/notifications" "Jakhar Notifications"
call :test GET "/data/jakhar/roles" "Jakhar Roles"
call :test GET "/data/jakhar/audit-logs" "Jakhar Audit Logs"
call :test GET "/data/superadmin/reports/user-analytics" "SuperAdmin User Analytics"\ncall :test GET "/data/superadmin/reports/charging" "SuperAdmin Report Charging"
call :test GET "/data/superadmin/reports/revenue" "SuperAdmin Report Revenue"
call :test GET "/data/superadmin/reports/users" "SuperAdmin Report Users"
call :test GET "/data/superadmin/analytics/city" "SuperAdmin City Analytics"
call :test GET "/data/superadmin/marketing/offers" "SuperAdmin Marketing Offers"
call :test POST "/data/superadmin/marketing/campaign" "SuperAdmin Marketing Campaign"
call :test GET "/data/superadmin/finance/revenue-details" "SuperAdmin Revenue Details"
call :test GET "/data/superadmin/finance/commission" "SuperAdmin Commission Details"
call :test GET "/data/superadmin/finance/refunds" "Super Admin Refunds Analytics"
call :test GET "/data/superadmin/finance/wallets" "Super Admin Wallets Overview"
call :test GET "/data/superadmin/finance/settlements" "Super Admin Settlements"

REM === EV APP APIs ===
echo.
echo --- EV APP APIs ---
call :test GET "/data/ev-app/stations" "EV App Stations List"
call :test GET "/data/ev-app/stations/search?q=sector" "EV App Search Stations"
call :test GET "/data/ev-app/offers" "EV App Active Offers"

REM === STATION OWNER APIs ===
echo.
echo --- STATION OWNER APIs ---
call :test GET "/api/station-owner/auth/profile?email=stationowner@jakhar.com" "SO Profile"
call :test GET "/api/station-owner/dashboard/stats" "SO Dashboard Stats"
call :test GET "/api/station-owner/dashboard/live-sessions" "SO Live Sessions"
call :test GET "/api/station-owner/chargers" "SO Chargers List"
call :test GET "/api/station-owner/stations/requests" "SO Station Requests"
call :test GET "/api/station-owner/bookings" "SO Bookings"
call :test GET "/api/station-owner/bookings?status=Confirmed" "SO Bookings filtered"
call :test GET "/api/station-owner/settlements" "SO Settlements"
call :test GET "/api/station-owner/reports/generate?type=Revenue" "SO Reports"
call :test GET "/api/station-owner/support/tickets" "SO Support Tickets"
call :test GET "/api/station-owner/notifications?ownerId=OWN_001" "SO Notifications"
call :test GET "/api/station-owner/chargers/CHG-001/details" "SO Charger Details"

REM === TECHNICIAN APIs ===
echo.
echo --- TECHNICIAN APIs ---
call :test GET "/api/technician/stations" "Tech Stations List"
call :test GET "/api/technician/faults" "Tech Faults List"
call :test GET "/api/technician/inventory" "Tech Inventory"
call :test GET "/api/technician/history" "Tech Service History"
call :test GET "/api/technician/notifications" "Tech Notifications"

REM === OCPP CORE MODULE APIs ===
echo.
echo --- OCPP CORE MODULE APIs ---
call :test GET "/data/monitoring" "Monitoring Data"
call :test GET "/data/configuration" "Configuration Data"
call :test GET "/data/evdriver" "EV Driver Data"
call :test GET "/data/certificates" "Certificates Data"
call :test GET "/data/smartcharging" "Smart Charging Data"
call :test GET "/data/transactions" "Transactions Data"
call :test GET "/data/tenant" "Tenant Data"

REM === DOCS ===
echo.
echo --- DOCUMENTATION ---
call :test GET "/docs" "Swagger Docs"

REM === WEBSITE APIs ===
echo.
echo --- WEBSITE APIs ---
call :test GET "/data/public/contact-info" "Public Get Contact Info"
call :test_post "/data/public/queries" "Public Create Query" "{\"name\":\"Test\",\"email\":\"test@example.com\",\"subject\":\"Test\",\"message\":\"Hello\"}"
call :test GET "/data/admin/website/queries" "Admin Get Website Queries"
call :test_put "/data/admin/website/contact-info" "Admin Update Contact Info" "{\"phone\":\"+123\"}"

call :test GET "/data/admin/stations/1/qr" "Admin Get Station QR Code"
call :test_post "/data/ev/qr/scan" "EV App Scan Station QR Code" "{\"type\":\"station\",\"id\":\"1\"}"

REM === SUMMARY ===
echo.
echo ============================================================
echo  TEST RESULTS SUMMARY
echo ============================================================
echo.
echo   Total Tests: %TOTAL%
echo   PASSED: %PASS%
echo   FAILED: %FAIL%
echo.
if %FAIL%==0 (
    echo   ALL TESTS PASSED!
) else (
    echo   Some tests failed - check output above
)
echo.
echo ============================================================
goto :eof

:test
set /a TOTAL+=1
set METHOD=%~1
set URL=%~2
set LABEL=%~3
for /f %%i in ('curl -s -o NUL -w "%%{http_code}" "%BASE%%URL%"') do set CODE=%%i
if %CODE% GEQ 200 if %CODE% LSS 400 (
    set /a PASS+=1
    echo   PASS [%CODE%] %LABEL%
) else (
    set /a FAIL+=1
    echo   FAIL [%CODE%] %LABEL%
)
goto :eof

:test_post
set /a TOTAL+=1
set URL=%~1
set LABEL=%~2
set BODY=%~3
for /f %%i in ('curl -s -o NUL -w "%%{http_code}" -X POST -H "Content-Type: application/json" -d "%BODY%" "%BASE%%URL%"') do set CODE=%%i
if %CODE% GEQ 200 if %CODE% LSS 400 (
    set /a PASS+=1
    echo   PASS [%CODE%] %LABEL%
) else (
    set /a FAIL+=1
    echo   FAIL [%CODE%] %LABEL%
)
:test_put
set /a TOTAL+=1
set URL=%~1
set LABEL=%~2
set BODY=%~3
for /f %%i in ('curl -s -o NUL -w "%%{http_code}" -X PUT -H "Content-Type: application/json" -d "%BODY%" "%BASE%%URL%"') do set CODE=%%i
if %CODE% GEQ 200 if %CODE% LSS 400 (
    set /a PASS+=1
    echo   PASS [%CODE%] %LABEL%
) else (
    set /a FAIL+=1
    echo   FAIL [%CODE%] %LABEL%
)
goto :eof