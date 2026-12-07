const { Client } = require('pg');

const client = new Client({
  host: '157.20.51.180',
  port: 6433,
  database: 'citrine',
  user: 'citrine',
  password: 'citrine',
});

async function run() {
  await client.connect();
  const res = await client.query("SELECT id, email, password, role, status FROM \"User\" WHERE email = 'nitinsoni.dev@gmail.com'");
  console.log('Result:', res.rows[0]);
  await client.end();
}

run().catch(console.error);
