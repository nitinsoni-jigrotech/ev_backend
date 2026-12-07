/**
 * Unified Financial Utilities for Jakhar EV Backend Platform
 * Single Source of Truth for Session Billing, Profit Margins, Owner & Admin Commissions.
 */

export const DEFAULT_GOVT_RATE = 0.00;
export const DEFAULT_SUPER_ADMIN_RATE = 10.00;
export const DEFAULT_ADMIN_SHARE_RATE = 5.00;
export const DEFAULT_PG_RATE = 2.00;
export const DEFAULT_COMMISSION_GST_RATE = 18.00;
export const DEFAULT_OWNER_SHARE_RATE = 79.94;
export const DEFAULT_SESSION_FEE = 0.00;
export const DEFAULT_CONVENIENCE_FEE = 0.00;
export const TOTAL_FIXED_FEES = 0.00;
export const GST_RATE = 0.18;
export const DEFAULT_LAND_RENT_PER_KWH = 1.50;

/**
 * Verify Zero-Divergence Invariant:
 * Driver Gross Paid === Super Admin Cut + Regional Admin Cut + Land Owner Cut + Gateway Pay-In + Station Owner Net Share
 * Difference must strictly be < 0.000001 (1e-6)
 */
export const verifyZeroDivergence = (fin: any) => {
  if (!fin) return { isZeroDivergence: true, diff: 0, discrepancy: 0 };
  const gross = Number(fin.grandTotal) || 0;
  if (gross === 0) return { isZeroDivergence: true, diff: 0, discrepancy: 0 };

  const saShare = Number(fin.superAdminCommission) || 0;
  const adminShare = Number(fin.adminCommission) || 0;
  const ownerShare = Number(fin.ownerCommission) || 0;
  const landShare = Number(fin.landOwnerCommission) || 0;
  const gwShare = Number(fin.gatewayFee) || 0;

  const sum = saShare + adminShare + ownerShare + landShare + gwShare;
  const diff = Math.abs(gross - sum);
  const isZeroDivergence = diff < 1e-6;

  return {
    isZeroDivergence,
    gross,
    sum,
    diff,
    discrepancy: diff
  };
};

export const parseEnergy = (item: any): number => {
  if (item == null) return 0;
  if (typeof item === 'number') {
    return isNaN(item) || item < 0 ? 0 : item;
  }
  if (typeof item === 'string') {
    const clean = item.replace(/[^0-9.]/g, '');
    const val = parseFloat(clean);
    return isNaN(val) || val < 0 ? 0 : val;
  }
  const rawUnits =
    item.energyDelivered ??
    item.totalKwh ??
    item.totalEnergyKwh ??
    item.energy ??
    item.units ??
    item.unitsConsumed ??
    item.Units ??
    item.EnergyDelivered ??
    item.Energy ??
    item.EnergyConsumed ??
    item.actualUnits ??
    item.kwh ??
    0;

  if (typeof rawUnits === 'number') {
    return isNaN(rawUnits) || rawUnits < 0 ? 0 : rawUnits;
  }
  const cleanStr = String(rawUnits).replace(/[^0-9.]/g, '');
  const parsed = parseFloat(cleanStr);
  return isNaN(parsed) || parsed < 0 ? 0 : parsed;
};

