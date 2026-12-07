const { Sequelize } = require('sequelize');
const sequelize = new Sequelize('postgres://postgres:citrineos@157.20.51.180:5432/citrineos');
sequelize.query('SELECT * FROM "SupportTickets";').then(r => {
  console.log(r[0]);
  process.exit(0);
}).catch(e => {
  console.error(e);
  process.exit(1);
});
