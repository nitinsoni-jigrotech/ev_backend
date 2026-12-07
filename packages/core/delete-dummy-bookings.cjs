const { Sequelize } = require('sequelize');
const sequelize = new Sequelize('citrine', 'citrine', 'citrine', {
  host: 'localhost',
  dialect: 'postgres',
  port: 5432
});

async function run() {
  console.log("Deleting all dummy bookings...");
  
  const [results, metadata] = await sequelize.query(`
    DELETE FROM "Bookings"
  `);
  
  console.log(`Deleted ${metadata.rowCount} dummy bookings.`);
}

run().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