export const calculateSessionFinancials = (session: any, options: any = {}) => {
  if (!session) {
    return {
      units: 0, rate: 18.00, energySubtotal: 0, sessionFee: 0, convenienceFee: 0, totalFee: 0,
      totalPrice: 0, gst: 0, gst18: 0, grandTotal: 0, govtRate: DEFAULT_GOVT_RATE,
      netTariffMarginRate: 13.00, netEnergyMargin: 0, totalProfitMargin: 0,
      commission: 0, ownerCommission: 0, adminCommission: 0, superAdminCommission: 0,
      gatewayFee: 0, totalPlatformDeductions: 0, totalCommission: 0, platformNetShare: 0,
      isCompleted: false, isCancelled: true, status: 'Cancelled'
    };
  }

  // Resilient status parsing (lowercase, PascalCase, camelCase)
  const rawStatus = (session as any).status ?? (session as any).Status ?? (session as any).bookingStatus ?? (session as any).BookingStatus ?? (session as any).state ?? (session as any).State ?? '';
  const statusStr = String(rawStatus).toLowerCase().trim();
  const isCancelled = ['cancelled', 'failed', 'refunded', 'rejected'].includes(statusStr);
  const isCompleted = ['completed', 'finished', 'done', 'success'].includes(statusStr);
  const isActive = ['active', 'charging', 'live', 'in_progress', 'in-progress', 'ongoing', 'top-up', 'in use', 'busy'].includes(statusStr);

  const units = isCancelled ? 0 : parseEnergy(session);

  const parseAmountField = (v: any) => {
    if (v == null) return null;
    if (typeof v === 'number') return isNaN(v) ? null : v;
    const clean = String(v).replace(/[^0-9.]/g, '');
    const p = parseFloat(clean);
    return isNaN(p) ? null : p;
  };

  const rawActualCandidate = parseAmountField(
    (session as any).actualAmount ?? (session as any).ActualAmount ??
    (session as any).totalCost ?? (session as any).TotalCost ??
    (session as any).chargingAmount ?? (session as any).ChargingAmount ??
    (!isCancelled ? ((session as any).amount ?? (session as any).Amount ?? (session as any).cost ?? (session as any).Cost ?? (session as any).totalPrice ?? (session as any).TotalPrice ?? (session as any).revenue ?? (session as any).Revenue) : null)
  );
  const rawActual = rawActualCandidate != null && rawActualCandidate > 0 ? rawActualCandidate : 0;

  const hasValue = (units > 0) || (rawActual > 0);
  const isValidSession = !isCancelled && (isCompleted || isActive || (!statusStr && hasValue) || hasValue);

  const rawRate = options.rate ?? (session as any).ratePerKwh ?? (session as any).RatePerKwh ?? (session as any).rate ?? (session as any).Rate ?? (session as any).unitRate ?? (session as any).UnitRate ?? (session as any).unitPrice ?? (session as any).UnitPrice ?? (session as any).tariff ?? (session as any).Tariff ?? 18.00;
  const rate = typeof rawRate === 'number' && !isNaN(rawRate) ? rawRate : (parseFloat(String(rawRate).replace(/[^0-9.]/g, '')) || 18.00);

  const stOverride = options.stationOverrides || options.stationOverride || (session as any).stationOverrides || (session as any).stationOverride;
  const hasCustomComm = Boolean(stOverride?.hasCustomCommission || stOverride?.isCustom || (session as any).hasCustomCommission || (session as any).isCustom);

  const govtRate = options.govtEnergyRate !== undefined ? Number(options.govtEnergyRate) : DEFAULT_GOVT_RATE;
  const superAdminRate = options.superAdminRate !== undefined 
    ? Number(options.superAdminRate) 
    : (hasCustomComm && (stOverride?.customSuperAdminRate != null || (session as any).customSuperAdminRate != null)
      ? Number(stOverride?.customSuperAdminRate ?? (session as any).customSuperAdminRate)
      : DEFAULT_SUPER_ADMIN_RATE);

  const adminShareRate = options.adminShareRate !== undefined 
    ? Number(options.adminShareRate) 
    : (hasCustomComm && (stOverride?.customAdminRate != null || (session as any).customAdminRate != null)
      ? Number(stOverride?.customAdminRate ?? (session as any).customAdminRate)
      : DEFAULT_ADMIN_SHARE_RATE);

  const gatewayRate = options.gatewayRate !== undefined 
    ? Number(options.gatewayRate) 
    : (hasCustomComm && (stOverride?.customGatewayRate != null || (session as any).customGatewayRate != null)
      ? Number(stOverride?.customGatewayRate ?? (session as any).customGatewayRate)
      : DEFAULT_PG_RATE);

  const commissionGstRate = options.commissionGstRate !== undefined ? Number(options.commissionGstRate) : DEFAULT_COMMISSION_GST_RATE;

  const saEff = superAdminRate * (1 + commissionGstRate / 100);
  const admEff = adminShareRate * (1 + commissionGstRate / 100);
  const gwEff = gatewayRate * (1 + commissionGstRate / 100);
  const customOwnerShare = Math.max(0, 100 - (saEff + admEff + gwEff));

  const ownerShareRate = hasCustomComm
    ? customOwnerShare
    : (options.ownerShareRate !== undefined ? Number(options.ownerShareRate) : DEFAULT_OWNER_SHARE_RATE);

  const rawSessionCharge = parseAmountField((session as any).sessionCharge ?? (session as any).SessionCharge ?? (session as any).sessionFee ?? (session as any).SessionFee);
  const rawConvenienceFee = parseAmountField((session as any).convenienceFee ?? (session as any).ConvenienceFee ?? (session as any).platformFee ?? (session as any).PlatformFee);
  const rawTotalFee = parseAmountField((session as any).totalFee ?? (session as any).TotalFee ?? (session as any).fixedFee ?? (session as any).FixedFee);

  let sessionFee = 0;
  let convenienceFee = 0;

  if (isValidSession && units > 0) {
    const energyBase = units * rate;

    // Session Fee: supports flat INR ('fixed') and percentage of energy ('percentage')
    const hasCustomSFee = Boolean(stOverride?.hasCustomSessionFee || (session as any).hasCustomSessionFee);
    const customSFeeVal = hasCustomSFee 
      ? (stOverride?.customSessionFee != null ? Number(stOverride.customSessionFee) : ((session as any).customSessionFee != null ? Number((session as any).customSessionFee) : null))
      : null;
    const sType = options.sessionFeeType ?? stOverride?.customSessionFeeType ?? (session as any).sessionFeeType ?? (session as any).customSessionFeeType ?? 'fixed';

    if (rawSessionCharge != null && rawSessionCharge > 0 && sType !== 'percentage') {
      sessionFee = rawSessionCharge;
    } else if (hasCustomSFee && customSFeeVal != null) {
      sessionFee = sType === 'percentage' ? (energyBase * (customSFeeVal / 100)) : customSFeeVal;
    } else {
      const sVal = options.sessionFee !== undefined 
        ? Number(options.sessionFee) 
        : ((session as any).sessionFee != null ? Number((session as any).sessionFee) : DEFAULT_SESSION_FEE);
      sessionFee = sType === 'percentage' ? (energyBase * (sVal / 100)) : (rawTotalFee != null && rawTotalFee > 0 ? rawTotalFee * (TOTAL_FIXED_FEES > 0 ? (DEFAULT_SESSION_FEE / TOTAL_FIXED_FEES) : 0.5) : sVal);
    }

    // Convenience Fee: supports flat INR ('fixed') and percentage of energy ('percentage')
    const hasCustomCFee = Boolean(stOverride?.hasCustomConvenienceFee || (session as any).hasCustomConvenienceFee);
    const customCFeeVal = hasCustomCFee 
      ? (stOverride?.customConvenienceFee != null ? Number(stOverride.customConvenienceFee) : ((session as any).customConvenienceFee != null ? Number((session as any).customConvenienceFee) : null))
      : null;
    const cType = options.convenienceFeeType ?? stOverride?.customConvenienceFeeType ?? (session as any).convenienceFeeType ?? (session as any).customConvenienceFeeType ?? 'fixed';

    if (rawConvenienceFee != null && rawConvenienceFee > 0 && cType !== 'percentage') {
      convenienceFee = rawConvenienceFee;
    } else if (hasCustomCFee && customCFeeVal != null) {
      convenienceFee = cType === 'percentage' ? (energyBase * (customCFeeVal / 100)) : customCFeeVal;
    } else {
      const cVal = options.convenienceFee !== undefined 
        ? Number(options.convenienceFee) 
        : ((session as any).convenienceFee != null ? Number((session as any).convenienceFee) : DEFAULT_CONVENIENCE_FEE);
      convenienceFee = cType === 'percentage' ? (energyBase * (cVal / 100)) : (rawTotalFee != null && rawTotalFee > 0 ? rawTotalFee * (TOTAL_FIXED_FEES > 0 ? (DEFAULT_CONVENIENCE_FEE / TOTAL_FIXED_FEES) : 0.5) : cVal);
    }
  }
  const totalFee = sessionFee + convenienceFee;

  let energySubtotal = 0;
  let totalPrice = 0;
  let gst18 = 0;
  let grandTotal = 0;

  if (isValidSession && (units > 0 || rawActual > 0)) {
    if (rawActual > 0) {
      grandTotal = rawActual;
      totalPrice = grandTotal / (1 + GST_RATE);
      gst18 = grandTotal - totalPrice;
      energySubtotal = Math.max(totalPrice - totalFee, 0);
    } else {
      energySubtotal = units * rate;
      totalPrice = energySubtotal + totalFee;
      gst18 = totalPrice * GST_RATE;
      grandTotal = totalPrice + gst18;
    }
  }

  // Fee Beneficiary configuration (Default: 'superadmin')
  const sessionFeeBeneficiary = 'superadmin';
  const convenienceFeeBeneficiary = 'superadmin';

  // 1. Resolve Ownership Model (Model A: Jakhar Land, Model B: Self Land, Model C: Third-Party Land)
  const loType = String((session as any).landOwnerType || stOverride?.landOwnerType || '').toUpperCase();
  const soType = String((session as any).stationOwnerType || stOverride?.stationOwnerType || '').toUpperCase();

  let resolvedOwnership = 'MODEL_B';
  if (options.ownershipModel) {
    resolvedOwnership = options.ownershipModel;
  } else if ((session as any).ownershipModel || (session as any).model || stOverride?.ownershipModel) {
    resolvedOwnership = (session as any).ownershipModel || (session as any).model || stOverride?.ownershipModel;
  } else if (loType === 'JAKHAR') {
    resolvedOwnership = 'MODEL_A';
  } else if (loType === 'SELF' || loType === 'FRANCHISEE' || (soType === 'FRANCHISEE' && !(session as any).landOwnerId && !stOverride?.landOwnerId && !loType)) {
    resolvedOwnership = 'MODEL_B';
  } else if ((session as any).landOwnerId || stOverride?.landOwnerId || loType === 'OTHER' || loType === 'THIRD_PARTY') {
    resolvedOwnership = 'MODEL_C';
  }
  const ownershipModel = String(resolvedOwnership || 'MODEL_B').toUpperCase();

  // 2. Resolve Land Rent Terms
  const rawBasis = String(stOverride?.landRentBasis || (session as any).landRentBasis || options.landRentBasis || 'PER_KWH').trim().toUpperCase();
  const rawLandRentRate = options.landRentRate != null
    ? Number(options.landRentRate)
    : (stOverride?.landRentAmount != null
      ? Number(stOverride.landRentAmount)
      : ((session as any).landRentAmount != null ? Number((session as any).landRentAmount) : ((session as any).landRentRate != null ? Number((session as any).landRentRate) : DEFAULT_LAND_RENT_PER_KWH)));
  const landRentRate = typeof rawLandRentRate === 'number' && !isNaN(rawLandRentRate) ? rawLandRentRate : DEFAULT_LAND_RENT_PER_KWH;

  let landRentCut = 0;
  if (isValidSession && units > 0) {
    if (ownershipModel === 'MODEL_B') {
      // Model B: Self-Owned Land -> Station Owner retains 100% of land margin
      landRentCut = 0;
    } else if (rawBasis === 'FIXED_MONTHLY') {
      // Monthly rent is settled at the end of monthly cycle, not per individual charging session
      landRentCut = 0;
    } else if (rawBasis === 'PERCENTAGE' || rawBasis === 'PERCENT_REVENUE') {
      landRentCut = (energySubtotal * (landRentRate / 100)) * (1 + GST_RATE);
    } else {
      // Standard PER_KWH / PER_UNIT: units * rate * (1 + GST)
      landRentCut = (units * landRentRate) * (1 + GST_RATE);
    }
  }

  // Snapshot check: Prioritize permanently frozen commission amounts if already present on the session record
  // This GUARANTEES that once data is saved/completed, subsequent commission rate changes will NEVER alter historical records!
  // IMPORTANT: A row whose saved commission/gateway columns are ALL 0 or null (e.g. legacy/broken settlement rows like ₹51.92 with 0/0/0/0)
  // must NOT freeze zeros just because actualAmount > 0; at least one positive share/fee or snapshot object must exist.
  const isCompletedSession = isValidSession && String((session as any).status || (session as any).Status || '').toLowerCase() === 'completed';
  const sn = (session as any).snapshot || (session as any).financialSnapshot || (session as any).FinancialSnapshot;
  const hasPositiveSnShare = Boolean(
    sn && (
      Number(sn.ownerCommissionAmount ?? sn.ownerCommission ?? 0) > 0 ||
      Number(sn.adminCommissionAmount ?? sn.adminCommission ?? 0) > 0 ||
      Number(sn.superAdminCommissionAmount ?? sn.superAdminCommission ?? 0) > 0 ||
      Number(sn.landOwnerCommissionAmount ?? sn.landOwnerCommission ?? 0) > 0 ||
      Number(sn.gatewayFeeAmount ?? sn.gatewayFee ?? 0) > 0
    )
  );
  const hasSavedCommAmount = Boolean(
    ((session as any).ownerCommissionAmount != null && Number((session as any).ownerCommissionAmount) > 0) ||
    ((session as any).ownerCommission != null && Number((session as any).ownerCommission) > 0) ||
    ((session as any).adminCommissionAmount != null && Number((session as any).adminCommissionAmount) > 0) ||
    ((session as any).adminCommission != null && Number((session as any).adminCommission) > 0) ||
    ((session as any).superAdminCommissionAmount != null && Number((session as any).superAdminCommissionAmount) > 0) ||
    ((session as any).superAdminCommission != null && Number((session as any).superAdminCommission) > 0) ||
    ((session as any).landOwnerCommissionAmount != null && Number((session as any).landOwnerCommissionAmount) > 0) ||
    ((session as any).gatewayFeeAmount != null && Number((session as any).gatewayFeeAmount) > 0) ||
    hasPositiveSnShare
  );
  const useSnapshot = !options.forceRecalculate && (isCompletedSession && hasSavedCommAmount);
  const savedOwnerComm = useSnapshot ? parseAmountField(
    sn?.ownerCommissionAmount ?? sn?.ownerCommission ??
    (session as any).ownerCommissionAmount ?? (session as any).ownerCommission ?? (session as any).OwnerCommissionAmount
  ) : null;
  const savedAdminComm = useSnapshot ? parseAmountField(
    sn?.adminCommissionAmount ?? sn?.adminCommission ??
    (session as any).adminCommissionAmount ?? (session as any).adminCommission ?? (session as any).AdminCommissionAmount
  ) : null;
  const savedSuperAdminComm = useSnapshot ? parseAmountField(
    sn?.superAdminCommissionAmount ?? sn?.superAdminCommission ??
    (session as any).superAdminCommissionAmount ?? (session as any).superAdminCommission ?? (session as any).SuperAdminCommissionAmount
  ) : null;
  const savedLandOwnerComm = useSnapshot ? parseAmountField(
    sn?.landOwnerCommissionAmount ?? sn?.landOwnerCommission ??
    (session as any).landOwnerCommissionAmount ?? (session as any).landOwnerCommission ?? (session as any).LandOwnerCommissionAmount
  ) : null;
  const savedGatewayFee = useSnapshot ? parseAmountField(
    sn?.gatewayFeeAmount ?? sn?.gatewayFee ??
    (session as any).gatewayFeeAmount ?? (session as any).gatewayFee ?? (session as any).GatewayFeeAmount
  ) : null;

  const rowSaRate = useSnapshot && (session as any).superAdminCommissionRate != null ? Number((session as any).superAdminCommissionRate) : null;
  const effectiveSaRate = (rowSaRate != null && !isNaN(rowSaRate) && rowSaRate > 0) ? rowSaRate : superAdminRate;

  // Assignment-based Admin eligibility: Admin only earns commission if explicitly assigned to this station/owner.
  // Note: A Sequelize Booking instance may carry `adminId: null`, which must fall through to stOverride?.adminId / options.adminId.
  const normalizeAssignedId = (val: any): string => {
    if (val === undefined || val === null) return '';
    const s = String(val).trim();
    if (!s || s.toLowerCase() === 'null' || s.toLowerCase() === 'none' || s.toLowerCase() === 'undefined') return '';
    return s;
  };
  let hasAssignedAdmin = false;
  if (options.hasAssignedAdmin !== undefined) {
    hasAssignedAdmin = Boolean(options.hasAssignedAdmin);
  } else if ((session as any).hasAssignedAdmin !== undefined && (session as any).hasAssignedAdmin !== null) {
    hasAssignedAdmin = Boolean((session as any).hasAssignedAdmin);
  } else if (stOverride?.hasAssignedAdmin !== undefined && stOverride?.hasAssignedAdmin !== null) {
    hasAssignedAdmin = Boolean(stOverride.hasAssignedAdmin);
  } else {
    const resolvedAdminId =
      normalizeAssignedId((session as any).adminId) ||
      normalizeAssignedId(stOverride?.adminId) ||
      normalizeAssignedId((options as any).adminId);
    hasAssignedAdmin = Boolean(resolvedAdminId);
  }

  const rowAdminRate = !hasCustomComm && (session as any).adminCommissionRate != null ? Number((session as any).adminCommissionRate) : null;
  const effectiveAdminRate = hasAssignedAdmin
    ? (rowAdminRate != null && !isNaN(rowAdminRate) && rowAdminRate >= 0 ? rowAdminRate : adminShareRate)
    : 0.00;

  const hasAssignedLandowner = Boolean(
    options.hasAssignedLandowner !== undefined
      ? options.hasAssignedLandowner
      : (stOverride?.landOwnerId || (session as any).landOwnerId || options.landOwnerId)
  );

  const rowGwRate = !hasCustomComm && (session as any).gatewayRate != null ? Number((session as any).gatewayRate) : null;
  const effectiveGwRate = (rowGwRate != null && !isNaN(rowGwRate) && rowGwRate > 0) ? rowGwRate : gatewayRate;

  const rowOwnerRate = (session as any).ownerCommissionRate != null ? Number((session as any).ownerCommissionRate) : null;
  const effectiveOwnerRate = (rowOwnerRate != null && !isNaN(rowOwnerRate) && rowOwnerRate > 0) ? rowOwnerRate : ownerShareRate;

  // Dual-Mode Commission Resolution (% vs ₹/kWh)
  const saCommissionType = options.superAdminCommissionType ?? stOverride?.superAdminCommissionType ?? (session as any).superAdminCommissionType ?? 'PERCENTAGE';
  const effectiveSaPerKwhRate = Number(options.superAdminPerKwhRate ?? stOverride?.superAdminPerKwhRate ?? (session as any).superAdminPerKwhRate ?? 0.00);

  const adminCommissionType = options.adminCommissionType ?? stOverride?.adminCommissionType ?? (session as any).adminCommissionType ?? 'PERCENTAGE';
  const effectiveAdminPerKwhRate = Number(options.adminPerKwhRate ?? stOverride?.adminPerKwhRate ?? (session as any).adminPerKwhRate ?? 0.00);

  // 3. Commission Cuts
  const saBase = isValidSession
    ? (saCommissionType === 'PER_KWH' ? (units * effectiveSaPerKwhRate) : (energySubtotal * (effectiveSaRate / 100)))
    : 0;
  const saGst = saBase * (commissionGstRate / 100);
  const saEnergyCut = saBase + saGst;

  const adminBase = (isValidSession && hasAssignedAdmin)
    ? (adminCommissionType === 'PER_KWH' ? (units * effectiveAdminPerKwhRate) : (energySubtotal * (effectiveAdminRate / 100)))
    : 0;
  const adminGst = adminBase * (commissionGstRate / 100);
  const adminEnergyCut = adminBase + adminGst;

  // 4. Payment Gateway Pay-In Fee: 2% + 18% GST on customer's total gross payment
  const gwBase = isValidSession ? (grandTotal * (effectiveGwRate / 100)) : 0;
  const gwGst = gwBase * (commissionGstRate / 100);
  const gatewayTotal = savedGatewayFee != null ? savedGatewayFee : (gwBase + gwGst);

  // 5. Fixed Fees: 100% routed to Super Admin (inclusive of 18% GST)
  const sFeeGross = sessionFee * (1 + GST_RATE);
  const cFeeGross = convenienceFee * (1 + GST_RATE);
  const saFees = sFeeGross + cFeeGross;

  // 6. Land Cut routing based on Ownership Model
  const saLandCut = (ownershipModel === 'MODEL_A' ? landRentCut : 0);
  const loLandCut = (ownershipModel === 'MODEL_C' ? landRentCut : 0);

  // 7. Totals
  let superAdminTotal = savedSuperAdminComm != null
    ? savedSuperAdminComm
    : (isValidSession ? (saEnergyCut + saFees + saLandCut) : 0);

  const adminTotal = savedAdminComm != null
    ? savedAdminComm
    : (isValidSession ? adminEnergyCut : 0);

  const landOwnerTotal = savedLandOwnerComm != null
    ? savedLandOwnerComm
    : (isValidSession ? loLandCut : 0);

  // 8. Station Owner Net Share: Receives 100% of Remainder of Customer Payment
  // Grand Total - Super Admin Share - Regional Admin Share - Land Owner Share - Gateway Pay-In Fee
  const totalPlatformDeductions = superAdminTotal + adminTotal + landOwnerTotal + gatewayTotal;

  let ownerCommission = 0;
  if (isValidSession) {
    if (savedOwnerComm != null) {
      ownerCommission = savedOwnerComm;
    } else {
      const remainder = grandTotal - totalPlatformDeductions;
      if (remainder < 0) {
        ownerCommission = 0;
        superAdminTotal = Math.max(0, superAdminTotal + remainder);
      } else {
        ownerCommission = remainder;
      }
    }
  }

  const adminCommission = adminTotal;
  const platformNetShare = superAdminTotal;
  const totalProfitMargin = grandTotal;

  // Zero-Divergence Invariant Verification
  const divergenceInfo = verifyZeroDivergence({
    grandTotal,
    superAdminCommission: superAdminTotal,
    adminCommission,
    ownerCommission,
    landOwnerCommission: landOwnerTotal,
    gatewayFee: gatewayTotal
  });

  // Snapshot payload for strict historical freezing
  const snapshot = {
    units,
    rate,
    energySubtotal,
    sessionFee,
    convenienceFee,
    grandTotal,
    ownershipModel,
    superAdminCommission: superAdminTotal,
    adminCommission,
    landOwnerCommission: landOwnerTotal,
    gatewayFee: gatewayTotal,
    ownerCommission,
    landRentCut,
    superAdminRate: effectiveSaRate,
    superAdminCommissionType: saCommissionType,
    superAdminPerKwhRate: effectiveSaPerKwhRate,
    adminShareRate: effectiveAdminRate,
    adminCommissionType,
    adminPerKwhRate: effectiveAdminPerKwhRate,
    gatewayRate: effectiveGwRate,
    timestamp: (session as any).createdAt || (session as any).startTime || new Date().toISOString()
  };

  return {
    units, rate, energySubtotal, sessionFee, convenienceFee, totalFee, totalPrice,
    gst: gst18, gst18, grandTotal, govtRate: 0, govtCost: 0, govtEnergyCost: 0,
    netTariffMarginRate: rate, netEnergyMargin: energySubtotal, totalProfitMargin,
    superAdminCommission: superAdminTotal,
    superAdminBase: saBase,
    superAdminGst: saGst,
    superAdminEnergyCommission: saEnergyCut,
    superAdminFixedFees: saFees,
    superAdminCommissionType: saCommissionType,
    superAdminPerKwhRate: effectiveSaPerKwhRate,
    adminCommission,
    adminBase,
    adminGst,
    adminEnergyCommission: adminEnergyCut,
    adminCommissionType,
    adminPerKwhRate: effectiveAdminPerKwhRate,
    landOwnerCommission: landOwnerTotal,
    landRentCut,
    ownershipModel,
    gatewayFee: gatewayTotal,
    gatewayBase: gwBase,
    gatewayGst: gwGst,
    sessionFeeBeneficiary,
    convenienceFeeBeneficiary,
    totalPlatformDeductions,
    commission: ownerCommission,
    ownerCommission,
    hasAssignedAdmin,
    hasAssignedLandowner,
    ownerShareRate: grandTotal > 0 ? (ownerCommission / grandTotal) * 100 : effectiveOwnerRate,
    adminShareRate: effectiveAdminRate,
    superAdminRate: effectiveSaRate,
    gatewayRate: effectiveGwRate,
    commissionGstRate,
    totalCommission: superAdminTotal + adminCommission,
    platformNetShare,
    isZeroDivergence: divergenceInfo.isZeroDivergence,
    difference: divergenceInfo.diff,
    snapshot,
    financialSnapshot: JSON.stringify(snapshot),
    isCompleted, isCancelled, status: isCancelled ? 'Cancelled' : (isCompleted ? 'Completed' : 'Active')
  };
};

