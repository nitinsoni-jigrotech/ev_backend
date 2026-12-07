import pg from 'pg';
const { Client } = pg;
const client = new Client({ user: 'citrine', host: '127.0.0.1', database: 'citrine', password: 'citrine', port: 5432 });
async function run() {
  await client.connect();
  const res = await client.query('SELECT DISTINCT title, description FROM "WalletTransactions";');
  console.log('Distinct titles/descriptions in WalletTransactions:', res.rows);
  
  const sample = await client.query('SELECT * FROM "WalletTransactions" ORDER BY "createdAt" DESC LIMIT 10;');
  console.log('Sample WalletTransactions:', sample.rows);
  await client.end();
}
run().catch(console.error);
