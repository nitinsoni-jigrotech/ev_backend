const { Sequelize } = require('sequelize');
const sequelize = new Sequelize('citrine', 'citrine', 'citrine', {
  host: 'localhost',
  dialect: 'postgres',
  port: 5432
});

async function run() {
  const bookings = await sequelize.query('SELECT * FROM "Bookings"');
  console.log("All Bookings:", JSON.stringify(bookings[0], null, 2));
}

run().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