/**
 * Calculate CMS Commission for eligible contracts (BRD Section 5.2, FR-08)
 * Default formula: Charging Units (kWh) × ₹5.00
 */
export const calculateCMSCommission = (unitsDelivered: number, rate: number = 5.00): number => {
  const units = Math.max(0, unitsDelivered || 0);
  return Math.round(units * rate * 100) / 100;
};

/**
 * Calculate GST Split based on Place of Supply rules (BRD Section 8, FR-06)
 * - Intra-State supply (Supplier State == Place of Supply): CGST (9%) + SGST (9%)
 * - Inter-State supply (Supplier State != Place of Supply): IGST (18%)
 */
export const calculateGSTSplit = (
  taxableAmount: number,
  supplierState: string = '',
  placeOfSupply: string = '',
  totalGstRate: number = 18.00
): {
  isInterState: boolean;
  totalTax: number;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  igstRate: number;
  igstAmount: number;
} => {
  const cleanSup = String(supplierState || '').trim().toLowerCase();
  const cleanPos = String(placeOfSupply || '').trim().toLowerCase();

  const isInterState = cleanSup !== '' && cleanPos !== '' && cleanSup !== cleanPos;
  const totalTax = Math.round(taxableAmount * (totalGstRate / 100) * 100) / 100;

  if (isInterState) {
    return {
      isInterState: true,
      totalTax,
      cgstRate: 0,
      cgstAmount: 0,
      sgstRate: 0,
      sgstAmount: 0,
      igstRate: totalGstRate,
      igstAmount: totalTax
    };
  } else {
    const halfRate = totalGstRate / 2;
    const halfTax = Math.round((totalTax / 2) * 100) / 100;
    return {
      isInterState: false,
      totalTax: halfTax * 2,
      cgstRate: halfRate,
      cgstAmount: halfTax,
      sgstRate: halfRate,
      sgstAmount: halfTax,
      igstRate: 0,
      igstAmount: 0
    };
  }
};

