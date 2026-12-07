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
    const [users] = await sequelize.query(`SELECT id, role, email, "tenantId" FROM "Users"`);
    console.log(JSON.stringify(users, null, 2));
  } catch (err) {
    console.error("DB Error:", err.message);
  } finally {
    await sequelize.close();
  }
}

test();
