const fs = require('fs');
const path = require('path');

const endpointObj = {
  method: 'POST',
  path: '/data/admin/marketing/offers',
  tag: 'Admin Phase 1',
  summary: 'Admin Create Marketing Offer'
};

const swaggerPostObj = {
  tags: ["Admin Phase 1"],
  summary: "Admin Create Marketing Offer",
  responses: { "200": { "description": "Success" } }
};

// 1. _endpoints.json
try {
  const p = path.join(__dirname, '_endpoints.json');
  const data = JSON.parse(fs.readFileSync(p, 'utf8'));
  const exists = data.some(e => e.path === endpointObj.path && e.method === endpointObj.method);
  if (!exists) {
    // Find where the GET is and insert after it
    const getIdx = data.findIndex(e => e.path === endpointObj.path && e.method === 'GET');
    if (getIdx !== -1) {
      data.splice(getIdx + 1, 0, endpointObj);
    } else {
      data.push(endpointObj);
    }
    fs.writeFileSync(p, JSON.stringify(data, null, 2), 'utf8');
    console.log('Updated _endpoints.json');
  }
} catch (e) { console.error('Error in _endpoints.json', e.message); }

// 2. Swagger files
const swaggerFiles = ['_swagger.json', 'test_swagger.json', 'swagger_output.json'];
for (const sf of swaggerFiles) {
  try {
    const p = path.join(__dirname, sf);
    if (!fs.existsSync(p)) continue;
    const data = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (data.paths && data.paths['/data/admin/marketing/offers']) {
      if (!data.paths['/data/admin/marketing/offers'].post) {
        data.paths['/data/admin/marketing/offers'].post = swaggerPostObj;
        fs.writeFileSync(p, JSON.stringify(data, null, 2), 'utf8');
        console.log(`Updated ${sf}`);
      }
    }
  } catch (e) { console.error(`Error in ${sf}`, e.message); }
}

// 3. test-all-apis.bat
try {
  const p = path.join(__dirname, 'test-all-apis.bat');
  if (fs.existsSync(p)) {
    let content = fs.readFileSync(p, 'utf8');
    if (!content.includes('POST "/data/admin/marketing/offers"')) {
      content = content.replace(
        'call :test GET "/data/admin/marketing/offers" "Admin Marketing Offers"',
        'call :test GET "/data/admin/marketing/offers" "Admin Marketing Offers"\ncall :test POST "/data/admin/marketing/offers" "Admin Create Marketing Offer"'
      );
      fs.writeFileSync(p, content, 'utf8');
      console.log('Updated test-all-apis.bat');
    }
  }
} catch (e) { console.error(e.message); }

// 4. test_all_apis.ps1
try {
  const p = path.join(__dirname, 'test_all_apis.ps1');
  if (fs.existsSync(p)) {
    let content = fs.readFileSync(p, 'utf8');
    if (!content.includes('POST  /admin/marketing/offers')) {
      content = content.replace(
        'Test-Api "GET  /admin/marketing/offers" GET "$BASE/data/admin/marketing/offers" | Out-Null',
        'Test-Api "GET  /admin/marketing/offers" GET "$BASE/data/admin/marketing/offers" | Out-Null\nTest-Api "POST  /admin/marketing/offers" POST "$BASE/data/admin/marketing/offers" | Out-Null'
      );
      fs.writeFileSync(p, content, 'utf8');
      console.log('Updated test_all_apis.ps1');
    }
  }
} catch (e) { console.error(e.message); }

// 5. test-all-apis.ps1
try {
  const p = path.join(__dirname, 'test-all-apis.ps1');
  if (fs.existsSync(p)) {
    let content = fs.readFileSync(p, 'utf8');
    if (!content.includes('POST" "/data/admin/marketing/offers"')) {
      content = content.replace(
        'Test-Api "GET" "/data/admin/marketing/offers" "Admin Marketing Offers"',
        'Test-Api "GET" "/data/admin/marketing/offers" "Admin Marketing Offers"\nTest-Api "POST" "/data/admin/marketing/offers" "Admin Create Marketing Offer"'
      );
      fs.writeFileSync(p, content, 'utf8');
      console.log('Updated test-all-apis.ps1');
    }
  }
} catch (e) { console.error(e.message); }

// 6. test-all-apis.mjs
try {
  const p = path.join(__dirname, 'test-all-apis.mjs');
  if (fs.existsSync(p)) {
    let content = fs.readFileSync(p, 'utf8');
    if (!content.includes("'POST', '/data/admin/marketing/offers'")) {
      content = content.replace(
        "await test('GET', '/data/admin/marketing/offers', 'Admin Marketing Offers');",
        "await test('GET', '/data/admin/marketing/offers', 'Admin Marketing Offers');\nawait test('POST', '/data/admin/marketing/offers', 'Admin Create Marketing Offer');"
      );
      fs.writeFileSync(p, content, 'utf8');
      console.log('Updated test-all-apis.mjs');
    }
  }
} catch (e) { console.error(e.message); }

// 7. run-tests.mjs
try {
  const p = path.join(__dirname, 'run-tests.mjs');
  if (fs.existsSync(p)) {
    let content = fs.readFileSync(p, 'utf8');
    if (!content.includes("'POST', '/data/admin/marketing/offers'")) {
      content = content.replace(
        "await t('GET', '/data/admin/marketing/offers', 'Admin Marketing Offers');",
        "await t('GET', '/data/admin/marketing/offers', 'Admin Marketing Offers');\nawait t('POST', '/data/admin/marketing/offers', 'Admin Create Marketing Offer');"
      );
      fs.writeFileSync(p, content, 'utf8');
      console.log('Updated run-tests.mjs');
    }
  }
} catch (e) { console.error(e.message); }
