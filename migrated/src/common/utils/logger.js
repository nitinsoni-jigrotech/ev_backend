import fs from 'node:fs';
import path from 'node:path';
import { getBrandConfig } from '../config/brandConfig.js';

const LEVELS = {
  silly: 0,
  trace: 1,
  debug: 2,
  info: 3,
  warn: 4,
  error: 5,
  fatal: 6,
};

const LEVEL_NAMES = ['SILLY', 'TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL'];

function formatArg(val) {
  if (val instanceof Error) {
    return JSON.stringify({ message: val.message, stack: val.stack }, null, 2);
  }
  return typeof val === 'object' && val !== null ? JSON.stringify(val, null, 2) : String(val);
}

function classifyLog(loggerName, logArgs) {
  const combined = `${loggerName} ${logArgs}`.toLowerCase();
  const isRawChargerLog =
    combined.includes('raw inbound') ||
    combined.includes('raw outbound') ||
    combined.includes('charger response received') ||
    combined.includes('charger response error') ||
    combined.includes('client websocket connected') ||
    combined.includes('ocpp command outbound');

  if (isRawChargerLog) return { subDir: 'charger-logs', prefix: 'charger-log' };

  const isPaymentLog =
    combined.includes('payment') ||
    combined.includes('payu') ||
    combined.includes('jigropay') ||
    combined.includes('topup') ||
    combined.includes('wallettopup') ||
    combined.includes('webhook') ||
    combined.includes('payout');

  if (isPaymentLog) return { subDir: 'payment', prefix: 'payment' };

  const isChargingLog =
    combined.includes('transaction') ||
    combined.includes('metervalue') ||
    combined.includes('charging') ||
    combined.includes('statusnotification') ||
    combined.includes('bootnotification') ||
    combined.includes('authorize') ||
    combined.includes('session_start') ||
    combined.includes('session_update') ||
    combined.includes('session_end') ||
    combined.includes('live-sessions') ||
    combined.includes('costcalculator') ||
    combined.includes('costnotifier') ||
    combined.includes('smartcharging') ||
    combined.includes('evdriver') ||
    combined.includes('ocpp');

  if (isChargingLog) return { subDir: 'charging', prefix: 'charging' };

  return { subDir: 'system', prefix: 'system' };
}

export class AppLogger {
  constructor(options = {}) {
    this.name = options.name || getBrandConfig().loggerName;
    const rawMin = options.minLevel ?? 3;
    this.minLevel = rawMin < 3 ? 3 : rawMin;
    this.type = options.type || (process.env.DEPLOYMENT_TARGET === 'cloud' ? 'json' : 'pretty');
    this.logDir = options.logDir || path.resolve(process.cwd(), 'logs');
    this.enableFileTransport = options.enableFileTransport !== false;

    if (this.enableFileTransport) {
      for (const sub of ['charging', 'charger-logs', 'system', 'payment']) {
        const dir = path.join(this.logDir, sub);
        try {
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        } catch {
          // ignore mkdir permission errors
        }
      }
    }
  }

  getSubLogger(opts = {}) {
    return new AppLogger({
      name: opts.name || this.name,
      minLevel: this.minLevel,
      type: this.type,
      logDir: this.logDir,
      enableFileTransport: this.enableFileTransport,
    });
  }

  _log(levelNum, args) {
    if (levelNum < this.minLevel) return;
    const now = new Date();
    const levelName = LEVEL_NAMES[levelNum] || 'LOG';
    const logArgs = args.map(formatArg).join(' ');
    const timestamp = now.toLocaleString();
    const readableLog = `[${timestamp}] [${levelName}] [${this.name}] ${logArgs}\n`;

    if (this.type === 'json') {
      const payload = JSON.stringify({
        time: now.toISOString(),
        level: levelName,
        logger: this.name,
        message: logArgs,
      });
      if (levelNum >= LEVELS.error) console.error(payload);
      else console.log(payload);
    } else {
      if (levelNum >= LEVELS.error) console.error(readableLog.trimEnd());
      else if (levelNum === LEVELS.warn) console.warn(readableLog.trimEnd());
      else console.log(readableLog.trimEnd());
    }

    if (this.enableFileTransport) {
      try {
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const fileDate = `${year}-${month}-${day}`;
        const { subDir, prefix } = classifyLog(this.name, logArgs);
        const targetDir = path.join(this.logDir, subDir);
        if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
        fs.appendFileSync(path.join(targetDir, `${prefix}-${fileDate}.log`), readableLog);
      } catch {
        // non-fatal file transport error
      }
    }
  }

  silly(...args) { this._log(LEVELS.silly, args); }
  trace(...args) { this._log(LEVELS.trace, args); }
  debug(...args) { this._log(LEVELS.debug, args); }
  info(...args) { this._log(LEVELS.info, args); }
  warn(...args) { this._log(LEVELS.warn, args); }
  error(...args) { this._log(LEVELS.error, args); }
  fatal(...args) { this._log(LEVELS.fatal, args); }
}

export function createLogger(config = {}) {
  return new AppLogger({
    name: config.name || getBrandConfig().loggerName,
    minLevel: config.logLevel ?? 3,
    type: process.env.DEPLOYMENT_TARGET === 'cloud' ? 'json' : 'pretty',
    logDir: config.logDir || path.resolve(process.cwd(), 'logs'),
    enableFileTransport: config.enableFileTransport !== false,
  });
}
