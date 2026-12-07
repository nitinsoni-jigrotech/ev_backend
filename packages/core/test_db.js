import sqlite3 from 'sqlite3';
const db = new sqlite3.Database('citrineos.sqlite');
db.serialize(() => {
  db.each("SELECT id, lat, lng, city, state FROM Stations WHERE id = 'dummy_st_blr'", (err, row) => {
    console.log(row);
  });
});
