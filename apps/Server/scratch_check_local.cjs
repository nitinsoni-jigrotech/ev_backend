const { Sequelize } = require('sequelize');
const sequelize = new Sequelize('citrine', 'citrine', 'citrine', { host: 'localhost', dialect: 'postgres', logging: false });
sequelize.query('SELECT count(*) FROM "Users"').then(res => console.log('Users count:', res[0])).catch(console.error).finally(() => sequelize.close());
