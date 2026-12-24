import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import { WebSocket, WebSocketServer } from 'ws';
import { hasDbPool, queryOne } from '../../common/db/index.js';
import { CacheNamespace } from '../../common/integrations/cache.js';
import { getLogContext } from '../../common/utils/logger.js';
import {
  createIdentifier,
  getCacheTenantPathMappingKey,
  getStationIdFromIdentifier,
  getTenantIdFromIdentifier,
} from '../base.js';
import {
  emitChargerStream,
  getLastDisconnectInfo,
  recordChargerConnected,
  recordChargerDisconnect,
  recordRejectedConnection,
  trackPongTimeout,
} from '../utils/chargerFaultDetector.js';
import { UpgradeAuthenticationError, UpgradeUnknownError, getClientIdFromUrl } from './authenticator.js';
import { TlsCredentialManager } from './TlsCertificateManager.js';

export class WebsocketNetworkConnection {
  constructor(
    config,
    cache,
    authenticator,
    router,
    fileStorage,
    logger = console,
    doesChargingStationExistByStationId = null,
    getMaxChargingStationsForTenant = null,
    connectionManager = null,
    options = {},
  ) {
    this._config = config;
    this._cache = cache;
    this._authenticator = authenticator;
    this._router = router;
    this._fileStorage = fileStorage;
    this._logger = logger;
    this._doesChargingStationExistByStationId = doesChargingStationExistByStationId;
    this._getMaxChargingStationsForTenant = getMaxChargingStationsForTenant;
    this._connectionManager = connectionManager;

    this._identifierConnections = new Map();
    this._connMeta = new Map();
    this._pingTimers = new Map();
    this._pongTimeouts = new Map();
    this._closeHandlers = new Map();
    this._tenantConnectionCounts = new Map();
    this._httpServersMap = new Map();
    this._certManagersMap = new Map();

    if (this._router) {
      this._router.networkHook = this.sendMessage.bind(this);
    }

    if (!options.deferStart) {
      this.start().catch((err) => {
        this._logger.error?.('WebsocketNetworkConnection failed to start:', err);
      });
    }
  }

  async start() {
    const servers = this._config?.util?.networkConnection?.websocketServers || [];
    for (const wsConfig of servers) {
      if (wsConfig.securityProfile > 1 && this._fileStorage) {
        this._certManagersMap.set(
          wsConfig.id,
          new TlsCredentialManager(wsConfig, this._fileStorage, this._logger),
        );
      }
      const srv = await this._createAndStartWebsocketServer(wsConfig);
      this._httpServersMap.set(wsConfig.id, srv);
    }
  }

  getHttpServers() {
    return this._httpServersMap;
  }

  bindNetworkHook() {
    return (identifier, message) => this.sendMessage(identifier, message);
  }

  async reloadTlsCertificates(serverId) {
    const certManager = this._certManagersMap.get(serverId);
    if (!certManager) {
      throw new Error(`No TLS Credential Manager found for server ${serverId}`);
    }
    await certManager.reload();
  }

  updateTlsCertificates(serverId, tlsKey, tlsCertificateChain, rootCA) {
    const httpsServer = this._httpServersMap.get(serverId);
    if (httpsServer && httpsServer instanceof https.Server) {
      const opts = { key: tlsKey, cert: tlsCertificateChain };
      if (rootCA) opts.ca = rootCA;
      httpsServer.setSecureContext(opts);
      this._logger.info?.(`Updated TLS certificates for server ${serverId}`);
    } else {
      throw new TypeError(`Server ${serverId} is not a https server.`);
    }
  }

  async addWebsocketServer(wsConfig) {
    const httpServer = await this._createAndStartWebsocketServer(wsConfig);
    this._httpServersMap.set(wsConfig.id, httpServer);
  }

  async _redisRetry(operation, maxAttempts = 3) {
    let attempt = 1;
    while (true) {
      try {
        return await operation();
      } catch (err) {
        if (attempt >= maxAttempts) throw err;
        await new Promise((r) => setTimeout(r, Math.pow(2, attempt) * 100));
        attempt += 1;
      }
    }
  }

