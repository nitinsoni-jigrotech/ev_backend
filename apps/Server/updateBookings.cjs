const { Sequelize } = require('sequelize');
const sequelize = new Sequelize('citrine', 'citrine', 'citrine', {
  host: 'localhost',
  port: 5432,
  dialect: 'postgres',
  logging: false,
});
async function run() {
  await sequelize.query(`UPDATE "Bookings" SET status = 'ongoing' WHERE "ownerId" = 'OWN_001' OR "ownerId" = 'dummy_own_02'`);
  console.log("Updated");
  process.exit(0);
}
run();
