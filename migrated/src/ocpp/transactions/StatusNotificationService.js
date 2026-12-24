import { Op, queryAll } from '../../common/db/index.js';
import { createJakharModels } from '../../common/models/index.js';
import { liveSessionEmitter } from '../../common/utils/validation.js';
import {
  OcppCacheNamespace,
  createIdentifier,
  getAppHooks,
} from '../base.js';
import {
  checkChargerClockDrift,
  checkStatusNotificationFault,
  recordStatusTransition,
} from '../utils/chargerFaultDetector.js';
import { OCPP1_6_Mapper, OCPP2_0_1_Mapper } from '../mappers.js';

export class StatusNotificationService {
  constructor(
    componentRepository,
    deviceModelRepository,
    locationRepository,
    cache,
    logger,
  ) {
    this._componentRepository = componentRepository;
    this._deviceModelRepository = deviceModelRepository;
    this._locationRepository = locationRepository;
    this._cache = cache;
    this._logger = logger?.getSubLogger
      ? logger.getSubLogger({ name: 'StatusNotificationService' })
      : logger;
  }

  async processStatusNotification(tenantId, ocppConnectionName, statusNotificationRequest) {
    const chargingStation = await this._locationRepository.readChargingStationByStationId(
      tenantId,
      ocppConnectionName,
    );
    if (!chargingStation) {
      this._logger?.warn?.(
        `Charging station ${ocppConnectionName} not found. Status notification cannot be associated with a charging station.`,
      );
      return;
    }

    const statusNotification = {
      tenantId,
      ocppConnectionName,
      ...statusNotificationRequest,
    };
    await this._locationRepository.addStatusNotificationToChargingStation(
      tenantId,
      ocppConnectionName,
      statusNotification,
    );

    const connector = {
      tenantId,
      stationId: chargingStation.id,
      connectorId: statusNotificationRequest.connectorId,
      ocppConnectionName,
      status: OCPP2_0_1_Mapper.LocationMapper.mapConnectorStatus(
        statusNotificationRequest.connectorStatus,
      ),
      timestamp: statusNotificationRequest.timestamp
        ? statusNotificationRequest.timestamp
        : new Date().toISOString(),
    };

    const connectionJson = await this._cache.get(
      createIdentifier(tenantId, ocppConnectionName),
      OcppCacheNamespace.Connections,
    );
    const connection = connectionJson ? JSON.parse(connectionJson) : null;
    const connectorExists = chargingStation.evses?.some((evse) =>
      evse.connectors?.some((c) => c.connectorId === statusNotificationRequest.connectorId),
    );

    const matchingEvse = chargingStation.evses?.find(
      (evse) => evse.evseTypeId === statusNotificationRequest.evseId,
    );
    const matchingConnector = matchingEvse?.connectors?.find(
      (c) => c.connectorId === statusNotificationRequest.connectorId,
    );

    if (!connection?.allowUnknownChargingStations && !connectorExists) {
      throw new Error(
        `Connector ${statusNotificationRequest.connectorId} on station ${ocppConnectionName} does not exist and allowUnknownChargingStations is false`,
      );
    }

    if (matchingEvse && matchingConnector) {
      connector.evseId = matchingEvse.id;
      connector.evseTypeConnectorId = matchingConnector.evseTypeConnectorId;
    } else {
      const commissioned = await this._locationRepository.commissionEvseForOcpp16Connector(
        tenantId,
        ocppConnectionName,
        statusNotificationRequest.connectorId,
      );
      if (commissioned) {
        connector.evseId = commissioned.evseId;
        connector.evseTypeConnectorId = commissioned.evseTypeConnectorId;
      }
    }

    await this._locationRepository.createOrUpdateConnector(tenantId, connector);
    checkChargerClockDrift(this._logger, ocppConnectionName, statusNotificationRequest.timestamp, {
      action: 'StatusNotification',
    });
    recordStatusTransition(this._logger, ocppConnectionName, statusNotificationRequest.connectorId, {
      prevStatus: matchingConnector?.status,
      nextStatus: connector.status || statusNotificationRequest.connectorStatus,
    });
    checkStatusNotificationFault(this._logger, ocppConnectionName, statusNotificationRequest.connectorId, {
      status: connector.status || statusNotificationRequest.connectorStatus,
    });

    try {
      liveSessionEmitter.emitStationStatusChange({
        stationId: ocppConnectionName,
        connectorId: statusNotificationRequest.connectorId,
        status: connector.status || statusNotificationRequest.connectorStatus,
      });
    } catch (err) {
      this._logger?.error?.('Failed to emit station status change event:', err);
    }

    this._syncChargerStatus(
      ocppConnectionName,
      statusNotificationRequest.connectorId,
      connector.status || statusNotificationRequest.connectorStatus,
    ).catch((e) => this._logger?.warn?.('Error in _syncChargerStatus (2.0.1):', e));

    try {
      const hooks = getAppHooks();
      if (typeof hooks.reconcileSessionWithConnectorStatus === 'function') {
        hooks
          .reconcileSessionWithConnectorStatus(
            ocppConnectionName,
            statusNotificationRequest.connectorId,
            connector.status || statusNotificationRequest.connectorStatus,
          )
          .catch((e) =>
            this._logger?.error?.('Error reconciling session with connector status:', e),
          );
      }
    } catch (err) {
      this._logger?.error?.('Failed to trigger session reconciliation for status notification:', err);
    }

    const rows = await queryAll(
      `SELECT c."id" AS "componentId", c."name" AS "componentName", c."instance" AS "componentInstance",
              v."id" AS "variableId", v."name" AS "variableName", v."instance" AS "variableInstance"
       FROM "Components" c
       JOIN "EvseTypes" et ON et."databaseId" = c."evseDatabaseId"
       JOIN "ComponentVariables" cv ON cv."componentId" = c."id"
       JOIN "Variables" v ON v."id" = cv."variableId"
       WHERE c."tenantId" = $1
         AND c."name" = 'Connector'
         AND et."id" = $2
         AND et."connectorId" = $3
         AND v."name" = 'AvailabilityState'`,
      [tenantId, statusNotificationRequest.evseId, statusNotificationRequest.connectorId],
    );

    if (rows.length === 0) {
      this._logger?.warn?.(
        'Missing component or variable for status notification. Status notification cannot be assigned to device model.',
      );
    }
    for (const row of rows) {
      const reportDataType = {
        component: {
          name: row.componentName,
          instance: row.componentInstance ?? undefined,
          evse: {
            id: statusNotificationRequest.evseId,
            connectorId: statusNotificationRequest.connectorId,
          },
        },
        variable: {
          name: row.variableName,
          instance: row.variableInstance ?? undefined,
        },
        variableAttribute: [
          {
            value: statusNotificationRequest.connectorStatus,
          },
        ],
      };
      await this._deviceModelRepository.createOrUpdateDeviceModelByStationId(
        tenantId,
        reportDataType,
        ocppConnectionName,
        statusNotificationRequest.timestamp,
      );
    }
  }

