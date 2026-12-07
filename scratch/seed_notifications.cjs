const { Sequelize, DataTypes } = require('sequelize');

const sequelize = new Sequelize('postgres://postgres:postgres@localhost:5432/ev_charger', {
  logging: false,
});

const EvNotification = sequelize.define('EvNotification', {
  id: { type: DataTypes.STRING, primaryKey: true },
  userId: DataTypes.STRING,
  type: DataTypes.STRING,
  title: DataTypes.STRING,
  message: DataTypes.TEXT,
  isRead: { type: DataTypes.BOOLEAN, defaultValue: false },
}, { timestamps: true, tableName: 'EvNotifications' });

async function seed() {
  await sequelize.authenticate();
  
  // Seed for station owner (OWN_001 by default based on code logic)
  await EvNotification.create({
    id: 'notif-' + Date.now() + '-1',
    userId: 'OWN_001',
    type: 'SYSTEM_ALERT',
    title: 'New Station Request',
    message: 'Station ST-NEW-8890 is pending approval.',
    isRead: false
  });

  await EvNotification.create({
    id: 'notif-' + Date.now() + '-2',
    userId: 'OWN_001',
    type: 'SYSTEM_ALERT',
    title: 'System Alert',
    message: 'High load detected on server node 3.',
    isRead: false
  });

  console.log('Dummy notifications seeded successfully.');
  process.exit(0);
}

seed();
