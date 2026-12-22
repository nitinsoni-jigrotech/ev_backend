import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import express from 'express';
import jwt from 'jsonwebtoken';
import { setDbPool } from '../src/common/db/index.js';
import { RbacRulesLoader, getSecurityFlags } from '../src/common/config/index.js';
import { invokeExpressApp as requestApp } from './helpers/httpMock.js';
import {
  botShieldMiddleware,
  requestRewriteMiddleware,
  createAuthMiddleware,
  clearSessionCache,
  evResponseWrapperMiddleware,
  uploadsFallbackMiddleware,
  notFoundHandler,
  createErrorHandler,
  validateSchema,
} from '../src/common/middleware/index.js';

describe('middleware module', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = 'unit-test-secret';
    clearSessionCache();
    setDbPool({
      query: async (sql, params) => {
        if (sql.includes('FROM "Users"')) {
          const id = params[0];
          if (id === 'TECH-1') {
            return { rows: [{ id: 'TECH-1', role: 'TECHNICIAN', status: 'Active', currentSessionId: 'sid-1', tenantId: 1 }] };
          }
          if (id === 'EV-1') {
            return { rows: [{ id: 'EV-1', role: 'EV_USER', status: 'Active', currentSessionId: 'sid-ev', tenantId: 1 }] };
          }
          return { rows: [] };
        }
        return { rows: [] };
      },
    });
  });

  afterEach(() => {
    delete process.env.JWT_SECRET;
    delete process.env.SECURITY_REQUIRE_AUTH_UPLOAD;
  });

  it('blocks bot probe URLs with 403', async () => {
    const app = express();
    app.use(botShieldMiddleware);
    app.get('*', (_req, res) => res.json({ ok: true }));

    const r1 = await requestApp(app, 'GET', '/.env');
    assert.equal(r1.status, 403);
    const r2 = await requestApp(app, 'GET', '/wp-admin/install.php');
    assert.equal(r2.status, 403);
    const r3 = await requestApp(app, 'GET', '/health');
    assert.equal(r3.status, 200);
  });

  it('mirrors Fastify onRequest rewrite behavior for legacy booking aliases', async () => {
    const app = express();
    app.use(requestRewriteMiddleware({ info: () => {} }));
    app.get('/data/ev/bookings', (req, res) => res.json({ url: req.url, q: req.query }));
    app.use(notFoundHandler);

    const res = await requestApp(app, 'GET', '/api/v1/user/bookings?status=active');
    assert.equal(res.status, 404);
    assert.equal(res.json.message, 'Route GET:/data/ev/bookings?status=active not found');
  });

  it('enforces strict jwt.verify (rejects forged/unsigned JWTs) and RBAC rules', async () => {
    const rbacLoader = new RbacRulesLoader(path.resolve(import.meta.dirname, '../rbac-rules.json'));
    await rbacLoader.ready();

    const app = express();
    app.use(
      createAuthMiddleware({
        systemConfig: { util: { authProvider: { localByPass: false } } },
        rbacLoader,
        securityFlags: getSecurityFlags(),
      }),
    );
    app.get('/api/technician/faults', (_req, res) => res.json({ ok: true }));
    app.get('/data/ev/stations', (_req, res) => res.json({ stations: [] }));
    app.post('/data/upload', (_req, res) => res.json({ uploaded: true }));

    // Public route works without token
    const pub = await requestApp(app, 'GET', '/data/ev/stations');
    assert.equal(pub.status, 200);

    // Deferred route works without token when flag is false
    const deferred = await requestApp(app, 'POST', '/data/upload');
    assert.equal(deferred.status, 200);

    // Forged token signed with wrong secret MUST be rejected (no jwt.decode fallback!)
    const forged = jwt.sign({ sub: 'TECH-1', role: 'TECHNICIAN', sid: 'sid-1' }, 'wrong-secret');
    const forgedRes = await requestApp(app, 'GET', '/api/technician/faults', {
      headers: { Authorization: `Bearer ${forged}` },
    });
    assert.equal(forgedRes.status, 401);

    // Valid EV_USER token denied on TECHNICIAN RBAC route (403)
    const evToken = jwt.sign({ sub: 'EV-1', role: 'EV_USER', sid: 'sid-ev' }, 'unit-test-secret');
    const rbacDenied = await requestApp(app, 'GET', '/api/technician/faults', {
      headers: { Authorization: `Bearer ${evToken}` },
    });
    assert.equal(rbacDenied.status, 403);

    // Valid TECHNICIAN token allowed
    const techToken = jwt.sign({ sub: 'TECH-1', role: 'TECHNICIAN', sid: 'sid-1' }, 'unit-test-secret');
    const techOk = await requestApp(app, 'GET', '/api/technician/faults', {
      headers: { Authorization: `Bearer ${techToken}` },
    });
    assert.equal(techOk.status, 200);
  });

  it('enforces deferred security flags when enabled via env', async () => {
    process.env.SECURITY_REQUIRE_AUTH_UPLOAD = 'true';
    const app = express();
    app.use(
      createAuthMiddleware({
        systemConfig: { util: { authProvider: { localByPass: false } } },
        securityFlags: getSecurityFlags(),
      }),
    );
    app.post('/data/upload', (_req, res) => res.json({ uploaded: true }));

    const res = await requestApp(app, 'POST', '/data/upload');
    assert.equal(res.status, 401);
  });

  it('wraps /data/ev/* JSON responses in GlobalResponse and formats errors & 404s', async () => {
    const app = express();
    app.use(express.json());
    app.use(evResponseWrapperMiddleware);
    app.get('/data/ev/ping', (_req, res) => res.json({ pong: true }));
    app.post(
      '/data/ev/validated',
      validateSchema({
        body: {
          type: 'object',
          required: ['stationId'],
          properties: { stationId: { type: 'string' } },
        },
      }),
      (_req, res) => res.json({ ok: true }),
    );
    app.use('/uploads', uploadsFallbackMiddleware);
    app.use(notFoundHandler);
    app.use(createErrorHandler());

    const ping = await requestApp(app, 'GET', '/data/ev/ping');
    assert.equal(ping.status, 200);
    assert.equal(ping.json.success, true);
    assert.equal(ping.json.statusCode, 200);
    assert.deepEqual(ping.json.data, { pong: true });

    const bad = await requestApp(app, 'POST', '/data/ev/validated', { body: {} });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.success, false);
    assert.equal(bad.json.statusCode, 400);

    const imgFallback = await requestApp(app, 'GET', '/uploads/stations/missing.png');
    assert.equal(imgFallback.status, 302);

    const missing = await requestApp(app, 'GET', '/nonexistent');
    assert.equal(missing.status, 404);
    assert.equal(missing.json.message, 'Route GET:/nonexistent not found');
  });
});
