const fs = require('fs');

const endpoints = [
  { method: 'GET', path: '/data/admin/chargers/status', label: 'Admin Chargers Status' },
  { method: 'GET', path: '/data/admin/finance/revenue', label: 'Admin Finance Revenue' },
  { method: 'GET', path: '/data/admin/finance/settlements', label: 'Admin Finance Settlements' },
  { method: 'GET', path: '/data/admin/finance/wallets', label: 'Admin Finance Wallets' },
  { method: 'GET', path: '/data/admin/finance/refunds', label: 'Admin Finance Refunds' },
  { method: 'GET', path: '/data/admin/operations/bookings', label: 'Admin Operations Bookings' },
  { method: 'GET', path: '/data/admin/operations/live-sessions', label: 'Admin Operations Live Sessions' },
  { method: 'GET', path: '/data/admin/operations/tickets', label: 'Admin Operations Tickets' },
  { method: 'GET', path: '/data/admin/marketing/offers', label: 'Admin Marketing Offers' },
  { method: 'GET', path: '/data/admin/marketing/offers/analytics', label: 'Admin Marketing Offers Analytics' },
  { method: 'GET', path: '/data/admin/marketing/notifications', label: 'Admin Marketing Notifications' },
  { method: 'GET', path: '/data/admin/settings/profile', label: 'Admin Profile' },
  { method: 'PUT', path: '/data/admin/settings/profile', label: 'Admin Profile Update' }
];

// Update .bat
try {
  const batPath = 'test-all-apis.bat';
  if (fs.existsSync(batPath)) {
    let batContent = fs.readFileSync(batPath, 'utf8');
    if (!batContent.includes('/data/admin/finance/revenue')) {
      const addition = endpoints.map(e => `call :test ${e.method} "${e.path}" "${e.label}"`).join('\n') + '\n';
      batContent = batContent.replace(/(call :test GET "\/data\/admin\/reports\/cities" "Admin Cities Report"\r?\n)/, `$1${addition}`);
      fs.writeFileSync(batPath, batContent);
      console.log('Updated', batPath);
    }
  }
} catch (e) { console.error(e) }

// Update .ps1
try {
  const ps1Files = ['test_all_apis.ps1', 'test-all-apis.ps1'];
  for (const ps1Path of ps1Files) {
    if (fs.existsSync(ps1Path)) {
      let ps1Content = fs.readFileSync(ps1Path, 'utf8');
      if (!ps1Content.includes('/data/admin/finance/revenue')) {
        const addition = endpoints.map(e => `Test-Endpoint "${e.method}" "${e.path}" "${e.label}"`).join('\n') + '\n';
        // Find the right place to insert
        ps1Content = ps1Content.replace(/(Test-Endpoint "GET" "\/data\/admin\/reports\/cities" "Admin Cities Report"\r?\n)/, `$1${addition}`);
        fs.writeFileSync(ps1Path, ps1Content);
        console.log('Updated', ps1Path);
      }
    }
  }
} catch (e) { console.error(e) }

// Update .mjs
try {
  const mjsFiles = ['run-tests.mjs', 'test-all-apis.mjs'];
  for (const mjsPath of mjsFiles) {
    if (fs.existsSync(mjsPath)) {
      let mjsContent = fs.readFileSync(mjsPath, 'utf8');
      if (!mjsContent.includes('/data/admin/finance/revenue')) {
        const addition = endpoints.map(e => `  { method: '${e.method}', path: '${e.path}', name: '${e.label}' },`).join('\n') + '\n';
        mjsContent = mjsContent.replace(/(path: '\/data\/admin\/reports\/cities'.*\r?\n)/, `$1${addition}`);
        fs.writeFileSync(mjsPath, mjsContent);
        console.log('Updated', mjsPath);
      }
    }
  }
} catch (e) { console.error(e) }

// Update _endpoints.json
try {
  const endpointsJsonPath = '_endpoints.json';
  if (fs.existsSync(endpointsJsonPath)) {
    let endpointsJson = JSON.parse(fs.readFileSync(endpointsJsonPath, 'utf8'));
    let added = false;
    for (const e of endpoints) {
      if (!endpointsJson.endpoints.find(x => x.path === e.path && x.method === e.method)) {
        endpointsJson.endpoints.push({
          method: e.method,
          path: e.path,
          tag: 'Admin Phase 1',
          summary: e.label
        });
        added = true;
      }
    }
    if (added) {
      endpointsJson.endpoints.sort((a, b) => a.path.localeCompare(b.path));
      fs.writeFileSync(endpointsJsonPath, JSON.stringify(endpointsJson, null, 2));
      console.log('Updated', endpointsJsonPath);
    }
  }
} catch (e) { console.error(e) }

// Update Swagger files
try {
  const swaggerFiles = ['swagger.json', '_swagger.json', 'test_swagger.json', 'swagger_output.json'];
  for (const swaggerPath of swaggerFiles) {
    if (fs.existsSync(swaggerPath)) {
      let content = fs.readFileSync(swaggerPath, 'utf8');
      if (content.charCodeAt(0) === 0xFEFF) content = content.slice(1);
      let swagger = JSON.parse(content);
      let added = false;
      for (const e of endpoints) {
        if (!swagger.paths[e.path]) swagger.paths[e.path] = {};
        if (!swagger.paths[e.path][e.method.toLowerCase()]) {
          swagger.paths[e.path][e.method.toLowerCase()] = {
            tags: ['Admin Phase 1'],
            summary: e.label,
            responses: { '200': { description: 'Success' } }
          };
          added = true;
        }
      }
      if (added) {
        fs.writeFileSync(swaggerPath, JSON.stringify(swagger, null, 2));
        console.log('Updated', swaggerPath);
      }
    }
  }
} catch (e) { console.error(e) }

// Update add_endpoint.cjs
try {
  const addPath = 'add_endpoints.cjs'; // User said add_endpoint.cjs, I found add_endpoints.cjs
  if (fs.existsSync(addPath)) {
    let content = fs.readFileSync(addPath, 'utf8');
    if (!content.includes('/data/admin/finance/revenue')) {
        // Find const endpointsToAdd = [ ... ]
        const addition = endpoints.map(e => `  { method: '${e.method}', path: '${e.path}', tag: 'Admin Phase 1', summary: '${e.label}' },`).join('\n') + '\n';
        content = content.replace(/(path: '\/data\/admin\/reports\/cities'.*\r?\n)/, `$1${addition}`);
        fs.writeFileSync(addPath, content);
        console.log('Updated', addPath);
    }
  }
} catch (e) { console.error(e) }
