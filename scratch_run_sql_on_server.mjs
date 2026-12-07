import { Client } from 'ssh2';

const conn = new Client();

const sqlContent = `UPDATE "Stations" SET status = 'approved';`;

function run() {
  const conn = new Client();
  conn.on('ready', () => {
    console.log('SSH Connection Established!');
    
    conn.sftp((err, sftp) => {
      if (err) {
        console.error('SFTP Error:', err);
        conn.end();
        return;
      }
      
      const writeStream = sftp.createWriteStream('/tmp/run_sim_seed.sql');
      
      writeStream.on('close', () => {
        console.log('SQL file successfully written via SFTP.');
        
        console.log('Executing psql block...');
        conn.exec('docker exec -i ev_charger_core-ocpp-db-1 psql -U citrine -d citrine < /tmp/run_sim_seed.sql', (execErr, stream) => {
          if (execErr) {
            console.error('Failed to execute psql:', execErr);
            conn.end();
            return;
          }
          let stdout = '';
          let stderr = '';
          stream.on('close', (code, signal) => {
            console.log('psql execution completed. Exit Code:', code);
            console.log('STDOUT:\n', stdout);
            console.log('STDERR:\n', stderr);
            
            // Delete temp file after execution
            sftp.unlink('/tmp/run_sim_seed.sql', (unlinkErr) => {
              if (unlinkErr) console.warn('Unlink Warning:', unlinkErr);
              conn.end();
            });
          }).on('data', (d) => {
            stdout += d.toString();
          }).stderr.on('data', (d) => {
            stderr += d.toString();
          });
        });
      });
      
      writeStream.write(sqlContent);
      writeStream.end();
    });
  }).on('error', (err) => {
    console.error('SSH Connection Error:', err);
  }).connect({
    host: '157.20.51.180',
    port: 25917,
    username: 'root',
    password: 'Ga&2$bHg)%2nMc'
  });
}

run();
