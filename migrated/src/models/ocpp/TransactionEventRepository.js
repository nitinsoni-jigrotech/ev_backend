import { BaseRepository } from '../../common/models/BaseRepository.js';
import { Op, queryAll, queryOne, withTransaction } from '../../common/db/index.js';
import { MeterValueUtils } from '../../utils/meterValueUtils.js';

export class TransactionEventRepository extends BaseRepository {
  constructor(chargingStationSequenceRepo, logger = console) {
    super({ tableName: 'TransactionEvents', primaryKey: 'id', hasTenantId: true, logger });
    this.transaction = new BaseRepository({
      tableName: 'Transactions',
      primaryKey: 'id',
      hasTenantId: true,
      resolveStationId: true,
      logger,
    });
    this.evse = new BaseRepository({
      tableName: 'Evses',
      primaryKey: 'id',
      hasTenantId: true,
      resolveStationId: true,
      logger,
    });
    this.station = new BaseRepository({
      tableName: 'ChargingStations',
      primaryKey: 'id',
      hasTenantId: true,
      logger,
    });
    this.meterValue = new BaseRepository({
      tableName: 'MeterValues',
      primaryKey: 'id',
      hasTenantId: true,
      logger,
    });
    this.startTransaction = new BaseRepository({
      tableName: 'StartTransactions',
      primaryKey: 'id',
      hasTenantId: true,
      logger,
    });
    this.stopTransaction = new BaseRepository({
      tableName: 'StopTransactions',
      primaryKey: 'id',
      hasTenantId: true,
      logger,
    });
    this.connector = new BaseRepository({
      tableName: 'Connectors',
      primaryKey: 'id',
      hasTenantId: true,
      resolveStationId: true,
      logger,
    });
    this.chargingStationSequence = chargingStationSequenceRepo;
  }

