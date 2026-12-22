import fs from 'node:fs';
import path from 'node:path';
import { getBrandConfig } from '../../common/config/brandConfig.js';
import { Op, queryAll, queryOne } from '../../common/db/index.js';
import { createAppModels } from '../../common/models/index.js';
import {
  CITY_COORDS,
  DEFAULT_AVG_SPEED_KMPH,
  DEFAULT_CONSUMPTION_KWH_PER_KM,
  DEFAULT_CORRIDOR_KM,
  DEFAULT_DETOUR_FACTOR,
  DEFAULT_RANGE_KM,
  DEFAULT_RESERVE_PERCENT,
  FAST_CHARGE_MIN_KW,
  KNOWN_CORRIDORS,
  STATE_CITY_MAP,
} from '../reference/referenceData.js';
import { ReverseGeocoder } from './ReverseGeocoder.js';
import { selectStationsPage } from './stationsV1.js';
import { GlobalResponse } from '../../common/utils/validation.js';

export const OCCUPYING_STATUSES = ['active', 'charging', 'Charging', 'in_progress', 'in-progress', 'ongoing', 'starting', 'stopping', 'confirmed', 'upcoming'];
export const LIVE_SESSION_STATUSES = ['active', 'charging', 'Charging', 'in_progress', 'in-progress', 'ongoing', 'starting', 'stopping'];

const __chargerMapCache = new WeakMap();
let __csMapCache = null;

export class EvStationError extends Error {
  constructor(message, statusCode = 400, code = 'EV_STATION_ERROR') {
    super(message);
    this.name = 'EvStationError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function distanceToRouteSegmentKm(p, a, b) {
  const R = 6371;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const lat0 = toRad((a.lat + b.lat) / 2);
  const project = (pt) => ({
    x: toRad(pt.lng) * Math.cos(lat0) * R,
    y: toRad(pt.lat) * R,
  });
  const A = project(a);
  const B = project(b);
  const P = project(p);
  const abx = B.x - A.x;
  const aby = B.y - A.y;
  const lenSq = abx * abx + aby * aby;
  let t = lenSq === 0 ? 0 : ((P.x - A.x) * abx + (P.y - A.y) * aby) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const cx = A.x + t * abx;
  const cy = A.y + t * aby;
  const dx = P.x - cx;
  const dy = P.y - cy;
  return { distanceKm: Math.sqrt(dx * dx + dy * dy), progress: t };
}

export function parseBoolFlag(v) {
  return v === true || v === 'true' || v === '1' || v === 1;
}

export function formatTripDuration(mins) {
  const total = Math.max(0, Math.round(mins));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h <= 0) return `${m} min`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m} min`;
}

export function extractString(value) {
  if (!value) return '';
  if (Array.isArray(value)) return value.length > 0 ? extractString(value[0]) : '';
  if (typeof value === 'object') {
    if (value.plugType) return String(value.plugType);
    if (value.type) return String(value.type);
    if (value.connectorType) return String(value.connectorType);
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.length > 0 ? extractString(parsed[0]) : '';
      if (typeof parsed === 'string') return parsed;
      if (parsed && typeof parsed === 'object') {
        if (parsed.plugType) return String(parsed.plugType);
        if (parsed.type) return String(parsed.type);
        if (parsed.connectorType) return String(parsed.connectorType);
      }
    } catch {
      // ignore
    }
    return value;
  }
  return String(value);
}

export function splitConnectors(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.map((v) => extractString(v)).filter(Boolean);
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map((v) => extractString(v)).filter(Boolean);
      if (typeof parsed === 'string') return parsed.split(',').map((s) => s.trim()).filter(Boolean);
    } catch {
      // ignore
    }
    return value.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return [extractString(value)].filter(Boolean);
}

export function resolveImageUrl(rawImage, req = null) {
  const DEFAULT_IMAGE = 'https://images.unsplash.com/photo-1593941707882-a5bba14938c7?auto=format&fit=crop&w=600&q=80';
  if (!rawImage || typeof rawImage !== 'string' || !rawImage.trim() || rawImage.trim() === 'null') {
    return DEFAULT_IMAGE;
  }
  let img = rawImage.trim();
  if (img.startsWith('//')) return `https:${img}`;
  if (img.startsWith('http://') || img.startsWith('https://') || img.startsWith('data:')) {
    const publicBase = getBrandConfig().publicApiUrl.replace(/\/+$/, '');
    if (img.startsWith('http://dev-api.jakharspowerpoint.com')) {
      img = img.replace('http://dev-api.jakharspowerpoint.com', publicBase);
    } else if (img.startsWith('http://api.jakharspowerpoint.com')) {
      img = img.replace('http://api.jakharspowerpoint.com', publicBase);
    }
    return img;
  }

  let clean = img.replace(/\\/g, '/');
  if (clean.startsWith('/')) clean = clean.substring(1);

  if (clean.startsWith('uploads/')) {
    try {
      const candidatePaths = [
        path.resolve(process.cwd(), clean),
        path.resolve(process.cwd(), 'apps', 'Server', clean),
        path.resolve(process.cwd(), '..', clean),
        path.resolve(process.cwd(), '..', 'Server', clean),
      ];
      const exists = candidatePaths.some((p) => fs.existsSync(p));
      if (!exists) {
        const uploadDirExists = candidatePaths.some((p) => {
          const upDir = path.dirname(path.dirname(p));
          return fs.existsSync(upDir) && (path.basename(upDir) === 'uploads' || path.basename(path.dirname(p)) === 'uploads');
        });
        if (uploadDirExists) return DEFAULT_IMAGE;
      }
    } catch {
      // ignore
    }
  }

  let baseUrl = process.env.BACKEND_URL || process.env.PUBLIC_API_URL;
  if (!baseUrl) {
    if (req?.headers?.host) {
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      const isLocal = host.includes('localhost') || host.includes('127.0.0.1') || /^\d+\.\d+\.\d+\.\d+/.test(host);
      const proto = req.headers['x-forwarded-proto'] || req.protocol || (isLocal ? 'http' : 'https');
      baseUrl = `${proto}://${host}/`;
    } else {
      baseUrl = `${getBrandConfig().publicApiUrl.replace(/\/+$/, '')}/`;
    }
  }
  if (!baseUrl.endsWith('/')) baseUrl += '/';
  return `${baseUrl}${clean}`;
}

export function isChargerActuallyOnline(charger, csMap = null) {
  if (!charger) return false;
  const st = String(charger.status || '').toLowerCase().trim();
  if (['offline', 'faulted', 'faulty', 'maintenance', 'disabled', 'inactive', 'deleted', 'unavailable', 'power cut', 'down'].includes(st)) {
    return false;
  }

  const effectiveCsMap = csMap || __csMapCache?.map;
  const chId = String(charger.ocppId || charger.id || '').trim();
  const cs = effectiveCsMap
    ? (effectiveCsMap.get(chId) || effectiveCsMap.get(String(charger.id).trim()) || effectiveCsMap.get(String(charger.ocppId).trim()))
    : undefined;

  const now = Date.now();
  const FIFTEEN_MINS_MS = 15 * 60 * 1000;

  if (cs) {
    if (cs.isOnline === false) return false;
    const lastMsg = cs.latestOcppMessageTimestamp ? new Date(cs.latestOcppMessageTimestamp).getTime() : 0;
    if (lastMsg > 0) {
      if (now - lastMsg > FIFTEEN_MINS_MS) return false;
    } else {
      const created = cs.createdAt ? new Date(cs.createdAt).getTime() : 0;
      if (created > 0 && now - created > FIFTEEN_MINS_MS) return false;
    }
  } else {
    const lastAct = charger.lastHeartbeat || charger.lastActivity || charger.updatedAt;
    const actTime = lastAct ? new Date(lastAct).getTime() : 0;
    if (actTime > 0 && now - actTime > FIFTEEN_MINS_MS) return false;
  }

  return st === 'online' || st === 'active' || st === 'available';
}

export function invalidateChargingStationsMapCache() {
  __csMapCache = null;
}

export async function getChargingStationsMap() {
  const now = Date.now();
  if (__csMapCache && __csMapCache.expiry > now) {
    return __csMapCache.map;
  }
  const map = new Map();
  try {
    const list = await queryAll(
      `SELECT "id", "ocppConnectionName", "isOnline", "latestOcppMessageTimestamp", "createdAt", "updatedAt" FROM "ChargingStations"`,
    );
    for (const row of list) {
      if (row.ocppConnectionName) {
        map.set(String(row.ocppConnectionName).trim(), row);
      }
    }
  } catch {
    // ignore
  }
  __csMapCache = { map, expiry: now + 2000 };
  return map;
}

export function isStationFast(card) {
  return !!card.isFastCharging || (Number(card.maxPower) || 0) >= FAST_CHARGE_MIN_KW;
}

export function geocodeCity(queryText) {
  const q = String(queryText || '').trim().toLowerCase();
  if (!q) return null;
  let best = null;
  for (const c of CITY_COORDS) {
    const names = [c.city.toLowerCase(), ...(c.aliases || [])];
    if (names.some((n) => n === q)) return { city: c.city, state: c.state, lat: c.lat, lng: c.lng };
    if (!best && names.some((n) => q.includes(n) || n.includes(q))) best = c;
  }
  return best ? { city: best.city, state: best.state, lat: best.lat, lng: best.lng } : null;
}

export function searchGazetteer(queryText, limit = 8) {
  const q = String(queryText || '').trim().toLowerCase();
  if (!q) return [];
  const out = [];
  for (const c of CITY_COORDS) {
    const names = [c.city.toLowerCase(), ...(c.aliases || [])];
    const stateMatch = c.state.toLowerCase().includes(q);
    if (names.some((n) => n.includes(q)) || stateMatch) {
      out.push({
        type: 'city',
        label: `${c.city}, ${c.state}`,
        city: c.city,
        state: c.state,
        lat: c.lat,
        lng: c.lng,
      });
    }
    if (out.length >= limit) break;
  }
  return out;
}

export function corridorLabel(originCity, destCity) {
  if (originCity && destCity) {
    const name = KNOWN_CORRIDORS[`${originCity}|${destCity}`] || KNOWN_CORRIDORS[`${destCity}|${originCity}`];
    if (name) return `Via ${name}`;
  }
  if (destCity) return `Fastest route to ${destCity}`;
  return 'Fastest available route';
}

export function buildRatingDistribution(ratings = []) {
  const buckets = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const r of ratings) {
    const star = Math.round(r.rating || 0);
    if (star >= 1 && star <= 5) buckets[star] += 1;
  }
  const total = ratings.length || 0;
  return [5, 4, 3, 2, 1].map((star) => ({
    star,
    count: buckets[star],
    percent: total ? Math.round((buckets[star] / total) * 100) : 0,
  }));
}

