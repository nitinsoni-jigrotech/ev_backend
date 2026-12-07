const fs = require('fs');
const { Client } = require('ssh2');

const sqlContent = fs.readFileSync('drop_constraint.sql', 'utf8');
const conn = new Client();
conn.on('ready', () => {
  conn.sftp((err, sftp) => {
    if (err) throw err;
    const writeStream = sftp.createWriteStream('/tmp/run_sim_seed.sql');
    writeStream.on('close', () => {
      conn.exec('docker exec -i ev_charger_core-ocpp-db-1 psql -U citrine -d citrine < /tmp/run_sim_seed.sql', (execErr, stream) => {
        if (execErr) throw execErr;
        stream.on('close', () => conn.end()).on('data', (d) => process.stdout.write(d.toString()));
      });
    });
    writeStream.write(sqlContent);
    writeStream.end();
  });
}).connect({ host: '157.20.51.180', port: 25917, username: 'root', password: 'Ga&2$bHg)%2nMc' });
