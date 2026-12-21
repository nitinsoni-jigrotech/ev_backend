import { OCPP_CallAction, RegistrationStatusEnum } from '../../../common/config/constants.js';
import { BOOT_STATUS, listSchemaActions } from '../base.js';
import { OCPP1_6_Mapper, OCPP2_0_1_Mapper } from '../mappers.js';

export class BootNotificationService {
  constructor(bootRepository, cache, config, logger = console) {
    this._bootRepository = bootRepository;
    this._cache = cache;
    this._config = config;
    this._logger = logger?.getSubLogger
      ? logger.getSubLogger({ name: 'BootNotificationService' })
      : logger;
  }

  determineBootStatus(bootConfig) {
    let bootStatus = bootConfig
      ? OCPP2_0_1_Mapper.BootMapper.toRegistrationStatusEnumType(bootConfig.status)
      : this._config.ocpp2_0_1?.unknownChargerStatus;

    if (bootStatus === RegistrationStatusEnum.Pending) {
      let needToGetBaseReport = this._config.ocpp2_0_1?.getBaseReportOnPending;
      let needToSetVariables = false;
      if (bootConfig) {
        if (bootConfig.getBaseReportOnPending !== undefined && bootConfig.getBaseReportOnPending !== null) {
          needToGetBaseReport = bootConfig.getBaseReportOnPending;
        }
        if (bootConfig.pendingBootSetVariables && bootConfig.pendingBootSetVariables.length > 0) {
          needToSetVariables = true;
        }
      }
      if (!needToGetBaseReport && !needToSetVariables && this._config.ocpp2_0_1?.autoAccept) {
        bootStatus = RegistrationStatusEnum.Accepted;
      }
    }
    return bootStatus;
  }

  async createBootNotificationResponse(tenantId, ocppConnectionName) {
    const bootConfig = await this._bootRepository.readByKey(tenantId, ocppConnectionName);
    const bootStatus = this.determineBootStatus(bootConfig);
    return {
      currentTime: new Date().toISOString(),
      status: bootStatus,
      statusInfo: OCPP2_0_1_Mapper.BootMapper.toStatusInfo(bootConfig?.statusInfo),
      interval:
        bootStatus === RegistrationStatusEnum.Accepted
          ? bootConfig?.heartbeatInterval || this._config.heartbeatInterval
          : bootConfig?.bootRetryInterval || this._config.bootRetryInterval,
    };
  }

  async updateBootConfig(bootNotificationResponse, tenantId, ocppConnectionName) {
    let bootConfigDbEntity = await this._bootRepository.readByKey(tenantId, ocppConnectionName);
    if (!bootConfigDbEntity) {
      bootConfigDbEntity = await this._bootRepository.createOrUpdateByKey(
        tenantId,
        {
          status: bootNotificationResponse.status,
          statusInfo: bootNotificationResponse.statusInfo,
        },
        ocppConnectionName,
      );
    }
    if (!bootConfigDbEntity) {
      throw new Error('Unable to create/update BootConfig...');
    }
    const updated = await this._bootRepository.updateLastBootTimeByKey(
      tenantId,
      bootNotificationResponse.currentTime,
      ocppConnectionName,
    );
    return updated || bootConfigDbEntity;
  }

  async cacheChargerActionsPermissions(
    ocppConnectionName,
    cachedBootStatus,
    bootNotificationResponseStatus,
  ) {
    const actions201 = listSchemaActions('2.0.1');
    if (bootNotificationResponseStatus === RegistrationStatusEnum.Accepted) {
      if (cachedBootStatus) {
        await Promise.all(
          actions201
            .filter((action) => action !== OCPP_CallAction.BootNotification)
            .map((action) => this._cache.remove(action, ocppConnectionName)),
        );
        await this._cache.remove(BOOT_STATUS, ocppConnectionName);
      }
    } else if (!cachedBootStatus) {
      await Promise.all(
        actions201
          .filter((action) => action !== OCPP_CallAction.BootNotification)
          .map((action) => this._cache.set(action, 'blacklisted', ocppConnectionName)),
      );
    }
  }

