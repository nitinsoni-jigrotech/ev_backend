import { BaseRepository } from '../BaseRepository.js';
import { Op, query, queryAll, queryOne } from '../../db/index.js';

export async function provisionOcppCoreForApprovedCharger({
  chargerId,
  connectorType = 'CCS2',
  numGuns = 2,
  tenantId = 1,
  powerKw = 60,
  logger = console,
  queryFn = query,
  tx = null,
}) {
  const ocppConnName = String(chargerId || '').trim();
  if (!ocppConnName) return { success: false, reason: 'missing chargerId' };

  const guns = Math.max(Number(numGuns) || 1, 1);
  const tenantIdVal = Number(tenantId) || 1;
  const maxPowerWatts = Math.round((Number(powerKw) || 60) * 1000);
  const runSql = (sql, params) => queryFn(sql, params, tx);

  const attemptProvision = async () => {
    const csRes = await runSql(
      `INSERT INTO "ChargingStations" ("ocppConnectionName", "isOnline", "protocol", "tenantId", "createdAt", "updatedAt")
       VALUES ($1, true, 'ocpp1.6', $2, NOW(), NOW())
       ON CONFLICT ("ocppConnectionName", "tenantId") DO UPDATE SET "isOnline" = true, "updatedAt" = NOW()
       RETURNING id`,
      [ocppConnName, tenantIdVal],
    );
    let csId = csRes?.rows?.[0]?.id ?? csRes?.rows?.[0]?.databaseId ?? null;
    if (!csId) {
      const existingCs = await runSql(
        `SELECT id FROM "ChargingStations" WHERE "ocppConnectionName" = $1 AND "tenantId" = $2 LIMIT 1`,
        [ocppConnName, tenantIdVal],
      );
      csId = existingCs?.rows?.[0]?.id ?? existingCs?.rows?.[0]?.databaseId ?? null;
    }

    for (let g = 1; g <= guns; g++) {
      const evseRes = await runSql(
        `INSERT INTO "Evses" ("tenantId", "stationId", "ocppConnectionName", "evseId", "evseTypeId", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
         ON CONFLICT ("stationId", "evseTypeId") DO UPDATE SET "ocppConnectionName" = EXCLUDED."ocppConnectionName", "updatedAt" = NOW()
         RETURNING id`,
        [tenantIdVal, csId, ocppConnName, String(g), g],
      );
      let evsePk = evseRes?.rows?.[0]?.id ?? evseRes?.rows?.[0]?.databaseId ?? null;
      if (!evsePk && csId) {
        const existingEvse = await runSql(
          `SELECT id FROM "Evses" WHERE "stationId" = $1 AND "evseTypeId" = $2 LIMIT 1`,
          [csId, g],
        );
        evsePk = existingEvse?.rows?.[0]?.id ?? existingEvse?.rows?.[0]?.databaseId ?? null;
      }

      await runSql(
        `INSERT INTO "Connectors" ("tenantId", "stationId", "ocppConnectionName", "connectorId", "evseId", "evseTypeConnectorId", "type", "format", "status", "maximumPowerWatts", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'Cable', 'Available', $8, NOW(), NOW())
         ON CONFLICT ("stationId", "connectorId") DO UPDATE SET "evseId" = COALESCE("Connectors"."evseId", EXCLUDED."evseId"), "ocppConnectionName" = EXCLUDED."ocppConnectionName", "updatedAt" = NOW()`,
        [tenantIdVal, csId, ocppConnName, g, evsePk || null, g, connectorType || 'CCS2', maxPowerWatts],
      );
    }

    return { success: true, chargingStationId: csId, guns };
  };

  try {
    return await attemptProvision();
  } catch (err) {
    logger.error?.(`[OCPP Provisioning] Failed for charger ${ocppConnName}; retrying once:`, err?.message || err);
    try {
      return await attemptProvision();
    } catch (retryErr) {
      logger.error?.(`[OCPP Provisioning] Retry failed for charger ${ocppConnName}:`, retryErr?.message || retryErr);
      return { success: false, error: retryErr?.message || String(retryErr) };
    }
  }
}

const NON_DELETED_USER = {
  [Op.or]: [
    { status: { [Op.notIn]: ['Deleted', 'deleted', 'DELETED'] } },
    { status: null },
  ],
};

const NON_DELETED_STANDARD = {
  [Op.or]: [{ status: { [Op.ne]: 'Deleted' } }, { status: null }],
};

