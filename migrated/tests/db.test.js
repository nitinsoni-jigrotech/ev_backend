import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {
  createPoolConfig,
  setDbPool,
  query,
  withTransaction,
  withAdvisoryLock,
  hashAdvisoryKey,
  Op,
  quoteIdent,
  buildSelect,
  buildInsert,
  buildUpdate,
  buildDelete,
  geoPoint,
  runAutoHeal,
  AUTO_HEAL_STATEMENTS,
} from '../src/common/db/index.js';

describe('db module', () => {
  afterEach(() => {
    delete process.env.READ_ONLY_DB;
  });

  it('parses pg NUMERIC (OID 1700) as string for decimal precision', () => {
    const parser = pg.types.getTypeParser(1700);
    assert.equal(parser('1234.56789012'), '1234.56789012');
    assert.equal(parser(null), null);
  });

  it('builds pool config using target DB config without hardcoding old DB', () => {
    const cfg = createPoolConfig({
      host: 'localhost',
      port: 5432,
      database: 'jakhar_ev_new',
      username: 'jakhar_ev_user',
      password: 'pw',
      pool: { max: 30, min: 4, idle: 15000, acquire: 5000 },
      ssl: { require: true, rejectUnauthorized: false },
    });
    assert.equal(cfg.database, 'jakhar_ev_new');
    assert.equal(cfg.user, 'jakhar_ev_user');
    assert.equal(cfg.max, 30);
    assert.equal(cfg.min, 4);
    assert.deepEqual(cfg.ssl, { rejectUnauthorized: false });
  });

  it('rejects unsafe SQL identifiers', () => {
    assert.throws(() => quoteIdent('Users; DROP TABLE Users'), /Unsafe SQL identifier/);
    assert.equal(quoteIdent('walletBalance'), '"walletBalance"');
  });

  it('builds parameterized SELECT, INSERT, UPDATE, DELETE and PostGIS queries', () => {
    const sel = buildSelect('Bookings', {
      columns: ['id', 'status', 'amount'],
      where: {
        userId: 'U1',
        status: { [Op.in]: ['confirmed', 'active'] },
        [Op.or]: [{ stationId: 'S1' }, { stationId: 'S2' }],
      },
      orderBy: [['createdAt', 'DESC']],
      limit: 10,
      offset: 20,
      forUpdate: true,
    });
    assert.match(sel.sql, /^SELECT "id", "status", "amount" FROM "Bookings" WHERE/);
    assert.match(sel.sql, /"status" IN \(\$4, \$5\)/);
    assert.match(sel.sql, /ORDER BY "createdAt" DESC LIMIT \$6 OFFSET \$7 FOR UPDATE$/);
    assert.deepEqual(sel.params, ['S1', 'S2', 'U1', 'confirmed', 'active', 10, 20]);

    const ins = buildInsert(
      'Locations',
      { name: 'Station A', coordinates: geoPoint(77.2, 28.6), openingHours: { open: '24h' } },
      { onConflict: { target: ['name'], action: 'DO UPDATE' } },
    );
    assert.match(ins.sql, /ST_SetSRID\(ST_MakePoint\(\$2, \$3\), 4326\)/);
    assert.match(ins.sql, /\$4::jsonb/);
    assert.match(ins.sql, /ON CONFLICT \("name"\) DO UPDATE/);

    const upd = buildUpdate('Users', { walletBalance: '100.50' }, { id: 'U1' });
    assert.equal(upd.sql, 'UPDATE "Users" SET "walletBalance" = $1 WHERE "id" = $2 RETURNING *');
    assert.deepEqual(upd.params, ['100.50', 'U1']);

    const opSel = buildSelect('Bookings', {
      where: {
        createdAt: { [Op.between]: ['2026-01-01', '2026-01-31'] },
        notes: { [Op.notLike]: '%test%', [Op.notILike]: '%spam%' },
        deletedAt: { [Op.is]: null },
      },
    });
    assert.match(opSel.sql, /"createdAt" BETWEEN \$1 AND \$2/);
    assert.match(opSel.sql, /"notes" NOT LIKE \$3 AND "notes" NOT ILIKE \$4/);
    assert.match(opSel.sql, /"deletedAt" IS NULL/);
    assert.deepEqual(opSel.params, ['2026-01-01', '2026-01-31', '%test%', '%spam%']);

    assert.throws(() => buildUpdate('Users', { name: 'X' }, {}), /refusing unconditional UPDATE/);
    assert.throws(() => buildDelete('Users', {}), /refusing unconditional DELETE/);
  });

  it('commits and rolls back transactions properly', async () => {
    const executed = [];
    let released = false;
    const fakeClient = {
      query: async (sql, params) => {
        executed.push({ sql, params });
        return { rows: [{ ok: true }] };
      },
      release: () => {
        released = true;
      },
    };
    const fakePool = {
      connect: async () => fakeClient,
      query: async (sql, params) => {
        executed.push({ sql, params });
        return { rows: [{ ok: true }] };
      },
    };
    setDbPool(fakePool);

    const res = await withTransaction(async (client) => {
      await query('SELECT 1', [], client);
      return 42;
    });
    assert.equal(res, 42);
    assert.equal(released, true);
    assert.equal(executed[0].sql, 'BEGIN');
    assert.equal(executed[2].sql, 'COMMIT');

    executed.length = 0;
    await assert.rejects(
      () =>
        withTransaction(async () => {
          throw new Error('boom');
        }),
      /boom/,
    );
    assert.equal(executed[0].sql, 'BEGIN');
    assert.equal(executed[1].sql, 'ROLLBACK');
  });

  it('acquires pg_advisory_xact_lock with deterministic signed 64-bit hash', async () => {
    const calls = [];
    const fakePool = {
      connect: async () => ({
        query: async (sql, params) => {
          calls.push({ sql, params });
          return { rows: [] };
        },
        release: () => {},
      }),
    };
    await withAdvisoryLock('auth:phone:9876543210', async () => 'ok', null);
    // Test with explicit pool via transaction
    const id1 = hashAdvisoryKey('auth:phone:9876543210');
    const id2 = hashAdvisoryKey('auth:phone:9876543210');
    assert.equal(id1, id2);
    assert.ok(BigInt(id1) >= -(2n ** 63n) && BigInt(id1) < 2n ** 63n);
    setDbPool(fakePool);
    const out = await withAdvisoryLock('k1', async () => 'locked');
    assert.equal(out, 'locked');
    assert.equal(calls[1].sql, 'SELECT pg_advisory_xact_lock($1::bigint)');
  });

  it('respects READ_ONLY_DB=true and runs auto-heal statements otherwise', async () => {
    process.env.READ_ONLY_DB = 'true';
    const skipped = await runAutoHeal(console, async () => {
      throw new Error('should not run');
    });
    assert.equal(skipped.skipped, true);

    delete process.env.READ_ONLY_DB;
    const ran = [];
    const res = await runAutoHeal(console, async (sql) => {
      ran.push(sql);
      return { rows: [] };
    });
    assert.equal(res.skipped, false);
    assert.equal(res.applied, AUTO_HEAL_STATEMENTS.length);
    assert.equal(ran.length, AUTO_HEAL_STATEMENTS.length);
  });
});
