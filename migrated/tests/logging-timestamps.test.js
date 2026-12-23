import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AppLogger,
  LOG_CATEGORIES,
  recordCronRun,
  logWalletTxn,
} from '../src/common/utils/logger.js';
import { logSafeMode } from '../src/common/utils/safeMode.js';
import { reportChargerFault } from '../src/ocpp/utils/chargerFaultDetector.js';

const TEXT_TIMESTAMP_LINE_RE = /^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\] \[(?:INFO|WARN|ERROR|DEBUG)\] \[[a-z]+\] /;
const JSON_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const ISO_LIKE_TS_RE = /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?/g;

function walkLogFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkLogFiles(full, out);
    else if (ent.isFile() && ent.name.endsWith('.log')) out.push(full);
  }
  return out;
}

function emitAcrossAllCategories(logger) {
  for (const cat of LOG_CATEGORIES) {
    if (cat === 'chargers') continue;
    logger.logTo(cat, cat === 'error' ? 'error' : 'info', `Sample ${cat} message`, cat === 'error' ? { error: new Error('boom') } : {});
  }
  logger.logTo('system', 'error', 'Routed error copy');
  logger.chargerEvent('CP-TS-1', 'connection', 'info', 'Connected CP-TS-1');
  logger.chargerEvent('CP-TS-1', 'frames', 'info', '[INBOUND] Call action=DataTransfer msgId=m1');
  logger.chargerEvent('CP-TS-1', 'transactions', 'info', 'StartTransaction(1.6) txId=1');
  logger.chargerEvent('CP-TS-1', 'commands', 'info', '[CMD] who=ADM-1 action=Reset msgId=c1 result=Accepted latency=1ms');
  logger.rejectedConnection('warn', 'Connection rejected station=UNK reason="Unknown"', {});
  reportChargerFault(logger, 'CP-TS-1', { severity: 'error', code: 'OverCurrentFailure', component: 'Connector', connectorId: 1, message: 'Amp trip' });
  recordCronRun(logger, 'sample_cron', { found: 1, updated: 1 });
  logWalletTxn(logger, { direction: 'credit', userId: 'U-1', amount: 10, beforeBalance: 0, afterBalance: 10, reason: 'Topup', referenceId: 'R-1' });
}

describe('Uniform ISO-8601 UTC Z timestamps across all categories & console outputs (Phase 10 Item 2)', () => {
  it('enforces [YYYY-MM-DDTHH:mm:ss.sssZ] on every log line across all 11 categories, charger streams, _faults, _rejected, and internal warnings in text mode', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-ts-text-'));
    const blockedFile = path.join(os.tmpdir(), `ev-ts-blocked-${Date.now()}`);
    fs.writeFileSync(blockedFile, 'block', 'utf8');

    const consoleLines = [];
    const origInfo = console.info;
    const origWarn = console.warn;
    console.info = (...a) => consoleLines.push(a.join(' '));
    console.warn = (...a) => consoleLines.push(a.join(' '));

    try {
      const logger = new AppLogger({ logDir: tmpDir, type: 'text', dedupeWindowSec: 0, maxChargerDirs: 1 });
      emitAcrossAllCategories(logger);
      // Overflow second charger directory to trigger [Logger] Max charger directories warning
      logger.chargerEvent('CP-TS-2', 'connection', 'info', 'Overflow dir');
      // Standalone logSafeMode -> must include ISO-Z timestamp
      logSafeMode('SMS', '98******10', 'template=T1');
      // Unwritable dir logger -> must emit ISO-Z warning
      new AppLogger({ logDir: blockedFile, type: 'text', dedupeWindowSec: 0 });
      await logger.flush();

      const files = walkLogFiles(tmpDir);
      assert.ok(files.length >= 14, `Expected >=14 log files across categories, got ${files.length}`);

      for (const file of files) {
        const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
        for (const line of lines) {
          // Ignore indented Error.stack frame continuation lines (at ... / Error: ...)
          if (/^\s+at\s+/.test(line) || (/^Error:/.test(line) && files.some((f) => f === file && file.includes(`${path.sep}error${path.sep}`)))) {
            continue;
          }
          assert.match(line, TEXT_TIMESTAMP_LINE_RE, `Non-conforming text timestamp line in ${file}: ${line}`);
          const tsMatches = line.match(ISO_LIKE_TS_RE) || [];
          for (const ts of tsMatches) {
            assert.match(ts, JSON_TIMESTAMP_RE, `Found non-conforming/non-Z timestamp "${ts}" in ${file}: ${line}`);
          }
        }
      }

      // Wait — also capture error-mode non-Z embedded timestamp if one existed, or check safeMode + Logger warnings:
      const safeAndLoggerConsole = consoleLines.filter((l) => l.includes('[SAFE_MODE]') || l.includes('[Logger]'));
      assert.ok(safeAndLoggerConsole.length >= 3, `Expected safeMode + Logger warnings in console, got ${safeAndLoggerConsole.length}`);
      for (const line of safeAndLoggerConsole) {
        assert.match(line, TEXT_TIMESTAMP_LINE_RE, `Console line missing ISO-Z prefix: ${line}`);
      }
    } finally {
      console.info = origInfo;
      console.warn = origWarn;
      fs.rmSync(tmpDir, { recursive: true, force: true });
      fs.rmSync(blockedFile, { force: true });
    }
  });

  it('uses identical ISO-Z format and canonical "time" field name in JSON mode across all categories', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-ts-json-'));
    try {
      const logger = new AppLogger({ logDir: tmpDir, type: 'json', dedupeWindowSec: 0 });
      emitAcrossAllCategories(logger);
      await logger.flush();

      const files = walkLogFiles(tmpDir);
      assert.ok(files.length >= 14, `Expected >=14 json log files, got ${files.length}`);

      for (const file of files) {
        const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
        for (const line of lines) {
          const obj = JSON.parse(line);
          assert.equal(typeof obj.time, 'string', `Missing JSON "time" field in ${file}: ${line}`);
          assert.match(obj.time, JSON_TIMESTAMP_RE, `JSON "time" is not ISO-UTC Z in ${file}: ${obj.time}`);
          assert.equal('timestamp' in obj, false, `Unexpected alternate field "timestamp" in ${file}`);
          assert.equal('ts' in obj, false, `Unexpected alternate field "ts" in ${file}`);
          assert.equal('createdAt' in obj, false, `Unexpected alternate field "createdAt" in ${file}`);
        }
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
