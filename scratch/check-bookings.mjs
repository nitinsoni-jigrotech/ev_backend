import pg from 'pg';
const pool = new pg.Pool({ host: '157.20.51.180', port: 5432, database: 'citrine', user: 'citrine', password: 'citrine' });

const res = await pool.query(`SELECT id, "bookingCode" FROM "Bookings" LIMIT 5`);
console.log('Bookings:', res.rows);

await pool.end();
