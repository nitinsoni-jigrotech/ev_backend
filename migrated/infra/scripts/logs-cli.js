import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import 'dotenv/config';
import { LOG_CATEGORIES, runLogRetentionCleanup, sanitizeChargerName } from '../../src/common/utils/logger.js';

export function todayDateStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDurationMs(raw, defaultMs = 24 * 3600 * 1000) {
  if (!raw) return defaultMs;
  const m = String(raw).trim().match(/^(\d+(?:\.\d+)?)\s*(s|m|h|d)?$/i);
  if (!m) return defaultMs;
  const num = Number(m[1]);
  const unit = (m[2] || 'h').toLowerCase();
  const mult = unit === 's' ? 1000 : unit === 'm' ? 60_000 : unit === 'd' ? 86_400_000 : 3_600_000;
  return Math.max(1000, Math.round(num * mult));
}

function readLogText(filePath) {
  if (!fs.existsSync(filePath)) return '';
  if (filePath.endsWith('.gz')) {
    return zlib.gunzipSync(fs.readFileSync(filePath)).toString('utf8');
  }
  return fs.readFileSync(filePath, 'utf8');
}

function extractTimestampMs(line) {
  if (!line) return null;
  if (line.startsWith('{')) {
    try {
      const obj = JSON.parse(line);
      if (obj?.time) {
        const ms = Date.parse(obj.time);
        return Number.isNaN(ms) ? null : ms;
      }
    } catch {
      // ignore non-json
    }
  }
  const m = line.match(/^\[(\d{4}-\d{2}-\d{2}T[\d:.]+Z)\]/);
  if (m) {
    const ms = Date.parse(m[1]);
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

function extractNormalizedMessage(line) {
  let msg = line;
  if (line.startsWith('{')) {
    try {
      const obj = JSON.parse(line);
      msg = String(obj.message || obj.msg || line);
    } catch {
      msg = line;
    }
  } else {
    msg = line
      .replace(/^\[\d{4}-\d{2}-\d{2}T[\d:.]+Z\]\s*/, '')
      .replace(/^\[(?:INFO|WARN|ERROR|DEBUG|FATAL)\]\s*\[[^\]]+\]\s*/i, '')
      .replace(/^\[(?:req|corr|userId|stationId|chargerId|bookingId|txId)=[^\]]+\]\s*/g, '');
  }
  return msg
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/\b\d+(?:\.\d+)?ms\b/g, '<ms>')
    .replace(/\b\d{4}-\d{2}-\d{2}T[\d:.]+Z\b/g, '<ts>')
    .replace(/\b(?:INV|WTX|PAY|BK|txnid|msg)-?[A-Za-z0-9_-]{4,}\b/g, '<id>')
    .trim();
}

function listFilesRecursive(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) listFilesRecursive(full, out);
    else if (ent.isFile()) out.push(full);
  }
  return out;
}

