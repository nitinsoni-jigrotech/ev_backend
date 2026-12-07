// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0
import {
  CacheNamespace,
  createIdentifier,
  CrudRepository,
  OCPP1_6,
  OCPP2_0_1,
  type ICache,
  type IWebsocketConnection,
} from '@citrineos/base';
import type { IDeviceModelRepository, ILocationRepository } from '../../../../dal/interfaces/repositories.js';
import * as OCPP1_6_Mapper from '../../../../dal/layers/sequelize/mapper/1.6/index.js';
import * as OCPP2_0_1_Mapper from '../../../../dal/layers/sequelize/mapper/2.0.1/index.js';
import { Component, EvseType, Variable } from '../../../../dal/layers/sequelize/model/DeviceModel/index.js';
import { Connector, StatusNotification } from '../../../../dal/layers/sequelize/model/Location/index.js';
import type { ILogObj } from 'tslog';
import { Logger } from 'tslog';

export class StatusNotificationService {
  protected _componentRepository: CrudRepository<Component>;
  protected _deviceModelRepository: IDeviceModelRepository;
  protected _locationRepository: ILocationRepository;
  protected _cache: ICache;
  protected _logger: Logger<ILogObj>;

  constructor(
    componentRepository: CrudRepository<Component>,
    deviceModelRepository: IDeviceModelRepository,
    locationRepository: ILocationRepository,
    cache: ICache,
    logger?: Logger<ILogObj>,
  ) {
    this._componentRepository = componentRepository;
    this._deviceModelRepository = deviceModelRepository;
    this._locationRepository = locationRepository;
    this._cache = cache;
    this._logger = logger
      ? logger.getSubLogger({ name: this.constructor.name })
      : new Logger<ILogObj>({ name: this.constructor.name });
  }

