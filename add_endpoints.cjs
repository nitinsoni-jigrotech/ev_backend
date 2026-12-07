const fs = require('fs');

const endpoints = [
  { method: 'GET', path: '/data/superadmin/reports/charging', tag: 'Reports', summary: 'SuperAdmin Report Charging' },
  { method: 'GET', path: '/data/superadmin/reports/revenue', tag: 'Reports', summary: 'SuperAdmin Report Revenue' },
  { method: 'GET', path: '/data/superadmin/reports/users', tag: 'Reports', summary: 'SuperAdmin Report Users' },
  { method: 'GET', path: '/data/superadmin/masters/locations', tag: 'Masters', summary: 'Super Admin Locations Master' },
  { method: 'GET', path: '/data/superadmin/analytics/cities', tag: 'Analytics', summary: 'Super Admin Cities Analytics' },
  { method: 'GET', path: '/data/superadmin/marketing/offers', tag: 'Offers', summary: 'SuperAdmin Marketing Offers' },
  { method: 'POST', path: '/data/superadmin/marketing/campaign', tag: 'Offers', summary: 'SuperAdmin Marketing Campaign' },
  { method: 'GET', path: '/data/superadmin/finance/revenue-details', tag: 'Finance', summary: 'SuperAdmin Revenue Details' },
  { method: 'GET', path: '/data/superadmin/finance/commission', tag: 'Finance', summary: 'SuperAdmin Commission Details' },
  { method: 'GET', path: '/data/superadmin/finance/refunds', tag: 'Finance', summary: 'Super Admin Refunds Analytics' },
  { method: 'GET', path: '/data/superadmin/finance/wallets', tag: 'Finance', summary: 'Super Admin Wallets Overview' },
  { method: 'GET', path: '/data/superadmin/finance/settlements', tag: 'Finance', summary: 'Super Admin Settlements' },
];

// Add to _endpoints.json
try {
  let eps = JSON.parse(fs.readFileSync('_endpoints.json', 'utf8'));
  for (let ep of endpoints) {
    if (!eps.endpoints.find(e => e.path === ep.path && e.method === ep.method)) {
      eps.endpoints.push({
        method: ep.method,
        path: ep.path,
        tag: ep.tag,
        summary: ep.summary || ''
      });
      // add to tags if missing
      eps.tags[ep.tag] = (eps.tags[ep.tag] || 0) + 1;
      eps.total++;
    }
  }
  // Sort endpoints
  eps.endpoints.sort((a, b) => a.path.localeCompare(b.path));
  fs.writeFileSync('_endpoints.json', JSON.stringify(eps, null, 2));
  console.log('Updated _endpoints.json');
} catch (e) {
  console.error(e);
}

// Add to _swagger.json
function updateSwagger(filename) {
  try {
    if (!fs.existsSync(filename)) return;
    let swg = JSON.parse(fs.readFileSync(filename, 'utf8'));
    for (let ep of endpoints) {
      if (!swg.paths[ep.path]) swg.paths[ep.path] = {};
      const methodStr = ep.method.toLowerCase();
      if (!swg.paths[ep.path][methodStr]) {
        swg.paths[ep.path][methodStr] = {
          tags: [ep.tag],
          summary: ep.summary,
          responses: {
            "200": {
              description: "Default Response"
            }
          }
        };
      }
    }
    fs.writeFileSync(filename, JSON.stringify(swg, null, 2));
    console.log('Updated ' + filename);
  } catch (e) {
    console.error(e);
  }
}

updateSwagger('_swagger.json');
updateSwagger('test_swagger.json');

// Modify test scripts
const ps1_content = `
Test-Api "GET" "/data/superadmin/reports/charging" "SuperAdmin Report Charging"
Test-Api "GET" "/data/superadmin/reports/revenue" "SuperAdmin Report Revenue"
Test-Api "GET" "/data/superadmin/reports/users" "SuperAdmin Report Users"
Test-Api "GET" "/data/superadmin/masters/locations" "Super Admin Locations Master"
Test-Api "GET" "/data/superadmin/analytics/cities" "Super Admin Cities Analytics"
Test-Api "GET" "/data/superadmin/marketing/offers" "SuperAdmin Marketing Offers"
Test-Api "POST" "/data/superadmin/marketing/campaign" "SuperAdmin Marketing Campaign" '{"name":"Test"}'
Test-Api "GET" "/data/superadmin/finance/revenue-details" "SuperAdmin Revenue Details"
Test-Api "GET" "/data/superadmin/finance/commission" "SuperAdmin Commission Details"
`;

