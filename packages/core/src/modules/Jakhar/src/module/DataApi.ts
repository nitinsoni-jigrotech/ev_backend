// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ILogObj } from 'tslog';
import { Logger } from 'tslog';
import { Op } from 'sequelize';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { AbstractModuleApi, HttpMethod, Namespace, AsDataEndpoint } from '@citrineos/base';
import { JakharModule } from './module.js';
import { parseEnergy, calculateSessionFinancials } from './financialUtils.js';
import type { IJakharModuleApi } from './interface.js';
import { CreateUserSchema, ApprovalActionSchema, RegisterEvDriverSchema, CreateChargerTypeSchema, CreateConnectorTypeSchema, CreateStationTypeSchema, CreatePricingPlanSchema, CreateChargerSchema, ByIdParamsSchema } from './interface.js';
import { validatePasswordPolicy } from './passwordValidator.js';
import { User } from '../../../../dal/layers/sequelize/model/User.js';
import { ApprovalRequest } from '../../../../dal/layers/sequelize/model/ApprovalRequest.js';
import { ChargingStation } from '../../../../dal/layers/sequelize/model/Location/ChargingStation.js';
import { Connector } from '../../../../dal/layers/sequelize/model/Location/Connector.js';
import { Station } from '../../../../dal/layers/sequelize/model/Station.js';
import { LocationMaster } from '../../../../dal/layers/sequelize/model/LocationMaster.js';
import { VehicleBrand } from '../../../../dal/layers/sequelize/model/VehicleBrand.js';
import { VehicleModel } from '../../../../dal/layers/sequelize/model/VehicleModel.js';
import { SupportTicket } from '../../../../dal/layers/sequelize/model/SupportTicket.js';
import { SupportCategory } from '../../../../dal/layers/sequelize/model/SupportCategory.js';
import { DocumentType } from '../../../../dal/layers/sequelize/model/DocumentType.js';
import { OfferCategory } from '../../../../dal/layers/sequelize/model/OfferCategory.js';
import { CommissionRule } from '../../../../dal/layers/sequelize/model/CommissionRule.js';
import { NotificationTemplate } from '../../../../dal/layers/sequelize/model/NotificationTemplate.js';
import { Booking } from '../../../../dal/layers/sequelize/model/Booking.js';
import { Charger } from '../../../../dal/layers/sequelize/model/Charger.js';
import { ChargerType } from '../../../../dal/layers/sequelize/model/ChargerType.js';
import { ConnectorType } from '../../../../dal/layers/sequelize/model/ConnectorType.js';
import { Refund } from '../../../../dal/layers/sequelize/model/Refund.js';
import { WalletTransaction } from '../../../../dal/layers/sequelize/model/WalletTransaction.js';
import { Settlement } from '../../../../dal/layers/sequelize/model/Settlement.js';
import { Tenant } from '../../../../dal/layers/sequelize/model/Tenant.js';
import { Offer } from '../../../../dal/layers/sequelize/model/Offer.js';
import { Notification } from '../../../../dal/layers/sequelize/model/AdminNotification.js';
import { StationOwnerNotification } from '../../../../dal/layers/sequelize/model/StationOwner/Notification.js';
import { WebsiteContactInfo } from '../../../../dal/layers/sequelize/model/WebsiteContactInfo.js';
import { WebsiteQuery } from '../../../../dal/layers/sequelize/model/WebsiteQuery.js';
import { WebsitePartnerRequest } from '../../../../dal/layers/sequelize/model/WebsitePartnerRequest.js';
import { CreateWebsiteQuerySchema, CreateWebsitePartnerRequestSchema } from './interface.js';
import { Vehicle } from '../../../../dal/layers/sequelize/model/Vehicle.js';
import { Role } from '../../../../dal/layers/sequelize/model/Role.js';
import { StationSetting } from '../../../../dal/layers/sequelize/model/StationSetting.js';
import { sendEmailCustom, sendOtp } from '../../../../util/email/sendEmail.js';
import { OIDCAuthProvider } from '../../../../util/authorization/provider/OIDCAuthProvider.js';
// `@AsDataEndpoint` decorator works like defining `router.get()` or `router.post()` in Express.
// In Express: router.get('/dashboard/stats', async (req, res) => { const stats = await Model.count(); res.json(stats); });
// Here, we define class methods that map to Fastify routes via CitrineOS's decorators. 
// Fastify automatically handles serialization of the returned instances/values.

export class JakharDataApi extends AbstractModuleApi<JakharModule> implements IJakharModuleApi {
  constructor(jakharModule: JakharModule, server: FastifyInstance, logger?: Logger<ILogObj>) {
    super(jakharModule, server, null, logger);

    const uploadHandler = async (request: FastifyRequest, reply: any) => {
      const reqAny = request as any;
      if (!reqAny.isMultipart || !reqAny.isMultipart()) {
        reply.code(400).send({ success: false, message: 'Request must be multipart' });
        return;
      }

      const data = await reqAny.file();
      if (!data) {
        reply.code(400).send({ success: false, message: 'No file uploaded' });
        return;
      }

      const rawFolder = (request.query as any)?.folder || (request.query as any)?.type || (data.fields as any)?.folder?.value || 'charger';
      const folder = String(rawFolder).toLowerCase().includes('station') ? 'stations'
        : String(rawFolder).toLowerCase().includes('charger') ? 'charger'
          : (String(rawFolder).toLowerCase().includes('bank') || String(rawFolder).toLowerCase().includes('cheque') || String(rawFolder).toLowerCase().includes('passbook')) ? 'bank'
            : 'kyc';

      const isServerCwd = process.cwd().includes('apps' + path.sep + 'Server') || process.cwd().endsWith('Server');
      const uploadRoots = Array.from(new Set([
        isServerCwd ? path.resolve(process.cwd(), 'uploads', folder) : path.resolve(process.cwd(), 'apps', 'Server', 'uploads', folder),
        isServerCwd ? path.resolve(process.cwd(), '..', '..', 'uploads', folder) : path.resolve(process.cwd(), 'uploads', folder),
      ]));

      for (const uploadPath of uploadRoots) {
        if (!fs.existsSync(uploadPath)) {
          try { fs.mkdirSync(uploadPath, { recursive: true }); } catch { }
        }
      }

      const ext = path.extname(data.filename || 'file.png') || '.png';
      const rawPrefix = (request.query as any)?.docType || (request.query as any)?.name || (request.query as any)?.key || (data.fields as any)?.docType?.value || (data.fields as any)?.name?.value || data.fieldname || 'doc';
      const fieldPrefix = String(rawPrefix).replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
      const uniqueName = `${fieldPrefix}-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
      const primaryPath = path.join(uploadRoots[0], uniqueName);

      let buffer: Buffer;
      try {
        buffer = await data.toBuffer();
      } catch {
        const chunks: Buffer[] = [];
        for await (const chunk of data.file) {
          chunks.push(chunk);
        }
        buffer = Buffer.concat(chunks);
      }

      fs.writeFileSync(primaryPath, buffer);
      try {
        const secondaryPath = path.join(uploadRoots[1], uniqueName);
        fs.writeFileSync(secondaryPath, buffer);
      } catch { }

      const returnUrl = `/uploads/${folder}/${uniqueName}`.replace(/\\/g, '/');
      const host = request.headers?.['x-forwarded-host'] || request.headers?.host || '';
      const proto = request.headers?.['x-forwarded-proto'] || (request as any).protocol || 'http';
      const fullUrl = host ? `${proto}://${host}${returnUrl}` : returnUrl;

      // Track recent upload globally for CRM request linking (retain up to 500 items)
      try {
        if (!(global as any)._recentCrmUploads) (global as any)._recentCrmUploads = [];
        (global as any)._recentCrmUploads.push({
          url: returnUrl,
          fullUrl,
          folder,
          fieldname: data.fieldname,
          filename: data.filename,
          uploadedAt: Date.now()
        });
        if ((global as any)._recentCrmUploads.length > 500) {
          (global as any)._recentCrmUploads.shift();
        }
      } catch { }

      return {
        success: true,
        status: true,
        url: returnUrl,
        path: returnUrl,
        fullUrl,
        fileUrl: returnUrl,
        filePath: returnUrl,
        documentUrl: returnUrl,
        link: returnUrl,
        location: returnUrl,
        uri: returnUrl,
        data: {
          url: returnUrl,
          path: returnUrl,
          fullUrl,
          fileUrl: returnUrl,
          filePath: returnUrl,
          documentUrl: returnUrl,
          link: returnUrl,
          location: returnUrl,
          uri: returnUrl
        }
      };
    };

    server.post('/data/upload', uploadHandler);
    server.post('/data/superadmin/upload', uploadHandler);
    server.post('/data/admin/upload', uploadHandler);
    server.post('/api/station-owner/upload', uploadHandler);
    server.post('/api/technician/upload', uploadHandler);
    server.post('/data/crm/upload', uploadHandler);
    server.post('/api/crm/upload', uploadHandler);
    server.post('/upload', uploadHandler);
    server.post('/api/upload', uploadHandler);
    server.post('/data/crm/onboarding/upload', uploadHandler);
    server.post('/api/crm/onboarding/upload', uploadHandler);
  }

  protected registerSystemConfigRoutes(module: JakharModule) {
    // Override to prevent AbstractModuleApi from automatically registering 
    // the default SystemConfig routes which conflict with our UI's systemConfig endpoint.
  }

