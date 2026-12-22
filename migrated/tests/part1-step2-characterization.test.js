import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import nodeTest from 'node:test';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { createExpressApp } from '../src/app.js';
import { createDefaultConfig, defineConfig, loadBootstrapConfig } from '../src/common/config/index.js';
import { buildRouteContainer } from '../src/common/http/routeUtils.js';
import { buildOpenApiSpec, countOpenApiOperations, loadBaseSwaggerSpec } from '../src/common/docs/swaggerRouter.js';
import { Op } from '../src/common/db/index.js';
import { CitrineExpressServer } from '../src/server.js';
import {
  PRIVACY_CONTENT,
  SUPPORT_CONTACT,
  TERMS_CONTENT,
} from '../src/ev-app/consumer/EvConsumerService.js';
import { renderInvoiceHtml } from '../src/payments/invoices/invoiceTemplate.js';
import * as emailTemplates from '../src/common/integrations/emailTemplates.js';
import {
  cleanupTempRabbitVhost,
  cloneTempDatabase,
  dropTempDatabase,
  resolveDbConnection,
  setupTempRabbitVhost,
} from '../tools/cloneTempDb.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migratedRoot = path.resolve(__dirname, '..');

const sha256 = (v) => crypto.createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex');

function decodeMountPrefix(layer) {
  if (!layer.regexp || layer.regexp.fast_slash) return '';
  let src = layer.regexp.source;
  src = src.replace(/^\^/, '').replace(/\\\/\?\(\?=\\\/\|\$\)$/, '').replace(/\(\?=\\\/\|\$\)$/, '');
  const keys = Array.isArray(layer.keys) ? layer.keys : [];
  let keyIdx = 0;
  src = src.replace(/\(\?:\\\/\(\[\^\\\/]\+\?\)\)/g, () => {
    const k = keys[keyIdx++];
    return `/:${k?.name || 'param'}`;
  });
  src = src.replace(/\(\[\^\\\/]\+\?\)/g, () => {
    const k = keys[keyIdx++];
    return `:${k?.name || 'param'}`;
  });
  src = src.replace(/\\\//g, '/').replace(/\/+$/, '');
  if (!src || src === '/') return '';
  return src.startsWith('/') ? src : `/${src}`;
}

function joinExpressPaths(prefix, routePath) {
  const cleanPrefix = prefix === '/' ? '' : prefix.replace(/\/+$/, '');
  const cleanRoute = routePath === '/' ? '/' : routePath.startsWith('/') ? routePath : `/${routePath}`;
  if (!cleanPrefix) return cleanRoute;
  if (cleanRoute === '/') return cleanPrefix || '/';
  return `${cleanPrefix}${cleanRoute}`;
}

function normalizePath(rawPath) {
  let p = String(rawPath || '/').split('?')[0].replace(/\/+/g, '/');
  if (p.length > 1) p = p.replace(/\/+$/, '');
  p = p.replace(/\{([^}]+)\}/g, ':$1').replace(/:([A-Za-z0-9_]+)/g, ':param');
  return p || '/';
}

const HTTP_METHODS = ['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT'];

function collectMountedRoutes(app) {
  const out = new Set();
  function walkStack(stack, prefix = '') {
    if (!Array.isArray(stack)) return;
    for (const layer of stack) {
      if (layer.route) {
        const routePaths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
        const methods = Object.entries(layer.route.methods || {})
          .filter(([, enabled]) => Boolean(enabled))
          .map(([m]) => m.toUpperCase());
        for (const rp of routePaths) {
          const norm = normalizePath(joinExpressPaths(prefix, String(rp)));
          for (const m of methods) {
            if (m === '_ALL' || m === 'ALL') {
              for (const hm of HTTP_METHODS) out.add(`${hm} ${norm}`);
            } else {
              out.add(`${m} ${norm}`);
            }
          }
        }
      } else if (layer.name === 'router' && layer.handle?.stack) {
        const mount = decodeMountPrefix(layer);
        walkStack(layer.handle.stack, mount ? joinExpressPaths(prefix, mount) : prefix);
      } else if (layer.name === 'serveStatic') {
        const mount = decodeMountPrefix(layer);
        if (mount === '/uploads') out.add('GET /uploads/*');
      }
    }
  }
  walkStack(app?._router?.stack || []);
  return Array.from(out).sort();
}