  async processOcpp16StatusNotification(tenantId, ocppConnectionName, statusNotificationRequest) {
    const chargingStation = await this._locationRepository.readChargingStationByStationId(
      tenantId,
      ocppConnectionName,
    );
    if (!chargingStation) {
      this._logger?.warn?.(
        `Charging station ${ocppConnectionName} not found. Status notification cannot be associated with a charging station.`,
      );
      return;
    }

    const matchingEvse = chargingStation.evses?.find((evse) =>
      evse.connectors?.find(
        (connector) => connector.connectorId === statusNotificationRequest.connectorId,
      ),
    );
    const matchingConnector = matchingEvse?.connectors?.find(
      (connector) => connector.connectorId === statusNotificationRequest.connectorId,
    );

    const connector = {
      tenantId,
      stationId: chargingStation.id,
      connectorId: statusNotificationRequest.connectorId,
      ocppConnectionName,
      status: OCPP1_6_Mapper.LocationMapper.mapStatusNotificationRequestStatusToConnectorStatus(
        statusNotificationRequest.status,
      ),
      timestamp: statusNotificationRequest.timestamp
        ? statusNotificationRequest.timestamp
        : new Date().toISOString(),
      errorCode: OCPP1_6_Mapper.LocationMapper.mapStatusNotificationRequestErrorCodeToConnectorErrorCode(
        statusNotificationRequest.errorCode,
      ),
      info: statusNotificationRequest.info,
      vendorId: statusNotificationRequest.vendorId,
      vendorErrorCode: statusNotificationRequest.vendorErrorCode,
    };

    if (chargingStation.use16StatusNotification0 && statusNotificationRequest.connectorId === 0) {
      checkChargerClockDrift(this._logger, ocppConnectionName, statusNotificationRequest.timestamp, {
        action: 'StatusNotification',
      });
      recordStatusTransition(this._logger, ocppConnectionName, 0, {
        prevStatus: null,
        nextStatus: connector.status || statusNotificationRequest.status,
        errorCode: statusNotificationRequest.errorCode,
        info: statusNotificationRequest.info,
        vendorErrorCode: statusNotificationRequest.vendorErrorCode,
      });
      checkStatusNotificationFault(this._logger, ocppConnectionName, 0, {
        status: connector.status || statusNotificationRequest.status,
        errorCode: statusNotificationRequest.errorCode,
        info: statusNotificationRequest.info,
        vendorErrorCode: statusNotificationRequest.vendorErrorCode,
      });
      const allStationConnectors = await this._locationRepository.connector
        .findAll({ where: { stationId: chargingStation.id, tenantId } })
        .catch(() => []);

      const isMultiGun = allStationConnectors.length > 1;
      const isErrorStatus = ['Faulted', 'Unavailable'].includes(connector.status);
      const { connectorId: _omit, ...updatePayload } = connector;

      if (isErrorStatus) {
        await this._locationRepository.updateAllConnectorsByQuery(tenantId, updatePayload, {
          where: { stationId: chargingStation.id, tenantId },
        });
      } else if (!isMultiGun) {
        await this._locationRepository.updateAllConnectorsByQuery(tenantId, updatePayload, {
          where: {
            stationId: chargingStation.id,
            tenantId,
            status: { [Op.notIn]: ['Preparing', 'Charging', 'SuspendedEVSE', 'SuspendedEV'] },
          },
        });
      }

      try {
        liveSessionEmitter.emitStationStatusChange({
          stationId: ocppConnectionName,
          connectorId: 0,
          status: connector.status || statusNotificationRequest.status,
        });
      } catch (err) {
        this._logger?.error?.('Failed to emit station status change event:', err);
      }

      this._syncChargerStatus(
        ocppConnectionName,
        0,
        connector.status || statusNotificationRequest.status,
      ).catch((e) => this._logger?.warn?.('Error in _syncChargerStatus (1.6 conn 0):', e));
    } else if (statusNotificationRequest.connectorId !== 0) {
      if (!matchingEvse) {
        const connectionJson = await this._cache.get(
          createIdentifier(tenantId, ocppConnectionName),
          OcppCacheNamespace.Connections,
        );
        const connection = connectionJson ? JSON.parse(connectionJson) : null;
        if (!connection?.allowUnknownChargingStations) {
          throw new Error(
            `Connector ${statusNotificationRequest.connectorId} on station ${ocppConnectionName} does not exist and allowUnknownChargingStations is false`,
          );
        }
        const commissioned = await this._locationRepository.commissionEvseForOcpp16Connector(
          tenantId,
          ocppConnectionName,
          statusNotificationRequest.connectorId,
        );
        connector.evseId = commissioned.evseId;
        connector.evseTypeConnectorId = commissioned.evseTypeConnectorId;
      } else {
        connector.evseId = matchingEvse.id;
        connector.evseTypeConnectorId = matchingConnector.evseTypeConnectorId;
      }

      await this._locationRepository.createOrUpdateConnector(tenantId, connector);
      checkChargerClockDrift(this._logger, ocppConnectionName, statusNotificationRequest.timestamp, {
        action: 'StatusNotification',
      });
      recordStatusTransition(this._logger, ocppConnectionName, statusNotificationRequest.connectorId, {
        prevStatus: matchingConnector?.status,
        nextStatus: connector.status || statusNotificationRequest.status,
        errorCode: statusNotificationRequest.errorCode,
        info: statusNotificationRequest.info,
        vendorErrorCode: statusNotificationRequest.vendorErrorCode,
      });
      checkStatusNotificationFault(this._logger, ocppConnectionName, statusNotificationRequest.connectorId, {
        status: connector.status || statusNotificationRequest.status,
        errorCode: statusNotificationRequest.errorCode,
        info: statusNotificationRequest.info,
        vendorErrorCode: statusNotificationRequest.vendorErrorCode,
      });
      try {
        liveSessionEmitter.emitStationStatusChange({
          stationId: ocppConnectionName,
          connectorId: statusNotificationRequest.connectorId,
          status: connector.status || statusNotificationRequest.status,
        });
      } catch (err) {
        this._logger?.error?.('Failed to emit station status change event:', err);
      }

      this._syncChargerStatus(
        ocppConnectionName,
        statusNotificationRequest.connectorId,
        connector.status || statusNotificationRequest.status,
      ).catch((e) => this._logger?.warn?.('Error in _syncChargerStatus (1.6 conn):', e));

      try {
        const hooks = getAppHooks();
        if (typeof hooks.reconcileSessionWithConnectorStatus === 'function') {
          hooks
            .reconcileSessionWithConnectorStatus(
              ocppConnectionName,
              statusNotificationRequest.connectorId,
              connector.status || statusNotificationRequest.status,
            )
            .catch((e) =>
              this._logger?.error?.(
                'Error reconciling session with OCPP 1.6 connector status:',
                e,
              ),
            );
        }
      } catch (err) {
        this._logger?.error?.(
          'Failed to trigger session reconciliation for OCPP 1.6 status notification:',
          err,
        );
      }
    }

    const statusNotificationInput = {
      tenantId,
      ...statusNotificationRequest,
      ocppConnectionName,
      connectorStatus: statusNotificationRequest.status,
    };
    if (matchingEvse) {
      statusNotificationInput.evseId = matchingEvse.evseTypeId;
    }
    await this._locationRepository.addStatusNotificationToChargingStation(
      tenantId,
      ocppConnectionName,
      statusNotificationInput,
    );
  }

