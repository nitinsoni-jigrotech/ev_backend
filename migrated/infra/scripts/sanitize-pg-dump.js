#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

/**
 * Sanitizes pg_dump plain SQL output for cross-version (PG18 -> PG16) and
 * clean repeated restore compatibility without modifying original DBs.
 */
const targetFile = process.argv[2];
if (!targetFile) {
  console.error('Usage: node sanitize-pg-dump.js <sql-file>');
  process.exit(1);
}

const resolved = path.resolve(targetFile);
const lines = fs.readFileSync(resolved, 'utf8').split(/\r?\n/);
const filtered = [];

for (let i = 0; i < lines.length; i += 1) {
  const line = lines[i];
  // PG18 emits SET transaction_timeout which fails on PG16
  if (/^SET transaction_timeout\s*=/.test(line)) continue;
  // PostGIS/pgcrypto are already created cleanly in Step 1 before schema load
  if (/^CREATE EXTENSION IF NOT EXISTS (?:postgis|pgcrypto)\b/.test(line)) continue;
  if (/^COMMENT ON EXTENSION (?:postgis|pgcrypto)\b/.test(line)) continue;
  // Strip duplicate Sequelize-accumulated unique constraints like Offers_code_key1..N / Users_*_key1..N
  if (
    /^ALTER TABLE ONLY public\."(?:Offers|Users)"$/.test(line) &&
    i + 1 < lines.length &&
    /^\s+ADD CONSTRAINT "(?:Offers_code_key|Users_[^"]+_key)\d+" UNIQUE /.test(lines[i + 1])
  ) {
    i += 1;
    continue;
  }
  filtered.push(line);
}

fs.writeFileSync(resolved, filtered.join('\n'), 'utf8');
