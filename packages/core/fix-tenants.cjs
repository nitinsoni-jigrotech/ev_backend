const { Sequelize } = require('sequelize');
const sequelize = new Sequelize('citrine', 'citrine', 'citrine', {
  host: 'localhost',
  dialect: 'postgres',
  port: 5432
});

async function run() {
  console.log("Updating database to separate Aanchal's tenant...");
  
  // Insert Tenant 2
  await sequelize.query('INSERT INTO "Tenants" (id, name, "createdAt", "updatedAt") VALUES (2, \'Aanchal Tenant\', NOW(), NOW()) ON CONFLICT (id) DO NOTHING;');

  // Update Aanchal's tenantId to 2
  await sequelize.query('UPDATE "Users" SET "tenantId" = 2 WHERE id = \'ADM-300\'');
  console.log("Aanchal's tenantId updated to 2");

  // Update a station (ST-NEW-1197) to tenantId 2
  await sequelize.query('UPDATE "Stations" SET "tenantId" = \'2\' WHERE id = \'ST-NEW-1197\'');
  console.log("Station ST-NEW-1197 assigned to tenantId 2");

  // Update a user (dummy_drv_03) to tenantId 2
  await sequelize.query('UPDATE "Users" SET "tenantId" = 2 WHERE id = \'dummy_drv_03\'');
  console.log("User dummy_drv_03 assigned to tenantId 2");

  // Let's create a booking for dummy_drv_03 on ST-NEW-1197
  await sequelize.query(`
    INSERT INTO "Bookings" (id, "userId", "stationId", "createdAt", "updatedAt", "status", "amount")
    VALUES ('BK-AANCHAL-TEST', 'dummy_drv_03', 'ST-NEW-1197', NOW(), NOW(), 'completed', 500)
    ON CONFLICT (id) DO NOTHING;
  `);
  console.log("Booking created on Aanchal's station");

  console.log("Database update complete.");
}

run().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