  async sendMessage(identifier, message) {
    let clientConnection;
    try {
      clientConnection = await this._redisRetry(() =>
        this._cache.get(identifier, CacheNamespace.Connections),
      );
    } catch (err) {
      this._logger.error?.(`Cache failure retrieving connection for ${identifier}:`, err);
      clientConnection = null;
    }

    if (!clientConnection) {
      const msg = `Cannot identify client connection for ${identifier}`;
      this._logger.warn?.(`[OCPP WS OFFLINE] charger not connected: ${identifier} (no active Connections cache entry)`);
      this._identifierConnections.get(identifier)?.terminate();
      throw new Error(msg);
    }

    const ws = this._identifierConnections.get(identifier);
    if (!ws) {
      this._logger.warn?.(`[OCPP WS OFFLINE] charger not connected: ${identifier} (no open socket handle)`);
      throw new Error(`Websocket connection not found for ${identifier}`);
    }
    if (ws.readyState !== WebSocket.OPEN) {
      this._logger.warn?.(`[OCPP WS OFFLINE] charger not connected: ${identifier} (socket readyState=${ws.readyState})`);
      ws.terminate();
      throw new Error(`Websocket connection is not ready - ${identifier}`);
    }

    return new Promise((resolve, reject) => {
      ws.send(message, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  async disconnect(tenantId, ocppConnectionName, opts = {}) {
    const identifier = createIdentifier(tenantId, ocppConnectionName);
    const ws = this._identifierConnections.get(identifier);
    const meta = this._connMeta.get(identifier);
    if (meta && !meta.closeContext) {
      meta.closeContext = {
        initiator: 'admin/API forced disconnect',
        userId: opts.userId || getLogContext().userId || 'admin',
        reasonOverride: opts.reason || 'Disconnected by admin request',
      };
    }
    ws?.close(1000, 'Disconnected by admin request');
    const deregistered = await this._router?.deregisterConnection?.(tenantId, ocppConnectionName);
    return !!ws && Boolean(deregistered);
  }

  async shutdown() {
    const closePromises = [];
    for (const [identifier, ws] of this._identifierConnections) {
      const handler = this._closeHandlers.get(identifier);
      if (handler) {
        ws.removeListener('close', handler);
        this._closeHandlers.delete(identifier);
      }
      const meta = this._connMeta.get(identifier);
      if (meta && !meta.closeContext) {
        meta.closeContext = {
          initiator: 'server shutdown',
          reasonOverride: 'Server shutting down',
        };
      }
      ws.close(1001, 'Server shutting down');
      closePromises.push(this._handleWebsocketClose(identifier, 1001, 'Server shutting down'));
    }
    await Promise.all(closePromises);
    for (const srv of this._httpServersMap.values()) {
      srv.closeIdleConnections?.();
      await new Promise((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        srv.close(finish);
        const timer = setTimeout(() => {
          srv.closeAllConnections?.();
          finish();
        }, 250);
        if (typeof timer.unref === 'function') timer.unref();
      });
    }
  }

  _getRemoteIp(reqOrSocket) {
    const xff = reqOrSocket?.headers?.['x-forwarded-for'];
    const raw = (typeof xff === 'string' && xff.split(',')[0]?.trim())
      || reqOrSocket?.socket?.remoteAddress
      || reqOrSocket?.remoteAddress
      || 'unknown';
    return String(raw).replace(/^::ffff:/, '');
  }

  async _isKnownStationSafe(tenantId, stationId) {
    if (!stationId) return false;
    const checker =
      this._doesChargingStationExistByStationId ||
      this._router?.doesChargingStationExistByStationId?.bind(this._router);
    if (!checker) return false;
    try {
      return Boolean(await checker(tenantId ?? 1, stationId));
    } catch {
      return false;
    }
  }

  async _lookupActiveSessionContext(tenantId, stationId) {
    if (!hasDbPool() || !stationId) return null;
    try {
      const lookup = (async () => {
        const tx = await queryOne(
          `SELECT "transactionId", "id" FROM "Transactions" WHERE "tenantId" = $1 AND "ocppConnectionName" = $2 AND "isActive" = true ORDER BY "updatedAt" DESC LIMIT 1`,
          [tenantId, stationId],
        ).catch(() => null);
        const bk = await queryOne(
          `SELECT "id", "userId", "status" FROM "Bookings" WHERE ("chargerId" = $1 OR "stationId" = $1) AND "status" IN ('active', 'ongoing', 'Charging', 'starting') ORDER BY "updatedAt" DESC LIMIT 1`,
          [stationId],
        ).catch(() => null);
        if (!tx && !bk) return null;
        return {
          transactionId: tx?.transactionId || null,
          bookingId: bk?.id || null,
          userId: bk?.userId || null,
          bookingStatus: bk?.status || null,
        };
      })();
      return await Promise.race([
        lookup,
        new Promise((resolve) => setTimeout(() => resolve(null), 500).unref?.()),
      ]);
    } catch {
      return null;
    }
  }

  async _lookupReconnectTxOutcome(tenantId, stationId, prevDisconnect) {
    if (!prevDisconnect?.hadActiveTx) return null;
    if (!hasDbPool()) {
      return `txId=${prevDisconnect.txId || 'none'} bookingId=${prevDisconnect.bookingId || 'none'} pending_check`;
    }
    try {
      const check = (async () => {
        let txActive = false;
        if (prevDisconnect.txId) {
          const txRow = await queryOne(
            `SELECT "isActive" FROM "Transactions" WHERE "tenantId" = $1 AND "ocppConnectionName" = $2 AND "transactionId" = $3 LIMIT 1`,
            [tenantId, stationId, String(prevDisconnect.txId)],
          ).catch(() => null);
          txActive = Boolean(txRow?.isActive);
        }
        let bkStatus = null;
        if (prevDisconnect.bookingId) {
          const bkRow = await queryOne(
            `SELECT "status" FROM "Bookings" WHERE "id" = $1 LIMIT 1`,
            [prevDisconnect.bookingId],
          ).catch(() => null);
          bkStatus = bkRow?.status || null;
        }
        const isResumed = txActive || ['active', 'ongoing', 'Charging', 'starting'].includes(String(bkStatus || ''));
        return isResumed
          ? `txId=${prevDisconnect.txId || 'none'} bookingId=${prevDisconnect.bookingId || 'none'} resumed`
          : `txId=${prevDisconnect.txId || 'none'} bookingId=${prevDisconnect.bookingId || 'none'} stopped(${bkStatus || 'ended'})`;
      })();
      return await Promise.race([
        check,
        new Promise((resolve) => setTimeout(() => resolve(null), 400).unref?.()),
      ]);
    } catch {
      return null;
    }
  }

  _onHttpRequest(req, res) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        message: `Route ${req.method}:${req.url} not found`,
        error: 'Not Found',
        statusCode: 404,
      }),
    );
  }

