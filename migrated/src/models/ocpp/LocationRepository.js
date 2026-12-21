import { BaseRepository } from '../../common/models/BaseRepository.js';
import { Op, queryAll, queryOne, withTransaction } from '../../common/db/index.js';

export class LocationRepository extends BaseRepository {
  constructor(logger = console) {
    super({ tableName: 'Locations', primaryKey: 'id', hasTenantId: true, logger });
    this.chargingStation = new BaseRepository({
      tableName: 'ChargingStations',
      primaryKey: 'id',
      hasTenantId: true,
      logger,
    });
    this.evse = new BaseRepository({
      tableName: 'Evses',
      primaryKey: 'id',
      hasTenantId: true,
      resolveStationId: true,
      logger,
    });
    this.connector = new BaseRepository({
      tableName: 'Connectors',
      primaryKey: 'id',
      hasTenantId: true,
      resolveStationId: true,
      logger,
    });
    this.evseType = new BaseRepository({
      tableName: 'EvseTypes',
      primaryKey: 'databaseId',
      hasTenantId: true,
      logger,
    });
    this.statusNotification = new BaseRepository({
      tableName: 'StatusNotifications',
      primaryKey: 'id',
      hasTenantId: true,
      resolveStationId: true,
      logger,
    });
    this.latestStatusNotification = new BaseRepository({
      tableName: 'LatestStatusNotifications',
      primaryKey: 'id',
      hasTenantId: true,
      resolveStationId: true,
      logger,
    });
  }

  async readLocationById(tenantId, id) {
    const loc = await this.readOnlyOneByQuery(tenantId, { where: { id } });
    if (!loc) return undefined;
    loc.chargingPool = await this.chargingStation.readAllByQuery(tenantId, {
      where: { locationId: id },
    });
    return loc;
  }

  async readChargingStationByStationId(tenantId, ocppConnectionName) {
    const station = await this.chargingStation.readOnlyOneByQuery(tenantId, {
      where: { ocppConnectionName, tenantId },
    });
    if (!station) return undefined;
    const evses = await this.evse.readAllByQuery(tenantId, { where: { stationId: station.id } });
    for (const e of evses) {
      e.connectors = await this.connector.readAllByQuery(tenantId, { where: { evseId: e.id } });
    }
    station.evses = evses;
    return station;
  }

  async setChargingStationIsOnlineAndOCPPVersion(tenantId, ocppConnectionName, isOnline, ocppVersion) {
    const station = await this.chargingStation.readOnlyOneByQuery(tenantId, {
      where: { ocppConnectionName, tenantId },
    });
    if (!station) {
      this.logger.error?.(
        `setChargingStationIsOnlineAndOCPPVersion: No charging station found for tenant ${tenantId} with ocppConnectionName ${ocppConnectionName}.`,
      );
      return undefined;
    }
    return this.chargingStation.updateByKey(
      tenantId,
      { isOnline, protocol: ocppVersion },
      station.id,
    );
  }

  async doesChargingStationExistByStationId(tenantId, ocppConnectionName) {
    const cnt = await this.chargingStation.existByQuery(tenantId, {
      where: { ocppConnectionName, tenantId },
    });
    return cnt > 0;
  }

  async addStatusNotificationToChargingStation(tenantId, ocppConnectionName, statusNotification) {
    const saved = await this.statusNotification.create({
      ...statusNotification,
      tenantId,
      ocppConnectionName,
    });
    try {
      await this.updateLatestStatusNotification(tenantId, ocppConnectionName, saved);
    } catch (e) {
      this.logger.error?.(`Failed to update latest status notification: ${e?.message}`, e);
    }
  }

  async updateLatestStatusNotification(tenantId, ocppConnectionName, statusNotification) {
    const { evseId, connectorId, id: statusNotificationId } = statusNotification;
    const existingRows = await queryAll(
      `SELECT l."id"
       FROM "LatestStatusNotifications" l
       INNER JOIN "StatusNotifications" s ON s."id" = l."statusNotificationId"
       WHERE l."tenantId" = $1 AND l."ocppConnectionName" = $2
         AND s."evseId" IS NOT DISTINCT FROM $3
         AND s."connectorId" IS NOT DISTINCT FROM $4`,
      [tenantId, ocppConnectionName, evseId ?? null, connectorId ?? null],
    );
    const idsToDelete = existingRows.map((r) => r.id);
    if (idsToDelete.length > 0) {
      await this.latestStatusNotification.deleteAllByQuery(tenantId, {
        where: { ocppConnectionName, id: { [Op.in]: idsToDelete } },
      });
    }
    await this.latestStatusNotification.create({
      tenantId,
      ocppConnectionName,
      statusNotificationId,
    });
  }

  async getChargingStationsByIds(tenantId, stationNames) {
    return this.chargingStation.readAllByQuery(tenantId, {
      where: { ocppConnectionName: { [Op.in]: stationNames } },
    });
  }

