import QRCode from 'qrcode';
import { Op } from '../../common/db/index.js';
import { createAppModels, RepositoryStore } from '../../common/models/index.js';

export class StationScreenService {
  constructor(logger = console, repositoryStore = null, models = null) {
    this.logger = logger;
    this.models = models || createAppModels(logger);
    this.repos = repositoryStore || new RepositoryStore(logger);
  }

  async getStationScreenStatus(stationId, query = {}) {
    const { Station, Charger, Booking } = this.models;
    const Connector = this.repos.Connector;

    let stationName = 'Unknown Station';
    const connectorsObj = {};
    const debugInfo = {};

    try {
      if (Station) {
        const s = await Station.findByPk(stationId);
        if (s && s.name) {
          stationName = s.name;
        }
      }

      if (Charger && Connector) {
        let charger = null;
        const chargerIdQuery = query?.charger_id;
        if (chargerIdQuery) {
          charger = await Charger.findOne({ where: { id: chargerIdQuery, stationId } });
        }
        if (!charger) {
          charger = await Charger.findOne({ where: { stationId } });
        }

        if (charger) {
          const ocppName = charger.ocppConnectionName || charger.id;
          const connectors = await Connector.findAll({
            where: { ocppConnectionName: ocppName },
            orderBy: [['connectorId', 'ASC']],
          });

          for (let idx = 0; idx < connectors.length; idx++) {
            const conn = connectors[idx];
            const gunNum = conn.connectorId || (idx + 1);

            let powerLabel = '150kW';
            if (conn.maximumPowerWatts) {
              powerLabel = `${Math.round(conn.maximumPowerWatts / 1000)}kW`;
            } else if (charger.maxPower) {
              powerLabel = `${charger.maxPower}kW`;
            } else if (charger.powerRatingKw) {
              powerLabel = `${charger.powerRatingKw}kW`;
            }

            const payloadObj = { type: 'station', id: stationId, connectorId: String(gunNum) };
            const qrCodeBase64 = await QRCode.toDataURL(JSON.stringify(payloadObj));

            let status = 'Available';
            if (Booking) {
              const activeBooking = await Booking.findOne({
                where: {
                  [Op.or]: [
                    { chargerId: charger.id },
                    { stationId },
                  ],
                  connectorId: String(gunNum),
                  status: {
                    [Op.in]: ['confirmed', 'active', 'charging', 'in_progress', 'started'],
                  },
                },
              });
              if (activeBooking) {
                const bStatus = activeBooking.status;
                status = ['active', 'charging', 'in_progress', 'started'].includes(bStatus)
                  ? 'Charging'
                  : 'Preparing';
              }
            }

            connectorsObj[gunNum] = {
              type: conn.type || 'CCS2',
              power: powerLabel,
              qrCodeBase64,
              status,
            };
          }
        }
      }
    } catch (e) {
      this.logger.warn?.('Error fetching station name in StationScreenService:', e?.message || e);
      debugInfo.mainError = String(e);
    }

    const fallbackPayload = JSON.stringify({ type: 'station', id: stationId });
    const fallbackQrCodeBase64 = await QRCode.toDataURL(fallbackPayload);

    let chargerIdStr;
    let pricePerUnit = 15.0;
    try {
      if (Charger) {
        let charger = null;
        const queryChargerId = query?.charger_id;
        if (queryChargerId) {
          charger = await Charger.findOne({ where: { id: queryChargerId, stationId } });
        }
        if (!charger) {
          charger = await Charger.findOne({ where: { stationId } });
        }
        if (charger) {
          chargerIdStr = charger.id;
          if (charger.pricePerUnit !== undefined && charger.pricePerUnit !== null) {
            pricePerUnit = Number(charger.pricePerUnit);
          }
          debugInfo.ocppName = charger.ocppConnectionName || charger.id;
          if (Connector) {
            const conns = await Connector.findAll({ where: { ocppConnectionName: debugInfo.ocppName } });
            debugInfo.connectorsFound = conns.length;
          }
        }
      }
    } catch (e) {
      debugInfo.error = String(e);
    }

    return {
      stationId,
      chargerId: chargerIdStr || null,
      pricePerUnit,
      debug: debugInfo,
      stationName,
      status: 'Available',
      connectors: Object.keys(connectorsObj).length > 0 ? connectorsObj : undefined,
      pricing: { rate: pricePerUnit, unit: 'kWh' },
      activeTransaction: null,
      qr: {
        payload: fallbackPayload,
        qrCodeBase64: fallbackQrCodeBase64,
      },
    };
  }

  async getStationScreenFullDetails(stationId) {
    const { Station, Charger, ConnectorType, Booking } = this.models;
    const Connector = this.repos.Connector;
    const data = { station: null, chargers: [], connectors: [], connectorTypes: [], bookings: [] };

    if (Station) {
      data.station = await Station.findByPk(stationId);
    }
    if (Charger) {
      data.chargers = await Charger.findAll({ where: { stationId } });
    }
    if (Connector && data.chargers.length > 0) {
      const chargerIds = data.chargers.map((c) => c.id);
      const ocppNames = data.chargers.map((c) => c.ocppConnectionName || c.id);
      data.connectors = await Connector.findAll({ where: { ocppConnectionName: { [Op.in]: ocppNames } } });
      if (ConnectorType) {
        data.connectorTypes = await ConnectorType.findAll({ where: { chargerId: { [Op.in]: chargerIds } } });
      }
    }
    if (Booking) {
      data.bookings = await Booking.findAll({
        where: { stationId },
        columns: [
          'id', 'ownerId', 'stationId', 'customerName', 'customerPhone', 'customerEmail',
          'vehicleModel', 'vehiclePlate', 'connectorType', 'slotDate', 'slotTime',
          'durationMinutes', 'chargingType', 'amount', 'status', 'cancelReason',
          'cancelRemarks', 'transactionId', 'paymentStatus', 'currentCost', 'actualAmount',
          'refundedAmount', 'energy', 'energyCharge', 'sessionCharge', 'convenienceFee',
          'gstAmount', 'userId', 'chargerId', 'connectorId', 'createdAt', 'updatedAt',
        ],
      });
    }

    return data;
  }
}
