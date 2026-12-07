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
    console.log('Checking /etc/environment...');
    const res1 = await executeCommand('cat /etc/environment');
    console.log('/etc/environment Content:\n', res1.stdout);

    console.log('Checking ~/.bashrc...');
    const res2 = await executeCommand('cat ~/.bashrc | grep -i "email"');
    console.log('~/.bashrc grep:\n', res2.stdout || 'None');

    console.log('Checking global environment variables via printenv...');
    const res3 = await executeCommand('printenv | grep -i "email"');
    console.log('printenv grep:\n', res3.stdout || 'None');
    
    console.log('Grep for EMAIL_USER in all files in /etc...');
    const res4 = await executeCommand('grep -rnw "/etc" -e "EMAIL_USER" 2>/dev/null');
    console.log('/etc grep:\n', res4.stdout || 'None');
    
    console.log('Checking systemd service files...');
    const res5 = await executeCommand('find /etc/systemd/system -name "*ev*" -o -name "*citrine*"');
    console.log('Systemd files:\n', res5.stdout || 'None');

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
