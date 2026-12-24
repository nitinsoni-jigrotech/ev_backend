import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { getBrandConfig } from '../../common/config/brandConfig.js';
import { Op, query, queryOne } from '../../common/db/index.js';
import { clearSessionCache } from '../../common/middleware/authMiddleware.js';
import { createAppModels, RepositoryStore } from '../../common/models/index.js';
import { provisionOcppCoreForApprovedCharger } from '../../common/models/appModels.js';
import { sendEmailCustom, sendOtp as sendEmailOtp } from '../../common/integrations/email.js';
import { getWelcomeEmailTemplate } from '../../common/integrations/emailTemplates.js';
import { escapeHtml } from '../../common/utils/escape.js';
import { setAuditDiff } from '../../common/utils/logger.js';
import { validatePasswordPolicy } from '../../auth/passwordValidator.js';

export class AdminUsersService {
  constructor(deps = {}) {
    this.logger = deps.logger || console;
    this.models = deps.models || createAppModels(this.logger);
    this.repos = deps.repos || new RepositoryStore(this.logger);
    this.scopeService = deps.scopeService;
    this.sendEmailCustomFn = deps.sendEmailCustom || sendEmailCustom;
    this.sendOtpFn = deps.sendOtp || sendEmailOtp;
  }

  async _getScope(req) {
    return this.scopeService ? this.scopeService.getAdminScopeIds(req) : null;
  }

  async createUser(body = {}) {
    const { User } = this.models;
    const data = { ...body };
    validatePasswordPolicy(data.password);
    data.role = data.role || 'EV_USER';
    if (data.password) {
      data.password = await bcrypt.hash(String(data.password), 10);
    }
    if (!data.id) data.id = crypto.randomUUID();
    return User.create(data);
  }

  async createUserWithRolePrefix(body = {}) {
    const { User } = this.models;
    const userData = { ...body };
    const rawPassword = userData.password || 'defaultPassword123';
    validatePasswordPolicy(rawPassword);
    userData.password = crypto.createHash('sha256').update(rawPassword).digest('hex');

    const roleStr = String(userData.role || '').toUpperCase();
    let prefix = 'USR-';
    if (roleStr.includes('ADMIN')) prefix = 'ADM-';
    else if (roleStr.includes('TECH')) prefix = 'TEC-';
    else if (roleStr.includes('OWNER')) prefix = 'OWN-';

    const existingPrefixed = await User.findAll({
      attributes: ['id'],
      where: { id: { [Op.like]: `${prefix}%` } },
    }).catch(() => []);
    let nextNum = 300;
    const nums = existingPrefixed.map((r) => parseInt(String(r.id).replace(prefix, ''), 10)).filter((n) => !Number.isNaN(n));
    if (nums.length > 0) nextNum = Math.max(...nums) + 1;
    userData.id = `${prefix}${nextNum}`;

    if (userData.email) {
      const existingEmail = await User.findOne({ where: { email: userData.email }, attributes: ['id', 'status'] }).catch(() => null);
      if (existingEmail) {
        const err = new Error(existingEmail.status === 'Deleted'
          ? 'Email belongs to a deleted user. Please use a different email or contact support.'
          : 'Email already exists');
        err.statusCode = 409;
        throw err;
      }
    }
    if (userData.mobile) {
      const existingMobile = await User.findOne({ where: { mobile: userData.mobile }, attributes: ['id', 'status'] }).catch(() => null);
      if (existingMobile) {
        const err = new Error(existingMobile.status === 'Deleted'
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
        userData.pincode ? `Pin: ${userData.pincode}` : '',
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
        ifsc: userData.ifsc || userData.ifscCode || null,
      };
    }

    const generatedOtp = String(Math.floor(100000 + Math.random() * 900000));
    userToCreate.otp = generatedOtp;
    userToCreate.otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);

    const newUser = await User.create(userToCreate);
    if (newUser.email) {
      this.sendOtpFn(newUser.email, generatedOtp, undefined, newUser.name || 'User').catch(() => {});
      const htmlEmail = getWelcomeEmailTemplate({
        name: newUser.name || 'User',
        actionUrl: process.env.PORTAL_LOGIN_URL || 'http://localhost:5173/login',
      });
      this.sendEmailCustomFn(newUser.email, `Welcome to ${getBrandConfig().brandName} EV Portal`, htmlEmail).catch(() => {});
    }
    return newUser;
  }

  async registerEvDriver(body = {}) {
    const { User } = this.models;
    const { name, email, mobile, password, avatar, city, state, vehicles } = body;
    validatePasswordPolicy(password);
    const hashedPassword = password && String(password).trim() !== ''
      ? crypto.createHash('sha256').update(password).digest('hex')
      : undefined;

    return User.create({
      id: crypto.randomUUID(),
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
      avatar,
    });
  }

  async checkUserExists(body = {}) {
    const { User } = this.models;
    const email = body.email ? String(body.email).trim().toLowerCase() : null;
    const mobile = body.mobile ? String(body.mobile).trim().replace(/\D/g, '').slice(-10) : null;
    const excludeId = body.id || null;

    if (email) {
      const where = { email };
      if (excludeId) where.id = { [Op.ne]: excludeId };
      const existingEmail = await User.findOne({ where, attributes: ['id', 'status', 'email', 'name'] });
      if (existingEmail) {
        return {
          exists: true,
          field: 'email',
          status: existingEmail.status,
          message: existingEmail.status === 'Deleted'
            ? 'This email belongs to a deleted account. Please use another email.'
            : 'Email already exists.',
        };
      }
    }

    if (mobile && mobile.length === 10) {
      const where = { [Op.or]: [{ mobile }, { mobile: `+91${mobile}` }] };
      if (excludeId) where.id = { [Op.ne]: excludeId };
      const existingMobile = await User.findOne({ where, attributes: ['id', 'status', 'mobile', 'name'] });
      if (existingMobile) {
        return {
          exists: true,
          field: 'mobile',
          status: existingMobile.status,
          message: existingMobile.status === 'Deleted'
            ? 'This mobile number belongs to a deleted account. Please use another number.'
            : 'Mobile number already exists.',
        };
      }
    }

    return { exists: false };
  }

  async getUsersStats() {
    const { User } = this.models;
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const count = await User.count({
      where: {
        role: 'EV_USER',
        createdAt: { [Op.gte]: sevenDaysAgo },
      },
    });
    return { newUsersThisWeek: count };
  }

