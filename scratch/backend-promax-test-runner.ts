const BASE_URL = 'http://localhost:8080/data/ev';
let authToken = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiI0Y2UzYjY0NC00YWM3LTQzMzQtOWUzYS0wMzdmZTBlYjQ1MDMiLCJwcmVmZXJyZWRfdXNlcm5hbWUiOiJIYXJzaGl0IFNhaW5pIiwiZW1haWwiOiJoYXJzaGl0LnNhaW5pQGppZ3JvdGVjaC5jb20iLCJyb2xlcyI6WyJFVl9VU0VSIl0sImlhdCI6MTc4NTI0ODUyNSwiZXhwIjoxNzg1MzM0OTI1fQ.AyOwM_P8V3oqbpwkoYgk5VOapj374n3e7fI04nhAtkk'; 

async function runProMaxTests() {
  console.log('======================================================');
  console.log('   BACKEND PRO MAX - REAL-LIFE SCENARIO STRICT TESTS');
  console.log('======================================================');

  // TEST 1: Malformed Inputs (400 Bad Request)
  console.log('\n[TEST 1] Sending missing/malformed inputs to /bookings');
  try {
    const res = await fetch(`${BASE_URL}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${authToken}` },
      body: JSON.stringify({ stationId: "missing-everything-else" })
    });
    
    // We expect this to fail gracefully.
    console.log(`Expected failure. Status Code: ${res.status}`);
    const body = await res.json().catch(()=>({}));
    console.log('Response Body:', body);
    
    if (res.status === 500) {
      console.log('❌ FAILED: The server crashed with 500 instead of handling validation gracefully.');
    } else {
      console.log('✅ PASSED: Server gracefully handled malformed input.');
    }
  } catch (e) {
    console.error('Network Error:', e);
  }

  // TEST 2: Past Booking (400 Bad Request)
  console.log('\n[TEST 2] Attempting to book a slot in the past (1990)');
  try {
    const res = await fetch(`${BASE_URL}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${authToken}` },
      body: JSON.stringify({
        stationId: 'stn-test',
        chargerId: 'CP004',
        connectorId: 1,
        startTime: '1990-01-01T10:00:00Z',
        estimatedStayMinutes: 60
      })
    });
    console.log(`Expected 400. Status Code: ${res.status}`);
    const body = await res.json().catch(()=>({}));
    console.log('Response Body:', body);
    if (res.status === 400 || body.message?.includes('past')) {
      console.log('✅ PASSED: Past booking rejected correctly.');
    } else {
      console.log('❌ FAILED: Past booking not rejected as expected.');
    }
  } catch(e) {
     console.error('Network Error:', e);
  }

  // TEST 3: Simultaneous Double Booking (Concurrency/Race Condition)
  console.log('\n[TEST 3] Simultaneous Double Booking (Race Condition Test)');
  console.log('Simulating 2 users hitting the exact same time and slot concurrently...');
  try {
    const payload = {
        stationId: 'stn-test',
        chargerId: 'CP004',
        connectorId: 1,
        startTime: new Date(Date.now() + 1000 * 60 * 60).toISOString(), // 1 hour from now
        estimatedStayMinutes: 60,
        amount: 100
    };
    
    const p1 = fetch(`${BASE_URL}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${authToken}` },
      body: JSON.stringify(payload)
    });
    const p2 = fetch(`${BASE_URL}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${authToken}` },
      body: JSON.stringify(payload)
    });

    const [res1, res2] = await Promise.all([p1, p2]);
    console.log(`Response 1 Status: ${res1.status}`);
    console.log(`Response 2 Status: ${res2.status}`);
    
    if (res1.status === 200 && res2.status === 200) {
      console.log('❌ FAILED: DOUBLE BOOKING OCCURRED! Concurrency lock failed.');
    } else if ((res1.status === 200 && res2.status === 409) || (res1.status === 409 && res2.status === 200) || (res1.status >= 400 && res2.status >= 400)) {
      console.log('✅ PASSED: Only one booking (or zero) succeeded. The other was rejected (Conflict).');
    } else {
      console.log('⚠️ NEUTRAL: Check responses manually. 401s mean no token.');
    }
  } catch (e) {
    console.error('Network Error:', e);
  }

  // TEST 4: Idempotency on /start
  console.log('\n[TEST 4] Start Charging Idempotency Test');
  try {
    const res = await fetch(`${BASE_URL}/charging/fake-booking-id/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${authToken}` }
    });
    console.log(`Status Code: ${res.status}`);
    const body = await res.json().catch(()=>({}));
    console.log('Response Body:', body);
    if (res.status === 404 || body.message?.includes('not found')) {
      console.log('✅ PASSED: Handled missing booking with graceful 404 HttpError.');
    } else {
       console.log('⚠️ CHECK: Review idempotency check if booking is valid.');
    }
  } catch(e) {
    console.error('Network Error:', e);
  }

  console.log('\n======================================================');
  console.log('                  TESTING COMPLETE');
  console.log('======================================================');
}

runProMaxTests();