  async createOrUpdateTransactionByTransactionEventAndStationId(tenantId, value, ocppConnectionName) {
    const infoTariffId = value.transactionInfo?.tariffId;
    return withTransaction(async (tx) => {
      let chargingStation = null;
      try {
        [chargingStation] = await this.station.readOrCreateByQuery(tenantId, {
          where: { tenantId, ocppConnectionName },
          defaults: { isOnline: true },
          transaction: tx,
        });
      } catch {
        chargingStation = null;
      }

      const existingTx = await this.transaction.readOnlyOneByQuery(tenantId, {
        where: { ocppConnectionName, transactionId: value.transactionInfo.transactionId },
        transaction: tx,
      });

      let finalTransaction;
      let created = false;

      if (existingTx) {
        let evseId = existingTx.evseId;
        if (!evseId && value.evse) {
          if (value.evse.id === undefined || value.evse.id === null) {
            throw Object.assign(new Error('TransactionEvent Request missing required evse.id field'), {
              errorCode: 'FormatViolation',
            });
          }
          const [evse] = await this.evse.readOrCreateByQuery(tenantId, {
            where: { tenantId, ocppConnectionName, evseTypeId: value.evse.id },
            transaction: tx,
          });
          evseId = evse.id;
        }
        let connectorId = existingTx.connectorId;
        let tariffId = existingTx.tariffId;
        if (!connectorId && value.evse?.connectorId) {
          const [evse] = await this.evse.readOrCreateByQuery(tenantId, {
            where: { tenantId, ocppConnectionName, evseTypeId: value.evse.id },
            transaction: tx,
          });
          const [connector] = await this.connector.readOrCreateByQuery(tenantId, {
            where: {
              tenantId,
              ocppConnectionName,
              evseId: evse.id,
              evseTypeConnectorId: value.evse.connectorId,
            },
            defaults: { connectorId: value.evse.connectorId },
            transaction: tx,
          });
          connectorId = connector.id;
          tariffId = connector.tariffId ?? tariffId;
        }
        if (infoTariffId) {
          const tariff = await queryOne(
            'SELECT "id" FROM "Tariffs" WHERE "tariffId" = $1 AND "tenantId" = $2 AND "deletedAt" IS NULL LIMIT 1',
            [infoTariffId, tenantId],
            tx,
          );
          if (tariff) tariffId = tariff.id;
        }
        let authorizationId = existingTx.authorizationId;
        if (!authorizationId && value.idToken) {
          const auth = await queryOne(
            `SELECT "id" FROM "Authorizations"
             WHERE "tenantId" = $1 AND "idToken" ILIKE $2 AND "idTokenType" = $3
               AND ("status" != 'Deleted' OR "status" IS NULL)
             LIMIT 1`,
            [tenantId, value.idToken.idToken.trim(), value.idToken.type],
            tx,
          );
          if (auth) authorizationId = auth.id;
        }

        finalTransaction = await this.transaction.updateByKey(
          tenantId,
          {
            isActive: value.eventType !== 'Ended',
            endTime: value.eventType === 'Ended' ? value.timestamp : undefined,
            chargingState: value.transactionInfo.chargingState,
            timeSpentCharging: value.transactionInfo.timeSpentCharging,
            stoppedReason: value.transactionInfo.stoppedReason,
            remoteStartId: value.transactionInfo.remoteStartId,
            authorizationId,
            evseId,
            connectorId,
            tariffId,
          },
          existingTx.id,
          { transaction: tx },
        );
      } else {
        const txData = {
          tenantId,
          ocppConnectionName,
          stationId: chargingStation?.id,
          locationId: chargingStation?.locationId,
          transactionId: value.transactionInfo.transactionId,
          isActive: value.eventType !== 'Ended',
          chargingState: value.transactionInfo.chargingState,
          timeSpentCharging: value.transactionInfo.timeSpentCharging,
          stoppedReason: value.transactionInfo.stoppedReason,
          remoteStartId: value.transactionInfo.remoteStartId,
          startTime: value.eventType === 'Started' ? value.timestamp : undefined,
        };

        if (value.evse) {
          const [evse] = await this.evse.readOrCreateByQuery(tenantId, {
            where: { tenantId, ocppConnectionName, evseTypeId: value.evse.id },
            transaction: tx,
          });
          txData.evseId = evse.id;
          if (value.evse.connectorId) {
            const [connector] = await this.connector.readOrCreateByQuery(tenantId, {
              where: {
                tenantId,
                ocppConnectionName,
                evseId: evse.id,
                evseTypeConnectorId: value.evse.connectorId,
              },
              defaults: { connectorId: value.evse.connectorId },
              transaction: tx,
            });
            txData.connectorId = connector.id;
            txData.tariffId = connector.tariffId;
            if (infoTariffId) {
              const tariff = await queryOne(
                'SELECT "id" FROM "Tariffs" WHERE "tariffId" = $1 AND "tenantId" = $2 AND "deletedAt" IS NULL LIMIT 1',
                [infoTariffId, tenantId],
                tx,
              );
              if (tariff) txData.tariffId = tariff.id;
            }
          }
        }

        if (value.idToken) {
          const auth = await queryOne(
            `SELECT "id" FROM "Authorizations"
             WHERE "tenantId" = $1 AND "idToken" ILIKE $2 AND "idTokenType" = $3
               AND ("status" != 'Deleted' OR "status" IS NULL)
             LIMIT 1`,
            [tenantId, value.idToken.idToken.trim(), value.idToken.type],
            tx,
          );
          if (auth) txData.authorizationId = auth.id;
        }

        finalTransaction = await this.transaction.create(txData, { transaction: tx });
        created = true;
      }

      const eventPayload = {
        tenantId,
        ocppConnectionName,
        transactionDatabaseId: finalTransaction.id,
        eventType: value.eventType,
        timestamp: value.timestamp,
        triggerReason: value.triggerReason,
        seqNo: value.seqNo,
        offline: value.offline ?? false,
        numberOfPhasesUsed: value.numberOfPhasesUsed,
        cableMaxCurrent: value.cableMaxCurrent,
        reservationId: value.reservationId,
        transactionInfo: value.transactionInfo,
      };

      if (value.idToken && value.idToken.type !== 'NoAuthorization') {
        const auth = await queryOne(
          `SELECT "idToken", "idTokenType" FROM "Authorizations"
           WHERE "tenantId" = $1 AND "idToken" = $2 AND "idTokenType" = $3
             AND ("status" != 'Deleted' OR "status" IS NULL)
           LIMIT 1`,
          [tenantId, value.idToken.idToken, value.idToken.type],
          tx,
        );
        if (auth) {
          eventPayload.idTokenValue = auth.idToken;
          eventPayload.idTokenType = auth.idTokenType || undefined;
        }
      }

      const event = await this.create(eventPayload, { transaction: tx });

      if (Array.isArray(value.meterValue) && value.meterValue.length > 0) {
        const savedMeters = [];
        for (const mv of value.meterValue) {
          const savedMv = await this.meterValue.create(
            {
              tenantId,
              transactionEventId: event.id,
              transactionDatabaseId: finalTransaction.id,
              transactionId: finalTransaction.transactionId,
              tariffId: finalTransaction.tariffId,
              sampledValue: mv.sampledValue,
              timestamp: mv.timestamp,
            },
            { transaction: tx },
          );
          savedMeters.push(savedMv);
        }
        const currentTotal = Number(finalTransaction.totalKwh ?? 0);
        if (finalTransaction.meterStart === null || finalTransaction.meterStart === undefined) {
          const meterStart = MeterValueUtils.getMeterStart(value.meterValue);
          finalTransaction = await this.transaction.updateByKey(
            tenantId,
            {
              totalKwh: MeterValueUtils.getTotalKwh(value.meterValue, currentTotal, meterStart ?? undefined),
              meterStart,
            },
            finalTransaction.id,
            { transaction: tx },
          );
        } else {
          finalTransaction = await this.transaction.updateByKey(
            tenantId,
            {
              totalKwh: MeterValueUtils.getTotalKwh(
                value.meterValue,
                currentTotal,
                Number(finalTransaction.meterStart),
              ),
            },
            finalTransaction.id,
            { transaction: tx },
          );
        }
        finalTransaction.meterValues = savedMeters;
      }

      this.transaction.emit(created ? 'created' : 'updated', [finalTransaction]);
      return finalTransaction;
    });
  }

