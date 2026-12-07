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
    console.log('Checking first MeterValues message (70%)...');
    const result1 = await executeCommand('docker logs ev_charger_core-citrine-1 2>&1 | grep -C 3 "msg-1783328951495-fsy4iz"');
    console.log('70% Message Logs:\n', result1.stdout || 'No logs found');

    console.log('Checking second MeterValues message (100%)...');
    const result2 = await executeCommand('docker logs ev_charger_core-citrine-1 2>&1 | grep -C 3 "msg-1783328990890-uujz9k"');
    console.log('100% Message Logs:\n', result2.stdout || 'No logs found');

    console.log('Checking recent StartTransaction logs from ST-SIM-01...');
    const result3 = await executeCommand('docker logs ev_charger_core-citrine-1 2>&1 | grep -i "ST-SIM-01" | grep -i "StartTransaction" | tail -n 10');
    console.log('Recent StartTransaction Logs:\n', result3.stdout || 'No logs found');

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
