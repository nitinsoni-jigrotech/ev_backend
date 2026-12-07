const { Client } = require('ssh2');
const conn = new Client();

const dbQuery = \
  SELECT id, email, mobile, name FROM "Users" WHERE email = 'jagdishjakhar07@gmail.com';
\;

conn.on('ready', () => {
  conn.exec(\docker exec -i ev_charger_core-ocpp-db-1 psql -U citrine -d citrine -c "\\pset format csv" -c "SELECT id, name, email FROM \\"Users\\" WHERE email = 'jagdishjakhar07@gmail.com';" \, (err, stream) => {
    if (err) throw err;
    let out = '';
    stream.on('close', (code, signal) => {
      console.log('USER INFO:', out);
      conn.end();
    }).on('data', (data) => {
      out += data.toString();
    }).stderr.on('data', (data) => {
      console.error('STDERR:', data.toString());
    });
  });
}).connect({
  host: '157.20.51.180',
  port: 25917,
  username: 'root',
  password: 'Ga&2$bHg)%2nMc'
});
