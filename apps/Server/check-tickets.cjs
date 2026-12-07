const { Sequelize } = require('sequelize');
const sequelize = new Sequelize('postgres://postgres:jakhar@157.20.51.180:5432/ev-dashboard');
sequelize.query(`SELECT * FROM "SupportTickets"`)
  .then(res => console.log(res[0]))
  .catch(console.error)
  .finally(() => process.exit(0));
