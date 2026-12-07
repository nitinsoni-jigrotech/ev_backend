$BASE = "http://localhost:8080"
$pass = 0
$fail = 0
$results = @()

function Test-Api {
    param($label, $method, $url, $body = $null)
    try {
        $params = @{ Uri = $url; Method = $method; ContentType = "application/json"; ErrorAction = "Stop" }
        if ($body) { $params.Body = ($body | ConvertTo-Json -Depth 5) }
        $res = Invoke-RestMethod @params
        $script:pass++
        $script:results += [PSCustomObject]@{ Status="PASS"; Label=$label; URL="$method $url" }
        Write-Host "  PASS  $label" -ForegroundColor Green
        return $res
    } catch {
        $code = $_.Exception.Response.StatusCode.value__
        $script:fail++
        $script:results += [PSCustomObject]@{ Status="FAIL[$code]"; Label=$label; URL="$method $url" }
        Write-Host "  FAIL  $label  [$code] $($_.Exception.Message)" -ForegroundColor Red
        return $null
    }
}

Write-Host "`n========================================" -ForegroundColor Cyan
Write-Host "  CitrineOS EV App - Full API Test Run" -ForegroundColor Cyan
Write-Host "========================================`n" -ForegroundColor Cyan

# ─── SEED: Create EV User via signup ───────────────────────────────────────
Write-Host "── AUTH APIs ──────────────────────────────" -ForegroundColor Yellow

$signupRes = Test-Api "POST /ev/auth/signup" POST "$BASE/data/ev/auth/signup" @{
    name="Test Driver"; email="testdriver@evapp.com"; mobile="9876500001"; password="test123"; city="Mumbai"; state="Maharashtra"; vehicles=1
}

$loginRes = Test-Api "POST /ev/auth/login" POST "$BASE/data/ev/auth/login" @{
    email="testdriver@evapp.com"; password="test123"
}

$sendOtpRes = Test-Api "POST /ev/auth/send-otp" POST "$BASE/data/ev/auth/send-otp" @{
    mobile="9876500001"
}
$otp = $sendOtpRes.otp

if ($otp) {
    Test-Api "POST /ev/auth/verify-otp" POST "$BASE/data/ev/auth/verify-otp" @{
        mobile="9876500001"; otp=$otp
    } | Out-Null
} else {
    Write-Host "  SKIP  POST /ev/auth/verify-otp  [no OTP from send-otp]" -ForegroundColor DarkYellow
}

# Get userId
$userId = $loginRes.user.id
if (-not $userId) { $userId = $signupRes.user.id }

Write-Host "`n── PROFILE APIs ───────────────────────────" -ForegroundColor Yellow
if ($userId) {
    Test-Api "GET  /ev/profile/:id" GET "$BASE/data/ev/profile/$userId" | Out-Null
    Test-Api "PUT  /ev/profile/:id" PUT "$BASE/data/ev/profile/$userId" @{
        name="Test Driver Updated"; city="Pune"; state="Maharashtra"; vehicles=2
    } | Out-Null
    Test-Api "POST /ev/profile/change-password" POST "$BASE/data/ev/profile/change-password" @{
        userId=$userId; oldPassword="test123"; newPassword="newtest456"
    } | Out-Null
    # Restore password for later tests
    Test-Api "POST /ev/profile/change-password (restore)" POST "$BASE/data/ev/profile/change-password" @{
        userId=$userId; oldPassword="newtest456"; newPassword="test123"
    } | Out-Null
} else {
    Write-Host "  SKIP  Profile tests [no userId]" -ForegroundColor DarkYellow
}

Write-Host "`n── STATION / MAP APIs ─────────────────────" -ForegroundColor Yellow
$stationsRes = Test-Api "GET  /ev/stations" GET "$BASE/data/ev/stations"
Test-Api "GET  /ev/search?city=Mumbai" GET "$BASE/data/ev/search?city=Mumbai" | Out-Null
Test-Api "GET  /ev/search?q=fast" GET "$BASE/data/ev/search?q=fast" | Out-Null

$stationId = $null
$chargerId = $null
if ($stationsRes -and $stationsRes.Count -gt 0) {
    $stationId = $stationsRes[0].id
    Test-Api "GET  /ev/stations/:id" GET "$BASE/data/ev/stations/$stationId" | Out-Null
    $chargerRes = Test-Api "GET  /ev/stations/:id/chargers" GET "$BASE/data/ev/stations/$stationId/chargers"
    if ($chargerRes -and $chargerRes.Count -gt 0) { $chargerId = $chargerRes[0].id }
} else {
    Write-Host "  SKIP  Station detail & charger tests [no approved stations in DB]" -ForegroundColor DarkYellow
}

