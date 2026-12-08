import { BaseRepository } from '../BaseRepository.js';
import { queryOne, withTransaction } from '../../db/index.js';

export class CertificateRepository extends BaseRepository {
  constructor(logger = console) {
    super({ tableName: 'Certificates', primaryKey: 'id', hasTenantId: true, logger });
  }

  async createOrUpdateCertificate(tenantId, cert) {
    const payload = { ...cert, tenantId };
    let saved;
    if (payload.serialNumber && payload.issuerName) {
      const existing = await this.readOnlyOneByQuery(tenantId, {
        where: { serialNumber: payload.serialNumber, issuerName: payload.issuerName },
      });
      if (existing) saved = await this.updateByKey(tenantId, payload, existing.id);
    }
    if (!saved) saved = await this.create(payload);
    if (saved && saved.serialNumber !== undefined && saved.serialNumber !== null) {
      saved = { ...saved, serialNumber: String(saved.serialNumber) };
    }
    return saved;
  }
}

export class ChangeConfigurationRepository extends BaseRepository {
  constructor(logger = console) {
    super({ tableName: 'ChangeConfigurations', primaryKey: 'id', hasTenantId: true, logger });
  }

  async createOrUpdateChangeConfiguration(tenantId, configuration) {
    const existing = await this.readOnlyOneByQuery(tenantId, {
      where: { ocppConnectionName: configuration.ocppConnectionName, key: configuration.key },
    });
    if (existing) {
      return this.updateByKey(tenantId, configuration, existing.id);
    }
    return this.create({ ...configuration, tenantId });
  }
}

export class ChargingProfileRepository extends BaseRepository {
  constructor(logger = console) {
    super({ tableName: 'ChargingProfiles', primaryKey: 'databaseId', hasTenantId: true, logger });
    this.chargingSchedule = new BaseRepository({
      tableName: 'ChargingSchedules',
      primaryKey: 'databaseId',
      hasTenantId: true,
      logger,
    });
    this.salesTariff = new BaseRepository({
      tableName: 'SalesTariffs',
      primaryKey: 'databaseId',
      hasTenantId: true,
      logger,
    });
    this.chargingNeeds = new BaseRepository({
      tableName: 'ChargingNeeds',
      primaryKey: 'id',
      hasTenantId: true,
      logger,
    });
    this.compositeSchedule = new BaseRepository({
      tableName: 'CompositeSchedules',
      primaryKey: 'id',
      hasTenantId: true,
      logger,
    });
  }

  async getNextChargingProfileId(tenantId, ocppConnectionName) {
    const row = await queryOne(
      'SELECT COALESCE(MAX("id"), 0) + 1 AS next_id FROM "ChargingProfiles" WHERE "tenantId" = $1 AND "ocppConnectionName" = $2',
      [tenantId, ocppConnectionName],
    );
    return Number(row?.next_id ?? 1);
  }

  async getNextChargingScheduleId(tenantId, ocppConnectionName) {
    const row = await queryOne(
      'SELECT COALESCE(MAX("id"), 0) + 1 AS next_id FROM "ChargingSchedules" WHERE "tenantId" = $1 AND "ocppConnectionName" = $2',
      [tenantId, ocppConnectionName],
    );
    return Number(row?.next_id ?? 1);
  }

  async getNextStackLevel(tenantId, ocppConnectionName, transactionDatabaseId, profilePurpose) {
    const row = await queryOne(
      `SELECT COALESCE(MAX("stackLevel"), -1) + 1 AS next_level
       FROM "ChargingProfiles"
       WHERE "tenantId" = $1 AND "ocppConnectionName" = $2
         AND "chargingProfilePurpose" = $3
         AND "transactionDatabaseId" IS NOT DISTINCT FROM $4`,
      [tenantId, ocppConnectionName, profilePurpose, transactionDatabaseId ?? null],
    );
    return Number(row?.next_level ?? 0);
  }