  _terminateConnectionInternalError(socket) {
    try {
      socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
      socket.end();
      socket.destroy();
    } catch {
      // ignore
    }
  }

  _terminateConnectionServiceUnavailable(socket) {
    try {
      socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
      socket.end();
      socket.destroy();
    } catch {
      // ignore
    }
  }

  _handleProtocols(protocols, req, wsServerProtocols = [], forceProtocol, wsConfig = null) {
    if (forceProtocol) {
      if (protocols.has(forceProtocol) && wsServerProtocols.includes(forceProtocol)) {
        return forceProtocol;
      }
      const reason = `Protocol mismatch: requested=[${Array.from(protocols || []).join(',')}] expected=${forceProtocol}`;
      if (req?.url) {
        const station = getClientIdFromUrl(req.url);
        const tenantId = req.__resolvedTenantId ?? wsConfig?.tenantId ?? 1;
        this._isKnownStationSafe(tenantId, station).then((isKnownStation) => {
          recordRejectedConnection(this._logger, {
            chargerId: station,
            isKnownStation,
            reason,
            remoteIp: this._getRemoteIp(req),
            securityProfile: wsConfig?.securityProfile,
            tenantId,
            url: req.url,
          });
        }).catch(() => {});
      } else {
        this._logger.warn?.(reason);
      }
      return false;
    }
    for (const proto of wsServerProtocols) {
      if (protocols.has(proto)) return proto;
    }
    const reason = `Protocol mismatch: requested=[${Array.from(protocols || []).join(',')}] supported=[${wsServerProtocols.join(',')}]`;
    if (req?.url) {
      const station = getClientIdFromUrl(req.url);
      const tenantId = req.__resolvedTenantId ?? wsConfig?.tenantId ?? 1;
      this._isKnownStationSafe(tenantId, station).then((isKnownStation) => {
        recordRejectedConnection(this._logger, {
          chargerId: station,
          isKnownStation,
          reason,
          remoteIp: this._getRemoteIp(req),
          securityProfile: wsConfig?.securityProfile,
          tenantId,
          url: req.url,
        });
      }).catch(() => {});
    } else {
      this._logger.warn?.(reason);
    }
    return false;
  }

