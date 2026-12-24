import {
  emitDomainLog,
  formatLogTimestamp,
  getLogContext,
  getRootLogger,
  redactString,
  sanitizeAuditSummary,
  updateChargerSummary,
} from '../../common/utils/logger.js';

const heartbeatStats = new Map();
const bootHistoryByCharger = new Map();
const meterStateBySession = new Map();
const pendingCommands = new Map();
const connectionHistoryByCharger = new Map();
const connectorStatusByCharger = new Map();
const firmwareByCharger = new Map();
const sessionEndOriginMap = new Map();

export function recordSessionEndOrigin(key, endedBy) {
  if (!key || !endedBy) return;
  sessionEndOriginMap.set(String(key), { endedBy: String(endedBy), at: Date.now() });
  if (sessionEndOriginMap.size > 5000) {
    const oldest = sessionEndOriginMap.keys().next().value;
    if (oldest) sessionEndOriginMap.delete(oldest);
  }
}

export function resolveSessionEndOrigin({ bookingId = null, transactionId = null, stopReason = null } = {}) {
  for (const k of [bookingId, transactionId]) {
    if (!k) continue;
    const rec = sessionEndOriginMap.get(String(k));
    if (rec && Date.now() - rec.at < 3600_000) {
      sessionEndOriginMap.delete(String(k));
      return rec.endedBy;
    }
  }
  const r = String(stopReason || '').trim().toLowerCase();
  if (!r) return 'charger stop';
  if (['emergencystop', 'groundfault', 'overcurrent', 'overvoltage', 'undervoltage', 'reboot', 'other', 'fault'].includes(r)) {
    return 'fault';
  }
  if (['powerloss', 'weaksignal', 'disconnect'].includes(r)) return 'disconnect';
  if (r === 'remote') return 'remote stop';
  return 'charger stop';
}

function resolveLogDirFromLogger(logger) {
  return logger?.logDir || getRootLogger()?.logDir;
}

const WS_CLOSE_MEANINGS = {
  1000: 'normal closure',
  1001: 'endpoint going away (shutdown/reboot)',
  1002: 'protocol error',
  1003: 'unsupported data',
  1005: 'no status code present',
  1006: 'abnormal closure, no close frame, likely network or power loss',
  1007: 'invalid frame payload data',
  1008: 'policy violation',
  1009: 'message too big',
  1010: 'missing extension',
  1011: 'internal server error',
  1012: 'service restart',
  1013: 'try again later',
  1015: 'TLS handshake failure',
};

export function describeCloseCode(code) {
  if (code === undefined || code === null || code === '') return 'unknown close code';
  const n = Number(code);
  if (Number.isFinite(n) && WS_CLOSE_MEANINGS[n]) return WS_CLOSE_MEANINGS[n];
  return `close code ${code}`;
}