export interface CommissionAndFeeRates {
  hasCustomCommission: boolean;
  activeSuperAdminRate: number;
  activeAdminRate: number;
  activeGatewayRate: number;
  activeGstRate: number;
  activeOwnerRate: number;
  activeSessionFee: number;
  activeSessionFeeType: string;
  activeConvenienceFee: number;
  activeConvenienceFeeType: string;
  superAdminCommissionType: string;
  superAdminPerKwhRate: number;
  adminCommissionType: string;
  adminPerKwhRate: number;
}

export interface ResolveCommissionAndFeeRatesParams {
  station?: any;
  tenant?: any;
  creditedAdminId?: string | null;
  activeGstRate?: number;
  baseSuperAdminRate?: number;
  baseAdminRate?: number;
  baseGatewayRate?: number;
  baseOwnerRate?: number;
  baseSessionFee?: number;
  baseSessionFeeType?: string;
  baseConvenienceFee?: number;
  baseConvenienceFeeType?: string;
}

/**
 * Unified Rate & Fee Resolution across all finalize paths:
 * 1) Charger StopTransaction (module.ts)
 * 2) Mobile Stop Accepted (EvAppDataApi.ts)
 * 3) Mobile Stop Fallback (EvAppDataApi.ts)
 *
 * RULE: hasCustomCommission = false -> customSuperAdminRate, customAdminRate,
 * customGatewayRate are completely ignored, and default/tenant rates apply.
 */
