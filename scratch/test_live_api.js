const https = require('https');

const data = JSON.stringify({ mobile: '6868606068' });

const options = {
  hostname: 'api.jakharspowerpoint.com',
  port: 443,
  path: '/data/auth/send-otp',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': data.length
  }
};

const req = https.request(options, (res) => {
  console.log('STATUS CODE:', res.statusCode);
  console.log('HEADERS:', res.headers);
  let body = '';
  res.on('data', (chunk) => body += chunk);
  res.on('end', () => console.log('BODY:', body));
});

req.on('error', (e) => console.error(e));
req.write(data);
req.end();
