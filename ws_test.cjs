const WebSocket = require('ws');
const ws = new WebSocket('wss://dev-socket.jakharspowerpoint.com/1/ST-SIM-01');

ws.on('open', () => {
    console.log('Connected!');
    ws.close();
});

ws.on('error', (e) => {
    console.error('Error:', e.message);
});

ws.on('close', () => {
    console.log('Closed');
});