export function formatDurationCompact(ms) {
  const sec = Math.max(0, Math.round(Number(ms || 0) / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const remSec = sec % 60;
  if (min < 60) return remSec > 0 ? `${min}m${remSec}s` : `${min}m`;
  const hr = Math.floor(min / 60);
  const remMin = min % 60;
  return remMin > 0 ? `${hr}h${remMin}m` : `${hr}h`;
}

function sanitizeHistoryKey(chargerId) {
  return String(chargerId || '_unassigned').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80) || '_unassigned';
}

function getOrInitConnectionHistory(chargerId) {
  const key = sanitizeHistoryKey(chargerId);
  let rec = connectionHistoryByCharger.get(key);
  if (!rec) {
    rec = {
      lastDisconnect: null,
      disconnectsWindow: [],
      reconnectsWindow: [],
      lastFlapAlertAt: 0,
    };
    if (connectionHistoryByCharger.size >= 5000) {
      const oldestKey = connectionHistoryByCharger.keys().next().value;
      connectionHistoryByCharger.delete(oldestKey);
    }
    connectionHistoryByCharger.set(key, rec);
  }
  return rec;
}

export function recordChargerConnected(logger, {
  chargerId,
  identifier,
  protocol = 'unknown',
  remoteIp = 'unknown',
  securityProfile = 0,
  tenantId = 1,
  prevTxOutcome = null,
} = {}) {
  const id = sanitizeHistoryKey(chargerId);
  const now = Date.now();
  const hist = getOrInitConnectionHistory(id);
  const oneHourCutoff = now - 3600_000;
  hist.reconnectsWindow = hist.reconnectsWindow.filter((ts) => ts >= oneHourCutoff);

  let reconnectDetails = '';
  if (hist.lastDisconnect) {
    hist.reconnectsWindow.push(now);
    const offlineFor = formatDurationCompact(now - hist.lastDisconnect.at);
    const prevWho = hist.lastDisconnect.who || 'unknown';
    const prevCode = hist.lastDisconnect.code ?? 'unknown';
    const prevTxStr = prevTxOutcome
      || (hist.lastDisconnect.hadActiveTx
        ? `txId=${hist.lastDisconnect.txId || 'none'} bookingId=${hist.lastDisconnect.bookingId || 'none'} unknown`
        : 'none');
    reconnectDetails =
      ` reconnected=true offlineFor=${offlineFor} reconnects1h=${hist.reconnectsWindow.length}` +
      ` prevDisconnect=${JSON.stringify(`${prevWho} (code=${prevCode})`)} prevTx=${prevTxStr}`;
  }

  emitChargerStream(
    logger,
    id,
    'connection',
    'info',
    `Successfully connected new charging station ${identifier || id} (${protocol}) remoteIp=${remoteIp || 'unknown'} securityProfile=${securityProfile ?? 0} tenant=${tenantId ?? 1}${reconnectDetails}`,
    { chargerId: id, skipDedupe: true },
  );
  updateChargerSummary(
    resolveLogDirFromLogger(logger),
    id,
    {
      online: true,
      protocol: protocol || 'unknown',
      remoteIp: remoteIp || 'unknown',
      securityProfile: securityProfile ?? 0,
      tenantId: tenantId ?? 1,
      lastConnectedAt: formatLogTimestamp(now),
      lastSeenAt: formatLogTimestamp(now),
      reconnects1h: hist.reconnectsWindow.length,
    },
    { flushImmediate: true },
  );
  return {
    isReconnect: Boolean(hist.lastDisconnect),
    reconnects1h: hist.reconnectsWindow.length,
    lastDisconnect: hist.lastDisconnect,
  };
}

export function getLastDisconnectInfo(chargerId) {
  const key = sanitizeHistoryKey(chargerId);
  return connectionHistoryByCharger.get(key)?.lastDisconnect || null;
}

export function recordChargerDisconnect(logger, {
  chargerId,
  identifier,
  who = 'charger',
  userId = null,
  code = null,
  reason = '',
  connectedAt = null,
  lastMessageAt = null,
  lastMessageAction = null,
  lastHeartbeatAt = null,
  remoteIp = 'unknown',
  protocol = 'unknown',
  securityProfile = 0,
  tenantId = 1,
  activeTx = null,
  nextAction = 'deregistered',
  faultAlreadyReported = false,
} = {}) {
  const id = sanitizeHistoryKey(chargerId);
  const now = Date.now();
  const hist = getOrInitConnectionHistory(id);

  const whoLabel = userId && String(who).startsWith('admin/API forced disconnect')
    ? `${who} (userId=${userId})`
    : who;
  const meaning = describeCloseCode(code);
  const cleanReason = reason && String(reason).trim() !== '' ? String(reason).trim() : 'none';
  const connectedFor = connectedAt ? formatDurationCompact(now - connectedAt) : '0s';
  const lastMsgStr = lastMessageAt
    ? `${formatDurationCompact(now - lastMessageAt)} ago (${lastMessageAction || 'Message'})`
    : 'none';
  const lastHbStr = lastHeartbeatAt ? `${formatDurationCompact(now - lastHeartbeatAt)} ago` : 'none';
  const txStr = activeTx
    ? `txId=${activeTx.transactionId || 'none'} bookingId=${activeTx.bookingId || 'none'} userId=${activeTx.userId || 'none'}`
    : 'none';

  const isCleanNormal =
    (who === 'charger' && (Number(code) === 1000 || Number(code) === 1001) && !activeTx) ||
    (who === 'server shutdown' && !activeTx) ||
    (String(who).startsWith('admin/API forced disconnect') && !activeTx);
  const isAbnormal = !isCleanNormal;

  const line =
    `Connection closed for ${identifier || id} who=${JSON.stringify(whoLabel)} ` +
    `code=${code ?? 'unknown'} (${meaning}) reason=${JSON.stringify(cleanReason)} ` +
    `connectedFor=${connectedFor} lastMsg=${lastMsgStr} lastHeartbeat=${lastHbStr} ` +
    `remoteIp=${remoteIp || 'unknown'} protocol=${protocol || 'unknown'} securityProfile=${securityProfile ?? 0} tenant=${tenantId ?? 1} ` +
    `tx=${txStr} next=${JSON.stringify(nextAction || 'deregistered')}`;

  emitChargerStream(
    logger,
    id,
    'connection',
    isAbnormal ? 'warn' : 'info',
    line,
    {
      chargerId: id,
      userId: activeTx?.userId || userId || undefined,
      bookingId: activeTx?.bookingId || undefined,
      transactionId: activeTx?.transactionId || undefined,
      skipDedupe: true,
    },
  );

  if (isAbnormal && (!faultAlreadyReported || activeTx)) {
    let faultCode = `ABNORMAL_DISCONNECT_${code ?? 'ERR'}`;
    let severity = Number(code) === 1006 || String(who).startsWith('network error') || Boolean(activeTx) ? 'error' : 'warn';
    if (activeTx) {
      faultCode = String(who).startsWith('admin/API forced disconnect')
        ? 'FORCED_DISCONNECT_ACTIVE_TX'
        : who === 'server shutdown'
          ? 'SHUTDOWN_ACTIVE_TX'
          : 'UNEXPECTED_DISCONNECT_ACTIVE_TX';
    } else if (who === 'replaced by a newer connection from the same charger') {
      faultCode = 'DUPLICATE_CONNECTION_REPLACED';
      severity = 'warn';
    } else if (String(who).startsWith('network error')) {
      faultCode = 'NETWORK_ERROR_DISCONNECT';
      severity = 'error';
    } else if (who === 'TLS or handshake error') {
      faultCode = 'TLS_HANDSHAKE_ERROR';
      severity = 'error';
    } else if (who === 'auth or security-profile failure') {
      faultCode = 'AUTH_DISCONNECT';
      severity = 'warn';
    }

    reportChargerFault(logger, id, {
      severity,
      code: faultCode,
      component: 'Websocket',
      message: `${whoLabel} (code=${code ?? 'unknown'}: ${meaning}, reason=${cleanReason}) remoteIp=${remoteIp || 'unknown'} tx=${txStr} next=${nextAction || 'deregistered'}`,
      meta: {
        chargerId: id,
        userId: activeTx?.userId || userId || undefined,
        bookingId: activeTx?.bookingId || undefined,
        transactionId: activeTx?.transactionId || undefined,
      },
    });
  }

  // Record last disconnect & inspect flapping window
  hist.lastDisconnect = {
    at: now,
    who: whoLabel,
    code,
    meaning,
    reason: cleanReason,
    hadActiveTx: Boolean(activeTx),
    txId: activeTx?.transactionId || null,
    bookingId: activeTx?.bookingId || null,
    userId: activeTx?.userId || null,
  };
  updateChargerSummary(
    resolveLogDirFromLogger(logger),
    id,
    {
      online: false,
      lastDisconnectedAt: formatLogTimestamp(now),
      lastDisconnectReason: `${whoLabel} (code=${code ?? 'unknown'}: ${meaning}, reason=${cleanReason})`,
      lastDisconnectNextAction: nextAction || 'deregistered',
      lastSeenAt: formatLogTimestamp(now),
      activeTx: activeTx ? `${activeTx.transactionId || 'none'}` : null,
    },
    { flushImmediate: true },
  );

  const flapThreshold = Math.max(1, Number(process.env.LOG_FLAP_THRESHOLD || 5));
  const flapWindowMin = Math.max(1, Number(process.env.LOG_FLAP_WINDOW_MIN || 10));
  const windowMs = flapWindowMin * 60_000;
  hist.disconnectsWindow = hist.disconnectsWindow.filter((d) => now - d.at <= windowMs);
  hist.disconnectsWindow.push({ at: now, who, code });

  if (hist.disconnectsWindow.length > flapThreshold) {
    if (!hist.lastFlapAlertAt || now - hist.lastFlapAlertAt >= windowMs) {
      hist.lastFlapAlertAt = now;
      const reasonCounts = new Map();
      for (const d of hist.disconnectsWindow) {
        const key = `${d.who}:${d.code ?? 'unknown'}`;
        reasonCounts.set(key, (reasonCounts.get(key) || 0) + 1);
      }
      const summary = [...reasonCounts.entries()].map(([k, v]) => `${k} x${v}`).join(', ');
      reportChargerFault(logger, id, {
        severity: 'error',
        code: 'CHARGER_FLAPPING',
        component: 'Websocket',
        message: `CHARGER_FLAPPING disconnects=${hist.disconnectsWindow.length} (>${flapThreshold}) in ${flapWindowMin}m reasons=[${summary}]`,
        meta: { chargerId: id },
      });
    }
  }
}

export function recordRejectedConnection(logger, {
  chargerId = null,
  isKnownStation = false,
  reason = 'Rejected',
  remoteIp = 'unknown',
  protocol = null,
  securityProfile = null,
  tenantId = null,
  url = null,
} = {}) {
  const cleanReason = redactString(String(reason || 'Rejected'));
  const cleanUrl = url ? redactString(String(url).split('?')[0]) : null;
  const parts = [
    isKnownStation && chargerId ? `Connection rejected for ${sanitizeHistoryKey(chargerId)}` : `Connection rejected station=${chargerId ? sanitizeHistoryKey(chargerId) : '_unknown'}`,
    `reason=${JSON.stringify(cleanReason)}`,
    `remoteIp=${remoteIp || 'unknown'}`,
    protocol ? `protocol=${protocol}` : '',
    securityProfile !== null && securityProfile !== undefined ? `securityProfile=${securityProfile}` : '',
    tenantId !== null && tenantId !== undefined ? `tenant=${tenantId}` : '',
    cleanUrl ? `path=${cleanUrl}` : '',
  ].filter(Boolean).join(' ');

  if (isKnownStation && chargerId && String(chargerId).trim() !== '') {
    const safeId = sanitizeHistoryKey(chargerId);
    emitChargerStream(logger, safeId, 'connection', 'warn', parts, { chargerId: safeId });
    return;
  }

  const active = resolveActiveLogger(logger);
  if (typeof active?.rejectedConnection === 'function') {
    active.rejectedConnection('warn', parts);
    return;
  }
  logger?.warn?.(`[REJECTED] ${parts}`);
}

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
  updateChargerSummary(resolveLogDirFromLogger(logger), id, {
    online: true,
    heartbeatCount: entry.count,
    lastHeartbeatAt: formatLogTimestamp(now),
    lastSeenAt: formatLogTimestamp(now),
    lastMessageAction: 'Heartbeat',
    lastMessageAt: formatLogTimestamp(now),
  });
  // Debug-only if explicitly requested; default info stays completely silent per heartbeat
  const active = resolveActiveLogger(logger);
  if (active && typeof active.debug === 'function' && String(process.env.LOG_LEVEL || '').toLowerCase() === 'debug') {
    emitChargerStream(active, id, 'connection', 'debug', `Heartbeat count=${entry.count}`);
  }
  return entry.count;
}

