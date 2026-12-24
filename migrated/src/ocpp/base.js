import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { queryOne } from '../common/db/index.js';
import { CacheNamespace } from '../common/integrations/cache.js';
import { OCPPVersion, OCPP_CallAction, DEFAULT_TENANT_ID } from '../common/config/constants.js';
import { getLogContext } from '../common/utils/logger.js';
import { completeCommand, emitChargerStream, recordCommandStart, reportChargerFault } from './utils/chargerFaultDetector.js';
import { OCPPValidator } from './validation/ocppValidator.js';

export const BOOT_STATUS = 'boot_status';
export const NO_ACTION = 'NoAction';
export const IDENTIFIER_DELIMITER = ':';
export const PATH_DELIMITER = ':';

export const MessageOrigin = Object.freeze({
  ChargingStation: 'cs',
  ChargingStationManagementSystem: 'csms',
});

export const MessageState = Object.freeze({
  Request: 1,
  Response: 2,
  Unknown: 0,
});

export const MessageTypeId = Object.freeze({
  Call: 2,
  CallResult: 3,
  CallError: 4,
});

export const OcppCacheNamespace = Object.freeze({
  ...CacheNamespace,
  CentralSystem: 'csms',
  ChargingStation: 'cs',
  Protocol: 'prtcl',
  Other: 'other',
});

export const ErrorCode = Object.freeze({
  FormatViolation: 'FormatViolation',
  FormationViolation: 'FormationViolation',
  NotImplemented: 'NotImplemented',
  ProtocolError: 'ProtocolError',
  GenericError: 'GenericError',
  InternalError: 'InternalError',
  MessageTypeNotSupported: 'MessageTypeNotSupported',
  NotSupported: 'NotSupported',
  OccurrenceConstraintViolation: 'OccurrenceConstraintViolation',
  PropertyConstraintViolation: 'PropertyConstraintViolation',
  RpcFrameworkError: 'RpcFrameworkError',
  SecurityError: 'SecurityError',
  TypeConstraintViolation: 'TypeConstraintViolation',
});

export const AuthorizationStatusEnum = Object.freeze({
  Accepted: 'Accepted',
  Blocked: 'Blocked',
  ConcurrentTx: 'ConcurrentTx',
  Expired: 'Expired',
  Invalid: 'Invalid',
  NoCredit: 'NoCredit',
  NotAllowedTypeEVSE: 'NotAllowedTypeEVSE',
  NotAtThisLocation: 'NotAtThisLocation',
  NotAtThisTime: 'NotAtThisTime',
  Unknown: 'Unknown',
});

export const IdTokenEnum = Object.freeze({
  Central: 'Central',
  DirectPayment: 'DirectPayment',
  eMAID: 'eMAID',
  EVCCID: 'EVCCID',
  ISO14443: 'ISO14443',
  ISO15693: 'ISO15693',
  KeyCode: 'KeyCode',
  Local: 'Local',
  MacAddress: 'MacAddress',
  NoAuthorization: 'NoAuthorization',
  Other: 'Other',
  VIN: 'VIN',
});

export const ChargingStationSequenceTypeEnum = Object.freeze({
  customerInformation: 'customerInformation',
  getBaseReport: 'getBaseReport',
  getChargingProfiles: 'getChargingProfiles',
  getDisplayMessages: 'getDisplayMessages',
  getLog: 'getLog',
  getMonitoringReport: 'getMonitoringReport',
  getReport: 'getReport',
  publishFirmware: 'publishFirmware',
  remoteStartId: 'remoteStartId',
  transactionId: 'transactionId',
  updateFirmware: 'updateFirmware',
});

