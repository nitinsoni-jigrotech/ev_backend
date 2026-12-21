import { WebSocketServer } from 'ws';
import { verifyJwtToken } from '../common/middleware/authMiddleware.js';
import { createAppModels } from '../common/models/index.js';
import { statusLabel } from '../services/jakhar-ev/EvBookingChargingService.js';
import { calculateSessionMetrics } from '../services/jakhar-ev/EvStationService.js';
import { liveSessionEmitter } from '../common/utils/validation.js';

export function formatLiveTelemetryPayload(b, metrics, statusFn = statusLabel) {
  const chargingStatus = statusFn(b);
  const isLive = !!b.isLive || b.status === 'active';
  const isPaused = !!b.isPaused;
  const progressPercent = Number(metrics.percentComplete) || 0;
  const batterySoc = b.chargePercent && Number(b.chargePercent) > 0 ? Number(b.chargePercent) : null;
  const powerKw = Number(metrics.powerRatingKw) || 0;
  const energy = Number(metrics.unitsConsumed) || 0;
  const cost = Math.round((Number(metrics.costConsumedSoFar) || 0) * 100) / 100;
  const timeMins = Number(metrics.timeRemainingMin) || 0;
  const elapsed = Number(metrics.elapsedSecs ?? metrics.chargingTimeSecs) || 0;
  const eMin = Math.floor(elapsed / 60).toString().padStart(2, '0');
  const eSec = Math.floor(elapsed % 60).toString().padStart(2, '0');

  return {
    bookingId: b.id || '',
    id: b.id || '',
    chargingStatus,
    actions: {
      canPause: isLive && !isPaused,
      canResume: isLive && isPaused,
      canStop: isLive,
    },
    isLive,
    isPaused,
    statusMessage:
      chargingStatus === 'COMPLETED'
        ? (metrics.unitsConsumed >= metrics.unitsEntitled && metrics.unitsEntitled > 0
            ? 'Session Stopped: Wallet Budget Exhausted'
            : 'Session Completed')
        : '',
    chargePercent: progressPercent,
    percentComplete: progressPercent,
    battery: batterySoc,
    batteryLevel: batterySoc,
    vehicleBatterySoC: b.chargePercent ? Number(b.chargePercent) : null,
    progressLabel:
      chargingStatus === 'COMPLETED' && metrics.unitsConsumed >= metrics.unitsEntitled && metrics.unitsEntitled > 0
        ? '100%'
        : `${progressPercent}%`,
    power: powerKw,
    powerLabel: `${powerKw} kW`,
    energyDelivered: energy,
    energyDeliveredLabel: `${energy} kWh`,
    currentCost: cost,
    currentCostLabel: `₹${cost.toFixed(2)}`,
    timeRemainingMins: timeMins,
    timeRemainingLabel: timeMins === 1 ? '1 min' : `${timeMins} mins`,
    elapsedSecs: elapsed,
    elapsedFormatted: `${eMin}:${eSec}`,
  };
}

const LIVE_SOCKET_PATH_RE = /^\/data\/ev\/charging\/([^/]+)\/socket$/;

export class EvLiveChargingWsManager {
  constructor(deps = {}) {
    this.logger = deps.logger || console;
    this.models = deps.models || createAppModels(this.logger);
    this.emitter = deps.liveSessionEmitter || liveSessionEmitter;
    this.activeConnections = new Map();
    this.wss = new WebSocketServer({ noServer: true });

    this._onEmitterUpdate = async (payload) => {
      try {
        const sid = String(payload?.sessionId || '');
        const clients = this.activeConnections.get(sid);
        if (!clients || clients.size === 0) return;

        const booking = await this.models.Booking.findByPk(sid);
        if (!booking || !booking.userId || booking.status !== 'active') return;
        const station = booking.stationId ? await this.models.Station.findByPk(booking.stationId).catch(() => null) : null;
        const metrics = calculateSessionMetrics(booking, station);
        const livePayload = formatLiveTelemetryPayload(booking, metrics);
        const rawJson = JSON.stringify(livePayload);
        for (const ws of clients) {
          if (ws.readyState === 1) ws.send(rawJson);
        }
      } catch (err) {
        this.logger.error?.('[EV Live WS] Error broadcasting telemetry:', err);
      }
    };
    this.emitter.on('session_update', this._onEmitterUpdate);
  }

