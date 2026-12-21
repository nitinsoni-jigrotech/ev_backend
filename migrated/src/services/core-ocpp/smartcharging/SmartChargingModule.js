import { EventGroup, OCPPVersion, OCPP_CallAction } from '../../../common/config/constants.js';
import { RepositoryStore } from '../../../common/models/index.js';
import {
  AbstractModule,
  ChargingStationSequenceTypeEnum,
  IdGenerator,
  MessageOrigin,
} from '../base.js';
import { OCPP1_6_Mapper, OCPP2_0_1_Mapper } from '../mappers.js';
import { InternalSmartCharging } from './InternalSmartCharging.js';

export class SmartChargingModule extends AbstractModule {
  constructor(
    config,
    cache,
    sender,
    handler,
    logger = console,
    ocppValidator = null,
    repositories = null,
    smartChargingService = null,
    idGenerator = null,
  ) {
    super(
      config,
      cache,
      handler,
      sender,
      EventGroup.SmartCharging,
      logger,
      ocppValidator,
    );

    const store = repositories || new RepositoryStore(this._logger);
    this._requests = config.modules?.smartcharging?.requests ?? [];
    this._responses = config.modules?.smartcharging?.responses ?? [];

    this._transactionEventRepository = store.transactionEventRepository;
    this._deviceModelRepository = store.deviceModelRepository;
    this._chargingProfileRepository = store.chargingProfileRepository;
    this._ocppMessageRepository = store.ocppMessageRepository;

    this._smartChargingService =
      smartChargingService ||
      new InternalSmartCharging(this._chargingProfileRepository, this._logger);

    this._idGenerator =
      idGenerator || new IdGenerator(store.chargingStationSequenceRepository);

    this._registerHandlers();
  }

  _registerHandlers() {
    const ocpp2Versions = [OCPPVersion.OCPP2_0_1, OCPPVersion.OCPP2_1];

    this._registerHandler(
      ocpp2Versions,
      OCPP_CallAction.NotifyEVChargingNeeds,
      this._handleNotifyEVChargingNeeds,
    );
    this._registerHandler(
      ocpp2Versions,
      OCPP_CallAction.NotifyEVChargingSchedule,
      this._handleNotifyEVChargingSchedule,
    );
    this._registerHandler(
      ocpp2Versions,
      OCPP_CallAction.NotifyChargingLimit,
      this._handleNotifyChargingLimit,
    );
    this._registerHandler(
      ocpp2Versions,
      OCPP_CallAction.ReportChargingProfiles,
      this._handleReportChargingProfiles,
    );
    this._registerHandler(
      ocpp2Versions,
      OCPP_CallAction.ClearChargingProfile,
      this._handleClearChargingProfile,
    );
    this._registerHandler(
      ocpp2Versions,
      OCPP_CallAction.GetChargingProfiles,
      this._handleGetChargingProfiles,
    );
    this._registerHandler(
      ocpp2Versions,
      OCPP_CallAction.SetChargingProfile,
      this._handleSetChargingProfile,
    );
    this._registerHandler(
      ocpp2Versions,
      OCPP_CallAction.ClearedChargingLimit,
      this._handleClearedChargingLimit,
    );
    this._registerHandler(
      [OCPPVersion.OCPP2_0_1],
      OCPP_CallAction.GetCompositeSchedule,
      this._handleGetCompositeSchedule,
    );

    // OCPP 1.6 response handlers
    this._registerHandler(
      [OCPPVersion.OCPP1_6],
      OCPP_CallAction.SetChargingProfile,
      this._handleOcpp16SetChargingProfile,
    );
    this._registerHandler(
      [OCPPVersion.OCPP1_6],
      OCPP_CallAction.ClearChargingProfile,
      this._handleOcpp16ClearChargingProfile,
    );
    this._registerHandler(
      [OCPPVersion.OCPP1_6],
      OCPP_CallAction.GetCompositeSchedule,
      this._handleOcpp16GetCompositeSchedule,
    );
  }

  get transactionEventRepository() {
    return this._transactionEventRepository;
  }

  get deviceModelRepository() {
    return this._deviceModelRepository;
  }

  get chargingProfileRepository() {
    return this._chargingProfileRepository;
  }

  get ocppMessageRepository() {
    return this._ocppMessageRepository;
  }

