import { Client } from 'ssh2';

const conn = new Client();

function executeCommand(command) {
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
    });
  });
}

conn.on('ready', async () => {
  console.log('SSH Connection Established!');
  try {
    console.log('Checking connection status of ST-SIM-01 in the DB...');
    const result = await executeCommand(`docker exec ev_charger_core-ocpp-db-1 psql -U citrine -d citrine -c "SELECT \\"ocppConnectionName\\", status FROM \\"Connectors\\" WHERE \\"ocppConnectionName\\" = 'ST-SIM-01';"`);
    console.log(result.stdout);
    
    console.log('Checking charging stations in DB...');
    const result2 = await executeCommand(`docker exec ev_charger_core-ocpp-db-1 psql -U citrine -d citrine -c "SELECT \\"ocppConnectionName\\", isOnline FROM \\"ChargingStations\\" WHERE \\"ocppConnectionName\\" = 'ST-SIM-01';"`);
    console.log(result2.stdout);

    console.log('Searching logs for recent connections from ST-SIM-01...');
    const result3 = await executeCommand('docker logs ev_charger_core-citrine-1 2>&1 | grep -i "connected" | tail -n 10');
    console.log(result3.stdout);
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
