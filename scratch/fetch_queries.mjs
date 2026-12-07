import fs from 'fs';

async function fetchQueries() {
  console.log("Logging in as Super Admin...");
  const loginRes = await fetch('https://api.jakharspowerpoint.com/data/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'superadmin@jakhar.com', password: 'admin123' })
  });
  
  if (!loginRes.ok) {
    console.error("Login failed:", await loginRes.text());
    return;
  }
  
  const loginData = await loginRes.json();
  const token = loginData.data?.token || loginData.token;
  
  if (!token) {
    console.error("Token not found in login response:", loginData);
    return;
  }
  
  console.log("Successfully logged in! Fetching queries...");
  
  const queriesRes = await fetch('https://api.jakharspowerpoint.com/data/superadmin/website/queries', {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${token}`
    }
  });
  
  if (!queriesRes.ok) {
    console.error("Failed to fetch queries:", await queriesRes.text());
    return;
  }
  
  const queries = await queriesRes.json();
  console.log("\n====== SUBMITTED QUERIES ======\n");
  console.log(JSON.stringify(queries, null, 2));
  console.log("\n===============================");
}

fetchQueries();
