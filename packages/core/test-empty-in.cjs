const { Sequelize, Op } = require('sequelize');
const sequelize = new Sequelize('citrine', 'citrine', 'citrine', {
  host: 'localhost',
  dialect: 'postgres',
  port: 5432
});

const User = sequelize.define('User', {
  id: { type: Sequelize.STRING, primaryKey: true },
  name: Sequelize.STRING,
  role: Sequelize.STRING
}, { timestamps: false });

async function run() {
  const users = await User.findAll({
    where: {
      role: 'EV_USER',
      id: { [Op.in]: [] }
    }
  });
  console.log("Returned Users Count:", users.length);
}

run().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
