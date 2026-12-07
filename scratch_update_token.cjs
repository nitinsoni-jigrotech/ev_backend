const { Sequelize } = require('sequelize');
const sequelize = new Sequelize('postgres://root:citrine@157.20.51.180:5432/citrine');

sequelize.query('UPDATE "Authorizations" SET "concurrentTransaction" = true WHERE "idToken" = \'AABBCCDD\'')
  .then(res => {
    console.log('Update result:', res);
    console.log('Successfully updated AABBCCDD token to allow concurrent transactions.');
  })
  .catch(console.error)
  .finally(() => process.exit(0));