export function calculateSessionMetrics(booking, station = null) {
  const totalPaidAmount = Number(booking.limitAmount ?? booking.amountReserved ?? booking.amount ?? 0);
  const ratePerKwh = Number(booking.ratePerKwh || station?.pricePerUnit || 18.0) || 18.0;
  const sessionCharge = Number(booking.sessionCharge || 0);
  const convenienceFee = Number(booking.convenienceFee || 0);
  const gstPercent = booking.gstPercent !== undefined ? Number(booking.gstPercent) : 0;
  const amountWithoutGST = totalPaidAmount > 0 ? totalPaidAmount / (1 + gstPercent / 100) : 0;
  const energyBudget = Math.max(0, amountWithoutGST - sessionCharge - convenienceFee);

  const livePowerKw = Number(booking.currentPower || 0);
  const stationMaxPower = Number(station?.maxPower || 0);
  let staticPowerKw = Number(booking.power || station?.maxPower || 30.0) || 30.0;
  if (stationMaxPower > 0 && staticPowerKw > stationMaxPower) staticPowerKw = stationMaxPower;

  const statusLower = String(booking.status || '').toLowerCase();
  const isSessionActive = !['completed', 'cancelled', 'failed', 'rejected', 'expired'].includes(statusLower) &&
    (booking.isLive || ['active', 'charging', 'in_progress', 'ongoing', 'started'].includes(statusLower));
  const powerRatingKw = (isSessionActive && livePowerKw > 0) ? livePowerKw : staticPowerKw;

  const unitsConsumed = Number(booking.energy || 0);
  const unitsEntitled = booking.limitKwh && booking.limitKwh > 0
    ? Number(booking.limitKwh)
    : (energyBudget > 0 ? energyBudget / ratePerKwh : 0);
  const unitsRemaining = Math.max(0, unitsEntitled - unitsConsumed);

  let timeRemainingMin = 0;
  if (unitsEntitled > 0 && powerRatingKw > 0) {
    timeRemainingMin = Math.round((unitsRemaining / powerRatingKw) * 60);
  } else if (booking.estimatedStayMinutes && booking.estimatedStayMinutes > 0) {
    const elapsedMins = booking.startTime ? Math.floor((Date.now() - new Date(booking.startTime).getTime()) / 60000) : 0;
    timeRemainingMin = Math.max(0, booking.estimatedStayMinutes - elapsedMins);
  } else if (Number(booking.chargePercent) > 0) {
    const remainingEnergy = 40 * ((100 - Number(booking.chargePercent)) / 100);
    timeRemainingMin = powerRatingKw > 0 ? Math.round((remainingEnergy / powerRatingKw) * 60) : 0;
  }

  const baseCost = unitsConsumed * ratePerKwh + sessionCharge + convenienceFee;
  const currentAmount = baseCost + baseCost * (gstPercent / 100);
  const costConsumedSoFar = Number(currentAmount.toFixed(2));
  const calculatedPercent = unitsEntitled > 0 ? Math.min(100, Math.round((unitsConsumed / unitsEntitled) * 100)) : 0;
  const initial = Number(booking.initialBattery) || 0;

  let percentComplete = 0;
  if (unitsEntitled > 0) {
    percentComplete = calculatedPercent;
  } else if (initial > 0) {
    percentComplete = Math.min(100, Math.round(initial + (unitsConsumed > 0 ? (unitsConsumed / 40) * 100 : 0)));
  } else if (booking.estimatedStayMinutes && booking.startTime) {
    const elapsedMins = Math.floor((Date.now() - new Date(booking.startTime).getTime()) / 60000);
    percentComplete = Math.min(100, Math.round((elapsedMins / booking.estimatedStayMinutes) * 100));
  } else {
    percentComplete = Math.min(100, Math.round(unitsConsumed > 0 ? (unitsConsumed / 40) * 100 : 0));
  }

  const isCompleted = booking.status === 'completed' || booking.status === 'stopped' || booking.status === 'Cancelled';
  if (!isCompleted) {
    if ((totalPaidAmount > 0 && costConsumedSoFar < totalPaidAmount) || (unitsEntitled > 0 && unitsConsumed < unitsEntitled)) {
      percentComplete = Math.min(99, percentComplete);
    }
  } else {
    percentComplete = 100;
  }

  let elapsedSecs = 0;
  let elapsedMins = 0;
  if (booking.startTime && (booking.status === 'active' || booking.isLive || booking.status === 'completed')) {
    const startMs = new Date(booking.startTime).getTime();
    const endMs = (booking.status === 'completed' && booking.endTime) ? new Date(booking.endTime).getTime() : Date.now();
    const diffMs = Math.max(0, endMs - startMs);
    elapsedSecs = Math.floor(diffMs / 1000);
    elapsedMins = Math.floor(diffMs / 60000);
  } else if (booking.durationMinutes) {
    elapsedMins = booking.durationMinutes;
    elapsedSecs = booking.durationMinutes * 60;
  }

  const hours = Math.floor(elapsedSecs / 3600);
  const mins = Math.floor((elapsedSecs % 3600) / 60);
  const secs = elapsedSecs % 60;
  const chargingTimeFormatted = hours > 0
    ? `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
    : `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  return {
    totalPaidAmount,
    amountPaid: totalPaidAmount,
    ratePerKwh,
    powerRatingKw,
    unitsConsumed,
    unitsEntitled: Number(unitsEntitled.toFixed(2)),
    energyBudget: Number(unitsEntitled.toFixed(2)),
    unitsRemaining: Number(unitsRemaining.toFixed(2)),
    timeRemainingMin,
    costConsumedSoFar,
    percentComplete,
    elapsedSecs,
    elapsedMins,
    chargingTimeSecs: elapsedSecs,
    chargingTimeMins: elapsedMins,
    durationMins: elapsedMins,
    durationSecs: elapsedSecs,
    chargingTimeFormatted,
  };
}