function parseFlags(args) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') continue;
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 0) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const key = a.slice(2);
        const next = args[i + 1];
        if (next && !next.startsWith('-')) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else if (a === '-f') {
      flags.follow = true;
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function handleTail(logDir, positional, flags, io) {
  const rawCategory = String(positional[0] || 'system').trim();
  const category = sanitizeChargerName(rawCategory);
  if (!LOG_CATEGORIES.includes(rawCategory) && rawCategory !== 'charger-logs') {
    io.err(`Unknown category "${rawCategory}". Valid categories: ${LOG_CATEGORIES.join(', ')}`);
    return 1;
  }
  const dateStr = typeof flags.date === 'string' ? flags.date : todayDateStr();
  const lineLimit = Math.max(1, Number(flags.lines || 100));
  const prefix = category === 'charger-logs' ? 'charger-log' : category;
  const candidate = path.join(logDir, rawCategory, `${prefix}-${dateStr}.log`);
  const target = fs.existsSync(candidate)
    ? candidate
    : listFilesRecursive(path.join(logDir, rawCategory))
        .filter((f) => f.endsWith('.log'))
        .sort()
        .pop();

  if (!target || !fs.existsSync(target)) {
    io.out(`[logs:tail] No log file found for category="${rawCategory}" date=${dateStr} in ${logDir}`);
    return 0;
  }

  const lines = readLogText(target).split(/\r?\n/).filter(Boolean);
  const tailLines = lines.slice(-lineLimit);
  for (const line of tailLines) io.out(line);

  if (flags.follow) {
    let offset = fs.statSync(target).size;
    const watcher = fs.watch(target, () => {
      try {
        const size = fs.statSync(target).size;
        if (size <= offset) return;
        const fd = fs.openSync(target, 'r');
        const buf = Buffer.alloc(size - offset);
        fs.readSync(fd, buf, 0, buf.length, offset);
        fs.closeSync(fd);
        offset = size;
        for (const l of buf.toString('utf8').split(/\r?\n/).filter(Boolean)) io.out(l);
      } catch {
        // ignore rotation race
      }
    });
    process.once('SIGINT', () => watcher.close());
  }
  return 0;
}

function handleCharger(logDir, positional, flags, io) {
  const rawName = positional[0];
  if (!rawName) {
    io.err('Usage: npm run logs:charger -- <ocppConnectionName> [--date YYYY-MM-DD] [--faults] [--frames] [--status] [--timeline] [--summary]');
    return 1;
  }
  const safeName = sanitizeChargerName(rawName);
  const dateStr = typeof flags.date === 'string' ? flags.date : todayDateStr();
  const chargerDir = path.join(logDir, 'chargers', safeName);
  if (!fs.existsSync(chargerDir)) {
    io.out(`[logs:charger] No directory found for charger="${safeName}" at ${chargerDir}`);
    return 0;
  }

  if (flags.summary) {
    const summaryFile = path.join(chargerDir, 'summary.json');
    let summary = null;
    if (fs.existsSync(summaryFile)) {
      try {
        summary = JSON.parse(fs.readFileSync(summaryFile, 'utf8'));
      } catch {
        summary = null;
      }
    }
    io.out(`=== Charger Summary: ${safeName} ===`);
    if (summary) {
      io.out(`chargerId=${summary.chargerId || safeName} online=${summary.online ?? 'unknown'} protocol=${summary.protocol || 'unknown'} tenant=${summary.tenantId ?? 'unknown'}`);
      io.out(`lastSeen=${summary.lastSeenAt || 'never'} lastConnected=${summary.lastConnectedAt || 'never'} lastDisconnected=${summary.lastDisconnectedAt || 'never'} reconnects1h=${summary.reconnects1h ?? 0}`);
      io.out(`lastHeartbeat=${summary.lastHeartbeatAt || 'never'} heartbeatCount=${summary.heartbeatCount ?? 0} lastMsg=${summary.lastMessageAction || 'none'}@${summary.lastMessageAt || 'never'}`);
      io.out(`vendor=${summary.vendor || 'unknown'} model=${summary.model || 'unknown'} serial=${summary.serial || 'unknown'} fw=${summary.firmware || 'unknown'} bootReason=${summary.bootReason || 'unknown'}`);
      if (summary.lastDisconnectReason) {
        io.out(`lastDisconnectReason=${summary.lastDisconnectReason}`);
      }
      const conns = summary.connectors && typeof summary.connectors === 'object' ? Object.entries(summary.connectors) : [];
      if (conns.length > 0) {
        io.out('Connectors:');
        for (const [cid, cinfo] of conns.sort((a, b) => Number(a[0]) - Number(b[0]))) {
          io.out(`  connector=${cid} status=${cinfo.status || 'Unknown'} prev=${cinfo.previousStatus || 'Unknown'} errorCode=${cinfo.errorCode || 'NoError'} updatedAt=${cinfo.updatedAt || ''}`);
        }
      }
    } else {
      io.out(`chargerId=${safeName} (no persisted summary.json yet)`);
    }
    return 0;
  }

  if (flags.timeline) {
    const timelineStreams = ['connection', 'status', 'faults', 'commands', 'transactions'];
    const entries = [];
    for (const stream of timelineStreams) {
      const plain = path.join(chargerDir, `${stream}-${dateStr}.log`);
      const gz = `${plain}.gz`;
      const file = fs.existsSync(plain) ? plain : (fs.existsSync(gz) ? gz : null);
      if (!file) continue;
      for (const line of readLogText(file).split(/\r?\n/).filter(Boolean)) {
        const ts = extractTimestampMs(line) ?? 0;
        entries.push({ ts, stream, line });
      }
    }
    entries.sort((a, b) => a.ts - b.ts);
    if (entries.length === 0) {
      io.out(`[logs:charger] No timeline entries for charger="${safeName}" date=${dateStr}`);
      return 0;
    }
    io.out(`=== Charger Timeline (${safeName} @ ${dateStr}) ===`);
    for (const ent of entries) {
      io.out(`[${ent.stream}] ${ent.line}`);
    }
    return 0;
  }

  const explicitStreams = [];
  if (flags.faults) explicitStreams.push('faults');
  if (flags.frames) explicitStreams.push('frames');
  if (flags.status) explicitStreams.push('status');
  if (flags.commands) explicitStreams.push('commands');
  if (flags.transactions) explicitStreams.push('transactions');
  if (flags.connection) explicitStreams.push('connection');

  const streams = explicitStreams.length > 0
    ? explicitStreams
    : ['connection', 'status', 'faults', 'commands', 'transactions', 'frames'];

  let printed = 0;
  for (const stream of streams) {
    const plain = path.join(chargerDir, `${stream}-${dateStr}.log`);
    const gz = `${plain}.gz`;
    const file = fs.existsSync(plain) ? plain : (fs.existsSync(gz) ? gz : null);
    if (!file) continue;
    const text = readLogText(file).trimEnd();
    if (!text) continue;
    io.out(`=== ${safeName}/${path.basename(file)} ===`);
    io.out(text);
    printed += 1;
  }
  if (printed === 0) {
    io.out(`[logs:charger] No entries for charger="${safeName}" date=${dateStr} streams=[${streams.join(',')}]`);
  }
  return 0;
}

function handleFaults(logDir, flags, io) {
  const sinceMs = parseDurationMs(typeof flags.since === 'string' ? flags.since : '24h', 24 * 3600 * 1000);
  const cutoffMs = Date.now() - sinceMs;
  const combinedFile = path.join(logDir, 'chargers', '_faults.log');
  let lines = [];
  if (fs.existsSync(combinedFile)) {
    lines = readLogText(combinedFile).split(/\r?\n/).filter(Boolean);
  } else {
    const files = listFilesRecursive(path.join(logDir, 'chargers')).filter((f) => path.basename(f).startsWith('faults-'));
    for (const f of files.sort()) {
      lines.push(...readLogText(f).split(/\r?\n/).filter(Boolean));
    }
  }
  const matched = lines.filter((line) => {
    const ts = extractTimestampMs(line);
    return ts === null || ts >= cutoffMs;
  });
  if (matched.length === 0) {
    io.out(`[logs:faults] 0 faults in last ${typeof flags.since === 'string' ? flags.since : '24h'}`);
    return 0;
  }
  for (const line of matched) io.out(line);
  return 0;
}

function handleErrors(logDir, flags, io) {
  const sinceMs = parseDurationMs(typeof flags.since === 'string' ? flags.since : '1h', 3600 * 1000);
  const cutoffMs = Date.now() - sinceMs;
  const errorDir = path.join(logDir, 'error');
  const files = listFilesRecursive(errorDir).filter((f) => f.includes('.log'));
  const groups = new Map();

  for (const file of files.sort()) {
    const rawLines = readLogText(file).split(/\r?\n/);
    for (const line of rawLines) {
      if (!line.trim()) continue;
      const ts = extractTimestampMs(line);
      if (ts === null) continue; // skip stack trace continuation lines from grouping
      if (ts < cutoffMs) continue;
      const key = extractNormalizedMessage(line);
      const prev = groups.get(key) || { count: 0, lastTs: 0, sample: key };
      prev.count += 1;
      if (ts > prev.lastTs) prev.lastTs = ts;
      groups.set(key, prev);
    }
  }

  const sorted = [...groups.values()].sort((a, b) => b.count - a.count);
  if (sorted.length === 0) {
    io.out(`[logs:errors] 0 errors in last ${typeof flags.since === 'string' ? flags.since : '1h'}`);
    return 0;
  }
  io.out(`COUNT | LAST_SEEN                | MESSAGE`);
  for (const item of sorted) {
    const iso = new Date(item.lastTs).toISOString();
    io.out(`${String(item.count).padStart(5)} | ${iso} | ${item.sample}`);
  }
  return 0;
}

async function handleCleanup(logDir, io) {
  const res = await runLogRetentionCleanup({ logDir });
  io.out(`[logs:cleanup] logDir=${logDir} compressed=${res.compressed} deleted=${res.deleted}`);
  return 0;
}

function handleStats(logDir, io) {
  const allFiles = listFilesRecursive(logDir);
  const byCategory = new Map();
  const byCharger = new Map();
  const lineFreq = new Map();

  for (const file of allFiles) {
    const rel = path.relative(logDir, file);
    const parts = rel.split(path.sep);
    const cat = parts[0] || 'root';
    const bytes = fs.statSync(file).size;
    const catRec = byCategory.get(cat) || { files: 0, bytes: 0, lines: 0 };
    catRec.files += 1;
    catRec.bytes += bytes;

    if (cat === 'chargers' && parts.length >= 3) {
      const ch = parts[1];
      const chRec = byCharger.get(ch) || { files: 0, bytes: 0 };
      chRec.files += 1;
      chRec.bytes += bytes;
      byCharger.set(ch, chRec);
    }

    if (file.endsWith('.log')) {
      const lines = readLogText(file).split(/\r?\n/).filter(Boolean);
      catRec.lines += lines.length;
      for (const line of lines) {
        if (!line.startsWith('[') && !line.startsWith('{')) continue;
        const norm = extractNormalizedMessage(line);
        lineFreq.set(norm, (lineFreq.get(norm) || 0) + 1);
      }
    }
    byCategory.set(cat, catRec);
  }

  io.out(`=== Log Directory Stats: ${logDir} ===`);
  io.out('CATEGORY       | FILES |    LINES | SIZE');
  for (const [cat, rec] of [...byCategory.entries()].sort((a, b) => b[1].bytes - a[1].bytes)) {
    const kb = (rec.bytes / 1024).toFixed(1);
    io.out(`${cat.padEnd(14)} | ${String(rec.files).padStart(5)} | ${String(rec.lines).padStart(8)} | ${kb} KB`);
  }

  if (byCharger.size > 0) {
    io.out('\n--- Charger Log Sizes ---');
    let totalChargerBytes = 0;
    for (const [, rec] of byCharger.entries()) totalChargerBytes += rec.bytes;
    io.out(`Total Chargers: ${byCharger.size} | Total Size: ${(totalChargerBytes / 1024).toFixed(1)} KB`);
    for (const [ch, rec] of [...byCharger.entries()].sort((a, b) => b[1].bytes - a[1].bytes)) {
      io.out(`${ch.padEnd(20)} files=${rec.files} size=${(rec.bytes / 1024).toFixed(1)} KB`);
    }
  }

  const topNoisy = [...lineFreq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  if (topNoisy.length > 0) {
    io.out('\n--- Top Frequent Log Patterns ---');
    for (const [msg, count] of topNoisy) {
      io.out(`${String(count).padStart(5)}x | ${msg.slice(0, 140)}`);
    }
  }
  return 0;
}

function handleTrace(logDir, positional, io) {
  const id = String(positional[0] || '').trim();
  if (!id) {
    io.err('Usage: npm run logs:trace -- <bookingId|transactionId|txnid|requestId>');
    return 1;
  }
  const allFiles = listFilesRecursive(logDir).filter(
    (f) => f.endsWith('.log') || f.endsWith('.log.gz'),
  );
  const directMatches = [];
  const relatedReqIds = new Set();

  for (const file of allFiles) {
    const rel = path.relative(logDir, file).replace(/\\/g, '/');
    const lines = readLogText(file).split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) continue;
      if (line.includes(id)) {
        const ts = extractTimestampMs(line) ?? 0;
        directMatches.push({ ts, rel, line });
        const reqMatch = line.match(/\breq=([0-9a-f-]{8,}|[^\s\]]+)/i) || line.match(/"reqId":"([^"]+)"/);
        if (reqMatch?.[1]) relatedReqIds.add(reqMatch[1]);
      }
    }
  }

  // Pull HTTP/error/audit lines that share the exact correlated requestId(s)
  const seen = new Set(directMatches.map((m) => `${m.rel}|${m.line}`));
  if (relatedReqIds.size > 0) {
    for (const file of allFiles) {
      const rel = path.relative(logDir, file).replace(/\\/g, '/');
      const lines = readLogText(file).split(/\r?\n/);
      for (const line of lines) {
        if (!line.trim()) continue;
        for (const rid of relatedReqIds) {
          if (line.includes(`req=${rid}`) || line.includes(`"reqId":"${rid}"`)) {
            const key = `${rel}|${line}`;
            if (!seen.has(key)) {
              seen.add(key);
              directMatches.push({ ts: extractTimestampMs(line) ?? 0, rel, line });
            }
            break;
          }
        }
      }
    }
  }

  directMatches.sort((a, b) => a.ts - b.ts);
  if (directMatches.length === 0) {
    io.out(`[logs:trace] No entries found matching "${id}" in ${logDir}`);
    return 0;
  }
  io.out(`=== Trace: ${id} (${directMatches.length} lines across categories) ===`);
  for (const m of directMatches) {
    io.out(`[${m.rel}] ${m.line}`);
  }
  return 0;
}

