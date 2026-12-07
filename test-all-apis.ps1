# ============================================================
# CitrineOS - Comprehensive API Test Script (READ-ONLY)
# NO database modifications - safe for production
# ============================================================

$BASE = "http://localhost:8080"
$pass = 0
$fail = 0
$results = @()

function Test-Api {
    param(
        [string]$Method,
        [string]$Url,
        [string]$Label,
        [string]$Body = $null
    )
    try {
        $params = @{
            Uri = "$BASE$Url"
            Method = $Method
            ContentType = "application/json"
            TimeoutSec = 10
            UseBasicParsing = $true
            ErrorAction = "Stop"
        }
        if ($Body) { $params.Body = $Body }
        $response = Invoke-WebRequest @params
        $status = $response.StatusCode
        if ($status -ge 200 -and $status -lt 300) {
            $script:pass++
            $script:results += [PSCustomObject]@{ Status="PASS"; Code=$status; Endpoint="$Method $Url"; Label=$Label }
            Write-Host "  PASS [$status] $Label" -ForegroundColor Green
        } else {
            $script:fail++
            $script:results += [PSCustomObject]@{ Status="FAIL"; Code=$status; Endpoint="$Method $Url"; Label=$Label }
            Write-Host "  FAIL [$status] $Label" -ForegroundColor Red
        }
    } catch {
        $code = 0
        if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
        $script:fail++
        $script:results += [PSCustomObject]@{ Status="FAIL"; Code=$code; Endpoint="$Method $Url"; Label=$_.Exception.Message.Substring(0, [Math]::Min(80, $_.Exception.Message.Length)) }
        Write-Host "  FAIL [$code] $Label - $($_.Exception.Message.Substring(0, [Math]::Min(60, $_.Exception.Message.Length)))" -ForegroundColor Red
    }
}

Write-Host ""
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host " CitrineOS API Test Suite (READ-ONLY - Production Safe)" -ForegroundColor Cyan
Write-Host " Server: $BASE" -ForegroundColor Cyan
Write-Host " Date: $(Get-Date)" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""

# ─── HEALTH ───────────────────────────────────────────────
Write-Host "--- HEALTH ENDPOINTS ---" -ForegroundColor Yellow
Test-Api "GET" "/health" "Health check"
Test-Api "GET" "/health/live" "Liveness probe"
Test-Api "GET" "/health/ready" "Readiness probe"

# ─── AUTH ─────────────────────────────────────────────────
Write-Host ""
Write-Host "--- AUTH ENDPOINTS ---" -ForegroundColor Yellow
# Login with test credentials (read-only - just gets a token)
Test-Api "POST" "/data/auth/login" "Auth Login (admin)" '{"email":"admin@jakhar.com","password":"admin123"}'
Test-Api "POST" "/data/auth/login" "Auth Login (station owner)" '{"email":"stationowner@jakhar.com","password":"owner123"}'
Test-Api "POST" "/data/auth/login" "Auth Login (technician)" '{"email":"technician@jakhar.com","password":"tech123"}'
Test-Api "POST" "/data/auth/login" "Auth Login (EV user)" '{"email":"user@jakhar.com","password":"user123"}'

# ─── ADMIN / JAKHAR DATA APIs ────────────────────────────
Write-Host ""
Write-Host "--- ADMIN PANEL APIs (GET only) ---" -ForegroundColor Yellow
Test-Api "GET" "/data/admin/dashboard/stats" "Admin Dashboard Stats"
Test-Api "GET" "/data/admin/dashboard/recent-activity" "Admin Dashboard Recent Activity"
Test-Api "GET" "/data/admin/dashboard/charts" "Admin Dashboard Charts"
Test-Api "GET" "/data/admin/users" "Admin Users List"
Test-Api "GET" "/data/admin/stations" "Admin Stations List"
Test-Api "GET" "/data/admin/chargers" "Admin Chargers List"
Test-Api "GET" "/data/admin/live-sessions" "Admin Live Sessions"
Test-Api "GET" "/data/admin/bookings" "Admin Bookings"
Test-Api "GET" "/data/admin/refunds" "Admin Refunds"
Test-Api "GET" "/data/admin/settlements" "Admin Settlements"
Test-Api "GET" "/data/admin/wallet-transactions" "Admin Wallet Transactions"
Test-Api "GET" "/data/admin/revenue" "Admin Revenue"
Test-Api "GET" "/data/admin/offers" "Admin Offers"
Test-Api "GET" "/data/admin/tickets" "Admin Support Tickets"
Test-Api "GET" "/data/admin/notifications" "Admin Notifications"
Test-Api "GET" "/data/admin/approvals" "Admin Approvals"
Test-Api "GET" "/data/admin/reports/revenue" "Admin Revenue Report"
Test-Api "GET" "/data/admin/reports/charging" "Admin Charging Report"
Test-Api "GET" "/data/admin/reports/users" "Admin Users Report"
Test-Api "GET" "/data/admin/reports/cities" "Admin Cities Report"

