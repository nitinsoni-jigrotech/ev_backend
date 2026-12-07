const { Sequelize } = require('sequelize');
const sequelize = new Sequelize('citrine', 'citrine', 'citrine', {
  host: 'localhost',
  dialect: 'postgres',
  port: 5432
});

async function run() {
  const stations = await sequelize.query('SELECT id, "ownerId" FROM "Stations"');
  console.log("Stations Owner IDs:", JSON.stringify(stations[0], null, 2));
}

run().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
