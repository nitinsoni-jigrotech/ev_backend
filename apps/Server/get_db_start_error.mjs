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
    console.log('\n--- PostgreSQL Container logs ---');
    const logsRes = await executeCommand('docker logs ev_charger_core-ocpp-db-1');
    console.log(logsRes.stdout || logsRes.stderr);

    console.log('\n--- Checking database folder permissions ---');
    const lsRes = await executeCommand('ls -la /home/ev-charging/ev_charger_core/apps/Server/data/postgresql');
    console.log(lsRes.stdout || lsRes.stderr);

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
