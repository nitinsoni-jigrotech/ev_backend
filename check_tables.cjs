const { Client } = require('pg');

async function main() {
  const client = new Client({
    connectionString: 'postgresql://citrine:citrine@localhost:5432/citrine'
  });

  try {
    await client.connect();
    console.log('Connected!');

    // Get applied migrations
    const migrationsRes = await client.query('SELECT * FROM "SequelizeMeta"');
    console.log('Applied Migrations:', migrationsRes.rows.map(r => r.name));

    // Check tables list
    const tablesRes = await client.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public'
    `);
    console.log('Tables:', tablesRes.rows.map(r => r.table_name));

    // Check constraints on InstalledCertificates
    const constraintsRes = await client.query(`
      SELECT constraint_name, constraint_type
      FROM information_schema.table_constraints
      WHERE table_schema = 'public' AND table_name = 'InstalledCertificates'
    `);
    console.log('InstalledCertificates Constraints:', constraintsRes.rows);

  } catch (err) {
    console.error(err);
  } finally {
    await client.end();
  }
}

main();
