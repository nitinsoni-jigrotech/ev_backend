import { getDbPool, queryOne } from '../db/index.js';

export class HealthCheckService {
  constructor(
    networkConnection = null,
    connectionManager = null,
    cache = null,
    notReadyThresholdSeconds = 60,
    logger = console,
    dbQueryFn = queryOne,
    dbPoolGetter = getDbPool,
  ) {
    this._networkConnection = networkConnection;
    this._connectionManager = connectionManager;
    this._cache = cache;
    this._notReadyThresholdMs = Number(notReadyThresholdSeconds || 60) * 1000;
    this._logger = logger;
    this._dbQueryFn = dbQueryFn;
    this._dbPoolGetter = dbPoolGetter;
    this._isShuttingDown = false;
    this._notReadyAt = null;
    this._lastReadyState = null;
    this._lastLiveState = null;
  }

  shutdown() {
    this._isShuttingDown = true;
    const msg = '[HEALTH] Shutdown flag set; readiness transitioning to fail';
    if (typeof this._logger?.logTo === 'function') this._logger.logTo('system', 'info', msg);
    else this._logger?.info?.(msg);
  }

  async checkReadiness() {
    let checks = {};
    let pass = true;

    if (this._isShuttingDown) {
      checks.shutdown = { status: 'fail', error: 'shutting down' };
      pass = false;
    } else {
      ({ checks, pass } = await this._checkConnections());
    }

    if (!pass) {
      if (this._notReadyAt === null) this._notReadyAt = Date.now();
    } else {
      this._notReadyAt = null;
    }

    if (this._lastReadyState !== pass) {
      this._lastReadyState = pass;
      const lvl = pass ? 'info' : 'warn';
      const failed = Object.entries(checks).filter(([, v]) => v?.status !== 'pass').map(([k]) => k).join(',') || 'none';
      const msg = `[HEALTH] readiness state changed -> ${pass ? 'pass' : `fail (${failed})`}`;
      if (typeof this._logger?.logTo === 'function') this._logger.logTo('system', lvl, msg);
      else this._logger?.[lvl]?.(msg);
    }

    return { status: pass ? 'pass' : 'fail', checks };
  }

  checkLiveness() {
    if (this._notReadyAt !== null) {
      const durationMs = Date.now() - this._notReadyAt;
      if (durationMs > this._notReadyThresholdMs) {
        const durationSec = Math.round(durationMs / 1000);
        const thresholdSec = this._notReadyThresholdMs / 1000;
        if (this._lastLiveState !== false) {
          this._lastLiveState = false;
          const msg = `[HEALTH] liveness transitioned -> fail (not ready for ${durationSec}s)`;
          if (typeof this._logger?.logTo === 'function') this._logger.logTo('system', 'error', msg);
          else this._logger?.error?.(msg);
        }
        return {
          status: 'fail',
          checks: {
            readiness: {
              status: 'fail',
              error: `Not ready for ${durationSec}s (threshold: ${thresholdSec}s)`,
            },
          },
        };
      }
    }
    this._lastLiveState = true;
    return { status: 'pass', checks: {} };
  }

  async _checkConnections() {
    const checks = {};
    let pass = true;

    if (this._networkConnection?.getHttpServers) {
      for (const [id, server] of this._networkConnection.getHttpServers()) {
        if (server?.listening) {
          checks[`websocket:${id}`] = { status: 'pass' };
        } else {
          checks[`websocket:${id}`] = { status: 'fail', error: 'server not listening' };
          pass = false;
        }
      }
    }

    if (this._connectionManager) {
      if (this._connectionManager.isConnected()) {
        checks.rabbitmq = { status: 'pass' };
      } else {
        checks.rabbitmq = { status: 'fail', error: 'not connected' };
        pass = false;
      }
    }

    const [cacheStatus, dbStatus] = await Promise.all([this._checkCache(), this._checkDatabase()]);
    checks.cache = cacheStatus;
    if (checks.cache.status === 'fail') pass = false;

    checks.database = dbStatus;
    if (checks.database.status === 'fail') pass = false;

    return { checks, pass };
  }

  async _checkCache() {
    if (!this._cache?.ping) {
      return { status: 'pass' };
    }
    try {
      await this._cache.ping();
      return { status: 'pass' };
    } catch (error) {
      if (this._lastReadyState !== false) {
        if (typeof this._logger?.logTo === 'function') {
          this._logger.logTo('system', 'error', `Cache health check failed: ${error?.message || error}`);
        } else {
          this._logger?.error?.('Cache health check failed', { error: error?.message || error });
        }
      }
      return { status: 'fail', error: 'cache unavailable' };
    }
  }

  async _checkDatabase() {
    try {
      const pool = this._dbPoolGetter?.();
      if (!pool) {
        return { status: 'fail', error: 'pool unavailable' };
      }
      if (this._dbQueryFn) {
        await this._dbQueryFn('SELECT 1 AS ok');
      }
      return { status: 'pass' };
    } catch (error) {
      if (this._lastReadyState !== false) {
        if (typeof this._logger?.logTo === 'function') {
          this._logger.logTo('system', 'error', `Database health check failed: ${error?.message || error}`);
        } else {
          this._logger?.error?.('Database health check failed', { error: error?.message || error });
        }
      }
      return { status: 'fail', error: 'database unavailable' };
    }
  }
}

export default HealthCheckService;
