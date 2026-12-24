import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { getBrandConfig, OCPP_CallAction, OCPPVersion } from '../../common/config/index.js';
import { Op, query, queryAll } from '../../common/db/index.js';
import { createAppModels, RepositoryStore } from '../../common/models/index.js';
import { CacheNamespace, MemoryCache } from '../../common/integrations/cache.js';
import { setAuditDiff } from '../../common/utils/logger.js';
import { createIdentifier } from '../../ocpp/base.js';
import { sendPushNotification } from '../../common/integrations/firebase.js';
import {
  calculateSessionMetrics,
  getChargingStationsMap,
  invalidateChargingStationsMapCache,
  isChargerActuallyOnline,
} from '../../ev-app/stations/EvStationService.js';

export const DEFAULT_STATION_IMAGE = 'https://images.unsplash.com/photo-1593941707882-a5bba14938c7?auto=format&fit=crop&w=600&q=80';

export class AdminStationsChargersService {
  constructor(deps = {}) {
    this.logger = deps.logger || console;
    this.models = deps.models || createAppModels(this.logger);
    this.repos = deps.repos || new RepositoryStore(this.logger);
    this.scopeService = deps.scopeService;
    this.cache = deps.cache || new MemoryCache();
    this.ocppSendCall = deps.ocppSendCall || (
      deps.ocppModules?.configuration?.sendCall
        ? (...args) => deps.ocppModules.configuration.sendCall(...args)
        : null
    );
    this.liveSessionEmitter = deps.liveSessionEmitter || null;
    this.sendPushNotificationFn = deps.sendPushNotification || sendPushNotification;
    const brand = getBrandConfig();
    this.systemConfigState = {
      platformName: brand.brandName,
      logoUrl: brand.portalLogoUrl,
      currency: 'INR (₹)',
      timeZone: 'Asia/Kolkata (IST)',
      defaultLanguage: 'English (IN)',
      supportEmail: brand.portalSupportEmail,
      otpLength: '6',
      otpExpiry: '60',
      sessionTimeout: '30',
      passwordMinLength: '10',
    };
    this.superadminSystemConfigState = {
      pricing: { margin: 10, baseFee: 5 },
      notifications: { emailEnabled: true, smsEnabled: false },
      platform: { maintenanceMode: false, version: '1.0.0' },
    };
  }

  async _getScope(req) {
    return this.scopeService ? this.scopeService.getAdminScopeIds(req) : null;
  }

  _getFullUrl(req, pathStr) {
    if (!pathStr) return null;
    if (String(pathStr).startsWith('http://') || String(pathStr).startsWith('https://') || String(pathStr).startsWith('data:')) {
      return pathStr;
    }
    let cleanPath = String(pathStr).replace(/\\/g, '/');
    if (cleanPath.startsWith('/')) cleanPath = cleanPath.substring(1);
    let baseUrl = process.env.BACKEND_URL;
    if (!baseUrl) {
      const protocol = req?.headers?.['x-forwarded-proto'] || 'http';
      const host = req?.headers?.host || 'localhost:8080';
      baseUrl = `${protocol}://${host}/`;
    }
    if (!baseUrl.endsWith('/')) baseUrl += '/';
    return baseUrl + cleanPath;
  }

  // ---- GOVERNMENT ENERGY RATES ----

  async getGovernmentRates() {
    await query(
      `ALTER TABLE "GovernmentEnergyRates" ADD COLUMN IF NOT EXISTS "state" VARCHAR(255);
       ALTER TABLE "GovernmentEnergyRates" ADD COLUMN IF NOT EXISTS "city" VARCHAR(255);`
    ).catch(() => {});
    return this.models.GovernmentEnergyRate.findAll({ order: [['createdAt', 'DESC']] });
  }

  async createGovernmentRate(body = {}) {
    const { GovernmentEnergyRate } = this.models;
    await query(
      `ALTER TABLE "GovernmentEnergyRates" ADD COLUMN IF NOT EXISTS "state" VARCHAR(255);
       ALTER TABLE "GovernmentEnergyRates" ADD COLUMN IF NOT EXISTS "city" VARCHAR(255);`
    ).catch(() => {});
    if (body.status === 'Active') {
      await GovernmentEnergyRate.updateAll({ status: 'Inactive' }, { status: 'Active' });
    }
    return GovernmentEnergyRate.create({
      id: body.id || crypto.randomUUID(),
      name: body.name || (body.city ? `${body.state} - ${body.city}` : body.state) || 'Government Rate',
      state: body.state || null,
      city: body.city || null,
      ratePerKwh: Number(body.ratePerKwh) || 0,
      status: body.status || 'Active',
    });
  }

  async updateGovernmentRate(id, body = {}) {
    const { GovernmentEnergyRate } = this.models;
    const rate = await GovernmentEnergyRate.findByPk(id);
    if (!rate) {
      const err = new Error('Not found');
      err.statusCode = 404;
      throw err;
    }
    if (body.status === 'Active' && rate.status !== 'Active') {
      await GovernmentEnergyRate.updateAll({ status: 'Inactive' }, { status: 'Active' });
    }
    const patch = {};
    if (body.name !== undefined) patch.name = body.name;
    if (body.state !== undefined) patch.state = body.state;
    if (body.city !== undefined) patch.city = body.city;
    if (body.ratePerKwh !== undefined) patch.ratePerKwh = Number(body.ratePerKwh);
    if (body.status !== undefined) patch.status = body.status;
    return GovernmentEnergyRate.updateByPk(id, patch);
  }

  async deleteGovernmentRate(id) {
    await this.models.GovernmentEnergyRate.deleteAll({ id });
    return { success: true };
  }

  // ---- SYSTEM CONFIG & APP VERSION ----

  getSystemConfig() {
    return this.systemConfigState;
  }

  updateSystemConfig(body = {}) {
    if (body) this.systemConfigState = { ...this.systemConfigState, ...body };
    return { success: true, ...this.systemConfigState };
  }

  async getAppVersionConfig() {
    const { AppVersionConfig } = this.models;
    let config = await AppVersionConfig.findByPk('default');
    if (!config) {
      config = await AppVersionConfig.create({
        id: 'default',
        androidMinVersion: '1.0.3',
        androidLatestVersion: '1.0.3',
        androidLatestBuild: 0,
        androidMaintenanceMode: false,
        iosMinVersion: '1.0.3',
        iosLatestVersion: '1.0.3',
        iosLatestBuild: 0,
        iosMaintenanceMode: false,
        isForceUpdate: false,
        playStoreUrl: getBrandConfig().playStoreUrl,
        appStoreUrl: getBrandConfig().appStoreUrl,
        updateMessage: 'Please update your app to the latest version to continue.',
        releaseNotes: 'Performance improvements and bug fixes.',
      });
    }
    return {
      success: true,
      statusCode: 200,
      message: 'App version config fetched successfully',
      data: config,
      resultData: config,
    };
  }

  async updateAppVersionConfig(body = {}) {
    const { AppVersionConfig } = this.models;
    let config = await AppVersionConfig.findByPk('default');
    if (!config) {
      config = await AppVersionConfig.create({
        id: 'default',
        androidMinVersion: body.androidMinVersion || '1.0.3',
        androidLatestVersion: body.androidLatestVersion || body.androidMinVersion || '1.0.3',
        androidLatestBuild: Number.isFinite(Number(body.androidLatestBuild)) ? Number(body.androidLatestBuild) : 0,
        androidForceMessage: body.androidForceMessage || null,
        androidSoftMessage: body.androidSoftMessage || null,
        androidMaintenanceMode: typeof body.androidMaintenanceMode === 'boolean' ? body.androidMaintenanceMode : false,
        iosMinVersion: body.iosMinVersion || '1.0.3',
        iosLatestVersion: body.iosLatestVersion || body.iosMinVersion || '1.0.3',
        iosLatestBuild: Number.isFinite(Number(body.iosLatestBuild)) ? Number(body.iosLatestBuild) : 0,
        iosForceMessage: body.iosForceMessage || null,
        iosSoftMessage: body.iosSoftMessage || null,
        iosMaintenanceMode: typeof body.iosMaintenanceMode === 'boolean' ? body.iosMaintenanceMode : false,
        isForceUpdate: typeof body.isForceUpdate === 'boolean' ? body.isForceUpdate : false,
        playStoreUrl: body.playStoreUrl || getBrandConfig().playStoreUrl,
        appStoreUrl: body.appStoreUrl || getBrandConfig().appStoreUrl,
        updateMessage: body.updateMessage || 'Please update your app to the latest version to continue.',
        releaseNotes: body.releaseNotes || null,
      });
    } else {
      const updates = {};
      if (body.androidMinVersion !== undefined) updates.androidMinVersion = String(body.androidMinVersion).trim();
      if (body.androidLatestVersion !== undefined) updates.androidLatestVersion = String(body.androidLatestVersion).trim();
      if (body.androidLatestBuild !== undefined) updates.androidLatestBuild = Number(body.androidLatestBuild) || 0;
      if (body.androidForceMessage !== undefined) updates.androidForceMessage = body.androidForceMessage;
      if (body.androidSoftMessage !== undefined) updates.androidSoftMessage = body.androidSoftMessage;
      if (body.androidMaintenanceMode !== undefined) updates.androidMaintenanceMode = Boolean(body.androidMaintenanceMode);
      if (body.iosMinVersion !== undefined) updates.iosMinVersion = String(body.iosMinVersion).trim();
      if (body.iosLatestVersion !== undefined) updates.iosLatestVersion = String(body.iosLatestVersion).trim();
      if (body.iosLatestBuild !== undefined) updates.iosLatestBuild = Number(body.iosLatestBuild) || 0;
      if (body.iosForceMessage !== undefined) updates.iosForceMessage = body.iosForceMessage;
      if (body.iosSoftMessage !== undefined) updates.iosSoftMessage = body.iosSoftMessage;
      if (body.iosMaintenanceMode !== undefined) updates.iosMaintenanceMode = Boolean(body.iosMaintenanceMode);
      if (body.isForceUpdate !== undefined) updates.isForceUpdate = Boolean(body.isForceUpdate);
      if (body.playStoreUrl !== undefined) updates.playStoreUrl = String(body.playStoreUrl).trim();
      if (body.appStoreUrl !== undefined) updates.appStoreUrl = String(body.appStoreUrl).trim();
      if (body.updateMessage !== undefined) updates.updateMessage = String(body.updateMessage).trim();
      if (body.releaseNotes !== undefined) updates.releaseNotes = body.releaseNotes;
      config = await AppVersionConfig.updateByPk('default', updates);
    }

    return {
      success: true,
      statusCode: 200,
      message: 'App version configuration updated successfully',
      data: config,
      resultData: config,
    };
  }

  // ---- STATIONS ----

  async getStations(req) {
    const { Station, Charger, User } = this.models;
    const status = req?.query?.status;
    const scope = await this._getScope(req);

    let where = {};
    if (status) {
      where = status === 'pending' ? { status: { [Op.in]: ['pending', 'Changes Requested'] } } : { status };
    }
    if (scope) {
      const orConditions = [];
      if (scope.ownerIds?.length > 0) orConditions.push({ ownerId: { [Op.in]: scope.ownerIds } });
      if (scope.stationIds?.length > 0) orConditions.push({ id: { [Op.in]: scope.stationIds } });
      if (scope.adminId) orConditions.push({ adminId: scope.adminId });
      where = orConditions.length > 0 ? { ...where, [Op.or]: orConditions } : { ...where, id: '__none__' };
    }

    const [stations, chargers, owners] = await Promise.all([
      Station.findAll({ where, order: [['createdAt', 'DESC']] }).catch(() => []),
      Charger.findAll({ order: [['createdAt', 'DESC']] }).catch(() => []),
      User.findAll({ order: [['createdAt', 'DESC']] }).catch(() => []),
    ]);

    const ownerMap = {};
    owners.forEach((o) => {
      if (o.id) {
        ownerMap[String(o.id)] = o;
        ownerMap[String(o.id).toLowerCase()] = o;
      }
      if (o.email) ownerMap[String(o.email).toLowerCase()] = o;
    });

    const stationChargerCountMap = {};
    for (const c of chargers) {
      if (c.stationId) {
        const sKey = String(c.stationId);
        stationChargerCountMap[sKey] = (stationChargerCountMap[sKey] || 0) + 1;
      }
    }

    return stations.map((st) => {
      const json = { ...st };
      const countFromDb = Number(stationChargerCountMap[String(st.id)] || 0);
      delete json.chargers;

      const ownerKey = st.ownerId || (json.owner && json.owner !== 'Station Owner' && json.owner !== 'Unassigned' ? String(json.owner) : null);
      let ownerObj = null;
      if (ownerKey && ownerKey !== 'null' && ownerKey !== 'Unassigned') {
        ownerObj = ownerMap[String(ownerKey)] || ownerMap[String(ownerKey).toLowerCase()];
        if (!ownerObj && String(ownerKey).includes('@')) {
          ownerObj = owners.find((o) => String(o.email).toLowerCase() === String(ownerKey).toLowerCase());
        }
      }
      if (!ownerObj) {
        const stId = String(st.id || '').toLowerCase();
        const stName = String(st.name || '').toLowerCase().trim();
        ownerObj = owners.find((o) => {
          const uStationId = String(o.assignedStationId || o.stationId || o.assigned_station_id || '').toLowerCase();
          const uStationName = String(o.stationName || o.station || o.station_name || '').toLowerCase().trim();
          const matchesId = uStationId && (uStationId === stId || uStationId.includes(stId));
          const matchesName = uStationName && (uStationName === stName || uStationName === stId);
          const matchesArray = Array.isArray(o.assignedStations) && o.assignedStations.some((sid) => String(sid).toLowerCase() === stId || String(sid).toLowerCase() === stName);
          return matchesId || matchesName || matchesArray;
        });
      }

      if (ownerObj) {
        const displayName = ownerObj.name || ownerObj.businessName || ownerObj.email || '--';
        json.owner = displayName;
        json.ownerName = displayName;
        json.email = ownerObj.email || '--';
        json.ownerEmail = ownerObj.email || '--';
        json.contactNumber = st.contactNumber || ownerObj.mobile || ownerObj.phone || '--';
        json.phone = json.contactNumber;
        json.contact = json.contactNumber;
        json.businessName = ownerObj.businessName || ownerObj.company;
        json.gstin = ownerObj.gstin;
        json.panCard = ownerObj.panCard || ownerObj.pan || null;
        json.aadhaarCard = ownerObj.aadhaarCard || ownerObj.aadhaar || null;
        json.addressProof = ownerObj.addressProof || ownerObj.address_proof || null;
        json.photo = ownerObj.photo || ownerObj.avatar || null;
        json.identityProof = ownerObj.identityProof || ownerObj.identity_proof || null;
        json.gstCertificate = ownerObj.gstCertificate || ownerObj.gst || null;
        json.incorporationCertificate = ownerObj.incorporationCertificate || ownerObj.incorporation || null;
        json.tradeLicense = ownerObj.tradeLicense || ownerObj.trade || null;
        json.cancelledCheque = ownerObj.cancelledCheque || ownerObj.cheque || null;
      } else if (st.ownerName && st.ownerName !== 'Unassigned' && st.ownerName !== 'Station Owner') {
        json.owner = st.ownerName;
        json.ownerName = st.ownerName;
        json.email = st.email || '--';
        json.ownerEmail = st.email || '--';
        json.contactNumber = st.contactNumber || st.contact || st.phone || '--';
        json.phone = json.contactNumber;
        json.contact = json.contactNumber;
      } else {
        json.owner = '--';
        json.ownerName = '--';
        json.email = '--';
        json.ownerEmail = '--';
      }

      let resolvedTariffPlan = st.tariffPlanId || json.tariffPlanId;
      if (!resolvedTariffPlan) {
        const p = Number(st.pricePerUnit || 0);
        if (p === 18.5) resolvedTariffPlan = 'DC Fast Charge Plan';
        else if (p === 22) resolvedTariffPlan = 'Commercial Peak Plan';
        else resolvedTariffPlan = 'Standard Charging Plan';
      }

      const rawImg = st.image || json.image;
      const finalStationImage = rawImg && String(rawImg).trim() !== '' && String(rawImg).trim() !== 'null' ? String(rawImg).trim() : DEFAULT_STATION_IMAGE;

      return {
        ...json,
        image: finalStationImage,
        tariffPlanId: resolvedTariffPlan,
        tariffPlan: resolvedTariffPlan,
        pricePerUnit: Number(st.pricePerUnit || (resolvedTariffPlan === 'DC Fast Charge Plan' ? 18.5 : (resolvedTariffPlan === 'Commercial Peak Plan' ? 22 : 15))),
        chargersCount: countFromDb,
        totalChargers: countFromDb,
        chargers: countFromDb,
      };
    });
  }

  async getUnassignedStations() {
    return this.models.Station.findAll({
      where: {
        [Op.and]: [
          { status: { [Op.ne]: 'Deleted' } },
          { [Op.or]: [{ ownerId: null }, { ownerId: '' }, { ownerId: 'null' }, { ownerId: 'Unassigned' }] },
        ],
      },
      order: [['createdAt', 'DESC']],
    });
  }

