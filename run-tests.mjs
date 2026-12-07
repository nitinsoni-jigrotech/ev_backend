import { appendFileSync, existsSync, unlinkSync } from 'fs';

const BASE = 'http://localhost:8080';
const OUT = 'test-results-final.txt';
let pass = 0, fail = 0;

if (existsSync(OUT)) unlinkSync(OUT);

function log(msg) { appendFileSync(OUT, msg + '\n'); }

async function t(method, url, label, body = null) {
  try {
    const opts = { method, headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000) };
    if (body) opts.body = JSON.stringify(body);
    const res = await fetch(`${BASE}${url}`, opts);
    const code = res.status;
    if (code >= 200 && code < 400) {
      pass++;
      log(`PASS [${code}] ${label} | ${method} ${url}`);
    } else {
      fail++;
      let e = ''; try { e = (await res.text()).substring(0, 100); } catch { }
      log(`FAIL [${code}] ${label} | ${method} ${url} | ${e}`);
    }
  } catch (err) {
    fail++;
    log(`FAIL [ERR] ${label} | ${method} ${url} | ${err.message?.substring(0, 60)}`);
  }
}

log(`CitrineOS API Test - ${new Date().toLocaleString()} - Server: ${BASE}`);
log('NOTE: Read-only tests only. No database modifications.\n');

// ─── HEALTH ───
log('=== [1] HEALTH ===');
await t('GET', '/health', 'Health');
await t('GET', '/health/live', 'Liveness');
await t('GET', '/health/ready', 'Readiness');

// ─── AUTH ───
log('\n=== [2] AUTH ===');
await t('POST', '/data/auth/login', 'Default Admin', { username: 'admin@citrineos.com', password: 'admin' });
await t('POST', '/data/auth/login', 'Super Admin', { username: 'superadmin@jakhar.com', password: 'admin123' });
await t('POST', '/data/auth/login', 'Admin Jakhar', { username: 'admin@jakhar.com', password: 'admin123' });
await t('POST', '/data/auth/login', 'Station Owner (DB)', { username: 'stationowner@jakhar.com', password: 'owner123' });
await t('POST', '/data/auth/login', 'Technician (DB)', { username: 'technician@jakhar.com', password: 'tech123' });
await t('POST', '/data/auth/login', 'EV User (DB)', { username: 'user@jakhar.com', password: 'user123' });

// ─── ADMIN (/data/admin/) ───
log('\n=== [3] ADMIN PANEL (/data/admin/) ===');
await t('GET', '/data/admin/dashboard/stats', 'Dashboard Stats');
await t('GET', '/data/admin/dashboard/recent-activity', 'Dashboard Recent Activity');
await t('GET', '/data/admin/dashboard/charts', 'Dashboard Charts');
await t('GET', '/data/admin/users', 'Users List');
await t('GET', '/data/admin/stations', 'Stations List');
await t('GET', '/data/admin/chargers', 'Chargers List');
await t('GET', '/data/admin/sessions/live', 'Live Sessions');
await t('GET', '/data/admin/bookings', 'Bookings');
await t('GET', '/data/admin/refunds', 'Refunds');
await t('GET', '/data/admin/settlements', 'Settlements');
await t('GET', '/data/admin/wallet/transactions', 'Wallet Transactions');
await t('GET', '/data/admin/revenue', 'Revenue');
await t('GET', '/data/admin/offers', 'Offers');
await t('GET', '/data/admin/tickets', 'Support Tickets');
await t('GET', '/data/admin/notifications', 'Notifications');
await t('GET', '/data/admin/approvals', 'Approvals');
await t('GET', '/data/admin/reports/revenue', 'Report Revenue');
await t('GET', '/data/admin/reports/charging', 'Report Charging');
await t('GET', '/data/admin/reports/users', 'Report Users');
await t('GET', '/data/admin/reports/cities', 'Report Cities');

