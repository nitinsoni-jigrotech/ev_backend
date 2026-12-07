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
    const repoPath = '/home/ev-charging/ev_charger_core';
    console.log('Searching for .env files on remote host...');
    const findResult = await executeCommand(`find ${repoPath} -name ".env*"`);
    console.log('Found .env files:\n', findResult.stdout || 'None');

    const envFiles = (findResult.stdout || '').split('\n').filter(f => f.trim().length > 0);
    for (const file of envFiles) {
      console.log(`\n--- Reading file: ${file} ---`);
      const catResult = await executeCommand(`cat "${file}"`);
      console.log(catResult.stdout);
    }
    
    console.log('\nChecking docker-compose.local.yml environment configurations...');
    const dcResult = await executeCommand(`cat ${repoPath}/docker-compose.local.yml | grep -A 10 -B 2 -i "email"`);
    console.log(dcResult.stdout || 'No email configurations in docker-compose.local.yml');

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
