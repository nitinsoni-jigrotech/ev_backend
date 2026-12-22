import { EventGroup, OCPPVersion, OCPP_CallAction } from '../../common/config/constants.js';
import { RepositoryStore } from '../../common/models/index.js';
import {
  AbstractModule,
  ChargingStationSequenceTypeEnum,
  IdGenerator,
  MessageOrigin,
  updateDeviceModelResultByStationId,
} from '../base.js';
import { DeviceModelService } from '../configuration/DeviceModelService.js';
import { MonitoringService } from './MonitoringService.js';
import { checkNotifyEventFault } from '../utils/chargerFaultDetector.js';

export class MonitoringModule extends AbstractModule {
  constructor(
    config,
    cache,
    sender,
    handler,
    logger = console,
    ocppValidator = null,
    repositories = null,
    idGenerator = null,
  ) {
    super(
      config,
      cache,
      handler,
      sender,
      EventGroup.Monitoring,
      logger,
      ocppValidator,
    );

    const store = repositories || new RepositoryStore(this._logger);
    this._requests = config.modules?.monitoring?.requests ?? [];
    this._responses = config.modules?.monitoring?.responses ?? [
      OCPP_CallAction.ClearVariableMonitoring,
      OCPP_CallAction.GetVariables,
      OCPP_CallAction.SetMonitoringBase,
      OCPP_CallAction.SetMonitoringLevel,
      OCPP_CallAction.SetVariableMonitoring,
      OCPP_CallAction.SetVariables,
    ];

    this._deviceModelRepository = store.deviceModelRepository;
    this._variableMonitoringRepository = store.variableMonitoringRepository;
    this._ocppMessageRepository = store.ocppMessageRepository;

    this._deviceModelService = new DeviceModelService(this._deviceModelRepository);
    this._monitoringService = new MonitoringService(
      this._deviceModelRepository,
      this._variableMonitoringRepository,
      this._logger,
    );
    this._idGenerator = idGenerator || new IdGenerator(store.chargingStationSequenceRepository);

    this._registerHandlers();
  }

