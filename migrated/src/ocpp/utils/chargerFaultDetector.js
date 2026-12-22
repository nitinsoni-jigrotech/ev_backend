import { emitDomainLog, getLogContext, getRootLogger } from '../../common/utils/logger.js';

const heartbeatStats = new Map();
const bootHistoryByCharger = new Map();
const meterStateBySession = new Map();
const pendingCommands = new Map();

function resolveActiveLogger(logger) {
  if (logger && typeof logger.chargerEvent === 'function' && typeof logger.fault === 'function') {
    return logger;
  }
  return getRootLogger();
}

export function emitChargerStream(logger, chargerId, stream, level, message, meta = {}) {
  const id = chargerId || '_unassigned';
  if (logger && typeof logger.chargerEvent === 'function') {
    logger.chargerEvent(id, stream, level, message, meta);
    return;
  }
  if (logger && typeof logger[level] === 'function' && stream !== 'frames') {
    logger[level](`[chargerId=${id}] ${message}`);
    return;
  }
  getRootLogger().chargerEvent(id, stream, level, message, meta);
}

export function reportChargerFault(logger, chargerId, faultSpec = {}) {
  const id = chargerId || '_unassigned';
  if (logger && typeof logger.fault === 'function') {
    logger.fault(id, faultSpec);
    return;
  }
  if (logger && typeof logger.warn === 'function') {
    logger.warn(`[FAULT] charger=${id} code=${faultSpec.code || 'FAULT'} ${faultSpec.message || ''}`);
    return;
  }
  getRootLogger().fault(id, faultSpec);
}

export function trackHeartbeatCount(logger, chargerId) {
  const id = String(chargerId || '_unassigned');
  const now = Date.now();
  let entry = heartbeatStats.get(id);
  if (!entry) {
    entry = { count: 0, firstAt: now, lastAt: now };
    heartbeatStats.set(id, entry);
  }
  entry.count += 1;
  entry.lastAt = now;
  // Debug-only if explicitly requested; default info stays completely silent per heartbeat
  const active = resolveActiveLogger(logger);
  if (active && typeof active.debug === 'function' && String(process.env.LOG_LEVEL || '').toLowerCase() === 'debug') {
    emitChargerStream(active, id, 'connection', 'debug', `Heartbeat count=${entry.count}`);
  }
  return entry.count;
}

export function getHeartbeatStats(chargerId) {
  if (chargerId) return heartbeatStats.get(String(chargerId))?.count || 0;
  return Object.fromEntries([...heartbeatStats.entries()].map(([k, v]) => [k, v.count]));
}

export function trackPongTimeout(logger, chargerId, pingIntervalSec = 0) {
  const id = String(chargerId || '_unassigned');
  emitChargerStream(
    logger,
    id,
    'connection',
    'warn',
    `Ping/pong timeout for ${id} (no pong within ${pingIntervalSec}s); terminating websocket`,
  );
  reportChargerFault(logger, id, {
    severity: 'error',
    code: 'PING_PONG_TIMEOUT',
    component: 'Websocket',
    message: `Charger ${id} missed pong within ${pingIntervalSec}s; connection terminated`,
  });
}

export function trackBootLoop(logger, chargerId, protocol, info = {}) {
  const id = String(chargerId || '_unassigned');
  const now = Date.now();
  const windowSec = Math.max(10, Number(process.env.LOG_BOOT_LOOP_WINDOW_SEC || 300));
  const threshold = Math.max(2, Number(process.env.LOG_BOOT_LOOP_THRESHOLD || 3));
  const cutoff = now - windowSec * 1000;

  let hist = bootHistoryByCharger.get(id) || [];
  hist = hist.filter((ts) => ts >= cutoff);
  hist.push(now);
  bootHistoryByCharger.set(id, hist);

  emitChargerStream(
    logger,
    id,
    'connection',
    'info',
    `BootNotification protocol=${protocol || 'unknown'} status=${info.status || 'Accepted'} vendor=${info.vendor || ''} model=${info.model || ''} fw=${info.firmware || ''}`,
  );

  if (hist.length >= threshold) {
    reportChargerFault(logger, id, {
      severity: 'warn',
      code: 'BOOT_LOOP',
      component: 'ChargingStation',
      message: `Repeated BootNotification detected (${hist.length} boots within ${windowSec}s — possible reboot loop)`,
    });
  }
}