  async createOrUpdateChargingStation(tenantId, chargingStation) {
    const payload = { ...chargingStation, tenantId };
    if (payload.ocppConnectionName) {
      const [saved, created] = await this.chargingStation.readOrCreateByQuery(tenantId, {
        where: { tenantId, ocppConnectionName: payload.ocppConnectionName },
        defaults: payload,
      });
      if (!created) {
        return this.chargingStation.updateByKey(tenantId, payload, saved.id);
      }
      return saved;
    }
    return this.chargingStation.create(payload);
  }

  async createOrUpdateConnector(tenantId, connector) {
    return withTransaction(async (tx) => {
      const data = { ...connector, tenantId };
      if (!data.stationId && data.ocppConnectionName) {
        const st = await queryOne(
          'SELECT "id" FROM "ChargingStations" WHERE "tenantId" = $1 AND "ocppConnectionName" = $2 LIMIT 1',
          [tenantId, data.ocppConnectionName],
          tx,
        );
        if (st) data.stationId = st.id;
      }

      const existing = await this.connector.readAllByQuery(tenantId, {
        where: {
          tenantId,
          connectorId: data.connectorId,
          ...(data.stationId && data.ocppConnectionName
            ? { [Op.or]: [{ ocppConnectionName: data.ocppConnectionName }, { stationId: data.stationId }] }
            : data.stationId
              ? { stationId: data.stationId }
              : { ocppConnectionName: data.ocppConnectionName }),
        },
        transaction: tx,
      });

      if (existing.length > 0) {
        const saved = existing[0];
        const updated = await this.connector.updateByKey(tenantId, data, saved.id, { transaction: tx });
        return updated || saved;
      }

      const [created] = await this.connector.readOrCreateByQuery(tenantId, {
        where: {
          tenantId,
          connectorId: data.connectorId,
          ...(data.stationId ? { stationId: data.stationId } : { ocppConnectionName: data.ocppConnectionName }),
        },
        defaults: data,
        transaction: tx,
      });
      return created;
    });
  }

  async updateAllConnectorsByQuery(tenantId, value, queryOpts) {
    return this.connector.updateAllByQuery(tenantId, value, queryOpts);
  }

  async commissionEvseForOcpp16Connector(tenantId, ocppConnectionName, connectorId) {
    return withTransaction(async (tx) => {
      const [evseType] = await this.evseType.readOrCreateByQuery(tenantId, {
        where: { tenantId, id: connectorId, connectorId: null },
        defaults: { tenantId, id: connectorId, connectorId: null },
        transaction: tx,
      });
      const [evse] = await this.evse.readOrCreateByQuery(tenantId, {
        where: { tenantId, ocppConnectionName, evseTypeId: connectorId },
        defaults: { tenantId, ocppConnectionName, evseTypeId: connectorId },
        transaction: tx,
      });
      return { evseId: evse.id, evseTypeConnectorId: evseType.databaseId };
    });
  }

  async updateChargingStationTimestamp(tenantId, ocppConnectionName, timestamp) {
    await this.chargingStation.updateAllByQuery(
      tenantId,
      { latestOcppMessageTimestamp: timestamp },
      { where: { ocppConnectionName } },
    );
  }

  async readConnectorByStationIdAndOcpp16ConnectorId(tenantId, ocppConnectionName, ocpp16ConnectorId) {
    const conn = await this.connector.readOnlyOneByQuery(tenantId, {
      where: { tenantId, ocppConnectionName, connectorId: ocpp16ConnectorId },
    });
    if (!conn) return undefined;
    if (conn.evseId) {
      conn.evse = await this.evse.findByPk(conn.evseId);
    }
    return conn;
  }

  async readEvseByStationIdAndOcpp201EvseId(tenantId, ocppConnectionName, ocpp201EvseId) {
    const evse = await this.evse.readOnlyOneByQuery(tenantId, {
      where: { ocppConnectionName, evseTypeId: ocpp201EvseId, tenantId },
    });
    if (!evse) return undefined;
    evse.connectors = await this.connector.readAllByQuery(tenantId, { where: { evseId: evse.id } });
    return evse;
  }

  async readConnectorByStationIdAndOcpp201EvseType(tenantId, ocppConnectionName, ocpp201EvseType) {
    const row = await queryOne(
      `SELECT c.*
       FROM "Connectors" c
       INNER JOIN "Evses" e ON e."id" = c."evseId"
       WHERE c."tenantId" = $1
         AND c."ocppConnectionName" = $2
         AND c."evseTypeConnectorId" = $3
         AND e."evseTypeId" = $4
       LIMIT 1`,
      [tenantId, ocppConnectionName, ocpp201EvseType.connectorId ?? null, ocpp201EvseType.id],
    );
    return row || undefined;
  }
}
