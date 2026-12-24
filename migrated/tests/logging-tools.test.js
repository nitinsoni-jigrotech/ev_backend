import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AppLogger } from '../src/common/utils/logger.js';
import { runLogsCli, todayDateStr } from '../infra/scripts/logs-cli.js';

describe('NPM log CLI inspection tools (Phase 10 Step 4)', () => {
  it('supports logs:tail, logs:charger (--faults/--frames), logs:faults --since, logs:errors grouping, logs:stats, and logs:cleanup', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-log-cli-'));
    try {
      const logger = new AppLogger({ logDir: tmpDir, dedupeWindowSec: 0, retentionDays: 1, compress: true });
      const d = todayDateStr();

      logger.logTo('charging', 'info', 'Session started BK-1');
      logger.logTo('error', 'error', 'Unhandled payment failure req 11111111-1111-1111-1111-111111111111', {
        error: new Error('Payment failure'),
      });
      logger.logTo('error', 'error', 'Unhandled payment failure req 22222222-2222-2222-2222-222222222222', {
        error: new Error('Payment failure'),
      });
      logger.logTo('error', 'error', 'DB timeout error');

      logger.chargerEvent('CP-CLI-1', 'connection', 'info', '[2026-12-24T01:00:00.000Z] Connect CP-CLI-1');
      logger.chargerEvent('CP-CLI-1', 'status', 'info', '[STATUS] connector=1 Unknown -> Available errorCode=NoError');
      logger.chargerEvent('CP-CLI-1', 'frames', 'info', '[INBOUND] Call action=StatusNotification msgId=m1');
      logger.chargerEvent('CP-CLI-1', 'commands', 'info', '[CMD] who=ADM-1 source=admin action=Reset msgId=c1 payload={} result=Accepted latency=22ms');
      logger.chargerEvent('CP-CLI-1', 'transactions', 'info', '[SESSION SUMMARY] txId=9001 booking=BK-CLI-1 charger=CP-CLI-1 endedBy="user stop"', { bookingId: 'BK-CLI-1', transactionId: '9001' });
      logger.logTo('payment', 'info', '[Booking Payment] Paid booking=BK-CLI-1 amount=₹100.00', { bookingId: 'BK-CLI-1', requestId: 'req-cli-1' });
      logger.logTo('http', 'info', 'POST /data/ev/bookings/stop status=200 latency=10.0ms userId=U1', { requestId: 'req-cli-1' });
      logger.fault('CP-CLI-1', {
        severity: 'error',
        code: 'OverCurrentFailure',
        component: 'Connector',
        connectorId: 1,
        message: 'Overcurrent tripped',
      });
      await logger.flush();

      // Add an old rotated log from 2020-01-01 to verify cleanup compression/deletion
      const oldSys = path.join(tmpDir, 'system', 'system-2020-01-01.log');
      fs.mkdirSync(path.dirname(oldSys), { recursive: true });
      fs.writeFileSync(oldSys, '[2020-01-01T00:00:00.000Z] [INFO] [system] Old boot line\n');
      const oldMs = Date.now() - 40 * 86400 * 1000;
      fs.utimesSync(oldSys, new Date(oldMs), new Date(oldMs));

      const capture = async (argv) => {
        const lines = [];
        const code = await runLogsCli(argv, {
          logDir: tmpDir,
          out: (s) => lines.push(s),
          err: (s) => lines.push(`ERR:${s}`),
        });
        return { code, output: lines.join('\n') };
      };

      const tailRes = await capture(['tail', 'charging']);
      assert.equal(tailRes.code, 0);
      assert.match(tailRes.output, /Session started BK-1/);

      const chargerFaultRes = await capture(['charger', '../../CP-CLI-1', '--date', d, '--faults']);
      assert.equal(chargerFaultRes.code, 0);
      assert.match(chargerFaultRes.output, /OverCurrentFailure/);
      assert.ok(!chargerFaultRes.output.includes('Call action=StatusNotification'));

      const chargerFrameRes = await capture(['charger', 'CP-CLI-1', '--frames']);
      assert.equal(chargerFrameRes.code, 0);
      assert.match(chargerFrameRes.output, /Call action=StatusNotification/);

      const chargerStatusRes = await capture(['charger', 'CP-CLI-1', '--status']);
      assert.equal(chargerStatusRes.code, 0);
      assert.match(chargerStatusRes.output, /Unknown -> Available/);

      const timelineRes = await capture(['charger', 'CP-CLI-1', '--timeline', '--date', d]);
      assert.equal(timelineRes.code, 0);
      assert.match(timelineRes.output, /Charger Timeline \(CP-CLI-1/);
      assert.match(timelineRes.output, /\[connection\]/);
      assert.match(timelineRes.output, /\[status\]/);
      assert.match(timelineRes.output, /\[faults\]/);
      assert.match(timelineRes.output, /\[commands\]/);
      assert.match(timelineRes.output, /\[transactions\]/);

      const traceRes = await capture(['trace', 'BK-CLI-1']);
      assert.equal(traceRes.code, 0);
      assert.match(traceRes.output, /Trace: BK-CLI-1/);
      assert.match(traceRes.output, /Paid booking=BK-CLI-1/);
      assert.match(traceRes.output, /\[SESSION SUMMARY\] txId=9001 booking=BK-CLI-1/);
      assert.match(traceRes.output, /POST \/data\/ev\/bookings\/stop/);

      const faultsRes = await capture(['faults', '--since', '24h']);
      assert.equal(faultsRes.code, 0);
      assert.match(faultsRes.output, /OverCurrentFailure/);

      const errorsRes = await capture(['errors', '--since', '1h']);
      assert.equal(errorsRes.code, 0);
      assert.match(errorsRes.output, /2\s+\|.*\| Unhandled payment failure req <uuid>/);
      assert.match(errorsRes.output, /1\s+\|.*\| DB timeout error/);

      const statsRes = await capture(['stats']);
      assert.equal(statsRes.code, 0);
      assert.match(statsRes.output, /CATEGORY\s+\| FILES \|/);
      assert.match(statsRes.output, /chargers/);
      assert.match(statsRes.output, /Charger Log Sizes/);
      assert.match(statsRes.output, /CP-CLI-1/);

      const cleanupRes = await capture(['cleanup']);
      assert.equal(cleanupRes.code, 0);
      assert.match(cleanupRes.output, /deleted=1/);
      assert.equal(fs.existsSync(oldSys), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
