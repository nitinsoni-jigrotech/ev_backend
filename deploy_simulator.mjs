import { Client } from 'ssh2';
import fs from 'fs';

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
  console.log('✅ SSH Connection Established to Dev Server!');
  try {
    // Define the exact files
    const localFile = 'advanced_simulator.html';
    const remoteFilePath = '/var/www/jakhar_prod/ev-charger/uploads/advanced_simulator.html';
    
    // Read the local file
    const localContent = fs.readFileSync('advanced_simulator.html', 'utf8');
    
    // 1. Write the HTML file to the remote server host
    console.log('Writing simulator HTML to remote host...');
    // Escape single quotes
    const escapedContent = localContent.replace(/'/g, "'\\''");
    await executeCommand(`echo '${escapedContent}' > ${remoteFilePath}`);
    console.log('File written to host successfully.');

    // Copy the file to multiple possible uploads directories to ensure Fastify finds it
    const uploadPaths = [
      'ev_charger_core-citrine-1:/usr/local/apps/citrineos/uploads/',
      'ev_charger_core-citrine-1:/usr/local/apps/citrineos/apps/Server/uploads/',
      'ev_charger_core-citrine-1:/usr/local/apps/citrineos/dist/uploads/',
      'ev_charger_core-citrine-1:/usr/local/apps/citrineos/apps/Server/dist/uploads/'
    ];
    
    for (const uPath of uploadPaths) {
      // Extract directory path by removing the file name or trailing slash
      const dirPath = uPath.split(':')[1].replace(/\/$/, '');
      await executeCommand(`docker exec ev_charger_core-citrine-1 mkdir -p ${dirPath}`);
      await executeCommand(`docker cp ${remoteFilePath} ${uPath}advanced_simulator.html`);
    }
    
    console.log('✅ Deployment Complete! The file is now on the Dev Server.');
    console.log('You can now access it at: https://dev-api.jakharspowerpoint.com/uploads/advanced_simulator.html');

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