export class OcppError extends Error {
  constructor(messageId, errorCode, errorDescription, errorDetails = {}) {
    super(errorDescription);
    this.name = 'OcppError';
    this._messageId = messageId;
    this._errorCode = errorCode;
    this._errorDescription = String(errorDescription ?? '');
    this._errorDetails = errorDetails;
    Object.defineProperty(this, 'message', {
      value: this._errorDescription,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  toJSON() {
    return {
      name: this.name,
      message: this._errorDescription || this.message,
      _messageId: this._messageId,
      _errorCode: this._errorCode,
      _errorDescription: this._errorDescription,
      _errorDetails: this._errorDetails,
    };
  }

  asCallError() {
    return [
      MessageTypeId.CallError,
      this._messageId,
      this._errorCode,
      this._errorDescription || this.message,
      this._errorDetails,
    ];
  }
}

const OCPP_BASE_CALL_ACTIONS = new Set([
  OCPP_CallAction.Authorize,
  OCPP_CallAction.BootNotification,
  OCPP_CallAction.CancelReservation,
  OCPP_CallAction.ChangeAvailability,
  OCPP_CallAction.ClearCache,
  OCPP_CallAction.ClearChargingProfile,
  OCPP_CallAction.DataTransfer,
  OCPP_CallAction.FirmwareStatusNotification,
  OCPP_CallAction.GetCompositeSchedule,
  OCPP_CallAction.GetConfiguration,
  OCPP_CallAction.GetLocalListVersion,
  OCPP_CallAction.Heartbeat,
  OCPP_CallAction.MeterValues,
  OCPP_CallAction.ReserveNow,
  OCPP_CallAction.Reset,
  OCPP_CallAction.SendLocalList,
  OCPP_CallAction.SetChargingProfile,
  OCPP_CallAction.StartTransaction,
  OCPP_CallAction.StatusNotification,
  OCPP_CallAction.StopTransaction,
  OCPP_CallAction.TriggerMessage,
  OCPP_CallAction.UnlockConnector,
  OCPP_CallAction.UpdateFirmware,
]);

const OCPP1_6_CALL_ACTIONS = new Set([
  ...OCPP_BASE_CALL_ACTIONS,
  OCPP_CallAction.ChangeConfiguration,
  OCPP_CallAction.DiagnosticsStatusNotification,
  OCPP_CallAction.GetDiagnostics,
  OCPP_CallAction.RemoteStartTransaction,
  OCPP_CallAction.RemoteStopTransaction,
  OCPP_CallAction.SignedUpdateFirmware,
]);

const OCPP2_0_1_CALL_ACTIONS = new Set([
  ...OCPP_BASE_CALL_ACTIONS,
  OCPP_CallAction.CertificateSigned,
  OCPP_CallAction.ClearDisplayMessage,
  OCPP_CallAction.ClearedChargingLimit,
  OCPP_CallAction.ClearVariableMonitoring,
  OCPP_CallAction.CostUpdated,
  OCPP_CallAction.CustomerInformation,
  OCPP_CallAction.DeleteCertificate,
  OCPP_CallAction.Get15118EVCertificate,
  OCPP_CallAction.GetBaseReport,
  OCPP_CallAction.GetCertificateStatus,
  OCPP_CallAction.GetChargingProfiles,
  OCPP_CallAction.GetDisplayMessages,
  OCPP_CallAction.GetInstalledCertificateIds,
  OCPP_CallAction.GetLog,
  OCPP_CallAction.GetMonitoringReport,
  OCPP_CallAction.GetReport,
  OCPP_CallAction.GetTransactionStatus,
  OCPP_CallAction.GetVariables,
  OCPP_CallAction.InstallCertificate,
  OCPP_CallAction.LogStatusNotification,
  OCPP_CallAction.NotifyChargingLimit,
  OCPP_CallAction.NotifyCustomerInformation,
  OCPP_CallAction.NotifyDisplayMessages,
  OCPP_CallAction.NotifyEVChargingNeeds,
  OCPP_CallAction.NotifyEVChargingSchedule,
  OCPP_CallAction.NotifyEvent,
  OCPP_CallAction.NotifyMonitoringReport,
  OCPP_CallAction.NotifyReport,
  OCPP_CallAction.PublishFirmware,
  OCPP_CallAction.PublishFirmwareStatusNotification,
  OCPP_CallAction.ReportChargingProfiles,
  OCPP_CallAction.RequestStartTransaction,
  OCPP_CallAction.RequestStopTransaction,
  OCPP_CallAction.ReservationStatusUpdate,
  OCPP_CallAction.SecurityEventNotification,
  OCPP_CallAction.SetDisplayMessage,
  OCPP_CallAction.SetMonitoringBase,
  OCPP_CallAction.SetMonitoringLevel,
  OCPP_CallAction.SetNetworkProfile,
  OCPP_CallAction.SetVariableMonitoring,
  OCPP_CallAction.SetVariables,
  OCPP_CallAction.SignCertificate,
  OCPP_CallAction.TransactionEvent,
  OCPP_CallAction.UnpublishFirmware,
]);

const OCPP2_1_CALL_ACTIONS = new Set([
  ...OCPP2_0_1_CALL_ACTIONS,
  OCPP_CallAction.AdjustPeriodicEventStream,
  OCPP_CallAction.AFRRSignal,
  OCPP_CallAction.BatterySwap,
  OCPP_CallAction.ChangeTransactionTariff,
  OCPP_CallAction.ClearDERControl,
  OCPP_CallAction.ClearTariffs,
  OCPP_CallAction.ClosePeriodicEventStream,
  OCPP_CallAction.GetCertificateChainStatus,
  OCPP_CallAction.GetDERControl,
  OCPP_CallAction.GetPeriodicEventStream,
  OCPP_CallAction.GetTariffs,
  OCPP_CallAction.NotifyAllowedEnergyTransfer,
  OCPP_CallAction.NotifyDERAlarm,
  OCPP_CallAction.NotifyDERStartStop,
  OCPP_CallAction.NotifyPeriodicEventStream,
  OCPP_CallAction.NotifyPriorityCharging,
  OCPP_CallAction.NotifySettlement,
  OCPP_CallAction.NotifyWebPaymentStarted,
  OCPP_CallAction.OpenPeriodicEventStream,
  OCPP_CallAction.PullDynamicScheduleUpdate,
  OCPP_CallAction.ReportDERControl,
  OCPP_CallAction.RequestBatterySwap,
  OCPP_CallAction.SetDefaultTariff,
  OCPP_CallAction.SetDERControl,
  OCPP_CallAction.UpdateDynamicSchedule,
  OCPP_CallAction.UsePriorityCharging,
  OCPP_CallAction.VatNumberValidation,
]);

const ALLOWED_ACTIONS = {
  [OCPPVersion.OCPP1_6]: OCPP1_6_CALL_ACTIONS,
  [OCPPVersion.OCPP2_0_1]: OCPP2_0_1_CALL_ACTIONS,
  [OCPPVersion.OCPP2_1]: OCPP2_1_CALL_ACTIONS,
};

export function mapToCallAction(version, action) {
  if (!action || typeof action !== 'string') {
    throw new Error('Action must be a non-empty string');
  }
  const allowed = ALLOWED_ACTIONS[version];
  if (!allowed) {
    throw new Error(`Unsupported OCPP version: ${version}`);
  }
  if (action in OCPP_CallAction && allowed.has(action)) {
    return OCPP_CallAction[action];
  }
  throw new Error(`Invalid ${version} action: ${action}`);
}

export function getCacheTenantPathMappingKey(serverId, routePath) {
  return `${serverId}${PATH_DELIMITER}${routePath}`;
}

export function createIdentifier(tenantId, ...args) {
  return [tenantId, ...(args ?? [])].join(IDENTIFIER_DELIMITER);
}

export function getTenantIdFromIdentifier(identifier) {
  const parts = String(identifier || '').split(IDENTIFIER_DELIMITER);
  return parts[0] ? Number(parts[0]) : DEFAULT_TENANT_ID;
}

export function getStationIdFromIdentifier(identifier) {
  const parts = String(identifier || '').split(IDENTIFIER_DELIMITER);
  return parts[1] ?? identifier;
}

export class RequestBuilder {
  static buildCall(
    ocppConnectionName,
    correlationId,
    tenantId,
    action,
    payload,
    eventGroup,
    origin,
    protocol,
    timestamp = new Date(),
  ) {
    return {
      origin,
      eventGroup,
      action,
      context: {
        ocppConnectionName,
        correlationId,
        tenantId,
        timestamp: timestamp instanceof Date ? timestamp.toISOString() : String(timestamp),
      },
      state: MessageState.Request,
      protocol,
      payload,
    };
  }

  static buildCallResult(
    ocppConnectionName,
    correlationId,
    tenantId,
    action,
    payload,
    eventGroup,
    origin,
    protocol,
    timestamp = new Date(),
  ) {
    return {
      origin,
      eventGroup,
      action,
      context: {
        ocppConnectionName,
        correlationId,
        tenantId,
        timestamp: timestamp instanceof Date ? timestamp.toISOString() : String(timestamp),
      },
      state: MessageState.Response,
      protocol,
      payload,
    };
  }

  static buildCallError(
    ocppConnectionName,
    correlationId,
    tenantId,
    action,
    payload,
    eventGroup,
    origin,
    protocol,
    timestamp = new Date(),
  ) {
    return {
      origin,
      eventGroup,
      action,
      context: {
        ocppConnectionName,
        correlationId,
        tenantId,
        timestamp: timestamp instanceof Date ? timestamp.toISOString() : String(timestamp),
      },
      state: MessageState.Response,
      protocol,
      payload,
    };
  }
}

export function sanitizeOCPPPayload(message) {
  const removeNulls = (obj) => {
    if (obj === null) return undefined;
    if (typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) {
      return obj.filter((item) => item !== null).map((item) => removeNulls(item));
    }
    const result = {};
    for (const [key, value] of Object.entries(obj)) {
      result[key] = removeNulls(value);
    }
    return result;
  };
  return removeNulls(message);
}

export class OcppValidatorAdapter {
  constructor(logger = console, validator = null) {
    this._validator = validator || new OCPPValidator(logger);
  }

  sanitizeOCPPPayload(message) {
    return sanitizeOCPPPayload(message);
  }

  validateOCPPRequest(action, payload, protocol) {
    return this._validator.validateOCPPRequest(action, payload, protocol);
  }

  validateOCPPResponse(action, payload, protocol) {
    if (payload instanceof OcppError || payload?.name === 'OcppError') {
      return { isValid: true };
    }
    return this._validator.validateOCPPResponse(action, payload, protocol);
  }
}

export function listSchemaActions(versionDir) {
  const dir = path.resolve(import.meta.dirname, './schemas/ocpp', versionDir);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('Request.json'))
    .map((f) => f.replace(/Request\.json$/, ''));
}

export class AbstractModule {
  static CALLBACK_URL_CACHE_PREFIX = 'CALLBACK_URL_';

  constructor(config, cache, handler, sender, eventGroup, logger = console, ocppValidator = null) {
    this._logger = logger?.getSubLogger ? logger.getSubLogger({ name: this.constructor.name }) : logger;
    this._ocppValidator =
      ocppValidator && typeof ocppValidator.sanitizeOCPPPayload === 'function'
        ? ocppValidator
        : new OcppValidatorAdapter(this._logger, ocppValidator);
    this._config = config;
    this._handler = handler;
    this._sender = sender;
    this._eventGroup = eventGroup;
    this._cache = cache;
    this._requests = [];
    this._responses = [];
    this._startTime = Date.now();
    this._registeredHandlers = [];

    if (this._handler) {
      this._handler.module = this;
    }
  }

  get ocppValidator() { return this._ocppValidator; }
  get cache() { return this._cache; }
  get sender() { return this._sender; }
  get handler() { return this._handler; }
  get config() { return this._config; }
  set config(cfg) {
    this._config = cfg;
    if (this._logger?.settings && cfg?.logLevel !== undefined) {
      this._logger.settings.minLevel = cfg.logLevel;
    }
  }

  _registerHandler(protocols, action, method) {
    const list = Array.isArray(protocols) ? protocols : [protocols];
    for (const protocol of list) {
      this._registeredHandlers.push({ protocol, action, method });
    }
  }

  async handle(message, props) {
    message.payload = this._ocppValidator.sanitizeOCPPPayload(message.payload);
    switch (message.state) {
      case MessageState.Request: {
        const { isValid, errors } = this._ocppValidator.validateOCPPRequest(
          message.action,
          message.payload,
          message.protocol,
        );
        if (!isValid || errors) {
          throw new OcppError(
            message.context.correlationId,
            ErrorCode.FormatViolation,
            'Invalid message format',
            { errors },
          );
        }
        break;
      }
      case MessageState.Response: {
        const { isValid, errors } = this._ocppValidator.validateOCPPResponse(
          message.action,
          message.payload,
          message.protocol,
        );
        if (!isValid || errors) {
          throw new OcppError(
            message.context.correlationId,
            ErrorCode.FormatViolation,
            'Invalid message format',
            { errors },
          );
        }
        await this.handleMessageApiCallback(message);
        await this._cache.set(
          message.context.correlationId,
          JSON.stringify(message.payload),
          message.context.ocppConnectionName,
          this._config.maxCachingSeconds,
        );
        break;
      }
      default:
        throw new Error(`Unknown message state: ${message.state}`);
    }

    try {
      const handlerDef = this._registeredHandlers
        .filter((h) => h.protocol === message.protocol && h.action === message.action)
        .pop();
      if (handlerDef) {
        await handlerDef.method.call(this, message, props);
      } else {
        throw new OcppError(
          message.context.correlationId,
          ErrorCode.NotSupported,
          `No handler found for action: ${message.action} at module ${this._eventGroup}`,
        );
      }
    } catch (error) {
      this._logger.error?.('Failed handling message: ', error, message);
      if (message.state === MessageState.Request) {
        message.origin = MessageOrigin.ChargingStationManagementSystem;
        if (error instanceof OcppError || error?.name === 'OcppError') {
          await this._sender.sendResponse(message, error);
        } else if (error instanceof Error) {
          await this._sender.sendResponse(
            message,
            new OcppError(
              message.context.correlationId,
              ErrorCode.InternalError,
              `Failed handling message: ${error.message}`,
            ),
          );
        }
      }
    }
  }

  async handleMessageApiCallback(message) {
    const url = await this._cache.get(
      message.context.correlationId,
      AbstractModule.CALLBACK_URL_CACHE_PREFIX + message.context.ocppConnectionName,
    );
    if (url) {
      try {
        await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(message.payload),
        });
      } catch (error) {
        this._logger.error?.('Failed sending call result: ', error);
      }
    }
  }