  async readAllByStationIdAndTransactionId(tenantId, ocppConnectionName, transactionId) {
    return queryAll(
      `SELECT te.*
       FROM "TransactionEvents" te
       INNER JOIN "Transactions" t ON t."id" = te."transactionDatabaseId"
       WHERE te."tenantId" = $1 AND te."ocppConnectionName" = $2 AND t."transactionId" = $3
       ORDER BY te."seqNo" ASC`,
      [tenantId, ocppConnectionName, transactionId],
    );
  }

  async readTransactionByStationIdAndTransactionId(tenantId, ocppConnectionName, transactionId) {
    return this.transaction.readOnlyOneByQuery(tenantId, {
      where: { ocppConnectionName, transactionId },
    });
  }

  async readAllTransactionsByStationIdAndEvseAndChargingStates(
    tenantId,
    ocppConnectionName,
    evse,
    chargingStates,
  ) {
    const params = [tenantId, ocppConnectionName];
    let sql = `SELECT t.* FROM "Transactions" t`;
    const conditions = ['t."tenantId" = $1', 't."ocppConnectionName" = $2'];
    if (evse) {
      sql += ' INNER JOIN "Evses" e ON e."id" = t."evseId"';
      params.push(evse.id);
      conditions.push(`e."evseTypeId" = $${params.length}`);
      if (evse.connectorId) {
        sql += ' INNER JOIN "Connectors" c ON c."id" = t."connectorId"';
        params.push(evse.connectorId);
        conditions.push(`c."evseTypeConnectorId" = $${params.length}`);
      }
    }
    if (Array.isArray(chargingStates) && chargingStates.length > 0) {
      const ph = chargingStates.map((s) => {
        params.push(s);
        return `$${params.length}`;
      });
      conditions.push(`t."chargingState" IN (${ph.join(', ')})`);
    }
    sql += ` WHERE ${conditions.join(' AND ')}`;
    return queryAll(sql, params);
  }

