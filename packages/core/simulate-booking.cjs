const { Sequelize } = require('sequelize');
const sequelize = new Sequelize('citrine', 'citrine', 'citrine', {
  host: 'localhost',
  dialect: 'postgres',
  port: 5432
});

async function run() {
  console.log("Simulating a new live charging session from mobile...");
  
  // Insert a new booking representing a mobile app charging session
  await sequelize.query(`
    INSERT INTO "Bookings" (
      id, "userId", "stationId", "createdAt", "updatedAt", "status", "amount", 
      "ownerId", "customerName", "chargingType", "durationMinutes"
    )
    VALUES (
      'BK-MOBILE-TEST', 'drv_1001', 'ST-JAKHAR-HUB-01', NOW(), NOW(), 'ongoing', 350,
      'OWN_001', 'Rahul Sharma (Mobile Test)', 'DC Fast Charging', 0
    )
    ON CONFLICT (id) DO NOTHING;
  `);
  
  console.log("Mobile booking inserted successfully!");
}

run().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
