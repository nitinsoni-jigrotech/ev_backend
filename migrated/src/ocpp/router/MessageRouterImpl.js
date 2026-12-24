import { EventGroup, OCPPVersion, OCPP_CallAction, RegistrationStatusEnum } from '../../common/config/constants.js';
import { Op } from '../../common/db/index.js';
import { createAppModels, LocationRepository } from '../../common/models/index.js';
import { RetryMessageError } from '../../common/integrations/queue.js';
import { liveSessionEmitter } from '../../common/utils/validation.js';
import {
  clearCommandTimers,
  completeCommand,
  emitChargerStream,
  recordChargerActivity,
  recordCommandStart,
  reportChargerFault,
  trackHeartbeatCount,
} from '../utils/chargerFaultDetector.js';
import {
  AbstractMessageRouter,
  AbstractModule,
  BOOT_STATUS,
  createIdentifier,
  ErrorCode,
  getStationIdFromIdentifier,
  getTenantIdFromIdentifier,
  mapToCallAction,
  MessageOrigin,
  MessageState,
  MessageTypeId,
  NO_ACTION,
  OcppCacheNamespace,
  OcppError,
  OidcTokenProvider,
  RequestBuilder,
} from '../base.js';

export class MessageRouterImpl extends AbstractMessageRouter {
  constructor(
    config,
    cache,
    sender,
    handler,
    dispatcher,
    networkHook,
    logger = console,
    ocppValidator = null,
    locationRepository = null,
    appModels = null,
  ) {
    super(config, cache, handler, sender, networkHook, logger, ocppValidator);
    this._webhookDispatcher = dispatcher;
    this._locationRepository = locationRepository || new LocationRepository(this._logger);
    this._appModels = appModels;
    this._connectionLocks = new Map();
    if (this._config?.oidcClient) {
      this._oidcTokenProvider = new OidcTokenProvider(this._config.oidcClient, this._logger);
    }
  }

  _getAppModels() {
    if (!this._appModels) {
      this._appModels = createAppModels(this._logger);
    }
    return this._appModels;
  }

  async doesChargingStationExistByStationId(tenantId, ocppConnectionName) {
    return this._locationRepository.doesChargingStationExistByStationId(tenantId, ocppConnectionName);
  }

  _withConnectionLock(identifier, fn) {
    const prev = this._connectionLocks.get(identifier) || Promise.resolve();
    const next = prev.then(fn, fn);
    const cleanup = next.finally(() => {
      if (this._connectionLocks.get(identifier) === cleanup) {
        this._connectionLocks.delete(identifier);
      }
    });
    this._connectionLocks.set(identifier, cleanup);
    return next;
  }

  hasCommandConsumer(tenantId, ocppConnectionName) {
    return this._handler.hasConsumer?.(createIdentifier(tenantId, ocppConnectionName));
  }

  async registerConnection(tenantId, ocppConnectionName, protocol) {
    const connectionIdentifier = createIdentifier(tenantId, ocppConnectionName);
    return this._withConnectionLock(connectionIdentifier, async () => {
      const dispatcherRegistration = this._webhookDispatcher.register(tenantId, ocppConnectionName);

    const requestSubscription = this._handler.subscribe(connectionIdentifier, undefined, {
      tenantId: tenantId.toString(),
      ocppConnectionName,
      state: MessageState.Request.toString(),
      origin: MessageOrigin.ChargingStationManagementSystem.toString(),
    });

    const responseSubscription = this._handler.subscribe(connectionIdentifier, undefined, {
      tenantId: tenantId.toString(),
      ocppConnectionName,
      state: MessageState.Response.toString(),
      origin: MessageOrigin.ChargingStationManagementSystem.toString(),
    });

    const onlineCharger = this._locationRepository.setChargingStationIsOnlineAndOCPPVersion(
      tenantId,
      ocppConnectionName,
      true,
      protocol,
    );

    try {
      liveSessionEmitter.emitChargerConnected({ tenantId, stationId: ocppConnectionName });
    } catch (emitterErr) {
      this._logger?.error?.('Error emitting charger_connected event:', emitterErr);
    }

    try {
      const { Charger } = this._getAppModels();
      const chargerRows = await Charger.findAll({
        unscoped: true,
        where: {
          [Op.or]: [{ id: ocppConnectionName }, { ocppId: ocppConnectionName }],
        },
      });
      for (const ch of chargerRows) {
        if (ch.status !== 'online') {
          const patch = { status: 'online' };
          if (Array.isArray(ch.connectors) && ch.connectors.length > 0) {
            patch.connectors = ch.connectors.map((conn) => ({
              ...conn,
              status: conn.status === 'Faulted' || conn.status === 'Faulty' ? conn.status : 'Available',
            }));
          }
          await Charger.updateByPk(ch.id, patch);
        }
      }
    } catch (err) {
      this._logger?.warn?.('Could not sync Charger model status on connect:', err);
    }

    return Promise.all([
      dispatcherRegistration,
      requestSubscription,
      responseSubscription,
      onlineCharger,
    ])
      .then((resolved) => Boolean(resolved[1] && resolved[2]))
      .catch((error) => {
        this._logger.error?.(`Error registering connection for ${connectionIdentifier}:`, error);
        return false;
      });
    });
  }

