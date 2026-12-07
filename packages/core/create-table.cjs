const { Sequelize, DataTypes } = require('sequelize');

const sequelize = new Sequelize('citrine', 'citrine', 'citrine', {
  host: 'localhost',
  dialect: 'postgres',
  port: 5432
});

const OrphanedTelemetry = sequelize.define('OrphanedTelemetry', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  stationId: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  connectorId: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  reportedTransactionId: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  reason: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  rawPayload: {
    type: DataTypes.JSONB,
    allowNull: true,
  },
}, {
  tableName: 'orphaned_telemetry',
  timestamps: true
});

async function run() {
  try {
    await OrphanedTelemetry.sync({ force: false });
    console.log("orphaned_telemetry table created successfully!");
  } catch (err) {
    console.error("Failed to create table:", err);
  } finally {
    await sequelize.close();
  }
}

run();
