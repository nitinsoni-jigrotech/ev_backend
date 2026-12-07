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
    // Check recent entries in Transactions for SIM-CHARGER-01
    const q1 = `docker exec ev_charger_core-ocpp-db-1 psql -U citrine -d citrine -c "SELECT \\"transactionId\\", \\"ocppConnectionName\\", \\"isActive\\", \\"totalKwh\\", \\"createdAt\\" FROM \\"Transactions\\" WHERE \\"ocppConnectionName\\" = 'SIM-CHARGER-01' ORDER BY \\"createdAt\\" DESC LIMIT 10;"`;
    const res1 = await executeCommand(q1);
    console.log('--- Transactions for SIM-CHARGER-01 ---');
    console.log(res1.stdout);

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
