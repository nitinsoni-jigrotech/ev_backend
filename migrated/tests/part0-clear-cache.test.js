import assert from 'node:assert/strict';
import http from 'node:http';
import nodeTest from 'node:test';
import express from 'express';
import { createEvRouter } from '../src/ev-app/routes/ev.routes.js';

function startTestApp(evBookingService) {
  const app = express();
  app.use(express.json());
  app.use(
    createEvRouter({
      models: {},
      evStationService: {},
      evBookingService,
      evWalletService: {},
      evConsumerService: {},
      evNotificationService: {},
      invoiceService: {},
      cronJobsService: {},
    }),
  );
  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

nodeTest('Step 0b: POST /data/ev/charger/:chargerId/clear-cache matches Old success data (ocppVersion, confirmation), offline 400, and 502 rejection', async () => {
  const mockSvc = {
    ocppSender: { sendCall: async () => ({}) },
    _verifyChargerConnected: async ({ chargerId }) => (
      chargerId === 'OFFLINE_CP' ? 'Charger is not connected over WebSocket' : null
    ),
    _resolveOcppConnectionName: async ({ chargerId }) => (
      chargerId === 'OFFLINE_CP' ? null : chargerId
    ),
    resolveOcppTarget: async ({ chargerId }) => ({
      ocppConnectionName: chargerId,
      protocol: chargerId === 'CP201' ? 'ocpp2.0.1' : 'ocpp1.6',
    }),
    sendChargingCommand: async (target) => (
      target.ocppConnectionName === 'REJECT_CP'
        ? { success: false, error: 'Rejected by charger' }
        : { success: true, payload: { status: 'Accepted' } }
    ),
  };

  const { server, baseUrl } = await startTestApp(mockSvc);
  try {
    // 1. Offline charger -> 400 "Cannot clear cache: ..."
    const offRes = await fetch(`${baseUrl}/data/ev/charger/OFFLINE_CP/clear-cache`, { method: 'POST' });
    const offJson = await offRes.json();
    assert.equal(offRes.status, 400);
    assert.equal(offJson.message, 'Cannot clear cache: Charger is not connected over WebSocket');

    // 2. Online charger -> 200 with ocppVersion and confirmation in data
    const okRes = await fetch(`${baseUrl}/data/ev/charger/CP201/clear-cache`, { method: 'POST' });
    const okJson = await okRes.json();
    assert.equal(okRes.status, 200);
    assert.equal(okJson.message, 'ClearCache command dispatched to charger');
    assert.equal(okJson.data.chargerId, 'CP201');
    assert.equal(okJson.data.ocppConnectionName, 'CP201');
    assert.equal(okJson.data.ocppVersion, 'ocpp2.0.1');
    assert.deepEqual(okJson.data.confirmation, { success: true, payload: { status: 'Accepted' } });

    // 3. Charger rejects -> 502
    const rejRes = await fetch(`${baseUrl}/data/ev/charger/REJECT_CP/clear-cache`, { method: 'POST' });
    const rejJson = await rejRes.json();
    assert.equal(rejRes.status, 502);
    assert.equal(rejJson.message, 'Charger did not accept ClearCache: Rejected by charger');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