export function buildStationConnectors(
  chargers = [],
  station = null,
  connectorRecords = [],
  activeBookings = [],
  ocppConnectors = [],
  csMap = null,
) {
  const s = station || {};
  const getActiveBooking = (connectorId, chargerId, connNumber, isSingleConnectorCharger = true) =>
    activeBookings.find((b) => {
      if (chargerId && b.chargerId && String(b.chargerId) !== String(chargerId)) return false;
      if (b.connectorId != null && b.connectorId !== '') {
        const bkConnStr = String(b.connectorId);
        return (connectorId && bkConnStr === String(connectorId)) || (connNumber != null && bkConnStr === String(connNumber));
      }
      if (!isSingleConnectorCharger) return false;
      return chargerId && b.chargerId && String(b.chargerId) === String(chargerId);
    }) || null;

  if (connectorRecords && connectorRecords.length > 0) {
    const chargerConnCounter = new Map();
    const totalConnectorsPerCharger = new Map();
    for (const cr of connectorRecords) {
      totalConnectorsPerCharger.set(cr.chargerId, (totalConnectorsPerCharger.get(cr.chargerId) || 0) + 1);
    }

    return connectorRecords.map((c) => {
      const chRow = chargers.find((ch) => ch.id === c.chargerId || ch.ocppId === c.chargerId) || {};
      const currentCount = chargerConnCounter.get(c.chargerId) || 0;
      const connIndex = currentCount;
      const connNumber = currentCount + 1;
      chargerConnCounter.set(c.chargerId, connNumber);

      const ocppConnsForCharger = ocppConnectors
        .filter(
          (oc) =>
            (oc.ocppConnectionName === c.chargerId ||
              (chRow.id && oc.ocppConnectionName === chRow.id) ||
              (chRow.ocppId && oc.ocppConnectionName === chRow.ocppId)) &&
            (oc.connectorId === undefined || Number(oc.connectorId) > 0),
        )
        .sort((a, b) => (Number(a.connectorId) || 0) - (Number(b.connectorId) || 0));

      let actualConnectorId = connNumber;
      if (ocppConnsForCharger.length > connIndex) {
        actualConnectorId = ocppConnsForCharger[connIndex].connectorId;
      }

      const type = extractString(c.connectorType) || 'Connector';
      const isAc = /ac|type ?2/i.test(type) || String(chRow.type || '').toUpperCase() === 'AC';
      const chPrice = Number(chRow.pricePerUnit);
      const stPrice = Number(s.pricePerUnit);
      const stDcPrice = Number(s.priceDC);
      const stAcPrice = Number(s.priceAC);

      let pricePerKwh = 18.0;
      if (stPrice > 0) pricePerKwh = stPrice;
      else if (chPrice > 0) pricePerKwh = chPrice;
      else if (isAc) pricePerKwh = stAcPrice > 0 ? stAcPrice : 12.0;
      else pricePerKwh = stDcPrice > 0 ? stDcPrice : 18.0;

      const maxPower = chRow.power || 0;
      const matchedBooking = getActiveBooking(
        c.id,
        c.chargerId,
        actualConnectorId,
        (totalConnectorsPerCharger.get(c.chargerId) || 1) <= 1,
      );

      const liveOcppStatus = ocppConnsForCharger.length > connIndex && ocppConnsForCharger[connIndex].status
        ? ocppConnsForCharger[connIndex].status
        : null;
      const liveLowerStatus = liveOcppStatus ? String(liveOcppStatus).toLowerCase() : '';
      const isLiveHardwareActive = ['preparing', 'charging', 'suspendedevse', 'suspendedev'].includes(liveLowerStatus);

      const chIsOnline = isLiveHardwareActive || isChargerActuallyOnline(chRow, csMap);
      let hardwareStatus = liveOcppStatus || (!chIsOnline ? 'Offline' : (c.status === 'active' ? 'Available' : 'Unavailable'));
      if (chIsOnline && liveOcppStatus) hardwareStatus = liveOcppStatus;

      const lowerStatus = hardwareStatus.toLowerCase();
      let isAvailable = chIsOnline && ['available', 'preparing', 'connected'].includes(lowerStatus);

      let effectiveBooking = matchedBooking;
      if (!effectiveBooking && chIsOnline && ['charging', 'suspendedevse', 'suspendedev'].includes(lowerStatus)) {
        effectiveBooking = activeBookings.find((b) => {
          const matchesCharger = !b.chargerId || b.chargerId === c.chargerId || b.chargerId === chRow.id || b.chargerId === chRow.ocppId;
          const isLive = b.isLive === true || LIVE_SESSION_STATUSES.includes(b.status);
          if (!matchesCharger || !isLive) return false;
          if (b.connectorId != null && b.connectorId !== '') {
            const bConn = String(b.connectorId);
            return bConn === String(actualConnectorId) || bConn === String(connNumber) || bConn === String(c.id);
          }
          return (totalConnectorsPerCharger.get(c.chargerId) || 1) <= 1;
        });
      }

      const isLiveSession = effectiveBooking
        ? (LIVE_SESSION_STATUSES.includes(effectiveBooking.status) || effectiveBooking.isLive === true)
        : false;
      const bookingStatus = effectiveBooking ? (isLiveSession ? 'charging' : 'booked') : null;
      if (bookingStatus || lowerStatus === 'charging') isAvailable = false;

      let isCharging = false;
      let chargePercent = null;
      let chargePercentLabel = null;
      let sessionPowerKw = null;
      let timeRemainingMins = null;

      if (chIsOnline && (isLiveSession || lowerStatus === 'charging') && effectiveBooking) {
        const metrics = calculateSessionMetrics(effectiveBooking, s);
        isCharging = true;
        chargePercent = metrics.percentComplete;
        chargePercentLabel = `${metrics.percentComplete}%`;
        sessionPowerKw = metrics.powerRatingKw || null;
        timeRemainingMins = metrics.timeRemainingMin || null;
      }

      const chRawStatus = String(chRow.status || '').toLowerCase().trim();
      let currentStatus = hardwareStatus;
      let availabilityLabel = hardwareStatus
        ? hardwareStatus.charAt(0).toUpperCase() + hardwareStatus.slice(1).toLowerCase()
        : 'Offline';
      if (availabilityLabel === 'Preparing') availabilityLabel = 'Connected';
      if (availabilityLabel === 'Faulted') availabilityLabel = 'Unavailable';

      if (isLiveSession || isCharging || lowerStatus === 'charging') {
        currentStatus = 'Charging';
        availabilityLabel = 'In Use';
      } else if (bookingStatus === 'booked') {
        currentStatus = 'Booked';
        availabilityLabel = 'Booked';
      }

      if (chRawStatus === 'maintenance') {
        currentStatus = 'Maintenance';
        availabilityLabel = 'Maintenance';
        isAvailable = false;
        isCharging = false;
        chargePercent = null;
        chargePercentLabel = null;
        sessionPowerKw = null;
        timeRemainingMins = null;
      } else if (['faulted', 'faulty'].includes(chRawStatus) || ['faulted', 'faulty'].includes(lowerStatus)) {
        currentStatus = 'Faulted';
        availabilityLabel = 'Faulted';
        isAvailable = false;
        isCharging = false;
        chargePercent = null;
        chargePercentLabel = null;
        sessionPowerKw = null;
        timeRemainingMins = null;
      } else if (!chIsOnline) {
        currentStatus = 'Offline';
        availabilityLabel = 'Offline';
        isAvailable = false;
        isCharging = false;
        chargePercent = null;
        chargePercentLabel = null;
        sessionPowerKw = null;
        timeRemainingMins = null;
      }

      return {
        id: c.id,
        connectorId: actualConnectorId,
        chargerId: c.chargerId,
        type,
        label: /charging|connector|ac|type/i.test(type) ? type : `${type} Connector`,
        powerLabel: maxPower ? `Up to ${maxPower} kW` : null,
        maxPower,
        pricePerKwh,
        priceLabel: `₹${Number(pricePerKwh).toFixed(2)}/kWh`,
        status: currentStatus,
        available: isAvailable,
        availabilityLabel,
        totalSlots: 1,
        availableSlots: isAvailable ? 1 : 0,
        isCharging,
        chargePercent,
        chargePercentLabel,
        sessionPowerKw,
        timeRemainingMins,
      };
    });
  }

  const groups = new Map();
  for (const c of chargers) {
    const key = extractString(c.connectorType) || c.type || 'Connector';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }

  const out = [];
  for (const [type, rows] of groups) {
    const maxPower = rows.reduce((m, r) => Math.max(m, r.power || 0), 0);
    const totalSlots = rows.reduce((t, r) => t + (r.totalSlots ?? 1), 0);
    const availableSlots = rows.reduce(
      (t, r) => t + (isChargerActuallyOnline(r, csMap) ? (r.availableSlots ?? 1) : 0),
      0,
    );
    const isAc = /ac|type ?2/i.test(type) || rows.some((r) => String(r.type || '').toUpperCase() === 'AC');
    const chPrice = Number(rows.find((r) => Number(r.pricePerUnit) > 0)?.pricePerUnit);
    const stPrice = Number(s.pricePerUnit);
    const stDcPrice = Number(s.priceDC);
    const stAcPrice = Number(s.priceAC);

    let pricePerKwh = 18.0;
    if (stPrice > 0) pricePerKwh = stPrice;
    else if (chPrice > 0) pricePerKwh = chPrice;
    else if (isAc) pricePerKwh = stAcPrice > 0 ? stAcPrice : 12.0;
    else pricePerKwh = stDcPrice > 0 ? stDcPrice : 18.0;

    out.push({
      type,
      label: /charging|connector|ac|type/i.test(type) ? type : `${type} Connector`,
      powerLabel: maxPower ? `Up to ${maxPower} kW` : null,
      maxPower,
      pricePerKwh,
      priceLabel: `₹${Number(pricePerKwh).toFixed(2)}/kWh`,
      totalSlots,
      availableSlots,
      available: availableSlots > 0,
      availabilityLabel:
        availableSlots <= 0 ? 'Full' : totalSlots > availableSlots ? `${availableSlots}/${totalSlots} Available` : `${availableSlots} Available`,
    });
  }
  return out;
}

export function toStationCard(
  s,
  chargers = [],
  origin = undefined,
  allConnectorTypes = [],
  req = null,
  csMap = null,
  activeBookings = [],
  allOcppConnectors = [],
) {
  let chargerMap = __chargerMapCache.get(chargers);
  if (!chargerMap) {
    chargerMap = new Map();
    for (const c of chargers) {
      if (c.stationId) {
        if (!chargerMap.has(c.stationId)) chargerMap.set(c.stationId, []);
        chargerMap.get(c.stationId).push(c);
      }
    }
    __chargerMapCache.set(chargers, chargerMap);
  }

  const stationChargers = chargerMap.get(s.id) || [];
  const stationConnectors = (allConnectorTypes || []).filter((ct) => String(ct.stationId) === String(s.id));
  const stationOcppConnectors = (allOcppConnectors || []).filter((oc) => {
    const ocppName = String(oc.ocppConnectionName || '').trim();
    return stationChargers.some((ch) => String(ch.id).trim() === ocppName || (ch.ocppId && String(ch.ocppId).trim() === ocppName));
  });

  const builtConnectors = buildStationConnectors(
    stationChargers,
    s,
    stationConnectors,
    activeBookings || [],
    stationOcppConnectors,
    csMap,
  );

  const totalChargers = stationChargers.length || s.totalChargers || 0;
  const availableChargers = stationChargers.filter((ch) => {
    if (!isChargerActuallyOnline(ch, csMap)) return false;
    const chConns = builtConnectors.filter((c) => c.chargerId === ch.id || c.chargerId === ch.chargerId);
    return chConns.length > 0 ? chConns.some((c) => c.available ?? c.isAvailable ?? true) : true;
  }).length;

  const maxPower = s.maxPower || stationChargers.reduce((max, c) => Math.max(max, c.power || 0), 0);

  let connectors = [];
  if (builtConnectors.length > 0) {
    connectors = Array.from(new Set(builtConnectors.map((c) => extractString(c.type)).filter(Boolean)));
  }
  if (connectors.length === 0 && stationConnectors.length > 0) {
    connectors = Array.from(new Set(stationConnectors.map((ct) => extractString(ct.connectorType)).filter(Boolean)));
  }
  if (connectors.length === 0) connectors = splitConnectors(s.connectorTypes);
  if (connectors.length === 0) {
    connectors = Array.from(new Set(stationChargers.map((c) => extractString(c.connectorType)).filter(Boolean)));
  }

  let totalConnectors = 0;
  let availableConnectors = 0;
  if (builtConnectors.length > 0) {
    totalConnectors = builtConnectors.reduce((t, c) => t + (c.totalSlots || 0), 0);
    availableConnectors = builtConnectors.reduce((t, c) => t + (c.availableSlots != null ? c.availableSlots : (c.available ? 1 : 0)), 0);
  }
  if (totalConnectors === 0) {
    totalConnectors = stationConnectors.length > 0 ? stationConnectors.length : (s.totalSlots || totalChargers || 0);
    availableConnectors = stationConnectors.length > 0 ? availableChargers : (s.availableSlots ?? (availableChargers > 0 ? availableChargers : 0));
  }

  let distanceKm = null;
  if (origin?.lat != null && origin?.lng != null && s.lat != null && s.lng != null) {
    distanceKm = Math.round(haversineKm(origin.lat, origin.lng, s.lat, s.lng) * 100) / 100;
  }

  let hasDC = !!s.isFastCharging;
  let computedType = s.type;
  for (const c of stationChargers) {
    const t = String(c.type || '').toUpperCase();
    const ct = String(c.connectorType || '').toUpperCase();
    if (t === 'DC' || t.includes('DC') || ct.includes('CCS') || ct.includes('CHADEMO') || ct.includes('GB/T')) {
      hasDC = true;
      computedType = 'DC Fast';
    }
  }
  if (!computedType) computedType = hasDC ? 'DC Fast' : 'AC Standard';

  const effPrice = Number(s.pricePerUnit) > 0 ? Number(s.pricePerUnit) : (Number(s.priceDC) > 0 ? Number(s.priceDC) : 18);

  return {
    type: computedType,
    id: s.id,
    name: s.name,
    address: s.address,
    city: s.city,
    state: s.state,
    pincode: s.pincode,
    fullAddress: [s.address, s.city, s.pincode].filter(Boolean).join(', '),
    lat: s.lat,
    lng: s.lng,
    getDirectionUrl: s.lat != null && s.lng != null ? `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}` : null,
    image: resolveImageUrl(s.image, req),
    rating: s.rating || 0,
    reviewCount: s.reviewCount || 0,
    pricePerUnit: effPrice,
    currency: s.currency || 'INR',
    priceLabel: `${(s.currency || 'INR') === 'INR' ? '₹' : ''}${effPrice.toFixed(2)}/Unit`,
    maxPower,
    powerLabel: maxPower ? `${maxPower} kW` : null,
    connectorTypes: connectors,
    isFastCharging: hasDC,
    availableChargers,
    totalChargers,
    availableConnectors,
    totalConnectors,
    connectorAvailabilityLabel: `${availableConnectors}/${totalConnectors} Guns Available`,
    availabilityLabel: `${availableConnectors}/${totalConnectors} Available`,
    isAvailable: availableConnectors > 0,
    distanceKm,
    distanceLabel: distanceKm != null ? `${distanceKm} km` : null,
    status: s.status,
  };
}