export function recordChargerActivity(logger, chargerId, { action } = {}) {
  const id = String(chargerId || '_unassigned');
  const ts = formatLogTimestamp();
  updateChargerSummary(resolveLogDirFromLogger(logger), id, {
    online: true,
    lastSeenAt: ts,
    ...(action ? { lastMessageAction: String(action), lastMessageAt: ts } : {}),
  });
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

  const histKey = sanitizeHistoryKey(id);
  const nextFw = info.firmware ? String(info.firmware).trim() : '';
  const prevFw = info.prevFirmware ? String(info.prevFirmware).trim() : (firmwareByCharger.get(histKey) || '');
  const fwChanged = Boolean(prevFw && nextFw && prevFw !== nextFw);
  if (nextFw) {
    firmwareByCharger.set(histKey, nextFw);
  }

  const parts = [
    `BootNotification protocol=${protocol || 'unknown'}`,
    `status=${info.status || 'Accepted'}`,
    `reason=${info.reason || 'PowerUp'}`,
    `vendor=${info.vendor || 'unknown'}`,
    `model=${info.model || 'unknown'}`,
    `serial=${info.serial || 'unknown'}`,
    `fw=${nextFw || 'unknown'}`,
    fwChanged ? `firmware changed (${prevFw} -> ${nextFw})` : '',
  ].filter(Boolean);

  emitChargerStream(
    logger,
    id,
    'connection',
    'info',
    parts.join(' '),
    { chargerId: histKey, skipDedupe: fwChanged },
  );

  updateChargerSummary(resolveLogDirFromLogger(logger), id, {
    online: true,
    protocol: protocol || undefined,
    bootStatus: info.status || 'Accepted',
    bootReason: info.reason || undefined,
    vendor: info.vendor || undefined,
    model: info.model || undefined,
    serial: info.serial || undefined,
    firmware: nextFw || undefined,
    lastBootAt: formatLogTimestamp(now),
    lastSeenAt: formatLogTimestamp(now),
  });

  if (hist.length >= threshold) {
    reportChargerFault(logger, id, {
      severity: 'warn',
      code: 'BOOT_LOOP',
      component: 'ChargingStation',
      message: `Repeated BootNotification detected (${hist.length} boots within ${windowSec}s — possible reboot loop)`,
    });
  }
}

