import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { loadBootstrapConfig, createDefaultConfig, defineConfig } from '../src/common/config/index.js';
import { setDbPool } from '../src/common/db/index.js';
import { MemoryCache } from '../src/common/integrations/cache.js';
import { clearSessionCache } from '../src/common/middleware/authMiddleware.js';
import { HealthCheckService } from '../src/common/docs/HealthCheckService.js';
import {
  createExpressApp,
  ensureStartupSchemaAndCrons,
  reconcileOrphanedSessionsOnStartup,
} from '../src/app.js';
import { CitrineExpressServer } from '../src/server.js';
import { invokeExpressApp as requestApp } from './helpers/httpMock.js';

describe('app-entry module', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = 'app-entry-test-secret';
    clearSessionCache();
    setDbPool({
      query: async (sql) => {
        if (sql.includes('SELECT 1')) return { rows: [{ ok: 1 }] };
        if (sql.includes('FROM "Users"')) {
          return { rows: [{ id: 'EV-1', role: 'EV_USER', status: 'Active', currentSessionId: 'sid-1', tenantId: 1 }] };
        }
        return { rows: [] };
      },
      end: async () => {},
    });
  });

  afterEach(() => {
    delete process.env.READ_ONLY_DB;
  });

  it('HealthCheckService verifies readiness and transitions liveness after notReadyThreshold', async () => {
    const mockWs = {
      getHttpServers: () => new Map([['ws-0', { listening: true }]]),
    };
    const mockBroker = { isConnected: () => true };
    const mockCache = new MemoryCache();

    const hc = new HealthCheckService(mockWs, mockBroker, mockCache, 0.01, { error: () => {} });
    const ready = await hc.checkReadiness();
    assert.equal(ready.status, 'pass');
    assert.equal(ready.checks.database.status, 'pass');
    assert.equal(ready.checks.cache.status, 'pass');
    assert.equal(ready.checks.rabbitmq.status, 'pass');

    hc.shutdown();
    const afterShutdown = await hc.checkReadiness();
    assert.equal(afterShutdown.status, 'fail');
    assert.equal(afterShutdown.checks.shutdown.error, 'shutting down');

    await new Promise((r) => setTimeout(r, 25));
    const live = hc.checkLiveness();
    assert.equal(live.status, 'fail');
    assert.equal(live.checks.readiness.status, 'fail');
  });

  it('reconcileOrphanedSessionsOnStartup cancels stale starting sessions and stops stuck active sessions', async () => {
    const actions = [];
    const oldStart = new Date(Date.now() - 400_000).toISOString();
    const models = {
      Booking: {
        findAll: async () => [
          { id: 'BK-STUCK-START', userId: 'U1', status: 'starting', startTime: oldStart },
          { id: 'BK-STUCK-ACTIVE', userId: 'U2', status: 'active', startTime: oldStart },
          { id: 'BK-FRESH', userId: 'U3', status: 'active', startTime: new Date().toISOString() },
        ],
      },
    };
    const container = {
      evBookingService: {
        cancelBooking: async (id) => { actions.push(['cancel', id]); },
        stopCharging: async (id) => { actions.push(['stop', id]); },
      },
    };

    const res = await reconcileOrphanedSessionsOnStartup({
      models,
      container,
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    });
    assert.equal(res.reconciled, 2);
    assert.deepEqual(actions, [
      ['cancel', 'BK-STUCK-START'],
      ['stop', 'BK-STUCK-ACTIVE'],
    ]);

    process.env.READ_ONLY_DB = 'true';
    const skipped = await reconcileOrphanedSessionsOnStartup({ models, container, logger: { warn: () => {} } });
    assert.equal(skipped.skipped, true);
  });

  it('createExpressApp assembles full middleware chain, auth guard, fallback /uploads & all routers', async () => {
    const { app } = createExpressApp({
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    });

    const bot = await requestApp(app, 'GET', '/.env');
    assert.equal(bot.status, 403);

    const health = await requestApp(app, 'GET', '/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.status, 'pass');

    const imgFallback = await requestApp(app, 'GET', '/uploads/stations/missing-station-xyz.png');
    assert.equal(imgFallback.status, 302);

    const protectedUnauth = await requestApp(app, 'GET', '/api/technician/faults');
    assert.equal(protectedUnauth.status, 401);

    const token = jwt.sign({ sub: 'EV-1', id: 'EV-1', role: 'EV_USER', sessionId: 'sid-1' }, process.env.JWT_SECRET);

    const missing = await requestApp(app, 'GET', '/definitely-missing-route-123', {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(missing.status, 404);
    assert.equal(missing.json.statusCode, 404);

    // Valid token with EV_USER can hit /data/ev/reference/states (or public check)
    const states = await requestApp(app, 'GET', '/data/ev/reference/states', {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(states.status, 200);
    assert.equal(states.json.success, true);
  });

  it('CitrineExpressServer initializes all OCPP modules, routes, websockets & shuts down cleanly', async () => {
    const bootstrapConfig = loadBootstrapConfig(process.env);
    const systemConfig = defineConfig(createDefaultConfig(process.env), process.env);

    const srv = new CitrineExpressServer({
      bootstrapConfig,
      systemConfig,
      cache: new MemoryCache(),
      connectBroker: false,
      deferWebsocketStart: true,
      initModuleHandlers: false,
      logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
    });

    await srv.initialize();
    assert.ok(srv.app);
    assert.ok(srv.httpServer);
    assert.ok(srv.ocppModules.certificates);
    assert.ok(srv.ocppModules.configuration);
    assert.ok(srv.ocppModules.evdriver);
    assert.ok(srv.ocppModules.monitoring);
    assert.ok(srv.ocppModules.reporting);
    assert.ok(srv.ocppModules.smartcharging);
    assert.ok(srv.ocppModules.transactions);
    assert.ok(srv.ocppModules.tenant);
    assert.ok(srv.websockets.io);
    assert.ok(srv.websockets.evLiveWs);

    const ready = await srv.healthCheckService.checkReadiness();
    assert.equal(ready.status, 'pass');

    const cron = await ensureStartupSchemaAndCrons({
      container: srv.container,
      logger: { info: () => {}, warn: () => {}, error: () => {} },
      startCrons: true,
    });
    cron.stopTimers();

    await srv.shutdown();
    const afterReady = await srv.healthCheckService.checkReadiness();
    assert.equal(afterReady.status, 'fail');
  });
});
