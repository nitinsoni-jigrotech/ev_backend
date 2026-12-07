const sqlite3 = require('sqlite3').verbose();
const db = new sqlite3.Database('./citrineos.sqlite');

db.serialize(() => {
  // First, find the exact table name for queries
  db.all('SELECT name FROM sqlite_master WHERE type="table"', (err, tables) => {
    if (err) {
      console.error("Error finding tables:", err);
      return;
    }
    
    // Look for a table name containing 'quer'
    const queryTable = tables.find(t => t.name.toLowerCase().includes('quer'));
    if (queryTable) {
      console.log(`Found table: ${queryTable.name}`);
      db.all(`SELECT * FROM ${queryTable.name}`, (err, rows) => {
        if (err) {
          console.error("Error fetching queries:", err);
        } else {
          console.log("=== SUBMITTED QUERIES ===");
          console.log(JSON.stringify(rows, null, 2));
        }
      });
    } else {
      console.log("Could not find a table for queries. Tables are:", tables.map(t => t.name).join(', '));
    }
  });
});