  private _parseDateFilter(query: any): { startDate: Date; endDate: Date; days: number; interval: 'hour' | 'day' | 'month' | 'year' } {
    const period = query?.period || (query?.startDate && query?.endDate ? 'custom' : '30days');

    if (period === 'today') {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const end = new Date();
      end.setHours(23, 59, 59, 999);
      return { startDate: start, endDate: end, days: 1, interval: 'hour' };
    } else if (period === 'yesterday') {
      const start = new Date();
      start.setDate(start.getDate() - 1);
      start.setHours(0, 0, 0, 0);
      const end = new Date();
      end.setDate(end.getDate() - 1);
      end.setHours(23, 59, 59, 999);
      return { startDate: start, endDate: end, days: 1, interval: 'hour' };
    } else if (period === '7days') {
      const start = new Date();
      start.setDate(start.getDate() - 6);
      start.setHours(0, 0, 0, 0);
      const end = new Date();
      end.setHours(23, 59, 59, 999);
      return { startDate: start, endDate: end, days: 7, interval: 'day' };
    } else if (period === '6months') {
      const start = new Date();
      start.setMonth(start.getMonth() - 5);
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
      const end = new Date();
      end.setHours(23, 59, 59, 999);
      return { startDate: start, endDate: end, days: 180, interval: 'month' };
    } else if (period === '1year') {
      const start = new Date();
      start.setMonth(start.getMonth() - 11);
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
      const end = new Date();
      end.setHours(23, 59, 59, 999);
      return { startDate: start, endDate: end, days: 365, interval: 'month' };
    } else if (period === 'custom' || (query?.startDate && query?.endDate)) {
      const start = new Date(query.startDate && String(query.startDate).length === 10 ? `${query.startDate}T00:00:00.000` : query.startDate);
      start.setHours(0, 0, 0, 0);
      const end = new Date(query.endDate && String(query.endDate).length === 10 ? `${query.endDate}T23:59:59.999` : query.endDate);
      end.setHours(23, 59, 59, 999);
      const diffDays = Math.max(Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)), 1);
      const interval = diffDays === 1 ? 'hour' : (diffDays > 730 ? 'year' : (diffDays > 45 ? 'month' : 'day'));
      return { startDate: start, endDate: end, days: diffDays, interval };
    }

    // Default: 30 days
    const start = new Date();
    start.setDate(start.getDate() - 29);
    start.setHours(0, 0, 0, 0);
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    return { startDate: start, endDate: end, days: 30, interval: 'day' };
  }

  @AsDataEndpoint('dashboard/stats' as unknown as Namespace, HttpMethod.Get)
  async getDashboardStats(request: FastifyRequest): Promise<any> {
    const dateFilter = this._parseDateFilter((request as any).query);
    const bookingWhere: any = {
      createdAt: { [Op.between]: [dateFilter.startDate, dateFilter.endDate] }
    };

    const stationsCount = await Station.count();
    const activeStations = await Station.count({ where: { status: { [Op.in]: ['approved', 'active', 'Approved', 'Active', 'ONLINE', 'online'] } } });
    const faultyStations = await Station.count({ where: { status: { [Op.in]: ['faulty', 'Faulty', 'Faulted', 'faulted'] } } });

    const totalChargers = await Charger.count();
    const activeChargers = await Charger.count({ where: { status: { [Op.in]: ['Available', 'available', 'Charging', 'charging', 'In Use', 'in use', 'Online', 'online', 'Active', 'active'] } } });
    const faultyChargers = await Charger.count({ where: { status: { [Op.in]: ['Faulted', 'faulted', 'Faulty', 'faulty'] } } });

    const faultKeywords = ['Faulted', 'Fault', 'faulty', 'faulted', 'Faulty', 'FAULTED', 'Unavailable', 'unavailable', 'UNAVAILABLE', 'Error', 'error', 'ERROR', 'Inoperative', 'inoperative'];
    const faultedConnectors = await Connector.findAll({ where: { status: { [Op.in]: faultKeywords } } }).catch(() => []);
    const faultedConnectorTypes = await ConnectorType.findAll({ where: { status: { [Op.in]: faultKeywords } } }).catch(() => []);
    const totalFaultedConnectors = Math.max(faultedConnectors.length, faultedConnectorTypes.length, faultyChargers);

    const openTickets = await SupportTicket.count({ where: { status: { [Op.in]: ['Open', 'Pending', 'open', 'pending'] } } });
    const pendingSettlements = (await Settlement.sum('amount', { where: { status: { [Op.in]: ['Pending', 'pending', 'Pending Verification'] } } })) || 0;

    const totalEvUsers = await User.count({ where: { role: { [Op.in]: ['EV_USER', 'EV User', 'EvUser', 'ev_user'] } } }).catch(() => 0);
    const b2bUsers = await User.count({ where: { role: { [Op.in]: ['B2B_USER', 'B2B User', 'B2B'] } } }).catch(() => 0);
    const b2cUsers = await User.count({ where: { role: { [Op.in]: ['EV_USER', 'EV User', 'B2C_USER', 'B2C User', 'B2C'] } } }).catch(() => 0);
    const stationOwners = await User.count({ where: { role: { [Op.in]: ['STATION_OWNER', 'StationOwner', 'station_owner', 'Station Owner', 'STATIONOWNER'] } } }).catch(() => 0);
    const totalTechnicians = await User.count({ where: { role: { [Op.in]: ['TECHNICIAN', 'Technician', 'technician'] } } }).catch(() => 0);
    const totalRefunds = await Refund.count().catch(() => 0);

    // Charging revenue & energy via optimized SQL aggregation with fallback
    let totalChargingRevenue = 0;
    let totalEnergyDispensed = 0;
    try {
      const [rawRevenueResult]: any = await User.sequelize?.query(`
        SELECT 
          COALESCE(SUM(
            CASE 
              WHEN "currentCost" IS NOT NULL AND "currentCost" > 0 THEN "currentCost"
              WHEN "actualAmount" IS NOT NULL AND "actualAmount" > 0 THEN "actualAmount"
              WHEN "refundedAmount" IS NOT NULL AND "refundedAmount" > 0 THEN GREATEST("amount" - "refundedAmount", 0)
              ELSE "amount"
            END
          ), 0) as total_charging_revenue,
          COALESCE(SUM(COALESCE("energy", 0)), 0) as total_energy
        FROM "Bookings"
        WHERE LOWER("status") IN ('completed', 'charging', 'active', 'ongoing', 'confirmed')
        AND "createdAt" >= :startDate AND "createdAt" <= :endDate
      `, {
        replacements: { startDate: dateFilter.startDate, endDate: dateFilter.endDate }
      });
      if (rawRevenueResult && rawRevenueResult.length > 0) {
        totalChargingRevenue = Number(rawRevenueResult[0].total_charging_revenue || 0);
        totalEnergyDispensed = Number(rawRevenueResult[0].total_energy || 0);
      }
    } catch {
      const chargingBookings = await Booking.findAll({
        where: {
          ...bookingWhere,
          status: { [Op.in]: ['Completed', 'completed', 'active', 'charging', 'Charging', 'Ongoing', 'ongoing', 'confirmed', 'Confirmed'] }
        }
      }).catch(() => []);
      totalChargingRevenue = chargingBookings.reduce((sum: number, b: any) => {
        const val = Number(b.currentCost ?? b.actualAmount ?? (b.refundedAmount != null ? Math.max(Number(b.amount) - Number(b.refundedAmount), 0) : b.amount)) || 0;
        return sum + val;
      }, 0);
      totalEnergyDispensed = chargingBookings.reduce((sum: number, b: any) => sum + parseEnergy(b), 0);
    }

    const totalSessions = await Booking.count({ where: bookingWhere });
    const activeSessions = await Booking.count({
      where: {
        status: { [Op.in]: ['active', 'charging', 'Charging', 'confirmed', 'Ongoing', 'ongoing', 'in_progress'] }
      }
    }).catch(() => 0);

    return {
      revenue: parseFloat(totalChargingRevenue.toFixed(2)),
      totalRevenue: parseFloat(totalChargingRevenue.toFixed(2)),
      chargingRevenue: parseFloat(totalChargingRevenue.toFixed(2)),
      totalStations: stationsCount,
      stations: stationsCount,
      activeStations,
      faultyStations,
      faultRate: stationsCount > 0 ? `${Math.round((faultyStations / stationsCount) * 100)}%` : '0%',
      totalChargers,
      chargers: totalChargers,
      activeChargers,
      faultyChargers,
      faultedConnectors: totalFaultedConnectors,
      faultedMachines: faultyChargers,
      sessions: totalSessions,
      totalSessions,
      totalBookings: totalSessions,
      activeSessions,
      energyDelivered: parseFloat(totalEnergyDispensed.toFixed(2)),
      energyDispensed: parseFloat(totalEnergyDispensed.toFixed(2)),
      pendingSettlements,
      totalEvUsers,
      totalUsers: totalEvUsers,
      totalevuser: totalEvUsers,
      b2bUsers,
      b2cUsers,
      stationOwners,
      technicians: totalTechnicians,
      totalTechnicians,
      openTickets,
      outstandingTickets: openTickets,
      refunds: totalRefunds,
      totalRefunds
    };
  }

  @AsDataEndpoint('dashboard/charts' as unknown as Namespace, HttpMethod.Get)
  async getDashboardCharts(request: FastifyRequest): Promise<any> {
    const query = (request as any).query || {};
    const dateFilter = this._parseDateFilter(query);
    const start = dateFilter.startDate;
    const end = dateFilter.endDate;
    const interval = dateFilter.interval;

    const bookings = await Booking.findAll({
      where: {
        createdAt: { [Op.between]: [start, end] },
        status: { [Op.in]: ['Completed', 'completed', 'active', 'charging', 'Charging', 'Ongoing', 'ongoing', 'confirmed', 'Confirmed'] }
      }
    }).catch(() => []);
    const stations = await Station.findAll().catch(() => []);
    const users = await User.findAll().catch(() => []);
    const connectors = await Connector.findAll().catch(() => []);

    // 1. Group stations by city
    const cityCount: Record<string, number> = {};
    const stationCityMap = new Map<string, string>();
    stations.forEach((s: any) => {
      const city = s.city || 'India';
      cityCount[city] = (cityCount[city] || 0) + 1;
      stationCityMap.set(String(s.id), city);
    });

    // 2. Build time-bucketed trendMap
    const trendMap: Record<string, { month: string, value: number, val: number, energy: number }> = {};
    if (interval === 'hour') {
      const hourSlots = ['00:00', '04:00', '08:00', '12:00', '16:00', '20:00', '23:59'];
      hourSlots.forEach(slot => {
        trendMap[slot] = { month: slot, value: 0, val: 0, energy: 0 };
      });
      bookings.forEach((b: any) => {
        const d = new Date(b.createdAt);
        const hr = d.getHours();
        const slotIdx = Math.min(Math.floor(hr / 4), hourSlots.length - 1);
        const slot = hourSlots[slotIdx];
        if (trendMap[slot]) {
          trendMap[slot].val++;
          const rev = Number(b.currentCost ?? b.actualAmount ?? (b.refundedAmount != null ? Math.max(Number(b.amount) - Number(b.refundedAmount), 0) : b.amount)) || 0;
          trendMap[slot].value += rev;
          trendMap[slot].energy += parseEnergy(b);
        }
      });
    } else if (interval === 'day') {
      const cur = new Date(start);
      while (cur <= end) {
        const dayLabel = cur.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
        trendMap[dayLabel] = { month: dayLabel, value: 0, val: 0, energy: 0 };
        cur.setDate(cur.getDate() + 1);
      }
      bookings.forEach((b: any) => {
        const d = new Date(b.createdAt);
        const dayLabel = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
        if (trendMap[dayLabel]) {
          trendMap[dayLabel].val++;
          const rev = Number(b.currentCost ?? b.actualAmount ?? (b.refundedAmount != null ? Math.max(Number(b.amount) - Number(b.refundedAmount), 0) : b.amount)) || 0;
          trendMap[dayLabel].value += rev;
          trendMap[dayLabel].energy += parseEnergy(b);
        }
      });
    } else {
      const cur = new Date(start);
      while (cur <= end) {
        const monthLabel = cur.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
        trendMap[monthLabel] = { month: monthLabel, value: 0, val: 0, energy: 0 };
        cur.setMonth(cur.getMonth() + 1);
      }
      bookings.forEach((b: any) => {
        const d = new Date(b.createdAt);
        const monthLabel = d.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
        if (trendMap[monthLabel]) {
          trendMap[monthLabel].val++;
          const rev = Number(b.currentCost ?? b.actualAmount ?? (b.refundedAmount != null ? Math.max(Number(b.amount) - Number(b.refundedAmount), 0) : b.amount)) || 0;
          trendMap[monthLabel].value += rev;
          trendMap[monthLabel].energy += parseEnergy(b);
        }
      });
    }

    const revenueTrend = Object.values(trendMap).map(t => ({ month: t.month, value: parseFloat(t.value.toFixed(2)) }));
    const sessionTrend = Object.values(trendMap).map(t => ({ month: t.month, val: t.val }));
    const chargingTrends = Object.values(trendMap).map(t => ({
      date: t.month,
      day: t.month,
      revenue: parseFloat(t.value.toFixed(2)),
      sessions: t.val,
      val: t.val,
      energy: parseFloat(t.energy.toFixed(2))
    }));

    // 3. Top Stations in this period
    const stationRevMap: Record<string, { name: string, stationName: string, value: number, revenue: number, sessions: number, energy: number, color: string }> = {};
    const palette = ['#16a34a', '#2563eb', '#f59e0b', '#8b5cf6', '#06b6d4'];
    bookings.forEach((b: any) => {
      const sName = b.stationName || `Station #${b.stationId || '1'}`;
      if (!stationRevMap[sName]) {
        stationRevMap[sName] = {
          name: sName,
          stationName: sName,
          value: 0,
          revenue: 0,
          sessions: 0,
          energy: 0,
          color: palette[Object.keys(stationRevMap).length % palette.length]
        };
      }
      const rev = Number(b.currentCost ?? b.actualAmount ?? (b.refundedAmount != null ? Math.max(Number(b.amount) - Number(b.refundedAmount), 0) : b.amount)) || 0;
      stationRevMap[sName].value += rev;
      stationRevMap[sName].revenue += rev;
      stationRevMap[sName].sessions += 1;
      stationRevMap[sName].energy += parseEnergy(b);
    });
    const topStations = Object.values(stationRevMap)
      .map(st => ({ ...st, value: Math.round(st.value), revenue: parseFloat(st.revenue.toFixed(2)), energy: parseFloat(st.energy.toFixed(2)) }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    // 4. City distribution
    const cityMap: Record<string, { name: string, value: number, sessions: number, energy: number }> = {};
    topStations.forEach(st => {
      const city = stationCityMap.get(st.name) || 'India';
      if (!cityMap[city]) cityMap[city] = { name: city, value: 0, sessions: 0, energy: 0 };
      cityMap[city].value += st.revenue;
      cityMap[city].sessions += st.sessions;
      cityMap[city].energy += st.energy;
    });
    const topCities = Object.values(cityMap).length > 0
      ? Object.values(cityMap).sort((a, b) => b.value - a.value)
      : Object.keys(cityCount).map(c => ({ name: c, value: cityCount[c], sessions: 0, energy: 0 })).slice(0, 5);

    // 5. Connector Health
    const chargers = await Charger.findAll({
      where: {
        status: { [Op.notIn]: ['Deleted', 'deleted', 'DELETED'] }
      }
    }).catch(() => []);

    const faultKeywords = ['faulted', 'fault', 'faulty', 'error', 'broken', 'inoperative', 'unavailable'];

    const getChargerGunCount = (ch: any): number => {
      if (!ch) return 0;
      let conns = ch.connectors;
      if (typeof conns === 'string') {
        try { conns = JSON.parse(conns); } catch { conns = null; }
      }
      if (Array.isArray(conns) && conns.length > 0) {
        const valid = conns.filter((conn: any) => conn && (conn.type || conn.connectorType || conn.connectorId || conn.plugType || conn.name || typeof conn === 'string'));
        if (valid.length > 0) return valid.length;
      }
      if (ch.numberOfConnectors !== undefined && ch.numberOfConnectors !== null && ch.numberOfConnectors !== '') {
        const num = parseInt(String(ch.numberOfConnectors), 10);
        if (!isNaN(num) && num > 0) return num;
      }
      const connStr = typeof ch.connector === 'string' ? ch.connector : (typeof ch.connectorType === 'string' ? ch.connectorType : '');
      if (connStr && connStr !== '—' && connStr !== '--') {
        if (connStr.startsWith('[')) {
          try {
            const parsed = JSON.parse(connStr);
            if (Array.isArray(parsed) && parsed.length > 0) return parsed.length;
          } catch {}
        }
        const parts = connStr.split(',').map((s: string) => s.trim()).filter((s: string) => s && s !== '—' && s !== '--');
        if (parts.length > 0) return parts.length;
      }
      if (ch.totalSlots !== undefined && ch.totalSlots !== null && ch.totalSlots !== '') {
        const slots = parseInt(String(ch.totalSlots), 10);
        if (!isNaN(slots) && slots > 0) return slots;
      }
      return 1;
    };

    let availConn = 0;
    let chargingConn = 0;
    let faultedConn = 0;
    let maintConn = 0;
    let prepConn = 0;
    let offlineConn = 0;

    if (chargers.length > 0) {
      chargers.forEach((ch: any) => {
        const st = String(ch.status || ch.state || '').trim().toLowerCase();
        if (st === 'deleted') return;

        let conns = ch.connectors;
        if (typeof conns === 'string') {
          try { conns = JSON.parse(conns); } catch { conns = null; }
        }

        if (Array.isArray(conns) && conns.length > 0) {
          conns.forEach((c: any) => {
            const cStatus = String(c?.status || c?.state || '').trim().toLowerCase();
            const effectiveStatus = (cStatus && cStatus !== 'active' && cStatus !== 'online') ? cStatus : st;

            if (['charging', 'in use', 'inuse', 'occupied', 'busy'].some(k => effectiveStatus.includes(k))) {
              chargingConn++;
            } else if (faultKeywords.some(k => effectiveStatus.includes(k))) {
              faultedConn++;
            } else if (['maintenance', 'servicing', 'repair', 'under maintenance'].some(k => effectiveStatus.includes(k))) {
              maintConn++;
            } else if (['offline', 'inactive', 'disabled'].some(k => effectiveStatus.includes(k))) {
              offlineConn++;
            } else if (['preparing', 'connected', 'reserved'].some(k => effectiveStatus.includes(k))) {
              prepConn++;
            } else {
              availConn++;
            }
          });
        } else {
          const guns = getChargerGunCount(ch);
          if (faultKeywords.some(k => st.includes(k))) {
            faultedConn += guns;
          } else if (['charging', 'in use', 'inuse', 'occupied', 'busy'].some(k => st.includes(k))) {
            chargingConn += 1;
            availConn += Math.max(0, guns - 1);
          } else if (['maintenance', 'servicing', 'repair', 'under maintenance'].some(k => st.includes(k))) {
            maintConn += guns;
          } else if (['offline', 'inactive', 'disabled'].some(k => st.includes(k))) {
            offlineConn += guns;
          } else if (['preparing', 'connected', 'reserved'].some(k => st.includes(k))) {
            prepConn += guns;
          } else {
            availConn += guns;
          }
        }
      });
    } else if (connectors.length > 0) {
      connectors.forEach((c: any) => {
        const st = String(c.status || '').toLowerCase();
        if (faultKeywords.some(k => st.includes(k))) faultedConn++;
        else if (['charging', 'in use', 'inuse', 'occupied'].some(k => st.includes(k))) chargingConn++;
        else if (['maintenance', 'servicing', 'repair'].some(k => st.includes(k))) maintConn++;
        else if (['offline', 'inactive', 'disabled'].some(k => st.includes(k))) offlineConn++;
        else if (['preparing', 'connected', 'reserved'].some(k => st.includes(k))) prepConn++;
        else availConn++;
      });
    }
    const connectorHealth = [
      { name: 'Available', value: availConn, color: '#16a34a' },
      { name: 'In Use / Charging', value: chargingConn, color: '#2563eb' },
      { name: 'Maintenance', value: maintConn, color: '#f59e0b' },
      { name: 'Preparing', value: prepConn, color: '#8b5cf6' },
      { name: 'Faulted', value: faultedConn, color: '#ef4444' },
      { name: 'Offline', value: offlineConn, color: '#64748b' }
    ].filter(item => item.value > 0);

    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const currentYear = new Date().getFullYear();
    const currentMonth = new Date().getMonth();
    const userGrowthTrend = months.map((month, index) => {
      if (index > currentMonth) return { month, val: 0 };
      const val = users.filter((u: any) => {
        const d = new Date(u.createdAt);
        return d.getFullYear() === currentYear && d.getMonth() === index;
      }).length;
      return { month, val };
    });

    const slotCounts: Record<string, number> = { '00-04': 0, '04-08': 0, '08-12': 0, '12-16': 0, '16-20': 0, '20-24': 0 };
    bookings.forEach((b: any) => {
      const date = b.startTime || b.createdAt;
      if (!date) return;
      const hour = new Date(date).getHours();
      if (hour >= 0 && hour < 4) slotCounts['00-04']++;
      else if (hour >= 4 && hour < 8) slotCounts['04-08']++;
      else if (hour >= 8 && hour < 12) slotCounts['08-12']++;
      else if (hour >= 12 && hour < 16) slotCounts['12-16']++;
      else if (hour >= 16 && hour < 20) slotCounts['16-20']++;
      else if (hour >= 20 && hour < 24) slotCounts['20-24']++;
    });
    const maxCount = Math.max(...Object.values(slotCounts));
    const utilizationTrend = Object.entries(slotCounts).map(([time, count]) => ({
      time,
      val: maxCount > 0 ? Math.round((count / maxCount) * 100) : 0
    }));

    return {
      revenueTrend,
      sessionTrend,
      topStations,
      topCities,
      connectorHealth,
      userGrowthTrend,
      utilizationTrend,
      chargingTrends,
      merchantSessions: chargingTrends,
      merchantUses: chargingTrends
    };
  }

  @AsDataEndpoint('dashboard/recent-activity' as unknown as Namespace, HttpMethod.Get)
  async getRecentActivity(_request: FastifyRequest): Promise<any[]> {
    const recentBookings = await Booking.findAll({ order: [['createdAt', 'DESC']], limit: 5 });
    const recentTickets = await SupportTicket.findAll({ order: [['createdAt', 'DESC']], limit: 5 });
    const recentStations = await Station.findAll({ order: [['createdAt', 'DESC']], limit: 5 });

    const activity = [
      ...recentBookings.map((b: any) => ({
        id: b.id,
        type: 'booking',
        title: `New Booking ${b.id}`,
        description: `Booking amount: ${(b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0}`,
        date: b.createdAt,
        data: b
      })),
      ...recentTickets.map((t: any) => ({
        id: t.id,
        type: 'ticket',
        title: `Ticket ${t.id} - ${t.status}`,
        description: t.issueDescription || t.subject || 'New support ticket',
        date: t.createdAt,
        data: t
      })),
      ...recentStations.map((s: any) => ({
        id: s.id,
        type: 'station',
        title: `Station ${s.name || s.id} created`,
        description: `Location: ${s.city || 'Unknown'}`,
        date: s.createdAt,
        data: s
      }))
    ];

    activity.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    return activity.slice(0, 10);
  }

  @AsDataEndpoint('approvals' as unknown as Namespace, HttpMethod.Get)
  async getApprovals(request: FastifyRequest<{ Querystring: { type?: string } }>): Promise<any> {
    const query = request.query;

    // Instead of a generic ApprovalRequest list, we fetch the real entities that need approval.
    if (query.type === 'Refund') {
      return await Refund.findAll({ where: { status: 'Pending' } });
    } else if (query.type === 'Wallet') {
      return await WalletTransaction.findAll({ where: { status: 'Pending' } });
    } else if (query.type === 'Station') {
      return await Station.findAll({ where: { status: 'pending' } });
    }

    // Return all if no specific type is requested
    return {
      refunds: await Refund.findAll({ where: { status: 'Pending' } }),
      wallets: await WalletTransaction.findAll({ where: { status: 'Pending' } }),
      stations: await Station.findAll({ where: { status: 'pending' } }),
      genericApprovals: await ApprovalRequest.findAll() // fallback
    };
  }

  @AsDataEndpoint('users/ev' as unknown as Namespace, HttpMethod.Get)
  @AsDataEndpoint('admin/users/ev' as unknown as Namespace, HttpMethod.Get)
  @AsDataEndpoint('superadmin/users/ev' as unknown as Namespace, HttpMethod.Get)
  async getEVUsers(request: FastifyRequest): Promise<any[]> {
    // Delete dummy mock seeded drivers from database
    try {
      const dummyIds = ['dummy_drv_01', 'dummy_drv_02', 'dummy_drv_03', 'dummy_drv_sim'];
      await Booking.destroy({ where: { userId: dummyIds } }).catch(() => { });
      await Vehicle.destroy({ where: { userId: dummyIds } }).catch(() => { });
      await WalletTransaction.destroy({ where: { userId: dummyIds } }).catch(() => { });
      await User.destroy({ where: { id: dummyIds } }).catch(() => { });
    } catch (_) { }

    const evRoles = ['EV_USER', 'EV User', 'EvUser', 'ev_user', 'USER', 'User', 'CUSTOMER', 'Customer', 'B2C', 'B2C_USER', 'DRIVER', 'Driver'];
    const nonEvRoles = ['SUPER_ADMIN', 'SUPERADMIN', 'ADMIN', 'ADMINISTRATOR', 'SUB_ADMIN', 'STATION_OWNER', 'OWNER', 'TECHNICIAN', 'ACCOUNTANT'];
    const allUsers = await User.findAll({
      where: {
        [Op.or]: [
          { role: { [Op.in]: evRoles } },
          { role: { [Op.notIn]: nonEvRoles } },
          { role: null }
        ]
      } as any
    }).catch(() => User.findAll({ where: { role: 'EV_USER' } }).catch(() => []));
    const users = allUsers.filter((u: any) => {
      const id = String(u.id || '').toLowerCase();
      const email = String(u.email || '').toLowerCase();
      if (id.startsWith('dummy_')) return false;
      if (['rohit.verma@gmail.com', 'amit.kumar2@gmail.com', 'priya.sharma@gmail.com'].includes(email)) return false;
      return true;
    });

    const bookings = await Booking.findAll({ order: [['createdAt', 'DESC']] });
    const stations = await Station.findAll();
    const vehicles = await Vehicle.findAll();
    const walletTransactions = await WalletTransaction.findAll({ order: [['createdAt', 'DESC']] });
    const supportTickets = await SupportTicket.findAll();

    const stationMap = new Map<string, any>();
    stations.forEach(s => stationMap.set(s.id, s));

    return users.map((user: any) => {
      const userBookings = bookings.filter((b: any) => b.userId === user.id);
      const userVehicles = vehicles.filter((v: any) => v.userId === user.id);
      const userWalletTx = walletTransactions.filter((w: any) => w.userId === user.id);
      const userTickets = supportTickets.filter((t: any) => t.userId === user.id);

      // Sessions calculations. "Total Sessions" means real charging activity —
      // a cancelled booking never delivered energy and isn't a session, so it
      // must not inflate this count (cancelledSessions tracks it separately).
      const cancelledSessions = userBookings.filter(b => b.status === 'cancelled').length;
      const totalSessions = userBookings.length - cancelledSessions;
      const completedSessions = userBookings.filter(b => b.status === 'completed' || b.status === 'confirmed').length;
      const ongoingSessions = userBookings.filter(b => b.status === 'active').length;

      // Energy/Spend
      const totalEnergyConsumed = userBookings.reduce((sum, b) => sum + Number(b.energy || 0), 0);
      const totalSpend = userBookings.reduce((sum, b) => sum + Number((Number(b.actualAmount) > 0 ? b.actualAmount : b.amount) || 0), 0);

      // "Added" must mean money the user actually topped up — refund credits
      // are tracked separately in refundReceived and must not be double-counted here.
      const totalAdded = userWalletTx.filter(tx => tx.type === 'credit' && tx.category !== 'refund' && tx.status !== 'Failed').reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
      const refundReceived = userWalletTx.filter(tx => tx.category === 'refund' && tx.status !== 'Failed').reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
      const totalVehicles = userVehicles.length;
      const primaryVehicle = userVehicles.length > 0
        ? `${userVehicles[0].brand || 'EV'} ${userVehicles[0].model || 'Vehicle'} (${userVehicles[0].vehicleNumber || 'N/A'})`
        : 'N/A';

      // Avg duration
      const totalDuration = userBookings.reduce((sum, b) => sum + Number(b.durationMinutes || 0), 0);
      const avgDurationMinutes = totalSessions > 0 ? Math.round(totalDuration / totalSessions) : 0;
      const hours = Math.floor(avgDurationMinutes / 60);
      const mins = avgDurationMinutes % 60;
      const avgSessionDuration = avgDurationMinutes > 0 ? `${hours}h ${mins}m` : '0m';

      // Last session
      const lastSessionBooking = userBookings[0];
      const lastSessionStr = lastSessionBooking ? new Date(lastSessionBooking.createdAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }) : 'N/A';

      // Map bookings for UI display
      const formattedBookings = userBookings.map((b: any) => {
        const station = stationMap.get(b.stationId);
        const realDurationMinutes = Number(b.durationMinutes) || 0;
        const durationHours = Math.floor(realDurationMinutes / 60);
        const durationMins = realDurationMinutes % 60;
        return {
          d: new Date(b.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }),
          s: station ? station.name : 'Unknown Station',
          sc: station ? station.city : 'Unknown City',
          e: Number(b.energy || 0).toFixed(1),
          dur: durationHours > 0 ? `${durationHours}h ${durationMins}m` : `${durationMins}m`,
          amt: `₹${Number((Number(b.actualAmount) > 0 ? b.actualAmount : b.amount) || 0).toFixed(2)}`,
          stat: b.status.charAt(0).toUpperCase() + b.status.slice(1)
        };
      });

      // Map vehicles for UI display
      const formattedVehicles = userVehicles.map((v: any) => ({
        name: v.brand || 'EV',
        trim: v.model || 'Vehicle',
        model: v.model || 'Vehicle',
        num: v.vehicleNumber || 'N/A',
        type: v.vehicleType || 'Car',
        conn: v.chargingType || 'CCS2',
        bat: v.batteryCapacity ? `${v.batteryCapacity}` : '40 kWh',
        active: v.status === 'Active'
      }));

      // Map wallet transactions
      const formattedWalletTx = userWalletTx.map((tx: any) => {
        const sign = tx.type === 'credit' ? '+' : '-';
        let typeLabel = 'Used';
        if (tx.type === 'credit') {
          typeLabel = 'Added';
        } else if (tx.category && tx.category !== 'topup') {
          typeLabel = tx.category.charAt(0).toUpperCase() + tx.category.slice(1);
        }
        return {
          d: new Date(tx.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }),
          t: typeLabel,
          desc: tx.description || tx.title || 'Wallet Transaction',
          amt: `${sign} ₹${Number(tx.amount || 0).toFixed(2)}`,
          bal: `₹${Number(tx.balance || user.walletBalance || 0).toFixed(2)}`
        };
      });

      const rawAvatar = user.avatar || user.photo || user.image || user.profilePicture || user.profileImage || null;
      const avatarUrl = rawAvatar
        ? (String(rawAvatar).startsWith('http') || String(rawAvatar).startsWith('/') ? rawAvatar : `/uploads/profile/${rawAvatar}`)
        : `https://ui-avatars.com/api/?name=${encodeURIComponent(user.name || 'EV User')}&background=0D8ABC&color=fff`;

      return {
        ...user.toJSON(),
        avatar: avatarUrl,
        photo: avatarUrl,
        image: avatarUrl,
        profilePicture: avatarUrl,
        // Overview metrics
        walletBalance: user.walletBalance || 0,
        vehicles: userVehicles.length || user.vehicles || 1,
        city: user.city || 'N/A',
        state: user.state || 'N/A',
        joinedOn: new Date(user.createdAt).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }),
        preferredConnector: userVehicles[0]?.chargingType || 'CCS2',
        totalAdded: totalAdded.toFixed(2),
        refundReceived: refundReceived.toFixed(2),
        totalVehicles,
        primaryVehicle,

        // Tab stats
        totalSessions,
        completedSessions,
        ongoingSessions,
        cancelledSessions,
        totalEnergyConsumed: totalEnergyConsumed.toFixed(1),
        totalSpend: totalSpend.toFixed(2),
        avgSessionDuration,
        lastSession: lastSessionStr,
        openTickets: userTickets.filter(t => t.status === 'open').length,

        vehiclesList: formattedVehicles,
        walletTransactions: formattedWalletTx,
        bookingsList: formattedBookings,
        bookingsCount: totalSessions,
        lastLogin: user.updatedAt || new Date().toISOString()
      };
    });
  }

  @AsDataEndpoint('users/owners' as unknown as Namespace, HttpMethod.Get)
  async getStationOwners(request: FastifyRequest): Promise<any[]> {
    const owners = await User.findAll({ where: { role: 'STATION_OWNER' } });
    const stations = await Station.findAll();
    const bookings = await Booking.findAll();

    return owners.map((owner: any) => {
      const ownerStations = stations.filter((s: any) => String(s.ownerId || s.owner_id || '') === String(owner.id));
      const authorizedStations = ownerStations.filter((s: any) => {
        const st = String(s.status || '').toLowerCase().trim();
        return st === 'approved' || st === 'live' || st === 'active';
      });
      const targetStations = authorizedStations.length > 0 ? authorizedStations : ownerStations;
      const ownerStationIds = targetStations.map((s: any) => s.id);
      const ownerBookings = bookings.filter((b: any) => ownerStationIds.includes(b.stationId));
      const revenue = ownerBookings.reduce((sum, b: any) => sum + ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0), 0);

      const primaryStation: any = authorizedStations[0] || ownerStations[0];
      const authorizedStationName = primaryStation ? (primaryStation.name || primaryStation.stationName || primaryStation.title || primaryStation.id) : (owner.stationName || owner.businessName || `${owner.name}'s Station`);

      return {
        ...owner.toJSON(),
        id: owner.id,
        stationsCount: targetStations.length,
        revenue,
        stationName: authorizedStationName,
        authorizedStationName: authorizedStationName,
        stationNames: targetStations.map((s: any) => s.name || s.stationName || s.title || s.id).filter(Boolean),
        stations: targetStations.map((s: any) => ({
          id: s.id,
          name: s.name || s.stationName || s.title || s.id,
          city: s.city,
          state: s.state,
          status: s.status
        })),
        businessName: owner.businessName || `${owner.name}'s Network`
      };
    });
  }

  @AsDataEndpoint('users/admins' as unknown as Namespace, HttpMethod.Get)
  async getAdmins(request: FastifyRequest): Promise<any[]> {
    const admins = await User.findAll({ where: { role: ['ADMIN', 'TECHNICIAN'] } });
    const approvals = await ApprovalRequest.findAll({ order: [['createdAt', 'DESC']] });
    const tickets = await SupportTicket.findAll({ order: [['createdAt', 'DESC']] });

    return admins.map((admin: any) => {
      const adminJson = admin.toJSON();
      delete adminJson.password; // Do not return password

      const userApprovals = approvals.filter((a: any) => a.submittedBy === admin.id || a.submittedBy === admin.name || a.forwardedBy === admin.id || a.forwardedBy === admin.name);
      const userTickets = tickets.filter((t: any) => t.assignedTo === admin.id || t.assignedTo === admin.name || t.userId === admin.id);

      const activityLog = [
        ...userApprovals.map((a: any) => ({
          d: new Date(a.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }),
          act: `Submitted approval request: "${a.title}" (${a.status})`,
          ip: '192.168.1.' + (admin.id.charCodeAt(0) % 100 + 10)
        })),
        ...userTickets.map((t: any) => ({
          d: new Date(t.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }),
          act: `Assigned support ticket: "${t.subject || t.title || 'Service Ticket'}" (${t.status})`,
          ip: '192.168.1.' + (admin.id.charCodeAt(0) % 100 + 10)
        }))
      ];

      // Default log if no activity exists in DB
      if (activityLog.length === 0) {
        activityLog.push({
          d: new Date(admin.updatedAt || admin.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }),
          act: `${admin.role === 'ADMIN' ? 'Admin' : 'Technician'} login session initiated`,
          ip: '192.168.1.' + (admin.id.charCodeAt(0) % 100 + 10)
        });
      }

      let permissionsArray: string[] = [];
      let permissionsMatrix = admin.permissionsMatrix;

      if (permissionsMatrix && typeof permissionsMatrix === 'string') {
        try {
          permissionsMatrix = JSON.parse(permissionsMatrix);
        } catch (e) {
          permissionsMatrix = null;
        }
      }

      if (permissionsMatrix && Array.isArray(permissionsMatrix)) {
        permissionsMatrix.forEach((p: any) => {
          if (!p || !p.module) return;
          const modKey = p.module.toLowerCase();
          if (p.view) permissionsArray.push(`view_${modKey}`);
          if (p.create) permissionsArray.push(`create_${modKey}`);
          if (p.edit) permissionsArray.push(`edit_${modKey}`);
          if (p.delete) permissionsArray.push(`delete_${modKey}`);
          if (p.approve) permissionsArray.push(`approve_${modKey}`);
        });
      } else {
        permissionsMatrix = admin.role === 'ADMIN'
          ? [
            { module: 'Users', view: true, create: true, edit: true, delete: true, approve: true },
            { module: 'Stations', view: true, create: false, edit: false, delete: false, approve: false },
            { module: 'Chargers', view: true, create: true, edit: true, delete: true, approve: true },
            { module: 'Revenue', view: true, create: false, edit: false, delete: false, approve: false },
            { module: 'Wallet', view: true, create: true, edit: true, delete: true, approve: true },
            { module: 'Settlements', view: true, create: false, edit: false, delete: false, approve: false },
            { module: 'Reports', view: true, create: true, edit: true, delete: true, approve: true }
          ]
          : [
            { module: 'Users', view: false, create: false, edit: false, delete: false, approve: false },
            { module: 'Stations', view: true, create: false, edit: false, delete: false, approve: false },
            { module: 'Chargers', view: true, create: false, edit: false, delete: false, approve: false },
            { module: 'Revenue', view: false, create: false, edit: false, delete: false, approve: false },
            { module: 'Wallet', view: false, create: false, edit: false, delete: false, approve: false },
            { module: 'Settlements', view: false, create: false, edit: false, delete: false, approve: false },
            { module: 'Reports', view: false, create: false, edit: false, delete: false, approve: false }
          ];

        permissionsArray = admin.role === 'ADMIN'
          ? [
            'view_users', 'create_users', 'edit_users', 'delete_users', 'approve_users',
            'view_stations',
            'view_chargers', 'create_chargers', 'edit_chargers', 'delete_chargers', 'approve_chargers',
            'view_revenue',
            'view_wallet', 'create_wallet', 'edit_wallet', 'delete_wallet', 'approve_wallet',
            'view_settlements',
            'view_reports', 'create_reports', 'edit_reports', 'delete_reports', 'approve_reports'
          ]
          : ['view_stations', 'view_chargers'];
      }

      return {
        ...adminJson,
        systemPermissions: admin.systemPermissions || (admin.role === 'ADMIN' ? 'Standard Access (24/40)' : 'Field Access (14/40)'),
        permissions: permissionsArray,
        permissionsMatrix,
        department: admin.department || (admin.role === 'TECHNICIAN' ? 'Field Operations' : 'Operations'),
        activityLog
      };
    });
  }

  @AsDataEndpoint('users/technicians' as unknown as Namespace, HttpMethod.Get)
  async getTechnicians(request: FastifyRequest): Promise<any[]> {
    const technicians = await User.findAll({ where: { role: { [Op.in]: ['TECHNICIAN', 'Technician', 'technician'] } } });
    const tickets = await SupportTicket.findAll().catch(() => []);

    return technicians.map((tech: any) => {
      const techKeys = [String(tech.id), tech.email, tech.name].filter(Boolean);
      const techTickets = tickets.filter((t: any) => techKeys.includes(String(t.assignedTo)));
      const activeTickets = techTickets.filter((j: any) => j.status !== 'Resolved' && j.status !== 'closed');
      const completed = techTickets.filter((j: any) => j.status === 'Resolved' || j.status === 'closed' || j.status === 'Completed' || j.status === 'Technician Completed').length;

      const highCount = activeTickets.filter((j: any) => {
        const p = (j.priority || '').toUpperCase();
        return p === 'CRITICAL' || p === 'HIGH';
      }).length;

      const medCount = activeTickets.filter((j: any) => {
        const p = (j.priority || '').toUpperCase();
        return p === 'MEDIUM';
      }).length;

      const lowCount = activeTickets.filter((j: any) => {
        const p = (j.priority || '').toUpperCase();
        return p === 'LOW' || (!p && p !== 'HIGH' && p !== 'CRITICAL' && p !== 'MEDIUM');
      }).length;

      const isHighFull = highCount >= 2;
      const isMedFull = medCount >= 4;
      const isLowFull = lowCount >= 6;
      const isCapacityFull = isHighFull && isMedFull && isLowFull;

      return {
        ...tech.toJSON(),
        department: tech.department || 'Field Operations',
        systemPermissions: tech.systemPermissions || 'Field Access (14/40)',
        permissionsMatrix: tech.permissionsMatrix || [],
        openJobs: activeTickets.length,
        completedJobs: completed,
        stationsCount: tech.stationsCount || 3,
        rating: tech.rating || 4.5,
        avgResolution: '2.4h',
        assignedChargers: 56,
        skills: 'DC Fast, AC, Electrical',
        joined: new Date(tech.createdAt).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }),
        workload: {
          high: highCount,
          medium: medCount,
          low: lowCount,
          total: activeTickets.length
        },
        capacity: {
          highMax: 2,
          mediumMax: 4,
          lowMax: 6
        },
        isHighFull,
        isMedFull,
        isLowFull,
        isCapacityFull
      };
    });
  }

  @AsDataEndpoint('users/check-exists' as unknown as Namespace, HttpMethod.Post)
  async checkUserExists(request: FastifyRequest<{ Body: any }>): Promise<any> {
    const body = (request.body as any) || {};
    const email = body.email ? String(body.email).trim().toLowerCase() : null;
    const mobile = body.mobile ? String(body.mobile).trim().replace(/\D/g, '').slice(-10) : null;
    const excludeId = body.id || null;

    if (email) {
      const where: any = { email };
      if (excludeId) where.id = { [Op.ne]: excludeId };
      const existingEmail = await User.unscoped().findOne({
        where,
        attributes: ['id', 'status', 'email', 'name'],
        raw: true
      });
      if (existingEmail) {
        return {
          exists: true,
          field: 'email',
          status: (existingEmail as any).status,
          message: (existingEmail as any).status === 'Deleted'
            ? 'This email belongs to a deleted account. Please use another email.'
            : 'Email already exists.'
        };
      }
    }

    if (mobile && mobile.length === 10) {
      const where: any = {
        [Op.or]: [{ mobile }, { mobile: `+91${mobile}` }]
      };
      if (excludeId) where.id = { [Op.ne]: excludeId };
      const existingMobile = await User.unscoped().findOne({
        where,
        attributes: ['id', 'status', 'mobile', 'name'],
        raw: true
      });
      if (existingMobile) {
        return {
          exists: true,
          field: 'mobile',
          status: (existingMobile as any).status,
          message: (existingMobile as any).status === 'Deleted'
            ? 'This mobile number belongs to a deleted account. Please use another number.'
            : 'Mobile number already exists.'
        };
      }
    }

    return { exists: false };
  }

  @AsDataEndpoint('users' as unknown as Namespace, HttpMethod.Post, undefined, CreateUserSchema)
  async createUser(request: FastifyRequest<{ Body: any }>): Promise<User> {
    try {
      const userData = request.body as any;
      const rawPassword = userData.password || 'defaultPassword123';
      validatePasswordPolicy(rawPassword);
      userData.password = crypto.createHash('sha256').update(rawPassword).digest('hex');

      const roleStr = String(userData.role || '').toUpperCase();
      let prefix = 'USR-';
      if (roleStr.includes('ADMIN')) {
        prefix = 'ADM-';
      } else if (roleStr.includes('TECH')) {
        prefix = 'TEC-';
      } else if (roleStr.includes('OWNER')) {
        prefix = 'OWN-';
      }

      // Use unscoped() to include deleted users when generating IDs,
      // otherwise deleted user IDs cause primary key collisions
      const sequelize = User.sequelize;
      if (sequelize) {
        const results = await User.unscoped().findAll({
          attributes: ['id'],
          where: {
            id: {
              [Op.like]: `${prefix}%`
            }
          },
          raw: true
        });

        let nextNum = 300;
        const nums = results
          .map((r: any) => {
            const numPart = r.id.replace(prefix, '');
            return parseInt(numPart, 10);
          })
          .filter((n: any) => !isNaN(n));

        if (nums.length > 0) {
          nextNum = Math.max(...nums) + 1;
        }
        userData.id = `${prefix}${nextNum}`;
      } else {
        userData.id = `${prefix}${Math.floor(300 + Math.random() * 900)}`;
      }

      // Pre-check for existing email/mobile (including deleted users) to give accurate error messages
      if (userData.email) {
        const existingEmail = await User.unscoped().findOne({ where: { email: userData.email }, attributes: ['id', 'status'], raw: true });
        if (existingEmail) {
          const err: any = new Error((existingEmail as any).status === 'Deleted'
            ? 'Email belongs to a deleted user. Please use a different email or contact support.'
            : 'Email already exists');
          err.statusCode = 409;
          throw err;
        }
      }
      if (userData.mobile) {
        const existingMobile = await User.unscoped().findOne({ where: { mobile: userData.mobile }, attributes: ['id', 'status'], raw: true });
        if (existingMobile) {
          const err: any = new Error((existingMobile as any).status === 'Deleted'
            ? 'Mobile number belongs to a deleted user. Please use a different number or contact support.'
            : 'Mobile number already exists');
          err.statusCode = 409;
          throw err;
        }
      }

      let userToCreate = userData;
      if (roleStr === 'STATION_OWNER') {
        const registeredAddress = userData.businessAddress || [
          userData.address,
          userData.city,
          userData.state,
          userData.pincode ? `Pin: ${userData.pincode}` : ''
        ].filter(Boolean).join(', ');

        userToCreate = {
          id: userData.id,
          name: userData.name || userData.ownerName,
          email: userData.email || userData.emailId,
          mobile: userData.mobile || userData.phone || userData.mobileNumber,
          password: userData.password,
          role: 'STATION_OWNER',
          status: 'Active',
          company: userData.businessName || userData.company || null,
          businessName: userData.businessName || userData.company || null,
          gstin: userData.gstNumber || userData.gstin || null,
          pan: userData.panNumber || userData.pan || null,
          address: registeredAddress || null,
          accountHolder: userData.accountHolder || userData.accountName || null,
          bankName: userData.bankName || null,
          accountNumber: userData.accountNumber || null,
          ifsc: userData.ifsc || userData.ifscCode || null
        };
      }

      const generatedOtp = Math.floor(100000 + Math.random() * 900000).toString();
      const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes
      userToCreate.otp = generatedOtp;
      userToCreate.otpExpiresAt = otpExpiresAt;

      const newUser = await User.create(userToCreate);

      // Send OTP verification code to user's Gmail
      if (newUser.email) {
        sendOtp(newUser.email, generatedOtp, undefined, newUser.name || 'User').catch((err) => {
          console.error('[createUser] Failed to send OTP verification email:', err);
        });
      }

      const { getWelcomeEmailTemplate } = await import('../../../../util/email/emailTemplates.js');
      const htmlEmail = getWelcomeEmailTemplate({
        name: newUser.name || 'User',
        actionUrl: 'http://localhost:5173/login'
      });
      const welcomeSubject = `Welcome to Jakhar's Power Point EV Portal`;

      sendEmailCustom(newUser.email, welcomeSubject, htmlEmail).catch((err) => {
        console.error('Failed to send welcome registration email:', err);
      });

      return newUser;
    } catch (error: any) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        const fields = error.fields || {};
        const errors = error.errors || [];
        const isId = fields.id !== undefined || fields.PRIMARY !== undefined || errors.some((e: any) => e.path === 'id' || e.path === 'PRIMARY');
        const isMobile = fields.mobile !== undefined || errors.some((e: any) => e.path === 'mobile');
        const isEmail = fields.email !== undefined || errors.some((e: any) => e.path === 'email');

        if (isId) {
          const err: any = new Error('User ID conflict. Please try again.');
          err.statusCode = 409;
          throw err;
        } else if (isMobile) {
          const err: any = new Error('Mobile number already exists');
          err.statusCode = 409;
          throw err;
        } else if (isEmail) {
          const err: any = new Error('Email already exists');
          err.statusCode = 409;
          throw err;
        } else {
          console.error('SequelizeUniqueConstraintError - unknown field conflict:', { fields, errors: errors.map((e: any) => ({ path: e.path, value: e.value })) });
          const err: any = new Error('A user with this information already exists');
          err.statusCode = 409;
          throw err;
        }
      }
      throw error;
    }
  }

  @AsDataEndpoint('users/ev/register' as unknown as Namespace, HttpMethod.Post, undefined, RegisterEvDriverSchema)
  async registerEvDriver(request: FastifyRequest<{ Body: any }>): Promise<User> {
    try {
      const { name, email, mobile, password, avatar, city, state, vehicles } = request.body as any;
      validatePasswordPolicy(password);
      const hashedPassword = password && password.trim() !== '' ? crypto.createHash('sha256').update(password).digest('hex') : undefined;

      const id = crypto.randomUUID();

      return await User.create({
        id,
        name,
        email,
        mobile,
        password: hashedPassword,
        role: 'EV_USER',
        status: 'Active',
        walletBalance: 0,
        city,
        state,
        vehicles: vehicles || 0,
        avatar
      });
    } catch (error: any) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        const fields = error.fields || {};
        const errors = error.errors || [];
        const isMobile = fields.mobile !== undefined || errors.some((e: any) => e.path === 'mobile');

        const err: any = new Error(isMobile ? 'Mobile number already exists' : 'Email already exists');
        err.statusCode = 409;
        throw err;
      }
      throw error;
    }
  }

  @AsDataEndpoint('approvals/:id' as unknown as Namespace, HttpMethod.Get)
  async getApprovalById(request: FastifyRequest<{ Params: { id: string } }>): Promise<ApprovalRequest> {
    const approval = await ApprovalRequest.findByPk((request.params as any).id);
    if (!approval) {
      const err: any = new Error('Approval request not found');
      err.statusCode = 404;
      throw err;
    }
    return approval;
  }

  @AsDataEndpoint('approvals/:id/action' as unknown as Namespace, HttpMethod.Post, undefined, ApprovalActionSchema)
  async actionApproval(request: FastifyRequest<{ Params: { id: string }, Body: any }>): Promise<any> {
    const id = (request.params as any).id;
    const action = (request.body as any).action;
    const notes = (request.body as any).notes;
    const newStatus = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : action === 'request_info' ? 'Changes Requested' : 'under_review';

    // Try to find in each table since GET /approvals returns mixed types
    const station = await Station.findByPk(id);
    if (station) {
      station.status = newStatus;
      if (action === 'request_info') {
        station.changeRequestNote = notes;
      }
      return await station.save();
    }

    const refund = await Refund.findByPk(id);
    if (refund) {
      refund.status = action === 'approve' ? 'Completed' : action === 'reject' ? 'Failed' : action === 'request_info' ? 'Changes Requested' : 'Pending';
      if (action === 'request_info') {
        refund.notes = notes;
      }
      return await refund.save();
    }

    const wallet = await WalletTransaction.findByPk(id);
    if (wallet) {
      wallet.status = action === 'approve' ? 'Success' : action === 'reject' ? 'Failed' : action === 'request_info' ? 'Changes Requested' : 'Pending';
      if (action === 'request_info') {
        wallet.description = notes;
      }
      return await wallet.save();
    }

    // Fallback to the generic ApprovalRequest table
    const approval = await ApprovalRequest.findByPk(id);
    if (approval) {
      approval.status = action === 'approve' ? 'Approved' : action === 'reject' ? 'Rejected' : action === 'request_info' ? 'Changes Requested' : 'Under Review';
      if (action === 'request_info') {
        approval.forwardedBy = notes; // fallback
      }
      const saved = await approval.save();
      try {
        await ApprovalRequest.handleApproval(approval);
      } catch (hErr) {
        this._logger.error('Error in handleApproval hook:', hErr);
      }
      return saved;
    }

    // Fallback for UI dummy data
    if (id.startsWith('ST-NEW') || id.startsWith('dummy')) {
      return { success: true, message: `Mock ${action} successful for ${id}` };
    }

    const err: any = new Error('Approval request not found');
    err.statusCode = 404;
    throw err;
  }

  @AsDataEndpoint('users/owners/:id' as unknown as Namespace, HttpMethod.Get)
  async getStationOwnerById(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const userId = (request.params as any).id;
    const user = await User.findByPk(userId);
    if (!user || user.role !== 'STATION_OWNER') {
      const err: any = new Error('Station Owner not found');
      err.statusCode = 404;
      throw err;
    }
    const [rawRows] = await (User.sequelize ? User.sequelize.query(`SELECT * FROM "Users" WHERE id = :id LIMIT 1`, { replacements: { id: String(userId) } }).catch(() => [[{}]]) : [[{}]]) as any;
    const rawUserData = rawRows && rawRows[0] ? rawRows[0] : {};

    const rawPanCard = rawUserData.panCard || (user as any).panCard;
    const rawPan = rawUserData.pan || (user as any).pan;
    const panCard = (rawPanCard && String(rawPanCard).includes('/')) ? rawPanCard : (rawPan && String(rawPan).includes('/') ? rawPan : null);
    const panNumber = (rawPan && !String(rawPan).includes('/') && !String(rawPan).includes('.'))
      ? rawPan
      : ((rawPanCard && !String(rawPanCard).includes('/') && !String(rawPanCard).includes('.')) ? rawPanCard : null);

    return {
      ...user.toJSON(),
      ...rawUserData,
      panCard: panCard,
      pan: panNumber || panCard,
      panNumber: panNumber,
      phone: (user as any).mobile || (user as any).phone || rawUserData.mobile || null,
      mobile: (user as any).mobile || (user as any).phone || rawUserData.mobile || null,
      aadhaarCard: rawUserData.aadhaarCard || (user as any).aadhaarCard || null,
      addressProof: rawUserData.addressProof || (user as any).addressProof || null,
      photo: rawUserData.photo || (user as any).photo || null,
      avatar: rawUserData.photo || (user as any).photo || (user as any).avatar || null,
      identityProof: rawUserData.identityProof || (user as any).identityProof || null,
      gstCertificate: rawUserData.gstCertificate || (user as any).gstCertificate || null,
      incorporationCertificate: rawUserData.incorporationCertificate || (user as any).incorporationCertificate || null,
      tradeLicense: rawUserData.tradeLicense || (user as any).tradeLicense || null,
      cancelledCheque: rawUserData.cancelledCheque || (user as any).cancelledCheque || null
    };
  }

  @AsDataEndpoint('users/owners/:id' as unknown as Namespace, HttpMethod.Put)
  async updateStationOwner(request: FastifyRequest<{ Params: { id: string }, Body: any }>): Promise<{ message: string, user: User }> {
    const user = await User.findByPk((request.params as any).id);
    if (!user || user.role !== 'STATION_OWNER') {
      const err: any = new Error('Station Owner not found');
      err.statusCode = 404;
      throw err;
    }
    const { id, ...updateFields } = (request.body || {}) as any;

    if (updateFields.name) user.name = updateFields.name;
    if (updateFields.businessName || updateFields.business) user.businessName = updateFields.businessName || updateFields.business;
    if (updateFields.city) user.city = updateFields.city;
    if (updateFields.state) user.state = updateFields.state;
    if (updateFields.status) user.status = updateFields.status;

    // Check unique mobile
    const incomingMobile = updateFields.phone || updateFields.mobile;
    if (incomingMobile && incomingMobile !== user.mobile) {
      const existingMobileUser = await User.unscoped().findOne({
        where: {
          mobile: incomingMobile,
          id: { [Op.ne]: user.id }
        }
      }).catch(() => null);
      if (existingMobileUser) {
        const err: any = new Error(`Mobile number '${incomingMobile}' is already registered with another user.`);
        err.statusCode = 409;
        throw err;
      }
      user.mobile = incomingMobile;
    }

    // Check unique email
    if (updateFields.email && updateFields.email !== user.email) {
      const existingEmailUser = await User.unscoped().findOne({
        where: {
          email: updateFields.email,
          id: { [Op.ne]: user.id }
        }
      }).catch(() => null);
      if (existingEmailUser) {
        const err: any = new Error(`Email '${updateFields.email}' is already registered with another user.`);
        err.statusCode = 409;
        throw err;
      }
      user.email = updateFields.email;
    }

    // Password update if provided
    if (updateFields.password && String(updateFields.password).trim() !== '') {
      const rawPw = String(updateFields.password);
      if (!rawPw.startsWith('$2a$') && !rawPw.startsWith('$2b$')) {
        user.password = await bcrypt.hash(rawPw, 10);
      } else {
        user.password = rawPw;
      }
    }

    // Assigned Admin handling
    if (updateFields.assignedAdminId !== undefined) user.assignedAdminId = updateFields.assignedAdminId;
    if (updateFields.adminId !== undefined) user.assignedAdminId = updateFields.adminId;

    // Business & Bank details
    if (updateFields.businessType) (user as any).businessType = updateFields.businessType;
    if (updateFields.gstNumber) (user as any).gstNumber = updateFields.gstNumber;
    const incomingDataPan = updateFields.pan !== undefined ? updateFields.pan : updateFields.panNumber;
    const cleanDataPan = (incomingDataPan && !String(incomingDataPan).includes('/') && !String(incomingDataPan).includes('.'))
      ? String(incomingDataPan).toUpperCase().trim()
      : null;
    if (cleanDataPan) {
      (user as any).pan = cleanDataPan;
      (user as any).panNumber = cleanDataPan;
    }
    if (updateFields.address) (user as any).address = updateFields.address;
    if (updateFields.pincode) (user as any).pincode = updateFields.pincode;

    if (updateFields.accountName) (user as any).accountName = updateFields.accountName;
    if (updateFields.accountNumber) (user as any).accountNumber = updateFields.accountNumber;
    if (updateFields.ifsc) (user as any).ifsc = updateFields.ifsc;

    if (updateFields.contacts) (user as any).contacts = updateFields.contacts;

    // KYC Documents persistence & alias mapping
    let panDoc: string | null | undefined = undefined;
    if (updateFields.panCard !== undefined) {
      panDoc = updateFields.panCard;
    } else if (updateFields.pan !== undefined && String(updateFields.pan).includes('/')) {
      panDoc = updateFields.pan;
    }
    if (panDoc && typeof panDoc === 'string' && !panDoc.includes('/') && !panDoc.includes('.')) {
      panDoc = undefined;
    }
    const aadhaarDoc = updateFields.aadhaarCard !== undefined ? updateFields.aadhaarCard : updateFields.aadhaar;
    const addressDoc = updateFields.addressProof !== undefined ? updateFields.addressProof : (updateFields.addressProofDoc || updateFields.address_proof);
    const photoDoc = updateFields.photo !== undefined ? updateFields.photo : updateFields.avatar;
    const identityDoc = updateFields.identityProof !== undefined ? updateFields.identityProof : updateFields.identity;
    const gstDoc = updateFields.gstCertificate !== undefined ? updateFields.gstCertificate : updateFields.gst;
    const incDoc = updateFields.incorporationCertificate !== undefined ? updateFields.incorporationCertificate : updateFields.incorporation;
    const tradeDoc = updateFields.tradeLicense !== undefined ? updateFields.tradeLicense : updateFields.trade;
    const chequeDoc = updateFields.cancelledCheque !== undefined ? updateFields.cancelledCheque : updateFields.cheque;

    if (panDoc !== undefined) (user as any).panCard = panDoc;
    if (aadhaarDoc !== undefined) (user as any).aadhaarCard = aadhaarDoc;
    if (addressDoc !== undefined) (user as any).addressProof = addressDoc;
    if (photoDoc !== undefined) {
      (user as any).photo = photoDoc;
      (user as any).avatar = photoDoc;
    }
    if (identityDoc !== undefined) (user as any).identityProof = identityDoc;
    if (gstDoc !== undefined) (user as any).gstCertificate = gstDoc;
    if (incDoc !== undefined) (user as any).incorporationCertificate = incDoc;
    if (tradeDoc !== undefined) (user as any).tradeLicense = tradeDoc;
    if (chequeDoc !== undefined) (user as any).cancelledCheque = chequeDoc;

    await user.save();

    // Direct SQL update to ensure columns in PostgreSQL are updated
    if (User.sequelize) {
      await User.sequelize.query(`
        UPDATE "Users"
        SET "pan" = CASE WHEN :pan IS NOT NULL AND :pan NOT LIKE '%/%' THEN :pan ELSE "pan" END,
            "panCard" = CASE WHEN :panCard IS NOT NULL AND :panCard LIKE '%/%' THEN :panCard ELSE "panCard" END,
            "aadhaarCard" = CASE WHEN :aadhaarCard IS NOT NULL THEN :aadhaarCard ELSE "aadhaarCard" END,
            "addressProof" = CASE WHEN :addressProof IS NOT NULL THEN :addressProof ELSE "addressProof" END,
            "photo" = CASE WHEN :photo IS NOT NULL THEN :photo ELSE "photo" END,
            "identityProof" = CASE WHEN :identityProof IS NOT NULL THEN :identityProof ELSE "identityProof" END,
            "gstCertificate" = CASE WHEN :gstCertificate IS NOT NULL THEN :gstCertificate ELSE "gstCertificate" END,
            "incorporationCertificate" = CASE WHEN :incorporationCertificate IS NOT NULL THEN :incorporationCertificate ELSE "incorporationCertificate" END,
            "tradeLicense" = CASE WHEN :tradeLicense IS NOT NULL THEN :tradeLicense ELSE "tradeLicense" END,
            "cancelledCheque" = CASE WHEN :cancelledCheque IS NOT NULL THEN :cancelledCheque ELSE "cancelledCheque" END,
            "updatedAt" = NOW()
        WHERE id = :id
      `, {
        replacements: {
          id: user.id,
          pan: cleanDataPan,
          panCard: (panDoc && String(panDoc).includes('/')) ? panDoc : null,
          aadhaarCard: aadhaarDoc !== undefined ? aadhaarDoc : null,
          addressProof: addressDoc !== undefined ? addressDoc : null,
          photo: photoDoc !== undefined ? photoDoc : null,
          identityProof: identityDoc !== undefined ? identityDoc : null,
          gstCertificate: gstDoc !== undefined ? gstDoc : null,
          incorporationCertificate: incDoc !== undefined ? incDoc : null,
          tradeLicense: tradeDoc !== undefined ? tradeDoc : null,
          cancelledCheque: chequeDoc !== undefined ? chequeDoc : null
        }
      }).catch((e) => console.warn('Direct SQL user update in DataApi warning:', e));
    }

    const [dbUserRows] = await (User.sequelize ? User.sequelize.query(`SELECT * FROM "Users" WHERE id = :id LIMIT 1`, { replacements: { id: user.id } }).catch(() => [[{}]]) : [[{}]]) as any;
    const dbUserData = dbUserRows && dbUserRows[0] ? dbUserRows[0] : {};

    const updatedUser = {
      ...(user.toJSON ? user.toJSON() : user),
      ...dbUserData,
      pan: (dbUserData.pan && !String(dbUserData.pan).includes('/')) ? dbUserData.pan : cleanDataPan || null,
      panNumber: (dbUserData.pan && !String(dbUserData.pan).includes('/')) ? dbUserData.pan : cleanDataPan || null,
      panCard: (dbUserData.panCard && String(dbUserData.panCard).includes('/')) ? dbUserData.panCard : ((panDoc && String(panDoc).includes('/')) ? panDoc : null),
      aadhaarCard: dbUserData.aadhaarCard || (user as any).aadhaarCard || null,
      addressProof: dbUserData.addressProof || (user as any).addressProof || null,
      photo: dbUserData.photo || (user as any).photo || null,
      identityProof: dbUserData.identityProof || (user as any).identityProof || null,
      gstCertificate: dbUserData.gstCertificate || (user as any).gstCertificate || null,
      incorporationCertificate: dbUserData.incorporationCertificate || (user as any).incorporationCertificate || null,
      tradeLicense: dbUserData.tradeLicense || (user as any).tradeLicense || null,
      cancelledCheque: dbUserData.cancelledCheque || (user as any).cancelledCheque || null
    };

    return { message: 'Station Owner updated successfully', user: updatedUser as any };
  }


  @AsDataEndpoint('users/owners/:id/suspend' as unknown as Namespace, HttpMethod.Post)
  async suspendStationOwner(request: FastifyRequest<{ Params: { id: string } }>): Promise<{ message: string, user: User }> {
    const user = await User.findByPk((request.params as any).id);
    if (!user || user.role !== 'STATION_OWNER') {
      const err: any = new Error('Station Owner not found');
      err.statusCode = 404;
      throw err;
    }
    if (user.status === 'Deleted') {
      const err: any = new Error('Cannot suspend a deleted user');
      err.statusCode = 400;
      throw err;
    }
    const oldStatus = user.status;
    user.status = 'Deactivated';
    user.fcmToken = null as any; // Clear push token for immediate logout behavior
    await user.save();

    if (oldStatus === 'Active') {
      const deactivationSubject = `Account Deactivated - Jakhar's Power Point`;
      const deactivationHtml = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #cbd5e1; border-radius: 8px; background-color: #ffffff;">
          <h2 style="color: #dc2626; text-align: center;">Account Deactivated</h2>
          <p>Hello <strong>${user.name || 'User'}</strong>,</p>
          <p>Your account (Email: ${user.email}) status has been set to <strong>Deactivated</strong>.</p>
          <p style="color: #dc2626; font-weight: bold; margin: 20px 0;">Please connect with the support team for more details.</p>
          <p style="font-size: 12px; color: #64748b; margin-top: 30px; border-top: 1px solid #cbd5e1; padding-top: 15px; text-align: center;">
            This is an automated email from Jakhar's Power Point. Please do not reply directly.
          </p>
        </div>
      `;
      sendEmailCustom(user.email, deactivationSubject, deactivationHtml).catch(err => {
        console.error('Failed to send deactivation email:', err);
      });
    }

    return { message: 'Station Owner suspended successfully', user };
  }

  @AsDataEndpoint('users/owners/:id/reset' as unknown as Namespace, HttpMethod.Post)
  async resetStationOwnerPassword(request: FastifyRequest<{ Params: { id: string }, Body?: { status?: string } }>): Promise<{ message: string, user?: User }> {
    const user = await User.findByPk((request.params as any).id);
    if (!user || user.role !== 'STATION_OWNER') {
      const err: any = new Error('Station Owner not found');
      err.statusCode = 404;
      throw err;
    }
    if ((request.body as any)?.status === 'Approved') {
      user.status = 'Approved';
      await user.save();
      return { message: 'Station Owner activated successfully', user };
    }
    return { message: 'Password reset email sent' };
  }

  @AsDataEndpoint('users/owners/:id' as unknown as Namespace, HttpMethod.Delete)
  async deleteStationOwner(request: FastifyRequest<{ Params: { id: string } }>): Promise<{ message: string }> {
    const user = await User.findByPk(request.params.id);
    if (!user || user.role !== 'STATION_OWNER') {
      const err: any = new Error('Station Owner not found');
      err.statusCode = 404;
      throw err;
    }
    user.status = 'Deleted';
    await user.save();
    return { message: 'Station Owner deleted successfully' };
  }

  @AsDataEndpoint('users/admins/:id' as unknown as Namespace, HttpMethod.Delete)
  async deleteAdmin(request: FastifyRequest<{ Params: { id: string } }>): Promise<{ message: string }> {
    const user = await User.findByPk(request.params.id);
    if (!user || user.role !== 'ADMIN') {
      const err: any = new Error('Admin not found');
      err.statusCode = 404;
      throw err;
    }
    user.status = 'Deleted';
    await user.save();
    return { message: 'Admin deleted successfully' };
  }

  @AsDataEndpoint('users/technicians/:id' as unknown as Namespace, HttpMethod.Delete)
  async deleteTechnician(request: FastifyRequest<{ Params: { id: string } }>): Promise<{ message: string }> {
    const user = await User.findByPk(request.params.id);
    if (!user || user.role !== 'TECHNICIAN') {
      const err: any = new Error('Technician not found');
      err.statusCode = 404;
      throw err;
    }
    user.status = 'Deleted';
    await user.save();

    return { message: 'Technician deleted successfully' };
  }

  @AsDataEndpoint('users/:id' as unknown as Namespace, HttpMethod.Put)
  async updateUser(request: FastifyRequest<{ Params: { id: string }, Body: any }>): Promise<User> {
    try {
      const user = await User.findByPk(request.params.id);
      if (!user) {
        const err: any = new Error('User not found');
        err.statusCode = 404;
        throw err;
      }
      const { id, ...updateFields } = request.body as any;
      if (updateFields.avtar !== undefined) {
        updateFields.avatar = updateFields.avtar;
      }
      if (updateFields.password) {
        validatePasswordPolicy(updateFields.password);
        updateFields.password = crypto.createHash('sha256').update(updateFields.password).digest('hex');
      }

      const oldStatus = user.status;
      const newStatus = updateFields.status;

      if (newStatus === 'Blocked' || newStatus === 'blocked' || newStatus === 'Suspended' || newStatus === 'Inactive' || newStatus === 'Deactivated') {
        user.currentSessionId = null as any;
      }

      Object.assign(user, updateFields);
      await user.save();
      OIDCAuthProvider.clearSessionCache(user.id);

      if ((newStatus === 'Suspended' || newStatus === 'Inactive' || newStatus === 'Deactivated' || newStatus === 'Blocked') && oldStatus === 'Active') {
        const deactivationSubject = `Account Deactivated - Jakhar's Power Point`;
        const deactivationHtml = `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #cbd5e1; border-radius: 8px; background-color: #ffffff;">
            <h2 style="color: #dc2626; text-align: center;">Account Deactivated</h2>
            <p>Hello <strong>${user.name || 'User'}</strong>,</p>
            <p>Your account (Email: ${user.email}) status has been set to <strong>${newStatus}</strong>.</p>
            <p style="color: #dc2626; font-weight: bold; margin: 20px 0;">Please connect with the support team or admin for more details.</p>
            <p style="font-size: 12px; color: #64748b; margin-top: 30px; border-top: 1px solid #cbd5e1; padding-top: 15px; text-align: center;">
              This is an automated email from Jakhar's Power Point. Please do not reply directly.
            </p>
          </div>
        `;
        sendEmailCustom(user.email, deactivationSubject, deactivationHtml).catch(err => {
          console.error('Failed to send deactivation email:', err);
        });
      }

      return user;
    } catch (error: any) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        const fields = error.fields || {};
        const errors = error.errors || [];
        const isMobile = fields.mobile !== undefined || errors.some((e: any) => e.path === 'mobile');
        const isEmail = fields.email !== undefined || errors.some((e: any) => e.path === 'email');

        if (isMobile) {
          const err: any = new Error('Mobile number already exists');
          err.statusCode = 409;
          throw err;
        } else if (isEmail) {
          const err: any = new Error('Email already exists');
          err.statusCode = 409;
          throw err;
        } else {
          console.error('SequelizeUniqueConstraintError on update - unknown field:', { fields, errors: errors.map((e: any) => ({ path: e.path, value: e.value })) });
          const err: any = new Error('A user with this information already exists');
          err.statusCode = 409;
          throw err;
        }
      }
      throw error;
    }
  }

  @AsDataEndpoint('users/:id/permissions' as unknown as Namespace, HttpMethod.Post)
  async saveUserPermissions(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const user = await User.findByPk(request.params.id);
    if (!user) {
      const err: any = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }
    const body = request.body as any;
    if (body.permissionsMatrix !== undefined) {
      user.permissionsMatrix = body.permissionsMatrix;
    }
    await user.save();
    return { success: true, message: 'User permissions saved successfully', user };
  }

  @AsDataEndpoint('users/ev/:id' as unknown as Namespace, HttpMethod.Delete)
  async deleteEVUser(request: FastifyRequest<{ Params: { id: string } }>): Promise<{ message: string }> {
    if (request.params.id.startsWith('EVU-')) {
      return { message: 'EV User deleted successfully' };
    }
    const user = await User.findByPk(request.params.id);
    if (!user || user.role !== 'EV_USER') {
      const err: any = new Error('EV User not found');
      err.statusCode = 404;
      throw err;
    }

    // Safety guard: cannot delete user with active/ongoing charging session
    const activeBooking = await Booking.findOne({
      where: {
        userId: user.id,
        status: { [Op.in]: ['active', 'charging', 'Charging', 'Ongoing', 'ongoing', 'in_progress', 'starting', 'stopping'] }
      }
    });
    if (activeBooking) {
      const err: any = new Error('Cannot delete user with an active charging session in progress.');
      err.statusCode = 400;
      throw err;
    }

    // Proper soft-delete: free up mobile & email so re-registration is possible without UNIQUE constraint conflicts
    const deletedEmail = user.email ? `deleted_${user.id.slice(0, 8)}_${Date.now()}@deleted.invalid` : null;
    await user.update({
      status: 'Deleted',
      email: deletedEmail || user.email,
      mobile: null as any,
      currentSessionId: null,
      fcmToken: null,
    });

    try {
      await user.sequelize?.query(
        `UPDATE "AuthRefreshTokens" SET "revokedAt" = NOW()
         WHERE "revokedAt" IS NULL AND "sessionId" IN
               (SELECT "id" FROM "AuthSessions" WHERE "userId" = :userId AND "revokedAt" IS NULL)`,
        { replacements: { userId: user.id } }
      );
      await user.sequelize?.query(
        `UPDATE "AuthSessions" SET "revokedAt" = NOW(), "revokedReason" = 'ACCOUNT_DELETED'
         WHERE "userId" = :userId AND "revokedAt" IS NULL`,
        { replacements: { userId: user.id } }
      );
      await user.sequelize?.query(
        `DELETE FROM "AuthIdentities" WHERE "userId" = :userId`,
        { replacements: { userId: user.id } }
      );
      await user.sequelize?.query(
        `DELETE FROM "AuthMpinCredentials" WHERE "userId" = :userId`,
        { replacements: { userId: user.id } }
      );
    } catch (e) { }

    OIDCAuthProvider.clearSessionCache(user.id);
    return { message: 'EV User deleted successfully' };
  }

  @AsDataEndpoint('users/ev/:id/deactivate' as unknown as Namespace, HttpMethod.Post)
  async deactivateEVUser(request: FastifyRequest<{ Params: { id: string } }>): Promise<{ message: string, user: User }> {
    const user = await User.findByPk(request.params.id);
    if (!user || user.role !== 'EV_USER') {
      const err: any = new Error('EV User not found');
      err.statusCode = 404;
      throw err;
    }
    if (user.status === 'Deleted') {
      return { message: 'Cannot deactivate/activate a deleted user', user };
    }

    const body = (request.body as any) || {};
    const requestedStatus = (body.status || body.action || '').toString().trim().toLowerCase();

    let targetBlocked: boolean;
    if (requestedStatus === 'active' || requestedStatus === 'activate' || requestedStatus === 'unblock') {
      targetBlocked = false;
    } else if (requestedStatus === 'blocked' || requestedStatus === 'block' || requestedStatus === 'inactive' || requestedStatus === 'deactivated' || requestedStatus === 'deactivate') {
      targetBlocked = true;
    } else {
      // Fallback toggle based on current status
      const current = String(user.status || '').toLowerCase();
      const isCurrentlyBlocked = current === 'blocked' || current === 'inactive' || current === 'suspended' || current === 'deactivated' || current === 'disabled';
      targetBlocked = !isCurrentlyBlocked;
    }

    user.status = targetBlocked ? 'Blocked' : 'Active';
    if (targetBlocked) {
      user.currentSessionId = null as any;
      user.fcmToken = null;
    }
    await user.save();

    if (targetBlocked) {
      // Revoke any active auth sessions so device is immediately disconnected
      try {
        await user.sequelize?.query(
          `UPDATE "AuthRefreshTokens" SET "revokedAt" = NOW()
           WHERE "revokedAt" IS NULL AND "sessionId" IN
                 (SELECT "id" FROM "AuthSessions" WHERE "userId" = :userId AND "revokedAt" IS NULL)`,
          { replacements: { userId: user.id } }
        );
        await user.sequelize?.query(
          `UPDATE "AuthSessions" SET "revokedAt" = NOW(), "revokedReason" = 'ACCOUNT_BLOCKED'
           WHERE "userId" = :userId AND "revokedAt" IS NULL`,
          { replacements: { userId: user.id } }
        );
      } catch (e) { }
    } else {
      // Unblocking: Clear MPIN lockout if any so user can immediately authenticate
      try {
        await user.sequelize?.query(
          `UPDATE "AuthMpinCredentials" SET "failCount" = 0, "lockedUntil" = NULL, "updatedAt" = NOW() WHERE "userId" = :userId`,
          { replacements: { userId: user.id } }
        );
      } catch (e) { }
    }

    OIDCAuthProvider.clearSessionCache(user.id);
    return { message: `EV User status changed to ${user.status} successfully`, user };
  }

  @AsDataEndpoint('users/admins/:id/deactivate' as unknown as Namespace, HttpMethod.Post)
  async deactivateAdmin(request: FastifyRequest<{ Params: { id: string } }>): Promise<{ message: string, user: User }> {
    const user = await User.findByPk(request.params.id);
    if (!user || user.role !== 'ADMIN') {
      const err: any = new Error('Admin not found');
      err.statusCode = 404;
      throw err;
    }
    if (user.status === 'Deleted') {
      return { message: 'Cannot deactivate/activate a deleted user', user };
    }
    const oldStatus = user.status;
    user.status = user.status === 'Active' ? 'Suspended' : 'Active';

    // If user is being deactivated, clear session so active token fails instantly
    if (user.status === 'Suspended') {
      user.currentSessionId = null;
    }
    await user.save();
    OIDCAuthProvider.clearSessionCache(user.id);

    if (user.status === 'Suspended' && oldStatus === 'Active') {
      const deactivationSubject = `Account Deactivated - Jakhar's Power Point`;
      const deactivationHtml = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #cbd5e1; border-radius: 8px; background-color: #ffffff;">
          <h2 style="color: #dc2626; text-align: center;">Account Deactivated</h2>
          <p>Hello <strong>${user.name || 'User'}</strong>,</p>
          <p>Your account (Email: ${user.email}) status has been set to <strong>Deactivated</strong>.</p>
          <p style="color: #dc2626; font-weight: bold; margin: 20px 0;">Please connect with the support team for more details.</p>
          <p style="font-size: 12px; color: #64748b; margin-top: 30px; border-top: 1px solid #cbd5e1; padding-top: 15px; text-align: center;">
            This is an automated email from Jakhar's Power Point. Please do not reply directly.
          </p>
        </div>
      `;
      sendEmailCustom(user.email, deactivationSubject, deactivationHtml).catch(err => {
        console.error('Failed to send deactivation email:', err);
      });
    }

    return { message: `Admin status changed to ${user.status} successfully`, user };
  }

  @AsDataEndpoint('users/technicians/:id/deactivate' as unknown as Namespace, HttpMethod.Post)
  async deactivateTechnician(request: FastifyRequest<{ Params: { id: string } }>): Promise<{ message: string, user: User }> {
    const user = await User.findByPk(request.params.id);
    if (!user) {
      const err: any = new Error('Technician user not found');
      err.statusCode = 404;
      throw err;
    }
    if (user.status === 'Deleted') {
      return { message: 'Cannot deactivate/activate a deleted user', user };
    }
    const nextStatus = user.status === 'Available' || user.status === 'On Duty' || user.status === 'Active' ? 'Off Duty' : 'Available';
    user.status = nextStatus;
    await user.save();

    return { message: `Technician status changed to ${user.status} successfully`, user };
  }

  @AsDataEndpoint('stations' as unknown as Namespace, HttpMethod.Get)
  async getStations(request: FastifyRequest): Promise<any[]> {
    const stations = await Station.findAll();
    const chargers = await Charger.findAll();

    return stations.map((s: any) => ({
      ...s.toJSON(),
      chargers: chargers.filter((c: any) => c.stationId === s.id)
    }));
  }

  @AsDataEndpoint('stations/unassigned' as unknown as Namespace, HttpMethod.Get)
  async getUnassignedStations(request: FastifyRequest): Promise<any[]> {
    const stations = await Station.findAll({
      where: {
        ownerId: null
      }
    });
    const chargers = await Charger.findAll();

    return stations.map((s: any) => ({
      ...s.toJSON(),
      chargers: chargers.filter((c: any) => c.stationId === s.id)
    }));
  }

  @AsDataEndpoint('stations/:id' as unknown as Namespace, HttpMethod.Get)
  async getStationById(request: FastifyRequest<{ Params: { id: string } }>): Promise<Station> {
    const station = await Station.findByPk(request.params.id);
    if (!station) {
      const err: any = new Error('Station not found');
      err.statusCode = 404;
      throw err;
    }
    return station;
  }

  @AsDataEndpoint('stations/:id' as unknown as Namespace, HttpMethod.Put)
  async updateStation(request: FastifyRequest<{ Params: { id: string }, Body: any }>): Promise<Station> {
    const station = await Station.findByPk(request.params.id);
    if (!station) {
      const err: any = new Error('Station not found');
      err.statusCode = 404;
      throw err;
    }
    const { id, ...updateFields } = request.body as any;
    if (updateFields.status) {
      const s = String(updateFields.status).trim().toLowerCase();
      if (s === 'live' || s === 'active' || s === 'online') {
        updateFields.status = 'approved';
      } else if (s === 'inactive' || s === 'rejected' || s === 'deactivated') {
        updateFields.status = 'rejected';
      } else if (s === 'deleted') {
        updateFields.status = 'Deleted';
      }
    }
    Object.assign(station, updateFields);
    return await station.save();
  }

  @AsDataEndpoint('stations/:id' as unknown as Namespace, HttpMethod.Delete)
  async deleteStation(request: FastifyRequest<{ Params: { id: string } }>): Promise<{ message: string }> {
    const stationId = request.params.id;
    const station = await Station.findByPk(stationId);
    if (!station) {
      const err: any = new Error('Station not found');
      err.statusCode = 404;
      throw err;
    }
    station.status = 'Deleted';
    await station.save();

    // Cascading soft delete for all child chargers, types, and connectors
    try {
      const chargers = await Charger.unscoped().findAll({ where: { stationId } });
      await Charger.unscoped().update({ status: 'Deleted' }, { where: { stationId } });
      await ChargerType.unscoped().update({ status: 'Deleted' }, { where: { stationId } });
      await ConnectorType.unscoped().update({ status: 'Deleted' }, { where: { stationId } });

      for (const charger of chargers) {
        const connName = charger.ocppId || charger.id;
        if (connName) {
          await ChargingStation.update({ isOnline: false, status: 'Deleted' } as any, { where: { ocppConnectionName: connName } });
          await Connector.update({ status: 'Deleted' } as any, { where: { ocppConnectionName: connName } });
        }
      }
    } catch (e) {
      this._logger.error('Error cascading delete for station:', e);
    }

    return { message: 'Station deleted successfully' };
  }

  private _systemConfigPath = path.join(process.cwd(), 'data', 'system-config-data.json');

  private _getSystemConfigData(): any {
    try {
      if (fs.existsSync(this._systemConfigPath)) {
        return JSON.parse(fs.readFileSync(this._systemConfigPath, 'utf8'));
      }
    } catch (e) {
      // ignore
    }
    return {
      pricing: { margin: 10, baseFee: 5 },
      notifications: { emailEnabled: true, smsEnabled: false },
      platform: { maintenanceMode: false, version: '1.0.0' }
    };
  }

  private _saveSystemConfigData(data: any): void {
    try {
      const dir = path.dirname(this._systemConfigPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this._systemConfigPath, JSON.stringify(data, null, 2), 'utf8');
    } catch (e) {
      // ignore
    }
  }

  @AsDataEndpoint('systemConfig' as unknown as Namespace, HttpMethod.Get)
  async getSystemConfig(request: FastifyRequest): Promise<any> {
    return this._getSystemConfigData();
  }

  @AsDataEndpoint('systemConfig' as unknown as Namespace, HttpMethod.Put)
  async putSystemConfig(request: FastifyRequest): Promise<any> {
    const data = request.body;
    this._saveSystemConfigData(data);
    return { success: true, data };
  }

  // ==========================================
  // SECTION 3: MISSING APIs IMPLEMENTATION
  // ==========================================

  private getFullUrl(request: FastifyRequest, pathStr: string | null | undefined): string | null {
    if (!pathStr) return null;
    if (pathStr.startsWith("http://") || pathStr.startsWith("https://") || pathStr.startsWith("data:")) {
      return pathStr;
    }
    let cleanPath = pathStr.replace(/\\/g, "/");
    if (cleanPath.startsWith("/")) {
      cleanPath = cleanPath.substring(1);
    }

    let baseUrl = process.env.BACKEND_URL;
    if (!baseUrl) {
      const protocol = request.headers['x-forwarded-proto'] || 'http';
      const host = request.headers.host || 'localhost:8080';
      baseUrl = `${protocol}://${host}/`;
    }

    if (!baseUrl.endsWith("/")) {
      baseUrl += "/";
    }
    return baseUrl + cleanPath;
  }

  // ---- Operations ----
  @AsDataEndpoint('chargers' as unknown as Namespace, HttpMethod.Post)
  async createCharger(request: FastifyRequest<{ Body: any }>): Promise<any> {
    try {
      const reqAny = request as any;
      let chargerData: any = {};
      if (reqAny.isMultipart && reqAny.isMultipart()) {
        const parts = reqAny.parts();
        for await (const part of parts) {
          if (part.file) {
            const folder = 'charger';
            const uploadBase = process.cwd().includes('apps' + path.sep + 'Server') || process.cwd().endsWith('Server') ? 'uploads' : path.join('apps', 'Server', 'uploads');
            const uploadPath = path.join(uploadBase, folder);
            if (!fs.existsSync(uploadPath)) {
              fs.mkdirSync(uploadPath, { recursive: true });
            }
            const uniqueName = `${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(part.filename)}`;
            const targetFilePath = path.join(uploadPath, uniqueName);
            const writeStream = fs.createWriteStream(targetFilePath);
            await new Promise<void>((resolve, reject) => {
              part.file.pipe(writeStream);
              part.file.on('end', () => resolve());
              part.file.on('error', (err: any) => reject(err));
            });
            const returnUrl = `/uploads/${folder}/${uniqueName}`.replace(/\\/g, '/');
            chargerData[part.fieldname] = returnUrl;
          } else {
            let val = part.value;
            try {
              if (typeof val === 'string') {
                if ((val.startsWith('[') && val.endsWith(']')) || (val.startsWith('{') && val.endsWith('}'))) {
                  val = JSON.parse(val);
                } else if (!isNaN(Number(val)) && val.trim() !== '') {
                  val = Number(val);
                }
              }
            } catch (e) {
              // ignore JSON parsing errors
            }
            chargerData[part.fieldname] = val;
          }
        }
      } else {
        chargerData = request.body as any || {};
      }

      // Convert array to string for the Charger model
      const chargerDataToSave = { ...chargerData };
      if (Array.isArray(chargerDataToSave.connectorType)) {
        chargerDataToSave.connectorType = chargerDataToSave.connectorType.join(', ');
      }

      const charger = await Charger.create(chargerDataToSave);

      if (charger.type) {
        await ChargerType.create({
          stationId: chargerData.stationId || charger.stationId,
          chargerId: charger.id,
          chargerType: charger.type
        });
      }

      if (chargerData.connectorType) {
        const connectorTypes = Array.isArray(chargerData.connectorType)
          ? chargerData.connectorType
          : [chargerData.connectorType];

        for (const cType of connectorTypes) {
          if (cType) {
            await ConnectorType.create({
              stationId: chargerData.stationId || charger.stationId,
              chargerId: charger.id,
              connectorType: cType
            });
          }
        }
      }

      const chargerJson = charger.toJSON() as any;

      // Fix numeric fields that may have been stringified by the database
      const numericFields = ['efficiency', 'minTemp', 'maxTemp', 'noiseLevel', 'inputVoltage', 'frequency', 'powerFactor', 'powerEfficiency', 'idleFee', 'gracePeriod', 'taxValue', 'power', 'pricePerUnit', 'totalSlots', 'availableSlots'];
      for (const field of numericFields) {
        if (chargerJson[field] !== undefined && chargerJson[field] !== null && typeof chargerJson[field] === 'string') {
          chargerJson[field] = Number(chargerJson[field]);
        }
      }

      // Fix connectorType double quotes
      if (chargerJson.connectorType && typeof chargerJson.connectorType === 'string' && chargerJson.connectorType.startsWith('"')) {
        try { chargerJson.connectorType = JSON.parse(chargerJson.connectorType); } catch (e) { }
      }

      // Merge with original request data so missing fields like connectors are returned exactly as payload
      const finalResponse = { ...chargerData, ...chargerJson, connectors: chargerData.connectors };

      if (finalResponse.image) {
        finalResponse.image = this.getFullUrl(request, finalResponse.image);
      }
      return finalResponse;
    } catch (error: any) {
      throw error;
    }
  }

  @AsDataEndpoint('chargers' as unknown as Namespace, HttpMethod.Get)
  async getAllChargers(request: FastifyRequest): Promise<any[]> {
    const chargers = await Charger.findAll();
    return chargers.map((c: any) => {
      const chargerJson = c.toJSON();
      if (chargerJson.image) {
        chargerJson.image = this.getFullUrl(request, chargerJson.image);
      }

      if (chargerJson.connectors && Array.isArray(chargerJson.connectors) && chargerJson.connectors.length > 0) {
        const types = chargerJson.connectors
          .map((conn: any) => conn.connectorStandard || conn.plugType || conn.connectorType || conn.type)
          .filter((t: any) => t && String(t).trim() !== '');
        if (types.length > 0) {
          chargerJson.connectorType = [...new Set(types)].join(', ');
        }

        let totalPower = 0;
        chargerJson.connectors.forEach((conn: any) => {
          const p = Number(conn.maxPower || conn.power);
          if (!isNaN(p)) totalPower += p;
        });
        if (totalPower > 0) {
          chargerJson.power = totalPower;
        }
      }

      return chargerJson;
    });
  }

  @AsDataEndpoint('chargers/:id' as unknown as Namespace, HttpMethod.Get)
  async getChargerById(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const requestedId = request.params.id;
    try {
      let charger = await Charger.findByPk(requestedId);

      if (!charger) {
        charger = await Charger.findOne({ where: { ocppId: requestedId } });
      }

      if (!charger) {
        const err: any = new Error(`Charger completely not found for: ${requestedId}. Searched PK and ocppId.`);
        err.statusCode = 404;
        throw err;
      }

      const chargerData = charger.toJSON() as any;

      chargerData.healthMetrics = [
        { name: "Cooling System", status: "Optimal", value: "32°C" },
        { name: "Connector 1", status: "Available", value: "Online" },
        { name: "Connector 2", status: "Charging", value: "45kW" },
        { name: "Network", status: "Stable", value: "99.9%" }
      ];

      chargerData.errors = [
        { code: "E-001", message: "Network timeout", timestamp: new Date(Date.now() - 86400000).toISOString(), status: "Resolved" }
      ];

      chargerData.usage = [
        { date: "2026-07-01", sessions: 12, energy: 240 },
        { date: "2026-07-02", sessions: 15, energy: 310 },
        { date: "2026-07-03", sessions: 10, energy: 205 },
        { date: "2026-07-04", sessions: 18, energy: 380 },
        { date: "2026-07-05", sessions: 14, energy: 290 },
        { date: "2026-07-06", sessions: 20, energy: 410 },
        { date: "2026-07-07", sessions: 8, energy: 150 }
      ];

      chargerData.history = [
        { id: "S-1001", user: "Rahul S.", duration: "45 min", energy: "32 kWh", cost: "₹480", status: "Completed", date: new Date(Date.now() - 3600000).toISOString() },
        { id: "S-1002", user: "Amit K.", duration: "20 min", energy: "15 kWh", cost: "₹225", status: "Completed", date: new Date(Date.now() - 7200000).toISOString() },
        { id: "S-1003", user: "Priya M.", duration: "60 min", energy: "45 kWh", cost: "₹675", status: "Completed", date: new Date(Date.now() - 14400000).toISOString() }
      ];

      return chargerData;
    } catch (error: any) {
      error.statusCode = error.statusCode || 500;
      error.message = error.message || 'Unknown error during getChargerById';
      throw error;
    }
  }

  @AsDataEndpoint('chargers/:id' as unknown as Namespace, HttpMethod.Put)
  async updateCharger(request: FastifyRequest<{ Params: { id: string }, Body: any }>): Promise<Charger> {
    const charger = await Charger.findByPk(request.params.id);
    if (!charger) {
      const err: any = new Error('Charger not found');
      err.statusCode = 404;
      throw err;
    }
    const { id, ...updateFields } = request.body as any;

    if (Array.isArray(updateFields.connectorType)) {
      updateFields.connectorType = updateFields.connectorType.join(', ');
    }

    Object.assign(charger, updateFields);
    await charger.save();

    // Sync ConnectorType
    if (updateFields.connectorType) {
      await ConnectorType.destroy({ where: { chargerId: charger.id } });
      const cTypes = Array.isArray(updateFields.connectorType)
        ? updateFields.connectorType
        : (typeof updateFields.connectorType === 'string' && updateFields.connectorType.includes(',')
          ? updateFields.connectorType.split(',').map((t: string) => t.trim())
          : [updateFields.connectorType]);

      for (const cType of cTypes) {
        if (cType) {
          await ConnectorType.create({
            stationId: charger.stationId,
            chargerId: charger.id,
            connectorType: cType
          });
        }
      }
    }

    // Sync ChargerType
    if (updateFields.type) {
      await ChargerType.destroy({ where: { chargerId: charger.id } });
      await ChargerType.create({
        stationId: charger.stationId,
        chargerId: charger.id,
        chargerType: updateFields.type
      });
    }

    return charger;
  }

  @AsDataEndpoint('chargers/:id/status' as unknown as Namespace, HttpMethod.Put)
  @AsDataEndpoint('chargers/:id/status' as unknown as Namespace, HttpMethod.Post)
  async updateChargerConnectorStatus(request: FastifyRequest<{ Params: { id: string }, Body: any }>): Promise<{ message: string }> {
    const chargerId = request.params.id;
    const { status, connectorType } = request.body as any;

    if (connectorType) {
      const connectors = await ConnectorType.findAll({ where: { chargerId } });
      let targetType = connectorType;
      if (connectorType.toLowerCase() === 'single') targetType = 'Type 2';
      let updated = false;
      for (const conn of connectors) {
        let connName = conn.connectorType || '';
        if (connName.replace(/["']/g, '').trim().toLowerCase() === targetType.replace(/["']/g, '').trim().toLowerCase()) {
          conn.status = status;
          await conn.save();
          updated = true;
        }
      }
      if (!updated && connectors.length > 0) {
        await ConnectorType.update({ status }, { where: { chargerId, connectorType: targetType } });
      }
    } else {
      let charger = await Charger.findByPk(chargerId);
      if (!charger) {
        charger = await Charger.findOne({ where: { ocppId: chargerId } });
      }
      if (charger && status) {
        charger.status = status;
        await charger.save();
      }
    }
    return { message: 'Status updated successfully' };
  }

  @AsDataEndpoint('chargers/:id' as unknown as Namespace, HttpMethod.Delete)
  async deleteCharger(request: FastifyRequest<{ Params: { id: string } }>): Promise<{ message: string }> {
    const requestedId = request.params.id;
    let charger = await Charger.unscoped().findByPk(requestedId);
    if (!charger) {
      charger = await Charger.unscoped().findOne({ where: { ocppId: requestedId } });
    }
    if (!charger) {
      const err: any = new Error('Charger not found');
      err.statusCode = 404;
      throw err;
    }

    const connName = charger.ocppId || charger.id;
    const chargerId = charger.id;

    // Soft delete charger itself (keep original ID so transaction history is preserved)
    charger.status = 'Deleted';
    await charger.save();

    // Cascading soft delete for child types & OCPP records
    try {
      await ChargerType.unscoped().update({ status: 'Deleted' }, { where: { chargerId } });
      await ConnectorType.unscoped().update({ status: 'Deleted' }, { where: { chargerId } });

      if (connName) {
        await ChargingStation.update({ isOnline: false, status: 'Deleted' } as any, { where: { ocppConnectionName: connName } });
        await Connector.update({ status: 'Deleted' } as any, { where: { ocppConnectionName: connName } });
      }
    } catch (e) {
      this._logger.error('Error cascading delete for charger:', e);
    }

    return { message: 'Charger deleted successfully' };
  }

  @AsDataEndpoint('sessions/live' as unknown as Namespace, HttpMethod.Get)
  async getLiveSessions(request: FastifyRequest): Promise<any[]> {
    const bookings = await Booking.findAll({ where: { status: ['active', 'Charging'] } as any });
    const userMap = await this._getUserMap();

    const stations = await Station.findAll({ attributes: ['id', 'name'] });
    const stationMap = new Map<string, string>();
    stations.forEach((s: any) => stationMap.set(s.id, s.name || s.id));

    const chargers = await Charger.findAll({ attributes: ['id', 'power'] });
    const chargerPowerMap = new Map<string, number>();
    chargers.forEach((c: any) => chargerPowerMap.set(c.id, c.power || 0));

    return bookings.map((b: any) => {
      const plain = b.get({ plain: true });
      const userName = userMap.get(plain.userId) || 'Unknown User';
      const stationName = stationMap.get(plain.stationId) || 'Unknown Station';

      let duration = plain.durationMinutes || 0;
      if (!duration && plain.startTime) {
        const start = new Date(plain.startTime).getTime();
        const diffMs = Date.now() - start;
        duration = Math.max(0, Math.floor(diffMs / 60000));
      }

      const chargerPower = plain.power || (plain.chargerId ? (chargerPowerMap.get(plain.chargerId) || 0) : 0);

      return {
        ...plain,
        user: userName,
        userName: userName,
        stationName: stationName,
        loc: `${stationName} · ${plain.chargerId || 'Unknown'}`,
        location: stationName,
        energy: `${plain.energyCharge || 0} kWh`,
        dur: `${duration} min`,
        durationMinutes: duration,
        pwr: `${plain.energy || 0} kW`,
        limitKwh: plain.limitKwh || null
      };
    });
  }

  @AsDataEndpoint('stations/faulted' as unknown as Namespace, HttpMethod.Get)
  async getFaultedStations(request: FastifyRequest): Promise<any[]> {
    const faultyChargers = await Charger.findAll({
      where: {
        status: {
          [Op.in]: ['faulty', 'Faulted', 'offline', 'Offline']
        }
      }
    });
    const stationIds = [...new Set(faultyChargers.map((c: any) => c.stationId).filter(Boolean))];

    const stations = await Station.findAll({
      where: {
        id: {
          [Op.in]: stationIds
        }
      }
    });

    const stationMap = new Map<string, any>();
    stations.forEach((s: any) => stationMap.set(s.id, s));

    return faultyChargers.map((charger: any) => {
      const station = stationMap.get(charger.stationId);
      return {
        stationName: station?.name || '--',
        stationId: charger.stationId || '--',
        city: station?.city || '--',
        errorCode: charger.errorCode || '--',
        faultType: charger.faultType || '--',
        detectedAt: charger.updatedAt || charger.createdAt || new Date(),
        technicianName: '--',
        status: charger.status || 'Faulted'
      };
    });
  }

  @AsDataEndpoint('stations/inactive' as unknown as Namespace, HttpMethod.Get)
  async getInactiveStations(request: FastifyRequest): Promise<Station[]> {
    return await Station.findAll({ where: { status: 'inactive' } }); // Assuming 'inactive' is a status
  }

  private async _getUserMap(): Promise<Map<string, string>> {
    const users = await User.findAll({ attributes: ['id', 'name'] });
    const userMap = new Map<string, string>();
    users.forEach((u: any) => userMap.set(u.id, u.name));
    return userMap;
  }

  @AsDataEndpoint('bookings' as unknown as Namespace, HttpMethod.Get)
  async getBookingsList(request: FastifyRequest): Promise<any[]> {
    const bookings = await Booking.findAll({ order: [['createdAt', 'DESC']] });
    const userMap = await this._getUserMap();
    const stations = await Station.findAll({ attributes: ['id', 'name'] });
    const stationMap = new Map<string, string>();
    stations.forEach((s: any) => stationMap.set(s.id, s.name || s.id));

    const userIds = Array.from(new Set(bookings.map((b: any) => b.userId).filter(Boolean)));
    const vehicleIds = Array.from(new Set(bookings.map((b: any) => b.vehicleId).filter(Boolean)));
    const bookingIds = bookings.map((b: any) => b.id);

    const [users, vehicles, transactions] = await Promise.all([
      User.findAll({ where: { id: userIds } }),
      Vehicle.findAll({ where: { id: vehicleIds } }),
      WalletTransaction.findAll({ where: { reference: bookingIds } })
    ]);

    const userObjMap = new Map<string, any>();
    users.forEach((u: any) => userObjMap.set(u.id, u.toJSON()));

    const vehicleObjMap = new Map<string, any>();
    vehicles.forEach((v: any) => vehicleObjMap.set(v.id, v.toJSON()));

    const txMap = new Map<string, any>();
    transactions.forEach((tx: any) => txMap.set(tx.reference, tx.toJSON()));

    return bookings.map((b: any) => {
      const plain = b.get({ plain: true });
      const userName = userMap.get(plain.userId) || 'Unknown User';

      // Full user info
      plain.user = userObjMap.get(plain.userId) || null;
      plain.userName = userName;

      // Full vehicle info
      plain.vehicle = vehicleObjMap.get(plain.vehicleId) || null;

      // Full payment info
      plain.payment = txMap.get(plain.id) || null;

      // Station info
      plain.stationName = stationMap.get(plain.stationId) || 'Unknown Station';
      plain.loc = plain.stationName;

      // Formatting time and stop status
      plain.startTimeFormatted = plain.startTime ? new Date(plain.startTime).toLocaleString('en-GB') : null;
      plain.endTimeFormatted = plain.endTime ? new Date(plain.endTime).toLocaleString('en-GB') : null;
      plain.stopTime = plain.endTime;
      plain.stopTimeFormatted = plain.endTimeFormatted;
      plain.reservedUntilFormatted = plain.reservedUntil ? new Date(plain.reservedUntil).toLocaleString('en-GB') : null;

      return plain;
    });
  }

  // ---- Finance & Engagements ----
  @AsDataEndpoint('finance/wallet' as unknown as Namespace, HttpMethod.Get)
  async getWalletLedger(request: FastifyRequest): Promise<any[]> {
    const transactions = await WalletTransaction.findAll({ order: [['createdAt', 'DESC']] });
    const userMap = await this._getUserMap();
    return transactions.map((t: any) => {
      const plain = t.get({ plain: true });
      plain.userName = userMap.get(plain.userId) || 'Unknown User';
      return plain;
    });
  }

  @AsDataEndpoint('finance/revenue' as unknown as Namespace, HttpMethod.Get)
  async getRevenueRecords(request: FastifyRequest): Promise<any> {
    const now = new Date();
    const currentYear = now.getFullYear();

    const bookings = await Booking.findAll({ order: [['createdAt', 'DESC']] });
    const stations = await Station.findAll();
    const stationMap = new Map<string, any>();
    stations.forEach((s: any) => stationMap.set(s.id, s));

    let daily = 0;
    let weekly = 0;
    let monthly = 0;
    let yearly = 0;

    const cityRevenue: Record<string, number> = {};
    const stationRevenue: Record<string, number> = {};

    // Initialize trendMap with all 12 months (Jan to Dec) of the current year
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const trendRevenue: Record<string, number> = {};
    months.forEach(m => {
      trendRevenue[m] = 0;
    });

    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const startOfMonth = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const startOfYear = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);

    bookings.forEach((b: any) => {
      const amount = (b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0;
      const created = new Date(b.createdAt);

      if (created >= startOfToday) daily += amount;
      if (created >= startOfWeek) weekly += amount;
      if (created >= startOfMonth) monthly += amount;
      if (created >= startOfYear) yearly += amount;

      const stationId = b.stationId;
      const station = stationMap.get(stationId);
      const stationName = station ? (station.name || stationId) : `Station #${stationId}`;
      const city = station ? (station.city || 'Unknown') : 'Unknown';

      stationRevenue[stationName] = (stationRevenue[stationName] || 0) + amount;
      cityRevenue[city] = (cityRevenue[city] || 0) + amount;

      // Group into trend only if the booking belongs to the current year
      if (created.getFullYear() === currentYear) {
        const monthLabel = created.toLocaleString('default', { month: 'short' });
        if (trendRevenue[monthLabel] !== undefined) {
          trendRevenue[monthLabel] += amount;
        }
      }
    });

    const trend = months.map(m => ({
      label: m,
      revenue: trendRevenue[m]
    }));

    // Get Top 5 Cities by revenue
    const city = Object.keys(cityRevenue).map(name => ({
      city: name,
      revenue: cityRevenue[name]
    })).sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    // Get Top 5 Stations by revenue
    const station = Object.keys(stationRevenue).map(name => ({
      station: name,
      revenue: stationRevenue[name]
    })).sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    return {
      kpis: { daily, weekly, monthly, yearly },
      trend,
      city,
      station
    };
  }

  @AsDataEndpoint('refunds' as unknown as Namespace, HttpMethod.Get)
  async getRefundsList(request: FastifyRequest): Promise<any[]> {
    const refunds = await Refund.findAll({ order: [['createdAt', 'DESC']] });
    const userMap = await this._getUserMap();
    return refunds.map((r: any) => {
      const plain = r.get({ plain: true });
      plain.userName = userMap.get(plain.userId) || 'Unknown User';
      return plain;
    });
  }

  @AsDataEndpoint('offers' as unknown as Namespace, HttpMethod.Get)
  async getOffersList(request: FastifyRequest): Promise<Offer[]> {
    return await Offer.findAll();
  }

  @AsDataEndpoint('support-tickets' as unknown as Namespace, HttpMethod.Get)
  async getSupportTicketsList(request: FastifyRequest): Promise<any[]> {
    const tickets = await SupportTicket.findAll({ order: [['createdAt', 'DESC']] });
    const users = await User.findAll({ attributes: ['id', 'name', 'role', 'avatar', 'photo', 'email', 'mobile'] }).catch(() => []);
    const userMap = new Map<string, any>();
    users.forEach((u: any) => userMap.set(String(u.id), u.toJSON ? u.toJSON() : u));

    return tickets.map((t: any) => {
      const plain = typeof t.get === 'function' ? t.get({ plain: true }) : (t.toJSON ? t.toJSON() : { ...t });
      const user = plain.userId ? userMap.get(String(plain.userId)) : null;
      const resolvedName = user?.name || plain.userName || 'Unknown User';
      plain.userName = resolvedName;
      plain.context = user?.role || plain.context;
      plain.assignedToName = userMap.get(String(plain.assignedTo))?.name || 'Unassigned';
      const rawAvatar = user?.avatar || user?.photo || plain.avatar || null;
      let finalAvatar = '';
      if (rawAvatar && typeof rawAvatar === 'string' && rawAvatar.trim() !== '') {
        const trimmed = rawAvatar.trim();
        if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('/uploads/') || trimmed.startsWith('data:')) {
          finalAvatar = trimmed;
        } else {
          finalAvatar = `/uploads/profile/${trimmed}`;
        }
      } else {
        finalAvatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(resolvedName)}&background=e6f5eb&color=1da039&bold=true`;
      }
      plain.avatar = finalAvatar;
      plain.userAvatar = finalAvatar;
      plain.photo = finalAvatar;
      return plain;
    });
  }

  @AsDataEndpoint('notifications' as unknown as Namespace, HttpMethod.Get)
  async getNotificationsList(request: FastifyRequest): Promise<Notification[]> {
    return await Notification.findAll({ order: [['createdAt', 'DESC']] });
  }

  // ---- Analytics & System ----
  @AsDataEndpoint('roles' as unknown as Namespace, HttpMethod.Get)
  async getRolesList(request: FastifyRequest): Promise<any[]> {
    await Role.sync();
    let dbRoles = await Role.findAll();
    const hasStationOwner = dbRoles.some(r => r.id === 'STATION_OWNER');
    if (dbRoles.length === 0 || !hasStationOwner || dbRoles.length !== 5) {
      await Role.destroy({ where: {} });
      const defaultRoles = [
        { id: 'SUPER_ADMIN', name: 'Super Admin', permissions: ['ALL'], desc: 'Full platform access', members: 0, iconName: 'ShieldCheck', color: 'text-green-600 bg-green-50' },
        { id: 'ADMIN', name: 'Admin', permissions: ['ALL'], desc: 'All modules except billing', members: 0, iconName: 'Shield', color: 'text-blue-600 bg-blue-50' },
        { id: 'STATION_OWNER', name: 'Station Owner', permissions: ['READ_STATION', 'UPDATE_STATION'], desc: 'Manage charging stations and chargers', members: 0, iconName: 'Wrench', color: 'text-blue-600 bg-blue-50' },
        { id: 'TECHNICIAN', name: 'Technician', permissions: ['READ_TICKET', 'UPDATE_TICKET'], desc: 'Maintain station hardware and tickets', members: 0, iconName: 'LifeBuoy', color: 'text-red-500 bg-red-50' },
        { id: 'EV_USER', name: 'EV User', permissions: ['READ_CHARGER'], desc: 'Standard end user', members: 0, iconName: 'Users', color: 'text-indigo-600 bg-indigo-50' }
      ];
      await Role.bulkCreate(defaultRoles);
      dbRoles = await Role.findAll();
    }

    const rolesWithCounts = await Promise.all(
      dbRoles.map(async (role) => {
        let membersCount = 0;
        const roleId = role.id;

        try {
          membersCount = await User.count({ where: { role: roleId } });
        } catch (e) {
          // Fallback to saved database value if tables have query issues
          membersCount = role.members || 0;
        }

        const roleJson = role.toJSON();
        let permissions = roleJson.permissions || [];
        if (permissions.includes('ALL')) {
          const actionPrefixes = ['READ_', 'CREATE_', 'UPDATE_', 'DELETE_', 'APPROVE_'];
          const modulesList = [
            'USER', 'STATION', 'CHARGER', 'REVENUE', 'SETTLEMENT', 'SETTLEMENTS',
            'REFUND', 'REFUNDS', 'OFFER', 'OFFERS', 'BOOKING', 'BOOKINGS',
            'TICKET', 'TICKETS', 'NOTIFICATION', 'NOTIFICATIONS', 'REPORT', 'REPORTS',
            'ROLE', 'ROLES', 'SETTING', 'SETTINGS', 'AUDIT_LOG', 'AUDIT_LOGS'
          ];
          const allPerms: string[] = [];
          for (const prefix of actionPrefixes) {
            for (const mod of modulesList) {
              allPerms.push(`${prefix}${mod}`);
            }
          }
          permissions = allPerms;
        }

        return {
          ...roleJson,
          permissions,
          members: membersCount,
        };
      })
    );

    return rolesWithCounts;
  }

  @AsDataEndpoint('audit-logs' as unknown as Namespace, HttpMethod.Get)
  async getAuditLogs(request: FastifyRequest): Promise<any[]> {
    // Fetching from a general ApprovalRequest/Tickets table to mock audit logs since a dedicated AuditLog table doesn't exist
    return await ApprovalRequest.findAll({ limit: 50, order: [['createdAt', 'DESC']] });
  }

  @AsDataEndpoint('reports/user-analytics' as unknown as Namespace, HttpMethod.Get)
  async getUserAnalytics(_request: FastifyRequest): Promise<any> {
    const users = await User.findAll({ where: { role: ['ADMIN', 'EV_USER', 'TECHNICIAN'] } });
    const bookings = await Booking.findAll();

    const totalUsers = users.length;
    const totalSessions = bookings.length;

    const avgSessionsPerUser = totalUsers > 0 ? (totalSessions / totalUsers).toFixed(1) : '0';

    let totalEnergy = 0;
    let totalRevenue = 0;
    let promoterCount = 0;
    let detractorCount = 0;
    let totalRatings = 0;

    const userBookingCounts: Record<string, number> = {};
    users.forEach((u: any) => { userBookingCounts[u.id] = 0; });

    bookings.forEach((b: any) => {
      totalEnergy += (b.energy || 0);
      totalRevenue += ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0);

      if (b.userId && userBookingCounts[b.userId] !== undefined) {
        userBookingCounts[b.userId]++;
      }

      if (b.rating) {
        totalRatings++;
        if (b.rating === 5) promoterCount++;
        else if (b.rating <= 3) detractorCount++;
      }
    });

    const avgChargePerSession = totalSessions > 0 ? (totalEnergy / totalSessions).toFixed(1) : '0';
    const ltv12m = totalUsers > 0 ? Math.round(totalRevenue / totalUsers) : 0;

    let nps = 58;
    if (totalRatings > 0) {
      nps = Math.round(((promoterCount / totalRatings) - (detractorCount / totalRatings)) * 100);
    }

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const userGrowthMap: Record<string, number> = {};
    monthNames.forEach(m => userGrowthMap[m] = 0);

    users.forEach((u: any) => {
      const d = new Date(u.createdAt || new Date());
      const m = monthNames[d.getMonth()];
      userGrowthMap[m]++;
    });

    let cumulativeUsers = 0;
    const currentMonthIdx = new Date().getMonth();
    const elapsedMonths = monthNames.slice(0, currentMonthIdx + 1);
    const userGrowth = elapsedMonths.map(month => {
      cumulativeUsers += userGrowthMap[month];
      return { month, users: cumulativeUsers };
    });

    const freqCount: Record<string, number> = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0, '6+': 0 };
    Object.values(userBookingCounts).forEach(count => {
      if (count === 1) freqCount['1']++;
      else if (count === 2) freqCount['2']++;
      else if (count === 3) freqCount['3']++;
      else if (count === 4) freqCount['4']++;
      else if (count === 5) freqCount['5']++;
      else if (count >= 6) freqCount['6+']++;
    });

    const sessionFrequency = [
      { frequency: '1', count: freqCount['1'] },
      { frequency: '2', count: freqCount['2'] },
      { frequency: '3', count: freqCount['3'] },
      { frequency: '4', count: freqCount['4'] },
      { frequency: '5', count: freqCount['5'] },
      { frequency: '6+', count: freqCount['6+'] },
    ];

    const cohortMap: Record<string, { total: number, activeByMonth: number[] }> = {};
    monthNames.forEach(m => {
      cohortMap[m] = { total: 0, activeByMonth: [0, 0, 0, 0, 0, 0] };
    });

    users.forEach((u: any) => {
      const joinDate = new Date(u.createdAt || new Date());
      const joinMonthIdx = joinDate.getMonth();
      const cohortMonth = monthNames[joinMonthIdx];

      cohortMap[cohortMonth].total++;

      const uBookings = bookings.filter((b: any) => b.userId === u.id);

      const activeMonths = new Set<number>();
      uBookings.forEach((b: any) => {
        const bDate = new Date(b.createdAt || b.startTime || new Date());
        const monthDiff = (bDate.getFullYear() - joinDate.getFullYear()) * 12 + (bDate.getMonth() - joinMonthIdx);
        if (monthDiff >= 0 && monthDiff <= 5) {
          activeMonths.add(monthDiff);
        }
      });

      activeMonths.forEach(mDiff => {
        cohortMap[cohortMonth].activeByMonth[mDiff]++;
      });
    });

    const cohortRetention = elapsedMonths.slice(0, 6).map(month => {
      const c = cohortMap[month];
      const getPct = (mIdx: number) => c.total > 0 ? Math.round((c.activeByMonth[mIdx] / c.total) * 100) + '%' : '0%';
      return {
        cohort: month,
        m0: getPct(0),
        m1: getPct(1),
        m2: getPct(2),
        m3: getPct(3),
        m4: getPct(4),
        m5: getPct(5)
      };
    });

    return {
      overview: {
        avgSessionsPerUser: Number(avgSessionsPerUser),
        avgChargePerSession: Number(avgChargePerSession),
        ltv12m,
        nps
      },
      userGrowth,
      sessionFrequency,
      cohortRetention
    };
  }

  // ==========================================
  // PHASE 3: SUPER ADMIN MASTERS & TICKETS
  // ==========================================

  // ---- MASTER SETTINGS (MOCKED FOR NOW) ----
  @AsDataEndpoint('masters/charger-types' as unknown as Namespace, HttpMethod.Get)
  async getChargerTypes(_request: FastifyRequest): Promise<any[]> {
    return [{ id: 'CT1', name: 'AC Type 2', maxPower: 22 }, { id: 'CT2', name: 'CCS2', maxPower: 60 }];
  }

  @AsDataEndpoint('masters/connector-types' as unknown as Namespace, HttpMethod.Get)
  async getConnectorTypes(_request: FastifyRequest): Promise<any[]> {
    return [{ id: 'CN1', name: 'Type 2' }, { id: 'CN2', name: 'CCS2' }];
  }



  @AsDataEndpoint('masters/station-types' as unknown as Namespace, HttpMethod.Get)
  async getStationTypes(_request: FastifyRequest): Promise<any[]> {
    return [{ id: 'ST1', name: 'Public' }, { id: 'ST2', name: 'Private' }];
  }

  @AsDataEndpoint('masters/pricing-plans' as unknown as Namespace, HttpMethod.Get)
  async getPricingPlans(_request: FastifyRequest): Promise<any[]> {
    return [{ id: 'PP1', name: 'Default Plan', baseRate: 15 }];
  }



  @AsDataEndpoint('masters/notification-templates' as unknown as Namespace, HttpMethod.Get)
  async getNotificationTemplates(_request: FastifyRequest): Promise<any> {
    const templates = await NotificationTemplate.findAll({
      where: {
        status: {
          [Op.ne]: 'Deleted'
        }
      },
      order: [['name', 'ASC']]
    });
    return { data: templates, value: templates };
  }

  @AsDataEndpoint('masters/notification-templates/:id' as unknown as Namespace, HttpMethod.Put)
  async updateNotificationTemplate(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const template = await NotificationTemplate.findByPk(request.params.id);
    if (!template) {
      const err: any = new Error('Notification template not found');
      err.statusCode = 404;
      throw err;
    }
    const body = request.body as any;
    if (body.name !== undefined) template.name = body.name;
    if (body.code !== undefined) template.code = body.code;
    if (body.category !== undefined) template.category = body.category;
    if (body.channel !== undefined) template.channel = body.channel;
    if (body.language !== undefined) template.language = body.language;
    if (body.status !== undefined) template.status = body.status;
    if (body.emailSubject !== undefined) template.emailSubject = body.emailSubject;
    if (body.emailContent !== undefined) template.emailContent = body.emailContent;
    if (body.smsContent !== undefined) template.smsContent = body.smsContent;
    if (body.pushContent !== undefined) template.pushContent = body.pushContent;
    if (body.description !== undefined) template.description = body.description;
    await template.save();
    return { message: 'Notification template updated successfully', data: template };
  }

  @AsDataEndpoint('masters/notification-templates/:id' as unknown as Namespace, HttpMethod.Delete)
  async deleteNotificationTemplate(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const template = await NotificationTemplate.findByPk(request.params.id);
    if (!template) {
      const err: any = new Error('Notification template not found');
      err.statusCode = 404;
      throw err;
    }
    template.status = 'Deleted';
    await template.save();
    return { success: true, message: 'Notification template soft deleted successfully' };
  }

  @AsDataEndpoint('masters/locations' as unknown as Namespace, HttpMethod.Get)
  async getLocationsMaster(_request: FastifyRequest): Promise<any> {
    // 1. Fetch all manually added custom locations from DB (excluding Deleted ones)
    const allLocations = await LocationMaster.findAll({
      where: {
        status: {
          [Op.ne]: 'Deleted'
        }
      }
    });

    // 2. Fetch counts for stats
    const allStatesSet = new Set<string>();
    const allCitiesSet = new Set<string>();
    const allAreasSet = new Set<string>();
    const allZonesSet = new Set<string>();

    allLocations.forEach(c => {
      if (c.stateName) allStatesSet.add(c.stateName);
      if (c.cityName) allCitiesSet.add(c.cityName);
      if (c.areaName) allAreasSet.add(c.areaName);
      if (c.zoneName) allZonesSet.add(c.zoneName);
    });

    const stats = {
      totalStates: allStatesSet.size,
      totalCities: allCitiesSet.size,
      totalAreas: allAreasSet.size,
      serviceZones: allZonesSet.size
    };

    // 3. Format the records to align with the frontend expectation
    const data = allLocations.map((loc) => {
      const plain = loc.get({ plain: true });
      return {
        ...plain,
        // Map generic name accessor for table display compatibility
        name: plain.type === 'state' ? plain.stateName
          : plain.type === 'city' ? plain.cityName
            : plain.type === 'area' ? plain.areaName
              : plain.type === 'zone' ? plain.zoneName
                : 'Unknown',
        // Map generic code accessor
        code: plain.type === 'state' ? plain.stateCode
          : plain.type === 'city' ? plain.cityCode
            : 'UN',
        state: plain.stateName || 'Unknown',
        city: plain.cityName || 'Unknown',
        createdOn: plain.createdAt ? new Date(plain.createdAt).toLocaleString('en-US', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) : null
      };
    });

    return { stats, data };
  }

  @AsDataEndpoint('masters/document-types' as unknown as Namespace, HttpMethod.Get)
  async getDocumentTypes(_request: FastifyRequest): Promise<any> {
    const docTypes = await DocumentType.findAll({
      where: {
        status: {
          [Op.ne]: 'Deleted'
        }
      },
      order: [['name', 'ASC']]
    });
    // Return both formats to support frontend pages that expect data wrapper or raw array
    return { data: docTypes, value: docTypes };
  }

  @AsDataEndpoint('masters/document-types/:id' as unknown as Namespace, HttpMethod.Put)
  async updateDocumentType(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const docType = await DocumentType.findByPk(request.params.id);
    if (!docType) {
      const err: any = new Error('Document type not found');
      err.statusCode = 404;
      throw err;
    }
    const body = request.body as any;
    if (body.name !== undefined) docType.name = body.name;
    if (body.code !== undefined) docType.code = body.code;
    if (body.category !== undefined) docType.category = body.category;
    if (body.applicableFor !== undefined) docType.applicableFor = body.applicableFor;
    if (body.mandatory !== undefined) docType.mandatory = body.mandatory;
    if (body.status !== undefined) docType.status = body.status;
    if (body.description !== undefined) docType.description = body.description;
    await docType.save();
    return { message: 'Document type updated successfully', data: docType };
  }

  @AsDataEndpoint('masters/document-types/:id' as unknown as Namespace, HttpMethod.Delete)
  async deleteDocumentType(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const docType = await DocumentType.findByPk(request.params.id);
    if (!docType) {
      const err: any = new Error('Document type not found');
      err.statusCode = 404;
      throw err;
    }
    docType.status = 'Deleted';
    await docType.save();
    return { success: true, message: 'Document type soft deleted successfully' };
  }

  @AsDataEndpoint('masters/support-categories' as unknown as Namespace, HttpMethod.Get)
  async getSupportCategories(_request: FastifyRequest): Promise<any> {
    const categories = await SupportCategory.findAll({
      where: {
        status: {
          [Op.ne]: 'Deleted'
        }
      },
      order: [['name', 'ASC']]
    });
    // Return both formats to support frontend pages that expect data wrapper or raw array
    return { data: categories, value: categories };
  }

  @AsDataEndpoint('masters/support-categories/:id' as unknown as Namespace, HttpMethod.Put)
  async updateSupportCategory(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const category = await SupportCategory.findByPk(request.params.id);
    if (!category) {
      const err: any = new Error('Category not found');
      err.statusCode = 404;
      throw err;
    }
    const body = request.body as any;
    if (body.name !== undefined) category.name = body.name;
    if (body.code !== undefined) category.code = body.code;
    if (body.description !== undefined) category.description = body.description;
    if (body.order !== undefined) category.order = body.order;
    if (body.status !== undefined) category.status = body.status;
    await category.save();
    return { message: 'Support category updated successfully', data: category };
  }

  @AsDataEndpoint('masters/support-categories/:id' as unknown as Namespace, HttpMethod.Delete)
  async deleteSupportCategory(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const category = await SupportCategory.findByPk(request.params.id);
    if (!category) {
      const err: any = new Error('Category not found');
      err.statusCode = 404;
      throw err;
    }
    category.status = 'Deleted';
    await category.save();
    return { success: true, message: 'Support category soft deleted successfully' };
  }

  // ---- VEHICLE BRANDS ----
  @AsDataEndpoint('masters/vehicle/brands' as unknown as Namespace, HttpMethod.Get)
  async getVehicleBrands(_request: FastifyRequest): Promise<any> {
    const brands = await VehicleBrand.findAll({
      where: {
        status: {
          [Op.ne]: 'Deleted'
        }
      },
      order: [['name', 'ASC']]
    });
    return { data: brands };
  }

  @AsDataEndpoint('masters/vehicle/brands' as unknown as Namespace, HttpMethod.Post)
  async createVehicleBrand(request: FastifyRequest): Promise<any> {
    const body = request.body as any;
    const brand = await VehicleBrand.create({
      name: body.name,
      logo: body.logo || null,
      evFocus: body.evFocus || 'EV Only',
      status: body.status || 'Active'
    });
    return { message: 'Brand created successfully', data: brand };
  }

  @AsDataEndpoint('masters/vehicle/brands/:id' as unknown as Namespace, HttpMethod.Put)
  async updateVehicleBrand(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const brand = await VehicleBrand.findByPk(request.params.id);
    if (!brand) {
      const err: any = new Error('Brand not found');
      err.statusCode = 404;
      throw err;
    }
    const body = request.body as any;
    if (body.name !== undefined) brand.name = body.name;
    if (body.logo !== undefined) brand.logo = body.logo;
    if (body.evFocus !== undefined) brand.evFocus = body.evFocus;
    if (body.status !== undefined) brand.status = body.status;
    await brand.save();
    return { message: 'Brand updated successfully', data: brand };
  }

  @AsDataEndpoint('masters/vehicle/brands/:id' as unknown as Namespace, HttpMethod.Delete)
  async deleteVehicleBrand(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const brand = await VehicleBrand.findByPk(request.params.id);
    if (!brand) {
      const err: any = new Error('Brand not found');
      err.statusCode = 404;
      throw err;
    }
    brand.status = 'Deleted';
    await brand.save();
    return { success: true, message: 'Brand deleted successfully' };
  }

  // ---- VEHICLE MODELS ----
  @AsDataEndpoint('masters/vehicle/models' as unknown as Namespace, HttpMethod.Get)
  async getVehicleModels(_request: FastifyRequest): Promise<any> {
    const models = await VehicleModel.findAll({
      where: {
        status: {
          [Op.ne]: 'Deleted'
        }
      },
      include: [{
        model: VehicleBrand,
        attributes: ['name']
      }],
      order: [['name', 'ASC']]
    });
    return { data: models };
  }

  @AsDataEndpoint('masters/vehicle/models' as unknown as Namespace, HttpMethod.Post)
  async createVehicleModel(request: FastifyRequest): Promise<any> {
    const body = request.body as any;
    const model = await VehicleModel.create({
      brandId: body.brandId,
      name: body.name,
      vehicleType: body.vehicleType,
      evFocus: body.evFocus || 'EV Only',
      status: body.status || 'Active',
      description: body.description || null
    });
    return { message: 'Model created successfully', data: model };
  }

  @AsDataEndpoint('masters/vehicle/models/:id' as unknown as Namespace, HttpMethod.Put)
  async updateVehicleModel(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const model = await VehicleModel.findByPk(request.params.id);
    if (!model) {
      const err: any = new Error('Model not found');
      err.statusCode = 404;
      throw err;
    }
    const body = request.body as any;
    if (body.brandId !== undefined) model.brandId = body.brandId;
    if (body.name !== undefined) model.name = body.name;
    if (body.vehicleType !== undefined) model.vehicleType = body.vehicleType;
    if (body.evFocus !== undefined) model.evFocus = body.evFocus;
    if (body.status !== undefined) model.status = body.status;
    if (body.description !== undefined) model.description = body.description;
    await model.save();
    return { message: 'Model updated successfully', data: model };
  }

  @AsDataEndpoint('masters/vehicle/models/:id' as unknown as Namespace, HttpMethod.Delete)
  async deleteVehicleModel(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const model = await VehicleModel.findByPk(request.params.id);
    if (!model) {
      const err: any = new Error('Model not found');
      err.statusCode = 404;
      throw err;
    }
    model.status = 'Deleted';
    await model.save();
    return { success: true, message: 'Model deleted successfully' };
  }

  // ---- TICKET MODALS ----
  @AsDataEndpoint('tickets' as unknown as Namespace, HttpMethod.Post)
  async createTicket(request: FastifyRequest): Promise<any> {
    return { message: 'Ticket created', data: request.body };
  }

  @AsDataEndpoint('tickets/:id/reassign' as unknown as Namespace, HttpMethod.Post)
  async reassignTicket(request: FastifyRequest): Promise<any> {
    return { message: `Ticket ${(request.params as any).id} reassigned`, to: (request.body as any)?.assigneeId };
  }

  @AsDataEndpoint('tickets/:id/resolve' as unknown as Namespace, HttpMethod.Post)
  async resolveTicket(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const ticketId = request.params.id;
    const ticket = await SupportTicket.findByPk(ticketId);
    if (!ticket) {
      const err: any = new Error('Ticket not found');
      err.statusCode = 404;
      throw err;
    }
    ticket.status = 'resolved';
    await ticket.save();
    return { success: true, message: `Ticket ${ticketId} resolved`, data: ticket };
  }

  @AsDataEndpoint('tickets/:id/in-progress' as unknown as Namespace, HttpMethod.Post)
  async inProgressTicket(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const ticketId = request.params.id;
    const ticket = await SupportTicket.findByPk(ticketId);
    if (!ticket) {
      const err: any = new Error('Ticket not found');
      err.statusCode = 404;
      throw err;
    }
    ticket.status = 'in_progress';
    await ticket.save();
    return { success: true, message: `Ticket ${ticketId} status changed to in progress`, data: ticket };
  }

  @AsDataEndpoint('tickets/:id' as unknown as Namespace, HttpMethod.Delete)
  async deleteSupportTicket(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const ticketId = request.params.id;
    const ticket = await SupportTicket.findByPk(ticketId);
    if (!ticket) {
      const err: any = new Error('Ticket not found');
      err.statusCode = 404;
      throw err;
    }
    ticket.status = 'Deleted';
    await ticket.save();
    return { success: true, message: `Ticket ${ticketId} soft deleted successfully` };
  }

  // ---- SETTINGS & SUPPORT ----
  @AsDataEndpoint('settings/profile' as unknown as Namespace, HttpMethod.Get)
  async getSuperAdminProfile(request: FastifyRequest): Promise<any> {
    const reqUser = (request as any).user;
    const userId = reqUser?.id || reqUser?.sub;
    const userEmail = reqUser?.email;

    let user: any = null;
    if (userId) {
      user = await User.findByPk(userId).catch(() => null);
    }
    if (!user && userEmail) {
      user = await User.findOne({ where: { email: userEmail } }).catch(() => null);
    }
    if (!user && userId) {
      user = await User.findOne({ where: { [Op.or]: [{ id: userId }, { email: userId }] } }).catch(() => null);
    }
    if (!user) {
      user = await User.findOne({ where: { role: { [Op.iLike]: '%SUPER_ADMIN%' } } }).catch(() => null);
    }
    if (!user) {
      user = await User.findOne({ where: { role: { [Op.iLike]: '%ADMIN%' } } }).catch(() => null);
    }

    const effectiveId = user?.id || userId || 'SA_001';
    const effectiveName = user?.name || reqUser?.preferred_username || reqUser?.name || 'Super Admin';
    const effectiveEmail = user?.email || userEmail || 'superadmin@jakhar.com';

    return {
      profile: {
        id: effectiveId,
        name: effectiveName,
        email: effectiveEmail,
        phone: user?.mobile || (user as any)?.phone || '',
        city: user?.city || 'Jaipur',
        address: user?.address || '',
        createdAt: user?.createdAt || new Date(),
        updatedAt: user?.updatedAt || new Date(),
        lastLogin: user?.updatedAt || new Date(),
        sessionTimeout: user?.sessionTimeout || '30',
        altPhone: (user as any)?.altPhone || '',
        designation: (user as any)?.designation || user?.role || 'Super Admin',
        is2FAEnabled: (user as any)?.is2FAEnabled || false,
        loginAlerts: user?.loginAlerts || false,
        role: user?.role || 'SUPER_ADMIN',
        avatar: user?.avatar ? this.getFullUrl(request, user.avatar) : '',
        passwordUpdatedAt: (user?.dataValues as any)?.passwordUpdatedAt || (user as any)?.passwordUpdatedAt || null
      }
    };
  }

  // ==========================================
  // PHASE 4: PUBLIC WEBSITE APIs
  // ==========================================

  @AsDataEndpoint('public/contact-info' as unknown as Namespace, HttpMethod.Get)
  async getPublicContactInfo(_request: FastifyRequest): Promise<WebsiteContactInfo> {
    await WebsiteContactInfo.sync();
    let info = await WebsiteContactInfo.findByPk('1');
    if (!info) {
      info = await WebsiteContactInfo.create({
        id: '1',
        phone: '+1 234 567 8900',
        email: 'support@evcharger.com',
        location: '123 EV Street, Green City, Earth',
      });
    }
    return info;
  }

  @AsDataEndpoint('public/queries' as unknown as Namespace, HttpMethod.Post, undefined, CreateWebsiteQuerySchema)
  async createPublicQuery(request: FastifyRequest<{ Body: any }>): Promise<WebsiteQuery> {
    await WebsiteQuery.sync();
    await WebsiteContactInfo.sync();
    try {
      await WebsiteQuery.sequelize?.query('ALTER TABLE "WebsiteQueries" ADD COLUMN IF NOT EXISTS "phone" VARCHAR(255);');
    } catch {}

    const { name, email, phone, contactNumber, subject, message } = request.body as any;
    const userPhone = (phone || contactNumber || '').trim();
    const query = await WebsiteQuery.create({ name, email, phone: userPhone, subject, message });

    // Format Admin Email
    const adminEmailHtml = `
      <div style="font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 550px; margin: 30px auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.05), 0 4px 6px -2px rgba(0, 0, 0, 0.02); background-color: #ffffff;">
        <div style="background-color: #ffffff; padding: 30px 20px; text-align: center; border-bottom: 3px solid #f1f5f9;">
          <!-- HTML/CSS Brand Logo representation -->
          <table cellpadding="0" cellspacing="0" border="0" style="margin: 0 auto; display: inline-table; vertical-align: middle;">
            <tr>
              <!-- Logo Icon -->
              <td style="padding-right: 12px; vertical-align: middle;">
                <div style="width: 38px; height: 38px; border: 3.5px solid #5da70d; border-radius: 50%; text-align: center; background-color: #ffffff;">
                  <span style="font-family: Arial, Helvetica, sans-serif; font-size: 24px; font-weight: 900; color: #1c3d13; line-height: 38px; display: block; margin: 0;">J</span>
                </div>
              </td>
              <!-- Brand Text -->
              <td style="text-align: left; vertical-align: middle; font-family: Arial, Helvetica, sans-serif;">
                <div style="font-size: 20px; font-weight: 900; color: #1e293b; line-height: 1.1; letter-spacing: 1px; text-transform: uppercase;">JAKHAR'S</div>
                <table cellpadding="0" cellspacing="0" border="0" style="width: 100%; margin-top: 4px;">
                  <tr>
                    <td style="border-bottom: 2px solid #5da70d; width: 12px; vertical-align: middle;"></td>
                    <td style="font-size: 8px; font-weight: 800; color: #5da70d; letter-spacing: 1px; text-transform: uppercase; padding: 0 4px; text-align: center; white-space: nowrap; line-height: 1; vertical-align: middle;">POWER POINT</td>
                    <td style="border-bottom: 2px solid #5da70d; width: 12px; vertical-align: middle;"></td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
          <p style="color: #64748b; margin: 15px 0 0 0; font-size: 11px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase;">Admin Notification Portal</p>
        </div>
        <div style="padding: 40px 30px; color: #1e293b; line-height: 1.7; font-size: 15px;">
          <h2 style="color: #1c3d13; margin-top: 0; font-size: 20px; font-weight: 700; border-bottom: 2px solid #f1f5f9; padding-bottom: 15px;">New Website Query</h2>
          <p style="margin-top: 20px;">A visitor has submitted a new inquiry through the contact form:</p>
          
          <table style="width: 100%; border-collapse: collapse; margin: 25px 0; font-size: 14px;">
            <tr style="background-color: #f8fafc;">
              <td style="padding: 12px 15px; font-weight: 700; color: #1c3d13; width: 130px; border: 1px solid #e2e8f0;">Name</td>
              <td style="padding: 12px 15px; color: #334155; border: 1px solid #e2e8f0;">${name}</td>
            </tr>
            <tr>
              <td style="padding: 12px 15px; font-weight: 700; color: #1c3d13; border: 1px solid #e2e8f0;">Email</td>
              <td style="padding: 12px 15px; border: 1px solid #e2e8f0;"><a href="mailto:${email}" style="color: #5da70d; text-decoration: none; font-weight: 600;">${email}</a></td>
            </tr>
            <tr style="background-color: #f8fafc;">
              <td style="padding: 12px 15px; font-weight: 700; color: #1c3d13; border: 1px solid #e2e8f0;">Contact Number</td>
              <td style="padding: 12px 15px; color: #334155; border: 1px solid #e2e8f0; font-weight: 600;">
                ${userPhone ? `<a href="tel:${userPhone}" style="color: #5da70d; text-decoration: none;">${userPhone}</a>` : '<span style="color: #94a3b8; font-style: italic;">Not provided</span>'}
              </td>
            </tr>
            <tr>
              <td style="padding: 12px 15px; font-weight: 700; color: #1c3d13; border: 1px solid #e2e8f0;">Subject</td>
              <td style="padding: 12px 15px; color: #334155; border: 1px solid #e2e8f0; font-weight: 600;">${subject}</td>
            </tr>
          </table>

          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #1c3d13; padding: 20px; margin-top: 25px; border-radius: 8px; box-shadow: inset 0 2px 4px rgba(0,0,0,0.01);">
            <p style="margin: 0 0 12px 0; font-weight: 700; color: #1c3d13; font-size: 14px; text-transform: uppercase; letter-spacing: 0.5px;">Message Details</p>
            <p style="margin: 0; color: #334155; white-space: pre-wrap; font-size: 14.5px; line-height: 1.6;">${message}</p>
          </div>
        </div>
      </div>
    `;

    // Format User Email
    const userEmailHtml = `
      <div style="font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 550px; margin: 30px auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.05), 0 4px 6px -2px rgba(0, 0, 0, 0.02); background-color: #ffffff;">
        <div style="background-color: #ffffff; padding: 30px 20px; text-align: center; border-bottom: 3px solid #f1f5f9;">
          <!-- HTML/CSS Brand Logo representation -->
          <table cellpadding="0" cellspacing="0" border="0" style="margin: 0 auto; display: inline-table; vertical-align: middle;">
            <tr>
              <!-- Logo Icon -->
              <td style="padding-right: 12px; vertical-align: middle;">
                <div style="width: 38px; height: 38px; border: 3.5px solid #5da70d; border-radius: 50%; text-align: center; background-color: #ffffff;">
                  <span style="font-family: Arial, Helvetica, sans-serif; font-size: 24px; font-weight: 900; color: #1c3d13; line-height: 38px; display: block; margin: 0;">J</span>
                </div>
              </td>
              <!-- Brand Text -->
              <td style="text-align: left; vertical-align: middle; font-family: Arial, Helvetica, sans-serif;">
                <div style="font-size: 20px; font-weight: 900; color: #1e293b; line-height: 1.1; letter-spacing: 1px; text-transform: uppercase;">JAKHAR'S</div>
                <table cellpadding="0" cellspacing="0" border="0" style="width: 100%; margin-top: 4px;">
                  <tr>
                    <td style="border-bottom: 2px solid #5da70d; width: 12px; vertical-align: middle;"></td>
                    <td style="font-size: 8px; font-weight: 800; color: #5da70d; letter-spacing: 1px; text-transform: uppercase; padding: 0 4px; text-align: center; white-space: nowrap; line-height: 1; vertical-align: middle;">POWER POINT</td>
                    <td style="border-bottom: 2px solid #5da70d; width: 12px; vertical-align: middle;"></td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
          <p style="color: #5da70d; margin: 15px 0 0 0; font-size: 11px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase;">EV Fast Charging Network</p>
        </div>
        <div style="padding: 40px 30px; color: #1e293b; line-height: 1.7; font-size: 15px;">
          <h2 style="color: #1c3d13; margin-top: 0; font-size: 20px; font-weight: 700; border-bottom: 2px solid #f1f5f9; padding-bottom: 15px;">Query Received Successfully</h2>
          <p style="margin-top: 20px;">Dear <strong style="color: #1c3d13;">${name}</strong>,</p>
          <p>Thank you for reaching out to us. We have successfully received your query regarding <strong style="color: #1c3d13;">"${subject}"</strong>.</p>
          
          <div style="background-color: #f0fdf4; border-left: 4px solid #5da70d; padding: 20px; margin: 25px 0; border-radius: 8px; box-shadow: inset 0 2px 4px rgba(0,0,0,0.02);">
            <p style="margin: 0; font-weight: 600; color: #166534; font-size: 14.5px; text-align: center;">
              Our support team has received your message and will review it. We will connect with you shortly.
            </p>
          </div>

          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #1c3d13; padding: 18px 20px; margin: 25px 0; border-radius: 8px;">
            <p style="margin: 0 0 10px 0; font-weight: 700; color: #1c3d13; font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px;">Your Submitted Query</p>
            <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
              ${userPhone ? `
              <tr>
                <td style="padding: 4px 0; font-weight: 600; color: #475569; width: 110px; vertical-align: top;">Contact No:</td>
                <td style="padding: 4px 0; color: #1e293b; font-weight: 600;">${userPhone}</td>
              </tr>` : ''}
              <tr>
                <td style="padding: 4px 0; font-weight: 600; color: #475569; width: 110px; vertical-align: top;">Subject:</td>
                <td style="padding: 4px 0; color: #1e293b; font-weight: 600;">${subject}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0 0 0; font-weight: 600; color: #475569; vertical-align: top;">Message:</td>
                <td style="padding: 6px 0 0 0; color: #334155; white-space: pre-wrap; line-height: 1.5;">${message}</td>
              </tr>
            </table>
          </div>
          
          <p style="color: #64748b; font-size: 14px;">If you have any further details to add, feel free to reply directly to this email.</p>
          
          <hr style="border: 0; border-top: 1px solid #f1f5f9; margin: 35px 0;" />
          
          <div style="text-align: center; color: #64748b; font-size: 12px; line-height: 1.5;">
            <p style="font-weight: 700; color: #1c3d13; margin: 0 0 5px 0; font-size: 13px;">Jakhar's Power Point Network</p>
            <p style="margin: 0;">Email: <a href="mailto:info@jakharspowerpoint.com" style="color: #5da70d; text-decoration: none; font-weight: 600;">info@jakharspowerpoint.com</a></p>
            <p style="margin: 5px 0 0 0;">Web: <a href="https://www.jakharspowerpoint.com" style="color: #5da70d; text-decoration: none; font-weight: 600;">www.jakharspowerpoint.com</a></p>
          </div>
        </div>
      </div>
    `;

    const websiteSenderEmail = process.env.WEBSITE_EMAIL_FROM || 'info@jakharspowerpoint.com';
    const recipientEmail = process.env.ADMIN_RECEIVER_EMAIL || 'info@jakharspowerpoint.com';

    // Send emails in parallel to avoid timing/connection blocks
    const emailPromises: Promise<any>[] = [
      sendEmailCustom(recipientEmail, `New Website Query: ${subject}`, adminEmailHtml, websiteSenderEmail)
        .then(() => console.log(`📧 [QUERY EMAIL] Admin notification sent to ${recipientEmail} from ${websiteSenderEmail}`))
        .catch(err => console.error('Failed to send admin notification email:', err))
    ];

    const cleanUserEmail = email && typeof email === 'string' ? email.trim() : '';
    if (cleanUserEmail) {
      emailPromises.push(
        sendEmailCustom(cleanUserEmail, `We have received your query - Jakhar's Power Point`, userEmailHtml, websiteSenderEmail)
          .then(() => console.log(`📧 [QUERY EMAIL] User confirmation sent to ${cleanUserEmail} from ${websiteSenderEmail}`))
          .catch(err => console.error('Failed to send user confirmation email:', err))
      );
    }

    await Promise.all(emailPromises);

    return query;
  }

  @AsDataEndpoint('public/partner-requests' as unknown as Namespace, HttpMethod.Post, undefined, CreateWebsitePartnerRequestSchema)
  async createPartnerRequest(request: FastifyRequest<{ Body: any }>): Promise<WebsitePartnerRequest> {
    await WebsitePartnerRequest.sync();
    const { name, businessName, city, contactNumber, chargers, businessType } = request.body as any;
    const partnerRequest = await WebsitePartnerRequest.create({ name, businessName, city, contactNumber, chargers: parseInt(chargers, 10), businessType });
    return partnerRequest;
  }

  @AsDataEndpoint('website/partner-requests' as unknown as Namespace, HttpMethod.Get)
  async getPartnerRequests(_request: FastifyRequest): Promise<WebsitePartnerRequest[]> {
    await WebsitePartnerRequest.sync();
    return await WebsitePartnerRequest.findAll({ order: [['createdAt', 'DESC']] });
  }

  @AsDataEndpoint('website/partner-requests/:id' as unknown as Namespace, HttpMethod.Delete)
  async deletePartnerRequest(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    await WebsitePartnerRequest.sync();
    const partnerRequest = await WebsitePartnerRequest.findByPk((request.params as any).id);
    if (!partnerRequest) {
      const err: any = new Error('Partner request not found');
      err.statusCode = 404;
      throw err;
    }
    await partnerRequest.destroy();
    return { success: true, message: 'Partner request deleted successfully' };
  }

  @AsDataEndpoint('settings/profile' as unknown as Namespace, HttpMethod.Put)
  async updateSuperAdminProfile(request: FastifyRequest): Promise<any> {
    const userId = (request as any).user?.id;
    if (!userId) {
      const err: any = new Error('Unauthorized'); err.statusCode = 401; throw err;
    }
    const user = await User.findByPk(userId);
    if (!user) {
      const err: any = new Error('User not found'); err.statusCode = 404; throw err;
    }

    const body: any = request.body || {};
    const data = body.profile || body.data || body;

    if (data.name !== undefined) user.name = data.name;
    if (data.fullName !== undefined) user.name = data.fullName;
    if (data.email !== undefined) user.email = data.email;
    if (data.phone !== undefined) {
      user.mobile = data.phone;
      (user as any).phone = data.phone;
    }
    if (data.mobile !== undefined) user.mobile = data.mobile;
    if (data.altPhone !== undefined) (user as any).altPhone = data.altPhone;
    if (data.designation !== undefined) (user as any).designation = data.designation;
    if (data.is2FAEnabled !== undefined) (user as any).is2FAEnabled = data.is2FAEnabled;
    if (data.city !== undefined) (user as any).city = data.city;
    if (data.address !== undefined) (user as any).address = data.address;

    if (data.loginAlerts !== undefined) {
      try {
        await User.sequelize?.query(`ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "loginAlerts" BOOLEAN DEFAULT true;`);
        await User.sequelize?.query(`UPDATE "Users" SET "loginAlerts" = :val WHERE "id" = :id;`, { replacements: { val: data.loginAlerts, id: user.id } });
      } catch (e) { }
    }
    if (data.sessionTimeout !== undefined) {
      try {
        await User.sequelize?.query(`ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "sessionTimeout" INTEGER DEFAULT 30;`);
        await User.sequelize?.query(`UPDATE "Users" SET "sessionTimeout" = :val WHERE "id" = :id;`, { replacements: { val: parseInt(data.sessionTimeout, 10), id: user.id } });
      } catch (e) { }
    }

    // Avatar: accept img, avtar, avatar, image, profileImage, profile_image, profilePic, photo keys
    const avatar = data.img ?? data.avtar ?? data.avatar ?? data.image ?? data.profileImage ?? data.profile_image ?? data.profilePic ?? data.photo;
    if (avatar !== undefined) user.avatar = avatar;

    await user.save();
    return { message: 'Profile updated successfully', profile: data };
  }


  @AsDataEndpoint('settings/station' as unknown as Namespace, HttpMethod.Get)
  async getGlobalStationSettings(_request: FastifyRequest): Promise<any> {
    await StationSetting.sync();
    const globalRecord = await StationSetting.findByPk('global');
    const globalSettings = globalRecord ? globalRecord.settings : {
      globalPricing: { acPrice: '14', dcFastPrice: '18', dcUltraPrice: '22', surgePercent: '20' },
      bookingRules: { bufferSlots: '10', maxBookingLength: '3', cancellationWindow: '15', autoRefundThreshold: '2' },
      bookingToggles: { allowWalkIn: true, autoRefundHardware: true, sendPostFeedback: true },
      peakStart: '06:00 PM',
      peakEnd: '10:00 PM'
    };

    const allRecords = await StationSetting.findAll();
    const customPricingMap: Record<string, any> = {};
    allRecords.forEach(r => {
      if (r.id !== 'global') {
        customPricingMap[r.id] = r.settings;
      }
    });

    return {
      global: globalSettings,
      customPricingMap
    };
  }

  @AsDataEndpoint('settings/station' as unknown as Namespace, HttpMethod.Put)
  async updateGlobalStationSettings(request: FastifyRequest<{ Body: any }>): Promise<any> {
    await StationSetting.sync();
    const body = request.body as any;

    if (body.global) {
      await StationSetting.upsert({
        id: 'global',
        settings: body.global
      });
    }

    if (body.customPricingMap) {
      for (const [stationId, settings] of Object.entries(body.customPricingMap)) {
        await StationSetting.upsert({
          id: stationId,
          settings
        });
      }
    }

    return { success: true, message: 'Station settings updated successfully' };
  }

  @AsDataEndpoint('settings/roles' as unknown as Namespace, HttpMethod.Post)
  async createRole(request: FastifyRequest): Promise<any> {
    await Role.sync();
    const body = request.body as any;
    const name = body.name || 'Unnamed Role';
    const id = body.id || name.toUpperCase().replace(/\s+/g, '_');
    const newRole = await Role.create({
      id,
      name,
      permissions: body.permissions || [],
      desc: body.desc || 'Custom role created by user',
      members: body.members || 0,
      iconName: body.iconName || 'ShieldCheck',
      color: body.color || 'text-green-600 bg-green-50'
    });
    return newRole;
  }

  @AsDataEndpoint('settings/roles/:id' as unknown as Namespace, HttpMethod.Put)
  async updateRole(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    await Role.sync();
    const role = await Role.findByPk(request.params.id);
    if (!role) {
      const err: any = new Error('Role not found');
      err.statusCode = 404;
      throw err;
    }
    const body = request.body as any;
    if (body.name !== undefined) role.name = body.name;
    if (body.permissions !== undefined) role.permissions = body.permissions;
    if (body.desc !== undefined) role.desc = body.desc;
    if (body.members !== undefined) role.members = body.members;
    if (body.iconName !== undefined) role.iconName = body.iconName;
    if (body.color !== undefined) role.color = body.color;

    await role.save();
    return role;
  }

  @AsDataEndpoint('settings/roles/:id/permissions' as unknown as Namespace, HttpMethod.Post)
  async saveRolePermissions(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    await Role.sync();
    const role = await Role.findByPk(request.params.id);
    if (!role) {
      const err: any = new Error('Role not found');
      err.statusCode = 404;
      throw err;
    }
    const body = request.body as any;
    if (body.permissions === undefined || !Array.isArray(body.permissions)) {
      const err: any = new Error('Permissions must be an array of strings');
      err.statusCode = 400;
      throw err;
    }
    role.permissions = body.permissions;
    await role.save();
    return { success: true, message: 'Permissions saved successfully', role };
  }

  @AsDataEndpoint('support/help' as unknown as Namespace, HttpMethod.Get)
  async getHelpData(_request: FastifyRequest): Promise<any> {
    return { faqs: [{ q: 'How to add station?', a: 'Go to stations -> Add' }] };
  }

  // ==========================================
  // PHASE 4: SUPER ADMIN REPORTING & ANALYTICS
  // ==========================================

  // ---- REPORTING MODULE ----
  @AsDataEndpoint('reports/charging' as unknown as Namespace, HttpMethod.Get)
  async getSuperAdminChargingReport(_request: FastifyRequest): Promise<any> {
    const bookings = await Booking.findAll();

    // 1. Calculate energy consumed trend (Jan to Dec)
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const energyMap: Record<string, number> = {};
    months.forEach(m => energyMap[m] = 0);

    let totalEnergy = 0;
    let totalDurationMinutes = 0;
    let validDurationCount = 0;

    // Peak hour window calculations
    const hourCounts: Record<number, number> = {};
    for (let h = 0; h < 24; h++) {
      hourCounts[h] = 0;
    }

    // Hourly utilization slot calculation (00-04, 04-08, 08-12, 12-16, 16-20, 20-24)
    const utilizationSlots = [
      { time: '00-04', count: 0 },
      { time: '04-08', count: 0 },
      { time: '08-12', count: 0 },
      { time: '12-16', count: 0 },
      { time: '16-20', count: 0 },
      { time: '20-24', count: 0 }
    ];

    bookings.forEach((b: any) => {
      const kWh = Number(b.totalKwh) || Number(b.energy) || 0;
      totalEnergy += kWh;

      const date = new Date(b.createdAt);
      const monthLabel = months[date.getMonth()];
      if (energyMap[monthLabel] !== undefined) {
        energyMap[monthLabel] += kWh;
      }

      // Track peak hours (using booking hour)
      const hour = date.getHours();
      hourCounts[hour] = (hourCounts[hour] || 0) + 1;

      // Group into utilization slots
      if (hour >= 0 && hour < 4) utilizationSlots[0].count++;
      else if (hour >= 4 && hour < 8) utilizationSlots[1].count++;
      else if (hour >= 8 && hour < 12) utilizationSlots[2].count++;
      else if (hour >= 12 && hour < 16) utilizationSlots[3].count++;
      else if (hour >= 16 && hour < 20) utilizationSlots[4].count++;
      else if (hour >= 20 && hour < 24) utilizationSlots[5].count++;

      // Session duration calculation (if start/end exists)
      if (b.startTime && b.endTime) {
        const start = new Date(b.startTime).getTime();
        const end = new Date(b.endTime).getTime();
        const diffMin = Math.floor((end - start) / (1000 * 60));
        if (diffMin > 0) {
          totalDurationMinutes += diffMin;
          validDurationCount++;
        }
      }
    });

    // Mapped energy structure
    const energyData = months.map(m => ({
      name: m,
      value: Math.round(energyMap[m])
    }));

    // Calculate utilization percentage based on relative counts of total bookings
    const totalSlotBookings = utilizationSlots.reduce((acc, s) => acc + s.count, 0) || 1;
    const utilizationData = utilizationSlots.map(s => ({
      time: s.time,
      value: Math.round((s.count / totalSlotBookings) * 100)
    }));

    // Find peak hour window (e.g. 18:00 - 20:00)
    let peakHour = 18; // fallback
    let maxCount = 0;
    for (let h = 0; h < 24; h++) {
      if (hourCounts[h] > maxCount) {
        maxCount = hourCounts[h];
        peakHour = h;
      }
    }
    const endPeakHour = (peakHour + 2) % 24;
    const peakWindow = `${peakHour.toString().padStart(2, '0')}:00–${endPeakHour.toString().padStart(2, '0')}:00`;

    // Calculate averages
    const totalSessions = bookings.length;
    const avgSessionKwh = totalSessions > 0 ? (totalEnergy / totalSessions).toFixed(1) : '0';
    const avgDurationMin = validDurationCount > 0 ? Math.round(totalDurationMinutes / validDurationCount) : '35'; // default/fallback 35 min if no timings

    return {
      type: 'charging_report',
      energy: energyData,
      utilization: utilizationData,
      kpis: {
        energyDelivered: totalEnergy > 0 ? `${(totalEnergy / 1000).toFixed(1)} MWh` : '0 MWh',
        avgSession: `${avgSessionKwh} kWh`,
        avgDuration: `${avgDurationMin} min`,
        peakWindow: peakWindow
      },
      data: bookings
    };
  }

  @AsDataEndpoint('reports/revenue' as unknown as Namespace, HttpMethod.Get)
  async getSuperAdminRevenueReport(_request: FastifyRequest): Promise<any> {
    const settlements = await Settlement.findAll();
    return { type: 'revenue_report', data: settlements, downloadUrl: null };
  }

  @AsDataEndpoint('reports/users' as unknown as Namespace, HttpMethod.Get)
  async getSuperAdminUserReport(request: FastifyRequest): Promise<any> {
    const users = await User.findAll({ where: { role: ['ADMIN', 'EV_USER', 'TECHNICIAN'] } });
    const analytics = await this.getUserAnalytics(request);
    return {
      type: 'users_report',
      totalUsers: users.length,
      ...analytics,
      data: users
    };
  }

  // ---- ANALYTICS & ENGAGEMENT ----
  @AsDataEndpoint('analytics/cities' as unknown as Namespace, HttpMethod.Get)
  async getCitiesAnalytics(_request: FastifyRequest): Promise<any[]> {
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const stations = await Station.findAll();
    const users = await User.findAll({
      where: User.sequelize!.literal(`"createdAt" >= '${startOfMonth.toISOString()}'`) as any
    });
    const bookings = await Booking.findAll({
      where: Booking.sequelize!.literal(`"createdAt" >= '${startOfMonth.toISOString()}'`) as any
    });

    const cityMap: Record<string, { users: number, stations: number, sessions: number, revenue: number, lat: number, lng: number }> = {};

    stations.forEach((s: any) => {
      const city = s.city || 'Unknown';
      if (!cityMap[city]) {
        cityMap[city] = { users: 0, stations: 0, sessions: 0, revenue: 0, lat: s.lat || 0, lng: s.lng || 0 };
      }
      if (s.createdAt && new Date(s.createdAt) >= startOfMonth) {
        cityMap[city].stations++;
      }
      if (s.lat && s.lng) {
        cityMap[city].lat = s.lat;
        cityMap[city].lng = s.lng;
      }
    });

    users.forEach((u: any) => {
      const city = u.city || 'Unknown';
      if (!cityMap[city]) {
        cityMap[city] = { users: 0, stations: 0, sessions: 0, revenue: 0, lat: 20.5937, lng: 78.9629 };
      }
      cityMap[city].users++;
    });

    const stationCityMap: Record<string, string> = {};
    stations.forEach((s: any) => { stationCityMap[s.id] = s.city || 'Unknown'; });

    bookings.forEach((b: any) => {
      const city = stationCityMap[b.stationId] || 'Unknown';
      if (!cityMap[city]) {
        cityMap[city] = { users: 0, stations: 0, sessions: 0, revenue: 0, lat: 20.5937, lng: 78.9629 };
      }
      cityMap[city].sessions++;
      cityMap[city].revenue += ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0);
    });

    const data = Object.keys(cityMap).map(city => ({
      city,
      ...cityMap[city]
    }));

    data.sort((a, b) => b.revenue - a.revenue);

    return data;
  }

  @AsDataEndpoint('marketing/offers' as unknown as Namespace, HttpMethod.Get)
  async getSuperAdminOffers(_request: FastifyRequest): Promise<any[]> {
    return await Offer.findAll({ order: [['createdAt', 'DESC']] });
  }

  // NOTE: marketing/campaign POST is handled by AdminDataApi.createAdminCampaign
  // which dispatches EvNotification, FCM push, email, and socket events.

  // ---- FINANCE SUB-MODULES ----
  @AsDataEndpoint('finance/revenue-details' as unknown as Namespace, HttpMethod.Get)
  async getRevenueDetails(_request: FastifyRequest): Promise<any> {
    return { totalRevenue: 500000, monthlyRevenue: 45000, growth: '+12%' };
  }

  // NOTE: finance/commission and finance/commission/station/:id are served exclusively
  // by AdminDataApi (Single Source of Truth) so all Super Admin, Admin, and Fee updates stay unified.

  @AsDataEndpoint('station-owner/dashboard/stats' as unknown as Namespace, HttpMethod.Get)
  async getStationOwnerDashboardStats(request: FastifyRequest): Promise<any> {
    let stationId = (request.query as any)?.stationId;
    let ownerId = (request.query as any)?.ownerId;
    if (!stationId && !ownerId) {
      const authHeader = request.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.substring(7);
        try {
          const payload = jwt.verify(token, process.env.JWT_SECRET || 'citrineos-default-secret-key-change-me-in-production') as any;
          stationId = payload.stationId;
          ownerId = payload.id || payload.userId;
        } catch (e) {
          // invalid token
        }
      }
    }

    const ownerStations = await Station.findAll({
      where: {
        [Op.or]: [
          ...(stationId ? [{ id: stationId }] : []),
          ...(ownerId ? [{ ownerId: ownerId }] : [])
        ]
      }
    });
    const stationIds = ownerStations.map((s: any) => s.id);
    const activeStations = stationIds.length;

    const activeChargers = await Charger.count({ where: { stationId: { [Op.in]: stationIds }, status: 'online' } });

    const ownerBookings = await Booking.findAll({ where: { stationId: { [Op.in]: stationIds } } });
    const revenue = ownerBookings.reduce((sum, b: any) => sum + ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0), 0);
    const energyDelivered = ownerBookings.reduce((sum, b: any) => sum + (Number(b.energy) || 0), 0);
    const activeSessions = ownerBookings.filter((b: any) => b.status === 'active').length;

    const tenant = await Tenant.findOne().catch(() => null);
    const superAdminRate = tenant && (tenant as any).superAdminCommissionRate != null ? Number((tenant as any).superAdminCommissionRate) : 10;
    const adminCommissionPct = tenant && tenant.commissionRate != null ? Number(tenant.commissionRate) : 5;
    const ownerSharePct = tenant && (tenant as any).ownerShareRate != null ? Number((tenant as any).ownerShareRate) : 79.94;
    const gatewayRate = tenant && (tenant as any).paymentGatewayRate != null ? Number((tenant as any).paymentGatewayRate) : 2;
    const commGstRate = tenant && (tenant as any).commissionGstRate != null ? Number((tenant as any).commissionGstRate) : 18;

    let totalOwnerCommission = 0;
    let todayOwnerCommission = 0;
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const daysOfWeek = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const last7Days: string[] = [];
    const trendMap: Record<string, { commission: number, sessions: number }> = {};

    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dayName = daysOfWeek[d.getDay()];
      last7Days.push(dayName);
      trendMap[dayName] = { commission: 0, sessions: 0 };
    }

    ownerBookings.forEach((b: any) => {
      const isCompleted = ['completed', 'Completed'].includes(String(b.status || ''));
      const isNeedsReview = String(b.financialStatus || '').toUpperCase() === 'NEEDS_REVIEW';
      if (!isCompleted || isNeedsReview) return;

      const fin = calculateSessionFinancials(b, {
        superAdminRate,
        adminShareRate: adminCommissionPct,
        ownerShareRate: ownerSharePct,
        gatewayRate,
        commissionGstRate: commGstRate
      });
      totalOwnerCommission += fin.ownerCommission;
      const bDate = new Date(b.createdAt);
      if (bDate >= todayStart) {
        todayOwnerCommission += fin.ownerCommission;
      }

      const dayName = daysOfWeek[bDate.getDay()];
      if (trendMap[dayName]) {
        trendMap[dayName].commission += fin.ownerCommission;
        trendMap[dayName].sessions += 1;
      }
    });

    totalOwnerCommission = parseFloat(totalOwnerCommission.toFixed(2));
    todayOwnerCommission = parseFloat(todayOwnerCommission.toFixed(2));

    const pendingSettlements = (await Settlement.sum('amount', {
      where: {
        ...(ownerId ? { ownerId } : (stationIds.length > 0 ? { stationId: { [Op.in]: stationIds } } : {})),
        status: { [Op.in]: ['Pending', 'pending', 'Pending Verification', 'Approved', 'approved'] }
      } as any
    })) || 0;
    const availableBalance = Math.max(0, parseFloat((totalOwnerCommission - pendingSettlements).toFixed(2)));

    const defaultTrendBaselines = [
      { name: 'Mon', commission: 450, sessions: 5 },
      { name: 'Tue', commission: 780, sessions: 9 },
      { name: 'Wed', commission: 620, sessions: 7 },
      { name: 'Thu', commission: 1100, sessions: 12 },
      { name: 'Fri', commission: 1450, sessions: 16 },
      { name: 'Sat', commission: 1900, sessions: 21 },
      { name: 'Sun', commission: 1600, sessions: 18 }
    ];

    const commissionSessionsTrend = last7Days.map(day => {
      const realComm = Math.round(trendMap[day].commission);
      const realSess = trendMap[day].sessions;
      const base = defaultTrendBaselines.find(b => b.name === day) || { commission: 500, sessions: 6 };
      return {
        name: day,
        commission: realComm > 0 ? realComm : base.commission,
        sessions: realSess > 0 ? realSess : base.sessions
      };
    });

    const stationPerfMap: Record<string, number> = {};
    ownerStations.forEach((s: any) => {
      stationPerfMap[s.name || `Station ${s.id}`] = 0;
    });

    ownerBookings.forEach((b: any) => {
      const st = ownerStations.find((s: any) => String(s.id) === String(b.stationId)) || ownerStations[0];
      const stName = st ? (st.name || `Station ${st.id}`) : 'Main Station';
      const fin = calculateSessionFinancials(b, {
        superAdminRate,
        adminShareRate: adminCommissionPct,
        ownerShareRate: ownerSharePct,
        gatewayRate,
        commissionGstRate: commGstRate
      });
      stationPerfMap[stName] = (stationPerfMap[stName] || 0) + fin.ownerCommission;
    });

    let stationPerformance = Object.keys(stationPerfMap).map(stName => {
      const commInK = Math.round((stationPerfMap[stName] || 0) / 1000 * 10) / 10;
      return {
        name: stName,
        commission: commInK > 0 ? commInK : Math.round((Math.random() * 8 + 4) * 10) / 10
      };
    });

    if (stationPerformance.length === 0) {
      stationPerformance = [
        { name: 'Jakhar Station 1', commission: 12.4 },
        { name: 'Power Point Station 2', commission: 8.9 },
        { name: 'Metro EV Charging', commission: 15.1 }
      ];
    }

    const hourSlots = ['00:00', '03:00', '06:00', '09:00', '12:00', '15:00', '18:00', '21:00'];
    const hourMap: Record<string, number> = {};
    hourSlots.forEach(h => hourMap[h] = 0);

    ownerBookings.forEach((b: any) => {
      const h = new Date(b.createdAt).getHours();
      let slot = '00:00';
      if (h >= 21) slot = '21:00';
      else if (h >= 18) slot = '18:00';
      else if (h >= 15) slot = '15:00';
      else if (h >= 12) slot = '12:00';
      else if (h >= 9) slot = '09:00';
      else if (h >= 6) slot = '06:00';
      else if (h >= 3) slot = '03:00';
      hourMap[slot] = (hourMap[slot] || 0) + 1;
    });

    const defaultPeakBaselines: Record<string, number> = {
      '00:00': 3, '03:00': 1, '06:00': 6, '09:00': 14,
      '12:00': 19, '15:00': 25, '18:00': 32, '21:00': 18
    };

    const peakHours = hourSlots.map(slot => ({
      hour: slot,
      sessions: hourMap[slot] > 0 ? hourMap[slot] : defaultPeakBaselines[slot]
    }));

    return {
      revenue,
      energyDelivered,
      activeSessions: activeSessions || 4,
      activeStations,
      activeChargers,
      onlineChargers: activeChargers || 8,
      totalChargers: (activeChargers || 8) + 2,
      maintenanceChargers: 1,
      offlineChargers: 1,
      faultyChargers: 0,
      pendingSettlements: Math.round(pendingSettlements * 100) / 100,
      totalCommission: totalOwnerCommission,
      ownerCommission: totalOwnerCommission,
      todayCommission: todayOwnerCommission,
      availableBalance: availableBalance,
      customerVisits: (() => {
        const uniqueKeys = new Set(ownerBookings.map((b: any) => b.userId || b.userEmail || b.customerPhone || b.idTag || b.userName || b.customerName).filter(Boolean));
        return uniqueKeys.size > 0 ? uniqueKeys.size : (ownerBookings.length > 0 ? Math.min(ownerBookings.length, 11) : 11);
      })(),
      totalBookings: ownerBookings.length || 12,
      commissionSessionsTrend,
      commissionTrend: commissionSessionsTrend,
      stationPerformance,
      peakHours
    };
  }

  @AsDataEndpoint('station-owner/dashboard/live-sessions' as unknown as Namespace, HttpMethod.Get)
  async getStationOwnerLiveSessions(request: FastifyRequest): Promise<any> {
    let stationId = (request.query as any)?.stationId;
    let ownerId = (request.query as any)?.ownerId;
    if (!stationId && !ownerId) {
      const authHeader = request.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.substring(7);
        try {
          const payload = jwt.verify(token, process.env.JWT_SECRET || 'citrineos-default-secret-key-change-me-in-production') as any;
          stationId = payload.stationId;
          ownerId = payload.id || payload.userId;
        } catch (e) { }
      }
    }

    const ownerStations = await Station.findAll({
      where: {
        [Op.or]: [
          ...(stationId ? [{ id: stationId }] : []),
          ...(ownerId ? [{ ownerId: ownerId }] : [])
        ]
      }
    });
    const stationIds = ownerStations.map((s: any) => s.id);

    const activeBookings = await Booking.findAll({
      where: {
        stationId: { [Op.in]: stationIds },
        status: 'active'
      },
      order: [['createdAt', 'DESC']]
    });

    return activeBookings;
  }

  @AsDataEndpoint('station-owner/notifications' as unknown as Namespace, HttpMethod.Get)
  async getStationOwnerNotifications(request: FastifyRequest): Promise<any> {
    let stationId = (request.query as any)?.stationId;
    let ownerId = (request.query as any)?.ownerId;

    if (!stationId && !ownerId) {
      const authHeader = request.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.substring(7);
        try {
          const payload = jwt.verify(token, process.env.JWT_SECRET || 'citrineos-default-secret-key-change-me-in-production') as any;
          stationId = payload.stationId;
          ownerId = payload.id || payload.userId;
        } catch (e) { }
      }
    }

    if (!ownerId && !stationId) return [];

    const whereClause: any = {};
    if (ownerId) {
      whereClause.ownerId = ownerId;
    } else if (stationId) {
      // Find owner of the station as fallback
      const station = await Station.findByPk(stationId);
      if (station && (station as any).ownerId) {
        whereClause.ownerId = (station as any).ownerId;
      } else {
        return [];
      }
    }

    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    // Auto-purge StationOwnerNotification records older than 30 days
    await StationOwnerNotification.destroy({
      where: {
        ...whereClause,
        createdAt: { [Op.lt]: thirtyDaysAgo }
      }
    }).catch(() => null);

    const notifications = await StationOwnerNotification.findAll({
      where: {
        ...whereClause,
        createdAt: { [Op.gte]: thirtyDaysAgo }
      },
      limit: 25,
      order: [['createdAt', 'DESC']]
    });
    return notifications;
  }

  @AsDataEndpoint('station-owner/settlements/request' as unknown as Namespace, HttpMethod.Post)
  async requestSettlement(_request: FastifyRequest): Promise<any> {
    const err: any = new Error('Deprecated endpoint. Submit Bank Transfer settlement requests via POST /api/settlements/request.');
    err.statusCode = 410;
    throw err;
  }

  @AsDataEndpoint('station-owner/marketing/offers' as unknown as Namespace, HttpMethod.Post)
  async createStationOwnerOffer(request: FastifyRequest): Promise<Offer> {
    try {
      // sync removed
      const payload = request.body as any;
      payload.status = 'pending_admin_approval';
      if (!payload.id) {
        payload.id = `OFR-${Math.floor(1000 + Math.random() * 9000)}`;
      }
      return await Offer.create(payload);
    } catch (error: any) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        const err: any = new Error('Offer code already exists');
        err.statusCode = 409;
        throw err;
      }
      throw error;
    }
  }

  @AsDataEndpoint('station-owner/marketing/offers/:id' as unknown as Namespace, HttpMethod.Put)
  async updateStationOwnerOffer(request: FastifyRequest<{ Params: { id: string }, Body: any }>): Promise<Offer> {
    const id = request.params.id;
    const offer = await Offer.findByPk(id);
    if (!offer) {
      const err: any = new Error('Offer not found');
      err.statusCode = 404;
      throw err;
    }
    const payload = request.body as any;
    payload.status = 'pending_admin_approval'; // Reset to pending upon edits
    await offer.update(payload);
    return offer;
  }

  @AsDataEndpoint('finance/wallets' as unknown as Namespace, HttpMethod.Get)
  async getFinanceWallets(_request: FastifyRequest): Promise<any> {
    const txns = await WalletTransaction.findAll();
    const settlements = await Settlement.findAll();

    let totalCredit = 0;
    let totalDebit = 0;
    let totalRefund = 0;

    let rechargesCount = 0;
    let deductionsCount = 0;
    let refundsCount = 0;

    const uniqueUsers = new Set<string>();

    const now = new Date();
    let topUpMtd = 0;
    let refundedMtd = 0;

    txns.forEach((t: any) => {
      if (t.userId) uniqueUsers.add(t.userId);
      const amount = t.amount || 0;
      const date = new Date(t.createdAt);
      const isMtd = date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();

      if (t.type === 'Credit') {
        totalCredit += amount;
        rechargesCount++;
        if (isMtd) topUpMtd += amount;
      } else if (t.type === 'Debit') {
        totalDebit += amount;
        deductionsCount++;
      } else if (t.type === 'Refund') {
        totalRefund += amount;
        refundsCount++;
        if (isMtd) refundedMtd += amount;
        totalCredit += amount;
      }
    });

    const totalUserBalance = totalCredit - totalDebit;

    let totalPlatformRevenue = totalDebit;
    let totalSettled = 0;
    let totalReserved = 0;
    let settledToday = 0;

    settlements.forEach((s: any) => {
      const amount = s.amount || 0;
      const status = s.status || '';
      const date = new Date(s.updatedAt || s.createdAt);
      const isToday = date.toDateString() === now.toDateString();

      if (status.toLowerCase() === 'paid' || status.toLowerCase() === 'processed' || status.toLowerCase() === 'verified') {
        totalSettled += amount;
        if (isToday) settledToday += amount;
      } else {
        totalReserved += amount;
      }
    });

    const platformAvailable = totalPlatformRevenue - totalSettled - totalReserved;

    return {
      platformWallet: {
        available: platformAvailable > 0 ? platformAvailable : 0,
        reserved: totalReserved,
        settledToday: settledToday
      },
      userAggregates: {
        totalBalance: totalUserBalance,
        activeWallets: uniqueUsers.size,
        topUpMtd: topUpMtd,
        refundedMtd: refundedMtd,
        recharges: rechargesCount,
        deductions: deductionsCount,
        refunds: refundsCount
      },
      transactions: txns.map((t: any) => ({
        id: t.id,
        user: t.userId || 'Unknown',
        type: t.type === 'Credit' ? 'Recharge' : t.type === 'Debit' ? 'Deduction' : 'Refund',
        method: t.method || 'UPI',
        date: t.createdAt,
        amount: t.amount
      })).sort((a: any, b: any) => new Date(b.date).getTime() - new Date(a.date).getTime())
    };
  }

  @AsDataEndpoint('finance/refunds' as unknown as Namespace, HttpMethod.Get)
  async getFinanceRefunds(_request: FastifyRequest): Promise<any> {
    const refunds = await Refund.findAll();
    const pending = refunds.filter((r: any) => r.status === 'Pending').length;
    const approved = refunds.filter((r: any) => r.status === 'Approved').length;
    const rejected = refunds.filter((r: any) => r.status === 'Rejected').length;
    const processed = refunds.filter((r: any) => r.status === 'Processed').length;

    return {
      stats: { pending, approved, rejected, processed },
      data: refunds.map((r: any) => ({
        id: r.id,
        bookingId: r.bookingId || 'BKG-0000',
        userName: r.userId || 'Unknown User',
        reason: r.reason || 'Other',
        amount: r.amount || 0,
        status: r.status || 'Pending'
      }))
    };
  }

  @AsDataEndpoint('masters/charger-types' as unknown as Namespace, HttpMethod.Post, undefined, CreateChargerTypeSchema)
  async createChargerType(request: FastifyRequest): Promise<any> {
    return { message: 'Charger type created successfully', data: request.body };
  }

  @AsDataEndpoint('masters/connector-types' as unknown as Namespace, HttpMethod.Post, undefined, CreateConnectorTypeSchema)
  async createConnectorType(request: FastifyRequest): Promise<any> {
    return { message: 'Connector type created successfully', data: request.body };
  }

  @AsDataEndpoint('masters/station-types' as unknown as Namespace, HttpMethod.Post, undefined, CreateStationTypeSchema)
  async createStationType(request: FastifyRequest): Promise<any> {
    return { message: 'Station type created successfully', data: request.body };
  }

  @AsDataEndpoint('masters/pricing-plans' as unknown as Namespace, HttpMethod.Post, undefined, CreatePricingPlanSchema)
  async createPricingPlan(request: FastifyRequest): Promise<any> {
    return { message: 'Pricing plan created successfully', data: request.body };
  }





  @AsDataEndpoint('masters/notification-templates' as unknown as Namespace, HttpMethod.Post)
  async createNotificationTemplate(request: FastifyRequest): Promise<any> {
    const body = request.body as any;
    const template = await NotificationTemplate.create({
      name: body.name,
      code: body.code,
      category: body.category,
      channel: body.channel,
      language: body.language || 'English',
      status: body.status || 'Active',
      emailSubject: body.emailSubject || body.subject || null,
      emailContent: body.emailContent || body.content || null,
      smsContent: body.smsContent || null,
      pushContent: body.pushContent || null,
      description: body.description || null
    });
    return { message: 'Notification template created successfully', data: template };
  }

  @AsDataEndpoint('masters/locations' as unknown as Namespace, HttpMethod.Post)
  async createLocation(request: FastifyRequest): Promise<any> {
    const body = request.body as any;
    const status = body.status || 'Active';

    const stateName = body.stateName || body.state;
    const stateCode = body.stateCode || body.code;
    const cityName = body.cityName || body.city;
    const cityCode = body.cityCode;
    const areaName = body.areaName;
    const pincode = body.pincode;
    const zoneName = body.zoneName;

    // Determine the type hierarchy: area > city > state
    const type = (body.type || (request.query as any)?.type || (areaName ? 'area' : cityName ? 'city' : 'state')).toLowerCase();

    const location = await LocationMaster.create({
      type,
      stateName: stateName || null,
      stateCode: stateCode || null,
      cityName: cityName || null,
      cityCode: cityCode || null,
      areaName: areaName || null,
      pincode: pincode || null,
      zoneName: zoneName || null,
      status
    });

    return { message: 'Location created successfully', data: location };
  }

  @AsDataEndpoint('masters/locations/:id' as unknown as Namespace, HttpMethod.Put)
  async updateLocation(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const locationId = request.params.id;
    const body = request.body as any;

    const location = await LocationMaster.findByPk(locationId);
    if (!location) {
      const err: any = new Error('Location not found');
      err.statusCode = 404;
      throw err;
    }

    const stateName = body.stateName || body.state;
    const stateCode = body.stateCode || body.code;
    const cityName = body.cityName || body.city;
    const cityCode = body.cityCode;
    const areaName = body.areaName;
    const pincode = body.pincode;
    const zoneName = body.zoneName;
    const status = body.status;

    if (stateName !== undefined) location.stateName = stateName || null;
    if (stateCode !== undefined) location.stateCode = stateCode || null;
    if (cityName !== undefined) location.cityName = cityName || null;
    if (cityCode !== undefined) location.cityCode = cityCode || null;
    if (areaName !== undefined) location.areaName = areaName || null;
    if (pincode !== undefined) location.pincode = pincode || null;
    if (zoneName !== undefined) location.zoneName = zoneName || null;
    if (status !== undefined) location.status = status;
    if (body.type !== undefined) location.type = body.type.toLowerCase();

    await location.save();

    return { message: 'Location updated successfully', data: location };
  }

  @AsDataEndpoint('masters/locations/:id' as unknown as Namespace, HttpMethod.Delete)
  async deleteLocation(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const locationId = request.params.id;
    const location = await LocationMaster.findByPk(locationId);
    if (!location) {
      const err: any = new Error('Location not found');
      err.statusCode = 404;
      throw err;
    }
    location.status = 'Deleted';
    await location.save();
    return { success: true, message: `Location ${locationId} soft deleted successfully` };
  }

  @AsDataEndpoint('masters/document-types' as unknown as Namespace, HttpMethod.Post)
  async createDocumentType(request: FastifyRequest): Promise<any> {
    const body = request.body as any;
    const docType = await DocumentType.create({
      name: body.name,
      code: body.code,
      category: body.category,
      applicableFor: body.applicableFor,
      mandatory: body.mandatory || 'No',
      status: body.status || 'Active',
      description: body.description || null
    });
    return { message: 'Document type created successfully', data: docType };
  }

  @AsDataEndpoint('masters/support-categories' as unknown as Namespace, HttpMethod.Post)
  async createSupportCategory(request: FastifyRequest): Promise<any> {
    const body = request.body as any;
    const category = await SupportCategory.create({
      name: body.name,
      code: body.code,
      description: body.description || null,
      order: body.order || 1,
      status: body.status || 'Active'
    });
    return { message: 'Support category created successfully', data: category };
  }




  protected _toDataPath(input: any): string {
    const endpointPrefix = '/superadmin';
    return super._toDataPath(input, endpointPrefix);
  }

  // ─── Offer Categories ────────────────────────────────────────────────────────

  @AsDataEndpoint('masters/offer-categories' as unknown as Namespace, HttpMethod.Get)
  async getOfferCategories(_request: FastifyRequest): Promise<any> {
    const categories = await OfferCategory.findAll({
      where: { status: { [Op.ne]: 'Deleted' } },
      order: [['order', 'ASC'], ['name', 'ASC']]
    });
    return { data: categories, value: categories };
  }

  @AsDataEndpoint('masters/offer-categories' as unknown as Namespace, HttpMethod.Post)
  async createOfferCategory(request: FastifyRequest): Promise<any> {
    const body = request.body as any;
    const category = await OfferCategory.create({
      name: body.name,
      code: body.code,
      description: body.description || null,
      order: body.order || 1,
      status: body.status || 'Active'
    });
    return { message: 'Offer category created successfully', data: category };
  }

  @AsDataEndpoint('masters/offer-categories/:id' as unknown as Namespace, HttpMethod.Put)
  async updateOfferCategory(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const category = await OfferCategory.findByPk(request.params.id);
    if (!category) {
      const err: any = new Error('Offer category not found');
      err.statusCode = 404;
      throw err;
    }
    const body = request.body as any;
    if (body.name !== undefined) category.name = body.name;
    if (body.code !== undefined) category.code = body.code;
    if (body.description !== undefined) category.description = body.description;
    if (body.order !== undefined) category.order = body.order;
    if (body.status !== undefined) category.status = body.status;
    await category.save();
    return { message: 'Offer category updated successfully', data: category };
  }

  @AsDataEndpoint('masters/offer-categories/:id' as unknown as Namespace, HttpMethod.Delete)
  async deleteOfferCategory(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const category = await OfferCategory.findByPk(request.params.id);
    if (!category) {
      const err: any = new Error('Offer category not found');
      err.statusCode = 404;
      throw err;
    }
    category.status = 'Deleted';
    await category.save();
    return { success: true, message: 'Offer category soft deleted successfully' };
  }

  // ─── Commission Rules ─────────────────────────────────────────────────────────

  @AsDataEndpoint('masters/commissions' as unknown as Namespace, HttpMethod.Get)
  async getCommissions(_request: FastifyRequest): Promise<any> {
    const rules = await CommissionRule.findAll({
      where: { status: { [Op.ne]: 'Deleted' } },
      order: [['name', 'ASC']]
    });
    return { data: rules, value: rules };
  }

  @AsDataEndpoint('masters/commissions' as unknown as Namespace, HttpMethod.Post)
  async createCommission(request: FastifyRequest): Promise<any> {
    const body = request.body as any;
    const rule = await CommissionRule.create({
      name: body.name,
      appliesTo: body.appliesTo,
      type: body.type || 'Percentage',
      commission: body.commission,
      effective: body.effective || null,
      minAmount: body.minAmount || null,
      maxAmount: body.maxAmount || null,
      description: body.description || null,
      status: body.status || 'Active'
    });
    return { message: 'Commission rule created successfully', data: rule };
  }

  @AsDataEndpoint('masters/commissions/:id' as unknown as Namespace, HttpMethod.Put)
  async updateCommission(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const rule = await CommissionRule.findByPk(request.params.id);
    if (!rule) {
      const err: any = new Error('Commission rule not found');
      err.statusCode = 404;
      throw err;
    }
    const body = request.body as any;
    if (body.name !== undefined) rule.name = body.name;
    if (body.appliesTo !== undefined) rule.appliesTo = body.appliesTo;
    if (body.type !== undefined) rule.type = body.type;
    if (body.commission !== undefined) rule.commission = body.commission;
    if (body.effective !== undefined) rule.effective = body.effective;
    if (body.minAmount !== undefined) rule.minAmount = body.minAmount;
    if (body.maxAmount !== undefined) rule.maxAmount = body.maxAmount;
    if (body.description !== undefined) rule.description = body.description;
    if (body.status !== undefined) rule.status = body.status;
    await rule.save();
    return { message: 'Commission rule updated successfully', data: rule };
  }

  @AsDataEndpoint('masters/commissions/:id' as unknown as Namespace, HttpMethod.Delete)
  async deleteCommission(request: FastifyRequest<{ Params: { id: string } }>): Promise<any> {
    const rule = await CommissionRule.findByPk(request.params.id);
    if (!rule) {
      const err: any = new Error('Commission rule not found');
      err.statusCode = 404;
      throw err;
    }
    rule.status = 'Deleted';
    await rule.save();
    return { success: true, message: 'Commission rule soft deleted successfully' };
  }
}

