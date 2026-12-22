import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { WebSocket } from 'ws';
import { CryptoUtils } from '../src/common/utils/crypto.js';
import { CacheNamespace } from '../src/common/integrations/cache.js';
import {
  Authenticator,
  UnknownStationFilter,
  ConnectedStationFilter,
  NetworkProfileFilter,
  BasicAuthenticationFilter,
  UpgradeAuthenticationError,
  UpgradeUnknownError,
  WebsocketNetworkConnection,
  EvLiveChargingWsManager,
  formatLiveTelemetryPayload,
  initSocketIO,
  initStationScreenSocket,
} from '../src/common/realtime/index.js';

function createFakeWs(protocol = 'ocpp1.6') {
  const emitter = new EventEmitter();
  emitter.protocol = protocol;
  emitter.readyState = WebSocket.OPEN;
  emitter.sent = [];
  emitter.closedWith = null;
  emitter.terminated = false;
  emitter.paused = false;
  emitter.pause = () => { emitter.paused = true; };
  emitter.resume = () => { emitter.paused = false; };
  emitter.send = (data, cb) => {
    emitter.sent.push(data);
    if (typeof cb === 'function') cb(null);
  };
  emitter.close = (code, reason) => {
    emitter.closedWith = { code, reason };
    emitter.readyState = WebSocket.CLOSED;
    emitter.emit('close', code, Buffer.from(String(reason || '')));
  };
  emitter.terminate = () => {
    emitter.terminated = true;
    emitter.readyState = WebSocket.CLOSED;
  };
  emitter.ping = () => {};
  emitter.pong = () => {};
  return emitter;
}

