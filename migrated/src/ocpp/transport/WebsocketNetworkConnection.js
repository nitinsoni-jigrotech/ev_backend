import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import { WebSocket, WebSocketServer } from 'ws';
import { hasDbPool, queryOne } from '../../common/db/index.js';
import { CacheNamespace } from '../../common/integrations/cache.js';
import {
  createIdentifier,
  getCacheTenantPathMappingKey,
  getStationIdFromIdentifier,
  getTenantIdFromIdentifier,
} from '../base.js';
import { emitChargerStream, reportChargerFault, trackPongTimeout } from '../utils/chargerFaultDetector.js';
import { UpgradeAuthenticationError, getClientIdFromUrl } from './authenticator.js';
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

  async disconnect(tenantId, ocppConnectionName) {
    const identifier = createIdentifier(tenantId, ocppConnectionName);
    const ws = this._identifierConnections.get(identifier);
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
      ws.close(1001, 'Server shutting down');
      closePromises.push(this._handleWebsocketClose(identifier, 1001, 'Server shutting down'));
    }
    await Promise.all(closePromises);
    for (const srv of this._httpServersMap.values()) {
      srv.closeIdleConnections?.();
      await new Promise((resolve) => srv.close(() => resolve()));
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

  _handleProtocols(protocols, _req, wsServerProtocols = [], forceProtocol) {
    if (forceProtocol) {
      if (protocols.has(forceProtocol) && wsServerProtocols.includes(forceProtocol)) {
        return forceProtocol;
      }
      this._logger.warn?.(
        `Protocol mismatch: requested=[${Array.from(protocols || []).join(',')}] expected=${forceProtocol}`,
      );
      return false;
    }
    for (const proto of wsServerProtocols) {
      if (protocols.has(proto)) return proto;
    }
    this._logger.warn?.(
      `Protocol mismatch: requested=[${Array.from(protocols || []).join(',')}] supported=[${wsServerProtocols.join(',')}]`,
    );
    return false;
  }

  async _upgradeRequest(req, socket, head, wss, wsConfig) {
    if (this._connectionManager && !this._connectionManager.isConnected()) {
      this._logger.warn?.(`Rejecting connection for ${getClientIdFromUrl(req.url)}: RabbitMQ broker disconnected`);
      this._terminateConnectionServiceUnavailable(socket);
      return;
    }

    try {
      const resolvedTenantId = wsConfig.dynamicTenantResolution
        ? await this._extractTenantIdFromRequest(req, wsConfig)
        : wsConfig.tenantId;

      if (resolvedTenantId === undefined) {
        const station = getClientIdFromUrl(req.url) || '_unassigned';
        emitChargerStream(
          this._logger,
          station,
          'connection',
          'warn',
          `[OCPP AUTH ERROR] tenant/identifier mismatch for ${req.url}: no valid tenant path provided`,
        );
        throw new UpgradeAuthenticationError(
          'Tenant resolution failed: no valid tenant path provided',
        );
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
      const station = getClientIdFromUrl(req.url) || '_unassigned';
      emitChargerStream(
        this._logger,
        station,
        'connection',
        'warn',
        `Rejecting connection for ${station}: ${error?.message || error} remoteIp=${req.socket?.remoteAddress || 'unknown'}`,
      );
    }
  }

  async _onConnection(ws, wsConfig, pingInterval, req) {
    if (!ws.protocol) {
      this._logger.warn?.(
        `Rejecting connection for ${getClientIdFromUrl(req.url)}: Protocol not specified`,
      );
      ws.close(1002, 'Protocol not specified');
      return;
    }

    ws.pause?.();
    const ocppConnectionName = getClientIdFromUrl(req.url);
    const tenantId = req.__resolvedTenantId ?? wsConfig.tenantId;
    const checker =
      this._doesChargingStationExistByStationId ||
      this._router?.doesChargingStationExistByStationId?.bind(this._router);

    if (checker) {
      const exists = await checker(tenantId, ocppConnectionName);
      if (!exists && !wsConfig.allowUnknownChargingStations) {
        emitChargerStream(
          this._logger,
          ocppConnectionName,
          'connection',
          'warn',
          `Rejecting connection for ${ocppConnectionName} (tenant=${tenantId}): Unknown charging station remoteIp=${req.socket?.remoteAddress || 'unknown'}`,
        );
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
      staleWs.terminate();
      await this._handleWebsocketClose(identifier, 1006, 'Replaced by new connection');
    }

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
          ws.close(1011, 'Failed to register connection in message router');
          return;
        }
      }

      this._identifierConnections.set(identifier, ws);
      this._tenantConnectionCounts.set(
        tenantId,
        (this._tenantConnectionCounts.get(tenantId) ?? 0) + 1,
      );

      this._registerWebsocketEvents(identifier, ws, pingInterval);
      ws.resume?.();
      emitChargerStream(
        this._logger,
        ocppConnectionName,
        'connection',
        'info',
        `Successfully connected new charging station ${identifier} (${ws.protocol}) remoteIp=${req.socket?.remoteAddress || 'unknown'}`,
      );
    } catch (err) {
      this._logger.error?.(`Failed setting up WS connection for ${identifier}:`, err);
      ws.close(1011, `Failed to subscribe to message broker for ${identifier}`);
    }
  }

  _registerWebsocketEvents(identifier, ws, pingInterval) {
    ws.onerror = (event) => {
      this._logger.error?.('WS error', identifier, event?.message);
      ws.close(1011, event?.message || 'Socket error');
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
    this._router?.onMessage?.(identifier, message, new Date(), protocol);
    const stationId = getStationIdFromIdentifier(identifier);
    if (stationId && this._cache?.set) {
      this._cache.set(`lastPing:${stationId}`, Date.now().toString(), CacheNamespace.Connections, 300).catch(() => {});
    }
  }

  async _handleWebsocketClose(identifier, code, reason) {
    const stationId = getStationIdFromIdentifier(identifier);
    emitChargerStream(
      this._logger,
      stationId,
      'connection',
      'info',
      `Connection closed for ${identifier} (code=${code ?? 'unknown'}, reason=${reason || 'none'})`,
    );
    if (code !== 1000 && code !== 1001 && hasDbPool()) {
      const closedTenantId = getTenantIdFromIdentifier(identifier);
      queryOne(
        `SELECT "transactionId" FROM "Transactions" WHERE "tenantId" = $1 AND "ocppConnectionName" = $2 AND "isActive" = true LIMIT 1`,
        [closedTenantId, stationId],
      )
        .then((activeTx) => {
          if (activeTx) {
            reportChargerFault(this._logger, stationId, {
              severity: 'error',
              code: 'UNEXPECTED_DISCONNECT_ACTIVE_TX',
              component: 'Websocket',
              message: `Unexpected disconnect during active tx=${activeTx.transactionId} (code=${code ?? 'unknown'}, reason=${reason || 'none'})`,
            });
          }
        })
        .catch(() => {});
    }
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

    const closedTenantId = getTenantIdFromIdentifier(identifier);
    const prev = this._tenantConnectionCounts.get(closedTenantId);
    if (prev !== undefined) {
      if (prev <= 1) this._tenantConnectionCounts.delete(closedTenantId);
      else this._tenantConnectionCounts.set(closedTenantId, prev - 1);
    }
    this._identifierConnections.delete(identifier);

    await this._cache?.remove?.(identifier, CacheNamespace.Connections).catch(() => {});
    await this._router?.deregisterConnection?.(closedTenantId, getStationIdFromIdentifier(identifier)).catch(() => {});
  }

  _ping(identifier, ws, pingInterval, applyJitter) {
    if (this._pingTimers.has(identifier) || !pingInterval || pingInterval <= 0) return;
    const jitter = applyJitter ? Math.random() * pingInterval * 1000 : 0;
    const sendTimer = setTimeout(() => {
      this._pingTimers.delete(identifier);
      const pongTimeout = setTimeout(() => {
        this._pongTimeouts.delete(identifier);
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

    const wss = new WebSocketServer({
      noServer: true,
      handleProtocols: (protocols, req) =>
        this._handleProtocols(protocols, req, wsConfig.protocols, wsConfig.forceProtocol),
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
