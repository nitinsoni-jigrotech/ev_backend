import { formatLogTimestamp, getRootLogger } from './logger.js';

export function isSafeTestMode(env = process.env) {
  return String(env?.SAFE_TEST_MODE || '').toLowerCase() === 'true';
}

export function maskPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '***';
  if (digits.length <= 4) return '****';
  return `${digits.slice(0, 2)}${'*'.repeat(Math.max(2, digits.length - 4))}${digits.slice(-2)}`;
}

export function maskEmail(raw) {
  const s = String(raw || '').trim();
  const at = s.indexOf('@');
  if (at <= 0) return '***';
  const local = s.slice(0, at);
  const domain = s.slice(at + 1);
  return `${local[0]}***@${domain}`;
}

export function maskToken(raw) {
  const s = String(raw || '').trim();
  if (!s) return '***';
  if (s.length <= 8) return `${s.slice(0, 2)}***`;
  return `${s.slice(0, 4)}...${s.slice(-4)}`;
}

export function logSafeMode(action, target, detail = '', logger = console) {
  const suffix = detail ? ` (${detail})` : '';
  const msg = `[SAFE_MODE] would send ${action} to ${target}${suffix}`;
  const formattedConsoleLine = `[${formatLogTimestamp()}] [INFO] [integrations] ${msg}`;
  if (typeof logger?.logTo === 'function') {
    logger.logTo('integrations', 'info', msg, {}, { skipConsole: true });
    console.info(formattedConsoleLine);
  } else {
    if (typeof logger?.info === 'function' && logger !== console) {
      logger.info(formattedConsoleLine);
    } else {
      console.info(formattedConsoleLine);
    }
    try {
      getRootLogger().logTo('integrations', 'info', msg, {}, { skipConsole: true });
    } catch {
      // ignore if root logger uninitialized in standalone script
    }
  }
  return msg;
}
