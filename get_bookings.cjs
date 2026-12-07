const sqlite = require('sqlite3').verbose();
const db = new sqlite.Database('./citrineos.sqlite');
db.all('SELECT id, status FROM Bookings ORDER BY createdAt DESC LIMIT 5', (err, rows) => {
  console.log(rows);
});
