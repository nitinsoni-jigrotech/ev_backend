import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { getJwtSecret } from '../../common/config/index.js';
import { Op, query, queryAll, queryOne } from '../../common/db/index.js';
import { clearSessionCache, verifyJwtToken } from '../../common/middleware/authMiddleware.js';
import { createAppModels, RepositoryStore } from '../../common/models/index.js';
import { LegacyPortalAuthService } from '../../auth/services/LegacyPortalAuthService.js';
import { sendOtp as sendEmailOtp } from '../../common/integrations/email.js';
import { calculateSessionFinancials, parseEnergy } from '../../payments/settlement/financialUtils.js';
import { maskEmailValue } from '../../common/utils/logger.js';

export class AdminDashboardAuthService {
  constructor(deps = {}) {
    this.logger = deps.logger || console;
    this.models = deps.models || createAppModels(this.logger);
    this.repos = deps.repos || new RepositoryStore(this.logger);
    this.portalAuth = deps.portalAuth || new LegacyPortalAuthService({ models: this.models, logger: this.logger });
    this.getOperationsTicketsFn = deps.getOperationsTickets || null;
  }

  _extractBearerUser(req) {
    let user = req?.user ? { ...req.user } : {};
    const authHeader = req?.headers?.authorization || req?.headers?.Authorization;
    if (authHeader && String(authHeader).startsWith('Bearer ')) {
      try {
        const token = String(authHeader).replace(/^Bearer\s+/i, '').trim();
        const decoded = verifyJwtToken(token);
        if (decoded) {
          user = {
            ...decoded,
            ...user,
            id: user.id || decoded.id || decoded.sub || decoded.userId,
            sub: user.sub || decoded.sub || decoded.id,
            roles: user.roles || decoded.roles || (decoded.role ? [decoded.role] : (user.role ? [user.role] : [])),
            role: user.role || decoded.role || decoded.roles?.[0] || user.roles?.[0],
            email: user.email || decoded.email,
            userCode: user.userCode || decoded.userCode,
            assignedStations: user.assignedStations || decoded.assignedStations,
            assignedOwners: user.assignedOwners || decoded.assignedOwners,
            stations: user.stations || decoded.stations,
            owners: user.owners || decoded.owners,
          };
        }
      } catch {
        // invalid or expired token — caller remains anonymous / req.user only
      }
    }
    return user;
  }

  async getAdminScopeIds(req) {
    const { User, Station } = this.models;
    const user = this._extractBearerUser(req);
    if (!user || (!user.id && !user.sub && !user.email)) return null;

    const roles = Array.isArray(user.roles)
      ? user.roles.map((r) => String(r).toUpperCase())
      : [String(user.role || '').toUpperCase()];

    const isSuperAdmin = roles.some((r) => r === 'SUPER_ADMIN' || r === 'SUPERADMIN' || r === 'SUPER_ADMINISTRATOR') || user.id === 'SA_001' || user.sub === 'SA_001';
    if (isSuperAdmin) return null;

    const isStationOwner = roles.some((r) => r === 'STATION_OWNER' || r === 'STATIONOWNER' || r === 'OWNER');
    const isAdmin = roles.some((r) => r === 'ADMIN' || r === 'ADMINISTRATOR') || isStationOwner;
    if (!isAdmin) return null;

    const adminId = String(user.id || user.sub || user.userCode || '');
    if (!adminId) return null;

    const adminKeys = [adminId];
    if (user.email) adminKeys.push(String(user.email));
    if (user.userCode) adminKeys.push(String(user.userCode));
    if (user.sub && !adminKeys.includes(String(user.sub))) adminKeys.push(String(user.sub));

    let adminCreatedAt = null;
    try {
      const dbUser = await User.findOne({
        where: {
          [Op.or]: [
            { id: adminId },
            ...(user.email ? [{ email: user.email }] : []),
          ],
        },
        attributes: ['id', 'createdAt'],
      }).catch(() => null);
      if (dbUser?.createdAt) adminCreatedAt = new Date(dbUser.createdAt);
    } catch {
      // ignore
    }

    if (isStationOwner) {
      let userAssignedStations = [];
      if (Array.isArray(user.assignedStations)) {
        userAssignedStations = user.assignedStations.map((s) => String(typeof s === 'object' ? (s.id || s.code || s.stationId || s.name || s) : s));
      }
      if (Array.isArray(user.stations)) {
        userAssignedStations = [...userAssignedStations, ...user.stations.map((s) => String(typeof s === 'object' ? (s.id || s.code || s.stationId || s.name || s) : s))];
      }
      if (user.assignedStationId) userAssignedStations.push(String(user.assignedStationId));
      if (user.stationId) userAssignedStations.push(String(user.stationId));

      const ownerStations = await Station.findAll({
        where: {
          [Op.or]: [
            { ownerId: { [Op.in]: adminKeys } },
            { adminId: { [Op.in]: adminKeys } },
            ...(userAssignedStations.length > 0 ? [{ id: { [Op.in]: userAssignedStations } }] : []),
          ],
        },
        attributes: ['id', 'name'],
      }).catch(() => []);
      const stationIds = [...new Set([
        ...ownerStations.map((s) => String(s.id)),
        ...userAssignedStations,
      ])].filter(Boolean);
      return { adminId, ownerIds: adminKeys, stationIds, isStationOwner: true, adminCreatedAt: null, adminKeys: [...new Set(adminKeys)] };
    }

    const assignedOwners = await User.findAll({
      where: {
        [Op.or]: [
          { assignedAdminId: { [Op.in]: adminKeys } },
          { createdBy: { [Op.in]: adminKeys } },
          { adminId: { [Op.in]: adminKeys } },
          { parentAdminId: { [Op.in]: adminKeys } },
        ],
      },
      attributes: ['id', 'email', 'name', 'role', 'status'],
    }).catch(() => []);

    let userAssignedOwners = [];
    if (Array.isArray(user.assignedOwners)) {
      userAssignedOwners = user.assignedOwners.map((o) => String(typeof o === 'object' ? (o.id || o.ownerId || o._id || o.email || o) : o));
    }
    if (Array.isArray(user.owners)) {
      userAssignedOwners = [...userAssignedOwners, ...user.owners.map((o) => String(typeof o === 'object' ? (o.id || o.ownerId || o._id || o.email || o) : o))];
    }

    let additionalOwners = [];
    if (userAssignedOwners.length > 0) {
      additionalOwners = await User.findAll({
        where: {
          [Op.or]: [
            { id: { [Op.in]: userAssignedOwners } },
            { email: { [Op.in]: userAssignedOwners } },
            { name: { [Op.in]: userAssignedOwners } },
          ],
        },
        attributes: ['id', 'email', 'name', 'role', 'status'],
      }).catch(() => []);
    }

    const allOwnersList = [...assignedOwners, ...additionalOwners];
    const ownerIds = [...new Set([
      ...allOwnersList.map((o) => String(o.id)),
      ...allOwnersList.map((o) => String(o.email || '')).filter(Boolean),
      ...allOwnersList.map((o) => String(o.name || '')).filter(Boolean),
      ...allOwnersList.map((o) => String(o.userCode || '')).filter(Boolean),
      ...userAssignedOwners,
    ])].filter(Boolean);

    const ownerAssignedStations = [];
    allOwnersList.forEach((o) => {
      if (Array.isArray(o.assignedStations)) {
        ownerAssignedStations.push(...o.assignedStations.map((s) => String(typeof s === 'object' ? (s.id || s.stationId || s.name || s) : s)));
      }
      if (o.assignedStationId) ownerAssignedStations.push(String(o.assignedStationId));
      if (o.stationId) ownerAssignedStations.push(String(o.stationId));
    });

    const assignedStations = await Station.findAll({
      where: {
        [Op.or]: [
          ...(ownerIds.length > 0 ? [{ ownerId: { [Op.in]: ownerIds } }] : []),
          { adminId: { [Op.in]: adminKeys } },
          ...(ownerAssignedStations.length > 0 ? [{ id: { [Op.in]: ownerAssignedStations } }] : []),
        ],
      },
      attributes: ['id', 'name'],
    }).catch(() => []);

    let userAssignedStations = [];
    if (Array.isArray(user.assignedStations)) {
      userAssignedStations = user.assignedStations.map((s) => String(typeof s === 'object' ? (s.id || s.code || s.stationId || s.name || s) : s));
    }
    if (Array.isArray(user.stations)) {
      userAssignedStations = [...userAssignedStations, ...user.stations.map((s) => String(typeof s === 'object' ? (s.id || s.code || s.stationId || s.name || s) : s))];
    }
    if (user.assignedStationId) userAssignedStations.push(String(user.assignedStationId));

    const stationIds = [...new Set([
      ...assignedStations.map((s) => String(s.id)),
      ...assignedStations.map((s) => String(s.name || '')).filter(Boolean),
      ...ownerAssignedStations,
      ...userAssignedStations,
    ])].filter(Boolean);

    return { adminId, ownerIds, stationIds, isStationOwner: false, adminCreatedAt, adminKeys: [...new Set(adminKeys)] };
  }

