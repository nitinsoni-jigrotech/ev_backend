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
    console.log('Fetching logs around 08:50:24...');
    const result = await executeCommand('docker logs ev_charger_core-citrine-1 2>&1 | grep -C 5 "msg-1783327821487-e2kahv"');
    console.log('LOG DETAILS:\n', result.stdout || 'No logs found');
    
    console.log('Fetching logs for RFID_TAG_001 around that time...');
    const result2 = await executeCommand('docker logs ev_charger_core-citrine-1 2>&1 | grep -i -C 5 "RFID_TAG_001" | tail -n 50');
    console.log('RFID LOG DETAILS:\n', result2.stdout || 'No logs found');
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