Write-Host "`n── BOOKING APIs ───────────────────────────" -ForegroundColor Yellow
$bookingId = $null
if ($userId -and $stationId -and $chargerId) {
    $bookingRes = Test-Api "POST /ev/bookings" POST "$BASE/data/ev/bookings" @{
        userId=$userId; stationId=$stationId; chargerId=$chargerId
        startTime="2026-07-01T10:00:00Z"; endTime="2026-07-01T11:00:00Z"; amount=150
    }
    $bookingId = $bookingRes.booking.id
    if ($bookingId) {
        Test-Api "GET  /ev/bookings/item/:id" GET "$BASE/data/ev/bookings/item/$bookingId" | Out-Null
        Test-Api "PUT  /ev/bookings/:id/cancel" PUT "$BASE/data/ev/bookings/$bookingId/cancel" | Out-Null
    }
} else {
    Write-Host "  SKIP  Booking create/cancel [no station+charger available]" -ForegroundColor DarkYellow
}

if ($userId) {
    Test-Api "GET  /ev/bookings/:userId" GET "$BASE/data/ev/bookings/$userId" | Out-Null
    Test-Api "GET  /ev/bookings/:userId/upcoming" GET "$BASE/data/ev/bookings/$userId/upcoming" | Out-Null
    Test-Api "GET  /ev/bookings/:userId/history" GET "$BASE/data/ev/bookings/$userId/history" | Out-Null
}

Write-Host "`n── WALLET APIs ─────────────────────────────" -ForegroundColor Yellow
if ($userId) {
    Test-Api "GET  /ev/wallet/:userId" GET "$BASE/data/ev/wallet/$userId" | Out-Null
    Test-Api "POST /ev/wallet/add" POST "$BASE/data/ev/wallet/add" @{
        userId=$userId; amount=500; description="Test top-up"
    } | Out-Null
}

Write-Host "`n── OFFER APIs ──────────────────────────────" -ForegroundColor Yellow
Test-Api "GET  /ev/offers" GET "$BASE/data/ev/offers" | Out-Null
Test-Api "POST /ev/offers/apply (invalid code)" POST "$BASE/data/ev/offers/apply" @{ code="INVALIDCODE" } | Out-Null

Write-Host "`n── SUPPORT TICKET APIs ─────────────────────" -ForegroundColor Yellow
Test-Api "GET  /ev/reference/ticket-categories" GET "$BASE/data/ev/reference/ticket-categories" | Out-Null
Test-Api "GET  /ev/reference/ticket-subcategories" GET "$BASE/data/ev/reference/ticket-subcategories?category=Payment%20Issue" | Out-Null
$ticketId = $null
if ($userId -and $stationId) {
    $ticketRes = Test-Api "POST /ev/support" POST "$BASE/data/ev/support" @{
        userId=$userId; category="Payment Issue"; subCategory="Refund not received"
        stationId=$stationId; chargerId=$chargerId; transactionId="TXN1234567890"
        description="I was charged Rs.500 but my session amount shows Rs.420. When will I receive my refund?"
        contactEmail="support@example.com"; contactPhone="+919876543210"
    }
    $ticketId = $ticketRes.ticket.id
    Test-Api "GET  /ev/support/:userId" GET "$BASE/data/ev/support/$userId" | Out-Null
    if ($ticketId) {
        Test-Api "GET  /ev/support/item/:id" GET "$BASE/data/ev/support/item/$ticketId" | Out-Null
        Test-Api "POST /ev/support/:id/reply" POST "$BASE/data/ev/support/$ticketId/reply" @{
            message="Please help me resolve this"; sender="user"
        } | Out-Null
    }
} else {
    Write-Host "  SKIP  Support ticket create [no user+station available]" -ForegroundColor DarkYellow
}

Write-Host "`n── HOME API ────────────────────────────────" -ForegroundColor Yellow
if ($userId) {
    Test-Api "GET  /ev/home/:userId" GET "$BASE/data/ev/home/$userId" | Out-Null
}

Write-Host "`n── EV USER REGISTER API ────────────────────" -ForegroundColor Yellow
Test-Api "POST /superadmin/users/ev/register" POST "$BASE/data/superadmin/users/ev/register" @{
    name="Another EV Driver"; email="anotherdriver@evapp.com"; mobile="9876500099"; password="pass123"; city="Delhi"; state="Delhi"
} | Out-Null

