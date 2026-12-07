const { Sequelize, DataTypes } = require('sequelize');

const sequelize = new Sequelize('ev_charger_db', 'postgres', 'postgres', {
  host: '157.20.51.180', // As per previous context this might be the DB host
  dialect: 'postgres',
  logging: false,
});

async function test() {
  try {
    await sequelize.authenticate();
    const [results] = await sequelize.query('SELECT * FROM "Bookings" LIMIT 5;');
    console.log(JSON.stringify(results, null, 2));
  } catch (err) {
    // try local
    try {
      const localSeq = new Sequelize('ev_charger_db', 'postgres', 'postgres', {
        host: 'localhost',
        dialect: 'postgres',
        logging: false,
      });
      await localSeq.authenticate();
      const [resultsLocal] = await localSeq.query('SELECT * FROM "Bookings" LIMIT 5;');
      console.log(JSON.stringify(resultsLocal, null, 2));
    } catch (err2) {
      console.error(err2);
    }
  }
}
test();
