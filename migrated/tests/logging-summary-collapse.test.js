import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AppLogger } from '../src/common/utils/logger.js';

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

describe('High-frequency numbered log collapsing & LOG_SUMMARY_INTERVAL_SEC (Phase 10 Item 4)', () => {
  it('collapses 40 numbered lines (packet #N, meter updates, polling loops) into 1 initial + 1 summary line at INFO', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-collapse-'));
    try {
      const logger = new AppLogger({
        logDir: tmpDir,
        minLevel: 'info',
        dedupeWindowSec: 60,
        summaryIntervalSec: 60,
      });

      for (let i = 1; i <= 40; i++) {
        logger.logTo('charging', 'info', `Charging progress packet #${i} energy=${(i * 0.25).toFixed(2)}kWh soc=${20 + i}%`);
        logger.logTo('cron', 'info', `Polling loop iteration ${i} scanned=${i} items msgId=msg-${1000 + i}`);
      }
      await logger.flush();

      const d = todayStr();
      const chgLines = fs.readFileSync(path.join(tmpDir, 'charging', `charging-${d}.log`), 'utf8').trim().split(/\r?\n/);
      assert.equal(chgLines.length, 2, `Expected 2 lines (first + summary) instead of 40, got ${chgLines.length}:\n${chgLines.join('\n')}`);
      assert.match(chgLines[0], /Charging progress packet #1 /);
      assert.match(chgLines[1], /summary/i);
      assert.match(chgLines[1], /40/);

      const cronLines = fs.readFileSync(path.join(tmpDir, 'cron', `cron-${d}.log`), 'utf8').trim().split(/\r?\n/);
      assert.equal(cronLines.length, 2, `Expected 2 lines for polling loop instead of 40, got ${cronLines.length}`);
      assert.match(cronLines[1], /summary/i);
      assert.match(cronLines[1], /40/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('writes all 40 numbered lines uncollapsed when LOG_LEVEL=debug', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-collapse-dbg-'));
    try {
      const logger = new AppLogger({
        logDir: tmpDir,
        minLevel: 'debug',
        dedupeWindowSec: 60,
        summaryIntervalSec: 60,
      });

      for (let i = 1; i <= 40; i++) {
        logger.logTo('charging', 'info', `Charging progress packet #${i} energy=${(i * 0.25).toFixed(2)}kWh`);
      }
      await logger.flush();

      const d = todayStr();
      const chgLines = fs.readFileSync(path.join(tmpDir, 'charging', `charging-${d}.log`), 'utf8').trim().split(/\r?\n/);
      assert.equal(chgLines.length, 40, `Expected all 40 lines at debug level, got ${chgLines.length}`);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('emits periodic summary automatically every LOG_SUMMARY_INTERVAL_SEC even before flush', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-collapse-timer-'));
    const prevEnv = process.env.LOG_SUMMARY_INTERVAL_SEC;
    process.env.LOG_SUMMARY_INTERVAL_SEC = '0.08';
    try {
      const logger = new AppLogger({
        logDir: tmpDir,
        minLevel: 'info',
        dedupeWindowSec: 60,
      });

      for (let i = 1; i <= 15; i++) {
        logger.logTo('charging', 'info', `Meter update tick #${i} kwh=${i}.5`);
      }
      await new Promise((r) => setTimeout(r, 150));
      await logger.sink.flush();

      const d = todayStr();
      const chgLines = fs.readFileSync(path.join(tmpDir, 'charging', `charging-${d}.log`), 'utf8').trim().split(/\r?\n/);
      assert.equal(chgLines.length, 2, `Expected timer-triggered summary after LOG_SUMMARY_INTERVAL_SEC, got ${chgLines.length}:\n${chgLines.join('\n')}`);
      assert.match(chgLines[1], /15/);
      await logger.shutdown();
    } finally {
      if (prevEnv === undefined) delete process.env.LOG_SUMMARY_INTERVAL_SEC;
      else process.env.LOG_SUMMARY_INTERVAL_SEC = prevEnv;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