export function recordStatusTransition(logger, chargerId, connectorId = 0, {
  prevStatus = null,
  nextStatus = 'Unknown',
  errorCode = null,
  info = null,
  vendorErrorCode = null,
} = {}) {
  const id = sanitizeHistoryKey(chargerId);
  const connKey = `${id}:${connectorId ?? 0}`;
  const existing = connectorStatusByCharger.get(connKey);
  const resolvedPrev = existing || (prevStatus ? String(prevStatus) : 'Unknown');
  const resolvedNext = String(nextStatus || 'Unknown');
  connectorStatusByCharger.set(connKey, resolvedNext);

  const errClean = errorCode && String(errorCode).trim() !== '' ? String(errorCode).trim() : 'NoError';
  const msgParts = [
    `[STATUS] connector=${connectorId ?? 0}`,
    `${resolvedPrev} -> ${resolvedNext}`,
    `errorCode=${errClean}`,
    info ? `info=${JSON.stringify(redactString(String(info)))}` : '',
    vendorErrorCode ? `vendorCode=${redactString(String(vendorErrorCode))}` : '',
  ].filter(Boolean);

  const isWarn = /fault|unavail/i.test(resolvedNext) || (errClean && errClean.toLowerCase() !== 'noerror');
  emitChargerStream(logger, id, 'status', isWarn ? 'warn' : 'info', msgParts.join(' '), {
    chargerId: id,
    skipDedupe: true,
  });

  updateChargerSummary(resolveLogDirFromLogger(logger), id, {
    online: true,
    lastSeenAt: formatLogTimestamp(),
    connectors: {
      [String(connectorId ?? 0)]: {
        status: resolvedNext,
        previousStatus: resolvedPrev,
        errorCode: errClean,
        info: info ? redactString(String(info)) : undefined,
        updatedAt: formatLogTimestamp(),
      },
    },
  });
}