  async getStationById(stationId) {
    const { Station, User } = this.models;
    const station = await Station.findByPk(stationId);
    if (!station) {
      const err = new Error('Station not found');
      err.statusCode = 404;
      throw err;
    }
    const json = { ...station };
    const ownerKey = station.ownerId || (json.owner && json.owner !== 'Station Owner' && json.owner !== 'Unassigned' ? String(json.owner) : null);
    let ownerObj = null;

    if (ownerKey && ownerKey !== 'null' && ownerKey !== 'Unassigned') {
      ownerObj = await User.findByPk(ownerKey).catch(() => null);
      if (!ownerObj && ownerKey.includes('@')) ownerObj = await User.findOne({ where: { email: ownerKey } }).catch(() => null);
      if (!ownerObj) ownerObj = await User.findOne({ where: { [Op.or]: [{ id: ownerKey }, { email: ownerKey }] } }).catch(() => null);
    }

    if (!ownerObj) {
      const stId = String(station.id || '').toLowerCase();
      const stName = String(station.name || '').toLowerCase().trim();
      const allOwners = await User.findAll({
        where: { role: { [Op.in]: ['STATION_OWNER', 'station_owner', 'STATION OWNER'] } },
      }).catch(() => []);
      ownerObj = allOwners.find((o) => {
        const uStationId = String(o.assignedStationId || o.stationId || o.assigned_station_id || '').toLowerCase();
        const uStationName = String(o.stationName || o.station || o.station_name || '').toLowerCase().trim();
        const matchesId = uStationId && (uStationId === stId || uStationId.includes(stId));
        const matchesName = uStationName && (uStationName === stName || uStationName === stId);
        const matchesArray = Array.isArray(o.assignedStations) && o.assignedStations.some((sid) => String(sid).toLowerCase() === stId || String(sid).toLowerCase() === stName);
        return matchesId || matchesName || matchesArray;
      });
    }

    if (ownerObj) {
      const displayName = ownerObj.name || ownerObj.businessName || ownerObj.email || '--';
      json.owner = displayName;
      json.ownerName = displayName;
      json.email = ownerObj.email || '--';
      json.ownerEmail = ownerObj.email || '--';
      json.phone = ownerObj.mobile || ownerObj.phone || '--';
      json.contact = json.phone;
      json.businessName = ownerObj.businessName || ownerObj.company;
      json.gstin = ownerObj.gstin;
      json.panCard = ownerObj.panCard || ownerObj.pan || null;
      json.aadhaarCard = ownerObj.aadhaarCard || ownerObj.aadhaar || null;
      json.addressProof = ownerObj.addressProof || ownerObj.address_proof || null;
      json.photo = ownerObj.photo || ownerObj.avatar || null;
      json.identityProof = ownerObj.identityProof || ownerObj.identity_proof || null;
      json.gstCertificate = ownerObj.gstCertificate || ownerObj.gst || null;
      json.incorporationCertificate = ownerObj.incorporationCertificate || ownerObj.incorporation || null;
      json.tradeLicense = ownerObj.tradeLicense || ownerObj.trade || null;
      json.cancelledCheque = ownerObj.cancelledCheque || ownerObj.cheque || null;
    } else if (station.ownerName && station.ownerName !== 'Unassigned' && station.ownerName !== 'Station Owner') {
      json.owner = station.ownerName;
      json.ownerName = station.ownerName;
      json.email = station.email || '--';
      json.ownerEmail = station.email || '--';
      json.phone = station.contact || station.phone || '--';
      json.contact = json.phone;
    } else {
      json.owner = '--';
      json.ownerName = '--';
      json.email = '--';
      json.ownerEmail = '--';
    }
    const rawStImg = station.image || json.image;
    json.image = rawStImg && String(rawStImg).trim() !== '' && String(rawStImg).trim() !== 'null' ? String(rawStImg).trim() : DEFAULT_STATION_IMAGE;
    return json;
  }

  async getStationQr(stationId, queryParams = {}) {
    const { Station, Charger } = this.models;
    const station = await Station.findByPk(stationId);
    if (!station) {
      const err = new Error('Station not found');
      err.statusCode = 404;
      throw err;
    }
    const charger = await Charger.findOne({
      where: { stationId: String(stationId) },
      order: [['createdAt', 'ASC']],
    });
    const chargerId = queryParams.chargerId || queryParams.ChargerId || charger?.id || charger?.chargerId || charger?.ocppId || null;
    const connectorId = queryParams.connectorId || '1';

    const payloadObj = { type: 'station', id: stationId };
    if (chargerId) payloadObj.chargerId = chargerId;
    payloadObj.connectorId = String(connectorId);

    const payload = JSON.stringify(payloadObj);
    const qrCodeBase64 = await QRCode.toDataURL(payload);
    return { stationId, chargerId, connectorId, payload, qrCodeBase64 };
  }