  async shutdown() {
    if (this._handler?.shutdown) await this._handler.shutdown();
    if (this._sender?.shutdown) await this._sender.shutdown();
  }

  async sendCall(
    ocppConnectionName,
    tenantId,
    protocol,
    action,
    payload,
    callbackUrl,
    correlationId,
    origin = MessageOrigin.ChargingStationManagementSystem,
  ) {
    const identifier = createIdentifier(tenantId, ocppConnectionName);
    const _correlationId = correlationId === undefined ? crypto.randomUUID() : correlationId;

    const sanitized = this._ocppValidator.sanitizeOCPPPayload(payload);
    const { isValid, errors } = this._ocppValidator.validateOCPPRequest(
      action,
      sanitized,
      protocol,
    );
    if (!isValid || errors) {
      throw new OcppError(_correlationId, ErrorCode.FormatViolation, 'Invalid message format', {
        errors,
      });
    }

    if (callbackUrl) {
      this._cache
        .set(
          _correlationId,
          callbackUrl,
          AbstractModule.CALLBACK_URL_CACHE_PREFIX + ocppConnectionName,
          this._config.maxCachingSeconds,
        )
        .catch((err) => this._logger.error?.('Error setting callbackUrl cache:', err));
    }

    const connection = await this._cache.get(identifier, CacheNamespace.Connections);
    if (!connection) {
      const reason = `No connection found for identifier: ${identifier}`;
      completeCommand(this._logger, _correlationId, {
        chargerId: ocppConnectionName,
        action,
        result: 'Failed',
        reason,
        rejected: true,
      });
      return { success: false, payload: reason };
    }
    const websocketConnection = typeof connection === 'string' ? JSON.parse(connection) : connection;
    if (websocketConnection.protocol !== protocol) {
      const reason = `Requested protocol: '${protocol}', connection protocol: '${websocketConnection.protocol}' for identifier: '${identifier}'`;
      completeCommand(this._logger, _correlationId, {
        chargerId: ocppConnectionName,
        action,
        result: 'Failed',
        reason,
        rejected: true,
      });
      return {
        success: false,
        payload: reason,
      };
    }

    const callerId = getLogContext().userId || 'system';
    recordCommandStart(_correlationId, {
      who: callerId,
      action,
      payload: sanitized,
      chargerId: ocppConnectionName,
      protocol,
      logger: this._logger,
    });

    try {
      const sent = await this._sender.sendRequest(
        RequestBuilder.buildCall(
          ocppConnectionName,
          _correlationId,
          tenantId,
          action,
          sanitized,
          this._eventGroup,
          origin,
          protocol,
        ),
      );
      if (!sent?.success) {
        completeCommand(this._logger, _correlationId, {
          chargerId: ocppConnectionName,
          action,
          result: 'Failed',
          reason: typeof sent?.payload === 'string' ? sent.payload : 'AMQP sendRequest failed',
          rejected: true,
        });
      }
      return sent;
    } catch (err) {
      completeCommand(this._logger, _correlationId, {
        chargerId: ocppConnectionName,
        action,
        result: 'Failed',
        reason: err?.message || String(err),
        rejected: true,
      });
      reportChargerFault(this._logger, ocppConnectionName, {
        severity: 'error',
        code: 'COMMAND_SEND_FAILED',
        component: String(action),
        message: `Failed sending ${action}: ${err?.message || err}`,
      });
      emitChargerStream(this._logger, ocppConnectionName, 'frames', 'error', `[OUTBOUND ERROR] action=${action} msgId=${_correlationId} err=${err?.message || err}`);
      throw err;
    }
  }

