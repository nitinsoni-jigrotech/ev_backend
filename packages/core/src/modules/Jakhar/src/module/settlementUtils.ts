// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import crypto from 'crypto';
import { Op } from 'sequelize';
import { Settlement } from '../../../../dal/layers/sequelize/model/Settlement.js';
import { User } from '../../../../dal/layers/sequelize/model/User.js';
import { Station } from '../../../../dal/layers/sequelize/model/Station.js';
import { Booking } from '../../../../dal/layers/sequelize/model/Booking.js';
import { Tenant } from '../../../../dal/layers/sequelize/model/Tenant.js';
import { GovernmentEnergyRate } from '../../../../dal/layers/sequelize/model/GovernmentEnergyRate.js';
import { WalletTransaction } from '../../../../dal/layers/sequelize/model/WalletTransaction.js';
import { calculateSessionFinancials } from './financialUtils.js';
import { getPayUPayoutConfig } from '../../../../util/payu/payuConfig.js';

export type PartnerSettlementRole = 'STATION_OWNER' | 'ADMIN' | 'LAND_OWNER';

export const SETTLEMENT_HOLD_DAYS = 7;
export const DEFAULT_PAYOUT_GATEWAY_FEE = 5.0;
export const DEFAULT_PAYOUT_GATEWAY_FEE_TYPE = 'fixed';
export const DEFAULT_PAYOUT_GATEWAY_GST_RATE = 18.0;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

let settlementColumnsEnsured = false;

export const ensureSettlementColumns = async (): Promise<void> => {
  if (settlementColumnsEnsured || !Settlement.sequelize) return;
  try {
    await Settlement.sequelize.query(`
      ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "adminId" VARCHAR(255);
      ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "payoutMethod" VARCHAR(64) DEFAULT 'BANK_TRANSFER';
      ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "periodStart" TIMESTAMP WITH TIME ZONE;
      ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "periodEnd" TIMESTAMP WITH TIME ZONE;
      ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "rejectionReason" TEXT;
      ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "approvedBy" VARCHAR(255);
      ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP WITH TIME ZONE;
      ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "payoutReference" VARCHAR(255);
      ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "notes" TEXT;
      ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "landOwnerId" VARCHAR(255);
      ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "settlementType" VARCHAR(64) DEFAULT 'STATION_OWNER';
      ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "totalChargingUnits" DOUBLE PRECISION DEFAULT 0;
      ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "cmsCommissionAmount" DOUBLE PRECISION DEFAULT 0;
      ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "landRentDeduction" DOUBLE PRECISION DEFAULT 0;
      ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "operatingExpenseDeduction" DOUBLE PRECISION DEFAULT 0;
      ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "taxDeduction" DOUBLE PRECISION DEFAULT 0;
      ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "payoutGatewayFee" DOUBLE PRECISION DEFAULT 0;
      ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "payoutGatewayFeeGst" DOUBLE PRECISION DEFAULT 0;
      ALTER TABLE "Settlements" ADD COLUMN IF NOT EXISTS "payoutGatewayFeeTotal" DOUBLE PRECISION DEFAULT 0;
      ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "payoutGatewayFee" DOUBLE PRECISION DEFAULT 5;
      ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "payoutGatewayFeeType" VARCHAR(20) DEFAULT 'fixed';
      ALTER TABLE "Tenants" ADD COLUMN IF NOT EXISTS "payoutGatewayGstRate" DOUBLE PRECISION DEFAULT 18;
    `);
    settlementColumnsEnsured = true;
  } catch {
    // Retry on subsequent call if DDL failed transiently
  }
};

/**
 * Returns the exact UTC instant marking the 7-day rolling hold cutoff:
 * Bookings created at or before this instant are cleared for settlement;
 * bookings created after this instant remain on 7-day hold.
 */
export const getSevenDayCutoffDate = (now: Date = new Date()): Date => {
  return new Date(now.getTime() - SETTLEMENT_HOLD_DAYS * 24 * 60 * 60 * 1000);
};

/**
 * Computes IST weekday (0=Sun..6=Sat), a deterministic weekly batch index, and readable period label
 * representing the 7-day cleared window ending at `cutoffDate`.
 */