export class EvStationService {
  constructor(deps = {}) {
    this.models = deps.models || createAppModels(deps.logger || console);
    this.cache = deps.cache || null;
    this.fetchFn = deps.fetch || fetch;
    this.geocoder = deps.geocoder || new ReverseGeocoder({
      apiKey: () => process.env.GOOGLE_MAPS_API_KEY || process.env.GOOGLE_API_KEY,
      cache: () => this.cache,
      fetchFn: this.fetchFn,
    });
    this.logger = deps.logger || console;
  }

  async _loadApprovedStations() {
    return this.models.Station.findAll({
      where: { status: { [Op.in]: ['approved', 'Approved', 'live', 'Live', 'active', 'Active'] } },
    }).catch(() => []);
  }

  async getNearbyStations(q = {}, req = null) {
    let lat = q.lat !== undefined && q.lat !== '' ? Number(q.lat) : undefined;
    let lng = q.lng !== undefined && q.lng !== '' ? Number(q.lng) : undefined;

    if ((lat === undefined || lng === undefined || Number.isNaN(lat) || Number.isNaN(lng)) && q.userId) {
      const user = await this.models.User.findByPk(q.userId).catch(() => null);
      if (user) {
        lat = user.latitude;
        lng = user.longitude;
      }
    }

    if (lat === undefined || lng === undefined || Number.isNaN(lat) || Number.isNaN(lng)) {
      throw new EvStationError('lat and lng are required (or pass a userId that has a saved location)', 400);
    }
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      throw new EvStationError('lat must be between -90 and 90 and lng between -180 and 180', 400);
    }

    const radiusKm = q.radius !== undefined && q.radius !== '' ? Number(q.radius) : 50;
    const limit = q.limit !== undefined && q.limit !== '' ? Number(q.limit) : undefined;
    const fastChargingOnly = parseBoolFlag(q.fastCharging);
    const availableOnly = parseBoolFlag(q.availableOnly);
    const connectorType = q.connectorType ? String(q.connectorType).toLowerCase() : undefined;

    const [stations, chargers, allConnectorTypes, csMap, allOcppConnectors] = await Promise.all([
      this._loadApprovedStations(),
      this.models.Charger.findAll().catch(() => []),
      this.models.ConnectorType.findAll().catch(() => []),
      getChargingStationsMap(),
      queryAll(`SELECT "id", "ocppConnectionName", "connectorId", "status", "errorCode" FROM "Connectors"`).catch(() => []),
    ]);

    let results = stations
      .map((s) => toStationCard(s, chargers, { lat, lng }, allConnectorTypes, req, csMap, undefined, allOcppConnectors))
      .filter((s) => s.distanceKm !== null);

    if (fastChargingOnly) results = results.filter((s) => isStationFast(s));
    if (availableOnly) results = results.filter((s) => s.availableChargers > 0);
    if (connectorType) {
      results = results.filter((s) => (s.connectorTypes || []).some((c) => c.toLowerCase().includes(connectorType)));
    }
    if (!Number.isNaN(radiusKm)) results = results.filter((s) => s.distanceKm <= radiusKm);
    results.sort((a, b) => a.distanceKm - b.distanceKm);
    if (limit !== undefined && !Number.isNaN(limit) && limit > 0) results = results.slice(0, limit);

