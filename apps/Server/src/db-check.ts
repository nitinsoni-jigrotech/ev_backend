import { Sequelize } from 'sequelize';

const sequelize = new Sequelize('citrine', 'citrine', 'citrine', {
  host: 'localhost',
  dialect: 'postgres',
  port: 5432
});

async function run() {
  const [users] = await sequelize.query('SELECT id, email, role, status FROM "Users"');
  console.log("Users:", JSON.stringify(users, null, 2));
}

run().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
