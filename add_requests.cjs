const fs = require('fs');

const endpoints = [
  { method: 'GET', path: '/data/superadmin/finance/settlements', label: 'Super Admin Settlements' },
  { method: 'GET', path: '/data/superadmin/finance/wallets', label: 'Super Admin Wallets Overview' },
  { method: 'GET', path: '/data/superadmin/finance/refunds', label: 'Super Admin Refunds Analytics' }
];

// Update .bat
try {
  const batPath = 'test-all-apis.bat';
  if (fs.existsSync(batPath)) {
    let batContent = fs.readFileSync(batPath, 'utf8');
    for (const e of endpoints) {
      if (!batContent.includes(e.path)) {
        batContent = batContent.replace(/(call :test GET "\/data\/superadmin\/finance\/commission".*\r?\n)/, `$1call :test ${e.method} "${e.path}" "${e.label}"\n`);
      }
    }
    fs.writeFileSync(batPath, batContent);
    console.log('Updated', batPath);
  }
} catch (e) { console.error(e) }

// Update .ps1
try {
  const ps1Files = ['test_all_apis.ps1', 'test-all-apis.ps1'];
  for (const ps1Path of ps1Files) {
    if (fs.existsSync(ps1Path)) {
      let ps1Content = fs.readFileSync(ps1Path, 'utf8');
      for (const e of endpoints) {
        if (!ps1Content.includes(e.path)) {
          if (ps1Content.includes('Test-Api "GET  /superadmin/finance/commission"')) {
            ps1Content = ps1Content.replace(/(Test-Api "GET  \/superadmin\/finance\/commission".*\r?\n)/, `$1Test-Api "${e.method}  ${e.path.replace('/data', '')}" ${e.method} "$BASE${e.path}" | Out-Null\n`);
          } else {
            ps1Content = ps1Content.replace(/(Test-Api "GET" "\/data\/superadmin\/finance\/commission".*\r?\n)/, `$1Test-Api "${e.method}" "${e.path}" "${e.label}"\n`);
          }
        }
      }
      fs.writeFileSync(ps1Path, ps1Content);
      console.log('Updated', ps1Path);
    }
  }
} catch (e) { console.error(e) }

// Update .mjs
try {
  const mjsFiles = ['run-tests.mjs', 'test-all-apis.mjs'];
  for (const mjsPath of mjsFiles) {
    if (fs.existsSync(mjsPath)) {
      let mjsContent = fs.readFileSync(mjsPath, 'utf8');
      for (const e of endpoints) {
        if (!mjsContent.includes(e.path)) {
          if (mjsContent.includes("await t('GET', '/data/superadmin/finance/commission'")) {
            mjsContent = mjsContent.replace(/(await t\('GET', '\/data\/superadmin\/finance\/commission'.*\r?\n)/, `$1await t('${e.method}', '${e.path}', '${e.label}');\n`);
          } else {
            mjsContent = mjsContent.replace(/(await test\('GET', '\/data\/superadmin\/finance\/commission'.*\r?\n)/, `$1await test('${e.method}', '${e.path}', '${e.label}');\n`);
          }
        }
      }
      fs.writeFileSync(mjsPath, mjsContent);
      console.log('Updated', mjsPath);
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
          tag: 'Finance',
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
            tags: ['Finance'],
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

// Update add_endpoints.cjs
try {
  const addPath = 'add_endpoints.cjs';
  if (fs.existsSync(addPath)) {
    let content = fs.readFileSync(addPath, 'utf8');
    for (const e of endpoints) {
      if (!content.includes(e.path)) {
        content = content.replace(/(path: '\/data\/superadmin\/finance\/commission'.*\r?\n)/, `$1  { method: '${e.method}', path: '${e.path}', tag: 'Finance', summary: '${e.label}' },\n`);
      }
    }
    fs.writeFileSync(addPath, content);
    console.log('Updated', addPath);
  }
} catch (e) { console.error(e) }
