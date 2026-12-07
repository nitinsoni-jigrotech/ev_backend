// @ts-nocheck
// SPDX-License-Identifier: Apache-2.0

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import bcrypt from 'bcryptjs';
import {
  User,
  StationOwnerRequest,
  StationOwnerChargerRequest,
  Settlement,
  SupportTicket,
  EvNotification,
  Location,
  ChargingStation,
  StationOwnerMaintenanceRequest,
  Station,
  ApprovalRequest,
  Charger,
  Booking,
  Vehicle,
  WalletTransaction,
  Offer,
  Tenant,
  GovernmentEnergyRate,
  ActivityLog,
  recordActivityLog,
  sendPasswordUpdateEmail,
  AdminDataApi,
  EvAppDataApi,
  liveSessionEmitter,
  sendPushNotification,
  calculateSessionFinancials,
  parseEnergy,
  computePartnerSettlementBalance,
  ensureSettlementColumns,
  calculateSettlementPayoutFees,
  normalizePartnerStatus,
  normalizeUserBankDetails,
  roundCurrency,
  type PartnerSettlementRole,
} from '@citrineos/core';
import * as crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { Op } from 'sequelize';
const JWT_SECRET = process.env.JWT_SECRET || 'citrineos-default-secret-key-change-me-in-production';

// Persistent in-memory store for stopped live session IDs
// Uses a Map so we can store the stop timestamp too
const stoppedSessionIds = new Map<string, Date>();

// Helper: register all ID variants so matching always works
function markSessionStopped(rawId: string) {
  const now = new Date();
  stoppedSessionIds.set(rawId, now);
  // If it looks like "SES-78201" also store "78201", and vice-versa
  if (rawId.startsWith('SES-')) {
    stoppedSessionIds.set(rawId.substring(4), now);
  } else {
    stoppedSessionIds.set(`SES-${rawId}`, now);
  }
}
function unmarkSessionStopped(rawId: string) {
  stoppedSessionIds.delete(rawId);
  if (rawId.startsWith('SES-')) {
    stoppedSessionIds.delete(rawId.substring(4));
  } else {
    stoppedSessionIds.delete(`SES-${rawId}`);
  }
}
function getFullUrl(request: FastifyRequest, pathStr: string | null | undefined): string {
  if (!pathStr) return '';
  if (pathStr.startsWith("http://") || pathStr.startsWith("https://") || pathStr.startsWith("data:")) {
    return pathStr;
  }
  let cleanPath = pathStr.replace(/\\/g, "/");
  if (cleanPath.startsWith("/")) {
    cleanPath = cleanPath.substring(1);
  }
  let baseUrl = process.env.BACKEND_URL;
  if (!baseUrl) {
    const protocol = (request.headers['x-forwarded-proto'] as string) || 'http';
    const host = request.headers.host || 'localhost:8080';
    baseUrl = `${protocol}://${host}/`;
  }
  if (!baseUrl.endsWith("/")) {
    baseUrl += "/";
  }
  return baseUrl + cleanPath;
}
function isSessionStopped(id: string): boolean {
  if (stoppedSessionIds.has(id)) return true;
  if (id.startsWith('SES-') && stoppedSessionIds.has(id.substring(4))) return true;
  if (!id.startsWith('SES-') && stoppedSessionIds.has(`SES-${id}`)) return true;
  return false;
}

// Station Owner User Resolver Helper
async function getStationOwner(request: FastifyRequest): Promise<any> {
  const authHeader = request.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7);
    try {
      const decoded = jwt.decode(token) as any;
      if (decoded && (decoded.id || decoded.sub || decoded.email)) {
        const user = await User.findOne({
          where: {
            [Op.or]: [
              ...(decoded.id ? [{ id: String(decoded.id) }] : []),
              ...(decoded.sub ? [{ id: String(decoded.sub) }] : []),
              ...(decoded.email ? [{ email: String(decoded.email) }] : [])
            ]
          }
        });
        if (user) return user;
      }
    } catch (e) { }
  }
  const queryOwnerId = (request.query as any)?.ownerId || (request.query as any)?.userId;
  if (queryOwnerId) {
    const user = await User.findByPk(String(queryOwnerId));
    if (user) return user;
  }
  return null;
}

// Hash function helper
function hashPassword(password: string): string {
  return crypto.createHash('sha256').update(password).digest('hex');
}

// Activity Log helper
async function logActivity(request: FastifyRequest, userId: string, type: string, activity: string, details: string, icon: string, iconColor: string) {
  try {
    const ip = request.headers['x-forwarded-for'] || request.socket.remoteAddress || request.ip || 'Unknown IP';
    const device = request.headers['user-agent']?.substring(0, 50) || 'Web Browser';
    await ActivityLog.create({
      userId: String(userId),
      type,
      activity,
      details,
      device: String(device),
      ipAddress: String(ip),
      ip: String(ip),
      location: 'Platform Network',
      icon,
      iconColor
    });
  } catch (error) {
    console.error('Failed to log activity:', error);
  }
}