export const getWeeklySettlementWindow = (now: Date = new Date()) => {
  const cutoffEnd = getSevenDayCutoffDate(now);
  const cutoffStart = new Date(cutoffEnd.getTime() - SETTLEMENT_HOLD_DAYS * 24 * 60 * 60 * 1000);
  const shiftedNow = new Date(now.getTime() + IST_OFFSET_MS);
  const istWeekday = shiftedNow.getUTCDay(); // 1 === Monday IST

  // Align week index to Mondays in IST (epoch day + 3 shifted by 7-day blocks)
  const istDaysSinceEpoch = Math.floor(shiftedNow.getTime() / (24 * 60 * 60 * 1000));
  const weekIndex = Math.floor((istDaysSinceEpoch + 3) / 7);
  const istYear = shiftedNow.getUTCFullYear();

  const fmt = (d: Date) =>
    d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

  return {
    istWeekday,
    istYear,
    weekIndex,
    weekKey: `${istYear}-W${String(weekIndex).padStart(4, '0')}`,
    cutoffStart,
    cutoffEnd,
    periodLabel: `${fmt(cutoffStart)} - ${fmt(cutoffEnd)}`,
  };
};

export const normalizeUserBankDetails = (userObj: any) => {
  if (!userObj) {
    return { accountHolder: '', bankName: '', accountNumber: '', ifsc: '', isConfigured: false };
  }
  const plain = typeof userObj.toJSON === 'function' ? userObj.toJSON() : userObj;
  const legacyBank = plain.bankDetails && typeof plain.bankDetails === 'object' ? plain.bankDetails : {};
  const accountHolder = String(plain.accountHolder || legacyBank.accountHolderName || legacyBank.accountHolder || plain.name || '').trim();
  const bankName = String(plain.bankName || legacyBank.bankName || '').trim();
  const accountNumber = String(plain.accountNumber || legacyBank.accountNumber || '').trim();
  const ifsc = String(plain.ifsc || legacyBank.ifscCode || legacyBank.ifsc || '').trim().toUpperCase();
  const isConfigured = Boolean(bankName && accountNumber && ifsc && !accountNumber.includes('•'));
  return { accountHolder, bankName, accountNumber, ifsc, isConfigured };
};

export const normalizePartnerStatus = (rawStatus: any): 'Pending' | 'Approved' | 'Processing' | 'Paid' | 'Rejected' => {
  const s = String(rawStatus || 'Pending').trim().toLowerCase();
  if (['paid', 'settled', 'released', 'completed'].includes(s)) return 'Paid';
  if (['processing', 'forwarded'].includes(s)) return 'Processing';
  if (['approved', 'verified'].includes(s)) return 'Approved';
  if (['rejected', 'failed', 'cancelled'].includes(s)) return 'Rejected';
  return 'Pending';
};

export const roundCurrency = (val: number): number => Math.round((Number(val) || 0) * 100) / 100;

export interface PayoutFeeConfig {
  feeType: 'fixed' | 'percentage';
  feeValue: number;
  gstRate: number;
  previewTotalFee: number;
}

export interface CalculatedPayoutFees {
  grossAmount: number;
  tdsDeduction: number;
  afterTds: number;
  payoutGatewayFee: number;
  payoutGatewayFeeGst: number;
  payoutGatewayFeeTotal: number;
  netPayable: number;
  isPayable: boolean;
}

export const getTenantPayoutFeeConfig = (tenant?: any): PayoutFeeConfig => {
  const plain = tenant && typeof tenant.toJSON === 'function' ? tenant.toJSON() : tenant;
  const rawType = String(plain?.payoutGatewayFeeType || DEFAULT_PAYOUT_GATEWAY_FEE_TYPE).trim().toLowerCase();
  const feeType: 'fixed' | 'percentage' = rawType === 'percentage' ? 'percentage' : 'fixed';
  const rawFeeVal = plain?.payoutGatewayFee != null && !isNaN(Number(plain.payoutGatewayFee))
    ? Math.max(0, Number(plain.payoutGatewayFee))
    : DEFAULT_PAYOUT_GATEWAY_FEE;
  const rawGst = plain?.payoutGatewayGstRate != null && !isNaN(Number(plain.payoutGatewayGstRate))
    ? Math.max(0, Number(plain.payoutGatewayGstRate))
    : (plain?.commissionGstRate != null && !isNaN(Number(plain.commissionGstRate))
      ? Math.max(0, Number(plain.commissionGstRate))
      : DEFAULT_PAYOUT_GATEWAY_GST_RATE);

  const feeValue = roundCurrency(rawFeeVal);
  const gstRate = roundCurrency(rawGst);
  const previewTotalFee = feeType === 'fixed'
    ? roundCurrency(feeValue + roundCurrency(feeValue * (gstRate / 100)))
    : 0;

  return { feeType, feeValue, gstRate, previewTotalFee };
};