  /**
   * Stores an internal record of the incoming status, then updates the device model for the updated connector.
   *
   * @param ocppConnectionName - The connection name of the charging station
   * @param {StatusNotificationRequest} statusNotificationRequest
   */
  async processStatusNotification(
    tenantId: number,
    ocppConnectionName: string,
    statusNotificationRequest: OCPP2_0_1.StatusNotificationRequest,
  ) {
    const chargingStation = await this._locationRepository.readChargingStationByStationId(
      tenantId,
      ocppConnectionName,
    );
    if (chargingStation) {
      const statusNotification = StatusNotification.build({
        tenantId,
        ocppConnectionName: ocppConnectionName,
        ...statusNotificationRequest,
      });
      await this._locationRepository.addStatusNotificationToChargingStation(
        tenantId,
        ocppConnectionName,
        statusNotification,
      );

      const connector = {
        tenantId,
        stationId: chargingStation.id,
        connectorId: statusNotificationRequest.connectorId,
        ocppConnectionName: ocppConnectionName,
        status: OCPP2_0_1_Mapper.LocationMapper.mapConnectorStatus(
          statusNotificationRequest.connectorStatus,
        ),
        timestamp: statusNotificationRequest.timestamp
          ? statusNotificationRequest.timestamp
          : new Date().toISOString(),
      } as Connector;

      const connectionJson = await this._cache.get<string>(
        createIdentifier(tenantId, ocppConnectionName),
        CacheNamespace.Connections,
      );
      const connection: IWebsocketConnection | null = connectionJson
        ? JSON.parse(connectionJson)
        : null;
      const connectorExists = chargingStation.evses?.some((evse) =>
        evse.connectors?.some((c) => c.connectorId === statusNotificationRequest.connectorId),
      );

      const matchingEvse = chargingStation.evses?.find(
        (evse) => evse.evseTypeId === statusNotificationRequest.evseId
      );
      const matchingConnector = matchingEvse?.connectors?.find(
        (c) => c.connectorId === statusNotificationRequest.connectorId
      );

      if (!connection?.allowUnknownChargingStations) {
        if (!connectorExists) {
          throw new Error(
            `Connector ${statusNotificationRequest.connectorId} on station ${ocppConnectionName} does not exist and allowUnknownChargingStations is false`,
          );
        }
      }

      if (matchingEvse && matchingConnector) {
        connector.evseId = matchingEvse.id as number;
        connector.evseTypeConnectorId = matchingConnector.evseTypeConnectorId as number;
      } else {
        // Auto-commission for OCPP 2.0.1 if allowed
        const commissioned = await this._locationRepository.commissionEvseForOcpp16Connector(
          tenantId,
          ocppConnectionName,
          statusNotificationRequest.connectorId, // Use connectorId as evseTypeId for fallback
        );
        if (commissioned) {
          connector.evseId = commissioned.evseId;
          connector.evseTypeConnectorId = commissioned.evseTypeConnectorId;
        }
      }

      await this._locationRepository.createOrUpdateConnector(tenantId, connector);

      try {
        const { liveSessionEmitter } = await import('../../../../util/liveSessionEmitter.js');
        liveSessionEmitter.emitStationStatusChange({
          stationId: ocppConnectionName,
          connectorId: statusNotificationRequest.connectorId,
          status: connector.status || statusNotificationRequest.connectorStatus
        });
      } catch (err) {
        this._logger.error('Failed to emit station status change event:', err);
      }

      this._syncChargerStatus(
        ocppConnectionName,
        statusNotificationRequest.connectorId,
        connector.status || statusNotificationRequest.connectorStatus
      ).catch((e) => this._logger.warn('Error in _syncChargerStatus (2.0.1):', e));

      // Reconcile active session with newly reported connector status
      try {
        const { EvAppDataApi } = await import('../../../Jakhar/src/module/EvAppDataApi.js');
        EvAppDataApi.reconcileSessionWithConnectorStatus(
          ocppConnectionName,
          statusNotificationRequest.connectorId,
          connector.status || statusNotificationRequest.connectorStatus
        ).catch((e: any) => this._logger.error('Error reconciling session with connector status:', e));
      } catch (err) {
        this._logger.error('Failed to trigger session reconciliation for status notification:', err);
      }

      let components = await this._componentRepository.readAllByQuery(tenantId, {
        where: {
          tenantId,
          name: 'Connector',
        },
        include: [
          {
            model: EvseType,
            where: {
              id: statusNotificationRequest.evseId,
              connectorId: statusNotificationRequest.connectorId,
            },
          },
          {
            model: Variable,
            where: {
              name: 'AvailabilityState',
            },
          },
        ],
      });
      components = components.filter(
        (component) => component.variables?.length && component.variables.length > 0,
      );
      if (components.length === 0) {
        this._logger.warn(
          'Missing component or variable for status notification. Status notification cannot be assigned to device model.',
        );
      }
      for (const component of components) {
        const variable = component.variables?.[0];
        const reportDataType: OCPP2_0_1.ReportDataType = {
          component: component,
          variable: variable!,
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
    } else {
      this._logger.warn(
        `Charging station ${ocppConnectionName} not found. Status notification cannot be associated with a charging station.`,
      );
    }
  }

  async processOcpp16StatusNotification(
    tenantId: number,
    ocppConnectionName: string,
    statusNotificationRequest: OCPP1_6.StatusNotificationRequest,
  ) {
    const chargingStation = await this._locationRepository.readChargingStationByStationId(
      tenantId,
      ocppConnectionName,
    );
    if (chargingStation) {
      const matchingEvse = chargingStation.evses?.find((evse) =>
        evse.connectors?.find(
          (connector) => connector.connectorId === statusNotificationRequest.connectorId,
        ),
      );
      const matchingConnector = matchingEvse?.connectors?.find(
        (connector) => connector.connectorId === statusNotificationRequest.connectorId,
      );

      // We upsert the Connector BEFORE saving the StatusNotification because
      // StatusNotifications.connectorId has an FK to Connectors.connectorId.
      const connector = {
        tenantId,
        stationId: chargingStation.id,
        connectorId: statusNotificationRequest.connectorId,
        ocppConnectionName: ocppConnectionName,
        status: OCPP1_6_Mapper.LocationMapper.mapStatusNotificationRequestStatusToConnectorStatus(
          statusNotificationRequest.status,
        ),
        timestamp: statusNotificationRequest.timestamp
          ? statusNotificationRequest.timestamp
          : new Date().toISOString(),
        errorCode:
          OCPP1_6_Mapper.LocationMapper.mapStatusNotificationRequestErrorCodeToConnectorErrorCode(
            statusNotificationRequest.errorCode,
          ),
        info: statusNotificationRequest.info,
        vendorId: statusNotificationRequest.vendorId,
        vendorErrorCode: statusNotificationRequest.vendorErrorCode,
      } as Connector;

      if (chargingStation.use16StatusNotification0 && statusNotificationRequest.connectorId === 0) {
        // In OCPP 1.6, connectorId 0 represents the main Charge Point controller.
        // A fault or unavailability at the charge point level cascades to all connectors.
        // However, a status of "Available" on connector 0 only indicates the main controller is up;
        // on multi-gun chargers, each gun (connector 1, 2, ...) must report its own status individually.
        const allStationConnectors = await Connector.findAll({
          where: { stationId: chargingStation.id, tenantId }
        }).catch(() => []);

        const isMultiGun = allStationConnectors.length > 1;
        const isErrorStatus = ['Faulted', 'Unavailable'].includes(connector.status);

        if (isErrorStatus) {
          await this._locationRepository.updateAllConnectorsByQuery(
            tenantId,
            {
              ...connector,
              connectorId: undefined,
            },
            {
              where: { stationId: chargingStation.id, tenantId },
            },
          );
        } else if (!isMultiGun) {
          // Do not overwrite connector 1 if it is currently plugged in ('Preparing') or actively charging
          const { Op } = await import('sequelize');
          await this._locationRepository.updateAllConnectorsByQuery(
            tenantId,
            {
              ...connector,
              connectorId: undefined,
            },
            {
              where: {
                stationId: chargingStation.id,
                tenantId,
                status: { [Op.notIn]: ['Preparing', 'Charging', 'SuspendedEVSE', 'SuspendedEV'] },
              },
            },
          );
        }
        try {
          const { liveSessionEmitter } = await import('../../../../util/liveSessionEmitter.js');
          liveSessionEmitter.emitStationStatusChange({
            stationId: ocppConnectionName,
            connectorId: 0,
            status: connector.status || statusNotificationRequest.status
          });
        } catch (err) {
          this._logger.error('Failed to emit station status change event:', err);
        }

        this._syncChargerStatus(
          ocppConnectionName,
          0,
          connector.status || statusNotificationRequest.status
        ).catch((e) => this._logger.warn('Error in _syncChargerStatus (1.6 conn 0):', e));
      } else if (statusNotificationRequest.connectorId !== 0) {
        // Connector model declares evseId and evseTypeConnectorId as allowNull:false.
        // For commissioned stations these come from the matching evse/connector;
        // for ad-hoc 1.6 stations we auto-commission below (citrineos/citrineos#160).
        if (!matchingEvse) {
          const connectionJson = await this._cache.get<string>(
            createIdentifier(tenantId, ocppConnectionName),
            CacheNamespace.Connections,
          );
          const connection: IWebsocketConnection | null = connectionJson
            ? JSON.parse(connectionJson)
            : null;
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
          // matchingConnector is found via the same predicate as matchingEvse,
          // so it is guaranteed to be defined when matchingEvse is.
          connector.evseId = matchingEvse.id as number;
          connector.evseTypeConnectorId = matchingConnector!.evseTypeConnectorId as number;
        }

        await this._locationRepository.createOrUpdateConnector(tenantId, connector);
        try {
          const { liveSessionEmitter } = await import('../../../../util/liveSessionEmitter.js');
          liveSessionEmitter.emitStationStatusChange({
            stationId: ocppConnectionName,
            connectorId: statusNotificationRequest.connectorId,
            status: connector.status || statusNotificationRequest.status
          });
        } catch (err) {
          this._logger.error('Failed to emit station status change event:', err);
        }

        this._syncChargerStatus(
          ocppConnectionName,
          statusNotificationRequest.connectorId,
          connector.status || statusNotificationRequest.status
        ).catch((e) => this._logger.warn('Error in _syncChargerStatus (1.6 conn):', e));

        // Reconcile active session with newly reported OCPP 1.6 connector status
        try {
          const { EvAppDataApi } = await import('../../../Jakhar/src/module/EvAppDataApi.js');
          EvAppDataApi.reconcileSessionWithConnectorStatus(
            ocppConnectionName,
            statusNotificationRequest.connectorId,
            connector.status || statusNotificationRequest.status
          ).catch((e: any) => this._logger.error('Error reconciling session with OCPP 1.6 connector status:', e));
        } catch (err) {
          this._logger.error('Failed to trigger session reconciliation for OCPP 1.6 status notification:', err);
        }
      }

      // Now that the Connector record exists (upserted above, or pre-existing in
      // the broadcast path), save the StatusNotification record.
      const statusNotificationInput: Partial<StatusNotification> = {
        tenantId,
        ...statusNotificationRequest,
        ocppConnectionName: ocppConnectionName,
        connectorStatus: statusNotificationRequest.status,
      };
      if (matchingEvse) {
        statusNotificationInput.evseId = matchingEvse.evseTypeId;
      }
      const statusNotification = StatusNotification.build(statusNotificationInput);
      await this._locationRepository.addStatusNotificationToChargingStation(
        tenantId,
        ocppConnectionName,
        statusNotification,
      );
    } else {
      this._logger.warn(
        `Charging station ${ocppConnectionName} not found. Status notification cannot be associated with a charging station.`,
      );
    }
  }

  private async _syncChargerStatus(ocppConnectionName: string, connectorId: number, rawStatus: string): Promise<void> {
    try {
      const { Charger } = await import('../../../../dal/layers/sequelize/model/Charger.js');
      const { Op } = await import('sequelize');
      const chargers = await Charger.unscoped().findAll({
        where: {
          [Op.or]: [
            { id: ocppConnectionName },
            { ocppId: ocppConnectionName }
          ]
        }
      });
      if (!chargers || chargers.length === 0) return;

      const norm = String(rawStatus || '').toLowerCase();
      const isFault = norm === 'faulted' || norm === 'faulty';
      const isAvailable = norm === 'available' || norm === 'online';
      const isBusy = norm === 'occupied' || norm === 'charging' || norm === 'preparing' || norm === 'suspendedev' || norm === 'suspendedevse';
      const isOffline = norm === 'unavailable' || norm === 'offline';

      for (const ch of chargers) {
        let changed = false;
        const currentChargerStatus = String(ch.status || '').toLowerCase();
        const isManualLockStatus = currentChargerStatus === 'maintenance' || currentChargerStatus === 'faulty' || currentChargerStatus === 'faulted';

        // 1. Update the individual connector first if connectors array exists
        if (Array.isArray(ch.connectors) && ch.connectors.length > 0) {
          ch.connectors = ch.connectors.map((conn: any, idx: number) => {
            const connId = conn.id ?? conn.connectorId ?? (idx + 1);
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
          if (changed && typeof ch.changed === 'function') {
            ch.changed('connectors', true);
          }
        }

        // 2. Resolve charger-level status
        const conns = Array.isArray(ch.connectors) ? ch.connectors : [];
        if (connectorId === 0) {
          // Controller-level status notification
          if (isFault) {
            ch.status = 'faulty';
            changed = true;
          } else if (isOffline) {
            if (!isManualLockStatus) {
              ch.status = 'offline';
              changed = true;
            }
          } else if (isAvailable || isBusy) {
            ch.status = 'online';
            changed = true;
          }
        } else if (conns.length > 0) {
          // Multi-gun evaluation: Only mark charger faulty if ALL connectors are faulted
          const allFaulted = conns.every((c: any) => {
            const s = String(c.status || '').toLowerCase();
            return s === 'faulted' || s === 'faulty';
          });
          const allOffline = conns.every((c: any) => {
            const s = String(c.status || '').toLowerCase();
            return s === 'offline' || s === 'unavailable';
          });
          const anyActive = conns.some((c: any) => {
            const s = String(c.status || '').toLowerCase();
            return ['available', 'in use', 'charging', 'occupied', 'preparing', 'online'].includes(s);
          });

          if (allFaulted) {
            if (ch.status !== 'faulty') {
              ch.status = 'faulty';
              changed = true;
            }
          } else if (anyActive) {
            if (ch.status === 'faulty' || ch.status === 'offline' || ch.status === 'inactive') {
              ch.status = 'online';
              changed = true;
            }
          } else if (allOffline) {
            if (!isManualLockStatus && ch.status !== 'offline') {
              ch.status = 'offline';
              changed = true;
            }
          }
        } else {
          // Fallback if no connectors array is recorded
          if (isFault && connectorId === 0) {
            ch.status = 'faulty';
            changed = true;
          } else if (isAvailable || isBusy) {
            if (ch.status === 'offline' || ch.status === 'inactive' || ch.status === 'faulty') {
              ch.status = 'online';
              changed = true;
            }
          }
        }

        if (changed) {
          await ch.save();
        }
      }
    } catch (e) {
      this._logger.warn('Failed to sync Charger status on StatusNotification:', e);
    }
  }
}
