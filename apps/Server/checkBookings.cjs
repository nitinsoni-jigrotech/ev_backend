const { Sequelize } = require('sequelize');

const sequelize = new Sequelize('citrine', 'citrine', 'citrine', {
  host: 'localhost',
  port: 5432,
  dialect: 'postgres',
  logging: false,
});

async function run() {
  try {
    await sequelize.authenticate();
    const [results] = await sequelize.query('SELECT id, "ownerId", status FROM "Bookings" LIMIT 10;');
    console.log("Bookings in DB:", results);
    process.exit(0);
  } catch (error) {
    console.error('Error:', error.message);
    process.exit(1);
  }
}

run();
