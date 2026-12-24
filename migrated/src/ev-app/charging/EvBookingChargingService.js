import crypto from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { OCPP_CallAction, OCPPVersion } from '../../common/config/constants.js';
import { isElevatedRole, isOwnershipChecksEnabled } from '../../common/config/index.js';
import { query, queryAll, queryOne, withTransaction } from '../../common/db/index.js';
import { createAppModels } from '../../common/models/index.js';
import { sendPushNotification } from '../../common/integrations/firebase.js';
import { GlobalResponse, liveSessionEmitter } from '../../common/utils/validation.js';
import { emitDomainLog, logWalletTxn } from '../../common/utils/logger.js';
import {
  emitSessionSummary,
  recordSessionEndOrigin,
  reportChargerFault,
  resolveSessionEndOrigin,
} from '../../ocpp/utils/chargerFaultDetector.js';
import { CacheNamespace } from '../../common/integrations/cache.js';
import { createIdentifier } from '../../ocpp/base.js';
import { calculateSessionFinancials, resolveCommissionAndFeeRates } from '../../payments/settlement/financialUtils.js';
import { InvoiceService } from '../../payments/invoices/InvoiceService.js';
import {
  calculateSessionMetrics,
  extractString,
  resolveImageUrl,
  splitConnectors,
} from '../stations/EvStationService.js';
import { toRefundDetail } from '../wallet/EvWalletService.js';

export const BOOKING_OVERLAP_STATUSES = [
  'confirmed',
  'upcoming',
  'active',
  'charging',
  'Charging',
  'in_progress',
  'in-progress',
  'ongoing',
  'starting',
  'stopping',
];

export const UIChargeStatus = {
  UPCOMING: 'UPCOMING',
  CONFIRMED: 'CONFIRMED',
  ACTIVE: 'ACTIVE',
  PAUSED: 'PAUSED',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
  STARTING: 'STARTING',
  STOPPING: 'STOPPING',
};