export const calculateSettlementPayoutFees = (
  grossClearedAmount: number,
  options: {
    role?: PartnerSettlementRole;
    mode?: 'payu' | 'offline';
    feeConfig?: PayoutFeeConfig;
    existingTaxDeduction?: number | null;
  } = {}
): CalculatedPayoutFees => {
  const grossAmount = roundCurrency(Math.max(0, Number(grossClearedAmount) || 0));
  const tdsDeduction = options.existingTaxDeduction != null && Number(options.existingTaxDeduction) >= 0
    ? roundCurrency(Number(options.existingTaxDeduction))
    : (options.role === 'LAND_OWNER' ? roundCurrency(grossAmount * 0.01) : 0);
  const afterTds = roundCurrency(Math.max(0, grossAmount - tdsDeduction));

  if (options.mode === 'offline') {
    return {
      grossAmount,
      tdsDeduction,
      afterTds,
      payoutGatewayFee: 0,
      payoutGatewayFeeGst: 0,
      payoutGatewayFeeTotal: 0,
      netPayable: afterTds,
      isPayable: afterTds > 0,
    };
  }

  const cfg = options.feeConfig || getTenantPayoutFeeConfig();
  const payoutGatewayFee = cfg.feeType === 'percentage'
    ? roundCurrency(afterTds * (cfg.feeValue / 100))
    : roundCurrency(cfg.feeValue);
  const payoutGatewayFeeGst = roundCurrency(payoutGatewayFee * (cfg.gstRate / 100));
  const payoutGatewayFeeTotal = roundCurrency(payoutGatewayFee + payoutGatewayFeeGst);
  const netPayable = roundCurrency(afterTds - payoutGatewayFeeTotal);

  return {
    grossAmount,
    tdsDeduction,
    afterTds,
    payoutGatewayFee,
    payoutGatewayFeeGst,
    payoutGatewayFeeTotal,
    netPayable: Math.max(0, netPayable),
    isPayable: netPayable > 0,
  };
};

export const getSettlementGrossClaim = (s: any): number => {
  const net = Number(s?.netPayable ?? s?.amount ?? 0) || 0;
  const tds = Number(s?.taxDeduction) || 0;
  const pgTotal = Number(s?.payoutGatewayFeeTotal) || ((Number(s?.payoutGatewayFee) || 0) + (Number(s?.payoutGatewayFeeGst) || 0));
  const reconstructed = roundCurrency(net + tds + pgTotal);
  const gross = Number(s?.grossRevenue) || 0;
  return roundCurrency(Math.max(gross, reconstructed, net));
};

export interface PartnerBalanceResult {
  role: PartnerSettlementRole;
  userId: string;
  holdDays: number;
  cutoffDate: Date;
  nextCronLabel: string;
  primaryStationId: string;
  availableBalance: number;
  onHoldBalance: number;
  clearedEarned: number;
  totalEarned: number;
  taxDeductionOnAvailable: number;
  netAvailableAfterTds: number;
  payoutFeeConfig: PayoutFeeConfig;
  estimatedPayuPayoutFee: {
    baseFee: number;
    gstFee: number;
    totalFee: number;
    netTransferAmount: number;
    isEligibleForPayu: boolean;
  };
  pendingSettlementsSum: number;
  paidSettlementsSum: number;
  bankDetails: ReturnType<typeof normalizeUserBankDetails>;
  stations: any[];
  settlements: any[];
  sessionStats: {
    totalSessions: number;
    completedSessions: number;
    refundedSessions: number;
    failedSessions: number;
    clearedEarnings: number;
    onHoldEarnings: number;
    stationBreakdown: Array<{ id: string; name: string; cleared: number; onHold: number }>;
  };
}

