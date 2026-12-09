#!/usr/bin/env node
/**
 * Repeatable exact read-only copy of old DB -> jakhar_ev_new (never writes to old DB).
 * Verifies every table row count, sequence state, and 17 key table MD5 checksums,
 * and writes migrated/DB_COPY_REPORT.md.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import { validateTargetDatabaseConfig } from './create-new-db.js';

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migratedRoot = path.resolve(__dirname, '../..');
const repoRoot = path.resolve(migratedRoot, '..');

export const KEY_CHECKSUM_TABLES = [
  'Users',
  'AuthIdentities',
  'AuthSessions',
  'AuthMpinCredentials',
  'Stations',
  'Chargers',
  'Bookings',
  'Payments',
  'WalletTransactions',
  'WalletTopUps',
  'Settlements',
  'Invoices',
  'Refunds',
  'Offers',
  'PaymentGatewayConfigs',
  'RoleConfigs',
  'AppVersionConfigs',
];

function parseEnvOptional(filePath) {
  if (!fs.existsSync(filePath)) return {};
  return dotenv.parse(fs.readFileSync(filePath, 'utf8'));
}

export function resolveRefreshConfig(env = process.env) {
  const target = validateTargetDatabaseConfig(env);
  const legacyEnv = parseEnvOptional(path.join(repoRoot, 'apps/Server/.env'));
  const srcDb =
    env.SOURCE_DB_NAME ||
    legacyEnv.DB_NAME ||
    legacyEnv.BOOTSTRAP_CITRINEOS_DATABASE_NAME ||
    'citrine';
  const rawSrcHost =
    env.SOURCE_DB_HOST ||
    legacyEnv.DB_HOST ||
    legacyEnv.BOOTSTRAP_CITRINEOS_DATABASE_HOST ||
    target.host;
  const srcHost = rawSrcHost === 'localhost' ? '127.0.0.1' : rawSrcHost;
  const srcPort = Number(
    env.SOURCE_DB_PORT ||
      legacyEnv.DB_PORT ||
      legacyEnv.BOOTSTRAP_CITRINEOS_DATABASE_PORT ||
      target.port,
  );
  const srcUser =
    env.SOURCE_DB_USER ||
    legacyEnv.DB_USER ||
    legacyEnv.BOOTSTRAP_CITRINEOS_DATABASE_USERNAME ||
    target.adminUser;
  const srcPass =
    env.SOURCE_DB_PASS ||
    legacyEnv.DB_PASS ||
    legacyEnv.BOOTSTRAP_CITRINEOS_DATABASE_PASSWORD ||
    target.adminPassword;

  if (target.targetDb.toLowerCase() === srcDb.toLowerCase()) {
    throw new Error(
      `Refusing to refresh "${target.targetDb}": target DB_NAME matches source DB "${srcDb}".`,
    );
  }

  return {
    source: { host: srcHost, port: srcPort, database: srcDb, user: srcUser, password: srcPass },
    target: {
      ...target,
      host: target.host === 'localhost' ? '127.0.0.1' : target.host,
    },
  };
}

async function listPublicTables(client) {
  const res = await client.query(
    `SELECT tablename
     FROM pg_tables
     WHERE schemaname = 'public' AND tablename <> 'spatial_ref_sys'
     ORDER BY tablename`,
  );
  return res.rows.map((r) => r.tablename);
}

async function listPublicSequences(client) {
  const res = await client.query(
    `SELECT sequencename
     FROM pg_sequences
     WHERE schemaname = 'public'
     ORDER BY sequencename`,
  );
  return res.rows.map((r) => r.sequencename);
}

async function getPrimaryKeyColumns(client, tableName) {
  const res = await client.query(
    `SELECT a.attname
     FROM pg_index i
     JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
     WHERE i.indrelid = $1::regclass AND i.indisprimary
     ORDER BY array_position(i.indkey, a.attnum)`,
    [`public."${tableName}"`],
  );
  return res.rows.map((r) => r.attname);
}

async function getTableCountAndChecksum(client, tableName) {
  const qTable = `"${tableName.replace(/"/g, '""')}"`;
  const pkCols = await getPrimaryKeyColumns(client, tableName).catch(() => []);
  const orderExpr =
    pkCols.length > 0
      ? pkCols.map((c) => `t."${c.replace(/"/g, '""')}"::text`).join(', ')
      : `row_to_json(t)::text`;

  const sql = `
    SELECT
      COUNT(*)::int AS cnt,
      COALESCE(md5(string_agg(md5(row_to_json(t)::text), '' ORDER BY ${orderExpr})), md5('EMPTY')) AS checksum
    FROM public.${qTable} t
  `;
  const r = await client.query(sql);
  return { count: Number(r.rows[0]?.cnt ?? 0), checksum: String(r.rows[0]?.checksum || '') };
}

async function promptConfirm(targetDb, srcDb) {
  if (process.argv.includes('--yes') || process.argv.includes('-y') || process.env.DB_REFRESH_CONFIRM === 'YES') {
    return true;
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(
      `This will DROP and recreate "${targetDb}" from read-only source "${srcDb}". Type "${targetDb}" to confirm: `,
    );
    return answer.trim() === targetDb;
  } finally {
    rl.close();
  }
}

export async function refreshDatabaseFromSource(env = process.env) {
  const cfg = resolveRefreshConfig(env);
  const { source, target } = cfg;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jakhar-db-refresh-'));
  const dumpFile = path.join(tmpDir, `${source.database}.full.sql`);

  let srcClient = null;
  let adminClient = null;
  let dstClient = null;

  try {
    console.log(`[db:refresh] Dumping schema + full data (READ-ONLY) from "${source.database}"...`);
    execFileSync(
      'pg_dump',
      [
        '--format=plain',
        '--no-owner',
        '--no-privileges',
        '-h',
        source.host,
        '-p',
        String(source.port),
        '-U',
        source.user,
        '-f',
        dumpFile,
        source.database,
      ],
      { env: { ...process.env, PGPASSWORD: source.password }, stdio: 'pipe', timeout: 240000 },
    );

    execFileSync(process.execPath, [path.join(__dirname, 'sanitize-pg-dump.js'), dumpFile], {
      stdio: 'pipe',
      cwd: migratedRoot,
    });

    const adminPgEnv = { ...process.env, PGPASSWORD: target.adminPassword };
    adminClient = new Client({
      host: target.host,
      port: target.port,
      user: target.adminUser,
      password: target.adminPassword,
      database: target.adminDb,
    });
    await adminClient.connect();

    const roleCheck = await adminClient.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [target.targetUser]);
    if (roleCheck.rowCount === 0 && target.targetUser !== target.adminUser) {
      await adminClient.query(
        `CREATE ROLE "${target.targetUser}" LOGIN PASSWORD '${target.targetPass.replace(/'/g, "''")}'`,
      );
    }

    console.log(`[db:refresh] Dropping and recreating "${target.targetDb}" cleanly...`);
    await adminClient.query(`DROP DATABASE IF EXISTS "${target.targetDb}" WITH (FORCE);`);
    await adminClient.query(`CREATE DATABASE "${target.targetDb}" OWNER "${target.targetUser}";`);
    await adminClient.end();
    adminClient = null;

    execFileSync(
      'psql',
      [
        '-q',
        '-v',
        'ON_ERROR_STOP=1',
        '-h',
        target.host,
        '-p',
        String(target.port),
        '-U',
        target.adminUser,
        '-d',
        target.targetDb,
        '-c',
        'CREATE EXTENSION IF NOT EXISTS postgis; CREATE EXTENSION IF NOT EXISTS pgcrypto;',
      ],
      { env: adminPgEnv, stdio: 'pipe', timeout: 60000 },
    );

    console.log(`[db:refresh] Restoring dump into "${target.targetDb}"...`);
    execFileSync(
      'psql',
      [
        '-q',
        '-v',
        'ON_ERROR_STOP=1',
        '-h',
        target.host,
        '-p',
        String(target.port),
        '-U',
        target.adminUser,
        '-d',
        target.targetDb,
        '-f',
        dumpFile,
      ],
      { env: adminPgEnv, stdio: 'pipe', timeout: 240000 },
    );

    dstClient = new Client({
      host: target.host,
      port: target.port,
      user: target.adminUser,
      password: target.adminPassword,
      database: target.targetDb,
    });
    await dstClient.connect();
    await dstClient.query(`GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO "${target.targetUser}";`);
    await dstClient.query(`GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO "${target.targetUser}";`);
    await dstClient.query(`GRANT ALL PRIVILEGES ON SCHEMA public TO "${target.targetUser}";`);

    srcClient = new Client({
      host: source.host,
      port: source.port,
      user: source.user,
      password: source.password,
      database: source.database,
    });
    await srcClient.connect();

    // Verify & sync ALL sequences (write to dstClient only; read-only on srcClient)
    const srcSeqs = await listPublicSequences(srcClient);
    const dstSeqs = new Set(await listPublicSequences(dstClient));
    const sequenceReport = [];
    for (const seq of srcSeqs) {
      const qSeq = `"${seq.replace(/"/g, '""')}"`;
      const sRow = (await srcClient.query(`SELECT last_value, is_called FROM public.${qSeq}`)).rows[0];
      if (!dstSeqs.has(seq)) {
        sequenceReport.push({ sequence: seq, oldVal: sRow.last_value, newVal: null, match: false });
        continue;
      }
      let dRow = (await dstClient.query(`SELECT last_value, is_called FROM public.${qSeq}`)).rows[0];
      if (String(sRow.last_value) !== String(dRow.last_value) || Boolean(sRow.is_called) !== Boolean(dRow.is_called)) {
        await dstClient.query(`SELECT setval($1, $2::bigint, $3::boolean)`, [
          `public.${qSeq}`,
          sRow.last_value,
          sRow.is_called,
        ]);
        dRow = (await dstClient.query(`SELECT last_value, is_called FROM public.${qSeq}`)).rows[0];
      }
      const match =
        String(sRow.last_value) === String(dRow.last_value) &&
        Boolean(sRow.is_called) === Boolean(dRow.is_called);
      sequenceReport.push({
        sequence: seq,
        oldVal: `${sRow.last_value} (called=${sRow.is_called})`,
        newVal: `${dRow.last_value} (called=${dRow.is_called})`,
        match,
      });
    }

    // Compare EVERY public table row count
    const srcTables = await listPublicTables(srcClient);
    const dstTableSet = new Set(await listPublicTables(dstClient));
    const tableCounts = [];
    let countMismatches = 0;
    for (const t of srcTables) {
      const qTable = `"${t.replace(/"/g, '""')}"`;
      const srcCnt = Number((await srcClient.query(`SELECT COUNT(*)::int AS cnt FROM public.${qTable}`)).rows[0].cnt);
      const dstCnt = dstTableSet.has(t)
        ? Number((await dstClient.query(`SELECT COUNT(*)::int AS cnt FROM public.${qTable}`)).rows[0].cnt)
        : -1;
      const match = srcCnt === dstCnt;
      if (!match) countMismatches += 1;
      tableCounts.push({ table: t, oldCount: srcCnt, newCount: dstCnt, match });
    }

    // Ordered row MD5 checksum for key tables
    const checksumResults = [];
    let checksumMismatches = 0;
    for (const kt of KEY_CHECKSUM_TABLES) {
      if (!srcTables.includes(kt)) {
        checksumResults.push({ table: kt, oldCount: 0, newCount: 0, oldMd5: 'MISSING_TABLE', newMd5: 'MISSING_TABLE', match: true });
        continue;
      }
      const [sRes, dRes] = await Promise.all([
        getTableCountAndChecksum(srcClient, kt),
        getTableCountAndChecksum(dstClient, kt),
      ]);
      const match = sRes.count === dRes.count && sRes.checksum === dRes.checksum;
      if (!match) checksumMismatches += 1;
      checksumResults.push({
        table: kt,
        oldCount: sRes.count,
        newCount: dRes.count,
        oldMd5: sRes.checksum,
        newMd5: dRes.checksum,
        match,
      });
    }

    const seqMismatches = sequenceReport.filter((s) => !s.match).length;
    const totalMismatches = countMismatches + checksumMismatches + seqMismatches;

    const reportLines = [
      '# Database Exact Copy & Checksum Report',
      '',
      `Generated: ${new Date().toISOString()}`,
      `Source DB (read-only): \`${source.database}\` on \`${source.host}:${source.port}\``,
      `Target DB (fresh recreate): \`${target.targetDb}\` on \`${target.host}:${target.port}\``,
      '',
      '## Summary',
      `- **Total Public Tables Compared:** ${tableCounts.length} (\`${countMismatches}\` mismatches)`,
      `- **Total Sequences Verified/Synced:** ${sequenceReport.length} (\`${seqMismatches}\` mismatches)`,
      `- **Key Table Ordered MD5 Checksums Compared:** ${checksumResults.length} (\`${checksumMismatches}\` mismatches)`,
      `- **Verification Status:** ${totalMismatches === 0 ? 'PASSED (EXACT MATCH)' : `FAILED (${totalMismatches} mismatches)`}`,
      '',
      '## Key Tables Row Counts & Ordered MD5 Checksums',
      '',
      '| Table | Old Count | New Count | Old MD5 | New MD5 | Status |',
      '|---|---:|---:|---|---|---|',
      ...checksumResults.map(
        (c) => `| \`${c.table}\` | ${c.oldCount} | ${c.newCount} | \`${c.oldMd5}\` | \`${c.newMd5}\` | ${c.match ? 'MATCH' : 'MISMATCH'} |`,
      ),
      '',
      '## All Public Table Row Counts',
      '',
      '| Table | Old Count | New Count | Match |',
      '|---|---:|---:|---|',
      ...tableCounts.map((t) => `| \`${t.table}\` | ${t.oldCount} | ${t.newCount} | ${t.match ? 'MATCH' : 'MISMATCH'} |`),
      '',
      '## Sequences',
      '',
      '| Sequence | Old Value | New Value | Match |',
      '|---|---|---|---|',
      ...sequenceReport.map((s) => `| \`${s.sequence}\` | \`${s.oldVal}\` | \`${s.newVal}\` | ${s.match ? 'MATCH' : 'MISMATCH'} |`),
    ];

    const reportPath = path.join(migratedRoot, 'DB_COPY_REPORT.md');
    fs.writeFileSync(reportPath, reportLines.join('\n') + '\n', 'utf8');
    console.log(`[db:refresh] Report written to ${reportPath} (mismatches=${totalMismatches}).`);

    if (totalMismatches > 0) {
      throw new Error(`DB copy verification failed with ${totalMismatches} mismatch(es).`);
    }

    return {
      reportPath,
      tablesCompared: tableCounts.length,
      sequencesVerified: sequenceReport.length,
      checksumsCompared: checksumResults.length,
      totalMismatches,
    };
  } finally {
    await srcClient?.end().catch(() => {});
    await adminClient?.end().catch(() => {});
    await dstClient?.end().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isEntrypoint) {
  dotenv.config({ path: path.join(migratedRoot, '.env'), override: false });
  const cfg = resolveRefreshConfig(process.env);
  const confirmed = await promptConfirm(cfg.target.targetDb, cfg.source.database);
  if (!confirmed) {
    console.log('[db:refresh] Aborted by user.');
    process.exit(1);
  }
  refreshDatabaseFromSource(process.env).catch((err) => {
    console.error('[db:refresh] Failed:', err?.message || err);
    process.exit(1);
  });
}
