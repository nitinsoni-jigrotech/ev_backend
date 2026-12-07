import WebSocket from 'ws';

const ws = new WebSocket('wss://dev-socket.jakharspowerpoint.com/1/ST-SIM-02', ['ocpp1.6']);

ws.on('open', () => {
    console.log('Connected!');
    ws.close();
});
ws.on('error', (e) => {
    console.log('Error:', e.message);
});
ws.on('unexpected-response', (req, res) => {
    console.log('Unexpected response:', res.statusCode);
});
