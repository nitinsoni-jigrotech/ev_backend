const { Client } = require('pg');

async function main() {
  const client = new Client({
    connectionString: 'postgresql://citrine:citrine@localhost:5432/citrine'
  });

  try {
    await client.connect();
    
    const query = `
      SELECT table_name, constraint_name, constraint_type 
      FROM information_schema.table_constraints 
      WHERE table_schema = 'public' 
        AND (constraint_name LIKE '%station%' OR table_name LIKE '%Certificate%')
      ORDER BY table_name, constraint_name;
    `;
    
    const res = await client.query(query);
    console.log('Constraints matching query:', res.rows);

  } catch (err) {
    console.error(err);
  } finally {
    await client.end();
  }
}

main();