  async _upgradeRequest(req, socket, head, wss, wsConfig) {
    const remoteIp = this._getRemoteIp(req);
    const station = getClientIdFromUrl(req.url);
    if (this._connectionManager && !this._connectionManager.isConnected()) {
      const isKnownStation = await this._isKnownStationSafe(wsConfig.tenantId ?? 1, station);
      recordRejectedConnection(this._logger, {
        chargerId: station,
        isKnownStation,
        reason: 'RabbitMQ broker disconnected',
        remoteIp,
        securityProfile: wsConfig.securityProfile,
        tenantId: wsConfig.tenantId,
        url: req.url,
      });
      this._terminateConnectionServiceUnavailable(socket);
      return;
    }

    try {
      const resolvedTenantId = wsConfig.dynamicTenantResolution
        ? await this._extractTenantIdFromRequest(req, wsConfig)
        : wsConfig.tenantId;

      if (resolvedTenantId === undefined) {
        const isKnownStation = await this._isKnownStationSafe(wsConfig.tenantId ?? 1, station);
        const err = new UpgradeAuthenticationError(
          'Tenant resolution failed: no valid tenant path provided',
        );
        err.__isKnownStation = isKnownStation;
        throw err;
      }

      req.__resolvedTenantId = resolvedTenantId;

      if (this._authenticator) {
        await this._authenticator.authenticate(req, resolvedTenantId, {
          securityProfile: wsConfig.securityProfile,
          allowUnknownChargingStations: wsConfig.allowUnknownChargingStations,
          ignoreAuthenticationHeaders: wsConfig.ignoreAuthenticationHeaders || false,
        });
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch (error) {
      if (typeof error?.terminateConnection === 'function') {
        error.terminateConnection(socket);
      } else {
        this._terminateConnectionInternalError(socket);
      }
      const isKnownStation =
        error instanceof UpgradeUnknownError
          ? false
          : (error.__isKnownStation ?? await this._isKnownStationSafe(req.__resolvedTenantId ?? wsConfig.tenantId ?? 1, station));
      recordRejectedConnection(this._logger, {
        chargerId: station,
        isKnownStation,
        reason: error?.message || String(error),
        remoteIp,
        securityProfile: wsConfig.securityProfile,
        tenantId: req.__resolvedTenantId ?? wsConfig.tenantId,
        url: req.url,
      });
    }
  }

  async _onConnection(ws, wsConfig, pingInterval, req) {
    const remoteIp = this._getRemoteIp(req);
    const ocppConnectionName = getClientIdFromUrl(req.url);
    const tenantId = req.__resolvedTenantId ?? wsConfig.tenantId;
    if (!ws.protocol) {
      const isKnownStation = await this._isKnownStationSafe(tenantId, ocppConnectionName);
      recordRejectedConnection(this._logger, {
        chargerId: ocppConnectionName,
        isKnownStation,
        reason: 'Protocol not specified',
        remoteIp,
        securityProfile: wsConfig.securityProfile,
        tenantId,
        url: req.url,
      });
      ws.close(1002, 'Protocol not specified');
      return;
    }

    ws.pause?.();
    const checker =
      this._doesChargingStationExistByStationId ||
      this._router?.doesChargingStationExistByStationId?.bind(this._router);

    if (checker) {
      const exists = await checker(tenantId, ocppConnectionName);
      if (!exists && !wsConfig.allowUnknownChargingStations) {
        recordRejectedConnection(this._logger, {
          chargerId: ocppConnectionName,
          isKnownStation: false,
          reason: 'Unknown charging station',
          remoteIp,
          protocol: ws.protocol,
          securityProfile: wsConfig.securityProfile,
          tenantId,
          url: req.url,
        });
        ws.close(1011, 'Unknown charging station');
        return;
      }
    }

    const identifier = createIdentifier(tenantId, ocppConnectionName);

    if (this._getMaxChargingStationsForTenant) {
      const maxConn = await this._getMaxChargingStationsForTenant(tenantId);
      if (typeof maxConn === 'number' && maxConn > 0) {
        const count = this._tenantConnectionCounts.get(tenantId) ?? 0;
        if (count >= maxConn) {
          recordRejectedConnection(this._logger, {
            chargerId: ocppConnectionName,
            isKnownStation: true,
            reason: 'Tenant connection limit exceeded',
            remoteIp,
            protocol: ws.protocol,
            securityProfile: wsConfig.securityProfile,
            tenantId,
            url: req.url,
          });
          ws.close(1013, 'Tenant connection limit exceeded');
          return;
        }
      }
    }

    const staleWs = this._identifierConnections.get(identifier);
    if (staleWs) {
      const staleClose = this._closeHandlers.get(identifier);
      if (staleClose) {
        staleWs.removeListener('close', staleClose);
        this._closeHandlers.delete(identifier);
      }
      const staleMeta = this._connMeta.get(identifier);
      if (staleMeta && !staleMeta.closeContext) {
        staleMeta.closeContext = {
          initiator: 'replaced by a newer connection from the same charger',
          reasonOverride: 'Replaced by new connection',
        };
      }
      staleWs.terminate();
      await this._handleWebsocketClose(identifier, 1006, 'Replaced by new connection');
    }

    let earlyCloseInfo = null;
    const onEarlyClose = (code, reason) => {
      earlyCloseInfo = {
        code: typeof code === 'number' ? code : 1006,
        reason: Buffer.isBuffer(reason) ? reason.toString('utf8') : String(reason || ''),
      };
    };
    ws.once('close', onEarlyClose);

    try {
      const connData = {
        id: wsConfig.id,
        timeConnected: new Date().toISOString(),
        protocol: ws.protocol,
        allowUnknownChargingStations: wsConfig.allowUnknownChargingStations,
      };
      if (this._cache?.setIfNotExist) {
        const claimed = await this._cache.setIfNotExist(
          identifier,
          JSON.stringify(connData),
          CacheNamespace.Connections,
          pingInterval * 3,
        );
        if (!claimed) {
          await this._cache.set(
            identifier,
            JSON.stringify(connData),
            CacheNamespace.Connections,
            pingInterval * 3,
          );
        }
      } else {
        await this._cache?.set?.(
          identifier,
          JSON.stringify(connData),
          CacheNamespace.Connections,
          pingInterval * 3,
        );
      }

      if (this._router?.registerConnection) {
        const registered = await this._router.registerConnection(
          tenantId,
          ocppConnectionName,
          ws.protocol,
        );
        if (!registered) {
          await this._cache?.remove?.(identifier, CacheNamespace.Connections).catch(() => {});
          recordRejectedConnection(this._logger, {
            chargerId: ocppConnectionName,
            isKnownStation: true,
            reason: 'Failed to register connection in message router',
            remoteIp,
            protocol: ws.protocol,
            securityProfile: wsConfig.securityProfile,
            tenantId,
          });
          ws.close(1011, 'Failed to register connection in message router');
          return;
        }
      }

      this._identifierConnections.set(identifier, ws);
      this._connMeta.set(identifier, {
        connectedAt: Date.now(),
        remoteIp,
        protocol: ws.protocol,
        securityProfile: wsConfig.securityProfile ?? 0,
        tenantId: tenantId ?? 1,
        lastMessageAt: null,
        lastMessageAction: null,
        lastHeartbeatAt: null,
        closeContext: null,
      });
      this._tenantConnectionCounts.set(
        tenantId,
        (this._tenantConnectionCounts.get(tenantId) ?? 0) + 1,
      );

      ws.removeListener('close', onEarlyClose);
      this._registerWebsocketEvents(identifier, ws, pingInterval);
      ws.resume?.();

      const prevDisc = getLastDisconnectInfo(ocppConnectionName);
      const prevTxOutcome = prevDisc?.hadActiveTx
        ? await this._lookupReconnectTxOutcome(tenantId ?? 1, ocppConnectionName, prevDisc)
        : null;
      recordChargerConnected(this._logger, {
        chargerId: ocppConnectionName,
        identifier,
        protocol: ws.protocol,
        remoteIp,
        securityProfile: wsConfig.securityProfile ?? 0,
        tenantId: tenantId ?? 1,
        prevTxOutcome,
      });

      if (earlyCloseInfo || ws.readyState !== 1) {
        await this._handleWebsocketClose(
          identifier,
          earlyCloseInfo?.code ?? 1006,
          earlyCloseInfo?.reason || '',
        );
      }
    } catch (err) {
      ws.removeListener('close', onEarlyClose);
      this._logger.error?.(`Failed setting up WS connection for ${identifier}:`, err);
      ws.close(1011, `Failed to subscribe to message broker for ${identifier}`);
    }
  }

  _registerWebsocketEvents(identifier, ws, pingInterval) {
    const captureNetErr = (errObj, fallbackMsg) => {
      const meta = this._connMeta.get(identifier);
      const errCode = errObj?.code ? String(errObj.code) : '';
      const msg = errObj?.message || fallbackMsg || 'Socket error';
      if (meta && !meta.closeContext) {
        meta.closeContext = {
          initiator: errCode ? `network error (${errCode})` : 'network error',
          reasonOverride: msg,
        };
      }
    };

    ws._socket?.once?.('error', (err) => {
      captureNetErr(err, 'Socket error');
    });

    ws.onerror = (event) => {
      const errObj = event?.error || event;
      captureNetErr(errObj, event?.message || 'Socket error');
      this._logger.error?.('WS error', identifier, event?.message || errObj?.message || 'Socket error');
      try {
        ws.close(1011, errObj?.message || event?.message || 'Socket error');
      } catch {
        ws.terminate?.();
      }
    };
    ws.onmessage = (event) => {
      this._onMessage(identifier, event.data.toString(), ws.protocol);
    };

    const closeHandler = (code, reason) => {
      this._handleWebsocketClose(identifier, code, reason?.toString?.() || '');
    };
    ws.once('close', closeHandler);
    this._closeHandlers.set(identifier, closeHandler);

    ws.on('ping', (msg) => {
      ws.pong(msg);
    });

    ws.on('pong', () => {
      const pongTimeout = this._pongTimeouts.get(identifier);
      if (pongTimeout) {
        clearTimeout(pongTimeout);
        this._pongTimeouts.delete(identifier);
      }
      this._ping(identifier, ws, pingInterval, false);
    });

    this._ping(identifier, ws, pingInterval, true);
  }

  _onMessage(identifier, message, protocol) {
    const meta = this._connMeta.get(identifier);
    if (meta) {
      const nowMs = Date.now();
      meta.lastMessageAt = nowMs;
      let action = 'Frame';
      try {
        const parsed = JSON.parse(message);
        if (Array.isArray(parsed)) {
          if (parsed[0] === 2 && parsed[2]) action = String(parsed[2]);
          else if (parsed[0] === 3) action = 'CallResult';
          else if (parsed[0] === 4) action = 'CallError';
        }
      } catch {
        // non-JSON ignored; router will handle
      }
      meta.lastMessageAction = action;
      if (action === 'Heartbeat') {
        meta.lastHeartbeatAt = nowMs;
      }
    }
    this._router?.onMessage?.(identifier, message, new Date(), protocol);
    const stationId = getStationIdFromIdentifier(identifier);
    if (stationId && this._cache?.set) {
      this._cache.set(`lastPing:${stationId}`, Date.now().toString(), CacheNamespace.Connections, 300).catch(() => {});
    }
  }

  async _handleWebsocketClose(identifier, code, reason) {
    const stationId = getStationIdFromIdentifier(identifier);
    const closedTenantId = getTenantIdFromIdentifier(identifier);
    const meta = this._connMeta.get(identifier) || null;
    this._connMeta.delete(identifier);

    this._closeHandlers.delete(identifier);
    const timer = this._pingTimers.get(identifier);
    if (timer) {
      clearTimeout(timer);
      this._pingTimers.delete(identifier);
    }
    const pongTimeout = this._pongTimeouts.get(identifier);
    if (pongTimeout) {
      clearTimeout(pongTimeout);
      this._pongTimeouts.delete(identifier);
    }

    const prev = this._tenantConnectionCounts.get(closedTenantId);
    if (prev !== undefined) {
      if (prev <= 1) this._tenantConnectionCounts.delete(closedTenantId);
      else this._tenantConnectionCounts.set(closedTenantId, prev - 1);
    }
    this._identifierConnections.delete(identifier);

    // Free cache lock & router subscription immediately so rapid charger reconnects
    // are not spuriously rejected while active-session context is queried.
    const deregisterPromise = Promise.all([
      this._cache?.remove?.(identifier, CacheNamespace.Connections).catch(() => {}),
      this._router?.deregisterConnection?.(closedTenantId, stationId).catch(() => {}),
    ]);

    const activeTx = await this._lookupActiveSessionContext(closedTenantId, stationId);
    const closeCtx = meta?.closeContext || {};
    const who = closeCtx.initiator || 'charger';
    const effectiveReason = (reason && String(reason).trim() !== '' ? String(reason).trim() : closeCtx.reasonOverride) || '';

    let nextAction = 'deregistered';
    if (who === 'server shutdown') {
      nextAction = activeTx
        ? 'deregistered, server shutting down (active session interrupted)'
        : 'deregistered, server shutting down';
    } else if (who === 'replaced by a newer connection from the same charger') {
      nextAction = activeTx
        ? 'replaced by newer connection (active session preserved)'
        : 'replaced by newer connection';
    } else if (activeTx) {
      nextAction = 'grace timer started, auto-stop scheduled (60s), session marked interrupted';
    } else if (Number(code) !== 1000 && Number(code) !== 1001) {
      nextAction = 'deregistered (waiting for reconnect)';
    }

    recordChargerDisconnect(this._logger, {
      chargerId: stationId,
      identifier,
      who,
      userId: closeCtx.userId || null,
      code,
      reason: effectiveReason,
      connectedAt: meta?.connectedAt || null,
      lastMessageAt: meta?.lastMessageAt || null,
      lastMessageAction: meta?.lastMessageAction || null,
      lastHeartbeatAt: meta?.lastHeartbeatAt || null,
      remoteIp: meta?.remoteIp || 'unknown',
      protocol: meta?.protocol || 'unknown',
      securityProfile: meta?.securityProfile ?? 0,
      tenantId: meta?.tenantId ?? closedTenantId ?? 1,
      activeTx,
      nextAction,
      faultAlreadyReported: Boolean(closeCtx.faultAlreadyReported),
    });

    await deregisterPromise;
  }

  _ping(identifier, ws, pingInterval, applyJitter) {
    if (this._pingTimers.has(identifier) || !pingInterval || pingInterval <= 0) return;
    const jitter = applyJitter ? Math.random() * pingInterval * 1000 : 0;
    const sendTimer = setTimeout(() => {
      this._pingTimers.delete(identifier);
      const pongTimeout = setTimeout(() => {
        this._pongTimeouts.delete(identifier);
        const meta = this._connMeta.get(identifier);
        if (meta && !meta.closeContext) {
          meta.closeContext = {
            initiator: 'ping-pong timeout',
            reasonOverride: `No pong within ${pingInterval}s`,
            faultAlreadyReported: true,
          };
        }
        trackPongTimeout(this._logger, getStationIdFromIdentifier(identifier), pingInterval);
        ws.terminate();
      }, pingInterval * 1000);
      if (typeof pongTimeout.unref === 'function') pongTimeout.unref();
      this._pongTimeouts.set(identifier, pongTimeout);
      if (ws.readyState === WebSocket.OPEN) ws.ping();
    }, pingInterval * 1000 + jitter);
    if (typeof sendTimer.unref === 'function') sendTimer.unref();
    this._pingTimers.set(identifier, sendTimer);

    if (this._cache?.updateExpiration) {
      this._redisRetry(() =>
        this._cache.updateExpiration(identifier, pingInterval * 3, CacheNamespace.Connections),
      ).catch(() => {
        const meta = this._connMeta.get(identifier);
        if (meta && !meta.closeContext) {
          meta.closeContext = {
            initiator: 'server',
            reasonOverride: 'Failed to update cache expiration',
          };
        }
        ws.close(1011, 'Failed to update cache expiration');
      });
    }
  }

  async _extractTenantIdFromRequest(req, config) {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const segments = url.pathname.split('/').filter(Boolean);
      if (segments.length >= 2 && config.tenantPathMapping) {
        const pathSegment = segments[segments.length - 2];
        const cached = await this._cache?.get?.(
          getCacheTenantPathMappingKey(config.id, pathSegment),
          CacheNamespace.TenantPathMapping,
        );
        return cached ? Number(cached) : undefined;
      }
    } catch {
      // ignore
    }
    return undefined;
  }

  async _generateServerOptions(config) {
    const certManager = this._certManagersMap.get(config.id);
    const initialCreds =
      config.securityProfile > 1 && certManager ? await certManager.getServerOptions(config) : {};
    return {
      ...initialCreds,
      SNICallback:
        config.securityProfile > 1 && certManager
          ? async (_name, cb) => {
              try {
                const opts = await certManager.getServerOptions(config);
                cb(null, tls.createSecureContext(opts));
              } catch (err) {
                cb(err);
              }
            }
          : undefined,
      ca:
        initialCreds.ca ||
        (config.securityProfile > 2 && config.rootCACertificateFilePath
          ? await this._fileStorage?.getFile?.(config.rootCACertificateFilePath)
          : undefined),
      requestCert: config.securityProfile > 2,
      rejectUnauthorized: config.securityProfile > 2,
    };
  }

  async _createAndStartWebsocketServer(wsConfig) {
    for (const [k, v] of Object.entries(wsConfig.tenantPathMapping || {})) {
      await this._cache?.set?.(
        getCacheTenantPathMappingKey(wsConfig.id, k),
        String(v),
        CacheNamespace.TenantPathMapping,
      );
    }

    const httpServer =
      wsConfig.securityProfile > 1
        ? https.createServer(await this._generateServerOptions(wsConfig), this._onHttpRequest.bind(this))
        : http.createServer(this._onHttpRequest.bind(this));

    if (wsConfig.securityProfile > 1) {
      httpServer.on('tlsClientError', (err, tlsSocket) => {
        const cleanMsg = String(err?.message || err?.code || 'unknown').replace(/[\r\n]+/g, ' ').trim();
        recordRejectedConnection(this._logger, {
          chargerId: null,
          isKnownStation: false,
          reason: `TLS handshake error: ${cleanMsg}`,
          remoteIp: this._getRemoteIp(tlsSocket),
          securityProfile: wsConfig.securityProfile,
          tenantId: wsConfig.tenantId,
        });
      });
    }

    const wss = new WebSocketServer({
      noServer: true,
      handleProtocols: (protocols, req) =>
        this._handleProtocols(protocols, req, wsConfig.protocols, wsConfig.forceProtocol, wsConfig),
      clientTracking: false,
    });

    wss.on('connection', (ws, req) =>
      this._onConnection(ws, wsConfig, wsConfig.pingInterval || 60, req),
    );
    wss.on('error', (err) => this._logger.error?.('WSS error:', err));

    httpServer.on('upgrade', (req, socket, head) =>
      this._upgradeRequest(req, socket, head, wss, wsConfig),
    );

    return new Promise((resolve) => {
      httpServer.listen(wsConfig.port, wsConfig.host || '0.0.0.0', () => {
        const proto = wsConfig.securityProfile > 1 ? 'wss' : 'ws';
        this._logger.info?.(`WebsocketServer running on ${proto}://${wsConfig.host || '0.0.0.0'}:${wsConfig.port}/`);
        resolve(httpServer);
      });
    });
  }
}