  async deregisterConnection(tenantId, ocppConnectionName) {
    const connectionIdentifier = createIdentifier(tenantId, ocppConnectionName);
    return this._withConnectionLock(connectionIdentifier, async () => {
    this._webhookDispatcher.deregister(tenantId, ocppConnectionName).catch((err) => {
      this._logger.error?.('_webhookDispatcher deregister failed', err);
    });

    let protocol = null;
    try {
      const chargingStation = await this._locationRepository.readChargingStationByStationId(
        tenantId,
        ocppConnectionName,
      );
      if (chargingStation?.protocol) {
        protocol = chargingStation.protocol;
      }
    } catch (e) {
      this._logger?.warn?.(
        `Could not read charging station ${ocppConnectionName} of tenant ${tenantId}: ${e?.message}`,
      );
    }

    await this._locationRepository.setChargingStationIsOnlineAndOCPPVersion(
      tenantId,
      ocppConnectionName,
      false,
      protocol,
    );

    try {
      liveSessionEmitter.emitChargerDisconnected({ tenantId, stationId: ocppConnectionName });
    } catch (emitterErr) {
      this._logger?.error?.('Error emitting charger_disconnected event:', emitterErr);
    }

    try {
      const { Charger, Connector } = this._getAppModels();
      const chargerRows = await Charger.findAll({
        unscoped: true,
        where: {
          [Op.or]: [{ id: ocppConnectionName }, { ocppId: ocppConnectionName }],
        },
      });
      for (const ch of chargerRows) {
        const patch = { status: 'offline' };
        if (Array.isArray(ch.connectors) && ch.connectors.length > 0) {
          patch.connectors = ch.connectors.map((conn) => ({
            ...conn,
            status: 'Offline',
          }));
        }
        await Charger.updateByPk(ch.id, patch);
      }
      await Connector.updateAll({ status: 'Unavailable' }, { ocppConnectionName }).catch(() => {});
    } catch (err) {
      this._logger?.warn?.('Could not sync Charger model status on disconnect:', err);
    }

    return this._handler.unsubscribe(connectionIdentifier);
    });
  }

