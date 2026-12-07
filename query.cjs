const { Client } = require('pg');
const client = new Client({
  host: '157.20.51.180',
  port: 6433,
  user: 'citrine',
  password: 'citrine',
  database: 'citrine'
});

client.connect().then(() => {
  return client.query(`SELECT email, password, role FROM "Users" WHERE role = 'TECHNICIAN'`);
}).then(res => {
  console.log("Technicians:");
  console.table(res.rows);
  client.end();
}).catch(console.error);
