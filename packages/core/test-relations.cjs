const { Sequelize } = require('sequelize');
const { ChargingStation } = require('./dist/src/dal/layers/sequelize/model/Location/ChargingStation.js');
const { Evse } = require('./dist/src/dal/layers/sequelize/model/Location/Evse.js');
const { Connector } = require('./dist/src/dal/layers/sequelize/model/Location/Connector.js');

const s = new Sequelize('citrine', 'citrine', 'citrine', { host: 'localhost', dialect: 'postgres', port: 5432, logging: false });

s.addModels([ChargingStation, Evse, Connector]);

ChargingStation.findOne({
  where: { ocppConnectionName: 'CP004', tenantId: 1 },
  include: [{ model: Evse, include: [Connector] }]
}).then(cs => {
  if (cs) {
    console.log("Evses:", cs.evses?.length);
    if (cs.evses) {
      cs.evses.forEach(e => {
        console.log("Evse ID:", e.id);
        console.log("Connectors:", e.connectors?.length);
        if (e.connectors) {
          e.connectors.forEach(c => {
            console.log(`Connector ${c.connectorId} -> evseId: ${c.evseId}, evseTypeConnectorId: ${c.evseTypeConnectorId}`);
          });
        }
      });
    }
  } else {
    console.log("CS not found");
  }
}).catch(console.error).finally(() => process.exit(0));