  async _handleNotifyEVChargingNeeds(message) {
    this._logger.debug('NotifyEVChargingNeeds received:', message);
    const request = message.payload;
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const givenNeeds = request.chargingNeeds;

    const activeTransaction =
      await this._transactionEventRepository.getActiveTransactionByStationIdAndEvseId(
        tenantId,
        ocppConnectionName,
        request.evseId,
      );
    this._logger.info(
      `Found active transaction on station ${ocppConnectionName} evse ${request.evseId}: ${JSON.stringify(activeTransaction)}`,
    );

    // OCPP 2.0.1 Part 2 K17.FR.06
    const hasAcOrDcChargingParameters =
      givenNeeds.dcChargingParameters !== null || givenNeeds.acChargingParameters !== null;
    this._logger.info(`Has AC or DC charging parameters: ${hasAcOrDcChargingParameters}`);

    const matchedChargingType =
      ((givenNeeds.dcChargingParameters ?? false) &&
        givenNeeds.requestedEnergyTransfer === 'DC') ||
      ((givenNeeds.acChargingParameters ?? false) &&
        givenNeeds.requestedEnergyTransfer !== 'DC');
    this._logger.info(
      `Matched chargingParameters and requestedEnergyTransfer type: ${matchedChargingType}`,
    );

    if (!activeTransaction || !hasAcOrDcChargingParameters || !matchedChargingType) {
      await this.sendCallResultWithMessage(message, {
        status: 'Rejected',
      });
      return;
    }

    let chargingProfile;
    try {
      chargingProfile = await this._smartChargingService.calculateChargingProfile(
        request,
        activeTransaction,
        tenantId,
        ocppConnectionName,
      );
    } catch (error) {
      this._logger.error(`Failed to calculate charging profile: ${error}`);
      await this.sendCallResultWithMessage(message, {
        status: 'Rejected',
      });
      return;
    }

    const chargingNeeds = await this._chargingProfileRepository.createChargingNeeds(
      tenantId,
      request,
      ocppConnectionName,
    );
    this._logger.info(`Charging needs created: ${JSON.stringify(chargingNeeds)}`);

    await this.sendCallResultWithMessage(message, {
      status: 'Accepted',
    });

    const storedChargingProfile =
      await this._chargingProfileRepository.createOrUpdateChargingProfile(
        tenantId,
        OCPP2_0_1_Mapper.ChargingProfileMapper.fromChargingProfileType(chargingProfile),
        ocppConnectionName,
        request.evseId,
      );
    this._logger.info(`Charging profile created: ${JSON.stringify(storedChargingProfile)}`);

    await this.sendCall(
      ocppConnectionName,
      message.context.tenantId,
      OCPPVersion.OCPP2_1,
      OCPP_CallAction.SetChargingProfile,
      { evseId: request.evseId, chargingProfile },
    );
  }

  async _handleNotifyEVChargingSchedule(message) {
    this._logger.debug('NotifyEVChargingSchedule received:', message);
    const request = message.payload;
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;

    await this.sendCallResultWithMessage(message, {
      status: 'Accepted',
    });

    const activeTransaction =
      await this._transactionEventRepository.getActiveTransactionByStationIdAndEvseId(
        tenantId,
        ocppConnectionName,
        request.evseId,
      );
    if (!activeTransaction) {
      this._logger.error(
        `No active transaction on station ${ocppConnectionName} evse ${request.evseId}`,
      );
      return;
    }
    this._logger.info(
      `Found active transaction on station ${ocppConnectionName} evse ${request.evseId}: ${JSON.stringify(activeTransaction)}`,
    );

    try {
      await this._smartChargingService.checkLimitsOfChargingSchedule(
        request,
        tenantId,
        ocppConnectionName,
        activeTransaction,
      );
    } catch (error) {
      this._logger.error(
        `EV charging schedule is NOT within limits of existing ChargingSchedule: ${error}`,
      );
      const setChargingProfileRequest = await this._generateSetChargingProfileRequest(
        request,
        activeTransaction,
        tenantId,
        ocppConnectionName,
      );
      await this.sendCall(
        ocppConnectionName,
        message.context.tenantId,
        message.protocol,
        OCPP_CallAction.SetChargingProfile,
        setChargingProfileRequest,
      );
    }
  }

  async _handleNotifyChargingLimit(message) {
    this._logger.debug('NotifyChargingLimit received:', message);
    const messageConfirmation = await this.sendCallResultWithMessage(message, {});
    this._logger.debug('NotifyChargingLimit response sent:', messageConfirmation);
  }

