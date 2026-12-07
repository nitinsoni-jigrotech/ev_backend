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
    console.log('Inserting AABBCCDD into Authorizations table...');
    const query = `
      docker exec ev_charger_core-ocpp-db-1 psql -U citrine -d citrine -c "
        INSERT INTO \\"Authorizations\\" (
          \\"tenantId\\", \\"idToken\\", \\"idTokenType\\", \\"status\\", 
          \\"concurrentTransaction\\", \\"realTimeAuth\\", \\"createdAt\\", \\"updatedAt\\"
        )
        SELECT 1, 'AABBCCDD', 'Central', 'Accepted', true, 'Never', NOW(), NOW()
        WHERE NOT EXISTS (
          SELECT 1 FROM \\"Authorizations\\" WHERE \\"idToken\\" = 'AABBCCDD'
        );
      "
    `;
    const result = await executeCommand(query);
    console.log('DB Result:\n', result.stdout);

    console.log('Verifying Authorizations table...');
    const verifyResult = await executeCommand(`docker exec ev_charger_core-ocpp-db-1 psql -U citrine -d citrine -c "SELECT id, \\"idToken\\", status FROM \\"Authorizations\\";"`);
    console.log(verifyResult.stdout);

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
