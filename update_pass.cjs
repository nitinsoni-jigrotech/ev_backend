const { Client } = require('pg');
const client = new Client({
  host: '157.20.51.180',
  port: 6433,
  user: 'citrine',
  password: 'citrine',
  database: 'citrine'
});

client.connect().then(() => {
  return client.query(`UPDATE "Users" SET password = 'ef797c8118f02dfb649607dd5d3f8c7623048c9c063d532cc95c5ed7a898a64f' WHERE email = 'vishal.pareek@jigrotech.com'`);
}).then(res => {
  console.log("Updated password to 12345678");
  client.end();
}).catch(console.error);
