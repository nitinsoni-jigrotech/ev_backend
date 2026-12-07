const { Sequelize } = require('sequelize');
const sequelize = new Sequelize('postgres://postgres:postgres@157.20.51.180:5432/citrineos');
sequelize.query('SELECT name, email, role, "tenantId" FROM "Users" WHERE role IN (\'ADMIN\', \'SUPER_ADMIN\')')
  .then(r => console.log(r[0]))
  .catch(console.error)
  .finally(() => process.exit(0));
