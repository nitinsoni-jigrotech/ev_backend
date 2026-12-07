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
    console.log('Fetching all logs of ST-SIM-01 in the last 15 minutes...');
    const result = await executeCommand('docker logs ev_charger_core-citrine-1 2>&1 | grep -i "ST-SIM-01" | tail -n 100');
    console.log('ST-SIM-01 Logs:\n', result.stdout || 'None');
    
    console.log('Checking live connections log...');
    const result2 = await executeCommand('docker logs ev_charger_core-citrine-1 2>&1 | grep -i "live connections" | tail -n 10');
    console.log('Live Connections:\n', result2.stdout || 'None');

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