  async onMessage(identifier, message, timestamp, protocol) {
    const tenantId = getTenantIdFromIdentifier(identifier);
    const ocppConnectionName = getStationIdFromIdentifier(identifier);
    let success = true;
    let rpcMessage;
    let messageTypeId;
    let messageId = '-1';

    try {
      try {
        rpcMessage = JSON.parse(message);
      } catch (error) {
        this._logger.error?.(
          `Error parsing ${message} from websocket, unable to reply: ${JSON.stringify(error)}`,
        );
        throw error;
      }
      messageTypeId = rpcMessage[0];
      messageId = rpcMessage[1];
      switch (messageTypeId) {
        case MessageTypeId.Call:
          await this._onCall(identifier, rpcMessage, timestamp, protocol);
          break;
        case MessageTypeId.CallResult:
          await this._onCallResult(identifier, rpcMessage, timestamp, protocol);
          break;
        case MessageTypeId.CallError:
          await this._onCallError(identifier, rpcMessage, timestamp, protocol);
          break;
        default: {
          if (
            ![OCPPVersion.OCPP1_6, OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1].includes(protocol)
          ) {
            throw new Error(`Unknown protocol: ${protocol}`);
          }
          throw new OcppError(
            messageId,
            ErrorCode.FormatViolation,
            `Unknown message type id: ${messageTypeId}`,
            {},
          );
        }
      }
    } catch (error) {
      success = false;
      this._logger.error?.('Error processing message:', message, error);
      const action = this._getActionFromIncompletelyParsedRpcMessage(rpcMessage, messageTypeId);
      if (messageTypeId !== MessageTypeId.CallResult && messageTypeId !== MessageTypeId.CallError) {
        const callError =
          error instanceof OcppError || error?.name === 'OcppError'
            ? error.asCallError()
            : [
                MessageTypeId.CallError,
                messageId,
                ErrorCode.InternalError,
                'Unable to process message',
                { error },
              ];
        const rawMessage = JSON.stringify(callError);
        await this._sendMessage(
          identifier,
          protocol,
          action,
          MessageState.Response,
          rawMessage,
          callError,
        );
      }
      let state = MessageState.Unknown;
      if (messageTypeId === MessageTypeId.Call) state = MessageState.Request;
      else if (messageTypeId === MessageTypeId.CallResult || messageTypeId === MessageTypeId.CallError) {
        state = MessageState.Response;
      }

      await this._webhookDispatcher.dispatchMessageReceivedUnparsed(
        tenantId,
        ocppConnectionName,
        message,
        timestamp.toISOString(),
        protocol,
        action,
        state,
      );
    }

    this._locationRepository
      .updateChargingStationTimestamp(tenantId, ocppConnectionName, timestamp.toISOString())
      .catch((error) => {
        this._logger.error?.(`Failed to update latestOcppMessageTimestamp for ${identifier}:`, error);
      });

    return success;
  }