  async sendCallResult(
    correlationId,
    ocppConnectionName,
    tenantId,
    protocol,
    action,
    payload,
    origin = MessageOrigin.ChargingStationManagementSystem,
  ) {
    const sanitized = this._ocppValidator.sanitizeOCPPPayload(payload);
    const { isValid, errors } = this._ocppValidator.validateOCPPResponse(
      action,
      sanitized,
      protocol,
    );
    if (!isValid || errors) {
      throw new OcppError(correlationId, ErrorCode.FormatViolation, 'Invalid message format', {
        errors,
      });
    }
    return this._sender.sendResponse(
      RequestBuilder.buildCallResult(
        ocppConnectionName,
        correlationId,
        tenantId,
        action,
        sanitized,
        this._eventGroup,
        origin,
        protocol,
      ),
    );
  }

  async sendCallResultWithMessage(message, payload) {
    const sanitized = this._ocppValidator.sanitizeOCPPPayload(payload);
    const { isValid, errors } = this._ocppValidator.validateOCPPResponse(
      message.action,
      sanitized,
      message.protocol,
    );
    if (!isValid || errors) {
      throw new OcppError(
        message.context.correlationId,
        ErrorCode.FormatViolation,
        'Invalid message format',
        { errors },
      );
    }
    message.origin = MessageOrigin.ChargingStationManagementSystem;
    return this._sender.sendResponse(message, sanitized);
  }

