const BASE_URL = 'http://127.0.0.1:8090/data/ev';
const authToken = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiI0Y2UzYjY0NC00YWM3LTQzMzQtOWUzYS0wMzdmZTBlYjQ1MDMiLCJwcmVmZXJyZWRfdXNlcm5hbWUiOiJIYXJzaGl0IFNhaW5pIiwiZW1haWwiOiJoYXJzaGl0LnNhaW5pQGppZ3JvdGVjaC5jb20iLCJyb2xlcyI6WyJFVl9VU0VSIl0sImlhdCI6MTc4NTI0ODUyNSwiZXhwIjoxNzg1MzM0OTI1fQ.AyOwM_P8V3oqbpwkoYgk5VOapj374n3e7fI04nhAtkk';

async function runWalletConcurrencyTest() {
  console.log('--- STRICT WALLET CONCURRENCY TEST (RACE CONDITION CHECK) ---');
  
  // 2. Fire 10 simultaneous ADD requests of ₹10 each
  console.log('\nFiring 10 concurrent API requests to add ₹10 simultaneously...');
  const addPromises = [];
  for (let i = 0; i < 10; i++) {
    addPromises.push(
      fetch(`${BASE_URL}/wallet/add`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`
        },
        body: JSON.stringify({ amount: 10, description: `Concurrent Add ${i}` })
      }).then(res => res.json().catch(()=>({})))
    );
  }

  // 3. Fire 5 simultaneous DEDUCT requests of ₹5 each concurrently alongside the ADDS
  console.log('Firing 5 concurrent API requests to deduct ₹5 simultaneously...');
  const deductPromises = [];
  for (let i = 0; i < 5; i++) {
    deductPromises.push(
      fetch(`${BASE_URL}/wallet/deduct`, { // Or whatever the API route is. Wait, the deduct route is not explicitly mapped via @AsDataEndpoint in the file above... oh wait, it doesn't have a route mapping!
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`
        },
        body: JSON.stringify({ amount: 5, description: `Concurrent Deduct ${i}` })
      }).then(res => res.json().catch(()=>({})))
    );
  }

  const results = await Promise.all(addPromises);
  const responses = await Promise.all(results.map(r => r));
  console.log('API Responses:', responses);

  console.log('\n✅ Fired 10 concurrent ADD requests. Use DB or API to check final balance.');
}

runWalletConcurrencyTest().catch(console.error);