class ApprovalRequestRepository extends BaseRepository {
  constructor(models, logger = console) {
    super({ tableName: 'ApprovalRequests', primaryKey: 'id', hasTenantId: false, logger });
    this._models = models;
  }

  async updateByPk(id, data, options = {}) {
    const updated = await super.updateByPk(id, data, options);
    if (updated && updated.type === 'NEW_CHARGER' && updated.details) {
      await this._handleNewChargerApproval(updated, options.transaction || null);
    }
    return updated;
  }

  async _handleNewChargerApproval(instance, tx) {
    try {
      const payload = instance.details;
      const newStatus = instance.status
        ? instance.status.charAt(0).toUpperCase() + instance.status.slice(1).toLowerCase()
        : 'Pending';

      if (newStatus === 'Approved') {
        const newChargerId =
          payload.serialNumber || payload.chargerId || `CHG-${Math.floor(1000 + Math.random() * 9000)}`;
        const targetStationId = payload.stationId || '1';

        try {
          await this._models.Charger.create(
            {
              id: newChargerId,
              ocppId: newChargerId,
              stationId: targetStationId,
              manufacturer: payload.manufacturer || 'Delta Electronics',
              model: payload.modelName || 'DC Fast Charger',
              serialNumber: payload.serialNumber || newChargerId,
              connectorType: payload.connectorType || 'CCS2',
              power: payload.capacity ? parseFloat(payload.capacity) : 60,
              status: 'Online',
              installationDate: payload.installationDate || new Date().toISOString(),
            },
            { transaction: tx },
          );
        } catch (chgErr) {
          this.logger.error?.(`[NEW_CHARGER Approval] Failed to create Charger ${newChargerId}:`, chgErr?.message || chgErr);
        }

        const numGuns = Number(payload.numGuns || payload.numberOfGuns || 2);
        await provisionOcppCoreForApprovedCharger({
          chargerId: newChargerId,
          connectorType: payload.connectorType || 'CCS2',
          numGuns,
          powerKw: payload.capacity ? parseFloat(payload.capacity) : 60,
          logger: this.logger,
          tx,
        });
      }

      if (payload.requestId) {
        try {
          await this._models.StationOwnerChargerRequest.updateByPk(
            payload.requestId,
            { status: newStatus },
            { transaction: tx },
          );
        } catch (reqErr) {
          this.logger.error?.(
            `[NEW_CHARGER Approval] Failed to update StationOwnerChargerRequest ${payload.requestId}:`,
            reqErr?.message || reqErr,
          );
        }
      }
    } catch (err) {
      this.logger.error?.('Error in ApprovalRequest NEW_CHARGER hook:', err?.message || err);
    }
  }
}

const USER_COLUMNS = [
  'id', 'name', 'email', 'mobile', 'altPhone', 'phone', 'password', 'role', 'avatar', 'fcmToken',
  'status', 'walletBalance', 'address', 'city', 'state', 'department', 'defaultRentBasis',
  'defaultRentAmount', 'defaultRentCollectionRole', 'businessName', 'vehicles', 'tenantId',
  'is2FAEnabled', 'loginAlerts', 'sessionTimeout', 'otp', 'otpExpiresAt', 'accountType',
  'countryCode', 'referralCode', 'latitude', 'longitude', 'mpin', 'biometricEnabled',
  'isMobileVerified', 'isEmailVerified', 'permissionsMatrix', 'company', 'gstin', 'pan',
  'accountHolder', 'bankName', 'accountNumber', 'ifsc', 'bookingEvents', 'chargingEvents',
  'settlementUpdates', 'chargerFaults', 'customerReviews', 'lastLogin', 'passwordUpdatedAt',
  'currentSessionId', 'createdBy', 'assignedAdminId', 'panCard', 'aadhaarCard', 'addressProof',
  'photo', 'identityProof', 'gstCertificate', 'incorporationCertificate', 'tradeLicense',
  'cancelledCheque', 'contacts', 'agreementAccepted', 'businessType', 'cinNumber', 'industryType',
  'pincode', 'accountName', 'micrCode', 'upiId', 'branchName', 'remarks',
  'createdAt', 'updatedAt',
];

