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
    const [results, metadata] = await sequelize.query('SELECT * FROM "Bookings" LIMIT 10;');
    console.log("Bookings in DB:", results);
    process.exit(0);
  } catch (error) {
    console.error('Unable to connect to the database:', error);
    process.exit(1);
  }
}

run();