  matchPath(urlPath) {
    const clean = String(urlPath || '').split('?')[0];
    const m = clean.match(LIVE_SOCKET_PATH_RE);
    return m ? decodeURIComponent(m[1]) : null;
  }

  _extractUserId(req, urlObj) {
    const queryToken = urlObj?.searchParams?.get('token');
    const rawHeader = String(req?.headers?.authorization || req?.headers?.Authorization || '');
    const bearer = rawHeader.toLowerCase().startsWith('bearer ') ? rawHeader.slice(7).trim() : null;
    const token = queryToken || bearer;
    if (!token) return null;
    try {
      const decoded = verifyJwtToken(token);
      return decoded?.sub || decoded?.id || decoded?.userId || null;
    } catch {
      return null;
    }
  }

  handleUpgrade(req, socket, head) {
    const urlObj = new URL(req.url || '/', 'http://localhost');
    const bookingId = this.matchPath(urlObj.pathname);
    if (!bookingId) return false;

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this._onConnection(ws, req, bookingId, urlObj);
    });
    return true;
  }

  _onConnection(ws, req, bookingId, urlObj) {
    let clients = this.activeConnections.get(bookingId);
    if (!clients) {
      clients = new Set();
      this.activeConnections.set(bookingId, clients);
    }
    clients.add(ws);

    const requestUserId = this._extractUserId(req, urlObj);

    const fetchSnapshot = async () => {
      const booking = await this.models.Booking.findByPk(bookingId);
      if (!booking) {
        ws.close(1008, 'Booking not found');
        throw new Error('Booking not found');
      }
      if (!requestUserId) {
        ws.close(1008, 'Authentication required');
        throw new Error('Authentication required');
      }
      if (booking.userId && String(booking.userId) !== String(requestUserId)) {
        ws.close(1008, 'Not authorized');
        throw new Error('You are not authorized to view this charging session');
      }
      const station = booking.stationId ? await this.models.Station.findByPk(booking.stationId).catch(() => null) : null;
      const metrics = calculateSessionMetrics(booking, station);
      return formatLiveTelemetryPayload(booking, metrics);
    };

    const interval = setInterval(() => {
      fetchSnapshot()
        .then((data) => {
          if (ws.readyState === 1) ws.send(JSON.stringify(data));
          if (data && ['COMPLETED', 'CANCELLED'].includes(String(data.chargingStatus).toUpperCase())) {
            clearInterval(interval);
          }
        })
        .catch(() => {});
    }, 5000);
    if (typeof interval.unref === 'function') interval.unref();

    fetchSnapshot()
      .then((data) => {
        if (ws.readyState === 1) ws.send(JSON.stringify(data));
        if (data && ['COMPLETED', 'CANCELLED'].includes(String(data.chargingStatus).toUpperCase())) {
          clearInterval(interval);
        }
      })
      .catch((err) => {
        if (ws.readyState === 1) ws.send(JSON.stringify({ error: err.message }));
      });

    ws.on('close', () => {
      clearInterval(interval);
      clients.delete(ws);
      if (clients.size === 0) {
        this.activeConnections.delete(bookingId);
      }
    });

    ws.on('error', (err) => {
      this.logger.error?.('[EV Live WS] Socket error:', err?.message || err);
    });
  }

  async shutdown() {
    this.emitter.off('session_update', this._onEmitterUpdate);
    for (const clients of this.activeConnections.values()) {
      for (const ws of clients) {
        try {
          ws.close(1001, 'Server shutting down');
        } catch {
          // ignore
        }
      }
    }
    this.activeConnections.clear();
    await new Promise((resolve) => this.wss.close(() => resolve()));
  }
}