  async readAllActiveTransactionsByAuthorizationId(tenantId, authorizationId) {
    return this.transaction.readAllByQuery(tenantId, {
      where: { isActive: true, authorizationId },
    });
  }

  async readAllMeterValuesByTransactionDataBaseId(tenantId, transactionDatabaseId) {
    return this.meterValue.readAllByQuery(tenantId, {
      where: { transactionDatabaseId },
    });
  }

  async getActiveTransactionByStationIdAndEvseId(tenantId, ocppConnectionName, evseId) {
    const rows = await queryAll(
      `SELECT t.*
       FROM "Transactions" t
       INNER JOIN "Evses" e ON e."id" = t."evseId"
       WHERE t."tenantId" = $1
         AND t."ocppConnectionName" = $2
         AND t."isActive" = true
         AND e."evseTypeId" = $3
       ORDER BY t."updatedAt" DESC`,
      [tenantId, ocppConnectionName, evseId],
    );
    const txRow = rows[0];
    if (!txRow) return undefined;
    txRow.meterValues = await this.readAllMeterValuesByTransactionDataBaseId(tenantId, txRow.id);
    return txRow;
  }

  async createMeterValue(tenantId, meterValue, transactionDatabaseId, transactionId, tariffId) {
    return this.meterValue.create({
      tenantId,
      transactionDatabaseId: transactionDatabaseId ?? null,
      transactionId: transactionId ?? null,
      tariffId: tariffId ?? null,
      sampledValue: meterValue.sampledValue,
      timestamp: meterValue.timestamp,
    });
  }

  async updateTransactionTotalCostById(tenantId, totalCost, id) {
    await this.transaction.updateByKey(tenantId, { totalCost }, id);
  }

  async updateTransactionByMeterValues(tenantId, meterValues, ocppConnectionName, transactionId) {
    const txRow = await this.readTransactionByStationIdAndTransactionId(
      tenantId,
      ocppConnectionName,
      String(transactionId),
    );
    if (!txRow) return;

    for (const mv of meterValues) {
      await this.meterValue.create({
        ...mv,
        tenantId,
        transactionDatabaseId: txRow.id,
        transactionId: txRow.transactionId,
        tariffId: txRow.tariffId,
      });
    }

    const currentTotal = Number(txRow.totalKwh ?? 0);
    if (txRow.meterStart === null || txRow.meterStart === undefined) {
      const meterStart = MeterValueUtils.getMeterStart(meterValues);
      await this.transaction.updateByKey(
        tenantId,
        {
          totalKwh: MeterValueUtils.getTotalKwh(meterValues, currentTotal, meterStart ?? undefined),
          meterStart,
        },
        txRow.id,
      );
    } else {
      await this.transaction.updateByKey(
        tenantId,
        {
          totalKwh: MeterValueUtils.getTotalKwh(meterValues, currentTotal, Number(txRow.meterStart)),
        },
        txRow.id,
      );
    }
  }

