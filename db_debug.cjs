const { Client } = require('pg');

async function debugStations() {
  const client = new Client({
    connectionString: 'postgresql://citrine:citrine@localhost:5432/citrine'
  });

  try {
    await client.connect();
    console.log('Connected to DB');
    const res = await client.query('SELECT id, name, "ownerId", status FROM "Stations"');
    console.log('Stations rows:');
    console.log(JSON.stringify(res.rows, null, 2));
  } catch (err) {
    console.error('Error debugging:', err);
  } finally {
    await client.end();
  }
}

debugStations();
