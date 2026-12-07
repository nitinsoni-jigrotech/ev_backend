const { Client } = require('pg');

async function main() {
  const client = new Client({ connectionString: 'postgres://citrine:citrine@localhost:5432/citrine' });
  await client.connect();

  const tables = await client.query(`
    SELECT table_name 
    FROM information_schema.tables 
    WHERE table_schema='public';
  `);

  for (const t of tables.rows) {
    const tableName = t.table_name;
    try {
      const res = await client.query(`SELECT * FROM "${tableName}";`);
      for (const row of res.rows) {
        const str = JSON.stringify(row);
        if (str.toUpperCase().includes('DIN')) {
          console.log(`FOUND 'DIN' in table "${tableName}":`, row);
        }
      }
    } catch (e) {
      // ignore
    }
  }

  await client.end();
}

main().catch(console.error);
