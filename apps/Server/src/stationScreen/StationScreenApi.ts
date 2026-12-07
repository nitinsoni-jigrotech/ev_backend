import type { FastifyInstance, FastifyPluginAsync, FastifyRequest, FastifyReply } from 'fastify';
import * as QRCode from 'qrcode';
import { Op } from 'sequelize';

export const stationScreenApiPlugin: FastifyPluginAsync<{ sequelize?: any }> = async (server, options) => {
  const sequelize = options.sequelize;
  
  // Endpoint to get the initial status of the station (useful on screen reload)
  server.get('/api/station-screen/:station_id/status', async (request: FastifyRequest<{ Params: { station_id: string } }>, reply: FastifyReply) => {
    const { station_id } = request.params;

    let stationName = 'Unknown Station';
    let connectorsObj: any = {};
    let debugInfo: any = {};

    try {
      if (sequelize && sequelize.models) {
        const { Station, Charger, Connector } = sequelize.models;

        if (Station) {
          const s = await Station.findByPk(station_id);
          if (s && (s as any).name) {
            stationName = (s as any).name;
          }
        }

        if (Charger && Connector) {
          // Find charger for this station based on charger_id or first available
          let charger;
          const charger_id = (request.query as any)?.charger_id;
          if (charger_id) {
            charger = await Charger.findOne({ where: { id: charger_id, stationId: station_id } });
          }
          if (!charger) {
            charger = await Charger.findOne({ where: { stationId: station_id } });
          }

          if (charger) {
            // Find connectors for this charger using ocppConnectionName (which might differ from charger.id)
            const ocppName = (charger as any).ocppConnectionName || charger.id;
            const connectors = await Connector.findAll({ 
              where: { ocppConnectionName: ocppName }, 
              order: [['connectorId', 'ASC']] 
            });
            
            // Map to A, B format based on index 0 and 1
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

               const payloadObj = { type: 'station', id: station_id, connectorId: String(gunNum) };
               const qrCodeBase64 = await QRCode.toDataURL(JSON.stringify(payloadObj));

               let status = 'Available';
               
               if (sequelize.models.Booking) {
                 const activeBooking = await sequelize.models.Booking.findOne({
                   where: {
                     [Op.or]: [
                       { chargerId: charger.id },
                       { stationId: station_id }
                     ],
                     connectorId: String(gunNum),
                     status: {
                       [Op.in]: ['confirmed', 'active', 'charging', 'in_progress', 'started']
                     }
                   }
                 });
                 if (activeBooking) {
                   const bStatus = activeBooking.getDataValue('status');
                   if (['active', 'charging', 'in_progress', 'started'].includes(bStatus)) {
                     status = 'Charging';
                   } else {
                     status = 'Preparing';
                   }
                 }
               }

               connectorsObj[gunNum] = {
                 type: conn.type || 'CCS2',
                 power: powerLabel,
                 qrCodeBase64,
                 status
               };
            }
          }
        }
      }
    } catch(e) {
      console.log('Error fetching station name in StationScreenApi:', e);
      debugInfo.mainError = String(e);
    }

    // Default fallback QR code (station level)
    const fallbackPayload = JSON.stringify({ type: 'station', id: station_id });
    const fallbackQrCodeBase64 = await QRCode.toDataURL(fallbackPayload);
    
    let chargerIdStr = undefined;
    let pricePerUnit = 15.0;
    try {
      if (sequelize && sequelize.models && sequelize.models.Charger) {
         let charger = null;
         const queryChargerId = (request.query as any)?.charger_id;
         if (queryChargerId) {
             charger = await sequelize.models.Charger.findOne({ where: { id: queryChargerId, stationId: station_id } });
         }
         if (!charger) {
             charger = await sequelize.models.Charger.findOne({ where: { stationId: station_id } });
         }
         if (charger) {
             chargerIdStr = charger.id;
             if ((charger as any).pricePerUnit !== undefined && (charger as any).pricePerUnit !== null) {
                 pricePerUnit = Number((charger as any).pricePerUnit);
             }
             debugInfo.ocppName = (charger as any).ocppConnectionName || charger.id;
             if (sequelize.models.Connector) {
                const conns = await sequelize.models.Connector.findAll({ where: { ocppConnectionName: debugInfo.ocppName } });
                debugInfo.connectorsFound = conns.length;
             }
         }
      }
    } catch(e) {
      debugInfo.error = String(e);
    }

    return reply.send({
      stationId: station_id,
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
        qrCodeBase64: fallbackQrCodeBase64
      }
    });
  });

  server.get('/api/station-screen/:station_id/full-details', async (request: FastifyRequest<{ Params: { station_id: string } }>, reply: FastifyReply) => {
    const { station_id } = request.params;
    let data: any = { station: null, chargers: [], connectors: [], connectorTypes: [], bookings: [] };

    try {
      if (sequelize && sequelize.models) {
        const { Station, Charger, Connector, ConnectorType, Booking } = sequelize.models;

        if (Station) {
          data.station = await Station.findByPk(station_id);
        }

        if (Charger) {
          data.chargers = await Charger.findAll({ where: { stationId: station_id } });
        }

        if (Connector && data.chargers.length > 0) {
          const chargerIds = data.chargers.map((c: any) => c.id);
          const ocppNames = data.chargers.map((c: any) => c.ocppConnectionName || c.id);
          data.connectors = await Connector.findAll({ where: { ocppConnectionName: { [Op.in]: ocppNames } } });
          
          if (ConnectorType) {
             data.connectorTypes = await ConnectorType.findAll({ where: { chargerId: { [Op.in]: chargerIds } } });
          }
        }

        if (Booking) {
          data.bookings = await Booking.findAll({ where: { stationId: station_id } });
        }
      }
    } catch(e) {
      console.error('Error fetching full details:', e);
      return reply.code(500).send({ error: String(e) });
    }

    return reply.send(data);
  });
};