export function checkStatusNotificationFault(logger, chargerId, connectorId, { status, errorCode, info, vendorErrorCode } = {}) {
  const id = String(chargerId || '_unassigned');
  const errCode = String(errorCode || '').trim();
  const st = String(status || '').trim();
  const stLower = st.toLowerCase();
  const hasErrorCode = Boolean(errCode) && errCode.toLowerCase() !== 'noerror';
  const isFaultStatus = stLower === 'faulted' || stLower === 'unavailable';
  if (!hasErrorCode && !isFaultStatus) return false;

  const severity = stLower === 'faulted' || hasErrorCode ? 'error' : 'warn';
  const code = hasErrorCode ? errCode : st;
  const details = [
    `status=${st || 'unknown'}`,
    hasErrorCode ? `errorCode=${errCode}` : '',
    info ? `info=${info}` : '',
    vendorErrorCode ? `vendorCode=${vendorErrorCode}` : '',
  ].filter(Boolean).join(' ');

  reportChargerFault(logger, id, {
    severity,
    code,
    component: 'Connector',
    connectorId: connectorId ?? null,
    message: details,
  });
  return true;
}

export function checkNotifyEventFault(logger, chargerId, event = {}) {
  const id = String(chargerId || '_unassigned');
  if (event.cleared) return false;
  const trigger = String(event.trigger || '');
  const compName = event.component?.name || 'EVSE';
  const varName = event.variable?.name || '';
  const valStr = String(event.actualValue ?? '');
  const sevNum = event.severity != null ? Number(event.severity) : null;
  const textToCheck = `${compName} ${varName} ${valStr} ${event.techInfo || ''}`;
  const isFaulty =
    trigger === 'Alerting' ||
    (sevNum !== null && !Number.isNaN(sevNum) && sevNum <= 5) ||
    /fault|alarm|error|overcurrent|overvoltage|undervoltage|overtemp|ground|emergency|failure/i.test(textToCheck);

  if (!isFaulty) return false;

  reportChargerFault(logger, id, {
    severity: sevNum !== null && sevNum <= 3 ? 'error' : 'warn',
    code: varName || 'NOTIFY_EVENT_ALARM',
    component: compName,
    connectorId: event.component?.evse?.connectorId ?? event.component?.evse?.id ?? null,
    message: `NotifyEvent trigger=${trigger || 'unknown'} value=${valStr}${event.techInfo ? ` techInfo=${event.techInfo}` : ''}`,
  });
  return true;
}

export function checkSecurityEventFault(logger, chargerId, payload = {}) {
  const id = String(chargerId || '_unassigned');
  const eventType = String(payload.type || 'SecurityEvent');
  const isError = /tamper|invalid|failed|breach|attack|exhaust|shutdown|reset/i.test(eventType);
  reportChargerFault(logger, id, {
    severity: isError ? 'error' : 'warn',
    code: `SECURITY_${eventType}`,
    component: 'SecurityCtrlr',
    message: `${eventType}${payload.techInfo ? ` (${payload.techInfo})` : ''}`,
  });
}

