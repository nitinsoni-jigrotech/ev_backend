import { BaseRepository } from '../../common/models/BaseRepository.js';
import { Op, queryOne, withTransaction } from '../../common/db/index.js';

export class AuthorizationRepository extends BaseRepository {
  constructor(logger = console) {
    super({
      tableName: 'Authorizations',
      primaryKey: 'id',
      hasTenantId: true,
      softDeleteWhere: { [Op.or]: [{ status: { [Op.ne]: 'Deleted' } }, { status: null }] },
      logger,
    });
  }

  _constructWhere(queryParams = {}) {
    const where = {};
    if (queryParams.idToken) {
      where.idToken = { [Op.iLike]: queryParams.idToken.trim() };
    }
    if (queryParams.type) {
      where.idTokenType = queryParams.type;
    }
    return where;
  }

  async readAllByQuerystring(tenantId, queryParams) {
    return this.readAllByQuery(tenantId, { where: this._constructWhere(queryParams) });
  }

  async readOnlyOneByQuerystring(tenantId, queryParams) {
    return this.readOnlyOneByQuery(tenantId, { where: this._constructWhere(queryParams) });
  }
}

export class BootRepository extends BaseRepository {
  constructor(logger = console) {
    super({ tableName: 'Boots', primaryKey: 'id', hasTenantId: true, logger });
    this.variableAttributes = new BaseRepository({
      tableName: 'VariableAttributes',
      primaryKey: 'id',
      hasTenantId: true,
      logger,
    });
  }

  async createOrUpdateByKey(tenantId, value, key) {
    let savedBoot = null;
    let created = false;
    await withTransaction(async (tx) => {
      const [boot, wasCreated] = await this.readOrCreateByQuery(tenantId, {
        where: { tenantId, id: key },
        defaults: value,
        transaction: tx,
      });
      if (!wasCreated) {
        savedBoot = await this.updateByKey(tenantId, value, key, { transaction: tx });
      } else {
        savedBoot = boot;
      }
      created = wasCreated;
    });
    if (savedBoot && Array.isArray(value.pendingBootSetVariableIds)) {
      await this.variableAttributes.updateAllByQuery(
        tenantId,
        { bootConfigId: null },
        { where: { ocppConnectionName: key } },
      );
      const managed = [];
      for (const id of value.pendingBootSetVariableIds) {
        const updated = await this.variableAttributes.updateByKey(tenantId, { bootConfigId: savedBoot.id }, String(id));
        if (!updated) throw new Error(`SetVariableId does not exist ${id}`);
        managed.push(updated);
      }
      savedBoot.pendingBootSetVariables = managed;
    }
    if (savedBoot) this.emit(created ? 'created' : 'updated', [savedBoot]);
    return savedBoot || undefined;
  }

  async updateStatusByKey(tenantId, status, statusInfo, key) {
    return this.updateByKey(tenantId, { status, statusInfo }, key);
  }

  async updateLastBootTimeByKey(tenantId, lastBootTime, key) {
    return this.updateByKey(tenantId, { lastBootTime }, key);
  }
}

export class TariffRepository extends BaseRepository {
  constructor(logger = console) {
    super({
      tableName: 'Tariffs',
      primaryKey: 'id',
      hasTenantId: true,
      softDeleteWhere: { deletedAt: null },
      logger,
    });
  }

  static formatTariff(row) {
    if (!row) return row;
    const out = { ...row };
    for (const field of [
      'pricePerKwh',
      'pricePerMin',
      'pricePerSession',
      'authorizationAmount',
      'paymentFee',
      'taxRate',
    ]) {
      if (out[field] === null || out[field] === undefined) {
        out[field] = null;
      } else {
        const parsed = parseFloat(out[field]);
        out[field] = Number.isNaN(parsed) ? null : parsed;
      }
    }
    if (out.validFrom === null || out.validFrom === undefined) {
      delete out.validFrom;
    } else if (out.validFrom instanceof Date) {
      out.validFrom = out.validFrom.toISOString();
    }
    return out;
  }