  async sendCallError(
    correlationId,
    ocppConnectionName,
    tenantId,
    protocol,
    action,
    payload,
    origin = MessageOrigin.ChargingStationManagementSystem,
  ) {
    return this._sender.sendResponse(
      RequestBuilder.buildCallError(
        ocppConnectionName,
        correlationId,
        tenantId,
        action,
        payload,
        this._eventGroup,
        origin,
        protocol,
      ),
    );
  }

  async sendCallErrorWithMessage(message, payload) {
    message.origin = MessageOrigin.ChargingStationManagementSystem;
    return this._sender.sendResponse(message, payload);
  }

  async initHandlers() {
    try {
      const ok = await this._initHandler(this._requests, this._responses);
      if (!ok) {
        this._logger.warn?.(
          `Module ${this._eventGroup} handlers not subscribed to broker (RabbitMQ offline).`,
        );
      }
    } catch (error) {
      this._logger.warn?.(`Module ${this._eventGroup} handler initialization skipped:`, error);
    }
    this._logger.info?.(`Initialized in ${Date.now() - this._startTime}ms...`);
  }

  async _initHandler(requests, responses) {
    if (!this._handler) return false;
    this._handler.module = this;
    try {
      let success = true;
      if (Array.isArray(requests) && requests.length > 0) {
        success = await this._handler.subscribe(
          `${this._eventGroup}_requests`,
          requests,
          {
            origin: MessageOrigin.ChargingStation,
            state: String(MessageState.Request),
          },
        );
      }
      if (Array.isArray(responses) && responses.length > 0) {
        const respOk = await this._handler.subscribe(`${this._eventGroup}_responses`, responses, {
          origin: MessageOrigin.ChargingStation,
          state: String(MessageState.Response),
        });
        success = success && respOk;
      }
      return success;
    } catch (error) {
      this._logger.warn?.(`Handler subscription failed for ${this._eventGroup} module:`, error);
      return false;
    }
  }
}

