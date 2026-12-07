const http = require('http');

function makeRequest(path, method = 'GET', data = null, token = null) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'localhost',
      port: 8080,
      path: path,
      method: method,
      headers: {
        'Content-Type': 'application/json'
      }
    };
    if (token) {
      options.headers['Authorization'] = 'Bearer ' + token;
    }

    const req = http.request(options, res => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => resolve(JSON.parse(body)));
    });

    req.on('error', error => reject(error));

    if (data) {
      req.write(JSON.stringify(data));
    }
    req.end();
  });
}

async function run() {
  console.log('Logging in as Admin...');
  const adminLogin = await makeRequest('/data/auth/login', 'POST', { email: 'admin@jakhar.com', password: 'admin123' });
  console.log('Admin login:', adminLogin.success ? 'Success' : 'Failed', 'Role:', adminLogin.user?.role, 'Tenant:', adminLogin.user?.tenantId);
  
  if (adminLogin.token) {
    console.log('Fetching users for Admin...');
    const users = await makeRequest('/data/admin/users', 'GET', null, adminLogin.token);
    console.log('Admin Users count:', users.length);
  }
}

run();
