const { Sequelize } = require('sequelize');
const sequelize = new Sequelize('citrine', 'citrine', 'citrine', { host: 'localhost', port: 5432, dialect: 'postgres' });
sequelize.query('SELECT id FROM "Chargers"').then(res => console.log(JSON.stringify(res[0], null, 2))).catch(err => console.error(err)).finally(() => process.exit());
