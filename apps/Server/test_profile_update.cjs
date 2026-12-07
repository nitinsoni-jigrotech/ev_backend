const http = require('http');
const jwt = require('jsonwebtoken');

const JWT_SECRET = 'citrineos-default-secret-key-change-me-in-production';

function makeRequest(path, method, data, token) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(data);
    const options = {
      hostname: 'localhost',
      port: 8080,
      path,
      method,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        ...(token ? { 'Authorization': `Bearer ${token}` } : {})
      }
    };

    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(body) });
        } catch (e) {
          resolve({ status: res.statusCode, data: body });
        }
      });
    });

    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

async function testAll() {
  console.log('--- TESTING PROFILE UPDATES ---');

  // 1. Station Owner
  const ownerToken = jwt.sign({ id: 'OWN_001', email: 'stationowner@jakhar.com', role: 'STATION_OWNER', tenantId: 1 }, JWT_SECRET);
  console.log('\n[1] Station Owner Profile Update (Wrapped Payload)');
  const res1 = await makeRequest('/api/station-owner/settings/profile', 'PUT', {
    section: 'Profile',
    data: { name: 'Updated Station Owner', altPhone: '9998887770', city: 'Jaipur' }
  }, ownerToken);
  console.log('Response 1:', res1.status, res1.data);

  console.log('\n[2] Station Owner Profile Update (Flat Payload)');
  const res2 = await makeRequest('/api/station-owner/settings/profile', 'PUT', {
    name: 'Updated Station Owner Flat', altPhone: '9998887771'
  }, ownerToken);
  console.log('Response 2:', res2.status, res2.data);

  // 2. Admin Profile Update
  const adminToken = jwt.sign({ id: 'user-admin-01', email: 'admin@evcharger.com', role: 'ADMIN', tenantId: 1 }, JWT_SECRET);
  console.log('\n[3] Admin Profile Update');
  const res3 = await makeRequest('/data/admin/settings/profile', 'PUT', {
    name: 'Updated Admin User', altPhone: '9876543210'
  }, adminToken);
  console.log('Response 3:', res3.status, res3.data);

  // 3. Auth Profile Update
  console.log('\n[4] Auth Profile Update');
  const res4 = await makeRequest('/data/auth/profile/update', 'PUT', {
    name: 'Updated Auth User'
  }, ownerToken);
  console.log('Response 4:', res4.status, res4.data);

  // 4. Technician Profile Update
  const techToken = jwt.sign({ id: 'tech-1', email: 'technician@jakhar.com', role: 'TECHNICIAN' }, JWT_SECRET);
  console.log('\n[5] Technician Profile Update');
  const res5 = await makeRequest('/api/technician/settings/profile', 'PUT', {
    section: 'Profile',
    data: { name: 'Updated Technician Name', altPhone: '9123456789' }
  }, techToken);
  console.log('Response 5:', res5.status, res5.data);
}

testAll().catch(console.error);
