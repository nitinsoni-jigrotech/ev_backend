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
    const [tenants] = await sequelize.query(`SELECT * FROM "Tenants"`);
    console.log("Tenants:");
    console.log(JSON.stringify(tenants, null, 2));
  } catch (err) {
    console.error("DB Error:", err.message);
  } finally {
    await sequelize.close();
  }
}

test();
