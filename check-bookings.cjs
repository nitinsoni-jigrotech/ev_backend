const { Sequelize } = require('sequelize');
const sequelize = new Sequelize('citrineos', 'citrineos', 'citrineos', { host: 'localhost', dialect: 'postgres', logging: false });
async function run() {
  const [results] = await sequelize.query('SELECT id, "amount", "actualAmount", "refundAmount", "totalEnergy", "status", "createdAt" FROM "Bookings" ORDER BY "createdAt" DESC LIMIT 5;');
  console.table(results);
  process.exit(0);
}
run().catch(console.error);
