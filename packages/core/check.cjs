const { Sequelize } = require('sequelize');
const sequelize = new Sequelize('citrine', 'citrine', 'citrine', { host: 'localhost', port: 5432, dialect: 'postgres' });

async function check() {
  try {
    const res = await sequelize.query('SELECT id, name, email, mobile FROM "Users" WHERE email = \'divya.shau@gmail.com\';');
    console.log("Results for divya.shau@gmail.com:", res[0]);
    process.exit(0);
  } catch(e) {
    console.error(e);
    process.exit(1);
  }
}
check();
