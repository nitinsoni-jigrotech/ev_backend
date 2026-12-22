import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import jwt from 'jsonwebtoken';
import { AppLogger } from '../src/common/utils/logger.js';
import { createErrorHandler, createAuthMiddleware, requestRewriteMiddleware } from '../src/common/middleware/index.js';
import { HealthCheckService } from '../src/common/docs/HealthCheckService.js';
import { invokeExpressApp as requestApp } from './helpers/httpMock.js';

function todayStr() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

describe('logging http, auth, error, and system routing (Phase 10 Step 3b)', () => {
  it('logs API access cleanly in http/, skips /health*, /docs*, /uploads/*, OPTIONS, flags slow requests, and strips query secrets', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-http-'));
    const prevSlow = process.env.LOG_SLOW_MS;
    const prevJwt = process.env.JWT_SECRET;
    process.env.LOG_SLOW_MS = '10';
    process.env.JWT_SECRET = 'step3b-test-secret-32-characters-long';

    try {
      const logger = new AppLogger({ logDir: tmpDir, dedupeWindowSec: 0 });
      const app = express();
      const adminTok = jwt.sign({ id: 'local-ADM-1', sub: 'local-ADM-1', role: 'SUPER_ADMIN', roles: ['SUPER_ADMIN'] }, process.env.JWT_SECRET);
      app.use(requestRewriteMiddleware(logger));
      app.use(createAuthMiddleware({ securityFlags: {}, rbacLoader: null, logger }));

      app.get('/health', (_req, res) => res.json({ status: 'ok' }));
      app.get('/health/ready', (_req, res) => res.json({ status: 'pass' }));
      app.get('/docs/', (_req, res) => res.send('docs'));
      app.get('/uploads/logo.png', (_req, res) => res.send('img'));
      app.get('/data/ev/stations', (_req, res) => res.json({ ok: true }));
      app.get('/data/admin/slow-op', async (_req, res) => {
        await new Promise((r) => setTimeout(r, 25));
        res.json({ ok: true });
      });
      app.get('/data/admin/boom', () => {
        throw new Error('Synthetic 500 boom');
      });
      app.use(createErrorHandler(logger));

      await requestApp(app, 'GET', '/health');
      await requestApp(app, 'GET', '/health/ready');
      await requestApp(app, 'GET', '/docs/');
      await requestApp(app, 'GET', '/uploads/logo.png');
      await requestApp(app, 'OPTIONS', '/data/ev/stations');
      const sampleTok = ['eyJ' + 'hbGciOiJIUzI1NiJ9', 'SECRET', 'SIG'].join('.');
      const badTok = ['eyJ' + 'hbGciOiJIUzI1NiJ9', 'BAD', 'SIG'].join('.');
      await requestApp(app, 'GET', `/data/ev/stations?token=${sampleTok}&lat=28.6`);
      await requestApp(app, 'GET', `/api/admin/dashboard?token=${badTok}`);
      await requestApp(app, 'GET', '/data/admin/slow-op', { headers: { Authorization: `Bearer ${adminTok}` } });
      await requestApp(app, 'GET', '/data/admin/boom', { headers: { Authorization: `Bearer ${adminTok}` } });

      await logger.flush();
      const d = todayStr();

      const httpFile = path.join(tmpDir, 'http', `http-${d}.log`);
      assert.ok(fs.existsSync(httpFile));
      const httpText = fs.readFileSync(httpFile, 'utf8');
      assert.ok(!httpText.includes('/health'));
      assert.ok(!httpText.includes('/docs'));
      assert.ok(!httpText.includes('/uploads'));
      assert.ok(!httpText.includes('OPTIONS'));
      assert.ok(!httpText.includes('SECRET.SIG'));
      assert.ok(!httpText.includes('[API HIT]'));
      assert.match(httpText, /GET \/data\/ev\/stations status=200/);
      assert.match(httpText, /\[WARN\] \[http\].*userId=local-ADM-1.*GET \/data\/admin\/slow-op status=200.*\[SLOW\]/);

      const authFile = path.join(tmpDir, 'auth', `auth-${d}.log`);
      assert.ok(fs.existsSync(authFile));
      const authText = fs.readFileSync(authFile, 'utf8');
      assert.match(authText, /\[AUTH FAILURE\] GET \/api\/admin\/dashboard status=401/);
      assert.ok(!authText.includes('BAD.SIG'));

      const errFile = path.join(tmpDir, 'error', `error-${d}.log`);
      assert.ok(fs.existsSync(errFile));
      const errText = fs.readFileSync(errFile, 'utf8');
      assert.match(errText, /Unhandled error on GET \/data\/admin\/boom: Synthetic 500 boom/);
      assert.match(errText, /at /);
    } finally {
      if (prevSlow === undefined) delete process.env.LOG_SLOW_MS;
      else process.env.LOG_SLOW_MS = prevSlow;
      if (prevJwt === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevJwt;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('logs HealthCheckService readiness transitions once on change without polling spam', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-health-'));
    try {
      const logger = new AppLogger({ logDir: tmpDir, dedupeWindowSec: 0 });
      let dbOk = true;
      const health = new HealthCheckService(null, null, null, 60, logger, async () => {
        if (!dbOk) throw new Error('db down');
        return { 1: 1 };
      }, () => ({ totalCount: 1, idleCount: 1, waitingCount: 0 }));

      await health.checkReadiness();
      await health.checkReadiness();
      await health.checkReadiness();
      dbOk = false;
      await health.checkReadiness();
      await health.checkReadiness();
      await logger.flush();

      const d = todayStr();
      const sysText = fs.readFileSync(path.join(tmpDir, 'system', `system-${d}.log`), 'utf8');
      const lines = sysText.trim().split(/\r?\n/);
      assert.equal(lines.length, 3);
      assert.match(lines[0], /readiness state changed -> pass/);
      assert.match(lines[1], /Database health check failed/);
      assert.match(lines[2], /readiness state changed -> fail \(database\)/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
