const http = require('http');

const token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJPV04tMzEzIiwicHJlZmVycmVkX3VzZXJuYW1lIjoiSmFraGFyICIsImVtYWlsIjoic3VyYWoucHJhamFwYXRAamlncm90ZWNoLmNvbSIsInJvbGVzIjpbIlNUQVRJT05fT1dORVIiXSwidGVuYW50X2lkIjoiMSIsInNlc3Npb25JZCI6IjE3NDcyMzQ3LTY5ODYtNDk1Yi04YTNjLTQ4Y2JmYjVkNjdhMSIsImlhdCI6MTc4NTUzMzQzMCwiZXhwIjoxNzg1NjE5ODMwfQ.We2mtCbMRFWcx6Mv-BRLnYqgBYc7R_yALQS7e4cve6M";

function req(path, method = 'POST', body = null) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'localhost',
      port: 8081,
      path: path,
      method: method,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    };

    const request = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => resolve({ status: res.statusCode, data }));
    });

    request.on('error', reject);

    if (body) request.write(JSON.stringify(body));
    request.end();
  });
}

async function test() {
  const dummyBookingId = "b9118cd7-1f4a-43d9-a719-58d042be68e2"; // Example UUID format, will test real DB error message
  console.log("Testing POST /data/ev/charging/test/set-limit");
  console.log(await req('/data/ev/charging/test/set-limit', 'POST', { limitAmount: 100 }));
  
  console.log("Testing POST /data/ev/charging/test/start");
  console.log(await req('/data/ev/charging/test/start', 'POST', {}));
  
  console.log("Testing GET /data/ev/charging/test/live");
  console.log(await req('/data/ev/charging/test/live', 'GET'));

  console.log("Testing POST /data/ev/charging/test/pause");
  console.log(await req('/data/ev/charging/test/pause', 'POST', {}));
  
  console.log("Testing POST /data/ev/charging/test/resume");
  console.log(await req('/data/ev/charging/test/resume', 'POST', {}));
  
  console.log("Testing POST /data/ev/charging/test/stop");
  console.log(await req('/data/ev/charging/test/stop', 'POST', {}));
}

test();