  _registerHandlers() {
    this._registerHandler(
      [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1],
      OCPP_CallAction.NotifyEvent,
      this._handleNotifyEvent,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1],
      OCPP_CallAction.SetVariableMonitoring,
      this._handleSetVariableMonitoring,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1],
      OCPP_CallAction.ClearVariableMonitoring,
      this._handleClearVariableMonitoring,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1],
      OCPP_CallAction.GetMonitoringReport,
      this._handleGetMonitoringReport,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1],
      OCPP_CallAction.SetMonitoringLevel,
      this._handleSetMonitoringLevel,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1],
      OCPP_CallAction.SetMonitoringBase,
      this._handleSetMonitoringBase,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1],
      OCPP_CallAction.GetVariables,
      this._handleGetVariables,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1],
      OCPP_CallAction.SetVariables,
      this._handleSetVariables,
    );
  }

  get deviceModelRepository() {
    return this._deviceModelRepository;
  }

  get variableMonitoringRepository() {
    return this._variableMonitoringRepository;
  }

  async _handleNotifyEvent(message) {
    this._logger.debug('NotifyEventRequest received:', message);
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const events = message.payload.eventData || [];

    for (const event of events) {
      checkNotifyEventFault(this._logger, ocppConnectionName, event);
      const [component, variable] =
        await this._deviceModelRepository.findOrCreateEvseAndComponentAndVariable(
          tenantId,
          event.component,
          event.variable,
        );
      await this._variableMonitoringRepository.createEventDatumByComponentIdAndVariableIdAndStationId(
        tenantId,
        event,
        component?.id,
        variable?.id,
        ocppConnectionName,
      );
      await this._deviceModelRepository.createOrUpdateDeviceModelByStationId(
        tenantId,
        {
          component,
          variable,
          variableAttribute: [{ value: event.actualValue }],
        },
        ocppConnectionName,
        message.payload.generatedAt,
      );
    }

    const response = {};
    const messageConfirmation = await this.sendCallResultWithMessage(message, response);
    this._logger.debug('NotifyEventResponse sent:', messageConfirmation);
  }

  async _handleSetVariableMonitoring(message) {
    this._logger.debug('SetVariableMonitoringResponse received:', message);
    const tenantId = message.context.tenantId;

    for (const setMonitoringResult of message.payload.setMonitoringResult) {
      await this._variableMonitoringRepository.updateResultByStationId(
        tenantId,
        setMonitoringResult,
        message.context.ocppConnectionName,
      );
    }
  }

  async _handleClearVariableMonitoring(message) {
    this._logger.debug('ClearVariableMonitoringResponse received:', message);
    await this._monitoringService.processClearMonitoringResult(
      message.context.tenantId,
      message.context.ocppConnectionName,
      message.payload.clearMonitoringResult,
    );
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

  async _handleSetMonitoringLevel(message) {
    this._logger.debug('SetMonitoringLevelResponse received:', message);
    const status = message.payload.status;
    if (status === 'Rejected') {
      this._logger.error('Failed to set monitoring level:', status, message.payload.statusInfo);
    }
  }

  async _handleSetMonitoringBase(message) {
    this._logger.debug('SetMonitoringBaseResponse received:', message);
    const status = message.payload.status;
    const statusInfo = message.payload.statusInfo;
    if (status === 'Rejected' || status === 'NotSupported') {
      this._logger.error(
        'Failed to set monitoring base.',
        status,
        statusInfo?.reasonCode,
        statusInfo?.additionalInfo,
      );
      return;
    }
    const ocppConnectionName = message.context.ocppConnectionName;
    const tenantId = message.context.tenantId;
    await this._variableMonitoringRepository.rejectAllVariableMonitoringsByStationId(
      tenantId,
      OCPP_CallAction.SetVariableMonitoring,
      ocppConnectionName,
    );
    await this.sendCall(
      ocppConnectionName,
      tenantId,
      message.protocol,
      OCPP_CallAction.GetMonitoringReport,
      {
        requestId: await this._idGenerator.generateRequestId(
          tenantId,
          ocppConnectionName,
          ChargingStationSequenceTypeEnum.getMonitoringReport,
        ),
      },
    );
  }

  async _handleGetVariables(message) {
    this._logger.debug('GetVariablesResponse received:', message);
    await this._deviceModelRepository.createOrUpdateByGetVariablesResultAndStationId(
      message.context.tenantId,
      message.payload.getVariableResult,
      message.context.ocppConnectionName,
      message.context.timestamp,
    );
  }

  async _handleSetVariables(message) {
    this._logger.debug('SetVariablesResponse received:', message);
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const correlationId = message.context.correlationId;

    const setVariablesDataMap = {};
    const requestMsg = await this._ocppMessageRepository?.readOnlyOneByQuery?.(tenantId, {
      where: {
        tenantId,
        ocppConnectionName,
        correlationId,
        origin: MessageOrigin.ChargingStationManagementSystem,
      },
    });
    const reqList = requestMsg?.message?.[3]?.setVariableData || [];
    for (const item of reqList) {
      const k = `${item.component.name}-${item.component.instance || 'null'}-${item.variable.name}-${item.variable.instance || 'null'}`;
      setVariablesDataMap[k] = item;
    }

    for (const setVariableResult of message.payload.setVariableResult || []) {
      const compName = setVariableResult.component?.name;
      const varName = setVariableResult.variable?.name;
      const compInst = setVariableResult.component?.instance || null;
      const varInst = setVariableResult.variable?.instance || null;
      const key = `${compName}-${compInst || 'null'}-${varName}-${varInst || 'null'}`;
      const origData = setVariablesDataMap[key];

      const attrType =
        origData?.attributeType ?? setVariableResult.attributeType ?? 'Actual';
      let existingAttr = (
        await this._deviceModelRepository.readAllByQuerystring(tenantId, {
          ocppConnectionName,
          component_name: compName,
          component_instance: compInst,
          variable_name: varName,
          variable_instance: varInst,
          type: attrType,
        })
      )?.[0];

      if (!existingAttr && origData) {
        const created = await this._deviceModelRepository.createOrUpdateBySetVariablesDataAndStationId(
          tenantId,
          [
            {
              attributeType: attrType,
              attributeValue: origData.attributeValue,
              component: { name: compName, instance: compInst },
              variable: { name: varName, instance: varInst },
            },
          ],
          ocppConnectionName,
          new Date().toISOString(),
        );
        existingAttr = created?.[0];
      }

      if (setVariableResult.attributeStatus === 'Accepted' && existingAttr && origData) {
        existingAttr = { ...existingAttr, value: origData.attributeValue };
      }

      if (existingAttr) {
        await updateDeviceModelResultByStationId(
          this._deviceModelRepository,
          tenantId,
          setVariableResult,
          ocppConnectionName,
          message.context.timestamp,
          existingAttr,
        );
      }
    }
  }
}