export async function runLogsCli(argv = process.argv.slice(2), opts = {}) {
  const cmd = String(argv[0] || '').toLowerCase();
  const { positional, flags } = parseFlags(argv.slice(1));
  const logDir = opts.logDir || process.env.LOG_DIR || path.resolve(process.cwd(), 'logs');
  const io = {
    out: opts.out || ((s) => console.log(s)),
    err: opts.err || ((s) => console.error(s)),
  };

  switch (cmd) {
    case 'tail':
      return handleTail(logDir, positional, flags, io);
    case 'charger':
      return handleCharger(logDir, positional, flags, io);
    case 'trace':
      return handleTrace(logDir, positional, io);
    case 'faults':
      return handleFaults(logDir, flags, io);
    case 'errors':
      return handleErrors(logDir, flags, io);
    case 'cleanup':
      return handleCleanup(logDir, io);
    case 'stats':
      return handleStats(logDir, io);
    default:
      io.err('Usage: node infra/scripts/logs-cli.js <tail|charger|trace|faults|errors|cleanup|stats> [args]');
      return 1;
  }
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  runLogsCli(process.argv.slice(2))
    .then((code) => {
      if (code && !process.argv.includes('--follow') && !process.argv.includes('-f')) {
        process.exitCode = code;
      }
    })
    .catch((err) => {
      console.error(err?.message || err);
      process.exitCode = 1;
    });
}
