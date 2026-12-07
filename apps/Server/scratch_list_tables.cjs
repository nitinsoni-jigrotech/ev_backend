const { Sequelize } = require('sequelize');
const sequelize = new Sequelize('citrine', 'citrine', 'citrine', { host: 'localhost', dialect: 'postgres', logging: false });
sequelize.getQueryInterface().showAllTables().then(tables => console.log('Tables:', tables)).catch(console.error).finally(() => sequelize.close());
