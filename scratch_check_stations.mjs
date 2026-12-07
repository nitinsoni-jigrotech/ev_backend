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
    // Check all entries in Stations table
    const query = `docker exec ev_charger_core-ocpp-db-1 psql -U citrine -d citrine -c "SELECT id, name, status, \\"tenantId\\" FROM \\"Stations\\";"`;
    console.log('Fetching stations from database...');
    const result = await executeCommand(query);
    console.log('STDOUT:\n', result.stdout);
    
    // Check if there are any ChargingStations
    const query2 = `docker exec ev_charger_core-ocpp-db-1 psql -U citrine -d citrine -c "SELECT id, \\"ocppConnectionName\\", \\"isOnline\\", \\"tenantId\\" FROM \\"ChargingStations\\";"`;
    console.log('Fetching ChargingStations from database...');
    const result2 = await executeCommand(query2);
    console.log('STDOUT:\n', result2.stdout);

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
