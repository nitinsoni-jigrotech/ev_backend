const { Sequelize } = require('sequelize');
const sequelize = new Sequelize('citrine', 'citrine', 'citrine', {
  host: 'localhost',
  dialect: 'postgres',
  port: 5432
});

async function run() {
  const users = await sequelize.query('SELECT id, name, email, role, "tenantId" FROM "Users"');
  console.log("Users:", JSON.stringify(users[0], null, 2));

  const bookings = await sequelize.query('SELECT id, "userId", "stationId" FROM "Bookings"');
  console.log("Bookings:", JSON.stringify(bookings[0], null, 2));
  
  const stations = await sequelize.query('SELECT id, "tenantId", name FROM "Stations"');
  console.log("Stations:", JSON.stringify(stations[0], null, 2));
}

run().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