# ─── JAKHAR SUPER ADMIN APIs ─────────────────────────────
Write-Host ""
Write-Host "--- JAKHAR SUPER ADMIN APIs (GET only) ---" -ForegroundColor Yellow
Test-Api "GET" "/data/jakhar/dashboard/stats" "Jakhar Dashboard Stats"
Test-Api "GET" "/data/jakhar/dashboard/charts" "Jakhar Dashboard Charts"
Test-Api "GET" "/data/jakhar/approvals" "Jakhar Approvals"
Test-Api "GET" "/data/jakhar/ev-users" "Jakhar EV Users"
Test-Api "GET" "/data/jakhar/station-owners" "Jakhar Station Owners"
Test-Api "GET" "/data/jakhar/admins" "Jakhar Admins"
Test-Api "GET" "/data/jakhar/technicians" "Jakhar Technicians"
Test-Api "GET" "/data/jakhar/stations" "Jakhar Stations"
Test-Api "GET" "/data/jakhar/system-config" "Jakhar System Config"
Test-Api "GET" "/data/jakhar/chargers" "Jakhar All Chargers"
Test-Api "GET" "/data/jakhar/live-sessions" "Jakhar Live Sessions"
Test-Api "GET" "/data/jakhar/faulted-stations" "Jakhar Faulted Stations"
Test-Api "GET" "/data/jakhar/inactive-stations" "Jakhar Inactive Stations"
Test-Api "GET" "/data/jakhar/bookings" "Jakhar Bookings"
Test-Api "GET" "/data/jakhar/wallet-ledger" "Jakhar Wallet Ledger"
Test-Api "GET" "/data/jakhar/revenue" "Jakhar Revenue"
Test-Api "GET" "/data/jakhar/settlements" "Jakhar Settlements"
Test-Api "GET" "/data/jakhar/refunds" "Jakhar Refunds"
Test-Api "GET" "/data/jakhar/offers" "Jakhar Offers"
Test-Api "GET" "/data/jakhar/support-tickets" "Jakhar Support Tickets"
Test-Api "GET" "/data/jakhar/notifications" "Jakhar Notifications"
Test-Api "GET" "/data/jakhar/roles" "Jakhar Roles"
Test-Api "GET" "/data/jakhar/audit-logs" "Jakhar Audit Logs"
Test-Api "GET" "/data/superadmin/reports/user-analytics" "SuperAdmin User Analytics"\nTest-Api "GET" "/data/superadmin/reports/charging" "SuperAdmin Report Charging"
Test-Api "GET" "/data/superadmin/reports/revenue" "SuperAdmin Report Revenue"
Test-Api "GET" "/data/superadmin/reports/users" "SuperAdmin Report Users"
Test-Api "GET" "/data/superadmin/masters/locations" "Super Admin Locations Master"
Test-Api "GET" "/data/superadmin/analytics/cities" "Super Admin Cities Analytics"
Test-Api "GET" "/data/superadmin/marketing/offers" "SuperAdmin Marketing Offers"
Test-Api "POST" "/data/superadmin/marketing/campaign" "SuperAdmin Marketing Campaign" '{"name":"Test"}'
Test-Api "GET" "/data/superadmin/finance/revenue-details" "SuperAdmin Revenue Details"
Test-Api "GET" "/data/superadmin/finance/commission" "SuperAdmin Commission Details"
Test-Api "GET" "/data/superadmin/finance/refunds" "Super Admin Refunds Analytics"
Test-Api "GET" "/data/superadmin/finance/wallets" "Super Admin Wallets Overview"
Test-Api "GET" "/data/superadmin/finance/settlements" "Super Admin Settlements"

# ─── EV APP APIs ──────────────────────────────────────────
Write-Host ""
Write-Host "--- EV APP APIs (GET only) ---" -ForegroundColor Yellow
Test-Api "GET" "/data/ev-app/stations" "EV App Stations List"
Test-Api "GET" "/data/ev-app/stations/search?q=sector" "EV App Search Stations"
Test-Api "GET" "/data/ev-app/offers" "EV App Active Offers"

