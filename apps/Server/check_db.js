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
    console.log("Connected to Postgres");

    const [cs] = await sequelize.query(`SELECT "id", "ocppConnectionName", "locationId", "isOnline" FROM "ChargingStations" WHERE "ocppConnectionName" = 'CP001'`);
    const [conn] = await sequelize.query(`SELECT "id", "ocppConnectionName", "connectorId", "status", "stationId", "evseId" FROM "Connectors" WHERE "ocppConnectionName" = 'CP001'`);
    const [chg] = await sequelize.query(`SELECT "id", "stationId", "ocppId", "status", "power" FROM "Chargers" WHERE "ocppId" = 'CP001' OR id = 'CP001' OR id = 'CHG-CP001'`);
    const [stn] = await sequelize.query(`SELECT "id", "name", "status", "maxPower", "connectorTypes" FROM "Stations" WHERE id = 'STN-200FT-BYPASS' OR id = 'ST-SIM-01'`);

    console.log('--- ChargingStations ---', cs);
    console.log('--- Connectors ---', conn);
    console.log('--- Chargers ---', chg);
    console.log('--- Stations ---', stn);
  } catch (err) {
    console.error("DB Error:", err.message);
  } finally {
    await sequelize.close();
  }
}

test();
