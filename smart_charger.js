import WebSocket from 'ws';
import { v4 as uuidv4 } from 'uuid';

const WS_URL = 'wss://dev-socket.jakharspowerpoint.com/1/ST-SIM-01';

const ws = new WebSocket(WS_URL, ['ocpp1.6']);
let messageIdCounter = 1;
let currentTransactionId = null;
let meterValueInterval = null;
let currentEnergy = 10000; // Starting energy in Wh

console.log(`🔌 Connecting to ${WS_URL}...`);

ws.on('open', () => {
    console.log('✅ Connected to CSMS');
    // 1. Send BootNotification
    sendMessage("BootNotification", {
        chargePointVendor: "OcppWeb",
        chargePointModel: "SmartSimulator",
        chargePointSerialNumber: "ST-SIM-01-12345",
        firmwareVersion: "2.0.0"
    });

    // 2. Send StatusNotification (Available)
    setTimeout(() => {
        sendMessage("StatusNotification", {
            connectorId: 1,
            errorCode: "NoError",
            status: "Available"
        });
        console.log('🔋 Charger is now Available. Waiting for RemoteStartTransaction from App/API...');
    }, 1000);
});

ws.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    const messageTypeId = msg[0];

    // Handle Incoming Requests (Call from CSMS to Charger)
    if (messageTypeId === 2) {
        const msgId = msg[1];
        const action = msg[2];
        const payload = msg[3];

        console.log(`⬇️ Received Request: ${action}`);

        if (action === 'RemoteStartTransaction') {
            // Reply with Accepted
            ws.send(JSON.stringify([3, msgId, { status: "Accepted" }]));
            console.log('✅ Accepted RemoteStartTransaction');
            
            // Start the transaction automatically
            setTimeout(() => {
                startTransaction(payload.idTag);
            }, 1000);
        }
        else if (action === 'RemoteStopTransaction') {
            // Reply with Accepted
            ws.send(JSON.stringify([3, msgId, { status: "Accepted" }]));
            console.log('🛑 Accepted RemoteStopTransaction');
            
            // Stop the transaction automatically
            setTimeout(() => {
                stopTransaction();
            }, 1000);
        }
        else {
            // Reply NotSupported for anything else
            ws.send(JSON.stringify([4, msgId, "NotSupported", "Action not supported", {}]));
        }
    }
    
    // Handle CSMS Responses (CallResult)
    else if (messageTypeId === 3) {
        const payload = msg[2];
        if (payload.transactionId) {
            currentTransactionId = payload.transactionId;
            console.log(`✅ StartTransaction confirmed by CSMS. TransactionID: ${currentTransactionId}`);
        }
    }
});

ws.on('close', () => {
    console.log('❌ Disconnected from CSMS');
    if (meterValueInterval) clearInterval(meterValueInterval);
});

ws.on('error', (err) => {
    console.error('⚠️ WebSocket Error:', err.message);
});

// Helper function to send messages
function sendMessage(action, payload) {
    const msgId = uuidv4();
    const msg = [2, msgId, action, payload];
    console.log(`⬆️ Sending ${action}...`);
    ws.send(JSON.stringify(msg));
}

// Function to start transaction and auto-increment meter values
function startTransaction(idTag) {
    console.log('🚀 Starting Transaction...');
    sendMessage("StartTransaction", {
        connectorId: 1,
        idTag: idTag,
        meterStart: currentEnergy,
        timestamp: new Date().toISOString()
    });

    sendMessage("StatusNotification", {
        connectorId: 1,
        errorCode: "NoError",
        status: "Charging"
    });

    // Start sending incrementing MeterValues every 5 seconds
    if (meterValueInterval) clearInterval(meterValueInterval);
    meterValueInterval = setInterval(() => {
        currentEnergy += 150; // Increment energy by 150 Wh every 5 seconds
        console.log(`📈 Sending MeterValues: Energy=${currentEnergy} Wh`);
        
        sendMessage("MeterValues", {
            connectorId: 1,
            transactionId: currentTransactionId || 0, // In real life, wait for CSMS to give transactionId
            meterValue: [{
                timestamp: new Date().toISOString(),
                sampledValue: [
                    {
                        value: currentEnergy.toString(),
                        context: "Sample.Periodic",
                        format: "Raw",
                        measurand: "Energy.Active.Import.Register",
                        unit: "Wh"
                    },
                    {
                        value: "150000",
                        context: "Sample.Periodic",
                        format: "Raw",
                        measurand: "Power.Active.Import",
                        unit: "W"
                    }
                ]
            }]
        });
    }, 5000);
}

function stopTransaction() {
    console.log('⏹️ Stopping Transaction...');
    if (meterValueInterval) {
        clearInterval(meterValueInterval);
        meterValueInterval = null;
    }

    sendMessage("StopTransaction", {
        transactionId: currentTransactionId || 0,
        meterStop: currentEnergy,
        timestamp: new Date().toISOString(),
        idTag: "RFID_TAG_001", // Or use the one from start
        reason: "Remote"
    });

    sendMessage("StatusNotification", {
        connectorId: 1,
        errorCode: "NoError",
        status: "Available"
    });
    
    currentTransactionId = null;
}