  async _handleReportChargingProfiles(message) {
    this._logger.debug('ReportChargingProfiles received:', message);
    const chargingProfiles = message.payload.chargingProfile;
    const tenantId = message.context.tenantId;
    for (const chargingProfile of chargingProfiles) {
      await this._chargingProfileRepository.createOrUpdateChargingProfile(
        tenantId,
        OCPP2_0_1_Mapper.ChargingProfileMapper.fromChargingProfileType(chargingProfile),
        message.context.ocppConnectionName,
        message.payload.evseId,
        message.payload.chargingLimitSource,
        true,
      );
    }

    const messageConfirmation = await this.sendCallResultWithMessage(message, {});
    this._logger.debug('ReportChargingProfiles response sent:', messageConfirmation);
  }

  async _handleClearChargingProfile(message) {
    this._logger.info(
      `[OCPP 2.0.1 ClearChargingProfile Response] Station: ${message.context.ocppConnectionName} | Status: ${message.payload.status}`,
      message.payload,
    );

    const tenantId = message.context.tenantId;
    if (message.payload.status === 'Accepted') {
      const ocppConnectionName = message.context.ocppConnectionName;
      await this._chargingProfileRepository.updateAllByQuery(
        tenantId,
        { isActive: false },
        {
          where: {
            tenantId,
            ocppConnectionName,
            isActive: true,
          },
        },
      );
      await this.sendCall(
        ocppConnectionName,
        message.context.tenantId,
        message.protocol,
        OCPP_CallAction.GetChargingProfiles,
        {
          requestId: await this._idGenerator.generateRequestId(
            message.context.tenantId,
            message.context.ocppConnectionName,
            ChargingStationSequenceTypeEnum.getChargingProfiles,
          ),
          chargingProfile: {
            chargingLimitSource: ['CSO', 'EMS', 'SO', 'Other'],
          },
        },
      );
    } else {
      this._logger.error(`Failed to clear charging profile: ${JSON.stringify(message.payload)}`);
    }
  }

  _handleGetChargingProfiles(message) {
    this._logger.debug('GetChargingProfiles response received:', message);
  }

  async _handleSetChargingProfile(message) {
    const response = message.payload;
    const tenantId = message.context.tenantId;
    this._logger.info(
      `[OCPP 2.0.1 SetChargingProfile Response] Station: ${message.context.ocppConnectionName} | Status: ${response.status}`,
      response,
    );
    if (response.status === 'Rejected') {
      this._logger.warn(
        `[OCPP 2.0.1 SetChargingProfile REJECTED] Station: ${message.context.ocppConnectionName}:`,
        response,
      );
    } else {
      const ocppConnectionName = message.context.ocppConnectionName;
      await this._chargingProfileRepository.updateAllByQuery(
        tenantId,
        { isActive: false },
        {
          where: {
            tenantId,
            ocppConnectionName,
            isActive: true,
            chargingLimitSource: 'CSO',
          },
        },
      );
      await this.sendCall(
        ocppConnectionName,
        message.context.tenantId,
        message.protocol,
        OCPP_CallAction.GetChargingProfiles,
        {
          requestId: await this._idGenerator.generateRequestId(
            message.context.tenantId,
            message.context.ocppConnectionName,
            ChargingStationSequenceTypeEnum.getChargingProfiles,
          ),
          chargingProfile: {
            chargingLimitSource: ['CSO'],
          },
        },
      );
    }
  }

  async _handleClearedChargingLimit(message) {
    this._logger.debug('ClearedChargingLimit request received:', message);
    await this.sendCallResultWithMessage(message, {});
  }

  async _handleGetCompositeSchedule(message) {
    this._logger.debug('GetCompositeSchedule response received:', message);
    const tenantId = message.context.tenantId;
    const response = message.payload;
    if (response.status === 'Accepted') {
      if (response.schedule) {
        const compositeSchedule = await this._chargingProfileRepository.createCompositeSchedule(
          tenantId,
          OCPP2_0_1_Mapper.ChargingProfileMapper.fromCompositeScheduleType(response.schedule),
          message.context.ocppConnectionName,
        );
        this._logger.info(`Composite schedule created: ${JSON.stringify(compositeSchedule)}`);
      } else {
        this._logger.error(
          `Missing schedule in response: ${response.status} ${JSON.stringify(response.statusInfo)}`,
        );
      }
    } else {
      this._logger.error(
        `Failed to get composite schedule: ${response.status} ${JSON.stringify(response.statusInfo)}`,
      );
    }
  }

