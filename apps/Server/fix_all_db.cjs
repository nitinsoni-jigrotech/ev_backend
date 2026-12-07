const { Sequelize } = require('sequelize');

async function checkAndAdd(port) {
  const sequelize = new Sequelize('citrine', 'citrine', 'citrine', { 
    host: '157.20.51.180', 
    port: port, 
    dialect: 'postgres', 
    logging: false 
  });
  
  try {
    await sequelize.authenticate();
    console.log(`Port ${port} is running!`);
    
    const [cols] = await sequelize.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'Users'`);
    const colNames = cols.map(c => c.column_name);
    
    if (!colNames.includes('designation')) {
      await sequelize.query(`ALTER TABLE "Users" ADD COLUMN "designation" VARCHAR(255)`);
      console.log(`Added designation to port ${port}`);
    } else {
      console.log(`designation already exists on port ${port}`);
    }
    
    if (!colNames.includes('department')) {
      await sequelize.query(`ALTER TABLE "Users" ADD COLUMN "department" VARCHAR(255)`);
      console.log(`Added department to port ${port}`);
    } else {
      console.log(`department already exists on port ${port}`);
    }
    
  } catch (e) {
    console.log(`Port ${port} connection error:`, e.message);
  } finally {
    await sequelize.close();
  }
}

async function run() {
  await checkAndAdd(6432);
  await checkAndAdd(5432);
  process.exit();
}

run();