  async findByConnectorId(tenantId, connectorId) {
    const row = await queryOne(
      `SELECT t.*
       FROM "Tariffs" t
       INNER JOIN "Connectors" c ON c."tariffId" = t."id"
       WHERE t."tenantId" = $1 AND c."id" = $2 AND t."deletedAt" IS NULL
       LIMIT 1`,
      [tenantId, connectorId],
    );
    return row ? TariffRepository.formatTariff(row) : undefined;
  }

  async createOrUpdateTariff(tenantId, tariff) {
    return this.upsertTariff(tenantId, tariff);
  }

  async upsertTariff(tenantId, tariff) {
    const defaults = {
      authorizationAmount: null,
      chargingTime: null,
      deletedAt: null,
      description: null,
      energy: null,
      fixedFee: null,
      idleTime: null,
      maxCost: null,
      minCost: null,
      paymentFee: null,
      pricePerMin: null,
      pricePerSession: null,
      reservationFixed: null,
      reservationTime: null,
      tariffAltText: null,
      tariffId: null,
      taxRate: null,
      validFrom: null,
    };
    const payload = { ...defaults, ...tariff, tenantId };
    if (payload.id) {
      const existing = await this.readOnlyOneByQuery(tenantId, { where: { id: payload.id } });
      if (existing) return TariffRepository.formatTariff(await this.updateByKey(tenantId, payload, existing.id));
    }
    return TariffRepository.formatTariff(await this.create(payload));
  }

  async upsertTariffByTariffId(tenantId, tariff) {
    const payload = { ...tariff, tenantId };
    if (payload.tariffId) {
      const existing = await this.readOnlyOneByQuery(tenantId, { where: { tariffId: payload.tariffId } });
      if (existing) return TariffRepository.formatTariff(await this.updateByKey(tenantId, payload, existing.id));
    }
    return TariffRepository.formatTariff(await this.create(payload));
  }

  async readAllByQuerystring(tenantId, queryParams = {}) {
    const rows = await this.readAllByQuery(tenantId, {
      where: { ...(queryParams.id ? { id: queryParams.id } : {}) },
    });
    return rows.map((r) => TariffRepository.formatTariff(r));
  }

  async deleteAllByQuerystring(tenantId, queryParams = {}) {
    if (!queryParams.id) throw new Error('Must specify at least one query parameter');
    return this.deleteAllByQuery(tenantId, { where: { id: queryParams.id } });
  }
}

export class ChargingStationSequenceRepository extends BaseRepository {
  constructor(logger = console) {
    super({
      tableName: 'ChargingStationSequences',
      primaryKey: 'id',
      hasTenantId: true,
      resolveStationId: true,
      logger,
    });
  }

  async getNextSequenceValue(tenantId, ocppConnectionName, type) {
    return withTransaction(async (tx) => {
      const existing = await this.findOne({
        where: { tenantId, ocppConnectionName, type },
        forUpdate: true,
        transaction: tx,
      });
      if (!existing) {
        const created = await this.create(
          { tenantId, ocppConnectionName, type, value: 1 },
          { transaction: tx },
        );
        return Number(created.value ?? 1);
      }
      const nextVal = Number(existing.value ?? 0) + 1;
      await this.updateByKey(tenantId, { value: nextVal }, existing.id, { transaction: tx });
      return nextVal;
    });
  }
}

export class ServerNetworkProfileRepository extends BaseRepository {
  constructor(logger = console) {
    super({ tableName: 'ServerNetworkProfiles', primaryKey: 'id', hasTenantId: false, logger });
  }