nodeTest('Step 2 characterization 1: frozen route inventory and OpenAPI baseline diff = 0', () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'step2-safety-net-secret-32chars-min';
  const baseline = JSON.parse(fs.readFileSync(path.join(migratedRoot, 'tests/safety-net-baseline.json'), 'utf8'));
  const frozenInv = JSON.parse(fs.readFileSync(path.join(migratedRoot, 'tests/route-inventory-new.json'), 'utf8'));

  const silentLogger = { info() {}, warn() {}, error() {}, debug() {}, child() { return this; } };
  const { app } = createExpressApp({ logger: silentLogger, disableAuth: true });
  const mounted = collectMountedRoutes(app);
  const mountedSet = new Set(mounted);

  const frozenKeys = Array.from(
    new Set(frozenInv.routes.map((r) => `${r.method.toUpperCase()} ${r.normalizedPath}`)),
  ).sort();
  assert.equal(frozenKeys.length, baseline.routeInventory.coreRouteCount);
  assert.equal(sha256(frozenKeys), baseline.routeInventory.coreRoutesSha256);

  const missingFromMounted = frozenKeys.filter((k) => !mountedSet.has(k));
  assert.deepEqual(missingFromMounted, [], `Missing routes vs baseline: ${missingFromMounted.join(', ')}`);

  assert.equal(mounted.length, baseline.routeInventory.allMountedCount);
  assert.equal(sha256(mounted), baseline.routeInventory.allMountedSha256);

  const baseSpec = loadBaseSwaggerSpec();
  const builtSpec = buildOpenApiSpec(baseSpec);
  assert.equal(Object.keys(builtSpec.paths || {}).length, baseline.openapi.pathCount);
  assert.equal(countOpenApiOperations(builtSpec), baseline.openapi.operationCount);
  assert.equal(sha256(builtSpec), baseline.openapi.specSha256);

  const schemaSql = fs.readFileSync(path.join(migratedRoot, 'infra/sql/001_schema.sql'), 'utf8');
  assert.equal(sha256(schemaSql.replace(/\r\n/g, '\n')), baseline.schema.schemaSqlSha256);
});

nodeTest('Step 2 characterization 2: brand parity snapshots remain byte-identical', () => {
  const baseline = JSON.parse(fs.readFileSync(path.join(migratedRoot, 'tests/safety-net-baseline.json'), 'utf8'));
  const snaps = baseline.brandParitySnapshots;

  const sampleInvoice = renderInvoiceHtml({
    invoiceNumber: 'INV-2026-0001',
    invoiceDate: '2026-01-15',
    customerName: 'Test User',
    customerEmail: 'test@example.com',
    stationName: 'Test Station',
    sessionId: 'SESS-001',
    energyKwh: 10.5,
    ratePerKwh: 18.5,
    subtotal: 194.25,
    gstAmount: 34.97,
    totalAmount: 229.22,
  });
  const welcomeHtml = emailTemplates.getWelcomeEmailTemplate({ name: 'Test User', email: 'test@example.com', role: 'EV_USER' });
  const otpHtml = emailTemplates.getOtpVerificationTemplate({ name: 'Test User', otp: '123456', validityMinutes: 10 });
  const mpinHtml = emailTemplates.getMpinResetVerificationTemplate({ name: 'Test User', otp: '654321', validityMinutes: 10 });
  const invoiceMailHtml = emailTemplates.getInvoiceEmailTemplate({
    name: 'Test User',
    invoiceNumber: 'INV-2026-0001',
    amount: '229.22',
    date: '2026-01-15',
  });

  assert.equal(sha256(sampleInvoice), snaps.invoiceHtmlSha256);
  assert.equal(sha256(welcomeHtml), snaps.welcomeEmailSha256);
  assert.equal(sha256(otpHtml), snaps.otpEmailSha256);
  assert.equal(sha256(mpinHtml), snaps.mpinEmailSha256);
  assert.equal(sha256(invoiceMailHtml), snaps.invoiceEmailSha256);
  assert.equal(sha256(SUPPORT_CONTACT), snaps.supportContactSha256);
  assert.equal(sha256(TERMS_CONTENT), snaps.termsContentSha256);
  assert.equal(sha256(PRIVACY_CONTENT), snaps.privacyContentSha256);
});