  async sendCall(
    ocppConnectionName,
    tenantId,
    protocol,
    action,
    payload,
    correlationId = `msg-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000)}`,
    _origin,
  ) {
    const identifier = createIdentifier(tenantId, ocppConnectionName);
    const transactionNamespace = OcppCacheNamespace.Transactions + identifier;
    const message = [MessageTypeId.Call, correlationId, action, payload];

    if (!(await this._sendCallIsAllowed(identifier, protocol, message))) {
      completeCommand(this._logger, correlationId, {
        chargerId: ocppConnectionName,
        action,
        result: 'Rejected',
        reason: 'RegistrationStatus Rejected',
        rejected: true,
      });
      return { success: false };
    }

    let isBlocked = await this._cache.existsAnyInNamespace(transactionNamespace);

    const isPriorityCommand =
      action === OCPP_CallAction.RemoteStartTransaction ||
      action === OCPP_CallAction.RequestStartTransaction ||
      action === OCPP_CallAction.RemoteStopTransaction ||
      action === OCPP_CallAction.RequestStopTransaction ||
      action === OCPP_CallAction.ClearChargingProfile ||
      action === OCPP_CallAction.SetChargingProfile ||
      action === OCPP_CallAction.UnlockConnector;

    if (isBlocked && isPriorityCommand) {
      this._logger.warn?.(
        `[LOCK RECOVERY] Priority command ${action} for ${ocppConnectionName} overriding stale lock.`,
      );
      isBlocked = false;
    }

    if (isBlocked) {
      const isDuplicate = await this._cache.exists(correlationId, transactionNamespace);
      if (isDuplicate) {
        this._logger.info?.(
          `[COMMAND CORRELATION] Retry detected for MsgId: ${correlationId} (${action}) on ${ocppConnectionName}. Ignoring duplicate outbound request.`,
        );
        return { success: true };
      }
      this._logger.warn?.(
        `[COMMAND BLOCKED] Call already in progress on ${ocppConnectionName} for action ${action}. Throwing retry exception.`,
      );
      await new Promise((resolve) => setTimeout(resolve, 500));
      throw new RetryMessageError('Call already in progress');
    }

    const cacheTimestamp = new Date();
    const lockTtlSeconds = Math.min(15, this._config?.maxCallLengthSeconds || 15);
    const timeoutMs = Math.max(20, Math.round((this._config?.maxCallLengthSeconds || 15) * 1000));
    await this._cache.set(
      correlationId,
      `${action}@${cacheTimestamp.toISOString()}`,
      transactionNamespace,
      lockTtlSeconds,
    );
    recordCommandStart(correlationId, {
      action,
      payload,
      chargerId: ocppConnectionName,
      protocol,
      logger: this._logger,
      timeoutMs,
    });
    const rawEnabled = Boolean(this._logger?.isRawFramesEnabledFor?.(ocppConnectionName));
    emitChargerStream(
      this._logger,
      ocppConnectionName,
      'frames',
      'info',
      rawEnabled
        ? `[OUTBOUND] Call action=${action} msgId=${correlationId} frame=${JSON.stringify(payload ?? {})}`
        : `[OUTBOUND] Call action=${action} msgId=${correlationId}`,
      { chargerId: ocppConnectionName },
    );
    const rawMessage = JSON.stringify(message);

    let successTimestamp;
    try {
      successTimestamp = await this._sendMessage(
        identifier,
        protocol,
        action,
        MessageState.Request,
        rawMessage,
        message,
      );
      if (!successTimestamp) {
        completeCommand(this._logger, correlationId, {
          chargerId: ocppConnectionName,
          action,
          result: 'Failed',
          reason: 'Transport send returned failure',
          rejected: true,
        });
      }
    } catch (error) {
      await this._cache.remove(correlationId, transactionNamespace);
      completeCommand(this._logger, correlationId, {
        chargerId: ocppConnectionName,
        action,
        result: 'Failed',
        reason: error?.message || String(error),
        rejected: true,
      });
      this._logger.error?.(`[COMMAND ERROR] Exception sending call, lock removed for ${correlationId}`, error);
      throw error;
    }

    if (successTimestamp === undefined) {
      await this._cache.remove(correlationId, transactionNamespace);
    }
    return { success: Boolean(successTimestamp) };
  }

  async sendCallResult(
    correlationId,
    ocppConnectionName,
    tenantId,
    protocol,
    action,
    payload,
    _origin,
  ) {
    const message = [MessageTypeId.CallResult, correlationId, payload];
    const identifier = createIdentifier(tenantId, ocppConnectionName);

    const cachedActionTimestamp = await this._cache.get(
      correlationId,
      OcppCacheNamespace.Transactions + identifier,
    );
    if (!cachedActionTimestamp) {
      this._logger.error?.('Failed to send callResult due to missing message id', identifier, message);
      return { success: false };
    }
    const [cachedAction, cachedTimestamp] = cachedActionTimestamp.split(/@(.*)/);
    if (cachedAction === action) {
      const rawMessage = JSON.stringify(message);
      const [sentTs, removed] = await Promise.all([
        this._sendMessage(
          identifier,
          protocol,
          cachedAction,
          MessageState.Response,
          rawMessage,
          message,
          cachedTimestamp,
        ),
        this._cache.remove(correlationId, OcppCacheNamespace.Transactions + identifier),
      ]);
      return { success: Boolean(sentTs) && Boolean(removed) };
    }
    this._logger.error?.(
      'Failed to send callResult due to mismatched action',
      identifier,
      cachedActionTimestamp,
      message,
    );
    return { success: false };
  }