  async upsertServerNetworkProfile(wsConfig, maxCallLengthSeconds) {
    const data = {
      id: wsConfig.id,
      host: wsConfig.host,
      port: wsConfig.port,
      pingInterval: wsConfig.pingInterval,
      protocols: wsConfig.protocols,
      messageTimeout: maxCallLengthSeconds,
      securityProfile: wsConfig.securityProfile,
      allowUnknownChargingStations: wsConfig.allowUnknownChargingStations,
      tlsKeyFilePath: wsConfig.tlsKeyFilePath ?? null,
      tlsCertificateChainFilePath: wsConfig.tlsCertificateChainFilePath ?? null,
      mtlsCertificateAuthorityKeyFilePath: wsConfig.mtlsCertificateAuthorityKeyFilePath ?? null,
      rootCACertificateFilePath: wsConfig.rootCACertificateFilePath ?? null,
      tenantId: wsConfig.tenantId ?? null,
      tenantPathMapping: wsConfig.tenantPathMapping ?? null,
    };
    const existing = await this.findByPk(wsConfig.id);
    if (existing) {
      return this.updateByPk(wsConfig.id, data);
    }
    return this.create(data);
  }
}

export class OtpVerificationRepository extends BaseRepository {
  constructor(logger = console) {
    super({ tableName: 'OtpVerifications', primaryKey: 'id', hasTenantId: false, logger });
  }

  async createOrUpdateOtpVerification(_tenantId, value) {
    const existing = await this.findOne({
      where: { type: value.type, value: value.value, isVerified: false, isUsed: false },
      orderBy: [['createdAt', 'DESC']],
    });
    if (existing) {
      return this.updateByPk(existing.id, {
        hash: value.hash,
        expiresAt: value.expiresAt,
        attempts: value.attempts !== undefined ? value.attempts : existing.attempts,
        lastSentAt: value.lastSentAt || new Date(),
      });
    }
    return this.create({ ...value, lastSentAt: value.lastSentAt || new Date() });
  }

  async findActiveByValueAndType(_tenantId, value, type) {
    const row = await this.findOne({
      where: { value, type, isVerified: false, isUsed: false },
      orderBy: [['createdAt', 'DESC']],
    });
    return row || undefined;
  }

  async countAttemptsSince(_tenantId, value, type, since) {
    return this.count({
      where: { value, type, createdAt: { [Op.gte]: since } },
    });
  }
}

export class SecurityEventRepository extends BaseRepository {
  constructor(logger = console) {
    super({ tableName: 'SecurityEvents', primaryKey: 'id', hasTenantId: true, logger });
  }

  async createByStationId(tenantId, value, ocppConnectionName) {
    return this.create({
      tenantId,
      ocppConnectionName,
      type: value.type,
      timestamp: value.timestamp,
      techInfo: value.techInfo,
    });
  }

  async readByStationIdAndTimestamps(tenantId, ocppConnectionName, from, to) {
    const where = { ocppConnectionName };
    if (from && to) {
      where[Op.and] = [{ timestamp: { [Op.gte]: from } }, { timestamp: { [Op.lte]: to } }];
    } else if (from) {
      where.timestamp = { [Op.gte]: from };
    } else if (to) {
      where.timestamp = { [Op.lte]: to };
    }
    return this.readAllByQuery(tenantId, { where });
  }
}

export class SubscriptionRepository extends BaseRepository {
  constructor(logger = console) {
    super({ tableName: 'Subscriptions', primaryKey: 'id', hasTenantId: true, logger });
  }

  async readAllByStationId(tenantId, ocppConnectionName) {
    return this.readAllByQuery(tenantId, { where: { ocppConnectionName } });
  }
}

export class OCPPMessageRepository extends BaseRepository {
  constructor(logger = console) {
    super({
      tableName: 'OCPPMessages',
      primaryKey: 'id',
      hasTenantId: true,
      resolveStationId: true,
      logger,
    });
  }

  async createOCPPMessage(tenantId, msg) {
    return this.create({ ...msg, tenantId });
  }

  async getRequestByCorrelationId(tenantId, correlationId) {
    return this.readOnlyOneByQuery(tenantId, {
      where: { correlationId, origin: 'csms', state: 1 },
    });
  }
}
