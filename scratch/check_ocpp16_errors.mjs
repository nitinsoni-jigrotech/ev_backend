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
    console.log('Searching for any ST-SIM-01 error logs or exception traces in last 100 lines...');
    const result1 = await executeCommand('docker logs ev_charger_core-citrine-1 2>&1 | grep -i -C 5 "error" | tail -n 50');
    console.log('ERROR LOGS:\n', result1.stdout || 'No errors found');

    console.log('Searching logs for any transaction related OCPP 1.6 messages for ST-SIM-01 in the last 50 lines...');
    const result2 = await executeCommand('docker logs ev_charger_core-citrine-1 2>&1 | grep -i "ST-SIM-01" | tail -n 50');
    console.log('ST-SIM-01 RECENT LOGS:\n', result2.stdout || 'No logs found');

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