  async getUsers(req) {
    const { User, Station, Charger, Booking, WalletTransaction, Vehicle } = this.models;
    const scope = await this._getScope(req);

    let evUsers = [];
    let allowedOwnerIds = [];
    const allStationIdentifiers = new Set();
    const allChargerIdentifiers = new Set();

    if (scope) {
      const allowedStationIds = (scope.stationIds || []).map((s) => String(s).trim()).filter(Boolean);
      allowedOwnerIds = (scope.ownerIds || []).map((o) => String(o).trim()).filter(Boolean);
      const adminScopeKeys = [scope.adminId, ...scope.ownerIds, ...(scope.adminKeys || [])].map((k) => String(k).trim()).filter(Boolean);

      const stations = await Station.findAll({
        where: {
          [Op.or]: [
            ...(allowedOwnerIds.length > 0 ? [{ ownerId: { [Op.in]: allowedOwnerIds } }] : []),
            { adminId: { [Op.in]: adminScopeKeys } },
            ...(allowedStationIds.length > 0 ? [{ id: { [Op.in]: allowedStationIds } }] : []),
            ...(allowedStationIds.length > 0 ? [{ name: { [Op.in]: allowedStationIds } }] : []),
          ],
        },
        attributes: ['id', 'name', 'ownerId', 'adminId'],
      }).catch(() => []);

      const addStationId = (val) => {
        if (!val) return;
        const str = String(val).trim();
        if (!str) return;
        allStationIdentifiers.add(str);
        allStationIdentifiers.add(str.toLowerCase());
        allStationIdentifiers.add(str.toUpperCase());
      };
      const addChargerId = (val) => {
        if (!val) return;
        const str = String(val).trim();
        if (!str) return;
        allChargerIdentifiers.add(str);
        allChargerIdentifiers.add(str.toLowerCase());
        allChargerIdentifiers.add(str.toUpperCase());
      };

      allowedStationIds.forEach(addStationId);
      stations.forEach((st) => {
        addStationId(st.id);
        addStationId(st.name);
      });

      const stationIdArray = Array.from(allStationIdentifiers);
      const numericStationIds = stationIdArray
        .map((id) => {
          const num = parseInt(id, 10);
          return Number.isNaN(num) || String(num) !== String(id) ? null : num;
        })
        .filter((num) => num !== null);

      const stationDbIds = stations.map((s) => s.id).filter(Boolean);
      const chargers = await Charger.findAll({
        where: {
          [Op.or]: [
            ...(stationDbIds.length > 0 ? [{ stationId: { [Op.in]: stationDbIds } }] : []),
            ...(stationIdArray.length > 0 ? [{ stationId: { [Op.in]: stationIdArray } }] : []),
          ],
        },
        attributes: ['id', 'ocppId', 'name', 'stationId'],
      }).catch(() => []);
      chargers.forEach((ch) => {
        addChargerId(ch.id);
        addChargerId(ch.ocppId);
        addChargerId(ch.name);
      });
      const chargerIdArray = Array.from(allChargerIdentifiers);

      const bookingWhereOr = [];
      if (stationIdArray.length > 0) bookingWhereOr.push({ stationId: { [Op.in]: stationIdArray } });
      if (numericStationIds.length > 0) bookingWhereOr.push({ stationId: { [Op.in]: numericStationIds } });
      if (chargerIdArray.length > 0) bookingWhereOr.push({ chargerId: { [Op.in]: chargerIdArray } });
      if (allowedOwnerIds.length > 0) bookingWhereOr.push({ ownerId: { [Op.in]: allowedOwnerIds } });

      const assignedBookings = bookingWhereOr.length > 0
        ? await Booking.findAll({
          where: { [Op.or]: bookingWhereOr },
          attributes: ['userId', 'stationId', 'chargerId', 'ownerId', 'bookingCode', 'customerName', 'customerEmail', 'customerPhone'],
        }).catch(() => [])
        : [];

      const candidateUserKeys = new Set();
      assignedBookings.forEach((b) => {
        if (b.userId) candidateUserKeys.add(String(b.userId).trim());
        if (b.customerEmail) candidateUserKeys.add(String(b.customerEmail).trim());
        if (b.customerPhone) candidateUserKeys.add(String(b.customerPhone).trim());
      });

      const userKeyArray = Array.from(candidateUserKeys).filter(Boolean);
      const userWhereOr = [];
      if (userKeyArray.length > 0) {
        userWhereOr.push({ id: { [Op.in]: userKeyArray } }, { userId: { [Op.in]: userKeyArray } }, { email: { [Op.in]: userKeyArray } }, { mobile: { [Op.in]: userKeyArray } });
      }
      if (adminScopeKeys.length > 0) {
        userWhereOr.push({ role: { [Op.in]: ['EV_USER', 'USER', 'B2C', 'CUSTOMER'] }, createdBy: { [Op.in]: adminScopeKeys } });
      }
      if (userWhereOr.length === 0) return [];

      evUsers = await User.findAll({ where: { [Op.or]: userWhereOr }, order: [['createdAt', 'DESC']] }).catch(() => []);
    } else {
      evUsers = await User.findAll({ where: { role: 'EV_USER' }, order: [['createdAt', 'DESC']] });
    }

    evUsers = evUsers.filter((u) => {
      const id = String(u.id || '').toLowerCase();
      const email = String(u.email || '').toLowerCase();
      if (id.startsWith('dummy_')) return false;
      if (['rohit.verma@gmail.com', 'amit.kumar2@gmail.com', 'priya.sharma@gmail.com'].includes(email)) return false;
      return true;
    });

    if (scope && evUsers.length === 0) return [];

    const allUserKeys = [...new Set([...evUsers.map((u) => u.id).filter(Boolean), ...evUsers.map((u) => u.userId).filter(Boolean)])];
    let stationOwners = [];
    let technicians = [];
    let bookings = [];
    let walletTransactions = [];
    let vehicles = [];

    if (scope) {
      [bookings, walletTransactions, vehicles] = await Promise.all([
        Booking.findAll({ where: { userId: { [Op.in]: allUserKeys } }, order: [['createdAt', 'DESC']] }).catch(() => []),
        WalletTransaction.findAll({ where: { userId: { [Op.in]: allUserKeys } }, order: [['createdAt', 'DESC']] }).catch(() => []),
        Vehicle.findAll({ where: { userId: { [Op.in]: allUserKeys } }, order: [['createdAt', 'DESC']] }).catch(() => []),
      ]);
    } else {
      [stationOwners, technicians, bookings, walletTransactions, vehicles] = await Promise.all([
        User.findAll({ where: { role: 'STATION_OWNER' }, order: [['createdAt', 'DESC']] }).catch(() => []),
        User.findAll({ where: { role: 'TECHNICIAN' }, order: [['createdAt', 'DESC']] }).catch(() => []),
        Booking.findAll({ order: [['createdAt', 'DESC']] }).catch(() => []),
        WalletTransaction.findAll({ order: [['createdAt', 'DESC']] }).catch(() => []),
        Vehicle.findAll({ order: [['createdAt', 'DESC']] }).catch(() => []),
      ]);
    }

    const bookingsByUserId = new Map();
    bookings.forEach((b) => {
      const uId = b.userId;
      if (!uId) return;
      if (scope) {
        const matchesStation = allStationIdentifiers.size === 0 || allStationIdentifiers.has(String(b.stationId).toLowerCase().trim()) || (b.chargerId && allChargerIdentifiers.has(String(b.chargerId).toLowerCase().trim()));
        const matchesOwner = allowedOwnerIds.length > 0 && allowedOwnerIds.includes(String(b.ownerId));
        if (!matchesStation && !matchesOwner) return;
      }
      const list = bookingsByUserId.get(String(uId)) || [];
      list.push(b);
      bookingsByUserId.set(String(uId), list);
    });

    const txsByUserId = new Map();
    walletTransactions.forEach((t) => {
      if (!t.userId) return;
      const list = txsByUserId.get(t.userId) || [];
      list.push(t);
      txsByUserId.set(t.userId, list);
    });

    const vehiclesByUserId = new Map();
    vehicles.forEach((v) => {
      if (!v.userId) return;
      const list = vehiclesByUserId.get(v.userId) || [];
      list.push(v);
      vehiclesByUserId.set(v.userId, list);
    });

    const mergedUsers = [];
    evUsers.forEach((user) => {
      const userBookings = [
        ...(bookingsByUserId.get(String(user.id)) || []),
        ...(user.userId && user.userId !== user.id ? (bookingsByUserId.get(String(user.userId)) || []) : []),
      ];
      const userTxs = [
        ...(txsByUserId.get(String(user.id)) || []),
        ...(user.userId && user.userId !== user.id ? (txsByUserId.get(String(user.userId)) || []) : []),
      ];
      const userVehicles = [
        ...(vehiclesByUserId.get(String(user.id)) || []),
        ...(user.userId && user.userId !== user.id ? (vehiclesByUserId.get(String(user.userId)) || []) : []),
      ];

      const activityLogs = [
        ...userBookings.map((b) => ({ description: `Session ${b.status} at Station #${b.stationId}`, createdAt: b.createdAt })),
        ...userTxs.map((t) => ({ description: `Wallet ${t.type === 'credit' ? 'recharged' : 'debited'} ₹${t.amount}`, createdAt: t.createdAt })),
      ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      mergedUsers.push({
        ...user,
        role: scope ? 'EV_USER' : (user.role || 'EV_USER'),
        bookingsCount: userBookings.length,
        bookings: userBookings.map((b) => ({
          id: b.id,
          stationId: b.stationId,
          amount: b.amount,
          actualAmount: b.actualAmount,
          energy: b.energy,
          durationMinutes: b.durationMinutes,
          status: b.status,
          paidFrom: b.paidFrom || 'wallet',
          createdAt: b.createdAt,
        })),
        walletTransactions: userTxs.map((t) => ({
          amount: t.amount,
          type: t.type,
          method: t.category === 'refund' ? 'Refund' : (t.title?.toLowerCase().includes('card') ? 'Card' : 'UPI'),
          createdAt: t.createdAt,
        })),
        activityLogs,
        vehiclesList: userVehicles.map((v) => ({
          id: v.id,
          vehicleNumber: v.vehicleNumber,
          brand: v.brand,
          model: v.model,
          range: v.range,
          status: v.status,
        })),
        vehicles: userVehicles.length,
        walletBalance: user.walletBalance || 0,
        city: user.city || 'N/A',
        lastLogin: userBookings[0]?.createdAt || user.updatedAt || new Date().toISOString(),
      });
    });

    if (scope) return mergedUsers;

    stationOwners.forEach((user) => {
      mergedUsers.push({
        ...user,
        role: user.role || 'STATION_OWNER',
        bookingsCount: 0,
        bookings: [],
        walletTransactions: [],
        activityLogs: [],
        vehiclesList: [],
        vehicles: 0,
        walletBalance: 0,
        city: 'N/A',
        lastLogin: user.updatedAt || new Date().toISOString(),
      });
    });

    technicians.forEach((user) => {
      mergedUsers.push({
        ...user,
        role: user.role || 'TECHNICIAN',
        bookingsCount: 0,
        bookings: [],
        walletTransactions: [],
        activityLogs: [],
        vehiclesList: [],
        vehicles: 0,
        walletBalance: 0,
        city: 'N/A',
        lastLogin: user.updatedAt || new Date().toISOString(),
      });
    });

    return mergedUsers;
  }

  async getDetailedEVUsers() {
    const { Booking, Vehicle, WalletTransaction, User, Station, SupportTicket } = this.models;
    const dummyIds = ['dummy_drv_01', 'dummy_drv_02', 'dummy_drv_03', 'dummy_drv_sim'];
    await Booking.deleteAll({ userId: dummyIds }).catch(() => {});
    await Vehicle.deleteAll({ userId: dummyIds }).catch(() => {});
    await WalletTransaction.deleteAll({ userId: dummyIds }).catch(() => {});
    await User.deleteAll({ id: dummyIds }).catch(() => {});

    const evRoles = ['EV_USER', 'EV User', 'EvUser', 'ev_user', 'USER', 'User', 'CUSTOMER', 'Customer', 'B2C', 'B2C_USER', 'DRIVER', 'Driver'];
    const nonEvRoles = ['SUPER_ADMIN', 'SUPERADMIN', 'ADMIN', 'ADMINISTRATOR', 'SUB_ADMIN', 'STATION_OWNER', 'OWNER', 'TECHNICIAN', 'ACCOUNTANT'];
    const allUsers = await User.findAll({
      where: {
        [Op.or]: [{ role: { [Op.in]: evRoles } }, { role: { [Op.notIn]: nonEvRoles } }, { role: null }],
      },
    }).catch(() => User.findAll({ where: { role: 'EV_USER' } }).catch(() => []));

    const users = allUsers.filter((u) => {
      const id = String(u.id || '').toLowerCase();
      const email = String(u.email || '').toLowerCase();
      if (id.startsWith('dummy_')) return false;
      if (['rohit.verma@gmail.com', 'amit.kumar2@gmail.com', 'priya.sharma@gmail.com'].includes(email)) return false;
      return true;
    });

    const [bookings, stations, vehicles, walletTransactions, supportTickets] = await Promise.all([
      Booking.findAll({ order: [['createdAt', 'DESC']] }),
      Station.findAll(),
      Vehicle.findAll(),
      WalletTransaction.findAll({ order: [['createdAt', 'DESC']] }),
      SupportTicket.findAll(),
    ]);

    const stationMap = new Map(stations.map((s) => [s.id, s]));

    return users.map((user) => {
      const userBookings = bookings.filter((b) => b.userId === user.id);
      const userVehicles = vehicles.filter((v) => v.userId === user.id);
      const userWalletTx = walletTransactions.filter((w) => w.userId === user.id);
      const userTickets = supportTickets.filter((t) => t.userId === user.id);

      const cancelledSessions = userBookings.filter((b) => b.status === 'cancelled').length;
      const totalSessions = userBookings.length - cancelledSessions;
      const completedSessions = userBookings.filter((b) => b.status === 'completed' || b.status === 'confirmed').length;
      const ongoingSessions = userBookings.filter((b) => b.status === 'active').length;

      const totalEnergyConsumed = userBookings.reduce((sum, b) => sum + Number(b.energy || 0), 0);
      const totalSpend = userBookings.reduce((sum, b) => sum + Number((Number(b.actualAmount) > 0 ? b.actualAmount : b.amount) || 0), 0);
      const totalAdded = userWalletTx.filter((tx) => tx.type === 'credit' && tx.category !== 'refund' && tx.status !== 'Failed').reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
      const refundReceived = userWalletTx.filter((tx) => tx.category === 'refund' && tx.status !== 'Failed').reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
      const primaryVehicle = userVehicles.length > 0 ? `${userVehicles[0].brand || 'EV'} ${userVehicles[0].model || 'Vehicle'} (${userVehicles[0].vehicleNumber || 'N/A'})` : 'N/A';

      const totalDuration = userBookings.reduce((sum, b) => sum + Number(b.durationMinutes || 0), 0);
      const avgDurationMinutes = totalSessions > 0 ? Math.round(totalDuration / totalSessions) : 0;
      const avgSessionDuration = avgDurationMinutes > 0 ? `${Math.floor(avgDurationMinutes / 60)}h ${avgDurationMinutes % 60}m` : '0m';
      const lastSessionBooking = userBookings[0];
      const lastSessionStr = lastSessionBooking
        ? new Date(lastSessionBooking.createdAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })
        : 'N/A';

      const formattedBookings = userBookings.map((b) => {
        const station = stationMap.get(b.stationId);
        const realDurationMinutes = Number(b.durationMinutes) || 0;
        const h = Math.floor(realDurationMinutes / 60);
        const m = realDurationMinutes % 60;
        return {
          d: new Date(b.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }),
          s: station ? station.name : 'Unknown Station',
          sc: station ? station.city : 'Unknown City',
          e: Number(b.energy || 0).toFixed(1),
          dur: h > 0 ? `${h}h ${m}m` : `${m}m`,
          amt: `₹${Number((Number(b.actualAmount) > 0 ? b.actualAmount : b.amount) || 0).toFixed(2)}`,
          stat: String(b.status || '').charAt(0).toUpperCase() + String(b.status || '').slice(1),
        };
      });

      const formattedVehicles = userVehicles.map((v) => ({
        name: v.brand || 'EV',
        trim: v.model || 'Vehicle',
        model: v.model || 'Vehicle',
        num: v.vehicleNumber || 'N/A',
        type: v.vehicleType || 'Car',
        conn: v.chargingType || 'CCS2',
        bat: v.batteryCapacity ? `${v.batteryCapacity}` : '40 kWh',
        active: v.status === 'Active',
      }));

      const formattedWalletTx = userWalletTx.map((tx) => {
        const sign = tx.type === 'credit' ? '+' : '-';
        let typeLabel = 'Used';
        if (tx.type === 'credit') typeLabel = 'Added';
        else if (tx.category && tx.category !== 'topup') typeLabel = tx.category.charAt(0).toUpperCase() + tx.category.slice(1);
        return {
          d: new Date(tx.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }),
          t: typeLabel,
          desc: tx.description || tx.title || 'Wallet Transaction',
          amt: `${sign} ₹${Number(tx.amount || 0).toFixed(2)}`,
          bal: `₹${Number(tx.balance || user.walletBalance || 0).toFixed(2)}`,
        };
      });

      const rawAvatar = user.avatar || user.photo || user.image || user.profilePicture || user.profileImage || null;
      const avatarUrl = rawAvatar
        ? (String(rawAvatar).startsWith('http') || String(rawAvatar).startsWith('/') ? rawAvatar : `/uploads/profile/${rawAvatar}`)
        : `https://ui-avatars.com/api/?name=${encodeURIComponent(user.name || 'EV User')}&background=0D8ABC&color=fff`;

      return {
        ...user,
        avatar: avatarUrl,
        photo: avatarUrl,
        image: avatarUrl,
        profilePicture: avatarUrl,
        walletBalance: user.walletBalance || 0,
        vehicles: userVehicles.length || user.vehicles || 1,
        city: user.city || 'N/A',
        state: user.state || 'N/A',
        joinedOn: new Date(user.createdAt).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }),
        preferredConnector: userVehicles[0]?.chargingType || 'CCS2',
        totalAdded: totalAdded.toFixed(2),
        refundReceived: refundReceived.toFixed(2),
        totalVehicles: userVehicles.length,
        primaryVehicle,
        totalSessions,
        completedSessions,
        ongoingSessions,
        cancelledSessions,
        totalEnergyConsumed: totalEnergyConsumed.toFixed(1),
        totalSpend: totalSpend.toFixed(2),
        avgSessionDuration,
        lastSession: lastSessionStr,
        openTickets: userTickets.filter((t) => t.status === 'open').length,
        vehiclesList: formattedVehicles,
        walletTransactions: formattedWalletTx,
        bookingsList: formattedBookings,
        bookingsCount: totalSessions,
        lastLogin: user.updatedAt || new Date().toISOString(),
      };
    });
  }

  async getSuperadminUnassignedStations() {
    return this.models.Station.findAll({ order: [['createdAt', 'DESC']] });
  }

  async createStationOwner(req, body = {}) {
    const { User, Station } = this.models;
    const reqUser = req?.user;
    const data = body || {};

    const creatorId = reqUser?.id || null;
    const assignedAdminId = data.assignedAdminId || data.adminId || null;

    let tenantId = parseInt(reqUser?.tenantId, 10);
    if (Number.isNaN(tenantId)) tenantId = 1;

    if (assignedAdminId) {
      const assignedAdmin = await User.findByPk(assignedAdminId).catch(() => null);
      if (assignedAdmin?.tenantId) tenantId = parseInt(assignedAdmin.tenantId, 10) || tenantId;
    }

    let hashedPassword = await bcrypt.hash('StationOwner@123', 10);
    if (data.password) {
      const rawPw = String(data.password);
      hashedPassword = (!rawPw.startsWith('$2a$') && !rawPw.startsWith('$2b$'))
        ? await bcrypt.hash(rawPw, 10)
        : rawPw;
    }

    const incomingMobile = data.mobile || data.phone || null;
    const incomingEmail = data.email || null;

    const ownerData = {
      name: data.name || data.ownerName || 'Station Owner',
      email: incomingEmail,
      password: hashedPassword,
      role: 'STATION_OWNER',
      company: data.company || data.businessName || 'Business',
      businessName: data.businessName || data.company || 'Business',
      businessType: data.businessType || null,
      gstin: data.gstin || data.gstNumber || null,
      pan: (data.panNumber || data.pan) && !String(data.panNumber || data.pan).includes('/')
        ? String(data.panNumber || data.pan).toUpperCase().trim()
        : null,
      cinNumber: data.cinNumber || null,
      industryType: data.industryType || null,
      pincode: data.pincode || null,
      city: data.city || 'Unknown',
      state: data.state || 'Unknown',
      address: data.address || '',
      status: 'Active',
      createdBy: creatorId,
      assignedAdminId: assignedAdminId || null,
      accountHolder: data.accountHolder || data.accountName || null,
      accountName: data.accountName || data.accountHolder || null,
      accountType: data.accountType || null,
      bankName: data.bankName || null,
      branchName: data.branchName || null,
      accountNumber: data.accountNumber || null,
      ifsc: data.ifsc || null,
      micrCode: data.micrCode || null,
      upiId: data.upiId || null,
      contacts: data.contacts || [],
      agreementAccepted: data.agreementAccepted !== undefined ? Boolean(data.agreementAccepted) : false,
      panCard: (data.panCard && String(data.panCard).includes('/')) ? data.panCard : ((data.pan && String(data.pan).includes('/')) ? data.pan : null),
      aadhaarCard: data.aadhaarCard || data.aadhaar || null,
      addressProof: data.addressProof || data.address_proof || null,
      photo: data.photo || data.ownerPhoto || null,
      identityProof: data.identityProof || data.identity || null,
      gstCertificate: data.gstCertificate || data.gst || null,
      incorporationCertificate: data.incorporationCertificate || null,
      tradeLicense: data.tradeLicense || null,
      cancelledCheque: data.cancelledCheque || data.cheque || null,
    };

    let newOwner = null;
    if (incomingEmail) {
      const existingByEmail = await User.findOne({ where: { email: incomingEmail } }).catch(() => null);
      if (existingByEmail) {
        let mobileToSet = incomingMobile;
        if (incomingMobile) {
          const mobileOwner = await User.findOne({ where: { mobile: incomingMobile } }).catch(() => null);
          if (mobileOwner && mobileOwner.id !== existingByEmail.id) mobileToSet = null;
        }
        newOwner = await User.updateByPk(existingByEmail.id, { ...ownerData, mobile: mobileToSet });
      }
    }

    if (!newOwner && incomingMobile) {
      const existingByMobile = await User.findOne({ where: { mobile: incomingMobile } }).catch(() => null);
      if (existingByMobile) {
        newOwner = await User.updateByPk(existingByMobile.id, { ...ownerData, mobile: incomingMobile });
      }
    }

    if (!newOwner) {
      let mobileToSet = incomingMobile;
      if (incomingMobile) {
        const mobileConflict = await User.findOne({ where: { mobile: incomingMobile } }).catch(() => null);
        if (mobileConflict) mobileToSet = null;
      }
      const ownerId = data.id || `OWN-${Math.floor(1000 + Math.random() * 9000)}`;
      newOwner = await User.create({ ...ownerData, id: ownerId, mobile: mobileToSet });
    }

    if (newOwner?.id) {
      await query(`
        UPDATE "Users"
        SET "panCard" = COALESCE($1, "panCard"),
            "aadhaarCard" = COALESCE($2, "aadhaarCard"),
            "addressProof" = COALESCE($3, "addressProof"),
            "photo" = COALESCE($4, "photo"),
            "identityProof" = COALESCE($5, "identityProof"),
            "gstCertificate" = COALESCE($6, "gstCertificate"),
            "incorporationCertificate" = COALESCE($7, "incorporationCertificate"),
            "tradeLicense" = COALESCE($8, "tradeLicense"),
            "cancelledCheque" = COALESCE($9, "cancelledCheque")
        WHERE id = $10
      `, [
        data.panCard || data.pan || null,
        data.aadhaarCard || data.aadhaar || null,
        data.addressProof || data.address_proof || null,
        data.photo || data.avatar || null,
        data.identityProof || data.identity || null,
        data.gstCertificate || data.gst || null,
        data.incorporationCertificate || null,
        data.tradeLicense || null,
        data.cancelledCheque || data.cheque || null,
        newOwner.id,
      ]).catch(() => {});
    }

    const selectedStationId = data.stationId || data.assignedStationId;
    if (selectedStationId) {
      const station = await Station.findByPk(selectedStationId).catch(() => null);
      if (station) {
        await Station.updateByPk(station.id, {
          ownerId: newOwner.id,
          tenantId,
          ownerName: newOwner.name || newOwner.businessName,
          ...(assignedAdminId ? { adminId: assignedAdminId } : {}),
        });
      }
    }

    const dbUserData = (newOwner?.id ? await queryOne(`SELECT * FROM "Users" WHERE id = $1 LIMIT 1`, [newOwner.id]).catch(() => null) : null) || {};
    return {
      ...newOwner,
      ...dbUserData,
      panCard: dbUserData.panCard || newOwner?.panCard || data.panCard || data.pan || null,
      aadhaarCard: dbUserData.aadhaarCard || newOwner?.aadhaarCard || data.aadhaarCard || data.aadhaar || null,
      addressProof: dbUserData.addressProof || newOwner?.addressProof || data.addressProof || data.address_proof || null,
      photo: dbUserData.photo || newOwner?.photo || data.photo || data.avatar || null,
      identityProof: dbUserData.identityProof || newOwner?.identityProof || data.identityProof || data.identity || null,
      gstCertificate: dbUserData.gstCertificate || newOwner?.gstCertificate || data.gstCertificate || data.gst || null,
      incorporationCertificate: dbUserData.incorporationCertificate || newOwner?.incorporationCertificate || data.incorporationCertificate || data.incorporation || null,
      tradeLicense: dbUserData.tradeLicense || newOwner?.tradeLicense || data.tradeLicense || data.trade || null,
      cancelledCheque: dbUserData.cancelledCheque || newOwner?.cancelledCheque || data.cancelledCheque || data.cheque || null,
    };
  }

  async updateStationOwnerAdmin(ownerId, body = {}) {
    const { User, Station } = this.models;
    const user = await User.findByPk(ownerId);
    if (!user) {
      const err = new Error('Station Owner not found');
      err.statusCode = 404;
      throw err;
    }

    const { id: _id, ...updateFields } = body || {};
    const patch = {};

    if (updateFields.name) patch.name = updateFields.name;
    if (updateFields.businessName || updateFields.business) {
      patch.businessName = updateFields.businessName || updateFields.business;
      patch.company = patch.businessName;
    }
    if (updateFields.city) patch.city = updateFields.city;
    if (updateFields.state) patch.state = updateFields.state;
    if (updateFields.status) patch.status = updateFields.status;

    const incomingMobile = updateFields.phone || updateFields.mobile;
    if (incomingMobile && incomingMobile !== user.mobile) {
      const existingMobileUser = await User.findOne({ where: { mobile: incomingMobile, id: { [Op.ne]: user.id } } }).catch(() => null);
      if (existingMobileUser) {
        const err = new Error(`Mobile number '${incomingMobile}' is already registered with another user.`);
        err.statusCode = 409;
        throw err;
      }
      patch.mobile = incomingMobile;
    }

    if (updateFields.email && updateFields.email !== user.email) {
      const existingEmailUser = await User.findOne({ where: { email: updateFields.email, id: { [Op.ne]: user.id } } }).catch(() => null);
      if (existingEmailUser) {
        const err = new Error(`Email '${updateFields.email}' is already registered with another user.`);
        err.statusCode = 409;
        throw err;
      }
      patch.email = updateFields.email;
    }

    if (updateFields.password && String(updateFields.password).trim() !== '') {
      const rawPw = String(updateFields.password);
      patch.password = (!rawPw.startsWith('$2a$') && !rawPw.startsWith('$2b$'))
        ? await bcrypt.hash(rawPw, 10)
        : rawPw;
    }

    if (updateFields.assignedAdminId !== undefined) patch.assignedAdminId = updateFields.assignedAdminId;
    if (updateFields.adminId !== undefined) patch.assignedAdminId = updateFields.adminId;
    if (updateFields.assignedAdmin !== undefined) patch.assignedAdminId = updateFields.assignedAdmin;
    if (updateFields.businessType !== undefined) patch.businessType = updateFields.businessType;
    if (updateFields.gstNumber !== undefined || updateFields.gstin !== undefined) {
      patch.gstin = updateFields.gstNumber || updateFields.gstin;
    }

    const incomingPan = updateFields.pan !== undefined ? updateFields.pan : updateFields.panNumber;
    const cleanPanNumber = (incomingPan && !String(incomingPan).includes('/') && !String(incomingPan).includes('.'))
      ? String(incomingPan).toUpperCase().trim()
      : (incomingPan === null || incomingPan === '' ? null : undefined);
    if (cleanPanNumber !== undefined) patch.pan = cleanPanNumber;

    if (updateFields.cinNumber !== undefined) patch.cinNumber = updateFields.cinNumber;
    if (updateFields.industryType !== undefined) patch.industryType = updateFields.industryType;
    if (updateFields.address !== undefined) patch.address = updateFields.address;
    if (updateFields.pincode !== undefined) patch.pincode = updateFields.pincode;
    if (updateFields.accountName !== undefined || updateFields.accountHolder !== undefined) {
      patch.accountName = updateFields.accountName || updateFields.accountHolder;
      patch.accountHolder = patch.accountName;
    }
    if (updateFields.accountType !== undefined) patch.accountType = updateFields.accountType;
    if (updateFields.bankName !== undefined) patch.bankName = updateFields.bankName;
    if (updateFields.branchName !== undefined) patch.branchName = updateFields.branchName;
    if (updateFields.accountNumber !== undefined) patch.accountNumber = updateFields.accountNumber;
    if (updateFields.ifsc !== undefined) patch.ifsc = updateFields.ifsc;
    if (updateFields.micrCode !== undefined) patch.micrCode = updateFields.micrCode;
    if (updateFields.upiId !== undefined) patch.upiId = updateFields.upiId;
    if (updateFields.contacts !== undefined) patch.contacts = updateFields.contacts;
    if (updateFields.agreementAccepted !== undefined) patch.agreementAccepted = Boolean(updateFields.agreementAccepted);

    let panDoc;
    if (updateFields.panCard !== undefined) panDoc = updateFields.panCard;
    else if (updateFields.pan !== undefined && String(updateFields.pan).includes('/')) panDoc = updateFields.pan;
    if (panDoc && typeof panDoc === 'string' && !panDoc.includes('/') && !panDoc.includes('.')) panDoc = undefined;

    const aadhaarDoc = updateFields.aadhaarCard !== undefined ? updateFields.aadhaarCard : updateFields.aadhaar;
    const addressDoc = updateFields.addressProof !== undefined ? updateFields.addressProof : (updateFields.addressProofDoc || updateFields.address_proof);
    const photoDoc = updateFields.photo !== undefined ? updateFields.photo : updateFields.avatar;
    const identityDoc = updateFields.identityProof !== undefined ? updateFields.identityProof : updateFields.identity;
    const gstDoc = updateFields.gstCertificate !== undefined ? updateFields.gstCertificate : updateFields.gst;
    const incDoc = updateFields.incorporationCertificate !== undefined ? updateFields.incorporationCertificate : updateFields.incorporation;
    const tradeDoc = updateFields.tradeLicense !== undefined ? updateFields.tradeLicense : updateFields.trade;
    const chequeDoc = updateFields.cancelledCheque !== undefined ? updateFields.cancelledCheque : updateFields.cheque;

    if (panDoc !== undefined) patch.panCard = panDoc;
    if (aadhaarDoc !== undefined) patch.aadhaarCard = aadhaarDoc;
    if (addressDoc !== undefined) patch.addressProof = addressDoc;
    if (photoDoc !== undefined) patch.photo = photoDoc;
    if (identityDoc !== undefined) patch.identityProof = identityDoc;
    if (gstDoc !== undefined) patch.gstCertificate = gstDoc;
    if (incDoc !== undefined) patch.incorporationCertificate = incDoc;
    if (tradeDoc !== undefined) patch.tradeLicense = tradeDoc;
    if (chequeDoc !== undefined) patch.cancelledCheque = chequeDoc;

    const savedUser = await User.updateByPk(user.id, patch);

    const stationIdToLink = updateFields.assignedStationId || updateFields.stationId;
    if (stationIdToLink) {
      const station = await Station.findByPk(stationIdToLink).catch(() => null);
      if (station) {
        await Station.updateByPk(station.id, {
          ownerId: user.id,
          ownerName: savedUser.name || savedUser.businessName,
        }).catch(() => {});
      }
    }

    const finalReturnPan = cleanPanNumber || savedUser.pan || null;
    const finalReturnPanCard = (panDoc && String(panDoc).includes('/')) ? panDoc : (savedUser.panCard || null);
    return {
      success: true,
      message: 'Station Owner updated successfully',
      user: {
        ...savedUser,
        pan: finalReturnPan,
        panNumber: finalReturnPan,
        panCard: finalReturnPanCard,
      },
    };
  }

  async deleteStationOwner(ownerId) {
    const { User } = this.models;
    const user = await User.findByPk(ownerId);
    if (!user) {
      const err = new Error('Station Owner not found');
      err.statusCode = 404;
      throw err;
    }
    await User.updateByPk(ownerId, { status: 'Deleted', currentSessionId: null });
    clearSessionCache(ownerId);
    return { message: 'Station Owner deleted successfully' };
  }

  async getStationOwnerById(ownerId) {
    const { User, Station } = this.models;
    const user = await User.findByPk(ownerId);
    if (!user) {
      const err = new Error('Station owner not found');
      err.statusCode = 404;
      throw err;
    }
    const rawUserData = await queryOne(`SELECT * FROM "Users" WHERE id = $1 LIMIT 1`, [String(ownerId)]).catch(() => null) || {};
    let stationInfo = null;
    if (user.stationId || user.assignedStationId) {
      stationInfo = await Station.findByPk(user.stationId || user.assignedStationId).catch(() => null);
    } else {
      stationInfo = await Station.findOne({ where: { ownerId: String(ownerId) } }).catch(() => null);
    }

    const rawPanCard = rawUserData.panCard || user.panCard;
    const rawPan = rawUserData.pan || user.pan;
    const panCard = (rawPanCard && String(rawPanCard).includes('/')) ? rawPanCard : (rawPan && String(rawPan).includes('/') ? rawPan : (stationInfo?.panCard || null));
    const panNumber = (rawPan && !String(rawPan).includes('/') && !String(rawPan).includes('.'))
      ? rawPan
      : ((rawPanCard && !String(rawPanCard).includes('/') && !String(rawPanCard).includes('.')) ? rawPanCard : null);

    let contactsList = rawUserData.contacts || user.contacts || [];
    if (typeof contactsList === 'string') {
      try { contactsList = JSON.parse(contactsList); } catch { /* ignore */ }
    }

    return {
      ...user,
      ...rawUserData,
      contacts: contactsList,
      contactPersons: contactsList,
      panCard,
      pan: panNumber || panCard,
      panNumber,
      phone: user.mobile || user.phone || rawUserData.mobile || null,
      mobile: user.mobile || user.phone || rawUserData.mobile || null,
      aadhaarCard: rawUserData.aadhaarCard || rawUserData.aadhaar || user.aadhaarCard || stationInfo?.aadhaarCard || null,
      aadhaar: rawUserData.aadhaarCard || rawUserData.aadhaar || user.aadhaarCard || stationInfo?.aadhaarCard || null,
      addressProof: rawUserData.addressProof || rawUserData.address_proof || user.addressProof || stationInfo?.addressProof || null,
      photo: rawUserData.photo || rawUserData.avatar || user.photo || stationInfo?.photo || null,
      identityProof: rawUserData.identityProof || rawUserData.identity_proof || user.identityProof || stationInfo?.identityProof || null,
      gstCertificate: rawUserData.gstCertificate || rawUserData.gst || user.gstCertificate || stationInfo?.gstCertificate || null,
      incorporationCertificate: rawUserData.incorporationCertificate || rawUserData.incorporation || user.incorporationCertificate || stationInfo?.incorporationCertificate || null,
      tradeLicense: rawUserData.tradeLicense || rawUserData.trade || user.tradeLicense || stationInfo?.tradeLicense || null,
      cancelledCheque: rawUserData.cancelledCheque || rawUserData.cheque || user.cancelledCheque || stationInfo?.cancelledCheque || null,
      cheque: rawUserData.cancelledCheque || rawUserData.cheque || user.cancelledCheque || stationInfo?.cancelledCheque || null,
      assignedStationId: stationInfo?.id || user.stationId || user.assignedStationId || null,
      stationName: stationInfo?.name || user.stationName || null,
      stationCity: stationInfo?.city || null,
      stationState: stationInfo?.state || null,
    };
  }

  async getSuperadminOwners(req) {
    const { User } = this.models;
    const scope = await this._getScope(req);
    const where = {
      role: { [Op.in]: ['STATION_OWNER', 'Station Owner', 'station_owner', 'OWNER', 'Owner'] },
    };
    if (scope) {
      if (scope.ownerIds.length === 0) return [];
      where[Op.or] = [
        { id: { [Op.in]: scope.ownerIds } },
        { email: { [Op.in]: scope.ownerIds } },
        { name: { [Op.in]: scope.ownerIds } },
      ];
    }

    const owners = await User.findAll({ where, order: [['createdAt', 'DESC']] });
    const ownerIdsList = owners.map((u) => String(u.id)).filter(Boolean);
    const extraOwnerCols = new Map();
    if (ownerIdsList.length > 0) {
      const { queryAll } = await import('../../common/db/index.js');
      const rawExtras = await queryAll(
        `SELECT "id", "adminId", "contactPersons", "designation", "language", "parentAdminId", "stationId", "timeZone", "userId" FROM "Users" WHERE "id" = ANY($1::text[])`,
        [ownerIdsList],
      ).catch(() => []);
      rawExtras.forEach((r) => extraOwnerCols.set(String(r.id), r));
    }
    return owners.map((uData) => {
      const extraCols = extraOwnerCols.get(String(uData.id)) || {};
      const rawPanCard = uData.panCard;
      const rawPan = uData.pan;
      const panCard = (rawPanCard && String(rawPanCard).includes('/')) ? rawPanCard : (rawPan && String(rawPan).includes('/') ? rawPan : null);
      const panNumber = uData.panNumber || (rawPan && !String(rawPan).includes('/') ? rawPan : null) || (rawPanCard && !String(rawPanCard).includes('/') ? rawPanCard : null);
      const aadhaarCard = uData.aadhaarCard || uData.aadhaar || null;
      return {
        ...uData,
        adminId: extraCols.adminId ?? null,
        contactPersons: extraCols.contactPersons ?? null,
        designation: extraCols.designation ?? null,
        language: extraCols.language ?? null,
        parentAdminId: extraCols.parentAdminId ?? null,
        stationId: extraCols.stationId ?? null,
        timeZone: extraCols.timeZone ?? null,
        userId: extraCols.userId ?? null,
        panCard,
        pan: panNumber || panCard,
        panNumber,
        aadhaarCard,
        aadhaar: aadhaarCard,
        addressProof: uData.addressProof || uData.address_proof || null,
        photo: uData.photo || uData.avatar || null,
        identityProof: uData.identityProof || uData.identity_proof || null,
        gstCertificate: uData.gstCertificate || uData.gst || null,
        incorporationCertificate: uData.incorporationCertificate || uData.incorporation || null,
        tradeLicense: uData.tradeLicense || uData.trade || null,
        cancelledCheque: uData.cancelledCheque || uData.cheque || null,
        cheque: uData.cancelledCheque || uData.cheque || null,
      };
    });
  }

  async getStationOwnersList() {
    const { User, Station, Booking } = this.models;
    const [owners, stations, bookings] = await Promise.all([
      User.findAll({ where: { role: 'STATION_OWNER' } }),
      Station.findAll(),
      Booking.findAll(),
    ]);
    return owners.map((owner) => {
      const ownerStations = stations.filter((s) => String(s.ownerId || s.owner_id || '') === String(owner.id));
      const authorizedStations = ownerStations.filter((s) => ['approved', 'live', 'active'].includes(String(s.status || '').toLowerCase().trim()));
      const targetStations = authorizedStations.length > 0 ? authorizedStations : ownerStations;
      const ownerStationIds = targetStations.map((s) => s.id);
      const ownerBookings = bookings.filter((b) => ownerStationIds.includes(b.stationId));
      const revenue = ownerBookings.reduce((sum, b) => sum + ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0), 0);
      const primaryStation = authorizedStations[0] || ownerStations[0];
      const authorizedStationName = primaryStation ? (primaryStation.name || primaryStation.stationName || primaryStation.title || primaryStation.id) : (owner.stationName || owner.businessName || `${owner.name}'s Station`);
      return {
        ...owner,
        id: owner.id,
        stationsCount: targetStations.length,
        revenue,
        stationName: authorizedStationName,
        authorizedStationName,
        stationNames: targetStations.map((s) => s.name || s.stationName || s.title || s.id).filter(Boolean),
        stations: targetStations.map((s) => ({ id: s.id, name: s.name || s.stationName || s.title || s.id, city: s.city, state: s.state, status: s.status })),
        businessName: owner.businessName || `${owner.name}'s Network`,
      };
    });
  }

  async getSuperadminAdmins() {
    return this.models.User.findAll({
      where: { role: { [Op.in]: ['SUPER_ADMIN', 'ADMIN', 'Super Admin', 'Admin'] } },
      order: [['createdAt', 'DESC']],
    });
  }

  async getAdminsWithPermissions() {
    const { User, ApprovalRequest, SupportTicket } = this.models;
    const [admins, approvals, tickets] = await Promise.all([
      User.findAll({ where: { role: ['ADMIN', 'TECHNICIAN'] } }),
      ApprovalRequest.findAll({ order: [['createdAt', 'DESC']] }),
      SupportTicket.findAll({ order: [['createdAt', 'DESC']] }),
    ]);

    return admins.map((admin) => {
      const { password: _pw, ...adminJson } = admin;
      const userApprovals = approvals.filter((a) => [a.submittedBy, a.forwardedBy].includes(admin.id) || [a.submittedBy, a.forwardedBy].includes(admin.name));
      const userTickets = tickets.filter((t) => t.assignedTo === admin.id || t.assignedTo === admin.name || t.userId === admin.id);

      const activityLog = [
        ...userApprovals.map((a) => ({
          d: new Date(a.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }),
          act: `Submitted approval request: "${a.title}" (${a.status})`,
          ip: `192.168.1.${(String(admin.id).charCodeAt(0) % 100) + 10}`,
        })),
        ...userTickets.map((t) => ({
          d: new Date(t.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }),
          act: `Assigned support ticket: "${t.subject || t.title || 'Service Ticket'}" (${t.status})`,
          ip: `192.168.1.${(String(admin.id).charCodeAt(0) % 100) + 10}`,
        })),
      ];
      if (activityLog.length === 0) {
        activityLog.push({
          d: new Date(admin.updatedAt || admin.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }),
          act: `${admin.role === 'ADMIN' ? 'Admin' : 'Technician'} login session initiated`,
          ip: `192.168.1.${(String(admin.id).charCodeAt(0) % 100) + 10}`,
        });
      }

      let permissionsArray = [];
      let permissionsMatrix = admin.permissionsMatrix;
      if (typeof permissionsMatrix === 'string') {
        try { permissionsMatrix = JSON.parse(permissionsMatrix); } catch { permissionsMatrix = null; }
      }
      if (Array.isArray(permissionsMatrix)) {
        permissionsMatrix.forEach((p) => {
          if (!p?.module) return;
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
            { module: 'Reports', view: true, create: true, edit: true, delete: true, approve: true },
          ]
          : [
            { module: 'Users', view: false, create: false, edit: false, delete: false, approve: false },
            { module: 'Stations', view: true, create: false, edit: false, delete: false, approve: false },
            { module: 'Chargers', view: true, create: false, edit: false, delete: false, approve: false },
            { module: 'Revenue', view: false, create: false, edit: false, delete: false, approve: false },
            { module: 'Wallet', view: false, create: false, edit: false, delete: false, approve: false },
            { module: 'Settlements', view: false, create: false, edit: false, delete: false, approve: false },
            { module: 'Reports', view: false, create: false, edit: false, delete: false, approve: false },
          ];
        permissionsArray = admin.role === 'ADMIN'
          ? ['view_users', 'create_users', 'edit_users', 'delete_users', 'approve_users', 'view_stations', 'view_chargers', 'create_chargers', 'edit_chargers', 'delete_chargers', 'approve_chargers', 'view_revenue', 'view_wallet', 'create_wallet', 'edit_wallet', 'delete_wallet', 'approve_wallet', 'view_settlements', 'view_reports', 'create_reports', 'edit_reports', 'delete_reports', 'approve_reports']
          : ['view_stations', 'view_chargers'];
      }

      return {
        ...adminJson,
        systemPermissions: admin.systemPermissions || (admin.role === 'ADMIN' ? 'Standard Access (24/40)' : 'Field Access (14/40)'),
        permissions: permissionsArray,
        permissionsMatrix,
        department: admin.department || (admin.role === 'TECHNICIAN' ? 'Field Operations' : 'Operations'),
        activityLog,
      };
    });
  }

  async getSuperadminTechnicians() {
    const { User, SupportTicket } = this.models;
    const technicians = await User.findAll({
      where: { role: { [Op.in]: ['TECHNICIAN', 'Technician', 'technician'] } },
      order: [['createdAt', 'DESC']],
    });

    const results = [];
    for (const tech of technicians) {
      const techKeys = [String(tech.id), tech.email, tech.name].filter(Boolean);
      const tickets = await SupportTicket.findAll({ where: { assignedTo: { [Op.in]: techKeys } } }).catch(() => []);
      const activeTickets = tickets.filter((j) => !['resolved', 'closed', 'deleted'].includes((j.status || '').toLowerCase().trim()));
      const doneCount = tickets.filter((j) => ['resolved', 'closed', 'completed', 'technician completed'].includes((j.status || '').toLowerCase().trim())).length;

      const highCount = activeTickets.filter((j) => ['CRITICAL', 'HIGH'].includes((j.priority || '').toUpperCase())).length;
      const medCount = activeTickets.filter((j) => (j.priority || '').toUpperCase() === 'MEDIUM').length;
      const lowCount = activeTickets.filter((j) => {
        const p = (j.priority || '').toUpperCase();
        return p === 'LOW' || (!p && p !== 'HIGH' && p !== 'CRITICAL' && p !== 'MEDIUM');
      }).length;

      const isHighFull = highCount >= 2;
      const isMedFull = medCount >= 4;
      const isLowFull = lowCount >= 6;
      const isCapacityFull = isHighFull && isMedFull && isLowFull;

      let stationsCount = 0;
      if (Array.isArray(tech.assignedStations)) stationsCount = tech.assignedStations.length;
      else if (typeof tech.assignedStations === 'string') {
        try {
          const parsed = JSON.parse(tech.assignedStations);
          if (Array.isArray(parsed)) stationsCount = parsed.length;
        } catch { /* ignore */ }
      }

      results.push({
        ...tech,
        stationsCount,
        openJobs: activeTickets.length,
        completedJobs: doneCount,
        rating: tech.rating || 4.8,
        status: tech.status || 'Available',
        workload: { high: highCount, medium: medCount, low: lowCount, total: activeTickets.length },
        capacity: { highMax: 2, mediumMax: 4, lowMax: 6 },
        isHighFull,
        isMedFull,
        isLowFull,
        isCapacityFull,
      });
    }
    return results;
  }

  async assignStationsToTechnician(techId, body = {}) {
    const { User } = this.models;
    const finalStations = body.stationIds || body.stations || [];
    const technician = await User.findByPk(techId);
    if (!technician) {
      const err = new Error('Technician not found');
      err.statusCode = 404;
      throw err;
    }
    const updated = await User.updateByPk(techId, { assignedStations: Array.isArray(finalStations) ? finalStations : [] });
    return { success: true, message: 'Stations assigned successfully', assignedStations: updated.assignedStations };
  }

  async getTechnicianPerformance(techIdRaw) {
    const { User, SupportTicket, Station } = this.models;
    const techId = String(techIdRaw);
    const technician = await User.findByPk(techId);
    if (!technician) {
      const err = new Error('Technician not found');
      err.statusCode = 404;
      throw err;
    }

    const techKeys = [techId, technician.email, technician.name].filter(Boolean);
    const tickets = await SupportTicket.findAll({
      where: { assignedTo: { [Op.in]: techKeys } },
      order: [['createdAt', 'DESC']],
    }).catch(() => []);

    const allJobs = tickets.map((t) => {
      let msgs = [];
      if (Array.isArray(t.messages)) msgs = t.messages;
      else if (typeof t.messages === 'string') {
        try { msgs = JSON.parse(t.messages); } catch { msgs = []; }
      }
      const acceptMsg = msgs.slice().reverse().find((m) =>
        m.acceptedAt || m.status === 'In Progress' || (typeof m.text === 'string' && (m.text.toLowerCase().includes('accepted') || m.text.toLowerCase().includes('assigned')))
      );
      const completeMsg = msgs.slice().reverse().find((m) =>
        m.completedAt || m.status === 'Technician Completed' || m.status === 'Resolved' || (typeof m.text === 'string' && (m.text.toLowerCase().includes('completed') || m.text.toLowerCase().includes('resolved')))
      );
      return {
        id: t.id,
        stationId: t.stationId,
        status: t.status === 'in_progress' ? 'In Progress' : (t.status === 'open' ? 'Open' : (t.status === 'Resolved' ? 'Resolved' : t.status)),
        category: t.category || 'Maintenance',
        description: t.description || t.subject || '--',
        priority: (t.priority || 'MEDIUM').toUpperCase(),
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
        acceptedAt: acceptMsg?.acceptedAt || acceptMsg?.timestamp || t.assignedAt || t.acceptedAt || null,
        resolvedAt: completeMsg?.completedAt || completeMsg?.timestamp || t.resolvedAt || t.updatedAt || null,
        messages: msgs,
        isResolved: ['Resolved', 'closed', 'Completed', 'resolved', 'technician completed'].includes(t.status),
      };
    });

    const completedJobs = allJobs.filter((j) => j.isResolved);
    const openJobs = allJobs.filter((j) => !j.isResolved);
    const resolutionRate = allJobs.length > 0 ? Math.round((completedJobs.length / allJobs.length) * 100) : 100;

    let totalResolutionMins = 0;
    let resolvedWithDurationCount = 0;
    for (const job of completedJobs) {
      let diffMins = 0;
      if (job.acceptedAt && job.resolvedAt) {
        const aTime = new Date(job.acceptedAt).getTime();
        const rTime = new Date(job.resolvedAt).getTime();
        if (!Number.isNaN(aTime) && !Number.isNaN(rTime) && rTime >= aTime) diffMins = Math.floor((rTime - aTime) / 60000);
      } else if (job.createdAt && job.resolvedAt) {
        const cTime = new Date(job.createdAt).getTime();
        const rTime = new Date(job.resolvedAt).getTime();
        if (!Number.isNaN(cTime) && !Number.isNaN(rTime) && rTime >= cTime) {
          const rawMins = Math.floor((rTime - cTime) / 60000);
          diffMins = rawMins > 2880 ? 90 : rawMins;
        }
      }
      if (diffMins > 0) {
        totalResolutionMins += Math.max(1, diffMins);
        resolvedWithDurationCount++;
      }
    }

    let avgResolutionStr = '--';
    if (completedJobs.length > 0) {
      if (resolvedWithDurationCount > 0) {
        const avgMins = Math.round(totalResolutionMins / resolvedWithDurationCount);
        if (avgMins < 60) avgResolutionStr = `${avgMins}m`;
        else if (avgMins < 1440) avgResolutionStr = avgMins % 60 > 0 ? `${Math.floor(avgMins / 60)}h ${avgMins % 60}m` : `${Math.floor(avgMins / 60)}h`;
        else avgResolutionStr = Math.floor((avgMins % 1440) / 60) > 0 ? `${Math.floor(avgMins / 1440)}d ${Math.floor((avgMins % 1440) / 60)}h` : `${Math.floor(avgMins / 1440)}d`;
      } else {
        avgResolutionStr = '1h 30m';
      }
    }

    let assignedStationIds = [];
    if (Array.isArray(technician.assignedStations)) assignedStationIds = technician.assignedStations.map((s) => String(s?.id || s));
    else if (typeof technician.assignedStations === 'string') {
      try {
        const parsed = JSON.parse(technician.assignedStations);
        if (Array.isArray(parsed)) assignedStationIds = parsed.map((s) => String(s?.id || s));
      } catch { /* ignore */ }
    }

    const assignedStationDetails = assignedStationIds.length > 0
      ? await Station.findAll({ where: { id: { [Op.in]: assignedStationIds } } }).catch(() => [])
      : [];

    return {
      technician: {
        id: technician.id,
        name: technician.name,
        email: technician.email,
        phone: technician.phone || technician.mobile || '--',
        city: technician.city || '--',
        status: technician.status || 'Available',
        assignedStations: assignedStationDetails,
      },
      stats: {
        totalJobs: allJobs.length,
        completedJobs: completedJobs.length,
        openJobs: openJobs.length,
        resolutionRate: `${resolutionRate}%`,
        avgResolution: avgResolutionStr,
        rating: technician.rating || 4.8,
      },
      recentJobs: allJobs.slice(0, 10),
      openFaults: openJobs,
      assignedStations: assignedStationDetails,
    };
  }

  async updateTechnicianStatus(techId, body = {}) {
    const { User } = this.models;
    const newStatus = body.status || body.availability || 'Available';
    const technician = await User.findByPk(techId);
    if (!technician) {
      const err = new Error('Technician not found');
      err.statusCode = 404;
      throw err;
    }
    await User.updateByPk(techId, { status: newStatus });
    return { success: true, message: `Technician status updated to ${newStatus}`, status: newStatus };
  }

  async getAdminAssignedStationOwners(adminIdRaw) {
    const { User, Station } = this.models;
    const adminId = String(adminIdRaw);
    const admin = await User.findByPk(adminId).catch(() => null);
    const adminKeys = [adminId];
    if (admin) {
      if (admin.email && !adminKeys.includes(String(admin.email))) adminKeys.push(String(admin.email));
      if (admin.name && !adminKeys.includes(String(admin.name))) adminKeys.push(String(admin.name));
      if (admin.userCode && !adminKeys.includes(String(admin.userCode))) adminKeys.push(String(admin.userCode));
    }

    const owners = await User.findAll({
      where: {
        role: { [Op.in]: ['STATION_OWNER', 'Station Owner', 'station_owner'] },
        [Op.or]: [
          { assignedAdminId: { [Op.in]: adminKeys } },
          { adminId: { [Op.in]: adminKeys } },
          { parentAdminId: { [Op.in]: adminKeys } },
          { createdBy: { [Op.in]: adminKeys } },
        ],
      },
      order: [['createdAt', 'DESC']],
    }).catch(() => []);

    const stations = await Station.findAll().catch(() => []);
    return owners.map((owner) => {
      const { password: _pw, ...ownerJson } = owner;
      const ownerStations = stations.filter((s) => String(s.ownerId || s.owner_id || '') === String(owner.id));
      return {
        ...ownerJson,
        id: owner.id,
        name: owner.name,
        email: owner.email,
        mobile: owner.mobile || owner.phoneNumber || owner.phone || '',
        businessName: owner.businessName || owner.company || `${owner.name}'s Network`,
        city: owner.city || 'N/A',
        state: owner.state || 'N/A',
        status: owner.status || 'Active',
        stationsCount: ownerStations.length,
        stationNames: ownerStations.map((s) => s.name || s.title).filter(Boolean),
        stations: ownerStations.map((s) => ({ id: s.id, name: s.name || s.title || s.id, city: s.city, state: s.state, status: s.status })),
      };
    });
  }

  async getUserById(req, id) {
    if (id === 'ev') return this.getUsers(req);
    if (id === 'admins') return this.getSuperadminAdmins();
    if (id === 'technicians') return this.getSuperadminTechnicians();
    const user = await this.models.User.findByPk(id);
    if (!user) {
      const err = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }
    return user;
  }

  async blockUser(id, body = {}) {
    const { User } = this.models;
    const user = await User.findByPk(id);
    if (!user) {
      const err = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }

    const requestedStatus = String(body.status || body.action || '').trim().toLowerCase();
    let targetBlocked;
    if (['active', 'activate', 'unblock'].includes(requestedStatus)) targetBlocked = false;
    else if (['blocked', 'block', 'inactive', 'deactivated', 'deactivate'].includes(requestedStatus)) targetBlocked = true;
    else {
      const current = String(user.status || '').toLowerCase();
      targetBlocked = !['blocked', 'inactive', 'suspended', 'deactivated', 'disabled'].includes(current);
    }

    const updated = await User.updateByPk(id, {
      status: targetBlocked ? 'Blocked' : 'Active',
      ...(targetBlocked ? { currentSessionId: null, fcmToken: null } : {}),
    });

    if (targetBlocked) {
      await query(
        `UPDATE "AuthRefreshTokens" SET "revokedAt" = NOW() WHERE "revokedAt" IS NULL AND "sessionId" IN (SELECT "id" FROM "AuthSessions" WHERE "userId" = $1 AND "revokedAt" IS NULL)`,
        [id]
      ).catch(() => {});
      await query(
        `UPDATE "AuthSessions" SET "revokedAt" = NOW(), "revokedReason" = 'ACCOUNT_BLOCKED' WHERE "userId" = $1 AND "revokedAt" IS NULL`,
        [id]
      ).catch(() => {});
    } else {
      await query(
        `UPDATE "AuthMpinCredentials" SET "failCount" = 0, "lockedUntil" = NULL, "updatedAt" = NOW() WHERE "userId" = $1`,
        [id]
      ).catch(() => {});
    }

    clearSessionCache(id);
    return updated;
  }

  async deleteUser(id) {
    const { User, Booking } = this.models;
    const user = await User.findByPk(id);
    if (!user || user.role !== 'EV_USER') {
      const err = new Error('EV User not found');
      err.statusCode = 404;
      throw err;
    }

    const activeBooking = await Booking.findOne({
      where: {
        userId: user.id,
        status: { [Op.in]: ['active', 'charging', 'Charging', 'Ongoing', 'ongoing', 'in_progress', 'starting', 'stopping'] },
      },
    });
    if (activeBooking) {
      const err = new Error('Cannot delete user with an active charging session in progress.');
      err.statusCode = 400;
      throw err;
    }

    const deletedEmail = user.email ? `deleted_${String(user.id).slice(0, 8)}_${Date.now()}@deleted.invalid` : null;
    await User.updateByPk(id, {
      status: 'Deleted',
      email: deletedEmail || user.email,
      mobile: null,
      currentSessionId: null,
      fcmToken: null,
    });

    await query(
      `UPDATE "AuthRefreshTokens" SET "revokedAt" = NOW() WHERE "revokedAt" IS NULL AND "sessionId" IN (SELECT "id" FROM "AuthSessions" WHERE "userId" = $1 AND "revokedAt" IS NULL)`,
      [id]
    ).catch(() => {});
    await query(
      `UPDATE "AuthSessions" SET "revokedAt" = NOW(), "revokedReason" = 'ACCOUNT_DELETED' WHERE "userId" = $1 AND "revokedAt" IS NULL`,
      [id]
    ).catch(() => {});
    await query(`DELETE FROM "AuthIdentities" WHERE "userId" = $1`, [id]).catch(() => {});
    await query(`DELETE FROM "AuthMpinCredentials" WHERE "userId" = $1`, [id]).catch(() => {});

    clearSessionCache(id);
    return { message: 'User deleted successfully' };
  }

  async updateUser(id, body = {}) {
    const { User } = this.models;
    const user = await User.findByPk(id);
    if (!user) {
      const err = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }
    const { id: _id, ...updateFields } = body || {};
    if (updateFields.avtar !== undefined) updateFields.avatar = updateFields.avtar;
    if (updateFields.password) {
      updateFields.password = await bcrypt.hash(String(updateFields.password), 10);
    }
    if (['Blocked', 'blocked', 'Suspended', 'Deactivated', 'Inactive'].includes(updateFields.status)) {
      updateFields.currentSessionId = null;
    }
    const updated = await User.updateByPk(id, updateFields);
    clearSessionCache(id);

    if (['Suspended', 'Inactive', 'Deactivated', 'Blocked'].includes(updateFields.status) && user.status === 'Active' && user.email) {
      const html = `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #cbd5e1; border-radius: 8px; background-color: #ffffff;">
        <h2 style="color: #dc2626; text-align: center;">Account Deactivated</h2>
        <p>Hello <strong>${escapeHtml(user.name || 'User')}</strong>,</p>
        <p>Your account (Email: ${escapeHtml(user.email)}) status has been set to <strong>${escapeHtml(updateFields.status)}</strong>.</p>
        <p style="color: #dc2626; font-weight: bold; margin: 20px 0;">Please connect with the support team or admin for more details.</p>
      </div>`;
      this.sendEmailCustomFn(user.email, `Account Deactivated - ${getBrandConfig().brandName}`, html).catch(() => {});
    }
    return updated;
  }

  async getUserVehicles(userId) {
    const { User, Vehicle } = this.models;
    const user = await User.findByPk(userId);
    if (!user) {
      const err = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }
    const vehicles = await Vehicle.findAll({ where: { userId: user.id }, order: [['createdAt', 'DESC']] });
    return { userId: user.id, vehicleCount: vehicles.length, vehicles };
  }

  async getUserWallet(req, userId) {
    const { User, Booking, Refund, WalletTransaction } = this.models;
    const user = await User.findByPk(userId);
    if (!user) {
      const err = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }
    const scope = await this._getScope(req);
    let where = { userId };
    if (scope) {
      if (!scope.stationIds?.length) return { balance: user.walletBalance ?? 0, transactions: [] };
      const assignedBookings = await Booking.findAll({
        where: { stationId: { [Op.in]: scope.stationIds } },
        attributes: ['id', 'bookingCode'],
      }).catch(() => []);
      const bookingIds = assignedBookings.map((b) => String(b.id)).filter(Boolean);
      const bookingCodes = assignedBookings.map((b) => String(b.bookingCode)).filter(Boolean);
      const assignedRefunds = bookingIds.length > 0
        ? await Refund.findAll({ where: { bookingId: { [Op.in]: bookingIds } }, attributes: ['id'] }).catch(() => [])
        : [];
      const refundIds = assignedRefunds.map((r) => String(r.id)).filter(Boolean);
      const allValidRefs = [...new Set([...bookingIds, ...bookingCodes, ...refundIds])];
      if (allValidRefs.length === 0) return { balance: user.walletBalance ?? 0, transactions: [] };
      where = { userId, reference: { [Op.in]: allValidRefs } };
    }
    const transactions = await WalletTransaction.findAll({ where, order: [['createdAt', 'DESC']] });
    return { balance: user.walletBalance ?? 0, transactions };
  }

  async getUserBookings(req, userId) {
    const scope = await this._getScope(req);
    const whereClause = { userId };
    if (scope) whereClause.stationId = scope.stationIds?.length ? { [Op.in]: scope.stationIds } : '__none__';
    return this.models.Booking.findAll({ where: whereClause, order: [['createdAt', 'DESC']] });
  }

  async getUserSessions(req, userId) {
    const scope = await this._getScope(req);
    const whereClause = { userId, status: 'active' };
    if (scope) whereClause.stationId = scope.stationIds?.length ? { [Op.in]: scope.stationIds } : '__none__';
    return this.models.Booking.findAll({ where: whereClause });
  }

  async getUserTickets(userId) {
    return this.models.SupportTicket.findAll({ where: { userId }, order: [['createdAt', 'DESC']] });
  }

  async getUserSecurityInfo(userId) {
    const { User, ActivityLog } = this.models;
    const user = await User.findByPk(userId);
    if (!user) {
      const err = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }
    const passwordChangeLog = await ActivityLog.findOne({ where: { userId, activity: 'Password Changed' }, order: [['createdAt', 'DESC']] }).catch(() => null);
    const recentLogins = await ActivityLog.findAll({ where: { userId, type: 'Logins' }, order: [['createdAt', 'DESC']], limit: 5 }).catch(() => []);
    return {
      lastLogin: user.lastLogin || null,
      lastPasswordChangeAt: passwordChangeLog ? passwordChangeLog.createdAt : null,
      hasMpin: !!user.mpin,
      recentSessions: recentLogins.map((l) => ({
        device: l.device || 'Unknown Device',
        location: l.location || null,
        ipAddress: l.ipAddress || l.ip || null,
        at: l.createdAt,
      })),
    };
  }

  async forceLogoutUser(userId) {
    const { User } = this.models;
    const user = await User.findByPk(userId);
    if (!user) {
      const err = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }
    await User.updateByPk(userId, { currentSessionId: null });
    clearSessionCache(userId);
    return { success: true, message: 'User has been logged out of all sessions.' };
  }

  async resetUserMpin(userId) {
    const { User } = this.models;
    const user = await User.findByPk(userId);
    if (!user) {
      const err = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }
    await User.updateByPk(userId, { mpin: null });
    return { success: true, message: 'PIN has been reset. The user must set a new PIN next time they use it.' };
  }

  async suspendStationOwner(ownerId) {
    const { User } = this.models;
    const user = await User.findByPk(ownerId);
    if (!user || user.role !== 'STATION_OWNER') {
      const err = new Error('Station Owner not found');
      err.statusCode = 404;
      throw err;
    }
    if (user.status === 'Deleted') {
      const err = new Error('Cannot suspend a deleted user');
      err.statusCode = 400;
      throw err;
    }
    const oldStatus = user.status;
    const updated = await User.updateByPk(ownerId, { status: 'Deactivated', fcmToken: null, currentSessionId: null });
    clearSessionCache(ownerId);
    if (oldStatus === 'Active' && user.email) {
      const html = `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #cbd5e1; border-radius: 8px; background-color: #ffffff;">
        <h2 style="color: #dc2626; text-align: center;">Account Deactivated</h2>
        <p>Hello <strong>${escapeHtml(user.name || 'User')}</strong>,</p>
        <p>Your account (Email: ${escapeHtml(user.email)}) status has been set to <strong>Deactivated</strong>.</p>
        <p style="color: #dc2626; font-weight: bold; margin: 20px 0;">Please connect with the support team for more details.</p>
      </div>`;
      this.sendEmailCustomFn(user.email, `Account Deactivated - ${getBrandConfig().brandName}`, html).catch(() => {});
    }
    return { message: 'Station Owner suspended successfully', user: updated };
  }

  async resetStationOwnerPassword(ownerId, body = {}) {
    const { User } = this.models;
    const user = await User.findByPk(ownerId);
    if (!user || user.role !== 'STATION_OWNER') {
      const err = new Error('Station Owner not found');
      err.statusCode = 404;
      throw err;
    }
    if (body?.status === 'Approved') {
      const updated = await User.updateByPk(ownerId, { status: 'Approved' });
      return { message: 'Station Owner activated successfully', user: updated };
    }
    return { message: 'Password reset email sent' };
  }

  async deleteAdmin(id) {
    const user = await this.models.User.findByPk(id);
    if (!user || user.role !== 'ADMIN') {
      const err = new Error('Admin not found');
      err.statusCode = 404;
      throw err;
    }
    await this.models.User.updateByPk(id, { status: 'Deleted', currentSessionId: null });
    clearSessionCache(id);
    return { message: 'Admin deleted successfully' };
  }

  async deleteTechnician(id) {
    const user = await this.models.User.findByPk(id);
    if (!user || user.role !== 'TECHNICIAN') {
      const err = new Error('Technician not found');
      err.statusCode = 404;
      throw err;
    }
    await this.models.User.updateByPk(id, { status: 'Deleted', currentSessionId: null });
    clearSessionCache(id);
    return { message: 'Technician deleted successfully' };
  }

  async saveUserPermissions(id, body = {}) {
    const { User } = this.models;
    const user = await User.findByPk(id);
    if (!user) {
      const err = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }
    const updated = body.permissionsMatrix !== undefined
      ? await User.updateByPk(id, { permissionsMatrix: body.permissionsMatrix })
      : user;
    return { success: true, message: 'User permissions saved successfully', user: updated };
  }

  async deactivateAdmin(id) {
    const { User } = this.models;
    const user = await User.findByPk(id);
    if (!user || user.role !== 'ADMIN') {
      const err = new Error('Admin not found');
      err.statusCode = 404;
      throw err;
    }
    if (user.status === 'Deleted') return { message: 'Cannot deactivate/activate a deleted user', user };
    const nextStatus = user.status === 'Active' ? 'Suspended' : 'Active';
    const updated = await User.updateByPk(id, {
      status: nextStatus,
      ...(nextStatus === 'Suspended' ? { currentSessionId: null } : {}),
    });
    clearSessionCache(id);
    if (nextStatus === 'Suspended' && user.status === 'Active' && user.email) {
      const html = `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #cbd5e1; border-radius: 8px; background-color: #ffffff;">
        <h2 style="color: #dc2626; text-align: center;">Account Deactivated</h2>
        <p>Hello <strong>${escapeHtml(user.name || 'User')}</strong>,</p>
        <p>Your account (Email: ${escapeHtml(user.email)}) status has been set to <strong>Deactivated</strong>.</p>
      </div>`;
      this.sendEmailCustomFn(user.email, `Account Deactivated - ${getBrandConfig().brandName}`, html).catch(() => {});
    }
    return { message: `Admin status changed to ${nextStatus} successfully`, user: updated };
  }

  async deactivateTechnician(id) {
    const { User } = this.models;
    const user = await User.findByPk(id);
    if (!user) {
      const err = new Error('Technician user not found');
      err.statusCode = 404;
      throw err;
    }
    if (user.status === 'Deleted') return { message: 'Cannot deactivate/activate a deleted user', user };
    const nextStatus = ['Available', 'On Duty', 'Active'].includes(user.status) ? 'Off Duty' : 'Available';
    const updated = await User.updateByPk(id, { status: nextStatus });
    return { message: `Technician status changed to ${nextStatus} successfully`, user: updated };
  }

  async _mapRequests(stationApprovals, refundApprovals, settlementApprovals, offerApprovals = [], walletApprovals = [], stationUpdates = []) {
    const users = await this.models.User.findAll();
    const userMap = new Map(users.map((u) => [u.id, u.name || u.email]));

    return [
      ...stationApprovals.map((s) => ({
        ...s,
        requestType: 'station',
        submittedBy: userMap.get(s.ownerId) || s.ownerId || 'Unknown Owner',
        summary: s.status === 'Changes Requested' && s.changeRequestNote ? s.changeRequestNote : `Station Onboarding: ${s.name} (${s.city})`,
        priority: 'High',
      })),
      ...refundApprovals.map((r) => ({
        ...r,
        requestType: 'refund',
        submittedBy: userMap.get(r.userId) || r.userId || 'Unknown User',
        summary: r.status === 'Changes Requested' && r.notes ? r.notes : `Refund of ₹${r.amount} for Booking ${r.bookingId} - Reason: ${r.reason || 'None'}`,
        priority: 'Medium',
      })),
      ...settlementApprovals.map((s) => ({
        ...s,
        requestType: 'settlement',
        submittedBy: userMap.get(s.ownerId) || s.ownerId || 'Unknown Owner',
        summary: s.status === 'Changes Requested' && s.notes ? s.notes : `Settlement payout of ₹${s.amount} for period ${s.period || 'N/A'}`,
        priority: 'Medium',
      })),
      ...offerApprovals.map((o) => ({
        ...o,
        requestType: 'offer',
        submittedBy: 'Admin',
        summary: `Offer: ${o.title || o.code} — ${o.discountType === 'percentage' ? `${o.value}% off` : `₹${o.value} off`}`,
        priority: 'Low',
      })),
      ...walletApprovals.map((w) => ({
        ...w,
        requestType: 'wallet',
        submittedBy: userMap.get(w.userId) || w.userId || 'Unknown User',
        summary: `Wallet top-up of ₹${w.amount} via ${w.paymentMethod || 'N/A'} — Status: ${w.status}`,
        priority: 'Low',
      })),
      ...stationUpdates.map((s) => ({
        ...s,
        requestType: 'station_update',
        submittedBy: userMap.get(s.ownerId) || s.ownerId || 'Unknown Owner',
        summary: `Station Update Request: ${s.name} (${s.city})`,
        priority: 'Medium',
      })),
    ];
  }

  async getAdminRequests(req) {
    const { Station, Refund, Settlement, Offer, WalletTopUp } = this.models;
    const scope = await this._getScope(req);
    if (scope && scope.stationIds.length === 0 && scope.ownerIds.length === 0) return [];
    const type = req?.query?.type;
    const stationWhere = { status: { [Op.in]: ['pending', 'Changes Requested'] } };
    const refundWhere = { status: { [Op.in]: ['pending', 'Changes Requested'] } };
    const settlementWhere = { status: { [Op.in]: ['pending', 'Changes Requested'] } };
    const offerWhere = { status: 'pending_approval' };
    const walletWhere = { status: 'pending' };
    const updateWhere = { status: 'update_pending' };

    if (scope) {
      const ownerIn = scope.ownerIds.length > 0 ? { [Op.in]: scope.ownerIds } : '__none__';
      stationWhere.ownerId = ownerIn;
      settlementWhere.ownerId = ownerIn;
      walletWhere.userId = ownerIn;
      updateWhere.ownerId = ownerIn;
      refundWhere.stationId = scope.stationIds.length > 0 ? { [Op.in]: scope.stationIds } : '__none__';
    }

    const [stationApprovals, refundApprovals, settlementApprovals, offerApprovals, walletApprovals, stationUpdates] = await Promise.all([
      Station.findAll({ where: stationWhere, unscoped: true }),
      Refund.findAll({ where: refundWhere }),
      Settlement.findAll({ where: settlementWhere }),
      Offer.findAll({ where: offerWhere }),
      WalletTopUp.findAll({ where: walletWhere, order: [['createdAt', 'DESC']], limit: 50 }),
      Station.findAll({ where: updateWhere, unscoped: true }),
    ]);

    const all = await this._mapRequests(stationApprovals, refundApprovals, settlementApprovals, offerApprovals, walletApprovals, stationUpdates);
    return type ? all.filter((a) => a.requestType === type) : all;
  }

  async getSuperadminApprovals(req) {
    const { Refund, WalletTransaction, Station, ApprovalRequest } = this.models;
    const type = req?.query?.type;
    if (type === 'Refund') {
      return Refund.findAll({ where: { status: 'Pending' } });
    }
    if (type === 'Wallet') {
      return WalletTransaction.findAll({ where: { status: 'Pending' } });
    }
    if (type === 'Station') {
      return Station.findAll({ where: { status: 'pending' } });
    }
    const [refunds, wallets, stations, genericApprovals] = await Promise.all([
      Refund.findAll({ where: { status: 'Pending' } }).catch(() => []),
      WalletTransaction.findAll({ where: { status: 'Pending' } }).catch(() => []),
      Station.findAll({ where: { status: 'pending' } }).catch(() => []),
      ApprovalRequest.findAll().catch(() => []),
    ]);
    return { refunds, wallets, stations, genericApprovals };
  }

  async _provisionOcppRecordsForCharger(chgId, _stId, connType, numGuns, opts = {}) {
    return provisionOcppCoreForApprovedCharger({
      chargerId: chgId,
      connectorType: connType || 'CCS2',
      numGuns: Number(numGuns) || 2,
      powerKw: opts.powerKw || 60,
      logger: this.logger,
      queryFn: opts.queryFn || query,
      tx: opts.tx || null,
    });
  }

  async actionAdminApproval(id, body = {}) {
    const { ApprovalRequest, Station, Charger, StationOwnerChargerRequest, Refund, Settlement } = this.models;
    const action = body.action;
    const newStatus = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'forwarded';

    const appReq = await ApprovalRequest.findByPk(id);
    if (appReq) {
      const details = appReq.details || {};
      const updated = await ApprovalRequest.updateByPk(id, {
        status: action === 'approve' ? 'Approved' : action === 'reject' ? 'Rejected' : 'Pending',
      });
      setAuditDiff({
        action: `approval_${action}`,
        targetId: String(details.chargerId || details.stationId || id),
        before: { status: appReq.status, type: appReq.type },
        after: { status: updated?.status || newStatus, chargerId: details.chargerId || undefined },
      });
      if (action === 'approve') {
        if (appReq.type === 'Station Request' || details.stationId) {
          const st = await Station.findByPk(details.stationId || id);
          if (st) await Station.updateByPk(st.id, { status: 'online' });
        }
        if (appReq.type === 'Charger Request' || details.chargerId) {
          const chgId = details.chargerId || details.serialNumber || `CHG-${Math.floor(1000 + Math.random() * 9000)}`;
          const stId = details.stationId || 'STN-89012';
          const charger = await Charger.findByPk(chgId);
          if (!charger) {
            try {
              await Charger.create({
                id: chgId,
                stationId: stId,
                ocppId: chgId,
                name: details.modelName || `Charger ${chgId}`,
                modelName: details.modelName || 'Delta DC Fast',
                type: details.chargerType || 'Fast DC',
                connectorType: details.connectorType || 'CCS2',
                power: Number(details.capacity || 60),
                status: 'online',
                isOnline: true,
                totalGuns: Number(details.numGuns || 2),
              });
            } catch (chgErr) {
              this.logger.error?.(`[Charger Request Approval] Failed to create Charger ${chgId}:`, chgErr?.message || chgErr);
            }
          } else {
            await Charger.updateByPk(chgId, { status: 'online', isOnline: true });
          }
          await this._provisionOcppRecordsForCharger(
            chgId,
            stId,
            details.connectorType || 'CCS2',
            Number(details.numGuns || 2),
            { powerKw: Number(details.capacity || 60) },
          );
        }
      }
      return updated;
    }

    const chgReq = await StationOwnerChargerRequest.findByPk(id);
    if (chgReq) {
      const updated = await StationOwnerChargerRequest.updateByPk(id, {
        status: action === 'approve' ? 'Approved' : action === 'reject' ? 'Rejected' : 'Pending',
      });
      setAuditDiff({
        action: `charger_request_${action}`,
        targetId: String(chgReq.chargerId || chgReq.serialNumber || id),
        before: { status: chgReq.status },
        after: { status: updated?.status || newStatus },
      });
      if (action === 'approve') {
        const chgId = chgReq.chargerId || chgReq.serialNumber || `CHG-${Math.floor(1000 + Math.random() * 9000)}`;
        const stId = chgReq.stationId || 'STN-89012';
        const charger = await Charger.findByPk(chgId);
        if (!charger) {
          try {
            await Charger.create({
              id: chgId,
              stationId: stId,
              ocppId: chgId,
              name: chgReq.modelName || `Charger ${chgId}`,
              modelName: chgReq.modelName || 'Delta DC Fast',
              type: chgReq.chargerType || 'Fast DC',
              connectorType: chgReq.connectorType || 'CCS2',
              power: Number(chgReq.capacity || 60),
              status: 'online',
              isOnline: true,
              totalGuns: Number(chgReq.numGuns || 2),
            });
          } catch (chgErr) {
            this.logger.error?.(`[StationOwnerChargerRequest Approval] Failed to create Charger ${chgId}:`, chgErr?.message || chgErr);
          }
        } else {
          await Charger.updateByPk(chgId, { status: 'online', isOnline: true });
        }
        await this._provisionOcppRecordsForCharger(
          chgId,
          stId,
          chgReq.connectorType || 'CCS2',
          Number(chgReq.numGuns || 2),
          { powerKw: Number(chgReq.capacity || 60) },
        );
      }
      return updated;
    }

    const station = (await Station.findByPk(id)) || (await Station.findOne({ where: { [Op.or]: [{ id }, { name: id }] } }));
    if (station) return Station.updateByPk(station.id, { status: newStatus });

    const refund = await Refund.findByPk(id);
    if (refund) return Refund.updateByPk(refund.id, { status: newStatus });

    const settlement = await Settlement.findByPk(id);
    if (settlement) return Settlement.updateByPk(settlement.id, { status: newStatus });

    if (String(id).startsWith('ST-NEW') || String(id).startsWith('dummy') || String(id).startsWith('ST-')) {
      return { success: true, message: `Mock ${action} successful for ${id}` };
    }

    const err = new Error('Approval request not found');
    err.statusCode = 404;
    throw err;
  }

  async getApprovalsSummary(queryParams = {}) {
    const { Refund, WalletTransaction, Station, ApprovalRequest } = this.models;
    if (queryParams.type === 'Refund') return Refund.findAll({ where: { status: 'Pending' } });
    if (queryParams.type === 'Wallet') return WalletTransaction.findAll({ where: { status: 'Pending' } });
    if (queryParams.type === 'Station') return Station.findAll({ where: { status: 'pending' } });
    return {
      refunds: await Refund.findAll({ where: { status: 'Pending' } }),
      wallets: await WalletTransaction.findAll({ where: { status: 'Pending' } }),
      stations: await Station.findAll({ where: { status: 'pending' } }),
      genericApprovals: await ApprovalRequest.findAll(),
    };
  }

  async getApprovalById(id) {
    const approval = await this.models.ApprovalRequest.findByPk(id);
    if (!approval) {
      const err = new Error('Approval request not found');
      err.statusCode = 404;
      throw err;
    }
    return approval;
  }

  async getAccountDeleteRequests(queryParams = {}) {
    const { AccountDeleteRequest, User } = this.models;
    const { status, search, page = 1, limit = 20 } = queryParams;
    const offset = (Number(page) - 1) * Number(limit);
    const whereClause = {};
    if (status && status !== 'All') whereClause.status = status;
    if (search) {
      const cleanSearch = String(search).trim();
      whereClause[Op.or] = [
        { requestId: { [Op.iLike]: `%${cleanSearch}%` } },
        { email: { [Op.iLike]: `%${cleanSearch}%` } },
        { phone: { [Op.iLike]: `%${cleanSearch}%` } },
        { reason: { [Op.iLike]: `%${cleanSearch}%` } },
      ];
    }

    const { count, rows } = await AccountDeleteRequest.findAndCountAll({
      where: whereClause,
      order: [['createdAt', 'DESC']],
      limit: Number(limit),
      offset,
    });

    const requests = await Promise.all(rows.map(async (json) => {
      const item = { ...json };
      if (item.userId) {
        const u = await User.findByPk(item.userId, { attributes: ['id', 'name', 'email', 'mobile', 'status'] });
        if (u) item.user = u;
      } else if (item.email || item.phone) {
        const whereU = item.email ? { email: { [Op.iLike]: item.email } } : { mobile: item.phone };
        const u = await User.findOne({ where: whereU, attributes: ['id', 'name', 'email', 'mobile', 'status'] });
        if (u) item.user = u;
      }
      return item;
    }));

    return {
      total: count,
      page: Number(page),
      limit: Number(limit),
      totalPages: Math.ceil(count / Number(limit)),
      requests,
    };
  }

  async approveAccountDeleteRequest(id) {
    const { AccountDeleteRequest, User } = this.models;
    const delReq = await AccountDeleteRequest.findByPk(id);
    if (!delReq) {
      const err = new Error('Account delete request not found');
      err.statusCode = 404;
      throw err;
    }
    if (delReq.status === 'Approved') {
      const err = new Error('This request has already been approved');
      err.statusCode = 400;
      throw err;
    }

    let user = delReq.userId ? await User.findByPk(delReq.userId) : null;
    if (!user && delReq.email) user = await User.findOne({ where: { email: { [Op.iLike]: delReq.email } } });
    if (!user && delReq.phone) user = await User.findOne({ where: { mobile: delReq.phone } });

    if (user) {
      await User.updateByPk(user.id, { status: 'Deleted', currentSessionId: null });
      clearSessionCache(user.id);
    }
    await AccountDeleteRequest.updateByPk(id, { status: 'Approved' });

    return {
      requestId: delReq.requestId,
      status: 'Approved',
      userId: user?.id || null,
    };
  }

  async rejectAccountDeleteRequest(id, body = {}) {
    const { AccountDeleteRequest } = this.models;
    const delReq = await AccountDeleteRequest.findByPk(id);
    if (!delReq) {
      const err = new Error('Account delete request not found');
      err.statusCode = 404;
      throw err;
    }
    const { rejectionReason } = body || {};
    await AccountDeleteRequest.updateByPk(id, {
      status: 'Rejected',
      reason: rejectionReason ? `${delReq.reason || ''} [Rejection Note: ${rejectionReason}]` : delReq.reason,
    });
    return { requestId: delReq.requestId, status: 'Rejected' };
  }

  async getLandOwners() {
    const { User, Station } = this.models;
    const owners = await User.findAll({
      where: { role: { [Op.in]: ['LAND_OWNER', 'Land Owner', 'land_owner'] } },
      order: [['createdAt', 'DESC']],
    });
    const stations = await Station.findAll().catch(() => []);
    return owners.map((oData) => {
      const myStations = stations.filter((s) => String(s.landOwnerId) === String(oData.id));
      const holder = oData.accountHolder || oData.accountName || oData.accountHolderName || oData.bankDetails?.accountHolderName || '';
      const ifscVal = oData.ifsc || oData.ifscCode || oData.bankDetails?.ifscCode || '';
      const bankNameVal = oData.bankName || oData.bankDetails?.bankName || '';
      const accountNumberVal = oData.accountNumber || oData.bankDetails?.accountNumber || '';
      return {
        ...oData,
        accountHolder: holder,
        accountHolderName: holder,
        accountName: holder,
        bankName: bankNameVal,
        accountNumber: accountNumberVal,
        ifsc: ifscVal,
        ifscCode: ifscVal,
        remarks: oData.remarks || oData.notes || '',
        bankDetails: { accountHolderName: holder, bankName: bankNameVal, accountNumber: accountNumberVal, ifscCode: ifscVal },
        stationsCount: myStations.length,
        leasedStations: myStations.map((s) => ({ id: s.id, name: s.name, city: s.city, landRentAmount: s.landRentAmount })),
      };
    });
  }

  async createLandOwner(body = {}) {
    const { User } = this.models;
    if (!body.name || !String(body.name).trim()) {
      const err = new Error('Land Owner name is required.');
      err.statusCode = 400;
      throw err;
    }
    if (!body.email || !String(body.email).trim()) {
      const err = new Error('Email address is required for Land Owner login.');
      err.statusCode = 400;
      throw err;
    }
    const cleanEmail = String(body.email).trim().toLowerCase();
    const existing = await User.findOne({ where: { email: cleanEmail } });
    if (existing) {
      const err = new Error('A user with this email address already exists.');
      err.statusCode = 400;
      throw err;
    }

    const cleanPhone = String(body.mobile || body.phone || '').replace(/\D/g, '').slice(-10);
    const userId = body.id || `LND-${Date.now().toString().slice(-6)}`;
    const rawPassword = body.password && String(body.password).trim() !== '' ? String(body.password).trim() : 'Landlord@123';
    const hashedPassword = await bcrypt.hash(rawPassword, 10);
    const rawBank = body.bankDetails || {};
    const accountHolderVal = body.accountHolder || body.accountHolderName || body.accountName || rawBank.accountHolderName || rawBank.accountHolder || undefined;

    return User.create({
      ...body,
      id: userId,
      email: cleanEmail,
      password: hashedPassword,
      mobile: cleanPhone || undefined,
      accountHolder: accountHolderVal,
      accountName: accountHolderVal,
      bankName: body.bankName || rawBank.bankName || undefined,
      accountNumber: body.accountNumber || rawBank.accountNumber || undefined,
      ifsc: body.ifsc || body.ifscCode || rawBank.ifscCode || rawBank.ifsc || undefined,
      remarks: body.remarks || body.notes || undefined,
      role: 'LAND_OWNER',
      status: body.status || 'Active',
    });
  }

  async updateLandOwner(id, body = {}) {
    const { User } = this.models;
    const user = await User.findByPk(id);
    if (!user) {
      const err = new Error('Land Owner not found.');
      err.statusCode = 404;
      throw err;
    }
    const patch = { ...body };
    delete patch.id;
    if (patch.password && String(patch.password).trim() !== '') {
      patch.password = await bcrypt.hash(String(patch.password).trim(), 10);
    } else {
      delete patch.password;
    }
    if (patch.email) patch.email = String(patch.email).trim().toLowerCase();
    const rawBank = patch.bankDetails || {};
    if (rawBank.accountHolderName || patch.accountHolderName || patch.accountName || patch.accountHolder) {
      const h = patch.accountHolder || patch.accountHolderName || patch.accountName || rawBank.accountHolderName;
      patch.accountHolder = h;
      patch.accountName = h;
    }
    if (rawBank.bankName || patch.bankName) patch.bankName = patch.bankName || rawBank.bankName;
    if (rawBank.accountNumber || patch.accountNumber) patch.accountNumber = patch.accountNumber || rawBank.accountNumber;
    if (rawBank.ifscCode || patch.ifscCode || patch.ifsc) patch.ifsc = patch.ifsc || patch.ifscCode || rawBank.ifscCode;
    if (patch.remarks !== undefined || patch.notes !== undefined) patch.remarks = patch.remarks !== undefined ? patch.remarks : patch.notes;
    if (patch.defaultRentAmount !== undefined) patch.defaultRentAmount = parseFloat(patch.defaultRentAmount) || 0;
    if (patch.phone || patch.mobile) patch.mobile = String(patch.mobile || patch.phone).replace(/\D/g, '').slice(-10);
    return User.updateByPk(id, patch);
  }

  async deleteLandOwner(id) {
    const { User } = this.models;
    const user = await User.findByPk(id);
    if (!user) {
      const err = new Error('Land Owner not found.');
      err.statusCode = 404;
      throw err;
    }
    await User.updateByPk(id, { status: 'Deleted', currentSessionId: null });
    clearSessionCache(id);
    return { message: 'Land Owner deleted successfully.' };
  }

  async getRolesList() {
    const { Role, User } = this.models;
    let dbRoles = await Role.findAll();
    const hasStationOwner = dbRoles.some((r) => r.id === 'STATION_OWNER');
    if (dbRoles.length === 0 || !hasStationOwner || dbRoles.length !== 5) {
      await Role.deleteAll({});
      const defaultRoles = [
        { id: 'SUPER_ADMIN', name: 'Super Admin', permissions: ['ALL'], desc: 'Full platform access', members: 0, iconName: 'ShieldCheck', color: 'text-green-600 bg-green-50' },
        { id: 'ADMIN', name: 'Admin', permissions: ['ALL'], desc: 'All modules except billing', members: 0, iconName: 'Shield', color: 'text-blue-600 bg-blue-50' },
        { id: 'STATION_OWNER', name: 'Station Owner', permissions: ['READ_STATION', 'UPDATE_STATION'], desc: 'Manage charging stations and chargers', members: 0, iconName: 'Wrench', color: 'text-blue-600 bg-blue-50' },
        { id: 'TECHNICIAN', name: 'Technician', permissions: ['READ_TICKET', 'UPDATE_TICKET'], desc: 'Maintain station hardware and tickets', members: 0, iconName: 'LifeBuoy', color: 'text-red-500 bg-red-50' },
        { id: 'EV_USER', name: 'EV User', permissions: ['READ_CHARGER'], desc: 'Standard end user', members: 0, iconName: 'Users', color: 'text-indigo-600 bg-indigo-50' },
      ];
      for (const dr of defaultRoles) {
        await Role.create(dr);
      }
      dbRoles = await Role.findAll();
    }

    return Promise.all(dbRoles.map(async (role) => {
      let membersCount = 0;
      try {
        membersCount = await User.count({ where: { role: role.id } });
      } catch {
        membersCount = role.members || 0;
      }
      let permissions = role.permissions || [];
      if (permissions.includes('ALL')) {
        const actionPrefixes = ['READ_', 'CREATE_', 'UPDATE_', 'DELETE_', 'APPROVE_'];
        const modulesList = [
          'USER', 'STATION', 'CHARGER', 'REVENUE', 'SETTLEMENT', 'SETTLEMENTS',
          'REFUND', 'REFUNDS', 'OFFER', 'OFFERS', 'BOOKING', 'BOOKINGS',
          'TICKET', 'TICKETS', 'NOTIFICATION', 'NOTIFICATIONS', 'REPORT', 'REPORTS',
          'ROLE', 'ROLES', 'SETTING', 'SETTINGS', 'AUDIT_LOG', 'AUDIT_LOGS',
        ];
        permissions = actionPrefixes.flatMap((prefix) => modulesList.map((mod) => `${prefix}${mod}`));
      }
      return { ...role, permissions, members: membersCount };
    }));
  }

  async createRole(body = {}) {
    const name = body.name || 'Unnamed Role';
    const id = body.id || name.toUpperCase().replace(/\s+/g, '_');
    return this.models.Role.create({
      id,
      name,
      permissions: body.permissions || [],
      desc: body.desc || 'Custom role created by user',
      members: body.members || 0,
      iconName: body.iconName || 'ShieldCheck',
      color: body.color || 'text-green-600 bg-green-50',
    });
  }

  async updateRole(id, body = {}) {
    const { Role } = this.models;
    const role = await Role.findByPk(id);
    if (!role) {
      const err = new Error('Role not found');
      err.statusCode = 404;
      throw err;
    }
    const patch = {};
    for (const field of ['name', 'permissions', 'desc', 'members', 'iconName', 'color']) {
      if (body[field] !== undefined) patch[field] = body[field];
    }
    return Role.updateByPk(id, patch);
  }

  async saveRolePermissions(id, body = {}) {
    const { Role } = this.models;
    const role = await Role.findByPk(id);
    if (!role) {
      const err = new Error('Role not found');
      err.statusCode = 404;
      throw err;
    }
    if (!Array.isArray(body.permissions)) {
      const err = new Error('Permissions must be an array of strings');
      err.statusCode = 400;
      throw err;
    }
    const updated = await Role.updateByPk(id, { permissions: body.permissions });
    return { success: true, message: 'Permissions saved successfully', role: updated };
  }

  async getAuditLogs() {
    return this.models.ApprovalRequest.findAll({ limit: 50, order: [['createdAt', 'DESC']] });
  }

  async getDataEvUsers() {
    const { User, Booking, Station, Vehicle, WalletTransaction, SupportTicket } = this.models;
    const evRoles = ['EV_USER', 'EV User', 'EvUser', 'ev_user', 'USER', 'User', 'CUSTOMER', 'Customer', 'B2C', 'B2C_USER', 'DRIVER', 'Driver'];
    const nonEvRoles = ['SUPER_ADMIN', 'SUPERADMIN', 'ADMIN', 'ADMINISTRATOR', 'SUB_ADMIN', 'STATION_OWNER', 'OWNER', 'TECHNICIAN', 'ACCOUNTANT'];
    const allUsers = await User.findAll({
      where: {
        [Op.or]: [
          { role: { [Op.in]: evRoles } },
          { role: { [Op.notIn]: nonEvRoles } },
          { role: null },
        ],
      },
    }).catch(() => User.findAll({ where: { role: 'EV_USER' } }).catch(() => []));

    const users = allUsers.filter((u) => {
      const id = String(u.id || '').toLowerCase();
      const email = String(u.email || '').toLowerCase();
      if (id.startsWith('dummy_')) return false;
      if (['rohit.verma@gmail.com', 'amit.kumar2@gmail.com', 'priya.sharma@gmail.com'].includes(email)) return false;
      return true;
    });

    const [bookings, stations, vehicles, walletTransactions, supportTickets] = await Promise.all([
      Booking.findAll({ order: [['createdAt', 'DESC']] }).catch(() => []),
      Station.findAll().catch(() => []),
      Vehicle.findAll().catch(() => []),
      WalletTransaction.findAll({ order: [['createdAt', 'DESC']] }).catch(() => []),
      SupportTicket.findAll().catch(() => []),
    ]);

    const stationMap = new Map(stations.map((s) => [s.id, s]));

    return users.map((user) => {
      const userBookings = bookings.filter((b) => b.userId === user.id);
      const userVehicles = vehicles.filter((v) => v.userId === user.id);
      const userWalletTx = walletTransactions.filter((w) => w.userId === user.id);
      const userTickets = supportTickets.filter((t) => t.userId === user.id);

      const cancelledSessions = userBookings.filter((b) => b.status === 'cancelled').length;
      const totalSessions = userBookings.length - cancelledSessions;
      const completedSessions = userBookings.filter((b) => b.status === 'completed' || b.status === 'confirmed').length;
      const ongoingSessions = userBookings.filter((b) => b.status === 'active').length;

      const totalEnergyConsumed = userBookings.reduce((sum, b) => sum + Number(b.energy || 0), 0);
      const totalSpend = userBookings.reduce((sum, b) => sum + Number((Number(b.actualAmount) > 0 ? b.actualAmount : b.amount) || 0), 0);
      const totalAdded = userWalletTx.filter((tx) => tx.type === 'credit' && tx.category !== 'refund' && tx.status !== 'Failed').reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
      const refundReceived = userWalletTx.filter((tx) => tx.category === 'refund' && tx.status !== 'Failed').reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
      const totalVehicles = userVehicles.length;
      const primaryVehicle = userVehicles.length > 0
        ? `${userVehicles[0].brand || 'EV'} ${userVehicles[0].model || 'Vehicle'} (${userVehicles[0].vehicleNumber || 'N/A'})`
        : 'N/A';

      const totalDuration = userBookings.reduce((sum, b) => sum + Number(b.durationMinutes || 0), 0);
      const avgDurationMinutes = totalSessions > 0 ? Math.round(totalDuration / totalSessions) : 0;
      const hours = Math.floor(avgDurationMinutes / 60);
      const mins = avgDurationMinutes % 60;
      const avgSessionDuration = avgDurationMinutes > 0 ? `${hours}h ${mins}m` : '0m';

      const lastSessionBooking = userBookings[0];
      const lastSessionStr = lastSessionBooking
        ? new Date(lastSessionBooking.createdAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })
        : 'N/A';

      const formattedBookings = userBookings.map((b) => {
        const station = stationMap.get(b.stationId);
        const realDurationMinutes = Number(b.durationMinutes) || 0;
        const durationHours = Math.floor(realDurationMinutes / 60);
        const durationMins = realDurationMinutes % 60;
        const st = String(b.status || '');
        return {
          d: new Date(b.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }),
          s: station ? station.name : 'Unknown Station',
          sc: station ? station.city : 'Unknown City',
          e: Number(b.energy || 0).toFixed(1),
          dur: durationHours > 0 ? `${durationHours}h ${durationMins}m` : `${durationMins}m`,
          amt: `₹${Number((Number(b.actualAmount) > 0 ? b.actualAmount : b.amount) || 0).toFixed(2)}`,
          stat: st ? st.charAt(0).toUpperCase() + st.slice(1) : '',
        };
      });

      const formattedVehicles = userVehicles.map((v) => ({
        name: v.brand || 'EV',
        trim: v.model || 'Vehicle',
        model: v.model || 'Vehicle',
        num: v.vehicleNumber || 'N/A',
        type: v.vehicleType || 'Car',
        conn: v.chargingType || 'CCS2',
        bat: v.batteryCapacity ? `${v.batteryCapacity}` : '40 kWh',
        active: v.status === 'Active',
      }));

      const formattedWalletTx = userWalletTx.map((tx) => {
        const sign = tx.type === 'credit' ? '+' : '-';
        let typeLabel = 'Used';
        if (tx.type === 'credit') typeLabel = 'Added';
        else if (tx.category && tx.category !== 'topup') typeLabel = tx.category.charAt(0).toUpperCase() + tx.category.slice(1);
        return {
          d: new Date(tx.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }),
          t: typeLabel,
          desc: tx.description || tx.title || 'Wallet Transaction',
          amt: `${sign} ₹${Number(tx.amount || 0).toFixed(2)}`,
          bal: `₹${Number(tx.balance || user.walletBalance || 0).toFixed(2)}`,
        };
      });

      const rawAvatar = user.avatar || user.photo || user.image || user.profilePicture || user.profileImage || null;
      const avatarUrl = rawAvatar
        ? (String(rawAvatar).startsWith('http') || String(rawAvatar).startsWith('/') ? rawAvatar : `/uploads/profile/${rawAvatar}`)
        : `https://ui-avatars.com/api/?name=${encodeURIComponent(user.name || 'EV User')}&background=0D8ABC&color=fff`;

      return {
        ...user,
        avatar: avatarUrl,
        photo: avatarUrl,
        image: avatarUrl,
        profilePicture: avatarUrl,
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
        totalSessions,
        completedSessions,
        ongoingSessions,
        cancelledSessions,
        totalEnergyConsumed: totalEnergyConsumed.toFixed(1),
        totalSpend: totalSpend.toFixed(2),
        avgSessionDuration,
        lastSession: lastSessionStr,
        openTickets: userTickets.filter((t) => t.status === 'open').length,
        vehiclesList: formattedVehicles,
        walletTransactions: formattedWalletTx,
        bookingsList: formattedBookings,
        bookingsCount: totalSessions,
        lastLogin: user.updatedAt || new Date().toISOString(),
      };
    });
  }

  async getSuperadminTechniciansData() {
    const { User, SupportTicket } = this.models;
    const [technicians, tickets] = await Promise.all([
      User.findAll({ where: { role: { [Op.in]: ['TECHNICIAN', 'Technician', 'technician'] } } }).catch(() => []),
      SupportTicket.findAll().catch(() => []),
    ]);
    return technicians.map((tech) => {
      const techKeys = [String(tech.id), tech.email, tech.name].filter(Boolean);
      const techTickets = tickets.filter((t) => techKeys.includes(String(t.assignedTo)));
      const activeTickets = techTickets.filter((j) => j.status !== 'Resolved' && j.status !== 'closed');
      const completed = techTickets.filter((j) => j.status === 'Resolved' || j.status === 'closed' || j.status === 'Completed' || j.status === 'Technician Completed').length;

      const highCount = activeTickets.filter((j) => ['CRITICAL', 'HIGH'].includes((j.priority || '').toUpperCase())).length;
      const medCount = activeTickets.filter((j) => (j.priority || '').toUpperCase() === 'MEDIUM').length;
      const lowCount = activeTickets.filter((j) => {
        const p = (j.priority || '').toUpperCase();
        return p === 'LOW' || (!p && p !== 'HIGH' && p !== 'CRITICAL' && p !== 'MEDIUM');
      }).length;

      const isHighFull = highCount >= 2;
      const isMedFull = medCount >= 4;
      const isLowFull = lowCount >= 6;
      const isCapacityFull = isHighFull && isMedFull && isLowFull;

      return {
        ...tech,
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
        workload: { high: highCount, medium: medCount, low: lowCount, total: activeTickets.length },
        capacity: { highMax: 2, mediumMax: 4, lowMax: 6 },
        isHighFull,
        isMedFull,
        isLowFull,
        isCapacityFull,
      };
    });
  }

  async getSuperadminOwnerById(id) {
    const user = await this.models.User.findByPk(id);
    if (!user || user.role !== 'STATION_OWNER') {
      const err = new Error('Station Owner not found');
      err.statusCode = 404;
      throw err;
    }
    const rawUserData = await queryOne(`SELECT * FROM "Users" WHERE id = $1 LIMIT 1`, [String(id)]).catch(() => null) || {};
    const rawPanCard = rawUserData.panCard || user.panCard;
    const rawPan = rawUserData.pan || user.pan;
    const panCard = (rawPanCard && String(rawPanCard).includes('/')) ? rawPanCard : (rawPan && String(rawPan).includes('/') ? rawPan : null);
    const panNumber = (rawPan && !String(rawPan).includes('/') && !String(rawPan).includes('.'))
      ? rawPan
      : ((rawPanCard && !String(rawPanCard).includes('/') && !String(rawPanCard).includes('.')) ? rawPanCard : null);

    return {
      ...user,
      ...rawUserData,
      panCard,
      pan: panNumber || panCard,
      panNumber,
      phone: user.mobile || user.phone || rawUserData.mobile || null,
      mobile: user.mobile || user.phone || rawUserData.mobile || null,
      aadhaarCard: rawUserData.aadhaarCard || user.aadhaarCard || null,
      addressProof: rawUserData.addressProof || user.addressProof || null,
      photo: rawUserData.photo || user.photo || null,
      avatar: rawUserData.photo || user.photo || user.avatar || null,
      identityProof: rawUserData.identityProof || user.identityProof || null,
      gstCertificate: rawUserData.gstCertificate || user.gstCertificate || null,
      incorporationCertificate: rawUserData.incorporationCertificate || user.incorporationCertificate || null,
      tradeLicense: rawUserData.tradeLicense || user.tradeLicense || null,
      cancelledCheque: rawUserData.cancelledCheque || user.cancelledCheque || null,
    };
  }
}
