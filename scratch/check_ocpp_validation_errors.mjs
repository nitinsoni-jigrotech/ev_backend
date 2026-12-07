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
    console.log('Searching logs for dropped, invalid, or validation error messages...');
    const result1 = await executeCommand('docker logs ev_charger_core-citrine-1 2>&1 | grep -i -C 2 "validation" | tail -n 50');
    console.log('VALIDATION LOGS:\n', result1.stdout || 'None');

    console.log('Searching logs for any JSON parser or socket exception...');
    const result2 = await executeCommand('docker logs ev_charger_core-citrine-1 2>&1 | grep -i -C 2 "exception" | tail -n 50');
    console.log('EXCEPTION LOGS:\n', result2.stdout || 'None');
    
    console.log('Searching logs for any "StartTransaction" logs in general...');
    const result3 = await executeCommand('docker logs ev_charger_core-citrine-1 2>&1 | grep -i "StartTransaction" | tail -n 50');
    console.log('START TRANSACTION GENERAL LOGS:\n', result3.stdout || 'None');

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
