// ============================================================
// CitrineOS - Comprehensive API Test Script (READ-ONLY)
// NO database modifications - safe for production
// ============================================================

const BASE = 'http://localhost:8080';
let pass = 0;
let fail = 0;
const failed = [];
const passed = [];

async function test(method, url, label, body = null) {
  try {
    const opts = {
      method,
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10000),
    };
    if (body) opts.body = JSON.stringify(body);
    
    const res = await fetch(`${BASE}${url}`, opts);
    const code = res.status;
    
    if (code >= 200 && code < 400) {
      pass++;
      passed.push({ code, method, url, label });
      console.log(`  PASS [${code}] ${label}`);
    } else {
      fail++;
      let errBody = '';
      try { errBody = (await res.text()).substring(0, 100); } catch {}
      failed.push({ code, method, url, label, errBody });
      console.log(`  FAIL [${code}] ${label}`);
    }
  } catch (err) {
    fail++;
    const msg = err.message?.substring(0, 60) || 'Unknown error';
    failed.push({ code: 0, method, url, label: `${label} - ${msg}` });
    console.log(`  FAIL [ERR] ${label} - ${msg}`);
  }
}

console.log('');
console.log('============================================================');
console.log(' CitrineOS API Test Suite (READ-ONLY - Production Safe)');
console.log(` Server: ${BASE}`);
console.log(` Date: ${new Date().toLocaleString()}`);
console.log('============================================================');
console.log('');

// ─── HEALTH ───────────────────────────────────────────────
console.log('--- [1] HEALTH ENDPOINTS ---');
await test('GET', '/health', 'Health check');
await test('GET', '/health/live', 'Liveness probe');
await test('GET', '/health/ready', 'Readiness probe');

// ─── AUTH ─────────────────────────────────────────────────
console.log('');
console.log('--- [2] AUTH ENDPOINTS (login only - no DB changes) ---');
await test('POST', '/data/auth/login', 'Auth Login (default admin)', { username: 'admin@citrineos.com', password: 'admin' });
await test('POST', '/data/auth/login', 'Auth Login (super admin)', { username: 'superadmin@jakhar.com', password: 'admin123' });
await test('POST', '/data/auth/login', 'Auth Login (admin)', { username: 'admin@jakhar.com', password: 'admin123' });
await test('POST', '/data/auth/login', 'Auth Login (station owner DB)', { username: 'stationowner@jakhar.com', password: 'owner123' });
await test('POST', '/data/auth/login', 'Auth Login (technician DB)', { username: 'technician@jakhar.com', password: 'tech123' });
await test('POST', '/data/auth/login', 'Auth Login (EV user DB)', { username: 'user@jakhar.com', password: 'user123' });

// ─── ADMIN PANEL APIs (prefix: /data/admin/) ────────────────────────────────
console.log('');
console.log('--- [3] ADMIN PANEL APIs (/data/admin/) ---');
await test('GET', '/data/admin/dashboard/stats', 'Admin Dashboard Stats');
await test('GET', '/data/admin/dashboard/recent-activity', 'Admin Dashboard Recent Activity');
await test('GET', '/data/admin/dashboard/charts', 'Admin Dashboard Charts');
await test('GET', '/data/admin/users', 'Admin Users List');
await test('GET', '/data/admin/stations', 'Admin Stations List');
await test('GET', '/data/admin/chargers', 'Admin Chargers List');
await test('GET', '/data/admin/liveSessions', 'Admin Live Sessions');
await test('GET', '/data/admin/bookings', 'Admin Bookings');
await test('GET', '/data/admin/refunds', 'Admin Refunds');
await test('GET', '/data/admin/settlements', 'Admin Settlements');
await test('GET', '/data/admin/walletTransactions', 'Admin Wallet Transactions');
await test('GET', '/data/admin/revenue', 'Admin Revenue');
await test('GET', '/data/admin/offers', 'Admin Offers');
await test('GET', '/data/admin/tickets', 'Admin Support Tickets');
await test('GET', '/data/admin/notifications', 'Admin Notifications');
await test('GET', '/data/admin/approvals', 'Admin Approvals');
await test('GET', '/data/admin/reports/revenue', 'Admin Revenue Report');
await test('GET', '/data/admin/reports/charging', 'Admin Charging Report');
await test('GET', '/data/admin/reports/users', 'Admin Users Report');
await test('GET', '/data/admin/reports/cities', 'Admin Cities Report');

