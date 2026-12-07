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
    const dbPath = '/home/ev-charging/ev_charger_core/apps/Server/data/postgresql';

    // 1. Stop all Docker containers
    console.log('Stopping all Docker containers on server...');
    const downRes = await executeCommand(`cd ${composeDir} && docker compose -f docker-compose.local.yml down`);
    console.log('Containers stopped successfully!\n', downRes.stdout || downRes.stderr);

    // 2. Move the corrupted pgdata directory out of the way
    console.log('Moving corrupted pgdata directory...');
    const moveCmd = `mv ${dbPath}/pgdata ${dbPath}/pgdata_corrupted_${Date.now()}`;
    await executeCommand(moveCmd);
    console.log('Corrupted pgdata directory moved.');

    // 3. Start all containers (which will recreate an empty PostgreSQL database and run migrations)
    console.log('Starting Docker containers back up...');
    const upRes = await executeCommand(`cd ${composeDir} && docker compose -f docker-compose.local.yml up -d`);
    console.log('Containers started successfully!\n', upRes.stdout || upRes.stderr);

    // 4. Wait for database to initialize and sequelize migration to finish
    console.log('Waiting 20 seconds for database and server to initialize...');
    await new Promise(r => setTimeout(r, 20000));

    console.log('--- Current Docker Containers ---');
    const psRes = await executeCommand('docker ps');
    console.log(psRes.stdout);

    // 5. Run the seed scripts
    console.log('Running seed_all.cjs on server host...');
    const seedAll = await executeCommand(`cd ${composeDir} && node seed_all.cjs`);
    console.log('seed_all output:\n', seedAll.stdout, seedAll.stderr);

    console.log('Running seed_web_flow.cjs on server host...');
    const seedWeb = await executeCommand(`cd ${composeDir} && node seed_web_flow.cjs`);
    console.log('seed_web_flow output:\n', seedWeb.stdout, seedWeb.stderr);

    console.log('--- Database Recovery & Seeding Complete! ---');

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
