const { Sequelize } = require('sequelize');

const sequelize = new Sequelize('citrine', 'citrine', 'citrine', { 
  host: 'localhost', 
  port: 5432, 
  dialect: 'postgres',
  logging: false
});

async function run() {
  try {
    // 1. Assign Anshu to tenantId 2
    await sequelize.query(`UPDATE "Users" SET "tenantId" = 2 WHERE email = 'chhipaanshu03@gmail.com' OR name ILIKE '%Anshu%'`);
    
    // 2. Assign STN-88778 to tenantId 2 so Anshu can see it
    await sequelize.query(`UPDATE "Stations" SET "tenantId" = '2' WHERE id = 'STN-88778'`);

    console.log("Database updated for isolation test!");
  } catch(e) {
    console.error(e);
  } finally {
    process.exit(0);
  }
}

run();
