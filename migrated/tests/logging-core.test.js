import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  AppLogger,
  redactString,
  redactValue,
  runLogRetentionCleanup,
  runWithLogContext,
  sanitizeChargerName,
  sanitizeUrlPathAndQuery,
} from '../src/common/utils/logger.js';

function todayStr() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

describe('logging core module (Phase 10 Step 3a)', () => {
  it('redacts JWTs, Bearer tokens, OTPs, passwords, PayU salts/hashes, cards, bank accounts, and masks email/phone', () => {
    const fakeJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.sig12345';
    const fakeSha512 = 'a'.repeat(128);
    const cleaned = redactString(
      `Authorization=Bearer ${fakeJwt} email=alice@example.com phone=9876543210 password=MySecret123 otp=654321 salt=PAYU_SALT hash=${fakeSha512} cardNumber=4111222233334444 accountNumber=998877665544 amqp://user:pass123@127.0.0.1:5672/vhost`,
    );

    assert.ok(!cleaned.includes(fakeJwt));
    assert.ok(!cleaned.includes('alice@example.com'));
    assert.ok(!cleaned.includes('9876543210'));
    assert.ok(!cleaned.includes('MySecret123'));
    assert.ok(!cleaned.includes('654321'));
    assert.ok(!cleaned.includes('PAYU_SALT'));
    assert.ok(!cleaned.includes(fakeSha512));
    assert.ok(!cleaned.includes('4111222233334444'));
    assert.ok(!cleaned.includes('998877665544'));
    assert.ok(!cleaned.includes('pass123'));
    assert.match(cleaned, /a\*\*\*@example\.com/);
    assert.match(cleaned, /98\*\*\*\*\*\*10/);

    const sanUrl = sanitizeUrlPathAndQuery(`/data/ev/stations?lat=28.6&token=${fakeJwt}&code=1234`);
    assert.equal(sanUrl, '/data/ev/stations?lat=28.6&token=[REDACTED]&code=[REDACTED]');

    const obj = { password: 'p1', otp: '1111', email: 'bob@test.com', phone: '9123456789', amount: 50 };
    obj.self = obj;
    const redObj = redactValue(obj);
    assert.equal(redObj.password, '[REDACTED]');
    assert.equal(redObj.otp, '[REDACTED]');
    assert.equal(redObj.email, 'b***@test.com');
    assert.equal(redObj.phone, '91******89');
    assert.equal(redObj.amount, 50);
    assert.equal(redObj.self, '[Circular/Truncated]');
  });

  it('propagates AsyncLocalStorage request & domain context in both text and json modes', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-ctx-'));
    try {
      const textLogger = new AppLogger({ logDir: tmpDir, type: 'text', dedupeWindowSec: 0 });
      const jsonLogger = new AppLogger({ logDir: tmpDir, type: 'json', dedupeWindowSec: 0, category: 'charging' });

      await runWithLogContext(
        { requestId: 'req-abc', userId: 'USR-1', stationId: 'ST-9', chargerId: 'CP001', bookingId: 'BK-5', transactionId: 42 },
        async () => {
          textLogger.logTo('http', 'info', 'GET /data/ev/stations 200 12ms');
          jsonLogger.info('Session started');
        },
      );
      await textLogger.flush();
      await jsonLogger.flush();

      const d = todayStr();
      const httpText = fs.readFileSync(path.join(tmpDir, 'http', `http-${d}.log`), 'utf8');
      assert.match(httpText, /\[INFO\] \[http\] \[req=req-abc userId=USR-1 stationId=ST-9 chargerId=CP001 bookingId=BK-5 txId=42\] GET \/data\/ev\/stations/);

      const chgLine = fs.readFileSync(path.join(tmpDir, 'charging', `charging-${d}.log`), 'utf8').trim();
      const parsed = JSON.parse(chgLine);
      assert.equal(parsed.level, 'INFO');
      assert.equal(parsed.category, 'charging');
      assert.equal(parsed.reqId, 'req-abc');
      assert.equal(parsed.userId, 'USR-1');
      assert.equal(parsed.chargerId, 'CP001');
      assert.equal(parsed.transactionId ?? parsed.txId, '42');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('deduplicates repeated consecutive lines and fault alerts with repeat counts', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-dedupe-'));
    try {
      const logger = new AppLogger({ logDir: tmpDir, dedupeWindowSec: 60 });
      for (let i = 0; i < 4; i++) {
        logger.logTo('system', 'warn', 'Repeated connection retry warning');
      }
      logger.fault('CP001', { severity: 'error', code: 'OverCurrentFailure', connectorId: 1, message: 'Amp limit' });
      logger.fault('CP001', { severity: 'error', code: 'OverCurrentFailure', connectorId: 1, message: 'Amp limit' });
      logger.fault('CP001', { severity: 'error', code: 'OverCurrentFailure', connectorId: 1, message: 'Amp limit' });
      await logger.flush();

      const d = todayStr();
      const sysContent = fs.readFileSync(path.join(tmpDir, 'system', `system-${d}.log`), 'utf8');
      const lines = sysContent.trim().split(/\r?\n/);
      assert.equal(lines.length, 2);
      assert.match(lines[1], /\(repeated 4 times in \d+s\)/);

      const faultContent = fs.readFileSync(path.join(tmpDir, 'chargers', 'CP001', `faults-${d}.log`), 'utf8');
      assert.match(faultContent, /status=first_seen/);
      assert.match(faultContent, /status=repeated x3/);
      assert.ok(fs.existsSync(path.join(tmpDir, 'chargers', '_faults.log')));
      assert.ok(fs.existsSync(path.join(tmpDir, 'error', `error-${d}.log`)));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rotates files at maxSizeMb, gzips rotated & stale files, and enforces retentionDays cleanup', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-rot-'));
    try {
      const logger = new AppLogger({
        logDir: tmpDir,
        maxSizeMb: 0.002, // ~2 KB rotation trigger
        compress: true,
        retentionDays: 7,
        dedupeWindowSec: 0,
      });
      for (let i = 0; i < 40; i++) {
        logger.logTo('charging', 'info', `Charging progress packet #${i} payload=${'x'.repeat(80)}`);
      }
      await logger.flush();

      const files = fs.readdirSync(path.join(tmpDir, 'charging'));
      const gzFiles = files.filter((f) => f.endsWith('.log.gz'));
      assert.ok(gzFiles.length >= 1, `Expected rotated gzip files, got: ${files.join(',')}`);
      const ungz = zlib.gunzipSync(fs.readFileSync(path.join(tmpDir, 'charging', gzFiles[0]))).toString('utf8');
      assert.match(ungz, /Charging progress packet/);

      // Create an expired 15-day-old file + a 2-day-old uncompressed file -> test retention + past-day gzip
      const sysDir = path.join(tmpDir, 'system');
      fs.mkdirSync(sysDir, { recursive: true });
      const oldFile = path.join(sysDir, 'system-2020-01-01.log.gz');
      fs.writeFileSync(oldFile, Buffer.from('stale'));
      const fifteenDaysAgo = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000);
      fs.utimesSync(oldFile, fifteenDaysAgo, fifteenDaysAgo);

      const yesterdayFile = path.join(sysDir, 'system-2026-12-20.log');
      fs.writeFileSync(yesterdayFile, 'old line\n');
      const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
      fs.utimesSync(yesterdayFile, twoDaysAgo, twoDaysAgo);

      const maint = await runLogRetentionCleanup({ logDir: tmpDir, retentionDays: 7, compress: true });
      assert.ok(maint.deleted >= 1);
      assert.ok(maint.compressed >= 1);
      assert.equal(fs.existsSync(oldFile), false);
      assert.equal(fs.existsSync(`${yesterdayFile}.gz`), true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('sanitizes charger folder names against path traversal, caps folder count, and falls back gracefully on unwritable LOG_DIR', async () => {
    assert.equal(sanitizeChargerName('../../../etc/passwd'), 'etc_passwd');
    assert.equal(sanitizeChargerName('..\\CP 001:test'), 'CP_001_test');
    assert.equal(sanitizeChargerName('..'), '_unknown');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-cap-'));
    try {
      const logger = new AppLogger({ logDir: tmpDir, maxChargerDirs: 2, dedupeWindowSec: 0 });
      logger.chargerEvent('../evil/CP01', 'connection', 'info', 'connected');
      logger.chargerEvent('CP02', 'connection', 'info', 'connected');
      logger.chargerEvent('CP03', 'connection', 'info', 'connected');
      await logger.flush();

      assert.ok(fs.existsSync(path.join(tmpDir, 'chargers', 'evil_CP01')));
      assert.ok(fs.existsSync(path.join(tmpDir, 'chargers', 'CP02')));
      assert.ok(fs.existsSync(path.join(tmpDir, 'chargers', '_overflow')));
      assert.equal(fs.existsSync(path.join(tmpDir, 'chargers', 'CP03')), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    // Blocking file as LOG_DIR triggers graceful console-only fallback without throwing
    const blockingFile = path.join(os.tmpdir(), `ev-log-block-${Date.now()}`);
    fs.writeFileSync(blockingFile, 'not-a-directory');
    try {
      const safeLogger = new AppLogger({ logDir: blockingFile });
      assert.equal(safeLogger.sink.disabled, true);
      assert.doesNotThrow(() => {
        safeLogger.info('Still works without throwing');
        safeLogger.error('Error fallback works too', new Error('boom'));
      });
      await safeLogger.flush();
    } finally {
      fs.unlinkSync(blockingFile);
    }
  });

  it('enforces per-category level overrides and bounded buffer drop-oldest-debug behavior', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-lvl-'));
    const prevOcpp = process.env.LOG_LEVEL_OCPP;
    const prevHttp = process.env.LOG_LEVEL_HTTP;
    process.env.LOG_LEVEL_OCPP = 'debug';
    process.env.LOG_LEVEL_HTTP = 'warn';
    try {
      const logger = new AppLogger({ logDir: tmpDir, minLevel: 'info', maxBuffer: 100, dedupeWindowSec: 0 });
      logger.logTo('http', 'info', 'Should be filtered by LOG_LEVEL_HTTP=warn');
      logger.logTo('system', 'debug', 'Should be filtered by default minLevel=info');
      logger.chargerEvent('CP01', 'frames', 'debug', 'Allowed by LOG_LEVEL_OCPP=debug');
      await logger.flush();

      const d = todayStr();
      assert.equal(fs.existsSync(path.join(tmpDir, 'http', `http-${d}.log`)), false);
      assert.equal(fs.existsSync(path.join(tmpDir, 'system', `system-${d}.log`)), false);
      assert.ok(fs.existsSync(path.join(tmpDir, 'chargers', 'CP01', `frames-${d}.log`)));

      // Backpressure test: flood queue > maxBuffer without await and verify debug dropped before error
      const floodLogger = new AppLogger({ logDir: tmpDir, minLevel: 'debug', maxBuffer: 100, dedupeWindowSec: 0 });
      for (let i = 0; i < 150; i++) {
        floodLogger.logTo('system', 'debug', `debug-${i}`);
      }
      floodLogger.logTo('error', 'error', 'critical-error-preserved');
      await floodLogger.flush();
      assert.ok(floodLogger.sink.droppedCount >= 40);
      const errText = fs.readFileSync(path.join(tmpDir, 'error', `error-${d}.log`), 'utf8');
      assert.match(errText, /critical-error-preserved/);
    } finally {
      if (prevOcpp === undefined) delete process.env.LOG_LEVEL_OCPP;
      else process.env.LOG_LEVEL_OCPP = prevOcpp;
      if (prevHttp === undefined) delete process.env.LOG_LEVEL_HTTP;
      else process.env.LOG_LEVEL_HTTP = prevHttp;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
