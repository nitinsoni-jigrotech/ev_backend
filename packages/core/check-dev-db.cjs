const { Sequelize } = require('sequelize');

const sequelize = new Sequelize('citrine', 'citrine', 'citrine', {
  host: '157.20.51.180',
  port: 5432,
  dialect: 'postgres',
  logging: false
});

async function checkDb() {
  try {
    await sequelize.authenticate();
    
    console.log("Checking Users:");
    try {
      const [u] = await sequelize.query(`SELECT id, name, email FROM "Users";`);
      console.table(u);
    } catch(e) { console.error("Error Users:", e.message); }
    
    console.log("Checking StationOwnerUsers:");
    try {
      const [so] = await sequelize.query(`SELECT id, name, email FROM "StationOwnerUsers";`);
      console.table(so);
    } catch(e) { console.error("Error StationOwnerUsers:", e.message); }

    console.log("Checking TechnicianUsers:");
    try {
      const [tech] = await sequelize.query(`SELECT id, name, email FROM "TechnicianUsers";`);
      console.table(tech);
    } catch(e) { console.error("Error TechnicianUsers:", e.message); }
    
    process.exit(0);
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
}

checkDb();