  async _syncChargerStatus(ocppConnectionName, connectorId, rawStatus) {
    try {
      const { Charger } = createJakharModels(this._logger);
      const chargers = await Charger.findAll({
        where: {
          [Op.or]: [{ id: ocppConnectionName }, { ocppId: ocppConnectionName }],
        },
      });
      if (!chargers || chargers.length === 0) return;

      const norm = String(rawStatus || '').toLowerCase();
      const isFault = norm === 'faulted' || norm === 'faulty';
      const isAvailable = norm === 'available' || norm === 'online';
      const isBusy = [
        'occupied',
        'charging',
        'preparing',
        'suspendedev',
        'suspendedevse',
      ].includes(norm);
      const isOffline = norm === 'unavailable' || norm === 'offline';

      for (const ch of chargers) {
        let changed = false;
        let nextStatus = ch.status;
        let nextConnectors = ch.connectors;
        const currentChargerStatus = String(ch.status || '').toLowerCase();
        const isManualLockStatus = ['maintenance', 'faulty', 'faulted'].includes(
          currentChargerStatus,
        );

        if (Array.isArray(ch.connectors) && ch.connectors.length > 0) {
          nextConnectors = ch.connectors.map((conn, idx) => {
            const connId = conn.id ?? conn.connectorId ?? idx + 1;
            if (connectorId === 0 || String(connId) === String(connectorId)) {
              let nextConnStat = conn.status;
              if (isFault) nextConnStat = 'Faulted';
              else if (isOffline) {
                if (!isManualLockStatus) nextConnStat = 'Offline';
              } else if (isBusy) nextConnStat = 'In Use';
              else if (isAvailable) nextConnStat = 'Available';

              if (nextConnStat !== conn.status) {
                changed = true;
                return { ...conn, status: nextConnStat };
              }
            }
            return conn;
          });
        }

        const conns = Array.isArray(nextConnectors) ? nextConnectors : [];
        if (connectorId === 0) {
          if (isFault) {
            nextStatus = 'faulty';
            changed = true;
          } else if (isOffline) {
            if (!isManualLockStatus) {
              nextStatus = 'offline';
              changed = true;
            }
          } else if (isAvailable || isBusy) {
            nextStatus = 'online';
            changed = true;
          }
        } else if (conns.length > 0) {
          const allFaulted = conns.every((c) => {
            const s = String(c.status || '').toLowerCase();
            return s === 'faulted' || s === 'faulty';
          });
          const allOffline = conns.every((c) => {
            const s = String(c.status || '').toLowerCase();
            return s === 'offline' || s === 'unavailable';
          });
          const anyActive = conns.some((c) => {
            const s = String(c.status || '').toLowerCase();
            return ['available', 'in use', 'charging', 'occupied', 'preparing', 'online'].includes(
              s,
            );
          });

          if (allFaulted) {
            if (nextStatus !== 'faulty') {
              nextStatus = 'faulty';
              changed = true;
            }
          } else if (anyActive) {
            if (['faulty', 'offline', 'inactive'].includes(nextStatus)) {
              nextStatus = 'online';
              changed = true;
            }
          } else if (allOffline) {
            if (!isManualLockStatus && nextStatus !== 'offline') {
              nextStatus = 'offline';
              changed = true;
            }
          }
        } else {
          if (isFault && connectorId === 0) {
            nextStatus = 'faulty';
            changed = true;
          } else if (isAvailable || isBusy) {
            if (['offline', 'inactive', 'faulty'].includes(nextStatus)) {
              nextStatus = 'online';
              changed = true;
            }
          }
        }

        if (changed) {
          await Charger.updateByPk(ch.id, {
            status: nextStatus,
            connectors: nextConnectors,
          });
        }
      }
    } catch (e) {
      this._logger?.warn?.('Failed to sync Charger status on StatusNotification:', e);
    }
  }
}