const STATION_COLUMNS = [
  'id', 'name', 'ownerId', 'address', 'city', 'state', 'pincode', 'lat', 'lng', 'status',
  'facilities', 'rating', 'reviewCount', 'pricePerUnit', 'currency', 'connectorTypes', 'maxPower',
  'image', 'isFastCharging', 'totalChargers', 'uptime', 'revenue', 'rejectionReason',
  'changeRequestNote', 'sector', 'contactNumber', 'priceDC', 'priceAC', 'parkingFeePerHour',
  'sessionFee', 'convenienceFee', 'gstPercent', 'platformCommission', 'hasCustomCommission',
  'customSuperAdminRate', 'customAdminRate', 'customGatewayRate', 'superAdminCommissionType',
  'superAdminPerKwhRate', 'adminCommissionType', 'adminPerKwhRate', 'stationOwnerShare',
  'sessionFeeType', 'convenienceFeeType', 'hasCustomSessionFee', 'customSessionFee',
  'customSessionFeeType', 'customSessionFeeBeneficiary', 'hasCustomConvenienceFee',
  'customConvenienceFee', 'customConvenienceFeeType', 'customConvenienceFeeBeneficiary',
  'isOpen', 'openTime', 'closeTime', 'totalSlots', 'availableSlots', 'tenantId', 'adminId',
  'tariffPlanId', 'stationOwnerType', 'landOwnerType', 'landOwnerId', 'ownershipModel',
  'agreementReference', 'sacCode', 'cmsCommissionRate', 'landRentAmount', 'landRentBasis',
  'landRentCollectionRole', 'createdAt', 'updatedAt',
];

const CHARGER_COLUMNS = [
  'id', 'stationId', 'ocppId', 'type', 'connectorType', 'name', 'status', 'uptime', 'power',
  'pricePerUnit', 'totalSlots', 'availableSlots', 'powerLabel', 'tenantId', 'image',
  'manufacturer', 'model', 'serialNumber', 'installationDate', 'description', 'outputType',
  'connectorStandard', 'ipRating', 'ikRating', 'minTemp', 'maxTemp', 'efficiency', 'coolingType',
  'noiseLevel', 'additionalFeatures', 'inputVoltage', 'frequency', 'phaseType', 'powerFactor',
  'powerEfficiency', 'baySpot', 'address', 'floorLevel', 'pricingModel', 'currency', 'idleFee',
  'gracePeriod', 'timeBasedPricing', 'taxType', 'taxValue', 'latitude', 'longitude',
  'numberOfConnectors', 'connectors', 'createdAt', 'updatedAt',
];