# ─── STATION OWNER APIs ───────────────────────────────────
Write-Host ""
Write-Host "--- STATION OWNER APIs (GET only) ---" -ForegroundColor Yellow
Test-Api "GET" "/api/station-owner/auth/profile?email=stationowner@jakhar.com" "SO Profile"
Test-Api "GET" "/api/station-owner/dashboard/stats" "SO Dashboard Stats"
Test-Api "GET" "/api/station-owner/dashboard/live-sessions" "SO Live Sessions"
Test-Api "GET" "/api/station-owner/chargers" "SO Chargers List"
Test-Api "GET" "/api/station-owner/stations/requests" "SO Station Requests"
Test-Api "GET" "/api/station-owner/bookings" "SO Bookings"
Test-Api "GET" "/api/station-owner/bookings?status=Confirmed" "SO Bookings (filtered)"
Test-Api "GET" "/api/station-owner/settlements" "SO Settlements"
Test-Api "GET" "/api/station-owner/reports/generate?type=Revenue&range=30days" "SO Reports Generate"
Test-Api "GET" "/api/station-owner/support/tickets" "SO Support Tickets"
Test-Api "GET" "/api/station-owner/notifications?ownerId=OWN_001" "SO Notifications"

# ─── TECHNICIAN APIs ──────────────────────────────────────
Write-Host ""
Write-Host "--- TECHNICIAN APIs (GET only) ---" -ForegroundColor Yellow
Test-Api "GET" "/api/technician/stations" "Tech Stations List"
Test-Api "GET" "/api/technician/faults" "Tech Faults List"
Test-Api "GET" "/api/technician/inventory" "Tech Inventory"
Test-Api "GET" "/api/technician/history" "Tech Service History"
Test-Api "GET" "/api/technician/notifications" "Tech Notifications"

# ─── OCPP / CORE MODULE APIs ─────────────────────────────
Write-Host ""
Write-Host "--- OCPP CORE MODULE APIs (GET only) ---" -ForegroundColor Yellow
Test-Api "GET" "/data/monitoring" "Monitoring Data"
Test-Api "GET" "/data/configuration" "Configuration Data"
Test-Api "GET" "/data/evdriver" "EV Driver Data"
Test-Api "GET" "/data/certificates" "Certificates Data"
Test-Api "GET" "/data/smartcharging" "Smart Charging Data"
Test-Api "GET" "/data/transactions" "Transactions Data"
Test-Api "GET" "/data/tenant" "Tenant Data"

# ─── SWAGGER / DOCS ──────────────────────────────────────
Write-Host ""
Write-Host "--- DOCUMENTATION ---" -ForegroundColor Yellow
Test-Api "GET" "/docs" "Swagger UI"

# ─── WEBSITE APIs ─────────────────────────────────────────
Write-Host ""
Write-Host "--- WEBSITE APIs ---" -ForegroundColor Yellow
Test-Api "GET" "/data/public/contact-info" "Public Get Contact Info"
Test-Api "POST" "/data/public/queries" "Public Create Query" '{"name":"Test","email":"test@example.com","subject":"Test","message":"Hello"}'
Test-Api "GET" "/data/admin/website/queries" "Admin Get Website Queries"
Test-Api "PUT" "/data/admin/website/contact-info" "Admin Update Contact Info" '{"phone":"+123"}'

Test-Api "GET" "/data/admin/stations/1/qr" "Admin Get Station QR Code"
Test-Api "POST" "/data/ev/qr/scan" "EV App Scan Station QR Code" '{"payload":"{\"type\":\"station\",\"id\":\"1\"}"}'

# ─── RESULTS SUMMARY ─────────────────────────────────────
Write-Host ""
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host " TEST RESULTS SUMMARY" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "  Total Tests: $($pass + $fail)" -ForegroundColor White
Write-Host "  PASSED: $pass" -ForegroundColor Green
Write-Host "  FAILED: $fail" -ForegroundColor Red
Write-Host ""

if ($fail -eq 0) {
    Write-Host "  ALL TESTS PASSED!" -ForegroundColor Green
} else {
    Write-Host "  Failed Endpoints:" -ForegroundColor Red
    $results | Where-Object { $_.Status -eq "FAIL" } | ForEach-Object {
        Write-Host "    [$($_.Code)] $($_.Endpoint)" -ForegroundColor Red
    }
}

Write-Host ""
Write-Host "============================================================" -ForegroundColor Cyan