nodeTest('Step 2 characterization 3: AdminStationsChargersService Tariff CRUD + softDeleteTariff contract', async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'step2-safety-net-secret-32chars-min';
  const container = buildRouteContainer({
    skipFirebaseInit: true,
    skipAuthEnvLog: true,
    skipEventListeners: true,
  });
  const svc = container.adminStationsChargersService;

  const store = new Map();
  let seq = 500;
  svc.repos.Tariff = {
    create: async (vals) => {
      const id = ++seq;
      const row = { id, deletedAt: null, ...vals };
      store.set(id, row);
      return row;
    },
    findAll: async () => Array.from(store.values()),
    findOne: async ({ where }) => store.get(where?.id) || null,
    updateByPk: async (id, patch) => {
      const cur = store.get(Number(id));
      if (!cur) return null;
      const next = { ...cur, ...patch };
      store.set(Number(id), next);
      return next;
    },
    deleteByPk: async (id) => store.delete(Number(id)),
  };

  const created = await svc.createAdminTariff({ pricePerKwh: 22.5, description: 'Peak Rate' });
  assert.equal(created.currency, 'INR');
  assert.equal(created.pricePerKwh, 22.5);
  assert.equal(created.description, JSON.stringify('Peak Rate'));

  const list = await svc.getAdminTariffs();
  assert.equal(list.length, 1);

  const softRes = await svc.softDeleteTariff(String(created.id));
  assert.equal(softRes.id, created.id);
  assert.match(softRes.message, /soft-deleted successfully/);

  await assert.rejects(
    () => svc.softDeleteTariff(String(created.id)),
    /already deleted/,
  );
  await assert.rejects(() => svc.softDeleteTariff('not-a-num'), /Invalid tariff ID/);
  await assert.rejects(() => svc.softDeleteTariff('999999'), /not found/);
});

nodeTest('Step 2 characterization 4: TechnicianService station isolation and fault lifecycle actions', async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'step2-safety-net-secret-32chars-min';
  const container = buildRouteContainer({
    skipFirebaseInit: true,
    skipAuthEnvLog: true,
    skipEventListeners: true,
  });
  const techSvc = container.technicianService;

  const techUser = {
    id: 'TECH-1',
    email: 'tech1@example.com',
    name: 'Tech One',
    role: 'TECHNICIAN',
    assignedStations: JSON.stringify(['STN-1']),
  };
  const tickets = new Map([
    ['FLT-1', { id: 'FLT-1', stationId: 'STN-1', assignedTo: 'TECH-1', status: 'In Progress', messages: [] }],
  ]);

  techSvc.models.User.findByPk = async (id) => (String(id) === 'TECH-1' ? techUser : null);
  techSvc.models.User.findAll = async () => [{ id: 'SA-1', role: 'SUPERADMIN' }];
  techSvc.models.SupportTicket.findAll = async ({ where }) => {
    const statuses = where?.status?.[Op.in] || where?.status?.in || [];
    if (statuses.some((s) => /in_progress|In Progress/i.test(s))) {
      return [tickets.get('FLT-1')];
    }
    return [];
  };
  techSvc.models.SupportTicket.findByPk = async (id) => tickets.get(String(id)) || null;
  techSvc.models.SupportTicket.updateByPk = async (id, patch) => {
    const cur = tickets.get(String(id));
    if (!cur) return null;
    const next = { ...cur, ...patch };
    tickets.set(String(id), next);
    return next;
  };
  techSvc.models.TechnicianFault.findAll = async () => [];
  techSvc.models.EvNotification.create = async (n) => n;
  techSvc.models.Station.findAll = async () => [
    { id: 'STN-1', name: 'Assigned Active Station', status: 'active' },
  ];
  techSvc.models.Charger.findAll = async () => [];

  const activeStations = await techSvc.getStations({ user: { id: 'TECH-1' }, query: {} });
  assert.equal(activeStations.length, 1);
  assert.equal(activeStations[0].id, 'STN-1');

  const historyEmpty = await techSvc.getStations({ user: { id: 'TECH-1' }, query: { scope: 'history', page: '1', limit: '5' } });
  assert.deepEqual(historyEmpty, { stations: [], total: 0, page: 1, limit: 5, totalPages: 1 });

  const accepted = await techSvc.acceptFault('FLT-1');
  assert.equal(accepted.success, true);
  assert.equal(accepted.status, 'In Progress');

  const completed = await techSvc.completeFault(
    { user: { id: 'TECH-1' }, body: { technicianNote: 'Replaced contactor' } },
    'FLT-1',
  );
  assert.equal(completed.success, true);
  assert.equal(completed.status, 'Technician Completed');
  assert.equal(tickets.get('FLT-1').status, 'Technician Completed');

  await assert.rejects(() => techSvc.escalateFault('FLT-1', {}), /Reason is required/);
  const escalated = await techSvc.escalateFault('FLT-1', { reason: 'Needs OEM board' });
  assert.equal(escalated.message, 'Fault escalated successfully.');
  assert.equal(tickets.get('FLT-1').status, 'Escalated');

  const perfRes = await techSvc.performFaultAction({
    user: { id: 'TECH-1' },
    body: { id: 'FLT-1', status: 'Resolved' },
  });
  assert.equal(perfRes.status, 'Technician Completed');
});

