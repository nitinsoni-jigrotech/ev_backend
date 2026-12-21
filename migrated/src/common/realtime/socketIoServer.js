import { Server as SocketIOServer } from 'socket.io';
import { Op } from '../db/index.js';
import { verifyJwtToken } from '../middleware/authMiddleware.js';
import { createAppModels } from '../models/index.js';
import { statusLabel } from '../../services/jakhar-ev/EvBookingChargingService.js';
import { calculateSessionMetrics } from '../../services/jakhar-ev/EvStationService.js';
import { liveSessionEmitter } from '../utils/validation.js';
import { formatLiveTelemetryPayload } from '../../websockets/evLiveChargingWs.js';

export function initStationScreenSocket(io, emitter = liveSessionEmitter, logger = console) {
  const stationNamespace = io.of('/station-screen');

  stationNamespace.use((socket, next) => {
    const stationId =
      socket.handshake.query?.station_id ||
      socket.handshake.query?.stationId ||
      socket.handshake.auth?.station_id ||
      socket.handshake.auth?.stationId ||
      'all';
    socket.data.stationId = String(stationId);
    next();
  });

  stationNamespace.on('connection', (socket) => {
    const stationId = socket.data.stationId;
    logger.info?.(`[StationScreen] Connected: ${socket.id} for station: ${stationId}`);
    socket.join(`station:${stationId}`);
    socket.emit('connected', { status: 'ok', stationId });

    socket.on('disconnect', () => {
      logger.info?.(`[StationScreen] Disconnected: ${socket.id}`);
    });
  });

  const onSessionStart = (payload) => {
    if (payload?.stationId) {
      stationNamespace.to(`station:${payload.stationId}`).emit('charging_start', payload);
    }
  };
  const onSessionUpdate = (payload) => {
    if (payload?.stationId) {
      stationNamespace.to(`station:${payload.stationId}`).emit('charging_update', payload);
    }
  };
  const onSessionEnd = (payload) => {
    if (payload?.stationId) {
      stationNamespace.to(`station:${payload.stationId}`).emit('charging_end', payload);
    }
  };
  const onBookingCreated = (payload) => {
    if (payload?.stationId) {
      stationNamespace.to(`station:${payload.stationId}`).emit('status_update', {
        stationId: payload.stationId,
        chargerId: payload.chargerId,
        connectorId: payload.connectorId || 1,
        status: 'Preparing',
      });
    }
  };
  const onStationStatusChange = (payload) => {
    if (payload?.stationId) {
      stationNamespace.to(`station:${payload.stationId}`).emit('status_update', payload);
    }
  };

  emitter.on('session_start', onSessionStart);
  emitter.on('session_update', onSessionUpdate);
  emitter.on('session_end', onSessionEnd);
  emitter.on('booking_created', onBookingCreated);
  emitter.on('station_status_change', onStationStatusChange);

  return {
    namespace: stationNamespace,
    cleanup: () => {
      emitter.off('session_start', onSessionStart);
      emitter.off('session_update', onSessionUpdate);
      emitter.off('session_end', onSessionEnd);
      emitter.off('booking_created', onBookingCreated);
      emitter.off('station_status_change', onStationStatusChange);
    },
  };
}