  async createOrUpdateChargingProfile(
    tenantId,
    chargingProfile,
    ocppConnectionName,
    evseId = null,
    chargingLimitSource = 'CSO',
    isActive = false,
  ) {
    return withTransaction(async (tx) => {
      const existing = await this.findOne({
        where: { tenantId, ocppConnectionName, id: chargingProfile.id },
        transaction: tx,
      });
      const data = {
        tenantId,
        ocppConnectionName,
        id: chargingProfile.id,
        chargingProfileKind: chargingProfile.chargingProfileKind,
        chargingProfilePurpose: chargingProfile.chargingProfilePurpose,
        recurrencyKind: chargingProfile.recurrencyKind,
        stackLevel: chargingProfile.stackLevel,
        validFrom: chargingProfile.validFrom,
        validTo: chargingProfile.validTo,
        evseId,
        isActive,
        chargingLimitSource,
        transactionDatabaseId: chargingProfile.transactionDatabaseId ?? null,
      };

      const savedProfile = existing
        ? await this.updateByKey(tenantId, data, existing.databaseId, { transaction: tx })
        : await this.create(data, { transaction: tx });

      if (Array.isArray(chargingProfile.chargingSchedule)) {
        for (const sched of chargingProfile.chargingSchedule) {
          await this.chargingSchedule.create(
            {
              tenantId,
              ocppConnectionName,
              id: sched.id ?? (await this.getNextChargingScheduleId(tenantId, ocppConnectionName)),
              chargingRateUnit: sched.chargingRateUnit,
              chargingSchedulePeriod: sched.chargingSchedulePeriod,
              duration: sched.duration,
              minChargingRate: sched.minChargingRate,
              startSchedule: sched.startSchedule,
              timeBase: sched.timeBase,
              chargingProfileDatabaseId: savedProfile.databaseId,
            },
            { transaction: tx },
          );
        }
      }
      return savedProfile;
    });
  }

  async createChargingNeeds(tenantId, chargingNeeds, _ocppConnectionName) {
    return this.chargingNeeds.create({
      tenantId,
      acChargingParameters: chargingNeeds.acChargingParameters,
      dcChargingParameters: chargingNeeds.dcChargingParameters,
      departureTime: chargingNeeds.departureTime,
      requestedEnergyTransfer: chargingNeeds.requestedEnergyTransfer,
      maxScheduleTuples: chargingNeeds.maxScheduleTuples,
      evseId: chargingNeeds.evseId,
      transactionDatabaseId: chargingNeeds.transactionDatabaseId,
    });
  }

  async findChargingNeedsByEvseDBIdAndTransactionDBId(tenantId, evseDBId, transactionDatabaseId) {
    return this.chargingNeeds.readOnlyOneByQuery(tenantId, {
      where: { evseId: evseDBId, transactionDatabaseId },
    });
  }

  async createCompositeSchedule(tenantId, compositeSchedule, ocppConnectionName) {
    return this.compositeSchedule.create({
      ...compositeSchedule,
      tenantId,
      ocppConnectionName,
    });
  }
}

export class ChargingStationSecurityInfoRepository extends BaseRepository {
  constructor(logger = console) {
    super({
      tableName: 'ChargingStationSecurityInfos',
      primaryKey: 'id',
      hasTenantId: true,
      resolveStationId: true,
      logger,
    });
  }

  async readChargingStationPublicKeyFileId(tenantId, ocppConnectionName) {
    const row = await this.readOnlyOneByQuery(tenantId, { where: { ocppConnectionName } });
    return row?.publicKeyFileId || '';
  }

  async readOrCreateChargingStationInfo(tenantId, ocppConnectionName, publicKeyFileId) {
    const existing = await this.readOnlyOneByQuery(tenantId, { where: { ocppConnectionName } });
    if (existing) {
      await this.updateByKey(tenantId, { publicKeyFileId }, existing.id);
      return;
    }
    await this.create({ tenantId, ocppConnectionName, publicKeyFileId });
  }
}

export class LocalAuthListRepository extends BaseRepository {
  constructor(logger = console) {
    super({ tableName: 'LocalListVersions', primaryKey: 'id', hasTenantId: true, logger });
    this.sendLocalList = new BaseRepository({
      tableName: 'SendLocalLists',
      primaryKey: 'id',
      hasTenantId: true,
      logger,
    });
    this.localListAuth = new BaseRepository({
      tableName: 'LocalListAuthorizations',
      primaryKey: 'id',
      hasTenantId: true,
      logger,
    });
    this.sendLocalListAuth = new BaseRepository({
      tableName: 'SendLocalListAuthorizations',
      primaryKey: 'id',
      hasTenantId: true,
      logger,
    });
    this.localListVersionAuth = new BaseRepository({
      tableName: 'LocalListVersionAuthorizations',
      primaryKey: 'id',
      hasTenantId: true,
      logger,
    });
  }

