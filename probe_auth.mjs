import { Client } from 'ssh2';
const conn = new Client();
conn.on('ready', () => {
    conn.exec('docker exec -i ev_charger_core-ocpp-db-1 psql -U citrine -d citrine -c \"SELECT table_name FROM information_schema.tables WHERE table_schema = ''public'' AND table_name ILIKE ''%Auth%'';\"', (err, stream) => {
        if (err) throw err;
        stream.on('close', () => conn.end()).on('data', (d) => process.stdout.write(d.toString()));
    });
}).connect({ host: '157.20.51.180', port: 25917, username: 'root', password: 'Ga&2$bHg)%2nMc' });