const ps1_alt_content = `
Test-Api "GET  /superadmin/reports/charging" GET "$BASE/data/superadmin/reports/charging" | Out-Null
Test-Api "GET  /superadmin/reports/revenue" GET "$BASE/data/superadmin/reports/revenue" | Out-Null
Test-Api "GET  /superadmin/reports/users" GET "$BASE/data/superadmin/reports/users" | Out-Null
Test-Api "GET  /superadmin/masters/locations" GET "$BASE/data/superadmin/masters/locations" | Out-Null
Test-Api "GET  /superadmin/analytics/cities" GET "$BASE/data/superadmin/analytics/cities" | Out-Null
Test-Api "GET  /superadmin/marketing/offers" GET "$BASE/data/superadmin/marketing/offers" | Out-Null
Test-Api "POST /superadmin/marketing/campaign" POST "$BASE/data/superadmin/marketing/campaign" '{"name":"Test"}' | Out-Null
Test-Api "GET  /superadmin/finance/revenue-details" GET "$BASE/data/superadmin/finance/revenue-details" | Out-Null
Test-Api "GET  /superadmin/finance/commission" GET "$BASE/data/superadmin/finance/commission" | Out-Null
`;

const bat_content = `
call :test GET "/data/superadmin/reports/charging" "SuperAdmin Report Charging"
call :test GET "/data/superadmin/reports/revenue" "SuperAdmin Report Revenue"
call :test GET "/data/superadmin/reports/users" "SuperAdmin Report Users"
call :test GET "/data/superadmin/masters/locations" "Super Admin Locations Master"
call :test GET "/data/superadmin/analytics/cities" "Super Admin Cities Analytics"
call :test GET "/data/superadmin/marketing/offers" "SuperAdmin Marketing Offers"
call :test POST "/data/superadmin/marketing/campaign" "SuperAdmin Marketing Campaign"
call :test GET "/data/superadmin/finance/revenue-details" "SuperAdmin Revenue Details"
call :test GET "/data/superadmin/finance/commission" "SuperAdmin Commission Details"
`;

const mjs_content = `
await test('GET', '/data/superadmin/reports/charging', 'SuperAdmin Report Charging');
await test('GET', '/data/superadmin/reports/revenue', 'SuperAdmin Report Revenue');
await test('GET', '/data/superadmin/reports/users', 'SuperAdmin Report Users');
await test('GET', '/data/superadmin/masters/locations', 'Super Admin Locations Master');
await test('GET', '/data/superadmin/analytics/cities', 'Super Admin Cities Analytics');
await test('GET', '/data/superadmin/marketing/offers', 'SuperAdmin Marketing Offers');
await test('POST', '/data/superadmin/marketing/campaign', 'SuperAdmin Marketing Campaign', { name: "Test" });
await test('GET', '/data/superadmin/finance/revenue-details', 'SuperAdmin Revenue Details');
await test('GET', '/data/superadmin/finance/commission', 'SuperAdmin Commission Details');
`;

const run_mjs_content = `
await t('GET', '/data/superadmin/reports/charging', 'SuperAdmin Report Charging');
await t('GET', '/data/superadmin/reports/revenue', 'SuperAdmin Report Revenue');
await t('GET', '/data/superadmin/reports/users', 'SuperAdmin Report Users');
await t('GET', '/data/superadmin/masters/locations', 'Super Admin Locations Master');
await t('GET', '/data/superadmin/analytics/cities', 'Super Admin Cities Analytics');
await t('GET', '/data/superadmin/marketing/offers', 'SuperAdmin Marketing Offers');
await t('POST', '/data/superadmin/marketing/campaign', 'SuperAdmin Marketing Campaign', { name: "Test" });
await t('GET', '/data/superadmin/finance/revenue-details', 'SuperAdmin Revenue Details');
await t('GET', '/data/superadmin/finance/commission', 'SuperAdmin Commission Details');
`;

function insertAfter(filename, searchString, insertString) {
  try {
    if (!fs.existsSync(filename)) return;
    let content = fs.readFileSync(filename, 'utf8');
    if (content.includes(insertString.trim().split('\\n')[0])) {
      console.log('Already inserted in ' + filename);
      return;
    }
    const parts = content.split(searchString);
    if (parts.length > 1) {
      content = parts[0] + searchString + '\\n' + insertString.trim() + parts[1];
      fs.writeFileSync(filename, content);
      console.log('Updated ' + filename);
    } else {
      console.log('Could not find hook in ' + filename);
    }
  } catch (e) {
    console.error(e);
  }
}

insertAfter('test-all-apis.ps1', 'Test-Api "GET" "/data/superadmin/reports/user-analytics" "SuperAdmin User Analytics"', ps1_content);
insertAfter('test_all_apis.ps1', 'Test-Api "GET  /superadmin/reports/user-analytics" GET "$BASE/data/superadmin/reports/user-analytics" | Out-Null', ps1_alt_content);
insertAfter('test-all-apis.bat', 'call :test GET "/data/superadmin/reports/user-analytics" "SuperAdmin User Analytics"', bat_content);
insertAfter('test-all-apis.mjs', "await test('GET', '/data/superadmin/reports/user-analytics', 'SuperAdmin User Analytics');", mjs_content);
insertAfter('run-tests.mjs', "await t('GET', '/data/superadmin/reports/user-analytics', 'User Analytics');", run_mjs_content);

console.log('Done!');