  async createSendLocalListFromRequestData(
    tenantId,
    ocppConnectionName,
    correlationId,
    updateType,
    versionNumber,
    localAuthorizationList = [],
  ) {
    return withTransaction(async (tx) => {
      const sendList = await this.sendLocalList.create(
        { tenantId, ocppConnectionName, correlationId, updateType, versionNumber },
        { transaction: tx },
      );
      for (const item of localAuthorizationList || []) {
        const auth = await this.localListAuth.create(
          {
            tenantId,
            idToken: item.idToken?.idToken,
            idTokenType: item.idToken?.type,
            status: item.idTokenInfo?.status,
            cacheExpiryDateTime: item.idTokenInfo?.cacheExpiryDateTime,
            chargingPriority: item.idTokenInfo?.chargingPriority,
            language1: item.idTokenInfo?.language1,
            language2: item.idTokenInfo?.language2,
            personalMessage: item.idTokenInfo?.personalMessage,
          },
          { transaction: tx },
        );
        await this.sendLocalListAuth.create(
          { tenantId, sendLocalListId: sendList.id, authorizationId: auth.id },
          { transaction: tx },
        );
      }
      return sendList;
    });
  }

  async validateOrReplaceLocalListVersionForStation(tenantId, versionNumber, ocppConnectionName) {
    const existing = await this.readOnlyOneByQuery(tenantId, { where: { ocppConnectionName } });
    if (!existing) {
      await this.create({ tenantId, ocppConnectionName, versionNumber });
    } else if (existing.versionNumber !== versionNumber) {
      await this.localListVersionAuth.deleteAllByQuery(tenantId, {
        where: { localListVersionId: existing.id },
      });
      await this.updateByKey(tenantId, { versionNumber }, existing.id);
    }
  }

  async getSendLocalListRequestByStationIdAndCorrelationId(tenantId, ocppConnectionName, correlationId) {
    return this.sendLocalList.readOnlyOneByQuery(tenantId, {
      where: { ocppConnectionName, correlationId },
    });
  }

  async createOrUpdateLocalListVersionFromStationIdAndSendLocalList(
    tenantId,
    ocppConnectionName,
    sendLocalList,
  ) {
    const existing = await this.readOnlyOneByQuery(tenantId, { where: { ocppConnectionName } });
    if (existing) {
      return this.updateByKey(tenantId, { versionNumber: sendLocalList.versionNumber }, existing.id);
    }
    return this.create({
      tenantId,
      ocppConnectionName,
      versionNumber: sendLocalList.versionNumber,
    });
  }
}

export class MessageInfoRepository extends BaseRepository {
  constructor(logger = console) {
    super({ tableName: 'MessageInfos', primaryKey: 'databaseId', hasTenantId: true, logger });
  }

  async deactivateAllByStationId(tenantId, ocppConnectionName) {
    await this.updateAllByQuery(tenantId, { active: false }, { where: { ocppConnectionName } });
  }

  async createOrUpdateByMessageInfoTypeAndStationId(tenantId, value, ocppConnectionName, componentId) {
    const existing = await this.readOnlyOneByQuery(tenantId, {
      where: { ocppConnectionName, id: value.id },
    });
    const data = {
      tenantId,
      ocppConnectionName,
      id: value.id,
      priority: value.priority,
      state: value.state,
      startDateTime: value.startDateTime,
      endDateTime: value.endDateTime,
      transactionId: value.transactionId,
      message: value.message,
      active: true,
      displayComponentId: componentId ?? null,
    };
    if (existing) {
      return this.updateByKey(tenantId, data, existing.databaseId);
    }
    return this.create(data);
  }
}

export class ReservationRepository extends BaseRepository {
  constructor(logger = console) {
    super({ tableName: 'Reservations', primaryKey: 'databaseId', hasTenantId: true, logger });
  }

  async getNextReservationId(tenantId, ocppConnectionName) {
    const row = await queryOne(
      'SELECT COALESCE(MAX("id"), 0) + 1 AS next_id FROM "Reservations" WHERE "tenantId" = $1 AND "ocppConnectionName" = $2',
      [tenantId, ocppConnectionName],
    );
    return Number(row?.next_id ?? 1);
  }

  async createOrUpdateReservation(tenantId, reserveNowRequest, ocppConnectionName, isActive = false) {
    const existing = await this.readOnlyOneByQuery(tenantId, {
      where: { ocppConnectionName, id: reserveNowRequest.id },
    });
    const data = {
      tenantId,
      ocppConnectionName,
      id: reserveNowRequest.id,
      expiryDateTime: reserveNowRequest.expiryDateTime,
      connectorType: reserveNowRequest.connectorType,
      evseId: reserveNowRequest.evseId,
      idToken: reserveNowRequest.idToken,
      groupIdToken: reserveNowRequest.groupIdToken,
      isActive,
    };
    if (existing) {
      return this.updateByKey(tenantId, data, existing.databaseId);
    }
    return this.create(data);
  }
}