  async createTransactionByStartTransaction(tenantId, request, ocppConnectionName) {
    return withTransaction(async (tx) => {
      let chargingStation = null;
      try {
        [chargingStation] = await this.station.readOrCreateByQuery(tenantId, {
          where: { tenantId, ocppConnectionName },
          defaults: { isOnline: true },
          transaction: tx,
        });
      } catch {
        chargingStation = null;
      }

      let connector = await this.connector.readOnlyOneByQuery(tenantId, {
        where: { connectorId: request.connectorId, ocppConnectionName },
        transaction: tx,
      });
      if (!connector) {
        [connector] = await this.connector.readOrCreateByQuery(tenantId, {
          where: { tenantId, ocppConnectionName, connectorId: request.connectorId },
          defaults: {
            connectorId: request.connectorId,
            evseTypeConnectorId: request.connectorId,
            evseId: request.connectorId || 1,
          },
          transaction: tx,
        });
      }

      const auth = await queryOne(
        `SELECT "id" FROM "Authorizations"
         WHERE "tenantId" = $1 AND "idToken" ILIKE $2
           AND ("status" != 'Deleted' OR "status" IS NULL)
         LIMIT 1`,
        [tenantId, String(request.idTag || '').trim()],
        tx,
      );

      let transactionId;
      try {
        const seqValue = await this.chargingStationSequence.getNextSequenceValue(
          tenantId,
          ocppConnectionName,
          'transactionId',
        );
        transactionId = seqValue
          ? String(seqValue)
          : String(Math.floor(10000000 + Math.random() * 90000000));
      } catch {
        transactionId = String(Math.floor(10000000 + Math.random() * 90000000));
      }

      const newTx = await this.transaction.create(
        {
          tenantId,
          ocppConnectionName,
          stationId: chargingStation?.id,
          locationId: chargingStation?.locationId,
          evseId: connector.evseId,
          connectorId: connector.id,
          tariffId: connector.tariffId,
          isActive: true,
          transactionId,
          authorizationId: auth ? auth.id : null,
          meterStart: Number(request.meterStart) / 1000,
          startTime: request.timestamp,
        },
        { transaction: tx },
      );

      const startEvent = await this.startTransaction.create(
        {
          tenantId,
          ocppConnectionName,
          connectorDatabaseId: connector.id,
          transactionDatabaseId: newTx.id,
          meterStart: request.meterStart,
          timestamp: request.timestamp,
          reservationId: request.reservationId,
        },
        { transaction: tx },
      );

      newTx.startTransaction = startEvent;
      return newTx;
    });
  }

  async createStopTransaction(
    tenantId,
    transactionDatabaseId,
    ocppConnectionName,
    meterStop,
    timestamp,
    meterValues,
    reason,
  ) {
    const txRow = await this.transaction.readOnlyOneByQuery(tenantId, {
      where: { id: transactionDatabaseId },
    });
    if (!txRow) {
      throw new Error(`Transaction with id ${transactionDatabaseId} not found.`);
    }

    const stopRow = await this.stopTransaction.create({
      tenantId,
      ocppConnectionName,
      transactionDatabaseId,
      meterStop,
      timestamp: timestamp instanceof Date ? timestamp.toISOString() : timestamp,
      reason,
    });

    await this.transaction.updateByKey(
      tenantId,
      { endTime: timestamp, isActive: false },
      transactionDatabaseId,
    );

    if (Array.isArray(meterValues) && meterValues.length > 0) {
      for (const mv of meterValues) {
        await this.meterValue.create({
          ...mv,
          tenantId,
          transactionDatabaseId,
          stopTransactionDatabaseId: stopRow.id,
        });
      }
    }

    return stopRow;
  }

  async updateTransactionByStationIdAndTransactionId(
    tenantId,
    transactionPatch,
    transactionId,
    ocppConnectionName,
  ) {
    const updated = await this.transaction.updateAllByQuery(tenantId, transactionPatch, {
      where: { transactionId, ocppConnectionName },
    });
    return updated[0] || undefined;
  }

  async deactivateActiveTransactionsByStationIdAndEvseId(
    tenantId,
    ocppConnectionName,
    evseId,
    excludeTransactionId,
    connectorDatabaseId,
  ) {
    if (connectorDatabaseId != null) {
      return this.transaction.updateAllByQuery(
        tenantId,
        { isActive: false },
        {
          where: {
            ocppConnectionName,
            isActive: true,
            connectorId: connectorDatabaseId,
            transactionId: { [Op.ne]: excludeTransactionId },
          },
        },
      );
    }

    const rows = await queryAll(
      `UPDATE "Transactions" t
       SET "isActive" = false, "updatedAt" = NOW()
       FROM "Evses" e
       WHERE t."evseId" = e."id"
         AND t."tenantId" = $1
         AND t."ocppConnectionName" = $2
         AND t."isActive" = true
         AND t."transactionId" <> $3
         AND e."evseTypeId" = $4
       RETURNING t.*`,
      [tenantId, ocppConnectionName, excludeTransactionId, evseId],
    );
    return rows;
  }
}
