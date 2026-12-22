import { EventGroup, OCPPVersion, OCPP_CallAction } from '../../common/config/constants.js';
import { RepositoryStore } from '../../common/models/index.js';
import {
  AbstractModule,
  ErrorCode,
  OcppError,
  updateDeviceModelResultByStationId,
} from '../base.js';
import { DeviceModelService } from '../configuration/DeviceModelService.js';
import { checkFirmwareDiagnosticsFailure, checkSecurityEventFault } from '../utils/chargerFaultDetector.js';

export class ReportingModule extends AbstractModule {
  constructor(
    config,
    cache,
    sender,
    handler,
    logger = console,
    ocppValidator = null,
    repositories = null,
  ) {
    super(
      config,
      cache,
      handler,
      sender,
      EventGroup.Reporting,
      logger,
      ocppValidator,
    );

    const store = repositories || new RepositoryStore(this._logger);
    this._requests = config.modules?.reporting?.requests ?? [];
    this._responses = config.modules?.reporting?.responses ?? [
      OCPP_CallAction.CustomerInformation,
      OCPP_CallAction.GetBaseReport,
      OCPP_CallAction.GetLog,
      OCPP_CallAction.GetMonitoringReport,
      OCPP_CallAction.GetReport,
    ];

    this._deviceModelRepository = store.deviceModelRepository;
    this._securityEventRepository = store.securityEventRepository;
    this._variableMonitoringRepository = store.variableMonitoringRepository;
    this._ocppMessageRepository = store.ocppMessageRepository;
    this._deviceModelService = new DeviceModelService(this._deviceModelRepository);

    this._registerHandlers();
  }