  async createGetBaseReportRequest(ocppConnectionName, maxCachingSeconds) {
    const requestId = 0;
    await this._cache.set(requestId.toString(), 'ongoing', ocppConnectionName, maxCachingSeconds);
    return { requestId, reportBase: 'FullInventory' };
  }

  async confirmGetBaseReportSuccess(
    ocppConnectionName,
    requestId,
    getBaseReportMessageConfirmation,
    maxCachingSeconds,
  ) {
    if (!getBaseReportMessageConfirmation?.success) {
      throw new Error(`GetBaseReport failed: ${JSON.stringify(getBaseReportMessageConfirmation)}`);
    }
    let val = await this._cache.onChange(requestId, maxCachingSeconds, ocppConnectionName);
    while (val === 'ongoing') {
      val = await this._cache.onChange(requestId, maxCachingSeconds, ocppConnectionName);
    }
    if (val === 'complete') {
      this._logger.debug?.('GetBaseReport process successful.');
    } else {
      throw new Error('GetBaseReport process failed--message timed out without a response.');
    }
  }

  determineOcpp16BootStatus(bootConfig) {
    let bootStatus = bootConfig
      ? OCPP1_6_Mapper.BootMapper.toRegistrationStatusEnumType(bootConfig.status)
      : this._config.ocpp1_6?.unknownChargerStatus;

    if (bootStatus === RegistrationStatusEnum.Pending) {
      let needToGetConfigurations = true;
      let needToChangeConfigurations = true;
      if (bootConfig) {
        if (bootConfig.getConfigurationsOnPending !== undefined && bootConfig.getConfigurationsOnPending !== null) {
          needToGetConfigurations = bootConfig.getConfigurationsOnPending;
        }
        if (bootConfig.changeConfigurationsOnPending !== undefined && bootConfig.changeConfigurationsOnPending !== null) {
          needToChangeConfigurations = bootConfig.changeConfigurationsOnPending;
        }
      }
      if (!needToGetConfigurations && !needToChangeConfigurations) {
        bootStatus = RegistrationStatusEnum.Accepted;
      }
    }
    return bootStatus;
  }

  async createOcpp16BootNotificationResponse(tenantId, ocppConnectionName) {
    const boot = await this._bootRepository.readByKey(tenantId, ocppConnectionName);
    const status = this.determineOcpp16BootStatus(boot);
    return {
      currentTime: new Date().toISOString(),
      status,
      interval:
        status === RegistrationStatusEnum.Accepted
          ? boot?.heartbeatInterval || this._config.heartbeatInterval
          : boot?.bootRetryInterval || this._config.bootRetryInterval,
    };
  }

  async cacheOcpp16ChargerActionsPermissions(
    ocppConnectionName,
    cachedBootStatus,
    bootNotificationResponseStatus,
  ) {
    const actions16 = listSchemaActions('1.6');
    if (bootNotificationResponseStatus === RegistrationStatusEnum.Accepted) {
      if (cachedBootStatus) {
        await Promise.all(
          actions16
            .filter((action) => action !== OCPP_CallAction.BootNotification)
            .map((action) => this._cache.remove(action, ocppConnectionName)),
        );
        await this._cache.remove(BOOT_STATUS, ocppConnectionName);
      }
    } else if (!cachedBootStatus) {
      await Promise.all(
        actions16
          .filter((action) => action !== OCPP_CallAction.BootNotification)
          .map((action) => this._cache.set(action, 'blacklisted', ocppConnectionName)),
      );
    }
  }

  async updateOcpp16BootConfig(response, tenantId, ocppConnectionName) {
    const heartbeatInterval = response.status === 'Accepted' ? response.interval : undefined;
    const bootRetryInterval = response.status !== 'Accepted' ? response.interval : undefined;
    let bootConfigDbEntity = await this._bootRepository.createOrUpdateByKey(
      tenantId,
      { status: response.status, heartbeatInterval, bootRetryInterval },
      ocppConnectionName,
    );
    if (bootConfigDbEntity) {
      bootConfigDbEntity = await this._bootRepository.updateLastBootTimeByKey(
        tenantId,
        response.currentTime,
        ocppConnectionName,
      );
    }
    if (!bootConfigDbEntity) {
      throw new Error('Unable to create/update BootConfig...');
    }
    return bootConfigDbEntity;
  }
}
