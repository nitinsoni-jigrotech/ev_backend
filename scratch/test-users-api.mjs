/**
 * Quick test: call /data/admin/users API and see what comes back
 * Run: node scratch/test-users-api.mjs
 */
// Node v18+ has global fetch
const BASE = 'http://localhost:8080';
const EMAIL = 'jakhar@admin.com'; // Change to actual admin email
const PASSWORD = '12345678';

// Step 1: Login
const loginRes = await fetch(`${BASE}/data/admin/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD })
});
const loginData = await loginRes.json();
console.log('Login status:', loginRes.status);
if (!loginData.token) {
  console.error('Login failed:', loginData);
  process.exit(1);
}
const token = loginData.token;
console.log('Token acquired. User:', loginData.user?.email, '| tenantId in DB:', loginData.user?.tenantId);
console.log('');

// Step 2: Decode JWT payload
const [, payloadB64] = token.split('.');
const jwtPayload = JSON.parse(Buffer.from(payloadB64, 'base64').toString());
console.log('JWT payload:', JSON.stringify(jwtPayload));
console.log('');

// Step 3: Fetch users
const usersRes = await fetch(`${BASE}/data/admin/users`, {
  headers: { 'Authorization': `Bearer ${token}` }
});
console.log('GET /data/admin/users status:', usersRes.status);
const usersData = await usersRes.json();
console.log('Response type:', typeof usersData, Array.isArray(usersData) ? `array[${usersData.length}]` : '');
if (Array.isArray(usersData)) {
  console.log('Users count:', usersData.length);
  if (usersData.length > 0) {
    console.log('First user:', JSON.stringify({ id: usersData[0].id, role: usersData[0].role, name: usersData[0].name }));
  }
} else {
  console.log('Full response:', JSON.stringify(usersData).substring(0, 500));
}