describe('websockets module', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = 'ws-test-jwt-secret';
  });

  it('Authenticator enforces UnknownStation, ConnectedStation, NetworkProfile, and BasicAuth filters', async () => {
    const hashed = CryptoUtils.getPasswordHash('SuperSecret123456!');
    const cacheStore = new Map();
    const cache = {
      get: async (k, ns) => cacheStore.get(`${ns}:${k}`) ?? null,
    };
    const locationRepo = {
      doesChargingStationExistByStationId: async (_t, id) => id === 'CHG-01',
    };
    const deviceModelRepo = {
      readAllByQuerystring: async (_t, q) => {
        if (q.variable_name === 'NetworkConfigurationPriority') return [{ value: '1,2' }];
        if (q.variable_name === 'BasicAuthPassword') return [{ value: hashed }];
        return [];
      },
    };

    const auth = new Authenticator(
      new UnknownStationFilter(locationRepo),
      new ConnectedStationFilter(cache),
      new NetworkProfileFilter(deviceModelRepo),
      new BasicAuthenticationFilter(deviceModelRepo),
    );

    // Rejects unknown station
    await assert.rejects(
      () => auth.authenticate({ url: '/CHG-UNKNOWN', headers: {} }, 1, { securityProfile: 0, allowUnknownChargingStations: false }),
      UpgradeUnknownError,
    );

    // Rejects disallowed securityProfile 0 (only 1,2 allowed)
    await assert.rejects(
      () => auth.authenticate({ url: '/CHG-01', headers: {} }, 1, { securityProfile: 0 }),
      UpgradeAuthenticationError,
    );

    // Rejects bad Basic Auth password
    const badCreds = Buffer.from('CHG-01:WrongPass').toString('base64');
    await assert.rejects(
      () => auth.authenticate({ url: '/CHG-01', headers: { authorization: `Basic ${badCreds}` } }, 1, { securityProfile: 1 }),
      UpgradeAuthenticationError,
    );

    // Accepts valid Basic Auth password
    const goodCreds = Buffer.from('CHG-01:SuperSecret123456!').toString('base64');
    const ok = await auth.authenticate({ url: '/CHG-01', headers: { authorization: `Basic ${goodCreds}` } }, 1, { securityProfile: 1 });
    assert.equal(ok.identifier, 'CHG-01');

    // Rejects duplicate active connection in cache
    cacheStore.set(`${CacheNamespace.Connections}:1:CHG-01`, JSON.stringify({ id: 'srv-1' }));
    await assert.rejects(
      () => auth.authenticate({ url: '/CHG-01', headers: { authorization: `Basic ${goodCreds}` } }, 1, { securityProfile: 1 }),
      UpgradeAuthenticationError,
    );
  });

  it('WebsocketNetworkConnection registers connections, handles OCPP messages, sends messages & cleans up on close', async () => {
    const cacheMap = new Map();
    const cache = {
      get: async (k, ns) => cacheMap.get(`${ns}:${k}`) ?? null,
      set: async (k, v, ns) => { cacheMap.set(`${ns}:${k}`, v); return true; },
      setIfNotExist: async (k, v, ns) => {
        if (cacheMap.has(`${ns}:${k}`)) return false;
        cacheMap.set(`${ns}:${k}`, v);
        return true;
      },
      remove: async (k, ns) => cacheMap.delete(`${ns}:${k}`),
      updateExpiration: async () => true,
    };

    const routerCalls = [];
    const router = {
      doesChargingStationExistByStationId: async () => true,
      registerConnection: async (t, id, proto) => {
        routerCalls.push(['register', t, id, proto]);
        return true;
      },
      deregisterConnection: async (t, id) => {
        routerCalls.push(['deregister', t, id]);
        return true;
      },
      onMessage: (identifier, message, _ts, protocol) => {
        routerCalls.push(['message', identifier, message, protocol]);
      },
    };

    const conn = new WebsocketNetworkConnection(
      { util: { networkConnection: { websocketServers: [] } } },
      cache,
      null,
      router,
      null,
      { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
      null,
      null,
      null,
      { deferStart: true },
    );

    const wsConfig = { id: 'ws-1', tenantId: 1, protocols: ['ocpp1.6', 'ocpp2.0.1'], pingInterval: 0 };
    assert.equal(conn._handleProtocols(new Set(['ocpp2.0.1']), {}, wsConfig.protocols), 'ocpp2.0.1');
    assert.equal(conn._handleProtocols(new Set(['ocpp1.5']), {}, wsConfig.protocols), false);

    const ws1 = createFakeWs('ocpp1.6');
    await conn._onConnection(ws1, wsConfig, 0, { url: '/CHG-100', headers: {}, socket: { remoteAddress: '10.0.0.1', remotePort: 1234 } });
    assert.equal(ws1.paused, false);
    assert.equal(routerCalls[0][0], 'register');
    assert.ok(cacheMap.has(`${CacheNamespace.Connections}:1:CHG-100`));

    ws1.onmessage({ data: '[2,"m1","Heartbeat",{}]' });
    assert.equal(routerCalls[1][0], 'message');
    assert.equal(routerCalls[1][1], '1:CHG-100');
    assert.ok(cacheMap.has(`${CacheNamespace.Connections}:lastPing:CHG-100`));

    await conn.sendMessage('1:CHG-100', '[3,"m1",{}]');
    assert.equal(ws1.sent[0], '[3,"m1",{}]');

    // Stale replacement closes old socket cleanly
    const ws2 = createFakeWs('ocpp2.0.1');
    await conn._onConnection(ws2, wsConfig, 0, { url: '/CHG-100', headers: {}, socket: { remoteAddress: '10.0.0.2', remotePort: 1235 } });
    assert.equal(ws1.terminated, true);
    await conn.disconnect(1, 'CHG-100');
    assert.equal(ws2.closedWith.code, 1000);
  });

  it('EvLiveChargingWsManager formats telemetry, authenticates token, pushes updates & cleans up', async () => {
    const emitter = new EventEmitter();
    const bookingRecord = {
      id: 'BK-99',
      userId: 'USR-99',
      stationId: 'ST-99',
      status: 'active',
      isLive: true,
      isPaused: false,
      energy: 4.5,
      chargePercent: 55,
      amount: 300,
      ratePerKwh: 15,
      power: 60,
    };
    const models = {
      Booking: { findByPk: async (id) => (id === 'BK-99' ? bookingRecord : null) },
      Station: { findByPk: async () => ({ id: 'ST-99', pricePerUnit: 15, maxPower: 60 }) },
    };

    const mgr = new EvLiveChargingWsManager({
      models,
      liveSessionEmitter: emitter,
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    });

    assert.equal(mgr.matchPath('/data/ev/charging/BK-99/socket?token=abc'), 'BK-99');
    assert.equal(mgr.matchPath('/data/ev/other'), null);

    const payload = formatLiveTelemetryPayload(bookingRecord, {
      percentComplete: 45,
      powerRatingKw: 60,
      unitsConsumed: 4.5,
      costConsumedSoFar: 67.5,
      timeRemainingMin: 12,
      chargingTimeSecs: 270,
    });
    assert.equal(payload.bookingId, 'BK-99');
    assert.equal(payload.chargingStatus, 'ACTIVE');
    assert.equal(payload.actions.canPause, true);
    assert.equal(payload.elapsedFormatted, '04:30');

    const token = jwt.sign({ sub: 'USR-99' }, process.env.JWT_SECRET);
    const ws = createFakeWs();
    mgr._onConnection(
      ws,
      { headers: { authorization: `Bearer ${token}` } },
      'BK-99',
      new URL('http://localhost/data/ev/charging/BK-99/socket'),
    );

    await new Promise((r) => setTimeout(r, 20));
    assert.ok(ws.sent.length >= 1);
    const initial = JSON.parse(ws.sent[0]);
    assert.equal(initial.bookingId, 'BK-99');

    emitter.emit('session_update', { sessionId: 'BK-99' });
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(ws.sent.length >= 2);

    ws.close(1000, 'done');
    assert.equal(mgr.activeConnections.has('BK-99'), false);
    await mgr.shutdown();
  });

  it('initSocketIO and initStationScreenSocket wire namespaces and broadcast liveSessionEmitter events', async () => {
    const dummyHttpServer = http.createServer();
    const emitter = new EventEmitter();
    const emitted = [];

    const models = {
      Booking: {
        findByPk: async (id) => ({
          id,
          stationId: 'ST-1',
          userId: 'USR-1',
          chargerId: 'CHG-1',
          connectorId: '1',
          status: 'active',
          energy: 2,
          amount: 100,
          power: 50,
        }),
        findOne: async () => null,
      },
      Station: { findByPk: async () => ({ id: 'ST-1', name: 'Test Hub', ownerId: 'OWN-1', adminId: 'ADM-1', maxPower: 50, pricePerUnit: 18 }) },
      User: { findByPk: async () => ({ id: 'USR-1', name: 'Alice', mobile: '9876543210' }) },
      Vehicle: { findByPk: async () => null },
      Charger: { findOne: async () => ({ id: 'CHG-1', stationId: 'ST-1' }) },
    };

    const handle = initSocketIO(dummyHttpServer, {
      models,
      liveSessionEmitter: emitter,
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    });

    // Spy on station-screen namespace room emit
    const origOf = handle.io.of.bind(handle.io);
    const stationNs = origOf('/station-screen');
    const origTo = stationNs.to.bind(stationNs);
    stationNs.to = (room) => {
      const target = origTo(room);
      const origEmit = target.emit.bind(target);
      target.emit = (ev, data) => {
        emitted.push({ room, ev, data });
        return origEmit(ev, data);
      };
      return target;
    };

    emitter.emit('session_start', { sessionId: 'BK-1', stationId: 'ST-1' });
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(emitted.some((e) => e.room === 'station:ST-1' && e.ev === 'charging_start'));

    const standaloneIo = {
      of: () => ({
        use: () => {},
        on: () => {},
        to: (room) => ({ emit: (ev, data) => emitted.push({ standalone: true, room, ev, data }) }),
      }),
    };
    const screen = initStationScreenSocket(standaloneIo, emitter, { info: () => {} });
    emitter.emit('booking_created', { stationId: 'ST-2', chargerId: 'CHG-2' });
    assert.ok(emitted.some((e) => e.standalone && e.room === 'station:ST-2' && e.data.status === 'Preparing'));
    screen.cleanup();
    await handle.shutdown();
    dummyHttpServer.close();
  });
});
