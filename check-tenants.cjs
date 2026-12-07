const { Sequelize } = require('sequelize');
const { User } = require('./packages/core/src/dal/layers/sequelize/model/User.ts'); // Wait, require TS in Node script won't work easily.

const sequelize = new Sequelize('citrine', 'citrine', 'citrine', { host: 'localhost', port: 5432, dialect: 'postgres' });
sequelize.query(`SELECT id, name, email, role, "tenantId" FROM "Users" WHERE email IN ('aanchal.verma@jigrotech.com', 'aman.medatwal@jigrotech.com')`)
  .then(res => console.log(res[0]))
  .catch(console.error)
  .finally(() => process.exit(0));
