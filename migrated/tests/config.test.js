import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  loadBootstrapConfig,
  createDefaultConfig,
  defineConfig,
  getJwtSecret,
  getSecurityFlags,
  RbacRulesLoader,
  UrlMatcher,
  OCPPVersion,
} from '../src/common/config/index.js';

describe('config module', () => {
  it('loads bootstrap config with new DB defaults and no old DB name', () => {
    const boot = loadBootstrapConfig({});
    assert.equal(boot.database.database, 'ev_cms');
    assert.equal(boot.database.username, 'ev_cms_user');
    assert.equal(boot.database.host, 'localhost');
    assert.equal(boot.database.port, 5432);
    assert.equal(boot.fileAccess.type, 'local');
  });

  it('respects DB_* and BOOTSTRAP_CITRINEOS_* env overrides', () => {
    const boot = loadBootstrapConfig({
      DB_HOST: '10.0.0.5',
      DB_PORT: '6432',
      DB_NAME: 'custom_ev_db',
      DB_USER: 'custom_user',
      DB_PASS: 'secret123',
      BOOTSTRAP_CITRINEOS_DATABASE_POOL_MAX: '25',
    });
    assert.equal(boot.database.host, '10.0.0.5');
    assert.equal(boot.database.port, 6432);
    assert.equal(boot.database.database, 'custom_ev_db');
    assert.equal(boot.database.username, 'custom_user');
    assert.equal(boot.database.password, 'secret123');
    assert.equal(boot.database.pool.max, 25);
  });

  it('builds default SystemConfig with separate RabbitMQ vhost/exchange and original ports', () => {
    const sys = createDefaultConfig({});
    assert.equal(sys.centralSystem.port, 8080);
    assert.equal(sys.util.networkConnection.websocketServers[0].port, 8081);
    assert.equal(sys.util.networkConnection.websocketServers[1].port, 8082);
    assert.deepEqual(sys.util.networkConnection.websocketServers[0].protocols, [
      OCPPVersion.OCPP2_1,
      OCPPVersion.OCPP2_0_1,
      OCPPVersion.OCPP1_6,
    ]);
    assert.equal(sys.util.messageBroker.amqp.exchange, 'ev_cms');
    assert.match(sys.util.messageBroker.amqp.url, /\/ev_cms$/);
  });

  it('merges CITRINEOS_* env overrides into SystemConfig', () => {
    const sys = createDefaultConfig({
      CITRINEOS_LOGLEVEL: '4',
      CITRINEOS_MAXCALLLENGTHSECONDS: '25',
      AMQP_EXCHANGE: 'custom_exchange',
    });
    assert.equal(sys.logLevel, 4);
    assert.equal(sys.maxCallLengthSeconds, 25);
    assert.equal(sys.util.messageBroker.amqp.exchange, 'custom_exchange');
  });

  it('parses string and numeric LOG_LEVEL values cleanly without NaN schema failures', () => {
    assert.equal(createDefaultConfig({ LOG_LEVEL: 'info' }).logLevel, 3);
    assert.equal(createDefaultConfig({ LOG_LEVEL: 'debug' }).logLevel, 2);
    assert.equal(createDefaultConfig({ LOG_LEVEL: 'WARN' }).logLevel, 4);
    assert.equal(createDefaultConfig({ LOG_LEVEL: 'error' }).logLevel, 5);
    assert.equal(createDefaultConfig({ LOG_LEVEL: '4' }).logLevel, 4);
    assert.equal(createDefaultConfig({ LOG_LEVEL: 'invalid' }).logLevel, 2);
  });

  it('throws when JWT_SECRET is missing', () => {
    assert.throws(() => getJwtSecret({}), /JWT_SECRET/);
    assert.equal(getJwtSecret({ JWT_SECRET: 'test-secret' }), 'test-secret');
  });

  it('defaults security flags and test OTP bypass to false', () => {
    const flags = getSecurityFlags({});
    assert.equal(flags.enableTestOtpBypass, false);
    assert.equal(flags.requireAuthUpload, false);
    assert.equal(flags.requireAuthCrm, false);
    assert.equal(flags.requireAuthInvoices, false);
    assert.equal(flags.requireAuthWallet, false);
    assert.equal(flags.requireAuthPaymentGatewaysAdmin, false);
    assert.equal(flags.requireAuthPolicyWrite, false);
  });

  it('loads rbac-rules.json and matches exact/wildcard/param URLs', async () => {
    const loader = new RbacRulesLoader(path.resolve(import.meta.dirname, '../rbac-rules.json'));
    await loader.ready();
    const roles = loader.getRequiredRoles('1', '/api/technician/faults', 'GET');
    assert.deepEqual(roles, ['TECHNICIAN']);
    assert.equal(UrlMatcher.match('/data/admin/users/123', '/data/admin/users/:id'), true);
    assert.equal(UrlMatcher.match('/api/station-owner/stations', '/api/station-owner/*'), true);
  });
});