nodeTest('Step 2 characterization 5: StationScreenService live status and full-details shape', async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'step2-safety-net-secret-32chars-min';
  const container = buildRouteContainer({
    skipFirebaseInit: true,
    skipAuthEnvLog: true,
    skipEventListeners: true,
  });
  const screenSvc = container.stationScreenService;

  screenSvc.models.Station.findByPk = async (id) => ({ id, name: 'Jaipur Highway Hub' });
  screenSvc.models.Charger.findOne = async () => ({ id: 'CHG-SCREEN-1', stationId: 'STN-SCREEN-1', ocppConnectionName: 'CP-SCREEN-1', powerRatingKw: 120 });
  screenSvc.models.Charger.findAll = async () => [{ id: 'CHG-SCREEN-1', stationId: 'STN-SCREEN-1', ocppConnectionName: 'CP-SCREEN-1' }];
  screenSvc.repos.Connector = {
    findAll: async () => [{ connectorId: 1, ocppConnectionName: 'CP-SCREEN-1', maximumPowerWatts: 60000, type: 'CCS2' }],
  };
  screenSvc.models.ConnectorType = { findAll: async () => [{ id: 1, chargerId: 'CHG-SCREEN-1', type: 'CCS2' }] };
  screenSvc.models.Booking = {
    findOne: async () => ({ id: 'BK-99', status: 'charging' }),
    findAll: async () => [{ id: 'BK-99', status: 'charging' }],
  };

  const statusPayload = await screenSvc.getStationScreenStatus('STN-SCREEN-1');
  assert.equal(statusPayload.stationName, 'Jaipur Highway Hub');
  assert.equal(statusPayload.chargerId, 'CHG-SCREEN-1');
  assert.equal(statusPayload.connectors[1].power, '60kW');
  assert.equal(statusPayload.connectors[1].status, 'Charging');
  assert.ok(statusPayload.connectors[1].qrCodeBase64.startsWith('data:image/png;base64,'));
  assert.ok(statusPayload.qr.qrCodeBase64.startsWith('data:image/png;base64,'));

  const fullPayload = await screenSvc.getStationScreenFullDetails('STN-SCREEN-1');
  assert.equal(fullPayload.station.name, 'Jaipur Highway Hub');
  assert.equal(fullPayload.chargers.length, 1);
  assert.equal(fullPayload.connectors.length, 1);
  assert.equal(fullPayload.connectorTypes.length, 1);
  assert.equal(fullPayload.bookings.length, 1);
});

