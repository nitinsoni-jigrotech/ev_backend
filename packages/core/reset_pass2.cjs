const { Client } = require('pg');
const crypto = require('crypto');

const client = new Client({
  host: '157.20.51.180',
  port: 6433,
  database: 'citrine',
  user: 'citrine',
  password: 'citrine',
});

async function run() {
  await client.connect();
  
  try {
    const password = 'password1234';
    const hashedPassword = crypto.createHash('sha256').update(password).digest('hex');
    console.log('Setting password to:', password, 'with hash:', hashedPassword);
    
    const res = await client.query(`UPDATE "Users" SET password = $1 WHERE email = 'nitinsoni.dev@gmail.com'`, [hashedPassword]);
    console.log('Update result:', res.rowCount, 'rows affected.');
  } catch(e) {
    console.error(e);
  } finally {
    await client.end();
  }
}

run().catch(console.error);
