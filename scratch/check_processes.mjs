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
    console.log('Listing PM2 processes on host...');
    const result1 = await executeCommand('pm2 list 2>&1');
    console.log('PM2 List:\n', result1.stdout);

    console.log('Checking all running node processes on host...');
    const result2 = await executeCommand('ps aux | grep -i "node" | grep -v "grep"');
    console.log('Node Processes:\n', result2.stdout);

    console.log('Searching for any files containing EMAIL_USER on the remote host...');
    const result3 = await executeCommand('grep -rnw "/home/ev-charging" -e "EMAIL_USER" --exclude-dir={node_modules,.git,dist} 2>/dev/null');
    console.log('Grep results for EMAIL_USER:\n', result3.stdout || 'None');
    
    console.log('Searching for any files containing EMAIL_PASS on the remote host...');
    const result4 = await executeCommand('grep -rnw "/home/ev-charging" -e "EMAIL_PASS" --exclude-dir={node_modules,.git,dist} 2>/dev/null');
    console.log('Grep results for EMAIL_PASS:\n', result4.stdout || 'None');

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