nodeTest('Step 2 integration (disposable clone): tariff soft-delete, technician fault actions, and station-screen live routes', async (t) => {
  const cfg = resolveDbConnection();
  const ts = Date.now().toString().slice(-6);
  const tempDb = `jakhar_tmp_step2_${ts}`;
  const vhostName = `tmp_step2_${ts}`;
  let server = null;
  let pool = null;

  try {
    cloneTempDatabase({ tempDb, sourceDb: cfg.sourceDb || 'jakhar_ev_new', ...cfg });
  } catch (err) {
    t.skip(`Local clone source DB unavailable (${cfg.host}:${cfg.port}/${cfg.sourceDb}): ${err.message}`);
    return;
  }

  try {
    const vhostUrl = await setupTempRabbitVhost(cfg.amqpUrl, vhostName);
    const httpPort = 29290 + Math.floor(Math.random() * 100);
    const wsPort0 = httpPort + 1;
    const wsPort1 = httpPort + 2;

    const bootstrapConfig = loadBootstrapConfig(process.env);
    bootstrapConfig.database.host = cfg.host;
    bootstrapConfig.database.port = cfg.port;
    bootstrapConfig.database.database = tempDb;
    bootstrapConfig.database.username = cfg.user;
    bootstrapConfig.database.password = cfg.password;
    bootstrapConfig.database.sync = false;
    bootstrapConfig.database.alter = false;
    bootstrapConfig.database.force = false;

    const secret = cfg.merged?.JWT_SECRET || 'step2-clone-jwt-secret-32chars-minimum';
    const workerEnv = {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(httpPort),
      WS_PORT_0: String(wsPort0),
      WS_PORT_1: String(wsPort1),
      AMQP_URL: vhostUrl,
      AMQP_EXCHANGE: `step2_ex_${ts}`,
      JWT_SECRET: secret,
      SAFE_TEST_MODE: 'true',
      READ_ONLY_DB: 'false',
    };
    const rawSys = createDefaultConfig(workerEnv);
    for (const wsSrv of rawSys.util.networkConnection.websocketServers) {
      wsSrv.host = '127.0.0.1';
    }
    const systemConfig = defineConfig(rawSys, workerEnv);

    server = new CitrineExpressServer({
      bootstrapConfig,
      systemConfig,
      startCrons: false,
      exitOnSignal: false,
      registerSignals: false,
      runStartupTasks: false,
    });
    await server.start();

    pool = new pg.Pool({
      host: cfg.host,
      port: cfg.port,
      database: tempDb,
      user: cfg.user,
      password: cfg.password,
    });

    const baseUrl = `http://127.0.0.1:${httpPort}`;
    let adminUser = (await pool.query(`SELECT id, email, role FROM "Users" WHERE role IN ('SUPER_ADMIN', 'ADMIN') LIMIT 1`)).rows[0];
    if (!adminUser) {
      await pool.query(
        `INSERT INTO "Users" (id, name, email, role, "createdAt", "updatedAt")
         VALUES ('USR_SA_STEP2', 'Step2 Admin', 'sa-step2@example.com', 'SUPER_ADMIN', NOW(), NOW())
         ON CONFLICT (id) DO NOTHING`,
      );
      adminUser = { id: 'USR_SA_STEP2', email: 'sa-step2@example.com', role: 'SUPER_ADMIN' };
    }
    const adminToken = jwt.sign(
      { id: adminUser.id, sub: adminUser.id, userId: adminUser.id, role: adminUser.role, email: adminUser.email },
      secret,
      { expiresIn: '1h' },
    );
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    };

    // 1. Admin Tariff create + soft-delete (/data/admin/tariff/:id) + hard-delete (/data/admin/tariffs/:id)
    const tCreateRes = await fetch(`${baseUrl}/data/admin/tariffs`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ currency: 'INR', pricePerKwh: 21.75, description: 'Step2 Clone Soft Tariff', tenantId: 1 }),
    });
    const createdTariff = await tCreateRes.json();
    assert.equal(tCreateRes.status, 200, `createAdminTariff failed: ${JSON.stringify(createdTariff)}`);
    assert.ok(createdTariff.id);

    const tSoftRes = await fetch(`${baseUrl}/data/admin/tariff/${createdTariff.id}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    assert.equal(tSoftRes.status, 200);
    const softRes = await pool.query('SELECT "deletedAt" FROM "Tariffs" WHERE id = $1', [createdTariff.id]);
    assert.ok(softRes.rows[0]?.deletedAt, 'DELETE /data/admin/tariff/:id must set deletedAt timestamp');

    const t2CreateRes = await fetch(`${baseUrl}/data/admin/tariffs`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ currency: 'INR', pricePerKwh: 24.5, description: 'Step2 Clone Hard Tariff', tenantId: 1 }),
    });
    assert.equal(t2CreateRes.status, 200);
    const createdTariff2 = await t2CreateRes.json();

    const tHardRes = await fetch(`${baseUrl}/data/admin/tariffs/${createdTariff2.id}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    assert.equal(tHardRes.status, 200);
    const goneRes = await pool.query('SELECT id, "deletedAt" FROM "Tariffs" WHERE id = $1', [createdTariff2.id]);
    assert.ok(goneRes.rows.length === 0 || Boolean(goneRes.rows[0]?.deletedAt), 'DELETE /data/admin/tariffs/:id must delete or mark deletedAt');

    // 2. Technician isolated station & fault lifecycle against clone DB
    const stnId = `STN-STEP2-${ts}`;
    const techId = `TECH-STEP2-${ts}`;
    const faultId = `FLT-STEP2-${ts}`;
    await pool.query(
      `INSERT INTO "Stations" (id, name, address, city, state, status, "createdAt", "updatedAt")
       VALUES ($1, 'Step2 Clone Station', 'MI Road', 'Jaipur', 'Rajasthan', 'active', NOW(), NOW())
       ON CONFLICT (id) DO NOTHING`,
      [stnId],
    );
    await pool.query(
      `INSERT INTO "Users" (id, name, email, role, "createdAt", "updatedAt")
       VALUES ($1, 'Step2 Tech', $2, 'TECHNICIAN', NOW(), NOW())
       ON CONFLICT (id) DO NOTHING`,
      [techId, `tech-${ts}@example.com`],
    );
    await pool.query(
      `INSERT INTO "SupportTickets" (id, "stationId", "assignedTo", status, subject, description, messages, "createdAt", "updatedAt")
       VALUES ($1, $2, $3, 'In Progress', 'Gun lock', 'Check gun lock', '[]'::jsonb, NOW(), NOW())`,
      [faultId, stnId, techId],
    );
    const techToken = jwt.sign({ id: techId, sub: techId, userId: techId, role: 'TECHNICIAN', email: `tech-${ts}@example.com` }, secret);
    const techHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${techToken}` };

    const stnsRes = await fetch(`${baseUrl}/api/technician/stations`, { headers: techHeaders });
    assert.equal(stnsRes.status, 200);
    const stnsBody = await stnsRes.json();
    assert.ok(Array.isArray(stnsBody) && stnsBody.some((s) => s.id === stnId));

    const accRes = await fetch(`${baseUrl}/api/technician/faults/${faultId}/accept`, {
      method: 'POST',
      headers: techHeaders,
      body: JSON.stringify({}),
    });
    assert.equal(accRes.status, 200);

    const compRes = await fetch(`${baseUrl}/api/technician/faults/${faultId}/complete`, {
      method: 'POST',
      headers: techHeaders,
      body: JSON.stringify({ technicianNote: 'Clone test fixed' }),
    });
    assert.equal(compRes.status, 200);

    // 3. StationScreen live status & full-details on real clone DB
    const scrStatusRes = await fetch(`${baseUrl}/api/station-screen/${stnId}/status`);
    assert.equal(scrStatusRes.status, 200);
    const scrStatus = await scrStatusRes.json();
    assert.equal(scrStatus.stationName, 'Step2 Clone Station');

    const scrFullRes = await fetch(`${baseUrl}/api/station-screen/${stnId}/full-details`);
    assert.equal(scrFullRes.status, 200);
    const scrFull = await scrFullRes.json();
    assert.equal(scrFull.station?.id, stnId);
  } finally {
    if (server) await server.shutdown().catch(() => {});
    if (pool) await pool.end().catch(() => {});
    dropTempDatabase({ tempDb, ...cfg });
    await cleanupTempRabbitVhost(cfg.amqpUrl, vhostName);
  }
});