export function trackMeterAnomaly(logger, chargerId, { transactionId, connectorId, kwhValue } = {}) {
  const id = String(chargerId || '_unassigned');
  const val = Number(kwhValue);
  if (!Number.isFinite(val)) return null;

  if (val < 0) {
    reportChargerFault(logger, id, {
      severity: 'error',
      code: 'METER_NEGATIVE',
      component: 'Meter',
      connectorId: connectorId ?? null,
      message: `Negative meter reading ${val} kWh on tx=${transactionId || 'unknown'}`,
    });
    return 'METER_NEGATIVE';
  }

  const key = `${id}|${transactionId || 'tx'}|${connectorId ?? 0}`;
  const prev = meterStateBySession.get(key);
  const jumpThresholdKwh = Number(process.env.LOG_METER_JUMP_KWH || 50);
  const stuckCountThreshold = Math.max(3, Number(process.env.LOG_METER_STUCK_COUNT || 5));

  let anomaly = null;
  if (!prev) {
    meterStateBySession.set(key, { lastKwh: val, sameCount: 1, lastAt: Date.now() });
    if (meterStateBySession.size > 5000) {
      const oldestKey = meterStateBySession.keys().next().value;
      meterStateBySession.delete(oldestKey);
    }
    return null;
  }

  if (val < prev.lastKwh - 0.01) {
    anomaly = 'METER_RESET';
    reportChargerFault(logger, id, {
      severity: 'error',
      code: 'METER_RESET',
      component: 'Meter',
      connectorId: connectorId ?? null,
      message: `Meter value dropped tx=${transactionId || 'unknown'}: ${prev.lastKwh.toFixed(3)} -> ${val.toFixed(3)} kWh`,
    });
  } else if (val - prev.lastKwh > jumpThresholdKwh) {
    anomaly = 'METER_JUMP';
    reportChargerFault(logger, id, {
      severity: 'error',
      code: 'METER_JUMP',
      component: 'Meter',
      connectorId: connectorId ?? null,
      message: `Abnormal meter jump +${(val - prev.lastKwh).toFixed(3)} kWh in single update on tx=${transactionId || 'unknown'}`,
    });
  }

  if (Math.abs(val - prev.lastKwh) < 0.0001 && val > 0) {
    prev.sameCount += 1;
    if (prev.sameCount === stuckCountThreshold) {
      anomaly = 'METER_STUCK';
      reportChargerFault(logger, id, {
        severity: 'warn',
        code: 'METER_STUCK',
        component: 'Meter',
        connectorId: connectorId ?? null,
        message: `Meter value stuck at ${val.toFixed(3)} kWh for ${prev.sameCount} consecutive updates on tx=${transactionId || 'unknown'}`,
      });
    }
  } else {
    prev.sameCount = 1;
  }

  prev.lastKwh = val;
  prev.lastAt = Date.now();
  return anomaly;
}

export function checkFirmwareDiagnosticsFailure(logger, chargerId, action, status, info = null) {
  const id = String(chargerId || '_unassigned');
  const st = String(status || '').trim();
  if (!/fail|reject|invalid|revoked|cancel|notsupported/i.test(st)) return false;
  reportChargerFault(logger, id, {
    severity: 'error',
    code: `${String(action || 'FIRMWARE').toUpperCase()}_FAILED`,
    component: 'FirmwareDiagnostics',
    message: `${action} status=${st}${info ? ` info=${typeof info === 'string' ? info : JSON.stringify(info)}` : ''}`,
  });
  return true;
}

export function checkCertificateError(logger, chargerId, action, errOrStatus) {
  const id = String(chargerId || '_unassigned');
  const text = errOrStatus instanceof Error ? errOrStatus.message : String(errOrStatus || '');
  if (!text || text === 'Accepted' || text === 'Installed' || text === 'Valid') return false;
  if (errOrStatus instanceof Error || /fail|reject|error|invalid|denied|notfound/i.test(text)) {
    reportChargerFault(logger, id, {
      severity: 'error',
      code: 'CERTIFICATE_ERROR',
      component: 'SecurityCertificates',
      message: `${action}: ${text}`,
    });
    return true;
  }
  return false;
}

export function recordAuthRejection(logger, chargerId, { idToken, status, connectorId, protocol } = {}) {
  const id = String(chargerId || '_unassigned');
  const st = String(status || 'Rejected');
  if (st === 'Accepted') return false;
  reportChargerFault(logger, id, {
    severity: 'warn',
    code: `AUTH_${st.toUpperCase()}`,
    component: 'EVDriver',
    connectorId: connectorId ?? null,
    message: `Authorization rejected protocol=${protocol || 'ocpp'} status=${st} token=${idToken ? `${String(idToken).slice(0, 4)}***` : 'unknown'}`,
  });
  return true;
}

