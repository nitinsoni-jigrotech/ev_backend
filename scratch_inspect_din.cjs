const { Client } = require('pg');

async function main() {
  const client = new Client({ connectionString: 'postgres://citrine:citrine@localhost:5432/citrine' });
  await client.connect();

  console.log('=== ALL CHARGERS IN DB ===');
  const chargers = await client.query('SELECT * FROM "Chargers";');
  console.log(chargers.rows);

  console.log('=== ALL STATIONS IN DB ===');
  const stations = await client.query('SELECT * FROM "Stations";');
  console.log(stations.rows);

  console.log('=== ALL BOOKINGS IN DB ===');
  const bookings = await client.query('SELECT * FROM "Bookings";');
  console.log(bookings.rows);

  await client.end();
}

main().catch(console.error);
