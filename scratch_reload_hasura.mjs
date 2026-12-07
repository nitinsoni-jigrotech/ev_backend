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
    const composeDir = '/home/ev-charging/ev_charger_core';

    // 1. Revert the patch on the server back to pinCode (camelCase) since the new DB migration created it as pinCode
    console.log('Patching seed_web_flow.cjs on the server back to pinCode...');
    const patchRes = await executeCommand(`sed -i 's/"pincode"/"pinCode"/g' ${composeDir}/seed_web_flow.cjs`);
    console.log('Patch completed. Code:', patchRes.code);

    // 2. Run seed_all.cjs on server host
    console.log('Running seed_all.cjs on server host...');
    const seedAll = await executeCommand(`cd ${composeDir} && node seed_all.cjs`);
    console.log('seed_all output:\n', seedAll.stdout, seedAll.stderr);

    // 3. Run seed_web_flow.cjs on server host
    console.log('Running seed_web_flow.cjs on server host...');
    const seedWeb = await executeCommand(`cd ${composeDir} && node seed_web_flow.cjs`);
    console.log('seed_web_flow output:\n', seedWeb.stdout, seedWeb.stderr);

    // 4. Reload Hasura Metadata via localhost and public domain
    console.log('Reloading Hasura Metadata via public domain...');
    const reloadPublic = await executeCommand(`curl -s -X POST https://graph.jakharspowerpoint.com/v1/metadata -H 'Content-Type: application/json' -d '{"type": "reload_metadata", "args": {}}'`);
    console.log('Public Reload Result:\n', reloadPublic.stdout || reloadPublic.stderr);

    console.log('Checking docker containers port mappings...');
    const psRes = await executeCommand('docker ps');
    console.log(psRes.stdout);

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