const getPartnerSettlementWhere = (role: PartnerSettlementRole, userId: string) => {
  const idStr = String(userId);
  const isNumeric = !isNaN(Number(idStr)) && !isNaN(parseFloat(idStr));
  const idVariants: any[] = [idStr, ...(isNumeric ? [Number(idStr)] : [])];

  if (role === 'ADMIN') {
    return {
      [Op.or]: [
        { adminId: { [Op.in]: idVariants } },
        { ownerId: { [Op.in]: idVariants }, settlementType: 'ADMIN' },
      ],
    };
  }
  if (role === 'LAND_OWNER') {
    return {
      [Op.or]: [
        { landOwnerId: { [Op.in]: idVariants } },
        { ownerId: { [Op.in]: idVariants }, settlementType: 'LAND_OWNER' },
      ],
    };
  }
  // STATION_OWNER (excludes ADMIN & LAND_OWNER records even if legacy adminId/ownerId collided)
  return {
    ownerId: { [Op.in]: idVariants },
    settlementType: { [Op.or]: [{ [Op.in]: ['STATION_OWNER', 'station_owner', 'bank', 'BANK_TRANSFER'] }, null] },
  };
};

export const computePartnerSettlementBalance = async (
  role: PartnerSettlementRole,
  userId: string,
  options: { transaction?: any; cutoffDate?: Date } = {}
): Promise<PartnerBalanceResult> => {
  await ensureSettlementColumns();
  const { transaction = null } = options;
  const cutoffDate = options.cutoffDate || getSevenDayCutoffDate();
  const idStr = String(userId);

  const user = await User.findByPk(idStr, { transaction }).catch(() => null);
  const bankDetails = normalizeUserBankDetails(user);

  const tenant: any = await Tenant.findOne({ transaction }).catch(() => null);
  const superAdminRatePct = tenant?.superAdminCommissionRate != null
    ? Number(tenant.superAdminCommissionRate)
    : (tenant?.commissionRate != null ? Number(tenant.commissionRate) : 10);
  const adminSharePct = tenant?.adminCommissionRate != null ? Number(tenant.adminCommissionRate) : 5;
  const gatewayRatePct = tenant?.gatewayCommissionRate != null
    ? Number(tenant.gatewayCommissionRate)
    : (tenant?.paymentGatewayRate != null ? Number(tenant.paymentGatewayRate) : 2);
  const commissionGstPct = tenant?.commissionGstRate != null ? Number(tenant.commissionGstRate) : 18;
  const ownerSharePct = tenant?.ownerShareRate != null ? Number(tenant.ownerShareRate) : 20;
  const tenantSessionFee = tenant?.sessionFee != null ? Number(tenant.sessionFee) : 20;
  const tenantSessionFeeType = tenant?.sessionFeeType ? String(tenant.sessionFeeType) : 'fixed';
  const tenantConvenienceFee = tenant?.convenienceFee != null ? Number(tenant.convenienceFee) : 15;
  const tenantConvenienceFeeType = tenant?.convenienceFeeType ? String(tenant.convenienceFeeType) : 'fixed';
  const payoutFeeConfig = getTenantPayoutFeeConfig(tenant);

  const activeGovtRateObj = await GovernmentEnergyRate?.findOne?.({ where: { status: 'Active' }, transaction }).catch(() => null);
  const activeGovtRateVal = activeGovtRateObj?.ratePerKwh != null ? Number(activeGovtRateObj.ratePerKwh) : 0;

  let partnerStations: any[] = [];
  if (role === 'STATION_OWNER') {
    partnerStations = await Station.findAll({ where: { ownerId: idStr }, transaction }).catch(() => []);
  } else if (role === 'ADMIN') {
    const adminKeys = [idStr, String((user as any)?.email || ''), String((user as any)?.userCode || '')].filter(Boolean);
    const assignedOwners = await User.findAll({
      where: {
        [Op.or]: [
          { assignedAdminId: { [Op.in]: adminKeys } },
          { adminId: { [Op.in]: adminKeys } },
        ],
      } as any,
      attributes: ['id'],
      transaction,
    }).catch(() => []);
    const assignedOwnerIds = assignedOwners.map((o: any) => String(o.id));
    const stWhere = assignedOwnerIds.length > 0
      ? { [Op.or]: [{ adminId: { [Op.in]: adminKeys } }, { ownerId: { [Op.in]: assignedOwnerIds } }] }
      : { adminId: { [Op.in]: adminKeys } };
    partnerStations = await Station.findAll({ where: stWhere, transaction }).catch(() => []);
  } else {
    partnerStations = await Station.findAll({ where: { landOwnerId: idStr }, transaction }).catch(() => []);
  }

  const stationMapById = new Map<string, any>();
  const stationIds: string[] = [];
  const stationNames: string[] = [];
  partnerStations.forEach((s: any) => {
    if (s?.id) {
      const sid = String(s.id);
      stationIds.push(sid);
      stationMapById.set(sid.toLowerCase(), s);
    }
    if (s?.name) {
      stationNames.push(String(s.name));
      stationMapById.set(String(s.name).toLowerCase(), s);
    }
  });

  const bookingOr: any[] = [];
  const stationMatchArr = [...stationIds, ...stationNames].filter(Boolean);
  if (stationMatchArr.length > 0) bookingOr.push({ stationId: { [Op.in]: stationMatchArr } });
  if (role === 'STATION_OWNER') bookingOr.push({ ownerId: idStr });
  if (role === 'ADMIN') bookingOr.push({ adminId: idStr });
  if (role === 'LAND_OWNER') bookingOr.push({ landOwnerId: idStr });

  const allBookings = bookingOr.length > 0
    ? await Booking.findAll({ where: { [Op.or]: bookingOr }, transaction }).catch(() => [])
    : [];

  let clearedEarned = 0;
  let onHoldBalance = 0;
  let completedSessions = 0;
  let refundedSessions = 0;
  let failedSessions = 0;
  const stationBreakdownMap = new Map<string, { id: string; name: string; cleared: number; onHold: number }>();

  const cutoffMs = cutoffDate.getTime();

  allBookings.forEach((b: any) => {
    const statusLower = String(b.status || '').trim().toLowerCase();
    if (statusLower === 'cancelled' || statusLower === 'refunded') {
      refundedSessions += 1;
      return;
    }
    if (statusLower === 'failed' || statusLower === 'rejected') {
      failedSessions += 1;
      return;
    }
    if (statusLower !== 'completed' && statusLower !== 'finished' && statusLower !== 'done') {
      return;
    }
    if (String(b.financialStatus || '').trim().toUpperCase() === 'NEEDS_REVIEW') {
      return;
    }
    completedSessions += 1;

    const st =
      (b.stationId && stationMapById.get(String(b.stationId).toLowerCase())) ||
      (b.stationName && stationMapById.get(String(b.stationName).toLowerCase())) ||
      null;

    const f = calculateSessionFinancials(b, {
      govtEnergyRate: activeGovtRateVal,
      superAdminRate: superAdminRatePct,
      adminShareRate: adminSharePct,
      gatewayRate: gatewayRatePct,
      commissionGstRate: commissionGstPct,
      ownerShareRate: ownerSharePct,
      superAdminCommissionType: st?.superAdminCommissionType || tenant?.superAdminCommissionType,
      superAdminPerKwhRate: st?.superAdminPerKwhRate != null ? Number(st.superAdminPerKwhRate) : (tenant?.superAdminPerKwhRate != null ? Number(tenant.superAdminPerKwhRate) : undefined),
      adminCommissionType: st?.adminCommissionType || tenant?.adminCommissionType,
      adminPerKwhRate: st?.adminPerKwhRate != null ? Number(st.adminPerKwhRate) : (tenant?.adminPerKwhRate != null ? Number(tenant.adminPerKwhRate) : undefined),
      sessionFee: st?.hasCustomSessionFee && st.customSessionFee != null ? Number(st.customSessionFee) : tenantSessionFee,
      sessionFeeType: st?.hasCustomSessionFee && st.customSessionFeeType ? String(st.customSessionFeeType) : tenantSessionFeeType,
      convenienceFee: st?.hasCustomConvenienceFee && st.customConvenienceFee != null ? Number(st.customConvenienceFee) : tenantConvenienceFee,
      convenienceFeeType: st?.hasCustomConvenienceFee && st.customConvenienceFeeType ? String(st.customConvenienceFeeType) : tenantConvenienceFeeType,
      stationOverrides: st || undefined,
      ...(st?.ownershipModel ? { ownershipModel: st.ownershipModel } : {}),
      ...(st?.landRentBasis ? { landRentBasis: st.landRentBasis } : {}),
      ...(st?.landRentAmount != null ? { landRentRate: Number(st.landRentAmount) } : {}),
      ...(st?.adminId ? { adminId: st.adminId } : {}),
      ...(st?.landOwnerId ? { landOwnerId: st.landOwnerId } : {}),
    });

    let earned = 0;
    if (role === 'STATION_OWNER') {
      earned = Number(b.ownerCommissionAmount != null && b.ownerCommissionAmount > 0 ? b.ownerCommissionAmount : f.commission) || 0;
    } else if (role === 'ADMIN') {
      earned = Number(b.adminCommissionAmount != null && b.adminCommissionAmount > 0 ? b.adminCommissionAmount : f.adminCommission) || 0;
    } else {
      earned = Number(b.landOwnerCommissionAmount != null && b.landOwnerCommissionAmount > 0 ? b.landOwnerCommissionAmount : f.landOwnerCommission) || 0;
    }

    if (earned <= 0) return;

    const bookingTime = new Date(b.endTime || b.updatedAt || b.createdAt || Date.now()).getTime();
    const isCleared = !isNaN(bookingTime) && bookingTime <= cutoffMs;

    const stId = st?.id ? String(st.id) : String(b.stationId || 'unknown');
    const stName = st?.name ? String(st.name) : String(b.stationName || b.stationId || 'Station');
    const entry = stationBreakdownMap.get(stId) || { id: stId, name: stName, cleared: 0, onHold: 0 };

    if (isCleared) {
      clearedEarned += earned;
      entry.cleared += earned;
    } else {
      onHoldBalance += earned;
      entry.onHold += earned;
    }
    stationBreakdownMap.set(stId, entry);
  });

  // For Land Owners with FIXED_MONTHLY rent agreement whose monthly rent has not been credited from bookings:
  if (role === 'LAND_OWNER' && partnerStations.length > 0 && clearedEarned === 0 && onHoldBalance === 0) {
    partnerStations.forEach((stn: any) => {
      const basis = String(stn.landRentBasis || (user as any)?.defaultRentBasis || '').trim().toUpperCase();
      const rentAmt = stn.landRentAmount != null ? Number(stn.landRentAmount) : Number((user as any)?.defaultRentAmount || 0);
      if (basis === 'FIXED_MONTHLY' && rentAmt > 0) {
        const stAge = stn.createdAt ? new Date(stn.createdAt).getTime() : 0;
        const stName = stn.name || String(stn.id);
        if (stAge <= cutoffMs) {
          clearedEarned += rentAmt;
          stationBreakdownMap.set(String(stn.id), { id: String(stn.id), name: stName, cleared: roundCurrency(rentAmt), onHold: 0 });
        } else {
          onHoldBalance += rentAmt;
          stationBreakdownMap.set(String(stn.id), { id: String(stn.id), name: stName, cleared: 0, onHold: roundCurrency(rentAmt) });
        }
      }
    });
  }

  clearedEarned = roundCurrency(clearedEarned);
  onHoldBalance = roundCurrency(onHoldBalance);

  const partnerSettlements = await Settlement.findAll({
    where: getPartnerSettlementWhere(role, idStr),
    order: [['createdAt', 'DESC']],
    transaction,
  }).catch(() => []);

  let pendingSettlementsSum = 0;
  let paidSettlementsSum = 0;
  let committedSum = 0;

  partnerSettlements.forEach((s: any) => {
    const norm = normalizePartnerStatus(s.status);
    const netVal = Number(s.netPayable ?? s.amount ?? 0) || 0;
    const grossClaim = getSettlementGrossClaim(s);
    if (norm === 'Paid') {
      paidSettlementsSum += netVal;
      committedSum += grossClaim;
    } else if (norm === 'Pending' || norm === 'Approved' || norm === 'Processing') {
      pendingSettlementsSum += netVal;
      committedSum += grossClaim;
    }
  });

  pendingSettlementsSum = roundCurrency(pendingSettlementsSum);
  paidSettlementsSum = roundCurrency(paidSettlementsSum);
  committedSum = roundCurrency(committedSum);
  const availableBalance = Math.max(0, roundCurrency(clearedEarned - committedSum));

  const payuPreview = calculateSettlementPayoutFees(availableBalance, {
    role,
    mode: 'payu',
    feeConfig: payoutFeeConfig,
  });
  const taxDeductionOnAvailable = payuPreview.tdsDeduction;
  const netAvailableAfterTds = payuPreview.afterTds;
  const totalEarned = roundCurrency(clearedEarned + onHoldBalance);
  const primaryStationId = partnerStations[0]?.id ? String(partnerStations[0].id) : 'PLATFORM';
  const weeklyWindow = getWeeklySettlementWindow(cutoffDate ? new Date(cutoffDate.getTime() + SETTLEMENT_HOLD_DAYS * 24 * 60 * 60 * 1000) : new Date());

  return {
    role,
    userId: idStr,
    holdDays: SETTLEMENT_HOLD_DAYS,
    cutoffDate,
    nextCronLabel: `Every Monday IST (${weeklyWindow.periodLabel})`,
    primaryStationId,
    availableBalance,
    onHoldBalance,
    clearedEarned,
    totalEarned,
    taxDeductionOnAvailable,
    netAvailableAfterTds,
    payoutFeeConfig,
    estimatedPayuPayoutFee: {
      baseFee: payuPreview.payoutGatewayFee,
      gstFee: payuPreview.payoutGatewayFeeGst,
      totalFee: payuPreview.payoutGatewayFeeTotal,
      netTransferAmount: payuPreview.netPayable,
      isEligibleForPayu: payuPreview.isPayable,
    },
    pendingSettlementsSum,
    paidSettlementsSum,
    bankDetails,
    stations: partnerStations,
    settlements: partnerSettlements,
    sessionStats: {
      totalSessions: allBookings.length,
      completedSessions,
      refundedSessions,
      failedSessions,
      clearedEarnings: clearedEarned,
      onHoldEarnings: onHoldBalance,
      stationBreakdown: Array.from(stationBreakdownMap.values())
        .map((stEntry) => ({
          id: stEntry.id,
          name: stEntry.name,
          cleared: roundCurrency(stEntry.cleared),
          onHold: roundCurrency(stEntry.onHold),
        }))
        .sort((a, b) => b.cleared - a.cleared),
    },
  };
};

