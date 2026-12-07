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
    console.log('Searching docker logs for StartTransaction from ST-SIM-01...');
    const result = await executeCommand('docker logs ev_charger_core-citrine-1 2>&1 | grep -i "ST-SIM-01" | grep -i "StartTransaction" | tail -n 20');
    console.log('START TRANSACTION LOGS:\n', result.stdout || 'No logs found');
    
    console.log('Searching docker logs for MeterValues from ST-SIM-01 in last 20 lines...');
    const result2 = await executeCommand('docker logs ev_charger_core-citrine-1 2>&1 | grep -i "ST-SIM-01" | grep -i "MeterValues" | tail -n 20');
    console.log('METER VALUES LOGS:\n', result2.stdout || 'No logs found');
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
