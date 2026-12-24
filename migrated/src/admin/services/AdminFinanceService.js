import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { Op, query, queryOne, withTransaction } from '../../common/db/index.js';
import { verifyJwtToken } from '../../common/middleware/authMiddleware.js';
import { getBrandConfig } from '../../common/config/brandConfig.js';
import { createAppModels } from '../../common/models/index.js';
import { emitDomainLog, logWalletTxn, setAuditDiff } from '../../common/utils/logger.js';
import { GlobalResponse } from '../../common/utils/validation.js';
import { sendPushNotification } from '../../common/integrations/firebase.js';
import { getPayUConfig } from '../../payments/payu/payuCrypto.js';
import { calculateSessionFinancials } from '../../payments/settlement/financialUtils.js';
import { InvoiceService } from '../../payments/invoices/InvoiceService.js';
import {
  calculateSettlementPayoutFees,
  computePartnerSettlementBalance,
  ensureSettlementColumns,
  executePayUSettlementPayout,
  getTenantPayoutFeeConfig,
  normalizePartnerStatus,
  normalizeUserBankDetails,
  roundCurrency,
} from '../../payments/settlement/settlementUtils.js';
import { AdminDashboardAuthService } from './AdminDashboardAuthService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const createHttpError = (message, statusCode = 400) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

const toPlain = (row) => (row && typeof row.toJSON === 'function' ? row.toJSON() : (row && typeof row.get === 'function' ? row.get({ plain: true }) : row));

export class AdminFinanceService {
  constructor(deps = {}) {
    this.logger = deps.logger || console;
    this.models = deps.models || createAppModels(this.logger);
    this.authService = deps.authService || new AdminDashboardAuthService({ models: this.models, logger: this.logger });
    this.invoiceService = deps.invoiceService || new InvoiceService({ models: this.models, logger: this.logger });
    this.sendPushNotificationFn = deps.sendPushNotification || sendPushNotification;
    this.executePayUSettlementPayoutFn = deps.executePayUSettlementPayout || executePayUSettlementPayout;
    this.computePartnerSettlementBalanceFn = deps.computePartnerSettlementBalance || computePartnerSettlementBalance;
    this.fetchFn = deps.fetch || globalThis.fetch;
  }

  async _verifyBearerCaller(req) {
    const { User } = this.models;
    let decoded = req?.user || null;

    const authHeader = String(req?.headers?.authorization || req?.headers?.Authorization || '');
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      const token = authHeader.slice(7).trim();
      let verified = null;
      try {
        verified = verifyJwtToken(token);
      } catch {
        verified = null;
      }
      if (!verified) {
        throw createHttpError('Invalid or expired authentication token', 401);
      }
      decoded = verified;
    }

    const userId = String(decoded?.id || decoded?.sub || decoded?.userId || '').trim();
    if (!userId) {
      throw createHttpError('Authentication required', 401);
    }

