import { BaseRepository } from '../../common/models/BaseRepository.js';
import { queryAll, queryOne, withTransaction } from '../../common/db/index.js';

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
      let transactionDBId = chargingProfile.transactionDatabaseId ?? null;
      if (chargingProfile.transactionId) {
        const activeTx = await queryOne(
          `SELECT "id" FROM "Transactions"
           WHERE "tenantId" = $1 AND "ocppConnectionName" = $2 AND "transactionId" = $3
           ORDER BY "updatedAt" DESC LIMIT 1`,
          [tenantId, ocppConnectionName, String(chargingProfile.transactionId)],
          tx,
        );
        if (activeTx) transactionDBId = activeTx.id;
      }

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
        transactionDatabaseId: transactionDBId,
      };

      const savedProfile = existing
        ? await this.updateByKey(tenantId, data, existing.databaseId, { transaction: tx })
        : await this.create(data, { transaction: tx });

      if (existing) {
        const oldSchedules = await this.chargingSchedule.readAllByQuery(
          tenantId,
          { where: { chargingProfileDatabaseId: savedProfile.databaseId }, transaction: tx },
        );
        for (const oldSched of oldSchedules) {
          await this.salesTariff.deleteAllByQuery(tenantId, {
            where: { chargingScheduleDatabaseId: oldSched.databaseId },
            transaction: tx,
          });
        }
        await this.chargingSchedule.deleteAllByQuery(tenantId, {
          where: { chargingProfileDatabaseId: savedProfile.databaseId },
          transaction: tx,
        });
      }

      if (Array.isArray(chargingProfile.chargingSchedule)) {
        for (const sched of chargingProfile.chargingSchedule) {
          const savedSched = await this.chargingSchedule.create(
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
          if (sched.salesTariff) {
            await this.salesTariff.create(
              {
                tenantId,
                chargingScheduleDatabaseId: savedSched.databaseId,
                ...sched.salesTariff,
              },
              { transaction: tx },
            );
          }
        }
      }
      return savedProfile;
    });
  }

  async createChargingNeeds(tenantId, chargingNeedsReq, ocppConnectionName) {
    const inner = chargingNeedsReq?.chargingNeeds || chargingNeedsReq || {};
    let activeTransaction = null;
    if (ocppConnectionName && chargingNeedsReq?.evseId !== undefined) {
      activeTransaction = await queryOne(
        `SELECT t.*
         FROM "Transactions" t
         INNER JOIN "Evses" e ON e."id" = t."evseId"
         WHERE t."tenantId" = $1
           AND t."ocppConnectionName" = $2
           AND t."isActive" = true
           AND e."evseTypeId" = $3
         LIMIT 1`,
        [tenantId, ocppConnectionName, Number(chargingNeedsReq.evseId)],
      );
    }
    if (!activeTransaction && ocppConnectionName) {
      throw new Error(
        `No active transaction found for station ${ocppConnectionName} and evseId ${chargingNeedsReq?.evseId}`,
      );
    }
    return this.chargingNeeds.create({
      tenantId,
      acChargingParameters: inner.acChargingParameters ?? null,
      dcChargingParameters: inner.dcChargingParameters ?? null,
      departureTime: inner.departureTime ?? null,
      requestedEnergyTransfer: inner.requestedEnergyTransfer ?? null,
      maxScheduleTuples: chargingNeedsReq?.maxScheduleTuples ?? null,
      evseId: activeTransaction ? activeTransaction.evseId : chargingNeedsReq?.evseId,
      transactionDatabaseId: activeTransaction
        ? activeTransaction.id
        : chargingNeedsReq?.transactionDatabaseId,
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
      const linkedAuths = [];
      for (const item of localAuthorizationList || []) {
        const idToken = item.idToken?.idToken;
        const idTokenType = item.idToken?.type;
        const authRow = await queryOne(
          `SELECT * FROM "Authorizations"
           WHERE "tenantId" = $1 AND "idToken" = $2 AND "idTokenType" IS NOT DISTINCT FROM $3
           LIMIT 1`,
          [tenantId, idToken, idTokenType ?? null],
          tx,
        );
        if (!authRow) {
          throw new Error(
            `Authorization not found for ${JSON.stringify(item)}, invalid SendLocalListRequest (create necessary Authorizations first)`,
          );
        }
        if (item.idTokenInfo?.groupIdToken) {
          const groupAuth = await queryOne(
            `SELECT * FROM "Authorizations"
             WHERE "tenantId" = $1 AND "idToken" = $2 AND "idTokenType" IS NOT DISTINCT FROM $3
             LIMIT 1`,
            [tenantId, item.idTokenInfo.groupIdToken.idToken, item.idTokenInfo.groupIdToken.type ?? null],
            tx,
          );
          if (!authRow.groupAuthorizationId || groupAuth?.id !== authRow.groupAuthorizationId) {
            throw new Error(
              `Authorization groupIdToken in SendLocalListRequest ${JSON.stringify(item.idTokenInfo.groupIdToken)} does not match groupAuthorizationId in database ${JSON.stringify(authRow.groupAuthorizationId)} (update the groupAuthorization first)`,
            );
          }
        }
        const { id: authId, ...restAuth } = authRow;
        const localAuth = await this.localListAuth.create(
          {
            ...restAuth,
            tenantId,
            authorizationId: authId,
            status: item.idTokenInfo?.status ?? restAuth.status,
            cacheExpiryDateTime: item.idTokenInfo?.cacheExpiryDateTime ?? restAuth.cacheExpiryDateTime,
            chargingPriority: item.idTokenInfo?.chargingPriority ?? restAuth.chargingPriority,
            language1: item.idTokenInfo?.language1 ?? restAuth.language1,
            language2: item.idTokenInfo?.language2 ?? restAuth.language2,
            personalMessage: item.idTokenInfo?.personalMessage ?? restAuth.personalMessage,
          },
          { transaction: tx },
        );
        await this.sendLocalListAuth.create(
          { tenantId, sendLocalListId: sendList.id, authorizationId: localAuth.id },
          { transaction: tx },
        );
        linkedAuths.push(localAuth);
      }
      sendList.localAuthorizationList = linkedAuths;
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
    const sendList = await this.sendLocalList.readOnlyOneByQuery(tenantId, {
      where: { ocppConnectionName, correlationId },
    });
    if (!sendList) return sendList;
    const linked = await queryAll(
      `SELECT lla.*
       FROM "LocalListAuthorizations" lla
       INNER JOIN "SendLocalListAuthorizations" slla ON slla."authorizationId" = lla."id"
       WHERE slla."sendLocalListId" = $1`,
      [sendList.id],
    ).catch(() => []);
    return { ...sendList, localAuthorizationList: linked };
  }

  async createOrUpdateLocalListVersionFromStationIdAndSendLocalList(
    tenantId,
    ocppConnectionName,
    sendLocalList,
  ) {
    return withTransaction(async (tx) => {
      if (sendLocalList.updateType === 'Full' || !sendLocalList.updateType) {
        const existing = await this.readOnlyOneByQuery(tenantId, {
          where: { ocppConnectionName },
          transaction: tx,
        });
        if (existing) {
          await this.localListVersionAuth.deleteAllByQuery(tenantId, {
            where: { localListVersionId: existing.id },
            transaction: tx,
          });
          await this.deleteByKey(tenantId, existing.id, { transaction: tx });
        }
        const created = await this.create(
          { tenantId, ocppConnectionName, versionNumber: sendLocalList.versionNumber },
          { transaction: tx },
        );
        for (const auth of sendLocalList.localAuthorizationList || []) {
          await this.localListVersionAuth.create(
            { tenantId, localListVersionId: created.id, authorizationId: auth.id },
            { transaction: tx },
          );
        }
        return created;
      }

      // Differential update
      const existing = await this.readOnlyOneByQuery(tenantId, {
        where: { ocppConnectionName },
        transaction: tx,
      });
      if (!existing) {
        throw new Error(
          `LocalListVersion not found for ${ocppConnectionName} during differential update`,
        );
      }
      for (const sendAuth of sendLocalList.localAuthorizationList || []) {
        await queryOne(
          `DELETE FROM "LocalListVersionAuthorizations" lva
           USING "LocalListAuthorizations" lla
           WHERE lva."authorizationId" = lla."id"
             AND lva."localListVersionId" = $1
             AND lla."authorizationId" = $2`,
          [existing.id, sendAuth.authorizationId],
          tx,
        ).catch(() => {});
        await this.localListVersionAuth.create(
          { tenantId, localListVersionId: existing.id, authorizationId: sendAuth.id },
          { transaction: tx },
        );
      }
      return this.updateByKey(tenantId, { versionNumber: sendLocalList.versionNumber }, existing.id, {
        transaction: tx,
      });
    });
  }
}

export class MessageInfoRepository extends BaseRepository {
  constructor(logger = console) {
    super({ tableName: 'MessageInfos', primaryKey: 'databaseId', hasTenantId: true, logger });
  }

  async deactivateAllByStationId(tenantId, ocppConnectionName) {
    await this.updateAllByQuery(tenantId, { active: false }, { where: { ocppConnectionName, active: true } });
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

  async createOrUpdateReservation(tenantId, reserveNowRequest, ocppConnectionName, isActive) {
    let evseDBId = null;
    if (reserveNowRequest.evseId) {
      const evse = await queryOne(
        `SELECT * FROM "EvseTypes" WHERE "tenantId" = $1 AND "id" = $2 AND "connectorId" IS NULL LIMIT 1`,
        [tenantId, reserveNowRequest.evseId],
      );
      if (!evse) {
        this.logger.error?.(`Could not find evse with id ${reserveNowRequest.evseId}`);
        return undefined;
      }
      evseDBId = evse.databaseId;
    }

    const existing = await this.readOnlyOneByQuery(tenantId, {
      where: { ocppConnectionName, id: reserveNowRequest.id },
    });
    if (existing) {
      return this.updateByKey(
        tenantId,
        {
          expiryDateTime: reserveNowRequest.expiryDateTime,
          connectorType: reserveNowRequest.connectorType ?? null,
          evseId: evseDBId,
          idToken: reserveNowRequest.idToken,
          groupIdToken: reserveNowRequest.groupIdToken ?? null,
          isActive: isActive ?? false,
        },
        existing.databaseId,
      );
    }
    return this.create({
      tenantId,
      ocppConnectionName,
      id: reserveNowRequest.id,
      expiryDateTime: reserveNowRequest.expiryDateTime,
      connectorType: reserveNowRequest.connectorType,
      evseId: evseDBId,
      idToken: reserveNowRequest.idToken,
      groupIdToken: reserveNowRequest.groupIdToken ?? null,
      ...(isActive !== undefined ? { isActive } : {}),
    });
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
        where: { ocppConnectionName, variableId, componentId },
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
      const row = existing
        ? await this.updateByKey(tenantId, data, existing.databaseId)
        : await this.create(data);
      await this.createVariableMonitoringStatus(
        tenantId,
        'Accepted',
        { reasonCode: 'NotifyMonitoringReport' },
        row.databaseId,
      );
      saved.push(row);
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
    let row = await queryOne(
      `SELECT vm.*
       FROM "VariableMonitorings" vm
       INNER JOIN "Components" c ON c."id" = vm."componentId"
       INNER JOIN "Variables" v ON v."id" = vm."variableId"
       WHERE vm."tenantId" = $1
         AND vm."ocppConnectionName" = $2
         AND vm."type" = $3
         AND vm."severity" = $4
         AND c."name" = $5
         AND c."instance" IS NOT DISTINCT FROM $6
         AND v."name" = $7
         AND v."instance" IS NOT DISTINCT FROM $8
       LIMIT 1`,
      [
        tenantId,
        ocppConnectionName,
        result.type,
        result.severity,
        result.component?.name,
        result.component?.instance ?? null,
        result.variable?.name,
        result.variable?.instance ?? null,
      ],
    );
    if (!row && result.id !== undefined) {
      row = await this.readOnlyOneByQuery(tenantId, {
        where: { ocppConnectionName, id: result.id },
      });
    }
    if (!row) {
      throw new Error(`Unable to update set monitoring result: ${JSON.stringify(result)}`);
    }
    if (result.status === 'Accepted' && result.id !== undefined && result.id !== null) {
      row = await this.updateByKey(tenantId, { id: result.id }, row.databaseId);
    }
    await this.createVariableMonitoringStatus(
      tenantId,
      result.status,
      result.statusInfo,
      row.databaseId,
    );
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
