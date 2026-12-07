import WebSocket from 'ws';

// Details from your screenshot
const endpoint = 'wss://dev-socket.jakharspowerpoint.com/1';
const cpId = 'ST-SIM-01';
const serverUrl = `${endpoint}/${cpId}`;

console.log(`🔌 Connecting to ${serverUrl} with ocpp1.6 subprotocol...`);

const ws = new WebSocket(serverUrl, 'ocpp1.6');
let messageId = 1;
let meterInterval = null;
let heartbeatInterval = null;
let currentTransactionId = null;
let meterValue = 0;

function sendCall(action, payload) {
  const msgId = (messageId++).toString();
  const msg = JSON.stringify([2, msgId, action, payload]);
  console.log(`[SIMULATOR ⬆️] Sending ${action}:`, msg);
  ws.send(msg);
  return msgId;
}

function sendCallResult(msgId, payload) {
  const msg = JSON.stringify([3, msgId, payload]);
  console.log(`[SIMULATOR ⬆️] Sending CallResult for ${msgId}:`, msg);
  ws.send(msg);
}

ws.on('open', () => {
  console.log('[SIMULATOR ✅] WebSocket Connection Opened!');
  
  // Send BootNotification with details from screenshot
  sendCall("BootNotification", {
    chargePointVendor: "OcppWeb",
    chargePointModel: "Simulator",
    firmwareVersion: "1.0.0"
  });
});

ws.on('message', (data) => {
  const parsed = JSON.parse(data.toString());
  const typeId = parsed[0];

  if (typeId === 2) {
    // Received a CALL from server
    const msgId = parsed[1];
    const action = parsed[2];
    const payload = parsed[3];

    console.log(`\n[SERVER ⬇️] Received CALL ${action}:`, payload);

    if (action === 'RemoteStartTransaction') {
      sendCallResult(msgId, { status: "Accepted" });
      console.log(`[SIMULATOR 🟢] Accepted RemoteStartTransaction. Starting transaction...`);
      
      setTimeout(() => {
        sendCall("StartTransaction", {
          connectorId: payload.connectorId || 1,
          idTag: payload.idTag,
          meterStart: meterValue,
          timestamp: new Date().toISOString()
        });
      }, 1000);

    } else if (action === 'RemoteStopTransaction') {
      sendCallResult(msgId, { status: "Accepted" });
      console.log(`[SIMULATOR 🛑] Accepted RemoteStopTransaction. Stopping transaction...`);
      
      if (meterInterval) {
        clearInterval(meterInterval);
        meterInterval = null;
      }
      
      setTimeout(() => {
        sendCall("StopTransaction", {
          meterStop: meterValue,
          timestamp: new Date().toISOString(),
          transactionId: currentTransactionId || payload.transactionId,
          reason: "Remote"
        });
        currentTransactionId = null;
      }, 1000);

    } else {
      console.log(`[SIMULATOR ⚠️] Not Implemented action: ${action}`);
      const errorMsg = JSON.stringify([4, msgId, "NotImplemented", "Not implemented", {}]);
      ws.send(errorMsg);
    }
  } else if (typeId === 3) {
    // Received a CALLRESULT from server
    const msgId = parsed[1];
    const payload = parsed[2];

    console.log(`\n[SERVER ⬇️] Received CALLRESULT for ${msgId}:`, payload);

    // If BootNotification was Accepted, start Heartbeat
    if (payload.status === 'Accepted' && payload.currentTime && payload.interval) {
        console.log(`[SIMULATOR 💓] BootNotification accepted. Starting Heartbeat every 60s...`);
        if (!heartbeatInterval) {
            heartbeatInterval = setInterval(() => {
                sendCall("Heartbeat", {});
            }, 60000);
        }
    }

    // If it's a response to StartTransaction
    if (payload.idTagInfo && payload.idTagInfo.status === 'Accepted' && payload.transactionId) {
      currentTransactionId = payload.transactionId;
      console.log(`[SIMULATOR 🔋] Transaction ${currentTransactionId} started successfully! Starting MeterValues loop (5s)...`);
      
      meterInterval = setInterval(() => {
        meterValue += 100; // Increment 100 Wh
        sendCall("MeterValues", {
          connectorId: 1,
          transactionId: currentTransactionId,
          meterValue: [{
            timestamp: new Date().toISOString(),
            sampledValue: [{
              value: meterValue.toString(),
              context: "Sample.Periodic",
              format: "Raw",
              measurand: "Energy.Active.Import.Register",
              unit: "Wh"
            }]
          }]
        });
      }, 5000);
    }
  }
});

ws.on('close', (code, reason) => {
  console.log(`[SIMULATOR ❌] Connection closed. Code: ${code} Reason: ${reason}`);
  if (meterInterval) clearInterval(meterInterval);
  if (heartbeatInterval) clearInterval(heartbeatInterval);
});

ws.on('error', (err) => {
  console.error('[SIMULATOR 💥] WebSocket Error:', err);
});