export class TenantRepository extends BaseRepository {
  constructor(logger = console) {
    super({ tableName: 'Tenants', primaryKey: 'id', hasTenantId: false, logger });
  }

  async createTenant(tenant) {
    return this.create(tenant);
  }
}

export class VariableMonitoringRepository extends BaseRepository {
  constructor(logger = console) {
    super({
      tableName: 'VariableMonitorings',
      primaryKey: 'databaseId',
      hasTenantId: true,
      resolveStationId: true,
      logger,
    });
    this.statusRepo = new BaseRepository({
      tableName: 'VariableMonitoringStatuses',
      primaryKey: 'id',
      hasTenantId: true,
      logger,
    });
    this.eventDataRepo = new BaseRepository({
      tableName: 'EventData',
      primaryKey: 'id',
      hasTenantId: true,
      resolveStationId: true,
      logger,
    });
  }

  async createOrUpdateByMonitoringDataTypeAndStationId(
    tenantId,
    value,
    componentId,
    variableId,
    ocppConnectionName,
  ) {
    const saved = [];
    for (const vm of value.variableMonitoring || []) {
      const existing = await this.readOnlyOneByQuery(tenantId, {
        where: { ocppConnectionName, id: vm.id },
      });
      const data = {
        tenantId,
        ocppConnectionName,
        id: vm.id,
        transaction: vm.transaction,
        value: vm.value,
        type: vm.type,
        severity: vm.severity,
        eventNotificationType: vm.eventNotificationType,
        componentId,
        variableId,
      };
      saved.push(
        existing
          ? await this.updateByKey(tenantId, data, existing.databaseId)
          : await this.create(data),
      );
    }
    return saved;
  }

  async createVariableMonitoringStatus(tenantId, status, statusInfo, variableMonitoringId) {
    return this.statusRepo.create({ tenantId, status, statusInfo, variableMonitoringId });
  }

  async createOrUpdateBySetMonitoringDataTypeAndStationId(
    tenantId,
    value,
    componentId,
    variableId,
    ocppConnectionName,
  ) {
    const existing = value.id
      ? await this.readOnlyOneByQuery(tenantId, { where: { ocppConnectionName, id: value.id } })
      : undefined;
    const data = {
      tenantId,
      ocppConnectionName,
      id: value.id,
      transaction: value.transaction,
      value: value.value,
      type: value.type,
      severity: value.severity,
      componentId,
      variableId,
    };
    if (existing) return this.updateByKey(tenantId, data, existing.databaseId);
    return this.create(data);
  }

  async rejectAllVariableMonitoringsByStationId(tenantId, action, ocppConnectionName) {
    const rows = await this.readAllByQuery(tenantId, { where: { ocppConnectionName } });
    for (const r of rows) {
      await this.createVariableMonitoringStatus(tenantId, 'Rejected', { reasonCode: action }, r.databaseId);
    }
  }

  async rejectVariableMonitoringByIdAndStationId(tenantId, action, id, ocppConnectionName) {
    const row = await this.readOnlyOneByQuery(tenantId, { where: { ocppConnectionName, id } });
    if (row) {
      await this.createVariableMonitoringStatus(tenantId, 'Rejected', { reasonCode: action }, row.databaseId);
    }
  }

  async updateResultByStationId(tenantId, result, ocppConnectionName) {
    const row = await this.readOnlyOneByQuery(tenantId, {
      where: { ocppConnectionName, id: result.id },
    });
    if (row) {
      await this.createVariableMonitoringStatus(tenantId, result.status, result.statusInfo, row.databaseId);
    }
    return row;
  }

  async createEventDatumByComponentIdAndVariableIdAndStationId(
    tenantId,
    event,
    componentId,
    variableId,
    ocppConnectionName,
  ) {
    return this.eventDataRepo.create({
      tenantId,
      ocppConnectionName,
      eventId: event.eventId,
      trigger: event.trigger,
      cause: event.cause,
      timestamp: event.timestamp,
      actualValue: event.actualValue,
      techCode: event.techCode,
      techInfo: event.techInfo,
      cleared: event.cleared,
      transactionId: event.transactionId,
      variableMonitoringId: event.variableMonitoringId,
      eventNotificationType: event.eventNotificationType,
      componentId,
      variableId,
    });
  }
}
