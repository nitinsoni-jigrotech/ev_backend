import pg from 'pg';
import crypto from 'node:crypto';

const { Pool, types } = pg;

// Preserve PostgreSQL NUMERIC/DECIMAL (OID 1700) as strings for decimal.js precision
types.setTypeParser(1700, (val) => (val === null ? null : String(val)));

// Parse BIGINT (OID 20) safely to JS Number when within safe integer range, else string
types.setTypeParser(20, (val) => {
  if (val === null) return null;
  const num = Number(val);
  return Number.isSafeInteger(num) ? num : String(val);
});

let defaultPool = null;

export function createPoolConfig(dbConfig) {
  const poolOpts = dbConfig.pool || {};
  const config = {
    host: dbConfig.host || 'localhost',
    port: dbConfig.port || 5432,
    database: dbConfig.database,
    user: dbConfig.username,
    password: dbConfig.password,
    max: poolOpts.max ?? 20,
    min: poolOpts.min ?? 2,
    idleTimeoutMillis: poolOpts.idle ?? 30000,
    connectionTimeoutMillis: poolOpts.acquire ?? 10000,
    ...(poolOpts.statementTimeoutMs ? { statement_timeout: poolOpts.statementTimeoutMs } : {}),
    ...(poolOpts.queryTimeoutMs ? { query_timeout: poolOpts.queryTimeoutMs } : {}),
    ...(poolOpts.allowExitOnIdle !== undefined ? { allowExitOnIdle: Boolean(poolOpts.allowExitOnIdle) } : {}),
  };
  if (dbConfig.ssl?.require) {
    config.ssl = {
      rejectUnauthorized: dbConfig.ssl.rejectUnauthorized ?? false,
      ...(dbConfig.ssl.ca ? { ca: dbConfig.ssl.ca } : {}),
    };
  }
  return config;
}

export function createDbPool(dbConfig, logger = console) {
  const pool = new Pool(createPoolConfig(dbConfig));
  pool.on('error', (err) => {
    if (typeof logger?.logTo === 'function') {
      logger.logTo('system', 'error', `[DB Pool Error] ${err?.message || err}`, { error: err });
    } else {
      logger.error?.('[DB Pool Error]', err?.message || err);
    }
  });
  return pool;
}

export function setDbPool(pool) {
  defaultPool = pool;
}

export function hasDbPool() {
  return Boolean(defaultPool);
}

export function getDbPool() {
  if (!defaultPool) {
    throw new Error('Database pool is not initialized. Call initDbPool() first.');
  }
  return defaultPool;
}

export async function initDbPool(dbConfig, logger = console) {
  const pool = createDbPool(dbConfig, logger);
  const maxRetries = dbConfig.maxRetries ?? 5;
  const retryDelay = dbConfig.retryDelay ?? 2000;

  let attempt = 0;
  while (attempt < maxRetries) {
    try {
      const client = await pool.connect();
      await client.query('SELECT 1');
      client.release();
      defaultPool = pool;
      if (typeof logger?.logTo === 'function') {
        logger.logTo('system', 'info', `PostgreSQL pool connected to "${dbConfig.database}" at ${dbConfig.host}:${dbConfig.port}`);
      } else {
        logger.info?.(`PostgreSQL pool connected to "${dbConfig.database}" at ${dbConfig.host}:${dbConfig.port}`);
      }
      return pool;
    } catch (err) {
      attempt++;
      if (typeof logger?.logTo === 'function') {
        logger.logTo('system', 'error', `Failed to connect to PostgreSQL (attempt ${attempt}/${maxRetries}): ${err?.message || err}`);
      } else {
        logger.error?.(
          `Failed to connect to PostgreSQL (attempt ${attempt}/${maxRetries}): ${err?.message || err}`,
        );
      }
      if (attempt >= maxRetries) {
        await pool.end().catch(() => {});
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, retryDelay));
    }
  }
  return pool;
}

export async function closeDbPool() {
  if (defaultPool) {
    const pool = defaultPool;
    defaultPool = null;
    await pool.end();
  }
}

export async function query(text, params = [], client = null) {
  const target = client || getDbPool();
  return target.query(text, params);
}

export async function queryOne(text, params = [], client = null) {
  const res = await query(text, params, client);
  return res.rows[0] || null;
}

export async function queryAll(text, params = [], client = null) {
  const res = await query(text, params, client);
  return res.rows;
}

export async function withTransaction(fn, options = {}) {
  const pool = options.pool || getDbPool();
  const client = await pool.connect();
  try {
    if (options.isolationLevel) {
      const allowed = new Set([
        'READ COMMITTED',
        'REPEATABLE READ',
        'SERIALIZABLE',
      ]);
      const level = String(options.isolationLevel).toUpperCase();
      if (!allowed.has(level)) {
        throw new Error(`Unsupported isolation level: ${options.isolationLevel}`);
      }
      await client.query(`BEGIN ISOLATION LEVEL ${level}`);
    } else {
      await client.query('BEGIN');
    }
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export function hashAdvisoryKey(key) {
  const digest = crypto.createHash('sha256').update(String(key)).digest();
  // Read signed 64-bit BigInt for pg_advisory_xact_lock(bigint)
  return digest.readBigInt64BE(0).toString();
}

export async function withAdvisoryLock(key, fn, client = null) {
  const lockId = hashAdvisoryKey(key);
  if (client) {
    await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [lockId]);
    return fn(client);
  }
  return withTransaction(async (txClient) => {
    await txClient.query('SELECT pg_advisory_xact_lock($1::bigint)', [lockId]);
    return fn(txClient);
  });
}

export function getPoolStats(pool = defaultPool) {
  if (!pool) return null;
  return {
    totalCount: pool.totalCount,
    idleCount: pool.idleCount,
    waitingCount: pool.waitingCount,
  };
}
