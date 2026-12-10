import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';

const [version, chargerName, port, password = process.env.OCPP_SIM_PASSWORD] = process.argv.slice(2);
const protocol = { '1.6': 'ocpp1.6', '2.0.1': 'ocpp2.0.1', '2.1': 'ocpp2.1' }[version];
if (!protocol || !chargerName || !/^\d+$/.test(port || '')) {
  console.error('Usage: node tools/ocpp-sim.mjs <1.6|2.0.1|2.1> <ocppConnectionName> <port> [password]');
  process.exit(1);
}

const base = new URL(process.env.OCPP_SIM_URL || 'ws://localhost');
base.port = port;
base.pathname = base.pathname.replace(/\/$/, '') + '/' + encodeURIComponent(chargerName);
const legacy = version === '1.6';
const headers = password ? { Authorization: 'Basic ' + Buffer.from(chargerName + ':' + password).toString('base64') } : {};
const ws = new WebSocket(base, protocol, { headers, handshakeTimeout: 10_000 });
const pending = new Map();
let tx;
let heartbeat;
let meter;

function send(frame) {
  console.log('>', JSON.stringify(frame));
  ws.send(JSON.stringify(frame));
}

function call(action, payload) {
  const id = randomUUID();
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error(action + ' timed out'));
    }, 15_000);
    pending.set(id, { resolve, reject, timeout });
    send([2, id, action, payload]);
  });
}

async function status(connector, connectorStatus) {
  const timestamp = new Date().toISOString();
  if (legacy) return call('StatusNotification', { connectorId: connector, status: connectorStatus, errorCode: 'NoError', timestamp });
  return call('StatusNotification', { evseId: connector, connectorId: 1, connectorStatus, timestamp });
}

function event(eventType, triggerReason, context = {}) {
  const timestamp = new Date().toISOString();
  return call('TransactionEvent', {
    eventType, triggerReason, timestamp, seqNo: tx.seqNo++,
    transactionInfo: { transactionId: tx.id, ...context },
    evse: { id: tx.connector, connectorId: 1 },
    meterValue: [{ timestamp, sampledValue: [{
      value: tx.wh, measurand: 'Energy.Active.Import.Register', unitOfMeasure: { unit: 'Wh' },
    }] }],
    ...(eventType === 'Started' ? { idToken: tx.token } : {}),
  });
}

async function start(payload) {
  const connector = Number(payload.connectorId ?? payload.evseId ?? process.env.OCPP_SIM_CONNECTOR ?? 1);
  tx = { connector, wh: 1000, seqNo: 0, id: randomUUID(), token: payload.idToken || payload.idTag };
  if (legacy) {
    const result = await call('StartTransaction', {
      connectorId: connector, idTag: tx.token, meterStart: tx.wh, timestamp: new Date().toISOString(),
    });
    tx.id = result.transactionId;
    if (!Number.isInteger(tx.id)) throw new Error('StartTransaction confirmation has no numeric transaction ID');
  } else {
    await event('Started', 'RemoteStart', { remoteStartId: payload.remoteStartId, chargingState: 'Charging' });
  }
  await status(connector, legacy ? 'Charging' : 'Occupied');
  if (!tx) return;
  meter = setInterval(() => tick().catch(fail), 5000);
}

async function tick() {
  if (!tx) return;
  tx.wh += 125;
  if (legacy) {
    await call('MeterValues', {
      connectorId: tx.connector, transactionId: tx.id,
      meterValue: [{ timestamp: new Date().toISOString(), sampledValue: [
        { value: String(tx.wh), measurand: 'Energy.Active.Import.Register', unit: 'Wh' },
      ] }],
    });
  } else {
    await event('Updated', 'MeterValuePeriodic', { chargingState: 'Charging' });
  }
}

async function stop() {
  clearInterval(meter);
  const { connector, id, wh } = tx;
  if (legacy) {
    await call('StopTransaction', { transactionId: id, meterStop: wh, reason: 'Remote', timestamp: new Date().toISOString() });
  } else {
    await event('Ended', 'RemoteStop', { chargingState: 'Idle', stoppedReason: 'Remote' });
  }
  tx = undefined;
  await status(connector, 'Available');
}

function fail(error) {
  console.error(error.message);
  process.exitCode = 1;
  ws.close();
}

ws.on('open', async () => {
  try {
    const identifiers = { model: 'Phase8', vendorName: 'Jakhar simulator' };
    const boot = await call('BootNotification', legacy
      ? { chargePointModel: identifiers.model, chargePointVendor: identifiers.vendorName }
      : { reason: 'PowerUp', chargingStation: identifiers });
    if (boot.status !== 'Accepted') throw new Error('Boot status: ' + boot.status);
    await status(Number(process.env.OCPP_SIM_CONNECTOR || 1), 'Available');
    heartbeat = setInterval(() => call('Heartbeat', {}).catch(fail), Math.max(5, boot.interval || 30) * 1000);
  } catch (error) {
    fail(error);
  }
});

ws.on('message', (raw) => {
  try {
    const frame = JSON.parse(raw);
    console.log('<', JSON.stringify(frame));
    const [type, id, action, payload] = frame;
    if (type === 3 || type === 4) {
      const request = pending.get(id);
      if (!request) return;
      pending.delete(id);
      clearTimeout(request.timeout);
      if (type === 3) request.resolve(action);
      else request.reject(new Error(String(action) + ': ' + String(payload)));
      return;
    }
    if (type !== 2) return;
    if (action === 'RemoteStartTransaction' || action === 'RequestStartTransaction') {
      send([3, id, { status: tx ? 'Rejected' : 'Accepted' }]);
      if (!tx) start(payload).catch(fail);
    } else if (action === 'RemoteStopTransaction' || action === 'RequestStopTransaction') {
      const accepted = tx && String(tx.id) === String(payload.transactionId);
      send([3, id, { status: accepted ? 'Accepted' : 'Rejected' }]);
      if (accepted) stop().catch(fail);
    } else if (['DataTransfer', 'ClearChargingProfile', 'SetChargingProfile', 'ClearCache', 'ChangeAvailability'].includes(action)) {
      send([3, id, { status: 'Accepted' }]);
    } else if (action === 'GetChargingProfiles') {
      send([3, id, { status: 'NoProfiles' }]);
    } else if (action === 'GetConfiguration') {
      send([3, id, { configurationKey: [], unknownKey: payload.key || [] }]);
    } else {
      send([4, id, 'NotImplemented', 'Simulator does not implement ' + action, {}]);
    }
  } catch (error) {
    fail(error);
  }
});
ws.on('error', fail);
ws.on('close', (code, reason) => {
  clearInterval(heartbeat);
  clearInterval(meter);
  for (const { timeout } of pending.values()) clearTimeout(timeout);
  console.log('Closed', code, String(reason));
});
process.on('SIGINT', () => ws.close(1000));
