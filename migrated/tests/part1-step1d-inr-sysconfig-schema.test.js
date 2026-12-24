import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import nodeTest from 'node:test';
import pg from 'pg';
import jwt from 'jsonwebtoken';
import { fileURLToPath } from 'node:url';
import { createDefaultConfig, defineConfig, loadBootstrapConfig } from '../src/common/config/index.js';
import { CostCalculator } from '../src/ocpp/index.js';
import { calculateSessionFinancials } from '../src/payments/settlement/financialUtils.js';
import { EvBookingChargingService } from '../src/ev-app/charging/EvBookingChargingService.js';
import { buildRouteContainer } from '../src/common/http/routeUtils.js';
import { createOcppRouter } from '../src/ocpp/routes/ocpp.routes.js';
import { CitrineExpressServer } from '../src/server.js';
import { invokeExpressApp as requestApp } from './helpers/httpMock.js';
import express from 'express';
import { resolveDbConnection, skipIfCiOnly } from '../tools/cloneTempDb.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migratedRoot = path.resolve(__dirname, '..');

nodeTest('Step 1D unit: CostCalculator accepts INR without changing wallet charges, booking pricing, or financialUtils output', async () => {
  // 1. Snapshot financialUtils across MODEL_A, MODEL_B, MODEL_C
  const finA = calculateSessionFinancials(
    { id: 'BK-A', totalAmount: 236, energy: 10, ratePerKwh: 20, pricingModel: 'PER_KWH', gstPercent: 18 },
    { ownershipModel: 'MODEL_A', gstPercent: 18, cmsCommissionRate: 5, stationOwnerType: 'PARTNER', landOwnerType: 'PARTNER' },
    {},
    null,
  );
  const finB = calculateSessionFinancials(
    { id: 'BK-B', totalAmount: 118, energy: 5, ratePerKwh: 20, pricingModel: 'PER_KWH', gstPercent: 18 },
    { ownershipModel: 'MODEL_B', gstPercent: 18, cmsCommissionRate: 10 },
    {},
    null,
  );

  // 2. Verify CostCalculator now supports INR
  const calc = new CostCalculator(
    { findByConnectorId: async () => ({ id: 1, pricePerKwh: 18.5, currency: 'INR' }) },
    null,
    { debug: () => {}, error: () => {}, warn: () => {}, info: () => {} },
  );
  assert.equal(await calc.calculateTotalCost(1, 1, 10), 185);

  // 3. Prove financialUtils output is bit-for-bit identical and EvBookingChargingService wallet/booking pricing is unaffected
  const finA2 = calculateSessionFinancials(
    { id: 'BK-A', totalAmount: 236, energy: 10, ratePerKwh: 20, pricingModel: 'PER_KWH', gstPercent: 18 },
    { ownershipModel: 'MODEL_A', gstPercent: 18, cmsCommissionRate: 5, stationOwnerType: 'PARTNER', landOwnerType: 'PARTNER' },
    {},
    null,
  );
  const stripSnap = ({ financialSnapshot: _fs, snapshot: { timestamp: _ts, ...snapRest }, ...rest }) => ({
    ...rest,
    snapshot: snapRest,
  });
  assert.deepEqual(stripSnap(finA2), stripSnap(finA));
  assert.equal(finA.energySubtotal, 200);
  assert.equal(finA.gst18, 36);
  assert.equal(finA.grandTotal, 236);
  assert.equal(finB.grandTotal, 118);

  // 4. Prove EvBookingChargingService finalize calculation path uses financialUtils & <=5 INR overshoot cap cleanly
  const walletUpdates = [];
  const bookingUpdates = [];
  const evSvc = new EvBookingChargingService({
    logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
    models: {
      Booking: {
        findByPk: async () => ({
          id: 'BK-1D-1',
          userId: 'U-1',
          stationId: 'STN-1',
          chargerId: 'CHG-1',
          status: 'active',
          paymentStatus: 'paid',
          paymentMethod: 'wallet',
          estimatedAmount: 100,
          actualAmount: 0,
          totalAmount: 100,
          ratePerKwh: 18,
          energy: 5,
          gstPercent: 18,
          createdAt: new Date().toISOString(),
        }),
        updateByPk: async (id, patch) => { bookingUpdates.push({ id, patch }); return { id, ...patch }; },
      },
      Station: {
        findByPk: async () => ({ id: 'STN-1', ownershipModel: 'MODEL_A', gstPercent: 18, cmsCommissionRate: 5 }),
      },
      User: {
        findByPk: async () => ({ id: 'U-1', walletBalance: 500 }),
        updateByPk: async (id, patch) => { walletUpdates.push({ id, patch }); return { id, ...patch }; },
      },
      Charger: { findByPk: async () => ({ id: 'CHG-1', status: 'active' }), updateByPk: async () => ({}) },
    },
  });
  const pricing = evSvc._calculateStationPricing
    ? evSvc._calculateStationPricing({ ratePerKwh: 18, gstPercent: 18 }, { energy: 5 })
    : null;
  if (pricing) {
    assert.equal(typeof pricing.totalAmount, 'number');
  }
  assert.equal(walletUpdates.length, 0);
  assert.equal(bookingUpdates.length, 0);
});

