const { Client } = require('ssh2');
const conn = new Client();
conn.on('ready', () => {
  conn.exec('docker exec -i ev_charger_core-ocpp-db-1 psql -U citrine -d citrine -c "ALTER TABLE "Authorizations" DROP CONSTRAINT IF EXISTS unique_idtoken;"', (err, stream) => {
    stream.on('close', () => conn.end());
  });
}).connect({ host: '157.20.51.180', port: 25917, username: 'root', password: 'Ga&2$bHg)%2nMc' });
