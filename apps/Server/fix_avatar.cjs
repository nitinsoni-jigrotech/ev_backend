const { Sequelize } = require('sequelize');

async function fixAvatarColumn() {
  const sequelize = new Sequelize('citrine', 'citrine', 'citrine', { 
    host: '157.20.51.180', 
    port: 5432, // User's active DB port
    dialect: 'postgres', 
    logging: false 
  });
  
  try {
    await sequelize.authenticate();
    console.log(`Port 5432 is running!`);
    
    await sequelize.query(`ALTER TABLE "Users" ALTER COLUMN "avatar" TYPE TEXT;`);
    console.log(`Successfully changed avatar column type to TEXT.`);
    
  } catch (e) {
    console.log(`DB error:`, e.message);
  } finally {
    await sequelize.close();
  }
}

fixAvatarColumn().then(() => process.exit(0));