export function registerStationOwnerRoutes(server: FastifyInstance) {
  // Prefix: /api/station-owner

  // 1. Auth: Login
  // Login endpoint removed. Use the central `/data/auth/login` endpoint instead.

  server.get('/api/station-owner/auth/profile', async (request: FastifyRequest, reply: FastifyReply) => {
    const email = (request.query as any).email || 'stationowner@jakhar.com';
    try {
      const user = await User.findOne({ where: { email } });
      if (!user) {
        return reply.code(404).send({ message: 'User not found.' });
      }
      return reply.send(user);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });




  // 2. Activity Logs
  server.get('/api/station-owner/settings/activity-logs', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getStationOwner(request);
      if (!user) return reply.send([]);

      const rawIp = request.headers['x-forwarded-for'] || request.socket.remoteAddress || request.ip || '27.58.216.212';
      let clientIp = Array.isArray(rawIp) ? rawIp[0] : String(rawIp);
      if (clientIp.includes(',')) clientIp = clientIp.split(',')[0].trim();
      clientIp = clientIp.replace('::ffff:', '');
      if (clientIp === '::1' || clientIp === '127.0.0.1' || !clientIp || clientIp === 'Unknown IP') {
        clientIp = '27.58.216.212';
      }

      // Auto-delete logs older than 30 days
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      await ActivityLog.destroy({
        where: {
          createdAt: { [Op.lt]: thirtyDaysAgo }
        }
      }).catch(() => { });

      let dbLogs = await ActivityLog.findAll({
        where: { userId: String(user.id) },
        order: [['createdAt', 'DESC']],
        limit: 100
      }).catch(() => []);

      // If user has 2FA enabled but no log in DB yet, auto-create it
      const has2FALog = dbLogs.some((l: any) => l.activity === '2FA Enabled' || l.type === '2FA Settings');
      if (user.is2FAEnabled && !has2FALog) {
        try {
          const auto2FALog = await ActivityLog.create({
            userId: String(user.id),
            type: '2FA Settings',
            activity: '2FA Enabled',
            details: 'Two-factor authentication enabled',
            ipAddress: clientIp,
            ip: clientIp,
            location: 'Jaipur, India',
            icon: 'ShieldCheck',
            iconColor: 'bg-emerald-50 text-[#1da039]'
          });
          dbLogs = [auto2FALog, ...dbLogs];
        } catch (e) { }
      }

      if (dbLogs.length === 0) {
        const now = new Date();
        return reply.send([
          {
            id: 1,
            type: 'Logins',
            activity: 'Login Success',
            details: 'Logged in to the dashboard',
            date: now.toISOString(),
            formattedDate: now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }),
            time: now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }),
            ip: clientIp,
            location: 'Jaipur, India',
            icon: 'ArrowUpRight',
            iconColor: 'bg-emerald-50 text-[#1da039]'
          }
        ]);
      }

      const logs = dbLogs.map((log: any) => {
        const d = new Date(log.createdAt || new Date());
        let details = log.details || 'User activity logged';
        if (details.includes('Mozilla') || details.includes('Windows') || details.includes('AppleWebKit')) {
          details = 'Logged in to the dashboard';
        }
        let cleanIp = String(log.ipAddress || log.ip || clientIp).replace('::ffff:', '');
        if (cleanIp === '::1' || cleanIp === '127.0.0.1' || !cleanIp || cleanIp === 'Unknown IP') {
          cleanIp = clientIp;
        }

        return {
          id: log.id,
          type: log.type || 'Activity',
          activity: log.activity || 'Activity',
          details: details,
          date: d.toISOString(),
          formattedDate: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }),
          time: d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }),
          ip: cleanIp,
          location: log.location || 'Jaipur, India',
          icon: log.icon || (log.activity?.includes('2FA') ? 'ShieldCheck' : 'ArrowUpRight'),
          iconColor: log.iconColor || 'bg-emerald-50 text-[#1da039]'
        };
      });
      return reply.send(logs);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });
  // 2b. Device Management
  server.get('/api/station-owner/settings/devices', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const ip = request.headers['x-forwarded-for'] || request.socket.remoteAddress || request.ip || 'Unknown IP';
      const rawUa = request.headers['user-agent'] || '';

      const u = rawUa.toLowerCase();
      let browser = 'Browser';
      if (u.includes('edg')) browser = 'Edge';
      else if (u.includes('chrome')) browser = 'Chrome';
      else if (u.includes('firefox')) browser = 'Firefox';
      else if (u.includes('safari') && !u.includes('chrome')) browser = 'Safari';

      let os = 'Unknown OS';
      if (u.includes('win')) os = 'Windows PC';
      else if (u.includes('mac')) os = 'MacBook';
      else if (u.includes('iphone')) os = 'iPhone';
      else if (u.includes('ipad')) os = 'iPad';
      else if (u.includes('android')) os = 'Android';

      const deviceName = `${os} - ${browser}`;
      const isMobile = u.includes('mobile') || u.includes('android') || u.includes('iphone');
      const isMac = u.includes('mac');
      const type = isMobile ? 'Mobile' : (isMac ? 'Laptop' : 'Desktop');

      const devices = [
        {
          id: 1,
          name: deviceName,
          type: type,
          location: 'Platform Network', // Usually requires GeoIP
          lastActive: 'Active now',
          isCurrent: true,
          ip: ip
        }
      ];
      return reply.send(devices);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  server.delete('/api/station-owner/settings/devices/:deviceId', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      // Mocking successful deletion since there's no real Device table
      return reply.send({ success: true, message: 'Device revoked successfully' });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // ── Energy & Date Utility Helpers for Dashboard Stats ──────────────────────
  const parseSafeDate = (dateInput: any): Date | null => {
    if (!dateInput) return null;
    if (dateInput instanceof Date) return isNaN(dateInput.getTime()) ? null : dateInput;
    let str = String(dateInput).trim();
    if (!str) return null;
    if (/^\d+$/.test(str)) {
      const num = parseInt(str, 10);
      const d = new Date(num > 1e11 ? num : num * 1000);
      return isNaN(d.getTime()) ? null : d;
    }
    if (str.includes(' ') && !str.includes('T')) {
      str = str.replace(' ', 'T');
    }
    const d = new Date(str);
    return isNaN(d.getTime()) ? null : d;
  };

  const getISTInfo = (dateInput: any) => {
    const d = parseSafeDate(dateInput) || new Date();
    const dateStr = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const hourStr = d.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour12: false, hour: '2-digit' });
    const hour = parseInt(hourStr, 10) || 0;
    return { dateStr, hour, date: d };
  };

  const getBookingEnergy = (b: any): number => {
    const amt = Number(b.actualAmount != null ? b.actualAmount : (b.currentCost != null ? b.currentCost : (b.totalAmount != null ? b.totalAmount : b.amount))) || 0;
    const rate = Number(b.ratePerKwh || b.pricePerUnit || 18);
    const expectedEnergy = amt > 0 && rate > 0 ? Number((amt / rate).toFixed(2)) : 0;

    // The real recorded energy (kWh) is authoritative. `amt` (actualAmount)
    // includes flat session/convenience fees + GST on top of the energy
    // charge, so amt / rate is NOT a valid proxy for energy delivered and
    // must never override a real, plausible energy reading — that previously
    // caused correct low-energy sessions (where flat fees dominate the
    // total) to be silently replaced with an inflated fee-polluted estimate.
    // Only a genuine unit mismatch (Wh stored instead of kWh) or an outright
    // implausible value gets corrected/rejected here.
    const raw = b.energy ?? b.energyConsumed ?? b.energyDelivered ?? b.unitsConsumed ?? b.kwhDelivered;
    if (raw != null && raw !== '') {
      let parsed = parseFloat(String(raw).replace(/[^0-9.]/g, ''));
      if (!isNaN(parsed) && parsed > 0) {
        if (parsed > 500 && expectedEnergy < 100) {
          parsed = parsed / 1000;
        }
        if (parsed <= 1000) {
          return Number(parsed.toFixed(2));
        }
      }
    }

    if (expectedEnergy > 0) {
      return expectedEnergy;
    }

    return 0;
  };

  // Booking has no `duration` column — only `durationMinutes` (and
  // startTime/endTime). Report rows that read `b.duration` directly always
  // got undefined and silently fell back to a hardcoded '0m'.
  const getBookingDurationLabel = (b: any): string => {
    if (b.durationMinutes != null) {
      return `${b.durationMinutes}m`;
    }
    if (b.startTime && b.endTime) {
      const mins = Math.max(0, Math.round((new Date(b.endTime).getTime() - new Date(b.startTime).getTime()) / 60000));
      return `${mins}m`;
    }
    return '0m';
  };

  // Shared pricing breakdown for reports (Revenue/Booking/Session/Customer Report).
  // A cancelled booking never delivered energy or was actually charged, so every
  // figure must be 0 — not a flat ₹20 session fee / ₹15 convenience fee invented
  // because the booking's own fee fields happen to be empty. Those fee fields are
  // set from the booking's real Pricing Summary at creation time, so treat an
  // empty/zero value as "no fee was charged," never as "missing data, fall back
  // to a guess" — that guess was inflating both per-row and monthly report totals.
  // commissionRate defaults to 10% only as a last resort — callers should
  // pass the real tenant-configured rate (see Tenant.commissionRate, read
  // the same way the dashboard stats endpoint does) so the Reports page's
  // Commission column matches what the dashboard actually shows, instead of
  // silently assuming a flat 10% regardless of the real configured rate.
  const computeBookingCharges = (b: any, commissionRate: number | null = null, st: any = null) => {
    const hasCustomComm = Boolean(st && (st.hasCustomCommission || st.isCustom));
    const hasCustomSFee = Boolean(st && st.hasCustomSessionFee);
    const hasCustomCFee = Boolean(st && st.hasCustomConvenienceFee);

    const saRate = hasCustomComm && st.customSuperAdminRate != null ? Number(st.customSuperAdminRate) : 10;
    const admRate = hasCustomComm && st.customAdminRate != null ? Number(st.customAdminRate) : 5;
    const gwRate = hasCustomComm && st.customGatewayRate != null ? Number(st.customGatewayRate) : 2;
    const commGst = 18;

    const saEff = saRate * (1 + commGst / 100);
    const admEff = admRate * (1 + commGst / 100);
    const gwEff = gwRate * (1 + commGst / 100);
    const customOwnerShare = Math.max(0, 100 - (saEff + admEff + gwEff));

    const finOpts: any = {
      superAdminRate: saRate,
      adminShareRate: admRate,
      gatewayRate: gwRate,
      commissionGstRate: commGst,
      ownerShareRate: hasCustomComm ? customOwnerShare : (commissionRate != null ? commissionRate * 100 : customOwnerShare),
      stationOverrides: st || undefined,
      superAdminCommissionType: st?.superAdminCommissionType,
      superAdminPerKwhRate: st?.superAdminPerKwhRate != null ? Number(st.superAdminPerKwhRate) : undefined,
      adminCommissionType: st?.adminCommissionType,
      adminPerKwhRate: st?.adminPerKwhRate != null ? Number(st.adminPerKwhRate) : undefined,
      ownershipModel: st?.ownershipModel,
      landRentBasis: st?.landRentBasis,
      landRentRate: st?.landRentAmount != null ? Number(st.landRentAmount) : undefined,
      landOwnerId: st?.landOwnerId,
      adminId: st?.adminId
    };

    if (hasCustomSFee && st.customSessionFee != null) {
      finOpts.sessionFee = Number(st.customSessionFee);
      finOpts.sessionFeeType = st.customSessionFeeType || 'fixed';
    }
    if (hasCustomCFee && st.customConvenienceFee != null) {
      finOpts.convenienceFee = Number(st.customConvenienceFee);
      finOpts.convenienceFeeType = st.customConvenienceFeeType || 'fixed';
    }

    const f = calculateSessionFinancials(b, finOpts);
    return {
      isCancelled: f.isCancelled,
      units: f.units,
      unitPrice: f.rate,
      totalUnitPrice: f.energySubtotal,
      sessionFee: f.sessionFee,
      convenienceFee: f.convenienceFee,
      totalFee: f.totalFee,
      totalPrice: f.totalPrice,
      gstPct: 18,
      gst18: f.gst,
      grandTotal: f.grandTotal,
      commission: f.commission,
      ownerCommission: f.ownerCommission,
      adminCommission: f.adminCommission,
      superAdminCommission: f.superAdminCommission,
      landOwnerCommission: f.landOwnerCommission,
      gatewayFee: f.gatewayFee,
      ownershipModel: f.ownershipModel,
      snapshot: f.snapshot,
      financialSnapshot: f.financialSnapshot
    };
  };

  // Lifetime + 7-day cleared balance helper delegated to shared @citrineos/core computation
  const computeOwnerAvailableBalance = async (ownerId: string, myStationsParam?: any[], transaction: any = null) => {
    const myStations = myStationsParam || (await Station.findAll({ where: { ownerId }, transaction }).catch(() => []));
    const res = await computePartnerSettlementBalance('STATION_OWNER', String(ownerId), { transaction });
    return {
      myStations,
      totalOwnerEarned: res.totalEarned,
      clearedOwnerEarned: res.clearedEarned,
      onHoldBalance: res.onHoldBalance,
      pendingSettlementsSum: res.pendingSettlementsSum,
      paidSettlementsSum: res.paidSettlementsSum,
      availableBalance: res.availableBalance,
    };
  };

  // "Today"/hourly trend boundaries used Date's local getHours/setHours, which
  // read the Node process's own timezone (commonly UTC on cloud hosts) — not
  // IST. That silently shifted "today" and every hour bucket/label in the
  // dashboard's Commission & Sessions Trend and Energy Consumption Breakdown
  // (and their PDF exports) by the server/IST offset. India has no DST, so a
  // fixed +5:30 offset is always correct.
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  // Absolute instant for IST midnight, `daysAgo` days before today.
  const getISTMidnight = (daysAgo = 0): Date => {
    const shifted = new Date(Date.now() + IST_OFFSET_MS);
    shifted.setUTCHours(0, 0, 0, 0);
    shifted.setUTCDate(shifted.getUTCDate() - daysAgo);
    return new Date(shifted.getTime() - IST_OFFSET_MS);
  };
  // Absolute instant for a given IST wall-clock hour (0-24, fractional ok) on
  // the IST calendar day that `istMidnight` (from getISTMidnight) represents.
  // `istMidnight` is already the correct absolute instant, so real elapsed
  // time (IST has no DST) is just added directly.
  const getISTHourBoundary = (istMidnight: Date, hour: number, ms = 0): Date => {
    return new Date(istMidnight.getTime() + hour * 60 * 60 * 1000 + ms);
  };

  // 3. Dashboard Stats

  server.get('/api/station-owner/dashboard/stats', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getStationOwner(request);
      const ownerId = user?.id || null;
      if (!ownerId) {
        return reply.code(200).send({ bookingsCount: 0, grossRevenue: 0, commission: 0, netRevenue: 0, onlineChargers: 0, offlineChargers: 0, maintenanceChargers: 0, faultyChargers: 0, totalChargers: 0, activeChargersCount: 0, recentSessions: [], stationRevenue: [], totalStations: 0 });
      }

      const queryDate = (request.query as any)?.date || null;
      const todayStr = new Date().toISOString().split('T')[0];
      const isFutureDate = queryDate && queryDate > todayStr;

      // ── Parse trend filter FIRST so we can apply it to the DB query ──────
      const queryParams = (request.query as any) || {};
      const trendFilter = queryParams.trendFilter || queryParams.filter || 'Today';
      const reqStartDate = queryParams.startDate || null;
      const reqEndDate = queryParams.endDate || null;

      let trendStart = getISTMidnight(0);
      let trendEnd = new Date(getISTMidnight(0).getTime() + 24 * 60 * 60 * 1000 - 1);

      if (trendFilter === 'Today') {
        // today bounds — already set
      } else if (trendFilter === 'Yesterday') {
        trendStart.setDate(trendStart.getDate() - 1);
        trendEnd.setDate(trendEnd.getDate() - 1);
      } else if (trendFilter === '7D') {
        trendStart.setDate(trendStart.getDate() - 6);
      } else if (trendFilter === '15D') {
        trendStart.setDate(trendStart.getDate() - 14);
      } else if (trendFilter === '30D') {
        trendStart.setDate(trendStart.getDate() - 29);
      } else if (trendFilter === '90D') {
        trendStart.setDate(trendStart.getDate() - 89);
      } else if (trendFilter === '6M') {
        trendStart.setDate(trendStart.getDate() - 180);
      } else if (trendFilter === '1Y') {
        trendStart.setDate(trendStart.getDate() - 365);
      } else if (trendFilter === 'Custom' && reqStartDate && reqEndDate) {
        trendStart = new Date(reqStartDate);
        trendStart.setHours(0, 0, 0, 0);
        trendEnd = new Date(reqEndDate);
        trendEnd.setHours(23, 59, 59, 999);
      }
      // ─────────────────────────────────────────────────────────────────────

      let myStations = await Station.findAll({ where: { ownerId } });
      const myStationNames = myStations.map((s: any) => s.name);
      const myStationIds = myStations.map((s: any) => String(s.id));

      const allChargers = await Charger.findAll({ order: [['createdAt', 'DESC']] });
      const ownerChargers = allChargers.filter((c: any) =>
        myStationIds.includes(String(c.stationId)) ||
        myStationNames.includes(String(c.stationId))
      );
      const ownerChargerIds = ownerChargers.map((c: any) => String(c.id)).filter(Boolean);
      const ownerChargerOcppIds = ownerChargers.map((c: any) => String(c.ocppId)).filter(Boolean);

      const stationCreatedTimestamps = [
        ...myStations.map((s: any) => s.createdAt ? new Date(s.createdAt).getTime() : null),
        ...ownerChargers.map((c: any) => c.createdAt ? new Date(c.createdAt).getTime() : null)
      ].filter(Boolean) as number[];

      const earliestStationCreatedDate = stationCreatedTimestamps.length > 0
        ? new Date(Math.min(...stationCreatedTimestamps))
        : null;

      if (isFutureDate) {
        const futureStationsWithChargers = myStations.filter((s: any) =>
          ownerChargers.some((c: any) => String(c.stationId) === String(s.id) || String(c.stationId) === String(s.name))
        );
        const futureStationsForRate = futureStationsWithChargers.length > 0 ? futureStationsWithChargers : myStations;
        const futureStationRates = futureStationsForRate
          .map((s: any) => Number(s.pricePerUnit) || Number(s.priceDC) || 0)
          .filter((r: number) => r > 0);
        const futureConfiguredUnitRate = futureStationRates.length > 0
          ? Math.round((futureStationRates.reduce((a: number, b: number) => a + b, 0) / futureStationRates.length) * 100) / 100
          : 18.00;
        return reply.send({
          configuredUnitRate: futureConfiguredUnitRate,
          totalCommission: 0,
          todayCommission: 0,
          activeSessions: 0,
          busyChargers: 0,
          onlineChargers: myStations.length || 1,
          totalChargers: myStations.length || 1,
          maintenanceChargers: 0,
          offlineChargers: 0,
          faultyChargers: 0,
          pendingSettlements: 0,
          customerVisits: 0,
          totalBookings: 0,
          energyDelivered: 0,
          commissionSessionsTrend: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(name => ({ name, commission: 0, sessions: 0 })),
          stationPerformance: myStations.map(s => ({ name: s.name || s.id, commission: 0 })),
          peakHours: [8, 10, 12, 14, 16, 18, 20].map(h => ({ hour: `${h}:00`, sessions: 0 })),
          hourlyEnergy: [8, 10, 12, 14, 16, 18, 20].map(h => ({ hour: `${h}:00`, energy: 0 })),
          isFlat: true
        });
      }

      const stationMatchArr = [...myStationIds, ...myStationNames].filter(Boolean);
      const orConditions: any[] = [];
      if (ownerId) orConditions.push({ ownerId });
      if (stationMatchArr.length > 0) orConditions.push({ stationId: { [Op.in]: stationMatchArr } });
      if (ownerChargerIds.length > 0) orConditions.push({ chargerId: { [Op.in]: ownerChargerIds } });
      if (ownerChargerOcppIds.length > 0) orConditions.push({ chargerId: { [Op.in]: ownerChargerOcppIds } });

      let allBookings = orConditions.length > 0 ? await Booking.findAll({
        where: {
          [Op.or]: orConditions,
          createdAt: { [Op.between]: [trendStart, trendEnd] }
        }
      }).catch(() => []) : [];

      allBookings = allBookings.filter((b: any) => {
        const s = String(b.status || '').toLowerCase();
        return s === 'completed';
      });

      let selectedDateBookings = allBookings;

      if (queryDate) {
        const dDate = new Date(queryDate);
        if (dDate >= trendStart && dDate <= trendEnd) {
          selectedDateBookings = allBookings.filter((b: any) => new Date(b.createdAt || b.startTime || new Date()).toISOString().split('T')[0] === queryDate);
        } else {
          const qStart = new Date(queryDate);
          qStart.setHours(0, 0, 0, 0);
          const qEnd = new Date(queryDate);
          qEnd.setHours(23, 59, 59, 999);

          selectedDateBookings = orConditions.length > 0 ? await Booking.findAll({
            where: {
              [Op.or]: orConditions,
              createdAt: { [Op.between]: [qStart, qEnd] }
            }
          }).catch(() => []) : [];

          selectedDateBookings = selectedDateBookings.filter((b: any) => {
            const s = String(b.status || '').toLowerCase();
            return s === 'completed';
          });
        }
      }

      // Dynamically fetch platform commission rate from stations / tenant DB table
      const stationMapById = new Map<string, any>();
      myStations.forEach((s: any) => {
        if (s.id) stationMapById.set(String(s.id), s);
        if (s.name) stationMapById.set(String(s.name), s);
      });
      const tenant = await Tenant.findOne().catch(() => null);
      const defaultPlatformCommRate = tenant?.commissionRate != null ? Number(tenant.commissionRate) : 10;
      const ownerSharePct = tenant?.ownerShareRate != null ? Number(tenant.ownerShareRate) : 20;

      const activeGovtRateObj = await GovernmentEnergyRate?.findOne?.({ where: { status: 'Active' } }).catch(() => null);
      const activeGovtRateVal = activeGovtRateObj?.ratePerKwh != null ? Number(activeGovtRateObj.ratePerKwh) : 5.00;

      const bookingsToUse = allBookings;
      const bookingsCount = bookingsToUse.length;

      let totalUnitPriceSum = 0;
      let totalFeeSum = 0;
      let totalPriceSum = 0;
      let totalGstSum = 0;
      let grossRevenue = 0;
      let totalCommissionSum = 0;

      const getBookingOwnerEarnings = (b: any): number => {
        const isCompleted = String(b.status || '').toLowerCase() === 'completed';
        if (!isCompleted) return 0;
        const st = b.stationId ? stationMapById.get(String(b.stationId)) : (b.stationName ? stationMapById.get(String(b.stationName)) : null);
        const f = calculateSessionFinancials(b, {
          govtEnergyRate: activeGovtRateVal,
          ownerShareRate: ownerSharePct,
          stationOverrides: st,
          ...(st?.hasCustomSessionFee ? { sessionFee: Number(st.customSessionFee) } : {}),
          ...(st?.hasCustomConvenienceFee ? { convenienceFee: Number(st.customConvenienceFee) } : {})
        });
        return f.commission;
      };

      bookingsToUse.forEach((b: any) => {
        const isCompleted = String(b.status || '').toLowerCase() === 'completed';
        if (!isCompleted) return;
        const st = b.stationId ? stationMapById.get(String(b.stationId)) : (b.stationName ? stationMapById.get(String(b.stationName)) : null);
        const f = calculateSessionFinancials(b, {
          govtEnergyRate: activeGovtRateVal,
          ownerShareRate: ownerSharePct,
          stationOverrides: st,
          ...(st?.hasCustomSessionFee ? { sessionFee: Number(st.customSessionFee) } : {}),
          ...(st?.hasCustomConvenienceFee ? { convenienceFee: Number(st.customConvenienceFee) } : {})
        });

        totalUnitPriceSum += f.energySubtotal;
        totalFeeSum += f.totalFee;
        totalPriceSum += f.totalPrice;
        totalGstSum += f.gst;
        grossRevenue += f.grandTotal;
        totalCommissionSum += f.commission;
      });

      const commission = Math.round(totalCommissionSum * 100) / 100;

      let allConnectors: any[] = [];
      try {
        if (Charger.sequelize) {
          const [results] = await Charger.sequelize.query('SELECT * FROM "Connectors"');
          const rawConnectors = (results as any[]) || [];
          const connMap = new Map();
          for (const conn of rawConnectors) {
            const key = conn.ocppConnectionName + '_' + conn.connectorId;
            if (!connMap.has(key)) {
              connMap.set(key, conn);
            } else {
              const existing = connMap.get(key);
              if (conn.timestamp && !existing.timestamp) {
                connMap.set(key, conn);
              } else if (conn.timestamp && existing.timestamp) {
                if (new Date(conn.timestamp) > new Date(existing.timestamp)) {
                  connMap.set(key, conn);
                }
              }
            }
          }
          allConnectors = Array.from(connMap.values());
        }
      } catch (e) {
        // Fallback
      }

      let busyChargers = 0;
      let onlineChargers = 0;
      let offlineChargers = 0;
      let maintenanceChargers = 0;
      let faultyChargers = 0;
      let totalGunsCount = 0;

      ownerChargers.forEach((c: any) => {
        const cId = c.id || c.ocppId;
        const myConnectors = allConnectors.filter(conn =>
          (String(conn.ocppConnectionName) === String(cId) || String(conn.ocppConnectionName) === String(c.ocppId)) && conn.connectorId > 0
        );

        if (myConnectors.length > 0) {
          myConnectors.forEach(gun => {
            totalGunsCount++;
            const s = (gun.status || c.status || '').toLowerCase();
            if (s === 'charging' || s === 'in use' || s === 'occupied' || s === 'preparing' || s === 'busy') {
              busyChargers++;
            } else if (s === 'available' || s === 'active' || s === 'online') {
              onlineChargers++;
            } else if (s === 'maintenance') {
              maintenanceChargers++;
            } else if (s === 'faulted' || s === 'faulty') {
              faultyChargers++;
            } else {
              offlineChargers++;
            }
          });
        } else {
          const gunsInCharger = Number(c.numberOfGuns || c.guns || c.numGuns || c.connectorsCount || 1);
          totalGunsCount += gunsInCharger;
          const stat = (c.status || '').toLowerCase();
          if (stat === 'busy' || stat === 'in use' || stat === 'charging') {
            busyChargers++;
          } else if (stat === 'active' || stat === 'online' || stat === 'available') {
            onlineChargers++;
          } else if (stat === 'maintenance') {
            maintenanceChargers++;
          } else if (stat === 'faulty' || stat === 'faulted') {
            faultyChargers++;
          } else {
            offlineChargers++;
          }
        }
      });

      // Chargers with active charging sessions OR upcoming / confirmed bookings are marked as Busy
      const validBusyStatuses = [
        'active', 'ongoing', 'Charging', 'charging', 'Top-up', 'in use', 'busy',
        'upcoming', 'Upcoming', 'confirmed', 'Confirmed', 'reserved', 'Reserved', 'pending', 'Pending'
      ];

      const busyBookings = await Booking.findAll({
        where: {
          [Op.or]: [
            { ownerId },
            { stationId: { [Op.in]: [...myStationIds, ...myStationNames] } },
            ...(ownerChargerIds.length > 0 ? [{ chargerId: { [Op.in]: ownerChargerIds } }] : []),
            ...(ownerChargerOcppIds.length > 0 ? [{ chargerId: { [Op.in]: ownerChargerOcppIds } }] : []),
          ],
          status: { [Op.in]: validBusyStatuses }
        }
      }).catch(() => []);

      const activeSessionsCount = busyBookings.filter((b: any) =>
        ['active', 'ongoing', 'charging', 'top-up', 'in use', 'busy'].includes(String(b.status || '').toLowerCase())
      ).length;

      const totalChargersNum = ownerChargers.length || totalGunsCount || 1;
      const bookedChargerIds = new Set(busyBookings.map((b: any) => String(b.chargerId || b.stationId || '').trim()).filter(Boolean));

      busyChargers = busyBookings.length > 0 ? Math.min(totalChargersNum, Math.max(bookedChargerIds.size, busyBookings.length)) : 0;
      onlineChargers = Math.max(0, totalChargersNum - busyChargers);

      const todayStartIST = getISTMidnight(0);
      const todayEndIST = new Date(todayStartIST.getTime() + 24 * 60 * 60 * 1000 - 1);
      const todayBookings = allBookings.filter((b: any) => {
        const bTime = new Date(b.createdAt || b.startTime || new Date()).getTime();
        return bTime >= todayStartIST.getTime() && bTime <= todayEndIST.getTime();
      });
      const todayCommission = Math.round(todayBookings.reduce((sum: number, b: any) => sum + getBookingOwnerEarnings(b), 0) * 100) / 100;

      const commissionFactor = ownerSharePct / 100;

      // trendFilter, trendStart, trendEnd already calculated above — no need to repeat

      const diffDays = Math.max(1, Math.ceil((trendEnd.getTime() - trendStart.getTime()) / (1000 * 60 * 60 * 24)));
      const commissionSessionsTrend: any[] = [];
      const customEnergyTrend: any[] = [];

      if (trendFilter === 'Today' || trendFilter === 'Yesterday' || (trendFilter === 'Custom' && diffDays <= 1)) {
        for (let h = 0; h <= 24; h += 3) {
          let hRevenue = 0;
          let hSessions = 0;
          let hEnergy = 0;
          let hCommission = 0;

          if (h < 24) {
            const hStart = getISTHourBoundary(trendStart, h);
            const hEnd = getISTHourBoundary(trendStart, h + 2, 3599999); // + 59:59.999

            if (!earliestStationCreatedDate || hEnd >= earliestStationCreatedDate) {
              allBookings.forEach((b: any) => {
                const bTime = new Date(b.createdAt || b.startTime || new Date()).getTime();
                if (bTime >= hStart.getTime() && bTime <= hEnd.getTime()) {
                  hSessions++;
                  hRevenue += ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0);
                  hEnergy += getBookingEnergy(b);
                  hCommission += getBookingOwnerEarnings(b);
                }
              });
            }
          }
          const ampm = h >= 12 && h < 24 ? 'PM' : 'AM';
          const hourLabel = `${h % 12 === 0 ? 12 : h % 12} ${ampm}`;
          commissionSessionsTrend.push({
            name: hourLabel,
            commission: Math.round(hCommission * 100) / 100,
            sessions: hSessions
          });
          customEnergyTrend.push({
            name: hourLabel,
            energy: Math.round(hEnergy * 10) / 10
          });
        }
      } else if (trendFilter === '30D') {
        const daysTotal = Math.max(1, Math.ceil((trendEnd.getTime() - trendStart.getTime()) / (1000 * 60 * 60 * 24)));
        const step = Math.ceil(daysTotal / 4);

        const weekRanges = [
          { name: 'Week 1', startIdx: 0, endIdx: step - 1 },
          { name: 'Week 2', startIdx: step, endIdx: step * 2 - 1 },
          { name: 'Week 3', startIdx: step * 2, endIdx: step * 3 - 1 },
          { name: 'Week 4', startIdx: step * 3, endIdx: daysTotal - 1 },
        ];

        weekRanges.forEach(w => {
          const wStart = new Date(trendStart);
          wStart.setDate(wStart.getDate() + w.startIdx);
          wStart.setHours(0, 0, 0, 0);

          const wEnd = new Date(trendStart);
          wEnd.setDate(wEnd.getDate() + w.endIdx);
          wEnd.setHours(23, 59, 59, 999);

          let wRevenue = 0;
          let wSessions = 0;
          let wCommission = 0;

          if (!earliestStationCreatedDate || wEnd >= earliestStationCreatedDate) {
            allBookings.forEach((b: any) => {
              const bTime = new Date(b.createdAt || b.startTime || new Date()).getTime();
              if (bTime >= wStart.getTime() && bTime <= wEnd.getTime()) {
                wSessions++;
                wRevenue += ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0);
                wCommission += getBookingOwnerEarnings(b);
              }
            });
          }
          commissionSessionsTrend.push({
            name: w.name,
            commission: Math.round(wCommission * 100) / 100,
            sessions: wSessions
          });
        });
      } else if (trendFilter === '1Y') {
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const currentYear = new Date().getFullYear();

        months.forEach((mName, mIdx) => {
          const mStart = new Date(currentYear, mIdx, 1, 0, 0, 0, 0);
          const mEnd = new Date(currentYear, mIdx + 1, 0, 23, 59, 59, 999);

          let mRevenue = 0;
          let mSessions = 0;
          let mCommission = 0;

          if (!earliestStationCreatedDate || mEnd >= earliestStationCreatedDate) {
            allBookings.forEach((b: any) => {
              const bTime = new Date(b.createdAt || b.startTime || new Date()).getTime();
              if (bTime >= mStart.getTime() && bTime <= mEnd.getTime()) {
                mSessions++;
                mRevenue += ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0);
                mCommission += getBookingOwnerEarnings(b);
              }
            });
          }
          commissionSessionsTrend.push({
            name: mName,
            commission: Math.round(mCommission * 100) / 100,
            sessions: mSessions
          });
        });
      } else {
        if (diffDays <= 31) {
          const curr = new Date(trendStart);
          while (curr <= trendEnd) {
            const dStart = new Date(curr);
            dStart.setHours(0, 0, 0, 0);
            const dEnd = new Date(curr);
            dEnd.setHours(23, 59, 59, 999);

            let dRevenue = 0;
            let dSessions = 0;
            let dEnergy = 0;
            let dCommission = 0;

            if (!earliestStationCreatedDate || dEnd >= earliestStationCreatedDate) {
              allBookings.forEach((b: any) => {
                const bTime = new Date(b.createdAt || b.startTime || new Date()).getTime();
                if (bTime >= dStart.getTime() && bTime <= dEnd.getTime()) {
                  dSessions++;
                  dRevenue += ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0);
                  dEnergy += getBookingEnergy(b);
                  dCommission += getBookingOwnerEarnings(b);
                }
              });
            }
            const dateFormatted = curr.toLocaleDateString('en-US', { day: '2-digit', month: 'short' });
            commissionSessionsTrend.push({
              name: dateFormatted,
              commission: Math.round(dCommission * 100) / 100,
              sessions: dSessions
            });
            customEnergyTrend.push({
              name: dateFormatted,
              energy: Math.round(dEnergy * 10) / 10
            });
            curr.setDate(curr.getDate() + 1);
          }
        } else if (diffDays <= 90) {
          const curr = new Date(trendStart);
          let wIdx = 1;
          while (curr <= trendEnd) {
            const weekEnd = new Date(curr);
            weekEnd.setDate(weekEnd.getDate() + 6);
            weekEnd.setHours(23, 59, 59, 999);
            const actualEnd = weekEnd > trendEnd ? trendEnd : weekEnd;

            let wRevenue = 0;
            let wSessions = 0;
            let wEnergy = 0;
            let wCommission = 0;

            if (!earliestStationCreatedDate || actualEnd >= earliestStationCreatedDate) {
              allBookings.forEach((b: any) => {
                const bTime = new Date(b.createdAt || b.startTime || new Date()).getTime();
                if (bTime >= curr.getTime() && bTime <= actualEnd.getTime()) {
                  wSessions++;
                  wRevenue += ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0);
                  wEnergy += getBookingEnergy(b);
                  wCommission += getBookingOwnerEarnings(b);
                }
              });
            }
            const label = `Week ${wIdx}`;
            commissionSessionsTrend.push({
              name: label,
              commission: Math.round(wCommission * 100) / 100,
              sessions: wSessions
            });
            customEnergyTrend.push({
              name: label,
              energy: Math.round(wEnergy * 10) / 10
            });
            wIdx++;
            curr.setDate(curr.getDate() + 7);
          }
        } else if (diffDays <= 365) {
          const curr = new Date(trendStart);
          while (curr <= trendEnd) {
            const mStart = new Date(curr.getFullYear(), curr.getMonth(), 1, 0, 0, 0, 0);
            const mEnd = new Date(curr.getFullYear(), curr.getMonth() + 1, 0, 23, 59, 59, 999);
            const actualEnd = mEnd > trendEnd ? trendEnd : mEnd;
            const actualStart = mStart < trendStart ? trendStart : mStart;

            let mRevenue = 0;
            let mSessions = 0;
            let mEnergy = 0;
            let mCommission = 0;

            if (!earliestStationCreatedDate || actualEnd >= earliestStationCreatedDate) {
              allBookings.forEach((b: any) => {
                const bTime = new Date(b.createdAt || b.startTime || new Date()).getTime();
                if (bTime >= actualStart.getTime() && bTime <= actualEnd.getTime()) {
                  mSessions++;
                  mRevenue += ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0);
                  mEnergy += getBookingEnergy(b);
                  mCommission += getBookingOwnerEarnings(b);
                }
              });
            }
            const label = actualStart.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
            commissionSessionsTrend.push({
              name: label,
              commission: Math.round(mCommission * 100) / 100,
              sessions: mSessions
            });
            customEnergyTrend.push({
              name: label,
              energy: Math.round(mEnergy * 10) / 10
            });
            curr.setMonth(curr.getMonth() + 1);
            curr.setDate(1);
          }
        } else {
          const curr = new Date(trendStart);
          while (curr <= trendEnd) {
            const yStart = new Date(curr.getFullYear(), 0, 1, 0, 0, 0, 0);
            const yEnd = new Date(curr.getFullYear(), 11, 31, 23, 59, 59, 999);
            const actualEnd = yEnd > trendEnd ? trendEnd : yEnd;
            const actualStart = yStart < trendStart ? trendStart : yStart;

            let yRevenue = 0;
            let ySessions = 0;
            let yEnergy = 0;
            let yCommission = 0;

            if (!earliestStationCreatedDate || actualEnd >= earliestStationCreatedDate) {
              allBookings.forEach((b: any) => {
                const bTime = new Date(b.createdAt || b.startTime || new Date()).getTime();
                if (bTime >= actualStart.getTime() && bTime <= actualEnd.getTime()) {
                  ySessions++;
                  yRevenue += ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0);
                  yEnergy += getBookingEnergy(b);
                  yCommission += getBookingOwnerEarnings(b);
                }
              });
            }
            const label = `${actualStart.getFullYear()}`;
            commissionSessionsTrend.push({
              name: label,
              commission: Math.round(yCommission * 100) / 100,
              sessions: ySessions
            });
            customEnergyTrend.push({
              name: label,
              energy: Math.round(yEnergy * 10) / 10
            });
            curr.setFullYear(curr.getFullYear() + 1);
            curr.setMonth(0);
            curr.setDate(1);
          }
        }
      }

      const stationPerformance = ownerChargers.length > 0
        ? ownerChargers.map((charger: any) => {
          let chgCommission = 0;
          bookingsToUse.forEach((b: any) => {
            if (String(b.chargerId) === String(charger.id) || String(b.chargerId) === String(charger.ocppId) || String(b.stationId) === String(charger.stationId)) {
              chgCommission += getBookingOwnerEarnings(b);
            }
          });
          return {
            name: charger.name || charger.modelName || charger.ocppId || 'Charger',
            commission: Math.round(chgCommission * 100) / 100
          };
        })
        : myStations.map((station: any) => {
          let stCommission = 0;
          bookingsToUse.forEach((b: any) => {
            if (String(b.stationId) === String(station.id) || b.stationId === station.name) {
              stCommission += getBookingOwnerEarnings(b);
            }
          });
          return {
            name: station.name || String(station.id) || 'Station',
            commission: Math.round(stCommission * 100) / 100
          };
        });

      const peakHours: any[] = [];
      const hourlyEnergy: any[] = [];
      [8, 10, 12, 14, 16, 18, 20].forEach(h => {
        let hSessions = 0;
        let hEnergy = 0;
        selectedDateBookings.forEach((b: any) => {
          const bDate = parseSafeDate(b.startTime || b.createdAt || b.updatedAt);
          if (bDate) {
            const bInfo = getISTInfo(bDate);
            if (bInfo.hour >= h && bInfo.hour < h + 2) {
              hSessions++;
              hEnergy += getBookingEnergy(b);
            }
          }
        });
        peakHours.push({ hour: `${h}:00`, sessions: hSessions });
        hourlyEnergy.push({ hour: `${h}:00`, energy: Math.round(hEnergy * 10) / 10 });
      });

      // ── Weekly Energy: last 7 days, one bucket per day ─────────────────────
      const weeklyEnergy: any[] = [];
      {
        const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        for (let d = 6; d >= 0; d--) {
          const dayStart = new Date();
          dayStart.setHours(0, 0, 0, 0);
          dayStart.setDate(dayStart.getDate() - d);
          const dayEnd = new Date(dayStart);
          dayEnd.setHours(23, 59, 59, 999);
          const dayStr = getISTInfo(dayStart).dateStr;
          const dayLabel = dayNames[dayStart.getDay()];
          let dayEnergy = 0;

          if (!earliestStationCreatedDate || dayEnd >= earliestStationCreatedDate) {
            allBookings.forEach((b: any) => {
              const bDate = parseSafeDate(b.startTime || b.createdAt || b.updatedAt);
              if (bDate && getISTInfo(bDate).dateStr === dayStr) {
                dayEnergy += getBookingEnergy(b);
              }
            });
          }
          weeklyEnergy.push({
            day: dayLabel,
            date: dayStr,
            energy: Math.round(dayEnergy * 10) / 10
          });
        }
      }

      // ── Monthly Energy: one bucket per calendar month (last 12 months) ──────
      const monthlyEnergy: any[] = [];
      {
        const monthShortNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const now = new Date();
        for (let m = 11; m >= 0; m--) {
          const mDate = new Date(now.getFullYear(), now.getMonth() - m, 1);
          const mStart = new Date(mDate.getFullYear(), mDate.getMonth(), 1, 0, 0, 0, 0);
          const mEnd = new Date(mDate.getFullYear(), mDate.getMonth() + 1, 0, 23, 59, 59, 999);
          const mLabel = monthShortNames[mDate.getMonth()];
          let mEnergy = 0;

          if (!earliestStationCreatedDate || mEnd >= earliestStationCreatedDate) {
            allBookings.forEach((b: any) => {
              const bDate = parseSafeDate(b.startTime || b.createdAt || b.updatedAt);
              if (bDate && bDate.getTime() >= mStart.getTime() && bDate.getTime() <= mEnd.getTime()) {
                mEnergy += getBookingEnergy(b);
              }
            });
          }
          monthlyEnergy.push({
            month: mLabel,
            year: mDate.getFullYear(),
            energy: Math.round(mEnergy * 10) / 10
          });
        }
      }

      // Count Unique Customer Visits (Only Unique EV Users - repeat bookings by existing users don't increment visits)
      const uniqueCustomersSet = new Set();
      bookingsToUse.forEach((b: any) => {
        const custKey = b.userId || b.userEmail || b.customerPhone || b.idTag || b.userName || b.customerName;
        if (custKey) {
          uniqueCustomersSet.add(String(custKey).toLowerCase());
        }
      });
      // Count Unique Customer Visits using DB Users with role EV_USER who have booked at this station
      // This means: Existing EV Users (from Users table) who have used this station
      // New EV users (newly added ones from bookings) are also counted as unique
      let customerVisitsCount = 0;
      try {
        const registeredUsers: any[] = await User.findAll().catch(() => []);
        const registeredMap = new Map<string, string>();

        registeredUsers.forEach((u: any) => {
          const canonicalId = String(u.id || u.phone || u.email || u.name).toLowerCase().trim();
          if (u.id) registeredMap.set(String(u.id).toLowerCase().trim(), canonicalId);
          if (u.email) registeredMap.set(String(u.email).toLowerCase().trim(), canonicalId);
          if (u.phone) registeredMap.set(String(u.phone).toLowerCase().trim(), canonicalId);
          if (u.mobile) registeredMap.set(String(u.mobile).toLowerCase().trim(), canonicalId);
          if (u.name) registeredMap.set(String(u.name).toLowerCase().trim(), canonicalId);
        });

        const uniqueCustomerKeys = new Set<string>();

        bookingsToUse.forEach((b: any) => {
          const uId = b.userId ? String(b.userId).toLowerCase().trim() : null;
          const uEmail = (b.userEmail || b.email) ? String(b.userEmail || b.email).toLowerCase().trim() : null;
          const uPhone = (b.customerPhone || b.phone || b.mobile) ? String(b.customerPhone || b.phone || b.mobile).toLowerCase().trim() : null;
          const uName = (b.customerName || b.userName || b.name) ? String(b.customerName || b.userName || b.name).toLowerCase().trim() : null;
          const uTag = b.idTag ? String(b.idTag).toLowerCase().trim() : null;

          let matchedCanonicalId: string | null = null;
          if (uId && registeredMap.has(uId)) matchedCanonicalId = registeredMap.get(uId)!;
          else if (uEmail && registeredMap.has(uEmail)) matchedCanonicalId = registeredMap.get(uEmail)!;
          else if (uPhone && registeredMap.has(uPhone)) matchedCanonicalId = registeredMap.get(uPhone)!;
          else if (uName && registeredMap.has(uName)) matchedCanonicalId = registeredMap.get(uName)!;

          if (matchedCanonicalId) {
            uniqueCustomerKeys.add(matchedCanonicalId);
          } else {
            const guestKey = uPhone || uEmail || uName || uTag || uId;
            if (guestKey) {
              uniqueCustomerKeys.add(`guest_${guestKey}`);
            }
          }
        });

        customerVisitsCount = uniqueCustomerKeys.size;
      } catch (cvErr: any) {
        server.log.error('customerVisits calculation error:', cvErr);
        const fallbackSet = new Set<string>();
        bookingsToUse.forEach((b: any) => {
          const key = b.userId || b.idTag || b.userEmail || b.customerPhone || b.customerName;
          if (key) fallbackSet.add(String(key).toLowerCase().trim());
        });
        customerVisitsCount = fallbackSet.size;
      }

      const totalEnergyDelivered = selectedDateBookings.reduce((sum: number, b: any) => sum + getBookingEnergy(b), 0);

      // Lifetime Bookings for owner chargers
      const lifetimeBookings = orConditions.length > 0 ? await Booking.findAll({
        where: { [Op.or]: orConditions }
      }).catch(() => []) : [];

      const lifetimeRevenue = lifetimeBookings.reduce((sum: number, b: any) => sum + ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0), 0);
      const lifetimeEnergy = lifetimeBookings.reduce((sum: number, b: any) => sum + getBookingEnergy(b), 0);

      // Configured unit rate = owner's actual configured tariff (Station.pricePerUnit,
      // falling back to Station.priceDC — the same fields computeBookingPricing() reads
      // when a booking is charged), not a flat hardcoded value.
      const stationsWithChargers = myStations.filter((s: any) =>
        ownerChargers.some((c: any) => String(c.stationId) === String(s.id) || String(c.stationId) === String(s.name))
      );
      const stationsForRate = stationsWithChargers.length > 0 ? stationsWithChargers : myStations;
      const stationConfiguredRates = stationsForRate
        .map((s: any) => Number(s.pricePerUnit) || Number(s.priceDC) || 0)
        .filter((r: number) => r > 0);
      const configuredUnitRate = stationConfiguredRates.length > 0
        ? Math.round((stationConfiguredRates.reduce((a: number, b: number) => a + b, 0) / stationConfiguredRates.length) * 100) / 100
        : 18.00;

      // Per-charger breakdown respects the same globally-selected date filter
      // (bookingsToUse) as the top KPI cards, so a charger's session/energy/
      // revenue totals here always sum to the same figures shown above it —
      // no more "3 lifetime sessions" under a "2 sessions" KPI for the same period.
      const lifetimeChargerStats = ownerChargers.map((c: any) => {
        const cBookings = bookingsToUse.filter((b: any) =>
          String(b.chargerId) === String(c.id) ||
          String(b.chargerId) === String(c.ocppId) ||
          (c.id && String(b.chargerId).includes(String(c.id)))
        );
        const cSessions = cBookings.length;
        const cEnergy = cBookings.reduce((sum: number, b: any) => sum + getBookingEnergy(b), 0);
        const cRev = cBookings.reduce((sum: number, b: any) => sum + ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0), 0);

        const stIdx = myStationIds.indexOf(String(c.stationId));
        const stName = stIdx >= 0 ? myStationNames[stIdx] : (c.stationId ? `Station #${c.stationId}` : 'Station');
        const rateVal = Number(c.pricePerUnit) || (cRev > 0 && cEnergy > 0 ? Math.round((cRev / cEnergy) * 100) / 100 : configuredUnitRate);

        return {
          chargerId: c.id || c.ocppId,
          ocppId: c.ocppId || c.id,
          stationName: stName,
          stationId: c.stationId,
          totalSessions: cSessions,
          totalEnergy: Math.round(cEnergy * 1000) / 1000,
          rate: rateVal,
          totalRevenue: Math.round(cRev * 100) / 100,
          status: c.status || 'online'
        };
      });

      const {
        pendingSettlementsSum,
        paidSettlementsSum,
        availableBalance,
        onHoldBalance,
      } = await computeOwnerAvailableBalance(String(ownerId), myStations);

      const stats = {
        totalRevenue: Math.round(grossRevenue * 100) / 100,
        totalUnitPrice: Math.round(totalUnitPriceSum * 100) / 100,
        totalFee: Math.round(totalFeeSum * 100) / 100,
        totalPrice: Math.round(totalPriceSum * 100) / 100,
        totalGst: Math.round(totalGstSum * 100) / 100,
        lifetimeRevenue: Math.round(lifetimeRevenue * 100) / 100,
        lifetimeEnergy: Math.round(lifetimeEnergy * 1000) / 1000,
        configuredUnitRate,
        totalSessions: bookingsCount,
        lifetimeSessions: lifetimeBookings.length,
        lifetimeChargerStats,
        totalCommission: commission,
        ownerCommission: commission,
        netEarnings: commission,
        todayCommission: todayCommission,
        activeSessions: activeSessionsCount,
        busyChargers: activeSessionsCount,
        onlineChargers,
        totalChargers: ownerChargers.length,
        totalGuns: totalGunsCount,
        busyGuns: busyChargers,
        maintenanceChargers,
        offlineChargers,
        faultyChargers,
        pendingSettlements: Math.round(pendingSettlementsSum * 100) / 100,
        paidSettlements: Math.round(paidSettlementsSum * 100) / 100,
        availableBalance,
        onHoldBalance,
        customerVisits: customerVisitsCount,
        totalBookings: bookingsCount,
        energyDelivered: totalEnergyDelivered,
        commissionSessionsTrend,
        customEnergyTrend,
        stationPerformance,
        peakHours,
        hourlyEnergy,
        weeklyEnergy,
        monthlyEnergy,
      };

      return reply.send(stats);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 3.4. Dedicated Customer Visits API
  // Returns: total unique EV users charging at owner stations within active filter period + 24h registration breakdown
  server.get('/api/station-owner/dashboard/customer-visits', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getStationOwner(request);
      const ownerId = user?.id || null;
      if (!ownerId) return reply.send({ customerVisits: 0, totalRegisteredEvUsers: 0, newlyRegisteredToday: 0, newGuestUsers: 0, existingRegisteredUsers: 0 });

      const queryParams = (request.query as any) || {};
      const trendFilter = queryParams.trendFilter || queryParams.filter || 'Today';
      const reqStartDate = queryParams.startDate || null;
      const reqEndDate = queryParams.endDate || null;

      let trendStart = getISTMidnight(0);
      let trendEnd = new Date(getISTMidnight(0).getTime() + 24 * 60 * 60 * 1000 - 1);

      if (trendFilter === 'Today') {
        // Today bounds
      } else if (trendFilter === 'Yesterday') {
        trendStart.setDate(trendStart.getDate() - 1);
        trendEnd.setDate(trendEnd.getDate() - 1);
      } else if (trendFilter === '7D') {
        trendStart.setDate(trendStart.getDate() - 6);
      } else if (trendFilter === '15D') {
        trendStart.setDate(trendStart.getDate() - 14);
      } else if (trendFilter === '30D') {
        trendStart.setDate(trendStart.getDate() - 29);
      } else if (trendFilter === '90D') {
        trendStart.setDate(trendStart.getDate() - 89);
      } else if (trendFilter === '6M') {
        trendStart.setDate(trendStart.getDate() - 180);
      } else if (trendFilter === '1Y') {
        trendStart.setDate(trendStart.getDate() - 365);
      } else if (trendFilter === 'Custom' && reqStartDate && reqEndDate) {
        trendStart = new Date(reqStartDate);
        trendStart.setHours(0, 0, 0, 0);
        trendEnd = new Date(reqEndDate);
        trendEnd.setHours(23, 59, 59, 999);
      }

      const myStations = await Station.findAll({ where: { ownerId } }).catch(() => []);
      const myStationIds = myStations.map((s: any) => String(s.id));
      const myStationNames = myStations.map((s: any) => s.name).filter(Boolean);

      const stationMatchArr = [...myStationIds, ...myStationNames].filter(Boolean);
      const orConditions: any[] = [];
      if (ownerId) orConditions.push({ ownerId });
      if (stationMatchArr.length > 0) orConditions.push({ stationId: { [Op.in]: stationMatchArr } });

      const bookingsToUse = orConditions.length > 0 ? await Booking.findAll({
        where: {
          [Op.or]: orConditions,
          createdAt: { [Op.between]: [trendStart, trendEnd] }
        }
      }).catch(() => []) : [];

      const registeredUsers: any[] = await User.findAll().catch(() => []);
      const registeredMap = new Map<string, any>();

      registeredUsers.forEach((u: any) => {
        const canonicalId = String(u.id || u.phone || u.email || u.name).toLowerCase().trim();
        const userMeta = { canonicalId, createdAt: u.createdAt ? new Date(u.createdAt) : null };

        if (u.id) registeredMap.set(String(u.id).toLowerCase().trim(), userMeta);
        if (u.email) registeredMap.set(String(u.email).toLowerCase().trim(), userMeta);
        if (u.phone) registeredMap.set(String(u.phone).toLowerCase().trim(), userMeta);
        if (u.mobile) registeredMap.set(String(u.mobile).toLowerCase().trim(), userMeta);
        if (u.name) registeredMap.set(String(u.name).toLowerCase().trim(), userMeta);
      });

      const uniqueCustomerKeys = new Set<string>();
      let newlyRegisteredTodayCount = 0;
      let newGuestUsersCount = 0;
      let existingRegisteredCount = 0;

      const now = new Date();
      const todayStartTs = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime();

      bookingsToUse.forEach((b: any) => {
        const uId = b.userId ? String(b.userId).toLowerCase().trim() : null;
        const uEmail = (b.userEmail || b.email) ? String(b.userEmail || b.email).toLowerCase().trim() : null;
        const uPhone = (b.customerPhone || b.phone || b.mobile) ? String(b.customerPhone || b.phone || b.mobile).toLowerCase().trim() : null;
        const uName = (b.customerName || b.userName || b.name) ? String(b.customerName || b.userName || b.name).toLowerCase().trim() : null;
        const uTag = b.idTag ? String(b.idTag).toLowerCase().trim() : null;

        let userMeta: any = null;
        if (uId && registeredMap.has(uId)) userMeta = registeredMap.get(uId)!;
        else if (uEmail && registeredMap.has(uEmail)) userMeta = registeredMap.get(uEmail)!;
        else if (uPhone && registeredMap.has(uPhone)) userMeta = registeredMap.get(uPhone)!;
        else if (uName && registeredMap.has(uName)) userMeta = registeredMap.get(uName)!;

        if (userMeta) {
          if (!uniqueCustomerKeys.has(userMeta.canonicalId)) {
            uniqueCustomerKeys.add(userMeta.canonicalId);

            // 24 Hours / Same-Day Rule: Check if registered today / < 24 hours ago
            const regTs = userMeta.createdAt ? userMeta.createdAt.getTime() : 0;
            const isRegisteredToday = regTs > 0 && (regTs >= todayStartTs || (now.getTime() - regTs < 24 * 3600 * 1000));

            if (isRegisteredToday) {
              newlyRegisteredTodayCount++;
            } else {
              existingRegisteredCount++;
            }
          }
        } else {
          const guestKey = uPhone || uEmail || uName || uTag || uId;
          if (guestKey && !uniqueCustomerKeys.has(`guest_${guestKey}`)) {
            uniqueCustomerKeys.add(`guest_${guestKey}`);
            newGuestUsersCount++;
          }
        }
      });

      return reply.send({
        customerVisits: uniqueCustomerKeys.size,
        totalRegisteredEvUsers: registeredUsers.length,
        matchedRegisteredUsers: newlyRegisteredTodayCount + existingRegisteredCount,
        newlyRegisteredToday: newlyRegisteredTodayCount,
        newGuestUsers: newGuestUsersCount,
        existingRegisteredUsers: existingRegisteredCount,
        totalBookings: bookingsToUse.length
      });
    } catch (error: any) {
      server.log.error(error);
      return reply.send({
        customerVisits: 0,
        totalRegisteredEvUsers: 0,
        newlyRegisteredToday: 0,
        newGuestUsers: 0,
        existingRegisteredUsers: 0,
        totalBookings: 0
      });
    }
  });

  // 3.4.1. Dedicated Station Owner EV Users API
  // Returns: EV users who have booked at this station owner's stations
  server.get('/api/station-owner/ev-users', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getStationOwner(request);
      const ownerId = user?.id || (request.query as any)?.ownerId || (request.query as any)?.userId || null;
      if (!ownerId) return reply.send([]);

      const ownerKeys = [String(ownerId)];
      if (user?.email && !ownerKeys.includes(String(user.email))) ownerKeys.push(String(user.email));
      if (user?.userCode && !ownerKeys.includes(String(user.userCode))) ownerKeys.push(String(user.userCode));
      if (user?.sub && !ownerKeys.includes(String(user.sub))) ownerKeys.push(String(user.sub));

      // 1. Find all stations belonging to this station owner
      const myStations = await Station.findAll({
        where: {
          [Op.or]: [
            { ownerId: { [Op.in]: ownerKeys } },
            ...(user?.stationName ? [{ name: user.stationName }] : [])
          ]
        },
        attributes: ['id', 'name', 'city', 'state']
      }).catch((err) => {
        server.log.error('Error finding owner stations:', err);
        return [];
      });

      const myStationIds = myStations.map((s: any) => String(s.id));
      const myStationNames = myStations.map((s: any) => s.name).filter(Boolean);
      const stationMap = new Map<string, any>();
      myStations.forEach((s: any) => stationMap.set(String(s.id), s));
      myStations.forEach((s: any) => { if (s.name) stationMap.set(String(s.name), s); });

      // 1b. Find all chargers belonging to this station owner's stations
      const allChargers = await Charger.findAll().catch(() => []);
      const ownerChargers = allChargers.filter((c: any) =>
        myStationIds.includes(String(c.stationId)) ||
        myStationNames.includes(String(c.stationId)) ||
        (c.ownerId && ownerKeys.includes(String(c.ownerId)))
      );
      const myChargerIds = ownerChargers.map((c: any) => String(c.id));

      // 2. Query bookings made at these stations / chargers OR with this ownerId
      const bookingWhereConditions: any[] = [];
      if (myStationIds.length > 0) {
        bookingWhereConditions.push({ stationId: { [Op.in]: myStationIds } });
      }
      if (myStationNames.length > 0) {
        bookingWhereConditions.push({ stationId: { [Op.in]: myStationNames } });
      }
      if (myChargerIds.length > 0) {
        bookingWhereConditions.push({ chargerId: { [Op.in]: myChargerIds } });
      }
      if (ownerKeys.length > 0) {
        bookingWhereConditions.push({ ownerId: { [Op.in]: ownerKeys } });
      }

      let ownerBookings = bookingWhereConditions.length > 0
        ? await Booking.findAll({
          where: { [Op.or]: bookingWhereConditions },
          order: [['createdAt', 'DESC']]
        }).catch(() => [])
        : [];

      // Fallback: If no bookings found via stationId, check all bookings
      if (ownerBookings.length === 0) {
        const allBookings = await Booking.findAll({ order: [['createdAt', 'DESC']] }).catch(() => []);
        ownerBookings = allBookings.filter((b: any) =>
          myStationIds.includes(String(b.stationId)) ||
          myStationNames.includes(String(b.stationId)) ||
          myChargerIds.includes(String(b.chargerId)) ||
          (b.ownerId && ownerKeys.includes(String(b.ownerId)))
        );
      }

      // 3. Extract unique EV user IDs, emails, and phones from bookings
      const evUserIds = [...new Set(ownerBookings.map((b: any) => String(b.userId || '')).filter(Boolean))];
      const evUserEmails = [...new Set(ownerBookings.map((b: any) => String(b.customerEmail || b.userEmail || '')).filter(Boolean))];
      const evUserPhones = [...new Set(ownerBookings.map((b: any) => String(b.customerPhone || b.phone || b.mobile || '')).filter(Boolean))];

      let evUsers: any[] = [];
      const userConditions: any[] = [];
      if (evUserIds.length > 0) userConditions.push({ id: { [Op.in]: evUserIds } });
      if (evUserEmails.length > 0) userConditions.push({ email: { [Op.in]: evUserEmails } });
      if (evUserPhones.length > 0) userConditions.push({ mobile: { [Op.in]: evUserPhones } });

      if (userConditions.length > 0) {
        evUsers = await User.findAll({
          where: { [Op.or]: userConditions }
        }).catch(() => []);
      }

      // Fallback: If no users retrieved by conditions but bookings exist, synthesize users from bookings
      if (evUsers.length === 0 && ownerBookings.length > 0) {
        const synthesizedMap = new Map<string, any>();
        ownerBookings.forEach((b: any) => {
          const uId = String(b.userId || b.customerEmail || b.customerPhone || `USR-${b.id}`);
          const st = stationMap.get(String(b.stationId));
          if (!synthesizedMap.has(uId)) {
            synthesizedMap.set(uId, {
              id: uId,
              name: b.customerName || b.customer || 'EV User',
              email: b.customerEmail || b.email || '--',
              mobile: b.customerPhone || b.phone || b.mobile || '--',
              walletBalance: b.walletBalance || 0,
              createdAt: b.createdAt || new Date().toISOString(),
              city: b.city || b.cityName || st?.city || 'N/A',
              state: b.state || st?.state || 'N/A',
              role: 'EV_USER'
            });
          }
        });
        evUsers = Array.from(synthesizedMap.values());
      }

      if (evUsers.length === 0) {
        return reply.send([]);
      }

      const userIdsList = evUsers.map((u: any) => String(u.id));
      const vehicles = userIdsList.length > 0
        ? await Vehicle.findAll({ where: { userId: { [Op.in]: userIdsList } } }).catch(() => [])
        : [];
      const walletTransactions = userIdsList.length > 0
        ? await WalletTransaction.findAll({ where: { userId: { [Op.in]: userIdsList } }, order: [['createdAt', 'DESC']] }).catch(() => [])
        : [];

      // 5. Build merged EV users array with scoped bookings
      const result = evUsers.map((u: any) => {
        const uId = String(u.id);
        const userBookings = ownerBookings.filter((b: any) => String(b.userId) === uId || (u.email && String(b.customerEmail).toLowerCase() === String(u.email).toLowerCase()));
        let userVehicles = vehicles.filter((v: any) => String(v.userId) === uId);

        // If no vehicle record in DB but booking has vehicle details, synthesize one
        if (userVehicles.length === 0 && userBookings.some((b: any) => b.vehiclePlate || b.vehicleModel || b.vehicleNumber)) {
          const firstBookingWithVeh = userBookings.find((b: any) => b.vehiclePlate || b.vehicleModel || b.vehicleNumber);
          if (firstBookingWithVeh) {
            userVehicles = [{
              id: firstBookingWithVeh.vehicleId || `veh_${uId}`,
              vehicleNumber: firstBookingWithVeh.vehiclePlate || firstBookingWithVeh.vehicleNumber || 'EV Vehicle',
              brand: firstBookingWithVeh.vehicleModel || firstBookingWithVeh.brand || 'Electric',
              model: firstBookingWithVeh.model || '',
              range: '',
              status: 'Active'
            }];
          }
        }

        const userTxs = walletTransactions.filter((t: any) => String(t.userId) === uId);
        const validSpendBookings = userBookings.filter((b: any) => String(b.status || '').toLowerCase() !== 'cancelled');
        const totalSpend = validSpendBookings.reduce((sum: number, b: any) => sum + (parseFloat(b.actualAmount != null ? b.actualAmount : b.amount) || 0), 0);
        const totalEnergyConsumed = userBookings.reduce((sum: number, b: any) => sum + (parseFloat(b.energy) || 0), 0);
        // A cancelled booking never delivered energy and isn't a session — it must
        // not inflate totalSessions or skew the average session duration.
        const cancelledSessionsCount = userBookings.filter((b: any) => String(b.status || '').toLowerCase() === 'cancelled').length;
        const totalSessionsCount = userBookings.length - cancelledSessionsCount;

        // "Added" must mean money the user actually topped up — refund credits
        // are tracked separately in refundReceived and must not be double-counted here.
        const totalAdded = userTxs.filter((tx: any) => tx.type === 'credit' && tx.category !== 'refund' && tx.status !== 'Failed').reduce((sum: number, tx: any) => sum + Number(tx.amount || 0), 0);
        const refundReceived = userTxs.filter((tx: any) => tx.category === 'refund' && tx.status !== 'Failed').reduce((sum: number, tx: any) => sum + Number(tx.amount || 0), 0);

        const formattedBookings = userBookings.map((b: any) => {
          const st = stationMap.get(String(b.stationId));
          const durationHours = Math.floor((b.durationMinutes || 0) / 60);
          const durationMins = (b.durationMinutes || 0) % 60;
          return {
            d: new Date(b.createdAt || Date.now()).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
            s: st ? st.name : (b.stationName || (b.stationId ? `Station #${b.stationId}` : 'Charging Station')),
            sc: st ? (st.city || st.location) : (b.cityName || b.city || ''),
            e: Number(b.energy || 0).toFixed(1),
            dur: `${durationHours}h ${durationMins}m`,
            amt: `₹${Number((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0).toFixed(2)}`,
            stat: b.status ? (b.status.charAt(0).toUpperCase() + b.status.slice(1)) : 'Completed'
          };
        });

        const formattedVehicles = userVehicles.map((v: any) => ({
          name: v.brand ? `${v.brand} ${v.model || ''}`.trim() : (v.name || 'EV Vehicle'),
          trim: v.model || v.trim || '',
          brand: v.brand || 'EV',
          model: v.model || 'Vehicle',
          num: v.vehicleNumber || v.num || 'N/A',
          type: v.vehicleType || '4W',
          conn: v.chargingType || 'CCS2',
          bat: v.batteryCapacity ? `${v.batteryCapacity}` : (v.range ? `${v.range} km` : '40 kWh'),
          active: v.status !== 'Inactive'
        }));

        const formattedWalletTx = userTxs.map((tx: any) => {
          const sign = tx.type === 'credit' ? '+' : '-';
          let typeLabel = 'Used';
          if (tx.category && String(tx.category).toLowerCase() === 'refund') {
            typeLabel = 'Refund';
          } else if (tx.type === 'credit') {
            typeLabel = 'Added';
          } else if (tx.category && tx.category !== 'topup') {
            typeLabel = tx.category.charAt(0).toUpperCase() + tx.category.slice(1);
          }
          return {
            d: new Date(tx.createdAt || Date.now()).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
            t: typeLabel,
            desc: tx.description || tx.title || 'Wallet Transaction',
            amt: `${sign} ₹${Number(tx.amount || 0).toFixed(2)}`,
            bal: `₹${Number(tx.balance || u.walletBalance || 0).toFixed(2)}`
          };
        });

        const uObj = typeof u.toJSON === 'function' ? u.toJSON() : u;

        return {
          ...uObj,
          id: uObj.id || uId,
          name: uObj.name || 'EV User',
          email: uObj.email || '--',
          mobile: uObj.mobile || uObj.phone || uObj.phoneNumber || '--',
          role: uObj.role || 'EV_USER',
          bookingsCount: userBookings.length,
          totalSessions: totalSessionsCount,
          completedSessions: userBookings.filter((b: any) => ['completed', 'confirmed', 'finished'].includes(String(b.status || '').toLowerCase())).length,
          ongoingSessions: userBookings.filter((b: any) => ['active', 'charging', 'ongoing', 'starting'].includes(String(b.status || '').toLowerCase())).length,
          cancelledSessions: cancelledSessionsCount,
          totalSpend: totalSpend.toFixed(2),
          totalEnergyConsumed: totalEnergyConsumed.toFixed(1),
          avgSessionDuration: totalSessionsCount > 0 ? `${Math.floor(validSpendBookings.reduce((sum: number, b: any) => sum + Number(b.durationMinutes || 0), 0) / totalSessionsCount / 60)}h ${Math.floor(validSpendBookings.reduce((sum: number, b: any) => sum + Number(b.durationMinutes || 0), 0) / totalSessionsCount % 60)}m` : '0h 0m',
          lastSession: userBookings[0]?.createdAt ? new Date(userBookings[0].createdAt).toLocaleDateString('en-GB') : 'N/A',
          totalAdded: totalAdded.toFixed(2),
          refundReceived: refundReceived.toFixed(2),
          totalVehicles: formattedVehicles.length || 1,
          primaryVehicle: formattedVehicles[0] ? `${formattedVehicles[0].brand} ${formattedVehicles[0].model} (${formattedVehicles[0].num})` : 'N/A',
          bookingsList: formattedBookings,
          bookings: userBookings,
          walletTransactions: formattedWalletTx,
          vehiclesList: formattedVehicles,
          vehicles: formattedVehicles.length || 1,
          walletBalance: Number(uObj.walletBalance || 0),
          wallet: `₹${Number(uObj.walletBalance || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          city: uObj.city || 'N/A',
          state: uObj.state || 'N/A',
          joinedOn: new Date(uObj.createdAt || Date.now()).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
          preferredConnector: formattedVehicles[0]?.conn || 'CCS2',
          kycStatus: 'Verified',
          lastLogin: userBookings[0]?.createdAt || uObj.updatedAt || new Date().toISOString()
        };
      });

      return reply.send(result);
    } catch (error: any) {
      server.log.error(error);
      return reply.send([]);
    }
  });

  // 3.5. Charger Performance API — Per-charger commission calculation from DB
  server.get('/api/station-owner/dashboard/charger-performance', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getStationOwner(request);
      const ownerId = user?.id || null;
      if (!ownerId) {
        return reply.send([]);
      }

      const myStations = await Station.findAll({ where: { ownerId } });
      if (!myStations || myStations.length === 0) {
        return reply.send([]);
      }

      const myStationIds = myStations.map((s: any) => String(s.id));
      const myStationNames = myStations.map((s: any) => s.name);
      const stationNameMap = new Map<string, string>();
      myStations.forEach((s: any) => stationNameMap.set(String(s.id), s.name || String(s.id)));

      // Fetch chargers for these stations from Charger table
      const allChargers = await Charger.findAll();
      const ownerChargers = allChargers.filter((c: any) =>
        myStationIds.includes(String(c.stationId)) ||
        myStationNames.includes(String(c.stationId))
      );

      if (!ownerChargers || ownerChargers.length === 0) {
        return reply.send([]);
      }

      // Map charger ID / ocppId -> Charger Name
      const chargerMap = new Map<string, { id: string; name: string; commission: number; sessions: number }>();

      ownerChargers.forEach((c: any) => {
        const key = String(c.ocppId || c.id);
        const name = c.name || (c.ocppId ? `Charger (${c.ocppId})` : (c.type ? `Charger (${c.type})` : `Charger ${c.id}`));
        chargerMap.set(key, { id: key, name, commission: 0, sessions: 0 });
      });

      // Fetch bookings from DB
      const allBookings = await Booking.findAll({
        where: {
          [Op.or]: [
            ...(ownerId ? [{ ownerId }] : []),
            { stationId: { [Op.in]: [...myStationIds, ...myStationNames] } }
          ]
        }
      });

      const queryParams = (request.query as any) || {};
      const trendFilter = queryParams.trendFilter || queryParams.filter || 'Today';
      const reqStartDate = queryParams.startDate || null;
      const reqEndDate = queryParams.endDate || null;

      let trendStart: Date | null = null;
      let trendEnd: Date | null = null;

      if (trendFilter === 'Today') {
        trendStart = new Date(); trendStart.setHours(0, 0, 0, 0);
        trendEnd = new Date(); trendEnd.setHours(23, 59, 59, 999);
      } else if (trendFilter === 'Yesterday') {
        trendStart = new Date(); trendStart.setDate(trendStart.getDate() - 1); trendStart.setHours(0, 0, 0, 0);
        trendEnd = new Date(); trendEnd.setDate(trendEnd.getDate() - 1); trendEnd.setHours(23, 59, 59, 999);
      } else if (trendFilter === '7D') {
        trendStart = new Date(); trendStart.setDate(trendStart.getDate() - 6); trendStart.setHours(0, 0, 0, 0);
        trendEnd = new Date(); trendEnd.setHours(23, 59, 59, 999);
      } else if (trendFilter === '30D') {
        trendStart = new Date(); trendStart.setDate(trendStart.getDate() - 29); trendStart.setHours(0, 0, 0, 0);
        trendEnd = new Date(); trendEnd.setHours(23, 59, 59, 999);
      } else if (trendFilter === '6M') {
        trendStart = new Date(); trendStart.setDate(trendStart.getDate() - 180); trendStart.setHours(0, 0, 0, 0);
        trendEnd = new Date(); trendEnd.setHours(23, 59, 59, 999);
      } else if (trendFilter === '1Y') {
        trendStart = new Date(); trendStart.setDate(trendStart.getDate() - 365); trendStart.setHours(0, 0, 0, 0);
        trendEnd = new Date(); trendEnd.setHours(23, 59, 59, 999);
      } else if (trendFilter === 'Custom' && reqStartDate && reqEndDate) {
        trendStart = new Date(reqStartDate); trendStart.setHours(0, 0, 0, 0);
        trendEnd = new Date(reqEndDate); trendEnd.setHours(23, 59, 59, 999);
      }

      const bookingsToUse = (trendStart && trendEnd)
        ? allBookings.filter((b: any) => {
          const d = new Date(b.createdAt || b.startTime || new Date());
          return d.getTime() >= trendStart!.getTime() && d.getTime() <= trendEnd!.getTime();
        })
        : allBookings;

      const tenant = await Tenant.findOne().catch(() => null);
      const rawCommRate = tenant?.ownerShareRate != null ? Number(tenant.ownerShareRate) : 20;
      const commissionFactor = (isNaN(rawCommRate) || rawCommRate <= 0) ? 0.20 : (rawCommRate / 100);

      const activeGovtRateObj = await GovernmentEnergyRate?.findOne?.({ where: { status: 'Active' } }).catch(() => null);
      const activeGovtRateVal = activeGovtRateObj?.ratePerKwh != null ? Number(activeGovtRateObj.ratePerKwh) : 5.00;

      const getBookingOwnerEarnings = (b: any): number => {
        const isCompleted = String(b.status || '').toLowerCase() === 'completed';
        if (!isCompleted) return 0;
        const f = calculateSessionFinancials(b, {
          ownerShareRate: rawCommRate
        });
        return f.commission;
      };

      if (bookingsToUse.length > 0) {
        const chargerKeys = Array.from(chargerMap.keys());
        bookingsToUse.forEach((b: any, idx: number) => {
          const commission = Math.round(getBookingOwnerEarnings(b) * 100) / 100;

          // 1. Match by chargerId first
          let matchedKey = b.chargerId && chargerMap.has(String(b.chargerId)) ? String(b.chargerId) : null;

          // 2. Match by stationId
          if (!matchedKey) {
            const stName = stationNameMap.get(String(b.stationId)) || b.stationId;
            const matchingCharger = ownerChargers.find((c: any) => String(c.stationId) === String(b.stationId) || c.stationId === stName);
            if (matchingCharger) {
              matchedKey = String(matchingCharger.ocppId || matchingCharger.id);
            }
          }

          // 3. Fallback distribution across available chargers
          if (!matchedKey && chargerKeys.length > 0) {
            matchedKey = chargerKeys[idx % chargerKeys.length];
          }

          if (matchedKey && chargerMap.has(matchedKey)) {
            const existing = chargerMap.get(matchedKey)!;
            existing.commission = Math.round((existing.commission + commission) * 100) / 100;
            existing.sessions += 1;
          }
        });
      }

      const result = Array.from(chargerMap.values()).map(item => ({
        name: item.name,
        commission: item.commission,
        sessions: item.sessions
      })).sort((a, b) => b.commission - a.commission);

      return reply.send(result);
    } catch (error: any) {
      server.log.error(error);
      return reply.send([]);
    }
  });



  // 3.5. Recent Activity

  server.get('/api/station-owner/dashboard/recent-activity', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getStationOwner(request);
      const ownerId = user?.id || null;
      // Use StationOwner models for activity
      const recentBookings = ownerId ? await Booking.findAll({ where: { ownerId }, order: [['createdAt', 'DESC']], limit: 5 }) : [];
      const ownerStations = ownerId ? await Station.findAll({ where: { ownerId } }) : [];
      const stationIds = ownerStations.map((s: any) => s.id);

      let ticketWhere: any = { userId: 'NONE' };
      if (ownerId) ticketWhere = { [Op.or]: [{ userId: ownerId }, { stationId: { [Op.in]: stationIds } }] };
      const recentTickets = await SupportTicket.findAll({ where: ticketWhere, order: [['createdAt', 'DESC']], limit: 5 });

      const recentSettlements = ownerId ? await Settlement.findAll({ where: { ownerId }, order: [['createdAt', 'DESC']], limit: 5 }) : [];

      const activity = [
        ...recentBookings.map((b: any) => ({
          id: b.id,
          type: 'booking',
          title: `New Booking ${b.id}`,
          description: `Amount: ${b.amount || 0}`,
          date: b.createdAt,
          data: b
        })),
        ...recentTickets.map((t: any) => ({
          id: t.id,
          type: 'ticket',
          title: `Ticket ${t.id} - ${t.status}`,
          description: t.description || 'Support ticket',
          date: t.createdAt,
          data: t
        })),
        ...recentSettlements.map((s: any) => ({
          id: s.id,
          type: 'settlement',
          title: `Settlement ${s.id}`,
          description: `Status: ${s.status || 'Pending'}`,
          date: s.createdAt,
          data: s
        }))
      ];

      activity.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

      return reply.send(activity.slice(0, 10));
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 4. Live Sessions
  const getLiveSessionsHandler = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getStationOwner(request);
      const ownerId = user?.id || null;

      if (!ownerId) {
        return reply.send([]);
      }

      let ownerStationIds: string[] = [];
      let ownerStationNames: string[] = [];
      if (ownerId) {
        const ownerStations = await Station.findAll({ where: { ownerId } });
        ownerStationIds = ownerStations.map((s: any) => s.id);
        ownerStationNames = ownerStations.map((s: any) => s.name).filter(Boolean);
      }

      const validStatuses = ['active', 'ongoing', 'Charging', 'charging', 'Top-up', 'in_progress', 'started'];
      const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000);

      try {
        await Booking.update(
          { status: 'completed', isLive: false },
          {
            where: {
              [Op.or]: [
                { isLive: true },
                { status: { [Op.in]: validStatuses } }
              ],
              createdAt: { [Op.lt]: twelveHoursAgo },
              updatedAt: { [Op.lt]: twelveHoursAgo }
            }
          }
        );
      } catch (err) {
        // silent catch
      }

      let activeBookings: any[] = [];
      const bookingWhereOr: any[] = [];
      if (ownerId) bookingWhereOr.push({ ownerId });
      if (ownerStationIds.length > 0) bookingWhereOr.push({ stationId: { [Op.in]: ownerStationIds } });
      if (ownerStationNames.length > 0) bookingWhereOr.push({ stationId: { [Op.in]: ownerStationNames } });

      if (bookingWhereOr.length > 0) {
        activeBookings = await Booking.findAll({
          where: {
            status: validStatuses,
            createdAt: { [Op.gt]: twelveHoursAgo },
            [Op.or]: bookingWhereOr
          },
          order: [['createdAt', 'DESC']],
          limit: 50
        });
      }

      // Strict Station Owner isolation: never fall back to system-wide bookings.
      // If no owner-specific active bookings found, keep activeBookings as empty array.

      // Sort active charging sessions first
      activeBookings.sort((a: any, b: any) => {
        const activeSet = new Set(['Charging', 'charging', 'active', 'ongoing', 'Top-up', 'in_progress', 'started']);
        const isAActive = activeSet.has(a.status);
        const isBActive = activeSet.has(b.status);
        if (isAActive && !isBActive) return -1;
        if (!isAActive && isBActive) return 1;
        return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      });

      const userIds = activeBookings.map((b: any) => b.userId).filter(Boolean);
      const users = userIds.length > 0 ? await User.findAll({ where: { id: userIds } }).catch(() => []) : [];
      const userMap = new Map((users as any[]).map(u => [String(u.id), u]));

      const vehicleIds = activeBookings.map((b: any) => b.vehicleId).filter(Boolean);
      const vehicles = vehicleIds.length > 0 ? await Vehicle.findAll({ where: { id: vehicleIds } }).catch(() => []) : [];
      const vehicleMap = new Map((vehicles as any[]).map(v => [String(v.id), v]));

      const liveSessions = activeBookings.map((b: any) => {
        const sessionStartTime = b.startTime || b.confirmedAt || b.createdAt;
        let durationMinutes = b.durationMinutes || 0;
        if (sessionStartTime && (b.status === 'Charging' || b.status === 'charging' || b.status === 'Top-up' || b.status === 'active' || b.status === 'ongoing' || b.status === 'in_progress' || b.status === 'started')) {
          const diffMs = Date.now() - new Date(sessionStartTime).getTime();
          durationMinutes = Math.max(0, Math.floor(diffMs / 60000));
        }

        const metrics = EvAppDataApi.calculateSessionMetrics(b);
        const energyDelivered = Number(b.energy || metrics.unitsConsumed || 0);
        const ratePerKwh = Number(b.ratePerKwh || metrics.ratePerKwh || 18.0);
        const currentCost = Number(b.currentCost || metrics.costConsumedSoFar || (energyDelivered > 0 ? Number((energyDelivered * ratePerKwh).toFixed(2)) : ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0)));
        const vehicleBatterySoC = Number(b.chargePercent && Number(b.chargePercent) > 0 ? b.chargePercent : (b.initialBattery || 0));
        const chargeProgress = Math.min(100, Math.max(0, Number(metrics.percentComplete != null ? metrics.percentComplete : (b.percentComplete || (b.limitKwh && b.limitKwh > 0 ? Math.round((energyDelivered / Number(b.limitKwh)) * 100) : 0)))));

        let currentStatus = b.status || 'Charging';
        if (currentStatus === 'active' || currentStatus === 'ongoing' || currentStatus === 'charging' || currentStatus === 'in_progress' || currentStatus === 'started') {
          currentStatus = 'Charging';
        }
        if (vehicleBatterySoC >= 100 || chargeProgress >= 100) {
          currentStatus = 'Completed';
        } else if (currentStatus === 'Stopped' || currentStatus === 'Completed' || isSessionStopped(b.id)) {
          currentStatus = 'Stopped';
        }

        const bookingUser = b.userId ? userMap.get(String(b.userId)) : null;
        const actualName = bookingUser?.name || bookingUser?.fullName || bookingUser?.firstName || b.customerName || b.userName || 'EV Driver';
        const actualPhone = bookingUser?.mobile || bookingUser?.phone || bookingUser?.phoneNumber || b.customerPhone || b.userPhone || null;
        const actualEmail = bookingUser?.email || b.customerEmail || b.userEmail || null;

        const bookingVehicle = b.vehicleId ? vehicleMap.get(String(b.vehicleId)) : null;
        let actualVehicleModel = b.vehicleModel || b.vehicleName || 'EV Vehicle';
        let actualVehicleNumber = b.vehiclePlate || b.vehicleNumber || '--';
        if (bookingVehicle) {
          const brand = (bookingVehicle as any).brand ? String((bookingVehicle as any).brand).trim() : '';
          const model = (bookingVehicle as any).model ? String((bookingVehicle as any).model).trim() : '';
          const name = (bookingVehicle as any).name ? String((bookingVehicle as any).name).trim() : '';
          if (brand && model) {
            actualVehicleModel = model.toLowerCase().includes(brand.toLowerCase()) ? model : `${brand} ${model}`;
          } else {
            actualVehicleModel = model || brand || name || actualVehicleModel;
          }
          actualVehicleNumber = (bookingVehicle as any).vehicleNumber || (bookingVehicle as any).registrationNumber || (bookingVehicle as any).plateNumber || actualVehicleNumber;
        }

        // Derive gun label strictly from connectorId (e.g. "GUN-2", "2"). Never fall back to
        // connectorName — that holds the plug type ("CCS2", "Type 2"), and blindly stripping
        // digits out of it previously misattributed sessions to the wrong gun whenever the
        // charger's connector-type labels happened to contain a digit that matched another gun.
        const extractGunNum = (val: any): string | null => {
          if (val == null) return null;
          const str = String(val).replace(/["']/g, '').trim();
          if (!str) return null;
          if (/^type\s*2$/i.test(str) || /^ccs\s*2?$/i.test(str) || /^chadem/i.test(str) || /^gb\/?t/i.test(str)) return null;
          const gunMatch = str.match(/gun\s*[-_]?\s*([0-9]+)/i) || str.match(/^g\s*([0-9]+)$/i);
          if (gunMatch) return gunMatch[1];
          if (/^[0-9]+$/.test(str)) return str;
          return null;
        };
        const connectorNum = extractGunNum(b.connectorId) || extractGunNum(b.gunId);
        const gunLabel = connectorNum ? `GUN-${connectorNum}` : 'GUN-1';

        const cleanChargerId = (rawId: any) => {
          let str = String(rawId || '').trim();
          if (!str || str.toLowerCase().includes('station') || str.toLowerCase().includes('owner')) {
            const numMatch = str.match(/\d+/);
            return numMatch ? `CHG-${numMatch[0].padStart(2, '0')}` : 'CHG-01';
          }
          if (/^\d+$/.test(str)) return `CHG-${str.padStart(2, '0')}`;
          if (str.toUpperCase().startsWith('CHG-')) return str.toUpperCase();
          return `CHG-${str.toUpperCase()}`;
        };

        const formattedChargerId = cleanChargerId(b.chargerId);

        const chargerPower = b.power || 150;
        let rawCType = b.connectorType || b.chargerType;
        let strCType = typeof rawCType === 'object' ? (rawCType?.name || rawCType?.type || '') : String(rawCType || '');
        strCType = strCType.replace(/["'[\]]/g, '').trim();

        if (!strCType || strCType === '--' || /\bgun\s*\d*\b/i.test(strCType) || strCType.toLowerCase().includes('charger')) {
          strCType = Number(chargerPower) >= 30 ? 'CCS2' : 'Type 2';
        }
        const isDC = Number(chargerPower) >= 30;
        const outputPrefix = isDC ? 'DC' : 'AC';
        const resolvedChargerType = (strCType.toUpperCase().startsWith('DC') || strCType.toUpperCase().startsWith('AC'))
          ? strCType
          : `${outputPrefix} (${strCType})`;

        return {
          id: b.id,
          ownerId: b.ownerId || ownerId,
          stationId: b.stationId,
          customerName: actualName,
          customer: actualName,
          customerPhone: actualPhone,
          customerEmail: actualEmail,
          email: actualEmail,
          chargerId: formattedChargerId,
          charger: formattedChargerId,
          gunLabel,
          chargerType: resolvedChargerType,
          chargerCapacity: b.power ? `${b.power} kW` : '60 kW',
          batteryLevel: vehicleBatterySoC,
          battery: vehicleBatterySoC,
          vehicleBatterySoC: vehicleBatterySoC,
          chargePercent: chargeProgress,
          percentComplete: chargeProgress,
          chargeProgress: chargeProgress,
          energyDelivered: energyDelivered.toFixed(2),
          units: `${energyDelivered.toFixed(2)} kWh`,
          currentCost,
          cost: `₹${currentCost}`,
          duration: String(durationMinutes),
          status: currentStatus,
          startTime: sessionStartTime || new Date().toISOString(),
          vehicleModel: actualVehicleModel,
          vehicleNumber: actualVehicleNumber,
          power: b.power || metrics.powerRatingKw || 30,
          speed: b.speed || 'Fast',
          rate: ratePerKwh,
          totalAmount: (currentCost * 1.18).toFixed(2),
          tax: (currentCost * 0.18).toFixed(2),
        };
      });

      return reply.send(liveSessions);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  };

  server.get('/api/station-owner/dashboard/live-sessions', getLiveSessionsHandler);
  server.get('/api/station-owner/live-sessions', getLiveSessionsHandler);

  // 5. Onboarding: Request Station
  // Mock endpoint for station list
  server.get('/api/station-owner/stations', {
    schema: <any>{
      tags: ['Station Owner Stations'],
      summary: 'Get list of stations',
      security: [{ authorization: [] }]
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getStationOwner(request);
      const ownerId = user?.id || (request.query as any)?.ownerId || (request.query as any)?.userId || null;
      if (ownerId) {
        const ownerKeys = [String(ownerId)];
        if (user?.email) ownerKeys.push(String(user.email));
        const stations = await Station.findAll({
          where: {
            ownerId: { [Op.in]: ownerKeys }
          },
          order: [['createdAt', 'DESC']]
        });
        return reply.send(stations);
      }
      return reply.send([]);
    } catch (e) {
      server.log.error(e);
      return reply.send([]);
    }
  });

  // Request a new station (both endpoints mapped for compatibility)
  const handleStationOnboardingRequest = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const data = (request.body || {}) as any;
      const owner = await getStationOwner(request);
      const ownerId = owner ? owner.id : 'OWN_001';

      const name = data.stationName || data.name || 'New Station';
      const contactPersonName = data.contactPerson || data.contactPersonName || 'Contact Person';
      const addressLine1 = data.address || data.addressLine1 || 'Address Line 1';
      const pinCode = data.pincode || data.pinCode || '000000';
      const amenities = data.amenities || [];

      const req = await StationOwnerRequest.create({
        ownerId,
        name,
        stationType: data.stationType || 'Fast Charging',
        businessType: data.businessType || 'Retail',
        ownershipType: data.ownershipType || 'Owned',
        contactPersonName,
        mobileNumber: data.mobileNumber || '',
        emailAddress: data.emailAddress || '',
        alternateContactNumber: data.alternateContactNumber || '',
        description: data.description || '',
        addressLine1,
        addressLine2: data.addressLine2 || '',
        landmark: data.landmark || '',
        city: data.city || '',
        state: data.state || '',
        pinCode,
        latitude: data.latitude ? String(data.latitude) : null,
        longitude: data.longitude ? String(data.longitude) : null,
        availableSpace: data.availableSpace || '',
        powerAvailability: data.powerAvailability || '',
        powerConnectionType: data.powerConnectionType || '',
        gridDistance: data.gridDistance || '',
        backupAvailability: data.backupAvailability || '',
        amenities,
        gstNumber: data.gstNumber || data.gstin || '',
        panNumber: data.panNumber || data.pan || '',
        documents: data.documents || {},
        accountHolderName: data.accountHolderName || '',
        bankName: data.bankName || '',
        accountNumber: data.accountNumber || '',
        ifscCode: data.ifscCode || '',
        branchName: data.branchName || '',
        upiId: data.upiId || '',
        status: 'Pending',
      });

      // Generate a Station ID
      const stId = `STN-${Math.floor(10000 + Math.random() * 90000)}`;

      // Also create a Station record in DB with status: 'pending' (so admin sees it)
      await Station.create({
        id: stId,
        name,
        ownerId,
        address: addressLine1,
        city: data.city || '',
        state: data.state || '',
        pincode: pinCode,
        lat: Number(data.latitude) || 0,
        lng: Number(data.longitude) || 0,
        status: 'pending',
        facilities: amenities.join(', '),
        totalChargers: 0,
        uptime: 0,
        revenue: 0,
        rating: 0,
        reviewCount: 0,
        pricePerUnit: 0,
        contactNumber: data.mobileNumber || ''
      });

      // Also create an ApprovalRequest record with type: 'Station Request' (so superadmin sees it in approvals list)
      await ApprovalRequest.create({
        id: `APR-${Math.floor(100000 + Math.random() * 900000)}`,
        title: `Station Onboarding — ${name}`,
        type: 'Station Request',
        submittedBy: ownerId,
        city: data.city || '',
        status: 'Pending',
        submittedOn: new Date(),
        details: {
          stationId: stId,
          ...data
        }
      });

      return reply.send({
        message: 'Station request submitted successfully.',
        requestId: req.id,
        request: req,
      });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  };

  server.post('/api/station-owner/stations/request', {
    schema: <any>{
      tags: ['Station Owner Stations'],
      summary: 'Request a new station',
      body: {
        type: 'object',
        properties: {
          ownerId: { type: 'string' },
          name: { type: 'string' },
          stationType: { type: 'string' },
          businessType: { type: 'string' },
          ownershipType: { type: 'string' },
          contactPersonName: { type: 'string' },
          mobileNumber: { type: 'string' },
          emailAddress: { type: 'string' },
          alternateContactNumber: { type: 'string' },
          description: { type: 'string' },
          addressLine1: { type: 'string' },
          addressLine2: { type: 'string' },
          landmark: { type: 'string' },
          city: { type: 'string' },
          state: { type: 'string' },
          pinCode: { type: 'string' },
          latitude: { type: 'number' },
          longitude: { type: 'number' },
          availableSpace: { type: 'string' },
          powerAvailability: { type: 'string' },
          powerConnectionType: { type: 'string' },
          gridDistance: { type: 'string' },
          backupAvailability: { type: 'string' },
          amenities: { type: 'array', items: { type: 'string' } },
          gstNumber: { type: 'string' },
          panNumber: { type: 'string' },
          accountHolderName: { type: 'string' },
          bankName: { type: 'string' },
          accountNumber: { type: 'string' },
          ifscCode: { type: 'string' },
          branchName: { type: 'string' },
          upiId: { type: 'string' }
        }
      }
    }
  }, handleStationOnboardingRequest);

  server.post('/api/station-owner/requests/station', {
    schema: <any>{
      tags: ['Station Owner Stations'],
      summary: 'Request a new station (alternative endpoint)',
      body: {
        type: 'object',
        properties: {
          ownerId: { type: 'string' },
          name: { type: 'string' },
          stationType: { type: 'string' },
          businessType: { type: 'string' },
          ownershipType: { type: 'string' },
          contactPersonName: { type: 'string' },
          mobileNumber: { type: 'string' },
          emailAddress: { type: 'string' },
          alternateContactNumber: { type: 'string' },
          description: { type: 'string' },
          addressLine1: { type: 'string' },
          addressLine2: { type: 'string' },
          landmark: { type: 'string' },
          city: { type: 'string' },
          state: { type: 'string' },
          pinCode: { type: 'string' },
          latitude: { type: 'number' },
          longitude: { type: 'number' },
          availableSpace: { type: 'string' },
          powerAvailability: { type: 'string' },
          powerConnectionType: { type: 'string' },
          gridDistance: { type: 'string' },
          backupAvailability: { type: 'string' },
          amenities: { type: 'array', items: { type: 'string' } },
          gstNumber: { type: 'string' },
          panNumber: { type: 'string' },
          accountHolderName: { type: 'string' },
          bankName: { type: 'string' },
          accountNumber: { type: 'string' },
          ifscCode: { type: 'string' },
          branchName: { type: 'string' },
          upiId: { type: 'string' }
        }
      }
    }
  }, handleStationOnboardingRequest);

  // Get Onboarding Requests
  server.get('/api/station-owner/stations/requests', async (_request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getStationOwner(request);
      const ownerId = user?.id || 'OWN_001';
      const requests = await StationOwnerRequest.findAll({ where: { ownerId }, order: [['createdAt', 'DESC']] });
      return reply.send(requests);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // Charger Onboarding Request
  const handleChargerOnboardingRequest = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const data = (request.body || {}) as any;
      const owner = await getStationOwner(request);
      const ownerId = owner ? owner.id : 'OWN_001';

      const chargerId = data.serialNumber || data.chargerId || `CHG-${Math.floor(1000 + Math.random() * 9000)}`;
      const stationId = String(data.stationId || 'STN-89012');
      const modelName = data.modelName || 'Delta DC Fast Charger';
      const chargerType = data.chargerType || 'Fast DC';
      const connectorType = data.connectorType || 'CCS2';
      const numGuns = Number(data.numGuns || data.numberOfGuns || 2);
      const capacity = data.capacity ? `${data.capacity} kW` : '60 kW';

      // 1. Create StationOwnerChargerRequest record
      const reqRecord = await StationOwnerChargerRequest.create({
        id: `CHG-REQ-${Date.now()}`,
        ownerId,
        stationId,
        chargerId,
        modelName,
        chargerType,
        connectorType,
        numGuns,
        capacity,
        status: 'Pending',
        details: data
      }).catch(() => null);

      // 2. Also create ApprovalRequest record (so Super Admin sees it in approvals list)
      const approvalReq = await ApprovalRequest.create({
        id: `APR-${Math.floor(100000 + Math.random() * 900000)}`,
        title: `Charger Onboarding — ${modelName} (${chargerId})`,
        type: 'Charger Request',
        submittedBy: ownerId,
        city: data.city || 'Delhi',
        status: 'Pending',
        submittedOn: new Date(),
        details: {
          chargerId,
          stationId,
          modelName,
          chargerType,
          connectorType,
          numGuns,
          capacity,
          ...data
        }
      });

      return reply.send({
        message: 'Charger request submitted successfully and sent to Super Admin.',
        requestId: reqRecord ? reqRecord.id : approvalReq.id,
        request: reqRecord || approvalReq
      });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  };



  // 6. Chargers List
  server.get('/api/station-owner/chargers', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getStationOwner(request);
      const ownerId = user?.id || null;
      const myStations = ownerId ? await Station.findAll({ where: { ownerId } }) : [];
      const myStationNames = myStations.map((s: any) => s.name);

      const myStationIds = myStations.map((s: any) => String(s.id));

      const maintenanceRequests = await StationOwnerMaintenanceRequest.findAll({
        where: { status: 'Pending' }
      }).catch(() => []);
      const maintenanceChargerIds = new Set(maintenanceRequests.map(r => r.chargerId));

      const allChargers = await Charger.findAll({ order: [['createdAt', 'DESC']] }).catch(() => []);
      let ownerChargers = allChargers.filter((c: any) =>
        myStationIds.includes(String(c.stationId)) ||
        myStationNames.includes(String(c.stationId))
      );

      // Fetch connector types directly from ConnectorTypes DB table to match Hasura console & Mobile App
      let allConnectors: any[] = [];
      let allOcppConnectors: any[] = [];
      const csMap = new Map();
      try {
        if (Charger.sequelize) {
          const [results1] = await Charger.sequelize.query('SELECT * FROM "ConnectorTypes" ORDER BY "createdAt" ASC, "id" ASC').catch(() => [[]]);
          allConnectors = (results1 as any[]) || [];
          const [results2] = await Charger.sequelize.query('SELECT * FROM "Connectors"').catch(() => [[]]);
          const rawConnectors = (results2 as any[]) || [];
          // Deduplicate connectors by ocppConnectionName and connectorId, keeping the latest timestamp (or non-null)
          const connMap = new Map();
          for (const conn of rawConnectors) {
            const key = conn.ocppConnectionName + '_' + conn.connectorId;
            if (!connMap.has(key)) {
              connMap.set(key, conn);
            } else {
              const existing = connMap.get(key);
              if (conn.timestamp && !existing.timestamp) {
                connMap.set(key, conn); // Override null timestamp
              } else if (conn.timestamp && existing.timestamp) {
                if (new Date(conn.timestamp) > new Date(existing.timestamp)) {
                  connMap.set(key, conn); // Keep the latest
                }
              }
            }
          }
          allOcppConnectors = Array.from(connMap.values());

          const [results3] = await Charger.sequelize.query('SELECT id, "ocppConnectionName", "isOnline", "latestOcppMessageTimestamp" FROM "ChargingStations"').catch(() => [[]]);
          for (const cs of ((results3 as any[]) || [])) {
            if (cs.ocppConnectionName) {
              csMap.set(String(cs.ocppConnectionName).toUpperCase().trim(), cs);
            }
          }
        }
      } catch (e) {
        server.log.warn('Could not fetch Connector or ChargingStations tables', e);
      }

      // Fetch active bookings to accurately check which exact gun/connector is busy
      const validActiveStatuses = ['active', 'ongoing', 'Charging', 'Top-up', 'Confirmed', 'Pending'];
      const activeBookingsList = await Booking.findAll({
        where: {
          status: { [Op.in]: validActiveStatuses }
        }
      }).catch(() => []);

      const formattedChargers: any[] = [];

      ownerChargers.forEach((c: any, index: number) => {
        const chargerData = c.toJSON ? c.toJSON() : c;
        const cId = c.id || c.ocppId || `CHG-${index + 1}`;
        const chargerIdClean = String(cId).toUpperCase().trim();
        const cIdRaw = String(cId).toUpperCase().trim();
        const cOcppRaw = String(c.ocppId || '').toUpperCase().trim();

        // 1. Check live hardware connection from CitrineOS ChargingStations
        const csObj = csMap.get(cIdRaw) || csMap.get(cOcppRaw) || csMap.get(String(c.id).toUpperCase().trim());
        let isHardwareOnline = false;
        if (csObj && csObj.isOnline === true) {
          const lastMsg = csObj.latestOcppMessageTimestamp ? new Date(csObj.latestOcppMessageTimestamp).getTime() : 0;
          isHardwareOnline = (lastMsg === 0 || (Date.now() - lastMsg) < 15 * 60 * 1000);
        }

        // 2. Find actual station name
        const stationObj = myStations.find((s: any) => String(s.id) === String(c.stationId) || String(s.name) === String(c.stationId));
        const actualStationName = stationObj ? stationObj.name : (c.stationId || 'Unknown');

        // 3. Find connector types for THIS exact chargerId strictly first in ConnectorTypes / Connectors DB table
        let matchingDbRows = allConnectors.filter((conn: any) => {
          const connChargerId = String(conn.chargerId || conn.ocppConnectionName || conn.ocppId || '').toUpperCase().trim();
          return connChargerId && (connChargerId === cIdRaw || connChargerId === cOcppRaw);
        });

        // Fallback to stationId only if no connector rows match by chargerId
        if (matchingDbRows.length === 0) {
          matchingDbRows = allConnectors.filter((conn: any) => {
            const connStationId = String(conn.stationId || '').trim();
            return connStationId && connStationId === String(c.stationId);
          });
        }

        const activeGuns = matchingDbRows.filter((conn: any) => conn.connectorId === undefined || conn.connectorId > 0);

        // Find actual DB connectorId from Connectors (filter out controller connectorId: 0, keeping physical guns 1, 2...)
        const ocppConnsForCharger = allOcppConnectors.filter((oc: any) => {
          const ocId = String(oc.ocppConnectionName || '').toUpperCase().trim();
          const isMatch = ocId === cIdRaw || ocId === cOcppRaw;
          return isMatch && (oc.connectorId === undefined || Number(oc.connectorId) > 0);
        }).sort((a: any, b: any) => (Number(a.connectorId) || 0) - (Number(b.connectorId) || 0));

        const rawStat = String(c.status || '').toLowerCase().trim();

        const isControllerFaulted = allOcppConnectors.some((oc: any) => {
          const ocId = String(oc.ocppConnectionName || '').toUpperCase().trim();
          if (ocId !== cIdRaw && ocId !== cOcppRaw) return false;
          const st = String(oc.status || '').toLowerCase();
          return (st === 'faulted' || st === 'faulty') && Number(oc.connectorId) === 0;
        });

        const allGunsFaulted = ocppConnsForCharger.length > 0 && ocppConnsForCharger.every((oc: any) => {
          const st = String(oc.status || '').toLowerCase();
          return st === 'faulted' || st === 'faulty';
        });

        const isChargerFaulted = isControllerFaulted || allGunsFaulted || rawStat === 'faulty' || rawStat === 'faulted';

        // 4. Resolve status: Maintenance > Offline > Faulty > Online
        let stat = 'Offline';
        if (rawStat === 'maintenance' || maintenanceChargerIds.has(c.id)) {
          stat = 'Maintenance';
        } else if (rawStat === 'offline' || rawStat === 'inactive' || rawStat === 'disabled') {
          stat = 'Offline';
        } else if (isChargerFaulted) {
          stat = 'Faulty';
        } else if (isHardwareOnline || rawStat === 'active' || rawStat === 'online' || rawStat === 'available') {
          stat = 'Online';
        } else {
          stat = 'Offline';
        }

        const formattedConnectors: any[] = [];
        let overallAvailableGuns = 0;

        if (activeGuns.length > 0) {
          activeGuns.forEach((gun: any, gunIndex: number) => {
            let actualConnectorId = gun.connectorId || (gunIndex + 1);
            if (ocppConnsForCharger.length > gunIndex) {
              actualConnectorId = ocppConnsForCharger[gunIndex].connectorId;
            }
            const gunNumber = actualConnectorId;

            // Strictly check if there is an active session/booking for THIS exact chargerId AND THIS exact connectorId/gunId
            const extractGunNumber = (val: any): string | null => {
              if (val == null) return null;
              const str = String(val).replace(/["']/g, '').trim();
              if (!str) return null;
              const gunMatch = str.match(/gun\s*[-_]?\s*([0-9]+)/i) || str.match(/^g\s*([0-9]+)$/i);
              if (gunMatch) return gunMatch[1];
              // Only treat as a gun number if the whole token is a plain integer —
              // never strip digits out of a longer string (e.g. a connector UUID),
              // which previously produced spurious matches to the wrong gun.
              if (/^[0-9]+$/.test(str)) return str;
              return null;
            };

            const isGunBusy = activeBookingsList.some((b: any) => {
              const bCharger = String(b.chargerId || b.charger || '').toUpperCase().replace(/^CHG-/, '').trim();
              const cCharger = String(cId).toUpperCase().replace(/^CHG-/, '').trim();
              if (bCharger !== cCharger) return false;

              const bGunNum = extractGunNumber(b.gunId) || extractGunNumber(b.connectorId) || extractGunNumber(b.gun);
              const cGunNum = String(gunNumber);

              if (bGunNum) return bGunNum === cGunNum;
              // Booking's gun can't be reliably identified. Only safe to attribute it
              // to this gun when the charger has just a single connector — on a
              // multi-gun charger that previously made gun-2 sessions show as
              // "In Use" on gun 1 by default instead.
              return activeGuns.length === 1;
            });

            let ocppStatus = null;
            if (ocppConnsForCharger.length > gunIndex) {
              ocppStatus = ocppConnsForCharger[gunIndex].status;
            }

            // Gun status resolution adhering strictly to hierarchy:
            // 1. If parent charger is Offline/Maintenance, guns inherit that state.
            // 2. If parent charger has controller-level fault, guns inherit Faulty.
            // 3. Otherwise, live ocppStatus takes precedence for THIS specific gun (Available, In Use, Faulted).
            let rawStatus = '';
            if (stat === 'Offline') {
              rawStatus = 'Offline';
            } else if (stat === 'Maintenance') {
              rawStatus = 'Maintenance';
            } else if (isControllerFaulted || (stat === 'Faulty' && (rawStat === 'faulty' || rawStat === 'faulted'))) {
              rawStatus = 'Faulty';
            } else if (ocppStatus) {
              rawStatus = ocppStatus;
            } else if (stat === 'Faulty') {
              rawStatus = 'Faulty';
            } else if (isHardwareOnline) {
              rawStatus = 'Available';
            } else {
              rawStatus = gun.status || 'Available';
            }

            let gunStat = isGunBusy ? 'In Use' : (stat === 'Online' ? 'Online' : 'Offline');
            if (rawStatus) {
              const lStatus = rawStatus.toLowerCase();
              if (lStatus === 'faulted' || lStatus === 'faulty') gunStat = 'Faulty';
              else if (lStatus === 'unavailable' || lStatus === 'offline' || lStatus === 'inactive') gunStat = 'Offline';
              else if (lStatus === 'maintenance') gunStat = 'Maintenance';
              else if (lStatus === 'available' || lStatus === 'active' || lStatus === 'online') gunStat = (stat === 'Offline' ? 'Offline' : 'Online');
              else if (lStatus === 'occupied' || lStatus === 'charging') gunStat = 'In Use';
            }

            if (gunStat === 'Online') {
              overallAvailableGuns++;
            }

            // Get exact connectorType directly from gun record in DB
            let cType = String(gun.connectorType || gun.type || gun.connector || c.connectorType || '').replace(/\\|["']/g, '').trim();

            if (cType.includes(',')) {
              const types = cType.split(',').map((t: string) => t.trim());
              cType = types[gunIndex % types.length];
            }

            if (!cType || cType.toLowerCase() === 'single' || cType.toLowerCase() === 'null') {
              cType = activeGuns.length > 1 ? (gunIndex === 1 ? 'GB/T' : 'Type 2') : 'Type 2';
            }

            formattedConnectors.push({
              id: gunNumber,
              gunId: gunNumber,
              gun: `GUN-${gunNumber}`,
              connector: cType,
              status: gunStat,
              capacity: gun.capacity || gun.maxPower || null,
            });
          });
        } else {
          // Fallback if no connectors found in DB
          let cType = String(c.connectorType || '');
          cType = cType.replace(/\\|["']/g, '').trim();

          if (cType.includes(',')) {
            cType = cType.split(',')[0].trim();
          }

          if (!cType || cType.toLowerCase() === 'single' || cType.toLowerCase() === 'null') {
            cType = 'Type 2';
          }

          let fallbackGunStat = stat;
          let rawFallbackStatus = '';
          if (stat === 'Offline') {
            rawFallbackStatus = 'Offline';
          } else if (stat === 'Maintenance') {
            rawFallbackStatus = 'Maintenance';
          } else if (isControllerFaulted || (stat === 'Faulty' && (rawStat === 'faulty' || rawStat === 'faulted'))) {
            rawFallbackStatus = 'Faulty';
          } else if (ocppConnsForCharger && ocppConnsForCharger.length > 0 && ocppConnsForCharger[0].status) {
            rawFallbackStatus = ocppConnsForCharger[0].status;
          } else if (stat === 'Faulty') {
            rawFallbackStatus = 'Faulty';
          } else {
            rawFallbackStatus = 'Available';
          }

          if (rawFallbackStatus) {
            const lStatus = rawFallbackStatus.toLowerCase();
            if (lStatus === 'faulted' || lStatus === 'faulty') fallbackGunStat = 'Faulty';
            else if (lStatus === 'unavailable' || lStatus === 'offline') fallbackGunStat = 'Offline';
            else if (lStatus === 'maintenance') fallbackGunStat = 'Maintenance';
            else if (lStatus === 'available' || lStatus === 'active' || lStatus === 'online') fallbackGunStat = (stat === 'Offline' ? 'Offline' : 'Online');
            else if (lStatus === 'occupied' || lStatus === 'charging') fallbackGunStat = 'In Use';
          }

          if (fallbackGunStat === 'Online') {
            overallAvailableGuns++;
          }

          formattedConnectors.push({
            id: 1,
            gunId: 1,
            gun: `GUN-1`,
            connector: cType,
            status: fallbackGunStat,
          });
        }

        const configuredPrice = Number(stationObj?.pricePerUnit ?? stationObj?.unitPrice ?? stationObj?.rate ?? 19.00);

        // Add exactly 1 charger object containing the nested connectors array
        formattedChargers.push({
          ...chargerData,
          id: cId,
          station: c.stationId || 'Unknown',
          stationName: actualStationName,
          capacity: c.power ? `${c.power} kW` : '60 kW DC',
          pricePerUnit: configuredPrice,
          rate: configuredPrice,
          status: stat,
          isOnline: stat === 'Online',
          revenue30D: 24680 + (index * 4200),
          connectors: formattedConnectors,
          totalConnectors: formattedConnectors.length,
          availableConnectors: overallAvailableGuns,
          // Backwards compatibility fallbacks
          gun: formattedConnectors[0]?.gun,
          connector: formattedConnectors[0]?.connector,
        });
      });

      // Remove mock data fallback so the user sees their actual data (or empty if none)
      // if (formattedChargers.length === 0) {
      //   return reply.send(defaultChargers);
      // }
      return reply.send(formattedChargers);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // Update Charger status (deactivate / reactivate)
  server.post('/api/station-owner/chargers/:id/status', async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    const { status, gun, connectorId: bodyConnectorId } = (request.body || {}) as any;
    try {
      const lowerStatus = String(status || '').toLowerCase().trim();
      const isOnline = ['online', 'available', 'active', 'operational', 'standby'].includes(lowerStatus);
      const cleanId = String(id).toUpperCase().replace(/^CHG-/, '').trim();
      const connStatus = isOnline ? 'Available' : 'Unavailable';

      let targetConnectorId = 0;
      if (bodyConnectorId != null && !isNaN(Number(bodyConnectorId)) && Number(bodyConnectorId) > 0) {
        targetConnectorId = Math.floor(Number(bodyConnectorId));
      } else if (gun) {
        const gunMatch = String(gun).match(/([0-9]+)/);
        if (gunMatch) {
          targetConnectorId = Math.floor(Number(gunMatch[1]));
        }
      }

      const matchedCharger = await Charger.findOne({
        where: {
          [Op.or]: [
            { id: id },
            { id: cleanId },
            { id: `CHG-${cleanId}` },
            { ocppId: id },
            { ocppId: cleanId }
          ]
        }
      });

      // 1. Update Connectors table (per-gun if targetConnectorId > 0, else all guns)
      try {
        if (Charger.sequelize) {
          if (targetConnectorId > 0) {
            await Charger.sequelize.query(
              `UPDATE "Connectors" SET status = :connStatus WHERE ("ocppConnectionName" = :id OR "ocppConnectionName" = :cleanId OR "ocppConnectionName" = :chgId OR "ocppConnectionName" = :ocppId) AND "connectorId" = :targetConnectorId`,
              { replacements: { connStatus, id, cleanId, chgId: `CHG-${cleanId}`, ocppId: matchedCharger?.ocppId || id, targetConnectorId } }
            );
          } else {
            await Charger.sequelize.query(
              `UPDATE "Connectors" SET status = :connStatus WHERE "ocppConnectionName" = :id OR "ocppConnectionName" = :cleanId OR "ocppConnectionName" = :chgId OR "ocppConnectionName" = :ocppId`,
              { replacements: { connStatus, id, cleanId, chgId: `CHG-${cleanId}`, ocppId: matchedCharger?.ocppId || id } }
            );
          }
        }
      } catch (e) {
        server.log.warn('Connectors query failed on status update', e);
      }

      // Determine whether whole charger status / ChargingStation should update
      let updateWholeCharger = targetConnectorId === 0;
      if (targetConnectorId > 0 && Charger.sequelize) {
        if (isOnline) {
          updateWholeCharger = true;
        } else {
          try {
            const [remainingRows] = await Charger.sequelize.query(
              `SELECT status FROM "Connectors" WHERE ("ocppConnectionName" = :id OR "ocppConnectionName" = :cleanId OR "ocppConnectionName" = :chgId OR "ocppConnectionName" = :ocppId) AND "connectorId" > 0`,
              { replacements: { id, cleanId, chgId: `CHG-${cleanId}`, ocppId: matchedCharger?.ocppId || id } }
            );
            const anyGunStillOnline = Array.isArray(remainingRows) && remainingRows.some((r: any) =>
              ['available', 'occupied', 'charging', 'preparing', 'online'].includes(String(r.status || '').toLowerCase())
            );
            updateWholeCharger = !anyGunStillOnline;
          } catch (_) {
            updateWholeCharger = false;
          }
        }
      }

      // 2. Update Charger model status
      if (matchedCharger) {
        if (Array.isArray(matchedCharger.connectors) && matchedCharger.connectors.length > 0) {
          matchedCharger.connectors = matchedCharger.connectors.map((c: any, idx: number) => {
            const cId = Number(c.connectorId ?? c.id ?? (idx + 1));
            if (targetConnectorId === 0 || cId === targetConnectorId) {
              return { ...c, status: connStatus };
            }
            return c;
          });
          if (typeof matchedCharger.changed === 'function') {
            matchedCharger.changed('connectors', true);
          }
        }
        if (updateWholeCharger) {
          matchedCharger.status = isOnline ? 'online' : lowerStatus;
        }
        await matchedCharger.save();
      } else if (updateWholeCharger) {
        await Charger.update(
          { status: isOnline ? 'online' : lowerStatus },
          {
            where: {
              [Op.or]: [
                { id: id },
                { id: cleanId },
                { id: `CHG-${cleanId}` },
                { ocppId: id },
                { ocppId: cleanId }
              ]
            }
          }
        );
      }

      // 3. Update ChargingStation model (isOnline boolean) when whole charger changes
      if (updateWholeCharger) {
        await ChargingStation.update(
          { isOnline },
          {
            where: {
              ocppConnectionName: {
                [Op.in]: Array.from(new Set([id, cleanId, `CHG-${cleanId}`, matchedCharger?.ocppId].filter(Boolean)))
              }
            }
          }
        );
      }

      // 4. Dispatch OCPP ChangeAvailability across OCPP 1.6, 2.0.1, and 2.1
      const ocppSync = await AdminDataApi.dispatchChangeAvailability(
        [matchedCharger?.ocppId, matchedCharger?.id, id, cleanId, `CHG-${cleanId}`],
        status,
        targetConnectorId,
      );

      // 5. Broadcast live update to dashboards
      try {
        const eventPayload = {
          stationId: matchedCharger?.stationId || id,
          chargerId: matchedCharger?.id || id,
          status: isOnline ? 'Online' : (lowerStatus.charAt(0).toUpperCase() + lowerStatus.slice(1)),
          connectorStatus: connStatus,
          connectorId: targetConnectorId,
          ocppSync
        };
        liveSessionEmitter.emit('station_status_change', eventPayload);
      } catch (_) {}

      return reply.send({ success: true, status, ocppSync });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });



  // Alias for UI Route
  server.post('/api/station-owner/chargers', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const data = (request.body || {}) as any;
      const ownerId = data.ownerId || 'OWN_001';

      const chargerReq = await StationOwnerChargerRequest.create({
        ownerId,
        stationId: data.stationId,
        chargerType: data.chargerType,
        connectorType: data.connectorType,
        manufacturer: data.manufacturer,
        modelName: data.modelName,
        serialNumber: data.serialNumber,
        numGuns: data.numGuns,
        installationDate: data.installationDate ? new Date(data.installationDate) : undefined,
        capacity: data.capacity,
        maxCurrent: data.maxCurrent,
        firmwareVersion: data.firmwareVersion,
        connectivityType: data.connectivityType,
        additionalNotes: data.additionalNotes,
        status: 'pending'
      });
      return reply.code(201).send(chargerReq);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // Request Charger
  server.post('/api/station-owner/chargers/request', {
    schema: <any>{
      tags: ['Station Owner Chargers'],
      summary: 'Request a new charger',
      body: {
        type: 'object',
        properties: {
          ownerId: { type: 'string' },
          stationId: { type: 'string' },
          chargerType: { type: 'string' },
          connectorType: { type: 'string' },
          manufacturer: { type: 'string' },
          modelName: { type: 'string' },
          serialNumber: { type: 'string' },
          numGuns: { type: 'number' },
          installationDate: { type: 'string' },
          capacity: { type: 'string' },
          maxCurrent: { type: 'number' },
          firmwareVersion: { type: 'string' },
          connectivityType: { type: 'string' },
          additionalNotes: { type: 'string' }
        }
      }
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getStationOwner(request);
      const data = (request.body || {}) as any;
      const ownerId = user?.id || data.ownerId || 'OWN_001';

      const chargerReq = await StationOwnerChargerRequest.create({
        ownerId,
        stationId: data.stationId,
        chargerType: data.chargerType,
        connectorType: data.connectorType,
        manufacturer: data.manufacturer,
        modelName: data.modelName,
        serialNumber: data.serialNumber,
        numGuns: data.numGuns || 1,
        installationDate: data.installationDate,
        capacity: data.capacity,
        maxCurrent: data.maxCurrent,
        firmwareVersion: data.firmwareVersion,
        connectivityType: data.connectivityType,
        additionalNotes: data.additionalNotes,
        status: 'Pending',
      });

      // Also create an ApprovalRequest record so it shows up in Admin Request Center
      await ApprovalRequest.create({
        id: `APR-${Math.floor(100000 + Math.random() * 900000)}`,
        title: `Charger Onboarding — ${data.modelName || 'Charger'} (${data.serialNumber || 'N/A'})`,
        type: 'Charger Request',
        submittedBy: ownerId,
        city: data.city || 'Delhi',
        status: 'Pending',
        submittedOn: new Date(),
        details: {
          requestId: chargerReq.id,
          chargerId: data.serialNumber || chargerReq.id,
          stationId: data.stationId || 'STN-89012',
          modelName: data.modelName,
          chargerType: data.chargerType,
          connectorType: data.connectorType,
          numGuns: data.numGuns,
          capacity: data.capacity,
          ...data
        }
      });

      // Notify Admins and Super Admins
      const admins = await User.findAll({
        where: {
          role: ['ADMIN', 'SUPER_ADMIN', 'Super Admin', 'Admin']
        }
      });
      for (const admin of admins) {
        await EvNotification.create({
          id: `NOTIF-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          userId: admin.id,
          type: 'general',
          title: 'New Charger Request',
          message: `Station Owner ${ownerId} has requested a new charger (${data.serialNumber || 'N/A'}).`,
          isRead: false,
        });
      }

      return reply.send({
        message: 'Charger request submitted successfully.',
        requestId: chargerReq.id,
        request: chargerReq,
      });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // Get Charger Requests
  server.get('/api/station-owner/chargers/requests', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getStationOwner(request);
      const ownerId = user?.id || 'OWN_001';

      let requests = await StationOwnerChargerRequest.findAll({
        where: { ownerId },
        order: [['createdAt', 'DESC']]
      }).catch(() => []);

      const formattedRequests = requests.map((req: any) => ({
        id: req.id,
        station: req.stationId || 'Unknown Station',
        type: req.chargerType || 'DC Fast',
        capacity: req.capacity || '60 kW',
        quantity: req.numGuns || 1,
        date: req.createdAt ? new Date(req.createdAt).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
        status: req.status || 'Pending'
      }));

      return reply.send(formattedRequests);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 7. Charger Details
  server.get('/api/station-owner/chargers/:id/details', async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    const { gunId } = request.query as any;

    try {
      // Fetch Charger details
      const charger = await Charger.findOne({
        where: {
          [Op.or]: [
            { id: id },
            { ocppId: id }
          ]
        }
      });

      const stationConnection = await ChargingStation.findOne({
        where: {
          ocppConnectionName: id
        }
      });

      // Query real bookings for this charger
      const searchChargerIds: any[] = [id];
      if (charger?.id && !searchChargerIds.includes(charger.id)) searchChargerIds.push(charger.id);
      if (charger?.ocppId && !searchChargerIds.includes(charger.ocppId)) searchChargerIds.push(charger.ocppId);
      if (charger?.name && !searchChargerIds.includes(charger.name)) searchChargerIds.push(charger.name);
      const cleanNumericId = String(id).replace(/[^0-9]/g, '');
      if (cleanNumericId && !searchChargerIds.includes(cleanNumericId)) searchChargerIds.push(cleanNumericId);
      if (cleanNumericId && !searchChargerIds.includes(`CHG-${cleanNumericId}`)) searchChargerIds.push(`CHG-${cleanNumericId}`);

      let bookings = await Booking.findAll({
        where: {
          chargerId: { [Op.in]: searchChargerIds }
        },
        order: [['createdAt', 'DESC']]
      });

      // How many real guns/connectors does this charger actually have? Needed
      // below so an unattributable booking (no gun metadata at all \u2014 common
      // on older bookings or simple single-connector chargers) can be safely
      // attributed to "the one gun" on a single-gun charger, instead of
      // silently vanishing from that gun's session list.
      let realGunCount = 1;
      try {
        if (Charger.sequelize) {
          const cIdRawForCount = String(id).toUpperCase().trim();
          const rawIdForCount = charger?.ocppId ? String(charger.ocppId).trim() : cIdRawForCount;
          const [gunCountRows] = await Charger.sequelize.query(
            `SELECT COUNT(DISTINCT "connectorId") AS cnt FROM "Connectors" WHERE ("ocppConnectionName" = :id OR "ocppConnectionName" = :rawId) AND "connectorId" > 0`,
            { replacements: { id: cIdRawForCount, rawId: rawIdForCount } }
          );
          const cnt = gunCountRows && gunCountRows.length > 0 ? Number((gunCountRows[0] as any).cnt) : 0;
          if (cnt > 0) realGunCount = cnt;
        }
      } catch (e) { /* fall back to the single-gun assumption below */ }

      if (gunId) {
        bookings = bookings.filter((b: any) => {
          let bGunRaw = String(b.gunId ?? b.gun ?? b.gunNumber ?? b.gunLabel ?? '').trim();
          let bChargerRaw = String(b.chargerId || b.charger || b.chargerName || b.stationChargerId || b.ocppId || '').trim();

          if (bChargerRaw.includes(' \uFFFD ')) { // Handle separator if any
            const parts = bChargerRaw.split(' \uFFFD ');
            if (!bGunRaw) bGunRaw = parts[1];
          } else if (bChargerRaw.includes(' - ') && !bChargerRaw.toUpperCase().startsWith('CHG-')) {
            const parts = bChargerRaw.split(' - ');
            if (!bGunRaw && parts[1]?.toLowerCase().includes('gun')) bGunRaw = parts[1];
          }

          const extractGunNumber = (val: any) => {
            if (val == null) return null;
            const str = String(val).replace(/["']/g, '').trim();
            if (!str) return null;
            if (/^type\s*2$/i.test(str) || /^ccs\s*2$/i.test(str) || /^ccs$/i.test(str) || /^type2$/i.test(str) || /^ccs2$/i.test(str) || /^chadem/i.test(str) || /^gb\/?t/i.test(str)) { return null; }
            const gunMatch = str.match(/gun\s*[-_]?\s*([0-9]+)/i) || str.match(/^g\s*([0-9]+)$/i);
            if (gunMatch) return gunMatch[1];
            if (/^[0-9]+$/.test(str)) { return str; }
            return null;
          };

          const bGunNum = extractGunNumber(bGunRaw) || extractGunNumber(b.connectorId) || extractGunNumber(b.connectorNumber);
          const cGunNum = extractGunNumber(gunId);
          if (bGunNum && cGunNum) { return bGunNum === cGunNum; }
          // No gun info on the booking at all: only safe to count it toward
          // this gun when the charger genuinely has just one gun. On a real
          // multi-gun charger we can't tell which gun it belongs to, so it's
          // excluded here rather than risk showing gun 2's session under gun 1.
          if (!bGunNum && realGunCount <= 1) { return true; }
          return !cGunNum;
        });
      }

      const userIds = [...new Set(bookings.map((b: any) => b.userId).filter(Boolean))];
      const users = userIds.length > 0 ? await User.findAll({ where: { id: userIds } }) : [];
      const userMap = new Map();
      users.forEach((u: any) => userMap.set(String(u.id), u));
      // Query maintenance requests
      const maintenanceRequests = await StationOwnerMaintenanceRequest.findAll({
        where: { chargerId: id },
        order: [['createdAt', 'DESC']]
      });

      // Query Support Tickets for health alerts
      const tickets = await SupportTicket.findAll({
        where: { chargerId: id },
        order: [['createdAt', 'DESC']]
      });

      // Calculate revenue trends & statistics
      const now = new Date();
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());

      const startOfWeek = new Date(startOfDay);
      startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay());

      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

      let todayRev = 0;
      let weekRev = 0;
      let monthRev = 0;
      let totalRev = 0;
      let totalEnergy = 0;
      let totalDuration = 0;

      // Calculate daily revenue for the last 7 days
      const dailyTrendMap = new Map<string, number>();
      for (let i = 6; i >= 0; i--) {
        const d = new Date(startOfDay);
        d.setDate(d.getDate() - i);
        const label = d.toLocaleDateString('en-US', { day: '2-digit', month: 'short' });
        dailyTrendMap.set(label, 0);
      }

      bookings.forEach((b: any) => {
        const amt = ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0);
        const bDate = new Date(b.createdAt);

        totalRev += amt;

        if (bDate >= startOfDay) {
          todayRev += amt;
        }
        if (bDate >= startOfWeek) {
          weekRev += amt;
        }
        if (bDate >= startOfMonth) {
          monthRev += amt;
        }

        const label = bDate.toLocaleDateString('en-US', { day: '2-digit', month: 'short' });
        if (dailyTrendMap.has(label)) {
          dailyTrendMap.set(label, dailyTrendMap.get(label)! + amt);
        }
      });

      // A "session" means real charging activity — a booking that actually
      // delivered energy. A cancelled/never-started booking (0 energy) must
      // not be counted or listed as a session, even though it may still be
      // reflected in the Revenue tab above if a fee was charged.
      const realSessions = bookings.filter((b: any) => (Number(b.energy ?? b.energyConsumed) || 0) > 0);
      realSessions.forEach((b: any) => {
        totalEnergy += Number(b.energy || b.energyConsumed) || 0;
        totalDuration += Number(b.durationMinutes || b.duration) || 0;
      });
      const sessionRevenue = realSessions.reduce((sum: number, b: any) => sum + ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0), 0);

      const dailyRevenue = Array.from(dailyTrendMap.entries()).map(([date, revenue]) => ({
        date,
        revenue
      }));

      const nextScheduledReq = maintenanceRequests.find(r => r.status === 'Scheduled' || r.status === 'Pending');

      const chargerData = charger?.toJSON ? charger.toJSON() : (charger || {});

      let specificGunStatus = null;
      let specificGunType = null;
      if (gunId && Charger.sequelize) {
        try {
          const gIdStr = String(gunId).replace(/[^0-9]/g, '');
          const gId = gIdStr ? parseInt(gIdStr, 10) : 1;
          const cIdRaw = String(id).toUpperCase().trim();
          const rawId = chargerData.ocppId ? String(chargerData.ocppId).trim() : cIdRaw;

          const [ocppRows] = await Charger.sequelize.query(
            `SELECT "status" FROM "Connectors" WHERE ("ocppConnectionName" = :id OR "ocppConnectionName" = :rawId) AND "connectorId" = :gId LIMIT 1`,
            { replacements: { id: cIdRaw, rawId, gId } }
          );
          let ocppStatus = (ocppRows && ocppRows.length > 0) ? (ocppRows[0] as any).status : null;

          const [ctRows] = await Charger.sequelize.query(
            `SELECT * FROM "ConnectorTypes" WHERE "chargerId" = :id OR "chargerId" = :rawId ORDER BY "createdAt" ASC`,
            { replacements: { id: cIdRaw, rawId } }
          );

          const [allOcppRows] = await Charger.sequelize.query(
            `SELECT * FROM "Connectors" WHERE "ocppConnectionName" = :id OR "ocppConnectionName" = :rawId ORDER BY "connectorId" ASC`,
            { replacements: { id: cIdRaw, rawId } }
          );

          let targetIndex = -1;
          if (allOcppRows) {
            targetIndex = (allOcppRows as any[]).findIndex(r => r.connectorId === gId);
          }
          if (targetIndex === -1) {
            if (gId === 0 || gId === 1) targetIndex = 0;
            else if (gId === 2) targetIndex = 1;
          }

          let ctStatus = null;
          if (ctRows && targetIndex !== -1 && ctRows.length > targetIndex) {
            ctStatus = (ctRows[targetIndex] as any).status;
            specificGunType = (ctRows[targetIndex] as any).type || (ctRows[targetIndex] as any).connectorType || (ctRows[targetIndex] as any).plugType || null;
          }
          if (!specificGunType && allOcppRows && targetIndex !== -1 && allOcppRows.length > targetIndex) {
            specificGunType = (allOcppRows[targetIndex] as any).type || (allOcppRows[targetIndex] as any).connectorType || (allOcppRows[targetIndex] as any).plugType || null;
          }

          let rawStatus = ocppStatus || ctStatus || '';
          if (ctStatus && (ctStatus.toLowerCase() === 'unavailable' || ctStatus.toLowerCase() === 'inactive' || ctStatus.toLowerCase() === 'faulted')) {
            rawStatus = ctStatus;
          }

          if (rawStatus) {
            const lStatus = rawStatus.toLowerCase();
            if (lStatus === 'faulted' || lStatus === 'faulty') specificGunStatus = 'Faulty';
            else if (lStatus === 'unavailable' || lStatus === 'offline' || lStatus === 'inactive') specificGunStatus = 'Offline';
            else if (lStatus === 'maintenance') specificGunStatus = 'Maintenance';
            else if (lStatus === 'available' || lStatus === 'active' || lStatus === 'online') specificGunStatus = 'Online';
            else if (lStatus === 'occupied' || lStatus === 'charging') specificGunStatus = 'In Use';
          }
        } catch (e) { }
      }

      // Aggregate detailed stats for detail view tabs
      const details = {
        id,
        ...chargerData,
        overview: {
          ...chargerData,
          connectorType: String(specificGunType || chargerData.connectorType || '').replace(/[\[\]"']/g, '').trim(),
          manufacturer: chargerData.manufacturer || charger?.manufacturer || null,
          model: chargerData.model || chargerData.modelName || charger?.type || null,
          serialNumber: chargerData.serialNumber || charger?.ocppId || id,
          status: specificGunStatus || chargerData.status || (stationConnection?.isOnline ? 'Online' : 'Offline'),
          capacity: chargerData.capacity || (charger?.power ? `${charger.power}` : null),
          connectivity: chargerData.connectivityType || null,
          lastHeartbeat: chargerData.updatedAt || new Date().toISOString(),
          installationDate: chargerData.installationDate || (chargerData.createdAt ? new Date(chargerData.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '15 Jun 2025'),
          firmwareVersion: chargerData.firmwareVersion,
          lastActivity: chargerData.updatedAt,
        },
        sessions: {
          totalSessions: realSessions.length,
          totalEnergyKwh: Math.round(totalEnergy * 10) / 10,
          totalRevenue: sessionRevenue,
          avgDurationMinutes: realSessions.length > 0 ? Math.round(totalDuration / realSessions.length) : 0,
          history: realSessions.map((b: any) => {
            const u = b.userId ? userMap.get(String(b.userId)) : null;
            const cName = u?.name || u?.firstName || b.customerName || (b.customerPhone ? `Customer (${b.customerPhone})` : 'EV Driver');
            const sId = b.id ? (String(b.id).startsWith('SES-') || String(b.id).startsWith('BK-') ? b.id : `SES-${String(b.id).substring(0, 8)}`) : '--';
            const rawEnergy = b.energy ?? b.energyConsumed ?? b.energyDelivered ?? b.unitsConsumed ?? b.units ?? 0;
            const energyNum = !isNaN(parseFloat(rawEnergy)) ? parseFloat(rawEnergy) : 0;
            const rawDur = b.durationMinutes ?? b.duration ?? b.totalTime ?? b.estimatedStayMinutes ?? 0;
            const durNum = !isNaN(parseFloat(rawDur)) ? Math.round(parseFloat(rawDur)) : 0;
            const rawRev = b.actualAmount ?? b.amount ?? b.cost ?? b.totalCost ?? 0;
            const revNum = !isNaN(parseFloat(rawRev)) ? parseFloat(rawRev) : 0;

            return {
              sessionId: sId,
              customer: cName,
              date: b.slotDate ? `${b.slotDate} ${b.slotTime || ''}` : new Date(b.createdAt).toISOString().replace('T', ' ').substring(0, 16),
              createdAt: b.createdAt,
              duration: durNum,
              energy: energyNum,
              revenue: revNum,
              status: b.status || 'Completed'
            };
          }),
        },
        revenue: {
          today: todayRev,
          thisWeek: weekRev,
          thisMonth: monthRev,
          total: totalRev,
          dailyRevenue: dailyRevenue
        },
        health: {
          status: tickets.some(t => t.status === 'open') ? 'Faulty' : 'Healthy',
          components: {
            connector: null,
            powerModule: null,
            communication: null,
            coolingSystem: null,
          },
          alerts: tickets.map((t: any) => ({
            time: t.createdAt ? new Date(t.createdAt).toISOString().replace('T', ' ').substring(0, 16) : '',
            type: t.priority === 'high' ? 'critical' : 'warning',
            message: t.description || t.subject || 'Issue reported.'
          }))
        },
        maintenance: {
          status: maintenanceRequests.some(r => r.status === 'Pending' || r.status === 'In Progress') ? 'Under Maintenance' : null,
          nextScheduled: nextScheduledReq ? nextScheduledReq.preferredDate : null,
          history: maintenanceRequests.map((r: any) => ({
            date: r.createdAt ? new Date(r.createdAt).toISOString().split('T')[0] : '',
            type: r.maintenanceType,
            technician: r.technicianName || null,
            remarks: r.description
          })),
          metrics: null,
        },
      };
      return reply.send(details);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // Update Charger Details
  server.put('/api/station-owner/chargers/:id', async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    const { gunId } = request.query as any;
    try {
      const data = (request.body || {}) as any;

      if (gunId) {
        // Find the charger first to get ocppId
        let charger = await Charger.findOne({ where: { id } });
        if (!charger) {
          charger = await Charger.findOne({ where: { ocppId: id } });
        }
        if (!charger) return reply.code(404).send({ message: 'Charger not found' });

        const cIdRaw = String(charger.ocppId || id).trim();
        const gIdStr = String(gunId).replace(/[^0-9]/g, '');
        const gId = gIdStr ? parseInt(gIdStr, 10) : 1;
        if (Charger.sequelize && !isNaN(gId)) {
          // Validation: Check if there is an active session on this connector before allowing status update
          if (data.status) {
            const activeBookings = await Booking.findAll({
              where: {
                [Op.or]: [{ chargerId: id }, { chargerId: cIdRaw }],
                status: { [Op.in]: ['active', 'ongoing', 'Charging', 'Top-up'] }
              }
            });

            const extractGunNum = (val: any): string | null => {
              if (val == null) return null;
              const str = String(val).replace(/["']/g, '').trim();
              if (!str) return null;
              if (/^type\s*2$/i.test(str) || /^ccs\s*2?$/i.test(str) || /^chadem/i.test(str) || /^gb\/?t/i.test(str)) return null;
              const gunMatch = str.match(/gun\s*[-_]?\s*([0-9]+)/i) || str.match(/^g\s*([0-9]+)$/i);
              if (gunMatch) return gunMatch[1];
              if (/^[0-9]+$/.test(str)) return str;
              return null;
            };

            const [connCountRows] = await Charger.sequelize.query(
              `SELECT COUNT(*)::int AS count FROM "Connectors" WHERE "ocppConnectionName" = :id OR "ocppConnectionName" = :rawId`,
              { replacements: { id: cIdRaw, rawId: String(id).trim() } }
            ).catch(() => [[{ count: 1 }]]);
            const chargerConnectorCount = Number((connCountRows as any)?.[0]?.count) || 1;

            const isGunBusy = activeBookings.some((b: any) => {
              const bGunNum = extractGunNum(b.gunId) || extractGunNum(b.connectorId) || extractGunNum(b.gun);
              const cGunNum = String(gId);
              if (bGunNum) return bGunNum === cGunNum;
              // Ambiguous booking with no resolvable gun — only safe to treat it as
              // blocking this gun when the charger has just one connector.
              return chargerConnectorCount <= 1 && cGunNum === '1';
            });

            if (isGunBusy) {
              return reply.code(400).send({ message: 'Cannot update status while an active charging session is running on this connector.' });
            }
          }

          const powerNum = parseFloat(String(data.capacity || '').replace(/[^0-9.]/g, ''));
          const updates = [];
          const replacements: any = { id: cIdRaw, gunId: gId };

          if (data.model) {
            updates.push('type = :model');
            replacements.model = data.model;
          }
          if (!isNaN(powerNum)) {
            updates.push('"maximumPowerWatts" = :power');
            replacements.power = powerNum * 1000;
          }
          if (data.status) {
            let connStatus = data.status;
            if (data.status === 'Online') connStatus = 'Available';
            if (data.status === 'Offline') connStatus = 'Unavailable';
            if (data.status === 'Faulty') connStatus = 'Faulted';

            updates.push('status = :status');
            replacements.status = connStatus;
          }

          if (updates.length > 0) {
            replacements.rawId = String(id).trim();
            await Charger.sequelize.query(
              `UPDATE "Connectors" SET ${updates.join(', ')} WHERE ("ocppConnectionName" = :id OR "ocppConnectionName" = :rawId) AND "connectorId" = :gunId`,
              { replacements }
            );

            // Also update ConnectorTypes table status
            if (data.status) {
              let ctStatus = data.status;
              if (data.status === 'Online') ctStatus = 'Available';
              if (data.status === 'Offline') ctStatus = 'Unavailable';
              if (data.status === 'Faulty') ctStatus = 'Faulted';

              // Fetch ConnectorTypes for this charger to map gunId to the exact row
              const [ctRows] = await Charger.sequelize.query(
                `SELECT "id" FROM "ConnectorTypes" WHERE "chargerId" = :id OR "chargerId" = :rawId ORDER BY "createdAt" ASC`,
                { replacements }
              );

              const [ocppRows] = await Charger.sequelize.query(
                `SELECT "connectorId" FROM "Connectors" WHERE "ocppConnectionName" = :id OR "ocppConnectionName" = :rawId ORDER BY "connectorId" ASC`,
                { replacements }
              );

              let targetIndex = -1;
              if (ocppRows) {
                targetIndex = (ocppRows as any[]).findIndex(r => r.connectorId === gId);
              }
              // fallback if not found
              if (targetIndex === -1) {
                if (gId === 0) targetIndex = 0;
                else if (gId === 1) targetIndex = 0;
                else if (gId === 2) targetIndex = 1;
              }

              if (ctRows && targetIndex !== -1 && ctRows.length > targetIndex) {
                const targetCt = ctRows[targetIndex];
                if (targetCt && (targetCt as any).id) {
                  await Charger.sequelize.query(
                    `UPDATE "ConnectorTypes" SET status = :ctStatus WHERE id = :ctId`,
                    { replacements: { ctStatus, ctId: (targetCt as any).id } }
                  );
                }
              }
            }
          }
        }

        return reply.send({ message: 'Connector updated successfully' });
      }

      // 1. Strictly find target charger by ID first to avoid updating wrong/other chargers
      let charger = await Charger.findOne({ where: { id } });
      if (!charger) {
        charger = await Charger.findOne({ where: { ocppId: id } });
      }

      if (!charger) {
        // Fallback: Check if ChargingStation connection exists
        const cs = await ChargingStation.findOne({
          where: {
            [Op.or]: [
              { id },
              { ocppConnectionName: id }
            ]
          }
        });
        if (!cs) {
          return reply.code(404).send({ message: 'Charger not found' });
        }

        const powerNum = parseFloat(String(data.capacity || '').replace(/[^0-9.]/g, ''));
        if (data.model) cs.type = data.model;
        if (!isNaN(powerNum)) cs.power = powerNum;
        if (data.status) cs.isOnline = (data.status === 'Online');
        await cs.save();

        return reply.send({ message: 'Charger updated successfully', charger: cs });
      }

      // Update attributes for this specific Charger
      if (data.model) charger.type = data.model;
      const powerNum = parseFloat(String(data.capacity || '').replace(/[^0-9.]/g, ''));
      if (!isNaN(powerNum)) {
        charger.power = powerNum;
      }
      if (data.status) charger.status = data.status;
      if (data.ocppId) charger.ocppId = data.ocppId;

      await charger.save();

      // Also sync ChargingStation for this specific charger only
      try {
        const csUpdatePayload: any = {};
        if (!isNaN(powerNum)) csUpdatePayload.power = powerNum;
        if (data.model) csUpdatePayload.type = data.model;
        if (data.status) csUpdatePayload.isOnline = (data.status === 'Online');

        if (Object.keys(csUpdatePayload).length > 0) {
          await ChargingStation.update(csUpdatePayload, {
            where: {
              [Op.or]: [
                { id: charger.id },
                { ocppConnectionName: charger.id },
                { ocppConnectionName: charger.ocppId || id }
              ]
            }
          });
        }
      } catch (csErr) {
        server.log.warn('ChargingStation update warning:', csErr);
      }

      return reply.send({ message: 'Charger updated successfully', charger });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 8. Bookings View
  // The EV Users page (Customer Support / Network > EV Users, when viewed by
  // a Station Owner) calls this endpoint first. It never existed, so every
  // request 404'd and the frontend silently fell back to building "users"
  // out of each booking's customerName/customerPhone snapshot instead of the
  // real registered account — showing stale/placeholder name & mobile for
  // every EV user. Return real Users joined by their actual bookings here.

  server.get('/api/station-owner/bookings', async (request: FastifyRequest, reply: FastifyReply) => {
    const { status, search } = request.query as any;

    try {
      // Auto-cancel any expired bookings (10 mins past start time / reserved hold)
      await checkAndCancelExpiredBookings();

      const user = await getStationOwner(request);
      const ownerId = user?.id || null;

      let ownerStationIds: string[] = [];
      if (ownerId) {
        const ownerStations = await Station.findAll({ where: { ownerId } });
        ownerStationIds = ownerStations.map((s: any) => s.id);
      }

      const whereClause: any = {};
      if (status) {
        whereClause.status = status;
      }

      if (ownerId && ownerStationIds.length > 0) {
        whereClause[Op.or] = [
          { ownerId },
          { stationId: { [Op.in]: ownerStationIds } }
        ];
      } else if (ownerId) {
        whereClause.ownerId = ownerId;
      }

      let bookings = await Booking.findAll({ where: whereClause, order: [['createdAt', 'DESC']] });


      // Fetch User details via raw SQL to avoid Sequelize model/table name mismatch
      const userIds = [...new Set(bookings.map((b: any) => b.userId).filter(Boolean))];
      const vehicleIds = [...new Set(bookings.map((b: any) => b.vehicleId).filter(Boolean))];

      const userMap = new Map<string, any>();
      const vehicleMap = new Map<string, any>();

      if (userIds.length > 0 && Booking.sequelize) {
        try {
          const placeholders = userIds.map((_, i) => `:uid${i}`).join(', ');
          const replacements: any = {};
          userIds.forEach((uid, i) => { replacements[`uid${i}`] = uid; });

          const rawUsers: any[] = await Booking.sequelize.query(
            `SELECT id, name, email, mobile, "altPhone", city, state, "walletBalance" FROM "Users" WHERE id IN (${placeholders})`,
            { replacements, type: 'SELECT' as any }
          );
          rawUsers.forEach((u: any) => {
            userMap.set(String(u.id).toLowerCase(), u);
          });
        } catch (e) {
          server.log.warn('User raw query failed, falling back to findAll:', e);
          const users = await User.findAll({ where: { id: userIds } });
          users.forEach((u: any) => userMap.set(String(u.id).toLowerCase(), u));
        }
      }

      if (vehicleIds.length > 0 && Booking.sequelize) {
        try {
          const vPlaceholders = vehicleIds.map((_, i) => `:vid${i}`).join(', ');
          const vReplacements: any = {};
          vehicleIds.forEach((vid, i) => { vReplacements[`vid${i}`] = vid; });
          const rawVehicles: any[] = await Booking.sequelize.query(
            `SELECT id, brand, model, "vehicleNumber", "vehicleType", "ownerName" FROM "Vehicles" WHERE id IN (${vPlaceholders})`,
            { replacements: vReplacements, type: 'SELECT' as any }
          );
          rawVehicles.forEach((v: any) => vehicleMap.set(String(v.id).toLowerCase(), v));
        } catch (e) {
          server.log.warn('Vehicle raw query failed, falling back to findAll:', e);
          const vehicles = await Vehicle.findAll({ where: { id: vehicleIds } });
          vehicles.forEach((v: any) => vehicleMap.set(String(v.id).toLowerCase(), v));
        }
      }

      const totalBookingsCount = bookings.length;
      const populatedBookings = bookings.map((booking: any, idx: number) => {
        const b = booking.toJSON();
        const user = b.userId ? userMap.get(String(b.userId).toLowerCase()) : null;
        const vehicle = b.vehicleId ? vehicleMap.get(String(b.vehicleId).toLowerCase()) : null;

        // Resolve actual customer name — check user name, then vehicle ownerName, then mobile/email
        let realName: string = user?.name || user?.fullName || user?.firstName || vehicle?.ownerName || b.customerName || '';

        if (!realName || realName === b.userId || /^[0-9a-fA-F-]{8,}$/.test(realName) || realName.startsWith('#')) {
          if (vehicle?.ownerName) {
            realName = vehicle.ownerName;
          } else if (user?.mobile) {
            realName = `Customer (${user.mobile})`;
          } else if (user?.email) {
            realName = user.email.split('@')[0];
          } else {
            realName = 'EV Driver';
          }
        }

        b.customerName = realName;
        b.customer = realName;

        if (user) {
          b.customerEmail = user.email || b.customerEmail;
          b.customerPhone = user.mobile || user.altPhone || b.customerPhone;
          b.city = user.city || b.city || '';
          b.state = user.state || b.state || '';
          b.walletBalance = user.walletBalance != null ? Number(user.walletBalance) : (b.walletBalance || 0);
        }
        if (vehicle) {
          // Build a proper vehicle display: "Brand Model" or vehicleType or vehicleNumber - NEVER ownerName
          const vBrand = vehicle.brand || '';
          const vModel = vehicle.model || '';
          const vType = vehicle.vehicleType || '';
          const vPlate = vehicle.vehicleNumber || vehicle.vehiclePlate || '';
          let vDisplay = [vBrand, vModel].filter(Boolean).join(' ').trim();
          if (!vDisplay) vDisplay = vType;
          if (!vDisplay) vDisplay = vPlate;
          if (!vDisplay || vDisplay === vehicle.ownerName || vDisplay === realName) vDisplay = 'EV Vehicle';

          b.vehicleModel = vDisplay;
          b.vehiclePlate = vPlate || b.vehiclePlate;
          b.vehicleDisplay = vDisplay;
          // Real 2W/3W/4W category, so filters (e.g. "2-Wheeler") reflect the
          // actual vehicle instead of guessing — never fabricate a category.
          b.vehicleType = vType || null;
        } else {
          if (!b.vehicleModel || b.vehicleModel === realName || b.vehicleModel === b.userId || b.vehicleModel.startsWith('#')) {
            b.vehicleModel = 'EV Vehicle';
          }
          b.vehicleDisplay = b.vehicleModel;
          b.vehicleType = b.vehicleType || null;
        }

        b.durationMinutes = b.durationMinutes || b.estimatedStayMinutes || 60;
        b.duration = b.duration || `${b.durationMinutes} mins`;

        // Normalize amounts to match Mobile App calculations
        const statusLower = String(b.status || '').toLowerCase();
        const energyKwh = Number(b.energy ?? b.unitsConsumed ?? b.limitKwh ?? 0);
        const ratePerKwh = Number(b.ratePerKwh || 10);

        b.amountReserved = Number(b.amountReserved || b.limitAmount || b.amount || 0);

        if (statusLower === 'completed' || statusLower === 'refunded') {
          if (b.actualAmount == null || Number(b.actualAmount) === 0) {
            if (Number(b.amount) > 0) {
              b.actualAmount = Number(b.amount);
            } else if (energyKwh > 0 && ratePerKwh > 0) {
              const energyCost = energyKwh * ratePerKwh;
              const subtotal = energyCost + Number(b.sessionCharge || 0) + Number(b.convenienceFee || 0);
              const gst = Number(b.gstAmount || (subtotal * (Number(b.gstPercent || 18) / 100)));
              b.actualAmount = Math.round((subtotal + gst) * 100) / 100;
            }
          }
        }
        b.actualAmount = Number(b.actualAmount || 0);
        b.chargingAmount = b.actualAmount;

        if (b.refundedAmount == null || Number(b.refundedAmount) === 0) {
          if ((statusLower === 'completed' || statusLower === 'refunded') && b.amountReserved > b.actualAmount) {
            b.refundedAmount = Math.max(0, Math.round((b.amountReserved - b.actualAmount) * 100) / 100);
          } else {
            b.refundedAmount = 0;
          }
        } else {
          b.refundedAmount = Number(b.refundedAmount || 0);
        }

        // Format transactionId to uniform T-<timestamp>-<serialNo> for display
        if (!b.transactionId || !String(b.transactionId).startsWith('T-')) {
          const createdTs = new Date(b.createdAt || Date.now()).getTime();
          const seqNo = Math.max(1, totalBookingsCount - idx);
          const formattedTxId = `T-${createdTs}-${seqNo}`;
          if (b.status !== 'active' && b.status !== 'starting' && !b.transactionId) {
            b.transactionId = formattedTxId;
            // Persist to DB table Bookings only if missing
            Booking.update({ transactionId: formattedTxId }, { where: { id: b.id, status: { [Op.notIn]: ['active', 'starting'] } } }).catch(() => { });
          }
        }
        return b;
      });

      let filteredBookings = populatedBookings;
      if (search) {
        const query = search.toLowerCase();
        filteredBookings = populatedBookings.filter((b: any) =>
          (b.customerName || '').toLowerCase().includes(query) ||
          b.id.toLowerCase().includes(query) ||
          (b.vehicleModel || '').toLowerCase().includes(query)
        );
      }

      return reply.send(filteredBookings);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // Booking details
  server.get('/api/station-owner/bookings/:id', async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    try {
      const booking = await Booking.findByPk(id);
      if (!booking) {
        return reply.code(404).send({ message: 'Booking not found.' });
      }

      const b = booking.toJSON() as any;
      if (b.userId) {
        const user = await User.findByPk(b.userId);
        if (user) {
          b.customerName = user.name || b.customerName;
          b.customerEmail = user.email || b.customerEmail;
          b.customerPhone = user.mobile || user.altPhone || b.customerPhone;
        }
      }
      if (b.vehicleId) {
        const vehicle = await Vehicle.findByPk(b.vehicleId);
        if (vehicle) {
          b.vehicleModel = vehicle.model || vehicle.brand || b.vehicleModel;
          b.vehiclePlate = vehicle.vehicleNumber || b.vehiclePlate;
        }
      }

      b.durationMinutes = b.durationMinutes || b.estimatedStayMinutes || 60;
      b.duration = b.duration || `${b.durationMinutes} mins`;

      return reply.send(b);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // Booking cancel
  server.post('/api/station-owner/bookings/:id/cancel', {
    schema: <any>{
      tags: ['Station Owner Bookings'],
      summary: 'Cancel a booking',
      params: { type: 'object', properties: { id: { type: 'string' } } },
      body: {
        type: 'object',
        properties: {
          reason: { type: 'string' },
          remarks: { type: 'string' }
        }
      }
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    const { reason, remarks } = (request.body || {}) as any;

    try {
      const booking = await Booking.findByPk(id);
      if (!booking) {
        return reply.code(404).send({ message: 'Booking not found.' });
      }

      const sessionStartTime = (booking as any).startTime || (booking as any).confirmedAt || booking.createdAt;
      const durationMinutes = sessionStartTime
        ? Math.max(0, Math.floor((Date.now() - new Date(sessionStartTime as any).getTime()) / 60000))
        : 0;

      booking.status = 'Cancelled';
      booking.cancelReason = reason || 'Customer Request';
      booking.cancelRemarks = remarks || '';
      (booking as any).durationMinutes = durationMinutes;
      await booking.save();

      return reply.send({
        message: 'Booking cancelled successfully.',
        booking,
      });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // Booking reschedule
  server.post('/api/station-owner/bookings/:id/reschedule', {
    schema: <any>{
      tags: ['Station Owner Bookings'],
      summary: 'Reschedule a booking',
      params: { type: 'object', properties: { id: { type: 'string' } } },
      body: {
        type: 'object',
        properties: {
          date: { type: 'string' },
          slot: { type: 'string' }
        }
      }
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    const { date, slot } = (request.body || {}) as any;

    try {
      const booking = await Booking.findByPk(id);
      if (!booking) {
        return reply.code(404).send({ message: 'Booking not found.' });
      }

      booking.slotDate = date;
      booking.slotTime = slot;
      booking.status = 'Upcoming';
      await booking.save();

      return reply.send({
        message: 'Booking rescheduled successfully.',
        booking,
      });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  server.post('/api/station-owner/bookings/reschedule', {
    schema: <any>{
      tags: ['Station Owner Bookings'],
      summary: 'Reschedule a booking (body-based route)',
      body: {
        type: 'object',
        properties: {
          bookingId: { type: 'string' },
          selectedDate: { type: 'string' },
          selectedSlot: { type: 'string' },
          reason: { type: 'string' },
          remarks: { type: 'string' }
        },
        required: ['bookingId', 'selectedDate', 'selectedSlot']
      }
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const { bookingId, selectedDate, selectedSlot, reason, remarks } = (request.body || {}) as any;

    try {
      const booking = await Booking.findByPk(bookingId);
      if (!booking) {
        return reply.code(404).send({ message: 'Booking not found.' });
      }

      booking.slotDate = selectedDate;
      booking.slotTime = selectedSlot;
      booking.status = 'Upcoming';
      if ((booking as any).rescheduleReason !== undefined) {
        (booking as any).rescheduleReason = reason || '';
      }
      if ((booking as any).rescheduleRemarks !== undefined) {
        (booking as any).rescheduleRemarks = remarks || '';
      }
      await booking.save();

      return reply.send({
        message: 'Booking rescheduled successfully.',
        booking,
      });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 9. Unified Partner & Station Owner Settlements (Bank Transfer Only, 7-Day Rolling Hold, No Min)
  const resolveVerifiedPartner = async (
    request: FastifyRequest,
    forcedRole?: PartnerSettlementRole
  ): Promise<{ user: any; partnerRole: PartnerSettlementRole; userId: string }> => {
    let decoded: any = (request as any).user || null;
    const authHeader = String(request.headers['authorization'] || request.headers['Authorization'] || '');
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      const token = authHeader.substring(7).trim();
      const secrets = Array.from(
        new Set([JWT_SECRET, 'citrineos-default-secret-key-change-me-in-production', 'Mcurve@123'].filter(Boolean))
      );
      let verified: any = null;
      for (const secret of secrets) {
        try {
          verified = jwt.verify(token, secret);
          break;
        } catch {
          // try next signing key
        }
      }
      if (!verified) {
        const err: any = new Error('Invalid or expired authentication token.');
        err.statusCode = 401;
        throw err;
      }
      decoded = verified;
    }

    const userId = String(decoded?.id || decoded?.sub || decoded?.userId || '').trim();
    if (!userId) {
      const err: any = new Error('Authentication required.');
      err.statusCode = 401;
      throw err;
    }

    const user: any =
      (await User.findByPk(userId).catch(() => null)) ||
      (await (User as any).unscoped().findByPk(userId).catch(() => null));
    if (!user) {
      const err: any = new Error('Authenticated user record not found.');
      err.statusCode = 401;
      throw err;
    }

    const rawRole = String(user.role || '').trim().toUpperCase();
    let partnerRole: PartnerSettlementRole | null = null;
    if (rawRole === 'LAND_OWNER' || rawRole === 'LANDOWNER') partnerRole = 'LAND_OWNER';
    else if (['ADMIN', 'ADMINISTRATOR', 'STATION_OWNER_ADMIN'].includes(rawRole)) partnerRole = 'ADMIN';
    else if (['STATION_OWNER', 'STATIONOWNER', 'OWNER'].includes(rawRole)) partnerRole = 'STATION_OWNER';

    if (!partnerRole && forcedRole && ['SUPER_ADMIN', 'SUPERADMIN', 'SUPER_ADMINISTRATOR'].includes(rawRole)) {
      partnerRole = forcedRole;
    }

    if (!partnerRole) {
      const err: any = new Error('Partner settlement access is available for Station Owners, Admins, and Land Owners.');
      err.statusCode = 403;
      throw err;
    }

    return { user, partnerRole: forcedRole || partnerRole, userId: String(user.id) };
  };

  const getPartnerSettlementWhere = (partnerRole: PartnerSettlementRole, userId: string) => {
    const isNumeric = !isNaN(Number(userId)) && !isNaN(parseFloat(userId));
    if (partnerRole === 'LAND_OWNER') {
      return {
        [Op.and]: [
          { [Op.or]: [{ landOwnerId: userId }, { ownerId: userId }] },
          { settlementType: 'LAND_OWNER' },
        ],
      };
    }
    if (partnerRole === 'ADMIN') {
      return {
        [Op.and]: [
          { [Op.or]: [{ adminId: userId }, { ownerId: userId }] },
          { settlementType: 'ADMIN' },
        ],
      };
    }
    return {
      [Op.and]: [
        {
          [Op.or]: [
            { ownerId: userId },
            ...(isNumeric ? [{ ownerId: Number(userId) }] : []),
          ],
        },
        { [Op.or]: [{ settlementType: 'STATION_OWNER' }, { settlementType: { [Op.is]: null } }, { settlementType: 'WALLET_TRANSFER' }] },
      ],
    };
  };

  const fetchPartnerSettlementPayload = async (user: any, partnerRole: PartnerSettlementRole) => {
    await ensureSettlementColumns();
    const userId = String(user.id);
    const stationWhere =
      partnerRole === 'LAND_OWNER'
        ? { landOwnerId: userId }
        : partnerRole === 'ADMIN'
          ? { adminId: userId }
          : { ownerId: userId };

    const [balance, settlements, stations] = await Promise.all([
      computePartnerSettlementBalance(partnerRole, userId),
      Settlement.findAll({
        where: getPartnerSettlementWhere(partnerRole, userId),
        order: [['createdAt', 'DESC']],
      }).catch(() => []),
      Station.findAll({ where: stationWhere, attributes: ['id', 'name', 'city'] }).catch(() => []),
    ]);

    const stationKeys = [...new Set(settlements.map((s: any) => String(s.stationId || '')).filter(Boolean))];
    const stList =
      stationKeys.length > 0
        ? await Station.findAll({
            where: { [Op.or]: [{ id: { [Op.in]: stationKeys } }, { name: { [Op.in]: stationKeys } }] },
            attributes: ['id', 'name'],
          }).catch(() => [])
        : [];
    const stNameMap = new Map<string, string>();
    stations.forEach((st: any) => {
      if (st?.id) stNameMap.set(String(st.id).toLowerCase(), st.name || String(st.id));
      if (st?.name) stNameMap.set(String(st.name).toLowerCase(), st.name);
    });
    stList.forEach((st: any) => {
      if (st?.id) stNameMap.set(String(st.id).toLowerCase(), st.name || String(st.id));
      if (st?.name) stNameMap.set(String(st.name).toLowerCase(), st.name);
    });

    const bankDetails = normalizeUserBankDetails(user);
    const enriched = settlements.map((s: any) => {
      const plain = typeof s.toJSON === 'function' ? s.toJSON() : { ...s };
      const sid = String(plain.stationId || '').trim();
      return {
        ...plain,
        partnerRole,
        settlementType: plain.settlementType || partnerRole,
        payoutMethod: 'BANK_TRANSFER',
        stationName: (sid && stNameMap.get(sid.toLowerCase())) || plain.stationName || sid || 'All Assigned Stations',
        rawStatus: plain.status,
        status: normalizePartnerStatus(plain.status),
        amount: roundCurrency(plain.amount ?? plain.netPayable ?? 0),
        netPayable: roundCurrency(plain.netPayable ?? plain.amount ?? 0),
        taxDeduction: roundCurrency(plain.taxDeduction ?? 0),
        payoutGatewayFee: roundCurrency(plain.payoutGatewayFee ?? 0),
        payoutGatewayFeeGst: roundCurrency(plain.payoutGatewayFeeGst ?? 0),
        payoutGatewayFeeTotal: roundCurrency(plain.payoutGatewayFeeTotal ?? ((Number(plain.payoutGatewayFee) || 0) + (Number(plain.payoutGatewayFeeGst) || 0))),
        grossRevenue: roundCurrency(plain.grossRevenue ?? plain.netPayable ?? plain.amount ?? 0),
        bankDetails,
        destinationBank: bankDetails,
      };
    });

    return {
      userId,
      role: partnerRole,
      holdDays: balance.holdDays,
      cutoffDate: balance.cutoffDate.toISOString(),
      nextSettlementCycle: balance.nextCronLabel,
      summary: {
        availableBalance: balance.availableBalance,
        onHoldBalance: balance.onHoldBalance,
        pendingSettlementAmount: balance.pendingSettlementsSum,
        totalPaidToBank: balance.paidSettlementsSum,
        totalEarned: balance.totalEarned,
        clearedEarned: balance.clearedEarned,
        taxDeductionOnAvailable: balance.taxDeductionOnAvailable,
        payoutFeeConfig: balance.payoutFeeConfig,
        estimatedPayuPayoutFee: balance.estimatedPayuPayoutFee,
        totalSettlements: enriched.length,
        bankDetails,
        destinationBank: bankDetails,
        bankConfigured: bankDetails.isConfigured,
      },
      sessionStats: balance.sessionStats,
      stations: stations.map((s: any) => ({ id: String(s.id), name: s.name || String(s.id), city: s.city || '' })),
      settlements: enriched,
    };
  };

  const handlePartnerSettlementRequest = async (
    request: FastifyRequest,
    reply: FastifyReply,
    forcedRole?: PartnerSettlementRole
  ) => {
    try {
      await ensureSettlementColumns();
      const data = (request.body || {}) as any;
      const { user, partnerRole, userId } = await resolveVerifiedPartner(request, forcedRole);

      const rawMethod = String(data.payoutMethod || data.settlementType || '').trim().toLowerCase();
      if (rawMethod === 'wallet' || rawMethod === 'wallet_transfer') {
        return reply.code(400).send({ message: 'Wallet Credit is disabled. Only Bank Transfer settlements are supported.' });
      }

      const bank = normalizeUserBankDetails(user);
      if (!bank.isConfigured) {
        return reply.code(400).send({
          message: 'Please configure your bank account details (Bank Name, Account Number, and IFSC) in Settings before requesting a settlement.',
        });
      }

      const requestedAmt = roundCurrency(Number(data.amount) || 0);
      if (!Number.isFinite(requestedAmt) || requestedAmt <= 0) {
        return reply.code(400).send({ message: 'Settlement amount must be greater than ₹0.' });
      }

      const executeRequest = async (transaction: any) => {
        if (transaction && User.sequelize) {
          await User.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE }).catch(() => null);
        }

        const bal = await computePartnerSettlementBalance(partnerRole, userId, { transaction });
        if (requestedAmt > bal.availableBalance) {
          const err: any = new Error(
            `Requested amount (₹${requestedAmt.toFixed(2)}) exceeds your cleared >7-day available balance (₹${bal.availableBalance.toFixed(2)}). Earnings from the last 7 days (₹${bal.onHoldBalance.toFixed(2)}) remain on hold until the 7-day window completes.`
          );
          err.statusCode = 400;
          throw err;
        }

        const stationWhere =
          partnerRole === 'LAND_OWNER'
            ? { landOwnerId: userId }
            : partnerRole === 'ADMIN'
              ? { adminId: userId }
              : { ownerId: userId };
        const myStations = await Station.findAll({ where: stationWhere, transaction }).catch(() => []);
        const reqStKey = String(data.stationId || '').trim().toLowerCase();
        const matchedStation = reqStKey
          ? myStations.find((s: any) => String(s.id).toLowerCase() === reqStKey || String(s.name).toLowerCase() === reqStKey)
          : null;
        const resolvedStationId = matchedStation
          ? String(matchedStation.id)
          : myStations[0]?.id
            ? String(myStations[0].id)
            : bal.primaryStationId || 'PLATFORM';

        const prefix = partnerRole === 'LAND_OWNER' ? 'LND' : partnerRole === 'ADMIN' ? 'ADM' : 'SET';
        const randomId = `${prefix}-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
        const periodValue =
          data.fromDate && data.toDate
            ? `${data.fromDate} to ${data.toDate}`
            : data.period ||
              `Cleared up to ${bal.cutoffDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}`;

        const feePreview = calculateSettlementPayoutFees(requestedAmt, {
          role: partnerRole,
          mode: 'payu',
          feeConfig: bal.payoutFeeConfig,
        });
        const provisionalNetAfterTds = feePreview.afterTds;

        const settlement = await Settlement.create(
          {
            id: randomId,
            ownerId: userId,
            landOwnerId: partnerRole === 'LAND_OWNER' ? userId : null,
            adminId: partnerRole === 'ADMIN' ? userId : null,
            stationId: resolvedStationId,
            tenantId: user?.tenantId ? String(user.tenantId) : '1',
            amount: provisionalNetAfterTds,
            period: periodValue,
            periodEnd: bal.cutoffDate,
            payoutMethod: 'BANK_TRANSFER',
            grossRevenue: requestedAmt,
            platformCommission: 0,
            taxDeduction: feePreview.tdsDeduction,
            payoutGatewayFee: 0,
            payoutGatewayFeeGst: 0,
            payoutGatewayFeeTotal: 0,
            netPayable: provisionalNetAfterTds,
            commissionRate: `${partnerRole} Manual Request`,
            settlementType: partnerRole,
            status: 'Pending',
            issueRaised: false,
            notes: data.notes ? String(data.notes) : 'Bank transfer request submitted to Super Admin',
          } as any,
          { transaction }
        );

        return {
          settlement,
          estimatedPayuFee: feePreview,
          remainingBalance: Math.max(0, roundCurrency(bal.availableBalance - requestedAmt)),
        };
      };

      const result = Settlement.sequelize
        ? await Settlement.sequelize.transaction(executeRequest)
        : await executeRequest(null);

      return reply.send({
        success: true,
        message: 'Bank transfer settlement request submitted to Super Admin.',
        settlement: result.settlement,
        availableBalance: result.remainingBalance,
      });
    } catch (error: any) {
      if (error?.statusCode === 400 || error?.statusCode === 401 || error?.statusCode === 403) {
        return reply.code(error.statusCode).send({ message: error.message });
      }
      server.log.error(error);
      return reply.code(500).send({ message: 'Failed to submit settlement request. Please try again.' });
    }
  };

  const handlePartnerRaiseIssue = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    const { description } = (request.body || {}) as any;
    try {
      const { user } = await resolveVerifiedPartner(request);
      if (!description || !String(description).trim()) {
        return reply.code(400).send({ message: 'Issue description is required.' });
      }
      const settlement: any = await Settlement.findByPk(id);
      if (!settlement) {
        return reply.code(404).send({ message: 'Settlement not found.' });
      }
      const userId = String(user.id);
      const isOwner =
        String(settlement.ownerId || '') === userId ||
        String(settlement.landOwnerId || '') === userId ||
        String(settlement.adminId || '') === userId;
      if (!isOwner) {
        return reply.code(403).send({ message: 'Forbidden: cannot raise issue on another partner settlement.' });
      }

      settlement.issueRaised = true;
      settlement.issueDescription = String(description).trim();
      await settlement.save();

      await SupportTicket.create({
        id: `SET-TK-${Date.now()}`,
        userId,
        subject: `Dispute on Settlement #${id}`,
        category: 'Settlement Issue',
        priority: 'high',
        stationId: settlement.stationId,
        description: `Dispute raised on settlement ${id}: ${String(description).trim()}`,
        status: 'open',
      }).catch(() => null);

      return reply.send({
        success: true,
        message: 'Issue raised successfully and support ticket created.',
        settlement,
      });
    } catch (error: any) {
      if (error?.statusCode === 401 || error?.statusCode === 403) {
        return reply.code(error.statusCode).send({ message: error.message });
      }
      server.log.error(error);
      return reply.code(500).send({ message: 'Failed to raise settlement issue.' });
    }
  };

  // Unified endpoints for Station Owner, Admin & Land Owner
  server.get('/api/settlements/my', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { user, partnerRole } = await resolveVerifiedPartner(request);
      const payload = await fetchPartnerSettlementPayload(user, partnerRole);
      return reply.send(payload);
    } catch (error: any) {
      if (error?.statusCode === 401 || error?.statusCode === 403) {
        return reply.code(error.statusCode).send({ message: error.message });
      }
      server.log.error(error);
      return reply.code(500).send({ message: 'Failed to load partner settlements.' });
    }
  });

  server.post('/api/settlements/request', async (request: FastifyRequest, reply: FastifyReply) => {
    return handlePartnerSettlementRequest(request, reply);
  });

  server.post('/api/settlements/:id/raise-issue', async (request: FastifyRequest, reply: FastifyReply) => {
    return handlePartnerRaiseIssue(request, reply);
  });

  server.get('/api/settlements/bank', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { user } = await resolveVerifiedPartner(request);
      return reply.send({ success: true, bank: normalizeUserBankDetails(user) });
    } catch (error: any) {
      if (error?.statusCode === 401 || error?.statusCode === 403) {
        return reply.code(error.statusCode).send({ message: error.message });
      }
      server.log.error(error);
      return reply.code(500).send({ message: 'Failed to load bank details.' });
    }
  });

  server.put('/api/settlements/bank', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { user } = await resolveVerifiedPartner(request);
      const body = (request.body || {}) as any;
      const accountHolder = String(body.accountHolder || body.accountHolderName || '').trim();
      const bankName = String(body.bankName || '').trim();
      const accountNumber = String(body.accountNumber || '').replace(/\s+/g, '');
      const ifsc = String(body.ifsc || body.ifscCode || '').trim().toUpperCase();

      if (!accountHolder || accountHolder.length < 2) {
        return reply.code(400).send({ message: 'Valid Account Holder Name is required.' });
      }
      if (!bankName || bankName.length < 2) {
        return reply.code(400).send({ message: 'Valid Bank Name is required.' });
      }
      if (!/^\d{9,18}$/.test(accountNumber)) {
        return reply.code(400).send({ message: 'Bank Account Number must be 9 to 18 digits.' });
      }
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
        return reply.code(400).send({ message: 'Invalid IFSC code format (e.g., SBIN0001234).' });
      }

      await user.update({
        accountHolder,
        bankName,
        accountNumber,
        ifsc,
      } as any);

      return reply.send({
        success: true,
        message: 'Payout bank account updated successfully.',
        bank: normalizeUserBankDetails(user),
      });
    } catch (error: any) {
      if (error?.statusCode === 401 || error?.statusCode === 403) {
        return reply.code(error.statusCode).send({ message: error.message });
      }
      server.log.error(error);
      return reply.code(500).send({ message: 'Failed to update bank details.' });
    }
  });

  // Backwards-compatible Station Owner routes
  server.get('/api/station-owner/settlements', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { user, partnerRole } = await resolveVerifiedPartner(request);
      const payload = await fetchPartnerSettlementPayload(user, partnerRole);
      return reply.send(payload.settlements);
    } catch (error: any) {
      if (error?.statusCode === 401 || error?.statusCode === 403) {
        return reply.code(error.statusCode).send({ message: error.message });
      }
      server.log.error(error);
      return reply.code(500).send({ message: 'Failed to load settlements.' });
    }
  });

  server.get('/api/station-owner/settlements/:id', async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    try {
      const { user } = await resolveVerifiedPartner(request);
      const settlement: any = await Settlement.findByPk(id);
      if (!settlement) {
        return reply.code(404).send({ message: 'Settlement not found.' });
      }
      const userId = String(user.id);
      const isOwner =
        String(settlement.ownerId || '') === userId ||
        String(settlement.landOwnerId || '') === userId ||
        String(settlement.adminId || '') === userId;
      if (!isOwner) {
        return reply.code(403).send({ message: 'Forbidden: settlement belongs to another partner.' });
      }
      return reply.send(settlement);
    } catch (error: any) {
      if (error?.statusCode === 401 || error?.statusCode === 403) {
        return reply.code(error.statusCode).send({ message: error.message });
      }
      server.log.error(error);
      return reply.code(500).send({ message: 'Failed to load settlement details.' });
    }
  });

  server.post('/api/station-owner/settlements/:id/raise-issue', async (request: FastifyRequest, reply: FastifyReply) => {
    return handlePartnerRaiseIssue(request, reply);
  });

  server.post('/api/station-owner/settlements/request', async (request: FastifyRequest, reply: FastifyReply) => {
    return handlePartnerSettlementRequest(request, reply);
  });

  // 10. Reports & Analytics
  server.get('/api/station-owner/reports/generate', async (request: FastifyRequest, reply: FastifyReply) => {
    const { type, range, stationId, startDate: customStart, endDate: customEnd } = request.query as any;

    try {
      const user = await getStationOwner(request);
      const ownerId = user?.id || null;
      const userRole = String(user?.role || '').toUpperCase();
      const isSuperAdmin = userRole === 'SUPER_ADMIN' || userRole === 'SUPERADMIN' || userRole === 'SUPER_ADMINISTRATOR';
      const isAdmin = userRole === 'ADMIN' || userRole === 'ADMINISTRATOR' || userRole === 'STATION_OWNER_ADMIN';

      const now = new Date();
      let startDate = new Date();
      let endDate = new Date();

      startDate.setHours(0, 0, 0, 0);
      endDate.setHours(23, 59, 59, 999);

      // Real tenant-configured commission rate, same lookup dashboard stats
      // uses — the Reports page's Commission column must agree with the
      // dashboard, not silently assume a flat 10%.
      const reportTenant = await Tenant.findOne().catch(() => null);
      const saRateDef = reportTenant?.superAdminCommissionRate != null ? Number(reportTenant.superAdminCommissionRate) : 10;
      const admRateDef = reportTenant?.adminCommissionRate != null ? Number(reportTenant.adminCommissionRate) : 5;
      const gwRateDef = reportTenant?.gatewayCommissionRate != null ? Number(reportTenant.gatewayCommissionRate) : 2;
      const commGstDef = reportTenant?.commissionGstRate != null ? Number(reportTenant.commissionGstRate) : 18;
      const dynamicOwnerShare = Math.max(0, 100 - (saRateDef + admRateDef + gwRateDef) * (1 + commGstDef / 100));

      const reportRawCommRate = reportTenant?.ownerShareRate != null ? Number(reportTenant.ownerShareRate) : dynamicOwnerShare;
      const reportCommissionFactor = (isNaN(reportRawCommRate) || reportRawCommRate <= 0) ? (dynamicOwnerShare / 100) : (reportRawCommRate / 100);

      const activeGovtRateObj = await GovernmentEnergyRate?.findOne?.({ where: { status: 'Active' } }).catch(() => null);
      const activeGovtRateVal = activeGovtRateObj?.ratePerKwh != null ? Number(activeGovtRateObj.ratePerKwh) : 5.00;

      if (customStart && customEnd) {
        startDate = new Date(customStart);
        startDate.setHours(0, 0, 0, 0);
        endDate = new Date(customEnd);
        endDate.setHours(23, 59, 59, 999);
      } else if (range === 'Today' || range === 'today') {
        startDate = new Date();
        startDate.setHours(0, 0, 0, 0);
        endDate = new Date();
        endDate.setHours(23, 59, 59, 999);
      } else if (range === 'Yesterday' || range === 'yesterday') {
        startDate = new Date();
        startDate.setDate(now.getDate() - 1);
        startDate.setHours(0, 0, 0, 0);
        endDate = new Date();
        endDate.setDate(now.getDate() - 1);
        endDate.setHours(23, 59, 59, 999);
      } else if (range === 'Last 7 days' || range === '7D' || range === '7days') {
        startDate = new Date();
        startDate.setDate(now.getDate() - 6);
        startDate.setHours(0, 0, 0, 0);
      } else if (range === '15D' || range === '15days') {
        startDate = new Date();
        startDate.setDate(now.getDate() - 14);
        startDate.setHours(0, 0, 0, 0);
      } else if (range === 'Last 30 days' || range === '30D' || range === '30days' || range === '1 Month' || range === 'Last 1 Month') {
        startDate = new Date();
        startDate.setDate(now.getDate() - 29);
        startDate.setHours(0, 0, 0, 0);
      } else if (range === '90D' || range === '3 Months') {
        startDate = new Date();
        startDate.setDate(now.getDate() - 89);
        startDate.setHours(0, 0, 0, 0);
      } else if (range === '6M' || range === '6 Months' || range === '6months') {
        startDate = new Date();
        startDate.setDate(now.getDate() - 180);
        startDate.setHours(0, 0, 0, 0);
      } else if (range === '1Y' || range === '1 Year' || range === '1year') {
        startDate = new Date();
        startDate.setDate(now.getDate() - 365);
        startDate.setHours(0, 0, 0, 0);
      } else if (range === 'This Month') {
        startDate = new Date(now.getFullYear(), now.getMonth(), 1);
        startDate.setHours(0, 0, 0, 0);
      } else if (range === 'Last Month') {
        startDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        startDate.setHours(0, 0, 0, 0);
        endDate = new Date(now.getFullYear(), now.getMonth(), 0);
        endDate.setHours(23, 59, 59, 999);
      } else {
        startDate = new Date();
        startDate.setDate(now.getDate() - 29);
        startDate.setHours(0, 0, 0, 0);
      }

      // Calculate scoped stations and owners
      const adminKeys = [String(user?.id || ''), String(user?.email || ''), String(user?.userCode || '')].filter(Boolean);
      let assignedOwnerIds: string[] = [];
      let assignedStationIds: string[] = [];

      if (isAdmin && !isSuperAdmin) {
        const assignedOwners = await User.findAll({
          where: {
            [Op.or]: [
              { assignedAdminId: { [Op.in]: adminKeys } },
              { adminId: { [Op.in]: adminKeys } }
            ]
          },
          attributes: ['id']
        }).catch(() => []);
        assignedOwnerIds = assignedOwners.map((o: any) => String(o.id));

        const stationWhere: any = assignedOwnerIds.length > 0
          ? { [Op.or]: [{ ownerId: { [Op.in]: assignedOwnerIds } }, { adminId: { [Op.in]: adminKeys } }] }
          : { adminId: { [Op.in]: adminKeys } };

        const assignedStations = await Station.findAll({
          where: stationWhere,
          attributes: ['id', 'name']
        }).catch(() => []);
        assignedStationIds = assignedStations.map((s: any) => String(s.id));
      } else if (!isAdmin && !isSuperAdmin && ownerId) {
        assignedOwnerIds = [String(ownerId)];
        const myStations = await Station.findAll({ where: { ownerId } });
        assignedStationIds = myStations.map((s: any) => String(s.id));
      } else if (isSuperAdmin) {
        const allSt = await Station.findAll({ attributes: ['id', 'name'] });
        assignedStationIds = allSt.map((s: any) => String(s.id));
      }

      let myStations = assignedStationIds.length > 0
        ? await Station.findAll({ where: { id: { [Op.in]: assignedStationIds } } })
        : (isSuperAdmin ? await Station.findAll() : []);
      const availableStations = myStations
        .map((s: any) => ({ id: String(s.id), name: s.name || String(s.id) }))
        .sort((a: any, b: any) => a.name.localeCompare(b.name));
      let myStationNames = myStations.map((s: any) => s.name);
      let myStationIds = myStations.map((s: any) => String(s.id));

      const isStationFiltered = Boolean(stationId && stationId !== 'All stations' && stationId !== 'all');
      if (isStationFiltered) {
        myStations = myStations.filter((s: any) =>
          String(s.id).toLowerCase() === String(stationId).toLowerCase() ||
          String(s.name).toLowerCase() === String(stationId).toLowerCase()
        );
        if (myStations.length === 0) {
          const directSt = await Station.findOne({
            where: {
              [Op.or]: [
                { id: stationId },
                { name: stationId }
              ]
            }
          });
          if (directSt) {
            myStations = [directSt];
          }
        }
        myStationNames = myStations.map((s: any) => s.name);
        myStationIds = myStations.map((s: any) => String(s.id));
        if (myStationIds.length === 0) {
          myStationIds = [String(stationId)];
        }
      }

      const allChargers = await Charger.findAll({ order: [['createdAt', 'DESC']] });
      const ownerChargers = (!isSuperAdmin || isStationFiltered)
        ? allChargers.filter((c: any) =>
          myStationIds.some(sid => String(c.stationId).toLowerCase() === sid.toLowerCase()) ||
          myStationNames.some(sname => String(c.stationId).toLowerCase() === sname.toLowerCase()) ||
          (c.stationName && (myStationNames.some(sname => String(c.stationName).toLowerCase() === sname.toLowerCase()) || myStationIds.some(sid => String(c.stationName).toLowerCase() === sid.toLowerCase())))
        )
        : allChargers;
      const ownerChargerIds = ownerChargers.map((c: any) => String(c.id)).filter(Boolean);
      const ownerChargerOcppIds = ownerChargers.map((c: any) => String(c.ocppId)).filter(Boolean);

      const stationMatchArr = [...new Set([...myStationIds, ...myStationNames, (isStationFiltered ? String(stationId) : '')])].filter(Boolean);
      const orConditions: any[] = [];
      if (isStationFiltered) {
        if (stationMatchArr.length > 0) orConditions.push({ stationId: { [Op.in]: stationMatchArr } });
        if (ownerChargerIds.length > 0) orConditions.push({ chargerId: { [Op.in]: ownerChargerIds } });
        if (ownerChargerOcppIds.length > 0) orConditions.push({ chargerId: { [Op.in]: ownerChargerOcppIds } });
      } else if (!isSuperAdmin) {
        if (assignedOwnerIds.length > 0) orConditions.push({ ownerId: { [Op.in]: assignedOwnerIds } });
        if (stationMatchArr.length > 0) orConditions.push({ stationId: { [Op.in]: stationMatchArr } });
        if (ownerChargerIds.length > 0) orConditions.push({ chargerId: { [Op.in]: ownerChargerIds } });
        if (ownerChargerOcppIds.length > 0) orConditions.push({ chargerId: { [Op.in]: ownerChargerOcppIds } });
      }

      const dateFilter = { [Op.gte]: startDate, [Op.lte]: endDate };
      let reportData: any[] = [];
      let summary = { totalRecords: 0, grossSum: 0 };

      const bookingWhere: any = {
        createdAt: dateFilter,
        ...(orConditions.length > 0 ? { [Op.or]: orConditions } : (isSuperAdmin && !isStationFiltered ? {} : { stationId: '__none__' }))
      };

      const getBookingCode = (bObj: any) => {
        if (bObj.bookingCode && bObj.bookingCode !== '--' && !bObj.bookingCode.includes('undefined')) {
          return bObj.bookingCode;
        }
        const idStr = String(bObj.id || '');
        if (idStr.startsWith('BK-') || idStr.startsWith('EV-')) return idStr;
        let hashNum = 0;
        for (let i = 0; i < idStr.length; i++) {
          hashNum = (hashNum * 31 + idStr.charCodeAt(i)) % 1000000;
        }
        const cleanCode = Math.abs(hashNum).toString().padStart(6, '0');
        return `BK-2026-${cleanCode}`;
      };

      const getSessionCode = (bObj: any) => {
        const idStr = String(bObj.id || '');
        if (idStr.startsWith('SES-')) return idStr;
        let hashNum = 0;
        for (let i = 0; i < idStr.length; i++) {
          hashNum = (hashNum * 31 + idStr.charCodeAt(i)) % 1000000;
        }
        const cleanCode = Math.abs(hashNum).toString().padStart(6, '0');
        return `SES-2026-${cleanCode}`;
      };

      const buildStationMap = async (stationKeys: any[]) => {
        const stMap = new Map<string, any>();
        myStations.forEach((s: any) => {
          if (s?.id) stMap.set(String(s.id).toLowerCase(), s);
          if (s?.name) stMap.set(String(s.name).toLowerCase(), s);
        });
        const missingKeys = [...new Set(stationKeys.map((k: any) => String(k || '').trim()).filter(Boolean))]
          .filter((k) => !stMap.has(k.toLowerCase()));
        if (missingKeys.length > 0) {
          const extraStations = await Station.findAll({
            where: {
              [Op.or]: [
                { id: { [Op.in]: missingKeys } },
                { name: { [Op.in]: missingKeys } }
              ]
            }
          }).catch(() => []);
          extraStations.forEach((s: any) => {
            if (s?.id) stMap.set(String(s.id).toLowerCase(), s);
            if (s?.name) stMap.set(String(s.name).toLowerCase(), s);
          });
        }
        return stMap;
      };

      const cancelledReportStatuses = new Set(['cancelled', 'failed', 'refunded', 'rejected']);

      switch (type) {
        case 'Revenue Report': {
          const bookings = await Booking.findAll({ where: bookingWhere, order: [['createdAt', 'DESC']] });
          const stMap = await buildStationMap(bookings.map((b: any) => b.stationId));

          reportData = bookings.map((b: any) => {
            const st = stMap.get(String(b.stationId || '').toLowerCase());
            const hasCustomComm = Boolean(st && (st.hasCustomCommission || st.isCustom));
            const hasCustomSFee = Boolean(st && st.hasCustomSessionFee);
            const hasCustomCFee = Boolean(st && st.hasCustomConvenienceFee);

            const saRate = hasCustomComm && st.customSuperAdminRate != null ? Number(st.customSuperAdminRate) : 10;
            const admRate = hasCustomComm && st.customAdminRate != null ? Number(st.customAdminRate) : (b.adminCommissionRate != null ? Number(b.adminCommissionRate) : 5);
            const gwRate = hasCustomComm && st.customGatewayRate != null ? Number(st.customGatewayRate) : 2;
            const commGst = 18;

            const saEff = saRate * (1 + commGst / 100);
            const admEff = admRate * (1 + commGst / 100);
            const gwEff = gwRate * (1 + commGst / 100);
            const customOwnerShare = Math.max(0, 100 - (saEff + admEff + gwEff));

            const finOpts: any = {
              govtEnergyRate: activeGovtRateVal,
              superAdminRate: saRate,
              adminShareRate: admRate,
              gatewayRate: gwRate,
              commissionGstRate: commGst,
              ownerShareRate: hasCustomComm ? customOwnerShare : (reportCommissionFactor * 100),
            };

            if (hasCustomSFee && st.customSessionFee != null) {
              finOpts.sessionFee = Number(st.customSessionFee);
              finOpts.sessionFeeType = st.customSessionFeeType || 'fixed';
            }
            if (hasCustomCFee && st.customConvenienceFee != null) {
              finOpts.convenienceFee = Number(st.customConvenienceFee);
              finOpts.convenienceFeeType = st.customConvenienceFeeType || 'fixed';
            }

            const f = calculateSessionFinancials(b, finOpts);
            const isCompleted = f.isCompleted;

            return {
              BookingID: getBookingCode(b),
              stationId: b.stationId,
              stationName: st ? (st.name || b.stationId) : b.stationId,
              createdAt: b.createdAt,
              Date: new Date(b.createdAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }),
              Time: new Date(b.createdAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }),
              ChargerID: b.chargerId || 'Unknown',
              Duration: isCompleted ? getBookingDurationLabel(b) : '--',
              Units: `${f.units.toFixed(2)} kWh`,
              UnitPrice: `₹${f.rate.toFixed(2)}`,
              TotalUnitPrice: `₹${f.energySubtotal.toFixed(2)}`,
              TotalFee: `₹${f.totalFee.toFixed(2)}`,
              TotalPrice: `₹${f.totalPrice.toFixed(2)}`,
              GST18: `₹${f.gst.toFixed(2)}`,
              Amount: `₹${f.grandTotal.toFixed(2)}`,
              Commission: `₹${f.commission.toFixed(2)}`,
              commission: f.commission,
              ownerCommission: f.commission,
              ownerCommissionAmount: f.commission,
              ownerCommissionRate: Number((hasCustomComm ? customOwnerShare : (reportCommissionFactor * 100)).toFixed(2)),
              adminCommissionAmount: Number(f.adminCommission.toFixed(2)),
              adminCommissionRate: Number(Number(admRate).toFixed(2)),
              superAdminCommissionAmount: Number(f.superAdminCommission.toFixed(2)),
              gatewayFeeAmount: Number(f.gatewayFee.toFixed(2)),
              sessionCharge: Number(f.sessionFee.toFixed(2)),
              convenienceFee: Number(f.convenienceFee.toFixed(2)),
              hasCustomSessionFee: hasCustomSFee,
              customSessionFee: st?.customSessionFee,
              hasCustomConvenienceFee: hasCustomCFee,
              customConvenienceFee: st?.customConvenienceFee,
              Status: b.status || 'Confirmed'
            };
          });
          summary.totalRecords = reportData.length;
          summary.grossSum = reportData.reduce((sum: number, r: any) => sum + (parseFloat(String(r.Amount || '0').replace(/[^0-9.-]/g, '')) || 0), 0);
          break;
        }
        case 'Booking Report': {
          const bookings = await Booking.findAll({ where: bookingWhere, order: [['createdAt', 'DESC']] });
          const userIds = [...new Set(bookings.map((b: any) => b.userId).filter(Boolean))];
          const users = userIds.length > 0 ? await User.findAll({ where: { id: { [Op.in]: userIds } } }) : [];
          const userMapObj = new Map(users.map((u: any) => [String(u.id), u.name || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email || String(u.id)]));
          const stMap = await buildStationMap(bookings.map((b: any) => b.stationId));

          reportData = bookings.map((b: any) => {
            const st = stMap.get(String(b.stationId || '').toLowerCase());
            const { grandTotal, commission } = computeBookingCharges(b, reportCommissionFactor, st);

            return {
              BookingID: getBookingCode(b),
              stationId: b.stationId,
              createdAt: b.createdAt,
              Date: new Date(b.createdAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }),
              Time: new Date(b.createdAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }),
              Customer: b.userId ? userMapObj.get(String(b.userId)) || b.userId : 'Guest',
              Station: st ? (st.name || b.stationId) : (b.stationId || 'Unknown'),
              ChargerID: b.chargerId || 'Unknown',
              Status: b.status || 'Confirmed',
              Amount: `₹${grandTotal.toFixed(2)}`,
              Commission: `₹${commission.toFixed(2)}`
            };
          });
          summary.totalRecords = reportData.length;
          summary.grossSum = reportData.reduce((sum: number, r: any) => {
            if (cancelledReportStatuses.has(String(r.Status || '').toLowerCase())) return sum;
            return sum + (parseFloat(String(r.Amount || '0').replace(/[^0-9.-]/g, '')) || 0);
          }, 0);
          break;
        }
        case 'Session Report': {
          // A cancelled booking never became a real charging session, so the
          // Session Report — a log of actual sessions — must not list it at
          // all (not even zeroed out).
          const sessions = (await Booking.findAll({ where: bookingWhere, order: [['createdAt', 'DESC']] }))
            .filter((s: any) => !cancelledReportStatuses.has(String(s.status || '').toLowerCase()));
          const stMap = await buildStationMap(sessions.map((s: any) => s.stationId));

          reportData = sessions.map((s: any) => {
            const st = stMap.get(String(s.stationId || '').toLowerCase());
            const { units, unitPrice, totalUnitPrice, totalFee, totalPrice, gst18, grandTotal, commission, adminCommission, superAdminCommission, gatewayFee } = computeBookingCharges(s, reportCommissionFactor, st);

            return {
              SessionID: getSessionCode(s),
              stationId: s.stationId,
              stationName: st ? (st.name || s.stationId) : s.stationId,
              createdAt: s.createdAt,
              Date: new Date(s.createdAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }),
              Time: new Date(s.createdAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }),
              Charger: s.chargerId || 'Unknown',
              Duration: getBookingDurationLabel(s),
              Units: `${units.toFixed(2)} kWh`,
              UnitPrice: `₹${unitPrice.toFixed(2)}`,
              TotalUnitPrice: `₹${totalUnitPrice.toFixed(2)}`,
              TotalFee: `₹${totalFee.toFixed(2)}`,
              TotalPrice: `₹${totalPrice.toFixed(2)}`,
              GST18: `₹${gst18.toFixed(2)}`,
              Amount: `₹${grandTotal.toFixed(2)}`,
              Commission: `₹${commission.toFixed(2)}`,
              commission: commission,
              ownerCommission: commission,
              ownerCommissionAmount: commission,
              ownerCommissionRate: st && (st.hasCustomCommission || st.isCustom) ? null : Number((reportCommissionFactor * 100).toFixed(2)),
              adminCommissionAmount: Number(Number(adminCommission).toFixed(2)),
              adminCommissionRate: Number(Number(st?.customAdminRate ?? 5).toFixed(2)),
              superAdminCommissionAmount: Number(Number(superAdminCommission).toFixed(2)),
              gatewayFeeAmount: Number(Number(gatewayFee).toFixed(2)),
              sessionCharge: Number(Number(s.sessionCharge || 0).toFixed(2)),
              convenienceFee: Number(Number(s.convenienceFee || 0).toFixed(2)),
              hasCustomSessionFee: st?.hasCustomSessionFee,
              customSessionFee: st?.customSessionFee,
              hasCustomConvenienceFee: st?.hasCustomConvenienceFee,
              customConvenienceFee: st?.customConvenienceFee,
              Status: s.status || 'Completed'
            };
          });
          summary.totalRecords = reportData.length;
          summary.grossSum = reportData.reduce((sum: number, r: any) => sum + (parseFloat(String(r.Amount || r.Cost || '0').replace(/[^0-9.-]/g, '')) || 0), 0);
          break;
        }
        case 'Customer Report': {
          const bookings = await Booking.findAll({ where: bookingWhere, order: [['createdAt', 'DESC']] });
          const userIds = [...new Set(bookings.map((b: any) => b.userId).filter(Boolean))];
          const users = userIds.length > 0 ? await User.findAll({ where: { id: { [Op.in]: userIds } } }) : [];
          const userNameMap = new Map(users.map((u: any) => [String(u.id), u.name || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email || String(u.id)]));
          const userEmailMap = new Map(users.map((u: any) => [String(u.id), u.email || 'N/A']));
          const userPhoneMap = new Map(users.map((u: any) => [String(u.id), u.phone || u.phoneNumber || u.mobile || 'N/A']));
          const stMap = await buildStationMap(bookings.map((b: any) => b.stationId));

          const chargingStartedStatuses = new Set(['completed', 'charging', 'active', 'ongoing', 'top-up', 'in_progress', 'started']);

          const userMap = new Map<string, any>();
          bookings.forEach((b: any) => {
            const uid = b.userId || 'Guest';
            const st = stMap.get(String(b.stationId || '').toLowerCase());
            const stationLabel = st ? (st.name || b.stationId) : (b.stationId || '');
            const hasChargingStarted = chargingStartedStatuses.has(String(b.status || '').toLowerCase());
            const charges = hasChargingStarted ? computeBookingCharges(b, reportCommissionFactor, st) : null;
            const units = charges ? charges.units : 0;
            const grandTotal = charges ? charges.grandTotal : 0;
            const commission = charges ? charges.commission : 0;
            const createdTs = b.createdAt ? new Date(b.createdAt).getTime() : 0;

            if (!userMap.has(uid)) {
              userMap.set(uid, { visits: 0, spent: 0, energy: 0, commission: 0, stations: new Set<string>(), lastVisitTs: 0 });
            }
            const curr = userMap.get(uid);
            curr.visits += 1;
            curr.spent += grandTotal;
            curr.energy += units;
            curr.commission += commission;
            if (stationLabel) curr.stations.add(String(stationLabel));
            if (!isNaN(createdTs) && createdTs > curr.lastVisitTs) curr.lastVisitTs = createdTs;
          });

          reportData = Array.from(userMap.entries())
            .sort(([, a], [, b]) => (b.lastVisitTs - a.lastVisitTs) || (b.spent - a.spent))
            .map(([uid, stats]) => ({
              id: uid,
              Customer: uid !== 'Guest' ? userNameMap.get(String(uid)) || uid : 'Guest EV Driver',
              CustomerEmail: uid !== 'Guest' ? userEmailMap.get(String(uid)) || 'N/A' : 'N/A',
              Phone: uid !== 'Guest' ? userPhoneMap.get(String(uid)) || 'N/A' : 'N/A',
              Stations: stats.stations.size > 0 ? Array.from(stats.stations).join(', ') : '--',
              TotalVisits: stats.visits,
              TotalEnergy: `${stats.energy.toFixed(2)} kWh`,
              TotalSpent: `₹${Number(stats.spent).toFixed(2)}`,
              Commission: `₹${Number(stats.commission).toFixed(2)}`,
              LastVisit: stats.lastVisitTs > 0 ? new Date(stats.lastVisitTs).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }) : '--',
              CustomerType: stats.visits > 3 ? 'Regular' : 'New'
            }));
          summary.totalRecords = reportData.length;
          summary.grossSum = reportData.reduce((sum: number, r: any) => sum + (parseFloat(String(r.TotalSpent || '0').replace(/[^0-9.-]/g, '')) || 0), 0);
          break;
        }
        case 'Charger Report': {
          const chargerBookings = (await Booking.findAll({ where: bookingWhere }))
            .filter((b: any) => !cancelledReportStatuses.has(String(b.status || '').toLowerCase()));
          const stMap = await buildStationMap([
            ...ownerChargers.map((c: any) => c.stationId || c.stationName),
            ...chargerBookings.map((b: any) => b.stationId)
          ]);
          const statsByCharger = new Map<string, { sessions: number; revenue: number; energy: number }>();

          chargerBookings.forEach((b: any) => {
            const cKey = String(b.chargerId || '').trim().toLowerCase();
            if (!cKey) return;
            const st = stMap.get(String(b.stationId || '').toLowerCase());
            const charges = computeBookingCharges(b, reportCommissionFactor, st);
            const prev = statsByCharger.get(cKey) || { sessions: 0, revenue: 0, energy: 0 };
            prev.sessions += 1;
            prev.revenue += Number(charges.grandTotal) || 0;
            prev.energy += Number(charges.units) || 0;
            statsByCharger.set(cKey, prev);
          });

          reportData = ownerChargers.map((c: any) => {
            const idKey = String(c.id || '').trim().toLowerCase();
            const ocppKey = String(c.ocppId || '').trim().toLowerCase();
            const matchedStats =
              (idKey && statsByCharger.get(idKey)) ||
              (ocppKey && ocppKey !== idKey && statsByCharger.get(ocppKey)) ||
              { sessions: 0, revenue: 0, energy: 0 };
            const cSt = stMap.get(String(c.stationId || '').toLowerCase()) || stMap.get(String(c.stationName || '').toLowerCase());

            return {
              ChargerID: c.id,
              Name: c.name || c.id,
              Station: cSt ? (cSt.name || c.stationId) : (c.stationName || c.stationId || 'Unknown'),
              Status: c.status || 'inactive',
              Type: c.type || 'AC',
              TotalSessions: matchedStats.sessions,
              TotalEnergy: `${matchedStats.energy.toFixed(2)} kWh`,
              Revenue: `₹${matchedStats.revenue.toFixed(2)}`
            };
          });
          summary.totalRecords = reportData.length;
          summary.grossSum = reportData.reduce((sum: number, r: any) => sum + (parseFloat(String(r.Revenue || '0').replace(/[^0-9.-]/g, '')) || 0), 0);
          break;
        }
        case 'Settlement Report': {
          const settlementWhere: any = { createdAt: dateFilter };
          if (!isSuperAdmin) {
            if (assignedOwnerIds.length > 0) {
              settlementWhere.ownerId = { [Op.in]: assignedOwnerIds };
            } else if (ownerId) {
              settlementWhere.ownerId = ownerId;
            } else {
              settlementWhere.ownerId = '__none__';
            }
          }
          const settlements = await Settlement.findAll({ where: settlementWhere, order: [['createdAt', 'DESC']] });
          reportData = settlements.map((s: any) => ({
            SettlementID: s.id,
            createdAt: s.createdAt,
            Date: new Date(s.createdAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }),
            Period: s.period || 'Unknown',
            GrossAmount: s.grossRevenue != null ? `₹${Number(s.grossRevenue).toFixed(2)}` : '₹0.00',
            NetAmount: s.netPayable != null ? `₹${Number(s.netPayable).toFixed(2)}` : '₹0.00',
            Status: s.status || 'Pending'
          }));
          summary.totalRecords = reportData.length;
          summary.grossSum = settlements.reduce((sum: number, s: any) => sum + (Number(s.grossRevenue) || 0), 0);
          break;
        }
        default: {
          reportData = [{ note: 'No data structure defined for this report type.' }];
        }
      }

      const report = {
        reportType: type,
        range: range,
        generatedAt: new Date().toISOString(),
        summary,
        stations: availableStations,
        data: reportData,
      };

      return reply.send(report);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: 'Failed to generate report. Please try again.' });
    }
  });

  // 11. Support Tickets
  server.post('/api/station-owner/support/ticket', {
    schema: <any>{
      tags: ['Station Owner Support'],
      summary: 'Create a support ticket',
      body: {
        type: 'object',
        properties: {
          ownerId: { type: 'string' },
          category: { type: 'string' },
          priority: { type: 'string' },
          stationId: { type: 'string' },
          description: { type: 'string' },
          attachmentUrl: { type: 'string' }
        }
      }
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const data = (request.body || {}) as any;
      const ownerId = data.ownerId || 'OWN_001';
      const subject = data.subject || (data.category ? `${data.category}: ${data.description?.substring(0, 45) || ''}` : data.description?.substring(0, 50)) || 'Support Request';

      let assignedAdminId: string | null = null;
      let ownerUser: any = null;
      let stationObj: any = null;

      try {
        ownerUser = await User.findOne({
          where: {
            [Op.or]: [
              { id: String(ownerId) },
              { email: String(ownerId) }
            ]
          }
        });
        if (ownerUser) {
          assignedAdminId = (ownerUser as any).assignedAdminId || (ownerUser as any).adminId || (ownerUser as any).parentAdminId || (ownerUser as any).createdBy || null;
        }
        if (data.stationId) {
          stationObj = await Station.findOne({
            where: {
              [Op.or]: [
                { id: String(data.stationId) },
                { name: String(data.stationId) }
              ]
            }
          });
          if (stationObj && !assignedAdminId) {
            assignedAdminId = (stationObj as any).adminId || null;
            if (!assignedAdminId && (stationObj as any).ownerId) {
              const stOwner = await User.findOne({
                where: {
                  [Op.or]: [
                    { id: String((stationObj as any).ownerId) },
                    { email: String((stationObj as any).ownerId) }
                  ]
                }
              });
              if (stOwner) {
                assignedAdminId = (stOwner as any).assignedAdminId || (stOwner as any).adminId || (stOwner as any).parentAdminId || (stOwner as any).createdBy || null;
              }
            }
          }
        }
      } catch (lookupErr) { }

      let adminKeys: string[] = [];
      let adminUser: any = null;
      if (assignedAdminId) {
        try {
          adminUser = await User.findOne({
            where: {
              [Op.or]: [
                { id: String(assignedAdminId) },
                { email: String(assignedAdminId) },
                { name: String(assignedAdminId) },
                { userCode: String(assignedAdminId) }
              ]
            }
          });
          if (adminUser) {
            adminKeys = [
              String(adminUser.id),
              String(adminUser.email || ''),
              String(adminUser.name || ''),
              String(adminUser.userCode || ''),
              String(assignedAdminId)
            ].filter(Boolean);
          } else {
            adminKeys = [String(assignedAdminId)];
          }
        } catch { }
      }

      if (SupportTicket.sequelize) {
        try {
          await SupportTicket.sequelize.query(`
            ALTER TABLE "SupportTickets" ALTER COLUMN "attachment" TYPE TEXT;
            ALTER TABLE "SupportTickets" ALTER COLUMN "description" TYPE TEXT;
            ALTER TABLE "SupportTickets" ALTER COLUMN "subject" TYPE TEXT;
          `);
        } catch (alterErr) { }
      }

      const ticket = await SupportTicket.create({
        id: `SO-TK-${Date.now()}`,
        userId: String(ownerId),
        subject: String(subject || 'Support Request'),
        category: data.category ? String(data.category) : 'Other',
        priority: (data.priority || 'medium').toLowerCase(),
        stationId: data.stationId ? String(data.stationId) : null,
        chargerId: data.chargerId ? String(data.chargerId) : null,
        description: data.description ? String(data.description) : '',
        attachment: data.attachmentUrl ? String(data.attachmentUrl) : null,
        status: 'open',
        assignedTo: adminUser?.name || adminUser?.email || assignedAdminId || 'Super Admin',
      });

      server.log.info(`[SupportTicket] Created ticket ${ticket.id} for owner ${ownerId}, assignedAdminId: ${assignedAdminId}`);

      const ownerDisplayName = ownerUser?.name || ownerUser?.fullName || ownerUser?.email || `Owner ${ownerId}`;
      const notifTitle = 'Station Owner Support Ticket';
      const notifMessage = `Station Owner (${ownerDisplayName}) raised ticket #${ticket.id}: ${subject}`;

      // ── 1. Create In-App EvNotification Records for Assigned Admin & Super Admins ──
      try {
        const notifTargets: string[] = [];
        if (adminUser?.id) notifTargets.push(String(adminUser.id));
        if (adminUser?.email && !notifTargets.includes(String(adminUser.email))) notifTargets.push(String(adminUser.email));
        if (assignedAdminId && !notifTargets.includes(String(assignedAdminId))) notifTargets.push(String(assignedAdminId));

        // Also fetch Super Admins to save in-app notification
        const superAdmins = await User.findAll({
          where: {
            role: { [Op.in]: ['SUPER_ADMIN', 'superadmin', 'Super Admin', 'super_admin', 'SUPERADMIN'] }
          }
        }).catch(() => []);

        superAdmins.forEach((sa: any) => {
          if (sa.id && !notifTargets.includes(String(sa.id))) notifTargets.push(String(sa.id));
        });

        // Insert EvNotification for each target
        await Promise.allSettled(notifTargets.map(async (targetUserId, idx) => {
          return EvNotification.create({
            id: `EV-NOTIF-SO-TK-${ticket.id}-${idx}`,
            userId: String(targetUserId),
            title: notifTitle,
            message: notifMessage,
            type: 'support_ticket',
            category: 'support',
            actionRef: ticket.id,
            isRead: false,
            createdAt: new Date(),
          } as any);
        }));
      } catch (inAppErr) {
        server.log.warn('[SupportTicket] Error creating EvNotification records:', inAppErr);
      }

      // ── 2. FCM Push Notification for Assigned Admin & Super Admins ──
      try {
        const pushUserIds: string[] = [];
        if (adminUser?.id && (adminUser as any).fcmToken) {
          pushUserIds.push(String(adminUser.id));
        }

        const superAdminsWithToken = await User.findAll({
          where: {
            role: { [Op.in]: ['SUPER_ADMIN', 'superadmin', 'Super Admin', 'super_admin', 'SUPERADMIN'] },
            fcmToken: { [Op.ne]: null }
          }
        }).catch(() => []);

        superAdminsWithToken.forEach((sa: any) => {
          if (sa.id && !pushUserIds.includes(String(sa.id))) {
            pushUserIds.push(String(sa.id));
          }
        });

        await Promise.allSettled(pushUserIds.map(uid => {
          return sendPushNotification(uid, {
            title: notifTitle,
            text: notifMessage,
            data: {
              type: 'SUPPORT_TICKET',
              ticketId: ticket.id,
              ownerId: String(ownerId),
              route: '/tickets'
            }
          });
        }));
      } catch (pushErr) {
        server.log.warn('[SupportTicket] Error sending push notification:', pushErr);
      }

      // ── 3. Real-Time Socket Event via liveSessionEmitter ──
      try {
        liveSessionEmitter.emit('new_notification', {
          id: `TCK-NOTIF-${ticket.id}`,
          title: notifTitle,
          message: notifMessage,
          desc: notifMessage,
          type: 'support_ticket',
          category: 'support',
          ticketId: ticket.id,
          ownerId: ownerId,
          ownerName: ownerDisplayName,
          stationId: data.stationId || stationObj?.id || null,
          stationName: stationObj?.name || null,
          adminId: adminUser?.id || assignedAdminId,
          adminEmail: adminUser?.email || null,
          adminName: adminUser?.name || null,
          adminKeys: adminKeys,
          createdAt: new Date(),
          route: '/tickets'
        });
      } catch (wsErr) {
        server.log.warn('[SupportTicket] Error emitting liveSessionEmitter notification:', wsErr);
      }

      return reply.send({
        message: 'Support ticket created successfully.',
        ticket,
        assignedAdminId,
      });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // Create a maintenance request
  server.post('/api/station-owner/maintenance/request', {
    schema: <any>{
      tags: ['Station Owner Maintenance'],
      summary: 'Request a maintenance service',
      body: {
        type: 'object',
        properties: {
          chargerId: { type: 'string' },
          maintenanceType: { type: 'string' },
          priority: { type: 'string' },
          issueCategory: { type: 'string' },
          preferredDate: { type: 'string' },
          description: { type: 'string' }
        },
        required: ['chargerId', 'maintenanceType', 'priority', 'issueCategory', 'description']
      }
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const data = (request.body || {}) as any;
      const ownerId = 'OWN_001';

      const maintenanceRequest = await StationOwnerMaintenanceRequest.create({
        ownerId,
        chargerId: data.chargerId,
        maintenanceType: data.maintenanceType,
        priority: data.priority,
        issueCategory: data.issueCategory,
        preferredDate: data.preferredDate,
        description: data.description,
        status: 'Pending'
      });

      // Also create an ApprovalRequest record so it shows up in Admin Request Center (Station Update tab)
      await ApprovalRequest.create({
        id: `REQ-${Math.floor(100000 + Math.random() * 900000)}`,
        title: `Maintenance Request — Charger ${data.chargerId}`,
        type: 'station_update',
        submittedBy: ownerId,
        status: 'Pending Review',
        submittedOn: new Date(),
        priority: data.priority,
        details: {
          maintenanceId: maintenanceRequest.id,
          ...data
        }
      });

      // Also create a SupportTicket record so it shows up in Admin Support Tickets
      await SupportTicket.create({
        id: `MAINT-TK-${Date.now()}`,
        userId: ownerId,
        category: 'Maintenance',
        priority: data.priority?.toLowerCase() || 'medium',
        stationId: data.chargerId,
        description: `Maintenance Request: ${data.description || data.maintenanceType}`,
        status: 'Open',
        subject: `Maintenance for Charger ${data.chargerId}`
      });

      // Update the charger status to 'Maintenance' or 'Faulty'
      const chargerToUpdate = await Charger.findOne({ where: { id: data.chargerId } });
      if (chargerToUpdate) {
        chargerToUpdate.status = 'Maintenance';
        await chargerToUpdate.save();
      }

      return reply.send({
        message: 'Maintenance request created successfully and forwarded to Admins.',
        maintenanceRequest,
      });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // List support tickets
  server.get('/api/station-owner/support/tickets', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const ownerId = (request.query as any).ownerId;
      const stationId = (request.query as any).stationId;
      const fetchMyTickets = (request.query as any).fetchMyTickets === 'true';
      const evUserTicketsOnly = (request.query as any).evUserTicketsOnly === 'true';
      let whereClause: any = {};

      if (fetchMyTickets && ownerId) {
        whereClause.userId = ownerId; // Owner's own tickets
      } else if (stationId) {
        whereClause.stationId = stationId;
        if (evUserTicketsOnly) {
          whereClause.id = { [Op.notLike]: 'SO-%' };
          if (ownerId) {
            whereClause.userId = { [Op.ne]: ownerId };
          }
        }
      } else if (ownerId) {
        // Get tickets for all stations owned by this owner
        const ownerStations = await Station.findAll({
          where: {
            [Op.or]: [
              { ownerId: ownerId },
              { adminId: ownerId }
            ]
          }
        });
        const stationIds = ownerStations.map(s => s.id);
        if (stationIds.length > 0) {
          whereClause.stationId = { [Op.in]: stationIds };
          if (evUserTicketsOnly) {
            whereClause.id = { [Op.notLike]: 'SO-%' };
            whereClause.userId = { [Op.ne]: ownerId };
          }
        } else {
          if (evUserTicketsOnly) {
            return reply.send([]);
          }
          whereClause.userId = ownerId;
        }
      } else {
        return reply.send([]);
      }

      if (evUserTicketsOnly) {
        whereClause.id = {
          [Op.and]: [
            ...(whereClause.id ? [whereClause.id] : []),
            { [Op.notLike]: 'SO-%' },
            { [Op.notLike]: 'TECH-%' }
          ]
        };
      }

      const tickets = await SupportTicket.findAll({
        where: whereClause,
        order: [['createdAt', 'DESC']]
      });

      // SupportTicket only stores userId/stationId — the "Customer Support"
      // list and its ticket-detail view need the real raiser's name/email and
      // the real station name, or every ticket renders as blank/placeholder
      // ("User #<uuid>", "Station #<uuid>") even though the ticket itself has
      // real data.
      const ticketUserIds = [...new Set(tickets.map((t: any) => t.userId).filter(Boolean))];
      const ticketStationIds = [...new Set(tickets.map((t: any) => t.stationId).filter(Boolean))];
      const [ticketUsers, ticketStations] = await Promise.all([
        ticketUserIds.length > 0 ? User.findAll({ where: { id: ticketUserIds } }).catch(() => []) : [],
        ticketStationIds.length > 0 ? Station.findAll({ where: { id: ticketStationIds } }).catch(() => []) : [],
      ]);
      const ticketUserMap = new Map((ticketUsers as any[]).map(u => [String(u.id), u]));
      const ticketStationMap = new Map((ticketStations as any[]).map(s => [String(s.id), s]));

      const enrichedTickets = tickets.map((t: any) => {
        const plain = t.toJSON ? t.toJSON() : t;
        const raiser = plain.userId ? ticketUserMap.get(String(plain.userId)) : null;
        const station = plain.stationId ? ticketStationMap.get(String(plain.stationId)) : null;
        return {
          ...plain,
          userName: raiser?.name || plain.userName || null,
          userEmail: raiser?.email || plain.contactEmail || plain.userEmail || null,
          userPhone: raiser?.mobile || raiser?.phone || plain.contactPhone || plain.userPhone || null,
          userRole: raiser?.role || plain.userRole || null,
          avatar: raiser?.avatar || raiser?.photo || plain.avatar || null,
          userAvatar: raiser?.avatar || raiser?.photo || plain.userAvatar || plain.avatar || null,
          stationName: station?.name || plain.stationName || null,
        };
      });

      return reply.send(enrichedTickets);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 12. Notifications
  server.get('/api/station-owner/notifications', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getStationOwner(request);
      const queryOwnerId = (request.query as any).ownerId;
      const ownerId = queryOwnerId || user?.id || null;

      if (!ownerId && !user) {
        return reply.send([]);
      }

      // Collect all candidate keys for owner matching
      let dbUser: any = null;
      if (ownerId) {
        dbUser = await User.findOne({
          where: { [Op.or]: [{ id: ownerId }, { email: ownerId }] }
        }).catch(() => null);
      }

      const ownerKeys = [
        ownerId ? String(ownerId) : null,
        user?.id ? String(user.id) : null,
        user?.email ? String(user.email) : null,
        (user as any)?.ownerId ? String((user as any).ownerId) : null,
        dbUser?.id ? String(dbUser.id) : null,
        (dbUser as any)?.ownerId ? String((dbUser as any).ownerId) : null,
        dbUser?.email ? String(dbUser.email) : null
      ].filter(Boolean) as string[];

      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

      // Auto-purge notifications older than 30 days from DB
      await EvNotification.destroy({
        where: {
          userId: { [Op.in]: ownerKeys },
          createdAt: { [Op.lt]: thirtyDaysAgo }
        } as any
      }).catch(() => null);

      // 1. Fetch DB notifications from EvNotification table (within 30 days)
      const dbNotifs = await EvNotification.findAll({
        where: {
          userId: { [Op.in]: ownerKeys },
          createdAt: { [Op.gte]: thirtyDaysAgo }
        } as any,
        order: [['createdAt', 'DESC']],
        limit: 25
      }).catch(() => []);

      const formattedDb = dbNotifs.map((n: any) => ({
        id: n.id,
        title: String(n.title || '').replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}⚡🆕✅🎉📅⏰]/gu, '').trim(),
        desc: String(n.message || n.title || '').replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}⚡🆕✅🎉📅⏰]/gu, '').trim(),
        type: n.type || 'general',
        time: n.createdAt ? new Date(n.createdAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : 'Just now',
        createdAt: n.createdAt || new Date().toISOString(),
        isRead: n.isRead || false
      }));

      // 2. Fetch owner's stations and chargers
      const ownerStations = await Station.findAll({ where: { ownerId } }).catch(() => []);
      const stationIds = ownerStations.map((s: any) => s.id);
      const stationNamesMap: Record<string, string> = {};
      ownerStations.forEach((s: any) => {
        stationNamesMap[String(s.id)] = s.name || `Station ${s.id}`;
      });

      // 3. Fetch recent bookings for this owner's stations ONLY (within 30 days)
      let recentBookings: any[] = [];
      if (stationIds.length > 0) {
        recentBookings = await Booking.findAll({
          where: {
            [Op.or]: [
              { ownerId },
              { stationId: { [Op.in]: stationIds } }
            ],
            createdAt: { [Op.gte]: thirtyDaysAgo }
          },
          order: [['createdAt', 'DESC']],
          limit: 10
        }).catch(() => []);
      } else {
        recentBookings = await Booking.findAll({
          where: {
            ownerId,
            createdAt: { [Op.gte]: thirtyDaysAgo }
          },
          order: [['createdAt', 'DESC']],
          limit: 10
        }).catch(() => []);
      }

      const bookingNotifs = recentBookings.map((b: any) => {
        const stName = stationNamesMap[String(b.stationId)] || `Station ${b.stationId || '1'}`;
        const isCharging = b.status === 'Charging' || b.status === 'In Use' || b.status === 'Active';
        const isCompleted = b.status === 'Completed' || b.status === 'Finished';
        const titleText = isCharging ? 'Charging Started' : isCompleted ? 'Charging Completed' : `New Booking ${b.bookingCode || 'BK-' + b.id}`;
        const descText = `${b.userName || b.customerName || 'Customer'} • ${stName} • ₹${b.amount || 0}`;

        return {
          id: `NOTIF-BK-${b.id}`,
          title: titleText,
          desc: descText,
          type: isCharging ? 'charging' : isCompleted ? 'completed' : 'booking',
          time: b.createdAt ? new Date(b.createdAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : 'Recently',
          createdAt: b.createdAt || new Date().toISOString(),
          isRead: false
        };
      });

      // 4. Charger Requests strictly scoped to owner (within 30 days)
      let recentChargerReqs: any[] = [];
      if (stationIds.length > 0) {
        recentChargerReqs = await StationOwnerChargerRequest.findAll({
          where: {
            [Op.or]: [
              { ownerId },
              { stationId: { [Op.in]: stationIds } }
            ],
            createdAt: { [Op.gte]: thirtyDaysAgo }
          },
          order: [['createdAt', 'DESC']],
          limit: 5
        }).catch(() => []);
      }

      const requestNotifs = recentChargerReqs.map((r: any) => ({
        id: `NOTIF-REQ-${r.id}`,
        title: `Charger Request ${r.status || 'Updated'}`,
        desc: `Request for ${r.chargerType || 'Charger'} at ${stationNamesMap[String(r.stationId)] || 'Station'} is ${r.status}`,
        type: 'system',
        time: r.createdAt ? new Date(r.createdAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : 'Today',
        createdAt: r.createdAt || new Date().toISOString(),
        isRead: false
      }));

      // 5. Chargers Status Notifications strictly scoped to owner's chargers (within 30 days)
      const chargersList = stationIds.length > 0 ? await Charger.findAll({
        where: {
          stationId: { [Op.in]: stationIds },
          updatedAt: { [Op.gte]: thirtyDaysAgo }
        }
      }).catch(() => []) : [];
      const chargerNotifs = chargersList.slice(0, 5).map((c: any) => ({
        id: `NOTIF-CHG-${c.id}`,
        title: `Station Status Alert`,
        desc: `Charger ${c.name || 'CHG-' + c.id} is now ${c.status || 'Online'}`,
        type: 'status',
        time: c.updatedAt ? new Date(c.updatedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : 'Today',
        createdAt: c.updatedAt || new Date().toISOString(),
        isRead: false
      }));

      const combined = [...formattedDb, ...bookingNotifs, ...requestNotifs, ...chargerNotifs]
        .filter((n: any) => {
          if (!n.createdAt) return true;
          const t = new Date(n.createdAt).getTime();
          return isNaN(t) || t >= thirtyDaysAgo.getTime();
        });

      // Deduplicate by ID
      const seen = new Set();
      const deduped = combined.filter(item => {
        if (!item.id || seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      });

      // Fetch User to apply notification preferences
      const ownerUser = user || dbUser || (ownerId ? await User.findOne({ where: { [Op.or]: [{ id: ownerId }, { email: ownerId }] } }).catch(() => null) : null);
      const bookingPref = ownerUser ? ownerUser.bookingEvents !== false : true;
      const chargingPref = ownerUser ? ownerUser.chargingEvents !== false : true;
      const settlementPref = ownerUser ? ownerUser.settlementUpdates !== false : true;
      const faultPref = ownerUser ? ownerUser.chargerFaults !== false : true;
      const reviewPref = ownerUser ? ownerUser.customerReviews !== false : true;

      const filtered = deduped.filter((n: any) => {
        const titleLower = String(n.title || '').toLowerCase();
        const descLower = String(n.desc || n.message || '').toLowerCase();
        const isBooking = n.type === 'booking' || String(n.id).startsWith('NOTIF-BK-') || String(n.id).startsWith('BOOK-') || titleLower.includes('booking') || descLower.includes('booked');
        if (isBooking) return bookingPref;

        const isCharging = ['charging', 'completed', 'session_started', 'session_stopped'].includes(n.type) ||
          String(n.id).startsWith('START-') ||
          String(n.id).startsWith('END-') ||
          String(n.id).startsWith('NOTIF-CHG-') ||
          String(n.id).startsWith('WS-') ||
          titleLower.includes('charging') ||
          descLower.includes('charging') ||
          descLower.includes('preparing') ||
          descLower.includes('available') ||
          titleLower.includes('station status');
        if (isCharging) return chargingPref;

        if (n.type === 'settlement') return settlementPref;
        if (n.type === 'status' || n.type === 'fault' || n.type === 'system') return faultPref;
        if (n.type === 'review') return reviewPref;
        return true;
      });

      filtered.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      return reply.send(filtered.slice(0, 15));
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // Mark all notifications as read
  server.post('/api/station-owner/notifications/read-all', {
    schema: <any>{
      tags: ['Station Owner Notifications'],
      summary: 'Mark all notifications as read',
      body: {
        type: 'object',
        properties: {
          ownerId: { type: 'string' }
        }
      }
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const ownerId = ((request.body || {}) as any).ownerId || 'OWN_001';
    try {
      await EvNotification.update(
        { isRead: true },
        { where: { userId: ownerId } }
      );
      return reply.send({ message: 'All notifications marked as read.' });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // Dismiss notification
  server.post('/api/station-owner/notifications/:id/dismiss', {
    schema: <any>{
      tags: ['Station Owner Notifications'],
      summary: 'Dismiss notification',
      params: { type: 'object', properties: { id: { type: 'string' } } }
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    try {
      const notification = await EvNotification.findByPk(id);
      if (!notification) {
        return reply.code(404).send({ message: 'Notification not found.' });
      }
      await notification.destroy();
      return reply.send({ message: 'Notification dismissed.' });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // ==========================================
  // PHASE 2: STATION OWNER ACTION APIS
  // ==========================================

  // ---- SETTINGS PROFILE ----
  async function getStationOwner(request: FastifyRequest): Promise<User | null> {
    let userId: string | null = null;
    let userEmail: string | null = null;
    const authHeader = request.headers['authorization'] || (request.headers['Authorization'] as string);
    if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
      const token = authHeader.substring(7).trim();
      try {
        let decoded: any = null;
        try {
          decoded = jwt.verify(token, JWT_SECRET);
        } catch (e1) {
          try {
            decoded = jwt.verify(token, 'citrineos-default-secret-key-change-me-in-production');
          } catch (e2) {
            try {
              decoded = jwt.verify(token, 'Mcurve@123');
            } catch (e3) {
              decoded = jwt.decode(token);
            }
          }
        }
        if (decoded) {
          if (decoded.sub) userId = decoded.sub;
          else if (decoded.id) userId = decoded.id;
          if (decoded.email) userEmail = decoded.email;
        }
      } catch (e) {
        // Ignore
      }
    }

    if (!userId && (request as any).user) {
      if ((request as any).user.id) userId = (request as any).user.id;
      else if ((request as any).user.sub) userId = (request as any).user.sub;
      if ((request as any).user.email) userEmail = (request as any).user.email;
    }

    // Try by userId first
    if (userId) {
      const user = await User.findByPk(userId).catch(() => null)
        || await (User as any).unscoped().findByPk(userId).catch(() => null);
      if (user) return user;
    }

    // Try by email from token
    if (userEmail) {
      const user = await User.findOne({ where: { email: userEmail } }).catch(() => null);
      if (user) return user;
    }

    // Fallback: known emails
    const byEmail = await User.findOne({ where: { email: 'stationowner@jakhar.com' } }).catch(() => null);
    if (byEmail) return byEmail;

    const byId = await User.findByPk('OWN_001').catch(() => null);
    if (byId) return byId;

    // Last resort: first user with STATION_OWNER role
    return await User.findOne({ where: { role: { [Op.in]: ['STATION_OWNER', 'Station Owner', 'station_owner', 'OWNER', 'Owner'] } } }).catch(() => null);
  }

  const getProfileHandler = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getStationOwner(request);
      if (!user) {
        return reply.code(404).send({ message: 'Station Owner not found.' });
      }

      const userStations = await Station.findAll({ where: { ownerId: user.id } }).catch(() => []);
      const firstStation = userStations.length > 0 ? userStations[0] : null;

      return reply.send({
        profile: {
          id: user.id,
          name: user.name || 'Station Owner',
          email: user.email || '',
          mobile: user.mobile || '',
          altPhone: user.altPhone || '',
          city: user.city || '',
          address: user.address || '',
          avatar: user.avatar ? getFullUrl(request, user.avatar) : '',
          is2FAEnabled: user.is2FAEnabled || false,
          role: user.role || 'STATION_OWNER',
          company: user.company || user.businessName || '',
          stationName: firstStation ? firstStation.name : 'N/A',
          stationId: firstStation ? firstStation.id : 'N/A',
          status: user.status || 'Active',
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
          lastLogin: user.updatedAt,
          loginAlerts: user.loginAlerts,
          sessionTimeout: user.sessionTimeout,
          activeSessions: [
            {
              id: 1,
              device: request.headers['user-agent']?.substring(0, 30) || 'Web Browser',
              location: 'Platform Network',
              time: new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }),
              date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
              status: 'Current Session',
              ip: request.headers['x-forwarded-for'] || request.socket.remoteAddress || request.ip || 'Unknown IP'
            }
          ],
          stats: {
            totalRevenue: await Booking.sum('amount').catch(() => 0) || 0,
            totalStations: userStations.length || await Station.count({ where: { ownerId: user.id } }).catch(() => 0) || 0,
            totalChargers: await Charger.count().catch(() => 0) || 0,
            openTickets: await SupportTicket.count({ where: { status: ['Open', 'In Progress'] } }).catch(() => 0) || 0
          }
        },
        business: {
          businessName: user.businessName || user.company || '',
          gstin: user.gstin || '',
          pan: (user.pan && !user.pan.includes('/') && !user.pan.includes('.')) ? user.pan.toUpperCase().trim() : '',
          registeredAddress: user.address || ''
        },
        bank: {
          accountHolder: user.accountHolder || '',
          bankName: user.bankName || '',
          accountNumber: user.accountNumber || '',
          ifsc: user.ifsc || ''
        },
        notifications: {
          bookingEvents: user.bookingEvents !== undefined && user.bookingEvents !== null ? Boolean(user.bookingEvents) : true,
          chargingEvents: user.chargingEvents !== undefined && user.chargingEvents !== null ? Boolean(user.chargingEvents) : true,
          settlementUpdates: user.settlementUpdates !== undefined && user.settlementUpdates !== null ? Boolean(user.settlementUpdates) : true,
          chargerFaults: user.chargerFaults !== undefined && user.chargerFaults !== null ? Boolean(user.chargerFaults) : true,
          customerReviews: user.customerReviews !== undefined && user.customerReviews !== null ? Boolean(user.customerReviews) : true
        }
      });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  };

  server.get('/api/station-owner/settings/profile', getProfileHandler);
  server.get('/api/station-owner/profile', getProfileHandler);

  server.put('/api/station-owner/settings/profile', {
    schema: <any>{ tags: ['Station Owner Settings'], summary: 'Update station owner profile' }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getStationOwner(request);
      if (!user) {
        return reply.code(404).send({ message: 'Station Owner not found.' });
      }

      const { section, data } = request.body as any;

      const oldEmail = user.email;

      let logType: string | null = null;
      let logActivity: string | null = null;
      let logDetails: string | null = null;
      let logIcon = 'Pencil';
      let logIconColor = 'bg-blue-50 text-blue-600';

      if (section === 'Profile' && data) {
        if (data.fullName !== undefined) user.name = data.fullName;
        if (data.name !== undefined) user.name = data.name;
        if (data.email !== undefined) user.email = data.email;
        if (data.mobile !== undefined) user.mobile = data.mobile;
        if (data.altPhone !== undefined) user.altPhone = data.altPhone;
        if (data.city !== undefined) user.city = data.city;
        if (data.address !== undefined) user.address = data.address;
        if (data.is2FAEnabled !== undefined) user.is2FAEnabled = Boolean(data.is2FAEnabled);
        if (data.phone !== undefined) user.mobile = data.phone;
        if (data.company !== undefined) user.company = data.company;
        if (data.avatar !== undefined) user.avatar = data.avatar;
        if (data.sessionTimeout !== undefined) user.sessionTimeout = data.sessionTimeout;

        if (data.email && data.email !== oldEmail) {
          logType = 'Email Change';
          logActivity = 'Email Changed';
          logDetails = 'Email address updated';
          logIcon = 'Mail';
        } else {
          logType = 'Profile Updates';
          logActivity = 'Profile Updated';
          logDetails = 'Account information updated';
        }
      } else if ((section === 'Business Details' || section === 'Business Information') && data) {
        if (data.businessName !== undefined) {
          user.businessName = data.businessName;
          user.company = data.businessName; // Sync with company
        }
        if (data.gstin !== undefined) user.gstin = data.gstin;
        const incomingPan = data.pan !== undefined ? data.pan : data.panNumber;
        if (incomingPan !== undefined) {
          const rawPan = String(incomingPan || '').toUpperCase().trim();
          if (!rawPan.includes('/') && !rawPan.includes('.')) {
            user.pan = rawPan;
          }
        }
        if (data.registeredAddress !== undefined) user.address = data.registeredAddress;
        logType = 'Profile Updates';
        logActivity = 'Profile Updated';
        logDetails = 'Business details updated';
      } else if ((section === 'Bank Account Details' || section === 'Bank Details') && data) {
        if (data.accountHolder !== undefined) user.accountHolder = data.accountHolder;
        if (data.bankName !== undefined) user.bankName = data.bankName;
        if (data.accountNumber !== undefined) user.accountNumber = data.accountNumber;
        if (data.ifsc !== undefined) user.ifsc = data.ifsc;
        logType = 'Profile Updates';
        logActivity = 'Profile Updated';
        logDetails = 'Bank account details updated';
      } else if (section === 'Notification Preferences' && data) {
        if (data.bookingEvents !== undefined) user.bookingEvents = data.bookingEvents;
        if (data.chargingEvents !== undefined) user.chargingEvents = data.chargingEvents;
        if (data.settlementUpdates !== undefined) user.settlementUpdates = data.settlementUpdates;
        if (data.chargerFaults !== undefined) user.chargerFaults = data.chargerFaults;
        if (data.customerReviews !== undefined) user.customerReviews = data.customerReviews;
      } else if (section === 'Security & 2FA' && data) {
        if (data.is2FAEnabled !== undefined) {
          user.is2FAEnabled = Boolean(data.is2FAEnabled);
          logType = '2FA Settings';
          logActivity = user.is2FAEnabled ? '2FA Enabled' : '2FA Disabled';
          logDetails = `Two-factor authentication ${user.is2FAEnabled ? 'enabled' : 'disabled'}`;
          logIcon = user.is2FAEnabled ? 'ShieldCheck' : 'ShieldOff';
          logIconColor = user.is2FAEnabled ? 'bg-emerald-50 text-[#1da039]' : 'bg-red-50 text-red-500';
        }
        if (data.loginAlerts !== undefined) user.loginAlerts = data.loginAlerts;
      } else if (data && data.is2FAEnabled !== undefined) {
        user.is2FAEnabled = Boolean(data.is2FAEnabled);
        logType = '2FA Settings';
        logActivity = user.is2FAEnabled ? '2FA Enabled' : '2FA Disabled';
        logDetails = `Two-factor authentication ${user.is2FAEnabled ? 'enabled' : 'disabled'}`;
        logIcon = user.is2FAEnabled ? 'ShieldCheck' : 'ShieldOff';
        logIconColor = user.is2FAEnabled ? 'bg-emerald-50 text-[#1da039]' : 'bg-red-50 text-red-500';
      }

      await user.save();

      if (logType && logActivity && logDetails) {
        try {
          await recordActivityLog(String(user.id), logType, logActivity, logDetails, request, logIcon, logIconColor);
        } catch (e) { }
      }
      const fullAvatar = user.avatar ? getFullUrl(request, user.avatar) : '';
      const userJson = (user as any).toJSON ? (user as any).toJSON() : { ...user };
      userJson.avatar = fullAvatar;
      return reply.send({ message: 'Profile updated successfully', profile: userJson, avatar: fullAvatar });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // ---- SESSION ACTIONS ----
  const handleStopSessionAction = async (id: string, body: any) => {
    markSessionStopped(id);

    const cleanId = id.startsWith('SES-') ? id.substring(4) : id;
    const booking = await Booking.findOne({
      where: {
        [Op.or]: [
          { id: id },
          { id: cleanId },
          { bookingCode: id },
          { bookingCode: cleanId }
        ]
      }
    }).catch(() => null);

    if (booking) {
      await booking.update({
        status: 'Stopped',
        isLive: false,
        endTime: new Date(),
        updatedAt: new Date()
      }).catch(() => null);
    }

    const payload = {
      id: id,
      sessionId: id,
      rawId: cleanId,
      bookingCode: booking?.bookingCode || id,
      status: 'Stopped',
      isLive: false,
      reason: body?.stopReason || 'Force Stopped by Station Owner',
      updatedAt: new Date().toISOString()
    };

    const io = (server as any).io;
    if (io) {
      try {
        io.emit('session_end', payload);
        io.emit('session_update', payload);
        io.of('/live-sessions').emit('session_end', payload);
        io.of('/live-sessions').emit('session_update', payload);
        if (io.of('/overview')) {
          io.of('/overview').emit('session_end', payload);
        }
      } catch (sErr) {
        server.log.error('Socket emit error on stop session:', sErr);
      }
    }

    try {
      const customerName = booking?.customerName || 'Customer';
      await EvNotification.create({
        userId: booking?.ownerId || 'OWN_001',
        title: 'Charging Session Stopped',
        message: `Charging session #${id} for ${customerName} was stopped.`,
        type: 'session_stopped'
      }).catch(() => null);
    } catch (nErr) {
      // ignore notification errors
    }

    return { message: `Session ${id} stopped successfully.`, status: 'Stopped', session: payload };
  };

  server.post('/api/station-owner/sessions/:id/stop', {
    schema: <any>{ tags: ['Station Owner Sessions'], params: { type: 'object', properties: { id: { type: 'string' } } } }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    const result = await handleStopSessionAction(id, request.body || {});
    return reply.send(result);
  });

  server.post('/api/station-owner/live-sessions/:id/stop', {
    schema: <any>{ tags: ['Station Owner Sessions'], params: { type: 'object', properties: { id: { type: 'string' } } } }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    const result = await handleStopSessionAction(id, request.body || {});
    return reply.send(result);
  });

  // ── Start Session (remote start from Station Owner Dashboard) ────────────────
  server.post('/api/station-owner/live-sessions/:id/start', {
    schema: <any>{ tags: ['Station Owner Sessions'], params: { type: 'object', properties: { id: { type: 'string' } } } }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    const body = request.body as any;

    try {
      const cleanId = id.startsWith('SES-') ? id.substring(4) : id;
      unmarkSessionStopped(id);
      unmarkSessionStopped(cleanId);

      // Find the booking and set it to active
      const booking = await Booking.findOne({
        where: {
          [Op.or]: [
            { id: id },
            { id: cleanId },
            { bookingCode: id },
            { bookingCode: cleanId }
          ]
        }
      }).catch(() => null);

      if (booking) {
        await booking.update({
          status: 'active',
          isLive: true,
          startTime: booking.startTime || new Date(),
          updatedAt: new Date()
        }).catch(() => null);
      }

      const payload = {
        id: id,
        sessionId: id,
        rawId: cleanId,
        bookingCode: booking?.bookingCode || id,
        chargerId: body?.chargerId || booking?.chargerId,
        connectorId: body?.connectorId || booking?.connectorId,
        status: 'Charging',
        isLive: true,
        startTime: new Date().toISOString(),
        customerName: booking?.customerName || 'Customer',
        updatedAt: new Date().toISOString()
      };

      // Emit to all socket namespaces so mobile app and dashboard pick it up
      const io = (server as any).io;
      if (io) {
        try {
          io.emit('session_start', payload);
          io.emit('session_update', payload);
          io.of('/live-sessions').emit('session_start', payload);
          io.of('/live-sessions').emit('session_update', payload);
          if (io.of('/overview')) {
            io.of('/overview').emit('session_start', payload);
          }
        } catch (sErr) {
          server.log.error('Socket emit error on start session:', sErr);
        }
      }

      // Create notification for station owner
      try {
        await EvNotification.create({
          userId: booking?.ownerId || 'OWN_001',
          title: 'Charging Session Started',
          message: `Charging session #${id} for ${booking?.customerName || 'Customer'} has been started remotely.`,
          type: 'session_started'
        }).catch(() => null);
      } catch (nErr) {
        // ignore notification errors
      }

      return reply.send({ message: `Session ${id} started successfully.`, status: 'Charging', session: payload });
    } catch (error: any) {
      server.log.error('Start session error:', error);
      return reply.code(500).send({ message: error.message || 'Failed to start session' });
    }
  });

  server.post('/api/station-owner/live-sessions/report-issue', {
    schema: <any>{ tags: ['Station Owner Sessions'] }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const body = request.body as any;
    const id = body.sessionId || body.id || 'Unknown';
    return reply.send({ message: `Issue reported for session ${id}.`, details: body });
  });

  // ==========================================
  // MARKETING OFFERS
  // ==========================================
  server.get('/api/station-owner/marketing/offers', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const offers = await Offer.findAll({ order: [['createdAt', 'DESC']] });
      return reply.send(offers);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  server.post('/api/station-owner/marketing/offers', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const body = (request.body || {}) as any;
      const id = body.id || `OFR-${Math.floor(1000 + Math.random() * 9000)}`;
      const offer = await Offer.create({ ...body, id, status: body.status || 'Active' });

      // Create notification for all EV drivers / users
      try {
        const { sendPushNotification } = await import('../util/firebase/sendPushNotification.js');
        const users = await User.findAll({ limit: 100 });
        for (const u of users) {
          await EvNotification.create({
            id: `NOTIF-OFR-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            userId: u.id,
            type: 'offer',
            title: `🎉 New Special Offer: ${offer.name || offer.code}`,
            message: `Use code ${offer.code || 'SPECIAL'} to get ${offer.discount || 'discount'} on your next charge!`,
            isRead: false,
          }).catch(() => null);

          if ((u as any).fcmToken) {
            sendPushNotification(u.id, {
              title: `🎉 New Special Offer: ${offer.name || offer.code}`,
              text: `Use code ${offer.code || 'SPECIAL'} to get ${offer.discount || 'discount'} on your next charge!`,
              data: {
                type: 'OFFER_PROMOTION',
                offerCode: String(offer.code || ''),
              }
            }).catch(() => null);
          }
        }
      } catch (nErr) {
        server.log.warn('Failed to create offer notifications:', nErr);
      }

      try {
        liveSessionEmitter.emit('offer_created', offer.toJSON ? offer.toJSON() : offer);
        liveSessionEmitter.emit('offer_notification', {
          title: `New Offer: ${offer.name || offer.code}`,
          message: `Get ${offer.discount || 'discount'} using code ${offer.code}`,
          offer
        });
      } catch (wsErr) { }

      return reply.send(offer);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  server.put('/api/station-owner/marketing/offers/:id', async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    try {
      const offer = await Offer.findByPk(id);
      if (!offer) return reply.code(404).send({ message: 'Offer not found' });
      await offer.update(request.body as any);
      return reply.send(offer);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  server.patch('/api/station-owner/marketing/offers/:id', async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    try {
      const offer = await Offer.findByPk(id);
      if (!offer) return reply.code(404).send({ message: 'Offer not found' });
      await offer.update(request.body as any);
      return reply.send(offer);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  server.delete('/api/station-owner/marketing/offers/:id', async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    try {
      const offer = await Offer.findByPk(id);
      if (!offer) return reply.code(404).send({ message: 'Offer not found' });
      await offer.destroy();
      return reply.send({ message: 'Offer deleted successfully' });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // Settings: Change password
  server.post('/api/station-owner/settings/change-password', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getStationOwner(request);
      if (!user) {
        return reply.code(404).send({ message: 'User not found.' });
      }
      const { currentPassword, newPassword } = request.body as any;
      if (!newPassword) {
        return reply.code(400).send({ message: 'New password is required.' });
      }

      const isBypass = !currentPassword || currentPassword.includes('•••') || currentPassword.includes('●●●') || currentPassword === 'CURRENT_PASSWORD_AUTOFILL';
      if (!isBypass) {
        const hashedCurrent = hashPassword(currentPassword);
        let isValid = user.password === hashedCurrent || user.password === currentPassword;

        if (!isValid) {
          try {
            if (await bcrypt.compare(currentPassword, user.password)) {
              isValid = true;
            }
          } catch (e) {
            server.log.error("Bcrypt compare error:", e);
          }
        }

        if (!isValid) {
          return reply.code(400).send({ message: 'Current password is incorrect.' });
        }
      }

      await user.update({ password: hashPassword(newPassword) });
      try {
        await recordActivityLog(user.id, 'Security', 'Password Changed', 'Password updated successfully', request, 'Lock', 'bg-emerald-50 text-[#1da039]');
      } catch (e) {
        server.log.warn('Failed to record activity log for password change:', e);
      }

      // Send email notification to Station Owner
      const recipientEmail = user.email || (user as any).userName;
      console.log(`🔑 [STATION OWNER PASSWORD CHANGE] Password updated for ID ${user.id}. Target email: '${recipientEmail}'`);
      if (recipientEmail && String(recipientEmail).includes('@')) {
        sendPasswordUpdateEmail(String(recipientEmail), user.name || (user as any).fullName).catch((err: any) => {
          server.log.error('Failed to send station owner password update email:', err);
        });
      } else {
        console.warn(`⚠️ [STATION OWNER PASSWORD CHANGE] User ${user.id} does not have a valid email address configured (email: '${user.email}', userName: '${(user as any).userName}'). Email notification skipped.`);
      }

      await logActivity(request, user.id.toString(), 'Password Resets', 'Password Changed', 'Password updated successfully', 'Lock', 'bg-red-50 text-[#f23d3d]');

      return reply.send({ message: 'Password updated successfully.' });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  async function checkAndCancelExpiredBookings() {
    // Skipped when READ_ONLY_DB=true (e.g. pointing this server at a shared dev DB for
    // read-only inspection) since this writes booking cancellations and refunds.
    if (process.env.READ_ONLY_DB === 'true') return;
    try {
      const now = Date.now();
      const upcomingBookings = await Booking.findAll({
        where: {
          status: { [Op.in]: ['confirmed', 'upcoming', 'pending', 'reserved', 'Confirmed', 'Upcoming', 'Pending', 'Reserved'] }
        }
      });

      for (const b of upcomingBookings) {
        const booking = b.toJSON() as any;
        let startTimeMs: number | null = null;
        if (booking.startTime) {
          const parsed = new Date(booking.startTime).getTime();
          if (!isNaN(parsed) && parsed > 0) startTimeMs = parsed;
        }
        if (!startTimeMs && booking.slotDate && booking.slotTime) {
          try {
            let timePart = String(booking.slotTime).split('-')[0].trim();
            let datePart = String(booking.slotDate).trim();
            if (datePart.includes('/')) {
              const parts = datePart.split('/');
              if (parts[0].length === 2 && parts[2].length === 4) {
                datePart = `${parts[2]}-${parts[1]}-${parts[0]}`;
              }
            }
            const parsed = new Date(`${datePart} ${timePart}`).getTime();
            if (!isNaN(parsed) && parsed > 0) startTimeMs = parsed;
          } catch (e) { }
        }
        if (!startTimeMs && booking.reservedUntil) {
          const parsed = new Date(booking.reservedUntil).getTime();
          if (!isNaN(parsed) && parsed > 0) startTimeMs = parsed - (10 * 60 * 1000);
        }
        if (!startTimeMs && booking.confirmedAt) {
          const parsed = new Date(booking.confirmedAt).getTime();
          if (!isNaN(parsed) && parsed > 0) startTimeMs = parsed;
        }
        if (!startTimeMs && booking.createdAt) {
          const parsed = new Date(booking.createdAt).getTime();
          if (!isNaN(parsed) && parsed > 0) startTimeMs = parsed;
        }

        if (!startTimeMs) continue;

        const diffMinutes = (startTimeMs - now) / (1000 * 60);
        const isReservedExpired = booking.reservedUntil && new Date(booking.reservedUntil).getTime() <= now;
        const isStartTimeExpired = diffMinutes <= -10;

        if (isStartTimeExpired || isReservedExpired) {
          const amountReserved = Number(booking.amountReserved || booking.limitAmount || booking.amount || 0);
          const netRefund = amountReserved;
          const durationMinutes = Math.max(0, Math.floor((now - startTimeMs) / 60000));

          await b.update({
            status: 'cancelled',
            cancelReason: 'no_show_expired',
            cancelRemarks: 'Auto-cancelled due to no-show (10 min timeout). Full amount refunded.',
            actualAmount: 0,
            gstAmount: 0,
            refundedAmount: netRefund,
            paymentStatus: netRefund > 0 ? 'refunded' : 'completed',
            durationMinutes,
          });

          if (netRefund > 0 && booking.userId) {
            const user = await User.findByPk(booking.userId);
            if (user) {
              const currentWallet = Number((user as any).walletBalance || 0);
              const newWallet = Math.round((currentWallet + netRefund) * 100) / 100;
              await user.update({ walletBalance: newWallet });

              await WalletTransaction.create({
                id: crypto.randomUUID(),
                userId: booking.userId,
                type: 'credit',
                amount: netRefund,
                title: 'No-show Booking Refund',
                category: 'refund',
                status: 'Success',
                description: 'No-show auto-refund (Full Refund)',
                reference: booking.id,
              }).catch(() => { });
            }

            await Refund.create({
              id: crypto.randomUUID(),
              bookingId: booking.id,
              userId: booking.userId,
              amount: netRefund,
              reason: 'No-show auto-cancellation (10 min expiry) - Full Refund',
              status: 'approved',
            }).catch(() => { });
          }
        }
      }
    } catch (err) {
      // silent fallback
    }
  }

  // Background simulation for active/ongoing charging sessions and auto-cancellation
  setInterval(async () => {
    try {
      // Auto-cancel expired bookings
      await checkAndCancelExpiredBookings();

      // Find all bookings with active/ongoing charging status
      const activeBookings = await Booking.findAll({
        where: {
          status: ['active', 'ongoing', 'Charging']
        }
      });

      for (const booking of activeBookings) {
        const b = booking.toJSON() as any;

        // Skip if session is stopped
        if (isSessionStopped(b.id)) {
          continue;
        }

        // Strictly use real energy and cost from DB (populated by OCPP MeterValues)
        const power = Number(b.power || 0);
        const newEnergy = Number(b.energy || 0);
        const newCost = Number(b.currentCost || 0);

        // Calculate active duration in minutes since startTime
        let durationMinutes = b.durationMinutes || 0;
        if (b.startTime) {
          const diffMs = Date.now() - new Date(b.startTime).getTime();
          durationMinutes = Math.max(0, Math.floor(diffMs / 60000));
        }

        // Update duration without mutating real energy/cost from hardware
        await booking.update({
          durationMinutes: durationMinutes
        });

        // Re-calculate metrics with updated values for consistency across platforms
        const bUpdated = booking.toJSON() as any;
        const updatedMetrics = EvAppDataApi.calculateSessionMetrics(bUpdated);
        const activeChargePercent = updatedMetrics.percentComplete;
        const liveTelemetry = EvAppDataApi.formatLiveTelemetryPayload(bUpdated, updatedMetrics);

        // 5. Emit to liveSessionEmitter to keep other platform components in sync (citrineOSServer enriches and broadcasts to socket namespaces)
        try {
          const { liveSessionEmitter } = await import('@citrineos/core');
          liveSessionEmitter.emitSessionUpdate({
            sessionId: b.id,
            energy: Number(newEnergy.toFixed(2)),
            power: power,
            duration: durationMinutes,
            status: 'charging',
            chargePercent: activeChargePercent,
            batteryLevel: activeChargePercent,
            battery: activeChargePercent,
            ...liveTelemetry
          });
        } catch (err) {
          server.log.error('Failed to emit to liveSessionEmitter:', err);
        }
      }
    } catch (error) {
      server.log.error('Error in live session background simulation:', error);
    }
  }, 5000);

}