export function resolveCommissionAndFeeRates(
  params: ResolveCommissionAndFeeRatesParams
): CommissionAndFeeRates {
  const st = params.station;
  const tenant = params.tenant;

  // 1. Resolve GST rate
  let activeGstRate = params.activeGstRate ?? DEFAULT_COMMISSION_GST_RATE;
  if (tenant && (tenant as any).commissionGstRate != null && !isNaN(Number((tenant as any).commissionGstRate))) {
    activeGstRate = Number((tenant as any).commissionGstRate);
  }

  // 2. Resolve Base Commission Rates (Tenant defaults or system constants)
  let activeSuperAdminRate = params.baseSuperAdminRate ?? DEFAULT_SUPER_ADMIN_RATE;
  if (tenant) {
    if ((tenant as any).superAdminCommissionRate != null && !isNaN(Number((tenant as any).superAdminCommissionRate))) {
      activeSuperAdminRate = Number((tenant as any).superAdminCommissionRate);
    } else if ((tenant as any).commissionRate != null && !isNaN(Number((tenant as any).commissionRate))) {
      activeSuperAdminRate = Number((tenant as any).commissionRate);
    }
  }

  let activeAdminRate = params.baseAdminRate ?? DEFAULT_ADMIN_SHARE_RATE;
  if (tenant && (tenant as any).adminCommissionRate != null && !isNaN(Number((tenant as any).adminCommissionRate))) {
    activeAdminRate = Number((tenant as any).adminCommissionRate);
  }

  let activeGatewayRate = params.baseGatewayRate ?? DEFAULT_PG_RATE;
  if (tenant) {
    if ((tenant as any).gatewayCommissionRate != null && !isNaN(Number((tenant as any).gatewayCommissionRate))) {
      activeGatewayRate = Number((tenant as any).gatewayCommissionRate);
    } else if ((tenant as any).paymentGatewayRate != null && !isNaN(Number((tenant as any).paymentGatewayRate))) {
      activeGatewayRate = Number((tenant as any).paymentGatewayRate);
    }
  }

  let activeOwnerRate = params.baseOwnerRate ?? DEFAULT_OWNER_SHARE_RATE;
  if (tenant && (tenant as any).ownerShareRate != null && !isNaN(Number((tenant as any).ownerShareRate))) {
    activeOwnerRate = Number((tenant as any).ownerShareRate);
  }

  let superAdminCommissionType = (tenant as any)?.superAdminCommissionType || 'PERCENTAGE';
  let superAdminPerKwhRate = (tenant as any)?.superAdminPerKwhRate != null && !isNaN(Number((tenant as any).superAdminPerKwhRate))
    ? Number((tenant as any).superAdminPerKwhRate)
    : 0.00;
  let adminCommissionType = (tenant as any)?.adminCommissionType || 'PERCENTAGE';
  let adminPerKwhRate = (tenant as any)?.adminPerKwhRate != null && !isNaN(Number((tenant as any).adminPerKwhRate))
    ? Number((tenant as any).adminPerKwhRate)
    : 0.00;

  // 3. Resolve Base Fees (Tenant defaults or system constants)
  let activeSessionFee = params.baseSessionFee ?? DEFAULT_SESSION_FEE;
  let activeSessionFeeType = params.baseSessionFeeType ?? 'fixed';
  if (tenant) {
    if ((tenant as any).sessionFee != null && !isNaN(Number((tenant as any).sessionFee))) {
      activeSessionFee = Number((tenant as any).sessionFee);
    }
    if ((tenant as any).sessionFeeType) {
      activeSessionFeeType = (tenant as any).sessionFeeType;
    }
  }

  let activeConvenienceFee = params.baseConvenienceFee ?? DEFAULT_CONVENIENCE_FEE;
  let activeConvenienceFeeType = params.baseConvenienceFeeType ?? 'fixed';
  if (tenant) {
    if ((tenant as any).convenienceFee != null && !isNaN(Number((tenant as any).convenienceFee))) {
      activeConvenienceFee = Number((tenant as any).convenienceFee);
    }
    if ((tenant as any).convenienceFeeType) {
      activeConvenienceFeeType = (tenant as any).convenienceFeeType;
    }
  }

  // 4. Station overrides
  if (st) {
    // Fee overrides
    if ((st as any).hasCustomSessionFee && (st as any).customSessionFee != null && !isNaN(Number((st as any).customSessionFee))) {
      activeSessionFee = Number((st as any).customSessionFee);
      if ((st as any).customSessionFeeType) {
        activeSessionFeeType = (st as any).customSessionFeeType;
      }
    } else if ((st as any).sessionFee != null && !isNaN(Number((st as any).sessionFee))) {
      activeSessionFee = Number((st as any).sessionFee);
    }

    if ((st as any).hasCustomConvenienceFee && (st as any).customConvenienceFee != null && !isNaN(Number((st as any).customConvenienceFee))) {
      activeConvenienceFee = Number((st as any).customConvenienceFee);
      if ((st as any).customConvenienceFeeType) {
        activeConvenienceFeeType = (st as any).customConvenienceFeeType;
      }
    } else if ((st as any).convenienceFee != null && !isNaN(Number((st as any).convenienceFee))) {
      activeConvenienceFee = Number((st as any).convenienceFee);
    }

    // Commission Rates resolution
    const hasCustomComm = Boolean((st as any).isCustom || (st as any).hasCustomCommission);
    if (hasCustomComm) {
      if ((st as any).customSuperAdminRate != null && !isNaN(Number((st as any).customSuperAdminRate))) {
        activeSuperAdminRate = Number((st as any).customSuperAdminRate);
      }
      if ((st as any).customAdminRate != null && !isNaN(Number((st as any).customAdminRate))) {
        activeAdminRate = Number((st as any).customAdminRate);
      } else if ((st as any).platformCommission != null && !isNaN(Number((st as any).platformCommission)) && Number((st as any).platformCommission) !== 12.0) {
        activeAdminRate = Number((st as any).platformCommission);
      }
      if ((st as any).customGatewayRate != null && !isNaN(Number((st as any).customGatewayRate))) {
        activeGatewayRate = Number((st as any).customGatewayRate);
      }
      if ((st as any).superAdminCommissionType) {
        superAdminCommissionType = String((st as any).superAdminCommissionType);
      }
      if ((st as any).superAdminPerKwhRate != null && !isNaN(Number((st as any).superAdminPerKwhRate))) {
        superAdminPerKwhRate = Number((st as any).superAdminPerKwhRate);
      }
      if ((st as any).adminCommissionType) {
        adminCommissionType = String((st as any).adminCommissionType);
      }
      if ((st as any).adminPerKwhRate != null && !isNaN(Number((st as any).adminPerKwhRate))) {
        adminPerKwhRate = Number((st as any).adminPerKwhRate);
      }
      const saEff = activeSuperAdminRate * (1 + activeGstRate / 100);
      const hasAssignedAdmin = Boolean(params.creditedAdminId && String(params.creditedAdminId).trim() !== '' && String(params.creditedAdminId).trim() !== 'null');
      const admEff = (hasAssignedAdmin ? activeAdminRate : 0) * (1 + activeGstRate / 100);
      const gwEff = activeGatewayRate * (1 + activeGstRate / 100);
      activeOwnerRate = Math.max(0, 100 - (saEff + admEff + gwEff));
    } else {
      // RULE: hasCustomCommission = false -> customSuperAdminRate/customAdminRate/customGatewayRate are completely ignored!
      if ((st as any).stationOwnerShare != null && !isNaN(Number((st as any).stationOwnerShare))) {
        activeOwnerRate = Number((st as any).stationOwnerShare);
      }
      if ((st as any).platformCommission != null && !isNaN(Number((st as any).platformCommission)) && Number((st as any).platformCommission) !== 12.0) {
        activeAdminRate = Number((st as any).platformCommission);
      }
    }

    return {
      hasCustomCommission: hasCustomComm,
      activeSuperAdminRate,
      activeAdminRate,
      activeGatewayRate,
      activeGstRate,
      activeOwnerRate,
      activeSessionFee,
      activeSessionFeeType,
      activeConvenienceFee,
      activeConvenienceFeeType,
      superAdminCommissionType,
      superAdminPerKwhRate,
      adminCommissionType,
      adminPerKwhRate,
    };
  }

  return {
    hasCustomCommission: false,
    activeSuperAdminRate,
    activeAdminRate,
    activeGatewayRate,
    activeGstRate,
    activeOwnerRate,
    activeSessionFee,
    activeSessionFeeType,
    activeConvenienceFee,
    activeConvenienceFeeType,
    superAdminCommissionType,
    superAdminPerKwhRate,
    adminCommissionType,
    adminPerKwhRate,
  };
}
