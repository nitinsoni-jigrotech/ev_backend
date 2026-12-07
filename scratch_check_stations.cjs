const { Client } = require('pg');

async function main() {
  const client = new Client({ connectionString: 'postgres://citrine:citrine@localhost:5432/citrine' });
  await client.connect();

  const res = await client.query('SELECT id, name, email, mobile, role, "createdAt" FROM "Users" WHERE role ILIKE \'%owner%\' ORDER BY "createdAt" DESC;');
  console.log('=== STATION OWNERS IN DB ===');
  console.log(res.rows);

  await client.end();
}

main().catch(console.error);