export class AbstractMessageRouter {
  constructor(config, cache, handler, sender, networkHook, logger = console, ocppValidator = null) {
    this._config = config;
    this._cache = cache;
    this._handler = handler;
    this._sender = sender;
    this._networkHook = networkHook;
    this._logger = logger?.getSubLogger ? logger.getSubLogger({ name: this.constructor.name }) : logger;
    this._ocppValidator =
      ocppValidator && typeof ocppValidator.sanitizeOCPPPayload === 'function'
        ? ocppValidator
        : new OcppValidatorAdapter(this._logger, ocppValidator);
    if (this._handler) {
      this._handler.module = this;
    }
  }

  get ocppValidator() { return this._ocppValidator; }
  get cache() { return this._cache; }
  get sender() { return this._sender; }
  get handler() { return this._handler; }
  get config() { return this._config; }
  set config(cfg) { this._config = cfg; }
  set networkHook(fn) { this._networkHook = fn; }

  async handle(message) {
    message.payload = this._ocppValidator.sanitizeOCPPPayload(message.payload);
    switch (message.state) {
      case MessageState.Request: {
        const { isValid, errors } = this._ocppValidator.validateOCPPRequest(
          message.action,
          message.payload,
          message.protocol,
        );
        if (!isValid || errors) {
          throw new OcppError(
            message.context.correlationId,
            ErrorCode.FormatViolation,
            'Invalid message format',
            { errors },
          );
        }
        await this.sendCall(
          message.context.ocppConnectionName,
          message.context.tenantId,
          message.protocol,
          message.action,
          message.payload,
          message.context.correlationId,
          message.origin,
        );
        break;
      }
      case MessageState.Response: {
        const { isValid, errors } = this._ocppValidator.validateOCPPResponse(
          message.action,
          message.payload,
          message.protocol,
        );
        if (!isValid || errors) {
          throw new OcppError(
            message.context.correlationId,
            ErrorCode.FormatViolation,
            'Invalid message format',
            { errors },
          );
        }
        if (message.payload && message.payload._errorCode) {
          const errorPayload = message.payload;
          const ocppError = new OcppError(
            errorPayload._messageId,
            errorPayload._errorCode,
            errorPayload.message || errorPayload._errorDescription || '',
            errorPayload._errorDetails || {},
          );
          await this.sendCallError(
            message.context.correlationId,
            message.context.ocppConnectionName,
            message.context.tenantId,
            message.protocol,
            message.action,
            ocppError,
            message.origin,
          );
        } else {
          await this.sendCallResult(
            message.context.correlationId,
            message.context.ocppConnectionName,
            message.context.tenantId,
            message.protocol,
            message.action,
            message.payload,
            message.origin,
          );
        }
        break;
      }
      default:
        throw new Error(`Unknown message state: ${message.state}`);
    }
  }

