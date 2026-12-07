const { Client } = require('pg');

async function main() {
  const client = new Client({ connectionString: 'postgres://citrine:citrine@localhost:5432/citrine' });
  await client.connect();

  try {
    const chargers = await client.query('SELECT * FROM "Chargers" LIMIT 10;');
    console.log('=== CHARGERS ===', chargers.rows);
  } catch (e) {
    console.log('Chargers table err:', e.message);
  }

  try {
    const stations = await client.query('SELECT id, name, "ownerId" FROM "Stations" LIMIT 10;');
    console.log('=== STATIONS ===', stations.rows);
  } catch (e) {
    console.log('Stations table err:', e.message);
  }

  try {
    const bookings = await client.query('SELECT id, "stationId", "chargerId", amount, "connectorType" FROM "Bookings" LIMIT 10;');
    console.log('=== BOOKINGS ===', bookings.rows);
  } catch (e) {
    console.log('Bookings table err:', e.message);
  }

  await client.end();
}

main().catch(console.error);