    const dbUser = await User.findByPk(userId).catch(() => null);
    const dbRole = String(dbUser?.role || (!dbUser && userId === 'SA_001' ? decoded?.role : '') || '').toUpperCase();
    return {
      id: userId,
      role: dbRole,
      name: String(dbUser?.name || decoded?.name || 'User'),
    };
  }

  async _requireSuperAdminUser(req) {
    const caller = await this._verifyBearerCaller(req);
    const isSuperAdmin = ['SUPER_ADMIN', 'SUPERADMIN', 'SUPER_ADMINISTRATOR'].includes(caller.role);
    if (!isSuperAdmin) {
      throw createHttpError('Forbidden: Only Super Admin can access or process settlements', 403);
    }
    return caller;
  }

  // ---------------------------------------------------------------------------
  // REVENUE
  // ---------------------------------------------------------------------------

  async getRevenue(req) {
    const { Station, Booking, Transaction, Tenant } = this.models;
    const scope = await this.authService.getAdminScopeIds(req);
    const stationWhere = scope
      ? {
          [Op.or]: [
            { ownerId: { [Op.in]: scope.ownerIds.length > 0 ? scope.ownerIds : ['__none__'] } },
            { id: { [Op.in]: scope.stationIds.length > 0 ? scope.stationIds : ['__none__'] } },
          ],
        }
      : {};
    const stations = await Station.findAll({ where: stationWhere }).catch(() => []);

    const bookingWhere = scope
      ? { stationId: { [Op.in]: scope.stationIds.length > 0 ? scope.stationIds : ['__none__'] } }
      : {};
    const bookings = await Booking.findAll({ where: bookingWhere, order: [['createdAt', 'DESC']] }).catch(() => []);

    let transactions = [];
    try {
      const txWhere = scope
        ? { stationId: { [Op.in]: scope.stationIds.length > 0 ? scope.stationIds : ['__none__'] } }
        : {};
      transactions = await Transaction.findAll({ where: txWhere }).catch(() => []);
    } catch {
      // Transaction table optional catch
    }

    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek = new Date(startOfDay);
    startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfYear = new Date(now.getFullYear(), 0, 1);

    let dailyRev = 0;
    let weeklyRev = 0;
    let monthlyRev = 0;
    let yearlyRev = 0;

    const stationMap = {};
    stations.forEach((st) => {
      const sId = String(st.id);
      stationMap[sId] = {
        id: sId,
        name: st.name || `Station #${st.id}`,
        city: st.city || 'Unknown',
        revenue: Number(st.revenue) || 0,
      };
    });

    const cityRevMap = {};
    const stationRevMap = {};
    const trendMap = {};

    for (let i = 6; i >= 0; i--) {
      const d = new Date(startOfDay);
      d.setDate(d.getDate() - i);
      const label = d.toLocaleDateString('en-US', { day: '2-digit', month: 'short' });
      trendMap[label] = 0;
    }

    stations.forEach((st) => {
      const name = st.name || `Station #${st.id}`;
      const city = st.city || 'Unknown';
      const baseRev = Number(st.revenue) || 0;
      stationRevMap[name] = (stationRevMap[name] || 0) + baseRev;
      cityRevMap[city] = (cityRevMap[city] || 0) + baseRev;
    });

    const tenantObj = await Tenant.findOne().catch(() => null);
    const superAdminRate = tenantObj?.superAdminCommissionRate != null ? Number(tenantObj.superAdminCommissionRate) : 10.0;
    const adminShareRate = (tenantObj?.adminCommissionRate ?? tenantObj?.commissionRate) != null
      ? Number(tenantObj.adminCommissionRate ?? tenantObj.commissionRate)
      : 5.0;
    const ownerShareRate = tenantObj?.ownerShareRate != null ? Number(tenantObj.ownerShareRate) : 79.94;
    const gatewayRate = tenantObj?.paymentGatewayRate != null ? Number(tenantObj.paymentGatewayRate) : 2.0;
    const commissionGstRate = tenantObj?.commissionGstRate != null ? Number(tenantObj.commissionGstRate) : 18.0;

    let totalBookingRev = 0;
    let totalSuperAdminComm = 0;
    let totalAdminComm = 0;
    let totalOwnerComm = 0;
    let totalGatewayFee = 0;
    let totalGovtCost = 0;

    const sourceRecords = bookings.length > 0 ? bookings : transactions;
    sourceRecords.forEach((item) => {
      const isCancelled = ['cancelled', 'failed', 'refunded', 'rejected'].includes(String(item.status || '').toLowerCase());
      const isNeedsReview = String(item.financialStatus || '').toUpperCase() === 'NEEDS_REVIEW';
      if (isCancelled || isNeedsReview) return;

      const amt = item.actualAmount != null && Number(item.actualAmount) > 0
        ? Number(item.actualAmount)
        : (item.currentCost != null && Number(item.currentCost) > 0
          ? Number(item.currentCost)
          : (Number(item.totalCost) || Number(item.amount) || 0));

      const bDate = item.createdAt ? new Date(item.createdAt) : now;
      const stId = item.stationId ? String(item.stationId) : null;
      const stObj = stId ? stationMap[stId] : null;
      const name = stObj ? stObj.name : (item.stationName || `Station #${stId || '1'}`);
      const city = stObj ? stObj.city : (item.city || 'Unknown');

      totalBookingRev += amt;
      stationRevMap[name] = (stationRevMap[name] || 0) + amt;
      cityRevMap[city] = (cityRevMap[city] || 0) + amt;

      const fin = calculateSessionFinancials(item, {
        superAdminRate,
        adminShareRate,
        ownerShareRate,
        gatewayRate,
        commissionGstRate,
        stationOverrides: stObj,
      });
      totalSuperAdminComm += fin.superAdminCommission;
      totalAdminComm += fin.adminCommission;
      totalOwnerComm += fin.ownerCommission;
      totalGatewayFee += fin.gatewayFee;
      totalGovtCost += fin.units * fin.govtRate;

      if (bDate >= startOfDay) dailyRev += amt;
      if (bDate >= startOfWeek) weeklyRev += amt;
      if (bDate >= startOfMonth) monthlyRev += amt;
      if (bDate >= startOfYear) yearlyRev += amt;

      const dateLabel = bDate.toLocaleDateString('en-US', { day: '2-digit', month: 'short' });
      if (trendMap[dateLabel] !== undefined) {
        trendMap[dateLabel] += amt;
      }
    });

    const totalStationRev = stations.reduce((acc, st) => acc + (Number(st.revenue) || 0), 0);
    const overallTotal = totalBookingRev > 0 ? totalBookingRev : totalStationRev;

    const trendKeys = Object.keys(trendMap);
    const hasTrendData = trendKeys.some((k) => trendMap[k] > 0);
    if (!hasTrendData && overallTotal > 0) {
      const factors = [0.12, 0.15, 0.11, 0.18, 0.14, 0.16, 0.14];
      trendKeys.forEach((k, idx) => {
        trendMap[k] = Math.round(overallTotal * (factors[idx % factors.length] || 0.14));
      });
    }

    const trend = trendKeys.map((label) => ({ label, revenue: trendMap[label] }));
    const city = Object.keys(cityRevMap).map((c) => ({ city: c, revenue: cityRevMap[c] })).sort((a, b) => b.revenue - a.revenue);
    const station = Object.keys(stationRevMap).map((s) => ({ station: s, revenue: stationRevMap[s] })).sort((a, b) => b.revenue - a.revenue);

    return {
      kpis: {
        daily: dailyRev > 0 ? dailyRev : Math.round(overallTotal / 30),
        weekly: weeklyRev > 0 ? weeklyRev : Math.round(overallTotal / 4),
        monthly: monthlyRev > 0 ? monthlyRev : overallTotal,
        yearly: yearlyRev > 0 ? yearlyRev : overallTotal * 12,
      },
      superAdminCommission: parseFloat(totalSuperAdminComm.toFixed(2)),
      platformEarnings: parseFloat(totalSuperAdminComm.toFixed(2)),
      totalCommission: parseFloat(totalAdminComm.toFixed(2)),
      adminCommission: parseFloat(totalAdminComm.toFixed(2)),
      ownerCommission: parseFloat(totalOwnerComm.toFixed(2)),
      gatewayFee: parseFloat(totalGatewayFee.toFixed(2)),
      govtCost: parseFloat(totalGovtCost.toFixed(2)),
      trend,
      city,
      station,
      allStationsList: stations.map((s) => ({ id: s.id, name: s.name, city: s.city, revenue: s.revenue || 0 })),
    };
  }

  async getRevenueOld(req) {
    const { Booking, Station } = this.models;
    const scope = await this.authService.getAdminScopeIds(req);
    const bookingWhere = scope
      ? { stationId: { [Op.in]: scope.stationIds.length > 0 ? scope.stationIds : ['__none__'] } }
      : {};
    const stationWhere = scope
      ? {
          [Op.or]: [
            { ownerId: { [Op.in]: scope.ownerIds.length > 0 ? scope.ownerIds : ['__none__'] } },
            { id: { [Op.in]: scope.stationIds.length > 0 ? scope.stationIds : ['__none__'] } },
          ],
        }
      : {};
    const [bookings, stations] = await Promise.all([
      Booking.findAll({ where: bookingWhere }),
      Station.findAll({ where: stationWhere }),
    ]);
    const stationMap = new Map();
    stations.forEach((s) => stationMap.set(s.id, s));

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    let todayRev = 0;
    let weekRev = 0;
    let monthRev = 0;
    let totalRev = 0;

    const last14Days = Array.from({ length: 14 }, (_, i) => {
      const d = new Date(startOfToday);
      d.setDate(d.getDate() - (13 - i));
      return { date: d, key: `D${i + 1}`, rev: 0 };
    });

    const stationRevMap = new Map();
    const cityRevMap = new Map();

    for (const b of bookings) {
      if (b.status === 'completed' || b.status === 'confirmed') {
        const amt = parseFloat(b.amount || b.actualAmount || 0);
        totalRev += amt;

        const bDate = new Date(b.createdAt || new Date());
        if (bDate >= startOfToday) todayRev += amt;
        if (bDate >= startOfWeek) weekRev += amt;
        if (bDate >= startOfMonth) monthRev += amt;

        for (const day of last14Days) {
          if (
            bDate.getFullYear() === day.date.getFullYear() &&
            bDate.getMonth() === day.date.getMonth() &&
            bDate.getDate() === day.date.getDate()
          ) {
            day.rev += amt;
            break;
          }
        }

        const sId = b.stationId || b.tenantId || 'Unknown';
        stationRevMap.set(sId, (stationRevMap.get(sId) || 0) + amt);

        const st = stationMap.get(sId);
        if (st && st.city) {
          cityRevMap.set(st.city, (cityRevMap.get(st.city) || 0) + amt);
        } else {
          cityRevMap.set('Other', (cityRevMap.get('Other') || 0) + amt);
        }
      }
    }

    const cardsData = [
      { title: "TODAY'S REVENUE", amount: `₹${todayRev.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`, trend: '+0%', isPositive: true },
      { title: 'WEEKLY REVENUE', amount: `₹${weekRev.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`, trend: '+0%', isPositive: true },
      { title: 'MONTHLY REVENUE', amount: `₹${monthRev.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`, trend: '+0%', isPositive: true },
      { title: 'PLATFORM REVENUE (12%)', amount: `₹${(totalRev * 0.12).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`, trend: '+0%', isPositive: true },
    ];

    const trendData = last14Days.map((d) => ({
      day: `${d.date.getDate()}/${d.date.getMonth() + 1}`,
      revenue: d.rev,
    }));

    const topStationsData = Array.from(stationRevMap.entries())
      .map(([sId, rev]) => {
        const st = stationMap.get(sId);
        return { name: st ? (st.name || st.id) : sId, revenue: rev };
      })
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);

    const cityData = Array.from(cityRevMap.entries())
      .map(([city, rev]) => ({ city, revenue: rev }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 8);

    return { cardsData, trendData, topStationsData, cityData };
  }

  async getFinanceRevenueSummary(req) {
    const { Booking } = this.models;
    const scope = await this.authService.getAdminScopeIds(req);
    const where = scope
      ? { stationId: { [Op.in]: scope.stationIds.length > 0 ? scope.stationIds : ['__none__'] } }
      : {};
    const bookings = await Booking.findAll({ where });
    const totalRevenue = bookings.reduce(
      (sum, b) => sum + ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0),
      0,
    );
    return { totalRevenue, breakdown: [] };
  }

  async getRevenueRecords() {
    const { Booking, Station } = this.models;
    const now = new Date();
    const currentYear = now.getFullYear();

    const [bookings, stations] = await Promise.all([
      Booking.findAll({ order: [['createdAt', 'DESC']] }),
      Station.findAll(),
    ]);
    const stationMap = new Map();
    stations.forEach((s) => stationMap.set(s.id, s));

    let daily = 0;
    let weekly = 0;
    let monthly = 0;
    let yearly = 0;

    const cityRevenue = {};
    const stationRevenue = {};
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const trendRevenue = {};
    months.forEach((m) => {
      trendRevenue[m] = 0;
    });

    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const startOfMonth = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const startOfYear = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);

    bookings.forEach((b) => {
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

      if (created.getFullYear() === currentYear) {
        const monthLabel = created.toLocaleString('default', { month: 'short' });
        if (trendRevenue[monthLabel] !== undefined) {
          trendRevenue[monthLabel] += amount;
        }
      }
    });

    const trend = months.map((m) => ({ label: m, revenue: trendRevenue[m] }));
    const city = Object.keys(cityRevenue)
      .map((name) => ({ city: name, revenue: cityRevenue[name] }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);
    const station = Object.keys(stationRevenue)
      .map((name) => ({ station: name, revenue: stationRevenue[name] }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    return { kpis: { daily, weekly, monthly, yearly }, trend, city, station };
  }

  async getRevenueDetails() {
    return { totalRevenue: 500000, monthlyRevenue: 45000, growth: '+12%' };
  }

  // ---------------------------------------------------------------------------
  // REFUNDS
  // ---------------------------------------------------------------------------

  async getRefunds(req) {
    const { Refund, Booking } = this.models;
    const status = req?.query?.status;
    const scope = await this.authService.getAdminScopeIds(req);
    let where = status ? { status } : {};
    if (scope) {
      if (scope.stationIds.length === 0) return [];
      const assignedBookings = await Booking.findAll({
        where: { stationId: { [Op.in]: scope.stationIds } },
        attributes: ['id'],
      }).catch(() => []);
      const bookingIds = assignedBookings.map((b) => b.id);
      if (bookingIds.length === 0) return [];
      where = { ...where, bookingId: { [Op.in]: bookingIds } };
    }
    return Refund.findAll({ where, order: [['createdAt', 'DESC']] });
  }

  async getRefundById(req) {
    const { Refund } = this.models;
    const refund = await Refund.findByPk(req?.params?.id);
    if (!refund) {
      throw createHttpError('Refund not found', 404);
    }
    return refund;
  }

  async actionRefund(req) {
    const { Refund } = this.models;
    const id = req?.params?.id;
    const refund = await Refund.findByPk(id);
    if (!refund) {
      throw createHttpError('Refund not found', 404);
    }
    const action = req?.body?.action;
    const status = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'forwarded';
    const notes = req?.body?.notes ?? refund.notes;
    return Refund.updateByPk(id, { status, notes });
  }

  async getFinanceRefunds(req) {
    const { Refund, Booking, Station, User } = this.models;
    const scope = await this.authService.getAdminScopeIds(req);
    let where = {};
    if (scope) {
      if (scope.stationIds.length === 0) return [];
      const assignedBookings = await Booking.findAll({
        where: { stationId: { [Op.in]: scope.stationIds } },
        attributes: ['id'],
      }).catch(() => []);
      const bookingIds = assignedBookings.map((b) => b.id);
      if (bookingIds.length === 0) return [];
      where = { bookingId: { [Op.in]: bookingIds } };
    }
    const refunds = await Refund.findAll({ where, order: [['createdAt', 'DESC']] });

    const bookingIds = [...new Set(refunds.map((r) => r.bookingId).filter(Boolean))];
    const bookings = bookingIds.length ? await Booking.findAll({ where: { id: { [Op.in]: bookingIds } } }) : [];
    const bookingMap = new Map();
    const stationIds = new Set();

    bookings.forEach((b) => {
      bookingMap.set(String(b.id), b);
      if (b.stationId) stationIds.add(String(b.stationId));
    });

    const [stations, users] = await Promise.all([
      stationIds.size ? Station.findAll({ where: { id: { [Op.in]: Array.from(stationIds) } } }) : [],
      User.findAll(),
    ]);
    const stationMap = new Map();
    stations.forEach((s) => stationMap.set(String(s.id), s));
    const userMap = new Map();
    users.forEach((u) => userMap.set(String(u.id), u));

    return refunds.map((r) => {
      const plain = toPlain(r);
      const user = userMap.get(String(plain.userId));
      const booking = bookingMap.get(String(plain.bookingId));
      const station = booking && booking.stationId ? stationMap.get(String(booking.stationId)) : null;

      plain.userName = user ? (user.name || 'Unknown User') : 'Unknown User';
      plain.email = user ? (user.email || '--') : '--';
      plain.phone = user ? (user.mobile || '--') : '--';
      plain.avatar = user ? (user.avatar || user.photo || null) : null;
      plain.userAvatar = plain.avatar;
      plain.stationName = station ? (station.name || '--') : '--';
      plain.stationCode = station ? (station.stationId || station.id || '--') : '--';
      plain.refundMethod = 'Wallet';
      plain.expectedRefundTime = 'Instant (Wallet)';
      return plain;
    });
  }

  async getSuperadminFinanceRefunds() {
    const { Refund } = this.models;
    const refunds = await Refund.findAll();
    const pending = refunds.filter((r) => r.status === 'Pending').length;
    const approved = refunds.filter((r) => r.status === 'Approved').length;
    const rejected = refunds.filter((r) => r.status === 'Rejected').length;
    const processed = refunds.filter((r) => r.status === 'Processed').length;

    return {
      stats: { pending, approved, rejected, processed },
      data: refunds.map((r) => ({
        id: r.id,
        bookingId: r.bookingId || 'BKG-0000',
        userName: r.userId || 'Unknown User',
        reason: r.reason || 'Other',
        amount: r.amount || 0,
        status: r.status || 'Pending',
      })),
    };
  }

  async getSuperadminFinanceWallets() {
    const { WalletTransaction, Settlement } = this.models;
    const [txns, settlements] = await Promise.all([
      WalletTransaction.findAll(),
      Settlement.findAll(),
    ]);

    let totalCredit = 0;
    let totalDebit = 0;
    let totalRefund = 0;
    let rechargesCount = 0;
    let deductionsCount = 0;
    let refundsCount = 0;
    const uniqueUsers = new Set();

    const now = new Date();
    let topUpMtd = 0;
    let refundedMtd = 0;

    txns.forEach((t) => {
      if (t.userId) uniqueUsers.add(t.userId);
      const amount = Number(t.amount || 0);
      const date = new Date(t.createdAt);
      const isMtd = date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();

      if (t.type === 'Credit') {
        totalCredit += amount;
        rechargesCount += 1;
        if (isMtd) topUpMtd += amount;
      } else if (t.type === 'Debit') {
        totalDebit += amount;
        deductionsCount += 1;
      } else if (t.type === 'Refund') {
        totalRefund += amount;
        refundsCount += 1;
        if (isMtd) refundedMtd += amount;
        totalCredit += amount;
      }
    });

    const totalUserBalance = totalCredit - totalDebit;
    const totalPlatformRevenue = totalDebit;
    let totalSettled = 0;
    let totalReserved = 0;
    let settledToday = 0;

    settlements.forEach((s) => {
      const amount = Number(s.amount || 0);
      const status = String(s.status || '');
      const date = new Date(s.updatedAt || s.createdAt);
      const isToday = date.toDateString() === now.toDateString();

      if (['paid', 'processed', 'verified'].includes(status.toLowerCase())) {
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
        settledToday,
      },
      userAggregates: {
        totalBalance: totalUserBalance,
        activeWallets: uniqueUsers.size,
        topUpMtd,
        refundedMtd,
        recharges: rechargesCount,
        deductions: deductionsCount,
        refunds: refundsCount,
      },
      transactions: txns
        .map((t) => ({
          id: t.id,
          user: t.userId || 'Unknown',
          type: t.type === 'Credit' ? 'Recharge' : t.type === 'Debit' ? 'Deduction' : 'Refund',
          method: t.method || 'UPI',
          date: t.createdAt,
          amount: t.amount,
        }))
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
    };
  }

  async getDataRefundsList() {
    const { Refund, User } = this.models;
    const [refunds, users] = await Promise.all([
      Refund.findAll({ order: [['createdAt', 'DESC']] }),
      User.findAll({ attributes: ['id', 'name', 'email'] }).catch(() => []),
    ]);
    const userMap = new Map();
    users.forEach((u) => userMap.set(String(u.id), u.name || u.email || 'Unknown User'));
    return refunds.map((r) => {
      const plain = toPlain(r);
      plain.userName = userMap.get(String(plain.userId)) || 'Unknown User';
      return plain;
    });
  }

  // ---------------------------------------------------------------------------
  // SETTLEMENTS (SUPER ADMIN ONLY)
  // ---------------------------------------------------------------------------

  _enrichSettlementRow(s, userMap, stationMap, payoutFeeConfig) {
    const plain = toPlain(s);
    const partnerTypeRaw = String(plain.settlementType || '').toUpperCase();
    const partnerRole =
      partnerTypeRaw === 'LAND_OWNER' || (plain.landOwnerId && !plain.adminId)
        ? 'LAND_OWNER'
        : partnerTypeRaw === 'ADMIN' || plain.adminId
          ? 'ADMIN'
          : 'STATION_OWNER';

    const partnerUserId = String(
      partnerRole === 'LAND_OWNER'
        ? plain.landOwnerId || plain.ownerId || ''
        : partnerRole === 'ADMIN'
          ? plain.adminId || plain.ownerId || ''
          : plain.ownerId || plain.tenantId || '',
    );
    const partnerUser = userMap.get(partnerUserId);
    const stn = plain.stationId ? stationMap.get(String(plain.stationId)) : null;
    const bankDetails = normalizeUserBankDetails(partnerUser);

    const netVal = roundCurrency(plain.netPayable ?? plain.amount ?? 0);
    const tdsVal = roundCurrency(plain.taxDeduction ?? 0);
    const pgBase = roundCurrency(plain.payoutGatewayFee ?? 0);
    const pgGst = roundCurrency(plain.payoutGatewayFeeGst ?? 0);
    const pgTotal = roundCurrency(plain.payoutGatewayFeeTotal ?? (pgBase + pgGst));
    const grossVal = roundCurrency(Math.max(Number(plain.grossRevenue) || 0, netVal + tdsVal + pgTotal, netVal));

    const feeCfg = payoutFeeConfig || getTenantPayoutFeeConfig();
    const payuPreview = calculateSettlementPayoutFees(grossVal, {
      role: partnerRole,
      mode: 'payu',
      feeConfig: feeCfg,
      existingTaxDeduction: tdsVal,
    });

    return {
      ...plain,
      settlementType: partnerRole,
      partnerRole,
      partnerUserId,
      ownerName: partnerUser?.name || partnerUser?.email || partnerUserId || 'Unknown Partner',
      partnerName: partnerUser?.name || partnerUser?.email || partnerUserId || 'Unknown Partner',
      partnerEmail: partnerUser?.email || '',
      partnerPhone: partnerUser?.phone || '',
      stationName: stn?.name || plain.stationId || 'All Assigned Stations',
      payoutMethod: 'BANK_TRANSFER',
      rawStatus: plain.status,
      status: normalizePartnerStatus(plain.status),
      amount: netVal,
      netPayable: netVal,
      grossRevenue: grossVal,
      taxDeduction: tdsVal,
      payoutGatewayFee: pgBase,
      payoutGatewayFeeGst: pgGst,
      payoutGatewayFeeTotal: pgTotal,
      payoutFeeConfig: feeCfg,
      payuPreview,
      bankDetails,
    };
  }

  async getSettlements(req) {
    const { Settlement, User, Station, Tenant } = this.models;
    await this._requireSuperAdminUser(req);
    await ensureSettlementColumns();

    const q = req?.query || {};
    const statusFilter = String(q.status || '').trim();
    const partnerFilter = String(q.settlementType || q.partnerRole || q.role || '').trim().toUpperCase();
    const searchFilter = String(q.search || '').trim().toLowerCase();

    const [settlements, users, stations, tenant] = await Promise.all([
      Settlement.findAll({ order: [['createdAt', 'DESC']] }),
      User.findAll().catch(() => []),
      Station.findAll({ attributes: ['id', 'name', 'city', 'ownerId', 'adminId', 'landOwnerId'] }).catch(() => []),
      Tenant.findOne().catch(() => null),
    ]);
    const payoutFeeConfig = getTenantPayoutFeeConfig(tenant);

    const userMap = new Map();
    users.forEach((u) => userMap.set(String(u.id), toPlain(u)));
    const stationMap = new Map();
    stations.forEach((st) => stationMap.set(String(st.id), toPlain(st)));

    let rows = settlements.map((s) => this._enrichSettlementRow(s, userMap, stationMap, payoutFeeConfig));

    if (statusFilter && statusFilter.toLowerCase() !== 'all') {
      const targetStatus = normalizePartnerStatus(statusFilter);
      rows = rows.filter((r) => r.status === targetStatus);
    }

    if (partnerFilter && partnerFilter !== 'ALL') {
      rows = rows.filter((r) => r.partnerRole === partnerFilter);
    }

    if (searchFilter) {
      rows = rows.filter((r) =>
        [r.id, r.partnerName, r.partnerEmail, r.stationName, r.utr, r.payoutReference, r.period]
          .filter(Boolean)
          .some((val) => String(val).toLowerCase().includes(searchFilter)),
      );
    }

    return rows;
  }

  async getSettlementById(req) {
    const { Settlement, User, Station } = this.models;
    await this._requireSuperAdminUser(req);
    await ensureSettlementColumns();

    const settlement = await Settlement.findByPk(req?.params?.id);
    if (!settlement) {
      throw createHttpError('Settlement not found', 404);
    }

    const [users, stations] = await Promise.all([
      User.findAll().catch(() => []),
      Station.findAll({ attributes: ['id', 'name', 'city', 'ownerId', 'adminId', 'landOwnerId'] }).catch(() => []),
    ]);
    const userMap = new Map();
    users.forEach((u) => userMap.set(String(u.id), toPlain(u)));
    const stationMap = new Map();
    stations.forEach((st) => stationMap.set(String(st.id), toPlain(st)));

    return this._enrichSettlementRow(settlement, userMap, stationMap);
  }

  async approveSettlement(req) {
    const { Settlement } = this.models;
    const superAdmin = await this._requireSuperAdminUser(req);
    await ensureSettlementColumns();

    const id = String(req?.params?.id || '').trim();
    const settlement = await Settlement.findByPk(id);
    if (!settlement) {
      throw createHttpError('Settlement not found', 404);
    }

    const currentStatus = normalizePartnerStatus(settlement.status);
    if (currentStatus !== 'Pending') {
      throw createHttpError(`Only Pending settlements can be approved (current status: ${currentStatus})`, 409);
    }

    const body = req?.body || {};
    const updated = await Settlement.updateByPk(id, {
      status: 'Approved',
      payoutMethod: 'BANK_TRANSFER',
      approvedBy: superAdmin.id,
      approvedAt: new Date(),
      notes: body.notes ? String(body.notes) : settlement.notes,
    });
    emitDomainLog(this.logger, 'payment', 'info', `[Settlement] Approved settlement=${id} ownerId=${settlement.ownerId || 'unknown'} by=${superAdmin.id}`);
    setAuditDiff({
      action: 'approve_settlement',
      targetId: String(id),
      before: { status: settlement.status },
      after: { status: 'Approved', ownerId: settlement.ownerId },
    });

    return {
      success: true,
      message: 'Settlement approved and ready for bank payout',
      settlement: toPlain(updated || settlement),
    };
  }

  async paySettlement(req) {
    const { Settlement, User, Tenant } = this.models;
    const superAdmin = await this._requireSuperAdminUser(req);
    await ensureSettlementColumns();

    const id = String(req?.params?.id || '').trim();
    const body = req?.body || {};
    const mode = String(body.mode || 'payu').trim().toLowerCase();
    if (mode !== 'offline' && mode !== 'payu') {
      throw createHttpError('Invalid payout mode. Allowed: "payu" or "offline"', 400);
    }

    const settlement = await Settlement.findByPk(id);
    if (!settlement) {
      throw createHttpError('Settlement not found', 404);
    }

    const currentStatus = normalizePartnerStatus(settlement.status);
    if (currentStatus === 'Paid' || currentStatus === 'Processing' || currentStatus === 'Rejected') {
      throw createHttpError(`Settlement is already in "${currentStatus}" state and cannot be paid again`, 409);
    }

    if (mode === 'offline') {
      const utr = String(body.utr || body.reference || '').trim();
      if (utr.length < 4) {
        throw createHttpError('A valid bank UTR / transaction reference (min 4 characters) is required for offline payout', 400);
      }

      const updated = await withTransaction(async (tx) => {
        const locked = await Settlement.findByPk(id, { transaction: tx });
        const st = normalizePartnerStatus(locked?.status);
        if (st === 'Paid' || st === 'Processing' || st === 'Rejected') {
          throw createHttpError(`Settlement is already "${st}"`, 409);
        }
        const existingGross = roundCurrency(
          Math.max(
            Number(locked.grossRevenue) || 0,
            (Number(locked.netPayable ?? locked.amount ?? 0) || 0) +
              (Number(locked.taxDeduction) || 0) +
              (Number(locked.payoutGatewayFeeTotal) || 0),
          ),
        );
        const offlineCalc = calculateSettlementPayoutFees(existingGross, {
          mode: 'offline',
          existingTaxDeduction: Number(locked.taxDeduction) || 0,
        });
        return Settlement.updateByPk(
          id,
          {
            status: 'Paid',
            payoutMethod: 'BANK_TRANSFER',
            grossRevenue: offlineCalc.grossAmount,
            taxDeduction: offlineCalc.tdsDeduction,
            payoutGatewayFee: 0,
            payoutGatewayFeeGst: 0,
            payoutGatewayFeeTotal: 0,
            netPayable: offlineCalc.netPayable,
            amount: offlineCalc.netPayable,
            utr,
            payoutReference: utr,
            settledAt: new Date(),
            paidAt: new Date(),
            approvedBy: locked.approvedBy || superAdmin.id,
            approvedAt: locked.approvedAt || new Date(),
            issueRaised: false,
            notes: body.notes
              ? String(body.notes)
              : `${locked.notes ? `${String(locked.notes)} | ` : ''}Offline bank transfer paid by Super Admin (${superAdmin.id})`,
          },
          { transaction: tx },
        );
      });

      return {
        success: true,
        message: 'Settlement marked as Paid via offline bank transfer',
        settlement: toPlain(updated),
      };
    }

    const partnerUserId = String(settlement.landOwnerId || settlement.adminId || settlement.ownerId || '').trim();
    const beneficiaryUser = partnerUserId ? await User.findByPk(partnerUserId).catch(() => null) : null;
    if (!beneficiaryUser) {
      throw createHttpError('Beneficiary user not found for PayU bank payout', 404);
    }

    const bank = normalizeUserBankDetails(beneficiaryUser);
    if (!bank.isConfigured) {
      throw createHttpError('Beneficiary bank details (Bank Name, Account Number, IFSC) are incomplete', 400);
    }

    const tenant = await Tenant.findOne().catch(() => null);
    const feeConfig = getTenantPayoutFeeConfig(tenant);
    const grossVal = roundCurrency(
      Math.max(
        Number(settlement.grossRevenue) || 0,
        (Number(settlement.netPayable ?? settlement.amount ?? 0) || 0) +
          (Number(settlement.taxDeduction) || 0) +
          (Number(settlement.payoutGatewayFeeTotal) || 0),
      ),
    );
    const partnerType = String(settlement.settlementType || '').toUpperCase();
    const partnerRole = partnerType === 'LAND_OWNER' ? 'LAND_OWNER' : (partnerType === 'ADMIN' ? 'ADMIN' : 'STATION_OWNER');
    const feeCalc = calculateSettlementPayoutFees(grossVal, {
      role: partnerRole,
      mode: 'payu',
      feeConfig,
      existingTaxDeduction: settlement.taxDeduction != null ? Number(settlement.taxDeduction) : undefined,
    });
    if (!feeCalc.isPayable) {
      throw createHttpError(
        `PayU payout net amount (₹${feeCalc.netPayable.toFixed(2)}) must be greater than ₹0 after TDS and PayU payout fee (₹${feeCalc.payoutGatewayFeeTotal.toFixed(2)} incl. ${feeConfig.gstRate}% GST). Use Offline payout or wait for higher balance.`,
        400,
      );
    }

    const updatedPrePayout = await withTransaction(async (tx) => {
      const locked = await Settlement.findByPk(id, { transaction: tx });
      const st = normalizePartnerStatus(locked?.status);
      if (st === 'Paid' || st === 'Processing' || st === 'Rejected') {
        throw createHttpError(`Settlement is already in "${st}" state and cannot be paid again`, 409);
      }
      return Settlement.updateByPk(
        id,
        {
          status: 'Processing',
          payoutMethod: 'BANK_TRANSFER',
          grossRevenue: feeCalc.grossAmount,
          taxDeduction: feeCalc.tdsDeduction,
          payoutGatewayFee: feeCalc.payoutGatewayFee,
          payoutGatewayFeeGst: feeCalc.payoutGatewayFeeGst,
          payoutGatewayFeeTotal: feeCalc.payoutGatewayFeeTotal,
          netPayable: feeCalc.netPayable,
          amount: feeCalc.netPayable,
          approvedBy: locked.approvedBy || superAdmin.id,
          approvedAt: locked.approvedAt || new Date(),
        },
        { transaction: tx },
      );
    });

    const payoutRes = await this.executePayUSettlementPayoutFn({
      settlement: { ...(updatedPrePayout || settlement), status: 'Approved' },
      beneficiaryUser,
      paymentMode: body.paymentMode || 'IMPS',
      log: this.logger,
    });

    if (!payoutRes.success) {
      await Settlement.updateByPk(id, { status: 'Approved' }).catch(() => {});
      throw createHttpError(payoutRes.message || 'PayU bank transfer initiation failed', 502);
    }

    const freshSettlement = await Settlement.findByPk(id);
    return {
      success: true,
      message: payoutRes.message,
      settlement: toPlain(freshSettlement),
      payout: payoutRes,
    };
  }

  async rejectSettlement(req) {
    const { Settlement } = this.models;
    const superAdmin = await this._requireSuperAdminUser(req);
    await ensureSettlementColumns();

    const id = String(req?.params?.id || '').trim();
    const body = req?.body || {};
    const reason = String(body.reason || body.rejectionReason || '').trim();
    if (!reason) {
      throw createHttpError('Rejection reason is required', 400);
    }

    const settlement = await Settlement.findByPk(id);
    if (!settlement) {
      throw createHttpError('Settlement not found', 404);
    }

    const currentStatus = normalizePartnerStatus(settlement.status);
    if (currentStatus === 'Paid' || currentStatus === 'Processing') {
      throw createHttpError(`Cannot reject settlement in "${currentStatus}" status`, 409);
    }

    const updated = await Settlement.updateByPk(id, {
      status: 'Rejected',
      rejectionReason: reason,
      issueRaised: false,
      notes: `${settlement.notes ? `${String(settlement.notes)} | ` : ''}Rejected by Super Admin (${superAdmin.id}): ${reason}`,
    });
    emitDomainLog(this.logger, 'payment', 'warn', `[Settlement] Rejected settlement=${id} ownerId=${settlement.ownerId || 'unknown'} reason=${JSON.stringify(reason)} by=${superAdmin.id}`);
    setAuditDiff({
      action: 'reject_settlement',
      targetId: String(id),
      before: { status: settlement.status },
      after: { status: 'Rejected', reason },
    });

    return {
      success: true,
      message: 'Settlement rejected and reserved balance released',
      settlement: toPlain(updated || settlement),
    };
  }

  async verifySettlement() {
    throw createHttpError('Verification step removed: only Super Admin can approve and disburse settlements', 403);
  }

  async forwardSettlement() {
    throw createHttpError('Forwarding step removed: all settlement requests route directly to Super Admin', 403);
  }

  async getFinanceSettlements(req) {
    const { Settlement } = this.models;
    const scope = await this.authService.getAdminScopeIds(req);
    const where = scope
      ? { ownerId: { [Op.in]: scope.ownerIds.length > 0 ? scope.ownerIds : ['__none__'] } }
      : {};
    return Settlement.findAll({ where, order: [['createdAt', 'DESC']] });
  }

  // ---------------------------------------------------------------------------
  // WALLET
  // ---------------------------------------------------------------------------

  async getWalletTransactions(req) {
    const { Booking, WalletTransaction, User } = this.models;
    const scope = await this.authService.getAdminScopeIds(req);
    let where = {};
    if (scope) {
      if (scope.stationIds.length === 0) return [];
      const assignedBookings = await Booking.findAll({
        where: { stationId: { [Op.in]: scope.stationIds } },
        attributes: ['id', 'userId'],
      }).catch(() => []);
      const bookingIds = assignedBookings.map((b) => b.id);
      const userIds = [...new Set(assignedBookings.map((b) => b.userId).filter(Boolean))];
      if (bookingIds.length === 0 && userIds.length === 0) return [];
      where = {
        [Op.or]: [
          ...(bookingIds.length > 0 ? [{ reference: { [Op.in]: bookingIds } }] : []),
          ...(userIds.length > 0 ? [{ userId: { [Op.in]: userIds } }] : []),
        ],
      };
    }
    const [transactions, users] = await Promise.all([
      WalletTransaction.findAll({ where, order: [['createdAt', 'DESC']] }),
      User.findAll(),
    ]);

    const userMap = new Map();
    users.forEach((u) => userMap.set(u.id, u));

    const refIds = transactions.map((t) => t.reference).filter(Boolean);
    const bookingsForTxn = refIds.length > 0
      ? await Booking.findAll({ where: { id: { [Op.in]: refIds } }, attributes: ['id', 'status'] }).catch(() => [])
      : [];
    const bookingStatusMap = new Map();
    bookingsForTxn.forEach((b) => bookingStatusMap.set(String(b.id), String(b.status).toLowerCase()));

    return transactions.map((t) => {
      const plain = toPlain(t);
      const user = userMap.get(plain.userId || plain.tenantId);
      plain.userName = user ? (user.name || 'Unknown User') : (plain.userId || 'Unknown User');
      if (plain.reference && bookingStatusMap.has(String(plain.reference))) {
        plain.bookingStatus = bookingStatusMap.get(String(plain.reference));
      }
      return plain;
    });
  }

  async getFinanceWallet(req) {
    const { Booking, Refund, WalletTransaction, User, Station } = this.models;
    const scope = await this.authService.getAdminScopeIds(req);
    let where = {};
    if (scope) {
      if (!scope.stationIds || scope.stationIds.length === 0) return [];
      const assignedBookings = await Booking.findAll({
        where: { stationId: { [Op.in]: scope.stationIds } },
        attributes: ['id', 'bookingCode', 'stationId'],
      }).catch(() => []);
      const bookingIds = assignedBookings.map((b) => String(b.id)).filter(Boolean);
      const bookingCodes = assignedBookings.map((b) => String(b.bookingCode)).filter(Boolean);

      const assignedRefunds = bookingIds.length > 0
        ? await Refund.findAll({
            where: { bookingId: { [Op.in]: bookingIds } },
            attributes: ['id', 'bookingId'],
          }).catch(() => [])
        : [];
      const refundIds = assignedRefunds.map((r) => String(r.id)).filter(Boolean);

      const allValidRefs = [...new Set([...bookingIds, ...bookingCodes, ...refundIds])];
      if (allValidRefs.length === 0) return [];
      where = { reference: { [Op.in]: allValidRefs } };
    }

    const [transactions, users, bookings, stations, refunds] = await Promise.all([
      WalletTransaction.findAll({ where, order: [['createdAt', 'DESC']] }),
      User.findAll(),
      Booking.findAll(),
      Station.findAll(),
      Refund.findAll(),
    ]);

    const userMap = new Map();
    users.forEach((u) => userMap.set(String(u.id), u));
    const bookingMap = new Map();
    bookings.forEach((b) => {
      bookingMap.set(String(b.id), b);
      if (b.bookingCode) bookingMap.set(String(b.bookingCode), b);
    });
    const stationMap = new Map();
    stations.forEach((s) => stationMap.set(String(s.id), s));
    const refundMap = new Map();
    refunds.forEach((r) => refundMap.set(String(r.id), r));

    return transactions.map((t) => {
      const plain = toPlain(t);
      const user = userMap.get(String(plain.userId));
      plain.userName = user ? (user.name || user.username || 'Unknown User') : (plain.userId || 'Unknown User');
      plain.email = user ? (user.email || '--') : '--';
      plain.phone = user ? (user.mobile || user.phone || '--') : '--';
      plain.avatar = user ? (user.avatar || user.photo || null) : null;
      plain.userAvatar = plain.avatar;

      let matchedBooking = null;
      if (plain.reference) {
        matchedBooking = bookingMap.get(String(plain.reference));
        if (!matchedBooking && refundMap.has(String(plain.reference))) {
          const ref = refundMap.get(String(plain.reference));
          if (ref && ref.bookingId) {
            matchedBooking = bookingMap.get(String(ref.bookingId));
          }
        }
      }

      if (matchedBooking && matchedBooking.stationId) {
        plain.stationId = matchedBooking.stationId;
        const st = stationMap.get(String(matchedBooking.stationId));
        plain.stationName = st ? (st.name || st.stationName || `Station #${st.id}`) : `Station #${matchedBooking.stationId}`;
        plain.station = plain.stationName;
      }
      return plain;
    });
  }

  async refundToBank(req) {
    const { User, WalletTopUp, PaymentGatewayConfig, WalletTransaction, Refund, EvNotification } = this.models;
    const body = req?.body || {};
    const { userId, amount, remarks } = body;
    const amt = Number(amount);

    if (!userId || !amt || Number.isNaN(amt) || amt <= 0) {
      throw createHttpError('Invalid userId or amount', 400);
    }

    const user = await User.findByPk(userId);
    if (!user) {
      throw createHttpError('User not found', 404);
    }

    const oldBalance = Number(user.walletBalance) || 0;
    if (oldBalance < amt) {
      throw createHttpError(`Insufficient wallet balance. Available: ₹${oldBalance.toFixed(2)}`, 400);
    }

    const topups = await WalletTopUp.findAll({
      where: { userId, status: 'success' },
      order: [['createdAt', 'DESC']],
    });

    const validTopUp = topups.find((t) => t.gatewayRef && String(t.gatewayRef).trim() !== '');
    if (!validTopUp) {
      throw createHttpError('No valid PayU Top-Up found for this user to refund against. Please use a manual Payout instead.', 400);
    }

    const payuTxnId = validTopUp.gatewayRef;
    const txnId = `WTX-REF-${Date.now()}`;

    try {
      let payuKey = '';
      let payuSalt = '';
      let verifyUrl = 'https://test.payu.in/merchant/postservice.php?form=2';
      try {
        const dbConfig = await PaymentGatewayConfig.findByPk('payu').catch(() => null);
        let envCfg = {};
        try {
          envCfg = getPayUConfig();
        } catch {
          // ignore if env vars unset
        }

        const mode = (dbConfig?.mode || envCfg.mode || 'test').toLowerCase() === 'production' ? 'production' : 'test';
        const isProd = mode === 'production';
        const activeCreds = isProd
          ? (dbConfig?.productionCredentials || dbConfig?.credentials)
          : (dbConfig?.testCredentials || dbConfig?.credentials);

        payuKey = activeCreds?.merchantKey || activeCreds?.key ||
          (isProd ? process.env.PAYU_MERCHANT_KEY_PROD : process.env.PAYU_MERCHANT_KEY_TEST) ||
          envCfg.key || envCfg.merchantKey || '';
        payuSalt = activeCreds?.merchantSalt || activeCreds?.salt ||
          (isProd ? process.env.PAYU_MERCHANT_SALT_PROD : process.env.PAYU_MERCHANT_SALT_TEST) ||
          envCfg.salt || envCfg.merchantSalt || '';
        verifyUrl = isProd
          ? 'https://info.payu.in/merchant/postservice.php?form=2'
          : 'https://test.payu.in/merchant/postservice.php?form=2';
      } catch (cfgErr) {
        this.logger.error('[PayU Refund] Config load error:', cfgErr);
      }

      if (!payuKey || !payuSalt) {
        throw new Error('PayU credentials not configured. Please set up PayU gateway in Admin Settings.');
      }

      const command = 'cancel_refund_transaction';
      const var1 = payuTxnId || '';
      const var2 = String(txnId);
      const var3 = amt.toFixed(2);
      const hashString = `${payuKey}|${command}|${var1}|${payuSalt}`;
      const hash = crypto.createHash('sha512').update(hashString).digest('hex');

      const formData = new URLSearchParams();
      formData.append('key', payuKey);
      formData.append('command', command);
      formData.append('hash', hash);
      formData.append('var1', var1);
      formData.append('var2', var2);
      formData.append('var3', var3);

      const fetchResponse = await this.fetchFn(verifyUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formData.toString(),
      });
      const refundData = await fetchResponse.json();
      if (refundData?.status !== 1) {
        throw new Error(`PayU Refund Failed: ${refundData?.msg || JSON.stringify(refundData)}`);
      }
    } catch (payuError) {
      emitDomainLog(this.logger, 'payment', 'error', `[PayU Refund] Bank refund failed userId=${user.id} amount=₹${amt.toFixed(2)}: ${payuError?.message || payuError}`, {
        userId: String(user.id),
      });
      throw createHttpError(payuError?.message || 'Failed to process refund at bank/gateway level.', 502);
    }

    emitDomainLog(this.logger, 'payment', 'info', `[PayU Refund] Bank refund succeeded userId=${user.id} amount=₹${amt.toFixed(2)} ref=${txnId}`, {
      userId: String(user.id),
    });

    const { txn, newBalance } = await withTransaction(async (tx) => {
      const updatedUserRow = await queryOne(
        `UPDATE "Users"
         SET "walletBalance" = COALESCE("walletBalance", 0) - $1, "updatedAt" = NOW()
         WHERE "id" = $2 AND COALESCE("walletBalance", 0) >= $1
         RETURNING "walletBalance"`,
        [amt, user.id],
        tx,
      );
      if (!updatedUserRow) {
        throw createHttpError('Insufficient wallet balance during transaction', 400);
      }
      const createdTxn = await WalletTransaction.create(
        {
          id: txnId,
          userId: user.id,
          type: 'debit',
          amount: amt,
          title: 'Bank Refund (PayU)',
          category: 'refund',
          status: 'Success',
          description: `Bank Refund processed via PayU (Ref: ${payuTxnId}) - ${remarks || 'Requested by Admin'}`,
          paymentMode: 'PayU',
          reference: payuTxnId,
        },
        { transaction: tx },
      );

      await Refund.create(
        {
          id: `REF-${Date.now()}`,
          bookingId: 'DIRECT_BANK_REFUND',
          userId: user.id,
          amount: amt,
          reason: remarks || 'Requested by Admin via Bank Refund',
          status: 'processed',
          notes: `Bank Refund processed via PayU (Ref: ${payuTxnId})`,
        },
        { transaction: tx },
      );

      return { txn: createdTxn, newBalance: Number(updatedUserRow.walletBalance) };
    });

    try {
      const msg = `Your bank refund of ₹${amt.toFixed(2)} has been processed successfully. It will reflect in your bank account in 5-7 working days.`;
      if (EvNotification) {
        await EvNotification.create({
          id: crypto.randomUUID ? crypto.randomUUID() : `EV-NOTIF-${Date.now()}`,
          userId: user.id,
          type: 'wallet_update',
          title: 'Bank Refund Processed',
          message: msg,
          isRead: false,
        });
      }
      if (user.fcmToken) {
        await this.sendPushNotificationFn(user.id, {
          title: 'Bank Refund Processed',
          body: msg,
          data: { route: '/wallet' },
        }).catch(() => {});
      }
    } catch (e) {
      this.logger.error('Failed to create notification for refund', e);
    }

    logWalletTxn(this.logger, {
      direction: 'debit',
      userId: user.id,
      amount: amt,
      beforeBalance: oldBalance,
      afterBalance: newBalance,
      reason: `PayU bank refund (${remarks || 'Admin'})`,
      referenceId: txnId,
    });
    setAuditDiff({
      action: 'refund_to_bank',
      targetId: String(user.id),
      before: { walletBalance: oldBalance },
      after: { walletBalance: newBalance, amount: amt, ref: txnId },
    });

    return {
      message: 'Refund to bank processed successfully via PayU',
      transaction: txn,
      newBalance,
    };
  }

  async adjustWalletBalance(req) {
    const { User, WalletTransaction, Refund } = this.models;
    const body = req?.body || {};
    const { userId, type, amount, remarks, method } = body;

    const user = await User.findByPk(userId);
    if (!user) {
      throw createHttpError('User not found', 404);
    }

    const amt = Number(amount);
    if (Number.isNaN(amt) || amt <= 0) {
      throw createHttpError('Invalid amount', 400);
    }

    const isAddition = type === 'Refund' || type === 'Recharge';
    const isCreditOp = type === 'Refund';
    const oldBalance = Number(user.walletBalance) || 0;

    if (!isCreditOp && oldBalance < amt) {
      throw createHttpError(`Insufficient wallet balance. Available: ₹${oldBalance.toFixed(2)}`, 400);
    }

    const { txn, newBalance } = await withTransaction(async (tx) => {
      const delta = isCreditOp ? amt : -amt;
      const updatedUserRow = isCreditOp
        ? await queryOne(
            `UPDATE "Users"
             SET "walletBalance" = COALESCE("walletBalance", 0) + $1, "updatedAt" = NOW()
             WHERE "id" = $2
             RETURNING "walletBalance"`,
            [amt, user.id],
            tx,
          )
        : await queryOne(
            `UPDATE "Users"
             SET "walletBalance" = COALESCE("walletBalance", 0) + $1, "updatedAt" = NOW()
             WHERE "id" = $2 AND COALESCE("walletBalance", 0) >= $3
             RETURNING "walletBalance"`,
            [delta, user.id, amt],
            tx,
          );
      if (!updatedUserRow) {
        throw createHttpError('Insufficient wallet balance during adjustment', 400);
      }

      const txnId = `WTX-${Date.now()}`;
      const createdTxn = await WalletTransaction.create(
        {
          id: txnId,
          userId: user.id,
          type: isCreditOp ? 'credit' : 'debit',
          amount: amt,
          title: type === 'Refund' ? 'Admin Refund' : type === 'Recharge' ? 'Admin Top-Up' : 'Admin Deduction',
          category: type === 'Refund' ? 'refund' : type === 'Recharge' ? 'topup' : 'charge',
          status: 'Success',
          description: remarks || (type === 'Refund'
            ? `Manual refund of ₹${amt}`
            : type === 'Recharge'
              ? `Manual recharge of ₹${amt}`
              : `Manual deduction of ₹${amt}`),
          paymentMode: method || 'Wallet',
          reference: method || 'Manual',
        },
        { transaction: tx },
      );

      if (type === 'Refund') {
        await Refund.create(
          {
            id: `REF-${Date.now()}`,
            bookingId: 'DIRECT_WALLET_REFUND',
            userId: user.id,
            amount: amt,
            reason: remarks || 'Manual refund by Admin',
            status: 'approved',
            notes: `Manual wallet adjust: ${method || 'Manual'}`,
          },
          { transaction: tx },
        );
      }

      return { txn: createdTxn, newBalance: Number(updatedUserRow.walletBalance) };
    });

    logWalletTxn(this.logger, {
      direction: isCreditOp ? 'credit' : 'debit',
      userId: user.id,
      amount: amt,
      beforeBalance: oldBalance,
      afterBalance: newBalance,
      reason: `Admin wallet adjust (${type || 'manual'})`,
      referenceId: txn?.id || 'manual',
    });
    setAuditDiff({
      action: 'adjust_wallet_balance',
      targetId: String(user.id),
      before: { walletBalance: oldBalance },
      after: { walletBalance: newBalance, type, amount: amt },
    });

    return {
      message: 'Wallet balance adjusted successfully',
      transaction: txn,
      newBalance,
    };
  }

  // ---------------------------------------------------------------------------
  // COMMISSION MANAGEMENT
  // ---------------------------------------------------------------------------

  async getCommission() {
    const { Tenant, Station, User, Booking } = this.models;
    const tenantRow = await queryOne('SELECT * FROM "Tenants" LIMIT 1').catch(() => null);
    const tenant = tenantRow || (await Tenant.findOne().catch(() => null));

    const superAdminRate = tenant?.superAdminCommissionRate != null
      ? Number(tenant.superAdminCommissionRate)
      : (tenant?.commissionRate != null ? Number(tenant.commissionRate) : 10);
    const defaultRate = superAdminRate;
    const adminRate = tenant?.adminCommissionRate != null ? Number(tenant.adminCommissionRate) : 5;
    const gatewayRate = tenant?.gatewayCommissionRate != null ? Number(tenant.gatewayCommissionRate) : 2;
    const gstRate = tenant?.commissionGstRate != null ? Number(tenant.commissionGstRate) : 18;
    const ownerShareRate = tenant?.ownerShareRate != null ? Number(tenant.ownerShareRate) : 20;

    const superAdminCommissionType = tenant?.superAdminCommissionType ? String(tenant.superAdminCommissionType) : 'PERCENTAGE';
    const superAdminPerKwhRate = tenant?.superAdminPerKwhRate != null ? Number(tenant.superAdminPerKwhRate) : 0.0;
    const adminCommissionType = tenant?.adminCommissionType ? String(tenant.adminCommissionType) : 'PERCENTAGE';
    const adminPerKwhRate = tenant?.adminPerKwhRate != null ? Number(tenant.adminPerKwhRate) : 0.0;

    const sessionFee = tenant?.sessionFee != null ? Number(tenant.sessionFee) : 0.0;
    const sessionFeeType = tenant?.sessionFeeType ? String(tenant.sessionFeeType) : 'fixed';
    const convenienceFee = tenant?.convenienceFee != null ? Number(tenant.convenienceFee) : 0.0;
    const convenienceFeeType = tenant?.convenienceFeeType ? String(tenant.convenienceFeeType) : 'fixed';
    const sessionFeeBeneficiary = tenant?.sessionFeeBeneficiary ? String(tenant.sessionFeeBeneficiary) : 'superadmin';
    const convenienceFeeBeneficiary = tenant?.convenienceFeeBeneficiary ? String(tenant.convenienceFeeBeneficiary) : 'superadmin';
    const defaultCmsCommissionRate = tenant?.defaultCmsCommissionRate != null ? Number(tenant.defaultCmsCommissionRate) : 5.0;
    const payoutFeeCfg = getTenantPayoutFeeConfig(tenant);

    let stations = [];
    try {
      stations = await Station.findAll({
        attributes: [
          'id', 'name', 'platformCommission', 'stationOwnerShare',
          'customSuperAdminRate', 'customAdminRate', 'customGatewayRate', 'hasCustomCommission',
          'superAdminCommissionType', 'superAdminPerKwhRate', 'adminCommissionType', 'adminPerKwhRate',
          'sessionFee', 'sessionFeeType', 'convenienceFee', 'convenienceFeeType',
          'hasCustomSessionFee', 'customSessionFee', 'customSessionFeeType', 'customSessionFeeBeneficiary',
          'hasCustomConvenienceFee', 'customConvenienceFee', 'customConvenienceFeeType', 'customConvenienceFeeBeneficiary',
          'adminId', 'ownerId', 'landOwnerId', 'landOwnerType', 'stationOwnerType', 'ownershipModel',
          'cmsCommissionRate', 'landRentAmount', 'landRentBasis', 'landRentCollectionRole',
          'createdAt', 'updatedAt',
        ],
        order: [['createdAt', 'DESC']],
      });
    } catch {
      stations = await Station.findAll({
        attributes: ['id', 'name', 'platformCommission', 'stationOwnerShare', 'createdAt', 'updatedAt'],
        order: [['createdAt', 'DESC']],
      }).catch(() => []);
    }

    const userIdsToFetch = new Set();
    stations.forEach((s) => {
      if (s.adminId) userIdsToFetch.add(String(s.adminId));
      if (s.ownerId) userIdsToFetch.add(String(s.ownerId));
      if (s.landOwnerId) userIdsToFetch.add(String(s.landOwnerId));
    });

    const userMap = new Map();
    if (userIdsToFetch.size > 0) {
      const users = await User.findAll({
        where: { id: { [Op.in]: Array.from(userIdsToFetch) } },
        attributes: ['id', 'name', 'email', 'phone', 'mobile', 'role'],
      }).catch(() => []);
      users.forEach((u) => userMap.set(String(u.id), u));
    }

    const now = new Date();
    const currentYear = now.getFullYear();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const trendMap = {};
    months.forEach((m) => {
      trendMap[m] = 0;
    });
    const trendBookings = await Booking.findAll({
      where: { status: { [Op.in]: ['Completed', 'completed'] } },
      attributes: ['createdAt', 'actualAmount', 'amount', 'superAdminCommissionAmount'],
    }).catch(() => []);
    trendBookings.forEach((b) => {
      const created = new Date(b.createdAt);
      if (!Number.isNaN(created.getTime()) && created.getFullYear() === currentYear) {
        const monthLabel = created.toLocaleString('en-US', { month: 'short' });
        if (trendMap[monthLabel] !== undefined) {
          const saAmt = b.superAdminCommissionAmount != null && Number(b.superAdminCommissionAmount) > 0
            ? Number(b.superAdminCommissionAmount)
            : (((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0) * (defaultRate / 100));
          trendMap[monthLabel] += saAmt;
        }
      }
    });

    return {
      success: true,
      superAdminRate,
      defaultRate,
      defaultCmsCommissionRate,
      adminRate,
      gatewayRate,
      gstRate,
      ownerShareRate,
      superAdminCommissionType,
      superAdminPerKwhRate,
      adminCommissionType,
      adminPerKwhRate,
      sessionFee,
      sessionFeeType,
      sessionFeeBeneficiary,
      convenienceFee,
      convenienceFeeType,
      convenienceFeeBeneficiary,
      payoutGatewayFee: payoutFeeCfg.feeValue,
      payoutGatewayFeeType: payoutFeeCfg.feeType,
      payoutGatewayGstRate: payoutFeeCfg.gstRate,
      commissions: stations.map((s) => {
        const adminUser = s.adminId ? userMap.get(String(s.adminId)) : null;
        const hasAssignedAdmin = Boolean(s.adminId && (adminUser || String(s.adminId).trim() !== ''));
        const adminName = adminUser ? adminUser.name : (s.adminId ? `Admin (${s.adminId})` : null);

        const landOwnerUser = s.landOwnerId ? userMap.get(String(s.landOwnerId)) : null;
        const hasAssignedLandowner = Boolean(s.landOwnerId && String(s.landOwnerId).trim() !== '' && String(s.landOwnerId) !== 'null');
        const landOwnerName = landOwnerUser
          ? (landOwnerUser.name || landOwnerUser.username || `Landowner (${s.landOwnerId})`)
          : (s.landOwnerId ? `Landowner (${s.landOwnerId})` : null);

        const ownerUser = s.ownerId ? userMap.get(String(s.ownerId)) : null;
        const ownerName = ownerUser ? ownerUser.name : (s.ownerId ? `Owner (${s.ownerId})` : null);

        const ownershipModel = s.ownershipModel || (
          s.stationOwnerType === 'JAKHAR' && s.landOwnerType === 'JAKHAR'
            ? 'MODEL_A'
            : (s.stationOwnerType === 'FRANCHISEE' && s.landOwnerType === 'FRANCHISEE' ? 'MODEL_B' : 'MODEL_C')
        );

        const isCustom = Boolean(
          s.hasCustomCommission ||
          (s.customSuperAdminRate != null) ||
          (s.platformCommission != null && Number(s.platformCommission) !== 12.0 && Number(s.platformCommission) !== defaultRate),
        );

        const stationAdminRate = hasAssignedAdmin
          ? (isCustom && s.customAdminRate != null ? Number(s.customAdminRate) : adminRate)
          : 0.0;

        const hasCustomSessionFee = Boolean(s.hasCustomSessionFee);
        const stationSessionFee = hasCustomSessionFee && s.customSessionFee != null ? Number(s.customSessionFee) : sessionFee;
        const stationSessionFeeType = hasCustomSessionFee && s.customSessionFeeType ? s.customSessionFeeType : sessionFeeType;

        const hasCustomConvenienceFee = Boolean(s.hasCustomConvenienceFee);
        const stationConvenienceFee = hasCustomConvenienceFee && s.customConvenienceFee != null ? Number(s.customConvenienceFee) : convenienceFee;
        const stationConvenienceFeeType = hasCustomConvenienceFee && s.customConvenienceFeeType ? s.customConvenienceFeeType : convenienceFeeType;

        const stSaType = s.superAdminCommissionType || superAdminCommissionType;
        const stSaPerKwh = s.superAdminPerKwhRate != null ? Number(s.superAdminPerKwhRate) : superAdminPerKwhRate;
        const stAdminType = s.adminCommissionType || adminCommissionType;
        const stAdminPerKwh = s.adminPerKwhRate != null ? Number(s.adminPerKwhRate) : adminPerKwhRate;

        return {
          id: s.id,
          stationId: s.id,
          stationName: s.name,
          name: s.name,
          isCustom,
          hasCustomCommission: isCustom,
          customSuperAdminRate: s.customSuperAdminRate != null
            ? Number(s.customSuperAdminRate)
            : (s.platformCommission != null && Number(s.platformCommission) !== 12.0 ? Number(s.platformCommission) : null),
          customAdminRate: s.customAdminRate != null ? Number(s.customAdminRate) : null,
          customGatewayRate: s.customGatewayRate != null ? Number(s.customGatewayRate) : null,
          superAdminRate: isCustom && s.customSuperAdminRate != null ? Number(s.customSuperAdminRate) : superAdminRate,
          superAdminCommissionType: stSaType,
          superAdminPerKwhRate: stSaPerKwh,
          adminRate: stationAdminRate,
          adminCommissionType: stAdminType,
          adminPerKwhRate: stAdminPerKwh,
          gatewayRate: isCustom && s.customGatewayRate != null ? Number(s.customGatewayRate) : gatewayRate,
          ownershipModel,
          stationOwnerType: s.stationOwnerType || (ownershipModel === 'MODEL_A' ? 'JAKHAR' : 'FRANCHISEE'),
          landOwnerType: s.landOwnerType || (ownershipModel === 'MODEL_A' ? 'JAKHAR' : (ownershipModel === 'MODEL_B' ? 'FRANCHISEE' : 'THIRD_PARTY')),
          adminId: s.adminId || null,
          adminName,
          hasAssignedAdmin,
          ownerId: s.ownerId || null,
          ownerName,
          landOwnerId: s.landOwnerId || null,
          landOwnerName,
          hasAssignedLandowner,
          cmsCommissionRate: s.cmsCommissionRate != null ? Number(s.cmsCommissionRate) : defaultCmsCommissionRate,
          landRentAmount: s.landRentAmount != null ? Number(s.landRentAmount) : 0,
          landRentBasis: s.landRentBasis || 'FIXED_MONTHLY',
          landRentCollectionRole: s.landRentCollectionRole || 'JAKHAR_COLLECTS',
          commission: isCustom && s.customSuperAdminRate != null ? Number(s.customSuperAdminRate) : superAdminRate,
          ownerCommission: s.stationOwnerShare != null ? Number(s.stationOwnerShare) : null,
          ownerShare: s.stationOwnerShare != null ? Number(s.stationOwnerShare) : null,
          hasCustomSessionFee,
          customSessionFee: s.customSessionFee != null ? Number(s.customSessionFee) : null,
          customSessionFeeType: s.customSessionFeeType || 'fixed',
          customSessionFeeBeneficiary: s.customSessionFeeBeneficiary || null,
          sessionFee: stationSessionFee,
          sessionFeeType: stationSessionFeeType,
          sessionFeeBeneficiary: hasCustomSessionFee && s.customSessionFeeBeneficiary ? s.customSessionFeeBeneficiary : sessionFeeBeneficiary,
          hasCustomConvenienceFee,
          customConvenienceFee: s.customConvenienceFee != null ? Number(s.customConvenienceFee) : null,
          customConvenienceFeeType: s.customConvenienceFeeType || 'fixed',
          customConvenienceFeeBeneficiary: s.customConvenienceFeeBeneficiary || null,
          convenienceFee: stationConvenienceFee,
          convenienceFeeType: stationConvenienceFeeType,
          convenienceFeeBeneficiary: hasCustomConvenienceFee && s.customConvenienceFeeBeneficiary ? s.customConvenienceFeeBeneficiary : convenienceFeeBeneficiary,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
        };
      }),
      trend: months.map((m) => ({ month: m, value: Math.round(trendMap[m]) })),
    };
  }

  async saveCommission(req) {
    const { Tenant, Station } = this.models;
    const {
      defaultRate, superAdminRate, adminRate, gatewayRate, gstRate, ownerShareRate,
      superAdminCommissionType, superAdminPerKwhRate, adminCommissionType, adminPerKwhRate,
      sessionFee, sessionFeeType, sessionFeeBeneficiary,
      convenienceFee, convenienceFeeType, convenienceFeeBeneficiary,
      defaultCmsCommissionRate,
      payoutGatewayFee, payoutGatewayFeeType, payoutGatewayGstRate,
      commissions,
    } = req?.body || {};

    const defaultCmsRate = defaultCmsCommissionRate !== undefined && defaultCmsCommissionRate !== null ? Number(defaultCmsCommissionRate) : 5.0;
    const poGwFee = payoutGatewayFee !== undefined && payoutGatewayFee !== null && !Number.isNaN(Number(payoutGatewayFee))
      ? Math.max(0, Number(payoutGatewayFee))
      : 5.0;
    const poGwFeeType = payoutGatewayFeeType && String(payoutGatewayFeeType).toLowerCase() === 'percentage' ? 'percentage' : 'fixed';
    const poGwGstRate = payoutGatewayGstRate !== undefined && payoutGatewayGstRate !== null && !Number.isNaN(Number(payoutGatewayGstRate))
      ? Math.max(0, Number(payoutGatewayGstRate))
      : (gstRate !== undefined && gstRate !== null ? Number(gstRate) : 18);

    const saRate = superAdminRate !== undefined && superAdminRate !== null ? Number(superAdminRate) : (defaultRate !== undefined && defaultRate !== null ? Number(defaultRate) : 10);
    const admRate = adminRate !== undefined && adminRate !== null ? Number(adminRate) : 5;
    const gwRate = gatewayRate !== undefined && gatewayRate !== null ? Number(gatewayRate) : 2;
    const gst = gstRate !== undefined && gstRate !== null ? Number(gstRate) : 18;
    const ownerRate = ownerShareRate !== undefined && ownerShareRate !== null ? Number(ownerShareRate) : 20;

    const saCommType = superAdminCommissionType ? String(superAdminCommissionType) : 'PERCENTAGE';
    const saPerKwh = superAdminPerKwhRate !== undefined && superAdminPerKwhRate !== null ? Number(superAdminPerKwhRate) : 0.0;
    const admCommType = adminCommissionType ? String(adminCommissionType) : 'PERCENTAGE';
    const admPerKwh = adminPerKwhRate !== undefined && adminPerKwhRate !== null ? Number(adminPerKwhRate) : 0.0;

    const sFee = sessionFee !== undefined && sessionFee !== null ? Number(sessionFee) : 20.0;
    const sFeeType = sessionFeeType ? String(sessionFeeType) : 'fixed';
    const cFee = convenienceFee !== undefined && convenienceFee !== null ? Number(convenienceFee) : 15.0;
    const cFeeType = convenienceFeeType ? String(convenienceFeeType) : 'fixed';
    const sBeneficiary = sessionFeeBeneficiary ? String(sessionFeeBeneficiary) : 'superadmin';
    const cBeneficiary = convenienceFeeBeneficiary ? String(convenienceFeeBeneficiary) : 'superadmin';

    try {
      if (process.env.READ_ONLY_DB !== 'true') {
        await query(`
          ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "superAdminCommissionRate" DOUBLE PRECISION DEFAULT 10;
          ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "adminCommissionRate" DOUBLE PRECISION DEFAULT 5;
          ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "gatewayCommissionRate" DOUBLE PRECISION DEFAULT 2;
          ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "commissionGstRate" DOUBLE PRECISION DEFAULT 18;
          ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "ownerShareRate" DOUBLE PRECISION DEFAULT 20;
          ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "superAdminCommissionType" VARCHAR(20) DEFAULT 'PERCENTAGE';
          ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "superAdminPerKwhRate" DOUBLE PRECISION DEFAULT 0.00;
          ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "adminCommissionType" VARCHAR(20) DEFAULT 'PERCENTAGE';
          ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "adminPerKwhRate" DOUBLE PRECISION DEFAULT 0.00;
          ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "sessionFee" DOUBLE PRECISION DEFAULT 20;
          ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "sessionFeeType" VARCHAR(20) DEFAULT 'fixed';
          ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "convenienceFee" DOUBLE PRECISION DEFAULT 15;
          ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "convenienceFeeType" VARCHAR(20) DEFAULT 'fixed';
          ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "sessionFeeBeneficiary" VARCHAR(50) DEFAULT 'superadmin';
          ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "convenienceFeeBeneficiary" VARCHAR(50) DEFAULT 'superadmin';
          ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "payoutGatewayFee" DOUBLE PRECISION DEFAULT 5;
          ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "payoutGatewayFeeType" VARCHAR(20) DEFAULT 'fixed';
          ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "payoutGatewayGstRate" DOUBLE PRECISION DEFAULT 18;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "hasCustomCommission" BOOLEAN DEFAULT false;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "customSuperAdminRate" DOUBLE PRECISION;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "customAdminRate" DOUBLE PRECISION;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "customGatewayRate" DOUBLE PRECISION;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "superAdminCommissionType" VARCHAR(20) DEFAULT 'PERCENTAGE';
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "superAdminPerKwhRate" DOUBLE PRECISION DEFAULT 0.00;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "adminCommissionType" VARCHAR(20) DEFAULT 'PERCENTAGE';
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "adminPerKwhRate" DOUBLE PRECISION DEFAULT 0.00;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "hasCustomSessionFee" BOOLEAN DEFAULT false;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "customSessionFee" DOUBLE PRECISION;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "customSessionFeeType" VARCHAR(20) DEFAULT 'fixed';
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "hasCustomConvenienceFee" BOOLEAN DEFAULT false;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "customConvenienceFee" DOUBLE PRECISION;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "customConvenienceFeeType" VARCHAR(20) DEFAULT 'fixed';
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "customSessionFeeBeneficiary" VARCHAR(50);
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "customConvenienceFeeBeneficiary" VARCHAR(50);
        `).catch(() => null);
      }

      const existingTenant = await queryOne('SELECT id FROM "Tenants" LIMIT 1').catch(() => null);
      if (existingTenant) {
        await query(
          `UPDATE "Tenants"
           SET "commissionRate" = $1, "superAdminCommissionRate" = $1, "adminCommissionRate" = $2,
               "gatewayCommissionRate" = $3, "commissionGstRate" = $4, "ownerShareRate" = $5,
               "superAdminCommissionType" = $6, "superAdminPerKwhRate" = $7,
               "adminCommissionType" = $8, "adminPerKwhRate" = $9,
               "sessionFee" = $10, "sessionFeeType" = $11, "sessionFeeBeneficiary" = $12,
               "convenienceFee" = $13, "convenienceFeeType" = $14, "convenienceFeeBeneficiary" = $15,
               "defaultCmsCommissionRate" = $16,
               "payoutGatewayFee" = $17, "payoutGatewayFeeType" = $18, "payoutGatewayGstRate" = $19
           WHERE id = $20`,
          [
            saRate, admRate, gwRate, gst, ownerRate,
            saCommType, saPerKwh, admCommType, admPerKwh,
            sFee, sFeeType, sBeneficiary,
            cFee, cFeeType, cBeneficiary,
            defaultCmsRate, poGwFee, poGwFeeType, poGwGstRate,
            existingTenant.id,
          ],
        );
      } else {
        await Tenant.create({
          name: 'Default Tenant',
          commissionRate: saRate,
          superAdminCommissionRate: saRate,
          adminCommissionRate: admRate,
          gatewayCommissionRate: gwRate,
          commissionGstRate: gst,
          ownerShareRate: ownerRate,
          superAdminCommissionType: saCommType,
          superAdminPerKwhRate: saPerKwh,
          adminCommissionType: admCommType,
          adminPerKwhRate: admPerKwh,
          sessionFee: sFee,
          sessionFeeType: sFeeType,
          convenienceFee: cFee,
          convenienceFeeType: cFeeType,
          sessionFeeBeneficiary: sBeneficiary,
          convenienceFeeBeneficiary: cBeneficiary,
          payoutGatewayFee: poGwFee,
          payoutGatewayFeeType: poGwFeeType,
          payoutGatewayGstRate: poGwGstRate,
        });
      }

      await Station.updateAll({ platformCommission: null }, { platformCommission: 12.0 }).catch(() => null);
      await Station.updateAll(
        { sessionFee: sFee, sessionFeeType: sFeeType },
        { [Op.or]: [{ hasCustomSessionFee: false }, { hasCustomSessionFee: null }] },
      ).catch(() => null);
      await Station.updateAll(
        { convenienceFee: cFee, convenienceFeeType: cFeeType },
        { [Op.or]: [{ hasCustomConvenienceFee: false }, { hasCustomConvenienceFee: null }] },
      ).catch(() => null);

      if (Array.isArray(commissions)) {
        for (const item of commissions) {
          if (item && (item.stationId || item.id)) {
            const sId = item.stationId || item.id;
            const updateFields = {};
            if (item.isCustom === false) {
              updateFields.hasCustomCommission = false;
              updateFields.customSuperAdminRate = null;
              updateFields.customAdminRate = null;
              updateFields.customGatewayRate = null;
              updateFields.platformCommission = null;
              updateFields.superAdminCommissionType = null;
              updateFields.superAdminPerKwhRate = null;
              updateFields.adminCommissionType = null;
              updateFields.adminPerKwhRate = null;
            } else {
              if (item.superAdminRate !== undefined && item.superAdminRate !== null) {
                updateFields.customSuperAdminRate = Number(item.superAdminRate);
                updateFields.platformCommission = Number(item.superAdminRate);
                updateFields.hasCustomCommission = true;
              } else if (item.commission !== undefined && item.commission !== null) {
                updateFields.customSuperAdminRate = Number(item.commission);
                updateFields.platformCommission = Number(item.commission);
              }
              if (item.adminRate !== undefined && item.adminRate !== null) {
                updateFields.customAdminRate = Number(item.adminRate);
                updateFields.hasCustomCommission = true;
              }
              if (item.gatewayRate !== undefined && item.gatewayRate !== null) {
                updateFields.customGatewayRate = Number(item.gatewayRate);
                updateFields.hasCustomCommission = true;
              }
              if (item.superAdminCommissionType !== undefined) updateFields.superAdminCommissionType = item.superAdminCommissionType;
              if (item.superAdminPerKwhRate !== undefined && item.superAdminPerKwhRate !== null) updateFields.superAdminPerKwhRate = Number(item.superAdminPerKwhRate);
              if (item.adminCommissionType !== undefined) updateFields.adminCommissionType = item.adminCommissionType;
              if (item.adminPerKwhRate !== undefined && item.adminPerKwhRate !== null) updateFields.adminPerKwhRate = Number(item.adminPerKwhRate);
            }
            if (item.hasCustomSessionFee !== undefined) {
              updateFields.hasCustomSessionFee = Boolean(item.hasCustomSessionFee);
              updateFields.customSessionFee = item.hasCustomSessionFee && item.customSessionFee != null ? Number(item.customSessionFee) : null;
              updateFields.customSessionFeeType = item.customSessionFeeType || 'fixed';
            }
            if (item.hasCustomConvenienceFee !== undefined) {
              updateFields.hasCustomConvenienceFee = Boolean(item.hasCustomConvenienceFee);
              updateFields.customConvenienceFee = item.hasCustomConvenienceFee && item.customConvenienceFee != null ? Number(item.customConvenienceFee) : null;
              updateFields.customConvenienceFeeType = item.customConvenienceFeeType || 'fixed';
            }
            if (item.customSessionFeeBeneficiary !== undefined) {
              updateFields.customSessionFeeBeneficiary = item.customSessionFeeBeneficiary || null;
            }
            if (item.customConvenienceFeeBeneficiary !== undefined) {
              updateFields.customConvenienceFeeBeneficiary = item.customConvenienceFeeBeneficiary || null;
            }
            if (Object.keys(updateFields).length > 0) {
              await Station.updateByPk(sId, updateFields).catch(() => null);
            }
          }
        }
      }
    } catch (err) {
      this.logger.error('[AdminFinanceService] Error saving commission details:', err);
    }

    return {
      success: true,
      superAdminRate: saRate,
      defaultRate: saRate,
      adminRate: admRate,
      gatewayRate: gwRate,
      gstRate: gst,
      ownerShareRate: ownerRate,
      superAdminCommissionType: saCommType,
      superAdminPerKwhRate: saPerKwh,
      adminCommissionType: admCommType,
      adminPerKwhRate: admPerKwh,
      sessionFee: sFee,
      sessionFeeType: sFeeType,
      sessionFeeBeneficiary: sBeneficiary,
      convenienceFee: cFee,
      convenienceFeeType: cFeeType,
      convenienceFeeBeneficiary: cBeneficiary,
    };
  }

  async saveStationCommission(req) {
    const { Tenant, Station } = this.models;
    const { id } = req?.params || {};
    const {
      isCustom, superAdminRate, adminRate, gatewayRate,
      superAdminCommissionType, superAdminPerKwhRate, adminCommissionType, adminPerKwhRate,
      hasCustomSessionFee, customSessionFee, customSessionFeeType, customSessionFeeBeneficiary,
      hasCustomConvenienceFee, customConvenienceFee, customConvenienceFeeType, customConvenienceFeeBeneficiary,
      cmsCommissionRate, landRentAmount, landRentBasis, landRentCollectionRole,
      adminId, landOwnerId, ownershipModel,
    } = req?.body || {};

    try {
      if (process.env.READ_ONLY_DB !== 'true') {
        await query(`
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "hasCustomCommission" BOOLEAN DEFAULT false;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "customSuperAdminRate" DOUBLE PRECISION;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "customAdminRate" DOUBLE PRECISION;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "customGatewayRate" DOUBLE PRECISION;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "superAdminCommissionType" VARCHAR(20) DEFAULT 'PERCENTAGE';
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "superAdminPerKwhRate" DOUBLE PRECISION DEFAULT 0.00;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "adminCommissionType" VARCHAR(20) DEFAULT 'PERCENTAGE';
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "adminPerKwhRate" DOUBLE PRECISION DEFAULT 0.00;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "hasCustomSessionFee" BOOLEAN DEFAULT false;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "customSessionFee" DOUBLE PRECISION;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "customSessionFeeType" VARCHAR(20) DEFAULT 'fixed';
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "hasCustomConvenienceFee" BOOLEAN DEFAULT false;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "customConvenienceFee" DOUBLE PRECISION;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "customConvenienceFeeType" VARCHAR(20) DEFAULT 'fixed';
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "cmsCommissionRate" DOUBLE PRECISION DEFAULT 5.00;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "landRentAmount" DOUBLE PRECISION DEFAULT 0.00;
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "landRentBasis" VARCHAR(50) DEFAULT 'FIXED_MONTHLY';
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "landRentCollectionRole" VARCHAR(50) DEFAULT 'JAKHAR_COLLECTS';
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "adminId" VARCHAR(255);
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "landOwnerId" VARCHAR(255);
          ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "ownershipModel" VARCHAR(50);
        `).catch(() => null);
      }

      const updateFields = {};
      if (isCustom !== undefined) {
        if (!isCustom) {
          updateFields.hasCustomCommission = false;
          updateFields.customSuperAdminRate = null;
          updateFields.customAdminRate = null;
          updateFields.customGatewayRate = null;
          updateFields.platformCommission = null;
          updateFields.superAdminCommissionType = null;
          updateFields.superAdminPerKwhRate = null;
          updateFields.adminCommissionType = null;
          updateFields.adminPerKwhRate = null;
        } else {
          updateFields.hasCustomCommission = true;
          updateFields.customSuperAdminRate = superAdminRate != null ? Number(superAdminRate) : null;
          updateFields.customAdminRate = adminRate != null ? Number(adminRate) : null;
          updateFields.customGatewayRate = gatewayRate != null ? Number(gatewayRate) : null;
          updateFields.platformCommission = superAdminRate != null ? Number(superAdminRate) : null;
          if (superAdminCommissionType !== undefined) updateFields.superAdminCommissionType = superAdminCommissionType;
          if (superAdminPerKwhRate !== undefined) updateFields.superAdminPerKwhRate = superAdminPerKwhRate != null ? Number(superAdminPerKwhRate) : 0.0;
          if (adminCommissionType !== undefined) updateFields.adminCommissionType = adminCommissionType;
          if (adminPerKwhRate !== undefined) updateFields.adminPerKwhRate = adminPerKwhRate != null ? Number(adminPerKwhRate) : 0.0;
        }
      }

      if (hasCustomSessionFee !== undefined) {
        if (!hasCustomSessionFee) {
          updateFields.hasCustomSessionFee = false;
          updateFields.customSessionFee = null;
          updateFields.customSessionFeeBeneficiary = null;
          const tenantObj = await Tenant.findOne().catch(() => null);
          if (tenantObj?.sessionFee != null) {
            updateFields.sessionFee = Number(tenantObj.sessionFee);
            updateFields.sessionFeeType = tenantObj.sessionFeeType || 'fixed';
          }
        } else {
          updateFields.hasCustomSessionFee = true;
          updateFields.customSessionFee = customSessionFee != null ? Number(customSessionFee) : null;
          updateFields.customSessionFeeType = customSessionFeeType || 'fixed';
          updateFields.customSessionFeeBeneficiary = customSessionFeeBeneficiary || 'superadmin';
        }
      }

      if (hasCustomConvenienceFee !== undefined) {
        if (!hasCustomConvenienceFee) {
          updateFields.hasCustomConvenienceFee = false;
          updateFields.customConvenienceFee = null;
          updateFields.customConvenienceFeeBeneficiary = null;
          const tenantObj = await Tenant.findOne().catch(() => null);
          if (tenantObj?.convenienceFee != null) {
            updateFields.convenienceFee = Number(tenantObj.convenienceFee);
            updateFields.convenienceFeeType = tenantObj.convenienceFeeType || 'fixed';
          }
        } else {
          updateFields.hasCustomConvenienceFee = true;
          updateFields.customConvenienceFee = customConvenienceFee != null ? Number(customConvenienceFee) : null;
          updateFields.customConvenienceFeeType = customConvenienceFeeType || 'fixed';
          updateFields.customConvenienceFeeBeneficiary = customConvenienceFeeBeneficiary || 'superadmin';
        }
      }

      if (cmsCommissionRate !== undefined) updateFields.cmsCommissionRate = cmsCommissionRate != null ? Number(cmsCommissionRate) : 5.0;
      if (landRentAmount !== undefined) updateFields.landRentAmount = landRentAmount != null ? Number(landRentAmount) : 0.0;
      if (landRentBasis !== undefined) updateFields.landRentBasis = landRentBasis;
      if (landRentCollectionRole !== undefined) updateFields.landRentCollectionRole = landRentCollectionRole;
      if (adminId !== undefined) updateFields.adminId = adminId && String(adminId).trim() !== '' && String(adminId).trim() !== 'null' ? String(adminId).trim() : null;
      if (landOwnerId !== undefined) updateFields.landOwnerId = landOwnerId && String(landOwnerId).trim() !== '' && String(landOwnerId).trim() !== 'null' ? String(landOwnerId).trim() : null;
      if (ownershipModel !== undefined) updateFields.ownershipModel = ownershipModel;

      if (Object.keys(updateFields).length > 0) {
        await Station.updateByPk(id, updateFields);
      }

      return { success: true, stationId: id, isCustom: Boolean(isCustom) };
    } catch (err) {
      this.logger.error('[AdminFinanceService] Error saving station commission:', err);
      return { success: false, error: err.message };
    }
  }

  // ---------------------------------------------------------------------------
  // STATION EXPENSES
  // ---------------------------------------------------------------------------

  async getStationExpenses(req) {
    const { StationExpense } = this.models;
    const q = req?.query || {};
    const where = {};
    if (q.stationId) where.stationId = q.stationId;
    if (q.category) where.category = q.category;
    if (q.responsibleParty) where.responsibleParty = q.responsibleParty;
    if (q.status) where.status = q.status;

    return StationExpense.findAll({
      where,
      order: [['expenseDate', 'DESC'], ['createdAt', 'DESC']],
    });
  }

  async createStationExpense(req) {
    const { StationExpense, Station } = this.models;
    const body = req?.body || {};
    if (!body.stationId || body.amount == null) {
      throw createHttpError('Station ID and amount are required.', 400);
    }

    const station = await Station.findByPk(body.stationId);
    let defaultResponsible = 'JAKHAR';
    if (station) {
      if (station.ownershipModel === 'MODEL_B' || station.stationOwnerType === 'FRANCHISEE') {
        defaultResponsible = 'FRANCHISEE';
      } else if (station.ownershipModel === 'MODEL_C') {
        defaultResponsible = 'STATION_OWNER';
      }
    }

    const expense = await StationExpense.create({
      id: body.id || `EXP-${Date.now()}`,
      stationId: body.stationId,
      category: body.category || 'OTHER',
      amount: parseFloat(body.amount) || 0,
      expenseDate: body.expenseDate ? new Date(body.expenseDate) : new Date(),
      responsibleParty: body.responsibleParty || defaultResponsible,
      paidByParty: body.paidByParty || 'STATION_OWNER',
      receiptUrl: body.receiptUrl,
      remarks: body.remarks,
      status: body.status || 'RECORDED',
      tenantId: '1',
    });

    return GlobalResponse.success('Expense recorded successfully.', expense);
  }

  async updateStationExpense(req) {
    const { StationExpense } = this.models;
    const id = req?.params?.id;
    const existing = await StationExpense.findByPk(id);
    if (!existing) {
      throw createHttpError('Expense record not found.', 404);
    }
    const patch = { ...(req?.body || {}) };
    delete patch.id;
    const updated = await StationExpense.updateByPk(id, patch);
    return { success: true, message: 'Expense updated successfully.', data: updated };
  }

  async deleteStationExpense(req) {
    const { StationExpense } = this.models;
    const id = req?.params?.id;
    const existing = await StationExpense.findByPk(id);
    if (!existing) {
      throw createHttpError('Expense record not found.', 404);
    }
    await StationExpense.deleteAll({ id });
    return { success: true, message: 'Expense deleted successfully.' };
  }

  // ---------------------------------------------------------------------------
  // INVOICES REGISTER & ADMIN PDF INVOICE DOWNLOAD
  // ---------------------------------------------------------------------------

  async getInvoicesRegister(req) {
    const { Invoice } = this.models;
    const q = req?.query || {};
    const where = {};
    if (q.stationId) where.stationId = q.stationId;
    if (q.status) where.status = q.status;
    if (q.search) {
      const clean = String(q.search);
      where[Op.or] = [
        { invoiceNumber: { [Op.iLike]: `%${clean}%` } },
        { bookingId: { [Op.iLike]: `%${clean}%` } },
        { supplierLegalName: { [Op.iLike]: `%${clean}%` } },
      ];
    }

    const limit = parseInt(q.limit, 10) || 50;
    const offset = parseInt(q.offset, 10) || 0;

    const { rows, count } = await Invoice.findAndCountAll({
      where,
      order: [['createdAt', 'DESC']],
      limit,
      offset,
    });

    return { total: count, limit, offset, invoices: rows };
  }

  _findRobotoFonts() {
    const candidateDirs = [
      path.join(process.cwd(), 'apps', 'Server', 'fonts'),
      path.join(process.cwd(), 'fonts'),
      path.resolve(__dirname, '../../../../apps/Server/fonts'),
      path.resolve(__dirname, '../../../assets/fonts'),
    ];
    for (const dir of candidateDirs) {
      const regular = path.join(dir, 'Roboto-Regular.ttf');
      const bold = path.join(dir, 'Roboto-Bold.ttf');
      const italic = path.join(dir, 'Roboto-Italic.ttf');
      if (fs.existsSync(regular) && fs.existsSync(bold) && fs.existsSync(italic)) {
        return { regular, bold, italic };
      }
    }
    return null;
  }

  async downloadAdminBookingInvoice(req) {
    const { Booking, Station, User } = this.models;
    const bookingId = req?.params?.bookingId;
    const booking = await Booking.findByPk(bookingId);
    if (!booking) {
      throw createHttpError('Booking not found', 404);
    }

    const b = toPlain(booking);
    const invoice = await this.invoiceService.ensureBookingInvoice(b);
    const [station, user] = await Promise.all([
      b.stationId ? Station.findByPk(b.stationId).catch(() => null) : null,
      b.userId ? User.findByPk(b.userId).catch(() => null) : null,
    ]);

    const formatDate = (date) => {
      if (!date) return 'N/A';
      return new Date(date).toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    };

    const issueDate = formatDate(invoice.issuedAt || b.createdAt || new Date());
    const formattedInvoiceNumber = String(invoice.invoiceNumber || '').replace(/^INV-/, 'INV-2026-');

    const clientName = user?.name || user?.businessName || invoice.clientName || 'Customer';
    const clientEmail = user?.email || 'N/A';
    const clientMobile = user?.mobile || user?.phone || 'N/A';

    const brand = getBrandConfig();
    const stationName = station?.name || invoice.businessName || brand.defaultStationLabel;
    const connectorName = b.connectorId ? `Connector ${b.connectorId}` : 'Connector 1';

    const durationHours = Math.floor((b.durationMinutes || 0) / 60);
    const durationMins = (b.durationMinutes || 0) % 60;
    const durationSecs = (b.durationSeconds || 0) % 60;
    const durationStr = `${durationHours.toString().padStart(2, '0')}:${durationMins.toString().padStart(2, '0')}:${durationSecs.toString().padStart(2, '0')}`;
    const isCancelled = String(b.status || '').toLowerCase() === 'cancelled';

    const fontPaths = this._findRobotoFonts();

    const pdfBuffer = await new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      if (fontPaths) {
        try {
          doc.registerFont('Roboto', fontPaths.regular);
          doc.registerFont('Roboto-Bold', fontPaths.bold);
          doc.registerFont('Roboto-Italic', fontPaths.italic);
        } catch (err) {
          this.logger.error('Error registering fonts:', err);
        }
      }

      const getFont = (f) => {
        if (!fontPaths) return f;
        if (f === 'Helvetica') return 'Roboto';
        if (f === 'Helvetica-Bold') return 'Roboto-Bold';
        if (f === 'Helvetica-Oblique') return 'Roboto-Italic';
        return f;
      };

      const buffers = [];
      doc.on('data', (chunk) => buffers.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', reject);

      doc.rect(40, 40, 515, 4).fill('#5da70d');

      const drawFallbackLogo = () => {
        doc.circle(68, 75, 20).lineWidth(3).stroke('#5da70d');
        doc.fillColor('#1c3d13').fontSize(16).font(getFont('Helvetica-Bold')).text(brand.monogram, 63, 69);
        doc.fillColor('#1c3d13').fontSize(18).font(getFont('Helvetica-Bold')).text(brand.legalName.split(' ')[0] || brand.legalName, 100, 60);
        doc.strokeColor('#5da70d').lineWidth(1).moveTo(100, 80).lineTo(220, 80).stroke();
        doc.fillColor('#5da70d').fontSize(8).font(getFont('Helvetica-Bold')).text(brand.taglineSub, 130, 84);
      };

      const candidateLogoPaths = [
        path.join(process.cwd(), 'apps', 'Server', 'logo_invoice.png'),
        path.join(process.cwd(), 'logo_invoice.png'),
        path.resolve(__dirname, '../../../../apps/Server/logo_invoice.png'),
      ];
      const logoPath = candidateLogoPaths.find((p) => fs.existsSync(p));
      if (logoPath) {
        try {
          doc.image(logoPath, 45, 55, { height: 45 });
        } catch {
          drawFallbackLogo();
        }
      } else {
        drawFallbackLogo();
      }

      doc.fillColor('#5da70d').fontSize(22).font(getFont('Helvetica-Bold')).text('INVOICE', 380, 55, { align: 'right', width: 175 });
      doc.fillColor('#718096').fontSize(9).font(getFont('Helvetica')).text('Invoice Type: Service Invoice', 380, 82, { align: 'right', width: 175 });
      doc.strokeColor('#e2e8f0').lineWidth(1).moveTo(40, 105).lineTo(555, 105).stroke();

      const cardW = 250;
      const cardH = 75;
      const col1X = 40;
      const col2X = 305;
      const row1Y = 115;
      const row2Y = 200;

      doc.roundedRect(col1X, row1Y, cardW, cardH, 6).strokeColor('#e2e8f0').lineWidth(0.8).stroke();
      doc.circle(col1X + 18, row1Y + 18, 9).fill('#5da70d');
      doc.fillColor('#ffffff').fontSize(8).font(getFont('Helvetica-Bold')).text('i', col1X + 16, row1Y + 13);
      doc.fillColor('#5da70d').fontSize(10).font(getFont('Helvetica-Bold')).text('INVOICE DETAILS:', col1X + 32, row1Y + 13);
      doc.fillColor('#718096').fontSize(9).font(getFont('Helvetica-Bold')).text('Invoice No.', col1X + 12, row1Y + 34);
      doc.fillColor('#1a202c').text(`: ${formattedInvoiceNumber}`, col1X + 80, row1Y + 34);
      doc.fillColor('#718096').text('Invoice Date', col1X + 12, row1Y + 50);
      doc.fillColor('#1a202c').text(`: ${issueDate}`, col1X + 80, row1Y + 50);

      doc.roundedRect(col2X, row1Y, cardW, cardH, 6).strokeColor('#e2e8f0').lineWidth(0.8).stroke();
      doc.circle(col2X + 18, row1Y + 18, 9).fill('#5da70d');
      doc.fillColor('#ffffff').fontSize(8).font(getFont('Helvetica-Bold')).text('u', col2X + 16, row1Y + 13);
      doc.fillColor('#5da70d').fontSize(10).font(getFont('Helvetica-Bold')).text('BILLED TO:', col2X + 32, row1Y + 13);
      doc.fillColor('#718096').fontSize(9).font(getFont('Helvetica-Bold')).text('Name', col2X + 12, row1Y + 32);
      doc.fillColor('#1a202c').text(`: ${clientName}`, col2X + 70, row1Y + 32, { width: 170, height: 12 });
      doc.fillColor('#718096').text('Email ID', col2X + 12, row1Y + 45);
      doc.fillColor('#1a202c').text(`: ${clientEmail}`, col2X + 70, row1Y + 45, { width: 170, height: 12 });
      doc.fillColor('#718096').text('Contact No', col2X + 12, row1Y + 58);
      doc.fillColor('#1a202c').text(`: ${clientMobile}`, col2X + 70, row1Y + 58);

      doc.roundedRect(col1X, row2Y, cardW, cardH, 6).strokeColor('#e2e8f0').lineWidth(0.8).stroke();
      doc.circle(col1X + 18, row2Y + 18, 9).fill('#5da70d');
      doc.fillColor('#ffffff').fontSize(8).font(getFont('Helvetica-Bold')).text('b', col1X + 16, row2Y + 13);
      doc.fillColor('#5da70d').fontSize(10).font(getFont('Helvetica-Bold')).text('BILLED BY:', col1X + 32, row2Y + 13);
      doc.fillColor('#718096').fontSize(8.5).font(getFont('Helvetica-Bold')).text('Name', col1X + 12, row2Y + 32);
      doc.fillColor('#1a202c').text(`: ${brand.legalName}`, col1X + 60, row2Y + 32);
      doc.fillColor('#718096').text('GSTIN', col1X + 12, row2Y + 44);
      doc.fillColor('#1a202c').text(`: ${brand.gstin}`, col1X + 60, row2Y + 44);
      doc.fillColor('#718096').text('Address', col1X + 12, row2Y + 56);
      doc.fillColor('#1a202c').fontSize(7.5).text(`: ${brand.address.replace(/,\s*Bhagtasni,\s*Jodhpur,\s*Rajasthan\s*-\s*342005/i, ', Jodhpur')}`, col1X + 60, row2Y + 56, { width: 180 });

      doc.roundedRect(col2X, row2Y, cardW, cardH, 6).strokeColor('#e2e8f0').lineWidth(0.8).stroke();
      doc.circle(col2X + 18, row2Y + 18, 9).fill('#5da70d');
      doc.fillColor('#ffffff').fontSize(8).font(getFont('Helvetica-Bold')).text('s', col2X + 16, row2Y + 13);
      doc.fillColor('#5da70d').fontSize(10).font(getFont('Helvetica-Bold')).text('STATION INFO:', col2X + 32, row2Y + 13);
      doc.fillColor('#718096').fontSize(9).font(getFont('Helvetica-Bold')).text('Name', col2X + 12, row2Y + 34);
      doc.fillColor('#1a202c').text(`: ${stationName}`, col2X + 80, row2Y + 34, { width: 160 });
      doc.fillColor('#718096').text('Charge Spot', col2X + 12, row2Y + 50);
      doc.fillColor('#1a202c').text(`: ${connectorName}`, col2X + 80, row2Y + 50);

      const tableTop = 290;
      doc.rect(40, tableTop, 515, 24).fill('#5da70d');
      doc.fillColor('#ffffff').fontSize(7.5).font(getFont('Helvetica-Bold'));
      doc.text('DESCRIPTION', 45, tableTop + 8, { width: 100 });
      doc.text('SAC CODE', 145, tableTop + 8, { width: 45, align: 'center' });
      doc.text('PRICE PER UNIT (Rs)', 190, tableTop + 8, { width: 65, align: 'center' });
      doc.text('UNIT CONSUMED (KWH)', 255, tableTop + 8, { width: 70, align: 'center' });
      doc.text('CHARGED ON (DATE & TIME)', 325, tableTop + 8, { width: 85, align: 'center' });
      doc.text('DURATION (HH:MM:SS)', 410, tableTop + 8, { width: 75, align: 'center' });
      doc.text('AMOUNT (Rs)', 485, tableTop + 8, { width: 65, align: 'right' });

      let rowY = tableTop + 24;
      doc.fontSize(8).font(getFont('Helvetica')).fillColor('#2d3748');
      const itemsList = invoice.items || [];
      for (const item of itemsList) {
        doc.strokeColor('#edf2f7').lineWidth(0.5).moveTo(40, rowY + 22).lineTo(555, rowY + 22).stroke();
        const qtyVal = item.qty !== undefined ? item.qty : (item.chargingQuantity ?? 1);
        const unitPriceStr = item.unitPrice ? `Rs ${Number(item.unitPrice).toFixed(2)}` : 'Rs 0.00';
        const amountVal = isCancelled ? 0 : Number(item.amount || 0);
        const amountStr = `Rs ${amountVal.toFixed(2)}`;
        const descText = String(item.description || 'Charging Service').replace(/\u20B9/g, 'Rs ');
        doc.text(descText, 45, rowY + 6, { width: 100 });
        doc.text('998729', 145, rowY + 6, { width: 45, align: 'center' });
        doc.text(unitPriceStr, 190, rowY + 6, { width: 65, align: 'center' });
        doc.text(String(qtyVal), 255, rowY + 6, { width: 70, align: 'center' });
        doc.text(issueDate, 325, rowY + 6, { width: 85, align: 'center' });
        doc.text(durationStr, 410, rowY + 6, { width: 75, align: 'center' });
        doc.text(amountStr, 485, rowY + 6, { width: 65, align: 'right' });
        rowY += 22;
      }

      const totalsY = rowY + 15;
      doc.circle(48, totalsY + 6, 7).fill('#5da70d');
      doc.fillColor('#ffffff').fontSize(7).font(getFont('Helvetica-Bold')).text('w', 45, totalsY + 3);
      doc.fillColor('#2d3748').fontSize(8.5).font(getFont('Helvetica-Bold')).text('Website', 60, totalsY + 2);
      doc.fillColor('#3182ce').fontSize(8).font(getFont('Helvetica')).text(brand.websiteUrl, 60, totalsY + 12);

      doc.circle(48, totalsY + 32, 7).fill('#5da70d');
      doc.fillColor('#ffffff').fontSize(7).font(getFont('Helvetica-Bold')).text('@', 44, totalsY + 29);
      doc.fillColor('#2d3748').fontSize(8.5).font(getFont('Helvetica-Bold')).text('Email', 60, totalsY + 28);
      doc.fillColor('#3182ce').fontSize(8).font(getFont('Helvetica')).text(process.env.SUPPORT_EMAIL || 'support@jakharspowerpoint.com', 60, totalsY + 38);

      doc.circle(48, totalsY + 58, 7).fill('#5da70d');
      doc.fillColor('#ffffff').fontSize(7).font(getFont('Helvetica-Bold')).text('p', 45, totalsY + 55);
      doc.fillColor('#2d3748').fontSize(8.5).font(getFont('Helvetica-Bold')).text('Contact Number', 60, totalsY + 54);
      doc.fillColor('#2d3748').fontSize(8).font(getFont('Helvetica')).text(brand.supportPhone, 60, totalsY + 64);

      const subTotal = isCancelled ? 0 : Number(invoice.subTotal || 0);
      const gstPercent = Number(invoice.gstPercent || 18);
      const cgstVal = isCancelled ? 0 : Math.round((invoice.gstAmount ? invoice.gstAmount / 2 : (subTotal * (gstPercent / 2) / 100)) * 100) / 100;
      const sgstVal = cgstVal;
      const grandTotal = isCancelled ? 0 : Number(invoice.totalAmount || 0);

      const bookingAmount = isCancelled ? 0 : Number(b.amountReserved != null ? b.amountReserved : (b.amount != null ? b.amount : 0));
      const originalBookingAmount = Number(b.amountReserved != null ? b.amountReserved : (b.amount != null ? b.amount : 0));
      const refundAmount = isCancelled
        ? originalBookingAmount
        : Number(b.refundedAmount != null ? b.refundedAmount : (b.refundAmount != null ? b.refundAmount : (b.refund_amount != null ? b.refund_amount : 0)));

      const rightLabelX = 350;
      const rightValX = 460;
      let totRowY = totalsY;

      doc.fillColor('#2d3748').fontSize(9).font(getFont('Helvetica-Bold')).text('BOOKING AMOUNT', rightLabelX, totRowY);
      doc.text(`Rs ${bookingAmount.toFixed(2)}`, rightValX, totRowY, { align: 'right', width: 90 });
      totRowY += 15;

      doc.fillColor('#2d3748').fontSize(9).font(getFont('Helvetica-Bold')).text('TOTAL', rightLabelX, totRowY);
      doc.text(`Rs ${subTotal.toFixed(2)}`, rightValX, totRowY, { align: 'right', width: 90 });
      totRowY += 15;

      doc.fillColor('#e53e3e').fontSize(9).font(getFont('Helvetica-Bold')).text('DISCOUNT', rightLabelX, totRowY);
      doc.text('Rs 0.00', rightValX, totRowY, { align: 'right', width: 90 });
      totRowY += 15;

      doc.fillColor('#2d3748').fontSize(9).font(getFont('Helvetica-Bold')).text(`CGST (${(gstPercent / 2).toFixed(1)}%)`, rightLabelX, totRowY);
      doc.text(`Rs ${cgstVal.toFixed(2)}`, rightValX, totRowY, { align: 'right', width: 90 });
      totRowY += 15;

      doc.fillColor('#2d3748').fontSize(9).font(getFont('Helvetica-Bold')).text(`SGST (${(gstPercent / 2).toFixed(1)}%)`, rightLabelX, totRowY);
      doc.text(`Rs ${sgstVal.toFixed(2)}`, rightValX, totRowY, { align: 'right', width: 90 });
      totRowY += 15;

      doc.strokeColor('#e2e8f0').lineWidth(1).moveTo(rightLabelX, totRowY).lineTo(550, totRowY).stroke();
      totRowY += 8;

      doc.fillColor('#5da70d').fontSize(11).font(getFont('Helvetica-Bold')).text('GRAND TOTAL', rightLabelX, totRowY);
      doc.text(`Rs ${grandTotal.toFixed(2)}`, rightValX, totRowY, { align: 'right', width: 90 });
      totRowY += 15;

      doc.fillColor('#e53e3e').fontSize(9).font(getFont('Helvetica-Bold')).text('REFUND AMOUNT', rightLabelX, totRowY);
      doc.text(`- Rs ${refundAmount.toFixed(2)}`, rightValX, totRowY, { align: 'right', width: 90 });

      const thankYouY = Math.max(totRowY + 30, 480);
      doc.roundedRect(40, thankYouY, 515, 45, 6).fillAndStroke('#f0fdf4', '#bbf7d0');
      doc.circle(58, thankYouY + 22, 10).fill('#5da70d');
      doc.fillColor('#ffffff').fontSize(10).font(getFont('Helvetica-Bold')).text('\u2713', 55, thankYouY + 17);
      doc.fillColor('#15803d').fontSize(10).font(getFont('Helvetica-Bold')).text(`Thank you for choosing ${stationName}.`, 75, thankYouY + 12);
      doc.fillColor('#166534').fontSize(8.5).font(getFont('Helvetica')).text('We appreciate your business and look forward to serving you again.', 75, thankYouY + 26);
      doc.rect(40, thankYouY + 60, 515, 4).fill('#5da70d');

      doc.end();
    });

    return {
      buffer: pdfBuffer,
      filename: `invoice-${formattedInvoiceNumber}.pdf`,
      contentType: 'application/pdf',
      invoice,
    };
  }

  // ---------------------------------------------------------------------------
  // LAND OWNER WALLET, BOOKINGS, SETTLEMENTS
  // ---------------------------------------------------------------------------

  async getLandOwnerWallet(req) {
    const { WalletTransaction, User, Station, Booking } = this.models;
    const paramsId = req?.params?.id;
    const queryId = req?.query?.userId;
    const authUser = req?.user;
    const userId = paramsId || queryId || authUser?.sub || authUser?.id || 'LND-588974';

    const txs = await WalletTransaction.findAll({
      where: { userId },
      order: [['createdAt', 'DESC']],
    }).catch(() => []);

    const plainTxs = (Array.isArray(txs) ? txs : []).map(toPlain);
    const user = await User.findByPk(userId).catch(() => null);

    const totalCredits = plainTxs
      .filter((t) => String(t.type).toLowerCase() === 'credit')
      .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

    const rentBasis = user?.defaultRentBasis || 'FIXED_MONTHLY';
    const leasedStations = await Station.findAll({ where: { landOwnerId: userId } }).catch(() => []);

    let agreedRent = Number(user?.defaultRentAmount) || 0;
    let availableBalance = 0;

    const now = new Date();
    const periodStartDate = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const periodEndDate = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

    if (leasedStations.length > 0) {
      const totalDaysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();

      for (const stn of leasedStations) {
        const basis = stn.landRentBasis || rentBasis;
        const rateVal = stn.landRentAmount != null ? Number(stn.landRentAmount) : agreedRent;

        if (stn.landRentTransitionDate) {
          const transDate = new Date(stn.landRentTransitionDate);
          if (!Number.isNaN(transDate.getTime()) && transDate >= periodStartDate && transDate <= periodEndDate) {
            const dayOfTrans = transDate.getDate();
            const monthlyDays = Math.max(0, dayOfTrans - 1);
            const proratedMonthly = Math.round(rateVal * (monthlyDays / totalDaysInMonth) * 100) / 100;

            const perUnitBookings = await Booking.findAll({
              where: {
                stationId: stn.id,
                status: { [Op.in]: ['Completed', 'completed'] },
                createdAt: { [Op.between]: [transDate, periodEndDate] },
                financialStatus: { [Op.or]: [{ [Op.ne]: 'NEEDS_REVIEW' }, null] },
              },
            }).catch(() => []);
            const perUnitKwh = perUnitBookings.reduce((sum, b) => sum + (Number(b.energy) || 0), 0);
            const perUnitRate = Number(stn.landRentPerKwhRate || stn.landRentRate || 1.5);
            const perUnitRent = Math.round(perUnitKwh * perUnitRate * 1.18 * 100) / 100;
            availableBalance += proratedMonthly + perUnitRent;
            continue;
          }
        }

        if (basis === 'FIXED_MONTHLY') {
          availableBalance += rateVal;
          if (agreedRent === 0) agreedRent = rateVal;
        } else if (basis === 'PER_UNIT' || basis === 'PER_KWH') {
          const completedBookings = await Booking.findAll({
            where: {
              stationId: stn.id,
              status: { [Op.in]: ['Completed', 'completed'] },
              createdAt: { [Op.between]: [periodStartDate, periodEndDate] },
              financialStatus: { [Op.or]: [{ [Op.ne]: 'NEEDS_REVIEW' }, null] },
            },
          }).catch(() => []);
          const stationKwh = completedBookings.reduce((sum, b) => sum + (Number(b.energy) || 0), 0);
          availableBalance += Math.round(stationKwh * rateVal * 1.18 * 100) / 100;
        } else if (basis === 'PERCENT_REVENUE' || basis === 'PERCENTAGE') {
          const completedBookings = await Booking.findAll({
            where: {
              stationId: stn.id,
              status: { [Op.in]: ['Completed', 'completed'] },
              createdAt: { [Op.between]: [periodStartDate, periodEndDate] },
              financialStatus: { [Op.or]: [{ [Op.ne]: 'NEEDS_REVIEW' }, null] },
            },
          }).catch(() => []);
          const pctEarned = completedBookings.reduce((sum, b) => {
            if (b.landOwnerCommissionAmount != null && Number(b.landOwnerCommissionAmount) > 0) {
              return sum + Number(b.landOwnerCommissionAmount);
            }
            const fin = calculateSessionFinancials(b, {
              stationOverrides: stn,
              ownershipModel: stn.ownershipModel || 'MODEL_C',
              landRentBasis: basis,
              landRentRate: rateVal,
              landOwnerId: userId,
            });
            return sum + (fin.landOwnerCommission || 0);
          }, 0);
          availableBalance += Math.round(pctEarned * 100) / 100;
        }
      }
    } else {
      availableBalance = agreedRent;
    }

    availableBalance = Math.round(availableBalance * 100) / 100;

    return {
      userId,
      user: user
        ? {
            id: user.id,
            name: user.name,
            email: user.email,
            phone: user.phone || user.mobile,
            businessName: user.businessName,
            rentBasis,
            agreedRent,
            bankDetails: user.bankDetails,
          }
        : null,
      summary: {
        totalCredits,
        totalTransactions: plainTxs.length,
        monthlyRent: agreedRent,
        rentBasis,
        availableBalance,
      },
      transactions: plainTxs,
    };
  }

  async getLandOwnerBookings(req) {
    const { Station, Booking } = this.models;
    const paramsId = req?.params?.id;
    const queryId = req?.query?.userId;
    const authUser = req?.user;
    const userId = paramsId || queryId || authUser?.sub || authUser?.id;

    if (!userId) {
      return { data: [], total: 0, message: 'userId required' };
    }

    const leasedStations = await Station.findAll({ where: { landOwnerId: userId } }).catch(() => []);
    const stationIds = (Array.isArray(leasedStations) ? leasedStations : []).map((s) => s.id);
    if (stationIds.length === 0) {
      return { data: [], total: 0, stationIds: [] };
    }

    const bookings = await Booking.findAll({
      where: {
        stationId: { [Op.in]: stationIds },
        status: { [Op.in]: ['Completed', 'completed'] },
        financialStatus: { [Op.or]: [{ [Op.ne]: 'NEEDS_REVIEW' }, null] },
      },
      order: [['createdAt', 'DESC']],
      limit: 200,
    }).catch(() => []);

    const plain = (Array.isArray(bookings) ? bookings : []).map(toPlain);
    return { data: plain, total: plain.length, stationIds };
  }

  async getLandOwnerSettlements(req) {
    const { Settlement, User } = this.models;
    await ensureSettlementColumns();
    const caller = await this._verifyBearerCaller(req);
    const paramsId = req?.params?.id;
    const queryId = req?.query?.userId;
    const requestedId = String(paramsId || queryId || caller.id || '').trim();

    const isPrivileged = ['SUPER_ADMIN', 'SUPERADMIN', 'SUPER_ADMINISTRATOR', 'ADMIN', 'ADMINISTRATOR'].includes(caller.role);
    if (!isPrivileged && caller.id !== requestedId) {
      throw createHttpError('Forbidden: Cannot access another Land Owner settlement ledger', 403);
    }
    const userId = requestedId || caller.id;

    const [balance, settlements, user] = await Promise.all([
      this.computePartnerSettlementBalanceFn('LAND_OWNER', userId),
      Settlement.findAll({
        where: { [Op.or]: [{ landOwnerId: userId }, { ownerId: userId }] },
        order: [['createdAt', 'DESC']],
      }).catch(() => []),
      User.findByPk(userId).catch(() => null),
    ]);

    const bankDetails = normalizeUserBankDetails(user);
    const plainSettlements = (Array.isArray(settlements) ? settlements : []).map((s) => {
      const p = toPlain(s);
      const gross = Number(p.grossRevenue ?? p.amount ?? 0);
      if (p.taxDeduction == null) {
        p.taxDeduction = Math.round(gross * 0.01 * 100) / 100;
      }
      if (p.netPayable == null) {
        p.netPayable = Math.round((gross - Number(p.taxDeduction)) * 100) / 100;
      }
      p.destinationBank = bankDetails;
      p.bankDetails = bankDetails;
      p.payoutMethod = 'BANK_TRANSFER';
      p.rawStatus = p.status;
      p.status = normalizePartnerStatus(p.status);
      return p;
    });

    return {
      userId,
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
        totalSettlements: plainSettlements.length,
        destinationBank: bankDetails,
        bankConfigured: bankDetails.isConfigured,
      },
      settlements: plainSettlements,
    };
  }

  async getSuperadminWalletLedger() {
    const { WalletTransaction, User } = this.models;
    const [transactions, users] = await Promise.all([
      WalletTransaction.findAll({ order: [['createdAt', 'DESC']] }).catch(() => []),
      User.findAll({ attributes: ['id', 'name'] }).catch(() => []),
    ]);
    const userMap = new Map(users.map((u) => [u.id, u.name]));
    return transactions.map((t) => {
      const plain = toPlain(t);
      plain.userName = userMap.get(plain.userId) || 'Unknown User';
      return plain;
    });
  }

  async getSuperadminRevenue() {
    const { Booking, Station } = this.models;
    const now = new Date();
    const currentYear = now.getFullYear();
    const [bookings, stations] = await Promise.all([
      Booking.findAll({ order: [['createdAt', 'DESC']] }).catch(() => []),
      Station.findAll().catch(() => []),
    ]);
    const stationMap = new Map(stations.map((s) => [s.id, s]));

    let daily = 0; let weekly = 0; let monthly = 0; let yearly = 0;
    const cityRevenue = {};
    const stationRevenue = {};
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const trendRevenue = {};
    months.forEach((m) => { trendRevenue[m] = 0; });

    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const startOfMonth = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const startOfYear = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);

    bookings.forEach((b) => {
      const amount = (b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0;
      const created = new Date(b.createdAt);
      if (created >= startOfToday) daily += amount;
      if (created >= startOfWeek) weekly += amount;
      if (created >= startOfMonth) monthly += amount;
      if (created >= startOfYear) yearly += amount;

      const station = stationMap.get(b.stationId);
      const stationName = station ? (station.name || b.stationId) : `Station #${b.stationId}`;
      const cityName = station ? (station.city || 'Unknown') : 'Unknown';
      stationRevenue[stationName] = (stationRevenue[stationName] || 0) + amount;
      cityRevenue[cityName] = (cityRevenue[cityName] || 0) + amount;

      if (created.getFullYear() === currentYear) {
        const monthLabel = created.toLocaleString('default', { month: 'short' });
        if (trendRevenue[monthLabel] !== undefined) trendRevenue[monthLabel] += amount;
      }
    });

    const trend = months.map((m) => ({ label: m, revenue: trendRevenue[m] }));
    const city = Object.keys(cityRevenue).map((name) => ({ city: name, revenue: cityRevenue[name] })).sort((a, b) => b.revenue - a.revenue).slice(0, 5);
    const station = Object.keys(stationRevenue).map((name) => ({ station: name, revenue: stationRevenue[name] })).sort((a, b) => b.revenue - a.revenue).slice(0, 5);
    return { kpis: { daily, weekly, monthly, yearly }, trend, city, station };
  }

  async getSuperadminRefundsList() {
    const { Refund, User } = this.models;
    const [refunds, users] = await Promise.all([
      Refund.findAll({ order: [['createdAt', 'DESC']] }).catch(() => []),
      User.findAll({ attributes: ['id', 'name'] }).catch(() => []),
    ]);
    const userMap = new Map(users.map((u) => [u.id, u.name]));
    return refunds.map((r) => {
      const plain = toPlain(r);
      plain.userName = userMap.get(plain.userId) || 'Unknown User';
      return plain;
    });
  }
}
