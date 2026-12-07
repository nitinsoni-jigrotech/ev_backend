const { Sequelize, DataTypes } = require('sequelize');

const sequelize = new Sequelize('citrine', 'citrine', 'citrine', { 
  host: 'localhost', 
  port: 5432, 
  dialect: 'postgres',
  logging: false
});

async function run() {
  try {
    const users = await sequelize.query(`SELECT id, name, email, role, "tenantId" FROM "Users" WHERE email IN ('aanchal.verma@jigrotech.com', 'anshu@example.com', 'anshu@jigrotech.com') OR name ILIKE '%Anshu%'`);
    console.log("Users:", users[0]);

    const stations = await sequelize.query(`SELECT id, name, "tenantId" FROM "Stations"`);
    console.log("Stations sample:", stations[0].slice(0, 5));
  } catch(e) {
    console.error(e);
  } finally {
    process.exit(0);
  }
}

run();