    return {
      origin: { lat, lng },
      filters: { fastCharging: fastChargingOnly, availableOnly, connectorType: connectorType ?? null },
      count: results.length,
      stations: results,
    };
  }

  async searchHomeStations(q = {}, req = null) {
    const queryText = q.q ? String(q.q).toLowerCase().trim() : '';
    const lat = q.lat !== undefined && q.lat !== '' ? Number(q.lat) : undefined;
    const lng = q.lng !== undefined && q.lng !== '' ? Number(q.lng) : undefined;
    const limit = q.limit !== undefined && q.limit !== '' ? Number(q.limit) : 20;
    const page = q.page !== undefined && q.page !== '' ? Number(q.page) : 1;
    const offset = q.offset !== undefined && q.offset !== '' ? Number(q.offset) : Math.max(0, page - 1) * limit;

    const [stations, chargers, allConnectorTypes, csMap, allOcppConnectors] = await Promise.all([
      this._loadApprovedStations(),
      this.models.Charger.findAll().catch(() => []),
      this.models.ConnectorType.findAll().catch(() => []),
      getChargingStationsMap(),
      queryAll(`SELECT "id", "ocppConnectionName", "connectorId", "status", "errorCode" FROM "Connectors"`).catch(() => []),
    ]);

    let results = stations.map((s) => toStationCard(s, chargers, { lat, lng }, allConnectorTypes, req, csMap, undefined, allOcppConnectors));
    let cities = [];

    if (queryText) {
      const allCities = Object.values(STATE_CITY_MAP).flat();
      cities = Array.from(new Set(allCities.filter((c) => c.toLowerCase().includes(queryText)))).slice(0, limit);

      const queryTokens = queryText.split(/\s+/).filter(Boolean);
      const scored = [];
      for (const s of results) {
        const name = (s.name || '').toLowerCase();
        const address = (s.address || '').toLowerCase();
        const city = (s.city || '').toLowerCase();
        const state = (s.state || '').toLowerCase();
        let score = 0;
        if (name.includes(queryText)) score += 100;
        if (city.includes(queryText)) score += 80;
        if (address.includes(queryText)) score += 50;
        if (state.includes(queryText)) score += 30;
        let matched = 0;
        for (const tok of queryTokens) {
          let hit = false;
          if (name.includes(tok)) { score += 25; hit = true; }
          if (city.includes(tok)) { score += 25; hit = true; }
          if (address.includes(tok)) { score += 15; hit = true; }
          if (state.includes(tok)) { score += 10; hit = true; }
          if (hit) matched += 1;
        }
        if (queryTokens.length > 0 && matched === queryTokens.length) score += 50;
        if (score > 0) scored.push({ station: s, score });
      }
      scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : (a.station.distanceKm ?? Infinity) - (b.station.distanceKm ?? Infinity)));
      results = scored.map((r) => r.station);
    } else if (lat !== undefined && lng !== undefined && !Number.isNaN(lat) && !Number.isNaN(lng)) {
      results = results.filter((s) => s.distanceKm !== null).sort((a, b) => (a.distanceKm || 0) - (b.distanceKm || 0));
    }

    const totalItems = results.length;
    const paged = results.slice(offset, offset + limit);
    return {
      count: paged.length,
      stations: paged,
      cities,
      pagination: { totalItems, totalPages: Math.ceil(totalItems / limit), currentPage: page, pageSize: limit },
    };
  }

  async filterHomeStations(q = {}, userId = null, req = null) {
    let lat = q.lat !== undefined && q.lat !== '' ? Number(q.lat) : undefined;
    let lng = q.lng !== undefined && q.lng !== '' ? Number(q.lng) : undefined;
    if ((lat === undefined || lng === undefined || Number.isNaN(lat) || Number.isNaN(lng)) && userId) {
      const user = await this.models.User.findByPk(userId).catch(() => null);
      if (user?.latitude != null && user?.longitude != null) {
        lat = Number(user.latitude);
        lng = Number(user.longitude);
      }
    }

    const hasLocation = lat !== undefined && lng !== undefined && !Number.isNaN(lat) && !Number.isNaN(lng);
    const filterParam = q.filter ? String(q.filter).toLowerCase() : '';
    const fastChargingOnly = parseBoolFlag(q.fastCharging) || filterParam === 'fast';

    let sortBy = q.sortBy ? String(q.sortBy).toLowerCase() : '';
    if (!sortBy) {
      if (filterParam === 'price') sortBy = 'price';
      else if (filterParam === 'fast') sortBy = 'fast';
      else sortBy = 'distance';
    }

    const now = new Date();
    const fiveMinsAhead = new Date(now.getTime() + 5 * 60 * 1000);
    const [stations, chargers, allConnectorTypes, csMap, allOcppConnectors, activeBookings] = await Promise.all([
      this._loadApprovedStations(),
      this.models.Charger.findAll().catch(() => []),
      this.models.ConnectorType.findAll().catch(() => []),
      getChargingStationsMap(),
      queryAll(
        'SELECT "id", "ocppConnectionName", "connectorId", "status", "errorCode" FROM "Connectors" ORDER BY "connectorId" ASC',
      ).catch(() => []),
      queryAll(
        'SELECT "id", "stationId", "chargerId", "connectorId", "status", "isLive", "startTime", "endTime" FROM "Bookings" WHERE ("status" = ANY($1::text[]) OR "isLive" = true) AND (("startTime" <= $2 AND "endTime" >= $3) OR "status" = ANY($4::text[]) OR "isLive" = true)',
        [OCCUPYING_STATUSES, fiveMinsAhead, now, LIVE_SESSION_STATUSES],
      ).catch(() => []),
    ]);

    let results = stations.map((s) =>
      toStationCard(s, chargers, hasLocation ? { lat, lng } : undefined, allConnectorTypes, req, csMap, activeBookings, allOcppConnectors),
    );
    if (fastChargingOnly) results = results.filter((s) => isStationFast(s));
    if (sortBy === 'price') {
      results.sort((a, b) => (a.pricePerUnit || 0) - (b.pricePerUnit || 0));
    } else if (sortBy === 'fast' || sortBy === 'power' || filterParam === 'fast') {
      results.sort((a, b) => (b.maxPower || 0) - (a.maxPower || 0));
    } else if (sortBy === 'distance' && hasLocation) {
      results = results.filter((s) => s.distanceKm !== null).sort((a, b) => (a.distanceKm || 0) - (b.distanceKm || 0));
    }

    const limit = q.limit ? Number(q.limit) : 10;
    const page = q.page ? Number(q.page) : 1;
    const offset = q.offset !== undefined ? Number(q.offset) : (page - 1) * limit;
    const totalItems = results.length;
    const paginatedResults = results.slice(offset, offset + limit).map((c) => ({
      id: c.id,
      name: c.name,
      fullAddress: c.fullAddress,
      rating: c.rating,
      reviewCount: c.reviewCount,
      distanceKm: c.distanceKm != null ? String(c.distanceKm) : null,
      image: c.image,
      isFavourite: !!c.isFavorite,
      contactNumber: c.contactNumber || '+919876543210',
      getDirectionUrl: c.getDirectionUrl,
      availableChargers: c.availableChargers,
      totalChargers: c.totalChargers,
      availableConnectors: c.availableConnectors ?? c.availableChargers ?? 0,
      totalConnectors: c.totalConnectors ?? c.totalChargers ?? 0,
      connectorAvailabilityLabel:
        c.connectorAvailabilityLabel || `${c.availableConnectors ?? c.availableChargers ?? 0}/${c.totalConnectors ?? c.totalChargers ?? 0} Guns Available`,
      availabilityLabel: c.availabilityLabel,
      isAvailable: c.isAvailable,
      priceLabel: c.priceLabel,
      powerLabel: c.powerLabel,
      isFastCharging: c.isFastCharging,
      connectorTypes: c.connectorTypes || [],
    }));

    return GlobalResponse.success('Stations filtered successfully', {
      stations: paginatedResults,
      pagination: {
        totalItems,
        totalPages: limit ? Math.ceil(totalItems / limit) : 1,
        currentPage: page,
        pageSize: limit,
      },
    });
  }

  async searchPlaces(q = {}) {
    const queryText = String(q.q || '').trim();
    const limit = q.limit !== undefined && q.limit !== '' && Number(q.limit) > 0 ? Number(q.limit) : 8;
    if (!queryText) return { query: '', count: 0, results: [] };

    const cityResults = searchGazetteer(queryText, limit);
    const ql = queryText.toLowerCase();
    const stations = await this._loadApprovedStations();
    const stationResults = stations
      .filter((s) => s.lat != null && s.lng != null)
      .filter((s) => (s.name || '').toLowerCase().includes(ql) || (s.city || '').toLowerCase().includes(ql) || (s.address || '').toLowerCase().includes(ql))
      .map((s) => ({
        type: 'station',
        label: s.name,
        sublabel: [s.address, s.city].filter(Boolean).join(', '),
        city: s.city,
        state: s.state,
        lat: s.lat,
        lng: s.lng,
        stationId: s.id,
      }));

    const results = [...cityResults, ...stationResults].slice(0, limit);
    return { query: queryText, count: results.length, results };
  }

  async planRoute(body = {}, req = null) {
    const stations = await this._loadApprovedStations();
    const chargers = await this.models.Charger.findAll().catch(() => []);

    const resolveEndpoint = (latRaw, lngRaw, name) => {
      const lat = latRaw !== undefined && latRaw !== '' && latRaw !== null ? Number(latRaw) : undefined;
      const lng = lngRaw !== undefined && lngRaw !== '' && lngRaw !== null ? Number(lngRaw) : undefined;
      if (lat !== undefined && lng !== undefined && !Number.isNaN(lat) && !Number.isNaN(lng)) {
        return { lat, lng, label: name || `${lat.toFixed(4)}, ${lng.toFixed(4)}`, city: undefined, source: 'coordinates' };
      }
      if (name && typeof name === 'string') {
        const city = geocodeCity(name);
        if (city) return { lat: city.lat, lng: city.lng, label: name, city: city.city, source: 'gazetteer' };
        const nl = name.toLowerCase();
        const st = stations.find((s) => s.lat != null && s.lng != null && ((s.name || '').toLowerCase().includes(nl) || (s.city || '').toLowerCase() === nl));
        if (st) return { lat: st.lat, lng: st.lng, label: st.name, city: st.city, source: 'station' };
      }
      return null;
    };

    const origin = resolveEndpoint(body.originLat, body.originLng, body.origin);
    const destination = resolveEndpoint(body.destinationLat, body.destinationLng, body.destination);
    if (!origin || !destination) {
      const which = !origin ? 'origin' : 'destination';
      throw new EvStationError(`Could not resolve ${which}. Provide ${which}Lat/${which}Lng coordinates or a recognised place name.`, 400);
    }

    let rangeKm = Number(body.rangeKm) > 0 ? Number(body.rangeKm) : DEFAULT_RANGE_KM;
    const consumption = Number(body.consumptionKwhPerKm) > 0 ? Number(body.consumptionKwhPerKm) : DEFAULT_CONSUMPTION_KWH_PER_KM;
    if (body.vehicleId && !(Number(body.rangeKm) > 0)) {
      const vehicle = await this.models.Vehicle.findByPk(body.vehicleId).catch(() => null);
      if (vehicle && Number(vehicle.range) > 0) rangeKm = Number(vehicle.range);
    }
    const avgSpeed = Number(body.avgSpeedKmph) > 0 ? Number(body.avgSpeedKmph) : DEFAULT_AVG_SPEED_KMPH;
    const corridorKm = Number(body.corridorKm) > 0 ? Number(body.corridorKm) : DEFAULT_CORRIDOR_KM;
    const reservePercent = body.reservePercent != null && !Number.isNaN(Number(body.reservePercent)) ? Number(body.reservePercent) : DEFAULT_RESERVE_PERCENT;

    const straightKm = haversineKm(origin.lat, origin.lng, destination.lat, destination.lng);
    let roadKm = Math.round(straightKm * DEFAULT_DETOUR_FACTOR);
    let durationMinutes = avgSpeed > 0 ? Math.round((roadKm / avgSpeed) * 60) : 0;
    let routePolyline = null;
    let sourceNote = 'Straight-line approximation; overlay your maps SDK polyline for true road geometry.';

    const googleApiKey = process.env.GOOGLE_MAPS_API_KEY;
    if (googleApiKey && googleApiKey.trim() !== '') {
      try {
        const directionsUrl = `https://maps.googleapis.com/maps/api/directions/json?origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}&key=${googleApiKey.trim()}`;
        const res = await this.fetchFn(directionsUrl);
        const data = await res.json();
        if (data.status === 'OK' && data.routes?.[0]?.legs?.[0]) {
          const leg = data.routes[0].legs[0];
          if (leg.distance?.value != null) roadKm = Math.round((leg.distance.value / 1000) * 10) / 10;
          if (leg.duration?.value != null) durationMinutes = Math.round(leg.duration.value / 60);
          if (data.routes[0].overview_polyline?.points) routePolyline = data.routes[0].overview_polyline.points;
          sourceNote = 'Google Maps Directions API';
        }
      } catch {
        // Fallback to Haversine
      }
    }

    let along = stations
      .map((s) => {
        if (s.lat == null || s.lng == null) return null;
        const card = toStationCard(s, chargers, origin, [], req);
        const seg = distanceToRouteSegmentKm({ lat: s.lat, lng: s.lng }, origin, destination);
        const offRoute = Math.round(seg.distanceKm * 100) / 100;
        const distFromOrigin = Math.round(roadKm * seg.progress);
        return {
          ...card,
          distanceKm: distFromOrigin,
          distanceLabel: `${distFromOrigin} km`,
          distanceFromRouteKm: offRoute,
          distanceFromRouteLabel: `${offRoute} km from route`,
          progress: Math.round(seg.progress * 1000) / 1000,
          distanceFromOriginKm: distFromOrigin,
        };
      })
      .filter((s) => s && s.distanceFromRouteKm <= corridorKm);

    if (parseBoolFlag(body.fastCharging)) along = along.filter((s) => isStationFast(s));
    if (parseBoolFlag(body.availableOnly)) along = along.filter((s) => s.availableChargers > 0);
    if (body.connectorType) {
      const ct = String(body.connectorType).toLowerCase();
      along = along.filter((s) => (s.connectorTypes || []).some((c) => c.toLowerCase().includes(ct)));
    }
    along.sort((a, b) => a.progress - b.progress);

    const usableRangeKm = Math.max(20, rangeKm * (1 - reservePercent / 100));
    const recommendedStops = [];
    let coveredKm = usableRangeKm;
    while (coveredKm < roadKm && along.length > 0) {
      const candidate = along.find((st) => st.distanceFromOriginKm <= coveredKm && !recommendedStops.includes(st));
      if (!candidate) break;
      recommendedStops.push(candidate);
      coveredKm = candidate.distanceFromOriginKm + usableRangeKm;
    }

    return {
      origin,
      destination,
      corridorLabel: corridorLabel(origin.city, destination.city),
      distanceKm: roadKm,
      distanceLabel: `${roadKm} km`,
      durationMinutes,
      durationLabel: formatTripDuration(durationMinutes),
      estimatedEnergyKwh: Math.round(roadKm * consumption),
      routePolyline,
      sourceNote,
      stationsCount: along.length,
      stationsAlongRoute: along,
      recommendedStops,
    };
  }

  async listStations(q = {}, userId = null, req = null) {
    let lat = q.lat !== undefined && q.lat !== '' ? Number(q.lat) : undefined;
    let lng = q.lng !== undefined && q.lng !== '' ? Number(q.lng) : undefined;
    if ((lat === undefined || lng === undefined || Number.isNaN(lat) || Number.isNaN(lng)) && userId) {
      const user = await this.models.User.findByPk(userId).catch(() => null);
      if (user?.latitude != null && user?.longitude != null) {
        lat = Number(user.latitude);
        lng = Number(user.longitude);
      }
    }
    const hasLocation = lat !== undefined && lng !== undefined && !Number.isNaN(lat) && !Number.isNaN(lng);
    const filterParam = String(q.filter || '').trim().toLowerCase();
    const fastChargingOnly = parseBoolFlag(q.fastCharging) || filterParam === 'fast';
    const stationWhere = { status: { [Op.iLike]: 'approved' } };
    if (q.city) stationWhere.city = q.city;
    if (fastChargingOnly) stationWhere.isFastCharging = true;

    const now = new Date();
    const fiveMinsAhead = new Date(now.getTime() + 5 * 60 * 1000);
    const [stations, chargers, allConnectorTypes, csMap, favs, activeBookings, allOcppConnectors] = await Promise.all([
      this.models.Station.findAll({ where: stationWhere, orderBy: [['createdAt', 'DESC']] }).catch(() => []),
      this.models.Charger.findAll().catch(() => []),
      this.models.ConnectorType.findAll().catch(() => []),
      getChargingStationsMap(),
      userId ? this.models.Favourite.findAll({ where: { userId } }).catch(() => []) : Promise.resolve([]),
      queryAll(
        'SELECT "id", "stationId", "chargerId", "connectorId", "status", "isLive", "startTime", "endTime" FROM "Bookings" WHERE ("status" = ANY($1::text[]) OR "isLive" = true) AND (("startTime" <= $2 AND "endTime" >= $3) OR "status" = ANY($4::text[]) OR "isLive" = true)',
        [OCCUPYING_STATUSES, fiveMinsAhead, now, LIVE_SESSION_STATUSES],
      ).catch(() => []),
      queryAll(`SELECT "id", "ocppConnectionName", "connectorId", "status", "errorCode" FROM "Connectors" ORDER BY "connectorId" ASC`).catch(() => []),
    ]);

    const favIds = new Set(favs.map((f) => f.stationId));
    let cards = stations.map((s) => {
      const c = toStationCard(s, chargers, hasLocation ? { lat, lng } : undefined, allConnectorTypes, req, csMap, activeBookings, allOcppConnectors);
      return { ...c, isFavorite: favIds.has(s.id) };
    });

    if (q.version === 'v1' || q.format === 'v1') {
      const page = Math.max(1, Number(q.page || 1));
      const limit = Math.min(50, Math.max(1, Number(q.limit || 20)));
      const geo = hasLocation ? await this.geocoder.reverse(lat, lng) : null;
      return {
        ...selectStationsPage(cards, { q: q.q, filter: q.filter, hasLocation, page, limit }),
        ...(geo ? { location: geo } : {}),
      };
    }

    const limit = q.limit ? Number(q.limit) : 10;
    const page = q.page ? Number(q.page) : 1;
    const offset = q.offset !== undefined ? Number(q.offset) : (page - 1) * limit;
    const searchQuery = String(q.q || q.search || '').trim().toLowerCase();

    if (searchQuery) {
      cards = cards.filter((c) => {
        const name = (c.name || '').toLowerCase();
        const fullAddr = (c.fullAddress || '').toLowerCase();
        const city = (c.city || '').toLowerCase();
        const state = (c.state || '').toLowerCase();
        return name.includes(searchQuery) || fullAddr.includes(searchQuery) || city.includes(searchQuery) || state.includes(searchQuery);
      });
    }
    if (q.isAvailable === 'true' || q.isAvailable === true) {
      cards = cards.filter((c) => c.isAvailable === true);
    }

    let sort = q.sort ? String(q.sort).toLowerCase() : '';
    if (!sort) {
      if (filterParam === 'price') sort = 'price';
      else if (filterParam === 'fast') sort = 'fast';
      else if (filterParam === 'rating') sort = 'rating';
      else if (hasLocation) sort = 'distance';
    }
    if (sort === 'distance' && hasLocation) {
      if (q.radius && Number(q.radius) > 0) {
        cards = cards.filter((c) => c.distanceKm != null && c.distanceKm <= Number(q.radius));
      }
      cards = cards
        .filter((c) => c.distanceKm != null)
        .sort((a, b) => a.distanceKm - b.distanceKm)
        .concat(cards.filter((c) => c.distanceKm == null));
    } else if (sort === 'price') {
      cards.sort((a, b) => (a.pricePerUnit || 0) - (b.pricePerUnit || 0));
    } else if (sort === 'fast' || sort === 'power') {
      cards.sort((a, b) => (b.maxPower || 0) - (a.maxPower || 0));
    } else if (sort === 'rating') {
      cards.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    }

    const totalItems = cards.length;
    const paginatedNearby = cards.slice(offset, offset + limit).map((c) => ({
      id: c.id,
      name: c.name,
      fullAddress: c.fullAddress,
      lat: c.lat,
      lng: c.lng,
      rating: c.rating,
      reviewCount: c.reviewCount,
      distanceKm: c.distanceKm != null ? String(c.distanceKm) : null,
      image: c.image,
      isFavourite: Boolean(c.isFavorite),
      contactNumber: c.contactNumber || '+919876543210',
      getDirectionUrl: c.getDirectionUrl,
      availableChargers: c.availableChargers ?? 0,
      totalChargers: c.totalChargers ?? 0,
      availableConnectors: c.availableConnectors ?? c.availableChargers ?? 0,
      totalConnectors: c.totalConnectors ?? c.totalChargers ?? 0,
      connectorAvailabilityLabel:
        c.connectorAvailabilityLabel ||
        `${c.availableConnectors ?? c.availableChargers ?? 0}/${c.totalConnectors ?? c.totalChargers ?? 0} Guns Available`,
      isAvailable: Boolean(c.isAvailable),
      availabilityLabel: c.availabilityLabel,
      status: c.status,
      priceLabel: c.priceLabel,
      powerLabel: c.powerLabel,
      isFastCharging: c.isFastCharging,
      connectorTypes: c.connectorTypes || [],
    }));

    return {
      stations: paginatedNearby,
      pagination: {
        totalItems,
        totalPages: limit ? Math.ceil(totalItems / limit) : 1,
        currentPage: page,
        pageSize: limit,
      },
    };
  }

  async scanQrCode(body = {}, userId = null, req = null) {
    const payload = body?.payload;
    if (!payload) throw new EvStationError('No QR payload provided', 400);

    let data = null;
    if (typeof payload === 'object') {
      data = payload;
    } else {
      const rawStr = String(payload).trim();
      if (rawStr.startsWith('{') && rawStr.endsWith('}')) {
        try { data = JSON.parse(rawStr); } catch { data = null; }
      }
      if (!data && (rawStr.startsWith('http://') || rawStr.startsWith('https://') || getBrandConfig().legacyQrHosts.some((h) => rawStr.toLowerCase().includes(h)) || rawStr.includes('/stations/'))) {
        try {
          const urlObj = new URL(rawStr.startsWith('http') ? rawStr : `https://${rawStr}`);
          const queryStationId = urlObj.searchParams.get('id') || urlObj.searchParams.get('stationId');
          const pathParts = urlObj.pathname.split('/').filter(Boolean);
          const stationIdFromPath = pathParts.find((_, i) => pathParts[i - 1] === 'stations' || pathParts[i - 1] === 'station') || pathParts[pathParts.length - 1] || null;
          data = {
            type: 'station',
            id: queryStationId || stationIdFromPath,
            chargerId: urlObj.searchParams.get('chargerId') || urlObj.searchParams.get('charger') || null,
            connectorId: urlObj.searchParams.get('connectorId') || urlObj.searchParams.get('connector') || null,
          };
        } catch {
          // ignore
        }
      }
      if (!data && rawStr.length > 0) data = { type: 'station', id: rawStr };
    }

    if (!data || data.type !== 'station' || !data.id) {
      throw new EvStationError('Invalid QR payload format', 400);
    }

    const station = await this.getStation(data.id, userId, req);
    const target = station?.data && station?.success !== undefined ? station.data : station;
    if (target) {
      if (data.connectorId) target.scannedConnectorId = String(data.connectorId);
      if (data.chargerId) {
        target.chargerId = data.chargerId;
        target.scannedChargerId = data.chargerId;
      } else {
        const charger = await this.models.Charger.findOne({ where: { stationId: data.id } }).catch(() => null);
        if (charger) {
          target.chargerId = charger.id;
          target.scannedChargerId = charger.id;
        }
      }
    }
    return station;
  }

  async getStation(stationId, userId = null, req = null) {
    const s = await this.models.Station.findByPk(stationId);
    if (!s) throw new EvStationError('Station not found', 404);

    const chargers = await this.models.Charger.findAll({ where: { stationId } }).catch(() => []);
    const csMap = await getChargingStationsMap();
    let favId = null;
    if (userId) {
      const fav = await this.models.Favourite.findOne({ where: { userId, stationId } }).catch(() => null);
      if (fav) favId = fav.id;
    }

    const connectorRecords = await this.models.ConnectorType.findAll({
      where: { stationId },
      orderBy: [['createdAt', 'ASC']],
    }).catch(() => []);

    const now = new Date();
    const fiveMinsAhead = new Date(now.getTime() + 5 * 60 * 1000);
    const activeBookings = await queryAll(
      `SELECT * FROM "Bookings" WHERE "stationId" = $1 AND ("status" = ANY($2::text[]) OR "isLive" = true) AND (("startTime" <= $3 AND "endTime" >= $4) OR "status" = ANY($5::text[]) OR "isLive" = true)`,
      [stationId, OCCUPYING_STATUSES, fiveMinsAhead, now, LIVE_SESSION_STATUSES],
    ).catch(() => []);

    const chargerOcppNames = Array.from(new Set(chargers.flatMap((c) => [c.id, c.ocppId, c.chargerId].filter(Boolean).map((x) => String(x).trim()))));
    const ocppConnectors = chargerOcppNames.length > 0
      ? await queryAll(`SELECT * FROM "Connectors" WHERE "ocppConnectionName" = ANY($1::text[]) ORDER BY "connectorId" ASC`, [chargerOcppNames]).catch(() => [])
      : [];

    const card = toStationCard(s, chargers, undefined, connectorRecords, req, csMap, activeBookings, ocppConnectors);
    const connectors = buildStationConnectors(chargers, s, connectorRecords, activeBookings, ocppConnectors, csMap);
    const connectorSlotsTotal = connectors.reduce((t, c) => t + (c.totalSlots || 0), 0);
    const connectorSlotsAvailable = connectors.reduce((t, c) => t + (c.availableSlots || 0), 0);
    const totalSlots = connectorSlotsTotal > 0 ? connectorSlotsTotal : (chargers.length > 0 ? chargers.length : (s.totalChargers != null && s.totalChargers !== 20 ? s.totalChargers : 0));
    const availableSlots = connectorSlotsTotal > 0 ? connectorSlotsAvailable : (chargers.length > 0 ? chargers.filter((ch) => isChargerActuallyOnline(ch, csMap)).length : 0);

    const effectiveDcRate = Number(s.pricePerUnit) > 0 ? Number(s.pricePerUnit) : (Number(s.priceDC) > 0 ? Number(s.priceDC) : 18);
    const stationMaxPower = card.maxPower || s.maxPower || (chargers.length > 0 ? Math.max(...chargers.map((c) => Number(c.power) || 0)) : 60) || 60;
    const tenant = this.models.Tenant ? await this.models.Tenant.findOne().catch(() => null) : null;

    const hasCustomSFee = Boolean(s.hasCustomSessionFee);
    const rawSessionFee = hasCustomSFee && s.customSessionFee != null
      ? Number(s.customSessionFee)
      : (tenant && tenant.sessionFee != null && Number(tenant.sessionFee) > 0
          ? Number(tenant.sessionFee)
          : (s.sessionFee != null ? Number(s.sessionFee) : 20.0));
    const sFeeType = hasCustomSFee && s.customSessionFeeType
      ? s.customSessionFeeType
      : (tenant && tenant.sessionFeeType ? tenant.sessionFeeType : (s.sessionFeeType || 'fixed'));
    const sessionFeeLabel = sFeeType === 'percentage' ? `${rawSessionFee}% of energy` : `₹${rawSessionFee.toFixed(2)}/session`;

    const hasCustomCFee = Boolean(s.hasCustomConvenienceFee);
    const rawConvenienceFee = hasCustomCFee && s.customConvenienceFee != null
      ? Number(s.customConvenienceFee)
      : (tenant && tenant.convenienceFee != null && Number(tenant.convenienceFee) > 0
          ? Number(tenant.convenienceFee)
          : (s.convenienceFee != null ? Number(s.convenienceFee) : 15.0));
    const cFeeType = hasCustomCFee && s.customConvenienceFeeType
      ? s.customConvenienceFeeType
      : (tenant && tenant.convenienceFeeType ? tenant.convenienceFeeType : (s.convenienceFeeType || 'fixed'));
    const convenienceFeeLabel = cFeeType === 'percentage' ? `${rawConvenienceFee}% of energy` : `₹${rawConvenienceFee.toFixed(2)}/session`;

    const pricingDetails = [
      {
        key: 'dc',
        title: 'Fast Charging (DC)',
        subtitle: `Up to ${stationMaxPower} kW`,
        rate: effectiveDcRate,
        unit: 'kWh',
        rateLabel: `₹${Number(effectiveDcRate).toFixed(2)}/kWh`,
      },
      {
        key: 'session',
        title: 'Session Charges',
        subtitle: sFeeType === 'percentage' ? `${rawSessionFee}% of energy` : 'Per session',
        rate: rawSessionFee,
        unit: sFeeType === 'percentage' ? '%' : 'session',
        rateLabel: sessionFeeLabel,
      },
      {
        key: 'convenience',
        title: 'Convenience Fee',
        subtitle: cFeeType === 'percentage' ? `${rawConvenienceFee}% of energy` : 'Platform fee',
        rate: rawConvenienceFee,
        unit: cFeeType === 'percentage' ? '%' : 'session',
        rateLabel: convenienceFeeLabel,
      },
    ];

    const allRatings = await this.models.Rating.findAll({ where: { stationId }, orderBy: [['createdAt', 'DESC']] }).catch(() => []);
    const recentRatings = allRatings.slice(0, 5);
    const avg = allRatings.reduce((sum, r) => sum + (r.rating || 0), 0) / (allRatings.length || 1);
    const ratingSummary = {
      average: allRatings.length ? Math.round(avg * 10) / 10 : s.rating || 0,
      verifiedCount: allRatings.length || s.reviewCount || 0,
      distribution: buildRatingDistribution(allRatings),
    };

    const closeStr = String(s.closeTime || '').toLowerCase().replace(/\s+/g, '');
    const is24Hrs = closeStr.includes('24hour') || closeStr.includes('24hrs') || closeStr === '24:00';
    const isOpen = s.isOpen ?? true;
    const hoursLabel = !isOpen ? 'Closed' : is24Hrs ? 'Opens 24 hours' : s.closeTime ? `Open · Closes at ${s.closeTime}` : 'Open';

    return GlobalResponse.success('Station details fetched successfully', {
      id: card.id,
      name: card.name,
      address: card.fullAddress || s.address || '',
      contactNumber: s.contactNumber || getBrandConfig().supportPhone,
      getDirectionUrl: card.getDirectionUrl,
      image: card.image,
      rating: card.rating,
      reviewCount: ratingSummary.verifiedCount || s.reviewCount || 0,
      pricePerUnit: card.pricePerUnit,
      priceLabel: card.priceLabel,
      powerLabel: card.powerLabel,
      isFastCharging: card.isFastCharging,
      isOpen,
      hoursLabel,
      availabilityLabel: `${availableSlots}/${totalSlots} Available`,
      totalChargers: chargers.length > 0 ? chargers.length : (s.totalChargers != null && s.totalChargers !== 20 ? s.totalChargers : 0),
      availableChargers: availableSlots,
      totalSlots,
      availableSlots,
      isFavorite: !!favId,
      connectors,
      lat: s.lat ?? card.lat ?? null,
      lng: s.lng ?? card.lng ?? null,
      city: s.city || null,
      state: s.state || null,
      pincode: s.pincode || null,
      facilities: s.facilities || null,
      amenities: s.facilities ? s.facilities.split(',').map((f) => f.trim()).filter(Boolean) : [],
      chargers: chargers.map((ch, idx) => {
        const chIsOnline = isChargerActuallyOnline(ch, csMap);
        const chargerConnectors = connectors.filter((c) => c.chargerId === ch.id || c.chargerId === ch.chargerId);
        const availableCount = chIsOnline ? chargerConnectors.filter((c) => c.available ?? c.isAvailable ?? true).length : 0;
        const totalCount = chargerConnectors.length || 1;
        const powerStr = ch.maxPower ? `${ch.maxPower} kW` : (card.powerLabel || '60 kW');
        const chargerName = ch.name || `Charger #${idx + 1} • ${totalCount === 2 ? 'Dual' : totalCount === 1 ? 'Single' : totalCount} Gun ${powerStr} ${card.isFastCharging ? 'DC Fast' : 'AC'} Charger`;
        const chId = ch.id || ch.chargerId || ch.ocppId;

        const mappedConnectors = chargerConnectors.length > 0
          ? chargerConnectors.map((c, index) => {
              const isAvail = chIsOnline && (c.available ?? c.isAvailable ?? true);
              const connId = c.connectorId || c.id || String(index + 1);
              const connChargerId = c.chargerId || chId;
              const connPrice = Number(c.pricePerKwh ?? effectiveDcRate);
              const qrObj = {
                type: 'station',
                id: card.id,
                ...(connChargerId ? { chargerId: connChargerId } : {}),
                connectorId: String(connId),
              };
              return {
                id: c.id,
                connectorId: String(connId),
                chargerId: connChargerId,
                gunNumber: index + 1,
                type: c.type,
                label: c.label || `Gun ${index + 1} (${c.type} ${card.isFastCharging ? 'Fast' : 'AC'})`,
                powerLabel: c.powerLabel || (c.maxPower ? `Up to ${c.maxPower} kW` : (powerStr.includes('Up to') ? powerStr : `Up to ${powerStr}`)),
                pricePerKwh: connPrice,
                pricePerUnit: connPrice,
                priceLabel: c.priceLabel || (connPrice ? `₹${connPrice.toFixed(2)}/kWh` : card.priceLabel),
                isAvailable: isAvail,
                status: c.status || (isAvail ? 'Available' : 'Charging'),
                availabilityLabel: c.availabilityLabel || (isAvail ? 'Available' : 'In Use'),
                isCharging: c.isCharging ?? false,
                chargePercent: c.chargePercent ?? null,
                chargePercentLabel: c.chargePercentLabel ?? null,
                sessionPowerKw: c.sessionPowerKw ?? null,
                timeRemainingMins: c.timeRemainingMins ?? null,
                qrPayload: JSON.stringify(qrObj),
                qrData: qrObj,
              };
            })
          : (() => {
              const fallbackBooking = activeBookings.find(
                (b) => (b.chargerId === ch.id || b.chargerId === chId) && (LIVE_SESSION_STATUSES.includes(b.status) || b.isLive === true),
              );
              const chRawStatFb = String(ch.status || '').toLowerCase().trim();
              let fbIsCharging = false;
              let fbChargePercent = null;
              let fbChargePercentLabel = null;
              let fbPowerKw = null;
              let fbTimeMins = null;
              let fbAvailabilityLabel = chRawStatFb === 'maintenance'
                ? 'Maintenance'
                : (['faulted', 'faulty'].includes(chRawStatFb) ? 'Faulted' : (chIsOnline ? 'Available' : 'Offline'));
              let fbIsAvailable = chIsOnline && !['maintenance', 'faulted', 'faulty'].includes(chRawStatFb);

              if (chIsOnline && fallbackBooking) {
                const metrics = calculateSessionMetrics(fallbackBooking, s);
                fbIsCharging = true;
                fbChargePercent = metrics.percentComplete;
                fbChargePercentLabel = `${metrics.percentComplete}%`;
                fbPowerKw = metrics.powerRatingKw || null;
                fbTimeMins = metrics.timeRemainingMin || null;
                fbIsAvailable = false;
                fbAvailabilityLabel = 'In Use';
              }
              const qrData = {
                type: 'station',
                id: card.id,
                ...(chId ? { chargerId: chId } : {}),
                connectorId: '1',
              };
              return [
                {
                  id: `${ch.id}-conn-1`,
                  connectorId: '1',
                  chargerId: chId,
                  gunNumber: 1,
                  type: ch.connectorType || 'CCS2',
                  label: `Gun 1 (${ch.connectorType || 'CCS2'} ${card.isFastCharging ? 'Fast' : 'AC'})`,
                  powerLabel: `Up to ${powerStr}`,
                  pricePerKwh: effectiveDcRate,
                  pricePerUnit: effectiveDcRate,
                  priceLabel: card.priceLabel,
                  isAvailable: fbIsAvailable,
                  availabilityLabel: fbAvailabilityLabel,
                  isCharging: fbIsCharging,
                  chargePercent: fbChargePercent,
                  chargePercentLabel: fbChargePercentLabel,
                  sessionPowerKw: fbPowerKw,
                  timeRemainingMins: fbTimeMins,
                  qrPayload: JSON.stringify(qrData),
                  qrData,
                },
              ];
            })();

        const chRawStatMain = String(ch.status || '').toLowerCase().trim();
        const resolvedChStatus = chRawStatMain === 'maintenance'
          ? 'Maintenance'
          : (['faulted', 'faulty'].includes(chRawStatMain) ? 'Faulted' : (chIsOnline ? (ch.status || 'Available') : 'Offline'));

        return {
          id: ch.id,
          chargerId: chId,
          name: chargerName,
          powerLabel: powerStr,
          status: resolvedChStatus,
          isOnline: chIsOnline,
          availabilityLabel: `${availableCount}/${totalCount} Available`,
          isAvailable: availableCount > 0,
          connectors: mappedConnectors,
        };
      }),
      pricingDetails,
      ratingSummary,
      reviews: recentRatings.map((r) => ({
        id: r.id,
        userName: r.userName || 'EV Driver',
        userAvatar: r.userAvatar || null,
        rating: r.rating || 5,
        comment: r.comment || '',
        createdAt: r.createdAt || new Date().toISOString(),
      })),
    });
  }

  async getStationChargers(stationId) {
    return this.models.Charger.findAll({
      where: { stationId, status: { [Op.in]: ['online', 'active'] } },
    }).catch(() => []);
  }

  async getStationSlots(stationId, q = {}) {
    const startDateStr = q.date || new Date().toISOString().slice(0, 10);
    const startDate = new Date(startDateStr);
    const HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];
    const numDays = 7;
    const endDate = new Date(startDate);
    endDate.setDate(endDate.getDate() + numDays - 1);

    const dayStart = new Date(`${startDateStr}T00:00:00`);
    const dayEnd = new Date(`${endDate.toISOString().slice(0, 10)}T23:59:59`);

    const conds = [
      `"stationId" = $1`,
      `"status" = ANY($2::text[])`,
      `"startTime" BETWEEN $3 AND $4`,
    ];
    const params = [stationId, OCCUPYING_STATUSES, dayStart, dayEnd];
    if (q.chargerId) {
      params.push(q.chargerId);
      conds.push(`"chargerId" = $${params.length}`);
    }
    if (q.connectorId) {
      params.push(q.connectorId);
      conds.push(`"connectorId" = $${params.length}`);
    }
    const weekBookings = await queryAll(
      `SELECT * FROM "Bookings" WHERE ${conds.join(' AND ')}`,
      params,
    ).catch(() => []);

    let maxCapacity = 1;
    if (q.connectorId) {
      maxCapacity = 1;
    } else if (q.chargerId) {
      const cnt = await this.models.ConnectorType.count({ where: { chargerId: q.chargerId, status: 'active' } }).catch(() => 0);
      maxCapacity = cnt > 0 ? cnt : 1;
    } else {
      const cnt = await this.models.ConnectorType.count({ where: { stationId, status: 'active' } }).catch(() => 0);
      maxCapacity = cnt > 0 ? cnt : 1;
    }

    const to12h = (h) => {
      const period = h >= 12 ? 'PM' : 'AM';
      const hour12 = h % 12 === 0 ? 12 : h % 12;
      return `${String(hour12).padStart(2, '0')}:00 ${period}`;
    };

    const dates = [];
    const todayStr = new Date().toISOString().slice(0, 10);

    for (let i = 0; i < numDays; i++) {
      const currentDate = new Date(startDate);
      currentDate.setDate(currentDate.getDate() + i);
      const currentDateStr = currentDate.toISOString().slice(0, 10);

      const dayBookings = weekBookings.filter((b) => {
        if (!b.startTime) return false;
        const bStart = new Date(b.startTime);
        const bEnd = b.endTime ? new Date(b.endTime) : new Date(bStart.getTime() + (b.estimatedStayMinutes || 60) * 60000);
        return (
          (bStart.getFullYear() === currentDate.getFullYear() &&
            bStart.getMonth() === currentDate.getMonth() &&
            bStart.getDate() === currentDate.getDate()) ||
          (bEnd.getFullYear() === currentDate.getFullYear() &&
            bEnd.getMonth() === currentDate.getMonth() &&
            bEnd.getDate() === currentDate.getDate())
        );
      });

      const hourBookingCounts = new Map();
      for (const b of dayBookings) {
        if (b.startTime) {
          const bStart = new Date(b.startTime);
          const bEnd = b.endTime ? new Date(b.endTime) : new Date(bStart.getTime() + (b.estimatedStayMinutes || 60) * 60000);
          const startHour = bStart.getHours();
          const endHour = Math.max(startHour + 1, Math.ceil(bEnd.getHours() + (bEnd.getMinutes() > 0 ? 1 : 0)));
          for (let h = startHour; h < endHour && h <= 23; h++) {
            hourBookingCounts.set(h, (hourBookingCounts.get(h) || 0) + 1);
          }
        }
      }

      let activeHours = HOURS;
      if (currentDateStr < todayStr) {
        activeHours = [];
      } else if (currentDateStr === todayStr) {
        const cutoffMs = Date.now() - 5 * 60000;
        activeHours = HOURS.filter((h) => {
          const slotStart = new Date(`${currentDateStr}T${String(h).padStart(2, '0')}:00:00+05:30`);
          return slotStart.getTime() >= cutoffMs;
        });
      }

      const slots = activeHours.map((h) => {
        const reserved = (hourBookingCounts.get(h) || 0) >= maxCapacity;
        return {
          value: `${String(h).padStart(2, '0')}:00`,
          label: to12h(h),
          status: reserved ? 'RESERVED' : 'AVAILABLE',
          available: !reserved,
        };
      });

      dates.push({ date: currentDateStr, slots });
    }

    return {
      stationId,
      date: startDateStr,
      slots: dates[0]?.slots || [],
      dates,
    };
  }

  async getHomeData(userId = null, q = {}, req = null) {
    const limit = q.limit ? Number(q.limit) : 10;
    const page = q.page ? Number(q.page) : 1;
    const offset = q.offset !== undefined ? Number(q.offset) : (page - 1) * limit;

    const [user, liveBookings, upcomingBookings, stations, chargers, favs, offers] = await Promise.all([
      userId ? this.models.User.findByPk(userId).catch(() => null) : Promise.resolve(null),
      userId
        ? queryAll(
            `SELECT * FROM "Bookings" WHERE "userId" = $1 AND ("status" = ANY($2::text[]) OR "isLive" = true) ORDER BY "startTime" DESC`,
            [userId, ['active', 'charging', 'Charging', 'in_progress', 'in-progress']],
          ).catch(() => [])
        : Promise.resolve([]),
      userId
        ? queryAll(
            `SELECT * FROM "Bookings" WHERE "userId" = $1 AND "status" IN ('upcoming', 'confirmed') AND ("isLive" IS NOT TRUE) ORDER BY "startTime" ASC`,
            [userId],
          ).catch(() => [])
        : Promise.resolve([]),
      this.models.Station.findAll({
        where: { status: 'approved' },
        attributes: [
          'id', 'name', 'address', 'city', 'state', 'pincode', 'lat', 'lng', 'status',
          'rating', 'reviewCount', 'pricePerUnit', 'currency', 'connectorTypes',
          'maxPower', 'image', 'isFastCharging', 'totalChargers',
        ],
      }).catch(() => []),
      this.models.Charger.findAll({
        attributes: ['id', 'stationId', 'status', 'power', 'connectorType'],
      }).catch(() => []),
      userId ? this.models.Favourite.findAll({ where: { userId }, attributes: ['id', 'stationId'] }).catch(() => []) : Promise.resolve([]),
      this.models.Offer.findAll({
        where: { status: 'active' },
        orderBy: [['createdAt', 'DESC']],
        attributes: ['id', 'code', 'title', 'discountType', 'value'],
      }).catch(() => []),
    ]);

    const latQuery = q.lat !== undefined && q.lat !== '' ? Number(q.lat) : undefined;
    const lngQuery = q.lng !== undefined && q.lng !== '' ? Number(q.lng) : undefined;
    const origin = latQuery !== undefined && lngQuery !== undefined && !Number.isNaN(latQuery) && !Number.isNaN(lngQuery)
      ? { lat: latQuery, lng: lngQuery }
      : user?.latitude != null && user?.longitude != null
        ? { lat: Number(user.latitude), lng: Number(user.longitude) }
        : undefined;

    const favIdByStation = new Map(favs.map((f) => [f.stationId, f.id]));
    let nearby = stations.map((s) => ({
      ...toStationCard(s, chargers, origin, undefined, req),
      isFavorite: favIdByStation.has(s.id),
    }));

    if (origin && q.radius && Number(q.radius) > 0) {
      nearby = nearby.filter((c) => c.distanceKm !== null && c.distanceKm <= Number(q.radius));
    }
    if (q.fastCharging === 'true') nearby = nearby.filter((c) => c.isFastCharging === true);
    if (q.isAvailable === 'true') nearby = nearby.filter((c) => c.isAvailable === true);

    if (q.sort === 'price') nearby.sort((a, b) => (a.pricePerUnit || 0) - (b.pricePerUnit || 0));
    else if (q.sort === 'fast' || q.sort === 'power') nearby.sort((a, b) => (b.maxPower || 0) - (a.maxPower || 0));
    else if (q.sort === 'rating') nearby.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    else if (origin) {
      nearby = nearby.filter((c) => c.distanceKm != null).sort((a, b) => a.distanceKm - b.distanceKm)
        .concat(nearby.filter((c) => c.distanceKm == null));
    }

    const totalItems = nearby.length;
    const paginatedNearby = nearby.slice(offset, offset + limit).map((c) => ({
      id: c.id,
      name: c.name,
      fullAddress: c.fullAddress,
      getDirectionUrl: c.getDirectionUrl,
      image: c.image,
      rating: c.rating,
      priceLabel: c.priceLabel,
      powerLabel: c.powerLabel,
      isFastCharging: c.isFastCharging,
      availabilityLabel: c.availabilityLabel,
      distanceLabel: c.distanceLabel,
      isFavorite: c.isFavorite,
      connectorTypes: c.connectorTypes || [],
    }));

    return GlobalResponse.success('Home data fetched successfully', {
      user: user
        ? {
            id: user.id,
            name: user.name,
            avatar: resolveImageUrl(user.avatar, req),
            walletBalance: user.walletBalance || 0,
            city: user.city || null,
            state: user.state || null,
            unreadNotificationsCount: user.unreadNotificationsCount || 0,
          }
        : null,
      liveBooking: liveBookings[0] || null,
      upcomingBooking: upcomingBookings[0] || null,
      promo: offers[0] ? { id: offers[0].id, code: offers[0].code, title: offers[0].title, discountType: offers[0].discountType, value: offers[0].value } : null,
      offers: offers.slice(0, 3),
      nearbyStations: paginatedNearby,
      pagination: { totalItems, totalPages: limit ? Math.ceil(totalItems / limit) : 1, currentPage: page, pageSize: limit },
    });
  }

  async searchStations(q = {}) {
    const where = { status: 'approved' };
    if (q.city) where.city = q.city;
    if (q.fastCharging === 'true') where.isFastCharging = true;
    if (q.q) where.name = { [Op.iLike]: `%${q.q}%` };

    const [stations, chargers] = await Promise.all([
      this.models.Station.findAll({ where }).catch(() => []),
      this.models.Charger.findAll({ attributes: ['id', 'stationId', 'status', 'power', 'connectorType'] }).catch(() => []),
    ]);
    const cards = stations.map((s) => toStationCard(s, chargers));
    if (q.sort === 'price') cards.sort((a, b) => a.pricePerUnit - b.pricePerUnit);
    else if (q.sort === 'fast' || q.sort === 'power') cards.sort((a, b) => (b.maxPower || 0) - (a.maxPower || 0));
    return cards;
  }
}

export default EvStationService;
