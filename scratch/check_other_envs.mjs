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
    const paths = [
      '/home/jigrotechbackend',
      '/home/ev-crm',
      '/home/ rozgaar_backend',
      '/home/ GmsBackend'
    ];

    for (const p of paths) {
      console.log(`Checking ${p} for .env files...`);
      const findResult = await executeCommand(`find ${p} -maxdepth 2 -name ".env*" 2>/dev/null`);
      console.log('Found:', findResult.stdout || 'None');

      const files = (findResult.stdout || '').split('\n').filter(f => f.trim().length > 0);
      for (const file of files) {
        console.log(`\n--- Content of ${file} ---`);
        const catResult = await executeCommand(`cat "${file}"`);
        console.log(catResult.stdout);
      }
    }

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