  async sendCallError(
    correlationId,
    ocppConnectionName,
    tenantId,
    protocol,
    action,
    error,
    _origin,
  ) {
    const message = error.asCallError();
    const identifier = createIdentifier(tenantId, ocppConnectionName);

    const cachedActionTimestamp = await this._cache.get(
      correlationId,
      OcppCacheNamespace.Transactions + identifier,
    );
    if (!cachedActionTimestamp) {
      this._logger.error?.('Failed to send callError due to missing message id', identifier, message);
      return { success: false };
    }
    const [cachedAction, cachedTimestamp] = cachedActionTimestamp.split(/@(.*)/);
    if (cachedAction === action) {
      const rawMessage = JSON.stringify(message);
      const [sentTs, removed] = await Promise.all([
        this._sendMessage(
          identifier,
          protocol,
          cachedAction,
          MessageState.Response,
          rawMessage,
          message,
          cachedTimestamp,
        ),
        this._cache.remove(correlationId, OcppCacheNamespace.Transactions + identifier),
      ]);
      return { success: Boolean(sentTs) && Boolean(removed) };
    }
    this._logger.error?.(
      'Failed to send callError due to mismatched action',
      identifier,
      cachedActionTimestamp,
      message,
    );
    return { success: false };
  }

  async shutdown() {
    clearCommandTimers();
    this._webhookDispatcher?.shutdown?.();
    await this._sender?.shutdown?.();
    await this._handler?.shutdown?.();
  }

  async _onCall(identifier, message, timestamp, protocol) {
    const messageId = message[1];
    const tenantId = getTenantIdFromIdentifier(identifier);
    const ocppConnectionName = getStationIdFromIdentifier(identifier);
    let action = message[2];

    if (action === 'Heartbeat') {
      trackHeartbeatCount(this._logger, ocppConnectionName);
    } else {
      recordChargerActivity(this._logger, ocppConnectionName, { action });
      const rawEnabled = Boolean(this._logger?.isRawFramesEnabledFor?.(ocppConnectionName));
      emitChargerStream(
        this._logger,
        ocppConnectionName,
        'frames',
        'info',
        rawEnabled
          ? `[INBOUND] Call action=${action} msgId=${messageId} frame=${JSON.stringify(message[3] ?? {})}`
          : `[INBOUND] Call action=${action} msgId=${messageId}`,
        { chargerId: ocppConnectionName },
      );
    }

    action = mapToCallAction(protocol, action);
    const isAllowed = await this._onCallIsAllowed(action, identifier);
    if (!isAllowed) {
      throw new OcppError(messageId, ErrorCode.SecurityError, `Action ${action} not allowed`);
    }

    const { isValid, errors } = this._validateCall(identifier, message, protocol);
    if (!isValid || errors) {
      const firstErr = Array.isArray(errors) && errors[0]
        ? `${errors[0].instancePath || errors[0].schemaPath || 'payload'} ${errors[0].message || ''}`.trim()
        : 'unknown schema error';
      if (action === 'MeterValues') {
        emitChargerStream(
          this._logger,
          ocppConnectionName,
          'frames',
          'warn',
          `[OCPP SCHEMA WARN] MeterValues schema mismatch (${firstErr}) — processing for hardware compatibility`,
        );
      } else {
        emitChargerStream(
          this._logger,
          ocppConnectionName,
          'frames',
          'warn',
          `[OCPP SCHEMA FAILED] action=${action} msgId=${messageId} reason=${firstErr} frame=${JSON.stringify(message[3] ?? {})}`,
        );
        reportChargerFault(this._logger, ocppConnectionName, {
          severity: 'warn',
          code: 'SCHEMA_FORMAT_VIOLATION',
          component: String(action),
          message: `Inbound ${action} schema validation failed: ${firstErr}`,
        });
        throw new OcppError(messageId, ErrorCode.FormatViolation, 'Invalid message format', { errors });
      }
    }

    await this._cache
      .setIfNotExist(
        messageId,
        `${action}@${timestamp.toISOString()}`,
        OcppCacheNamespace.Transactions + identifier,
        this._config?.maxCallLengthSeconds,
      )
      .catch(() => {});

    try {
      const confirmation = await this._routeCall(identifier, message, timestamp, protocol);
      if (!confirmation?.success) {
        throw new OcppError(messageId, ErrorCode.InternalError, 'Call failed', {
          details: confirmation?.payload,
        });
      }
    } catch (error) {
      const callError =
        error instanceof OcppError || error?.name === 'OcppError'
          ? error
          : new OcppError(messageId, ErrorCode.InternalError, 'Call failed', { details: error });
      try {
        await this.sendCallError(messageId, ocppConnectionName, tenantId, protocol, action, callError);
      } finally {
        await this._cache
          .remove(messageId, OcppCacheNamespace.Transactions + identifier)
          .catch(() => {});
      }
    }
  }