Write-Host "`n── SUPERADMIN APIs ─────────────────────────" -ForegroundColor Yellow
Test-Api "GET  /superadmin/dashboard/stats" GET "$BASE/data/superadmin/dashboard/stats" | Out-Null
Test-Api "GET  /superadmin/dashboard/charts" GET "$BASE/data/superadmin/dashboard/charts" | Out-Null
Test-Api "GET  /superadmin/users/ev" GET "$BASE/data/superadmin/users/ev" | Out-Null
Test-Api "GET  /superadmin/users/owners" GET "$BASE/data/superadmin/users/owners" | Out-Null
Test-Api "GET  /superadmin/users/admins" GET "$BASE/data/superadmin/users/admins" | Out-Null
Test-Api "GET  /superadmin/users/technicians" GET "$BASE/data/superadmin/users/technicians" | Out-Null
Test-Api "GET  /superadmin/stations" GET "$BASE/data/superadmin/stations" | Out-Null
Test-Api "GET  /superadmin/chargers" GET "$BASE/data/superadmin/chargers" | Out-Null
Test-Api "GET  /superadmin/bookings" GET "$BASE/data/superadmin/bookings" | Out-Null
Test-Api "GET  /superadmin/sessions/live" GET "$BASE/data/superadmin/sessions/live" | Out-Null
Test-Api "GET  /superadmin/finance/wallet" GET "$BASE/data/superadmin/finance/wallet" | Out-Null
Test-Api "GET  /superadmin/finance/revenue" GET "$BASE/data/superadmin/finance/revenue" | Out-Null
Test-Api "GET  /superadmin/settlements" GET "$BASE/data/superadmin/settlements" | Out-Null
Test-Api "GET  /superadmin/refunds" GET "$BASE/data/superadmin/refunds" | Out-Null
Test-Api "GET  /superadmin/offers" GET "$BASE/data/superadmin/offers" | Out-Null
Test-Api "GET  /superadmin/support-tickets" GET "$BASE/data/superadmin/support-tickets" | Out-Null
Test-Api "GET  /superadmin/notifications" GET "$BASE/data/superadmin/notifications" | Out-Null
Test-Api "GET  /superadmin/roles" GET "$BASE/data/superadmin/roles" | Out-Null
Test-Api "GET  /superadmin/audit-logs" GET "$BASE/data/superadmin/audit-logs" | Out-Null
Test-Api "GET  /superadmin/reports/user-analytics" GET "$BASE/data/superadmin/reports/user-analytics" | Out-Null\nTest-Api "GET  /superadmin/reports/charging" GET "$BASE/data/superadmin/reports/charging" | Out-Null
Test-Api "GET  /superadmin/reports/revenue" GET "$BASE/data/superadmin/reports/revenue" | Out-Null
Test-Api "GET  /superadmin/reports/users" GET "$BASE/data/superadmin/reports/users" | Out-Null
Test-Api "GET  /superadmin/masters/locations" GET "$BASE/data/superadmin/masters/locations" | Out-Null
Test-Api "GET  /superadmin/analytics/cities" GET "$BASE/data/superadmin/analytics/cities" | Out-Null
Test-Api "GET  /superadmin/marketing/offers" GET "$BASE/data/superadmin/marketing/offers" | Out-Null
Test-Api "POST /superadmin/marketing/campaign" POST "$BASE/data/superadmin/marketing/campaign" '{"name":"Test"}' | Out-Null
Test-Api "GET  /superadmin/finance/revenue-details" GET "$BASE/data/superadmin/finance/revenue-details" | Out-Null
Test-Api "GET  /superadmin/finance/commission" GET "$BASE/data/superadmin/finance/commission" | Out-Null
Test-Api "GET  /superadmin/finance/refunds" GET "$BASE/data/superadmin/finance/refunds" | Out-Null
Test-Api "GET  /superadmin/finance/wallets" GET "$BASE/data/superadmin/finance/wallets" | Out-Null
Test-Api "GET  /superadmin/finance/settlements" GET "$BASE/data/superadmin/finance/settlements" | Out-Null
Test-Api "GET  /superadmin/approvals" GET "$BASE/data/superadmin/approvals" | Out-Null
Test-Api "GET  /superadmin/systemConfig" GET "$BASE/data/superadmin/systemConfig" | Out-Null

Write-Host "`n========================================" -ForegroundColor Cyan
Write-Host "  RESULTS: $pass PASSED  |  $fail FAILED" -ForegroundColor $(if ($fail -eq 0) { "Green" } else { "Yellow" })
Write-Host "========================================`n" -ForegroundColor Cyan

$results | Format-Table -AutoSize

Test-Api "GET  /admin/stations/{id}/qr" GET "$BASE/data/admin/stations/1/qr" | Out-Null
Test-Api "POST /ev/qr/scan" POST "$BASE/data/ev/qr/scan" '{"payload":"{\"type\":\"station\",\"id\":\"1\"}"}' | Out-Null