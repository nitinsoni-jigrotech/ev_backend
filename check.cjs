const { Client } = require('pg');
const client = new Client({user: 'citrine', host: 'localhost', database: 'citrine', password: 'citrine', port: 5432});

client.connect()
  .then(() => client.query('SELECT "termsConditions" FROM "WebsiteContactInfo" WHERE id = $1', ['1']))
  .then(res => console.log(JSON.stringify(res.rows[0], null, 2)))
  .catch(console.error)
  .finally(() => client.end());
