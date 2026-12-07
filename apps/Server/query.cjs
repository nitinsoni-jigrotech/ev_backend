const { Client } = require('pg');
const client = new Client({
  user: 'citrine',
  host: 'localhost',
  database: 'citrine',
  password: 'citrine',
  port: 5432
});

client.connect()
  .then(() => client.query('SELECT * FROM "Users"'))
  .then(res => {
    console.log("USERS:", res.rows);
    return client.query('SELECT * FROM "TechnicianUsers"').catch(() => ({ rows: [] }));
  })
  .then(res => {
    console.log("TECHNICIAN USERS:", res.rows);
    client.end();
  })
  .catch(err => {
    console.error(err);
    client.end();
  });