export function createAppModels(logger = console) {
  const models = {
    User: new BaseRepository({
      tableName: 'Users',
      primaryKey: 'id',
      hasTenantId: false,
      softDeleteWhere: NON_DELETED_USER,
      defaultColumns: USER_COLUMNS,
      logger,
    }),
    Station: new BaseRepository({
      tableName: 'Stations',
      primaryKey: 'id',
      hasTenantId: false,
      softDeleteWhere: NON_DELETED_STANDARD,
      defaultColumns: STATION_COLUMNS,
      logger,
    }),
    StationExpense: new BaseRepository({ tableName: 'StationExpenses', primaryKey: 'id', hasTenantId: false, logger }),
    StationSetting: new BaseRepository({ tableName: 'StationSettings', primaryKey: 'id', hasTenantId: false, logger }),
    Charger: new BaseRepository({
      tableName: 'Chargers',
      primaryKey: 'id',
      hasTenantId: false,
      softDeleteWhere: NON_DELETED_STANDARD,
      defaultColumns: CHARGER_COLUMNS,
      logger,
    }),
    ChargerType: new BaseRepository({
      tableName: 'ChargerTypes',
      primaryKey: 'id',
      hasTenantId: false,
      softDeleteWhere: NON_DELETED_STANDARD,
      logger,
    }),
    ConnectorType: new BaseRepository({
      tableName: 'ConnectorTypes',
      primaryKey: 'id',
      hasTenantId: false,
      softDeleteWhere: NON_DELETED_STANDARD,
      logger,
    }),
    Booking: new BaseRepository({ tableName: 'Bookings', primaryKey: 'id', hasTenantId: false, logger }),
    Payment: new BaseRepository({ tableName: 'Payments', primaryKey: 'id', hasTenantId: false, logger }),
    PaymentGatewayConfig: new BaseRepository({ tableName: 'PaymentGatewayConfigs', primaryKey: 'id', hasTenantId: false, logger }),
    WalletTopUp: new BaseRepository({ tableName: 'WalletTopUps', primaryKey: 'id', hasTenantId: false, logger }),
    WalletTransaction: new BaseRepository({ tableName: 'WalletTransactions', primaryKey: 'id', hasTenantId: false, logger }),
    SavedCard: new BaseRepository({ tableName: 'SavedCards', primaryKey: 'id', hasTenantId: false, logger }),
    Invoice: new BaseRepository({ tableName: 'Invoices', primaryKey: 'id', hasTenantId: false, logger }),
    Settlement: new BaseRepository({ tableName: 'Settlements', primaryKey: 'id', hasTenantId: false, logger }),
    Refund: new BaseRepository({ tableName: 'Refunds', primaryKey: 'id', hasTenantId: false, logger }),
    Offer: new BaseRepository({ tableName: 'Offers', primaryKey: 'id', hasTenantId: false, logger }),
    OfferCategory: new BaseRepository({ tableName: 'OfferCategories', primaryKey: 'id', hasTenantId: false, logger }),
    CommissionRule: new BaseRepository({ tableName: 'CommissionRules', primaryKey: 'id', hasTenantId: false, logger }),
    SupportTicket: new BaseRepository({
      tableName: 'SupportTickets',
      primaryKey: 'id',
      hasTenantId: false,
      softDeleteWhere: NON_DELETED_STANDARD,
      logger,
    }),
    SupportCategory: new BaseRepository({ tableName: 'SupportCategories', primaryKey: 'id', hasTenantId: false, logger }),
    DocumentType: new BaseRepository({ tableName: 'DocumentTypes', primaryKey: 'id', hasTenantId: false, logger }),
    Notification: new BaseRepository({ tableName: 'Notifications', primaryKey: 'id', hasTenantId: false, logger }),
    EvNotification: new BaseRepository({ tableName: 'EvNotifications', primaryKey: 'id', hasTenantId: false, logger }),
    NotificationTemplate: new BaseRepository({ tableName: 'NotificationTemplates', primaryKey: 'id', hasTenantId: false, logger }),
    Vehicle: new BaseRepository({ tableName: 'Vehicles', primaryKey: 'id', hasTenantId: false, logger }),
    VehicleBrand: new BaseRepository({ tableName: 'VehicleBrands', primaryKey: 'id', hasTenantId: false, logger }),
    VehicleModel: new BaseRepository({ tableName: 'VehicleModels', primaryKey: 'id', hasTenantId: false, logger }),
    Rating: new BaseRepository({ tableName: 'Ratings', primaryKey: 'id', hasTenantId: false, logger }),
    Favourite: new BaseRepository({ tableName: 'Favourites', primaryKey: 'id', hasTenantId: false, logger }),
    CrmOnboardingRequest: new BaseRepository({ tableName: 'CrmOnboardingRequests', primaryKey: 'id', hasTenantId: false, logger }),
    ActivityLog: new BaseRepository({ tableName: 'ActivityLogs', primaryKey: 'id', hasTenantId: false, logger }),
    OtpVerification: new BaseRepository({ tableName: 'OtpVerifications', primaryKey: 'id', hasTenantId: false, logger }),
    AppVersionConfig: new BaseRepository({ tableName: 'AppVersionConfigs', primaryKey: 'id', hasTenantId: false, logger }),
    GovernmentEnergyRate: new BaseRepository({ tableName: 'GovernmentEnergyRates', primaryKey: 'id', hasTenantId: false, logger }),
    LocationMaster: new BaseRepository({ tableName: 'LocationMasters', primaryKey: 'id', hasTenantId: false, logger }),
    Role: new BaseRepository({ tableName: 'Roles', primaryKey: 'id', hasTenantId: false, logger }),
    RoleConfig: new BaseRepository({ tableName: 'RoleConfigs', primaryKey: 'roleName', hasTenantId: false, logger }),
    AccountDeleteRequest: new BaseRepository({ tableName: 'AccountDeleteRequests', primaryKey: 'id', hasTenantId: false, logger }),
    OrphanedTelemetry: new BaseRepository({ tableName: 'orphaned_telemetry', primaryKey: 'id', hasTenantId: false, logger }),
    WebsiteBlog: new BaseRepository({ tableName: 'WebsiteBlogs', primaryKey: 'id', hasTenantId: false, logger }),
    WebsiteContactInfo: new BaseRepository({ tableName: 'WebsiteContactInfo', primaryKey: 'id', hasTenantId: false, logger }),
    WebsitePartnerRequest: new BaseRepository({ tableName: 'WebsitePartnerRequests', primaryKey: 'id', hasTenantId: false, logger }),
    WebsiteQuery: new BaseRepository({ tableName: 'WebsiteQueries', primaryKey: 'id', hasTenantId: false, logger }),
    LoginSession: new BaseRepository({ tableName: 'LoginSessions', primaryKey: 'id', hasTenantId: false, logger }),

    // OCPP models also referenced by Jakhar/StationOwner/Technician flows
    Evse: new BaseRepository({ tableName: 'Evses', primaryKey: 'id', hasTenantId: true, resolveStationId: true, logger }),
    Connector: new BaseRepository({ tableName: 'Connectors', primaryKey: 'id', hasTenantId: true, resolveStationId: true, logger }),
    ChargingStation: new BaseRepository({ tableName: 'ChargingStations', primaryKey: 'id', hasTenantId: true, logger }),
    Location: new BaseRepository({ tableName: 'Locations', primaryKey: 'id', hasTenantId: true, logger }),
    Tenant: new BaseRepository({ tableName: 'Tenants', primaryKey: 'id', hasTenantId: false, logger }),
    TenantPartner: new BaseRepository({ tableName: 'TenantPartners', primaryKey: 'id', hasTenantId: true, logger }),
    Transaction: new BaseRepository({ tableName: 'Transactions', primaryKey: 'id', hasTenantId: true, resolveStationId: true, logger }),
    OCPPMessage: new BaseRepository({ tableName: 'OCPPMessages', primaryKey: 'id', hasTenantId: true, resolveStationId: true, logger }),

    // Technician tables
    TechnicianFault: new BaseRepository({ tableName: 'TechnicianFaults', primaryKey: 'id', hasTenantId: false, hasTimestamps: false, logger }),
    TechnicianInspectionChecklist: new BaseRepository({ tableName: 'TechnicianInspectionChecklists', primaryKey: 'id', hasTenantId: false, hasTimestamps: false, logger }),
    TechnicianInventoryPart: new BaseRepository({ tableName: 'TechnicianInventoryParts', primaryKey: 'id', hasTenantId: false, hasTimestamps: false, logger }),
    TechnicianInventoryRequest: new BaseRepository({ tableName: 'TechnicianInventoryRequests', primaryKey: 'id', hasTenantId: false, hasTimestamps: false, logger }),
    TechnicianInventoryUsage: new BaseRepository({ tableName: 'TechnicianInventoryUsages', primaryKey: 'id', hasTenantId: false, hasTimestamps: false, logger }),
    TechnicianServiceReport: new BaseRepository({ tableName: 'TechnicianServiceReports', primaryKey: 'id', hasTenantId: false, hasTimestamps: false, logger }),

    // Station Owner tables
    StationOwnerChargerRequest: new BaseRepository({ tableName: 'StationOwnerChargerRequests', primaryKey: 'id', hasTenantId: false, logger }),
    StationOwnerMaintenanceRequest: new BaseRepository({ tableName: 'StationOwnerMaintenanceRequests', primaryKey: 'id', hasTenantId: false, logger }),
    StationOwnerRequest: new BaseRepository({ tableName: 'StationOwnerRequests', primaryKey: 'id', hasTenantId: false, logger }),

    // Auth V1 tables
    AuthIdentity: new BaseRepository({ tableName: 'AuthIdentities', primaryKey: 'id', hasTenantId: false, logger }),
    AuthChallenge: new BaseRepository({ tableName: 'AuthChallenges', primaryKey: 'id', hasTenantId: false, hasTimestamps: false, logger }),
    AuthSession: new BaseRepository({ tableName: 'AuthSessions', primaryKey: 'id', hasTenantId: false, hasTimestamps: false, logger }),
    AuthRefreshToken: new BaseRepository({ tableName: 'AuthRefreshTokens', primaryKey: 'id', hasTenantId: false, hasTimestamps: false, logger }),
    AuthSetupToken: new BaseRepository({ tableName: 'AuthSetupTokens', primaryKey: 'id', hasTenantId: false, hasTimestamps: false, logger }),
    AuthIdempotencyRecord: new BaseRepository({ tableName: 'AuthIdempotencyRecords', primaryKey: 'id', hasTenantId: false, hasTimestamps: false, logger }),
    AuthAuditEvent: new BaseRepository({ tableName: 'AuthAuditEvents', primaryKey: 'id', hasTenantId: false, hasTimestamps: false, logger }),
    AuthMpinCredential: new BaseRepository({ tableName: 'AuthMpinCredentials', primaryKey: 'userId', hasTenantId: false, hasTimestamps: false, logger }),
  };

  models.ApprovalRequest = new ApprovalRequestRepository(models, logger);
  return models;
}

export const createJakharModels = createAppModels;

export async function runRawQuery(sql, params = [], client = null) {
  return queryAll(sql, params, client);
}