export function recordCommandStart(correlationId, { who, action, chargerId, protocol, logger, timeoutMs, onTimeout } = {}) {
  if (!correlationId) return;
  const ctx = getLogContext();
  const actor = who || ctx.userId || 'system';
  const prev = pendingCommands.get(correlationId);
  if (prev?.timer) clearTimeout(prev.timer);

  const entry = {
    who: String(actor),
    action: String(action || 'Unknown'),
    chargerId: String(chargerId || '_unassigned'),
    protocol: protocol || 'ocpp',
    startedAt: Date.now(),
    timer: null,
  };

  if (timeoutMs && timeoutMs > 0) {
    entry.timer = setTimeout(() => {
      if (!pendingCommands.has(correlationId)) return;
      pendingCommands.delete(correlationId);
      const latencyMs = Date.now() - entry.startedAt;
      const activeLogger = resolveActiveLogger(logger);
      emitChargerStream(
        activeLogger,
        entry.chargerId,
        'commands',
        'error',
        `[CMD] who=${entry.who} action=${entry.action} msgId=${correlationId} result=Timeout latency=${latencyMs}ms reason="Command confirmation timed out"`,
        { chargerId: entry.chargerId, userId: entry.who === 'system' ? undefined : entry.who },
      );
      reportChargerFault(activeLogger, entry.chargerId, {
        severity: 'error',
        code: 'COMMAND_TIMEOUT',
        component: entry.action,
        message: `Outbound command ${entry.action} (msgId=${correlationId}) timed out after ${latencyMs}ms`,
      });
      try {
        onTimeout?.(entry);
      } catch {
        // ignore callback errors
      }
    }, timeoutMs);
    entry.timer.unref?.();
  }

  pendingCommands.set(correlationId, entry);
  if (pendingCommands.size > 5000) {
    const oldestKey = pendingCommands.keys().next().value;
    const oldEntry = pendingCommands.get(oldestKey);
    if (oldEntry?.timer) clearTimeout(oldEntry.timer);
    pendingCommands.delete(oldestKey);
  }
}

export function completeCommand(logger, correlationId, { chargerId, action, result = 'Accepted', latencyMs = null, reason = null, rejected = false, who = null } = {}) {
  const entry = correlationId ? pendingCommands.get(correlationId) : null;
  if (entry) {
    if (entry.timer) clearTimeout(entry.timer);
    pendingCommands.delete(correlationId);
  }

  const resolvedCharger = chargerId || entry?.chargerId || '_unassigned';
  const resolvedAction = action || entry?.action || 'Unknown';
  const resolvedWho = who || entry?.who || getLogContext().userId || 'system';
  const duration = latencyMs != null ? latencyMs : (entry ? Date.now() - entry.startedAt : 0);
  const resText = String(result || 'Accepted');
  const isReject = rejected || /reject|fail|error|timeout|blocked|notsupported|fault/i.test(resText);

  emitChargerStream(
    logger,
    resolvedCharger,
    'commands',
    isReject ? 'warn' : 'info',
    `[CMD] who=${resolvedWho} action=${resolvedAction} msgId=${correlationId || 'none'} result=${resText} latency=${duration}ms${reason ? ` reason=${JSON.stringify(String(reason))}` : ''}`,
    { chargerId: String(resolvedCharger), userId: resolvedWho === 'system' ? undefined : String(resolvedWho) },
  );

  if (isReject && !/^CallError/i.test(resText)) {
    reportChargerFault(logger, resolvedCharger, {
      severity: 'warn',
      code: 'COMMAND_REJECTED',
      component: resolvedAction,
      message: `Outbound ${resolvedAction} result=${resText}${reason ? ` reason=${reason}` : ''}`,
    });
  }
}

export function clearCommandTimers() {
  for (const entry of pendingCommands.values()) {
    if (entry.timer) clearTimeout(entry.timer);
  }
  pendingCommands.clear();
}

export function resetFaultDetectorStateForTests() {
  heartbeatStats.clear();
  bootHistoryByCharger.clear();
  meterStateBySession.clear();
  clearCommandTimers();
}

export { emitDomainLog };