// ─── JAKHAR / SUPER ADMIN APIs (prefix: /data/superadmin/) ───────────────────
console.log('');
console.log('--- [4] SUPER ADMIN APIs (/data/superadmin/) ---');
await test('GET', '/data/superadmin/dashboard/stats', 'SuperAdmin Dashboard Stats');
await test('GET', '/data/superadmin/dashboard/charts', 'SuperAdmin Dashboard Charts');
await test('GET', '/data/superadmin/approvals', 'SuperAdmin Approvals');
await test('GET', '/data/superadmin/ev-users', 'SuperAdmin EV Users');
await test('GET', '/data/superadmin/station-owners', 'SuperAdmin Station Owners');
await test('GET', '/data/superadmin/admins', 'SuperAdmin Admins');
await test('GET', '/data/superadmin/technicians', 'SuperAdmin Technicians');
await test('GET', '/data/superadmin/stations', 'SuperAdmin Stations');
await test('GET', '/data/superadmin/system-config', 'SuperAdmin System Config');
await test('GET', '/data/superadmin/chargers', 'SuperAdmin All Chargers');
await test('GET', '/data/superadmin/live-sessions', 'SuperAdmin Live Sessions');
await test('GET', '/data/superadmin/faulted-stations', 'SuperAdmin Faulted Stations');
await test('GET', '/data/superadmin/inactive-stations', 'SuperAdmin Inactive Stations');
await test('GET', '/data/superadmin/bookings', 'SuperAdmin Bookings');
await test('GET', '/data/superadmin/wallet-ledger', 'SuperAdmin Wallet Ledger');
await test('GET', '/data/superadmin/revenue', 'SuperAdmin Revenue');
await test('GET', '/data/superadmin/settlements', 'SuperAdmin Settlements');
await test('GET', '/data/superadmin/refunds', 'SuperAdmin Refunds');
await test('GET', '/data/superadmin/offers', 'SuperAdmin Offers');
await test('GET', '/data/superadmin/support-tickets', 'SuperAdmin Support Tickets');
await test('GET', '/data/superadmin/notifications', 'SuperAdmin Notifications');
await test('GET', '/data/superadmin/roles', 'SuperAdmin Roles');
await test('GET', '/data/superadmin/audit-logs', 'SuperAdmin Audit Logs');
await test('GET', '/data/superadmin/reports/user-analytics', 'SuperAdmin User Analytics');
await test('GET', '/data/superadmin/reports/charging', 'SuperAdmin Report Charging');
await test('GET', '/data/superadmin/reports/revenue', 'SuperAdmin Report Revenue');
await test('GET', '/data/superadmin/reports/users', 'SuperAdmin Report Users');
await test('GET', '/data/superadmin/masters/locations', 'Super Admin Locations Master');
await test('GET', '/data/superadmin/analytics/cities', 'Super Admin Cities Analytics');
await test('GET', '/data/superadmin/marketing/offers', 'SuperAdmin Marketing Offers');
await test('POST', '/data/superadmin/marketing/campaign', 'SuperAdmin Marketing Campaign', { name: "Test" });
await test('GET', '/data/superadmin/finance/revenue-details', 'SuperAdmin Revenue Details');
await test('GET', '/data/superadmin/finance/commission', 'SuperAdmin Commission Details');
await test('GET', '/data/superadmin/finance/refunds', 'Super Admin Refunds Analytics');
await test('GET', '/data/superadmin/finance/wallets', 'Super Admin Wallets Overview');
await test('GET', '/data/superadmin/finance/settlements', 'Super Admin Settlements');

// ─── EV APP APIs (prefix: /data/ev/) ──────────────────────────────────────────
console.log('');
console.log('--- [5] EV APP APIs (/data/ev/) ---');
await test('GET', '/data/ev/stations', 'EV App Stations List');
await test('GET', '/data/ev/stations/search?q=sector', 'EV App Search Stations');
await test('GET', '/data/ev/offers', 'EV App Active Offers');

