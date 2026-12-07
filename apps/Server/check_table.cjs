const { Sequelize } = require('sequelize');
const sequelize = new Sequelize('citrine', 'citrine', 'citrine', {
  host: 'localhost',
  port: 5432,
  dialect: 'postgres',
});

async function run() {
  try {
    const [results] = await sequelize.query(`
      SELECT column_name, data_type 
      FROM information_schema.columns 
      WHERE table_name = 'WebsiteBlogs';
    `);
    console.log(results);
  } catch (error) {
    console.error(error);
  } finally {
    await sequelize.close();
  }
}
run();
