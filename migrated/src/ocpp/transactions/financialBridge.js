/**
 * Financial calculations bridge for core-ocpp TransactionsModule.
 * 1:1 translation of financialUtils.ts (will be unified with payments/financialUtils in Phase 4).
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

export const verifyZeroDivergence = (fin) => {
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
    discrepancy: diff,
  };
};

export const parseEnergy = (item) => {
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

export const calculateSessionFinancials = (session, options = {}) => {
  if (!session) {
    return {
      units: 0,
      rate: 18.00,
      energySubtotal: 0,
      sessionFee: 0,
      convenienceFee: 0,
      totalFee: 0,
      totalPrice: 0,
      gst: 0,
      gst18: 0,
      grandTotal: 0,
      govtRate: DEFAULT_GOVT_RATE,
      netTariffMarginRate: 13.00,
      netEnergyMargin: 0,
      totalProfitMargin: 0,
      commission: 0,
      ownerCommission: 0,
      adminCommission: 0,
      superAdminCommission: 0,
      gatewayFee: 0,
      totalPlatformDeductions: 0,
      totalCommission: 0,
      platformNetShare: 0,
      isCompleted: false,
      isCancelled: true,
      status: 'Cancelled',
    };
  }

  const rawStatus =
    session.status ??
    session.Status ??
    session.bookingStatus ??
    session.BookingStatus ??
    session.state ??
    session.State ??
    '';
  const statusStr = String(rawStatus).toLowerCase().trim();
  const isCancelled = ['cancelled', 'failed', 'refunded', 'rejected'].includes(statusStr);
  const isCompleted = ['completed', 'finished', 'done', 'success'].includes(statusStr);
  const isActive = [
    'active',
    'charging',
    'live',
    'in_progress',
    'in-progress',
    'ongoing',
    'top-up',
    'in use',
    'busy',
  ].includes(statusStr);

  const units = isCancelled ? 0 : parseEnergy(session);

  const parseAmountField = (v) => {
    if (v == null) return null;
    if (typeof v === 'number') return isNaN(v) ? null : v;
    const clean = String(v).replace(/[^0-9.]/g, '');
    const p = parseFloat(clean);
    return isNaN(p) ? null : p;
  };

  const rawActualCandidate = parseAmountField(
    session.actualAmount ??
      session.ActualAmount ??
      session.totalCost ??
      session.TotalCost ??
      session.chargingAmount ??
      session.ChargingAmount ??
      (!isCancelled
        ? session.amount ??
          session.Amount ??
          session.cost ??
          session.Cost ??
          session.totalPrice ??
          session.TotalPrice ??
          session.revenue ??
          session.Revenue
        : null),
  );
  const rawActual = rawActualCandidate != null && rawActualCandidate > 0 ? rawActualCandidate : 0;

  const hasValue = units > 0 || rawActual > 0;
  const isValidSession =
    !isCancelled && (isCompleted || isActive || (!statusStr && hasValue) || hasValue);

  const rawRate =
    options.rate ??
    session.ratePerKwh ??
    session.RatePerKwh ??
    session.rate ??
    session.Rate ??
    session.unitRate ??
    session.UnitRate ??
    session.unitPrice ??
    session.UnitPrice ??
    session.tariff ??
    session.Tariff ??
    18.00;
  const rate =
    typeof rawRate === 'number' && !isNaN(rawRate)
      ? rawRate
      : parseFloat(String(rawRate).replace(/[^0-9.]/g, '')) || 18.00;

  const stOverride =
    options.stationOverrides ||
    options.stationOverride ||
    session.stationOverrides ||
    session.stationOverride;
  const hasCustomComm = Boolean(
    stOverride?.hasCustomCommission ||
      stOverride?.isCustom ||
      session.hasCustomCommission ||
      session.isCustom,
  );

  const govtRate =
    options.govtEnergyRate !== undefined ? Number(options.govtEnergyRate) : DEFAULT_GOVT_RATE;
  const superAdminRate =
    options.superAdminRate !== undefined
      ? Number(options.superAdminRate)
      : hasCustomComm &&
          (stOverride?.customSuperAdminRate != null || session.customSuperAdminRate != null)
        ? Number(stOverride?.customSuperAdminRate ?? session.customSuperAdminRate)
        : DEFAULT_SUPER_ADMIN_RATE;

  const adminShareRate =
    options.adminShareRate !== undefined
      ? Number(options.adminShareRate)
      : hasCustomComm && (stOverride?.customAdminRate != null || session.customAdminRate != null)
        ? Number(stOverride?.customAdminRate ?? session.customAdminRate)
        : DEFAULT_ADMIN_SHARE_RATE;

  const gatewayRate =
    options.gatewayRate !== undefined
      ? Number(options.gatewayRate)
      : hasCustomComm &&
          (stOverride?.customGatewayRate != null || session.customGatewayRate != null)
        ? Number(stOverride?.customGatewayRate ?? session.customGatewayRate)
        : DEFAULT_PG_RATE;

  const commissionGstRate =
    options.commissionGstRate !== undefined
      ? Number(options.commissionGstRate)
      : DEFAULT_COMMISSION_GST_RATE;

  const saEff = superAdminRate * (1 + commissionGstRate / 100);
  const admEff = adminShareRate * (1 + commissionGstRate / 100);
  const gwEff = gatewayRate * (1 + commissionGstRate / 100);
  const customOwnerShare = Math.max(0, 100 - (saEff + admEff + gwEff));

  const ownerShareRate = hasCustomComm
    ? customOwnerShare
    : options.ownerShareRate !== undefined
      ? Number(options.ownerShareRate)
      : DEFAULT_OWNER_SHARE_RATE;

  const rawSessionCharge = parseAmountField(
    session.sessionCharge ?? session.SessionCharge ?? session.sessionFee ?? session.SessionFee,
  );
  const rawConvenienceFee = parseAmountField(
    session.convenienceFee ??
      session.ConvenienceFee ??
      session.platformFee ??
      session.PlatformFee,
  );
  const rawTotalFee = parseAmountField(
    session.totalFee ?? session.TotalFee ?? session.fixedFee ?? session.FixedFee,
  );

  let sessionFee = 0;
  let convenienceFee = 0;

  if (isValidSession && units > 0) {
    const energyBase = units * rate;

    const hasCustomSFee = Boolean(stOverride?.hasCustomSessionFee || session.hasCustomSessionFee);
    const customSFeeVal = hasCustomSFee
      ? stOverride?.customSessionFee != null
        ? Number(stOverride.customSessionFee)
        : session.customSessionFee != null
          ? Number(session.customSessionFee)
          : null
      : null;
    const sType =
      options.sessionFeeType ??
      stOverride?.customSessionFeeType ??
      session.sessionFeeType ??
      session.customSessionFeeType ??
      'fixed';

    if (rawSessionCharge != null && rawSessionCharge > 0 && sType !== 'percentage') {
      sessionFee = rawSessionCharge;
    } else if (hasCustomSFee && customSFeeVal != null) {
      sessionFee = sType === 'percentage' ? energyBase * (customSFeeVal / 100) : customSFeeVal;
    } else {
      const sVal =
        options.sessionFee !== undefined
          ? Number(options.sessionFee)
          : session.sessionFee != null
            ? Number(session.sessionFee)
            : DEFAULT_SESSION_FEE;
      sessionFee =
        sType === 'percentage'
          ? energyBase * (sVal / 100)
          : rawTotalFee != null && rawTotalFee > 0
            ? rawTotalFee * (TOTAL_FIXED_FEES > 0 ? DEFAULT_SESSION_FEE / TOTAL_FIXED_FEES : 0.5)
            : sVal;
    }

    const hasCustomCFee = Boolean(
      stOverride?.hasCustomConvenienceFee || session.hasCustomConvenienceFee,
    );
    const customCFeeVal = hasCustomCFee
      ? stOverride?.customConvenienceFee != null
        ? Number(stOverride.customConvenienceFee)
        : session.customConvenienceFee != null
          ? Number(session.customConvenienceFee)
          : null
      : null;
    const cType =
      options.convenienceFeeType ??
      stOverride?.customConvenienceFeeType ??
      session.convenienceFeeType ??
      session.customConvenienceFeeType ??
      'fixed';

    if (rawConvenienceFee != null && rawConvenienceFee > 0 && cType !== 'percentage') {
      convenienceFee = rawConvenienceFee;
    } else if (hasCustomCFee && customCFeeVal != null) {
      convenienceFee = cType === 'percentage' ? energyBase * (customCFeeVal / 100) : customCFeeVal;
    } else {
      const cVal =
        options.convenienceFee !== undefined
          ? Number(options.convenienceFee)
          : session.convenienceFee != null
            ? Number(session.convenienceFee)
            : DEFAULT_CONVENIENCE_FEE;
      convenienceFee =
        cType === 'percentage'
          ? energyBase * (cVal / 100)
          : rawTotalFee != null && rawTotalFee > 0
            ? rawTotalFee *
              (TOTAL_FIXED_FEES > 0 ? DEFAULT_CONVENIENCE_FEE / TOTAL_FIXED_FEES : 0.5)
            : cVal;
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

  const sessionFeeBeneficiary = 'superadmin';
  const convenienceFeeBeneficiary = 'superadmin';

  const loType = String(session.landOwnerType || stOverride?.landOwnerType || '').toUpperCase();
  const soType = String(
    session.stationOwnerType || stOverride?.stationOwnerType || '',
  ).toUpperCase();

  let resolvedOwnership = 'MODEL_B';
  if (options.ownershipModel) {
    resolvedOwnership = options.ownershipModel;
  } else if (session.ownershipModel || session.model || stOverride?.ownershipModel) {
    resolvedOwnership = session.ownershipModel || session.model || stOverride?.ownershipModel;
  } else if (loType === 'JAKHAR' || loType === 'PLATFORM') {
    resolvedOwnership = 'MODEL_A';
  } else if (
    loType === 'SELF' ||
    loType === 'FRANCHISEE' ||
    (soType === 'FRANCHISEE' && !session.landOwnerId && !stOverride?.landOwnerId && !loType)
  ) {
    resolvedOwnership = 'MODEL_B';
  } else if (
    session.landOwnerId ||
    stOverride?.landOwnerId ||
    loType === 'OTHER' ||
    loType === 'THIRD_PARTY'
  ) {
    resolvedOwnership = 'MODEL_C';
  }
  const ownershipModel = String(resolvedOwnership || 'MODEL_B').toUpperCase();

  const rawBasis = String(
    stOverride?.landRentBasis || session.landRentBasis || options.landRentBasis || 'PER_KWH',
  )
    .trim()
    .toUpperCase();
  const rawLandRentRate =
    options.landRentRate != null
      ? Number(options.landRentRate)
      : stOverride?.landRentAmount != null
        ? Number(stOverride.landRentAmount)
        : session.landRentAmount != null
          ? Number(session.landRentAmount)
          : session.landRentRate != null
            ? Number(session.landRentRate)
            : DEFAULT_LAND_RENT_PER_KWH;
  const landRentRate =
    typeof rawLandRentRate === 'number' && !isNaN(rawLandRentRate)
      ? rawLandRentRate
      : DEFAULT_LAND_RENT_PER_KWH;

  let landRentCut = 0;
  if (isValidSession && units > 0) {
    if (ownershipModel === 'MODEL_B') {
      landRentCut = 0;
    } else if (rawBasis === 'FIXED_MONTHLY') {
      landRentCut = 0;
    } else if (rawBasis === 'PERCENTAGE' || rawBasis === 'PERCENT_REVENUE') {
      landRentCut = energySubtotal * (landRentRate / 100) * (1 + GST_RATE);
    } else {
      landRentCut = units * landRentRate * (1 + GST_RATE);
    }
  }

  const isCompletedSession =
    isValidSession && String(session.status || session.Status || '').toLowerCase() === 'completed';
  const rawSn = session.snapshot || session.financialSnapshot || session.FinancialSnapshot;
  let sn = rawSn;
  if (typeof rawSn === 'string') {
    try {
      sn = JSON.parse(rawSn);
    } catch {
      sn = null;
    }
  }
  const hasPositiveSnShare = Boolean(
    sn &&
      (Number(sn.ownerCommissionAmount ?? sn.ownerCommission ?? 0) > 0 ||
        Number(sn.adminCommissionAmount ?? sn.adminCommission ?? 0) > 0 ||
        Number(sn.superAdminCommissionAmount ?? sn.superAdminCommission ?? 0) > 0 ||
        Number(sn.landOwnerCommissionAmount ?? sn.landOwnerCommission ?? 0) > 0 ||
        Number(sn.gatewayFeeAmount ?? sn.gatewayFee ?? 0) > 0),
  );
  const hasSavedCommAmount = Boolean(
    (session.ownerCommissionAmount != null && Number(session.ownerCommissionAmount) > 0) ||
      (session.ownerCommission != null && Number(session.ownerCommission) > 0) ||
      (session.adminCommissionAmount != null && Number(session.adminCommissionAmount) > 0) ||
      (session.adminCommission != null && Number(session.adminCommission) > 0) ||
      (session.superAdminCommissionAmount != null &&
        Number(session.superAdminCommissionAmount) > 0) ||
      (session.superAdminCommission != null && Number(session.superAdminCommission) > 0) ||
      (session.landOwnerCommissionAmount != null && Number(session.landOwnerCommissionAmount) > 0) ||
      (session.gatewayFeeAmount != null && Number(session.gatewayFeeAmount) > 0) ||
      hasPositiveSnShare,
  );
  const useSnapshot = !options.forceRecalculate && isCompletedSession && hasSavedCommAmount;
  const savedOwnerComm = useSnapshot
    ? parseAmountField(
        sn?.ownerCommissionAmount ??
          sn?.ownerCommission ??
          session.ownerCommissionAmount ??
          session.ownerCommission ??
          session.OwnerCommissionAmount,
      )
    : null;
  const savedAdminComm = useSnapshot
    ? parseAmountField(
        sn?.adminCommissionAmount ??
          sn?.adminCommission ??
          session.adminCommissionAmount ??
          session.adminCommission ??
          session.AdminCommissionAmount,
      )
    : null;
  const savedSuperAdminComm = useSnapshot
    ? parseAmountField(
        sn?.superAdminCommissionAmount ??
          sn?.superAdminCommission ??
          session.superAdminCommissionAmount ??
          session.superAdminCommission ??
          session.SuperAdminCommissionAmount,
      )
    : null;
  const savedLandOwnerComm = useSnapshot
    ? parseAmountField(
        sn?.landOwnerCommissionAmount ??
          sn?.landOwnerCommission ??
          session.landOwnerCommissionAmount ??
          session.landOwnerCommission ??
          session.LandOwnerCommissionAmount,
      )
    : null;
  const savedGatewayFee = useSnapshot
    ? parseAmountField(
        sn?.gatewayFeeAmount ??
          sn?.gatewayFee ??
          session.gatewayFeeAmount ??
          session.gatewayFee ??
          session.GatewayFeeAmount,
      )
    : null;

  const rowSaRate =
    useSnapshot && session.superAdminCommissionRate != null
      ? Number(session.superAdminCommissionRate)
      : null;
  const effectiveSaRate =
    rowSaRate != null && !isNaN(rowSaRate) && rowSaRate > 0 ? rowSaRate : superAdminRate;

  const normalizeAssignedId = (val) => {
    if (val === undefined || val === null) return '';
    const s = String(val).trim();
    if (!s || ['null', 'none', 'undefined'].includes(s.toLowerCase())) return '';
    return s;
  };
  let hasAssignedAdmin = false;
  if (options.hasAssignedAdmin !== undefined) {
    hasAssignedAdmin = Boolean(options.hasAssignedAdmin);
  } else if (session.hasAssignedAdmin !== undefined && session.hasAssignedAdmin !== null) {
    hasAssignedAdmin = Boolean(session.hasAssignedAdmin);
  } else if (stOverride?.hasAssignedAdmin !== undefined && stOverride?.hasAssignedAdmin !== null) {
    hasAssignedAdmin = Boolean(stOverride.hasAssignedAdmin);
  } else {
    const resolvedAdminId =
      normalizeAssignedId(session.adminId) ||
      normalizeAssignedId(stOverride?.adminId) ||
      normalizeAssignedId(options.adminId);
    hasAssignedAdmin = Boolean(resolvedAdminId);
  }

  const rowAdminRate =
    !hasCustomComm && session.adminCommissionRate != null
      ? Number(session.adminCommissionRate)
      : null;
  const effectiveAdminRate = hasAssignedAdmin
    ? rowAdminRate != null && !isNaN(rowAdminRate) && rowAdminRate >= 0
      ? rowAdminRate
      : adminShareRate
    : 0.0;

  const hasAssignedLandowner = Boolean(
    options.hasAssignedLandowner !== undefined
      ? options.hasAssignedLandowner
      : stOverride?.landOwnerId || session.landOwnerId || options.landOwnerId,
  );

  const rowGwRate =
    !hasCustomComm && session.gatewayRate != null ? Number(session.gatewayRate) : null;
  const effectiveGwRate =
    rowGwRate != null && !isNaN(rowGwRate) && rowGwRate > 0 ? rowGwRate : gatewayRate;

  const rowOwnerRate =
    session.ownerCommissionRate != null ? Number(session.ownerCommissionRate) : null;
  const effectiveOwnerRate =
    rowOwnerRate != null && !isNaN(rowOwnerRate) && rowOwnerRate > 0 ? rowOwnerRate : ownerShareRate;

  const saCommissionType =
    options.superAdminCommissionType ??
    stOverride?.superAdminCommissionType ??
    session.superAdminCommissionType ??
    'PERCENTAGE';
  const effectiveSaPerKwhRate = Number(
    options.superAdminPerKwhRate ??
      stOverride?.superAdminPerKwhRate ??
      session.superAdminPerKwhRate ??
      0.0,
  );

  const adminCommissionType =
    options.adminCommissionType ??
    stOverride?.adminCommissionType ??
    session.adminCommissionType ??
    'PERCENTAGE';
  const effectiveAdminPerKwhRate = Number(
    options.adminPerKwhRate ?? stOverride?.adminPerKwhRate ?? session.adminPerKwhRate ?? 0.0,
  );

  const saBase = isValidSession
    ? saCommissionType === 'PER_KWH'
      ? units * effectiveSaPerKwhRate
      : energySubtotal * (effectiveSaRate / 100)
    : 0;
  const saGst = saBase * (commissionGstRate / 100);
  const saEnergyCut = saBase + saGst;

  const adminBase =
    isValidSession && hasAssignedAdmin
      ? adminCommissionType === 'PER_KWH'
        ? units * effectiveAdminPerKwhRate
        : energySubtotal * (effectiveAdminRate / 100)
      : 0;
  const adminGst = adminBase * (commissionGstRate / 100);
  const adminEnergyCut = adminBase + adminGst;

  const gwBase = isValidSession ? grandTotal * (effectiveGwRate / 100) : 0;
  const gwGst = gwBase * (commissionGstRate / 100);
  const gatewayTotal = savedGatewayFee != null ? savedGatewayFee : gwBase + gwGst;

  const sFeeGross = sessionFee * (1 + GST_RATE);
  const cFeeGross = convenienceFee * (1 + GST_RATE);
  const saFees = sFeeGross + cFeeGross;

  const saLandCut = ownershipModel === 'MODEL_A' ? landRentCut : 0;
  const loLandCut = ownershipModel === 'MODEL_C' ? landRentCut : 0;

  let superAdminTotal =
    savedSuperAdminComm != null
      ? savedSuperAdminComm
      : isValidSession
        ? saEnergyCut + saFees + saLandCut
        : 0;

  const adminTotal =
    savedAdminComm != null ? savedAdminComm : isValidSession ? adminEnergyCut : 0;

  const landOwnerTotal =
    savedLandOwnerComm != null ? savedLandOwnerComm : isValidSession ? loLandCut : 0;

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

  const divergenceInfo = verifyZeroDivergence({
    grandTotal,
    superAdminCommission: superAdminTotal,
    adminCommission,
    ownerCommission,
    landOwnerCommission: landOwnerTotal,
    gatewayFee: gatewayTotal,
  });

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
    timestamp: session.createdAt || session.startTime || new Date().toISOString(),
  };

  return {
    units,
    rate,
    energySubtotal,
    sessionFee,
    convenienceFee,
    totalFee,
    totalPrice,
    gst: gst18,
    gst18,
    grandTotal,
    govtRate: 0,
    govtCost: 0,
    govtEnergyCost: 0,
    netTariffMarginRate: rate,
    netEnergyMargin: energySubtotal,
    totalProfitMargin,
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
    isCompleted,
    isCancelled,
    status: isCancelled ? 'Cancelled' : isCompleted ? 'Completed' : 'Active',
  };
};

export const calculateCMSCommission = (unitsDelivered, rate = 5.0) => {
  const units = Math.max(0, unitsDelivered || 0);
  return Math.round(units * rate * 100) / 100;
};

export const calculateGSTSplit = (
  taxableAmount,
  supplierState = '',
  placeOfSupply = '',
  totalGstRate = 18.0,
) => {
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
      igstAmount: totalTax,
    };
  }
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
    igstAmount: 0,
  };
};

export function resolveCommissionAndFeeRates(params = {}) {
  const st = params.station;
  const tenant = params.tenant;

  let activeGstRate = params.activeGstRate ?? DEFAULT_COMMISSION_GST_RATE;
  if (tenant && tenant.commissionGstRate != null && !isNaN(Number(tenant.commissionGstRate))) {
    activeGstRate = Number(tenant.commissionGstRate);
  }

  let activeSuperAdminRate = params.baseSuperAdminRate ?? DEFAULT_SUPER_ADMIN_RATE;
  if (tenant) {
    if (
      tenant.superAdminCommissionRate != null &&
      !isNaN(Number(tenant.superAdminCommissionRate))
    ) {
      activeSuperAdminRate = Number(tenant.superAdminCommissionRate);
    } else if (tenant.commissionRate != null && !isNaN(Number(tenant.commissionRate))) {
      activeSuperAdminRate = Number(tenant.commissionRate);
    }
  }

  let activeAdminRate = params.baseAdminRate ?? DEFAULT_ADMIN_SHARE_RATE;
  if (tenant && tenant.adminCommissionRate != null && !isNaN(Number(tenant.adminCommissionRate))) {
    activeAdminRate = Number(tenant.adminCommissionRate);
  }

  let activeGatewayRate = params.baseGatewayRate ?? DEFAULT_PG_RATE;
  if (tenant) {
    if (tenant.gatewayCommissionRate != null && !isNaN(Number(tenant.gatewayCommissionRate))) {
      activeGatewayRate = Number(tenant.gatewayCommissionRate);
    } else if (tenant.paymentGatewayRate != null && !isNaN(Number(tenant.paymentGatewayRate))) {
      activeGatewayRate = Number(tenant.paymentGatewayRate);
    }
  }

  let activeOwnerRate = params.baseOwnerRate ?? DEFAULT_OWNER_SHARE_RATE;
  if (tenant && tenant.ownerShareRate != null && !isNaN(Number(tenant.ownerShareRate))) {
    activeOwnerRate = Number(tenant.ownerShareRate);
  }

  let superAdminCommissionType = tenant?.superAdminCommissionType || 'PERCENTAGE';
  let superAdminPerKwhRate =
    tenant?.superAdminPerKwhRate != null && !isNaN(Number(tenant.superAdminPerKwhRate))
      ? Number(tenant.superAdminPerKwhRate)
      : 0.0;
  let adminCommissionType = tenant?.adminCommissionType || 'PERCENTAGE';
  let adminPerKwhRate =
    tenant?.adminPerKwhRate != null && !isNaN(Number(tenant.adminPerKwhRate))
      ? Number(tenant.adminPerKwhRate)
      : 0.0;

  let activeSessionFee = params.baseSessionFee ?? DEFAULT_SESSION_FEE;
  let activeSessionFeeType = params.baseSessionFeeType ?? 'fixed';
  if (tenant) {
    if (tenant.sessionFee != null && !isNaN(Number(tenant.sessionFee))) {
      activeSessionFee = Number(tenant.sessionFee);
    }
    if (tenant.sessionFeeType) {
      activeSessionFeeType = tenant.sessionFeeType;
    }
  }

  let activeConvenienceFee = params.baseConvenienceFee ?? DEFAULT_CONVENIENCE_FEE;
  let activeConvenienceFeeType = params.baseConvenienceFeeType ?? 'fixed';
  if (tenant) {
    if (tenant.convenienceFee != null && !isNaN(Number(tenant.convenienceFee))) {
      activeConvenienceFee = Number(tenant.convenienceFee);
    }
    if (tenant.convenienceFeeType) {
      activeConvenienceFeeType = tenant.convenienceFeeType;
    }
  }

  if (st) {
    if (
      st.hasCustomSessionFee &&
      st.customSessionFee != null &&
      !isNaN(Number(st.customSessionFee))
    ) {
      activeSessionFee = Number(st.customSessionFee);
      if (st.customSessionFeeType) {
        activeSessionFeeType = st.customSessionFeeType;
      }
    } else if (st.sessionFee != null && !isNaN(Number(st.sessionFee))) {
      activeSessionFee = Number(st.sessionFee);
    }

    if (
      st.hasCustomConvenienceFee &&
      st.customConvenienceFee != null &&
      !isNaN(Number(st.customConvenienceFee))
    ) {
      activeConvenienceFee = Number(st.customConvenienceFee);
      if (st.customConvenienceFeeType) {
        activeConvenienceFeeType = st.customConvenienceFeeType;
      }
    } else if (st.convenienceFee != null && !isNaN(Number(st.convenienceFee))) {
      activeConvenienceFee = Number(st.convenienceFee);
    }

    const hasCustomComm = Boolean(st.isCustom || st.hasCustomCommission);
    if (hasCustomComm) {
      if (st.customSuperAdminRate != null && !isNaN(Number(st.customSuperAdminRate))) {
        activeSuperAdminRate = Number(st.customSuperAdminRate);
      }
      if (st.customAdminRate != null && !isNaN(Number(st.customAdminRate))) {
        activeAdminRate = Number(st.customAdminRate);
      } else if (
        st.platformCommission != null &&
        !isNaN(Number(st.platformCommission)) &&
        Number(st.platformCommission) !== 12.0
      ) {
        activeAdminRate = Number(st.platformCommission);
      }
      if (st.customGatewayRate != null && !isNaN(Number(st.customGatewayRate))) {
        activeGatewayRate = Number(st.customGatewayRate);
      }
      if (st.superAdminCommissionType) {
        superAdminCommissionType = String(st.superAdminCommissionType);
      }
      if (st.superAdminPerKwhRate != null && !isNaN(Number(st.superAdminPerKwhRate))) {
        superAdminPerKwhRate = Number(st.superAdminPerKwhRate);
      }
      if (st.adminCommissionType) {
        adminCommissionType = String(st.adminCommissionType);
      }
      if (st.adminPerKwhRate != null && !isNaN(Number(st.adminPerKwhRate))) {
        adminPerKwhRate = Number(st.adminPerKwhRate);
      }
      const saEff = activeSuperAdminRate * (1 + activeGstRate / 100);
      const hasAssignedAdmin = Boolean(
        params.creditedAdminId &&
          String(params.creditedAdminId).trim() !== '' &&
          String(params.creditedAdminId).trim() !== 'null',
      );
      const admEff = (hasAssignedAdmin ? activeAdminRate : 0) * (1 + activeGstRate / 100);
      const gwEff = activeGatewayRate * (1 + activeGstRate / 100);
      activeOwnerRate = Math.max(0, 100 - (saEff + admEff + gwEff));
    } else {
      if (st.stationOwnerShare != null && !isNaN(Number(st.stationOwnerShare))) {
        activeOwnerRate = Number(st.stationOwnerShare);
      }
      if (
        st.platformCommission != null &&
        !isNaN(Number(st.platformCommission)) &&
        Number(st.platformCommission) !== 12.0
      ) {
        activeAdminRate = Number(st.platformCommission);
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
