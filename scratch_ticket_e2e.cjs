const http = require('http');

const PORT = 8090;

function makeRequest(options, postData) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => body += chunk);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          resolve({ statusCode: res.statusCode, data: parsed });
        } catch (e) {
          resolve({ statusCode: res.statusCode, text: body });
        }
      });
    });
    req.on('error', reject);
    if (postData) req.write(JSON.stringify(postData));
    req.end();
  });
}

async function runTest() {
  console.log(`=== STARTING END-TO-END SUPPORT TICKET FLOW TEST (Port ${PORT}) ===\n`);

  const headers = {
    'Content-Type': 'application/json',
    'x-user-id': 'test-user-e2e-id-12345',
  };

  // Step 1: Get Categories
  console.log('Step 1: Fetching Ticket Categories...');
  const catRes = await makeRequest({
    hostname: '127.0.0.1',
    port: PORT,
    path: '/data/ev/reference/ticket-categories',
    method: 'GET',
    headers,
  });
  console.log('Categories Response:', catRes.statusCode, JSON.stringify(catRes.data));

  // Step 2: Create Ticket WITHOUT stationId (station optional)
  console.log('\nStep 2: Creating Support Ticket WITHOUT stationId (station optional)...');
  const createWithoutStationRes = await makeRequest({
    hostname: '127.0.0.1',
    port: PORT,
    path: '/data/ev/support',
    method: 'POST',
    headers,
  }, {
    category: 'Payment & Wallet',
    subCategory: 'Refund not received',
    description: 'Payment was deducted of Rs 500 but refund was not processed',
    contactEmail: 'user@example.com',
  });
  console.log('Create Without Station Response:', createWithoutStationRes.statusCode, JSON.stringify(createWithoutStationRes.data));
  const ticketId = createWithoutStationRes.data?.data?.ticket?.id || createWithoutStationRes.data?.ticket?.id;

  if (!ticketId) {
    console.error('FAILED: Ticket ID not returned!');
    process.exit(1);
  }

  // Step 3: Fetch Ticket By ID
  console.log(`\nStep 3: Fetching Ticket details for ID: ${ticketId}...`);
  const getRes = await makeRequest({
    hostname: '127.0.0.1',
    port: PORT,
    path: `/data/ev/support/item/${ticketId}`,
    method: 'GET',
    headers,
  });
  console.log('Fetch Ticket Response:', getRes.statusCode, JSON.stringify(getRes.data));

  // Step 4: Reply to Ticket
  console.log(`\nStep 4: Adding Reply to Ticket ${ticketId}...`);
  const replyRes = await makeRequest({
    hostname: '127.0.0.1',
    port: PORT,
    path: `/data/ev/support/${ticketId}/reply`,
    method: 'POST',
    headers,
  }, {
    message: 'Here is my transaction ref number TXN987654321',
    sender: 'user',
  });
  console.log('Reply Response:', replyRes.statusCode, JSON.stringify(replyRes.data));

  // Step 5: Update Ticket Status to in_progress
  console.log(`\nStep 5: Updating Ticket status to "in_progress"...`);
  const statusRes = await makeRequest({
    hostname: '127.0.0.1',
    port: PORT,
    path: `/data/ev/support/${ticketId}/status`,
    method: 'PUT',
    headers,
  }, {
    status: 'in_progress',
    note: 'Support executive assigned to investigate bank refund',
  });
  console.log('Status Update Response:', statusRes.statusCode, JSON.stringify(statusRes.data));

  // Step 6: Resolve Ticket
  console.log(`\nStep 6: Marking Ticket as RESOLVED...`);
  const resolveRes = await makeRequest({
    hostname: '127.0.0.1',
    port: PORT,
    path: `/data/ev/support/${ticketId}/resolve`,
    method: 'PUT',
    headers,
  }, {
    resolutionNote: 'Refund of Rs 500 processed back to original payment source. Reference: RRN11223344.',
  });
  console.log('Resolve Response:', resolveRes.statusCode, JSON.stringify(resolveRes.data));

  // Step 7: Final Verification
  console.log(`\nStep 7: Final Ticket Verification for ID: ${ticketId}...`);
  const finalGetRes = await makeRequest({
    hostname: '127.0.0.1',
    port: PORT,
    path: `/data/ev/support/item/${ticketId}`,
    method: 'GET',
    headers,
  });
  console.log('Final Ticket State:', finalGetRes.statusCode, JSON.stringify(finalGetRes.data));

  const finalStatus = finalGetRes.data?.status || finalGetRes.data?.data?.ticket?.status;
  if (finalStatus === 'resolved' || finalGetRes.data?.status === 'resolved') {
    console.log('\n SUCCESS: END-TO-END SUPPORT TICKET FLOW (CREATE -> REPLY -> IN_PROGRESS -> RESOLVED) PASSED 100%!');
  } else {
    console.error('\n FAILED: Final status is not resolved!', finalStatus);
    process.exit(1);
  }
}

runTest().catch(console.error);
