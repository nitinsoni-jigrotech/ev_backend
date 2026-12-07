const { Client } = require('pg');
const client = new Client({ connectionString: 'postgres://citrine:citrine@localhost:5432/citrine' });
client.connect().then(() => {
  client.query('SELECT * FROM "LoginSessions" ORDER BY "loginAt" DESC LIMIT 5')
    .then(res => { console.log(JSON.stringify(res.rows, null, 2)); client.end(); })
    .catch(e => { console.error("Error:", e.message); client.end(); });
});
