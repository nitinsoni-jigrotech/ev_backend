const { Client } = require('pg');

const client = new Client({
  host: '157.20.51.180',
  port: 6433,
  database: 'citrine',
  user: 'citrine',
  password: 'citrine'
});

async function run() {
  try {
    await client.connect();
    console.log("Connected to DB");
    const res = await client.query('ALTER TABLE "Users" ALTER COLUMN "avatar" TYPE TEXT;');
    console.log("Alter success:", res);
  } catch (err) {
    console.error("Alter error:", err);
  } finally {
    await client.end();
  }
}

run();