export interface PayUPayoutExecutionResult {
  success: boolean;
  status: 'Paid' | 'Processing' | 'Failed';
  utr: string;
  payoutId?: string;
  merchantRefNo: string;
  message: string;
}

export const executePayUSettlementPayout = async ({
  settlement,
  beneficiaryUser,
  paymentMode = 'IMPS',
  log,
}: {
  settlement: any;
  beneficiaryUser?: any;
  paymentMode?: string;
  log?: any;
}): Promise<PayUPayoutExecutionResult> => {
  await ensureSettlementColumns();
  const payoutConfig = getPayUPayoutConfig();
  const isTestMode = payoutConfig.mode === 'test' || String(payoutConfig.clientId || '').startsWith('mock_');

  const userObj = beneficiaryUser || (settlement?.ownerId ? await User.findByPk(String(settlement.ownerId)).catch(() => null) : null);
  const bank = normalizeUserBankDetails(userObj);
  const payoutAmt = roundCurrency(Number(settlement?.netPayable ?? settlement?.amount ?? 0));
  const payoutRefId = `po_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;

  if (payoutAmt <= 0) {
    return { success: false, status: 'Failed', utr: '', merchantRefNo: payoutRefId, message: 'Payout amount must be greater than zero.' };
  }

  if (!isTestMode && !bank.isConfigured) {
    return {
      success: false,
      status: 'Failed',
      utr: '',
      merchantRefNo: payoutRefId,
      message: 'Beneficiary bank account details (bankName, accountNumber, ifsc) are missing.',
    };
  }

  if (isTestMode) {
    const mockUtr = `UTR-MOCK-${Math.floor(100000000000 + Math.random() * 900000000000)}`;
    const payoutId = `payu_po_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    if (settlement) {
      settlement.status = 'Paid';
      settlement.payoutMethod = 'BANK_TRANSFER';
      settlement.utrNumber = mockUtr;
      settlement.payoutReference = payoutRefId;
      settlement.paidAt = new Date();
      await settlement.save();
    }
    await WalletTransaction.create({
      id: crypto.randomUUID(),
      userId: settlement?.ownerId || userObj?.id || 'system',
      type: 'debit',
      amount: payoutAmt,
      title: 'Settlement Payout (PayU)',
      category: 'payout',
      status: 'Success',
      description: `PayU payout transfer of ₹${payoutAmt.toFixed(2)} — ref: ${payoutRefId}`,
      reference: settlement?.id || payoutRefId,
    } as any).catch(() => null);

    log?.info?.(`[PayU Payout] [TEST MODE] Settlement ${settlement?.id} paid UTR=${mockUtr}`);
    return {
      success: true,
      status: 'Paid',
      utr: mockUtr,
      payoutId,
      merchantRefNo: payoutRefId,
      message: 'PayU payout completed (test mode).',
    };
  }

  try {
    const basicAuth = Buffer.from(`${payoutConfig.clientId}:${payoutConfig.clientSecret}`).toString('base64');
    const tokenRes = await fetch(payoutConfig.tokenUrl, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials&scope=payouts',
    });
    const tokenData = (await tokenRes.json()) as any;
    if (!tokenRes.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || tokenData.error || 'Failed to fetch PayU OAuth token');
    }

    const transferRes = await fetch(payoutConfig.transferUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        payoutMerchantId: payoutConfig.merchantId,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        merchantRefNo: payoutRefId,
        paymentMode: paymentMode || 'IMPS',
        beneficiaryDetails: {
          name: bank.accountHolder || userObj?.name || 'Partner',
          accountNo: bank.accountNumber,
          ifsc: bank.ifsc,
        },
        amount: payoutAmt,
        purpose: 'Settlement Payout',
        phone: userObj?.mobile || userObj?.phone || '',
        email: userObj?.email || '',
      }),
    });

    const transferData = (await transferRes.json()) as any;
    if (!transferRes.ok) {
      throw new Error(transferData.message || 'PayU transfer initiation failed');
    }

    const isCompleted = transferData.status === 'success' || transferData.data?.status === 'SUCCESS';
    const utr = String(transferData.data?.utr || '');
    const payuPayoutId = transferData.data?.payoutId;

    if (settlement) {
      settlement.payoutMethod = 'BANK_TRANSFER';
      settlement.payoutReference = payoutRefId;
      if (isCompleted) {
        settlement.status = 'Paid';
        settlement.utrNumber = utr;
        settlement.paidAt = new Date();
      } else {
        settlement.status = 'Processing';
      }
      await settlement.save();
    }

    await WalletTransaction.create({
      id: crypto.randomUUID(),
      userId: settlement?.ownerId || userObj?.id || 'system',
      type: 'debit',
      amount: payoutAmt,
      title: 'Settlement Payout (PayU)',
      category: 'payout',
      status: isCompleted ? 'Success' : 'Processing',
      description: `PayU payout transfer of ₹${payoutAmt.toFixed(2)} — ref: ${payoutRefId}`,
      reference: settlement?.id || payoutRefId,
    } as any).catch(() => null);

    return {
      success: true,
      status: isCompleted ? 'Paid' : 'Processing',
      utr,
      payoutId: payuPayoutId,
      merchantRefNo: payoutRefId,
      message: transferData.message || (isCompleted ? 'PayU payout completed.' : 'PayU payout initiated and awaiting bank confirmation.'),
    };
  } catch (err: any) {
    log?.error?.('[PayU Payout] Transfer error:', err?.message || err);
    return {
      success: false,
      status: 'Failed',
      utr: '',
      merchantRefNo: payoutRefId,
      message: err?.message || 'PayU transfer failed',
    };
  }
};