  async createStation(rawBody = {}) {
    const { Station, User } = this.models;
    const { Location, ChargingStation, Evse, Tariff, Tenant } = this.repos;
    const raw = rawBody || {};
    const basic = raw.basicDetails || raw;
    const stId = raw.id || basic.id || `ST-${Date.now()}`;
    const stName = basic.stationName || basic.name || raw.name || 'New EV Hub';
    const ocppName = raw.ocppConnectionName || basic.ocppConnectionName || raw.ocppId || stId;

    const rawStatus = String(raw.status || basic.status || 'approved').trim();
    const cleanStatus = ['live', 'active'].includes(rawStatus.toLowerCase()) ? 'approved' : rawStatus;

    const rawImg = raw.image || basic.image || raw.basicDetails?.image;
    const stationImage = rawImg && String(rawImg).trim() !== '' && String(rawImg).trim() !== 'null' ? String(rawImg).trim() : DEFAULT_STATION_IMAGE;

    const flatBody = {
      ...raw,
      ...basic,
      id: stId,
      name: stName,
      status: cleanStatus,
      image: stationImage,
      tenantId: '1',
    };

    const rawContact = String(flatBody.contactNumber || basic.contactNumber || raw.contactNumber || basic.phone || raw.phone || basic.contact || raw.contact || '').trim();
    const cleanContact = rawContact.replace(/\D/g, '').slice(-10);
    if (!cleanContact || cleanContact === '0000000000' || !/^[6-9]\d{9}$/.test(cleanContact)) {
      const err = new Error('Station contact number is required and must be a valid 10-digit Indian mobile number.');
      err.statusCode = 400;
      throw err;
    }
    flatBody.contactNumber = cleanContact;

    const stationOwnerType = String(flatBody.stationOwnerType || basic.stationOwnerType || 'JAKHAR').toUpperCase();
    const landOwnerType = String(flatBody.landOwnerType || basic.landOwnerType || 'JAKHAR').toUpperCase();
    let derivedModel = 'MODEL_C';
    if (['JAKHAR', 'PLATFORM'].includes(stationOwnerType) && ['JAKHAR', 'PLATFORM'].includes(landOwnerType)) derivedModel = 'MODEL_A';
    else if (stationOwnerType === 'FRANCHISEE' && landOwnerType === 'FRANCHISEE') derivedModel = 'MODEL_B';
    flatBody.stationOwnerType = stationOwnerType;
    flatBody.landOwnerType = landOwnerType;
    flatBody.ownershipModel = flatBody.ownershipModel || derivedModel;
    if (flatBody.ownershipModel === 'MODEL_B' && (flatBody.cmsCommissionRate == null || flatBody.cmsCommissionRate === '')) {
      flatBody.cmsCommissionRate = 5.00;
    }
    flatBody.sacCode = flatBody.sacCode || '998714';

    let loc = await Location.findOne({ where: { name: stName } });
    if (!loc) {
      loc = await Location.create({
        name: stName,
        address: basic.address || raw.address || 'Cyber City',
        city: basic.city || raw.city || 'Gurugram',
        country: basic.country || raw.country || 'IN',
        tenantId: 1,
      });
    }

    for (const connName of new Set([ocppName, stId])) {
      if (!connName) continue;
      let cs = await ChargingStation.findOne({ where: { ocppConnectionName: connName, tenantId: 1 } });
      if (!cs) {
        cs = await ChargingStation.create({
          ocppConnectionName: connName,
          locationId: loc.id,
          isOnline: true,
          protocol: 'ocpp2.0.1',
          tenantId: 1,
        });
      } else {
        cs = await ChargingStation.updateByPk(cs.id, { isOnline: true, protocol: 'ocpp2.0.1', locationId: loc.id });
      }
      const evse = await Evse.findOne({ where: { stationId: cs.id, evseId: '1' } });
      if (!evse) {
        await Evse.create({
          tenantId: 1,
          stationId: cs.id,
          ocppConnectionName: connName,
          evseId: '1',
          evseTypeId: 1,
        });
      }
    }

    const createTariffVal = flatBody.tariffPlanId || flatBody.basicDetails?.tariffPlanId;
    if (createTariffVal && Tariff) {
      const allTariffs = await Tariff.findAll().catch(() => []);
      const tariff = allTariffs.find((t) => {
        const desc = typeof t.description === 'string' ? t.description : (t.description?.[0]?.text || t.name || `Tariff #${t.id}`);
        return desc === createTariffVal || String(t.id) === String(createTariffVal) || String(t.tariffId) === String(createTariffVal) || String(t.name) === String(createTariffVal);
      });
      if (tariff) {
        flatBody.tariffPlanId = typeof tariff.description === 'string' ? tariff.description : (tariff.description?.[0]?.text || tariff.name || `Tariff #${tariff.id}`);
        flatBody.pricePerUnit = tariff.pricePerKwh ?? 15;
        flatBody.gstPercent = tariff.taxRate ?? 18;
      } else {
        flatBody.tariffPlanId = createTariffVal;
      }
    }

    const tenantDefaults = await Tenant.findOne().catch(() => null);
    if (tenantDefaults) {
      if (flatBody.sessionFee == null) flatBody.sessionFee = tenantDefaults.sessionFee != null ? Number(tenantDefaults.sessionFee) : 20;
      if (flatBody.convenienceFee == null) flatBody.convenienceFee = tenantDefaults.convenienceFee != null ? Number(tenantDefaults.convenienceFee) : 15;
      flatBody.sessionFeeType = tenantDefaults.sessionFeeType || 'fixed';
      flatBody.convenienceFeeType = tenantDefaults.convenienceFeeType || 'fixed';
    }

    await query('ALTER TABLE "Stations" ADD COLUMN IF NOT EXISTS "tariffPlanId" VARCHAR(255);').catch(() => {});

    if (flatBody.gstPercent != null) flatBody.gstPercent = parseFloat(flatBody.gstPercent) || 0;
    if (flatBody.pricePerUnit != null) {
      flatBody.pricePerUnit = parseFloat(flatBody.pricePerUnit) || 0;
      if (flatBody.priceDC == null) flatBody.priceDC = flatBody.pricePerUnit;
    }
    if (flatBody.sessionFee != null) flatBody.sessionFee = parseFloat(flatBody.sessionFee) || 0;
    if (flatBody.convenienceFee != null) flatBody.convenienceFee = parseFloat(flatBody.convenienceFee) || 0;
    if (flatBody.platformCommission != null) flatBody.platformCommission = parseFloat(flatBody.platformCommission) || 0;

    let station = await Station.findByPk(stId);
    if (!station) {
      station = await Station.create(flatBody);
    }

    const stLat = Number(flatBody.latitude || flatBody.lat);
    const stLng = Number(flatBody.longitude || flatBody.lng);
    if (!Number.isNaN(stLat) && !Number.isNaN(stLng) && stLat !== 0 && stLng !== 0) {
      User.findAll({ where: { status: 'Active' } }).then((users) => {
        for (const u of users) {
          const uLat = Number(u.latitude || u.lat);
          const uLng = Number(u.longitude || u.lng);
          if (!Number.isNaN(uLat) && !Number.isNaN(uLng) && uLat !== 0 && uLng !== 0) {
            const R = 6371;
            const dLat = ((uLat - stLat) * Math.PI) / 180;
            const dLon = ((uLng - stLng) * Math.PI) / 180;
            const a = Math.sin(dLat / 2) ** 2 + Math.cos((stLat * Math.PI) / 180) * Math.cos((uLat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
            const distKm = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
            if (distKm <= 10.0) {
              this.sendPushNotificationFn(u.id, {
                title: '⚡ New EV Station Nearby!',
                body: `${stName} is now live and available within ${distKm.toFixed(1)} km of your location!`,
                data: { stationId: stId, event: 'new_station_nearby' },
              }).catch(() => {});
            }
          }
        }
      }).catch(() => {});
    }

    return station;
  }

  async updateStation(stId, body = {}) {
    const { Station, Charger } = this.models;
    const Tariff = this.repos.Tariff;
    let station = await Station.findByPk(stId);
    if (!station) {
      const charger = await Charger.findOne({ where: { [Op.or]: [{ id: stId }, { ocppId: stId }] } });
      station = charger?.stationId ? await Station.findByPk(charger.stationId) : null;
      station ??= await Station.findOne({ where: { name: stId } });
    }
    if (!station) {
      const err = new Error('Station not found');
      err.statusCode = 404;
      throw err;
    }

    const { id: _id, ...updateFields } = body || {};
    if (updateFields.status) {
      const s = String(updateFields.status).trim().toLowerCase();
      if (['live', 'active', 'online', 'approved'].includes(s)) updateFields.status = 'approved';
      else if (['inactive', 'rejected', 'deactivated'].includes(s)) updateFields.status = 'rejected';
      else if (s === 'deleted') updateFields.status = 'Deleted';
    } else if (station.status && String(station.status).toLowerCase() === 'approved') {
      updateFields.status = 'approved';
    }

    if (updateFields.contactNumber !== undefined || (updateFields.basicDetails && (updateFields.basicDetails.contactNumber !== undefined || updateFields.basicDetails.phone !== undefined))) {
      const rawContact = String(updateFields.contactNumber || updateFields.basicDetails?.contactNumber || updateFields.basicDetails?.phone || '').trim();
      const cleanContact = rawContact.replace(/\D/g, '').slice(-10);
      if (!cleanContact || cleanContact === '0000000000' || !/^[6-9]\d{9}$/.test(cleanContact)) {
        const err = new Error('Station contact number is required and must be a valid 10-digit Indian mobile number.');
        err.statusCode = 400;
        throw err;
      }
      updateFields.contactNumber = cleanContact;
    }

    if (updateFields.stationOwnerType || updateFields.landOwnerType || updateFields.ownershipModel) {
      const stationOwnerType = String(updateFields.stationOwnerType || station.stationOwnerType || 'JAKHAR').toUpperCase();
      const landOwnerType = String(updateFields.landOwnerType || station.landOwnerType || 'JAKHAR').toUpperCase();
      let derivedModel = 'MODEL_C';
      if (['JAKHAR', 'PLATFORM'].includes(stationOwnerType) && ['JAKHAR', 'PLATFORM'].includes(landOwnerType)) derivedModel = 'MODEL_A';
      else if (stationOwnerType === 'FRANCHISEE' && landOwnerType === 'FRANCHISEE') derivedModel = 'MODEL_B';
      updateFields.stationOwnerType = stationOwnerType;
      updateFields.landOwnerType = landOwnerType;
      updateFields.ownershipModel = updateFields.ownershipModel || derivedModel;
    }

    const targetTariffVal = updateFields.tariffPlanId || updateFields.basicDetails?.tariffPlanId;
    if (targetTariffVal && Tariff) {
      const allTariffs = await Tariff.findAll().catch(() => []);
      const tariff = allTariffs.find((t) => {
        const desc = typeof t.description === 'string' ? t.description : (t.description?.[0]?.text || t.name || `Tariff #${t.id}`);
        return desc === targetTariffVal || String(t.id) === String(targetTariffVal) || String(t.tariffId) === String(targetTariffVal) || String(t.name) === String(targetTariffVal);
      });
      if (tariff) {
        updateFields.tariffPlanId = typeof tariff.description === 'string' ? tariff.description : (tariff.description?.[0]?.text || tariff.name || `Tariff #${tariff.id}`);
        updateFields.pricePerUnit = tariff.pricePerKwh ?? 15;
        updateFields.gstPercent = tariff.taxRate ?? 18;
      } else {
        updateFields.tariffPlanId = targetTariffVal;
      }
    }

    if (updateFields.gstPercent != null) updateFields.gstPercent = parseFloat(updateFields.gstPercent) || 0;
    if (updateFields.pricePerUnit != null) {
      updateFields.pricePerUnit = parseFloat(updateFields.pricePerUnit) || 0;
      if (updateFields.priceDC == null) updateFields.priceDC = updateFields.pricePerUnit;
    }
    if (updateFields.sessionFee != null) updateFields.sessionFee = parseFloat(updateFields.sessionFee) || 0;
    if (updateFields.convenienceFee != null) updateFields.convenienceFee = parseFloat(updateFields.convenienceFee) || 0;
    if (updateFields.platformCommission != null) updateFields.platformCommission = parseFloat(updateFields.platformCommission) || 0;

    const incomingImage = updateFields.image !== undefined ? updateFields.image : updateFields.basicDetails?.image;
    if (incomingImage !== undefined) {
      updateFields.image = incomingImage && String(incomingImage).trim() !== '' && String(incomingImage).trim() !== 'null' ? String(incomingImage).trim() : DEFAULT_STATION_IMAGE;
    }
    if (!updateFields.lat && station.lat) updateFields.lat = station.lat;
    if (!updateFields.lng && station.lng) updateFields.lng = station.lng;

    await Station.updateByPk(station.id, updateFields);
    setAuditDiff({
      action: 'update_station',
      targetId: String(station.id),
      before: { status: station.status, pricePerUnit: station.pricePerUnit, platformCommission: station.platformCommission },
      after: {
        status: updateFields.status ?? station.status,
        pricePerUnit: updateFields.pricePerUnit ?? station.pricePerUnit,
        platformCommission: updateFields.platformCommission ?? station.platformCommission,
      },
    });
    if (updateFields.pricePerUnit != null) {
      await Charger.updateAll({ pricePerUnit: updateFields.pricePerUnit }, { stationId: station.id }).catch(() => {});
    }

    return this.getStationById(station.id);
  }

  async deleteStation(stationId) {
    const { Station, Charger, ChargerType, ConnectorType } = this.models;
    const { ChargingStation, Connector } = this.repos;
    const station = await Station.findByPk(stationId);
    if (!station) {
      const err = new Error('Station not found');
      err.statusCode = 404;
      throw err;
    }
    await Station.updateByPk(stationId, { status: 'Deleted' });

    const chargers = await Charger.findAll({ where: { stationId } }).catch(() => []);
    await Charger.updateAll({ status: 'Deleted' }, { stationId }).catch(() => {});
    await ChargerType.updateAll({ status: 'Deleted' }, { stationId }).catch(() => {});
    await ConnectorType.updateAll({ status: 'Deleted' }, { stationId }).catch(() => {});

    for (const charger of chargers) {
      const connName = charger.ocppId || charger.id;
      if (connName) {
        await ChargingStation.updateAll({ isOnline: false, status: 'Deleted' }, { ocppConnectionName: connName }).catch(() => {});
        await Connector.updateAll({ status: 'Deleted' }, { ocppConnectionName: connName }).catch(() => {});
      }
    }
    return { message: 'Station deleted successfully' };
  }

  async forwardStation(rawId) {
    const { Station } = this.models;
    const station = (await Station.findByPk(rawId)) || (await Station.findOne({ where: { [Op.or]: [{ id: rawId }, { name: rawId }] } }));
    if (!station) {
      const err = new Error(`Station not found for ID: ${rawId}`);
      err.statusCode = 404;
      throw err;
    }
    return Station.updateByPk(station.id, { status: 'forwarded' });
  }

  async requestStationChanges(rawId, body = {}) {
    const { Station } = this.models;
    const note = body.note || body.reason || body.notes || 'Changes requested';
    const station = (await Station.findByPk(rawId)) || (await Station.findOne({ where: { [Op.or]: [{ id: rawId }, { name: rawId }] } }));
    if (!station) {
      const err = new Error(`Station not found for ID: ${rawId}`);
      err.statusCode = 404;
      throw err;
    }
    return Station.updateByPk(station.id, { changeRequestNote: note, status: 'changes_requested' });
  }

  async getFaultedStations() {
    const { Charger, Station } = this.models;
    const faultyChargers = await Charger.findAll({
      where: { status: { [Op.in]: ['faulty', 'Faulted', 'offline', 'Offline'] } },
    });
    const stationIds = [...new Set(faultyChargers.map((c) => c.stationId).filter(Boolean))];
    const stations = stationIds.length > 0 ? await Station.findAll({ where: { id: { [Op.in]: stationIds } } }) : [];
    const stationMap = new Map(stations.map((s) => [s.id, s]));

    return faultyChargers.map((charger) => {
      const station = stationMap.get(charger.stationId);
      return {
        stationName: station?.name || '--',
        stationId: charger.stationId || '--',
        city: station?.city || '--',
        errorCode: charger.errorCode || '--',
        faultType: charger.faultType || '--',
        detectedAt: charger.updatedAt || charger.createdAt || new Date(),
        technicianName: '--',
        status: charger.status || 'Faulted',
      };
    });
  }

  async getInactiveStations() {
    return this.models.Station.findAll({ where: { status: 'inactive' } });
  }

  // ---- CHARGERS ----

  async _syncOcppCoreForCharger(chargerData, charger) {
    const { Charger } = this.models;
    const { Location, ChargingStation, Evse, Connector } = this.repos;
    try {
      const ocppConnName = String(charger?.ocppId || chargerData.ocppId || charger?.id || chargerData.id || '').trim();
      const stAppId = chargerData.stationId || charger?.stationId;
      const tenantIdVal = Number(chargerData.tenantId) || 1;
      if (!ocppConnName) return;

      if (charger && !charger.ocppId) {
        await Charger.updateByPk(charger.id, { ocppId: ocppConnName }).catch(() => {});
      }

      let loc = await Location.findOne({ where: { tenantId: tenantIdVal } });
      if (!loc && stAppId) loc = await Location.findOne({ where: { name: stAppId } });
      if (!loc) {
        loc = await Location.create({
          name: stAppId || getBrandConfig().defaultStationHub,
          address: 'Cyber City',
          city: 'Gurugram',
          country: 'IN',
          tenantId: tenantIdVal,
        });
      }

      let cs = await ChargingStation.findOne({ where: { ocppConnectionName: ocppConnName, tenantId: tenantIdVal } });
      if (!cs) {
        cs = await ChargingStation.create({
          ocppConnectionName: ocppConnName,
          locationId: loc.id,
          isOnline: true,
          protocol: 'ocpp1.6',
          tenantId: tenantIdVal,
        });
      } else {
        cs = await ChargingStation.updateByPk(cs.id, { isOnline: true, protocol: 'ocpp1.6', locationId: loc.id });
      }

      let evse = await Evse.findOne({ where: { stationId: cs.id, evseId: '1' } });
      if (!evse) {
        evse = await Evse.create({
          tenantId: tenantIdVal,
          stationId: cs.id,
          ocppConnectionName: ocppConnName,
          evseId: '1',
          evseTypeId: 1,
        });
      } else {
        evse = await Evse.updateByPk(evse.id, { ocppConnectionName: ocppConnName, tenantId: tenantIdVal });
      }

      let connectorsPayload = chargerData.connectors || charger?.connectors || [];
      if (typeof connectorsPayload === 'string') {
        try { connectorsPayload = JSON.parse(connectorsPayload); } catch { connectorsPayload = []; }
      }
      if (!Array.isArray(connectorsPayload)) connectorsPayload = [];
      const numberOfConnectors = Math.max(Number(chargerData.numberOfConnectors) || 0, connectorsPayload.length, 1);

      for (let i = 0; i < numberOfConnectors; i++) {
        const connData = connectorsPayload[i] || {};
        let ocppType = 'CCS2';
        const uiType = String(connData.connectorStandard || connData.plugType || connData.connectorType || connData.type || chargerData.connectorStandard || chargerData.connectorType || '').toUpperCase();
        if (uiType.includes('CHADEMO')) ocppType = 'CHAdeMO';
        else if (uiType.includes('TYPE 2') || uiType.includes('TYPE2') || uiType.includes('MENNEKES')) ocppType = 'Type 2';
        else if (uiType.includes('CCS1')) ocppType = 'CCS1';
        else if (uiType.includes('CCS2') || uiType.includes('COMBO')) ocppType = 'CCS2';
        else if (uiType.includes('GB/T') || uiType.includes('GBT')) ocppType = 'Type 2';

        let maxPower = 0;
        if (connData.maxPower) maxPower = Number(String(connData.maxPower).replace(/[^0-9.]/g, '')) * 1000;
        else if (connData.power) maxPower = Number(String(connData.power).replace(/[^0-9.]/g, '')) * 1000;
        else if (chargerData.power) maxPower = (Number(String(chargerData.power).replace(/[^0-9.]/g, '')) || 30) * 1000;

        const isDC = ocppType.startsWith('CCS') || ocppType === 'CHAdeMO' || String(chargerData.outputType || charger?.outputType || '').toUpperCase() === 'DC' || String(chargerData.type || charger?.type || '').toUpperCase() === 'DC';
        const maxVoltage = Number(connData.voltage || chargerData.inputVoltage || chargerData.voltage || charger?.voltage) || (isDC ? 750 : (String(chargerData.phaseType || charger?.phaseType || '').toLowerCase().includes('three') ? 415 : 230));
        let maxAmperage = Number(connData.current || connData.amperage || chargerData.current || charger?.current);
        if (!maxAmperage && maxPower > 0 && maxVoltage > 0) maxAmperage = Math.round(maxPower / maxVoltage);
        if (!maxAmperage) maxAmperage = isDC ? 150 : 32;
        const pwrType = isDC ? 'DC' : (maxVoltage > 240 ? 'AC_3_PHASE' : 'AC_1_PHASE');

        const existingConn = await Connector.findOne({ where: { ocppConnectionName: ocppConnName, connectorId: i + 1 } });
        if (!existingConn) {
          await Connector.create({
            tenantId: tenantIdVal,
            ocppConnectionName: ocppConnName,
            connectorId: i + 1,
            evseTypeConnectorId: i + 1,
            evseId: evse.id,
            stationId: cs.id,
            format: 'Cable',
            type: ocppType,
            powerType: pwrType,
            maximumVoltage: maxVoltage || 230,
            maximumAmperage: maxAmperage || 32,
            status: 'Available',
            errorCode: 'NoError',
            maximumPowerWatts: maxPower || 0,
          });
        } else {
          await Connector.updateByPk(existingConn.id, {
            stationId: cs.id,
            evseId: evse.id,
            type: ocppType,
            powerType: pwrType,
            maximumVoltage: maxVoltage || 230,
            maximumAmperage: maxAmperage || 32,
            maximumPowerWatts: maxPower || 0,
            status: !['Available', 'Charging'].includes(existingConn.status) ? 'Available' : existingConn.status,
          });
        }
      }

      await Connector.deleteAll({
        stationId: cs.id,
        evseId: evse.id,
        connectorId: { [Op.gt]: numberOfConnectors },
      });
    } catch (err) {
      this.logger.error?.('Error in _syncOcppCoreForCharger:', err);
    }
  }

  async getNextChargerId() {
    try {
      const allChargers = await this.models.Charger.findAll({ attributes: ['id', 'ocppId'] });
      let maxNum = 0;
      allChargers.forEach((c) => {
        [c.id, c.ocppId].filter(Boolean).forEach((idStr) => {
          const match = String(idStr).match(/^CHG-(\d+)$/i);
          if (match) {
            const num = parseInt(match[1], 10);
            if (!Number.isNaN(num) && num > maxNum) maxNum = num;
          }
        });
      });
      const nextNum = maxNum + 1;
      return { nextId: `CHG-${String(nextNum).padStart(2, '0')}`, maxNumber: nextNum };
    } catch {
      return { nextId: 'CHG-01', maxNumber: 1 };
    }
  }

  async createCharger(chargerDataInput = {}, req = null) {
    const { Charger, ChargerType, ConnectorType } = this.models;
    const chargerData = { ...chargerDataInput };
    const chargerDataToSave = { ...chargerData };

    let cleanConnectorTypes = [];
    if (typeof chargerDataToSave.connectorType === 'string') {
      cleanConnectorTypes = chargerDataToSave.connectorType.split(',').map((s) => s.trim());
    } else if (Array.isArray(chargerDataToSave.connectorType)) {
      cleanConnectorTypes = chargerDataToSave.connectorType.map((s) => String(s).trim());
    }
    cleanConnectorTypes = cleanConnectorTypes.filter((s) => s && !/^\d+$/.test(s) && !['--', '-', 'n/a', 'na', 'null', 'undefined', 'ac', 'dc'].includes(s.toLowerCase()));
    if (cleanConnectorTypes.length === 0 && Array.isArray(chargerDataToSave.connectors) && chargerDataToSave.connectors.length > 0) {
      const fromConn = chargerDataToSave.connectors
        .map((c) => c.connectorType || c.plugType || c.type || c.connectorStandard || '')
        .map((s) => String(s).trim())
        .filter((s) => s && !/^\d+$/.test(s) && !['--', '-', 'n/a', 'na', 'null', 'undefined', 'ac', 'dc'].includes(s.toLowerCase()));
      if (fromConn.length > 0) cleanConnectorTypes = [...new Set(fromConn)];
    }
    if (cleanConnectorTypes.length > 0) chargerDataToSave.connectorType = cleanConnectorTypes;

    if (Array.isArray(chargerDataToSave.connectors) && chargerDataToSave.connectors.length > 0) {
      chargerDataToSave.connectors = chargerDataToSave.connectors.map((c) => {
        const s = String(c?.status || '').toLowerCase().trim();
        const normStatus = (s === 'active' || s === 'available' || !s) ? 'Available' : (c.status.charAt(0).toUpperCase() + c.status.slice(1));
        return { ...c, status: normStatus };
      });
      if (Array.isArray(chargerData.connectors)) chargerData.connectors = chargerDataToSave.connectors;
    }

    const numericFields = ['efficiency', 'minTemp', 'maxTemp', 'noiseLevel', 'inputVoltage', 'frequency', 'powerFactor', 'powerEfficiency', 'idleFee', 'gracePeriod', 'taxValue', 'power', 'pricePerUnit', 'totalSlots', 'availableSlots', 'latitude', 'longitude'];
    for (const field of numericFields) {
      if (typeof chargerDataToSave[field] === 'string' && chargerDataToSave[field].trim() !== '') {
        const num = Number(chargerDataToSave[field]);
        if (!Number.isNaN(num)) chargerDataToSave[field] = num;
      }
    }

    let existingCharger = null;
    if (chargerDataToSave.id) {
      existingCharger = (await Charger.findByPk(chargerDataToSave.id)) || (await Charger.findOne({ where: { ocppId: chargerDataToSave.id } }));
    }
    if (!existingCharger && chargerDataToSave.ocppId) {
      existingCharger = await Charger.findOne({ where: { ocppId: chargerDataToSave.ocppId } });
    }

    const isClientAutoStyleId = Boolean(chargerDataToSave.id && /^CHG-\d+$/i.test(String(chargerDataToSave.id).trim()));
    if (existingCharger) {
      if (isClientAutoStyleId) {
        const { nextId } = await this.getNextChargerId();
        chargerDataToSave.id = nextId;
        if (chargerDataToSave.ocppId && (chargerDataToSave.ocppId === chargerData.id || /^CHG-\d+$/i.test(String(chargerDataToSave.ocppId).trim()))) {
          chargerDataToSave.ocppId = nextId;
        }
      } else {
        const err = new Error('Charger ID already exists.');
        err.statusCode = 409;
        throw err;
      }
    }
    if (!chargerDataToSave.id) {
      chargerDataToSave.id = (await this.getNextChargerId()).nextId;
    }

    const charger = await Charger.create(chargerDataToSave);
    chargerData.id = charger.id;
    if (charger.ocppId) chargerData.ocppId = charger.ocppId;

    if (charger.type) {
      await ChargerType.create({
        id: crypto.randomUUID(),
        stationId: chargerData.stationId || charger.stationId,
        chargerId: charger.id,
        chargerType: charger.type,
      }).catch(() => {});
    }

    if (Array.isArray(chargerData.connectors) && chargerData.connectors.length > 0) {
      for (const conn of chargerData.connectors) {
        let cType = conn.connectorType || conn.plugType || conn.type || conn.connectorStandard || (Array.isArray(chargerDataToSave.connectorType) ? chargerDataToSave.connectorType[0] : chargerDataToSave.connectorType);
        if (cType && (/^\d+$/.test(String(cType).trim()) || ['--', '-', 'n/a', 'na', 'null', 'undefined', 'ac', 'dc'].includes(String(cType).trim().toLowerCase()))) {
          cType = (Array.isArray(chargerDataToSave.connectorType) && chargerDataToSave.connectorType.length > 0) ? chargerDataToSave.connectorType[0] : 'CCS2';
        }
        if (cType) {
          const cap = conn.maxPower || 0;
          const capStr = cap ? (String(cap).toLowerCase().includes('kw') ? String(cap) : `${cap} kW`) : null;
          let connStatus = 'Available';
          if (conn.status) {
            const s = String(conn.status).toLowerCase();
            if (['occupied', 'charging'].includes(s)) connStatus = 'Occupied';
            else if (['unavailable', 'inactive'].includes(s)) connStatus = 'Unavailable';
            else if (s === 'faulted') connStatus = 'Faulted';
          }
          await ConnectorType.create({
            id: crypto.randomUUID(),
            stationId: chargerData.stationId || charger.stationId,
            chargerId: charger.id,
            connectorType: cType,
            capacity: capStr,
            status: connStatus,
          }).catch(() => {});
        }
      }
    } else if (chargerDataToSave.connectorType) {
      const connectorTypes = Array.isArray(chargerDataToSave.connectorType) ? chargerDataToSave.connectorType : [chargerDataToSave.connectorType];
      for (let cType of connectorTypes) {
        if (cType && (/^\d+$/.test(String(cType).trim()) || ['--', '-', 'n/a', 'na', 'null', 'undefined', 'ac', 'dc'].includes(String(cType).trim().toLowerCase()))) cType = 'CCS2';
        if (cType) {
          const cap = chargerData.power || 0;
          const capStr = cap ? (String(cap).toLowerCase().includes('kw') ? String(cap) : `${cap} kW`) : null;
          await ConnectorType.create({
            id: crypto.randomUUID(),
            stationId: chargerData.stationId || charger.stationId,
            chargerId: charger.id,
            connectorType: cType,
            capacity: capStr,
            status: 'Available',
          }).catch(() => {});
        }
      }
    }

    await this._syncOcppCoreForCharger(chargerData, charger);
    setAuditDiff({
      action: 'create_charger',
      targetId: String(charger.id),
      before: null,
      after: { id: charger.id, ocppId: charger.ocppId, stationId: charger.stationId, status: charger.status },
    });
    const finalResponse = { ...chargerData, ...charger, connectors: chargerData.connectors };
    if (finalResponse.image) finalResponse.image = this._getFullUrl(req, finalResponse.image);
    return finalResponse;
  }

  async getChargers(req) {
    const { Charger } = this.models;
    const Connector = this.repos.Connector;
    const requestedStationId = req?.query?.stationId || req?.query?.station_id;

    const scope = await this._getScope(req);
    let where = {};
    if (scope) {
      if (requestedStationId && requestedStationId !== 'ALL' && requestedStationId !== 'ALL_STATIONS') {
        where = { stationId: scope.stationIds.includes(requestedStationId) ? requestedStationId : '__none__' };
      } else {
        where = { stationId: { [Op.in]: scope.stationIds.length > 0 ? scope.stationIds : ['__none__'] } };
      }
    } else if (requestedStationId && requestedStationId !== 'ALL' && requestedStationId !== 'ALL_STATIONS') {
      where = { stationId: requestedStationId };
    }

    const chargers = await Charger.findAll({ where });
    const csMap = await getChargingStationsMap();
    const chargerOcppNames = Array.from(new Set(chargers.flatMap((c) => [c.id, c.ocppId, c.chargerId].filter(Boolean).map((x) => String(x).trim()))));
    const ocppConnectors = await Connector.findAll({
      where: chargerOcppNames.length > 0 ? { ocppConnectionName: { [Op.in]: chargerOcppNames } } : { id: -1 },
      order: [['connectorId', 'ASC']],
    }).catch(() => []);

    return chargers.map((c) => {
      const charger = { ...c };
      if (charger.image) charger.image = this._getFullUrl(req, charger.image);

      const chId = String(charger.ocppId || charger.id || '').trim();
      const chIdUpper = chId.toUpperCase();
      const chOcppUpper = String(charger.ocppId || '').toUpperCase().trim();
      const chDbIdUpper = String(charger.id || '').toUpperCase().trim();

      const ocppConnsForCharger = ocppConnectors
        .filter((oc) => {
          const ocName = String(oc.ocppConnectionName || '').toUpperCase().trim();
          return (ocName === chIdUpper || ocName === chOcppUpper || ocName === chDbIdUpper) && (oc.connectorId === undefined || Number(oc.connectorId) > 0);
        })
        .sort((a, b) => (Number(a.connectorId) || 0) - (Number(b.connectorId) || 0));

      const isControllerFaulted = ocppConnectors.some((oc) => {
        const ocName = String(oc.ocppConnectionName || '').toUpperCase().trim();
        const st = String(oc.status || '').toLowerCase();
        return (ocName === chIdUpper || ocName === chOcppUpper || ocName === chDbIdUpper) && Number(oc.connectorId) === 0 && ['faulted', 'faulty'].includes(st);
      });

      const csObj = csMap ? (csMap.get(chId) || csMap.get(String(charger.id).trim())) : undefined;
      const isCsHardwareOnline = Boolean(csObj?.isOnline === true && (!csObj.latestOcppMessageTimestamp || (Date.now() - new Date(csObj.latestOcppMessageTimestamp).getTime()) < 15 * 60 * 1000));
      const isOnline = isCsHardwareOnline || isChargerActuallyOnline(charger, csMap);
      const rawStatus = String(charger.status || '').toLowerCase().trim();

      const baseConns = (Array.isArray(charger.connectors) && charger.connectors.length > 0)
        ? charger.connectors
        : (ocppConnsForCharger.length > 0
          ? ocppConnsForCharger.map((_, i) => ({ connectorId: i + 1, connectorType: charger.connectorType || 'CCS2', maxPower: charger.power || 60 }))
          : [{ connectorId: 1, connectorType: charger.connectorType || 'CCS2', maxPower: charger.power || 60 }]);

      const mappedConnectors = baseConns.map((conn, idx) => {
        const ocppConn = ocppConnsForCharger.length > idx ? ocppConnsForCharger[idx] : null;
        const connId = ocppConn?.connectorId ?? conn.connectorId ?? conn.id ?? (idx + 1);
        const liveOcppStatus = ocppConn?.status || null;
        const cType = conn.connectorStandard || conn.connectorType || conn.plugType || conn.type || charger.connectorType || 'CCS2';

        let connStatus = 'Available';
        if (rawStatus === 'maintenance') connStatus = 'Maintenance';
        else if (isControllerFaulted || rawStatus === 'faulty' || rawStatus === 'faulted') connStatus = 'Faulted';
        else if (rawStatus === 'offline' || !isOnline) connStatus = 'Offline';
        else if (liveOcppStatus) {
          const lStat = String(liveOcppStatus).toLowerCase();
          if (['faulted', 'faulty'].includes(lStat)) connStatus = 'Faulted';
          else if (['unavailable', 'offline'].includes(lStat)) connStatus = 'Offline';
          else if (lStat === 'maintenance') connStatus = 'Maintenance';
          else if (['occupied', 'charging', 'preparing', 'suspendedev', 'suspendedevse'].includes(lStat)) connStatus = 'In Use';
          else connStatus = 'Available';
        } else if (conn.status) connStatus = conn.status;

        return { ...conn, connectorId: connId, gunNumber: idx + 1, type: cType, status: connStatus };
      });

      charger.connectors = mappedConnectors;
      if (mappedConnectors.length > 0) {
        const types = mappedConnectors
          .map((conn) => conn.connectorStandard || conn.plugType || conn.connectorType || conn.type)
          .filter((t) => t && String(t).trim() !== '' && !/^\d+$/.test(String(t).trim()) && !['--', '-', 'n/a', 'na', 'null', 'undefined', 'ac', 'dc'].includes(String(t).trim().toLowerCase()));
        if (types.length > 0) charger.connectorType = [...new Set(types)].join(', ');
      }
      if (charger.connectorType) {
        if (Array.isArray(charger.connectorType)) {
          const cleaned = charger.connectorType.filter((t) => t && !/^\d+$/.test(String(t).trim()) && !['--', '-', 'n/a', 'na', 'null', 'undefined', 'ac', 'dc'].includes(String(t).trim().toLowerCase()));
          charger.connectorType = cleaned.length > 0 ? [...new Set(cleaned)].join(', ') : 'CCS2';
        } else if (typeof charger.connectorType === 'string' && /^\d+$/.test(charger.connectorType.trim())) {
          charger.connectorType = 'CCS2';
        }
      }

      let totalPower = 0;
      mappedConnectors.forEach((conn) => {
        const p = Number(conn.maxPower || conn.power);
        if (!Number.isNaN(p)) totalPower += p;
      });
      if (totalPower > 0) charger.power = totalPower;

      const allFaulted = mappedConnectors.length > 0 && mappedConnectors.every((c) => c.status === 'Faulted');
      const allOffline = mappedConnectors.length > 0 && mappedConnectors.every((c) => c.status === 'Offline');
      const anyInUse = mappedConnectors.some((c) => c.status === 'In Use');
      const anyAvailable = mappedConnectors.some((c) => c.status === 'Available');

      let resolvedStatus = 'Offline';
      if (rawStatus === 'maintenance') resolvedStatus = 'Maintenance';
      else if (isControllerFaulted || allFaulted || ['faulty', 'faulted'].includes(rawStatus)) resolvedStatus = 'Faulted';
      else if (!isOnline || allOffline || ['offline', 'inactive', 'disabled'].includes(rawStatus)) resolvedStatus = 'Offline';
      else if (anyInUse && !anyAvailable) resolvedStatus = 'In Use';
      else if (isOnline || anyAvailable) resolvedStatus = 'Available';

      return {
        ...charger,
        status: resolvedStatus,
        isOnline,
        stationId: charger.stationId,
        voltage: charger.voltage || 230,
        current: charger.current || 32,
        temperature: charger.temperature || 45,
      };
    });
  }

  async getChargerById(requestedId) {
    const { Charger } = this.models;
    const charger = (await Charger.findByPk(requestedId)) || (await Charger.findOne({ where: { ocppId: requestedId } }));
    if (!charger) {
      const err = new Error(`Charger completely not found for: ${requestedId}. Searched PK and ocppId.`);
      err.statusCode = 404;
      throw err;
    }
    const chargerData = { ...charger };
    if (Array.isArray(chargerData.connectors) && chargerData.connectors.length > 0) {
      const types = chargerData.connectors
        .map((conn) => conn.connectorStandard || conn.plugType || conn.connectorType || conn.type)
        .filter((t) => t && String(t).trim() !== '' && !/^\d+$/.test(String(t).trim()) && !['--', '-', 'n/a', 'na', 'null', 'undefined', 'ac', 'dc'].includes(String(t).trim().toLowerCase()));
      if (types.length > 0) chargerData.connectorType = [...new Set(types)].join(', ');
      let totalPower = 0;
      chargerData.connectors.forEach((conn) => {
        const p = Number(conn.maxPower || conn.power);
        if (!Number.isNaN(p)) totalPower += p;
      });
      if (totalPower > 0) chargerData.power = totalPower;
    }
    if (chargerData.connectorType) {
      if (Array.isArray(chargerData.connectorType)) {
        const cleaned = chargerData.connectorType.filter((t) => t && !/^\d+$/.test(String(t).trim()) && !['--', '-', 'n/a', 'na', 'null', 'undefined', 'ac', 'dc'].includes(String(t).trim().toLowerCase()));
        chargerData.connectorType = cleaned.length > 0 ? [...new Set(cleaned)].join(', ') : 'CCS2';
      } else if (typeof chargerData.connectorType === 'string' && /^\d+$/.test(chargerData.connectorType.trim())) {
        chargerData.connectorType = 'CCS2';
      }
    }

    chargerData.healthMetrics = [
      { name: 'Cooling System', status: 'Optimal', value: '32°C' },
      { name: 'Connector 1', status: 'Available', value: 'Online' },
      { name: 'Connector 2', status: 'Charging', value: '45kW' },
      { name: 'Network', status: 'Stable', value: '99.9%' },
    ];
    chargerData.errors = [{ code: 'E-001', message: 'Network timeout', timestamp: new Date(Date.now() - 86400000).toISOString(), status: 'Resolved' }];
    chargerData.usage = [
      { date: '2026-07-01', sessions: 12, energy: 240 },
      { date: '2026-07-02', sessions: 15, energy: 310 },
      { date: '2026-07-03', sessions: 10, energy: 205 },
      { date: '2026-07-04', sessions: 18, energy: 380 },
      { date: '2026-07-05', sessions: 14, energy: 290 },
      { date: '2026-07-06', sessions: 20, energy: 410 },
      { date: '2026-07-07', sessions: 8, energy: 150 },
    ];
    chargerData.history = [
      { id: 'S-1001', user: 'Rahul S.', duration: '45 min', energy: '32 kWh', cost: '₹480', status: 'Completed', date: new Date(Date.now() - 3600000).toISOString() },
      { id: 'S-1002', user: 'Amit K.', duration: '20 min', energy: '15 kWh', cost: '₹225', status: 'Completed', date: new Date(Date.now() - 7200000).toISOString() },
      { id: 'S-1003', user: 'Priya M.', duration: '60 min', energy: '45 kWh', cost: '₹675', status: 'Completed', date: new Date(Date.now() - 14400000).toISOString() },
    ];
    if (!chargerData.inputVoltage && chargerData.voltage) chargerData.inputVoltage = chargerData.voltage;
    if (chargerData.inputVoltage && !chargerData.voltage) chargerData.voltage = chargerData.inputVoltage;
    return chargerData;
  }

  async enrichBookings(bookings = []) {
    if (!bookings.length) return [];
    const { User, Station, Charger, Vehicle } = this.models;

    const userIds = [...new Set(bookings.map((b) => b.userId).filter(Boolean))];
    const stationIds = [...new Set(bookings.map((b) => b.stationId).filter(Boolean))];
    const chargerIds = [...new Set(bookings.map((b) => b.chargerId).filter(Boolean))];
    const vehicleIds = [...new Set(bookings.map((b) => b.vehicleId).filter(Boolean))];

    const [users, stations, chargers, vehicles] = await Promise.all([
      userIds.length ? User.findAll({ where: { id: { [Op.in]: userIds } } }) : [],
      stationIds.length ? Station.findAll({ where: { id: { [Op.in]: stationIds } } }) : [],
      chargerIds.length ? Charger.findAll({ where: { id: { [Op.in]: chargerIds } } }) : [],
      vehicleIds.length ? Vehicle.findAll({ where: { id: { [Op.in]: vehicleIds } } }).catch(() => []) : [],
    ]);

    const userMap = new Map(users.map((u) => [String(u.id), u]));
    const stationMap = new Map(stations.map((s) => [String(s.id), s]));
    const chargerMap = new Map(chargers.map((c) => [String(c.id), c]));
    const vehicleMap = new Map(vehicles.map((v) => [String(v.id), v]));

    return bookings.map((raw) => {
      const user = userMap.get(String(raw.userId));
      const station = stationMap.get(String(raw.stationId));
      const charger = chargerMap.get(String(raw.chargerId));
      const vehicle = vehicleMap.get(String(raw.vehicleId));

      const slotDate = raw.slotDate || (raw.startTime ? new Date(raw.startTime).toISOString().split('T')[0] : null);
      let slotTime = raw.slotTime;
      if (!slotTime && raw.startTime) {
        const st = new Date(raw.startTime);
        const startH = `${String(st.getHours()).padStart(2, '0')}:${String(st.getMinutes()).padStart(2, '0')}`;
        if (raw.endTime) {
          const et = new Date(raw.endTime);
          slotTime = `${startH} - ${String(et.getHours()).padStart(2, '0')}:${String(et.getMinutes()).padStart(2, '0')}`;
        } else {
          slotTime = startH;
        }
      }

      const metrics = calculateSessionMetrics(raw, station);
      const isCompleted = String(raw.status || '').toLowerCase() === 'completed';
      const isCancelled = String(raw.status || '').toLowerCase() === 'cancelled';
      const energyVal = Number(metrics.unitsConsumed || raw.energyDelivered || raw.energy || 0);

      let settledTotal = 0;
      if (isCompleted) settledTotal = Number(raw.actualAmount != null && raw.actualAmount !== '' ? raw.actualAmount : (raw.currentCost || 0));
      else if (isCancelled) settledTotal = Number(raw.actualAmount != null && raw.actualAmount !== '' && Number(raw.actualAmount) > 0 ? raw.actualAmount : 0);
      else settledTotal = Number(raw.currentCost != null ? raw.currentCost : (raw.amountReserved || raw.amount || 0));

      const gstPercent = Number(raw.gstPercent ?? 18);
      const rawGst = raw.gstAmount != null && Number(raw.gstAmount) > 0
        ? Number(raw.gstAmount)
        : (settledTotal > 0 ? Math.round((settledTotal - settledTotal / (1 + gstPercent / 100)) * 100) / 100 : 0);
      const baseCost = Math.max(0, Math.round((settledTotal - rawGst) * 100) / 100);
      const rateVal = Number(raw.ratePerKwh || metrics.ratePerKwh || 18);
      const realCarSoc = (raw.chargePercent != null && Number(raw.chargePercent) > 0) ? Number(raw.chargePercent) : null;

      const chargerOcppId = charger?.ocppId || charger?.name || raw.chargerId || 'CHG-1';
      let bookingConnectorName = null;
      const rawConnId = raw.connectorId != null ? Number(raw.connectorId) : null;
      const chargerConnectors = Array.isArray(charger?.connectors) ? charger.connectors : [];
      if (rawConnId !== null && chargerConnectors.length > 0) {
        const matched = chargerConnectors.find((c) => Number(c.connectorId ?? c.id) === rawConnId);
        if (matched && typeof matched.name === 'string' && matched.name.trim() !== '') bookingConnectorName = matched.name.trim();
      }
      const bookingChargerDisplay = bookingConnectorName ? `${chargerOcppId} · ${bookingConnectorName}` : chargerOcppId;

      const rawUserPhone = raw.customerPhone || raw.customerMobile || raw.userPhone || raw.mobile || raw.phone || raw.phoneNumber
        || user?.mobile || user?.phone || user?.phoneNumber || user?.contact || user?.mobileNumber || null;
      const rawUserEmail = raw.customerEmail || raw.userEmail || raw.email || user?.email || null;
      const rawUserName = raw.customerName || raw.userName || user?.name || user?.username || (raw.userId === 'RFID_USER' ? 'RFID Driver' : raw.userId) || 'EV Driver';
      const rawUserCategory = raw.customerCategory || raw.category || raw.accountType || user?.accountType || user?.category || user?.role || 'Individual';

      const chargerPower = charger?.power || charger?.powerCapacity || charger?.powerRating || raw.power || 150;
      const cleanChargerType = charger?.type || charger?.chargerType || (Number(chargerPower) >= 30 ? 'DC' : 'AC');

      let cleanConnectorType = (typeof raw.connectorType === 'object' ? raw.connectorType?.name : raw.connectorType) || charger?.connectorStandard || charger?.plugType;
      if (!cleanConnectorType || /\bgun\s*\d*\b/i.test(String(cleanConnectorType)) || String(cleanConnectorType).toLowerCase().includes('charger')) {
        const cType = charger?.connectorType;
        const cTypeStr = Array.isArray(cType) ? cType.join(', ') : String(cType || '');
        cleanConnectorType = (cTypeStr && !/\bgun/i.test(cTypeStr) && !cTypeStr.toLowerCase().includes('charger')) ? cTypeStr : (Number(chargerPower) >= 30 ? 'CCS2' : 'Type 2');
      }
      cleanConnectorType = String(cleanConnectorType || '').replace(/["'[\]]/g, '').trim() || (Number(chargerPower) >= 30 ? 'CCS2' : 'Type 2');

      const outputPrefix = (cleanChargerType.toUpperCase().includes('DC') || Number(chargerPower) >= 30) ? 'DC' : 'AC';
      const resolvedTypeDisplay = (cleanConnectorType.toUpperCase().startsWith('DC') || cleanConnectorType.toUpperCase().startsWith('AC'))
        ? cleanConnectorType
        : `${outputPrefix} (${cleanConnectorType})`;
      const resolvedGunName = bookingConnectorName || (raw.connectorId ? `GUN-${raw.connectorId}` : 'GUN-1');

      let resolvedVehicleModel = raw.vehicleModel || user?.vehicleModel;
      let resolvedVehiclePlate = raw.vehiclePlate || raw.vehicleNumber || null;
      if (vehicle) {
        const brand = vehicle.brand ? String(vehicle.brand).trim() : '';
        const model = vehicle.model ? String(vehicle.model).trim() : '';
        resolvedVehicleModel = brand && model ? (model.toLowerCase().includes(brand.toLowerCase()) ? model : `${brand} ${model}`) : (model || brand || vehicle.name || resolvedVehicleModel || 'EV Vehicle');
        resolvedVehiclePlate = vehicle.vehicleNumber || vehicle.registrationNumber || vehicle.plateNumber || resolvedVehiclePlate;
      }
      if (!resolvedVehicleModel) resolvedVehicleModel = 'EV Vehicle';

      return {
        ...raw,
        userName: rawUserName,
        customer: rawUserName,
        customerPhone: rawUserPhone,
        customerEmail: rawUserEmail,
        email: rawUserEmail,
        customerCategory: rawUserCategory,
        accountType: rawUserCategory,
        category: rawUserCategory,
        stationName: station?.name || station?.stationName || raw.stationId,
        chargerLabel: charger?.ocppId || charger?.name || raw.chargerId || 'CHG-1',
        charger: bookingChargerDisplay,
        gunId: resolvedGunName,
        gunLabel: resolvedGunName,
        date: slotDate,
        slot: slotTime,
        userEmail: rawUserEmail,
        userPhone: rawUserPhone,
        userWallet: user?.walletBalance ?? null,
        vehicleModel: resolvedVehicleModel,
        vehiclePlate: resolvedVehiclePlate,
        vehicleNumber: resolvedVehiclePlate,
        connectorLabel: cleanConnectorType,
        chargerType: resolvedTypeDisplay,
        chargerCapacity: `${chargerPower} kW`,
        battery: realCarSoc,
        batteryLevel: realCarSoc,
        chargePercent: Number(metrics.percentComplete) || 0,
        percentComplete: Number(metrics.percentComplete) || 0,
        vehicleBatterySoC: realCarSoc,
        units: `${energyVal.toFixed(1)} kWh`,
        power: raw.power || chargerPower || 30,
        speed: raw.speed || 'Fast',
        rate: rateVal,
        cost: `₹${baseCost.toFixed(2)}`,
        tax: `₹${rawGst.toFixed(2)}`,
        totalAmount: `${settledTotal.toFixed(2)}`,
        paymentMethodLabel: raw.paymentMethod || raw.paidFrom || 'Wallet',
        txnId: raw.transactionId || null,
        linkedTxDbId: raw.linkedTxDbId != null ? Number(raw.linkedTxDbId) : null,
        paymentStatusLabel: raw.paymentStatus || 'pending',
        energyKwh: energyVal,
        durationMin: raw.durationMinutes ?? null,
        startSoc: raw.initialBattery ?? null,
        endSoc: raw.finalBattery ?? null,
      };
    });
  }

  async getChargerActivity(req) {
    const { Charger, Booking } = this.models;
    const Transaction = this.repos.Transaction;
    const requestedId = req?.params?.id;
    if (!requestedId) {
      const err = new Error('Charger ID is required');
      err.statusCode = 400;
      throw err;
    }

    let charger = (await Charger.findByPk(requestedId)) || (await Charger.findOne({ where: { ocppId: requestedId } })) || (await Charger.findOne({ where: { name: requestedId } }));
    const cleanReqId = String(requestedId).replace(/^CHG-/i, '').trim();
    if (!charger && cleanReqId) {
      charger = await Charger.findOne({
        where: {
          [Op.or]: [
            { id: cleanReqId },
            { id: `CHG-${cleanReqId}` },
            { ocppId: cleanReqId },
            { ocppId: `CHG-${cleanReqId}` },
            { name: cleanReqId },
            { name: `CHG-${cleanReqId}` },
          ],
        },
      });
    }
    if (!charger) {
      const err = new Error(`Charger not found for ID: ${requestedId}`);
      err.statusCode = 404;
      throw err;
    }

    const scope = await this._getScope(req);
    if (scope && (!charger.stationId || !scope.stationIds.includes(String(charger.stationId)))) {
      const err = new Error('Access denied: charger belongs to an unassigned station');
      err.statusCode = 403;
      throw err;
    }

    const page = Math.max(1, parseInt(String(req?.query?.page || '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(String(req?.query?.limit || '20'), 10) || 20));
    const offset = (page - 1) * limit;
    const status = String(req?.query?.status || 'all').toLowerCase();

    const chargerIdentifiers = new Set();
    [charger.id, charger.ocppId, charger.name, requestedId].filter(Boolean).forEach((idVal) => {
      const str = String(idVal).trim();
      chargerIdentifiers.add(str);
      const withoutPrefix = str.replace(/^CHG-/i, '').trim();
      if (withoutPrefix) {
        chargerIdentifiers.add(withoutPrefix);
        chargerIdentifiers.add(`CHG-${withoutPrefix}`);
      }
    });
    const idList = Array.from(chargerIdentifiers);
    const orConditions = [{ chargerId: { [Op.in]: idList } }];
    if (charger.name) orConditions.push({ connectorName: charger.name });
    if (charger.stationId && charger.name) orConditions.push({ stationId: charger.stationId, connectorName: charger.name });

    const bookingWhere = { [Op.or]: orConditions };
    if (status === 'live') {
      bookingWhere[Op.or] = [
        { isLive: true },
        { status: { [Op.in]: ['charging', 'active', 'ongoing', 'in_progress', 'started', 'Occupied'] } },
      ];
    } else if (status === 'completed') {
      bookingWhere.status = { [Op.in]: ['completed', 'Completed'] };
    }

    const { count, rows: bookings } = await Booking.findAndCountAll({ where: bookingWhere, limit, offset, order: [['createdAt', 'DESC']] });
    const enriched = await this.enrichBookings(bookings);
    const activityData = enriched.map((b) => {
      const energyKwh = typeof b.energyKwh === 'number' ? b.energyKwh : Number(b.energy || 0);
      const durationMinutes = b.durationMin != null ? Number(b.durationMin) : (b.durationMinutes != null ? Number(b.durationMinutes) : null);
      const durationLabel = durationMinutes != null && !Number.isNaN(durationMinutes) ? `${durationMinutes} mins` : (b.isLive ? 'Ongoing' : '—');
      return {
        id: b.id,
        bookingId: b.id,
        sessionId: b.sessionId || b.transactionId || b.id,
        linkedTxDbId: b.linkedTxDbId != null ? Number(b.linkedTxDbId) : null,
        chargerId: b.chargerId,
        stationId: b.stationId,
        stationName: b.stationName,
        userName: b.userName || 'EV Driver',
        customerPhone: b.customerPhone || null,
        vehicleModel: b.vehicleModel || 'EV Vehicle',
        vehiclePlate: b.vehiclePlate || null,
        vehicle: b.vehicleModel ? (b.vehiclePlate ? `${b.vehicleModel} (${b.vehiclePlate})` : b.vehicleModel) : 'EV Vehicle',
        connectorId: b.connectorId || null,
        connectorName: b.connectorLabel || b.connectorName || 'Connector',
        energyKwh: Number(energyKwh.toFixed(2)),
        energy: `${energyKwh.toFixed(1)} kWh`,
        units: `${energyKwh.toFixed(1)} kWh`,
        durationMinutes,
        durationLabel,
        duration: durationLabel,
        cost: b.cost || '₹0.00',
        status: b.status || (b.isLive ? 'Charging' : 'Completed'),
        isLive: Boolean(b.isLive),
        startTime: b.startTime || b.createdAt,
        startTimeIso: (b.startTime || b.createdAt) ? new Date(b.startTime || b.createdAt).toISOString() : null,
        endTime: b.endTime || null,
        endTimeIso: b.endTime ? new Date(b.endTime).toISOString() : null,
        timestamp: b.startTime ? new Date(b.startTime).toLocaleString() : (b.createdAt ? new Date(b.createdAt).toLocaleString() : '—'),
        createdAt: b.createdAt,
      };
    });

    if (offset === 0 && Transaction) {
      const activeTxs = await Transaction.findAll({
        where: { isActive: true, ocppConnectionName: { [Op.in]: idList } },
        order: [['createdAt', 'DESC']],
      }).catch(() => []);
      for (const rawTx of activeTxs) {
        const txId = String(rawTx.transactionId || rawTx.id);
        const rawTxDbId = rawTx.id != null ? Number(rawTx.id) : null;
        const alreadyInList = activityData.some((a) =>
          String(a.id) === txId || String(a.sessionId) === txId || String(a.bookingId) === txId || (rawTxDbId !== null && Number(a.linkedTxDbId) === rawTxDbId)
        );
        if (!alreadyInList) {
          const txEnergy = Number(rawTx.totalKwh || 0);
          const txDuration = rawTx.timeSpentCharging ? Math.round(rawTx.timeSpentCharging / 60) : 1;
          activityData.unshift({
            id: rawTx.transactionId || `TX-${rawTx.id}`,
            bookingId: rawTx.transactionId || `TX-${rawTx.id}`,
            sessionId: rawTx.transactionId,
            linkedTxDbId: rawTxDbId,
            chargerId: charger.id,
            stationId: charger.stationId,
            stationName: rawTx.stationName || 'Charging Station',
            userName: rawTx.customData?.userName || 'EV Driver',
            customerPhone: null,
            vehicleModel: 'EV Vehicle',
            vehiclePlate: null,
            vehicle: 'EV Vehicle',
            connectorId: rawTx.connectorId || null,
            connectorName: null,
            energyKwh: Number(txEnergy.toFixed(2)),
            energy: `${txEnergy.toFixed(1)} kWh`,
            units: `${txEnergy.toFixed(1)} kWh`,
            durationMinutes: txDuration,
            durationLabel: `${txDuration} mins`,
            duration: `${txDuration} mins`,
            cost: `₹${Number(rawTx.totalCost || 0).toFixed(2)}`,
            status: 'Charging',
            isLive: true,
            startTime: rawTx.createdAt || new Date(),
            startTimeIso: new Date(rawTx.createdAt || new Date()).toISOString(),
            endTime: null,
            endTimeIso: null,
            timestamp: rawTx.createdAt ? new Date(rawTx.createdAt).toLocaleString() : new Date().toLocaleString(),
            createdAt: rawTx.createdAt || new Date(),
          });
        }
      }
    }

    return {
      success: true,
      statusCode: 200,
      data: activityData,
      meta: { page, limit, total: count, totalPages: Math.ceil(count / limit) || 1 },
    };
  }

  async updateCharger(requestedId, body = {}) {
    const { Charger, ConnectorType, ChargerType } = this.models;
    const Connector = this.repos.Connector;
    const charger = (await Charger.findByPk(requestedId)) || (await Charger.findOne({ where: { ocppId: requestedId } }));
    if (!charger) {
      const err = new Error('Charger not found');
      err.statusCode = 404;
      throw err;
    }

    const { id: _id, ...updateFields } = body || {};
    if (!updateFields.connectorType && updateFields.model && !/^\d+$/.test(String(updateFields.model).trim()) && !['--', '-', 'n/a', 'na', 'null', 'undefined', 'ac', 'dc'].includes(String(updateFields.model).trim().toLowerCase())) {
      updateFields.connectorType = updateFields.model;
    }
    if (updateFields.connectorType !== undefined) {
      let cleanTypes = typeof updateFields.connectorType === 'string'
        ? updateFields.connectorType.split(',').map((s) => s.trim())
        : (Array.isArray(updateFields.connectorType) ? updateFields.connectorType.map((s) => String(s).trim()) : []);
      cleanTypes = cleanTypes.filter((s) => s && !/^\d+$/.test(s) && !['--', '-', 'n/a', 'na', 'null', 'undefined', 'ac', 'dc'].includes(s.toLowerCase()));
      if (cleanTypes.length > 0) updateFields.connectorType = cleanTypes;
      else delete updateFields.connectorType;
    }
    if (updateFields.model && /^\d+$/.test(String(updateFields.model).trim())) delete updateFields.model;

    if (Array.isArray(updateFields.connectors) && updateFields.connectors.length > 0) {
      updateFields.connectors = updateFields.connectors.map((c) => {
        let ct = c.connectorType || c.plugType || c.type || c.connectorStandard || '';
        if (/^\d+$/.test(String(ct).trim()) || ['--', '-', 'n/a', 'na', 'null', 'undefined', 'ac', 'dc'].includes(String(ct).trim().toLowerCase())) {
          ct = (Array.isArray(updateFields.connectorType) && updateFields.connectorType.length > 0) ? updateFields.connectorType[0] : 'CCS2';
        }
        return { ...c, connectorType: ct, plugType: ct };
      });
    }

    const updated = await Charger.updateByPk(charger.id, updateFields);
    setAuditDiff({
      action: 'update_charger',
      targetId: String(charger.id),
      before: { status: charger.status, model: charger.model, power: charger.power, ocppId: charger.ocppId },
      after: {
        status: updated?.status ?? updateFields.status ?? charger.status,
        model: updated?.model ?? updateFields.model ?? charger.model,
        power: updated?.power ?? updateFields.power ?? charger.power,
        ocppId: updated?.ocppId ?? updateFields.ocppId ?? charger.ocppId,
      },
    });

    if (Array.isArray(updateFields.connectors) && updateFields.connectors.length > 0) {
      const existingConnTypes = await ConnectorType.findAll({ where: { chargerId: charger.id } });
      for (let i = 0; i < updateFields.connectors.length; i++) {
        const conn = updateFields.connectors[i];
        let cType = conn.connectorType || conn.plugType || conn.type || conn.connectorStandard || (Array.isArray(updateFields.connectorType) ? updateFields.connectorType[0] : updateFields.connectorType);
        if (cType && (/^\d+$/.test(String(cType).trim()) || ['--', '-', 'n/a', 'na', 'null', 'undefined', 'ac', 'dc'].includes(String(cType).trim().toLowerCase()))) {
          cType = (Array.isArray(updateFields.connectorType) && updateFields.connectorType.length > 0) ? updateFields.connectorType[0] : 'CCS2';
        }
        if (cType) {
          const cap = conn.maxPower || conn.power || 0;
          const capStr = cap ? (String(cap).toLowerCase().includes('kw') ? String(cap) : `${cap} kW`) : null;
          let connStatus = 'Available';
          if (conn.status) {
            const s = String(conn.status).toLowerCase();
            if (['occupied', 'charging'].includes(s)) connStatus = 'Occupied';
            else if (['unavailable', 'inactive'].includes(s)) connStatus = 'Unavailable';
            else if (s === 'faulted') connStatus = 'Faulted';
          }
          if (i < existingConnTypes.length) {
            await ConnectorType.updateByPk(existingConnTypes[i].id, { connectorType: cType, capacity: capStr, status: connStatus });
          } else {
            await ConnectorType.create({ id: crypto.randomUUID(), stationId: charger.stationId, chargerId: charger.id, connectorType: cType, capacity: capStr, status: connStatus });
          }
        }
        const actualConnId = (conn.connectorId && conn.connectorId < 10) ? Number(conn.connectorId) : (i + 1);
        const cap = conn.maxPower || conn.power || 0;
        const maxPowerWatts = cap ? Number(String(cap).replace(/[^0-9.]/g, '')) * 1000 : 0;
        const dbConn = await Connector.findOne({ where: { ocppConnectionName: updated.ocppId, connectorId: actualConnId } }).catch(() => null);
        if (dbConn) {
          await Connector.updateByPk(dbConn.id, { maximumPowerWatts: maxPowerWatts, type: conn.connectorType || conn.connectorStandard || cType, status: 'Available' }).catch(() => {});
        }
      }
      if (existingConnTypes.length > updateFields.connectors.length) {
        const extraIds = existingConnTypes.slice(updateFields.connectors.length).map((e) => e.id);
        await ConnectorType.deleteAll({ id: extraIds });
      }
    }

    if (updateFields.type) {
      await ChargerType.deleteAll({ chargerId: charger.id });
      await ChargerType.create({ id: crypto.randomUUID(), stationId: updated.stationId, chargerId: charger.id, chargerType: updateFields.type });
    }

    await this._syncOcppCoreForCharger({ ...updated, ...updateFields }, updated);
    return updated;
  }

  async deleteCharger(requestedId) {
    const { Charger, ChargerType, ConnectorType } = this.models;
    const { ChargingStation, Connector } = this.repos;
    const charger = (await Charger.findByPk(requestedId)) || (await Charger.findOne({ where: { ocppId: requestedId } }));
    if (!charger) {
      const err = new Error('Charger not found');
      err.statusCode = 404;
      throw err;
    }
    const connName = charger.ocppId || charger.id;
    await Charger.updateByPk(charger.id, { status: 'Deleted' });
    await ChargerType.updateAll({ status: 'Deleted' }, { chargerId: charger.id }).catch(() => {});
    await ConnectorType.updateAll({ status: 'Deleted' }, { chargerId: charger.id }).catch(() => {});
    if (connName) {
      await ChargingStation.updateAll({ isOnline: false, status: 'Deleted' }, { ocppConnectionName: connName }).catch(() => {});
      await Connector.updateAll({ status: 'Deleted' }, { ocppConnectionName: connName }).catch(() => {});
    }
    setAuditDiff({
      action: 'delete_charger',
      targetId: String(charger.id),
      before: { id: charger.id, ocppId: charger.ocppId, status: charger.status },
      after: { id: charger.id, status: 'Deleted' },
    });
    return { message: 'Charger deleted successfully' };
  }

  async dispatchChangeAvailability(ocppCandidates, targetStatus, connectorId) {
    const { ChargingStation } = this.repos;
    const uniqueCandidates = Array.from(new Set(ocppCandidates.filter(Boolean).map((x) => String(x).trim()).filter(Boolean)));
    if (uniqueCandidates.length === 0) return { dispatched: false, reason: 'No OCPP identifier found for charger' };

    const lower = String(targetStatus || '').toLowerCase().trim();
    const isOperative = ['online', 'available', 'active', 'operational', 'standby'].includes(lower);
    const operationalStatus = isOperative ? 'Operative' : 'Inoperative';
    const targetConnId = connectorId != null && Number(connectorId) > 0 ? Math.floor(Number(connectorId)) : 0;

    let matchedName = null;
    let protocol = null;
    for (const cand of uniqueCandidates) {
      const connStr = await this.cache?.get(createIdentifier(1, cand), CacheNamespace.Connections).catch(() => null);
      if (connStr) {
        try {
          const parsed = typeof connStr === 'string' ? JSON.parse(connStr) : connStr;
          if (parsed?.protocol) {
            matchedName = cand;
            protocol = parsed.protocol;
            break;
          }
        } catch { /* ignore */ }
      }
    }

    if (!matchedName || !protocol) {
      const cs = await ChargingStation.findOne({ where: { ocppConnectionName: { [Op.in]: uniqueCandidates } } }).catch(() => null);
      return { dispatched: false, protocol: cs?.protocol, reason: 'Charger is not connected over WebSocket (DB updated only)' };
    }

    if (!this.ocppSendCall) {
      return { dispatched: false, protocol, connectionName: matchedName, reason: 'OCPP dispatcher unavailable (DB updated only)' };
    }

    const is16 = protocol === OCPPVersion.OCPP1_6 || String(protocol).includes('1.6');
    const payload = is16
      ? { connectorId: targetConnId, type: operationalStatus }
      : targetConnId > 0 ? { operationalStatus, evse: { id: targetConnId } } : { operationalStatus };

    const correlationId = crypto.randomUUID();
    try {
      const confirmation = await this.ocppSendCall(matchedName, 1, protocol, OCPP_CallAction.ChangeAvailability, payload, undefined, correlationId);
      if (!confirmation || confirmation.success === false) {
        return { dispatched: false, protocol, connectionName: matchedName, reason: String(confirmation?.payload || 'Failed to send ChangeAvailability command') };
      }

      for (let attempt = 0; attempt < 12; attempt++) {
        await new Promise((r) => setTimeout(r, 200));
        const cachedResp =
          (await this.cache?.get(`change_avail:${correlationId}`, CacheNamespace.Other).catch(() => null)) ||
          (await this.cache?.get(correlationId, matchedName).catch(() => null));
        if (cachedResp) {
          try {
            const parsedResp = JSON.parse(cachedResp);
            const respStatus = String(parsedResp?.status || 'Accepted');
            return {
              dispatched: true,
              accepted: respStatus === 'Accepted' || respStatus === 'Scheduled',
              chargerResponse: respStatus,
              protocol,
              connectionName: matchedName,
              statusInfo: parsedResp?.statusInfo,
            };
          } catch {
            return { dispatched: true, accepted: true, chargerResponse: 'Dispatched', protocol, connectionName: matchedName };
          }
        }
      }

      return {
        dispatched: true,
        accepted: true,
        chargerResponse: 'Dispatched',
        protocol,
        connectionName: matchedName,
        reason: 'Command sent to charger; awaiting response',
      };
    } catch (err) {
      return {
        dispatched: false,
        protocol,
        connectionName: matchedName,
        reason: String(err?.message || err || 'OCPP ChangeAvailability dispatch failed'),
      };
    }
  }

  async updateSuperadminChargerStatus(chargerId, body = {}) {
    const { Charger, ConnectorType } = this.models;
    const { status, connectorType } = body || {};
    if (connectorType) {
      const connectors = await ConnectorType.findAll({ where: { chargerId } }).catch(() => []);
      const targetType = String(connectorType).toLowerCase() === 'single' ? 'Type 2' : connectorType;
      const norm = String(targetType).replace(/["']/g, '').trim().toLowerCase();
      let updated = false;
      for (const conn of connectors) {
        if (String(conn.connectorType || '').replace(/["']/g, '').trim().toLowerCase() === norm) {
          await ConnectorType.updateByPk(conn.id, { status }).catch(() => {});
          updated = true;
        }
      }
      if (!updated && connectors.length > 0) {
        await ConnectorType.updateAll({ status }, { chargerId, connectorType: targetType }).catch(() => {});
      }
    } else if (status) {
      const charger = (await Charger.findByPk(chargerId)) || (await Charger.findOne({ where: { ocppId: chargerId } }));
      if (charger) {
        await Charger.updateByPk(charger.id, { status }).catch(() => {});
        setAuditDiff({
          action: 'superadmin_charger_status',
          targetId: String(charger.id),
          before: { status: charger.status },
          after: { status },
        });
      }
    }
    return { message: 'Status updated successfully' };
  }

  async updateChargerStatus(requestedId, body = {}) {
    const { Charger, ConnectorType } = this.models;
    const { ChargingStation, Connector } = this.repos;
    const charger = (await Charger.findByPk(requestedId)) || (await Charger.findOne({ where: { ocppId: requestedId } }));
    if (!charger) {
      const err = new Error('Charger not found');
      err.statusCode = 404;
      throw err;
    }
    const { status, connectorId: rawConnectorId, connectorStatus: reqConnectorStatus } = body || {};
    if (!status) {
      const err = new Error('Status field is required');
      err.statusCode = 400;
      throw err;
    }

    const targetConnectorId = rawConnectorId != null && !Number.isNaN(Number(rawConnectorId)) && Number(rawConnectorId) > 0
      ? Math.floor(Number(rawConnectorId))
      : 0;

    const lowerStatus = String(status).toLowerCase().trim();
    const isOnline = ['online', 'available', 'active', 'operational', 'standby'].includes(lowerStatus);
    const chargerFinalStatus = isOnline ? 'online' : lowerStatus;
    const connectorFinalStatus = reqConnectorStatus || (isOnline ? 'Available' : (lowerStatus.charAt(0).toUpperCase() + lowerStatus.slice(1)));

    const patch = {};
    if (Array.isArray(charger.connectors) && charger.connectors.length > 0) {
      patch.connectors = charger.connectors.map((c, idx) => {
        const cId = Number(c.connectorId ?? c.id ?? (idx + 1));
        return (targetConnectorId === 0 || cId === targetConnectorId) ? { ...c, status: connectorFinalStatus } : c;
      });
    }
    if (targetConnectorId === 0) patch.status = chargerFinalStatus;
    else if (isOnline) patch.status = 'online';

    const updated = await Charger.updateByPk(charger.id, patch);
    setAuditDiff({
      action: 'update_charger_status',
      targetId: String(charger.id),
      before: { status: charger.status },
      after: { status: updated.status, connectorId: targetConnectorId, connectorStatus: connectorFinalStatus },
    });

    const connName = charger.ocppId || charger.id;
    if (connName) {
      if (targetConnectorId === 0) {
        await ChargingStation.updateAll({ isOnline, status: isOnline ? 'Online' : connectorFinalStatus }, { ocppConnectionName: connName }).catch(() => {});
        await Connector.updateAll({ status: connectorFinalStatus }, { ocppConnectionName: connName }).catch(() => {});
      } else {
        await Connector.updateAll({ status: connectorFinalStatus }, { ocppConnectionName: connName, connectorId: targetConnectorId }).catch(() => {});
      }
    }
    if (targetConnectorId === 0) {
      await ConnectorType.updateAll({ status: connectorFinalStatus }, { chargerId: charger.id }).catch(() => {});
    }
    invalidateChargingStationsMapCache();

    const ocppSync = await this.dispatchChangeAvailability([charger.ocppId, charger.id, requestedId], status, targetConnectorId);
    const eventPayload = {
      stationId: charger.stationId,
      chargerId: charger.id,
      status: isOnline ? 'Online' : (chargerFinalStatus.charAt(0).toUpperCase() + chargerFinalStatus.slice(1)),
      connectorStatus: connectorFinalStatus,
      connectorId: targetConnectorId,
      ocppSync,
    };
    this.liveSessionEmitter?.emit?.('station_status_change', eventPayload);
    if (targetConnectorId === 0) {
      if (isOnline) this.liveSessionEmitter?.emit?.('charger_connected', eventPayload);
      else if (chargerFinalStatus === 'offline') this.liveSessionEmitter?.emit?.('charger_disconnected', eventPayload);
    }

    return { success: true, message: 'Charger status updated successfully', status: updated.status, charger: updated, ocppSync };
  }

  async getChargersStatus() {
    const chargers = await this.models.Charger.findAll();
    const csMap = await getChargingStationsMap();
    const active = chargers.filter((c) => isChargerActuallyOnline(c, csMap)).length;
    return { total: chargers.length, active, faulty: chargers.length - active };
  }

  async purgeChargerData(chargerId) {
    const { Booking, WalletTransaction, Refund } = this.models;
    const bookings = await Booking.findAll({
      where: { [Op.or]: [{ chargerId }, { chargerId: { [Op.iLike]: `%${chargerId}%` } }] },
      attributes: ['id'],
    });
    const bookingIds = bookings.map((b) => b.id);
    if (bookingIds.length > 0) {
      await WalletTransaction.deleteAll({ reference: bookingIds }).catch(() => {});
      await Refund.deleteAll({ bookingId: bookingIds }).catch(() => {});
      await Booking.deleteAll({ id: bookingIds }).catch(() => {});
    }
    await Booking.deleteAll({ chargerId }).catch(() => {});
    return {
      message: `All bookings, transactions, and session activity for charger ${chargerId} have been permanently deleted while preserving charger and connector configs.`,
      deletedBookingsCount: bookingIds.length,
    };
  }

  // ---- BOOKINGS & LIVE SESSIONS ----

  async getOperationsBookings(req) {
    const { Booking } = this.models;
    const scope = await this._getScope(req);
    if (scope) {
      const stationIds = scope.stationIds || [];
      const ownerIds = scope.ownerIds || [];
      const adminKeys = scope.adminKeys || (scope.adminId ? [scope.adminId] : []);
      const conditions = [];
      if (scope.isStationOwner) {
        if (ownerIds.length > 0) conditions.push({ ownerId: { [Op.in]: ownerIds } });
        if (stationIds.length > 0) conditions.push({ stationId: { [Op.in]: stationIds } });
      } else {
        if (adminKeys.length > 0) conditions.push({ adminId: { [Op.in]: adminKeys } });
        if (stationIds.length > 0) {
          const stationCond = {
            stationId: { [Op.in]: stationIds },
            [Op.or]: [{ adminId: null }, { adminId: '' }, ...(adminKeys.length > 0 ? [{ adminId: { [Op.in]: adminKeys } }] : [])],
          };
          if (scope.adminCreatedAt) stationCond.createdAt = { [Op.gte]: scope.adminCreatedAt };
          conditions.push(stationCond);
        }
      }
      if (conditions.length === 0) return [];
      const bookings = await Booking.findAll({ where: { [Op.or]: conditions }, order: [['createdAt', 'DESC']] });
      return this.enrichBookings(bookings);
    }
    const bookings = await Booking.findAll({ order: [['createdAt', 'DESC']] });
    return this.enrichBookings(bookings);
  }

  async getBookingById(id) {
    const { Booking, User, Vehicle, Station, Charger, WalletTransaction } = this.models;
    const booking = await Booking.findByPk(id);
    if (!booking) {
      const err = new Error('Booking not found');
      err.statusCode = 404;
      throw err;
    }
    const plain = { ...booking };
    const [user, vehicle, station, charger, walletTx] = await Promise.all([
      plain.userId ? User.findByPk(plain.userId) : null,
      plain.vehicleId ? Vehicle.findByPk(plain.vehicleId) : null,
      plain.stationId ? Station.findByPk(plain.stationId) : null,
      plain.chargerId ? Charger.findByPk(plain.chargerId) : null,
      WalletTransaction.findOne({ where: { reference: plain.id } }),
    ]);
    plain.user = user || null;
    plain.vehicle = vehicle || null;
    plain.station = station || null;
    plain.charger = charger || null;
    plain.payment = walletTx || null;
    plain.startTimeFormatted = plain.startTime ? new Date(plain.startTime).toLocaleString('en-GB') : null;
    plain.endTimeFormatted = plain.endTime ? new Date(plain.endTime).toLocaleString('en-GB') : null;
    plain.stopTime = plain.endTime;
    plain.stopTimeFormatted = plain.endTimeFormatted;
    plain.reservedUntilFormatted = plain.reservedUntil ? new Date(plain.reservedUntil).toLocaleString('en-GB') : null;
    return plain;
  }

  async cancelBooking(id) {
    const booking = await this.models.Booking.findByPk(id);
    if (!booking) {
      const err = new Error('Booking not found');
      err.statusCode = 404;
      throw err;
    }
    return this.models.Booking.updateByPk(id, { status: 'cancelled' });
  }

  async getOperationsLiveSessions(req) {
    const { Booking, Station, Charger } = this.models;
    const Transaction = this.repos.Transaction;
    const adminUser = this.scopeService ? this.scopeService._extractBearerUser(req) : req?.user;
    if (!adminUser || (!adminUser.id && !adminUser.sub)) return [];

    const roles = Array.isArray(adminUser.roles)
      ? adminUser.roles.map((r) => String(r).toUpperCase())
      : [String(adminUser.role || '').toUpperCase()];
    const isSuperAdmin = roles.some((r) => ['SUPER_ADMIN', 'SUPERADMIN', 'SUPER_ADMINISTRATOR'].includes(r)) || adminUser.id === 'SA_001';
    const activeChargingStatuses = ['charging', 'active', 'ongoing', 'Charging', 'Ongoing', 'in_progress', 'started', 'Occupied'];

    const now = new Date();
    const thirtyMinsAgo = new Date(Date.now() - 30 * 60 * 1000);
    const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000);

    await Booking.updateAll(
      { status: 'completed', isLive: false },
      {
        [Op.or]: [{ isLive: true }, { status: { [Op.in]: activeChargingStatuses } }],
        createdAt: { [Op.lt]: twelveHoursAgo },
        updatedAt: { [Op.lt]: twelveHoursAgo },
      }
    ).catch(() => {});

    if (Transaction) {
      await Transaction.updateAll({ isActive: false }, { isActive: true, createdAt: { [Op.lt]: twelveHoursAgo } }).catch(() => {});
    }

    const baseWhere = {
      createdAt: { [Op.gt]: twelveHoursAgo },
      [Op.or]: [
        { isLive: true },
        { status: { [Op.in]: activeChargingStatuses } },
        {
          status: 'confirmed',
          paymentStatus: 'completed',
          [Op.or]: [{ reservedUntil: { [Op.gt]: now } }, { createdAt: { [Op.gt]: thirtyMinsAgo } }],
        },
      ],
    };

    const scope = await this._getScope(req);
    let bookings = [];
    if (scope) {
      if (!scope.stationIds.length && !scope.ownerIds.length) return [];
      const conditions = [];
      if (scope.stationIds.length > 0) conditions.push({ stationId: { [Op.in]: scope.stationIds } });
      if (scope.ownerIds.length > 0) conditions.push({ ownerId: { [Op.in]: scope.ownerIds } });
      bookings = await Booking.findAll({ where: { [Op.and]: [baseWhere, { [Op.or]: conditions }] }, order: [['createdAt', 'DESC']] });
    } else if (isSuperAdmin) {
      bookings = await Booking.findAll({ where: baseWhere, order: [['createdAt', 'DESC']] });
    } else {
      return [];
    }

    const enrichedBookings = await this.enrichBookings(bookings);
    if (Transaction) {
      const txWhere = { isActive: true, createdAt: { [Op.gt]: twelveHoursAgo } };
      if (scope) {
        const numericStationIds = scope.stationIds.filter((id) => /^\d+$/.test(String(id)));
        txWhere.stationId = numericStationIds.length > 0 ? { [Op.in]: numericStationIds.map(Number) } : -1;
      } else if (!isSuperAdmin) {
        txWhere.stationId = -1;
      }
      const activeTransactions = await Transaction.findAll({ where: txWhere, order: [['createdAt', 'DESC']] }).catch(() => []);
      if (activeTransactions.length > 0) {
        const existingIds = new Set(enrichedBookings.map((b) => String(b.transactionId || b.id || b.bookingCode)));
        const existingLinkedTxDbIds = new Set(enrichedBookings.map((b) => (b.linkedTxDbId != null ? Number(b.linkedTxDbId) : null)).filter((id) => id !== null && !Number.isNaN(id)));
        const [txStations, txChargers] = await Promise.all([Station.findAll(), Charger.findAll()]);
        const txStationMap = new Map(txStations.map((s) => [String(s.id), s]));
        const txChargerMap = new Map();
        txChargers.forEach((c) => {
          if (c.ocppId) txChargerMap.set(String(c.ocppId), c);
          if (c.id) txChargerMap.set(String(c.id), c);
        });

        for (const rawTx of activeTransactions) {
          const isLinkedDup = rawTx.id != null && existingLinkedTxDbIds.has(Number(rawTx.id));
          if (!existingIds.has(String(rawTx.transactionId)) && !existingIds.has(String(rawTx.id)) && !isLinkedDup) {
            const st = txStationMap.get(String(rawTx.stationId));
            const ch = (rawTx.ocppConnectionName ? txChargerMap.get(String(rawTx.ocppConnectionName)) : null) || (rawTx.chargerId ? txChargerMap.get(String(rawTx.chargerId)) : null);
            const chargerOcppId = rawTx.ocppConnectionName || ch?.ocppId || ch?.id || 'CHG-1';
            enrichedBookings.unshift({
              id: rawTx.transactionId || `TX-${rawTx.id}`,
              sessionId: rawTx.transactionId,
              bookingCode: rawTx.transactionId,
              status: 'Charging',
              isLive: true,
              userName: rawTx.customData?.userName || rawTx.ocppConnectionName || 'EV Driver',
              customer: rawTx.customData?.userName || 'EV Driver',
              stationName: st ? st.name : (rawTx.ocppConnectionName || 'Charging Hub'),
              chargerLabel: chargerOcppId,
              charger: chargerOcppId,
              date: rawTx.createdAt ? new Date(rawTx.createdAt).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
              startTime: rawTx.createdAt || new Date(),
              startTimeIso: new Date(rawTx.createdAt || new Date()).toISOString(),
              units: `${Number(rawTx.totalKwh || 0).toFixed(1)} kWh`,
              power: rawTx.chargingNeeds?.maxPower || 30,
              cost: `₹${Number(rawTx.totalCost || 0).toFixed(2)}`,
              durationMinutes: rawTx.timeSpentCharging ? Math.round(rawTx.timeSpentCharging / 60) : 1,
            });
          }
        }
      }
    }

    const inactiveStatuses = new Set(['completed', 'Completed', 'stopped', 'Stopped', 'ended', 'Ended', 'cancelled', 'Cancelled', 'failed', 'Failed', 'rejected', 'Rejected']);
    return enrichedBookings.filter((b) => !inactiveStatuses.has(b.status));
  }

  // ---- LOCATIONS, AUTHORIZATIONS, TRANSACTIONS, TARIFFS, PARTNERS, CONNECTORS, VEHICLES, MASTERS ----

  async createLocation(body = {}) {
    return this.repos.Location.create({
      name: body.name || 'New Location',
      address: body.address || 'Cyber City Phase 2',
      city: body.city || 'Gurugram',
      country: body.country || 'IN',
      tenantId: body.tenantId || 1,
      ...body,
    });
  }

  async getAdminLocations() {
    return this.repos.Location.findAll();
  }

  async createAuthorization(body = {}) {
    const { Authorization } = this.repos;
    const idToken = body.idToken || `TAG_${Date.now()}`;
    const existing = await Authorization.findOne({ where: { idToken } });
    if (existing) {
      return Authorization.updateByPk(existing.id, {
        status: body.status || existing.status,
        note: body.note !== undefined ? body.note : existing.note,
      });
    }
    return Authorization.create({
      idToken,
      idTokenType: body.idTokenType || 'ISO14443',
      status: body.status || 'Accepted',
      note: body.note || null,
      tenantId: body.tenantId || 1,
    });
  }

  async getAuthorizations() {
    const rows = await this.repos.Authorization.findAll();
    return rows.map((row) => {
      const out = { ...row };
      if (out.cacheExpiryDateTime == null) delete out.cacheExpiryDateTime;
      if (out.customData == null) delete out.customData;
      return out;
    });
  }

  async deleteAuthorization(id) {
    const auth = await this.repos.Authorization.findByPk(id);
    if (!auth) {
      const err = new Error('Authorization token not found');
      err.statusCode = 404;
      throw err;
    }
    await this.repos.Authorization.updateByPk(id, { status: 'Deleted' });
    return { message: 'Authorization token soft-deleted successfully' };
  }

  async getAdminTransactions(req) {
    const { Station, Charger, Booking, Refund, WalletTransaction, User } = this.models;
    const { Transaction, ChargingStation, Location } = this.repos;
    const scope = await this._getScope(req);
    const includeCredits = ['true', '1'].includes(String(req?.query?.includeCredits || '').toLowerCase());

    let where = {};
    if (scope) {
      if (scope.stationIds.length === 0) return [];
      where = { [Op.or]: [{ stationId: { [Op.in]: scope.stationIds } }, { ocppConnectionName: { [Op.in]: scope.stationIds } }] };
    }
    const [transactions, stations, chargers, chargingStations, locations, bookings] = await Promise.all([
      Transaction.findAll({ where, order: [['createdAt', 'DESC']], limit: 500 }).catch(() => []),
      Station.findAll().catch(() => []),
      Charger.findAll().catch(() => []),
      ChargingStation.findAll().catch(() => []),
      Location.findAll().catch(() => []),
      Booking.findAll({ where: scope?.stationIds?.length ? { stationId: { [Op.in]: scope.stationIds } } : {}, order: [['createdAt', 'DESC']], limit: 1000 }).catch(() => []),
    ]);

    const stationById = new Map(stations.map((s) => [String(s.id), s]));
    const locationById = new Map(locations.map((loc) => [Number(loc.id), loc]));
    const chargerToStationMap = new Map();
    chargers.forEach((c) => {
      const st = c.stationId ? stationById.get(String(c.stationId)) : null;
      if (st) {
        if (c.ocppId) chargerToStationMap.set(String(c.ocppId).toLowerCase().trim(), st);
        if (c.id) chargerToStationMap.set(String(c.id).toLowerCase().trim(), st);
      }
    });
    const csById = new Map(chargingStations.map((cs) => [Number(cs.id), cs]));
    const bookingByTxDbId = new Map();
    const bookingByTxId = new Map();
    const bookingByIdOrCode = new Map();
    bookings.forEach((bp) => {
      if (bp.linkedTxDbId != null) bookingByTxDbId.set(String(bp.linkedTxDbId), bp);
      if (bp.transactionId) bookingByTxId.set(String(bp.transactionId), bp);
      if (bp.id) bookingByIdOrCode.set(String(bp.id), bp);
      if (bp.bookingCode) bookingByIdOrCode.set(String(bp.bookingCode), bp);
    });

    const txByDbId = new Map();
    const txByTxId = new Map();

    const enrichedOcppRows = transactions.map((t) => {
      const plain = { ...t };
      const cs = csById.get(Number(plain.stationId));
      const ocppName = cs?.ocppConnectionName || plain.ocppConnectionName;
      let matchedStation = (ocppName && chargerToStationMap.get(String(ocppName).toLowerCase().trim()))
        || (plain.chargerId && chargerToStationMap.get(String(plain.chargerId).toLowerCase().trim()))
        || (plain.stationId && stationById.get(String(plain.stationId)));
      const loc = cs?.locationId ? locationById.get(Number(cs.locationId)) : null;

      plain.stationId = matchedStation?.id || (loc ? `LOC-${loc.id}` : (plain.stationId ? String(plain.stationId) : getBrandConfig().defaultStationCode));
      plain.stationName = matchedStation?.name || loc?.name || (plain.stationName && plain.stationName.toLowerCase() !== 'unknown' ? plain.stationName : getBrandConfig().defaultStationName);
      plain.city = matchedStation?.city || loc?.city || (plain.city && plain.city.toLowerCase() !== 'unknown' ? plain.city : 'Jaipur');
      plain.charger = ocppName || plain.chargerId || 'CHG-01 (CCS2)';
      plain.ocppConnectionName = ocppName || plain.ocppConnectionName;

      const energy = Number(plain.totalKwh || plain.units || plain.energy) || 0;
      const rawCost = Number(plain.totalCost ?? plain.amount ?? plain.cost ?? 0);
      let cost = rawCost;
      if (cost === 0 && energy > 0) cost = Math.round(energy * Number(matchedStation?.pricePerUnit || matchedStation?.priceDC || 18.5) * 100) / 100;

      const linkedBooking = bookingByTxDbId.get(String(plain.id)) || (plain.transactionId ? bookingByTxId.get(String(plain.transactionId)) : null);
      const bPayStatus = String(linkedBooking?.paymentStatus || '').toLowerCase();
      const bStatus = String(linkedBooking?.status || '').toLowerCase();
      const refundedAmt = Number(linkedBooking?.refundedAmount || 0);

      plain.bookingId = linkedBooking?.id || plain.bookingId || null;
      plain.refundedAmount = refundedAmt;
      if (bPayStatus === 'refunded') plain.bookingStatus = 'refunded';
      else if (bStatus) plain.bookingStatus = bStatus;

      const isDirectCredit = rawCost < 0 || (energy <= 0 && !plain.isActive && (bPayStatus === 'refunded' || refundedAmt > 0));
      plain.type = isDirectCredit ? 'Credit' : 'Debit';
      plain.totalCost = Math.abs(cost);
      plain.grossRevenue = Math.max(0, cost);
      plain.energyDelivered = energy;
      plain.hostCommission = Math.round(Math.max(0, cost) * 0.10 * 100) / 100;
      plain.platformNet = Math.round((Math.max(0, cost) - plain.hostCommission) * 100) / 100;
      plain.status = plain.isActive ? 'Active' : (plain.stoppedReason ? 'Stopped' : 'Completed');
      if (plain.endTime == null) delete plain.endTime;

      if (plain.id != null) txByDbId.set(String(plain.id), plain);
      if (plain.transactionId) txByTxId.set(String(plain.transactionId), plain);
      return plain;
    });

    if (!includeCredits) return enrichedOcppRows;

    const bookingIds = bookings.map((b) => String(b.id)).filter(Boolean);
    const bookingCodes = bookings.map((b) => String(b.bookingCode)).filter(Boolean);
    const refunds = await Refund.findAll({
      where: scope ? (bookingIds.length > 0 ? { bookingId: { [Op.in]: bookingIds } } : { id: '__none__' }) : {},
      order: [['createdAt', 'DESC']],
      limit: 500,
    }).catch(() => []);
    const refundIds = refunds.map((r) => String(r.id)).filter(Boolean);

    let walletWhere = { type: { [Op.in]: ['credit', 'Credit', 'CREDIT'] } };
    if (scope) {
      const validRefs = [...new Set([...bookingIds, ...bookingCodes, ...refundIds])];
      walletWhere = validRefs.length === 0 ? { id: '__none__' } : { ...walletWhere, reference: { [Op.in]: validRefs } };
    }

    const [walletCredits, usersForCredits] = await Promise.all([
      WalletTransaction.findAll({ where: walletWhere, order: [['createdAt', 'DESC']], limit: 500 }).catch(() => []),
      User.findAll({ attributes: ['id', 'name', 'username', 'email'] }).catch(() => []),
    ]);

    const creditUserMap = new Map(usersForCredits.map((u) => [String(u.id), u]));
    const refundById = new Map(refunds.filter((r) => r.id).map((r) => [String(r.id), r]));
    const seenCreditRefs = new Set();
    const creditRows = [];

    walletCredits.forEach((wp) => {
      const refStr = wp.reference ? String(wp.reference) : '';
      let matchedBooking = refStr ? bookingByIdOrCode.get(refStr) : null;
      if (!matchedBooking && refStr && refundById.has(refStr)) {
        const refObj = refundById.get(refStr);
        if (refObj?.bookingId) matchedBooking = bookingByIdOrCode.get(String(refObj.bookingId));
      }
      const linkedTx = matchedBooking?.linkedTxDbId != null ? txByDbId.get(String(matchedBooking.linkedTxDbId)) : (matchedBooking?.transactionId ? txByTxId.get(String(matchedBooking.transactionId)) : null);
      const matchedStation = (matchedBooking?.stationId ? stationById.get(String(matchedBooking.stationId)) : null) || (linkedTx?.stationId ? stationById.get(String(linkedTx.stationId)) : null);
      const matchedUser = wp.userId ? creditUserMap.get(String(wp.userId)) : null;

      const isRefund = String(wp.category || '').toLowerCase() === 'refund' || String(wp.title || '').toLowerCase().includes('refund');
      const rawStatus = String(wp.status || 'Success').toLowerCase();
      const normalizedStatus = rawStatus === 'failed' ? 'Faulted' : rawStatus === 'pending' ? 'Active' : (isRefund ? 'Refunded' : 'Completed');
      if (wp.id) seenCreditRefs.add(String(wp.id));
      if (isRefund && refStr) seenCreditRefs.add(refStr);

      creditRows.push({
        id: wp.id,
        walletTxId: wp.id,
        transactionId: wp.id,
        reference: wp.reference || null,
        title: wp.title || (isRefund ? 'Session Refund' : 'Wallet Top-Up'),
        userName: matchedUser ? (matchedUser.name || matchedUser.username || matchedUser.email) : (matchedBooking?.customerName || wp.userId || 'EV User'),
        stationId: matchedStation?.id || matchedBooking?.stationId || linkedTx?.stationId || null,
        stationName: matchedStation?.name || linkedTx?.stationName || (wp.paymentMode ? `Wallet (${wp.paymentMode})` : 'Wallet'),
        city: matchedStation?.city || linkedTx?.city || null,
        ocppConnectionName: linkedTx?.ocppConnectionName || matchedBooking?.chargerId || wp.title || (isRefund ? 'Session Refund' : 'Wallet Top-Up'),
        charger: linkedTx?.ocppConnectionName || matchedBooking?.chargerId || wp.paymentMode || 'Wallet',
        type: 'Credit',
        isWalletCredit: true,
        category: wp.category || (isRefund ? 'refund' : 'topup'),
        paymentMode: wp.paymentMode || 'Wallet',
        userId: wp.userId,
        bookingId: matchedBooking?.id || null,
        bookingStatus: isRefund ? 'refunded' : undefined,
        refundedAmount: isRefund ? Math.abs(Number(wp.amount || 0)) : 0,
        totalKwh: null,
        energyDelivered: null,
        totalCost: Math.abs(Number(wp.amount || 0)),
        stoppedReason: wp.description || wp.title || (isRefund ? 'Wallet Refund' : 'Wallet Credit'),
        status: normalizedStatus,
        startTime: wp.createdAt ? new Date(wp.createdAt).toISOString() : undefined,
        endTime: wp.createdAt ? new Date(wp.createdAt).toISOString() : undefined,
        createdAt: wp.createdAt,
        isActive: false,
      });
    });

    refunds.forEach((rp) => {
      const rStatus = String(rp.status || '').toLowerCase();
      if (rStatus === 'rejected') return;
      if (seenCreditRefs.has(String(rp.id)) || (rp.bookingId && seenCreditRefs.has(String(rp.bookingId)))) return;
      const matchedBooking = rp.bookingId ? bookingByIdOrCode.get(String(rp.bookingId)) : null;
      const linkedTx = matchedBooking?.linkedTxDbId != null ? txByDbId.get(String(matchedBooking.linkedTxDbId)) : (matchedBooking?.transactionId ? txByTxId.get(String(matchedBooking.transactionId)) : null);
      const matchedStation = (matchedBooking?.stationId ? stationById.get(String(matchedBooking.stationId)) : null) || (linkedTx?.stationId ? stationById.get(String(linkedTx.stationId)) : null);
      const matchedUser = rp.userId ? creditUserMap.get(String(rp.userId)) : null;

      creditRows.push({
        id: rp.id,
        refundId: rp.id,
        transactionId: rp.id,
        reference: rp.bookingId || null,
        title: 'Session Refund',
        userName: matchedUser ? (matchedUser.name || matchedUser.username || matchedUser.email) : (matchedBooking?.customerName || rp.userId || 'EV User'),
        stationId: matchedStation?.id || matchedBooking?.stationId || linkedTx?.stationId || null,
        stationName: matchedStation?.name || linkedTx?.stationName || 'Wallet Refund',
        city: matchedStation?.city || linkedTx?.city || null,
        ocppConnectionName: linkedTx?.ocppConnectionName || matchedBooking?.chargerId || 'Session Refund',
        charger: linkedTx?.ocppConnectionName || matchedBooking?.chargerId || 'Wallet',
        type: 'Credit',
        isWalletCredit: true,
        category: 'refund',
        paymentMode: 'Wallet',
        userId: rp.userId,
        bookingId: matchedBooking?.id || rp.bookingId || null,
        bookingStatus: 'refunded',
        refundedAmount: Math.abs(Number(rp.amount || 0)),
        totalKwh: null,
        energyDelivered: null,
        totalCost: Math.abs(Number(rp.amount || 0)),
        stoppedReason: rp.reason || rp.notes || 'Session Refund',
        status: rStatus === 'pending' ? 'Active' : 'Refunded',
        startTime: rp.createdAt ? new Date(rp.createdAt).toISOString() : undefined,
        endTime: rp.createdAt ? new Date(rp.createdAt).toISOString() : undefined,
        createdAt: rp.createdAt,
        isActive: false,
      });
    });

    return [...enrichedOcppRows, ...creditRows].sort((a, b) => new Date(b.startTime || b.createdAt || 0).getTime() - new Date(a.startTime || a.createdAt || 0).getTime());
  }

  async createAdminTariff(body = {}) {
    const values = {
      currency: body.currency || 'INR',
      pricePerKwh: body.pricePerKwh || 18.5,
      description: body.description || 'Highway Fast Charge Tariff',
      tenantId: body.tenantId || 1,
      ...body,
    };
    if (typeof values.description === 'string') values.description = JSON.stringify(values.description);
    return this.repos.Tariff.create(values);
  }

  async getAdminTariffs() {
    return this.repos.Tariff.findAll();
  }

  async updateAdminTariff(id, body = {}) {
    const tariff = await this.repos.Tariff.findByPk(id);
    if (!tariff) {
      throw new Error('Tariff not found');
    }
    const values = { ...body };
    if (typeof values.description === 'string') values.description = JSON.stringify(values.description);
    return this.repos.Tariff.updateByPk(id, values);
  }

  async deleteAdminTariff(id) {
    const tariff = await this.repos.Tariff.findByPk(id);
    if (!tariff) {
      throw new Error('Tariff not found');
    }
    await this.repos.Tariff.deleteAll({ id });
    return { success: true };
  }

  async softDeleteTariff(idRaw) {
    const tariffId = parseInt(idRaw, 10);
    if (Number.isNaN(tariffId)) throw new Error('Invalid tariff ID');
    const tariff = await this.repos.Tariff.findOne({ where: { id: tariffId } });
    if (!tariff) throw new Error(`Tariff with id ${tariffId} not found`);
    if (tariff.deletedAt !== null && tariff.deletedAt !== undefined) throw new Error(`Tariff with id ${tariffId} is already deleted`);
    await this.repos.Tariff.updateByPk(tariffId, { deletedAt: new Date() });
    return { message: `Tariff ${tariffId} soft-deleted successfully`, id: tariffId };
  }

  async createPartner(body = {}) {
    return this.models.TenantPartner.create({
      partyId: body.partyId || `PT-${Date.now()}`,
      countryCode: body.countryCode || 'IN',
      partnerProfileOCPI: body.partnerProfileOCPI || { role: 'EMSP', status: 'ALLOWED' },
      tenantId: body.tenantId || 1,
      ...body,
    });
  }

  async getPartners() {
    return this.models.TenantPartner.findAll();
  }

  async deletePartner(idRaw) {
    const partnerId = parseInt(idRaw, 10);
    if (Number.isNaN(partnerId)) throw new Error('Invalid partner ID');
    const partner = await this.models.TenantPartner.findByPk(partnerId);
    if (!partner) throw new Error(`Partner with id ${partnerId} not found`);
    await this.models.TenantPartner.deleteAll({ id: partnerId });
    return { message: `Partner ${partnerId} deleted successfully`, id: partnerId };
  }

  async createAdminConnector(body = {}) {
    const { ConnectorType } = this.models;
    const { Location, ChargingStation, Evse, Connector } = this.repos;
    const ocppName = body.ocppConnectionName || body.stationId || `CONN-${Date.now()}`;
    const tenantIdVal = Number(body.tenantId) || 1;

    let cs = await ChargingStation.findOne({
      where: { [Op.or]: [{ ocppConnectionName: ocppName, tenantId: tenantIdVal }, { id: Number(body.stationId) || -1 }] },
    });
    if (!cs && typeof body.stationId === 'string') {
      cs = await ChargingStation.findOne({ where: { ocppConnectionName: body.stationId, tenantId: tenantIdVal } });
    }
    if (!cs) {
      let loc = await Location.findOne({ where: { tenantId: tenantIdVal } });
      if (!loc) loc = await Location.create({ name: ocppName, address: 'Cyber City', city: 'Gurugram', country: 'IN', tenantId: tenantIdVal });
      cs = await ChargingStation.create({ ocppConnectionName: ocppName, locationId: loc.id, isOnline: true, protocol: 'ocpp2.0.1', tenantId: tenantIdVal });
    }

    const rawEvseId = String(body.evseId || '1');
    const requestedEvseTypeId = /^\d+$/.test(rawEvseId) ? Number(rawEvseId) : 1;
    let evse = await Evse.findOne({ where: { stationId: cs.id, evseId: rawEvseId } });
    if (!evse) {
      evse = await Evse.findOne({ where: { stationId: cs.id, evseTypeId: requestedEvseTypeId } });
    }
    if (!evse) {
      evse = await Evse.create({
        tenantId: tenantIdVal,
        stationId: cs.id,
        ocppConnectionName: cs.ocppConnectionName,
        evseId: rawEvseId,
        evseTypeId: requestedEvseTypeId,
      });
    }

    const connId = Number(body.connectorId) || 1;
    const incomingStatus = String(body.status || '').toLowerCase().trim();
    const connDbStatus = (incomingStatus === 'active' || incomingStatus === 'available' || !incomingStatus)
      ? 'Available'
      : (body.status ? (body.status.charAt(0).toUpperCase() + body.status.slice(1)) : 'Available');

    let connector = await Connector.findOne({ where: { ocppConnectionName: cs.ocppConnectionName, connectorId: connId } });
    if (!connector) {
      connector = await Connector.create({
        ...body,
        tenantId: tenantIdVal,
        ocppConnectionName: cs.ocppConnectionName,
        connectorId: connId,
        evseTypeConnectorId: connId,
        evseId: evse.id,
        stationId: cs.id,
        format: body.format || 'Cable',
        type: body.type || 'CCS2',
        status: connDbStatus,
      });
    } else {
      connector = await Connector.updateByPk(connector.id, { status: connDbStatus, type: body.type || connector.type });
    }

    if (body.type || body.connectorType) {
      const stIdStr = body.stationId || cs.ocppConnectionName;
      const cTypeName = body.type || body.connectorType;
      const existingCt = await ConnectorType.findOne({ where: { stationId: stIdStr, connectorType: cTypeName } }).catch(() => null);
      if (!existingCt) {
        await ConnectorType.create({ id: crypto.randomUUID(), stationId: stIdStr, chargerId: body.chargerId || cs.ocppConnectionName, connectorType: cTypeName }).catch(() => {});
      }
    }
    return connector;
  }

  async getAdminConnectors() {
    return this.repos.Connector.findAll();
  }

  async createAdminVehicle(body = {}) {
    const id = body.id || `VEH-${Date.now()}`;
    const existing = await this.models.Vehicle.findByPk(id);
    if (existing) return existing;
    return this.models.Vehicle.create({
      id,
      userId: body.userId || 'local-admin',
      ownerName: body.ownerName || getBrandConfig().shortName,
      vehicleNumber: body.vehicleNumber || 'HR26DQ0001',
      brand: body.brand || 'Tata Motors',
      model: body.model || 'Nexon EV Max',
      vehicleType: body.vehicleType || 'EV',
      chargingType: body.chargingType || 'CCS2',
      batteryCapacity: body.batteryCapacity || '40.5 kWh',
      range: body.range || 310,
      status: body.status || 'Active',
      ...body,
    });
  }

  async getAdminVehicles() {
    return this.models.Vehicle.findAll();
  }

  // ---- MASTERS & STATION SETTINGS ----

  getChargerTypes() { return [{ id: 'CT1', name: 'AC Type 2', maxPower: 22 }, { id: 'CT2', name: 'CCS2', maxPower: 60 }]; }
  getConnectorTypes() { return [{ id: 'CN1', name: 'Type 2' }, { id: 'CN2', name: 'CCS2' }]; }
  getStationTypes() { return [{ id: 'ST1', name: 'Public' }, { id: 'ST2', name: 'Private' }]; }
  getPricingPlans() { return [{ id: 'PP1', name: 'Default Plan', baseRate: 15 }]; }

  async getNotificationTemplates() {
    const templates = await this.models.NotificationTemplate.findAll({ where: { status: { [Op.ne]: 'Deleted' } }, order: [['name', 'ASC']] });
    return { data: templates, value: templates };
  }

  async createNotificationTemplate(body = {}) {
    const template = await this.models.NotificationTemplate.create({
      id: body.id || crypto.randomUUID(),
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
      description: body.description || null,
    });
    return { message: 'Notification template created successfully', data: template };
  }

  async updateNotificationTemplate(id, body = {}) {
    const { NotificationTemplate } = this.models;
    const existing = await NotificationTemplate.findByPk(id);
    if (!existing) {
      const err = new Error('Notification template not found');
      err.statusCode = 404;
      throw err;
    }
    const patch = {};
    for (const f of ['name', 'code', 'category', 'channel', 'language', 'status', 'emailSubject', 'emailContent', 'smsContent', 'pushContent', 'description']) {
      if (body[f] !== undefined) patch[f] = body[f];
    }
    const data = await NotificationTemplate.updateByPk(id, patch);
    return { message: 'Notification template updated successfully', data };
  }

  async deleteNotificationTemplate(id) {
    const existing = await this.models.NotificationTemplate.findByPk(id);
    if (!existing) {
      const err = new Error('Notification template not found');
      err.statusCode = 404;
      throw err;
    }
    await this.models.NotificationTemplate.updateByPk(id, { status: 'Deleted' });
    return { success: true, message: 'Notification template soft deleted successfully' };
  }

  async getLocationsMaster() {
    const allLocations = await this.models.LocationMaster.findAll({ where: { status: { [Op.ne]: 'Deleted' } } });
    const allStatesSet = new Set();
    const allCitiesSet = new Set();
    const allAreasSet = new Set();
    const allZonesSet = new Set();
    allLocations.forEach((c) => {
      if (c.stateName) allStatesSet.add(c.stateName);
      if (c.cityName) allCitiesSet.add(c.cityName);
      if (c.areaName) allAreasSet.add(c.areaName);
      if (c.zoneName) allZonesSet.add(c.zoneName);
    });
    const data = allLocations.map((plain) => ({
      ...plain,
      name: plain.type === 'state' ? plain.stateName : plain.type === 'city' ? plain.cityName : plain.type === 'area' ? plain.areaName : plain.type === 'zone' ? plain.zoneName : 'Unknown',
      code: plain.type === 'state' ? plain.stateCode : plain.type === 'city' ? plain.cityCode : 'UN',
      state: plain.stateName || 'Unknown',
      city: plain.cityName || 'Unknown',
      createdOn: plain.createdAt ? new Date(plain.createdAt).toLocaleString('en-US', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) : null,
    }));
    return {
      stats: { totalStates: allStatesSet.size, totalCities: allCitiesSet.size, totalAreas: allAreasSet.size, serviceZones: allZonesSet.size },
      data,
    };
  }

  async createLocationMaster(body = {}, queryParams = {}) {
    const stateName = body.stateName || body.state;
    const stateCode = body.stateCode || body.code;
    const cityName = body.cityName || body.city;
    const areaName = body.areaName;
    const type = String(body.type || queryParams.type || (areaName ? 'area' : cityName ? 'city' : 'state')).toLowerCase();
    const data = await this.models.LocationMaster.create({
      id: body.id || crypto.randomUUID(),
      type,
      stateName: stateName || null,
      stateCode: stateCode || null,
      cityName: cityName || null,
      cityCode: body.cityCode || null,
      areaName: areaName || null,
      pincode: body.pincode || null,
      zoneName: body.zoneName || null,
      status: body.status || 'Active',
    });
    return { message: 'Location created successfully', data };
  }

  async updateLocationMaster(id, body = {}) {
    const { LocationMaster } = this.models;
    const existing = await LocationMaster.findByPk(id);
    if (!existing) {
      const err = new Error('Location not found');
      err.statusCode = 404;
      throw err;
    }
    const patch = {};
    const stateName = body.stateName !== undefined ? body.stateName : body.state;
    const stateCode = body.stateCode !== undefined ? body.stateCode : body.code;
    const cityName = body.cityName !== undefined ? body.cityName : body.city;
    if (stateName !== undefined) patch.stateName = stateName || null;
    if (stateCode !== undefined) patch.stateCode = stateCode || null;
    if (cityName !== undefined) patch.cityName = cityName || null;
    if (body.cityCode !== undefined) patch.cityCode = body.cityCode || null;
    if (body.areaName !== undefined) patch.areaName = body.areaName || null;
    if (body.pincode !== undefined) patch.pincode = body.pincode || null;
    if (body.zoneName !== undefined) patch.zoneName = body.zoneName || null;
    if (body.status !== undefined) patch.status = body.status;
    if (body.type !== undefined) patch.type = body.type.toLowerCase();
    const data = await LocationMaster.updateByPk(id, patch);
    return { message: 'Location updated successfully', data };
  }

  async deleteLocationMaster(id) {
    const existing = await this.models.LocationMaster.findByPk(id);
    if (!existing) {
      const err = new Error('Location not found');
      err.statusCode = 404;
      throw err;
    }
    await this.models.LocationMaster.updateByPk(id, { status: 'Deleted' });
    return { success: true, message: `Location ${id} soft deleted successfully` };
  }

  async getDocumentTypes() {
    const docTypes = await this.models.DocumentType.findAll({ where: { status: { [Op.ne]: 'Deleted' } }, order: [['name', 'ASC']] });
    return { data: docTypes, value: docTypes };
  }

  async createDocumentType(body = {}) {
    const data = await this.models.DocumentType.create({
      id: body.id || crypto.randomUUID(),
      name: body.name,
      code: body.code,
      category: body.category,
      applicableFor: body.applicableFor,
      mandatory: body.mandatory || 'No',
      status: body.status || 'Active',
      description: body.description || null,
    });
    return { message: 'Document type created successfully', data };
  }

  async updateDocumentType(id, body = {}) {
    const { DocumentType } = this.models;
    const existing = await DocumentType.findByPk(id);
    if (!existing) {
      const err = new Error('Document type not found');
      err.statusCode = 404;
      throw err;
    }
    const patch = {};
    for (const f of ['name', 'code', 'category', 'applicableFor', 'mandatory', 'status', 'description']) {
      if (body[f] !== undefined) patch[f] = body[f];
    }
    return { message: 'Document type updated successfully', data: await DocumentType.updateByPk(id, patch) };
  }

  async deleteDocumentType(id) {
    const existing = await this.models.DocumentType.findByPk(id);
    if (!existing) {
      const err = new Error('Document type not found');
      err.statusCode = 404;
      throw err;
    }
    await this.models.DocumentType.updateByPk(id, { status: 'Deleted' });
    return { success: true, message: 'Document type soft deleted successfully' };
  }

  async getSupportCategories() {
    const categories = await this.models.SupportCategory.findAll({ where: { status: { [Op.ne]: 'Deleted' } }, order: [['name', 'ASC']] });
    return { data: categories, value: categories };
  }

  async createSupportCategory(body = {}) {
    const data = await this.models.SupportCategory.create({
      id: body.id || crypto.randomUUID(),
      name: body.name,
      code: body.code,
      description: body.description || null,
      order: body.order || 1,
      status: body.status || 'Active',
    });
    return { message: 'Support category created successfully', data };
  }

  async updateSupportCategory(id, body = {}) {
    const { SupportCategory } = this.models;
    const existing = await SupportCategory.findByPk(id);
    if (!existing) {
      const err = new Error('Category not found');
      err.statusCode = 404;
      throw err;
    }
    const patch = {};
    for (const f of ['name', 'code', 'description', 'order', 'status']) {
      if (body[f] !== undefined) patch[f] = body[f];
    }
    return { message: 'Support category updated successfully', data: await SupportCategory.updateByPk(id, patch) };
  }

  async deleteSupportCategory(id) {
    const existing = await this.models.SupportCategory.findByPk(id);
    if (!existing) {
      const err = new Error('Category not found');
      err.statusCode = 404;
      throw err;
    }
    await this.models.SupportCategory.updateByPk(id, { status: 'Deleted' });
    return { success: true, message: 'Support category soft deleted successfully' };
  }

  async getVehicleBrands() {
    const brands = await this.models.VehicleBrand.findAll({ where: { status: { [Op.ne]: 'Deleted' } }, order: [['name', 'ASC']] });
    return { data: brands };
  }

  async createVehicleBrand(body = {}) {
    const brand = await this.models.VehicleBrand.create({
      id: body.id || crypto.randomUUID(),
      name: body.name,
      logo: body.logo || null,
      evFocus: body.evFocus || 'EV Only',
      status: body.status || 'Active',
    });
    return { message: 'Brand created successfully', data: brand };
  }

  async updateVehicleBrand(id, body = {}) {
    const { VehicleBrand } = this.models;
    const existing = await VehicleBrand.findByPk(id);
    if (!existing) {
      const err = new Error('Brand not found');
      err.statusCode = 404;
      throw err;
    }
    const patch = {};
    for (const f of ['name', 'logo', 'evFocus', 'status']) {
      if (body[f] !== undefined) patch[f] = body[f];
    }
    return { message: 'Brand updated successfully', data: await VehicleBrand.updateByPk(id, patch) };
  }

  async deleteVehicleBrand(id) {
    const existing = await this.models.VehicleBrand.findByPk(id);
    if (!existing) {
      const err = new Error('Brand not found');
      err.statusCode = 404;
      throw err;
    }
    await this.models.VehicleBrand.updateByPk(id, { status: 'Deleted' });
    return { success: true, message: 'Brand deleted successfully' };
  }

  async getVehicleModels() {
    const rows = await queryAll(
      `SELECT m.*, json_build_object('name', b.name) AS "VehicleBrand"
       FROM "VehicleModels" m
       LEFT JOIN "VehicleBrands" b ON m."brandId" = b.id
       WHERE COALESCE(m.status, '') != 'Deleted'
       ORDER BY m.name ASC`
    );
    return { data: rows };
  }

  async createVehicleModel(body = {}) {
    const model = await this.models.VehicleModel.create({
      id: body.id || crypto.randomUUID(),
      brandId: body.brandId,
      name: body.name,
      vehicleType: body.vehicleType,
      evFocus: body.evFocus || 'EV Only',
      status: body.status || 'Active',
      description: body.description || null,
    });
    return { message: 'Model created successfully', data: model };
  }

  async updateVehicleModel(id, body = {}) {
    const { VehicleModel } = this.models;
    const existing = await VehicleModel.findByPk(id);
    if (!existing) {
      const err = new Error('Model not found');
      err.statusCode = 404;
      throw err;
    }
    const patch = {};
    for (const f of ['brandId', 'name', 'vehicleType', 'evFocus', 'status', 'description']) {
      if (body[f] !== undefined) patch[f] = body[f];
    }
    return { message: 'Model updated successfully', data: await VehicleModel.updateByPk(id, patch) };
  }

  async deleteVehicleModel(id) {
    const existing = await this.models.VehicleModel.findByPk(id);
    if (!existing) {
      const err = new Error('Model not found');
      err.statusCode = 404;
      throw err;
    }
    await this.models.VehicleModel.updateByPk(id, { status: 'Deleted' });
    return { success: true, message: 'Model deleted successfully' };
  }

  async getOfferCategories() {
    const categories = await this.models.OfferCategory.findAll({ where: { status: { [Op.ne]: 'Deleted' } }, order: [['order', 'ASC'], ['name', 'ASC']] });
    return { data: categories, value: categories };
  }

  async createOfferCategory(body = {}) {
    const category = await this.models.OfferCategory.create({
      id: body.id || crypto.randomUUID(),
      name: body.name,
      code: body.code,
      description: body.description || null,
      order: body.order || 1,
      status: body.status || 'Active',
    });
    return { message: 'Offer category created successfully', data: category };
  }

  async updateOfferCategory(id, body = {}) {
    const { OfferCategory } = this.models;
    const existing = await OfferCategory.findByPk(id);
    if (!existing) {
      const err = new Error('Offer category not found');
      err.statusCode = 404;
      throw err;
    }
    const patch = {};
    for (const f of ['name', 'code', 'description', 'order', 'status']) {
      if (body[f] !== undefined) patch[f] = body[f];
    }
    return { message: 'Offer category updated successfully', data: await OfferCategory.updateByPk(id, patch) };
  }

  async deleteOfferCategory(id) {
    const existing = await this.models.OfferCategory.findByPk(id);
    if (!existing) {
      const err = new Error('Offer category not found');
      err.statusCode = 404;
      throw err;
    }
    await this.models.OfferCategory.updateByPk(id, { status: 'Deleted' });
    return { success: true, message: 'Offer category soft deleted successfully' };
  }

  async getCommissions() {
    const rules = await this.models.CommissionRule.findAll({ where: { status: { [Op.ne]: 'Deleted' } }, order: [['name', 'ASC']] });
    return { data: rules, value: rules };
  }

  async createCommission(body = {}) {
    const rule = await this.models.CommissionRule.create({
      id: body.id || crypto.randomUUID(),
      name: body.name,
      appliesTo: body.appliesTo,
      type: body.type || 'Percentage',
      commission: body.commission,
      effective: body.effective || null,
      minAmount: body.minAmount || null,
      maxAmount: body.maxAmount || null,
      description: body.description || null,
      status: body.status || 'Active',
    });
    return { message: 'Commission rule created successfully', data: rule };
  }

  async updateCommission(id, body = {}) {
    const { CommissionRule } = this.models;
    const existing = await CommissionRule.findByPk(id);
    if (!existing) {
      const err = new Error('Commission rule not found');
      err.statusCode = 404;
      throw err;
    }
    const patch = {};
    for (const f of ['name', 'appliesTo', 'type', 'commission', 'effective', 'minAmount', 'maxAmount', 'description', 'status']) {
      if (body[f] !== undefined) patch[f] = body[f];
    }
    return { message: 'Commission rule updated successfully', data: await CommissionRule.updateByPk(id, patch) };
  }

  async deleteCommission(id) {
    const existing = await this.models.CommissionRule.findByPk(id);
    if (!existing) {
      const err = new Error('Commission rule not found');
      err.statusCode = 404;
      throw err;
    }
    await this.models.CommissionRule.updateByPk(id, { status: 'Deleted' });
    return { success: true, message: 'Commission rule soft deleted successfully' };
  }

  async getGlobalStationSettings() {
    const { StationSetting } = this.models;
    const globalRecord = await StationSetting.findByPk('global');
    const globalSettings = globalRecord ? globalRecord.settings : {
      globalPricing: { acPrice: '14', dcFastPrice: '18', dcUltraPrice: '22', surgePercent: '20' },
      bookingRules: { bufferSlots: '10', maxBookingLength: '3', cancellationWindow: '15', autoRefundThreshold: '2' },
      bookingToggles: { allowWalkIn: true, autoRefundHardware: true, sendPostFeedback: true },
      peakStart: '06:00 PM',
      peakEnd: '10:00 PM',
    };
    const allRecords = await StationSetting.findAll();
    const customPricingMap = {};
    allRecords.forEach((r) => {
      if (r.id !== 'global') customPricingMap[r.id] = r.settings;
    });
    return { global: globalSettings, customPricingMap };
  }

  async updateGlobalStationSettings(body = {}) {
    const { StationSetting } = this.models;
    const upsertSetting = async (id, settings) => {
      const ex = await StationSetting.findByPk(id);
      if (ex) return StationSetting.updateByPk(id, { settings });
      return StationSetting.create({ id, settings });
    };
    if (body.global) await upsertSetting('global', body.global);
    if (body.customPricingMap) {
      for (const [stationId, settings] of Object.entries(body.customPricingMap)) {
        await upsertSetting(stationId, settings);
      }
    }
    return { success: true, message: 'Station settings updated successfully' };
  }

  getSuperadminSystemConfig() {
    return this.superadminSystemConfigState;
  }

  updateSuperadminSystemConfig(body) {
    this.superadminSystemConfigState = body;
    return { success: true, data: body };
  }

  async getSuperadminStations() {
    const { Station, Charger } = this.models;
    const [stations, chargers] = await Promise.all([
      Station.findAll().catch(() => []),
      Charger.findAll().catch(() => []),
    ]);
    return stations.map((s) => ({
      ...s,
      chargers: chargers.filter((c) => c.stationId === s.id),
    }));
  }

  async getSuperadminUnassignedStations() {
    const { Station, Charger } = this.models;
    const [stations, chargers] = await Promise.all([
      Station.findAll({ where: { ownerId: null } }).catch(() => []),
      Charger.findAll().catch(() => []),
    ]);
    return stations.map((s) => ({
      ...s,
      chargers: chargers.filter((c) => c.stationId === s.id),
    }));
  }

  async getSuperadminStationById(id) {
    const station = await this.models.Station.findByPk(id);
    if (!station) {
      const err = new Error('Station not found');
      err.statusCode = 404;
      throw err;
    }
    return station;
  }

  _getFullUrl(req, pathStr) {
    if (!pathStr) return null;
    if (String(pathStr).startsWith('http://') || String(pathStr).startsWith('https://') || String(pathStr).startsWith('data:')) {
      return pathStr;
    }
    let cleanPath = String(pathStr).replace(/\\/g, '/');
    if (cleanPath.startsWith('/')) cleanPath = cleanPath.substring(1);
    let baseUrl = process.env.BACKEND_URL;
    if (!baseUrl) {
      const protocol = req?.headers?.['x-forwarded-proto'] || 'http';
      const host = req?.headers?.host || 'localhost:9080';
      baseUrl = `${protocol}://${host}/`;
    }
    if (!baseUrl.endsWith('/')) baseUrl += '/';
    return baseUrl + cleanPath;
  }

  async getSuperadminChargers(req) {
    const chargers = await this.models.Charger.findAll().catch(() => []);
    return chargers.map((c) => {
      const chargerJson = { ...c };
      if (chargerJson.image) chargerJson.image = this._getFullUrl(req, chargerJson.image);
      if (Array.isArray(chargerJson.connectors) && chargerJson.connectors.length > 0) {
        const types = chargerJson.connectors
          .map((conn) => conn.connectorStandard || conn.plugType || conn.connectorType || conn.type)
          .filter((t) => t && String(t).trim() !== '');
        if (types.length > 0) chargerJson.connectorType = [...new Set(types)].join(', ');
        let totalPower = 0;
        chargerJson.connectors.forEach((conn) => {
          const p = Number(conn.maxPower || conn.power);
          if (!Number.isNaN(p)) totalPower += p;
        });
        if (totalPower > 0) chargerJson.power = totalPower;
      }
      return chargerJson;
    });
  }

  async getSuperadminBookingsList() {
    const { Booking, Station, User, Vehicle, WalletTransaction } = this.models;
    const [bookings, usersAll, stations] = await Promise.all([
      Booking.findAll({ order: [['createdAt', 'DESC']] }).catch(() => []),
      User.findAll({ attributes: ['id', 'name'] }).catch(() => []),
      Station.findAll({ attributes: ['id', 'name'] }).catch(() => []),
    ]);
    const userMap = new Map(usersAll.map((u) => [u.id, u.name]));
    const stationMap = new Map(stations.map((s) => [s.id, s.name || s.id]));
    const userIds = Array.from(new Set(bookings.map((b) => b.userId).filter(Boolean)));
    const vehicleIds = Array.from(new Set(bookings.map((b) => b.vehicleId).filter(Boolean)));
    const bookingIds = bookings.map((b) => b.id).filter(Boolean);

    const [users, vehicles, transactions] = await Promise.all([
      userIds.length ? User.findAll({ where: { id: { [Op.in]: userIds } } }).catch(() => []) : [],
      vehicleIds.length ? Vehicle.findAll({ where: { id: { [Op.in]: vehicleIds } } }).catch(() => []) : [],
      bookingIds.length ? WalletTransaction.findAll({ where: { reference: { [Op.in]: bookingIds } } }).catch(() => []) : [],
    ]);
    const userObjMap = new Map(users.map((u) => [u.id, u]));
    const vehicleObjMap = new Map(vehicles.map((v) => [v.id, v]));
    const txMap = new Map(transactions.map((tx) => [tx.reference, tx]));

    return bookings.map((b) => {
      const plain = { ...b };
      plain.user = userObjMap.get(plain.userId) || null;
      plain.userName = userMap.get(plain.userId) || 'Unknown User';
      plain.vehicle = vehicleObjMap.get(plain.vehicleId) || null;
      plain.payment = txMap.get(plain.id) || null;
      plain.stationName = stationMap.get(plain.stationId) || 'Unknown Station';
      plain.loc = plain.stationName;
      plain.startTimeFormatted = plain.startTime ? new Date(plain.startTime).toLocaleString('en-GB') : null;
      plain.endTimeFormatted = plain.endTime ? new Date(plain.endTime).toLocaleString('en-GB') : null;
      plain.stopTime = plain.endTime;
      plain.stopTimeFormatted = plain.endTimeFormatted;
      plain.reservedUntilFormatted = plain.reservedUntil ? new Date(plain.reservedUntil).toLocaleString('en-GB') : null;
      return plain;
    });
  }
}