  _validateCall(_identifier, message, protocol) {
    const action = message[2];
    const payload = message[3];
    if (![OCPPVersion.OCPP1_6, OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1].includes(protocol)) {
      this._logger.error?.('Unknown subprotocol', protocol);
      return { isValid: false };
    }
    return this._ocppValidator.validateOCPPRequest(action, payload, protocol);
  }

  _validateCallResult(_identifier, action, message, protocol) {
    const payload = message[2];
    if (![OCPPVersion.OCPP1_6, OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1].includes(protocol)) {
      this._logger.error?.('Unknown subprotocol', protocol);
      return { isValid: false };
    }
    return this._ocppValidator.validateOCPPResponse(action, payload, protocol);
  }
}

export class OidcTokenProvider {
  constructor(config, logger = console) {
    this.config = config;
    this._logger = logger?.getSubLogger ? logger.getSubLogger({ name: 'OidcTokenProvider' }) : logger;
    this.oidcToken = undefined;
  }

  async getToken() {
    if (this.oidcToken && this.oidcToken.expiresAt > Date.now()) {
      return this.oidcToken.accessToken;
    }
    const response = await fetch(this.config.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
        audience: this.config.audience,
      }),
    });
    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Failed to fetch OIDC token: ${response.statusText} ${errorText}`);
    }
    const tokenData = await response.json();
    this.oidcToken = {
      accessToken: tokenData.access_token,
      expiresAt: Date.now() + ((tokenData.expires_in || 3600) - 60) * 1000,
    };
    return this.oidcToken.accessToken;
  }
}

export class IdGenerator {
  constructor(stationSequenceRepository) {
    this._stationSequenceRepository = stationSequenceRepository;
  }

  async generateRequestId(tenantId, ocppConnectionName, type) {
    return this._stationSequenceRepository.getNextSequenceValue(tenantId, ocppConnectionName, type);
  }
}

// Repository helper adapters for methods not directly on DeviceModelRepository.js
export async function findOrCreateEvseAndComponent(deviceModelRepo, tenantId, componentType, _ocppConnectionName) {
  if (typeof deviceModelRepo.findOrCreateEvseAndComponent === 'function') {
    return deviceModelRepo.findOrCreateEvseAndComponent(tenantId, componentType, _ocppConnectionName);
  }
  let evseDbId = null;
  if (componentType?.evse) {
    let ev = await deviceModelRepo.findEvseByIdAndConnectorId(
      tenantId,
      componentType.evse.id,
      componentType.evse.connectorId ?? null,
    );
    if (!ev && deviceModelRepo.evseType) {
      ev = await deviceModelRepo.evseType.create({
        tenantId,
        id: componentType.evse.id,
        connectorId: componentType.evse.connectorId ?? null,
      });
    }
    evseDbId = ev?.databaseId ?? null;
  }
  let comp = await queryOne(
    `SELECT * FROM "Components" WHERE "tenantId" = $1 AND "name" = $2 AND "instance" IS NOT DISTINCT FROM $3 AND "evseDatabaseId" IS NOT DISTINCT FROM $4 LIMIT 1`,
    [tenantId, componentType.name, componentType.instance ?? null, evseDbId],
  );
  if (!comp && deviceModelRepo.component) {
    comp = await deviceModelRepo.component.create({
      tenantId,
      name: componentType.name,
      instance: componentType.instance ?? null,
      evseDatabaseId: evseDbId,
    });
  }
  return comp;
}

export async function updateDeviceModelResultByStationId(
  deviceModelRepo,
  tenantId,
  result,
  ocppConnectionName,
  isoTimestamp,
  existingVariableAttribute,
) {
  if (typeof deviceModelRepo.updateResultByStationId === 'function') {
    return deviceModelRepo.updateResultByStationId(
      tenantId,
      result,
      ocppConnectionName,
      isoTimestamp,
      existingVariableAttribute,
    );
  }
  let attr = existingVariableAttribute;
  if (!attr) {
    const matches = await deviceModelRepo.readAllByQuerystring(tenantId, {
      ocppConnectionName,
      component_name: result.component?.name,
      component_instance: result.component?.instance ?? undefined,
      variable_name: result.variable?.name,
      variable_instance: result.variable?.instance ?? undefined,
      type: result.attributeType || 'Actual',
    });
    attr = matches[0];
  }
  if (attr && result.attributeStatus === 'Accepted' && attr.value !== undefined) {
    await deviceModelRepo.updateByKey(tenantId, { value: attr.value, generatedAt: isoTimestamp }, attr.id);
  }
  if (attr && deviceModelRepo.variableStatus) {
    await deviceModelRepo.variableStatus.create({
      tenantId,
      value: attr.value ?? null,
      status: result.attributeStatus,
      statusInfo: result.attributeStatusInfo ?? null,
      variableAttributeId: attr.id,
    });
  }
  return attr;
}

// Cross-module runtime hooks (registered by EV domain when loaded)
const appHooks = {
  recordMeterHeartbeat: null,
  reconcileSessionWithConnectorStatus: null,
  handleStartRejectionStatic: null,
  ensureBookingInvoice: null,
};

export function registerAppHooks(hooks = {}) {
  Object.assign(appHooks, hooks);
}

export function getAppHooks() {
  return appHooks;
}

export const registerJakharHooks = registerAppHooks;
export const getJakharHooks = getAppHooks;
