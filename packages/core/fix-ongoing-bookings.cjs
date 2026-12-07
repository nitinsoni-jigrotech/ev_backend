const { Sequelize } = require('sequelize');
const sequelize = new Sequelize('citrine', 'citrine', 'citrine', {
  host: 'localhost',
  dialect: 'postgres',
  port: 5432
});

async function run() {
  console.log("Updating old 'ongoing' bookings to 'completed'...");
  
  const [results, metadata] = await sequelize.query(`
    UPDATE "Bookings" 
    SET "status" = 'completed', "endTime" = NOW(), "updatedAt" = NOW() 
    WHERE "status" = 'ongoing'
  `);
  
  console.log(`Updated ${metadata.rowCount} old stuck bookings to completed.`);
}

run().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
