const { Client } = require('pg');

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
    const res = await client.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
    console.log('Tables:', res.rows.map(r => r.table_name));
    
    // The table name used by Sequelize might be "Users" (plural) due to freezeTableName: false, or "User"
    const tables = res.rows.map(r => r.table_name);
    let tableName = tables.find(t => t.toLowerCase() === 'user' || t.toLowerCase() === 'users');
    
    if (tableName) {
      const res2 = await client.query(`SELECT id, email, password, role, status FROM "${tableName}" WHERE email = 'nitinsoni.dev@gmail.com'`);
      console.log('Result from', tableName, ':', res2.rows[0]);
    } else {
      console.log('No user table found');
    }
  } catch(e) {
    console.error(e);
  } finally {
    await client.end();
  }
}

run().catch(console.error);
