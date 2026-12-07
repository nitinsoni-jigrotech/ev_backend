const { Client } = require('pg');

async function main() {
  const client = new Client({ connectionString: 'postgres://citrine:citrine@localhost:5432/citrine' });
  await client.connect();

  const chargers = await client.query('SELECT * FROM "Chargers";');
  console.log('=== ALL CHARGERS count:', chargers.rows.length);
  chargers.rows.forEach(c => {
    console.log(`ID: ${c.id}, Name: ${c.name}, ocppId: ${c.ocppId}, stationId: ${c.stationId}, tenantId: ${c.tenantId}`);
  });

  await client.end();
}

main().catch(console.error);
