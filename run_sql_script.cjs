const fs = require('fs');
const { Client } = require('pg');

const client = new Client({
    connectionString: 'postgresql://citrine:citrine@localhost:5432/citrine'
});

async function run() {
    await client.connect();
    const query = fs.readFileSync('sim_data.sql', 'utf8');
    try {
        await client.query(query);
        console.log("SQL executed successfully!");
    } catch (e) {
        console.error("Error executing query:", e);
    } finally {
        await client.end();
    }
}
run();
