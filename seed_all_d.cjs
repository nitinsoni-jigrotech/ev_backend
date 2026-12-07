const { exec } = require('child_process');
const path = require('path');

const sqlFile = path.join(__dirname, 'seed_data.sql');

console.log('Starting database seed from data dump...');

// Disable foreign key constraints temporarily, then load data
const preCmd = `docker exec -i ev-charger-ocpp-db-1 psql -U citrine -d citrine -c "SET session_replication_role = 'replica';"`;
const runCmd = `docker exec -i ev-charger-ocpp-db-1 psql -U citrine -d citrine < "${sqlFile}"`;
const postCmd = `docker exec -i ev-charger-ocpp-db-1 psql -U citrine -d citrine -c "SET session_replication_role = 'origin';"`;

exec(preCmd, (err1) => {
    if (err1) console.error(err1);
    const child = exec(runCmd, (err2, stdout, stderr) => {
        if (err2) {
            console.error(`Error executing seed script: ${err2.message}`);
        } else {
            console.log('Database seeded successfully from seed_data.sql!');
        }
        exec(postCmd, (err3) => {
            if (err3) console.error(err3);
            console.log('Finished.');
        });
    });
});