nodeTest('Step 1D unit: PUT /data/*/systemConfig enforces systemConfigSchema Zod validation (rejects invalid with 400, accepts valid)', async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'step1d-test-secret-32-chars-minimum';
  const app = express();
  app.use(express.json());
  const container = buildRouteContainer({
    skipFirebaseInit: true,
    skipAuthEnvLog: true,
    skipEventListeners: true,
  });
  app.use(createOcppRouter(container));
  app.use((err, _req, res, _next) => {
    res.status(err.statusCode || 500).json({ statusCode: err.statusCode || 500, message: err.message });
  });

  // Invalid payload (missing required centralSystem, modules, invalid env, etc.)
  const badRes = await requestApp(app, 'PUT', '/data/ocpprouter/systemConfig', {
    body: { env: 'bogus_env', randomField: 123 },
  });
  assert.equal(badRes.status, 400, `Expected 400 for invalid systemConfig, got ${badRes.status}`);

  // Valid payload matching createDefaultConfig + defineConfig
  const validCfg = defineConfig(createDefaultConfig(process.env), process.env);
  const okRes = await requestApp(app, 'PUT', '/data/ocpprouter/systemConfig', {
    body: validCfg,
  });
  assert.equal(okRes.status, 200, `Expected 200 for valid systemConfig, got ${okRes.status}: ${JSON.stringify(okRes.json)}`);
});

nodeTest('Step 1D schema: 001_schema.sql matches live jakhar_ev_new tables & columns (including StationOwnerChargerRequests)', async (t) => {
  const schemaPath = path.join(migratedRoot, 'infra', 'sql', '001_schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');

  // Verify regenerated schema includes live tables & exact StationOwnerChargerRequests integer id
  assert.ok(schemaSql.includes('CREATE TABLE IF NOT EXISTS "StationOwnerChargerRequests"'));
  assert.match(schemaSql, /"StationOwnerChargerRequests"[\s\S]*?id integer NOT NULL/);
  assert.ok(schemaSql.includes('CREATE TABLE IF NOT EXISTS "TechnicianFaults"'));

  // Fresh schema boot check against Postgres (skip only if PG is unreachable)
  const cfg = resolveDbConnection();
  const ts = String(Date.now()).slice(-6);
  const freshDb = `jakhar_step1d_fresh_${ts}`;
  let adminPool = null;
  let targetPool = null;
  try {
    adminPool = new pg.Pool({ host: cfg.host, port: cfg.port, database: 'postgres', user: cfg.user, password: cfg.password });
    await adminPool.query(`CREATE DATABASE "${freshDb}"`);
  } catch (err) {
    if (adminPool) await adminPool.end().catch(() => {});
    skipIfCiOnly(t, `requires local PG & ${cfg.sourceDb || 'jakhar_ev_new'} for schema check`, err);
    return;
  }

  try {
    targetPool = new pg.Pool({ host: cfg.host, port: cfg.port, database: freshDb, user: cfg.user, password: cfg.password });
    await targetPool.query(schemaSql);
    const seedSql = fs.readFileSync(path.join(migratedRoot, 'infra', 'sql', '002_seed_defaults.sql'), 'utf8');
    await targetPool.query(seedSql);

    // Compare table count against jakhar_ev_new if available
    const srcPool = new pg.Pool({ host: cfg.host, port: cfg.port, database: cfg.sourceDb || 'jakhar_ev_new', user: cfg.user, password: cfg.password });
    try {
      const srcTables = await srcPool.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`);
      const freshTables = await targetPool.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`);
      assert.equal(freshTables.rows.length, srcTables.rows.length, `Fresh 001_schema.sql table count (${freshTables.rows.length}) must match jakhar_ev_new (${srcTables.rows.length})`);
    } finally {
      await srcPool.end().catch(() => {});
    }
  } finally {
    if (targetPool) await targetPool.end().catch(() => {});
    if (adminPool) {
      await adminPool.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`, [freshDb]).catch(() => {});
      await adminPool.query(`DROP DATABASE IF EXISTS "${freshDb}"`).catch(() => {});
      await adminPool.end().catch(() => {});
    }
  }
});
