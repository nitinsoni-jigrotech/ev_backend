const { Client } = require('ssh2');
const conn = new Client();
conn.on('ready', () => {
  const query = `SELECT id, email, mobile, name FROM "Users" WHERE email ILIKE '%jagdish%' OR name ILIKE '%jagdish%';`;
  conn.exec(`docker exec -i ev_charger_core-ocpp-db-1 psql -U citrine -d citrine -c "${query}"`, (err, stream) => {
    let out = '';
    stream.on('close', () => {
      console.log('USER INFO:\n', out);
      conn.end();
    }).on('data', (data) => out += data.toString());
  });
}).connect({
  host: '157.20.51.180', port: 25917, username: 'root', password: 'Ga&2$bHg)%2nMc'
});
