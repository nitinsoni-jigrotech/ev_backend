import { Sequelize } from 'sequelize';

const sequelize = new Sequelize('ev_charger_db', 'postgres', 'postgres', {
  host: '157.20.51.180',
  dialect: 'postgres',
  logging: false,
});

async function test() {
  try {
    await sequelize.authenticate();
    const [results] = await sequelize.query('SELECT * FROM "Bookings" LIMIT 5;');
    console.log(JSON.stringify(results, null, 2));
  } catch (err) {
    console.error(err);
  }
}
test();
