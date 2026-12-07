const { Sequelize } = require('sequelize');

async function test() {
  const sequelize = new Sequelize('citrine', 'citrine', 'citrine', {
    host: '157.20.51.180',
    port: 5432,
    dialect: 'postgres',
    logging: false,
  });

  try {
    await sequelize.authenticate();
    const [stations] = await sequelize.query(`SELECT id, name, "ownerId", "tenantId" FROM "Stations"`);
    console.log("Stations:");
    console.log(JSON.stringify(stations, null, 2));

    const [chargers] = await sequelize.query(`SELECT id, "stationId", "status" FROM "Chargers"`);
    console.log("Chargers:");
    console.log(JSON.stringify(chargers, null, 2));
  } catch (err) {
    console.error("DB Error:", err.message);
  } finally {
    await sequelize.close();
  }
}

test();