  async _generateSetChargingProfileRequest(request, transaction, tenantId, ocppConnectionName) {
    const { chargingSchedule, evseId } = request;
    const purpose = 'TxProfile';
    chargingSchedule.id = await this._chargingProfileRepository.getNextChargingScheduleId(
      tenantId,
      ocppConnectionName,
    );

    const chargingProfile = {
      id: await this._chargingProfileRepository.getNextChargingProfileId(
        tenantId,
        ocppConnectionName,
      ),
      stackLevel: await this._chargingProfileRepository.getNextStackLevel(
        tenantId,
        ocppConnectionName,
        transaction.id,
        purpose,
      ),
      chargingProfilePurpose: purpose,
      chargingProfileKind: 'Absolute',
      chargingSchedule: [chargingSchedule],
      transactionId: transaction.transactionId,
    };

    return {
      evseId,
      chargingProfile,
    };
  }

  async _handleOcpp16SetChargingProfile(message) {
    this._logger.info(
      `[OCPP 1.6 SetChargingProfile Response] Station: ${message.context.ocppConnectionName} | Status: ${message.payload.status}`,
      message.payload,
    );

    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;

    if (message.payload.status === 'Accepted') {
      const originalMessage = await this._ocppMessageRepository.readOnlyOneByQuery(tenantId, {
        where: {
          tenantId,
          ocppConnectionName,
          correlationId: message.context.correlationId,
          origin: MessageOrigin.ChargingStationManagementSystem,
        },
      });

      if (originalMessage) {
        const originalRequest = originalMessage.message[3];
        const mapped = OCPP1_6_Mapper.ChargingProfileMapper.fromSetChargingProfileRequest(
          originalRequest.csChargingProfiles,
        );

        await this._chargingProfileRepository.createOrUpdateChargingProfile(
          tenantId,
          mapped,
          ocppConnectionName,
          originalRequest.connectorId,
          'CSO',
          true,
        );
      } else {
        this._logger.error(
          `OCPP 1.6 SetChargingProfile accepted but original request not found by CorrelationId ${message.context.correlationId}.`,
        );
      }
    } else if (message.payload.status === 'NotSupported') {
      this._logger.warn(
        `OCPP 1.6 SetChargingProfile not supported by station ${message.context.ocppConnectionName}: ${JSON.stringify(message.payload)}`,
      );
    } else {
      this._logger.error(
        `OCPP 1.6 SetChargingProfile rejected: ${JSON.stringify(message.payload)}`,
      );
    }
  }

  async _handleOcpp16ClearChargingProfile(message) {
    this._logger.info(
      `[OCPP 1.6 ClearChargingProfile Response] Station: ${message.context.ocppConnectionName} | Status: ${message.payload.status}`,
      message.payload,
    );

    const tenantId = message.context.tenantId;
    if (message.payload.status === 'Accepted') {
      const ocppConnectionName = message.context.ocppConnectionName;
      await this._chargingProfileRepository.updateAllByQuery(
        tenantId,
        { isActive: false },
        {
          where: {
            tenantId,
            ocppConnectionName,
            isActive: true,
          },
        },
      );
    } else {
      this._logger.error(
        `OCPP 1.6 ClearChargingProfile failed: ${JSON.stringify(message.payload)}`,
      );
    }
  }

  async _handleOcpp16GetCompositeSchedule(message) {
    this._logger.debug('OCPP 1.6 GetCompositeScheduleResponse received:', message);
    const tenantId = message.context.tenantId;
    const ocppConnectionName = message.context.ocppConnectionName;
    const response = message.payload;

    if (response.status === 'Accepted' && response.chargingSchedule) {
      const compositeSchedule = {
        evseId: response.connectorId ?? 0,
        duration: response.chargingSchedule.duration ?? 0,
        scheduleStart: response.chargingSchedule.startSchedule ?? new Date().toISOString(),
        chargingRateUnit: response.chargingSchedule.chargingRateUnit,
        chargingSchedulePeriod: response.chargingSchedule.chargingSchedulePeriod.map((p) => ({
          startPeriod: p.startPeriod,
          limit: p.limit,
          numberPhases: p.numberPhases ?? undefined,
        })),
      };
      const saved = await this._chargingProfileRepository.createCompositeSchedule(
        tenantId,
        compositeSchedule,
        ocppConnectionName,
      );
      this._logger.info(`OCPP 1.6 Composite schedule created: ${JSON.stringify(saved)}`);
    } else {
      this._logger.error(`OCPP 1.6 GetCompositeSchedule failed: ${JSON.stringify(response)}`);
    }
  }
}