export function checkChargerClockDrift(logger, chargerId, chargerTimestamp, { action = 'Message' } = {}) {
  if (!chargerTimestamp) return false;
  const parsedMs = new Date(chargerTimestamp).getTime();
  if (!Number.isFinite(parsedMs)) return false;

  const thresholdSec = Math.max(1, Number(process.env.LOG_CLOCK_DRIFT_SEC || 60));
  const diffMs = parsedMs - Date.now();
  const absSec = Math.round(Math.abs(diffMs) / 1000);
  if (absSec <= thresholdSec) return false;

  const id = sanitizeHistoryKey(chargerId);
  const sign = diffMs >= 0 ? '+' : '-';
  reportChargerFault(logger, id, {
    severity: 'warn',
    code: 'CLOCK_DRIFT',
    component: String(action || 'Clock'),
    message: `Clock drift ${sign}${absSec}s exceeds LOG_CLOCK_DRIFT_SEC=${thresholdSec}s (chargerTime=${new Date(parsedMs).toISOString()})`,
    meta: { chargerId: id },
  });
  return true;
}

export function emitSessionSummary(logger, {
  txId = 'none',
  bookingId = 'none',
  chargerId = '_unassigned',
  userId = null,
  idTag = null,
  startTime = null,
  stopTime = null,
  meterStart = null,
  meterStop = null,
  energyKwh = 0,
  cost = 0,
  stopReason = null,
  endedBy = 'charger stop',
} = {}) {
  const id = sanitizeHistoryKey(chargerId);
  const startIso = startTime ? formatLogTimestamp(startTime) : 'unknown';
  const stopIso = stopTime ? formatLogTimestamp(stopTime) : formatLogTimestamp();
  const line =
    `[SESSION SUMMARY] txId=${txId || 'none'} booking=${bookingId || 'none'} charger=${id} ` +
    `user=${userId || idTag || 'guest'} idTag=${idTag || 'none'} ` +
    `startTime=${startIso} stopTime=${stopIso} ` +
    `meterStart=${meterStart ?? 'unknown'} meterStop=${meterStop ?? 'unknown'} ` +
    `energy=${Number(energyKwh || 0).toFixed(3)}kWh cost=₹${Number(cost || 0).toFixed(2)} ` +
    `stopReason=${stopReason || 'none'} endedBy=${JSON.stringify(String(endedBy || 'charger stop'))}`;

  const ctx = {
    chargerId: id,
    bookingId: bookingId && bookingId !== 'none' ? String(bookingId) : undefined,
    userId: userId && userId !== 'RFID_USER' ? String(userId) : undefined,
    transactionId: txId && txId !== 'none' ? String(txId) : undefined,
  };
  emitDomainLog(logger, 'charging', 'info', line, ctx);
  emitChargerStream(logger, id, 'transactions', 'info', line, { ...ctx, skipDedupe: true });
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

export function recordCommandStart(correlationId, { who, source, payload, action, chargerId, protocol, logger, timeoutMs, onTimeout } = {}) {
  if (!correlationId) return;
  const ctx = getLogContext();
  const actor = who || ctx.userId || 'system';
  let resolvedSource = source || ctx.source;
  if (!resolvedSource) {
    const a = String(actor);
    if (/^(ADM|SA)[-_]/i.test(a)) resolvedSource = 'admin';
    else if (/^OWN[-_]/i.test(a)) resolvedSource = 'owner';
    else if (/^TECH[-_]/i.test(a)) resolvedSource = 'technician';
    else if (/^(EV|USR|USER)[-_]/i.test(a)) resolvedSource = 'app';
    else resolvedSource = actor === 'system' ? 'system' : 'app';
  }
  const payloadSummary = payload !== undefined ? (sanitizeAuditSummary(payload) || '{}') : '{}';
  const prev = pendingCommands.get(correlationId);
  if (prev?.timer) clearTimeout(prev.timer);

  const entry = {
    who: String(actor),
    source: String(resolvedSource),
    payloadSummary,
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
        `[CMD] who=${entry.who} action=${entry.action} msgId=${correlationId} result=Timeout latency=${latencyMs}ms source=${entry.source} payload=${entry.payloadSummary} reason="Command confirmation timed out"`,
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

export function completeCommand(logger, correlationId, { chargerId, action, result = 'Accepted', latencyMs = null, reason = null, rejected = false, who = null, source = null, payload = undefined } = {}) {
  const entry = correlationId ? pendingCommands.get(correlationId) : null;
  if (entry) {
    if (entry.timer) clearTimeout(entry.timer);
    pendingCommands.delete(correlationId);
  }

  const ctx = getLogContext();
  const resolvedCharger = chargerId || entry?.chargerId || '_unassigned';
  const resolvedAction = action || entry?.action || 'Unknown';
  const resolvedWho = who || entry?.who || ctx.userId || 'system';
  let resolvedSource = source || entry?.source || ctx.source;
  if (!resolvedSource) {
    const a = String(resolvedWho);
    if (/^(ADM|SA)[-_]/i.test(a)) resolvedSource = 'admin';
    else if (/^OWN[-_]/i.test(a)) resolvedSource = 'owner';
    else if (/^TECH[-_]/i.test(a)) resolvedSource = 'technician';
    else if (/^(EV|USR|USER)[-_]/i.test(a)) resolvedSource = 'app';
    else resolvedSource = resolvedWho === 'system' ? 'system' : 'app';
  }
  const payloadSummary = payload !== undefined ? (sanitizeAuditSummary(payload) || '{}') : (entry?.payloadSummary || '{}');
  const duration = latencyMs != null ? latencyMs : (entry ? Date.now() - entry.startedAt : 0);
  const resText = String(result || 'Accepted');
  const isReject = rejected || /reject|fail|error|timeout|blocked|notsupported|fault/i.test(resText);

  emitChargerStream(
    logger,
    resolvedCharger,
    'commands',
    isReject ? 'warn' : 'info',
    `[CMD] who=${resolvedWho} action=${resolvedAction} msgId=${correlationId || 'none'} result=${resText} latency=${duration}ms source=${resolvedSource} payload=${payloadSummary}${reason ? ` reason=${JSON.stringify(String(reason))}` : ''}`,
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
  connectionHistoryByCharger.clear();
  connectorStatusByCharger.clear();
  firmwareByCharger.clear();
  sessionEndOriginMap.clear();
  clearCommandTimers();
}

export { emitDomainLog };