// ─── SUPER ADMIN (/data/superadmin/) ───
log('\n=== [4] SUPER ADMIN (/data/superadmin/) ===');
await t('GET', '/data/superadmin/dashboard/stats', 'Dashboard Stats');
await t('GET', '/data/superadmin/dashboard/charts', 'Dashboard Charts');
await t('GET', '/data/superadmin/approvals', 'Approvals');
await t('GET', '/data/superadmin/users/ev', 'EV Users');
await t('GET', '/data/superadmin/users/owners', 'Station Owners');
await t('GET', '/data/superadmin/users/admins', 'Admins');
await t('GET', '/data/superadmin/users/technicians', 'Technicians');
await t('GET', '/data/superadmin/stations', 'Stations');
await t('GET', '/data/superadmin/systemConfig', 'System Config');
await t('GET', '/data/superadmin/chargers', 'Chargers');
await t('GET', '/data/superadmin/sessions/live', 'Live Sessions');
await t('GET', '/data/superadmin/stations/faulted', 'Faulted Stations');
await t('GET', '/data/superadmin/stations/inactive', 'Inactive Stations');
await t('GET', '/data/superadmin/bookings', 'Bookings');
await t('GET', '/data/superadmin/finance/wallet', 'Wallet Ledger');
await t('GET', '/data/superadmin/finance/revenue', 'Revenue');
await t('GET', '/data/superadmin/settlements', 'Settlements');
await t('GET', '/data/superadmin/refunds', 'Refunds');
await t('GET', '/data/superadmin/offers', 'Offers');
await t('GET', '/data/superadmin/support-tickets', 'Support Tickets');
await t('GET', '/data/superadmin/notifications', 'Notifications');
await t('GET', '/data/superadmin/roles', 'Roles');
await t('GET', '/data/superadmin/audit-logs', 'Audit Logs');
await t('GET', '/data/superadmin/reports/user-analytics', 'User Analytics');
await t('GET', '/data/superadmin/reports/charging', 'SuperAdmin Report Charging');
await t('GET', '/data/superadmin/reports/revenue', 'SuperAdmin Report Revenue');
await t('GET', '/data/superadmin/reports/users', 'SuperAdmin Report Users');
await t('GET', '/data/superadmin/masters/locations', 'Super Admin Locations Master');
await t('GET', '/data/superadmin/analytics/cities', 'Super Admin Cities Analytics');
await t('GET', '/data/superadmin/marketing/offers', 'SuperAdmin Marketing Offers');
await t('POST', '/data/superadmin/marketing/campaign', 'SuperAdmin Marketing Campaign', { name: "Test" });
await t('GET', '/data/superadmin/finance/revenue-details', 'SuperAdmin Revenue Details');
await t('GET', '/data/superadmin/finance/commission', 'SuperAdmin Commission Details');
await t('GET', '/data/superadmin/finance/refunds', 'Super Admin Refunds Analytics');
await t('GET', '/data/superadmin/finance/wallets', 'Super Admin Wallets Overview');
await t('GET', '/data/superadmin/finance/settlements', 'Super Admin Settlements');

// ─── EV APP (/data/ev/) ───
log('\n=== [5] EV APP (/data/ev/) ===');
await t('GET', '/data/ev/stations', 'Stations List');
await t('GET', '/data/ev/search?q=sector', 'Search Stations');
await t('GET', '/data/ev/offers', 'Active Offers');
await t('GET', '/data/ev/bookings/mock-id-123/review', 'Booking Review Details');

// ─── STATION OWNER (/api/station-owner/) ───
log('\n=== [6] STATION OWNER (/api/station-owner/) ===');
await t('GET', '/api/station-owner/auth/profile?email=stationowner@jakhar.com', 'Profile');
await t('GET', '/api/station-owner/dashboard/stats', 'Dashboard Stats');
await t('GET', '/api/station-owner/dashboard/live-sessions', 'Live Sessions');
await t('GET', '/api/station-owner/chargers', 'Chargers');
await t('GET', '/api/station-owner/stations/requests', 'Station Requests');
await t('GET', '/api/station-owner/bookings', 'Bookings');
await t('GET', '/api/station-owner/bookings?status=Confirmed', 'Bookings Filtered');
await t('GET', '/api/station-owner/settlements', 'Settlements');
await t('GET', '/api/station-owner/reports/generate?type=Revenue', 'Reports');
await t('GET', '/api/station-owner/support/tickets', 'Support Tickets');
await t('GET', '/api/station-owner/notifications?ownerId=OWN_001', 'Notifications');
await t('GET', '/api/station-owner/chargers/CHG-001/details', 'Charger Details');

// ─── TECHNICIAN (/api/technician/) ───
log('\n=== [7] TECHNICIAN (/api/technician/) ===');
await t('GET', '/api/technician/stations', 'Stations');
await t('GET', '/api/technician/faults', 'Faults');
await t('GET', '/api/technician/inventory', 'Inventory');
await t('GET', '/api/technician/history', 'History');
await t('GET', '/api/technician/notifications', 'Notifications');

// ─── OCPP CORE ───
log('\n=== [8] OCPP CORE MODULES ===');
await t('GET', '/data/configuration/bootNotification', 'Configuration');
await t('GET', '/data/evdriver/authorize', 'EVDriver');
await t('GET', '/data/monitoring/notifyEvent', 'Monitoring');
await t('GET', '/data/transactions/transactionEvent', 'Transactions');
await t('GET', '/data/tenant/systemConfig', 'Tenant');

// ─── DOCS ───
log('\n=== [9] DOCUMENTATION ===');
await t('GET', '/docs', 'Swagger UI');
await t('GET', '/docs/json', 'Swagger JSON');

// ─── SUMMARY ───
log(`\n${'='.repeat(60)}`);
log(`TOTAL: ${pass + fail} | PASS: ${pass} | FAIL: ${fail}`);
log(`${'='.repeat(60)}`);
console.log(`Done. PASS=${pass} FAIL=${fail} Total=${pass + fail}`);

await t('GET', '/data/admin/stations/1/qr', 'Admin Get Station QR Code');
await t('POST', '/data/ev/qr/scan', 'EV App Scan Station QR Code', { payload: '{"type":"station","id":"1"}' });