export class EvBookingError extends Error {
  constructor(message, statusCode = 400, code = 'EV_BOOKING_ERROR') {
    super(message);
    this.name = 'EvBookingError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function formatLiveSessionResponse(b, station, vehicle, metrics, req = null) {
  const formatIstTime = (d, includeDate) => {
    if (!d) return '';
    const istDt = new Date(new Date(d).getTime() + 5.5 * 60 * 60 * 1000);
    let h = istDt.getUTCHours();
    const m = istDt.getUTCMinutes().toString().padStart(2, '0');
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    const time = `${h.toString().padStart(2, '0')}:${m} ${ampm}`;
    if (!includeDate) return time;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${istDt.getUTCDate()} ${months[istDt.getUTCMonth()]} ${istDt.getUTCFullYear()}, ${time}`;
  };

  const chargingStatus = statusLabel(b);
  const isLive = !!b.isLive || b.status === 'active';
  const isPaused = !!b.isPaused;
  const rate = Number(b.ratePerKwh) || 0;
  const reserved = Number(b.amount) || Number(b.totalCost) || 0;

  const progressPercent = metrics.percentComplete !== undefined ? Number(metrics.percentComplete) : 0;
  const batterySoc = b.chargePercent && Number(b.chargePercent) > 0 ? Number(b.chargePercent) : null;
  const powerKw = Number(metrics.powerRatingKw) || 0;
  const energy = Number(metrics.unitsConsumed) || 0;
  const cost = Math.round((Number(metrics.costConsumedSoFar) || 0) * 100) / 100;
  const timeMins = Number(metrics.timeRemainingMin) || 0;
  const elapsed = Number(metrics.chargingTimeSecs) || 0;
  const elapsedFmt = `${Math.floor(elapsed / 60).toString().padStart(2, '0')}:${Math.floor(elapsed % 60).toString().padStart(2, '0')}`;

  return {
    bookingId: b.id || '',
    bookingCode: b.bookingCode || '',
    chargingStatus,
    actions: {
      canPause: isLive && !isPaused,
      canResume: isLive && isPaused,
      canStop: isLive,
    },
    isLive,
    isPaused,
    startTime: formatIstTime(b.startTime, true),
    startTimeFormatted: formatIstTime(b.startTime, false),
    station: {
      id: station?.id || '',
      name: station?.name || '',
      address: [station?.address, station?.city, station?.state].filter(Boolean).join(', '),
      image: resolveImageUrl(station?.image, req),
      connectorType: extractString(b.connectorType) || extractString(station?.connectorType) || '',
    },
    vehicle: {
      id: vehicle?.id || '',
      name: [vehicle?.brand, vehicle?.model].filter(Boolean).join(' ') || '',
      vehicleNumber: vehicle?.vehicleNumber || '',
    },
    pricing: {
      currency: 'INR',
      currencySymbol: '₹',
      ratePerKwh: rate,
      rateLabel: `₹${rate.toFixed(2)} / kWh`,
      amountReserved: reserved,
      amountReservedLabel: `₹${reserved.toFixed(2)}`,
    },
    telemetry: {
      chargingStatus,
      isLive,
      isPaused,
      chargePercent: progressPercent,
      percentComplete: progressPercent,
      battery: batterySoc,
      batteryLevel: batterySoc,
      vehicleBatterySoC: b.chargePercent ? Number(b.chargePercent) : null,
      progressLabel: `${progressPercent}%`,
      power: powerKw,
      powerLabel: `${powerKw} kW`,
      energyDelivered: energy,
      energyDeliveredLabel: `${energy} kWh`,
      currentCost: cost,
      currentCostLabel: `₹${cost.toFixed(2)}`,
      timeRemainingMins: timeMins,
      timeRemainingLabel: timeMins === 1 ? '1 min' : `${timeMins} mins`,
      elapsedSecs: elapsed,
      elapsedFormatted: elapsedFmt,
    },
  };
}

export function statusLabel(b) {
  if (b?.isPaused) return UIChargeStatus.PAUSED;
  switch (b?.status) {
    case 'confirmed': return UIChargeStatus.CONFIRMED;
    case 'active': return UIChargeStatus.ACTIVE;
    case 'completed': return UIChargeStatus.COMPLETED;
    case 'cancelled': return UIChargeStatus.CANCELLED;
    case 'starting': return UIChargeStatus.STARTING;
    case 'stopping': return UIChargeStatus.STOPPING;
    case 'paused': return UIChargeStatus.PAUSED;
    default: return UIChargeStatus.UPCOMING;
  }
}

function formatDateString(d) {
  if (!d) return '';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
}

function formatTimeString(start, end = null) {
  const fmt = (d) => {
    if (!d) return '';
    const dt = new Date(d);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });
  };
  const s = fmt(start);
  const e = fmt(end);
  if (!s) return '';
  return e ? `${s} - ${e}` : s;
}

export function generateBookingCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'BK-';
  for (let i = 0; i < 6; i++) code += chars[crypto.randomInt(chars.length)];
  return code;
}

export function formatStandardTransactionId(rawTxId = null, dateInput = null) {
  const d = dateInput ? new Date(dateInput) : new Date();
  const datePart = d.toISOString().slice(0, 10).replace(/-/g, '');
  if (rawTxId && String(rawTxId).startsWith('TXN-')) return String(rawTxId);
  const suffix = String(crypto.randomInt(10000000, 99999999));
  return `TXN-${datePart}-${suffix}`;
}

export function computeBookingPricing(opts = {}) {
  const s = opts.station || {};
  const t = opts.tenant || {};
  const round2 = (n) => Math.round(n * 100) / 100;
  const ratePerKwh = Number(opts.ratePerKwh ?? s.pricePerUnit ?? s.priceDC ?? 20) || 20;
  const stayHours = (opts.estimatedStayMinutes ?? 60) / 60;

  const hasCustomSFee = Boolean(s.hasCustomSessionFee);
  const sFeeType = (hasCustomSFee && s.customSessionFeeType) ? s.customSessionFeeType : (t.sessionFeeType || s.sessionFeeType || 'fixed');
  const sFeeVal = (hasCustomSFee && s.customSessionFee != null)
    ? Number(s.customSessionFee)
    : (t.sessionFee != null && !Number.isNaN(Number(t.sessionFee)) ? Number(t.sessionFee) : Number(s.sessionFee ?? 0));

  const hasCustomCFee = Boolean(s.hasCustomConvenienceFee);
  const cFeeType = (hasCustomCFee && s.customConvenienceFeeType) ? s.customConvenienceFeeType : (t.convenienceFeeType || s.convenienceFeeType || 'fixed');
  const cFeeVal = (hasCustomCFee && s.customConvenienceFee != null)
    ? Number(s.customConvenienceFee)
    : (t.convenienceFee != null && !Number.isNaN(Number(t.convenienceFee)) ? Number(t.convenienceFee) : Number(s.convenienceFee ?? 0));

  const gstPercent = Number(s.gstPercent ?? 18);

  let units = 0;
  let energyCharge = 0;
  let sessionCharge = 0;
  let convenienceFee = 0;
  let subTotal = 0;
  let gstAmount = 0;
  let total = 0;

  if (opts.targetAmount != null && opts.targetAmount > 0) {
    total = round2(opts.targetAmount);
    subTotal = total / (1 + gstPercent / 100);
    const pctMultiplier = (sFeeType === 'percentage' ? sFeeVal / 100 : 0) + (cFeeType === 'percentage' ? cFeeVal / 100 : 0);
    const fixedDeduction = (sFeeType === 'fixed' ? sFeeVal : 0) + (cFeeType === 'fixed' ? cFeeVal : 0);
    energyCharge = round2(Math.max(0, (subTotal - fixedDeduction) / (1 + pctMultiplier)));
    sessionCharge = sFeeType === 'percentage' ? round2(energyCharge * (sFeeVal / 100)) : round2(sFeeVal);
    convenienceFee = cFeeType === 'percentage' ? round2(energyCharge * (cFeeVal / 100)) : round2(cFeeVal);
    subTotal = round2(energyCharge + sessionCharge + convenienceFee);
    gstAmount = round2(total - subTotal);
    units = ratePerKwh > 0 ? energyCharge / ratePerKwh : 0;
  } else {
    units = Number(opts.units ?? (opts.power ? opts.power * stayHours : 18)) || 0;
    energyCharge = round2(ratePerKwh * units);
    sessionCharge = sFeeType === 'percentage' ? round2(energyCharge * (sFeeVal / 100)) : round2(sFeeVal);
    convenienceFee = cFeeType === 'percentage' ? round2(energyCharge * (cFeeVal / 100)) : round2(cFeeVal);
    subTotal = round2(energyCharge + sessionCharge + convenienceFee);
    gstAmount = round2((subTotal * gstPercent) / 100);
    total = round2(subTotal + gstAmount);
  }

  const cur = '₹';
  return {
    currency: 'INR',
    ratePerKwh,
    units: round2(units),
    energyCharge,
    energyChargeLabel: `${cur}${energyCharge.toFixed(2)}`,
    sessionCharge,
    sessionChargeLabel: `${cur}${sessionCharge.toFixed(2)}`,
    convenienceFee,
    convenienceFeeLabel: `${cur}${convenienceFee.toFixed(2)}`,
    subTotal,
    gstPercent,
    gstAmount,
    gstLabel: `${cur}${gstAmount.toFixed(2)}`,
    total,
    totalLabel: `${cur}${total.toFixed(2)}`,
    rateLabel: `${cur}${ratePerKwh.toFixed(2)}/kWh`,
  };
}

export function toBookingCard(b, s = null, _v = null, req = null) {
  const status = String(b.status || '').toLowerCase();
  const isLive = !['completed', 'cancelled', 'failed', 'rejected', 'expired'].includes(status) &&
    (!!b.isLive || ['active', 'charging', 'in_progress', 'ongoing', 'started', 'stopping'].includes(status));
  const isPaused = !!b.isPaused;
  const bConnectorType = extractString(b.connectorType) || 'CCS2';
  const powerNum = Number(b.power) || Number(s?.power) || 150;

  let connectorSummary = null;
  if (status === 'completed') {
    connectorSummary = bConnectorType ? `${bConnectorType} Connector${powerNum ? ` • ${powerNum}kW Fast Charge` : ''}` : null;
  }

  const stationImage = resolveImageUrl(s?.image || s?.imageUrl || null, req);
  const timeLabel = isLive ? 'Now' : formatTimeString(b.startTime, b.endTime);

  let rateLabel = null;
  if (status === 'completed' || isLive) {
    const pricePerUnit = Number(b.ratePerKwh) || Number(s?.pricePerUnit) || 24.0;
    rateLabel = `₹${pricePerUnit.toFixed(2)} / kWh`;
  }

  const energyVal = (isLive || status === 'completed') ? (Number(b.unitsConsumed) || Number(b.energy) || 0) : (Number(b.energy) || 0);
  const amountVal = isLive
    ? (Number(b.currentCost) || (b.actualAmount != null ? Number(b.actualAmount) : 0))
    : (status === 'completed'
      ? (b.actualAmount != null && b.actualAmount !== '' ? Number(b.actualAmount) : (Number(b.currentCost) || 0))
      : (status === 'cancelled'
        ? Number(b.actualAmount || 0)
        : (['upcoming', 'confirmed'].includes(status) ? Number(b.amountReserved || b.amount || 0) : 0)));

  return {
    id: b.id,
    stationId: b.stationId,
    stationName: s?.name ?? b.stationName ?? 'EV Charging Station',
    stationAddress: s ? [s.address, s.city].filter(Boolean).join(', ') : (b.stationAddress || null),
    stationImage,
    status: b.status,
    dateLabel: formatDateString(b.startTime),
    timeLabel,
    startTime: b.startTime,
    connectorType: bConnectorType,
    power: powerNum,
    connectorSummary,
    energy: energyVal,
    amount: amountVal,
    rateLabel,
    isLive,
    isPaused,
    chargePercent: Number(b.chargePercent) || 0,
    actions: {
      canRebook: status === 'completed' || status === 'cancelled',
      hasInvoice: status === 'completed',
      canPause: isLive && !isPaused,
      canResume: isLive && isPaused,
      canStop: isLive,
    },
  };
}

export function toSessionDetail(b, s = null, v = null) {
  const metrics = calculateSessionMetrics(b, s);
  return {
    ...b,
    statusLabel: statusLabel(b),
    stationName: s?.name || b.stationName || 'EV Charging Station',
    stationAddress: s ? [s.address, s.city].filter(Boolean).join(', ') : (b.stationAddress || null),
    vehicle: v || null,
    metrics,
  };
}

function formatDurationLabel(mins) {
  if (mins === null || mins === undefined || Number.isNaN(Number(mins))) return null;
  const n = Number(mins);
  const h = Math.floor(n / 60);
  const m = Math.round(n % 60);
  if (h <= 0) return `${m}min`;
  return `~${h}h:${m.toString().padStart(2, '0')}min`;
}

export function buildLegacySessionDetail(b, s = null, v = null, req = null) {
  const sessionDate = formatDateString(b.startTime || b.confirmedAt || b.updatedAt);
  const energyDelivered = b.energy || 0;
  const gstPercent = b.gstPercent ?? 18;
  const actual = b.actualAmount || 0;
  const gstAmount = b.gstAmount || Math.round(actual * gstPercent) / 100;
  const currencySym = '₹';
  const metrics = calculateSessionMetrics(b, s);
  return {
    id: b.id,
    bookingId: b.bookingCode || b.id,
    bookingCode: b.bookingCode || b.id,
    status: b.status,
    statusLabel: statusLabel(b),
    statusMessage:
      b.status === 'completed'
        ? (metrics.percentComplete >= 100
          ? 'Session Stopped: Wallet Budget Exhausted.'
          : `Your session on ${sessionDate} was completed successfully.`)
        : b.status === 'cancelled'
          ? 'This booking was cancelled.'
          : b.isLive || b.status === 'active'
            ? 'Charging in progress.'
            : 'Booking confirmed.',
    station: s
      ? {
          id: s.id,
          name: s.name,
          address: [s.address, s.city, s.state].filter(Boolean).join(', '),
          fullAddress: [s.address, s.city, s.pincode].filter(Boolean).join(', '),
          image: resolveImageUrl(s.image, req),
          lat: s.lat,
          lng: s.lng,
          getDirectionUrl:
            s.lat != null && s.lng != null
              ? `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`
              : null,
        }
      : null,
    chargingDetails: {
      initialBattery: b.initialBattery ?? null,
      finalBattery: b.finalBattery ?? null,
      energyDelivered,
      energyDeliveredLabel: `${energyDelivered} kWh`,
      avgPower: b.avgPower ?? null,
      avgPowerLabel: b.avgPower != null ? `${b.avgPower} kW` : null,
      maxPower: b.maxPower ?? null,
      maxPowerLabel: b.maxPower != null ? `${b.maxPower} kW` : null,
      durationMinutes: b.durationMinutes ?? null,
      durationLabel: formatDurationLabel(b.durationMinutes),
      efficiency: b.efficiency ?? null,
      efficiencyLabel: b.efficiency != null ? `${b.efficiency}%` : null,
    },
    paymentDetails: {
      currency: 'INR',
      amountReserved: Number(b.amountReserved || 0),
      amountReservedLabel: `${currencySym}${Number(b.amountReserved || 0).toFixed(2)}`,
      actualAmount: Number(actual || 0),
      actualAmountLabel: `${currencySym}${Number(actual || 0).toFixed(2)}`,
      refundedAmount: Number(b.refundedAmount || 0),
      refundedLabel: `${currencySym}${Number(b.refundedAmount || 0).toFixed(2)}`,
      gstPercent,
      gstAmount: Number(gstAmount || 0),
      gstLabel: `${currencySym}${Number(gstAmount || 0).toFixed(2)}`,
      paidFrom: b.paidFrom || 'wallet',
    },
    vehicle: v
      ? {
          id: v.id,
          name: [v.brand, v.model].filter(Boolean).join(' '),
          displayName: `${[v.brand, v.model].filter(Boolean).join(' ')}${v.ownerName ? ` - ${v.ownerName}` : ''}`,
          ownerName: v.ownerName,
          vehicleNumber: v.vehicleNumber,
          regLabel: v.vehicleNumber ? `Reg No: ${v.vehicleNumber}` : null,
        }
      : (b.vehiclePlate || b.vehicleModel
        ? {
            id: b.vehicleId || null,
            name: b.vehicleModel || 'EV Vehicle',
            displayName: b.vehicleModel || 'EV Vehicle',
            ownerName: b.customerName || null,
            vehicleNumber: b.vehiclePlate || null,
            regLabel: b.vehiclePlate ? `Reg No: ${b.vehiclePlate}` : null,
          }
        : null),
    paymentStatus: {
      status: b.paymentStatus || 'pending',
      completed: (b.paymentStatus || 'pending') === 'completed',
      paidVia: b.paidFrom || 'wallet',
      amount: Number(
        b.status === 'completed'
          ? (b.actualAmount != null && b.actualAmount !== '' ? b.actualAmount : (b.amountReserved || 0))
          : (b.amountReserved || b.actualAmount || 0),
      ),
      amountLabel: `${currencySym}${Number(
        b.status === 'completed'
          ? (b.actualAmount != null && b.actualAmount !== '' ? b.actualAmount : (b.amountReserved || 0))
          : (b.amountReserved || b.actualAmount || 0),
      ).toFixed(2)}`,
    },
    rating: b.rating ?? null,
    actions: {
      canDownloadInvoice: b.status === 'completed',
      canRate: b.status === 'completed',
      canRebook: b.status === 'completed' || b.status === 'cancelled',
    },
  };
}

export class EvBookingChargingService {
  constructor(deps = {}) {
    this.models = deps.models || createAppModels(deps.logger || console);
    this.invoiceService = deps.invoiceService || new InvoiceService({ models: this.models, logger: deps.logger });
    this.ocppSender = deps.ocppSender || deps.ocppModule || null;
    this.ocppRouter = deps.ocppRouter;
    this.smartCharging = deps.smartCharging;
    this.cache = deps.cache;
    this.liveSessionEmitter = deps.liveSessionEmitter || liveSessionEmitter;
    this.sendPushNotificationFn = deps.sendPushNotification || sendPushNotification;
    this.broadcastLiveChargingFn = deps.broadcastLiveCharging || (async (sessionId) => this.liveSessionEmitter.emitSessionUpdate({ sessionId }));
    this.logger = deps.logger || console;
  }

  _resolveRate(station, charger) {
    const chPrice = Number(charger?.pricePerUnit);
    const stPrice = Number(station?.pricePerUnit);
    const stDcPrice = Number(station?.priceDC);
    const stAcPrice = Number(station?.priceAC);
    const isAc = String(charger?.type || '').toUpperCase() === 'AC';
    if (stPrice > 0) return stPrice;
    if (chPrice > 0) return chPrice;
    if (isAc) return stAcPrice > 0 ? stAcPrice : 12.0;
    return stDcPrice > 0 ? stDcPrice : 18.0;
  }

  async checkBookingOverlap(chargerId, connectorId, start, end, tx = null) {
    let matchConnectors = null;
    if (connectorId != null && connectorId !== '') {
      const connStr = String(connectorId);
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(connStr);
      const candidates = new Set([connStr]);

      if (isUuid) {
        const cRecs = await queryAll(
          `SELECT "id" FROM "ConnectorTypes" WHERE "chargerId" = $1 ORDER BY "createdAt" ASC`,
          [chargerId],
          tx,
        ).catch(() => []);
        const idx = cRecs.findIndex((c) => c.id === connStr);
        if (idx !== -1) candidates.add(String(idx + 1));
      } else {
        const reqConnId = parseInt(connStr, 10);
        const ocppConns = await queryAll(
          `SELECT "connectorId" FROM "Connectors" WHERE "ocppConnectionName" = $1 ORDER BY "connectorId" ASC`,
          [chargerId],
          tx,
        ).catch(() => []);
        const connIndex = ocppConns.findIndex((oc) => oc.connectorId === reqConnId);
        const cRecs = await queryAll(
          `SELECT "id" FROM "ConnectorTypes" WHERE "chargerId" = $1 ORDER BY "createdAt" ASC`,
          [chargerId],
          tx,
        ).catch(() => []);
        const finalIndex = connIndex >= 0 ? connIndex : (reqConnId - 1);
        if (finalIndex >= 0 && finalIndex < cRecs.length) candidates.add(cRecs[finalIndex].id);
      }
      matchConnectors = Array.from(candidates);
    }

    const row = matchConnectors
      ? await queryOne(
          `SELECT "id" FROM "Bookings"
           WHERE "chargerId" = $1
             AND "status" = ANY($2::text[])
             AND "startTime" < $3 AND "endTime" > $4
             AND "connectorId" = ANY($5::text[])
           LIMIT 1`,
          [chargerId, BOOKING_OVERLAP_STATUSES, end, start, matchConnectors],
          tx,
        )
      : await queryOne(
          `SELECT "id" FROM "Bookings"
           WHERE "chargerId" = $1
             AND "status" = ANY($2::text[])
             AND "startTime" < $3 AND "endTime" > $4
           LIMIT 1`,
          [chargerId, BOOKING_OVERLAP_STATUSES, end, start],
          tx,
        );

    return Boolean(row);
  }

  async _enrichBookings(rows, req = null) {
    if (!rows || rows.length === 0) return [];
    const stIds = Array.from(new Set(rows.map((r) => r.stationId).filter(Boolean)));
    const vehIds = Array.from(new Set(rows.map((r) => r.vehicleId).filter(Boolean)));
    const [stations, vehicles] = await Promise.all([
      stIds.length > 0 ? queryAll(`SELECT * FROM "Stations" WHERE "id" = ANY($1::text[])`, [stIds]).catch(() => []) : [],
      vehIds.length > 0 ? queryAll(`SELECT * FROM "Vehicles" WHERE "id" = ANY($1::text[])`, [vehIds]).catch(() => []) : [],
    ]);
    const stMap = new Map(stations.map((s) => [s.id, s]));
    const vehMap = new Map(vehicles.map((v) => [v.id, v]));
    return rows.map((b) => toBookingCard(b, stMap.get(b.stationId), vehMap.get(b.vehicleId), req));
  }

  async listBookings(userId, q = {}, req = null) {
    const conditions = [`"userId" = $1`];
    const params = [userId];
    if (q.status) {
      params.push(q.status);
      conditions.push(`"status" = $${params.length}`);
    }
    const limit = q.limit !== undefined && q.limit !== '' && !Number.isNaN(Number(q.limit))
      ? Math.max(1, Number(q.limit))
      : 10;
    const page = q.page !== undefined && q.page !== '' && !Number.isNaN(Number(q.page))
      ? Math.max(1, Number(q.page))
      : 1;
    const offset = (page - 1) * limit;

    const whereSql = conditions.join(' AND ');
    const [countRow, rows] = await Promise.all([
      queryOne(`SELECT COUNT(*)::int AS total FROM "Bookings" WHERE ${whereSql}`, params),
      queryAll(
        `SELECT * FROM "Bookings" WHERE ${whereSql} ORDER BY "createdAt" DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset],
      ),
    ]);
    const totalItems = Number(countRow?.total ?? rows.length);
    const data = await this._enrichBookings(rows, req);
    return {
      data,
      pagination: {
        totalItems,
        totalPages: Math.ceil(totalItems / limit) || 1,
        currentPage: page,
        pageSize: limit,
      },
    };
  }

  async getBookingById(id, requestingUserId = null, req = null) {
    const b = await this.models.Booking.findByPk(id);
    if (!b) throw new EvBookingError('Booking not found', 404, 'BOOKING_NOT_FOUND');
    if (
      isOwnershipChecksEnabled() &&
      requestingUserId &&
      b.userId &&
      String(b.userId) !== String(requestingUserId) &&
      !isElevatedRole(req)
    ) {
      throw new EvBookingError('Forbidden', 403, 'FORBIDDEN');
    }
    const [u, s, ch, v] = await Promise.all([
      b.userId ? this.models.User.findByPk(b.userId).catch(() => null) : null,
      b.stationId ? this.models.Station.findByPk(b.stationId).catch(() => null) : null,
      b.chargerId ? this.models.Charger.findByPk(b.chargerId).catch(() => null) : null,
      b.vehicleId ? this.models.Vehicle.findByPk(b.vehicleId).catch(() => null) : null,
    ]);
    return {
      ...b,
      userDetails: u || null,
      stationDetails: s || null,
      chargerDetails: ch || null,
      vehicleDetails: v || null,
    };
  }

  async getBookingDetail(id, requestingUserId = null, req = null) {
    const b = await this.models.Booking.findByPk(id);
    if (!b) throw new EvBookingError('Booking not found', 404, 'BOOKING_NOT_FOUND');
    if (
      isOwnershipChecksEnabled() &&
      requestingUserId &&
      b.userId &&
      String(b.userId) !== String(requestingUserId) &&
      !isElevatedRole(req)
    ) {
      throw new EvBookingError('Forbidden', 403, 'FORBIDDEN');
    }
    const [u, st, ch, veh, inv, ref] = await Promise.all([
      b.userId ? this.models.User.findByPk(b.userId).catch(() => null) : null,
      b.stationId ? this.models.Station.findByPk(b.stationId).catch(() => null) : null,
      b.chargerId ? this.models.Charger.findByPk(b.chargerId).catch(() => null) : null,
      b.vehicleId ? this.models.Vehicle.findByPk(b.vehicleId).catch(() => null) : null,
      queryOne(`SELECT * FROM "Invoices" WHERE "bookingId" = $1 LIMIT 1`, [b.id]).catch(() => null),
      queryOne(`SELECT * FROM "Refunds" WHERE "bookingId" = $1 ORDER BY "createdAt" DESC LIMIT 1`, [b.id]).catch(() => null),
    ]);

    const displayBookingId =
      b.bookingCode ||
      b.displayBookingId ||
      `BK-${new Date(b.createdAt || Date.now()).getFullYear()}-${String(b.id).slice(0, 6).toUpperCase()}`;
    const status = String(b.status || 'completed').toLowerCase();
    const ratePerKwh = Number(b.ratePerKwh || st?.pricePerUnit || b.pricePerKwh || 0);

    let energyKwh = Number(
      b.energy ??
        b.unitsConsumed ??
        (['upcoming', 'confirmed'].includes(status) ? (b.unitsEntitled ?? b.limitKwh) : 0) ??
        0,
    );
    if (status !== 'cancelled' && status !== 'failed' && energyKwh === 0 && b.energyCharge && ratePerKwh > 0) {
      energyKwh = Math.round((Number(b.energyCharge) / ratePerKwh) * 100) / 100;
    }

    const isCancelledOrZero =
      status === 'cancelled' ||
      status === 'failed' ||
      (Number(b.energy ?? b.unitsConsumed ?? 0) === 0 &&
        Number(b.actualAmount || 0) === 0 &&
        (Number(b.refundedAmount || 0) > 0 || b.paymentStatus === 'refunded'));

    let durationMins = 0;
    if (isCancelledOrZero) {
      durationMins = 0;
    } else if (['upcoming', 'confirmed'].includes(status)) {
      durationMins = Number(b.estimatedStayMinutes ?? b.durationMinutes ?? 0);
      if (durationMins === 0 && b.startTime && b.endTime) {
        durationMins = Math.max(0, Math.round((new Date(b.endTime).getTime() - new Date(b.startTime).getTime()) / 60000));
      }
    } else {
      durationMins = Number(b.durationMinutes ?? b.durationMins ?? 0);
      if (durationMins === 0 && b.startTime && b.endTime && energyKwh > 0) {
        durationMins = Math.max(0, Math.round((new Date(b.endTime).getTime() - new Date(b.startTime).getTime()) / 60000));
      }
    }

    let energyCharge = 0;
    let sessionCharge = 0;
    let convenienceFee = 0;
    let subtotal = 0;
    const gstPercent = Number(b.gstPercent ?? inv?.gstPercent ?? 18);
    let gstAmount = 0;
    let cgstAmount = 0;
    let sgstAmount = 0;
    let totalAmountNum = 0;

    if (!isCancelledOrZero) {
      energyCharge = Number(b.energyCharge ?? 0);
      if (energyCharge === 0 && energyKwh > 0 && ratePerKwh > 0) {
        energyCharge = Number((energyKwh * ratePerKwh).toFixed(2));
      }
      sessionCharge = Number(b.sessionCharge ?? 0);
      convenienceFee = Number(b.convenienceFee ?? 0);
      subtotal = Number((energyCharge + sessionCharge + convenienceFee).toFixed(2));
      if (subtotal > 0) {
        gstAmount = b.gstAmount != null ? Number(b.gstAmount) : Number((subtotal * (gstPercent / 100)).toFixed(2));
        cgstAmount = Math.round((gstAmount / 2) * 100) / 100;
        sgstAmount = Math.round((gstAmount - cgstAmount) * 100) / 100;
      }
      if (status === 'completed') {
        totalAmountNum =
          b.actualAmount != null && b.actualAmount !== ''
            ? Number(b.actualAmount)
            : inv?.totalAmount != null
              ? Number(inv.totalAmount)
              : Number((subtotal + gstAmount).toFixed(2));
      } else {
        totalAmountNum = Number(
          b.currentCost || b.actualAmount || (energyKwh > 0 ? subtotal + gstAmount : b.amountReserved || b.amount || 0),
        );
      }
    } else {
      totalAmountNum = Number(b.actualAmount || 0);
      energyKwh = 0;
      durationMins = 0;
    }

    const amountStr = totalAmountNum.toFixed(2);
    const [amountInt, amountDec] = amountStr.split('.');

    const startDateObj = b.startTime ? new Date(b.startTime) : b.createdAt ? new Date(b.createdAt) : new Date();
    let endDateObj;
    if (isCancelledOrZero) {
      if (b.endTime) {
        const rawEnd = new Date(b.endTime);
        const stayMins = Number(b.estimatedStayMinutes || 60);
        const slotEndExpected = new Date(startDateObj.getTime() + stayMins * 60000);
        const isScheduledSlotEnd =
          Math.abs(rawEnd.getTime() - slotEndExpected.getTime()) < 5000 ||
          (b.updatedAt ? rawEnd.getTime() > new Date(b.updatedAt).getTime() + 60000 : false);
        const fallbackEnd = isScheduledSlotEnd ? (b.updatedAt ? new Date(b.updatedAt) : startDateObj) : rawEnd;
        endDateObj = fallbackEnd.getTime() >= startDateObj.getTime() ? fallbackEnd : startDateObj;
      } else {
        endDateObj = b.updatedAt ? new Date(b.updatedAt) : startDateObj;
      }
    } else {
      endDateObj = b.endTime ? new Date(b.endTime) : new Date(startDateObj.getTime() + durationMins * 60000);
    }

    const dateLabel = startDateObj.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    const formatTimeLower = (d) => {
      const dt = new Date(d);
      if (Number.isNaN(dt.getTime())) return '';
      return dt
        .toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true })
        .toLowerCase();
    };
    const timeLabel = `${formatTimeLower(startDateObj)} - ${formatTimeLower(endDateObj)}`;

    let resolvedConnectorName = null;
    let singleConnectorType = null;
    let resolvedPower = null;
    const rawConnId =
      b.connectorId !== undefined && b.connectorId !== null && b.connectorId !== ''
        ? Number.isNaN(Number(b.connectorId))
          ? null
          : Number(b.connectorId)
        : null;

    const chargerConnectors = Array.isArray(ch?.connectors) ? ch.connectors : [];
    if (chargerConnectors.length > 0) {
      const matchedConn =
        rawConnId !== null
          ? chargerConnectors.find((c) => Number(c.connectorId ?? c.id) === rawConnId)
          : b.connectorId
            ? chargerConnectors.find((c) => String(c.id) === String(b.connectorId) || String(c.connectorId) === String(b.connectorId))
            : null;
      if (matchedConn) {
        if (typeof matchedConn.name === 'string' && matchedConn.name.trim()) resolvedConnectorName = matchedConn.name.trim();
        else if (typeof matchedConn.label === 'string' && matchedConn.label.trim()) resolvedConnectorName = matchedConn.label.trim();
        if (matchedConn.type || matchedConn.connectorType || matchedConn.plugType) {
          singleConnectorType = extractString(matchedConn.type || matchedConn.connectorType || matchedConn.plugType);
        }
        if (matchedConn.maxPower || matchedConn.power) resolvedPower = Number(matchedConn.maxPower || matchedConn.power);
      }
    }

    if (b.connectorId) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(b.connectorId));
      if (isUuid) {
        const ctRec = await this.models.ConnectorType.findByPk(b.connectorId).catch(() => null);
        if (ctRec) {
          if (!singleConnectorType) singleConnectorType = extractString(ctRec.connectorType);
          if (ctRec.capacity && !resolvedPower) {
            const m = String(ctRec.capacity).match(/(\d+(\.\d+)?)/);
            if (m) resolvedPower = parseFloat(m[1]);
          }
        }
      } else if (rawConnId !== null && b.chargerId) {
        const ctRecs = (await this.models.ConnectorType.findAll({ where: { chargerId: b.chargerId }, orderBy: [['createdAt', 'ASC']] }).catch(() => [])) || [];
        const ctRec = ctRecs[rawConnId - 1];
        if (ctRec) {
          if (!singleConnectorType) singleConnectorType = extractString(ctRec.connectorType);
          if (ctRec.capacity && !resolvedPower) {
            const m = String(ctRec.capacity).match(/(\d+(\.\d+)?)/);
            if (m) resolvedPower = parseFloat(m[1]);
          }
        }
      }
    }

    if (!resolvedConnectorName && b.connectorName) {
      const bName = String(b.connectorName).trim();
      const chName = ch?.name ? String(ch.name).trim() : '';
      const stName = st?.name ? String(st.name).trim() : '';
      if (bName && bName.toLowerCase() !== chName.toLowerCase() && bName.toLowerCase() !== stName.toLowerCase()) {
        resolvedConnectorName = bName;
      }
    }
    if (!resolvedConnectorName && b.connectorLabel) resolvedConnectorName = String(b.connectorLabel).trim();
    if (!resolvedConnectorName) {
      resolvedConnectorName = rawConnId !== null && rawConnId > 0 ? `Gun ${rawConnId}` : b.connectorId ? `Connector ${b.connectorId}` : 'Gun 1';
    }
    if (!singleConnectorType && b.connectorType) {
      const sp = splitConnectors(b.connectorType);
      singleConnectorType = sp.length > 1 ? sp[(rawConnId > 0 ? rawConnId - 1 : 0)] || sp[0] : extractString(b.connectorType);
    }
    if (!singleConnectorType && ch?.connectorType) {
      const sp = splitConnectors(ch.connectorType);
      singleConnectorType = sp.length > 1 ? sp[(rawConnId > 0 ? rawConnId - 1 : 0)] || sp[0] : extractString(ch.connectorType);
    }
    if (!singleConnectorType) singleConnectorType = 'CCS2';

    const powerKw = resolvedPower || ch?.power || ch?.powerRatingKw || b.power || 0;
    const connectorSummary = `${resolvedConnectorName}${powerKw > 0 ? ` • ${powerKw}kW Fast Charge` : ''}`;

    const invoiceId =
      inv?.invoiceNumber ||
      inv?.id ||
      b.invoiceNo ||
      b.invoiceId ||
      `INV-${new Date(b.createdAt || Date.now()).getFullYear()}-${String(b.id).slice(0, 6).toUpperCase()}`;
    let refundAmount = Number(b.refundedAmount ?? b.refundAmount ?? ref?.amount ?? inv?.refundAmount ?? 0);
    if (refundAmount === 0 && (isCancelledOrZero || b.paymentStatus === 'refunded')) {
      const originalReserved = Number(b.amountReserved || b.amount || b.limitAmount || 0);
      const charged = Number(b.actualAmount || 0);
      refundAmount = Math.max(0, Math.round((originalReserved - charged) * 100) / 100);
    }

    const host = req?.headers?.host || 'api.domain.com';
    const protocol = req?.protocol || 'https';
    const baseUrl = `${protocol}://${host}`;

    const lineItems = isCancelledOrZero
      ? [{ label: 'Charging Session (Cancelled / 0 kWh)', value: '₹0.00' }]
      : [
          { label: `Energy Charges (${energyKwh.toFixed(2)} kWh)`, value: `₹${energyCharge.toFixed(2)}` },
          ...(sessionCharge > 0 ? [{ label: 'Session Charges', value: `₹${sessionCharge.toFixed(2)}` }] : []),
          ...(convenienceFee > 0 ? [{ label: 'Convenience Fee', value: `₹${convenienceFee.toFixed(2)}` }] : []),
          ...(cgstAmount > 0 ? [{ label: `CGST (${gstPercent / 2}%)`, value: `₹${cgstAmount.toFixed(2)}` }] : []),
          ...(sgstAmount > 0 ? [{ label: `SGST (${gstPercent / 2}%)`, value: `₹${sgstAmount.toFixed(2)}` }] : []),
        ];

    return {
      bookingId: b.id,
      displayBookingId,
      status,
      station: {
        id: st?.id || b.stationId || '',
        name: st?.name || 'Charging Station',
        address: st?.address ? `${st.address}${st.city ? `, ${st.city}` : ''}${st.state ? `, ${st.state}` : ''}` : st?.location || 'N/A',
        image: st?.images?.[0] || st?.image || (st?.id ? resolveImageUrl(req, st.image) : null),
        rating: Number(st?.rating || 0),
        reviewCount: Number(st?.reviewCount || 0),
      },
      quickStats: [
        { label: 'Duration', value: `${durationMins}`, unit: 'min' },
        { label: 'Energy', value: energyKwh.toFixed(2), unit: 'kWh' },
        { label: 'Amount', value: `₹${amountInt}`, unit: `.${amountDec}` },
      ],
      sessionDetails: {
        dateLabel,
        timeLabel,
        startTime: formatTimeLower(startDateObj),
        endTime: formatTimeLower(endDateObj),
        connectorName: resolvedConnectorName,
        connectorType: singleConnectorType,
        connectorSummary,
        rateLabel: `₹${ratePerKwh.toFixed(2)} / kWh`,
      },
      vehicle: {
        id: veh?.id || b.vehicleId || '',
        name: veh ? `${veh.brand || ''} ${veh.model || ''}`.trim() : b.vehicleModel || b.vehiclePlate || 'EV',
        vehicleNumber: veh?.vehicleNumber || veh?.registrationNumber || b.vehiclePlate || 'N/A',
        brand: veh?.brand || 'N/A',
        model: veh?.model || b.vehicleModel || 'N/A',
        vehicleType: veh?.vehicleType || '4-Wheeler',
        batteryCapacity: veh?.batteryCapacity || 'N/A',
        ownerName: u?.name || veh?.ownerName || 'N/A',
        status: veh?.status || 'Active',
        image: veh?.image ? resolveImageUrl(req, veh.image) : null,
      },
      invoice: {
        invoiceId,
        status:
          isCancelledOrZero || b.paymentStatus === 'refunded'
            ? 'refunded'
            : String(inv?.status || b.paymentStatus || (status === 'completed' ? 'paid' : 'pending')).toLowerCase(),
        lineItems,
        totalAmountLabel: `₹${totalAmountNum.toFixed(2)}`,
        hasRefund: refundAmount > 0,
        refundAmountLabel: `₹${refundAmount.toFixed(2)}`,
        refundNote: 'Refunded to original payment method',
      },
      actions: {
        canDownloadInvoice: status === 'completed' || b.paymentStatus === 'paid' || b.paymentStatus === 'PAID' || inv?.status === 'paid',
        invoiceDownloadUrl: `${baseUrl}/data/ev/invoices/booking/${b.id}/download`,
        invoiceUrl: `${baseUrl}/data/ev/invoices/booking/${b.id}`,
        canRebook: true,
        canNavigate: status === 'confirmed' || status === 'upcoming',
        canRaiseTicket: true,
        supportUrl: `${baseUrl}/support/ticket?bookingId=${b.id}`,
      },
    };
  }

  async getUpcomingBookings(userId, req = null) {
    const rows = await queryAll(
      `SELECT * FROM "Bookings" WHERE "userId" = $1 AND "status" IN ('upcoming', 'confirmed') ORDER BY "startTime" ASC`,
      [userId],
    );
    return this._enrichBookings(rows, req);
  }

  async getCurrentBookings(userId, req = null) {
    const rows = await queryAll(
      `SELECT * FROM "Bookings" WHERE "userId" = $1 AND ("status" IN ('active', 'charging', 'starting', 'stopping') OR "isLive" = true) ORDER BY "startTime" DESC`,
      [userId],
    );
    return this._enrichBookings(rows, req);
  }

  async getCancelledBookings(userId, req = null) {
    const rows = await queryAll(
      `SELECT * FROM "Bookings" WHERE "userId" = $1 AND "status" = 'cancelled' ORDER BY "createdAt" DESC`,
      [userId],
    );
    return this._enrichBookings(rows, req);
  }

  async getBookingHistory(userId, q = {}, req = null) {
    const limit = Math.min(100, Math.max(1, Number(q.limit || 20)));
    const page = Math.max(1, Number(q.page || 1));
    const offset = q.offset !== undefined ? Number(q.offset) : (page - 1) * limit;
    const rows = await queryAll(
      `SELECT * FROM "Bookings" WHERE "userId" = $1 AND "status" IN ('completed', 'cancelled', 'failed') ORDER BY "createdAt" DESC LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );
    return this._enrichBookings(rows, req);
  }

  async quoteBooking(body = {}) {
    const station = await this.models.Station.findByPk(body.stationId);
    if (!station) throw new EvBookingError('Station not found', 404, 'STATION_NOT_FOUND');

    const charger = body.chargerId ? await this.models.Charger.findByPk(body.chargerId).catch(() => null) : null;
    const tenant = await this.models.Tenant.findOne().catch(() => null);
    const ratePerKwh = this._resolveRate(station, charger);

    const pricing = computeBookingPricing({
      station,
      tenant,
      ratePerKwh,
      units: body.units,
      power: body.power ?? charger?.power,
      estimatedStayMinutes: body.estimatedStayMinutes,
    });

    let discount = 0;
    let appliedOffer = null;
    if (body.offerCode) {
      const offer = await this.models.Offer.findOne({ where: { code: body.offerCode, status: 'active' } }).catch(() => null);
      if (offer && (offer.maxUses === 0 || offer.usedCount < offer.maxUses)) {
        discount = offer.discountType === 'percentage' ? (pricing.total * offer.value) / 100 : offer.value;
        discount = Math.round(discount * 100) / 100;
        appliedOffer = { id: offer.id, code: offer.code, title: offer.title, discount };
      }
    }

    const payable = Math.max(0, Math.round((pricing.total - discount) * 100) / 100);
    return { ...pricing, discount, offer: appliedOffer, payable, payableLabel: `₹${payable.toFixed(2)}` };
  }

  async _resolveOcppConnectionName(b) {
    if (!b.chargerId) return null;
    const charger = await queryOne(
      `SELECT "id", "ocppId", "name" FROM "Chargers" WHERE "id" = $1 OR "ocppId" = $1 OR "name" = $1 LIMIT 1`,
      [b.chargerId],
    ).catch(() => null);
    if (charger?.ocppId) return charger.ocppId;
    if (charger?.id) return charger.id;
    return b.chargerId;
  }

  async resolveOcppTarget(booking) {
    const name = await this._resolveOcppConnectionName(booking);
    if (!name) throw new Error('Charger connection identifier missing');
    const station = await queryOne(
      `SELECT "tenantId", "protocol" FROM "ChargingStations" WHERE "ocppConnectionName" = $1 LIMIT 1`, [name],
    );
    if (!station) throw new Error(`Charger not registered: ${name}`);
    const tenantId = station.tenantId ?? 1;
    const identifier = createIdentifier(tenantId, name);
    const cached = await this.cache?.get(identifier, CacheNamespace.Connections);
    if (this.cache && !cached) throw new Error(`Charger not connected: ${identifier}`);
    const connection = typeof cached === 'string' ? JSON.parse(cached) : cached;
    return { name, tenantId, protocol: connection?.protocol || station.protocol || OCPPVersion.OCPP1_6 };
  }

  async sendChargingCommand(target, action, payload, sender = this.ocppSender) {
    const { name, tenantId, protocol } = target;
    const correlationId = crypto.randomUUID();
    try {
      if (!sender?.sendCall || this.ocppRouter?.hasCommandConsumer(tenantId, name) === false) {
        throw new Error('No RabbitMQ consumer for charger commands');
      }
      const queued = await sender.sendCall(name, tenantId, protocol, action, payload, undefined, correlationId);
      if (!queued?.success) throw new Error(typeof queued?.payload === 'string' ? queued.payload : 'OCPP command was not published');

      // Match legacy AbstractModule.sendCall HTTP semantics (return immediately after AMQP publish)
      // while logging asynchronous charger rejections/timeouts once observed in cache.
      if (this.cache) {
        const deadline = Date.now() + Math.min(14, sender.config?.maxCallLengthSeconds || 14) * 1000;
        const pollOutcome = () => {
          Promise.resolve(this.cache.get(correlationId, name))
            .then((response) => {
              if (response != null) {
                const confirmation = typeof response === 'string' ? JSON.parse(response) : response;
                if (confirmation?.status && !['Accepted', 'Scheduled'].includes(confirmation.status)) {
                  this.logger.warn?.(
                    `[OCPP] tenant=${tenantId} charger=${name} action=${action} id=${correlationId} reason=Charger rejected command: ${confirmation.status}`,
                  );
                }
                return;
              }
              if (Date.now() >= deadline) {
                this.logger.warn?.(
                  `[OCPP] tenant=${tenantId} charger=${name} action=${action} id=${correlationId} reason=Charger command timed out waiting for ${action} confirmation`,
                );
                return;
              }
              const t = setTimeout(pollOutcome, 150);
              t.unref?.();
            })
            .catch(() => {});
        };
        const t0 = setTimeout(pollOutcome, 100);
        t0.unref?.();
      }
      return queued;
    } catch (error) {
      this.logger.warn?.(`[OCPP] tenant=${tenantId} charger=${name} action=${action} id=${correlationId} reason=${error.message}`);
      throw error;
    }
  }

  async _resolveNumericConnectorId(b) {
    if (!b.connectorId) return 1;
    const raw = String(b.connectorId).trim();
    const num = Number(raw);
    if (!Number.isNaN(num) && num > 0 && String(num) === raw) return num;
    const cRecs = b.chargerId
      ? await queryAll(`SELECT "id" FROM "ConnectorTypes" WHERE "chargerId" = $1 ORDER BY "createdAt" ASC`, [b.chargerId]).catch(() => [])
      : [];
    const idx = cRecs.findIndex((c) => c.id === raw);
    return idx >= 0 ? idx + 1 : 1;
  }

  async _verifyChargerConnected(b) {
    const ocppName = await this._resolveOcppConnectionName(b);
    if (!ocppName) return 'Charger connection identifier missing';
    const cs = await queryOne(`SELECT * FROM "ChargingStations" WHERE "ocppConnectionName" = $1 LIMIT 1`, [ocppName]).catch(() => null);
    if (cs && cs.isOnline === false) return 'Charger is currently offline or disconnected from the network';
    return null;
  }

  async createBooking(userId, body = {}, req = null) {
    const { stationId, chargerId, vehicleId, offerCode } = body;
    const charger = await this.models.Charger.findByPk(chargerId);
    const chStatus = String(charger?.status || '').toLowerCase();
    if (!charger || !['online', 'active', 'available', 'charging'].includes(chStatus)) {
      throw new EvBookingError('Charger not available', 400, 'CHARGER_UNAVAILABLE');
    }

    const station = await this.models.Station.findByPk(stationId);
    let finalConnectorType = extractString(charger.connectorType);

    if (body.connectorId) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(body.connectorId));
      const cRec = isUuid
        ? await this.models.ConnectorType.findByPk(body.connectorId).catch(() => null)
        : null;
      if (cRec) {
        if (!['active', 'available'].includes(String(cRec.status || '').toLowerCase())) {
          throw new EvBookingError(`Selected connector is not available (Current status: ${cRec.status || 'Unavailable'})`, 400);
        }
        finalConnectorType = extractString(cRec.connectorType);
      }
    }

    const connErr = await this._verifyChargerConnected({ stationId, chargerId, connectorId: body.connectorId });
    if (connErr) throw new EvBookingError(connErr, 400, 'CHARGER_OFFLINE');

    const stay = body.estimatedStayMinutes || 60;
    let start;
    if (body.startTime && String(body.startTime).trim().toLowerCase() !== 'string') {
      let rawStart = String(body.startTime).trim();
      if (!rawStart.endsWith('Z') && !/[+-]\d{2}:\d{2}$/.test(rawStart)) {
        rawStart = rawStart.includes('T') ? `${rawStart}+05:30` : `${rawStart.replace(' ', 'T')}+05:30`;
      }
      start = new Date(rawStart);
    } else if (body.date && body.slot) {
      const paddedSlot = body.slot.length === 4 ? `0${body.slot}` : body.slot;
      start = new Date(`${body.date}T${paddedSlot}:00+05:30`);
    } else {
      start = new Date();
    }

    if (Number.isNaN(start.getTime())) {
      throw new EvBookingError('Invalid date or startTime format.', 400, 'INVALID_TIME');
    }

    const isPast = process.env.NODE_ENV === 'test'
      ? start.getTime() < new Date('2025-01-01').getTime()
      : start.getTime() < Date.now() - 5 * 60_000;
    if (isPast) throw new EvBookingError('Cannot book a slot in the past.', 400, 'PAST_BOOKING');

    const end = new Date(start.getTime() + stay * 60_000);
    const tenant = await this.models.Tenant.findOne().catch(() => null);
    const ratePerKwh = this._resolveRate(station, charger);

    const pricing = computeBookingPricing({
      station,
      tenant,
      ratePerKwh,
      units: body.units,
      power: body.power ?? charger.power,
      estimatedStayMinutes: stay,
      targetAmount: body.amount != null ? Number(body.amount) : undefined,
    });

    let reserved = body.amount != null ? Number(body.amount) : pricing.total;
    let createWalletAudit = null;

    const booking = await withTransaction(async (tx) => {
      await queryOne(`SELECT "id" FROM "Chargers" WHERE "id" = $1 FOR UPDATE`, [chargerId], tx);

      if (vehicleId) {
        const vehicleActive = await queryAll(
          `SELECT "id" FROM "Bookings" WHERE "vehicleId" = $1 AND "status" IN ('active', 'upcoming')`,
          [vehicleId],
          tx,
        );
        if (vehicleActive.length > 0) {
          const targetVeh = await queryOne(`SELECT * FROM "Vehicles" WHERE "id" = $1`, [vehicleId], tx);
          const isDual = targetVeh && ['Buses', 'Trucks', 'Special Purpose Vehicles'].includes(targetVeh.vehicleType);
          const maxConcurrent = isDual ? 2 : 1;
          if (vehicleActive.length >= maxConcurrent) {
            throw new EvBookingError(
              isDual ? 'This vehicle can support a maximum of 2 simultaneous charging sessions.' : 'This vehicle already has an active charging session. Please complete it first.',
              400,
            );
          }
        }
      }

      const isOverlapping = await this.checkBookingOverlap(chargerId, body.connectorId, start, end, tx);
      if (isOverlapping) {
        throw new EvBookingError('This time slot is already booked. Please select a different time or connector.', 409, 'OVERLAP');
      }

      if (offerCode) {
        const offer = await queryOne(`SELECT * FROM "Offers" WHERE "code" = $1 AND "status" = 'active' LIMIT 1`, [offerCode], tx);
        if (offer && (offer.maxUses === 0 || offer.usedCount < offer.maxUses)) {
          reserved = offer.discountType === 'percentage' ? reserved - (reserved * offer.value) / 100 : reserved - offer.value;
          await query(`UPDATE "Offers" SET "usedCount" = COALESCE("usedCount", 0) + 1 WHERE "id" = $1`, [offer.id], tx);
        }
      }

      reserved = Math.max(0, Math.round(reserved * 100) / 100);

      const user = await queryOne(`SELECT * FROM "Users" WHERE "id" = $1 FOR UPDATE`, [userId], tx);
      if (!user) throw new EvBookingError('User not found', 404, 'USER_NOT_FOUND');

      const balance = Number(user.walletBalance) || 0;
      if (balance < reserved) {
        throw new EvBookingError(
          `Insufficient wallet balance. Available: ₹${balance.toFixed(2)}, Required: ₹${reserved.toFixed(2)}. Please top up your wallet.`,
          400,
          'INSUFFICIENT_BALANCE',
        );
      }

      const deducted = await query(
        `UPDATE "Users" SET "walletBalance" = "walletBalance" - $1, "updatedAt" = NOW() WHERE "id" = $2 AND "walletBalance" >= $1`,
        [reserved, userId],
        tx,
      );
      if (deducted.rowCount === 0) {
        throw new EvBookingError('Insufficient wallet balance or concurrent transaction lock. Please try again.', 400);
      }
      createWalletAudit = {
        beforeBalance: balance,
        afterBalance: Math.round((balance - reserved) * 100) / 100,
        reserved,
      };

      const vehicleObj = vehicleId ? await queryOne(`SELECT * FROM "Vehicles" WHERE "id" = $1`, [vehicleId], tx) : null;
      const bookingId = crypto.randomUUID();
      const bookingCode = generateBookingCode();
      const bookingTxId = formatStandardTransactionId(null, new Date());

      const created = await this.models.Booking.create(
        {
          id: bookingId,
          bookingCode,
          transactionId: bookingTxId,
          userId,
          stationId,
          chargerId,
          vehicleId: vehicleId || null,
          adminId: station?.adminId || null,
          ownerId: station?.ownerId || null,
          vehiclePlate: vehicleObj?.vehicleNumber || null,
          vehicleModel: vehicleObj ? [vehicleObj.brand, vehicleObj.model].filter(Boolean).join(' ') : null,
          startTime: start,
          endTime: end,
          status: 'confirmed',
          confirmedAt: new Date(),
          connectorId: body.connectorId || null,
          connectorType: finalConnectorType,
          connectorName: charger.name || null,
          power: body.power ?? charger.power,
          estimatedStayMinutes: stay,
          ratePerKwh: pricing.ratePerKwh,
          energyCharge: pricing.energyCharge,
          sessionCharge: pricing.sessionCharge,
          convenienceFee: pricing.convenienceFee,
          gstPercent: pricing.gstPercent,
          gstAmount: pricing.gstAmount,
          amount: reserved,
          amountReserved: reserved,
          limitAmount: reserved,
          limitKwh: pricing.units,
          reservedUntil: new Date(Date.now() + 10 * 60 * 1000),
          paymentStatus: 'completed',
          paidFrom: 'wallet',
        },
        { transaction: tx },
      );

      await this.models.WalletTransaction.create(
        {
          id: crypto.randomUUID(),
          userId,
          type: 'debit',
          amount: reserved,
          title: 'Charging Booking',
          category: 'booking',
          status: 'Success',
          description: 'Charging booking payment',
          reference: bookingId,
          paymentMode: 'Wallet',
        },
        { transaction: tx },
      );

      return created;
    });

    if (createWalletAudit) {
      logWalletTxn(this.logger, {
        direction: 'debit',
        userId,
        amount: createWalletAudit.reserved,
        beforeBalance: createWalletAudit.beforeBalance,
        afterBalance: createWalletAudit.afterBalance,
        reason: 'Booking wallet hold',
        referenceId: booking.id,
      });
    }
    emitDomainLog(
      this.logger,
      'charging',
      'info',
      `[CHARGING] Booking created booking=${booking.id} station=${stationId} charger=${chargerId} reserved=₹${Number(booking.amountReserved || booking.amount || 0).toFixed(2)}`,
      { userId: String(userId), stationId: String(stationId), chargerId: String(chargerId), bookingId: String(booking.id) },
    );

    await this.invoiceService.ensureBookingInvoice({ ...booking, paymentStatus: 'completed', paidFrom: 'wallet' }).catch(() => {});

    this.liveSessionEmitter?.emitBookingCreated?.({
      bookingId: booking.id,
      userId,
      stationId,
      chargerId,
      connectorId: booking.connectorId,
      startTime: new Date(booking.startTime || start).toISOString(),
      amount: booking.amount || 0,
      status: booking.status,
    });

    return { booking: toBookingCard(booking, station, null, req) };
  }

  async cancelBooking(id, requestingUserId = null, req = null) {
    const b = await this.models.Booking.findByPk(id);
    if (!b) throw new EvBookingError('Booking not found', 404, 'BOOKING_NOT_FOUND');
    if (requestingUserId && b.userId && b.userId !== requestingUserId) {
      throw new EvBookingError('You are not authorized to cancel this booking', 403, 'FORBIDDEN');
    }
    if (!['upcoming', 'confirmed'].includes(b.status)) {
      throw new EvBookingError('Only upcoming bookings can be cancelled', 400, 'INVALID_STATUS');
    }

    const now = new Date();

    const updated = await withTransaction(async (tx) => {
      const current = await queryOne('SELECT * FROM "Bookings" WHERE "id" = $1 FOR UPDATE', [id], tx);
      if (!current || !['upcoming', 'confirmed'].includes(current.status)) {
        throw new EvBookingError('Only upcoming bookings can be cancelled', 400);
      }
      if (current.paymentStatus === 'processing') {
        throw new EvBookingError('PayU payment is awaiting confirmation', 409, 'PAYMENT_PENDING');
      }
      const refundAmount = Math.round(Number(current.amountReserved || current.amount || 0) * 100) / 100;
      const updRes = await query(
        `UPDATE "Bookings"
         SET "status" = 'cancelled', "isLive" = false, "endTime" = $1, "durationMinutes" = 0,
             "paymentStatus" = $2, "refundedAmount" = $3, "updatedAt" = NOW()
         WHERE "id" = $4 AND "status" IN ('upcoming', 'confirmed')
         RETURNING *`,
        [now, refundAmount > 0 ? 'refunded' : current.paymentStatus, refundAmount, b.id],
        tx,
      );
      if (updRes.rowCount === 0) {
        throw new EvBookingError('Only upcoming bookings can be cancelled', 400);
      }

      if (refundAmount > 0 && b.userId && current.paymentStatus === 'completed') {
        await query(
          `UPDATE "Users" SET "walletBalance" = COALESCE("walletBalance", 0) + $1, "updatedAt" = NOW() WHERE "id" = $2`,
          [refundAmount, b.userId],
          tx,
        );
        await this.models.WalletTransaction.create(
          {
            id: crypto.randomUUID(),
            userId: b.userId,
            type: 'credit',
            amount: refundAmount,
            title: 'Session Refund',
            category: 'refund',
            status: 'Success',
            description: 'Booking cancellation refund',
            reference: b.id,
            paymentMode: 'Wallet',
          },
          { transaction: tx },
        );
        await this.models.Refund.create(
          {
            id: crypto.randomUUID(),
            bookingId: b.id,
            userId: b.userId,
            amount: refundAmount,
            reason: 'Booking cancelled by user — auto-refund to wallet',
            status: 'approved',
          },
          { transaction: tx },
        );
      }
      return updRes.rows[0];
    });

    if (Number(updated.refundedAmount || 0) > 0 && b.userId && updated.paymentStatus === 'refunded') {
      const afterUser = await this.models.User.findByPk(b.userId).catch(() => null);
      const afterBal = afterUser?.walletBalance != null ? Number(afterUser.walletBalance) : undefined;
      const amt = Number(updated.refundedAmount);
      const beforeBal = afterBal != null ? Math.round((afterBal - amt) * 100) / 100 : undefined;
      logWalletTxn(this.logger, {
        direction: 'credit',
        userId: b.userId,
        amount: amt,
        beforeBalance: beforeBal,
        afterBalance: afterBal,
        reason: 'Booking cancellation refund',
        referenceId: b.id,
      });
    }
    emitDomainLog(this.logger, 'charging', 'info', `[CHARGING] Booking cancelled booking=${b.id} refund=₹${Number(updated.refundedAmount || 0).toFixed(2)}`, {
      bookingId: String(b.id),
      userId: b.userId ? String(b.userId) : undefined,
    });

    return {
      booking: toBookingCard(updated, null, null, req),
      refundAmount: Number(updated.refundedAmount || 0),
      refundLabel: Number(updated.refundedAmount) > 0 ? `?${Number(updated.refundedAmount).toFixed(2)} refunded to wallet` : null,
    };
  }

  async rebookBooking(userId, id, body = {}, req = null) {
    const oldBooking = await this.models.Booking.findByPk(id);
    if (!oldBooking) throw new EvBookingError('Booking not found', 404, 'BOOKING_NOT_FOUND');
    if (
      isOwnershipChecksEnabled() &&
      userId &&
      oldBooking.userId &&
      String(oldBooking.userId) !== String(userId) &&
      !isElevatedRole(req)
    ) {
      throw new EvBookingError('Forbidden', 403, 'FORBIDDEN');
    }
    return this.createBooking(
      userId,
      {
        stationId: body.stationId || oldBooking.stationId,
        chargerId: body.chargerId || oldBooking.chargerId,
        connectorId: body.connectorId || oldBooking.connectorId,
        vehicleId: body.vehicleId || oldBooking.vehicleId,
        estimatedStayMinutes: body.estimatedStayMinutes || oldBooking.estimatedStayMinutes || 60,
        startTime: body.startTime,
        date: body.date,
        slot: body.slot,
        amount: body.amount,
      },
      req,
    );
  }

  async payBooking(userId, id, body = {}, req = null) {
    const b = await this.models.Booking.findByPk(id);
    if (!b) throw new EvBookingError('Booking not found', 404, 'BOOKING_NOT_FOUND');
    if (userId && b.userId && b.userId !== userId) {
      throw new EvBookingError('You are not authorized to pay for this booking', 403, 'FORBIDDEN');
    }
    const station = b.stationId ? await this.models.Station.findByPk(b.stationId).catch(() => null) : null;

    const method = body.method || 'wallet';
    let payWalletAudit = null;
    const { updated, paidFrom, amount, alreadyPaid } = await withTransaction(async (tx) => {
      const b = await queryOne(`SELECT * FROM "Bookings" WHERE "id" = $1 FOR UPDATE`, [id], tx);
      if (!b) throw new EvBookingError('Booking not found', 404, 'BOOKING_NOT_FOUND');
      if (b.paymentStatus === 'completed') return { updated: b, paidFrom: b.paidFrom, alreadyPaid: true };
      if (b.paymentStatus === 'processing') {
        throw new EvBookingError('PayU payment is awaiting confirmation', 409, 'PAYMENT_PENDING');
      }
      const amount = Math.round((b.amountReserved || b.amount || 0) * 100) / 100;
      let paidFrom = 'upi';

      if (method === 'wallet') {
        const user = await queryOne(`SELECT * FROM "Users" WHERE "id" = $1 FOR UPDATE`, [b.userId], tx);
        if (!user) throw new EvBookingError('User not found', 404, 'USER_NOT_FOUND');
        const beforeBal = Number(user.walletBalance) || 0;
        if (beforeBal < amount) {
          throw new EvBookingError('Insufficient wallet balance. Please add money to your wallet.', 400);
        }
        await query(
          `UPDATE "Users" SET "walletBalance" = "walletBalance" - $1, "updatedAt" = NOW() WHERE "id" = $2`,
          [amount, b.userId],
          tx,
        );
        payWalletAudit = {
          userId: b.userId,
          amount,
          beforeBalance: beforeBal,
          afterBalance: Math.round((beforeBal - amount) * 100) / 100,
        };
        await this.models.WalletTransaction.create(
          {
            id: crypto.randomUUID(),
            userId: b.userId,
            type: 'debit',
            amount,
            title: 'Charging Booking',
            category: 'booking',
            status: 'Success',
            description: 'Charging booking payment',
            reference: b.id,
            paymentMode: 'Wallet',
          },
          { transaction: tx },
        );
        paidFrom = 'wallet';
      } else if (method === 'card') {
        if (body.paymentMethodId) {
          const card = await this.models.SavedCard.findByPk(body.paymentMethodId, { transaction: tx });
          if (!card || card.userId !== b.userId) throw new EvBookingError('Saved card not found', 404, 'CARD_NOT_FOUND');
        }
        paidFrom = 'card';
      }

      const updated = await this.models.Booking.updateByPk(b.id, {
        paymentStatus: 'completed',
        status: 'confirmed',
        paidFrom,
        confirmedAt: b.confirmedAt || new Date(),
        updatedAt: new Date(),
      }, { transaction: tx });
      return { updated, paidFrom, amount };
    });
    if (alreadyPaid) {
      return { message: 'Booking already paid', paymentStatus: 'completed', paidFrom, booking: toBookingCard(updated, station, null, req) };
    }
    if (payWalletAudit) {
      logWalletTxn(this.logger, {
        direction: 'debit',
        ...payWalletAudit,
        reason: 'Booking wallet payment',
        referenceId: id,
      });
    }
    emitDomainLog(this.logger, 'payment', 'info', `[Booking Payment] Paid booking=${id} method=${paidFrom} amount=₹${Number(amount).toFixed(2)}`, {
      bookingId: String(id),
      userId: userId ? String(userId) : undefined,
    });
    const invoice = await this.invoiceService.ensureBookingInvoice({ ...updated, paymentStatus: 'completed', paidFrom }).catch(() => null);

    return {
      message: 'Payment successful',
      paymentStatus: 'completed',
      paidFrom,
      amount,
      amountLabel: `₹${amount.toFixed(2)}`,
      booking: toBookingCard(updated, station, null, req),
      invoice,
    };
  }

  async getSessionCompletedSummary(id, requestingUserId = null, req = null) {
    const b = await this.models.Booking.findByPk(id);
    if (!b) throw new EvBookingError('Session not found', 404, 'NOT_FOUND');
    if (
      isOwnershipChecksEnabled() &&
      requestingUserId &&
      b.userId &&
      String(b.userId) !== String(requestingUserId) &&
      !isElevatedRole(req)
    ) {
      throw new EvBookingError('Forbidden', 403, 'FORBIDDEN');
    }
    const s = b.stationId ? await this.models.Station.findByPk(b.stationId).catch(() => null) : null;

    const startDt = b.startTime || b.createdAt;
    const endDt = b.endTime || b.updatedAt;
    const formatDateIn = (d) => {
      if (!d) return '';
      const dt = new Date(d);
      if (Number.isNaN(dt.getTime())) return '';
      return dt.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
    };
    const formatTimeIn = (d) => {
      if (!d) return '';
      const dt = new Date(d);
      if (Number.isNaN(dt.getTime())) return '';
      return dt.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });
    };
    const dateStr = formatDateIn(startDt);
    const startTimeStr = formatTimeIn(startDt);
    const endTimeStr = endDt ? formatTimeIn(endDt) : '';
    const sessionTimeLabel = endDt && endTimeStr ? `${dateStr}, ${startTimeStr} - ${endTimeStr}` : `${dateStr}, ${startTimeStr}`;
    const connectorLabel = [b.connectorType, b.connectorName ? `(${b.connectorName})` : null].filter(Boolean).join(' ');

    const invoice = await this.invoiceService.ensureBookingInvoice(b);
    const estimated = Number(b.amountReserved || b.amount || invoice.totalAmount || 0);
    const actual = Number(invoice.totalAmount ?? b.actualAmount ?? 0);
    const refund = Number(
      invoice.refundAmount != null
        ? invoice.refundAmount
        : b.refundedAmount != null
          ? b.refundedAmount
          : Math.max(0, Math.round((estimated - actual) * 100) / 100),
    );
    const paidFromWallet = Number(b.paidFrom === 'wallet' ? estimated : actual);

    return {
      bookingId: b.bookingCode || b.id,
      bookingCode: b.bookingCode || b.id,
      sessionSummary: {
        bookingId: b.bookingCode || b.id,
        stationName: s?.name || 'Unknown Station',
        connector: connectorLabel || 'Unknown',
        sessionTime: sessionTimeLabel,
        energyDelivered: `${invoice.chargingQuantity ?? b.energy ?? 0} kWh`,
      },
      paymentSummary: {
        totalAmountEstimated: `₹${estimated.toFixed(2)}`,
        actualAmountCharged: `₹${actual.toFixed(2)}`,
        refundedToWallet: `₹${refund.toFixed(2)}`,
        paidFromWallet: `₹${paidFromWallet.toFixed(2)}`,
        walletRefundMessage: 'The refund has been credited to your wallet. It may take a few minutes to reflect',
      },
      invoice,
    };
  }

  async getBookingSummary(id, requestingUserId = null, req = null) {
    const b = await this.models.Booking.findByPk(id);
    if (!b) throw new EvBookingError('Booking not found', 404, 'BOOKING_NOT_FOUND');
    if (
      isOwnershipChecksEnabled() &&
      requestingUserId &&
      b.userId &&
      String(b.userId) !== String(requestingUserId) &&
      !isElevatedRole(req)
    ) {
      throw new EvBookingError('Forbidden', 403, 'FORBIDDEN');
    }
    const [station, vehicle, charger] = await Promise.all([
      b.stationId ? this.models.Station.findByPk(b.stationId).catch(() => null) : null,
      b.vehicleId ? this.models.Vehicle.findByPk(b.vehicleId).catch(() => null) : null,
      b.chargerId ? this.models.Charger.findByPk(b.chargerId).catch(() => null) : null,
    ]);
    const startDt = b.startTime ? new Date(b.startTime) : null;
    const dateLabel = startDt
      ? startDt.toLocaleDateString('en-IN', {
          timeZone: 'Asia/Kolkata',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          weekday: 'long',
        })
      : null;
    const timeSlotLabel = formatTimeString(b.startTime, b.endTime);
    const connType = extractString(b.connectorType);
    const isDc = (charger?.type || '').toUpperCase() === 'DC' || /dc|ccs|chademo/i.test(connType || '');
    const chargingType = isDc ? 'DC Fast Charging' : 'AC Charging';
    const gunLabel = [b.connectorName, connType ? `${connType} - ${isDc ? 'DC Fast' : 'AC'}` : null]
      .filter(Boolean)
      .join(' • ');

    let hold = null;
    if (b.reservedUntil) {
      const secondsLeft = Math.max(0, Math.floor((new Date(b.reservedUntil).getTime() - Date.now()) / 1000));
      const mm = Math.floor(secondsLeft / 60);
      const ss = secondsLeft % 60;
      hold = {
        reservedUntil: b.reservedUntil,
        secondsLeft,
        expired: secondsLeft <= 0,
        label: `${mm.toString().padStart(2, '0')}:${ss.toString().padStart(2, '0')} mins`,
      };
    }

    const cur = '₹';
    const total = Number(b.amountReserved || b.amount || 0);
    const energyCharge = Number(b.energyCharge || 0);
    const sessionCharge = Number(b.sessionCharge || 0);
    const convenienceFee = Number(b.convenienceFee || 0);
    const gstPercent = Number(b.gstPercent ?? 18);
    const gstAmount = Number(b.gstAmount || 0);
    const rate = Number(b.ratePerKwh || station?.priceDC || station?.pricePerUnit || 0);

    return {
      id: b.id,
      bookingCode: b.bookingCode,
      status: b.status,
      paymentStatus: b.paymentStatus,
      hold,
      station: station
        ? {
            id: station.id,
            name: station.name,
            address: [station.address, station.city, station.state, station.pincode].filter(Boolean).join(', '),
            image: resolveImageUrl(station.image, req),
            lat: station.lat,
            lng: station.lng,
          }
        : null,
      bookingDetails: {
        dateLabel,
        timeSlotLabel,
        bookingCode: b.bookingCode,
        chargingGun: gunLabel || b.connectorName || null,
        chargingType,
        estimatedDurationLabel: formatDurationLabel(b.estimatedStayMinutes),
      },
      pricingSummary: {
        currency: 'INR',
        rateLabel: `${cur}${Number(rate).toFixed(2)}/kWh`,
        lines: [
          { label: `Energy Charges (${Number(rate).toFixed(2)}/kWh)`, amount: energyCharge, amountLabel: `${cur}${energyCharge.toFixed(2)}` },
          { label: 'Session Charges', amount: sessionCharge, amountLabel: `${cur}${sessionCharge.toFixed(2)}` },
          { label: 'Convenience Fee', amount: convenienceFee, amountLabel: `${cur}${convenienceFee.toFixed(2)}` },
          { label: `GST (${gstPercent}%)`, amount: gstAmount, amountLabel: `${cur}${gstAmount.toFixed(2)}` },
        ],
        total,
        totalLabel: `${cur}${Number(total).toFixed(2)}`,
      },
      vehicle: vehicle
        ? {
            id: vehicle.id,
            name: [vehicle.brand, vehicle.model].filter(Boolean).join(' '),
            vehicleNumber: vehicle.vehicleNumber,
          }
        : null,
    };
  }

  async getBookingItemById(id, requestingUserId = null, req = null) {
    const b = await this.models.Booking.findByPk(id);
    if (!b) throw new EvBookingError('Booking not found', 404, 'BOOKING_NOT_FOUND');
    if (
      isOwnershipChecksEnabled() &&
      requestingUserId &&
      b.userId &&
      String(b.userId) !== String(requestingUserId) &&
      !isElevatedRole(req)
    ) {
      throw new EvBookingError('Forbidden', 403, 'FORBIDDEN');
    }
    const [station, vehicle] = await Promise.all([
      b.stationId ? this.models.Station.findByPk(b.stationId).catch(() => null) : null,
      b.vehicleId ? this.models.Vehicle.findByPk(b.vehicleId).catch(() => null) : null,
    ]);
    return buildLegacySessionDetail(b, station, vehicle, req);
  }

  async getBookingReviewDetails(id, requestingUserId = null, req = null) {
    const b = await this.models.Booking.findByPk(id);
    if (!b) throw new EvBookingError('Booking not found', 404, 'BOOKING_NOT_FOUND');
    if (
      isOwnershipChecksEnabled() &&
      requestingUserId &&
      b.userId &&
      String(b.userId) !== String(requestingUserId) &&
      !isElevatedRole(req)
    ) {
      throw new EvBookingError('Forbidden', 403, 'FORBIDDEN');
    }
    const [station, vehicle, inv] = await Promise.all([
      b.stationId ? this.models.Station.findByPk(b.stationId).catch(() => null) : null,
      b.vehicleId ? this.models.Vehicle.findByPk(b.vehicleId).catch(() => null) : null,
      this.invoiceService.ensureBookingInvoice(b).catch(() => ({
        items: [],
        subTotal: Number(b.energyCharge || 0) + Number(b.sessionCharge || 0) + Number(b.convenienceFee || 0),
        totalAmount: Number(b.actualAmount || b.amountReserved || b.amount || 0),
        gstAmount: Number(b.gstAmount || 0),
        gstPercent: Number(b.gstPercent ?? 18),
        chargingQuantity: Number(b.energy || 0),
      })),
    ]);
    const s = station || {};
    const energyItem = inv?.items?.find((item) => item.description?.startsWith('Energy Charges'));
    const energyChargeVal = energyItem
      ? energyItem.amount
      : Math.max(0, Math.round(((inv?.subTotal || 0) - (Number(b.sessionCharge) || 0) - (Number(b.convenienceFee) || 0)) * 100) / 100);
    const bookingDate = b.startTime || b.createdAt || b.confirmedAt;
    const dateStr = formatDateString(bookingDate);
    const startTimeStr = formatTimeString(bookingDate);
    const endTimeStr = b.endTime ? formatTimeString(b.endTime) : '';
    const sessionTimeLabel = b.endTime && endTimeStr ? `${dateStr}, ${startTimeStr} - ${endTimeStr}` : `${dateStr}, ${startTimeStr}`;
    return {
      bookingId: b.id,
      bookingCode: b.bookingCode || b.id,
      displayBookingId: b.bookingCode || b.id,
      s,
      date: b.createdAt || b.confirmedAt,
      dateLabel: dateStr,
      timeLabel: formatTimeString(b.startTime || b.createdAt, b.endTime),
      sessionTime: sessionTimeLabel,
      startTime: b.startTime || b.createdAt,
      endTime: b.endTime || null,
      totalAmount: inv?.totalAmount,
      subTotal: inv?.subTotal,
      chargingType: extractString(b.connectorType),
      power: b.power,
      stationName: s.name || 'Unknown Station',
      stationAddress: s.address || 'Address not available',
      energyCharge: energyChargeVal,
      sessionCharge: Number(b.sessionCharge) || 0,
      convenienceFee: Number(b.convenienceFee) || 0,
      gstAmount: inv?.gstAmount,
      gstPercent: inv?.gstPercent,
      ratePerKwh: Number(b.ratePerKwh || s.pricePerUnit) || 0,
      chargingQuantity: inv?.chargingQuantity || b.energy || 0,
      invoice: inv,
      vehicleDetails: vehicle || null,
    };
  }

  async startCharging(bookingId, requestingUserId = null, body = {}, req = null) {
    const b = await this.models.Booking.findByPk(bookingId);
    if (!b) throw new EvBookingError('Booking not found', 404, 'BOOKING_NOT_FOUND');
    if (requestingUserId && b.userId && b.userId !== requestingUserId) {
      throw new EvBookingError('You are not authorized to start charging on this booking', 403, 'FORBIDDEN');
    }
    if (['completed', 'cancelled'].includes(b.status)) {
      throw new EvBookingError('This booking can no longer be charged', 400);
    }
    if (['starting', 'active', 'stopping'].includes(b.status) || b.isLive) {
      throw new EvBookingError('Charging is already in progress', 409);
    }
    if (b.paymentStatus !== 'completed') {
      throw new EvBookingError('Please complete the payment before starting charging', 400);
    }

    const connErr = await this._verifyChargerConnected(b);
    if (connErr) {
      this.logger.warn?.(`[OCPP] booking=${b.id} reason=${connErr}`);
      throw new EvBookingError(`Cannot start charging: ${connErr}`, 400);
    }

    const ocppNameCheck = await this._resolveOcppConnectionName(b);
    if (ocppNameCheck) {
      const evseIdCheck = await this._resolveNumericConnectorId(b);
      const cRec = await queryOne(
        `SELECT "status" FROM "Connectors" WHERE "ocppConnectionName" = $1 AND "connectorId" = $2 LIMIT 1`,
        [ocppNameCheck, evseIdCheck],
      ).catch(() => null);
      const allowedStatuses = ['preparing', 'available', 'occupied'];
      if (cRec && !allowedStatuses.includes(String(cRec.status || '').toLowerCase())) {
        throw new EvBookingError(`Cannot start charging: Connector is currently ${cRec.status || 'Unknown'}.`, 400);
      }
    }

    const claim = await query(
      `UPDATE "Bookings"
       SET "status" = 'starting', "isLive" = true, "isPaused" = false, "startTime" = NOW(),
           "initialBattery" = COALESCE("initialBattery", "chargePercent", 0), "updatedAt" = NOW()
       WHERE "id" = $1 AND "status" = $2 RETURNING *`,
      [b.id, b.status],
    );
    if (claim.rowCount === 0) {
      throw new EvBookingError('Charging is already starting or in progress', 409);
    }

    if (this.ocppSender) {
      try {
        const target = await this.resolveOcppTarget(b);
        const evseId = await this._resolveNumericConnectorId(b);
        const idToken = body.idToken || (b.userId ? `USR_${String(b.userId).replace(/[^a-zA-Z0-9]/g, '').slice(0, 15)}` : `BK_${String(b.id).replace(/[^a-zA-Z0-9]/g, '').slice(0, 15)}`);
        const idTokenType = body.idTokenType || 'ISO14443';
        await query(
          `INSERT INTO "Authorizations" ("tenantId", "idToken", "idTokenType", "status", "concurrentTransaction", "createdAt", "updatedAt")
           VALUES ($1, $2, $3, 'Accepted', true, NOW(), NOW())
           ON CONFLICT ("tenantId", "idToken", "idTokenType") DO UPDATE
           SET "status" = 'Accepted', "concurrentTransaction" = true, "updatedAt" = NOW()`,
          [target.tenantId || 1, idToken, idTokenType],
        ).catch(() => {});
        if (target.protocol === OCPPVersion.OCPP1_6) {
          await this.sendChargingCommand(target, OCPP_CallAction.RemoteStartTransaction, { connectorId: evseId, idTag: idToken });
        } else {
          await this.sendChargingCommand(target, OCPP_CallAction.RequestStartTransaction, {
            remoteStartId: crypto.randomInt(1, 2147483647),
            evseId,
            idToken: { idToken, type: idTokenType },
          });
        }
        emitDomainLog(this.logger, 'charging', 'info', `[CHARGING] Start requested booking=${b.id} userId=${b.userId || 'anon'} charger=${ocppNameCheck || b.chargerId || 'unknown'}`, {
        bookingId: String(b.id),
        userId: b.userId ? String(b.userId) : undefined,
        chargerId: ocppNameCheck || (b.chargerId ? String(b.chargerId) : undefined),
        stationId: b.stationId ? String(b.stationId) : undefined,
      });
    } catch (error) {
        emitDomainLog(this.logger, 'charging', 'warn', `[OCPP START] booking=${b.id} reason=${error.message}`, {
          bookingId: String(b.id),
        });
        if (!error.message.includes('timed out')) {
          await query(
            `UPDATE "Bookings" SET "status" = $2, "isLive" = $3, "isPaused" = $4, "startTime" = $5, "initialBattery" = $6
             WHERE "id" = $1 AND "status" = 'starting'`,
            [b.id, b.status, Boolean(b.isLive), Boolean(b.isPaused), b.startTime, b.initialBattery],
          );
        }
        throw new EvBookingError(`Charging request failed: ${error.message}`, 400);
      }
    } else {
      emitDomainLog(this.logger, 'charging', 'info', `[CHARGING] Start claimed (no-sender) booking=${b.id} userId=${b.userId || 'anon'}`, {
        bookingId: String(b.id),
      });
    }

    const timeoutGuard = setTimeout(async () => {
      try {
        const fresh = await this.models.Booking.findByPk(b.id);
        if (fresh && fresh.status === 'starting') {
          emitDomainLog(this.logger, 'charging', 'warn', `[START TIMEOUT GUARD] Booking ${b.id} still in 'starting' after 120s without StartTransaction. Cancelling and refunding.`, {
            bookingId: String(b.id),
          });
          await this.handleStartRejection(fresh, fresh, 'Charger accepted start command but failed to initiate charging session within 120 seconds.');
        }
      } catch (err) {
        emitDomainLog(this.logger, 'charging', 'error', `[START TIMEOUT GUARD ERROR] booking=${b.id}: ${err?.message || err}`, {
          bookingId: String(b.id),
          error: err instanceof Error ? err : undefined,
        });
      }
    }, 120000);
    timeoutGuard.unref?.();

    const updated = await this.models.Booking.findByPk(b.id) || claim.rows?.[0];
    const [station, vehicle, startUser] = await Promise.all([
      b.stationId ? this.models.Station.findByPk(b.stationId).catch(() => null) : null,
      b.vehicleId ? this.models.Vehicle.findByPk(b.vehicleId).catch(() => null) : null,
      b.userId ? this.models.User.findByPk(b.userId).catch(() => null) : null,
    ]);

    try {
      liveSessionEmitter.emitSessionStart({
        sessionId: b.id,
        userName: startUser?.name || 'EV Driver',
        stationId: b.stationId || b.chargerId || 'Unknown Station',
        location: station ? `${station.name}, ${station.city || ''}`.trim() : 'Unknown Location',
        energy: 0,
        power: b.power || station?.maxPower || 0,
        startTime: updated?.startTime || new Date(),
        status: 'starting',
      });
    } catch {
      // ignore socket emit failure
    }
    if (b.userId && this.models.EvNotification) {
      await this.models.EvNotification.create({
        id: crypto.randomUUID(),
        userId: b.userId,
        type: 'charging_start',
        title: 'Charging Start Alert',
        message: `Charging initiation requested at ${station?.name || 'the station'}`,
        isRead: false,
      }).catch(() => {});
    }

    return { booking: toBookingCard(updated || b, station, vehicle, req) };
  }

  async getLiveCharging(bookingId, requestingUserId = null, req = null) {
    const b = await this.models.Booking.findByPk(bookingId);
    if (!b) throw new EvBookingError('Booking not found', 404, 'BOOKING_NOT_FOUND');
    if (requestingUserId && b.userId && b.userId !== requestingUserId) {
      throw new EvBookingError('You are not authorized to view this charging session', 403, 'FORBIDDEN');
    }
    const [station, vehicle] = await Promise.all([
      b.stationId ? this.models.Station.findByPk(b.stationId).catch(() => null) : null,
      b.vehicleId ? this.models.Vehicle.findByPk(b.vehicleId).catch(() => null) : null,
    ]);
    const metrics = calculateSessionMetrics(b, station);
    const payload = formatLiveSessionResponse(b, station, vehicle, metrics, req);
    return GlobalResponse.success('Live charging session details retrieved successfully', payload);
  }

  async pauseCharging(bookingId, requestingUserId = null) {
    const b = await this.models.Booking.findByPk(bookingId);
    if (!b) throw new EvBookingError('Booking not found', 404, 'BOOKING_NOT_FOUND');
    if (requestingUserId && b.userId && b.userId !== requestingUserId) {
      throw new EvBookingError('You are not authorized to pause this charging session', 403, 'FORBIDDEN');
    }
    if (b.status !== 'active') {
      throw new EvBookingError('Cannot pause a non-active or completed booking', 400);
    }

    const res = await query(
      `UPDATE "Bookings" SET "isPaused" = true, "updatedAt" = NOW() WHERE "id" = $1 AND "status" = 'active' AND "isPaused" = false`,
      [b.id],
    );
    if (res.rowCount === 0) {
      throw new EvBookingError('Booking is already paused or no longer active', 409);
    }
    emitDomainLog(this.logger, 'charging', 'info', `[CHARGING] Paused booking=${b.id} userId=${b.userId || 'anon'}`, {
      bookingId: String(b.id),
    });

    this.broadcastLiveChargingFn(b.id).catch(() => {});
    return { bookingId: b.id, isPaused: true };
  }

  async resumeCharging(bookingId, requestingUserId = null) {
    const b = await this.models.Booking.findByPk(bookingId);
    if (!b) throw new EvBookingError('Booking not found', 404, 'BOOKING_NOT_FOUND');
    if (requestingUserId && b.userId && b.userId !== requestingUserId) {
      throw new EvBookingError('You are not authorized to resume this charging session', 403, 'FORBIDDEN');
    }
    if (b.status !== 'active') {
      throw new EvBookingError('Cannot resume a non-active or completed booking', 400);
    }

    const connErr = await this._verifyChargerConnected(b);
    if (connErr) {
      throw new EvBookingError(`Cannot resume charging: ${connErr}`, 400);
    }

    const res = await query(
      `UPDATE "Bookings" SET "isPaused" = false, "isLive" = true, "updatedAt" = NOW() WHERE "id" = $1 AND "status" = 'active' AND "isPaused" = true`,
      [b.id],
    );
    if (res.rowCount === 0) {
      throw new EvBookingError('Booking is already active or no longer resumable', 409);
    }

    if (this.smartCharging) {
      try {
        const target = await this.resolveOcppTarget(b);
        const evseId = await this._resolveNumericConnectorId(b);
        await this.sendChargingCommand(target, OCPP_CallAction.ClearChargingProfile,
          target.protocol === OCPPVersion.OCPP1_6
            ? { id: 101, connectorId: evseId, chargingProfilePurpose: 'TxProfile' }
            : { chargingProfileId: 101, chargingProfileCriteria: { evseId, chargingProfilePurpose: 'TxProfile' } },
          this.smartCharging,
        );
      } catch (error) {
        emitDomainLog(this.logger, 'charging', 'warn', `[OCPP RESUME] booking=${b.id} reason=${error.message}`, {
          bookingId: String(b.id),
        });
      }
    }
    emitDomainLog(this.logger, 'charging', 'info', `[CHARGING] Resumed booking=${b.id} userId=${b.userId || 'anon'}`, {
      bookingId: String(b.id),
    });
    this.broadcastLiveChargingFn(b.id).catch(() => {});
    return { bookingId: b.id, isPaused: false };
  }

  async stopCharging(bookingId, requestingUserId = null, body = {}, req = null) {
    const b = await this.models.Booking.findByPk(bookingId);
    if (!b) throw new EvBookingError('Booking not found', 404, 'BOOKING_NOT_FOUND');
    if (requestingUserId && b.userId && b.userId !== requestingUserId) {
      throw new EvBookingError('You are not authorized to stop this charging session', 403, 'FORBIDDEN');
    }

    if (b.status === 'stopping') {
      const stoppingDurationMs = Date.now() - (b.updatedAt ? new Date(b.updatedAt).getTime() : 0);
      if (stoppingDurationMs < 8000) {
        throw new EvBookingError('Stop already in progress, please wait', 409);
      }
    }
    if (['completed', 'cancelled', 'failed'].includes(b.status)) {
      throw new EvBookingError('Charging session has already ended', 409);
    }

    if (['active', 'starting', 'stopping'].includes(b.status)) {
      const claim = await query(
        `UPDATE "Bookings" SET "status" = 'stopping', "updatedAt" = NOW()
         WHERE "id" = $1 AND "status" = $2
           AND ("status" <> 'stopping' OR "updatedAt" < NOW() - INTERVAL '8 seconds')`,
        [b.id, b.status],
      );
      if (claim.rowCount === 0) {
        throw new EvBookingError('Charging session is already being stopped or is no longer active', 409);
      }
    }

    let chargerOffline = false;
    if (this.ocppSender && ['active', 'starting', 'stopping'].includes(b.status)) {
      const ocppConnectionName = await this._resolveOcppConnectionName(b).catch(() => null);
      let transaction = b.linkedTxDbId
        ? await queryOne(`SELECT "transactionId" FROM "Transactions" WHERE "id" = $1 AND "isActive" = true`, [b.linkedTxDbId])
        : null;
      if (!transaction && ocppConnectionName) {
        if (b.status === 'starting') {
          transaction = await queryOne(
            `SELECT "transactionId" FROM "Transactions" WHERE "ocppConnectionName" = $1 AND "isActive" = true AND "createdAt" >= $2 ORDER BY "createdAt" DESC LIMIT 1`,
            [ocppConnectionName, b.createdAt || new Date(0)],
          ).catch(() => null);
        } else {
          transaction = await queryOne(
            `SELECT "transactionId" FROM "Transactions" WHERE "ocppConnectionName" = $1 AND "isActive" = true ORDER BY "createdAt" DESC LIMIT 1`,
            [ocppConnectionName],
          ).catch(() => null);
        }
      }
      if (transaction?.transactionId) {
        try {
          const target = await this.resolveOcppTarget(b);
          const isV16 = target.protocol === OCPPVersion.OCPP1_6;
          const transactionId = isV16 ? Number(transaction.transactionId) : String(transaction.transactionId);
          recordSessionEndOrigin(b.id, 'user stop');
          recordSessionEndOrigin(String(transaction.transactionId), 'user stop');
          await this.sendChargingCommand(target,
            isV16 ? OCPP_CallAction.RemoteStopTransaction : OCPP_CallAction.RequestStopTransaction,
            { transactionId },
          );
          const fallbackTimer = setTimeout(async () => {
            try {
              const fresh = await this.models.Booking.findByPk(b.id);
              if (fresh && (fresh.status === 'stopping' || fresh.status === 'active')) {
                emitDomainLog(this.logger, 'charging', 'info', `[STOP FALLBACK TIMER] Booking ${b.id} still '${fresh.status}' after 45s. Finalizing locally.`, {
                  bookingId: String(b.id),
                });
                await this.safeFinalizeBookingWithRefund(fresh, Number(fresh.energy || 0));
              }
            } catch (fbErr) {
              emitDomainLog(this.logger, 'charging', 'error', `[STOP FALLBACK TIMER ERROR] booking=${b.id}: ${fbErr?.message || fbErr}`, {
                bookingId: String(b.id),
                error: fbErr instanceof Error ? fbErr : undefined,
              });
            }
          }, 45000);
          fallbackTimer.unref?.();
          emitDomainLog(this.logger, 'charging', 'info', `[CHARGING] Stop dispatched booking=${b.id} charger=${ocppConnectionName}`, {
            bookingId: String(b.id),
            chargerId: ocppConnectionName ? String(ocppConnectionName) : undefined,
          });
          const current = await this.models.Booking.findByPk(b.id);
          return { bookingId: b.id, status: current?.status || 'stopping' };
        } catch (error) {
          emitDomainLog(this.logger, 'charging', 'warn', `[OCPP STOP] booking=${b.id} reason=${error.message}`, {
            bookingId: String(b.id),
          });
          const isMeterZero = !b.energy || Number(b.energy) === 0;
          const isOfflineOrNoConsumer = /not connected|not registered|offline|no rabbitmq consumer|not published|rejected/i.test(String(error.message || ''));
          if (isMeterZero || isOfflineOrNoConsumer) {
            chargerOffline = true;
            emitDomainLog(this.logger, 'charging', 'warn', `[CHARGER_STOP_OFFLINE] Terminating booking ${b.id} locally (offline/rejected/zero-meter)`, {
              bookingId: String(b.id),
            });
          } else {
            if (!error.message.includes('timed out')) {
              await query(`UPDATE "Bookings" SET "status" = $2 WHERE "id" = $1 AND "status" = 'stopping'`, [b.id, b.status]);
            }
            throw new EvBookingError(`Charging stop failed: ${error.message}`, 400);
          }
        }
      }
    }

    // Hardware authoritative energy (untrusted client body.energy ignored)
    const energy = Number(b.energy || 0);
    const reservedTotal = Math.round(Number(b.amountReserved || b.amount || 0) * 100) / 100;
    const gstPercent = Number(b.gstPercent ?? 18);
    const sessionCharge = Number(b.sessionCharge || 0);
    const convenienceFee = Number(b.convenienceFee || 0);
    let rate = Number(b.ratePerKwh || 0);
    if (!rate && b.stationId) {
      const stationForRate = await this.models.Station.findByPk(b.stationId).catch(() => null);
      rate = Number(stationForRate?.pricePerUnit || stationForRate?.priceDC || 0);
    }

    const initialTotalBase = reservedTotal / (1 + gstPercent / 100);
    let consumedBase = 0;
    let actual = 0;

    if (energy > 0) {
      consumedBase = energy * rate + sessionCharge + convenienceFee;
      actual = Math.round(consumedBase * (1 + gstPercent / 100) * 100) / 100;
      if (reservedTotal > 0 && actual > reservedTotal) {
        const overshoot = Math.round((actual - reservedTotal) * 100) / 100;
        if (overshoot <= 5.0) {
          actual = reservedTotal;
          consumedBase = Math.min(consumedBase, initialTotalBase);
        }
      } else {
        actual = Math.max(0, Math.min(Math.round(actual * 100) / 100, reservedTotal));
        consumedBase = Math.min(consumedBase, initialTotalBase);
      }
    }

    const energyChargeAmt = Math.round(energy * rate * 100) / 100;
    const retainedGST = energy > 0 ? Math.max(0, Math.round((actual - energyChargeAmt - sessionCharge - convenienceFee) * 100) / 100) : 0;
    const refund = Math.round((reservedTotal - actual) * 100) / 100;

    let refundRecord = null;
    let loWalletAudit = null;
    let userWalletAudit = null;
    const finalBooking = await withTransaction(async (tx) => {
      const locked = await queryOne(`SELECT * FROM "Bookings" WHERE "id" = $1 FOR UPDATE`, [b.id], tx);
      if (!locked || locked.status === 'completed' || locked.status === 'cancelled') {
        return { alreadyCompleted: true, booking: locked || b };
      }

      const tenant = await queryOne(`SELECT * FROM "Tenants" LIMIT 1`, [], tx).catch(() => null);
      const station = locked.stationId
        ? await queryOne(`SELECT * FROM "Stations" WHERE "id" = $1`, [locked.stationId], tx).catch(() => null)
        : null;

      const creditedAdminId = locked.adminId || station?.adminId || null;
      const creditedOwnerId = locked.ownerId || station?.ownerId || null;
      const resolved = resolveCommissionAndFeeRates({ station, tenant, creditedAdminId });

      const snapFin = calculateSessionFinancials(
        {
          ...locked,
          adminId: creditedAdminId,
          ownerId: creditedOwnerId,
          energy,
          actualAmount: actual,
          sessionFee: resolved.activeSessionFee,
          sessionFeeType: resolved.activeSessionFeeType,
          convenienceFee: resolved.activeConvenienceFee,
          convenienceFeeType: resolved.activeConvenienceFeeType,
          ratePerKwh: rate,
        },
        {
          hasAssignedAdmin: Boolean(creditedAdminId),
          adminId: creditedAdminId,
          superAdminRate: resolved.activeSuperAdminRate,
          adminShareRate: creditedAdminId ? resolved.activeAdminRate : 0.0,
          ownerShareRate: resolved.activeOwnerRate,
          gatewayRate: resolved.activeGatewayRate,
          commissionGstRate: resolved.activeGstRate,
          superAdminCommissionType: resolved.superAdminCommissionType,
          superAdminPerKwhRate: resolved.superAdminPerKwhRate,
          adminCommissionType: resolved.adminCommissionType,
          adminPerKwhRate: resolved.adminPerKwhRate,
          stationOverrides: station || undefined,
          rate,
          forceRecalculate: true,
        },
      );

      const updRes = await query(
        `UPDATE "Bookings"
         SET "status" = 'completed',
             "isLive" = false,
             "isPaused" = false,
             "endTime" = NOW(),
             "energy" = $1,
             "actualAmount" = $2,
             "refundedAmount" = $3,
             "gstAmount" = $4,
             "paymentStatus" = $5,
             "ownerId" = COALESCE("ownerId", $12),
             "adminId" = COALESCE("adminId", $13),
             "ownerCommissionAmount" = $6,
             "adminCommissionAmount" = $7,
             "superAdminCommissionAmount" = $8,
             "landOwnerCommissionAmount" = $9,
             "gatewayFeeAmount" = $10,
             "financialSnapshot" = $11,
             "finalMeterReceived" = true,
             "updatedAt" = NOW()
         WHERE "id" = $14
         RETURNING *`,
        [
          energy,
          actual,
          refund,
          retainedGST,
          refund > 0 ? 'refunded' : 'completed',
          snapFin.ownerCommission,
          snapFin.adminCommission,
          snapFin.superAdminCommission,
          snapFin.landOwnerCommission,
          snapFin.gatewayFee,
          snapFin.financialSnapshot,
          creditedOwnerId,
          creditedAdminId,
          locked.id,
        ],
        tx,
      );

      // Idempotent Land Owner wallet credit (matches EvAppDataApi.ts / TransactionsModule.js)
      try {
        const landOwnerComm = Number(snapFin.landOwnerCommission) || 0;
        const creditedLandOwnerId = station?.landOwnerId ?? locked.landOwnerId ?? null;
        if (landOwnerComm > 0 && creditedLandOwnerId) {
          const existingLoTxs = await queryAll(
            `SELECT * FROM "WalletTransactions"
             WHERE "userId" = $1 AND "reference" = $2 AND "category" IN ('RENT_CREDIT', 'RENT_ADJUSTMENT')
             FOR UPDATE`,
            [creditedLandOwnerId, locked.id],
            tx,
          );
          const totalPriorCredits = existingLoTxs.reduce((sum, wtx) => sum + (Number(wtx.amount) || 0), 0);
          const roundedPrior = Math.round(totalPriorCredits * 100) / 100;
          const targetComm = Math.round(landOwnerComm * 100) / 100;
          const delta = Math.round((targetComm - roundedPrior) * 100) / 100;
          if (delta > 0) {
            const isInitialCredit = existingLoTxs.length === 0;
            const loUser = await queryOne(`SELECT "id", "walletBalance" FROM "Users" WHERE "id" = $1 FOR UPDATE`, [creditedLandOwnerId], tx);
            if (loUser) {
              const prevLoBal = Number(loUser.walletBalance) || 0;
              const newLoBal = Math.round((prevLoBal + delta) * 100) / 100;
              await query(`UPDATE "Users" SET "walletBalance" = $1, "updatedAt" = NOW() WHERE "id" = $2`, [newLoBal, creditedLandOwnerId], tx);
              loWalletAudit = {
                userId: creditedLandOwnerId,
                amount: delta,
                beforeBalance: prevLoBal,
                afterBalance: newLoBal,
                reason: isInitialCredit ? 'Land lease rent credit' : 'Land lease rent adjustment',
                referenceId: locked.id,
              };
            }
            await this.models.WalletTransaction.create(
              {
                id: crypto.randomUUID(),
                userId: creditedLandOwnerId,
                type: 'credit',
                amount: delta,
                title: isInitialCredit ? 'Land Lease Rent — Charging Session' : 'Land Lease Rent — Meter Adjustment',
                category: isInitialCredit ? 'RENT_CREDIT' : 'RENT_ADJUSTMENT',
                status: 'Success',
                description: isInitialCredit
                  ? `Land rent for session ${locked.bookingCode || locked.id} (${energy.toFixed(3)} kWh)`
                  : `Incremental land rent adjustment for session ${locked.bookingCode || locked.id}`,
                reference: locked.id,
                paymentMode: 'Wallet',
              },
              { transaction: tx },
            );
          }
        }
      } catch (loErr) {
        this.logger.warn?.(`[stopCharging] Failed to create Land Owner wallet entry: ${loErr?.message || loErr}`);
      }

      if (refund > 0 && locked.userId) {
        const existingRefund = await queryOne(
          `SELECT * FROM "Refunds" WHERE "bookingId" = $1 LIMIT 1 FOR UPDATE`,
          [locked.id],
          tx,
        ).catch(() => null);
        if (!existingRefund) {
          await query(
            `UPDATE "Users" SET "walletBalance" = COALESCE("walletBalance", 0) + $1, "updatedAt" = NOW() WHERE "id" = $2`,
            [refund, locked.userId],
            tx,
          );
          await this.models.WalletTransaction.create(
            {
              id: crypto.randomUUID(),
              userId: locked.userId,
              type: 'credit',
              amount: refund,
              title: 'Session Refund',
              category: 'refund',
              status: 'Success',
              description: `Unused balance refund for booking ${locked.id}`,
              reference: locked.id,
              paymentMode: 'Wallet',
            },
            { transaction: tx },
          );
          refundRecord = await this.models.Refund.create(
            {
              id: crypto.randomUUID(),
              bookingId: locked.id,
              userId: locked.userId,
              amount: refund,
              reason: 'Unused reserved balance refunded after session completion',
              status: 'approved',
            },
            { transaction: tx },
          );
          userWalletAudit = { direction: 'credit', userId: locked.userId, amount: refund, reason: 'Session unused balance refund', referenceId: locked.id };
        } else {
          refundRecord = existingRefund;
        }
      } else if (refund < 0 && locked.userId) {
        const existingOvershoot = await queryOne(
          `SELECT * FROM "WalletTransactions" WHERE "userId" = $1 AND "reference" = $2 AND "category" = 'charge' AND "title" = 'Overshoot Recovery' LIMIT 1 FOR UPDATE`,
          [locked.userId, locked.id],
          tx,
        ).catch(() => null);
        if (!existingOvershoot) {
          const extraDue = Math.abs(refund);
          await query(
            `UPDATE "Users" SET "walletBalance" = ROUND((COALESCE("walletBalance", 0) - $1)::numeric, 2), "updatedAt" = NOW() WHERE "id" = $2`,
            [extraDue, locked.userId],
            tx,
          );
          await this.models.WalletTransaction.create(
            {
              id: crypto.randomUUID(),
              userId: locked.userId,
              type: 'debit',
              amount: extraDue,
              title: 'Overshoot Recovery',
              category: 'charge',
              status: 'Success',
              description: `Charging session overshoot recovery (${energy} kWh delivered)`,
              reference: locked.id,
              paymentMode: 'Wallet',
            },
            { transaction: tx },
          );
          userWalletAudit = { direction: 'debit', userId: locked.userId, amount: extraDue, reason: 'Session overshoot recovery', referenceId: locked.id };
        }
      }

      return { alreadyCompleted: false, booking: updRes.rows?.[0] || locked };
    });

    if (!finalBooking.alreadyCompleted) {
      emitDomainLog(
        this.logger,
        'charging',
        'info',
        `[CHARGING] Session finalized booking=${finalBooking.booking.id} energy=${energy}kWh actual=₹${actual.toFixed(2)} refund=₹${refund.toFixed(2)} offline=${chargerOffline}`,
        { bookingId: String(finalBooking.booking.id), userId: finalBooking.booking.userId ? String(finalBooking.booking.userId) : undefined },
      );
      emitSessionSummary(this.logger, {
        txId: finalBooking.booking.transactionId || 'none',
        bookingId: finalBooking.booking.id,
        chargerId: finalBooking.booking.chargerId || finalBooking.booking.stationId || '_unassigned',
        userId: finalBooking.booking.userId || null,
        startTime: finalBooking.booking.startTime || null,
        stopTime: finalBooking.booking.endTime || new Date().toISOString(),
        energyKwh: energy,
        cost: actual,
        stopReason: chargerOffline ? 'OfflineStop' : 'LocalFinalized',
        endedBy: resolveSessionEndOrigin({
          bookingId: finalBooking.booking.id,
          transactionId: finalBooking.booking.transactionId,
          stopReason: chargerOffline ? 'disconnect' : null,
        }),
      });
      if (loWalletAudit) {
        logWalletTxn(this.logger, { direction: 'credit', ...loWalletAudit });
      }
      if (userWalletAudit) {
        const afterU = await this.models.User.findByPk(userWalletAudit.userId).catch(() => null);
        const afterBal = afterU?.walletBalance != null ? Number(afterU.walletBalance) : undefined;
        const delta = userWalletAudit.direction === 'credit' ? userWalletAudit.amount : -userWalletAudit.amount;
        const beforeBal = afterBal != null ? Math.round((afterBal - delta) * 100) / 100 : undefined;
        logWalletTxn(this.logger, { ...userWalletAudit, beforeBalance: beforeBal, afterBalance: afterBal });
      }
      await this.invoiceService.ensureBookingInvoice(finalBooking.booking, true).catch(() => {});
      try {
        this.liveSessionEmitter?.emitSessionEnd?.({
          sessionId: finalBooking.booking.id,
          finalEnergy: energy,
          chargerOffline,
        });
      } catch {
        // ignore emitter failure
      }
    }

    return {
      booking: toBookingCard(finalBooking.booking, null, null, req),
      session: toSessionDetail(finalBooking.booking, null, null),
      refund: refundRecord ? toRefundDetail(refundRecord, finalBooking.booking) : null,
    };
  }

  async recordMeterHeartbeat(bookingId, energy) {
    if (!this.cache || !bookingId) return;
    const now = Date.now().toString();
    await this.cache.set(`heartbeat:${bookingId}`, now, 'EvAppData', 90).catch(() => {});
    if (energy !== undefined) {
      const prevRaw = await this.cache.get(`meterUpdate:${bookingId}`, 'EvAppData').catch(() => null);
      if (prevRaw) {
        try {
          const prev = typeof prevRaw === 'string' ? JSON.parse(prevRaw) : prevRaw;
          if (prev?.energy === energy) return;
        } catch {
          // ignore
        }
      }
      await this.cache
        .set(`meterUpdate:${bookingId}`, JSON.stringify({ energy, timestamp: parseInt(now, 10) }), 'EvAppData', 90)
        .catch(() => {});
    }
  }

  async handleStartRejection(booking, b, reason) {
    const targetId = booking?.id || b?.id;
    if (!targetId) return;
    await this.safeCancelAndRefundBooking(targetId, reason || 'Charger rejected start request');
    const userId = b?.userId || booking?.userId;
    if (userId) {
      if (this.models.EvNotification) {
        await this.models.EvNotification.create({
          id: crypto.randomUUID(),
          userId,
          type: 'charging_start_failed',
          title: 'Charging Failed to Start',
          message: reason || 'Charging start failed. Any reserved balance has been refunded.',
          isRead: false,
          actionRef: targetId,
        }).catch(() => {});
      }
      sendPushNotification(userId, {
        title: 'Charging Failed to Start ⚠️',
        body: reason || 'Charging start failed. Your booking amount has been refunded.',
        data: { bookingId: targetId, event: 'charging_start_failed' },
      }).catch(() => {});
    }
    try {
      this.liveSessionEmitter?.emitSessionEnd?.({ sessionId: targetId, finalEnergy: 0, reason });
    } catch {
      // ignore
    }
  }

  async safeCancelAndRefundBooking(bookingOrId, reason = 'Cancelled') {
    const bId = typeof bookingOrId === 'string' ? bookingOrId : bookingOrId?.id;
    if (!bId) return;
    let cancelAudit = null;
    await withTransaction(async (tx) => {
      const b = await queryOne(`SELECT * FROM "Bookings" WHERE "id" = $1 FOR UPDATE`, [bId], tx);
      if (!b || ['completed', 'cancelled'].includes(b.status)) return;
      const refundAmount = Math.round(Number(b.amountReserved || b.amount || 0) * 100) / 100;
      await query(
        `UPDATE "Bookings"
         SET "status" = 'cancelled', "isLive" = false, "cancelReason" = $2,
             "paymentStatus" = $3, "refundedAmount" = $4, "endTime" = NOW(), "updatedAt" = NOW()
         WHERE "id" = $1`,
        [b.id, reason, refundAmount > 0 ? 'refunded' : b.paymentStatus, refundAmount],
        tx,
      );
      if (refundAmount > 0 && b.userId && b.paymentStatus === 'completed') {
        const existingRefund = await queryOne(
          `SELECT 1 FROM "WalletTransactions" WHERE "userId" = $1 AND "reference" = $2 AND "category" = 'refund' LIMIT 1 FOR UPDATE`,
          [b.userId, b.id],
          tx,
        ).catch(() => null);
        if (!existingRefund) {
          await query(
            `UPDATE "Users" SET "walletBalance" = ROUND((COALESCE("walletBalance", 0) + $1)::numeric, 2), "updatedAt" = NOW() WHERE "id" = $2`,
            [refundAmount, b.userId],
            tx,
          );
          await this.models.WalletTransaction.create({
            id: crypto.randomUUID(),
            userId: b.userId,
            type: 'credit',
            amount: refundAmount,
            title: 'Session Refund',
            category: 'refund',
            status: 'Success',
            paymentMode: 'Wallet',
            description: `Charging start failed refund — ${reason}`,
            reference: b.id,
          }, { transaction: tx });
          await this.models.Refund.create({
            id: crypto.randomUUID(),
            bookingId: b.id,
            userId: b.userId,
            amount: refundAmount,
            reason: `Charging start failed — ${reason}`,
            status: 'approved',
          }, { transaction: tx });
          cancelAudit = { userId: b.userId, amount: refundAmount, bookingId: b.id };
        }
      }
    }).catch((err) => emitDomainLog(this.logger, 'charging', 'error', `[SAFE CANCEL REFUND ERROR] ${err?.message || err}`, {
      bookingId: String(bId),
      error: err instanceof Error ? err : undefined,
    }));
    if (cancelAudit) {
      const afterU = await this.models.User.findByPk(cancelAudit.userId).catch(() => null);
      const afterBal = afterU?.walletBalance != null ? Number(afterU.walletBalance) : undefined;
      const beforeBal = afterBal != null ? Math.round((afterBal - cancelAudit.amount) * 100) / 100 : undefined;
      logWalletTxn(this.logger, {
        direction: 'credit',
        userId: cancelAudit.userId,
        amount: cancelAudit.amount,
        beforeBalance: beforeBal,
        afterBalance: afterBal,
        reason: `Start rejection/cancel refund: ${reason}`,
        referenceId: cancelAudit.bookingId,
      });
      emitDomainLog(this.logger, 'charging', 'warn', `[CHARGING] Cancelled & refunded booking=${cancelAudit.bookingId} amount=₹${cancelAudit.amount.toFixed(2)} reason=${reason}`, {
        bookingId: String(cancelAudit.bookingId),
      });
    }
  }

  async safeFinalizeBookingWithRefund(bookingOrId, finalEnergy = 0) {
    const bId = typeof bookingOrId === 'string' ? bookingOrId : bookingOrId?.id;
    if (!bId) return;
    try {
      const b = await this.models.Booking.findByPk(bId);
      if (!b || ['completed', 'cancelled'].includes(b.status)) return;
      await this.stopCharging(bId, null, { finalEnergy }, null);
    } catch (err) {
      this.logger.error?.('[SAFE FINALIZE ERROR]', err?.message || err);
    }
  }

  async reconcileSessionWithConnectorStatus(stationId, connectorId, connectorStatus) {
    const idleStatuses = ['Available', 'Finishing', 'Faulted', 'Unavailable'];
    if (!idleStatuses.includes(connectorStatus)) return;
    try {
      const activeBookings = await queryAll(
        `SELECT * FROM "Bookings"
         WHERE ("stationId" = $1 OR "chargerId" = $1)
           AND "status" IN ('starting', 'active', 'stopping')`,
        [stationId],
      );
      for (const b of activeBookings) {
        if (b.connectorId && Number(b.connectorId) !== Number(connectorId) && Number(connectorId) !== 0) {
          continue;
        }
        if (b.status === 'starting') {
          await this.handleStartRejection(b, b, `Connector status changed to ${connectorStatus} before session started.`);
        } else if (b.status === 'active' || b.status === 'stopping') {
          await this.safeFinalizeBookingWithRefund(b, Number(b.energy || 0));
        }
      }
    } catch (err) {
      this.logger.error?.('[STATUS RECONCILIATION ERROR]', err);
    }
  }

  registerEventListeners() {
    if (this._listenersRegistered) return;
    this._listenersRegistered = true;
    this._disconnectTimers = this._disconnectTimers || new Map();

    liveSessionEmitter.on('session_start', async (payload) => {
      try {
        const sid = String(payload?.sessionId || '');
        if (!sid) return;
        const b = await this.models.Booking.findByPk(sid).catch(() => null);
        if (!b?.userId) return;
        sendPushNotification(b.userId, {
          title: 'Charging Started Alert',
          body: `Your charging session has started at ${payload.stationId || 'the station'}.`,
          data: { type: 'live_charging_start', sessionId: sid, bookingId: sid },
        }).catch(() => {});
      } catch (err) {
        this.logger.error?.('[PUSH] Error sending session start push:', err);
      }
    });

    liveSessionEmitter.on('session_end', async (payload) => {
      try {
        const sid = String(payload?.sessionId || '');
        if (!sid) return;
        const b = await this.models.Booking.findByPk(sid).catch(() => null);
        if (!b?.userId) return;
        const totalEnergyKw = Number(payload?.finalEnergy || 0).toFixed(2);
        const pushMsg = `Your Charging session is completed. Total energy: ${totalEnergyKw} kWh.`;
        if (this.models.EvNotification) {
          await this.models.EvNotification.create({
            id: crypto.randomUUID(),
            userId: b.userId,
            type: 'charging_complete',
            title: 'Charging Complete Alert',
            message: pushMsg,
            isRead: false,
            actionLabel: 'View Summary',
            actionRef: sid,
          }).catch(() => {});
        }
        sendPushNotification(b.userId, {
          title: 'Charging Complete ⚡',
          body: pushMsg,
          data: { type: 'live_charging_end', sessionId: sid, bookingId: sid, event: 'charging_complete' },
        }).catch(() => {});
      } catch (err) {
        this.logger.error?.('[PUSH] Error sending session end push:', err);
      }
    });

    liveSessionEmitter.on('charger_disconnected', (payload) => {
      const stationId = payload?.stationId;
      if (!stationId) return;
      if (this._disconnectTimers.has(stationId)) {
        clearTimeout(this._disconnectTimers.get(stationId));
      }
      emitDomainLog(this.logger, 'charging', 'info', `[AUTO-STOP-GRACE] Charger ${stationId} disconnected. Starting 60s grace timer before auto-stop.`, {
        chargerId: String(stationId),
      });
      const timer = setTimeout(async () => {
        this._disconnectTimers.delete(stationId);
        try {
          const cs = await queryOne(
            `SELECT "isOnline", "latestOcppMessageTimestamp" FROM "ChargingStations" WHERE "ocppConnectionName" = $1 LIMIT 1`,
            [stationId],
          ).catch(() => null);
          if (cs && cs.isOnline !== false && cs.latestOcppMessageTimestamp) {
            const age = Date.now() - new Date(cs.latestOcppMessageTimestamp).getTime();
            if (age < 60000) return;
          }
          const activeBookings = await queryAll(
            `SELECT * FROM "Bookings" WHERE "status" = 'active' AND ("stationId" = $1 OR "chargerId" = $1)`,
            [stationId],
          ).catch(() => []);
          for (const ab of activeBookings) {
            recordSessionEndOrigin(ab.id, 'disconnect');
            if (ab.transactionId) recordSessionEndOrigin(ab.transactionId, 'disconnect');
            emitDomainLog(this.logger, 'charging', 'warn', `[AUTO-STOP] Charger ${stationId} stayed disconnected for >60s. Auto-stopping session ${ab.id}.`, {
              chargerId: String(stationId),
              bookingId: String(ab.id),
            });
            reportChargerFault(this.logger, stationId, {
              severity: 'error',
              code: 'CHARGER_OFFLINE_ACTIVE_SESSION',
              component: 'Session',
              message: `Charger offline >60s during active session booking=${ab.id}; auto-stopped`,
            });
            await this.safeFinalizeBookingWithRefund(ab.id, Number(ab.energy || 0));
          }
        } catch (err) {
          emitDomainLog(this.logger, 'charging', 'error', `[AUTO-STOP] Error in charger_disconnected timer callback: ${err?.message || err}`, {
            chargerId: String(stationId),
            error: err instanceof Error ? err : undefined,
          });
        }
      }, 60000);
      timer.unref?.();
      this._disconnectTimers.set(stationId, timer);
    });

    liveSessionEmitter.on('charger_connected', (payload) => {
      const stationId = payload?.stationId;
      if (stationId && this._disconnectTimers.has(stationId)) {
        clearTimeout(this._disconnectTimers.get(stationId));
        this._disconnectTimers.delete(stationId);
        emitDomainLog(this.logger, 'charging', 'info', `[AUTO-STOP-GRACE] Charger ${stationId} reconnected within 60s. Cancelled auto-stop grace timer.`, {
          chargerId: String(stationId),
        });
      }
    });
  }
}

export default EvBookingChargingService;