export function initSocketIO(httpServer, deps = {}) {
  const logger = deps.logger || console;
  const models = deps.models || createAppModels(logger);
  const emitter = deps.liveSessionEmitter || liveSessionEmitter;

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    },
  });

  if (deps.app) {
    deps.app.io = io;
  }
  global.io = io;

  const screenHandle = initStationScreenSocket(io, emitter, logger);

  const authMiddleware = (socket, next) => {
    const token =
      socket.handshake.auth?.token ||
      socket.handshake.query?.token ||
      socket.handshake.headers?.authorization ||
      socket.handshake.headers?.Authorization;

    if (!token) {
      logger.info?.(`Socket connected without token (public/fallback mode): ${socket.id}`);
      return next();
    }
    try {
      const cleanToken =
        typeof token === 'string' && token.startsWith('Bearer ') ? token.slice(7).trim() : String(token).trim();
      socket.data.user = verifyJwtToken(cleanToken);
      return next();
    } catch (err) {
      logger.warn?.(`Socket JWT verification warning for ${socket.id}, proceeding in fallback mode: ${err.message}`);
      return next();
    }
  };

  io.use(authMiddleware);
  io.on('connection', (socket) => {
    logger.info?.(`Socket connected to default namespace: ${socket.id}`);
    socket.join('live-sessions');
    socket.join('overview');
  });

  const liveSessionsNs = io.of('/live-sessions');
  liveSessionsNs.use(authMiddleware);
  liveSessionsNs.on('connection', (socket) => {
    const user = socket.data?.user;
    if (user) {
      const userId = user.id || user.sub || user.userId;
      const roles = Array.isArray(user.roles)
        ? user.roles.map((r) => String(r).toUpperCase())
        : [String(user.role || '').toUpperCase()];
      const isSuper = roles.some((r) => r === 'SUPER_ADMIN' || r === 'SUPERADMIN') || userId === 'SA_001';
      if (isSuper) socket.join('superadmin');
      else if (roles.some((r) => r === 'ADMIN' || r === 'ADMINISTRATOR')) socket.join(`admin:${userId}`);
      else if (roles.some((r) => r === 'STATION_OWNER' || r === 'STATIONOWNER' || r === 'OWNER')) socket.join(`owner:${userId}`);
    }
  });

  const overviewNs = io.of('/overview');
  overviewNs.use(authMiddleware);
  overviewNs.on('connection', (socket) => {
    logger.info?.(`Socket connected to /overview namespace: ${socket.id}`);
  });

  const getFormattedSession = async (sessionId) => {
    try {
      const { Booking, Station, User, Vehicle } = models;
      const strId = String(sessionId || '');
      const cleanId = strId.startsWith('SES-') ? strId.slice(4) : strId;

      let b = await Booking.findByPk(sessionId);
      if (!b && cleanId !== strId) b = await Booking.findByPk(cleanId);
      if (!b) {
        b = await Booking.findOne({
          where: { [Op.or]: [{ id: strId }, { id: cleanId }, { bookingCode: strId }, { bookingCode: cleanId }] },
        });
      }
      if (!b) return null;

      let finalCustomerName = b.customerName || b.userName || 'EV Driver';
      let actualPhone = b.customerPhone || b.userPhone || null;
      if (b.userId) {
        const userObj = await User.findByPk(b.userId).catch(() => null);
        if (userObj) {
          finalCustomerName = userObj.name || userObj.fullName || finalCustomerName;
          actualPhone = userObj.mobile || userObj.phone || userObj.phoneNumber || actualPhone;
        }
      }

      let rawStation = null;
      if (b.stationId) {
        rawStation = await Station.findByPk(b.stationId).catch(() => null);
      }

      let actualVehicleModel = b.vehicleModel || b.vehicleName || 'EV Vehicle';
      let actualVehicleNumber = b.vehiclePlate || b.vehicleNumber || '--';
      if (b.vehicleId) {
        const vehicleObj = await Vehicle.findByPk(b.vehicleId).catch(() => null);
        if (vehicleObj) {
          const brand = vehicleObj.brand ? String(vehicleObj.brand).trim() : '';
          const model = vehicleObj.model ? String(vehicleObj.model).trim() : '';
          actualVehicleModel = brand && model
            ? (model.toLowerCase().includes(brand.toLowerCase()) ? model : `${brand} ${model}`)
            : (model || brand || vehicleObj.name || actualVehicleModel);
          actualVehicleNumber =
            vehicleObj.vehicleNumber || vehicleObj.registrationNumber || vehicleObj.plateNumber || actualVehicleNumber;
        }
      }

      const metrics = calculateSessionMetrics(b, rawStation);
      const wsPayload = formatLiveTelemetryPayload(b, metrics, statusLabel);
      const energyDelivered = Number(b.energy || metrics.unitsConsumed || 0);
      const ratePerKwh = Number(b.ratePerKwh || metrics.ratePerKwh || 18.0);
      const currentCost = Number(
        b.currentCost || metrics.costConsumedSoFar || (energyDelivered > 0 ? Number((energyDelivered * ratePerKwh).toFixed(2)) : Number(b.amount || 0)),
      );
      const sessionProgress = Math.min(100, Math.max(0, Number(metrics.percentComplete ?? b.percentComplete ?? 0)));
      const vehicleBatterySoC = b.chargePercent && Number(b.chargePercent) > 0 ? Number(b.chargePercent) : (b.initialBattery || 0);

      let currentStatus = b.status || 'Charging';
      if (['active', 'ongoing', 'charging', 'in_progress', 'started'].includes(currentStatus)) currentStatus = 'Charging';
      if (vehicleBatterySoC >= 100 || sessionProgress >= 100) currentStatus = 'Completed';
      else if (['Stopped', 'Completed', 'completed'].includes(currentStatus)) currentStatus = 'Stopped';

      const chargerPower = b.power || metrics.powerRatingKw || 150;
      const sessionStartTime = b.startTime || b.confirmedAt || b.createdAt;
      let durationMinutes = b.durationMinutes || 0;
      if (sessionStartTime && currentStatus === 'Charging') {
        durationMinutes = Math.max(0, Math.floor((Date.now() - new Date(sessionStartTime).getTime()) / 60000));
      }

      let resolvedOwnerId = b.ownerId || rawStation?.ownerId || null;
      let resolvedAdminId = rawStation?.adminId || null;
      if (!resolvedAdminId && resolvedOwnerId) {
        const ownerObj = await User.findByPk(resolvedOwnerId).catch(() => null);
        if (ownerObj) resolvedAdminId = ownerObj.assignedAdminId || ownerObj.adminId || ownerObj.createdBy || null;
      }

      const extractGunNum = (val) => {
        if (val == null) return null;
        const str = String(val).replace(/["']/g, '').trim();
        if (!str) return null;
        if (/^type\s*2$/i.test(str) || /^ccs\s*2?$/i.test(str) || /^chadem/i.test(str) || /^gb\/?t/i.test(str)) return null;
        const gunMatch = str.match(/gun\s*[-_]?\s*([0-9]+)/i) || str.match(/^g\s*([0-9]+)$/i);
        if (gunMatch) return gunMatch[1];
        if (/^[0-9]+$/.test(str)) return str;
        return null;
      };
      const connectorNum = extractGunNum(b.connectorId);
      const gunLabel = connectorNum ? `GUN-${connectorNum}` : 'GUN-1';
      const cleanChargerId = (rawId) => {
        const str = String(rawId || '').trim();
        if (!str || str.toLowerCase().includes('station') || str.toLowerCase().includes('owner')) {
          const numMatch = str.match(/\d+/);
          return numMatch ? `CHG-${numMatch[0].padStart(2, '0')}` : 'CHG-01';
        }
        if (/^\d+$/.test(str)) return `CHG-${str.padStart(2, '0')}`;
        if (str.toUpperCase().startsWith('CHG-')) return str.toUpperCase();
        return `CHG-${str.toUpperCase()}`;
      };
      const formattedChargerId = cleanChargerId(b.chargerId || rawStation?.name || b.stationId);
      let strCType = typeof (b.connectorType || b.chargerType) === 'object'
        ? ((b.connectorType || b.chargerType)?.name || (b.connectorType || b.chargerType)?.type || '')
        : String(b.connectorType || b.chargerType || '');
      strCType = strCType.replace(/["'[\]]/g, '').trim();
      if (!strCType || strCType === '--' || /\bgun\s*\d*\b/i.test(strCType) || strCType.toLowerCase().includes('charger')) {
        strCType = Number(chargerPower) >= 30 ? 'CCS2' : 'Type 2';
      }
      const outputPrefix = Number(chargerPower) >= 30 ? 'DC' : 'AC';
      const resolvedChargerType = (strCType.toUpperCase().startsWith('DC') || strCType.toUpperCase().startsWith('AC'))
        ? strCType
        : `${outputPrefix} (${strCType})`;

      return {
        ...wsPayload,
        id: b.id,
        bookingId: b.id,
        stationId: b.stationId || rawStation?.id,
        ownerId: resolvedOwnerId,
        adminId: resolvedAdminId,
        connectorId: b.connectorId,
        customerName: finalCustomerName,
        customer: finalCustomerName,
        customerPhone: actualPhone,
        chargerId: formattedChargerId,
        charger: formattedChargerId,
        gunLabel,
        chargerType: resolvedChargerType,
        chargerCapacity: `${chargerPower} kW`,
        batteryLevel: vehicleBatterySoC,
        battery: vehicleBatterySoC,
        vehicleBatterySoC,
        chargePercent: sessionProgress,
        percentComplete: sessionProgress,
        chargeProgress: sessionProgress,
        energyDelivered: energyDelivered.toFixed(2),
        units: `${energyDelivered.toFixed(2)} kWh`,
        currentCost,
        cost: `₹${currentCost}`,
        duration: String(durationMinutes),
        status: currentStatus,
        startTime: sessionStartTime || new Date().toISOString(),
        vehicleModel: actualVehicleModel,
        vehicleNumber: actualVehicleNumber,
        power: chargerPower,
        speed: b.speed || 'Fast',
        rate: ratePerKwh,
        totalAmount: (currentCost * 1.18).toFixed(2),
        tax: (currentCost * 0.18).toFixed(2),
      };
    } catch (err) {
      logger.error?.('Error formatting session for live socket:', err);
      return null;
    }
  };

  const broadcastAll = (event, data) => {
    io.to('live-sessions').emit(event, data);
    io.to('overview').emit(event, data);
    liveSessionsNs.emit(event, data);
    overviewNs.emit(event, data);
  };

  const onSessionStart = async (payload) => {
    const sid = payload?.sessionId || payload?.id;
    if (!sid) return;
    const formatted = await getFormattedSession(sid);
    if (!formatted) return;
    broadcastAll('session_start', formatted);
    if (formatted.stationId) {
      io.of('/station-screen').to(`station:${formatted.stationId}`).emit('charging_start', formatted);
    }
  };

  const onSessionUpdate = async (payload) => {
    const sid = payload?.sessionId || payload?.id;
    if (!sid) return;
    const formatted = await getFormattedSession(sid);
    if (!formatted) return;
    if (payload.energy !== undefined) {
      const energyVal = Number(payload.energy);
      formatted.energyDelivered = energyVal.toFixed(2);
      formatted.units = `${formatted.energyDelivered} kWh`;
      const currentCost = energyVal * Number(formatted.rate || 18.0);
      formatted.currentCost = currentCost;
      formatted.cost = `₹${currentCost.toFixed(2)}`;
      formatted.totalAmount = (currentCost * 1.18).toFixed(2);
      formatted.tax = (currentCost * 0.18).toFixed(2);
    }
    if (payload.power !== undefined) formatted.power = payload.power;
    if (payload.duration !== undefined) formatted.duration = String(payload.duration);
    const socVal = payload.vehicleSoC !== undefined ? payload.vehicleSoC : payload.chargePercent;
    if (socVal !== undefined) {
      formatted.batteryLevel = socVal;
      formatted.battery = socVal;
      formatted.vehicleBatterySoC = socVal;
    }
    broadcastAll('session_update', formatted);
    if (formatted.stationId) {
      io.of('/station-screen').to(`station:${formatted.stationId}`).emit('charging_update', formatted);
    }
  };

  const onSessionEnd = async (payload) => {
    const sid = payload?.sessionId || payload?.id;
    if (!sid) return;
    const formatted = await getFormattedSession(sid);
    if (!formatted) return;
    broadcastAll('session_end', formatted);
    if (formatted.stationId) {
      io.of('/station-screen').to(`station:${formatted.stationId}`).emit('charging_end', formatted);
    }
  };

  const enrichChargerEvent = async (payload, defaultStatus) => {
    let stationId = payload?.stationId || null;
    let ownerId = payload?.ownerId || null;
    let adminId = payload?.adminId || null;
    const isStatusChange = defaultStatus === payload?.status && defaultStatus !== 'Online' && defaultStatus !== 'Offline';
    try {
      const { Charger, Station } = models;
      if (isStatusChange) {
        if (payload?.chargerId && (!stationId || !ownerId)) {
          const c = await Charger.findByPk(payload.chargerId);
          if (c) stationId = stationId || c.stationId;
        }
        if (stationId && (!ownerId || !adminId)) {
          const s = await Station.findByPk(stationId);
          if (s) {
            ownerId = ownerId || s.ownerId;
            adminId = adminId || s.adminId;
          }
        }
      } else if (payload?.stationId && (!ownerId || !adminId)) {
        const c = await Charger.findOne({
          where: { [Op.or]: [{ id: payload.stationId }, { ocppId: payload.stationId }] },
        });
        if (c) {
          const s = await Station.findByPk(c.stationId);
          if (s) {
            ownerId = ownerId || s.ownerId;
            adminId = adminId || s.adminId;
          }
        }
      }
    } catch {
      // ignore enrichment error
    }
    return isStatusChange
      ? { ...payload, ownerId, stationId, adminId }
      : { ...payload, chargerId: payload?.chargerId || payload?.stationId, stationId, status: defaultStatus, ownerId, adminId };
  };

  const onStationStatusChange = async (payload) => {
    const enriched = await enrichChargerEvent(payload, payload?.status);
    broadcastAll('station_status_change', enriched);
  };
  const onChargerConnected = async (payload) => {
    const enriched = await enrichChargerEvent(payload, 'Online');
    io.emit('charger_connected', enriched);
    io.to('live-sessions').emit('charger_connected', enriched);
    liveSessionsNs.emit('charger_connected', enriched);
    io.to('live-sessions').emit('station_status_change', enriched);
    liveSessionsNs.emit('station_status_change', enriched);
  };
  const onChargerDisconnected = async (payload) => {
    const enriched = await enrichChargerEvent(payload, 'Offline');
    io.emit('charger_disconnected', enriched);
    io.to('live-sessions').emit('charger_disconnected', enriched);
    liveSessionsNs.emit('charger_disconnected', enriched);
    io.to('live-sessions').emit('station_status_change', enriched);
    liveSessionsNs.emit('station_status_change', enriched);
  };
  const onOfferNotification = (payload) => {
    io.emit('offer_notification', payload);
    broadcastAll('offer_notification', payload);
  };
  const onOfferCreated = (payload) => {
    io.emit('offer_created', payload);
    broadcastAll('offer_created', payload);
  };
  const onBookingCreated = async (payload) => {
    let customerName = payload?.customerName || payload?.userName || 'Customer';
    let stationName = payload?.stationName || payload?.stationId || 'Station';
    let ownerId = payload?.ownerId || null;
    let adminId = payload?.adminId || null;
    try {
      const { User, Station } = models;
      if (payload?.userId && !payload?.customerName) {
        const u = await User.findByPk(payload.userId);
        if (u) customerName = u.name || customerName;
      }
      if (payload?.stationId) {
        const s = await Station.findByPk(payload.stationId);
        if (s) {
          stationName = payload.stationName || s.name || stationName;
          ownerId = ownerId || s.ownerId;
          adminId = adminId || s.adminId;
        }
      }
    } catch {
      // ignore
    }
    const enriched = { ...payload, customerName, stationName, ownerId, adminId, stationId: payload?.stationId };
    io.emit('booking_created', enriched);
    broadcastAll('booking_created', enriched);
  };
  const onNewNotification = (payload) => {
    io.emit('new_notification', payload);
    broadcastAll('new_notification', payload);
  };

  emitter.on('session_start', onSessionStart);
  emitter.on('session_update', onSessionUpdate);
  emitter.on('session_end', onSessionEnd);
  emitter.on('station_status_change', onStationStatusChange);
  emitter.on('charger_connected', onChargerConnected);
  emitter.on('charger_disconnected', onChargerDisconnected);
  emitter.on('offer_notification', onOfferNotification);
  emitter.on('offer_created', onOfferCreated);
  emitter.on('booking_created', onBookingCreated);
  emitter.on('new_notification', onNewNotification);

  return {
    io,
    shutdown: async () => {
      screenHandle.cleanup();
      emitter.off('session_start', onSessionStart);
      emitter.off('session_update', onSessionUpdate);
      emitter.off('session_end', onSessionEnd);
      emitter.off('station_status_change', onStationStatusChange);
      emitter.off('charger_connected', onChargerConnected);
      emitter.off('charger_disconnected', onChargerDisconnected);
      emitter.off('offer_notification', onOfferNotification);
      emitter.off('offer_created', onOfferCreated);
      emitter.off('booking_created', onBookingCreated);
      emitter.off('new_notification', onNewNotification);
      await io.close();
    },
  };
}
