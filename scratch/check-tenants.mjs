import pg from 'pg';
const { Pool } = pg;
const pool = new Pool({ host: '157.20.51.180', port: 5432, database: 'citrine', user: 'citrine', password: 'citrine' });

// Check admin users and their password hashes
const admins = await pool.query(`SELECT id, email, role, "tenantId", LEFT(password, 20) as pwd_prefix FROM "Users" WHERE role IN ('ADMIN','SUPER_ADMIN') ORDER BY "createdAt" DESC LIMIT 10`);
console.log('ADMIN Users with password prefix:\n', JSON.stringify(admins.rows, null, 2));

// Common hashes to match
const hashes = {
  'Admin@123': 'e86f78a8a3caf0b60d8e74e5942aa6d86dc150cd3c03338aef25b7d2d7e3acc7',
  'Jakhar@123': 'a26ecb6c2ee54945b46fce80df53357767034c359bf0af04a3b1a93073647264',
};
console.log('\nExpected hash prefixes:');
Object.entries(hashes).forEach(([p, h]) => console.log(`  ${p}: ${h.substring(0, 20)}`));

await pool.end();
