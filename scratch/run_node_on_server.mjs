import { Client } from 'ssh2';

const conn = new Client();

function executeCommandWithStdin(command, stdinContent) {
  return new Promise((resolve, reject) => {
    conn.exec(command, (err, stream) => {
      if (err) {
        return reject(err);
      }
      let stdout = '';
      let stderr = '';
      stream.on('close', (code, signal) => {
        resolve({ code, stdout, stderr });
      }).on('data', (data) => {
        stdout += data.toString();
      }).stderr.on('data', (data) => {
        stderr += data.toString();
      });
      
      stream.write(stdinContent);
      stream.end();
    });
  });
}

conn.on('ready', async () => {
  console.log('SSH Connection Established!');
  try {
    const nodeCode = `
const fs = require('fs');
(async () => {
  try {
    const config = JSON.parse(fs.readFileSync('/data/config.json', 'utf8'));
    // Inject database config manually
    config.database = {
      host: process.env.BOOTSTRAP_CITRINEOS_DATABASE_HOST || 'ocpp-db',
      port: 5432,
      database: 'citrine',
      dialect: 'postgres',
      username: 'citrine',
      password: 'citrine'
    };

    const { DefaultSequelizeInstance } = require('/usr/local/apps/citrineos/packages/core/dist/src/dal/layers/sequelize/util.js');
    const sequelize = DefaultSequelizeInstance.getInstance(config);
    
    await sequelize.authenticate();
    console.log('Sequelize connected successfully!');

    const Connector = sequelize.models.Connector;
    const Tariff = sequelize.models.Tariff;

    console.log('Querying connector with required: false include...');
    const conn = await Connector.findOne({
      where: { connectorId: 1, ocppConnectionName: 'ST-SIM-01', tenantId: 1 },
      include: [{ model: Tariff, required: false }]
    });
    console.log('Result (with required: false):', conn ? conn.toJSON() : null);

  } catch (err) {
    console.error('Sequelize Error:', err);
  }
  process.exit(0);
})();
`;

    console.log('Running Sequelize required:false test...');
    const result = await executeCommandWithStdin('docker exec -i ev_charger_core-citrine-1 node', nodeCode);
    console.log('STDOUT:\n', result.stdout);
    console.log('STDERR:\n', result.stderr);
  } catch (error) {
    console.error('Execution Error:', error);
  } finally {
    conn.end();
  }
}).on('error', (err) => {
  console.error('SSH Connection Error:', err);
}).connect({
  host: '157.20.51.180',
  port: 25917,
  username: 'root',
  password: 'Ga&2$bHg)%2nMc'
});
