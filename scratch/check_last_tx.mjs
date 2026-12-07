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
    console.log('Searching logs for msg-1783330026000-4fl43y...');
    const result1 = await executeCommand('docker logs ev_charger_core-citrine-1 2>&1 | grep -C 3 "msg-1783330026000-4fl43y"');
    console.log('Log 1:\n', result1.stdout || 'No logs found');

    console.log('Searching logs for msg-1783330047794-vj1b8b...');
    const result2 = await executeCommand('docker logs ev_charger_core-citrine-1 2>&1 | grep -C 3 "msg-1783330047794-vj1b8b"');
    console.log('Log 2:\n', result2.stdout || 'No logs found');

    console.log('--- Fetching Last 5 Bookings ---');
    const result3 = await executeCommand(`docker exec ev_charger_core-ocpp-db-1 psql -U citrine -d citrine -c "SELECT id, status, energy, amount, \\"chargePercent\\", \\"createdAt\\" FROM \\"Bookings\\" ORDER BY \\"createdAt\\" DESC LIMIT 5;"`);
    console.log(result3.stdout);

    console.log('--- Fetching WebSocket traces from logs ---');
    const result4 = await executeCommand('docker logs ev_charger_core-citrine-1 2>&1 | grep "WEBSOCKET TRACE" | tail -n 15');
    console.log(result4.stdout);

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