  async _onCallResult(identifier, message, timestamp, protocol) {
    const messageId = message[1];
    const cachedActionTimestamp = await this._cache.get(
      messageId,
      OcppCacheNamespace.Transactions + identifier,
    );
    await this._cache.remove(messageId, OcppCacheNamespace.Transactions + identifier).catch(() => {});

    if (!cachedActionTimestamp) {
      const station = getStationIdFromIdentifier(identifier);
      emitChargerStream(
        this._logger,
        station,
        'frames',
        'warn',
        `[OCPP COMMAND TIMEOUT] msgId=${messageId} CallResult arrived after expiry or unknown MsgId frame=${JSON.stringify(message[2] ?? {})}`,
      );
      completeCommand(this._logger, messageId, {
        chargerId: station,
        action: 'Unknown',
        result: 'Timeout',
        reason: 'CallResult arrived after expiry or unknown MsgId',
        rejected: true,
      });
      throw new OcppError(
        messageId,
        ErrorCode.InternalError,
        'MessageId not found, call may have timed out',
        { maxCallLengthSeconds: this._config?.maxCallLengthSeconds },
      );
    }

    const [action, cachedTimestamp] = cachedActionTimestamp.split(/@(.*)/);
    const duration = timestamp.getTime() - new Date(cachedTimestamp).getTime();
    const tenantId = getTenantIdFromIdentifier(identifier);
    const ocppConnectionName = getStationIdFromIdentifier(identifier);
    const respPayload = message[2];
    const respStatus = respPayload?.status || (Array.isArray(respPayload) ? respPayload?.[0]?.status : undefined) || 'Accepted';
    const isRejected = /reject|fail|block|fault|notsupported|unknown/i.test(String(respStatus));
    const rawEnabled = Boolean(this._logger?.isRawFramesEnabledFor?.(ocppConnectionName));

    if (action === 'Heartbeat') {
      trackHeartbeatCount(this._logger, ocppConnectionName);
    } else {
      recordChargerActivity(this._logger, ocppConnectionName, { action: `${action}Result` });
      emitChargerStream(
        this._logger,
        ocppConnectionName,
        'frames',
        isRejected ? 'warn' : 'info',
        rawEnabled || isRejected
          ? `[INBOUND] CallResult action=${action} msgId=${messageId} status=${respStatus} latency=${duration}ms frame=${JSON.stringify(respPayload ?? {})}`
          : `[INBOUND] CallResult action=${action} msgId=${messageId} status=${respStatus} latency=${duration}ms`,
        { chargerId: ocppConnectionName },
      );
    }

    completeCommand(this._logger, messageId, {
      chargerId: ocppConnectionName,
      action,
      result: String(respStatus),
      latencyMs: duration,
      rejected: isRejected,
      reason: isRejected ? (respPayload?.statusInfo?.reasonCode || respPayload?.statusInfo?.additionalInfo || String(respStatus)) : null,
    });

    const mappedAction = mapToCallAction(protocol, action);
    const { isValid, errors } = this._validateCallResult(identifier, mappedAction, message, protocol);
    if (!isValid || errors) {
      throw new OcppError(messageId, ErrorCode.FormatViolation, 'Invalid message format', { errors });
    }

    const confirmation = await this._routeCallResult(
      identifier,
      message,
      mappedAction,
      timestamp,
      protocol,
    );
    if (!confirmation?.success) {
      throw new OcppError(messageId, ErrorCode.InternalError, 'CallResult failed', {
        details: confirmation?.payload,
      });
    }
  }

