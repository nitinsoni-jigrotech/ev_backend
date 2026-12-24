import crypto from 'node:crypto';
import {
  EventGroup,
  OCPPVersion,
  OCPP_2_VER_LIST,
  OCPP_CallAction,
  RegistrationStatusEnum,
} from '../../common/config/constants.js';
import { CacheNamespace } from '../../common/integrations/cache.js';
import { BaseRepository, createAppModels, RepositoryStore } from '../../common/models/index.js';
import {
  AbstractModule,
  BOOT_STATUS,
  ChargingStationSequenceTypeEnum,
  createIdentifier,
  ErrorCode,
  findOrCreateEvseAndComponent,
  getAppHooks,
  IdGenerator,
  MessageOrigin,
  MessageState,
  OcppCacheNamespace,
  OcppError,
} from '../base.js';
import { validateMessageContentType } from '../validators.js';
import {
  checkChargerClockDrift,
  checkFirmwareDiagnosticsFailure,
  emitChargerStream,
  trackBootLoop,
} from '../utils/chargerFaultDetector.js';
import { BootNotificationService } from './BootNotificationService.js';
import { DeviceModelService } from './DeviceModelService.js';

export class ConfigurationModule extends AbstractModule {
  constructor(
    config,
    cache,
    sender,
    handler,
    logger = console,
    ocppValidator = null,
    repos = null,
    idGenerator = null,
    appModels = null,
  ) {
    super(config, cache, handler, sender, EventGroup.Configuration, logger, ocppValidator);
    const store = repos || new RepositoryStore(this._logger);
    this._requests = config.modules?.configuration?.requests ?? [];
    this._responses = config.modules?.configuration?.responses ?? [];

    this._bootRepository = store.bootRepository;
    this._deviceModelRepository = store.deviceModelRepository;
    this._messageInfoRepository = store.messageInfoRepository;
    this._locationRepository = store.locationRepository;
    this._changeConfigurationRepository = store.changeConfigurationRepository;
    this._ocppMessageRepository = store.ocppMessageRepository;
    this._tenantRepository = store.tenantRepository;
    this._appModels = appModels;

    this._setNetworkProfileRepo = new BaseRepository({
      tableName: 'SetNetworkProfiles',
      primaryKey: 'id',
      hasTenantId: true,
      resolveStationId: true,
      logger: this._logger,
    });
    this._chargingStationNetworkProfileRepo = new BaseRepository({
      tableName: 'ChargingStationNetworkProfiles',
      primaryKey: 'id',
      hasTenantId: true,
      resolveStationId: true,
      logger: this._logger,
    });
    this._serverNetworkProfileRepo = store.serverNetworkProfileRepository;

    this._deviceModelService = new DeviceModelService(this._deviceModelRepository);
    this._bootService = new BootNotificationService(
      this._bootRepository,
      this._cache,
      this._config.modules?.configuration || {},
      this._logger,
    );
    this._idGenerator = idGenerator || new IdGenerator(store.chargingStationSequenceRepository);

    // OCPP 2.x handlers
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.BootNotification, this._handleBootNotification);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.Heartbeat, this._handleHeartbeat);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.NotifyDisplayMessages, this._handleNotifyDisplayMessages);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.FirmwareStatusNotification, this._handleFirmwareStatusNotification);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.DataTransfer, this._handleDataTransfer);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.ChangeAvailability, this._handleChangeAvailability);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.SetNetworkProfile, this._handleSetNetworkProfile);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.GetDisplayMessages, this._handleGetDisplayMessages);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.SetDisplayMessage, this._handleSetDisplayMessage);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.PublishFirmware, this._handlePublishFirmware);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.UnpublishFirmware, this._handleUnpublishFirmware);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.UpdateFirmware, this._handleUpdateFirmware);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.Reset, this._handleReset);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.TriggerMessage, this._handleTriggerMessage);
    this._registerHandler(OCPP_2_VER_LIST, OCPP_CallAction.ClearDisplayMessage, this._handleClearDisplayMessage);

    // OCPP 1.6 handlers
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.Heartbeat, this._handle16Heartbeat);
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.BootNotification, this._handleOcpp16BootNotification);
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.GetConfiguration, this._handleOcpp16GetConfiguration);
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.ChangeConfiguration, this._handleOcpp16ChangeConfiguration);
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.TriggerMessage, this._handleOcpp16TriggerMessage);
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.Reset, this._handle16Reset);
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.FirmwareStatusNotification, this._handleOcpp16FirmwareStatusNotification);
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.UpdateFirmware, this._handleOcpp16UpdateFirmware);
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.SignedUpdateFirmware, this._handleOcpp16SignedUpdateFirmware);
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.ChangeAvailability, this._handleOcpp16ChangeAvailability);
    this._registerHandler([OCPPVersion.OCPP1_6], OCPP_CallAction.DataTransfer, this._handleOcpp16DataTransfer);
  }

  get tenantRepository() { return this._tenantRepository; }
  get bootRepository() { return this._bootRepository; }
  get deviceModelRepository() { return this._deviceModelRepository; }
  get messageInfoRepository() { return this._messageInfoRepository; }
  get locationRepository() { return this._locationRepository; }
  get changeConfigurationRepository() { return this._changeConfigurationRepository; }
  get ocppMessageRepository() { return this._ocppMessageRepository; }

  _getAppModels() {
    if (!this._appModels) {
      this._appModels = createAppModels(this._logger);
    }
    return this._appModels;
  }

  async _handleBootNotification(message) {
    const ocppConnectionName = message.context.ocppConnectionName;
    const tenantId = message.context.tenantId;
    const timestamp = message.context.timestamp;
    const chargingStation = message.payload.chargingStation;

    const bootNotificationResponse = await this._bootService.createBootNotificationResponse(
      tenantId,
      ocppConnectionName,
    );

    const cachedBootStatus = await this._cache.get(BOOT_STATUS, ocppConnectionName);
    await this._bootService.cacheChargerActionsPermissions(
      ocppConnectionName,
      cachedBootStatus,
      bootNotificationResponse.status,
    );

    const confirmation = await this.sendCallResultWithMessage(message, bootNotificationResponse);
    checkChargerClockDrift(this._logger, ocppConnectionName, timestamp, { action: 'BootNotification' });
    trackBootLoop(this._logger, ocppConnectionName, message.protocol, {
      status: bootNotificationResponse.status,
      reason: message.payload?.reason,
      vendor: chargingStation?.vendorName,
      model: chargingStation?.model,
      serial: chargingStation?.serialNumber,
      firmware: chargingStation?.firmwareVersion,
    });

    (async () => {
      const connectionJson = await this._cache.get(
        createIdentifier(tenantId, ocppConnectionName),
        CacheNamespace.Connections,
      );
      const connection = connectionJson
        ? typeof connectionJson === 'string'
          ? JSON.parse(connectionJson)
          : connectionJson
        : null;
      if (!connection?.allowUnknownChargingStations) {
        const exists = await this._locationRepository.doesChargingStationExistByStationId(
          tenantId,
          ocppConnectionName,
        );
        if (!exists) {
          throw new Error(
            `Charging station ${ocppConnectionName} does not exist and allowUnknownChargingStations is false`,
          );
        }
      }
      const existingStation = await this._locationRepository
        .readChargingStationByStationId(tenantId, ocppConnectionName)
        .catch(() => null);
      if (
        existingStation?.firmwareVersion &&
        chargingStation?.firmwareVersion &&
        String(existingStation.firmwareVersion).trim() !== String(chargingStation.firmwareVersion).trim()
      ) {
        emitChargerStream(
          this._logger,
          ocppConnectionName,
          'connection',
          'info',
          `BootNotification firmware changed (${existingStation.firmwareVersion} -> ${chargingStation.firmwareVersion})`,
          { chargerId: ocppConnectionName },
        );
      }
      await this._locationRepository.createOrUpdateChargingStation(tenantId, {
        tenantId,
        ocppConnectionName,
        chargePointVendor: chargingStation.vendorName,
        chargePointModel: chargingStation.model,
        chargePointSerialNumber: chargingStation.serialNumber,
        firmwareVersion: chargingStation.firmwareVersion,
        iccid: chargingStation.modem?.iccid,
        imsi: chargingStation.modem?.imsi,
      });
      await this._deviceModelService.updateDeviceModel(
        chargingStation,
        tenantId,
        ocppConnectionName,
        timestamp,
      );
    })().catch((error) => {
      this._logger.error?.(
        `Error updating station ${ocppConnectionName} or device model with boot info:`,
        error,
      );
    });

    if (!confirmation?.success) {
      throw new Error(`BootNotification failed: ${JSON.stringify(confirmation)}`);
    }

    if (
      bootNotificationResponse.status !== RegistrationStatusEnum.Accepted &&
      (!cachedBootStatus || bootNotificationResponse.status !== cachedBootStatus)
    ) {
      await this._cache.set(BOOT_STATUS, bootNotificationResponse.status, ocppConnectionName);
    }

    let bootConfigDbEntity = await this._bootService.updateBootConfig(
      bootNotificationResponse,
      tenantId,
      ocppConnectionName,
    );

    if (
      bootNotificationResponse.status !== RegistrationStatusEnum.Pending ||
      cachedBootStatus === RegistrationStatusEnum.Pending
    ) {
      return;
    }

    if (
      bootConfigDbEntity.getBaseReportOnPending ??
      this._config.modules?.configuration?.ocpp2_0_1?.getBaseReportOnPending
    ) {
      await this._cache.remove(OCPP_CallAction.NotifyReport, ocppConnectionName);
      const getBaseReportRequest = await this._bootService.createGetBaseReportRequest(
        ocppConnectionName,
        this._config.maxCachingSeconds,
      );
      const getBaseReportConfirmation = await this.sendCall(
        ocppConnectionName,
        tenantId,
        message.protocol,
        OCPP_CallAction.GetBaseReport,
        getBaseReportRequest,
      );
      await this._bootService.confirmGetBaseReportSuccess(
        ocppConnectionName,
        getBaseReportRequest.requestId.toString(),
        getBaseReportConfirmation,
        this._config.maxCachingSeconds,
      );
      bootConfigDbEntity =
        (await this._bootRepository.updateByKey(
          tenantId,
          { getBaseReportOnPending: false },
          bootConfigDbEntity.id,
        )) || bootConfigDbEntity;
    }

    let rejectedSetVariable = false;
    let rebootSetVariable = false;
    if (bootConfigDbEntity.pendingBootSetVariables?.length > 0) {
      bootConfigDbEntity.variablesRejectedOnLastBoot = [];
      await this._bootRepository
        .updateByKey(tenantId, { variablesRejectedOnLastBoot: [] }, bootConfigDbEntity.id)
        .catch(() => {});
      let setVariableData = await this._deviceModelRepository.readAllSetVariableByStationId(
        tenantId,
        ocppConnectionName,
      );
      const itemsPerMessage =
        (await this._deviceModelService.getItemsPerMessageSetVariablesByStationId(
          tenantId,
          ocppConnectionName,
        )) ?? setVariableData.length;

      while (setVariableData.length > 0) {
        const correlationId = crypto.randomUUID();
        const cacheCallbackPromise = this._cache.onChange(
          correlationId,
          this._config.maxCachingSeconds,
          ocppConnectionName,
        );
        await this.sendCall(
          ocppConnectionName,
          tenantId,
          message.protocol,
          OCPP_CallAction.SetVariables,
          { setVariableData: setVariableData.slice(0, itemsPerMessage) },
          undefined,
          correlationId,
        );
        setVariableData = setVariableData.slice(itemsPerMessage);

        const respJson = await cacheCallbackPromise;
        if (!respJson) {
          throw new Error('SetVariables response not found');
        }
        if (!(rejectedSetVariable && rebootSetVariable)) {
          const resp = typeof respJson === 'string' ? JSON.parse(respJson) : respJson;
          for (const result of resp.setVariableResult || []) {
            if (result.attributeStatus === 'Rejected') rejectedSetVariable = true;
            else if (result.attributeStatus === 'RebootRequired') rebootSetVariable = true;
          }
        }
      }

      const doNotBootWithRejectedVariables = !(
        bootConfigDbEntity.bootWithRejectedVariables ??
        this._config.modules?.configuration?.ocpp2_0_1?.bootWithRejectedVariables
      );
      if (rejectedSetVariable && doNotBootWithRejectedVariables) {
        await this._bootRepository.updateStatusByKey(
          tenantId,
          RegistrationStatusEnum.Rejected,
          bootConfigDbEntity.statusInfo,
          bootConfigDbEntity.id,
        );
        return;
      }
    }

    if (this._config.modules?.configuration?.ocpp2_0_1?.autoAccept) {
      await this._bootRepository.updateStatusByKey(
        tenantId,
        RegistrationStatusEnum.Accepted,
        bootConfigDbEntity.statusInfo,
        bootConfigDbEntity.id,
      );
    }

    if (rebootSetVariable) {
      await this.sendCall(ocppConnectionName, tenantId, message.protocol, OCPP_CallAction.Reset, {
        type: 'Immediate',
      });
    }
  }

  async _handleHeartbeat(message) {
    const ocppConnectionName = message.context.ocppConnectionName;
    try {
      const { Booking } = this._getAppModels();
      const activeBooking = await Booking.findOne({
        where: { status: 'active', chargerId: ocppConnectionName },
      });
      if (activeBooking) {
        getAppHooks().recordMeterHeartbeat?.(activeBooking.id);
      }
    } catch (e) {
      this._logger.error?.('Failed to update heartbeat (2.0.1):', e);
    }
    await this.sendCallResultWithMessage(message, { currentTime: new Date().toISOString() });
  }

  async _handleNotifyDisplayMessages(message) {
    const requestId = message.payload.requestId;
    const allMsgs = await this._ocppMessageRepository.readAllByQuery(message.context.tenantId, {
      where: {
        tenantId: message.context.tenantId,
        ocppConnectionName: message.context.ocppConnectionName,
        action: OCPP_CallAction.GetDisplayMessages,
      },
    });
    const previousRequest = allMsgs.filter((m) => m.message?.requestId === requestId || m.message?.[3]?.requestId === requestId);

    if (!previousRequest || previousRequest.length === 0) {
      await this.sendCallErrorWithMessage(
        message,
        new OcppError(
          message.context.correlationId,
          ErrorCode.PropertyConstraintViolation,
          'RequestId was not provided in a GetDisplayMessagesRequest.',
        ),
      );
      return;
    }

    const messageInfoTypes = message.payload.messageInfo || [];
    if (messageInfoTypes.length > 0) {
      const validationErrors = [];
      for (const info of messageInfoTypes) {
        const res = validateMessageContentType(info.message);
        if (!res.isValid) {
          validationErrors.push(`Message ID ${info.id}: ${res.errorMessage}`);
        }
      }
      if (validationErrors.length > 0) {
        await this.sendCallErrorWithMessage(
          message,
          new OcppError(
            message.context.correlationId,
            ErrorCode.PropertyConstraintViolation,
            `Message content validation failed: ${validationErrors.join('; ')}`,
          ),
        );
        return;
      }
    }

    const tenantId = message.context.tenantId;
    for (const info of messageInfoTypes) {
      let componentId;
      if (info.display) {
        const component = await findOrCreateEvseAndComponent(
          this._deviceModelRepository,
          tenantId,
          info.display,
          message.context.ocppConnectionName,
        );
        componentId = component?.id;
      }
      await this._messageInfoRepository.createOrUpdateByMessageInfoTypeAndStationId(
        tenantId,
        info,
        message.context.ocppConnectionName,
        componentId,
      );
    }

    await this.sendCallResultWithMessage(message, {});
  }

  async _handleFirmwareStatusNotification(message) {
    if (message.payload?.status) {
      checkFirmwareDiagnosticsFailure(this._logger, message.context.ocppConnectionName, 'FirmwareStatusNotification', message.payload.status);
    }
    if (!message.payload.requestId) {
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
    await this.sendCallResultWithMessage(message, {});
  }

  async _handleDataTransfer(message) {
    if (message.state === MessageState.Request) {
      const req = message.payload;
      this._logger.info?.(
        `[DATATRANSFER 2.0.1] Station: '${message.context.ocppConnectionName}' | VendorId: '${req?.vendorId}' | MessageId: '${req?.messageId}'`,
      );
      await this.sendCallResultWithMessage(message, {
        status: 'Accepted',
        data: { status: 'Accepted', message: 'DataTransfer received successfully' },
      });
    }
  }

  async _handleChangeAvailability(message) {
    await this._recordChangeAvailabilityResponse(message);
  }

  async _recordChangeAvailabilityResponse(message) {
    try {
      const correlationId = message.context?.correlationId;
      const ocppConnectionName = message.context?.ocppConnectionName;
      const status = message.payload?.status;
      if (correlationId && status) {
        await this._cache.set(
          `change_avail:${correlationId}`,
          JSON.stringify({
            status,
            statusInfo: message.payload?.statusInfo,
            ocppConnectionName,
            protocol: message.protocol,
            receivedAt: new Date().toISOString(),
          }),
          OcppCacheNamespace.Other,
          30,
        );
      }
    } catch (err) {
      this._logger.warn?.('Failed to record ChangeAvailability response:', err);
    }
  }

  async _handleSetNetworkProfile(message) {
    if (message.payload.status !== 'Accepted') return;
    const setNetworkProfile = await this._setNetworkProfileRepo.readOnlyOneByQuery(
      message.context.tenantId,
      {
        where: {
          tenantId: message.context.tenantId,
          correlationId: message.context.correlationId,
        },
      },
    );
    if (!setNetworkProfile) return;
    const serverNetworkProfile = await this._serverNetworkProfileRepo.findByPk(
      setNetworkProfile.websocketServerConfigId,
    );
    if (!serverNetworkProfile) return;
    const chargingStation = await this._locationRepository.readChargingStationByStationId(
      message.context.tenantId,
      message.context.ocppConnectionName,
    );
    if (!chargingStation) return;

    const existing = await this._chargingStationNetworkProfileRepo.readOnlyOneByQuery(
      message.context.tenantId,
      {
        where: {
          tenantId: message.context.tenantId,
          ocppConnectionName: chargingStation.ocppConnectionName,
          configurationSlot: setNetworkProfile.configurationSlot,
        },
      },
    );
    const data = {
      tenantId: message.context.tenantId,
      ocppConnectionName: chargingStation.ocppConnectionName,
      configurationSlot: setNetworkProfile.configurationSlot,
      websocketServerConfigId: setNetworkProfile.websocketServerConfigId,
      setNetworkProfileId: setNetworkProfile.id,
    };
    if (existing) {
      await this._chargingStationNetworkProfileRepo.updateByKey(
        message.context.tenantId,
        data,
        existing.id,
      );
    } else {
      await this._chargingStationNetworkProfileRepo.create(data);
    }
  }

  _handleGetDisplayMessages(message, props) {
    this._logger.debug?.('GetDisplayMessages response received:', message, props);
  }

  async _handleSetDisplayMessage(message) {
    if (message.payload.status === 'Accepted') {
      await this._messageInfoRepository.deactivateAllByStationId(
        message.context.tenantId,
        message.context.ocppConnectionName,
      );
      await this.sendCall(
        message.context.ocppConnectionName,
        message.context.tenantId,
        message.protocol,
        OCPP_CallAction.GetDisplayMessages,
        {
          requestId: await this._idGenerator.generateRequestId(
            message.context.tenantId,
            message.context.ocppConnectionName,
            ChargingStationSequenceTypeEnum.getDisplayMessages,
          ),
        },
      );
    }
  }

  _handlePublishFirmware(message, props) {
    this._logger.debug?.('PublishFirmware response received:', message, props);
  }

  _handleUnpublishFirmware(message, props) {
    this._logger.debug?.('UnpublishFirmware response received:', message, props);
  }

  _handleUpdateFirmware(message, props) {
    this._logger.debug?.('UpdateFirmware response received:', message, props);
  }

  _handleReset(message, props) {
    this._logger.debug?.('Reset response received:', message, props);
  }

  _handleTriggerMessage(message, props) {
    this._logger.debug?.('TriggerMessage response received:', message, props);
  }

  async _handleClearDisplayMessage(message) {
    if (message.payload.status === 'Accepted') {
      await this._messageInfoRepository.deactivateAllByStationId(
        message.context.tenantId,
        message.context.ocppConnectionName,
      );
      await this.sendCall(
        message.context.ocppConnectionName,
        message.context.tenantId,
        message.protocol,
        OCPP_CallAction.GetDisplayMessages,
        {
          requestId: await this._idGenerator.generateRequestId(
            message.context.tenantId,
            message.context.ocppConnectionName,
            ChargingStationSequenceTypeEnum.getDisplayMessages,
          ),
        },
      );
    }
  }

  async _handle16Heartbeat(message) {
    const ocppConnectionName = message.context.ocppConnectionName;
    try {
      const { Booking } = this._getAppModels();
      const activeBooking = await Booking.findOne({
        where: { status: 'active', chargerId: ocppConnectionName },
      });
      if (activeBooking) {
        getAppHooks().recordMeterHeartbeat?.(activeBooking.id);
      }
    } catch (e) {
      this._logger.error?.('Failed to update heartbeat (1.6):', e);
    }
    await this.sendCallResultWithMessage(message, { currentTime: new Date().toISOString() });
  }

  async _handleOcpp16BootNotification(message) {
    const ocppConnectionName = message.context.ocppConnectionName;
    const tenantId = message.context.tenantId;
    const request = message.payload;

    const bootNotificationResponse = await this._bootService.createOcpp16BootNotificationResponse(
      tenantId,
      ocppConnectionName,
    );
    const cachedBootStatus = await this._cache.get(BOOT_STATUS, ocppConnectionName);
    await this._bootService.cacheOcpp16ChargerActionsPermissions(
      ocppConnectionName,
      cachedBootStatus,
      bootNotificationResponse.status,
    );

    const confirmation = await this.sendCallResultWithMessage(message, bootNotificationResponse);
    trackBootLoop(this._logger, ocppConnectionName, message.protocol, {
      status: bootNotificationResponse.status,
      reason: request?.reason || 'PowerUp',
      vendor: request?.chargePointVendor,
      model: request?.chargePointModel,
      serial: request?.chargePointSerialNumber || request?.chargeBoxSerialNumber,
      firmware: request?.firmwareVersion,
    });
    await this._locationRepository
      .updateAllConnectorsByQuery(tenantId, { status: 'Unavailable' }, { where: { ocppConnectionName } })
      .catch(() => {});

    (async () => {
      const connectionJson = await this._cache.get(
        createIdentifier(tenantId, ocppConnectionName),
        CacheNamespace.Connections,
      );
      const connection = connectionJson
        ? typeof connectionJson === 'string'
          ? JSON.parse(connectionJson)
          : connectionJson
        : null;
      if (!connection?.allowUnknownChargingStations) {
        const exists = await this._locationRepository.doesChargingStationExistByStationId(
          tenantId,
          ocppConnectionName,
        );
        if (!exists) {
          throw new Error(
            `Charging station ${ocppConnectionName} does not exist and allowUnknownChargingStations is false`,
          );
        }
      }
      const existingStation = await this._locationRepository
        .readChargingStationByStationId(tenantId, ocppConnectionName)
        .catch(() => null);
      if (
        existingStation?.firmwareVersion &&
        request?.firmwareVersion &&
        String(existingStation.firmwareVersion).trim() !== String(request.firmwareVersion).trim()
      ) {
        emitChargerStream(
          this._logger,
          ocppConnectionName,
          'connection',
          'info',
          `BootNotification firmware changed (${existingStation.firmwareVersion} -> ${request.firmwareVersion})`,
          { chargerId: ocppConnectionName },
        );
      }
      await this._locationRepository.createOrUpdateChargingStation(tenantId, {
        tenantId,
        ocppConnectionName,
        chargePointVendor: request.chargePointVendor,
        chargePointModel: request.chargePointModel,
        chargePointSerialNumber: request.chargePointSerialNumber,
        chargeBoxSerialNumber: request.chargeBoxSerialNumber,
        firmwareVersion: request.firmwareVersion,
        iccid: request.iccid,
        imsi: request.imsi,
        meterType: request.meterType,
        meterSerialNumber: request.meterSerialNumber,
      });
    })().catch((error) => {
      this._logger.error?.(`Error updating station ${ocppConnectionName} with boot info:`, error);
    });

    if (!confirmation?.success) {
      throw new Error(`Send BootNotification response failed: ${JSON.stringify(confirmation)}`);
    }

    if (
      bootNotificationResponse.status !== 'Accepted' &&
      (!cachedBootStatus || bootNotificationResponse.status !== cachedBootStatus)
    ) {
      await this._cache.set(BOOT_STATUS, bootNotificationResponse.status, ocppConnectionName);
    }

    const bootEntity = await this._bootService.updateOcpp16BootConfig(
      bootNotificationResponse,
      tenantId,
      ocppConnectionName,
    );

    if (bootNotificationResponse.status !== 'Pending' || cachedBootStatus === 'Pending') {
      return;
    }

    let changeConfigurationsOnPending = false;
    let getConfigurationsOnPending = true;
    const configurations = await this._changeConfigurationRepository.readAllByQuery(tenantId, {
      where: { ocppConnectionName },
    });
    await this._cache.remove(OCPP_CallAction.ChangeConfiguration, ocppConnectionName);
    for (const cfg of configurations) {
      const correlationId = crypto.randomUUID();
      const cacheCallbackPromise = this._cache.onChange(
        correlationId,
        this._config.maxCachingSeconds,
        ocppConnectionName,
      );
      const res = await this.sendCall(
        ocppConnectionName,
        tenantId,
        OCPPVersion.OCPP1_6,
        OCPP_CallAction.ChangeConfiguration,
        { key: cfg.key, value: cfg.value },
        undefined,
        correlationId,
      );
      if (!res?.success) changeConfigurationsOnPending = true;
      await cacheCallbackPromise;
    }

    await this._cache.remove(OCPP_CallAction.GetConfiguration, ocppConnectionName);
    const getConfigRes = await this.sendCall(
      ocppConnectionName,
      tenantId,
      OCPPVersion.OCPP1_6,
      OCPP_CallAction.GetConfiguration,
      {},
    );
    if (getConfigRes?.success) getConfigurationsOnPending = false;

    await this._bootRepository.updateByKey(
      tenantId,
      { changeConfigurationsOnPending, getConfigurationsOnPending },
      bootEntity.id,
    );

    await this._cache.remove(OCPP_CallAction.TriggerMessage, ocppConnectionName);
    await this.sendCall(
      ocppConnectionName,
      tenantId,
      OCPPVersion.OCPP1_6,
      OCPP_CallAction.TriggerMessage,
      { requestedMessage: 'BootNotification' },
    );
  }

  async _handleOcpp16GetConfiguration(message) {
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    for (const config of message.payload.configurationKey || []) {
      if (config.key) {
        await this._changeConfigurationRepository.createOrUpdateChangeConfiguration(tenantId, {
          ocppConnectionName,
          key: config.key,
          value: config.value,
          readonly: config.readonly,
        });
      }
    }
  }

  async _handleOcpp16ChangeConfiguration(message) {
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const correlationId = message.context.correlationId;
    const request = await this._ocppMessageRepository.readOnlyOneByQuery(tenantId, {
      where: {
        ocppConnectionName,
        correlationId,
        origin: MessageOrigin.ChargingStationManagementSystem,
      },
    });
    const status = message.payload.status;
    const key = request?.message?.[3]?.key;
    const value = request?.message?.[3]?.value;
    if (status === 'Rejected' || status === 'NotSupported') {
      this._logger.warn?.(
        `Attempted ChangeConfiguration ${correlationId} for ${key}:${value} unsuccessful with status ${status}`,
      );
      return;
    }
    await this._changeConfigurationRepository.createOrUpdateChangeConfiguration(tenantId, {
      tenantId,
      ocppConnectionName,
      key,
      value,
    });
  }

  _handleOcpp16TriggerMessage(message) {
    if (message.payload.status !== 'Accepted') {
      this._logger.error?.('TriggerMessage failed with status:', message);
    }
  }

  _handle16Reset(message, props) {
    this._logger.debug?.('Reset response received:', message, props);
  }

  async _handleOcpp16FirmwareStatusNotification(message) {
    if (message.payload?.status) {
      checkFirmwareDiagnosticsFailure(this._logger, message.context.ocppConnectionName, 'Ocpp16FirmwareStatusNotification', message.payload.status);
    }
    await this.sendCallResultWithMessage(message, {});
  }

  _handleOcpp16UpdateFirmware(message, props) {
    this._logger.debug?.('OCPP 1.6 UpdateFirmware response received:', message, props);
  }

  _handleOcpp16SignedUpdateFirmware(message, props) {
    this._logger.debug?.('OCPP 1.6 SignedUpdateFirmware response received:', message, props);
  }

  async _handleOcpp16ChangeAvailability(message) {
    await this._recordChangeAvailabilityResponse(message);
  }

  async _handleOcpp16DataTransfer(message) {
    if (message.state === MessageState.Request) {
      await this.sendCallResultWithMessage(message, {
        status: 'Accepted',
        data: JSON.stringify({ status: 'Processed' }),
      });
    }
  }
}