  _registerHandlers() {
    this._registerHandler(
      [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1],
      OCPP_CallAction.NotifyReport,
      this._handleNotifyReport,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1],
      OCPP_CallAction.SecurityEventNotification,
      this._handleSecurityEventNotification,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1],
      OCPP_CallAction.LogStatusNotification,
      this._handleLogStatusNotification,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1],
      OCPP_CallAction.NotifyMonitoringReport,
      this._handleNotifyMonitoringReport,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1],
      OCPP_CallAction.NotifyCustomerInformation,
      this._handleNotifyCustomerInformation,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1],
      OCPP_CallAction.GetBaseReport,
      this._handleGetBaseReport,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1],
      OCPP_CallAction.GetReport,
      this._handleGetReport,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1],
      OCPP_CallAction.GetMonitoringReport,
      this._handleGetMonitoringReport,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1],
      OCPP_CallAction.GetLog,
      this._handleGetLog,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1],
      OCPP_CallAction.CustomerInformation,
      this._handleCustomerInformation,
    );
    this._registerHandler(
      [OCPPVersion.OCPP1_6],
      OCPP_CallAction.DiagnosticsStatusNotification,
      this._handleDiagnosticsStatusNotification,
    );
    this._registerHandler(
      [OCPPVersion.OCPP1_6],
      OCPP_CallAction.GetDiagnostics,
      this._handleGetDiagnostics,
    );
  }

  get deviceModelRepository() {
    return this._deviceModelRepository;
  }

  get securityEventRepository() {
    return this._securityEventRepository;
  }

  get variableMonitoringRepository() {
    return this._variableMonitoringRepository;
  }

  static GET_BASE_REPORT_COMPLETE_CACHE_VALUE = 'complete';
  static GET_BASE_REPORT_ONGOING_CACHE_VALUE = 'ongoing';

  async _handleNotifyReport(message) {
    this._logger.debug('NotifyReport received:', message);
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const timestamp = message.payload.generatedAt;

    try {
      for (const reportDataType of message.payload.reportData ?? []) {
        const normalizedReport = {
          ...reportDataType,
          variableAttribute: (reportDataType.variableAttribute ?? []).map((va) =>
            va.mutability ? va : { ...va, mutability: 'ReadWrite' },
          ),
        };
        const variableAttributes =
          await this._deviceModelRepository.createOrUpdateDeviceModelByStationId(
            tenantId,
            normalizedReport,
            ocppConnectionName,
            timestamp,
          );
        for (const variableAttribute of variableAttributes ?? []) {
          await updateDeviceModelResultByStationId(
            this._deviceModelRepository,
            tenantId,
            {
              attributeType: variableAttribute.type || 'Actual',
              attributeStatus: 'Accepted',
              attributeStatusInfo: { reasonCode: message.action },
              component: normalizedReport.component,
              variable: normalizedReport.variable,
            },
            ocppConnectionName,
            timestamp,
            variableAttribute,
          );
        }
      }
    } catch (error) {
      if (
        error?.code === '23503' ||
        error?.name === 'SequelizeForeignKeyConstraintError'
      ) {
        await this.sendCallErrorWithMessage(
          message,
          new OcppError(
            message.context.correlationId,
            ErrorCode.PropertyConstraintViolation,
            'Referenced entity does not exist.',
          ),
        );
        return;
      }
      throw error;
    }

    if (!message.payload.tbc) {
      const success = await this._cache.set(
        message.payload.requestId.toString(),
        ReportingModule.GET_BASE_REPORT_COMPLETE_CACHE_VALUE,
        ocppConnectionName,
      );
      this._logger.info('Completed NotifyReport for requestId:', message.payload.requestId, success);
    } else {
      const success = await this._cache.set(
        message.payload.requestId.toString(),
        ReportingModule.GET_BASE_REPORT_ONGOING_CACHE_VALUE,
        ocppConnectionName,
        this._config.maxCachingSeconds,
      );
      this._logger.debug('NotifyReport ongoing for requestId:', message.payload.requestId, success);
    }

    const response = {};
    const messageConfirmation = await this.sendCallResultWithMessage(message, response);
    this._logger.debug('NotifyReport response sent:', messageConfirmation);
  }

  async _handleSecurityEventNotification(message) {
    this._logger.debug('SecurityEventNotification received:', message);
    checkSecurityEventFault(this._logger, message.context.ocppConnectionName, message.payload);
    await this._securityEventRepository.createByStationId(
      message.context.tenantId,
      message.payload,
      message.context.ocppConnectionName,
    );
    const messageConfirmation = await this.sendCallResultWithMessage(message, {});
    this._logger.debug('SecurityEventNotification response sent:', messageConfirmation);
  }

  async _handleLogStatusNotification(message) {
    this._logger.debug('LogStatusNotification received:', message);
    if (message.payload?.status) {
      checkFirmwareDiagnosticsFailure(this._logger, message.context.ocppConnectionName, 'LogStatusNotification', message.payload.status);
    }
    if (!message.payload?.requestId) {
      await this.sendCallErrorWithMessage(
        message,
        new OcppError(
          message.context.correlationId,
          ErrorCode.OccurrenceConstraintViolation,
          'RequestId is required.',
        ),
      );
      return;
    }
    const messageConfirmation = await this.sendCallResultWithMessage(message, {});
    this._logger.debug('LogStatusNotification response sent:', messageConfirmation);
  }

  async _handleNotifyMonitoringReport(message) {
    this._logger.debug('NotifyMonitoringReport received:', message);
    const tenantId = message.context.tenantId;

    for (const monitorType of message.payload.monitor ?? []) {
      const stationId = message.context.ocppConnectionName;
      const [component, variable] =
        await this._deviceModelRepository.findOrCreateEvseAndComponentAndVariable(
          tenantId,
          monitorType.component,
          monitorType.variable,
          stationId,
        );
      await this._variableMonitoringRepository.createOrUpdateByMonitoringDataTypeAndStationId(
        tenantId,
        monitorType,
        component ? component.id : null,
        variable ? variable.id : null,
        stationId,
      );
    }

    const messageConfirmation = await this.sendCallResultWithMessage(message, {});
    this._logger.debug('NotifyMonitoringReport response sent:', messageConfirmation);
  }

  async _handleNotifyCustomerInformation(message) {
    this._logger.debug('NotifyCustomerInformation received:', message);
    const requestId = message.payload?.requestId;
    const msgs = await this._ocppMessageRepository?.readAllByQuery?.(message.context.tenantId, {
      where: {
        tenantId: message.context.tenantId,
        ocppConnectionName: message.context.ocppConnectionName,
        action: OCPP_CallAction.CustomerInformation,
      },
    });
    const matched = (msgs || []).filter(
      (m) => m.message?.requestId === requestId || m.message?.[3]?.requestId === requestId,
    );
    if (matched.length === 0) {
      await this.sendCallErrorWithMessage(
        message,
        new OcppError(
          message.context.correlationId,
          ErrorCode.PropertyConstraintViolation,
          'RequestId was not provided in a CustomerInformationRequest.',
        ),
      );
      return;
    }
    const messageConfirmation = await this.sendCallResultWithMessage(message, {});
    this._logger.debug('NotifyCustomerInformation response sent:', messageConfirmation);
  }

  _handleGetDiagnostics(message) {
    this._logger.debug('GetDiagnosticsResponse received:', message);
  }

  async _handleGetBaseReport(message) {
    this._logger.debug('GetBaseReportResponse received:', message);
    const status = message.payload.status;
    if (status === 'Rejected' || status === 'NotSupported') {
      this._logger.error('Failed to get base report:', status, message.payload.statusInfo);
    }
  }

  async _handleGetReport(message) {
    this._logger.debug('GetReportResponse received:', message);
    const status = message.payload.status;
    if (status === 'Rejected' || status === 'NotSupported') {
      this._logger.error('Failed to get report:', status, message.payload.statusInfo);
    }
  }

  async _handleGetMonitoringReport(message) {
    this._logger.debug('GetMonitoringReportResponse received:', message);
    const status = message.payload.status;
    if (status === 'Rejected' || status === 'NotSupported') {
      this._logger.error(
        'Failed to get monitoring report:',
        status,
        message.payload.statusInfo,
      );
    }
  }

  async _handleGetLog(message) {
    this._logger.debug('GetLogResponse received:', message);
    const status = message.payload.status;
    if (status === 'Accepted' || status === 'AcceptedCanceled') {
      this._logger.info('GetLogRequest was accepted:', status, message.payload);
    } else {
      this._logger.error('Failed to get log:', status, message.payload.statusInfo);
      checkFirmwareDiagnosticsFailure(this._logger, message.context.ocppConnectionName, 'GetLog', status, message.payload.statusInfo);
    }
  }

  async _handleCustomerInformation(message) {
    this._logger.debug('CustomerInformationResponse received:', message);
    const status = message.payload.status;
    if (status === 'Rejected' || status === 'Invalid') {
      this._logger.error('CustomerInformation failed:', status, message.payload.statusInfo);
    }
  }

  async _handleDiagnosticsStatusNotification(message) {
    this._logger.debug('DiagnosticsStatusNotification received:', message);
    if (message.payload?.status) {
      checkFirmwareDiagnosticsFailure(this._logger, message.context.ocppConnectionName, 'DiagnosticsStatusNotification', message.payload.status);
    }
    const messageConfirmation = await this.sendCallResultWithMessage(message, {});
    this._logger.debug('DiagnosticsStatusNotification response sent:', messageConfirmation);
  }
}