  async _onCallError(identifier, message, timestamp, protocol) {
    const messageId = message[1];
    const cachedActionTimestamp = await this._cache.get(
      messageId,
      OcppCacheNamespace.Transactions + identifier,
    );
    await this._cache.remove(messageId, OcppCacheNamespace.Transactions + identifier).catch(() => {});

    if (!cachedActionTimestamp) {
      const station = getStationIdFromIdentifier(identifier);
      emitChargerStream(
        this._logger,
        station,
        'frames',
        'error',
        `[CallError] [TIMEOUT/UNKNOWN] msgId=${messageId} code=${message[2]} desc=${message[3] || ''} details=${JSON.stringify(message[4] ?? {})}`,
      );
      completeCommand(this._logger, messageId, {
        chargerId: station,
        action: 'Unknown',
        result: `Timeout/${message[2]}`,
        reason: message[3] || 'CallError arrived after expiry or unknown MsgId',
        rejected: true,
      });
      throw new OcppError(
        messageId,
        ErrorCode.InternalError,
        'MessageId not found, call may have timed out',
        { maxCallLengthSeconds: this._config?.maxCallLengthSeconds },
      );
    }

    const [action, cachedTimestamp] = cachedActionTimestamp.split(/@(.*)/);
    const duration = timestamp.getTime() - new Date(cachedTimestamp).getTime();
    const ocppConnectionName = getStationIdFromIdentifier(identifier);

    // CallError ALWAYS gets full frame in frames.log, commands.log failure, and fault alerts
    emitChargerStream(
      this._logger,
      ocppConnectionName,
      'frames',
      'error',
      `[CallError] action=${action} msgId=${messageId} latency=${duration}ms code=${message[2]} desc=${message[3] || 'no description'} details=${JSON.stringify(message[4] ?? {})}`,
      { chargerId: ocppConnectionName },
    );
    completeCommand(this._logger, messageId, {
      chargerId: ocppConnectionName,
      action,
      result: `CallError(${message[2]})`,
      latencyMs: duration,
      reason: message[3] || String(message[2]),
      rejected: true,
    });
    reportChargerFault(this._logger, ocppConnectionName, {
      severity: 'error',
      code: String(message[2] || 'CallError'),
      component: String(action),
      message: `${action} returned CallError (${message[2]}): ${message[3] || 'no description'}`,
    });

    await this._routeCallError(
      identifier,
      message,
      mapToCallAction(protocol, action),
      timestamp,
      protocol,
    );
  }

  async _onCallIsAllowed(action, identifier) {
    const blacklisted = await this._cache.exists(action, identifier);
    return !blacklisted;
  }

  async _sendMessage(
    identifier,
    protocol,
    action,
    state,
    rawMessage,
    rpcMessage,
    receivedIsoTimestamp,
  ) {
    try {
      await this._networkHook(identifier, rawMessage);
    } catch (error) {
      const stationId = getStationIdFromIdentifier(identifier);
      emitChargerStream(
        this._logger,
        stationId,
        'connection',
        'warn',
        `[4G SOCKET RETRY] Initial network send failed for ${identifier} (${action}): ${error?.message || error}. Retrying in 1.5s...`,
      );
      await new Promise((resolve) => setTimeout(resolve, 1500));
      try {
        await this._networkHook(identifier, rawMessage);
      } catch (retryError) {
        const reason = retryError?.message || String(retryError);
        const offlineHint = /not found|not ready|cannot identify|closed/i.test(reason)
          ? 'charger not connected'
          : 'socket send failure';
        emitChargerStream(
          this._logger,
          stationId,
          'connection',
          'error',
          `[OCPP SEND FAILED] Station: ${identifier} | Action: ${action} | ${offlineHint}: ${reason}`,
        );
        return undefined;
      }
    }
    const sentTimestamp = new Date();
    if (receivedIsoTimestamp) {
      const receivedTimestamp = new Date(receivedIsoTimestamp);
      this._logger.debug?.(
        `Message sent successfully. Time taken since received: ${sentTimestamp.getTime() - receivedTimestamp.getTime()} ms`,
      );
    }
    this._webhookDispatcher
      .dispatchMessageSent(
        identifier,
        action,
        state,
        sentTimestamp.toISOString(),
        protocol,
        rpcMessage,
      )
      .catch(() => {});
    return sentTimestamp;
  }