  _parseDateFilter(queryParams = {}) {
    const period = queryParams?.period || (queryParams?.startDate && queryParams?.endDate ? 'custom' : '30days');

    if (period === 'today') {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const end = new Date();
      end.setHours(23, 59, 59, 999);
      return { startDate: start, endDate: end, days: 1, interval: 'day' };
    }
    if (period === 'yesterday') {
      const start = new Date();
      start.setDate(start.getDate() - 1);
      start.setHours(0, 0, 0, 0);
      const end = new Date();
      end.setDate(end.getDate() - 1);
      end.setHours(23, 59, 59, 999);
      return { startDate: start, endDate: end, days: 1, interval: 'day' };
    }
    if (period === '7days') {
      const start = new Date();
      start.setDate(start.getDate() - 6);
      start.setHours(0, 0, 0, 0);
      const end = new Date();
      end.setHours(23, 59, 59, 999);
      return { startDate: start, endDate: end, days: 7, interval: 'day' };
    }
    if (period === '6months') {
      const start = new Date();
      start.setMonth(start.getMonth() - 5);
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
      const end = new Date();
      end.setHours(23, 59, 59, 999);
      return { startDate: start, endDate: end, days: 180, interval: 'month' };
    }
    if (period === '1year') {
      const start = new Date();
      start.setMonth(start.getMonth() - 11);
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
      const end = new Date();
      end.setHours(23, 59, 59, 999);
      return { startDate: start, endDate: end, days: 365, interval: 'month' };
    }
    if (period === 'custom' || (queryParams?.startDate && queryParams?.endDate)) {
      const start = new Date(queryParams.startDate && String(queryParams.startDate).length === 10 ? `${queryParams.startDate}T00:00:00.000` : queryParams.startDate);
      start.setHours(0, 0, 0, 0);
      const end = new Date(queryParams.endDate && String(queryParams.endDate).length === 10 ? `${queryParams.endDate}T23:59:59.999` : queryParams.endDate);
      end.setHours(23, 59, 59, 999);
      const diffDays = Math.max(Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)), 1);
      const interval = diffDays > 730 ? 'year' : (diffDays > 45 ? 'month' : 'day');
      return { startDate: start, endDate: end, days: diffDays, interval };
    }

    const start = new Date();
    start.setDate(start.getDate() - 29);
    start.setHours(0, 0, 0, 0);
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    return { startDate: start, endDate: end, days: 30, interval: 'day' };
  }

  _buildScopedBookingWhere(scope, dateFilter) {
    const bookingWhere = {};
    if (dateFilter?.startDate && dateFilter?.endDate) {
      bookingWhere.createdAt = { [Op.between]: [dateFilter.startDate, dateFilter.endDate] };
    }
    if (!scope) return bookingWhere;

    if (scope.isStationOwner) {
      const ownerConds = [];
      if (scope.ownerIds?.length > 0) ownerConds.push({ ownerId: { [Op.in]: scope.ownerIds } });
      if (scope.stationIds?.length > 0) ownerConds.push({ stationId: { [Op.in]: scope.stationIds } });
      if (ownerConds.length > 0) bookingWhere[Op.or] = ownerConds;
      else bookingWhere.stationId = '__none__';
      return bookingWhere;
    }

    const adminKeys = scope.adminKeys || [scope.adminId];
    const stationIds = scope.stationIds || [];
    const adminOrConds = [];
    if (adminKeys.length > 0) adminOrConds.push({ adminId: { [Op.in]: adminKeys } });
    if (stationIds.length > 0) {
      const stCond = { stationId: { [Op.in]: stationIds } };
      if (scope.adminCreatedAt) stCond.createdAt = { [Op.gte]: scope.adminCreatedAt };
      adminOrConds.push(stCond);
    }
    if (adminOrConds.length > 0) bookingWhere[Op.or] = adminOrConds;
    else bookingWhere.stationId = '__none__';
    return bookingWhere;
  }

  async _enrichAssignedScope(userObj) {
    const { User, Station } = this.models;
    let assignedOwners = [];
    let assignedStations = [];
    try {
      const adminKeys = [String(userObj.id)];
      if (userObj.email) adminKeys.push(String(userObj.email));
      if (userObj.userCode) adminKeys.push(String(userObj.userCode));

      const owners = await User.findAll({
        where: {
          [Op.or]: [
            { assignedAdminId: { [Op.in]: adminKeys } },
            { adminId: { [Op.in]: adminKeys } },
            { parentAdminId: { [Op.in]: adminKeys } },
            { createdBy: { [Op.in]: adminKeys } },
          ],
        },
        attributes: ['id'],
      }).catch(() => []);
      assignedOwners = owners.map((o) => String(o.id));
      const stationsWhere = assignedOwners.length > 0
        ? { [Op.or]: [{ ownerId: { [Op.in]: assignedOwners } }, { adminId: { [Op.in]: adminKeys } }] }
        : { adminId: { [Op.in]: adminKeys } };
      const stations = await Station.findAll({ where: stationsWhere, attributes: ['id'] }).catch(() => []);
      assignedStations = stations.map((s) => String(s.id));
    } catch {
      // ignore
    }
    return { ...userObj, assignedOwners, assignedStations };
  }

  async login(body = {}, reqMeta = {}) {
    const { User } = this.models;
    const email = body.username || body.email;
    const password = body.password;
    const jwtSecret = getJwtSecret();

    const user = await User.findOne({ where: { email } });
    if (!user) {
      const err = new Error('Invalid email or password');
      err.statusCode = 401;
      throw err;
    }

    const userStatusStr = String(user.status || '').toLowerCase();
    if (['suspended', 'deactivated', 'inactive', 'disabled'].includes(userStatusStr)) {
      const err = new Error('Your account has been deactivated. Please contact the support team.');
      err.statusCode = 403;
      err.accountDeactivated = true;
      throw err;
    }

    const storedPw = String(user.password ?? user.passwordHash ?? '');
    const plainPw = String(password || '');
    const shaPw = crypto.createHash('sha256').update(plainPw).digest('hex');
    let isValid = storedPw === plainPw || (storedPw.length === 64 && storedPw.toLowerCase() === shaPw);
    if (!isValid && (storedPw.startsWith('$2a$') || storedPw.startsWith('$2b$') || storedPw.startsWith('$2y$'))) {
      isValid = await bcrypt.compare(plainPw, storedPw);
    }
    if (!isValid) {
      const msg = `[AUTH FAILURE] Admin login invalid password email=${maskEmailValue(email)} ip=${reqMeta.ip || 'unknown'}`;
      if (typeof this.logger?.logTo === 'function') this.logger.logTo('auth', 'warn', msg);
      else this.logger.warn?.(msg);
      const err = new Error('Invalid email or password');
      err.statusCode = 401;
      throw err;
    }

    if (user.is2FAEnabled) {
      const otp = String(Math.floor(100000 + Math.random() * 900000));
      const expiresAt = new Date();
      expiresAt.setMinutes(expiresAt.getMinutes() + 5);
      await User.updateByPk(user.id, { otp, otpExpiresAt: expiresAt });
      sendEmailOtp(user.email, otp, null, user.name).catch((err) => {
        const msg = `[2FA] Failed to send OTP email to ${maskEmailValue(user.email)}: ${err?.message || err}`;
        if (typeof this.logger?.logTo === 'function') this.logger.logTo('auth', 'error', msg, { userId: String(user.id), error: err });
        else this.logger.error?.(msg);
      });
      const tempToken = jwt.sign({ id: user.id, sub: user.id, email: user.email, role: user.role, isTemp: true }, jwtSecret, { expiresIn: '15m' });
      return {
        requireOtp: true,
        tempToken,
        message: 'An OTP has been sent to your email.',
      };
    }

    const sessionId = crypto.randomUUID();
    await User.updateByPk(user.id, { currentSessionId: sessionId, lastLogin: new Date() });
    clearSessionCache(user.id);
    const token = jwt.sign(
      {
        sub: user.id,
        id: user.id,
        user_id: user.id,
        preferred_username: user.name || '',
        email: user.email,
        role: user.role,
        roles: [user.role],
        tenant_id: String(user.tenantId || 1),
        sessionId,
      },
      jwtSecret,
      { algorithm: 'HS256', expiresIn: process.env.JWT_EXPIRES_IN || '30d' }
    );

    const ip = reqMeta.ip || 'Unknown IP';
    const device = String(reqMeta.userAgent || 'Web Browser').substring(0, 50);
    await query(
      `DELETE FROM "LoginSessions" WHERE "userId" = $1 AND "id" NOT IN (SELECT "id" FROM "LoginSessions" WHERE "userId" = $1 ORDER BY "loginAt" DESC LIMIT 14)`,
      [user.id]
    ).catch(() => {});
    await query(
      `INSERT INTO "LoginSessions" (id, "userId", device, location, "ipAddress", "loginAt", "tenantId") VALUES ($1, $2, $3, $4, $5, NOW(), 1)`,
      [crypto.randomUUID(), user.id, device, 'Platform Network', ip]
    ).catch(() => {});

    const userObj = await this._enrichAssignedScope(user);
    return { message: 'Login successful', token, user: userObj };
  }

  async verifyOtp(body = {}, reqMeta = {}) {
    const { User } = this.models;
    const jwtSecret = getJwtSecret();
    const { tempToken, otp } = body;

    let payload;
    try {
      payload = jwt.verify(tempToken, jwtSecret);
    } catch {
      const err = new Error('Invalid or expired temporary token');
      err.statusCode = 401;
      throw err;
    }

    if (!payload.isTemp || !payload.id) {
      const err = new Error('Invalid temporary token');
      err.statusCode = 401;
      throw err;
    }

    const user = await User.findByPk(payload.id);
    if (!user) {
      const err = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }
    if (user.otp !== otp) {
      const err = new Error('Invalid OTP');
      err.statusCode = 400;
      throw err;
    }
    if (user.otpExpiresAt && new Date() > new Date(user.otpExpiresAt)) {
      const err = new Error('OTP has expired');
      err.statusCode = 400;
      throw err;
    }

    const sessionId = crypto.randomUUID();
    await User.updateByPk(user.id, { otp: null, otpExpiresAt: null, currentSessionId: sessionId, lastLogin: new Date() });
    clearSessionCache(user.id);
    const token = jwt.sign(
      {
        sub: user.id,
        id: user.id,
        user_id: user.id,
        preferred_username: user.name || '',
        email: user.email,
        role: user.role,
        roles: [user.role],
        tenant_id: String(user.tenantId || 1),
        sessionId,
      },
      jwtSecret,
      { algorithm: 'HS256', expiresIn: process.env.JWT_EXPIRES_IN || '30d' }
    );

    const ip = reqMeta.ip || 'Unknown IP';
    const device = String(reqMeta.userAgent || 'Web Browser').substring(0, 50);
    await query(
      `DELETE FROM "LoginSessions" WHERE "userId" = $1 AND "id" NOT IN (SELECT "id" FROM "LoginSessions" WHERE "userId" = $1 ORDER BY "loginAt" DESC LIMIT 14)`,
      [user.id]
    ).catch(() => {});
    await query(
      `INSERT INTO "LoginSessions" (id, "userId", device, location, "ipAddress", "loginAt", "tenantId") VALUES ($1, $2, $3, $4, $5, NOW(), 1)`,
      [crypto.randomUUID(), user.id, device, 'Platform Network', ip]
    ).catch(() => {});

    const verifiedUserObj = await this._enrichAssignedScope(user);
    return { message: 'Login successful', token, user: verifiedUserObj };
  }

  async resendOtp(body = {}) {
    const { User } = this.models;
    const jwtSecret = getJwtSecret();
    const { tempToken } = body;

    let payload;
    try {
      payload = jwt.verify(tempToken, jwtSecret);
    } catch {
      const err = new Error('Invalid or expired temporary token');
      err.statusCode = 401;
      throw err;
    }

    const user = await User.findByPk(payload.id);
    if (!user) {
      const err = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }

    const otp = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = new Date();
    expiresAt.setMinutes(expiresAt.getMinutes() + 5);
    await User.updateByPk(user.id, { otp, otpExpiresAt: expiresAt });
    sendEmailOtp(user.email, otp, null, user.name).catch((err) => {
      const msg = `[2FA] Failed to resend OTP email to ${maskEmailValue(user.email)}: ${err?.message || err}`;
      if (typeof this.logger?.logTo === 'function') this.logger.logTo('auth', 'error', msg, { userId: String(user.id), error: err });
      else this.logger.error?.(msg);
    });

    return { message: 'A new OTP has been sent to your email.' };
  }

  async getRole2FAConfig() {
    return this.models.RoleConfig.findAll();
  }

  async updateRole2FAConfig(body = {}) {
    const { RoleConfig } = this.models;
    const { roleName, is2FAEnabled } = body || {};
    if (!roleName || typeof is2FAEnabled !== 'boolean') {
      const err = new Error('roleName and boolean is2FAEnabled are required');
      err.statusCode = 400;
      throw err;
    }
    const existing = await RoleConfig.findOne({ where: { roleName } }).catch(() => null);
    let config;
    if (existing) {
      config = await RoleConfig.updateByPk(existing.roleName, { is2FAEnabled });
    } else {
      config = await RoleConfig.create({ roleName, is2FAEnabled });
    }
    return { message: `2FA ${is2FAEnabled ? 'enabled' : 'disabled'} for ${roleName}`, config };
  }

  async getSuperadminDashboardStats(req) {
    const { Station, Charger, ConnectorType, SupportTicket, User, Settlement, Booking, Refund } = this.models;
    const Connector = this.repos.Connector;

    const dateFilter = this._parseDateFilter(req?.query);
    const bookingWhere = {
      createdAt: { [Op.between]: [dateFilter.startDate, dateFilter.endDate] },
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
    const settlementSumRow = await queryOne(
      `SELECT COALESCE(SUM("amount"), 0) AS total FROM "Settlements" WHERE "status" IN ('Pending', 'pending', 'Pending Verification')`,
    ).catch(() => null);
    const pendingSettlements = Number(settlementSumRow?.total || 0);

    const totalEvUsers = await User.count({ where: { role: { [Op.in]: ['EV_USER', 'EV User', 'EvUser', 'ev_user'] } } }).catch(() => 0);
    const b2bUsers = await User.count({ where: { role: { [Op.in]: ['B2B_USER', 'B2B User', 'B2B'] } } }).catch(() => 0);
    const b2cUsers = await User.count({ where: { role: { [Op.in]: ['EV_USER', 'EV User', 'B2C_USER', 'B2C User', 'B2C'] } } }).catch(() => 0);
    const stationOwners = await User.count({ where: { role: { [Op.in]: ['STATION_OWNER', 'StationOwner', 'station_owner', 'Station Owner', 'STATIONOWNER'] } } }).catch(() => 0);
    const totalTechnicians = await User.count({ where: { role: { [Op.in]: ['TECHNICIAN', 'Technician', 'technician'] } } }).catch(() => 0);
    const totalRefunds = await Refund.count().catch(() => 0);

    let totalChargingRevenue = 0;
    let totalEnergyDispensed = 0;
    try {
      const row = await queryOne(`
        SELECT
          COALESCE(SUM(
            CASE
              WHEN "currentCost" IS NOT NULL AND "currentCost" > 0 THEN "currentCost"
              WHEN "actualAmount" IS NOT NULL AND "actualAmount" > 0 THEN "actualAmount"
              WHEN "refundedAmount" IS NOT NULL AND "refundedAmount" > 0 THEN GREATEST("amount" - "refundedAmount", 0)
              ELSE "amount"
            END
          ), 0) AS total_charging_revenue,
          COALESCE(SUM(COALESCE("energy", 0)), 0) AS total_energy
        FROM "Bookings"
        WHERE LOWER("status") IN ('completed', 'charging', 'active', 'ongoing', 'confirmed')
          AND "createdAt" >= $1 AND "createdAt" <= $2
      `, [dateFilter.startDate, dateFilter.endDate]);
      if (row) {
        totalChargingRevenue = Number(row.total_charging_revenue || 0);
        totalEnergyDispensed = Number(row.total_energy || 0);
      }
    } catch {
      const chargingBookings = await Booking.findAll({
        where: {
          ...bookingWhere,
          status: { [Op.in]: ['Completed', 'completed', 'active', 'charging', 'Charging', 'Ongoing', 'ongoing', 'confirmed', 'Confirmed'] },
        },
      }).catch(() => []);
      totalChargingRevenue = chargingBookings.reduce((sum, b) => {
        const val = Number(b.currentCost ?? b.actualAmount ?? (b.refundedAmount != null ? Math.max(Number(b.amount) - Number(b.refundedAmount), 0) : b.amount)) || 0;
        return sum + val;
      }, 0);
      totalEnergyDispensed = chargingBookings.reduce((sum, b) => sum + parseEnergy(b), 0);
    }

    const totalSessions = await Booking.count({ where: bookingWhere });
    const activeSessions = await Booking.count({
      where: { status: { [Op.in]: ['active', 'charging', 'Charging', 'confirmed', 'Ongoing', 'ongoing', 'in_progress'] } },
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
      totalRefunds,
    };
  }

  async getDashboardStats(req) {
    const { Station, Charger, ConnectorType, SupportTicket, User, Settlement, Booking, Refund } = this.models;
    const Connector = this.repos.Connector;
    const Tenant = this.repos.Tenant;

    const scope = await this.getAdminScopeIds(req);
    const dateFilter = this._parseDateFilter(req?.query);

    const stationWhere = scope ? { ownerId: { [Op.in]: scope.ownerIds.length > 0 ? scope.ownerIds : ['__none__'] } } : {};
    const chargerWhere = scope ? { stationId: { [Op.in]: scope.stationIds.length > 0 ? scope.stationIds : ['__none__'] } } : {};
    const bookingWhere = this._buildScopedBookingWhere(scope, dateFilter);
    const settlementWhere = scope ? { ownerId: { [Op.in]: scope.ownerIds.length > 0 ? scope.ownerIds : ['__none__'] } } : {};
    const ticketWhere = scope ? { stationId: { [Op.in]: scope.stationIds.length > 0 ? scope.stationIds : ['__none__'] } } : {};

    const totalStationsCount = await Station.count({ where: stationWhere });
    const activeStations = await Station.count({ where: { ...stationWhere, status: { [Op.in]: ['approved', 'active', 'Approved', 'Active'] } } });
    const faultyStations = await Station.count({ where: { ...stationWhere, status: { [Op.in]: ['faulty', 'Faulty'] } } });

    const scopedStationsForRate = await Station.findAll({
      where: { ...stationWhere, status: { [Op.in]: ['approved', 'active', 'Approved', 'Active', 'ONLINE', 'online'] } },
      attributes: ['id', 'name', 'pricePerUnit', 'priceDC', 'status'],
    }).catch(() => []);
    const validStationRates = scopedStationsForRate.map((s) => Number(s.pricePerUnit) || Number(s.priceDC) || 0).filter((r) => r > 0);
    const configuredUnitRate = validStationRates.length > 0
      ? Math.round((validStationRates.reduce((a, b) => a + b, 0) / validStationRates.length) * 100) / 100
      : 19.00;

    const faultKeywords = ['Faulted', 'Fault', 'faulty', 'faulted', 'Faulty', 'FAULTED', 'Unavailable', 'unavailable', 'UNAVAILABLE', 'Error', 'error', 'ERROR', 'Inoperative', 'inoperative'];
    const faultedConnWhere = scope ? { stationId: { [Op.in]: scope.stationIds.length > 0 ? scope.stationIds : ['__none__'] }, status: { [Op.in]: faultKeywords } } : { status: { [Op.in]: faultKeywords } };
    const faultedConnectors = await Connector.findAll({ where: faultedConnWhere }).catch(() => []);
    const faultedConnectorTypes = await ConnectorType.findAll({ where: faultedConnWhere }).catch(() => []);
    const faultedChargersList = await Charger.findAll({ where: { ...chargerWhere, status: { [Op.in]: faultKeywords } } }).catch(() => []);
    const faultedSet = new Set();
    faultedConnectors.forEach((c) => faultedSet.add(String(c.ocppConnectionName || c.stationId || c.id)));
    faultedConnectorTypes.forEach((ct) => { if (ct.chargerId) faultedSet.add(String(ct.chargerId)); });
    faultedChargersList.forEach((ch) => faultedSet.add(String(ch.id)));
    const faultedChargersCount = Math.max(faultedSet.size, faultedConnectors.length, faultedConnectorTypes.length, faultedChargersList.length);
    const totalFaultedConnectors = Math.max(faultedConnectors.length, faultedConnectorTypes.length, faultedChargersCount);

    let openTickets = 0;
    try {
      if (this.getOperationsTicketsFn) {
        const opsTickets = await this.getOperationsTicketsFn(req);
        openTickets = opsTickets.filter((t) => {
          const rawStatus = String(t.status || '').toLowerCase().trim();
          const isNotOpen = rawStatus.includes('super') || rawStatus.includes('escalat') || rawStatus.includes('progress') || rawStatus.includes('resolve') || rawStatus.includes('close') || rawStatus.includes('completed') || rawStatus.includes('awaiting');
          return !isNotOpen;
        }).length;
      } else {
        throw new Error('fallback');
      }
    } catch {
      openTickets = await SupportTicket.count({
        where: { ...(Object.keys(ticketWhere).length > 0 ? ticketWhere : {}), status: { [Op.in]: ['Open', 'Pending', 'open', 'pending'] } },
      }).catch(() => 0);
    }

    const totalTechnicians = await User.count({
      where: {
        role: { [Op.in]: ['TECHNICIAN', 'Technician', 'technician'] },
        status: { [Op.notIn]: ['Inactive', 'inactive', 'Suspended', 'suspended', 'Deleted'] },
      },
    }).catch(async () => User.count({ where: { role: 'TECHNICIAN' } }));

    let availableTechnicians = 0;
    try {
      const allTechs = await User.findAll({
        where: {
          role: { [Op.in]: ['TECHNICIAN', 'Technician', 'technician'] },
          status: { [Op.notIn]: ['Inactive', 'inactive', 'Suspended', 'suspended', 'Deleted'] },
        },
      });
      for (const tech of allTechs) {
        const techKeys = [String(tech.id), tech.email, tech.name].filter(Boolean);
        const tickets = await SupportTicket.findAll({ where: { assignedTo: { [Op.in]: techKeys } } }).catch(() => []);
        const activeTickets = tickets.filter((j) => {
          const s = (j.status || '').toLowerCase().trim();
          return s !== 'resolved' && s !== 'closed' && s !== 'deleted' && s !== 'completed';
        });
        const highCount = activeTickets.filter((j) => ['CRITICAL', 'HIGH'].includes((j.priority || '').toUpperCase())).length;
        const medCount = activeTickets.filter((j) => (j.priority || '').toUpperCase() === 'MEDIUM').length;
        const lowCount = activeTickets.filter((j) => {
          const p = (j.priority || '').toUpperCase();
          return p === 'LOW' || (!p && p !== 'HIGH' && p !== 'CRITICAL' && p !== 'MEDIUM');
        }).length;
        const isCapacityFull = highCount >= 2 && medCount >= 4 && lowCount >= 6;
        const isOffline = ['offline', 'inactive', 'suspended', 'deleted'].includes(String(tech.status || '').toLowerCase());
        if (!isCapacityFull && !isOffline) availableTechnicians++;
      }
    } catch {
      availableTechnicians = totalTechnicians;
    }
    if (availableTechnicians === 0 && totalTechnicians > 0) availableTechnicians = totalTechnicians;
    const technicians = availableTechnicians;

    const pendingSettlements = await Settlement.count({
      where: { ...settlementWhere, status: { [Op.in]: ['Pending', 'pending'] } },
    });

    let totalChargingRevenue = 0;
    let totalEnergyDispensed = 0;
    if (!scope || (scope.stationIds?.length > 0)) {
      try {
        const params = [dateFilter.startDate, dateFilter.endDate];
        let stationClause = '';
        if (scope?.stationIds?.length > 0) {
          params.push(scope.stationIds);
          stationClause = `AND "stationId" = ANY($3::text[])`;
        } else if (scope) {
          stationClause = `AND "stationId" = '__none__'`;
        }
        const row = await queryOne(`
          SELECT
            COALESCE(SUM(
              CASE
                WHEN "actualAmount" IS NOT NULL AND "actualAmount" > 0 THEN "actualAmount"
                WHEN "currentCost" IS NOT NULL AND "currentCost" > 0 THEN "currentCost"
                WHEN "refundedAmount" IS NOT NULL AND "refundedAmount" > 0 THEN GREATEST("amount" - "refundedAmount", 0)
                ELSE "amount"
              END
            ), 0) as total_charging_revenue,
            COALESCE(SUM(COALESCE("energy", 0)), 0) as total_energy
          FROM "Bookings"
          WHERE LOWER("status") IN ('completed', 'charging', 'active', 'ongoing', 'confirmed')
            ${stationClause}
            AND "createdAt" >= $1 AND "createdAt" <= $2
        `, params);
        if (row) {
          totalChargingRevenue = Number(row.total_charging_revenue || 0);
          totalEnergyDispensed = Number(row.total_energy || 0);
        }
      } catch {
        const chargingBookings = await Booking.findAll({
          where: {
            ...bookingWhere,
            status: { [Op.in]: ['Completed', 'completed', 'active', 'charging', 'Charging', 'Ongoing', 'ongoing'] },
          },
        }).catch(() => []);
        totalChargingRevenue = chargingBookings.reduce((sum, b) => {
          const val = Number((b.actualAmount != null && Number(b.actualAmount) > 0) ? b.actualAmount : (b.currentCost ?? (b.refundedAmount != null ? Math.max(Number(b.amount) - Number(b.refundedAmount), 0) : b.amount))) || 0;
          return sum + val;
        }, 0);
        totalEnergyDispensed = chargingBookings.reduce((sum, b) => sum + parseEnergy(b), 0);
      }
    }

    let totalSuperAdminCommission = 0;
    let totalAdminCommission = 0;
    let totalOwnerCommission = 0;
    let totalGatewayFee = 0;
    let totalGovtCost = 0;

    try {
      const tenant = await Tenant.findOne().catch(() => null);
      const superAdminRate = tenant?.superAdminCommissionRate != null ? Number(tenant.superAdminCommissionRate) : 10;
      const adminCommissionPct = (tenant?.adminCommissionRate ?? tenant?.commissionRate) != null
        ? Number(tenant.adminCommissionRate ?? tenant.commissionRate)
        : 5;
      const ownerSharePct = tenant?.ownerShareRate != null ? Number(tenant.ownerShareRate) : 79.94;
      const gatewayRate = tenant?.paymentGatewayRate != null ? Number(tenant.paymentGatewayRate) : 2;
      const commGstRate = tenant?.commissionGstRate != null ? Number(tenant.commissionGstRate) : 18;

      const commBookings = await Booking.findAll({
        where: {
          ...bookingWhere,
          status: { [Op.in]: ['Completed', 'completed'] },
          financialStatus: { [Op.or]: [{ [Op.ne]: 'NEEDS_REVIEW' }, null] },
        },
      }).catch(() => []);

      commBookings.forEach((b) => {
        const fin = calculateSessionFinancials(b, {
          superAdminRate,
          adminShareRate: adminCommissionPct,
          ownerShareRate: ownerSharePct,
          gatewayRate,
          commissionGstRate: commGstRate,
        });
        totalSuperAdminCommission += fin.superAdminCommission;
        totalAdminCommission += fin.adminCommission;
        totalOwnerCommission += fin.ownerCommission;
        totalGatewayFee += fin.gatewayFee;
        totalGovtCost += fin.units * fin.govtRate;
      });
      totalSuperAdminCommission = parseFloat(totalSuperAdminCommission.toFixed(2));
      totalAdminCommission = parseFloat(totalAdminCommission.toFixed(2));
      totalOwnerCommission = parseFloat(totalOwnerCommission.toFixed(2));
      totalGatewayFee = parseFloat(totalGatewayFee.toFixed(2));
      totalGovtCost = parseFloat(totalGovtCost.toFixed(2));
    } catch {
      // ignore
    }

    const totalSessions = await Booking.count({ where: bookingWhere });
    const activeSessions = await Booking.count({
      where: {
        ...(scope ? { stationId: { [Op.in]: scope.stationIds.length > 0 ? scope.stationIds : ['__none__'] } } : {}),
        status: { [Op.in]: ['active', 'confirmed', 'charging', 'Charging', 'Ongoing', 'ongoing'] },
      },
    });

    let refunds = 0;
    if (scope) {
      if (scope.stationIds?.length > 0) {
        const scopedBookings = await Booking.findAll({ where: { stationId: { [Op.in]: scope.stationIds } }, attributes: ['id'] }).catch(() => []);
        const bookingIds = scopedBookings.map((b) => String(b.id));
        if (bookingIds.length > 0) {
          refunds = await Refund.count({ where: { bookingId: { [Op.in]: bookingIds } } }).catch(() => 0);
        }
      }
    } else {
      refunds = await Refund.count().catch(() => 0);
    }

    const totalChargersCount = await Charger.count({ where: chargerWhere });
    const activeChargers = await Charger.count({
      where: {
        ...chargerWhere,
        status: { [Op.in]: ['Available', 'available', 'Charging', 'charging', 'In Use', 'in use', 'Online', 'online', 'Active', 'active'] },
      },
    }).catch(() => 0);
    const faultyChargers = await Charger.count({
      where: {
        ...chargerWhere,
        status: { [Op.in]: ['Faulted', 'faulted', 'Faulty', 'faulty'] },
      },
    }).catch(() => 0);

    let customerVisits = 0;
    try {
      customerVisits = await Booking.count({ where: bookingWhere, distinct: true, col: 'userId' });
    } catch {
      customerVisits = 0;
    }

    const totalEvUsers = await User.count({ where: { role: { [Op.in]: ['EV_USER', 'EV User', 'EvUser', 'ev_user'] } } }).catch(() => 0);
    const b2bUsers = await User.count({ where: { role: { [Op.in]: ['B2B_USER', 'B2B User', 'B2B'] } } }).catch(() => 0);
    const b2cUsers = await User.count({ where: { role: { [Op.in]: ['EV_USER', 'EV User', 'B2C_USER', 'B2C User', 'B2C'] } } }).catch(() => 0);
    const stationOwners = await User.count({ where: { role: { [Op.in]: ['STATION_OWNER', 'StationOwner', 'station_owner', 'Station Owner', 'STATIONOWNER'] } } }).catch(() => 0);

    return {
      totalStations: totalStationsCount,
      stations: totalStationsCount,
      activeStations,
      faultyStations,
      faultRate: totalStationsCount > 0 ? `${Math.round((faultyStations / totalStationsCount) * 100)}%` : '0%',
      configuredUnitRate,
      totalChargers: totalChargersCount,
      chargers: totalChargersCount,
      activeChargers,
      faultyChargers,
      technicians,
      totalTechnicians: technicians,
      availableTechnicians,
      totalEvUsers,
      totalUsers: totalEvUsers,
      totalevuser: totalEvUsers,
      b2bUsers,
      b2cUsers,
      stationOwners,
      faultedConnectors: totalFaultedConnectors,
      faultedMachines: totalFaultedConnectors,
      outstandingTickets: openTickets,
      openTickets,
      pendingSettlements,
      revenue: totalChargingRevenue,
      totalRevenue: totalChargingRevenue,
      chargingRevenue: totalChargingRevenue,
      superAdminCommission: totalSuperAdminCommission,
      platformEarnings: totalSuperAdminCommission,
      totalCommission: totalAdminCommission,
      adminCommission: totalAdminCommission,
      ownerCommission: totalOwnerCommission,
      gatewayFee: totalGatewayFee,
      govtEnergyCost: totalGovtCost,
      energyDispensed: totalEnergyDispensed,
      energyDelivered: totalEnergyDispensed,
      sessions: totalSessions,
      totalSessions,
      totalBookings: totalSessions,
      customerVisits,
      activeSessions,
      refunds,
      totalRefunds: refunds,
    };
  }

  _getChargerGunCount(ch) {
    if (!ch) return 0;
    let conns = ch.connectors;
    if (typeof conns === 'string') {
      try { conns = JSON.parse(conns); } catch { conns = null; }
    }
    if (Array.isArray(conns) && conns.length > 0) {
      const valid = conns.filter((conn) => conn && (conn.type || conn.connectorType || conn.connectorId || conn.plugType || conn.name || typeof conn === 'string'));
      if (valid.length > 0) return valid.length;
    }
    if (ch.numberOfConnectors !== undefined && ch.numberOfConnectors !== null && ch.numberOfConnectors !== '') {
      const num = parseInt(String(ch.numberOfConnectors), 10);
      if (!Number.isNaN(num) && num > 0) return num;
    }
    const connStr = typeof ch.connector === 'string' ? ch.connector : (typeof ch.connectorType === 'string' ? ch.connectorType : '');
    if (connStr && connStr !== '—' && connStr !== '--') {
      if (connStr.startsWith('[')) {
        try {
          const parsed = JSON.parse(connStr);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed.length;
        } catch { /* ignore */ }
      }
      const parts = connStr.split(',').map((s) => s.trim()).filter((s) => s && s !== '—' && s !== '--');
      if (parts.length > 0) return parts.length;
    }
    if (ch.totalSlots !== undefined && ch.totalSlots !== null && ch.totalSlots !== '') {
      const slots = parseInt(String(ch.totalSlots), 10);
      if (!Number.isNaN(slots) && slots > 0) return slots;
    }
    return 1;
  }

  async getDashboardCharts(req) {
    const { Station, Booking, User, Vehicle, Charger } = this.models;
    const Connector = this.repos.Connector;
    const Tenant = this.repos.Tenant;

    const scope = await this.getAdminScopeIds(req);
    const dateFilter = this._parseDateFilter(req?.query);

    const stationWhere = scope
      ? { [Op.or]: [{ ownerId: { [Op.in]: scope.ownerIds.length > 0 ? scope.ownerIds : ['__none__'] } }, { id: { [Op.in]: scope.stationIds.length > 0 ? scope.stationIds : ['__none__'] } }] }
      : {};
    const bookingWhere = this._buildScopedBookingWhere(scope, dateFilter);
    const chargerWhere = scope ? { stationId: { [Op.in]: scope.stationIds.length > 0 ? scope.stationIds : ['__none__'] } } : {};

    const stations = await Station.findAll({ where: stationWhere });
    const allBookings = await Booking.findAll({ where: bookingWhere, order: [['createdAt', 'DESC']] });
    const usersList = await User.findAll({ attributes: ['id', 'name', 'mobile', 'altPhone', 'email', 'avatar', 'photo'] }).catch(() => []);
    const userMap = new Map();
    const userByPhoneMap = new Map();
    const userByNameMap = new Map();
    usersList.forEach((u) => {
      if (u.id) userMap.set(String(u.id), u);
      if (u.mobile) {
        const cleanMobile = String(u.mobile).replace(/[^0-9]/g, '').slice(-10);
        if (cleanMobile) userByPhoneMap.set(cleanMobile, u);
      }
      if (u.altPhone) {
        const cleanAlt = String(u.altPhone).replace(/[^0-9]/g, '').slice(-10);
        if (cleanAlt) userByPhoneMap.set(cleanAlt, u);
      }
      if (u.name) userByNameMap.set(String(u.name).trim().toLowerCase(), u);
    });

    const vehiclesList = await Vehicle.findAll().catch(() => []);
    const vehicleMap = new Map();
    const vehicleByNumberMap = new Map();
    vehiclesList.forEach((v) => {
      if (v.id) vehicleMap.set(String(v.id), v);
      if (v.vehicleNumber) vehicleByNumberMap.set(String(v.vehicleNumber).trim().toUpperCase(), v);
    });

    const dailyStatsMap = {};
    const getRev = (b) => Number(b.currentCost ?? b.actualAmount ?? (b.refundedAmount != null ? Math.max(Number(b.amount) - Number(b.refundedAmount), 0) : b.amount)) || 0;

    if (dateFilter.interval === 'year') {
      const cur = new Date(dateFilter.startDate);
      while (cur.getFullYear() <= dateFilter.endDate.getFullYear()) {
        const label = String(cur.getFullYear());
        if (!dailyStatsMap[label]) dailyStatsMap[label] = { date: label, day: label, sessions: 0, energy: 0, revenue: 0 };
        cur.setFullYear(cur.getFullYear() + 1);
      }
      allBookings.forEach((b) => {
        const label = String(new Date(b.createdAt).getFullYear());
        if (dailyStatsMap[label]) {
          dailyStatsMap[label].sessions++;
          dailyStatsMap[label].energy += parseEnergy(b);
          dailyStatsMap[label].revenue += getRev(b);
        }
      });
    } else if (dateFilter.interval === 'month') {
      const cur = new Date(dateFilter.startDate);
      while (cur <= dateFilter.endDate || (cur.getMonth() === dateFilter.endDate.getMonth() && cur.getFullYear() === dateFilter.endDate.getFullYear())) {
        const label = cur.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
        if (!dailyStatsMap[label]) dailyStatsMap[label] = { date: label, day: label, sessions: 0, energy: 0, revenue: 0 };
        cur.setMonth(cur.getMonth() + 1);
      }
      allBookings.forEach((b) => {
        const label = new Date(b.createdAt).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
        if (dailyStatsMap[label]) {
          dailyStatsMap[label].sessions++;
          dailyStatsMap[label].energy += parseEnergy(b);
          dailyStatsMap[label].revenue += getRev(b);
        }
      });
    } else if (dateFilter.days === 1) {
      const hourSlots = ['00:00', '04:00', '08:00', '12:00', '16:00', '20:00', '23:59'];
      hourSlots.forEach((slot) => { dailyStatsMap[slot] = { date: slot, day: slot, sessions: 0, energy: 0, revenue: 0 }; });
      allBookings.forEach((b) => {
        const hr = new Date(b.createdAt).getHours();
        const slot = hourSlots[Math.min(Math.floor(hr / 4), hourSlots.length - 1)];
        if (dailyStatsMap[slot]) {
          dailyStatsMap[slot].sessions++;
          dailyStatsMap[slot].energy += parseEnergy(b);
          dailyStatsMap[slot].revenue += getRev(b);
        }
      });
    } else {
      const cur = new Date(dateFilter.startDate);
      while (cur <= dateFilter.endDate) {
        const label = cur.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
        dailyStatsMap[label] = { date: label, day: label, sessions: 0, energy: 0, revenue: 0 };
        cur.setDate(cur.getDate() + 1);
      }
      allBookings.forEach((b) => {
        const label = new Date(b.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
        if (dailyStatsMap[label]) {
          dailyStatsMap[label].sessions++;
          dailyStatsMap[label].energy += parseEnergy(b);
          dailyStatsMap[label].revenue += getRev(b);
        }
      });
    }

    const chargingTrends = Object.values(dailyStatsMap).map((item) => ({
      ...item,
      energy: parseFloat(item.energy.toFixed(2)),
      revenue: parseFloat(item.revenue.toFixed(2)),
      val: item.sessions,
    }));

    const faultKeywords = ['faulted', 'fault', 'faulty', 'error', 'broken', 'inoperative', 'unavailable'];
    const connWhere = scope ? { stationId: { [Op.in]: scope.stationIds.length > 0 ? scope.stationIds : ['__none__'] } } : {};
    const connectorsList = await Connector.findAll({ where: connWhere }).catch(() => []);
    const chargersList = await Charger.findAll({
      where: { ...chargerWhere, status: { [Op.notIn]: ['Deleted', 'deleted', 'DELETED'] } },
    }).catch(() => []);
    const liveBookings = await Booking.findAll({
      where: {
        ...bookingWhere,
        [Op.or]: [
          { status: { [Op.in]: ['active', 'charging', 'in_progress', 'ongoing', 'Active', 'Charging'] } },
          { isLive: true },
        ],
      },
    }).catch(() => []);

    const liveChargerIds = new Set(liveBookings.map((b) => String(b.chargerId)).filter(Boolean));
    const liveConnectorKeys = new Set(liveBookings.map((b) => `${b.chargerId}_${b.connectorId}`).filter(Boolean));

    let availableCount = 0;
    let inUseCount = 0;
    let faultedCount = 0;
    let preparingCount = 0;
    let maintenanceCount = 0;
    let offlineCount = 0;

    if (chargersList.length > 0) {
      chargersList.forEach((ch) => {
        const st = String(ch.status || ch.state || '').trim().toLowerCase();
        if (st === 'deleted') return;
        let conns = ch.connectors;
        if (typeof conns === 'string') {
          try { conns = JSON.parse(conns); } catch { conns = null; }
        }
        if (Array.isArray(conns) && conns.length > 0) {
          conns.forEach((c, idx) => {
            const cStatus = String(c?.status || c?.state || '').trim().toLowerCase();
            const effectiveStatus = (cStatus && cStatus !== 'active' && cStatus !== 'online') ? cStatus : st;
            const cId = c?.id ?? c?.connectorId ?? (idx + 1);
            const isConnLive = liveConnectorKeys.has(`${ch.id}_${cId}`) || (ch.ocppId && liveConnectorKeys.has(`${ch.ocppId}_${cId}`));
            if (isConnLive || ['charging', 'in use', 'inuse', 'occupied', 'busy'].some((k) => effectiveStatus.includes(k))) inUseCount++;
            else if (faultKeywords.some((k) => effectiveStatus.includes(k))) faultedCount++;
            else if (['maintenance', 'servicing', 'repair', 'under maintenance'].some((k) => effectiveStatus.includes(k))) maintenanceCount++;
            else if (['offline', 'inactive', 'disabled'].some((k) => effectiveStatus.includes(k))) offlineCount++;
            else if (['preparing', 'connected', 'reserved'].some((k) => effectiveStatus.includes(k))) preparingCount++;
            else availableCount++;
          });
        } else {
          const guns = this._getChargerGunCount(ch);
          const isChargerLive = liveChargerIds.has(String(ch.id)) || (ch.ocppId && liveChargerIds.has(String(ch.ocppId)));
          if (faultKeywords.some((k) => st.includes(k))) faultedCount += guns;
          else if (['maintenance', 'servicing', 'repair', 'under maintenance'].some((k) => st.includes(k))) maintenanceCount += guns;
          else if (['offline', 'inactive', 'disabled'].some((k) => st.includes(k))) offlineCount += guns;
          else if (['preparing', 'connected', 'reserved'].some((k) => st.includes(k))) preparingCount += guns;
          else if (isChargerLive || ['charging', 'in use', 'inuse', 'occupied', 'busy'].some((k) => st.includes(k))) {
            inUseCount += 1;
            availableCount += Math.max(0, guns - 1);
          } else availableCount += guns;
        }
      });
    } else if (connectorsList.length > 0) {
      connectorsList.forEach((c) => {
        const st = String(c.status || '').toLowerCase();
        if (faultKeywords.includes(st)) faultedCount++;
        else if (['charging', 'in use', 'inuse', 'occupied'].includes(st)) inUseCount++;
        else if (['maintenance', 'servicing', 'repair'].includes(st)) maintenanceCount++;
        else if (['offline', 'inactive', 'disabled'].includes(st)) offlineCount++;
        else if (['preparing', 'connected', 'reserved'].includes(st)) preparingCount++;
        else availableCount++;
      });
    }

    const connectorHealth = [
      { name: 'Available', value: availableCount, color: '#16a34a' },
      { name: 'In Use / Charging', value: inUseCount, color: '#2563eb' },
      { name: 'Maintenance', value: maintenanceCount, color: '#f59e0b' },
      { name: 'Preparing', value: preparingCount, color: '#8b5cf6' },
      { name: 'Faulted', value: faultedCount, color: '#ef4444' },
      { name: 'Offline', value: offlineCount, color: '#64748b' },
    ].filter((item) => item.value > 0);

    const stationStats = {};
    stations.forEach((s) => {
      stationStats[s.id] = {
        stationId: s.id,
        stationName: s.name || s.id,
        city: s.city || 'India',
        sessions: 0,
        energy: 0,
        revenue: 0,
        status: s.status || 'Active',
      };
    });

    allBookings.forEach((b) => {
      const stId = b.stationId;
      if (!stId) return;
      if (!stationStats[stId]) {
        stationStats[stId] = {
          stationId: stId,
          stationName: `Station #${stId}`,
          city: 'India',
          sessions: 0,
          energy: 0,
          revenue: 0,
          status: 'Active',
        };
      }
      stationStats[stId].sessions++;
      stationStats[stId].energy += Number(b.energy) || 0;
      stationStats[stId].revenue += getRev(b);
    });

    const palette = ['#16a34a', '#2563eb', '#f59e0b', '#8b5cf6', '#06b6d4'];
    const topStations = Object.values(stationStats)
      .map((st, i) => ({
        ...st,
        name: st.stationName,
        value: Math.round(st.revenue),
        energy: parseFloat(st.energy.toFixed(2)),
        revenue: parseFloat(st.revenue.toFixed(2)),
        color: palette[i % palette.length],
      }))
      .sort((a, b) => b.revenue - a.revenue || b.sessions - a.sessions);

    const cityMap = {};
    topStations.forEach((st) => {
      const city = st.city || 'Unknown';
      if (!cityMap[city]) cityMap[city] = { name: city, value: 0, sessions: 0, energy: 0 };
      cityMap[city].value += st.revenue;
      cityMap[city].sessions += st.sessions;
      cityMap[city].energy += st.energy;
    });
    const topCities = Object.values(cityMap).sort((a, b) => b.value - a.value);

    const recentSessions = allBookings.slice(0, 6).map((b) => ({
      id: b.id,
      bookingCode: b.bookingCode || `BK-${b.id?.substring(0, 8)}`,
      customerName: b.customerName || 'EV Driver',
      vehicleModel: b.vehicleModel || 'Electric Vehicle',
      vehiclePlate: b.vehiclePlate || '--',
      stationId: b.stationId,
      stationName: stationStats[b.stationId]?.stationName || b.stationId || 'Station',
      connectorId: b.connectorId || '1',
      energy: Number(b.energy || 0).toFixed(2),
      cost: parseFloat(getRev(b).toFixed(2)),
      status: b.status || 'Completed',
      createdAt: b.createdAt,
    }));

    const tenantObj = await Tenant.findOne().catch(() => null);
    const ownerShareRate = tenantObj?.ownerShareRate != null ? Number(tenantObj.ownerShareRate) : 20.00;
    const adminShareRate = (tenantObj?.adminCommissionRate ?? tenantObj?.commissionRate) != null ? Number(tenantObj.adminCommissionRate ?? tenantObj.commissionRate) : 5.00;

    const allBookingsFormatted = allBookings.map((b, idx) => {
      const fin = calculateSessionFinancials(b, { ownerShareRate, adminShareRate });
      const bDate = new Date(b.createdAt);
      const v = (b.vehicleId ? vehicleMap.get(String(b.vehicleId)) : null) || (b.vehiclePlate ? vehicleByNumberMap.get(String(b.vehiclePlate).trim().toUpperCase()) : null);
      const resolvedUserId = b.userId || v?.userId;
      let u = resolvedUserId ? userMap.get(String(resolvedUserId)) : null;
      const rawPhone = b.customerPhone || v?.phone || (u ? (u.mobile || u.altPhone) : null);
      const cleanPhone = rawPhone ? String(rawPhone).replace(/[^0-9]/g, '').slice(-10) : null;
      if (!u && cleanPhone) u = userByPhoneMap.get(cleanPhone);
      if (!u && b.customerName) u = userByNameMap.get(String(b.customerName).trim().toLowerCase());
      if (!u && v?.ownerName) u = userByNameMap.get(String(v.ownerName).trim().toLowerCase());

      const customerName = b.customerName || u?.name || v?.ownerName || 'EV Driver';
      const customerPhone = b.customerPhone || u?.mobile || u?.altPhone || (cleanPhone || '--');
      const customerEmail = b.customerEmail || u?.email || (customerName !== 'EV Driver' ? `${customerName.trim().toLowerCase().replace(/\s+/g, '.')}@gmail.com` : '--');
      const vehicleStr = b.vehicleModel
        ? `${b.vehicleModel}${b.vehiclePlate ? ` (${b.vehiclePlate})` : ''}`
        : (v ? `${v.brand || ''} ${v.model || ''} (${v.vehicleNumber})`.trim() : 'EV Vehicle');

      return {
        BookingID: b.bookingCode || `BK-2026-${String(b.id || idx + 1).slice(-6).padStart(6, '0')}`,
        SessionID: b.bookingCode ? `SES-${b.bookingCode.replace(/^BK-/, '')}` : `SES-2026-${String(b.id || idx + 1).slice(-6).padStart(6, '0')}`,
        Date: bDate.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }),
        Time: bDate.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }),
        ChargerID: b.chargerId || b.stationId || 'CHG-01',
        Charger: b.chargerId || b.stationId || 'CHG-01',
        Station: stationStats[b.stationId]?.stationName || b.stationId || 'Station',
        Customer: customerName,
        CustomerName: customerName,
        Phone: customerPhone,
        Email: customerEmail,
        Vehicle: vehicleStr,
        Units: `${fin.units.toFixed(2)} kWh`,
        UnitPrice: `₹${fin.rate.toFixed(2)}`,
        TotalUnitPrice: `₹${fin.energySubtotal.toFixed(2)}`,
        TotalFee: `₹${fin.totalFee.toFixed(2)}`,
        TotalPrice: `₹${fin.totalPrice.toFixed(2)}`,
        GST18: `₹${fin.gst.toFixed(2)}`,
        Amount: `₹${fin.grandTotal.toFixed(2)}`,
        Commission: `₹${fin.ownerCommission.toFixed(2)}`,
        commission: fin.ownerCommission,
        ownerCommission: fin.ownerCommission,
        ownerCommissionAmount: b.ownerCommissionAmount != null ? Number(b.ownerCommissionAmount) : fin.ownerCommission,
        ownerCommissionRate: b.ownerCommissionRate != null ? Number(b.ownerCommissionRate) : ownerShareRate,
        adminCommissionAmount: b.adminCommissionAmount != null ? Number(b.adminCommissionAmount) : fin.adminCommission,
        adminCommissionRate: b.adminCommissionRate != null ? Number(b.adminCommissionRate) : adminShareRate,
        Status: b.status || 'Completed',
      };
    });

    return {
      chargingTrends,
      merchantUses: chargingTrends,
      merchantSessions: chargingTrends,
      revenueTrend: chargingTrends.map((t) => ({ month: t.day || t.date, value: t.revenue })),
      sessionTrend: chargingTrends.map((t) => ({ month: t.day || t.date, val: t.sessions })),
      connectorHealth,
      topStations,
      topCities,
      recentSessions,
      allBookings: allBookingsFormatted,
    };
  }

  async getRecentActivity(req) {
    const { User, WalletTransaction, Station, SupportTicket, Charger, Booking } = this.models;
    const scope = await this.getAdminScopeIds(req);
    if (scope && scope.stationIds.length === 0 && scope.ownerIds.length === 0) return [];

    const usersList = await User.findAll({ attributes: ['id', 'name', 'email', 'avatar', 'photo'] });
    const userMap = new Map();
    usersList.forEach((u) => userMap.set(u.id, u.name || u.email || 'User'));

    let stationWhere = {};
    let chargerWhere = {};
    let ticketWhere = {};
    let walletWhere = { type: 'credit' };
    let userWhere = { role: 'EV_USER' };

    if (scope) {
      stationWhere = {
        [Op.or]: [
          ...(scope.ownerIds.length > 0 ? [{ ownerId: { [Op.in]: scope.ownerIds } }] : []),
          ...(scope.stationIds.length > 0 ? [{ id: { [Op.in]: scope.stationIds } }] : []),
        ],
      };
      chargerWhere = { stationId: { [Op.in]: scope.stationIds } };
      ticketWhere = { stationId: { [Op.in]: scope.stationIds } };

      const assignedBookings = await Booking.findAll({
        where: { stationId: { [Op.in]: scope.stationIds } },
        attributes: ['id', 'userId'],
      }).catch(() => []);
      const bookingIds = assignedBookings.map((b) => b.id);
      const userIds = [...new Set(assignedBookings.map((b) => b.userId).filter(Boolean))];
      if (userIds.length > 0) {
        userWhere = { id: { [Op.in]: userIds }, role: 'EV_USER' };
        walletWhere = {
          type: 'credit',
          [Op.or]: [
            ...(bookingIds.length > 0 ? [{ reference: { [Op.in]: bookingIds } }] : []),
            { userId: { [Op.in]: userIds } },
          ],
        };
      } else {
        userWhere = { id: '__none__' };
        walletWhere = { id: '__none__' };
      }
    }

    const [recentUsers, recentWalletTxs, recentStations, recentTickets, faultyChargers] = await Promise.all([
      User.findAll({ where: userWhere, order: [['createdAt', 'DESC']], limit: 5 }).catch(() => []),
      WalletTransaction.findAll({ where: walletWhere, order: [['createdAt', 'DESC']], limit: 5 }).catch(() => []),
      Station.findAll({ where: stationWhere, order: [['createdAt', 'DESC']], limit: 5 }).catch(() => []),
      SupportTicket.findAll({ where: ticketWhere, order: [['createdAt', 'DESC']], limit: 5 }).catch(() => []),
      Charger.findAll({ where: { ...chargerWhere, status: { [Op.in]: ['Faulted', 'faulty', 'Faulty'] } }, order: [['updatedAt', 'DESC']], limit: 5 }).catch(() => []),
    ]);

    const activity = [
      ...recentUsers.map((u) => ({ type: 'user_registered', description: `New user ${u.name || 'EV Driver'} registered`, createdAt: u.createdAt })),
      ...recentWalletTxs.map((w) => ({ type: 'wallet_recharge', description: `Wallet recharged ₹${w.amount} by ${userMap.get(w.userId) || 'User'}`, createdAt: w.createdAt })),
      ...recentStations.map((s) => ({ type: 'station_added', description: `New station added: ${s.name || s.id}`, createdAt: s.createdAt })),
      ...recentTickets.map((t) => ({ type: 'ticket_created', description: `New support ticket #${t.id} raised`, createdAt: t.createdAt })),
      ...faultyChargers.map((c) => ({ type: 'charger_error', description: `Charger ${c.id} went into Faulted state`, createdAt: c.updatedAt || c.createdAt })),
    ];

    activity.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return activity.slice(0, 10);
  }

  async globalSearch(req) {
    const {
      Station, User, Charger, LocationMaster, ChargerType, ConnectorType,
      VehicleBrand, VehicleModel, CommissionRule, DocumentType, SupportCategory,
      OfferCategory, ApprovalRequest, Booking, SupportTicket, Refund, Settlement, Notification,
    } = this.models;
    const { Tariff, Transaction, Authorization } = this.repos;

    const queryStr = String(req?.query?.q || '').trim();
    if (!queryStr) return { results: [] };

    const authUser = this._extractBearerUser(req);
    const userId = authUser?.id || authUser?.sub || null;
    const userRole = authUser?.role || authUser?.roles?.[0] || 'EV_USER';
    if (!userId) return { results: [] };

    const results = [];

    let stationWhere = {
      [Op.or]: [{ id: { [Op.iLike]: `%${queryStr}%` } }, { name: { [Op.iLike]: `%${queryStr}%` } }],
    };
    if (userRole === 'STATION_OWNER') stationWhere.ownerId = userId;
    else if (userRole !== 'SUPER_ADMIN' && userRole !== 'ADMIN') stationWhere = null;

    if (stationWhere) {
      const stations = await Station.findAll({ where: stationWhere, limit: 15 });
      for (const st of stations) {
        let stationRoute = '/stations';
        if (userRole === 'STATION_OWNER') stationRoute = '/my-stations';
        else if (userRole === 'TECHNICIAN') stationRoute = '/technician/stations';
        results.push({
          id: `station-${st.id}`,
          refId: st.id,
          title: st.name || st.id,
          type: 'station',
          desc: `${st.city || ''} ${st.state || ''}`.trim() || 'Charging Station',
          route: stationRoute,
          icon: 'Building2',
        });
      }
    }

    const safeQueryStr = queryStr.replace(/['’`]/g, '%');
    let userWhere = {
      [Op.or]: [
        { id: { [Op.iLike]: `%${safeQueryStr}%` } },
        { name: { [Op.iLike]: `%${safeQueryStr}%` } },
        { email: { [Op.iLike]: `%${safeQueryStr}%` } },
        { mobile: { [Op.iLike]: `%${safeQueryStr}%` } },
        { businessName: { [Op.iLike]: `%${safeQueryStr}%` } },
      ],
    };
    if (userRole === 'STATION_OWNER' || userRole === 'TECHNICIAN') userWhere.id = userId;
    else if (userRole !== 'SUPER_ADMIN' && userRole !== 'ADMIN') userWhere = null;

    if (userWhere) {
      const users = await User.findAll({ where: userWhere, limit: 15 });
      for (const u of users) {
        let targetRoute = '/network/users';
        if (userRole === 'SUPER_ADMIN') {
          if (u.role === 'EV_USER') targetRoute = '/network/users/ev';
          else if (u.role === 'STATION_OWNER') targetRoute = '/network/users/owners';
          else if (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN') targetRoute = '/network/users/admins';
          else if (u.role === 'TECHNICIAN') targetRoute = '/network/users/technicians';
        }
        results.push({
          id: `user-${u.id}`,
          refId: u.id,
          title: (u.role === 'STATION_OWNER' && u.businessName) ? `${u.businessName} (${u.name || u.id})` : (u.name || u.email),
          type: 'person',
          email: u.email,
          mobile: u.mobile,
          sectionName: u.role,
          route: targetRoute,
          icon: 'User',
        });
      }
    }

    let chargerWhere = { id: { [Op.iLike]: `%${queryStr}%` } };
    if (userRole === 'STATION_OWNER') {
      const myStations = await Station.findAll({ where: { ownerId: userId }, attributes: ['id', 'name'] });
      chargerWhere.stationId = { [Op.in]: [...myStations.map((s) => String(s.id)), ...myStations.map((s) => s.name).filter(Boolean)] };
    } else if (userRole !== 'SUPER_ADMIN' && userRole !== 'ADMIN') {
      chargerWhere = null;
    }
    if (chargerWhere) {
      const chargers = await Charger.findAll({ where: chargerWhere, limit: 15 });
      for (const ch of chargers) {
        results.push({ id: `charger-${ch.id}`, refId: ch.id, title: ch.id, type: 'station', desc: 'Charging Station / Charger', route: '/chargers', icon: 'Plug' });
      }
    }

    if (userRole === 'STATION_OWNER') {
      try {
        const myStations = await Station.findAll({ where: { ownerId: userId }, attributes: ['id'] });
        const myStationIds = myStations.map((s) => s.id);
        const [bookings, tickets, settlements, notifications] = await Promise.all([
          Booking.findAll({ where: { stationId: { [Op.in]: myStationIds }, [Op.or]: [{ id: { [Op.iLike]: `%${queryStr}%` } }, { status: { [Op.iLike]: `%${queryStr}%` } }] }, limit: 5 }).catch(() => []),
          SupportTicket.findAll({ where: { userId, [Op.or]: [{ subject: { [Op.iLike]: `%${queryStr}%` } }, { status: { [Op.iLike]: `%${queryStr}%` } }] }, limit: 5 }).catch(() => []),
          Settlement.findAll({ where: { ownerId: userId, id: { [Op.iLike]: `%${queryStr}%` } }, limit: 5 }).catch(() => []),
          Notification.findAll({ where: { [Op.or]: [{ title: { [Op.iLike]: `%${queryStr}%` } }, { message: { [Op.iLike]: `%${queryStr}%` } }] }, limit: 5 }).catch(() => []),
        ]);
        bookings.forEach((item) => results.push({ id: `book-${item.id}`, refId: item.id, title: `Booking ${item.id}`, type: 'operation', desc: item.status || 'Booking', route: '/my-bookings', icon: 'CalendarCheck' }));
        tickets.forEach((item) => results.push({ id: `tkt-${item.id}`, refId: item.id, title: item.subject || `Ticket ${item.id}`, type: 'operation', desc: item.status || 'Support Ticket', route: '/tickets', icon: 'LifeBuoy' }));
        settlements.forEach((item) => results.push({ id: `stl-${item.id}`, refId: item.id, title: `Settlement ${item.id}`, type: 'finance', desc: 'Settlement', route: '/settlements', icon: 'CircleDollarSign' }));
        notifications.forEach((item) => results.push({ id: `notif-${item.id}`, refId: item.id, title: item.title, type: 'operation', desc: 'Notification', route: '/notifications', icon: 'Bell' }));
      } catch {
        // ignore
      }
    }

    if (userRole === 'SUPER_ADMIN') {
      try {
        const [locations, chargerTypes, connectorTypes, vBrands, vModels, tariffs, commissions, docTypes, supportCats, offerCats] = await Promise.all([
          LocationMaster.findAll({ where: { [Op.or]: [{ city: { [Op.iLike]: `%${queryStr}%` } }, { state: { [Op.iLike]: `%${queryStr}%` } }] }, limit: 5 }).catch(() => []),
          ChargerType.findAll({ where: { [Op.or]: [{ name: { [Op.iLike]: `%${queryStr}%` } }, { brand: { [Op.iLike]: `%${queryStr}%` } }] }, limit: 5 }).catch(() => []),
          ConnectorType.findAll({ where: { name: { [Op.iLike]: `%${queryStr}%` } }, limit: 5 }).catch(() => []),
          VehicleBrand.findAll({ where: { name: { [Op.iLike]: `%${queryStr}%` } }, limit: 5 }).catch(() => []),
          VehicleModel.findAll({ where: { name: { [Op.iLike]: `%${queryStr}%` } }, limit: 5 }).catch(() => []),
          Tariff.findAll({ where: { currency: { [Op.iLike]: `%${queryStr}%` } }, limit: 5 }).catch(() => []),
          CommissionRule.findAll({ where: { [Op.or]: [{ name: { [Op.iLike]: `%${queryStr}%` } }, { type: { [Op.iLike]: `%${queryStr}%` } }] }, limit: 5 }).catch(() => []),
          DocumentType.findAll({ where: { name: { [Op.iLike]: `%${queryStr}%` } }, limit: 5 }).catch(() => []),
          SupportCategory.findAll({ where: { name: { [Op.iLike]: `%${queryStr}%` } }, limit: 5 }).catch(() => []),
          OfferCategory.findAll({ where: { name: { [Op.iLike]: `%${queryStr}%` } }, limit: 5 }).catch(() => []),
        ]);
        locations.forEach((loc) => results.push({ id: `loc-${loc.id}`, refId: loc.id, title: loc.city || loc.state || 'Location', type: 'master', desc: 'Location Master', route: '/admin/master/location', icon: 'MapPin' }));
        chargerTypes.forEach((ct) => results.push({ id: `ct-${ct.id}`, refId: ct.id, title: ct.name, type: 'master', desc: 'Charger Type', route: '/admin/master/charger-type', icon: 'Settings' }));
        connectorTypes.forEach((cnt) => results.push({ id: `cnt-${cnt.id}`, refId: cnt.id, title: cnt.name, type: 'master', desc: 'Connector Type', route: '/admin/master/connector-type', icon: 'Settings' }));
        vBrands.forEach((vb) => results.push({ id: `vb-${vb.id}`, refId: vb.id, title: vb.name, type: 'master', desc: 'Vehicle Brand', route: '/admin/master/vehicle', icon: 'Car' }));
        vModels.forEach((vm) => results.push({ id: `vm-${vm.id}`, refId: vm.id, title: vm.name, type: 'master', desc: 'Vehicle Model', route: '/admin/master/vehicle', icon: 'Car' }));
        tariffs.forEach((tf) => results.push({ id: `tf-${tf.id}`, refId: tf.id, title: `Tariff ${tf.currency}`, type: 'master', desc: 'Pricing Plan', route: '/admin/master/pricing-plan', icon: 'CirclePercent' }));
        commissions.forEach((cr) => results.push({ id: `cr-${cr.id}`, refId: cr.id, title: cr.name, type: 'master', desc: 'Commission Rule', route: '/admin/master/commission', icon: 'CirclePercent' }));
        docTypes.forEach((dt) => results.push({ id: `dt-${dt.id}`, refId: dt.id, title: dt.name, type: 'master', desc: 'Document Type', route: '/admin/master/document-type', icon: 'FileText' }));
        supportCats.forEach((sc) => results.push({ id: `sc-${sc.id}`, refId: sc.id, title: sc.name, type: 'master', desc: 'Support Category', route: '/admin/master/support-category', icon: 'Settings' }));
        offerCats.forEach((oc) => results.push({ id: `oc-${oc.id}`, refId: oc.id, title: oc.name, type: 'master', desc: 'Offer Category', route: '/admin/master/offer-category', icon: 'Tag' }));

        const [approvals, bookings, transactions, auths, tickets, refunds, settlements, notifications] = await Promise.all([
          ApprovalRequest.findAll({ where: { [Op.or]: [{ title: { [Op.iLike]: `%${queryStr}%` } }, { type: { [Op.iLike]: `%${queryStr}%` } }] }, limit: 5 }).catch(() => []),
          Booking.findAll({ where: { [Op.or]: [{ id: { [Op.iLike]: `%${queryStr}%` } }, { status: { [Op.iLike]: `%${queryStr}%` } }] }, limit: 5 }).catch(() => []),
          Transaction.findAll({ where: { transactionId: { [Op.iLike]: `%${queryStr}%` } }, limit: 5 }).catch(() => []),
          Authorization.findAll({ where: { idTag: { [Op.iLike]: `%${queryStr}%` } }, limit: 5 }).catch(() => []),
          SupportTicket.findAll({ where: { [Op.or]: [{ subject: { [Op.iLike]: `%${queryStr}%` } }, { status: { [Op.iLike]: `%${queryStr}%` } }] }, limit: 5 }).catch(() => []),
          Refund.findAll({ where: { id: { [Op.iLike]: `%${queryStr}%` } }, limit: 5 }).catch(() => []),
          Settlement.findAll({ where: { id: { [Op.iLike]: `%${queryStr}%` } }, limit: 5 }).catch(() => []),
          Notification.findAll({ where: { [Op.or]: [{ title: { [Op.iLike]: `%${queryStr}%` } }, { message: { [Op.iLike]: `%${queryStr}%` } }] }, limit: 5 }).catch(() => []),
        ]);
        approvals.forEach((item) => results.push({ id: `appr-${item.id}`, refId: item.id, title: item.title || `Request ${item.id}`, type: 'operation', desc: item.type || 'Approval Request', route: '/approvals', icon: 'Inbox' }));
        bookings.forEach((item) => results.push({ id: `book-${item.id}`, refId: item.id, title: `Booking ${item.id}`, type: 'operation', desc: item.status || 'Booking', route: '/bookings', icon: 'CalendarCheck' }));
        transactions.forEach((item) => results.push({ id: `tx-${item.id}`, refId: item.id, title: item.transactionId, type: 'operation', desc: 'Transaction', route: '/network/transactions', icon: 'Activity' }));
        auths.forEach((item) => results.push({ id: `auth-${item.id}`, refId: item.id, title: item.idTag, type: 'operation', desc: 'Authorization', route: '/network/authorizations', icon: 'Key' }));
        tickets.forEach((item) => results.push({ id: `tkt-${item.id}`, refId: item.id, title: item.subject || `Ticket ${item.id}`, type: 'operation', desc: item.status || 'Support Ticket', route: '/tickets', icon: 'LifeBuoy' }));
        refunds.forEach((item) => results.push({ id: `ref-${item.id}`, refId: item.id, title: `Refund ${item.id}`, type: 'finance', desc: 'Refund Request', route: '/refunds', icon: 'RotateCcw' }));
        settlements.forEach((item) => results.push({ id: `stl-${item.id}`, refId: item.id, title: `Settlement ${item.id}`, type: 'finance', desc: 'Settlement', route: '/finance/settlements', icon: 'CircleDollarSign' }));
        notifications.forEach((item) => results.push({ id: `notif-${item.id}`, refId: item.id, title: item.title, type: 'operation', desc: 'Notification', route: '/notifications', icon: 'Bell' }));
      } catch {
        // ignore
      }
    }

    return { results };
  }

  async getSuperadminDashboardCharts(req) {
    const { Station, Charger, User, Booking } = this.models;
    const Connector = this.repos.Connector;

    const dateFilter = this._parseDateFilter(req?.query);
    const start = dateFilter.startDate;
    const end = dateFilter.endDate;
    const interval = dateFilter.interval;

    const [bookings, stations, users, chargers, connectors] = await Promise.all([
      Booking.findAll({
        where: {
          createdAt: { [Op.between]: [start, end] },
          status: { [Op.in]: ['Completed', 'completed', 'active', 'charging', 'Charging', 'Ongoing', 'ongoing', 'confirmed', 'Confirmed'] },
        },
      }).catch(() => []),
      Station.findAll().catch(() => []),
      User.findAll().catch(() => []),
      Charger.findAll({ where: { status: { [Op.notIn]: ['Deleted', 'deleted', 'DELETED'] } } }).catch(() => []),
      Connector.findAll().catch(() => []),
    ]);

    const cityCount = {};
    const stationCityMap = new Map();
    stations.forEach((s) => {
      const city = s.city || 'India';
      cityCount[city] = (cityCount[city] || 0) + 1;
      stationCityMap.set(String(s.id), city);
    });

    const trendMap = {};
    if (interval === 'hour') {
      const hourSlots = ['00:00', '04:00', '08:00', '12:00', '16:00', '20:00', '23:59'];
      hourSlots.forEach((slot) => { trendMap[slot] = { month: slot, value: 0, val: 0, energy: 0 }; });
      bookings.forEach((b) => {
        const slotIdx = Math.min(Math.floor(new Date(b.createdAt).getHours() / 4), hourSlots.length - 1);
        const slot = hourSlots[slotIdx];
        if (trendMap[slot]) {
          trendMap[slot].val += 1;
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
      bookings.forEach((b) => {
        const dayLabel = new Date(b.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
        if (trendMap[dayLabel]) {
          trendMap[dayLabel].val += 1;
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
      bookings.forEach((b) => {
        const monthLabel = new Date(b.createdAt).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
        if (trendMap[monthLabel]) {
          trendMap[monthLabel].val += 1;
          const rev = Number(b.currentCost ?? b.actualAmount ?? (b.refundedAmount != null ? Math.max(Number(b.amount) - Number(b.refundedAmount), 0) : b.amount)) || 0;
          trendMap[monthLabel].value += rev;
          trendMap[monthLabel].energy += parseEnergy(b);
        }
      });
    }

    const revenueTrend = Object.values(trendMap).map((t) => ({ month: t.month, value: parseFloat(t.value.toFixed(2)) }));
    const sessionTrend = Object.values(trendMap).map((t) => ({ month: t.month, val: t.val }));
    const chargingTrends = Object.values(trendMap).map((t) => ({
      date: t.month,
      day: t.month,
      revenue: parseFloat(t.value.toFixed(2)),
      sessions: t.val,
      val: t.val,
      energy: parseFloat(t.energy.toFixed(2)),
    }));

    const stationRevMap = {};
    const palette = ['#16a34a', '#2563eb', '#f59e0b', '#8b5cf6', '#06b6d4'];
    bookings.forEach((b) => {
      const sName = b.stationName || `Station #${b.stationId || '1'}`;
      if (!stationRevMap[sName]) {
        stationRevMap[sName] = {
          name: sName,
          stationName: sName,
          value: 0,
          revenue: 0,
          sessions: 0,
          energy: 0,
          color: palette[Object.keys(stationRevMap).length % palette.length],
        };
      }
      const rev = Number(b.currentCost ?? b.actualAmount ?? (b.refundedAmount != null ? Math.max(Number(b.amount) - Number(b.refundedAmount), 0) : b.amount)) || 0;
      stationRevMap[sName].value += rev;
      stationRevMap[sName].revenue += rev;
      stationRevMap[sName].sessions += 1;
      stationRevMap[sName].energy += parseEnergy(b);
    });
    const topStations = Object.values(stationRevMap)
      .map((st) => ({ ...st, value: Math.round(st.value), revenue: parseFloat(st.revenue.toFixed(2)), energy: parseFloat(st.energy.toFixed(2)) }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    const cityMap = {};
    topStations.forEach((st) => {
      const city = stationCityMap.get(st.name) || 'India';
      if (!cityMap[city]) cityMap[city] = { name: city, value: 0, sessions: 0, energy: 0 };
      cityMap[city].value += st.revenue;
      cityMap[city].sessions += st.sessions;
      cityMap[city].energy += st.energy;
    });
    const topCities = Object.values(cityMap).length > 0
      ? Object.values(cityMap).sort((a, b) => b.value - a.value)
      : Object.keys(cityCount).map((c) => ({ name: c, value: cityCount[c], sessions: 0, energy: 0 })).slice(0, 5);

    const faultKeywords = ['faulted', 'fault', 'faulty', 'error', 'broken', 'inoperative', 'unavailable'];
    const getChargerGunCount = (ch) => {
      if (!ch) return 0;
      let conns = ch.connectors;
      if (typeof conns === 'string') { try { conns = JSON.parse(conns); } catch { conns = null; } }
      if (Array.isArray(conns) && conns.length > 0) {
        const valid = conns.filter((conn) => conn && (conn.type || conn.connectorType || conn.connectorId || conn.plugType || conn.name || typeof conn === 'string'));
        if (valid.length > 0) return valid.length;
      }
      if (ch.numberOfConnectors !== undefined && ch.numberOfConnectors !== null && ch.numberOfConnectors !== '') {
        const num = parseInt(String(ch.numberOfConnectors), 10);
        if (!Number.isNaN(num) && num > 0) return num;
      }
      const connStr = typeof ch.connector === 'string' ? ch.connector : (typeof ch.connectorType === 'string' ? ch.connectorType : '');
      if (connStr && connStr !== '—' && connStr !== '--') {
        if (connStr.startsWith('[')) {
          try {
            const parsed = JSON.parse(connStr);
            if (Array.isArray(parsed) && parsed.length > 0) return parsed.length;
          } catch {}
        }
        const parts = connStr.split(',').map((s) => s.trim()).filter((s) => s && s !== '—' && s !== '--');
        if (parts.length > 0) return parts.length;
      }
      if (ch.totalSlots !== undefined && ch.totalSlots !== null && ch.totalSlots !== '') {
        const slots = parseInt(String(ch.totalSlots), 10);
        if (!Number.isNaN(slots) && slots > 0) return slots;
      }
      return 1;
    };

    let availConn = 0; let chargingConn = 0; let faultedConn = 0; let maintConn = 0; let prepConn = 0; let offlineConn = 0;
    if (chargers.length > 0) {
      chargers.forEach((ch) => {
        const st = String(ch.status || ch.state || '').trim().toLowerCase();
        if (st === 'deleted') return;
        let conns = ch.connectors;
        if (typeof conns === 'string') { try { conns = JSON.parse(conns); } catch { conns = null; } }
        if (Array.isArray(conns) && conns.length > 0) {
          conns.forEach((c) => {
            const cStatus = String(c?.status || c?.state || '').trim().toLowerCase();
            const effectiveStatus = (cStatus && cStatus !== 'active' && cStatus !== 'online') ? cStatus : st;
            if (['charging', 'in use', 'inuse', 'occupied', 'busy'].some((k) => effectiveStatus.includes(k))) chargingConn++;
            else if (faultKeywords.some((k) => effectiveStatus.includes(k))) faultedConn++;
            else if (['maintenance', 'servicing', 'repair', 'under maintenance'].some((k) => effectiveStatus.includes(k))) maintConn++;
            else if (['offline', 'inactive', 'disabled'].some((k) => effectiveStatus.includes(k))) offlineConn++;
            else if (['preparing', 'connected', 'reserved'].some((k) => effectiveStatus.includes(k))) prepConn++;
            else availConn++;
          });
        } else {
          const guns = getChargerGunCount(ch);
          if (faultKeywords.some((k) => st.includes(k))) faultedConn += guns;
          else if (['charging', 'in use', 'inuse', 'occupied', 'busy'].some((k) => st.includes(k))) { chargingConn += 1; availConn += Math.max(0, guns - 1); }
          else if (['maintenance', 'servicing', 'repair', 'under maintenance'].some((k) => st.includes(k))) maintConn += guns;
          else if (['offline', 'inactive', 'disabled'].some((k) => st.includes(k))) offlineConn += guns;
          else if (['preparing', 'connected', 'reserved'].some((k) => st.includes(k))) prepConn += guns;
          else availConn += guns;
        }
      });
    } else if (connectors.length > 0) {
      connectors.forEach((c) => {
        const st = String(c.status || '').toLowerCase();
        if (faultKeywords.some((k) => st.includes(k))) faultedConn++;
        else if (['charging', 'in use', 'inuse', 'occupied'].some((k) => st.includes(k))) chargingConn++;
        else if (['maintenance', 'servicing', 'repair'].some((k) => st.includes(k))) maintConn++;
        else if (['offline', 'inactive', 'disabled'].some((k) => st.includes(k))) offlineConn++;
        else if (['preparing', 'connected', 'reserved'].some((k) => st.includes(k))) prepConn++;
        else availConn++;
      });
    }
    const connectorHealth = [
      { name: 'Available', value: availConn, color: '#16a34a' },
      { name: 'In Use / Charging', value: chargingConn, color: '#2563eb' },
      { name: 'Maintenance', value: maintConn, color: '#f59e0b' },
      { name: 'Preparing', value: prepConn, color: '#8b5cf6' },
      { name: 'Faulted', value: faultedConn, color: '#ef4444' },
      { name: 'Offline', value: offlineConn, color: '#64748b' },
    ].filter((item) => item.value > 0);

    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const currentYear = new Date().getFullYear();
    const currentMonth = new Date().getMonth();
    const userGrowthTrend = months.map((month, index) => {
      if (index > currentMonth) return { month, val: 0 };
      const val = users.filter((u) => {
        const d = new Date(u.createdAt);
        return d.getFullYear() === currentYear && d.getMonth() === index;
      }).length;
      return { month, val };
    });

    const slotCounts = { '00-04': 0, '04-08': 0, '08-12': 0, '12-16': 0, '16-20': 0, '20-24': 0 };
    bookings.forEach((b) => {
      const dt = b.startTime || b.createdAt;
      if (!dt) return;
      const hour = new Date(dt).getHours();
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
      val: maxCount > 0 ? Math.round((count / maxCount) * 100) : 0,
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
      merchantUses: chargingTrends,
    };
  }

  async getSuperadminRecentActivity() {
    const { Booking, SupportTicket, Station } = this.models;
    const [recentBookings, recentTickets, recentStations] = await Promise.all([
      Booking.findAll({ order: [['createdAt', 'DESC']], limit: 5 }).catch(() => []),
      SupportTicket.findAll({ order: [['createdAt', 'DESC']], limit: 5 }).catch(() => []),
      Station.findAll({ order: [['createdAt', 'DESC']], limit: 5 }).catch(() => []),
    ]);
    const activity = [
      ...recentBookings.map((b) => ({
        id: b.id,
        type: 'booking',
        title: `New Booking ${b.id}`,
        description: `Booking amount: ${(b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0}`,
        date: b.createdAt,
        data: b,
      })),
      ...recentTickets.map((t) => ({
        id: t.id,
        type: 'ticket',
        title: `Ticket ${t.id} - ${t.status}`,
        description: t.issueDescription || t.subject || 'New support ticket',
        date: t.createdAt,
        data: t,
      })),
      ...recentStations.map((s) => ({
        id: s.id,
        type: 'station',
        title: `Station ${s.name || s.id} created`,
        description: `Location: ${s.city || 'Unknown'}`,
        date: s.createdAt,
        data: s,
      })),
    ];
    activity.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    return activity.slice(0, 10);
  }
}