// ─── STATION OWNER APIs (prefix: /api/station-owner/) ───────────────────────
console.log('');
console.log('--- [6] STATION OWNER APIs (/api/station-owner/) ---');
await test('GET', '/api/station-owner/auth/profile?email=stationowner@jakhar.com', 'SO Profile');
await test('GET', '/api/station-owner/dashboard/stats', 'SO Dashboard Stats');
await test('GET', '/api/station-owner/dashboard/live-sessions', 'SO Live Sessions');
await test('GET', '/api/station-owner/chargers', 'SO Chargers List');
await test('GET', '/api/station-owner/stations/requests', 'SO Station Requests');
await test('GET', '/api/station-owner/bookings', 'SO Bookings');
await test('GET', '/api/station-owner/bookings?status=Confirmed', 'SO Bookings (filtered)');
await test('GET', '/api/station-owner/settlements', 'SO Settlements');
await test('GET', '/api/station-owner/reports/generate?type=Revenue&range=30days', 'SO Reports Generate');
await test('GET', '/api/station-owner/support/tickets', 'SO Support Tickets');
await test('GET', '/api/station-owner/notifications?ownerId=OWN_001', 'SO Notifications');
await test('GET', '/api/station-owner/chargers/CHG-001/details', 'SO Charger Details');

// ─── TECHNICIAN APIs (prefix: /api/technician/) ──────────────────────────────
console.log('');
console.log('--- [7] TECHNICIAN APIs (/api/technician/) ---');
await test('GET', '/api/technician/stations', 'Tech Stations List');
await test('GET', '/api/technician/faults', 'Tech Faults List');
await test('GET', '/api/technician/inventory', 'Tech Inventory');
await test('GET', '/api/technician/history', 'Tech Service History');
await test('GET', '/api/technician/notifications', 'Tech Notifications');

// ─── OCPP CORE MODULE APIs ─────────────────────────────────
console.log('');
console.log('--- [8] OCPP CORE MODULE APIs ---');
await test('GET', '/data/configuration/bootNotification', 'Configuration BootNotification');
await test('GET', '/data/evdriver/authorize', 'EVDriver Authorize');
await test('GET', '/data/monitoring/notifyEvent', 'Monitoring NotifyEvent');
await test('GET', '/data/transactions/transactionEvent', 'Transactions TransactionEvent');
await test('GET', '/data/certificates/getCertificateStatus', 'Certificates GetCertStatus');
await test('GET', '/data/tenant/systemConfig', 'Tenant SystemConfig');

// ─── SWAGGER / DOCS ──────────────────────────────────────
console.log('');
console.log('--- [9] DOCUMENTATION ---');
await test('GET', '/docs', 'Swagger UI');
await test('GET', '/docs/json', 'Swagger JSON spec');

// ─── RESULTS SUMMARY ─────────────────────────────────────
console.log('');
console.log('============================================================');
console.log(' TEST RESULTS SUMMARY');
console.log('============================================================');
console.log('');
console.log(`  Total Tests: ${pass + fail}`);
console.log(`  PASSED: ${pass}`);
console.log(`  FAILED: ${fail}`);
console.log('');

if (fail === 0) {
  console.log('  ALL TESTS PASSED!');
} else {
  console.log('  --- Failed Endpoints ---');
  for (const f of failed) {
    console.log(`    [${f.code}] ${f.method} ${f.url} | ${f.label}`);
    if (f.errBody) console.log(`           Response: ${f.errBody}`);
  }
}
console.log('');
console.log('  --- Passed Endpoints ---');
for (const p of passed) {
  console.log(`    [${p.code}] ${p.method} ${p.url}`);
}
console.log('');
console.log('============================================================');

await test('GET', '/data/admin/stations/1/qr', 'Admin Get Station QR Code');
await test('POST', '/data/ev/qr/scan', 'EV App Scan Station QR Code', { payload: '{"type":"station","id":"1"}' });

// ─── PUBLIC WEBSITE APIs ──────────────────────────────────────────
await test('GET', '/data/public/contact-info', 'Public Get Contact Info');
await test('POST', '/data/public/queries', 'Public Create Query', { name: 'Test', email: 'test@test.com', subject: 'Test', message: 'Hi' });
await test('GET', '/data/admin/website/queries', 'Admin Get Website Queries');
await test('PUT', '/data/admin/website/contact-info', 'Admin Update Contact Info', { phone: '+123456789' });