  async _sendCallIsAllowed(identifier, protocol, message) {
    const status = await this._cache.get(BOOT_STATUS, identifier);
    if (
      status === RegistrationStatusEnum.Rejected &&
      !(
        mapToCallAction(protocol, message[2]) === OCPP_CallAction.TriggerMessage &&
        message[3]?.requestedMessage === 'BootNotification'
      )
    ) {
      return false;
    }
    return true;
  }

  async _routeCall(connectionIdentifier, message, timestamp, protocol) {
    const messageId = message[1];
    const action = mapToCallAction(protocol, message[2]);
    const payload = message[3];
    const tenantId = getTenantIdFromIdentifier(connectionIdentifier);
    const ocppConnectionName = getStationIdFromIdentifier(connectionIdentifier);
    const msg = RequestBuilder.buildCall(
      ocppConnectionName,
      messageId,
      tenantId,
      action,
      payload,
      EventGroup.Router,
      MessageOrigin.ChargingStation,
      protocol,
      timestamp,
    );
    return this._emitMessage(msg, message);
  }

  async _routeCallResult(connectionIdentifier, message, action, timestamp, protocol) {
    const messageId = message[1];
    const payload = message[2];
    const tenantId = getTenantIdFromIdentifier(connectionIdentifier);
    const ocppConnectionName = getStationIdFromIdentifier(connectionIdentifier);
    const msg = RequestBuilder.buildCallResult(
      ocppConnectionName,
      messageId,
      tenantId,
      action,
      payload,
      EventGroup.Router,
      MessageOrigin.ChargingStation,
      protocol,
      timestamp,
    );
    return this._emitMessage(msg, message);
  }

  async _routeCallError(connectionIdentifier, message, action, timestamp, protocol) {
    const messageId = message[1];
    const payload = new OcppError(messageId, message[2], message[3], message[4]);
    const tenantId = getTenantIdFromIdentifier(connectionIdentifier);
    const ocppConnectionName = getStationIdFromIdentifier(connectionIdentifier);
    const msg = RequestBuilder.buildCallError(
      ocppConnectionName,
      messageId,
      tenantId,
      action,
      payload,
      EventGroup.Router,
      MessageOrigin.ChargingStation,
      protocol,
      timestamp,
    );
    this._handleMessageApiCallback(msg).catch((err) => {
      this._logger.error?.('_handleMessageApiCallback failed', err);
    });
    return this._emitMessage(msg, message);
  }

  async _emitMessage(message, rpcMessage) {
    let confirmation;
    if (message.payload instanceof OcppError || message.payload?.name === 'OcppError') {
      this._logger.warn?.('OCPP Error routing not implemented');
      confirmation = { success: false };
    } else {
      confirmation = await this._sender.send(message);
    }
    await this._webhookDispatcher.dispatchMessageReceived(
      message.context.tenantId,
      message.context.ocppConnectionName,
      message.context.timestamp,
      message.protocol,
      message.action,
      message.state,
      rpcMessage,
    );
    return confirmation;
  }

  async _handleMessageApiCallback(message) {
    const url = await this._cache.get(
      message.context.correlationId,
      AbstractModule.CALLBACK_URL_CACHE_PREFIX + message.context.ocppConnectionName,
    );
    if (url) {
      const headers = { 'Content-Type': 'application/json' };
      if (this._oidcTokenProvider) {
        try {
          headers.Authorization = `Bearer ${await this._oidcTokenProvider.getToken()}`;
        } catch (error) {
          this._logger.error?.('Failed to get OIDC token for callback:', error);
          return;
        }
      }
      await fetch(url, { method: 'POST', headers, body: JSON.stringify(message.payload) });
    }
  }

  _getActionFromIncompletelyParsedRpcMessage(rpcMessage, messageTypeId) {
    if (messageTypeId === MessageTypeId.Call) {
      return rpcMessage && rpcMessage.length > 2 ? rpcMessage[2] : NO_ACTION;
    }
    return NO_ACTION;
  }
}
