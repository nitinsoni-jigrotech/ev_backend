const { Client } = require('ssh2');
const conn = new Client();
conn.on('ready', () => {
  console.log('Connected, running deploy script...');
  conn.exec(`cd /home/ev-charging/ev_charger_core_dev && git pull origin develop && docker compose -f docker-compose.local-dev.yml build citrine && docker compose -f docker-compose.local-dev.yml up -d citrine`, (err, stream) => {
    if (err) throw err;
    let out = '';
    stream.on('close', (code, signal) => {
      console.log('Deploy Output:\n', out);
      conn.end();
    }).on('data', (data) => {
      out += data;
    });
  });
}).connect({
  host: '157.20.51.180',
  port: 25917,
  username: 'root',
  password: 'Ga&2$bHg)%2nMc'
});
