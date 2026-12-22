import crypto from 'node:crypto';
import { emitDomainLog } from '../../common/utils/logger.js';
import { Op, query, queryOne } from '../../common/db/index.js';
import { createAppModels } from '../../common/models/index.js';
import { getPayUPayoutConfig, isPayoutEnabled } from '../payu/payuCrypto.js';
import { isSafeTestMode, logSafeMode, maskEmail, maskPhone } from '../../common/utils/safeMode.js';
import { calculateSessionFinancials } from './financialUtils.js';

export const SETTLEMENT_HOLD_DAYS = 7;
export const DEFAULT_PAYOUT_GATEWAY_FEE = 5.0;
export const DEFAULT_PAYOUT_GATEWAY_FEE_TYPE = 'fixed';
export const DEFAULT_PAYOUT_GATEWAY_GST_RATE = 18.0;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

let settlementColumnsEnsured = false;

export const ensureSettlementColumns = async () => {
  if (settlementColumnsEnsured || process.env.READ_ONLY_DB === 'true') return;
  try {
    await query(`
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

export const resetSettlementColumnsEnsuredForTests = () => {
  settlementColumnsEnsured = false;
};

export const getSevenDayCutoffDate = (now = new Date()) =>
  new Date(now.getTime() - SETTLEMENT_HOLD_DAYS * 24 * 60 * 60 * 1000);

export const getWeeklySettlementWindow = (now = new Date()) => {
  const cutoffEnd = getSevenDayCutoffDate(now);
  const cutoffStart = new Date(cutoffEnd.getTime() - SETTLEMENT_HOLD_DAYS * 24 * 60 * 60 * 1000);
  const shiftedNow = new Date(now.getTime() + IST_OFFSET_MS);
  const istWeekday = shiftedNow.getUTCDay();

  const istDaysSinceEpoch = Math.floor(shiftedNow.getTime() / (24 * 60 * 60 * 1000));
  const weekIndex = Math.floor((istDaysSinceEpoch + 3) / 7);
  const istYear = shiftedNow.getUTCFullYear();

  const fmt = (d) =>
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

export const normalizeUserBankDetails = (userObj) => {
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

export const normalizePartnerStatus = (rawStatus) => {
  const s = String(rawStatus || 'Pending').trim().toLowerCase();
  if (['paid', 'settled', 'released', 'completed'].includes(s)) return 'Paid';
  if (['processing', 'forwarded'].includes(s)) return 'Processing';
  if (['approved', 'verified'].includes(s)) return 'Approved';
  if (['rejected', 'failed', 'cancelled'].includes(s)) return 'Rejected';
  return 'Pending';
};

export const roundCurrency = (val) => Math.round((Number(val) || 0) * 100) / 100;

export const getTenantPayoutFeeConfig = (tenant) => {
  const plain = tenant && typeof tenant.toJSON === 'function' ? tenant.toJSON() : tenant;
  const rawType = String(plain?.payoutGatewayFeeType || DEFAULT_PAYOUT_GATEWAY_FEE_TYPE).trim().toLowerCase();
  const feeType = rawType === 'percentage' ? 'percentage' : 'fixed';
  const rawFeeVal = plain?.payoutGatewayFee != null && !Number.isNaN(Number(plain.payoutGatewayFee))
    ? Math.max(0, Number(plain.payoutGatewayFee))
    : DEFAULT_PAYOUT_GATEWAY_FEE;
  const rawGst = plain?.payoutGatewayGstRate != null && !Number.isNaN(Number(plain.payoutGatewayGstRate))
    ? Math.max(0, Number(plain.payoutGatewayGstRate))
    : (plain?.commissionGstRate != null && !Number.isNaN(Number(plain.commissionGstRate))
      ? Math.max(0, Number(plain.commissionGstRate))
      : DEFAULT_PAYOUT_GATEWAY_GST_RATE);

  const feeValue = roundCurrency(rawFeeVal);
  const gstRate = roundCurrency(rawGst);
  const previewTotalFee = feeType === 'fixed'
    ? roundCurrency(feeValue + roundCurrency(feeValue * (gstRate / 100)))
    : 0;

  return { feeType, feeValue, gstRate, previewTotalFee };
};

export const calculateSettlementPayoutFees = (grossClearedAmount, options = {}) => {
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

export const getSettlementGrossClaim = (s) => {
  const net = Number(s?.netPayable ?? s?.amount ?? 0) || 0;
  const tds = Number(s?.taxDeduction) || 0;
  const pgTotal = Number(s?.payoutGatewayFeeTotal) || ((Number(s?.payoutGatewayFee) || 0) + (Number(s?.payoutGatewayFeeGst) || 0));
  const reconstructed = roundCurrency(net + tds + pgTotal);
  const gross = Number(s?.grossRevenue) || 0;
  return roundCurrency(Math.max(gross, reconstructed, net));
};

const getPartnerSettlementWhere = (role, userId) => {
  const idStr = String(userId);
  const isNumeric = !Number.isNaN(Number(idStr)) && !Number.isNaN(parseFloat(idStr));
  const idVariants = [idStr, ...(isNumeric ? [Number(idStr)] : [])];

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
  return {
    ownerId: { [Op.in]: idVariants },
    [Op.or]: [
      { settlementType: { [Op.in]: ['STATION_OWNER', 'station_owner', 'bank', 'BANK_TRANSFER'] } },
      { settlementType: null },
    ],
  };
};

export const computePartnerSettlementBalance = async (role, userId, options = {}) => {
  await ensureSettlementColumns();
  const models = options.models || createAppModels(options.logger || console);
  const { transaction = null } = options;
  const cutoffDate = options.cutoffDate || getSevenDayCutoffDate();
  const idStr = String(userId);

  const user = await models.User.findByPk(idStr, { transaction }).catch(() => null);
  const bankDetails = normalizeUserBankDetails(user);

  const tenant = await models.Tenant.findOne({ transaction }).catch(() => null);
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

  const activeGovtRateObj = await models.GovernmentEnergyRate.findOne({
    where: { status: 'Active' },
    transaction,
  }).catch(() => null);
  const activeGovtRateVal = activeGovtRateObj?.ratePerKwh != null ? Number(activeGovtRateObj.ratePerKwh) : 0;

  let partnerStations = [];
  if (role === 'STATION_OWNER') {
    partnerStations = await models.Station.findAll({ where: { ownerId: idStr }, transaction }).catch(() => []);
  } else if (role === 'ADMIN') {
    const adminKeys = [idStr, String(user?.email || ''), String(user?.userCode || '')].filter(Boolean);
    const assignedOwners = await models.User.findAll({
      where: {
        [Op.or]: [
          { assignedAdminId: { [Op.in]: adminKeys } },
          { adminId: { [Op.in]: adminKeys } },
        ],
      },
      attributes: ['id'],
      transaction,
    }).catch(() => []);
    const assignedOwnerIds = assignedOwners.map((o) => String(o.id));
    const stWhere = assignedOwnerIds.length > 0
      ? { [Op.or]: [{ adminId: { [Op.in]: adminKeys } }, { ownerId: { [Op.in]: assignedOwnerIds } }] }
      : { adminId: { [Op.in]: adminKeys } };
    partnerStations = await models.Station.findAll({ where: stWhere, transaction }).catch(() => []);
  } else {
    partnerStations = await models.Station.findAll({ where: { landOwnerId: idStr }, transaction }).catch(() => []);
  }

  const stationMapById = new Map();
  const stationIds = [];
  const stationNames = [];
  partnerStations.forEach((s) => {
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

  const bookingOr = [];
  const stationMatchArr = [...stationIds, ...stationNames].filter(Boolean);
  if (stationMatchArr.length > 0) bookingOr.push({ stationId: { [Op.in]: stationMatchArr } });
  if (role === 'STATION_OWNER') bookingOr.push({ ownerId: idStr });
  if (role === 'ADMIN') bookingOr.push({ adminId: idStr });
  if (role === 'LAND_OWNER') bookingOr.push({ landOwnerId: idStr });

  const allBookings = bookingOr.length > 0
    ? await models.Booking.findAll({ where: { [Op.or]: bookingOr }, transaction }).catch(() => [])
    : [];

  let clearedEarned = 0;
  let onHoldBalance = 0;
  let completedSessions = 0;
  let refundedSessions = 0;
  let failedSessions = 0;
  const stationBreakdownMap = new Map();
  const cutoffMs = cutoffDate.getTime();

  allBookings.forEach((b) => {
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
    const isCleared = !Number.isNaN(bookingTime) && bookingTime <= cutoffMs;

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

  if (role === 'LAND_OWNER' && partnerStations.length > 0 && clearedEarned === 0 && onHoldBalance === 0) {
    partnerStations.forEach((stn) => {
      const basis = String(stn.landRentBasis || user?.defaultRentBasis || '').trim().toUpperCase();
      const rentAmt = stn.landRentAmount != null ? Number(stn.landRentAmount) : Number(user?.defaultRentAmount || 0);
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

  const partnerSettlements = await models.Settlement.findAll({
    where: getPartnerSettlementWhere(role, idStr),
    orderBy: [['createdAt', 'DESC']],
    transaction,
  }).catch(() => []);

  let pendingSettlementsSum = 0;
  let paidSettlementsSum = 0;
  let committedSum = 0;

  partnerSettlements.forEach((s) => {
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
  const weeklyWindow = getWeeklySettlementWindow(
    cutoffDate ? new Date(cutoffDate.getTime() + SETTLEMENT_HOLD_DAYS * 24 * 60 * 60 * 1000) : new Date(),
  );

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

export const executePayUSettlementPayout = async ({
  settlement,
  beneficiaryUser,
  paymentMode = 'IMPS',
  log = console,
  models: providedModels,
  fetchFn = fetch,
} = {}) => {
  await ensureSettlementColumns();
  const models = providedModels || createAppModels(log);
  const payoutConfig = getPayUPayoutConfig();
  const isSimulatedMode =
    !isPayoutEnabled() ||
    isSafeTestMode() ||
    !payoutConfig.clientId ||
    String(payoutConfig.clientId).startsWith('mock_') ||
    String(payoutConfig.clientId).startsWith('CHANGE_ME_');
  if (isSafeTestMode()) {
    logSafeMode('PayU Settlement Payout', maskEmail(beneficiaryUser?.email) !== '***' ? maskEmail(beneficiaryUser?.email) : maskPhone(beneficiaryUser?.mobile || beneficiaryUser?.phone), `settlement=${settlement?.id || 'none'}`, log);
  }

  const userObj = beneficiaryUser || (settlement?.ownerId
    ? await models.User.findByPk(String(settlement.ownerId)).catch(() => null)
    : null);
  const bank = normalizeUserBankDetails(userObj);
  const payoutAmt = roundCurrency(Number(settlement?.netPayable ?? settlement?.amount ?? 0));
  const payoutRefId = `po_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;

  const currentStatus = normalizePartnerStatus(settlement?.status);
  if (currentStatus === 'Paid' || currentStatus === 'Processing') {
    return {
      success: false,
      status: currentStatus,
      utr: settlement?.utrNumber || '',
      merchantRefNo: settlement?.payoutReference || payoutRefId,
      message: `Duplicate payout blocked: settlement is already "${currentStatus}".`,
    };
  }

  if (payoutAmt <= 0) {
    return {
      success: false,
      status: 'Failed',
      utr: '',
      merchantRefNo: payoutRefId,
      message: 'Payout amount must be greater than zero.',
    };
  }

  if (!isSimulatedMode && !bank.isConfigured) {
    return {
      success: false,
      status: 'Failed',
      utr: '',
      merchantRefNo: payoutRefId,
      message: 'Beneficiary bank account details (bankName, accountNumber, ifsc) are missing.',
    };
  }

  if (isSimulatedMode) {
    const mockUtr = `UTR-MOCK-${Math.floor(100000000000 + Math.random() * 900000000000)}`;
    const payoutId = `payu_po_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    if (settlement?.id) {
      await query(
        `UPDATE "Settlements"
         SET "status" = 'Paid', "payoutMethod" = 'BANK_TRANSFER', "utrNumber" = $1, "payoutReference" = $2, "paidAt" = NOW(), "updatedAt" = NOW()
         WHERE "id" = $3`,
        [mockUtr, payoutRefId, settlement.id],
      ).catch(() => {});
      settlement.status = 'Paid';
      settlement.payoutMethod = 'BANK_TRANSFER';
      settlement.utrNumber = mockUtr;
      settlement.payoutReference = payoutRefId;
      settlement.paidAt = new Date();
    }
    await models.WalletTransaction.create({
      id: crypto.randomUUID(),
      userId: settlement?.ownerId || userObj?.id || 'system',
      type: 'debit',
      amount: payoutAmt,
      title: 'Settlement Payout (PayU)',
      category: 'payout',
      status: 'Success',
      description: `PayU payout transfer of ₹${payoutAmt.toFixed(2)} — ref: ${payoutRefId}`,
      reference: settlement?.id || payoutRefId,
    }).catch(() => null);

    emitDomainLog(log, 'payment', 'info', `[PayU Payout] [TEST MODE] Settlement ${settlement?.id} paid UTR=${mockUtr}`);
    return {
      success: true,
      status: 'Paid',
      utr: mockUtr,
      payoutId,
      merchantRefNo: payoutRefId,
      message: 'PayU payout completed (test mode).',
    };
  }

  const timeoutMs = Number(process.env.PAYU_PAYOUT_TIMEOUT_MS || 15000);
  try {
    const basicAuth = Buffer.from(`${payoutConfig.clientId}:${payoutConfig.clientSecret}`).toString('base64');
    const tokenRes = await fetchFn(payoutConfig.tokenUrl, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials&scope=payouts',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || tokenData.error || 'Failed to fetch PayU OAuth token');
    }

    const transferRes = await fetchFn(payoutConfig.transferUrl, {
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
      signal: AbortSignal.timeout(timeoutMs),
    });

    const transferData = await transferRes.json();
    if (!transferRes.ok) {
      throw new Error(transferData.message || 'PayU transfer initiation failed');
    }

    const isCompleted = transferData.status === 'success' || transferData.data?.status === 'SUCCESS';
    const utr = String(transferData.data?.utr || '');
    const payuPayoutId = transferData.data?.payoutId;

    if (settlement?.id) {
      const nextStatus = isCompleted ? 'Paid' : 'Processing';
      await query(
        `UPDATE "Settlements"
         SET "status" = $1, "payoutMethod" = 'BANK_TRANSFER', "payoutReference" = $2,
             "utrNumber" = COALESCE($3, "utrNumber"),
             "paidAt" = CASE WHEN $1 = 'Paid' THEN NOW() ELSE "paidAt" END,
             "updatedAt" = NOW()
         WHERE "id" = $4`,
        [nextStatus, payoutRefId, isCompleted ? utr : null, settlement.id],
      ).catch(() => {});
      settlement.status = nextStatus;
      settlement.payoutMethod = 'BANK_TRANSFER';
      settlement.payoutReference = payoutRefId;
      if (isCompleted) {
        settlement.utrNumber = utr;
        settlement.paidAt = new Date();
      }
    }

    await models.WalletTransaction.create({
      id: crypto.randomUUID(),
      userId: settlement?.ownerId || userObj?.id || 'system',
      type: 'debit',
      amount: payoutAmt,
      title: 'Settlement Payout (PayU)',
      category: 'payout',
      status: isCompleted ? 'Success' : 'Processing',
      description: `PayU payout transfer of ₹${payoutAmt.toFixed(2)} — ref: ${payoutRefId}`,
      reference: settlement?.id || payoutRefId,
    }).catch(() => null);

    emitDomainLog(log, 'payment', 'info', `[PayU Payout] Transfer executed settlement=${settlement?.id || 'direct'} status=${isCompleted ? 'Paid' : 'Processing'} ref=${payoutRefId}`);
    return {
      success: true,
      status: isCompleted ? 'Paid' : 'Processing',
      utr,
      payoutId: payuPayoutId,
      merchantRefNo: payoutRefId,
      message: transferData.message || (isCompleted ? 'PayU payout completed.' : 'PayU payout initiated and awaiting bank confirmation.'),
    };
  } catch (err) {
    emitDomainLog(log, 'payment', 'error', `[PayU Payout] Transfer error: ${err?.message || err}`, err instanceof Error ? { error: err } : {});
    return {
      success: false,
      status: 'Failed',
      utr: '',
      merchantRefNo: payoutRefId,
      message: err?.message || 'PayU transfer failed',
    };
  }
};
