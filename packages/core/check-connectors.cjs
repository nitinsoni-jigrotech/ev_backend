const { Sequelize } = require('sequelize');
const s = new Sequelize('citrine', 'citrine', 'citrine', { host: 'localhost', dialect: 'postgres', port: 5432, logging: false });
s.query('SELECT * FROM "Connectors"').then(r => console.log(r[0])).finally(() => process.exit(0));
