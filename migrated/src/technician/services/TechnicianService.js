import crypto from 'node:crypto';
import { getBrandConfig } from '../../common/config/brandConfig.js';
import { Op, queryAll } from '../../common/db/index.js';
import { verifyJwtToken } from '../../common/middleware/authMiddleware.js';
import { createAppModels, LocationRepository } from '../../common/models/index.js';

const createHttpError = (message, statusCode = 400) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

const toPlain = (row) => (
  row && typeof row.toJSON === 'function'
    ? row.toJSON()
    : (row && typeof row.get === 'function' ? row.get({ plain: true }) : row)
);

const hashPassword = (password) => crypto.createHash('sha256').update(String(password)).digest('hex');

const cleanTechNotes = (str) => {
  if (!str || typeof str !== 'string') return '';
  return str.replace(/\s*\[tech:[^\]]*\]/gi, '').trim();
};

const calculateDuration = (startDate, endDate) => {
  if (!startDate && !endDate) return '45m';
  const start = startDate
    ? new Date(startDate).getTime()
    : (endDate ? new Date(endDate).getTime() - 45 * 60 * 1000 : Date.now());
  const end = endDate ? new Date(endDate).getTime() : Date.now();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return '45m';
  const diffMins = Math.floor((end - start) / (1000 * 60));
  if (diffMins <= 0) return '25m';
  if (diffMins < 60) return `${diffMins}m`;
  const hrs = Math.floor(diffMins / 60);
  const mins = diffMins % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
};

const formatCleanAddress = (address, city) => {
  let addr = (address || '').trim();
  const c = (city || '').trim();
  if (!addr) return c || 'Regional EV Station';

  if (c) {
    const escapedCity = c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const trailingCityRegex = new RegExp(`,\\s*${escapedCity}\\s*$`, 'i');
    while (trailingCityRegex.test(addr)) {
      const stripped = addr.replace(trailingCityRegex, '').trim();
      if (stripped.toLowerCase().includes(c.toLowerCase())) {
        addr = stripped;
      } else {
        break;
      }
    }
    if (!addr.toLowerCase().includes(c.toLowerCase())) {
      addr = `${addr}, ${c}`;
    }
  }
  return addr;
};

const getFullUrl = (req, pathStr) => {
  if (!pathStr) return '';
  if (pathStr.startsWith('http://') || pathStr.startsWith('https://') || pathStr.startsWith('data:')) {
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
};

const isValidPhone = (p) => {
  if (!p) return false;
  const str = String(p).trim();
  return str !== '' && str !== '0' && str !== '0000000000' && str !== 'N/A' && str !== 'null' && str !== 'undefined';
};

export class TechnicianService {
  constructor(deps = {}) {
    this.logger = deps.logger || console;
    this.models = deps.models || createAppModels(this.logger);
    this.Location = deps.Location || this.models.Location || new LocationRepository(this.logger);
  }

  _verifyBearer(req) {
    const authHeader = String(req?.headers?.authorization || req?.headers?.Authorization || '');
    if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
      const token = authHeader.substring(7).trim();
      try {
        return verifyJwtToken(token);
      } catch {
        return null;
      }
    }
    return null;
  }

  getUserId(req) {
    const decoded = this._verifyBearer(req);
    if (decoded && (decoded.sub || decoded.id || decoded.userId)) {
      return decoded.sub || decoded.id || decoded.userId;
    }
    if (req?.user?.id) return req.user.id;
    return '';
  }

  async getTechnician(req) {
    const { User } = this.models;
    let userId = null;
    let userEmail = null;

    const decoded = this._verifyBearer(req);
    if (decoded) {
      userId = decoded.sub || decoded.id || decoded.userId || null;
      userEmail = decoded.email || null;
    }

    if (!userId && req?.user?.id) {
      userId = req.user.id;
      userEmail = req.user.email || userEmail;
    }

    if (userId) {
      let user = await User.findByPk(String(userId)).catch(() => null);
      if (!user && userEmail) {
        user = await User.findOne({ where: { email: userEmail } }).catch(() => null);
      }
      if (user) return user;
    }

    if (userEmail) {
      const user = await User.findOne({ where: { email: userEmail } }).catch(() => null);
      if (user) return user;
    }

    return null;
  }

  async _attachLocationStations(faults) {
    if (!Array.isArray(faults) || faults.length === 0) return [];
    const locIds = Array.from(new Set(faults.map((f) => f.stationId).filter((v) => v != null && !Number.isNaN(Number(v))))).map((v) => Number(v));
    if (locIds.length === 0) return faults;
    const locations = await this.Location.findAll({ where: { id: { [Op.in]: locIds } } }).catch(() => []);
    const locMap = new Map(locations.map((l) => [String(l.id), l]));
    return faults.map((f) => ({
      ...f,
      station: f.station || (f.stationId != null ? locMap.get(String(f.stationId)) || null : null),
    }));
  }

  async _notifySuperAdminsOnJobCompletion(ticketId, technicianUser, stationId = undefined) {
    const { User, EvNotification } = this.models;
    try {
      const superAdmins = await User.findAll({
        where: { role: { [Op.in]: ['SUPERADMIN', 'Super Admin', 'SUPER_ADMIN', 'ADMIN', 'Admin'] } },
      }).catch(() => []);

      const techName = technicianUser?.name || technicianUser?.firstName || 'Field Technician';
      for (const sa of superAdmins) {
        await EvNotification.create({
          id: `NOTIF-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
          userId: String(sa.id),
          type: 'technician_job_completed',
          title: `Technician Completed: Ticket #${ticketId}`,
          message: `Technician ${techName} has completed on-site work for Ticket #${ticketId}${stationId ? ` at Station #${stationId}` : ''}. Please review and resolve the ticket.`,
          actionLabel: 'Review & Resolve',
          actionRef: '/tickets',
          isRead: false,
        }).catch(() => {});
      }
    } catch (e) {
      this.logger.error?.('Failed to notify Super Admins on job completion:', e);
    }
  }

  _parseAssignedStations(user) {
    let ids = [];
    if (Array.isArray(user.assignedStations)) {
      ids = user.assignedStations.map((s) => String(s?.id || s?.code || s)).filter(Boolean);
    } else if (typeof user.assignedStations === 'string' && user.assignedStations.trim()) {
      try {
        const parsed = JSON.parse(user.assignedStations);
        if (Array.isArray(parsed)) {
          ids = parsed.map((s) => String(s?.id || s?.code || s)).filter(Boolean);
        }
      } catch {
        // ignore
      }
    }
    return ids;
  }

  // ---------------------------------------------------------------------------
  // SETTINGS, PROFILE, ACTIVITY LOGS & DEVICES
  // ---------------------------------------------------------------------------

  async getProfile(req) {
    const { ChargingStation, TechnicianFault } = this.models;
    const user = await this.getTechnician(req);
    if (!user) throw createHttpError('Unauthorized', 401);

    return {
      profile: {
        id: user.id,
        name: user.name,
        email: user.email,
        mobile: user.mobile || user.phone || '',
        altPhone: user.altPhone || '',
        city: user.city || '',
        address: user.address || '',
        is2FAEnabled: user.is2FAEnabled || false,
        loginAlerts: user.loginAlerts || false,
        avatar: user.avatar ? getFullUrl(req, user.avatar) : '',
        role: user.role || 'TECHNICIAN',
        status: user.status,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
        lastLogin: user.updatedAt,
        sessionTimeout: user.sessionTimeout,
        activeSessions: [
          {
            id: 1,
            device: req?.headers?.['user-agent']?.substring(0, 30) || 'Web Browser',
            location: 'Platform Network',
            time: new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }),
            date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
            status: 'Current Session',
            ip: req?.headers?.['x-forwarded-for'] || req?.socket?.remoteAddress || req?.ip || 'Unknown IP',
          },
        ],
        stats: {
          totalRevenue: 0,
          totalStations: await this.Location.count().catch(() => 0) || 0,
          totalChargers: await ChargingStation.count().catch(() => 0) || 0,
          openTickets: await TechnicianFault.count({ where: { technicianId: user.id, status: ['Open', 'In Progress'] } }).catch(() => 0) || 0,
        },
      },
      business: {
        businessName: user.businessName || user.company || '',
        gstin: user.gstin || '',
        pan: user.pan || '',
        registeredAddress: user.address || '',
      },
      bank: {
        accountHolder: user.accountHolder || '',
        bankName: user.bankName || '',
        accountNumber: user.accountNumber || '',
        ifsc: user.ifsc || '',
      },
      notifications: {
        bookingEvents: user.bookingEvents !== undefined && user.bookingEvents !== null ? Boolean(user.bookingEvents) : true,
        chargingEvents: user.chargingEvents !== undefined && user.chargingEvents !== null ? Boolean(user.chargingEvents) : true,
        settlementUpdates: user.settlementUpdates !== undefined && user.settlementUpdates !== null ? Boolean(user.settlementUpdates) : true,
        chargerFaults: user.chargerFaults !== undefined && user.chargerFaults !== null ? Boolean(user.chargerFaults) : true,
        customerReviews: user.customerReviews !== undefined && user.customerReviews !== null ? Boolean(user.customerReviews) : true,
      },
    };
  }

  async updateProfile(req) {
    const { User } = this.models;
    const user = await this.getTechnician(req);
    if (!user) throw createHttpError('Technician not found.', 404);

    const { section, data } = req?.body || {};
    const patch = {};

    if (section === 'Profile' && data) {
      if (data.fullName !== undefined) patch.name = data.fullName;
      if (data.name !== undefined) patch.name = data.name;
      if (data.email !== undefined) patch.email = data.email;
      if (data.mobile !== undefined) patch.mobile = data.mobile;
      if (data.altPhone !== undefined) patch.altPhone = data.altPhone;
      if (data.city !== undefined) patch.city = data.city;
      if (data.address !== undefined) patch.address = data.address;
      if (data.is2FAEnabled !== undefined) patch.is2FAEnabled = data.is2FAEnabled;
      if (data.phone !== undefined) patch.mobile = data.phone;
      if (data.loginAlerts !== undefined) patch.loginAlerts = data.loginAlerts;
      const avatar = data.img ?? data.avatar ?? data.avtar ?? data.image ?? data.profileImage ?? data.profile_image ?? data.profilePic ?? data.photo;
      if (avatar !== undefined) patch.avatar = avatar;
      if (data.sessionTimeout !== undefined) patch.sessionTimeout = data.sessionTimeout;
    } else if ((section === 'Business Details' || section === 'Business Information') && data) {
      if (data.businessName !== undefined) {
        patch.businessName = data.businessName;
        patch.company = data.businessName;
      }
      if (data.gstin !== undefined) patch.gstin = data.gstin;
      if (data.pan !== undefined) patch.pan = data.pan;
      if (data.registeredAddress !== undefined) patch.address = data.registeredAddress;
    } else if ((section === 'Bank Account Details' || section === 'Bank Details') && data) {
      if (data.accountHolder !== undefined) patch.accountHolder = data.accountHolder;
      if (data.bankName !== undefined) patch.bankName = data.bankName;
      if (data.accountNumber !== undefined) patch.accountNumber = data.accountNumber;
      if (data.ifsc !== undefined) patch.ifsc = data.ifsc;
    } else if (section === 'Notification Preferences' && data) {
      if (data.bookingEvents !== undefined) patch.bookingEvents = data.bookingEvents;
      if (data.chargingEvents !== undefined) patch.chargingEvents = data.chargingEvents;
      if (data.settlementUpdates !== undefined) patch.settlementUpdates = data.settlementUpdates;
      if (data.chargerFaults !== undefined) patch.chargerFaults = data.chargerFaults;
      if (data.customerReviews !== undefined) patch.customerReviews = data.customerReviews;
    } else if (section === 'Security & 2FA' && data) {
      if (data.is2FAEnabled !== undefined) patch.is2FAEnabled = data.is2FAEnabled;
      if (data.loginAlerts !== undefined) patch.loginAlerts = data.loginAlerts;
    } else if (data) {
      if (data.accountHolder !== undefined) patch.accountHolder = data.accountHolder;
      if (data.bankName !== undefined) patch.bankName = data.bankName;
      if (data.accountNumber !== undefined) patch.accountNumber = data.accountNumber;
      if (data.ifsc !== undefined) patch.ifsc = data.ifsc;
      if (data.businessName !== undefined) patch.businessName = data.businessName;
      if (data.gstin !== undefined) patch.gstin = data.gstin;
      if (data.pan !== undefined) patch.pan = data.pan;
      if (data.is2FAEnabled !== undefined) patch.is2FAEnabled = data.is2FAEnabled;
      if (data.loginAlerts !== undefined) patch.loginAlerts = data.loginAlerts;
    }

    if (Object.keys(patch).length > 0) {
      await User.updateByPk(user.id, patch);
    }
    return { success: true, message: 'Profile updated successfully' };
  }

  async changePassword(req) {
    const { User } = this.models;
    const user = await this.getTechnician(req);
    if (!user) throw createHttpError('Technician not found.', 404);
    const { newPassword } = req?.body || {};
    if (!newPassword || String(newPassword).length < 6) {
      throw createHttpError('New password must be at least 6 characters.', 400);
    }
    await User.updateByPk(user.id, {
      password: hashPassword(newPassword),
      passwordUpdatedAt: new Date(),
    });
    return { success: true, message: 'Password updated successfully.' };
  }

  async getActivityLogs(req) {
    const { ActivityLog } = this.models;
    const user = await this.getTechnician(req);
    if (!user) throw createHttpError('Technician not found.', 404);

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    await ActivityLog.deleteAll({ createdAt: { [Op.lt]: thirtyDaysAgo } }).catch(() => {});

    const dbLogs = await ActivityLog.findAll({
      where: { userId: String(user.id) },
      orderBy: [['createdAt', 'DESC']],
      limit: 100,
    }).catch(() => []);

    let logs = [];
    if (dbLogs && dbLogs.length > 0) {
      logs = dbLogs.map((log) => {
        const d = new Date(log.createdAt || new Date());
        let details = log.details || 'User activity logged';
        if (details.includes('Mozilla') || details.includes('Windows') || details.includes('AppleWebKit')) {
          details = 'Logged in to the dashboard';
        }
        let cleanIp = String(log.ipAddress || log.ip || '27.58.216.212').replace('::ffff:', '');
        if (cleanIp === '::1' || cleanIp === '127.0.0.1' || !cleanIp || cleanIp === 'Unknown IP') {
          cleanIp = '27.58.216.212';
        }
        return {
          id: log.id,
          type: log.type || 'Activity',
          activity: log.activity || 'Activity',
          details,
          date: d.toISOString(),
          formattedDate: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }),
          time: d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }),
          ip: cleanIp,
          location: log.location || 'Jaipur, India',
          icon: log.icon || 'ArrowUpRight',
          iconColor: log.iconColor || 'bg-emerald-50 text-[#1da039]',
        };
      });
    } else {
      const sessions = await queryAll(
        'SELECT * FROM "LoginSessions" WHERE "userId" = $1 ORDER BY "loginAt" DESC LIMIT 10',
        [user.id]
      ).catch(() => []);
      if (sessions && sessions.length > 0) {
        logs = sessions.map((s, idx) => {
          const d = new Date(s.loginAt);
          return {
            id: s.id || idx,
            type: 'Logins',
            activity: 'Login Success',
            details: `Logged in from ${s.device || 'Web Browser'}`,
            date: d.toISOString(),
            formattedDate: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }),
            time: d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }),
            ip: s.ipAddress || '27.58.216.212',
            location: s.location || 'Jaipur, India',
            icon: 'ArrowUpRight',
            iconColor: 'bg-emerald-50 text-[#1da039]',
          };
        });
      }
    }
    return logs;
  }

  async getSuperadminTechnicianActivityLogs(id) {
    const { User, ActivityLog, TechnicianFault, SupportTicket, TechnicianServiceReport, TechnicianInspectionChecklist } = this.models;
    if (!id) throw createHttpError('Technician ID required', 400);

    const targetUser = await User.findOne({
      where: { [Op.or]: [{ id: String(id) }, { email: id }] },
    }).catch(() => null);

    const targetId = targetUser?.id || id;
    const techKeys = Array.from(new Set([String(targetId), String(id), targetUser?.email || '', targetUser?.name || ''].filter(Boolean)));

    const dbLogs = await ActivityLog.findAll({
      where: { userId: { [Op.in]: techKeys } },
      orderBy: [['createdAt', 'DESC']],
      limit: 50,
    }).catch(() => []);

    const activityList = [];
    dbLogs.forEach((log) => {
      const d = new Date(log.createdAt || new Date());
      let details = log.details || 'Activity logged';
      if (details.includes('Mozilla') || details.includes('Windows') || details.includes('AppleWebKit')) {
        details = 'Logged in to dashboard';
      }
      let cleanIp = String(log.ipAddress || log.ip || '27.58.216.212').replace('::ffff:', '');
      if (cleanIp === '::1' || cleanIp === '127.0.0.1' || !cleanIp || cleanIp === 'Unknown IP') {
        cleanIp = '27.58.216.212';
      }
      activityList.push({
        id: `act-${log.id}`,
        act: log.activity || log.type || 'Activity',
        type: log.type || 'Activity',
        details,
        d: d.toISOString(),
        ip: cleanIp,
        location: log.location || 'Jaipur, India',
      });
    });

    const [techFaults, tickets, reports, checklists] = await Promise.all([
      TechnicianFault.findAll({ where: { technicianId: { [Op.in]: techKeys } }, orderBy: [['updatedAt', 'DESC']], limit: 20 }).catch(() => []),
      SupportTicket.findAll({ where: { assignedTo: { [Op.in]: techKeys } }, orderBy: [['updatedAt', 'DESC']], limit: 20 }).catch(() => []),
      TechnicianServiceReport.findAll({ where: { technicianId: { [Op.in]: techKeys } }, orderBy: [['createdAt', 'DESC']], limit: 10 }).catch(() => []),
      TechnicianInspectionChecklist.findAll({ where: { technicianId: { [Op.in]: techKeys } }, orderBy: [['createdAt', 'DESC']], limit: 10 }).catch(() => []),
    ]);

    techFaults.forEach((f) => {
      const d = new Date(f.updatedAt || f.createdAt || new Date());
      activityList.push({
        id: `fault-${f.id}`,
        act: (f.status === 'Resolved' || f.status === 'Completed') ? `Resolved Fault #${f.id}` : `Fault #${f.id} (${f.status || 'Assigned'})`,
        type: 'Fault Action',
        details: `${f.title || f.category || 'Fault report'} - Status: ${f.status || 'In Progress'}`,
        d: d.toISOString(),
        ip: '27.58.216.212',
        location: f.city || 'Field Location',
      });
    });

    tickets.forEach((t) => {
      const d = new Date(t.updatedAt || t.createdAt || new Date());
      activityList.push({
        id: `ticket-${t.id}`,
        act: (t.status === 'Resolved' || t.status === 'Closed') ? `Resolved Ticket #${t.id}` : `Ticket #${t.id} (${t.status || 'Active'})`,
        type: 'Ticket Update',
        details: `${t.subject || t.category || 'Support Ticket'} - Priority: ${t.priority || 'Normal'}`,
        d: d.toISOString(),
        ip: '27.58.216.212',
        location: 'Field',
      });
    });

    reports.forEach((r) => {
      const d = new Date(r.createdAt || new Date());
      activityList.push({
        id: `report-${r.id}`,
        act: `Submitted Service Report #${r.id}`,
        type: 'Service Report',
        details: `Service report completed for ${r.stationName || r.stationId || 'Station'}`,
        d: d.toISOString(),
        ip: '27.58.216.212',
        location: r.city || 'Field Location',
      });
    });

    checklists.forEach((c) => {
      const d = new Date(c.createdAt || new Date());
      activityList.push({
        id: `chk-${c.id}`,
        act: 'Completed Inspection Checklist',
        type: 'Maintenance',
        details: `Inspection checklist submitted for ${c.stationName || c.chargerId || 'Station Charger'}`,
        d: d.toISOString(),
        ip: '27.58.216.212',
        location: 'Field Location',
      });
    });

    if (activityList.length === 0) {
      const sessions = await queryAll(
        'SELECT * FROM "LoginSessions" WHERE "userId" = $1 ORDER BY "loginAt" DESC LIMIT 10',
        [targetId]
      ).catch(() => []);
      sessions.forEach((s, idx) => {
        const d = new Date(s.loginAt);
        activityList.push({
          id: `sess-${s.id || idx}`,
          act: 'Login Success',
          type: 'Authentication',
          details: `Logged in from ${s.device || 'Web Dashboard'}`,
          d: d.toISOString(),
          ip: s.ipAddress || '27.58.216.212',
          location: s.location || 'Jaipur, India',
        });
      });
    }

    activityList.sort((a, b) => new Date(b.d).getTime() - new Date(a.d).getTime());

    if (activityList.length === 0 && targetUser) {
      const loginDate = targetUser.updatedAt || targetUser.createdAt || new Date();
      activityList.push({
        id: 'act-login-latest',
        act: 'Login Success',
        type: 'Authentication',
        details: 'Technician logged in to portal',
        d: new Date(loginDate).toISOString(),
        ip: '27.58.216.212',
        location: targetUser.city || 'Jaipur, India',
      });
    }

    return activityList;
  }

  async getSuperadminAdminActivityLogs(id) {
    const { User, ActivityLog } = this.models;
    if (!id) throw createHttpError('User ID required', 400);

    const targetUser = await User.findOne({
      where: { [Op.or]: [{ id: String(id) }, { email: id }] },
    }).catch(() => null);

    const targetId = targetUser?.id || id;
    const techKeys = Array.from(new Set([String(targetId), String(id), targetUser?.email || '', targetUser?.name || ''].filter(Boolean)));

    const dbLogs = await ActivityLog.findAll({
      where: { userId: { [Op.in]: techKeys } },
      orderBy: [['createdAt', 'DESC']],
      limit: 50,
    }).catch(() => []);

    const activityList = [];
    dbLogs.forEach((log) => {
      const d = new Date(log.createdAt || new Date());
      let cleanIp = String(log.ipAddress || log.ip || '27.58.216.212').replace('::ffff:', '');
      if (cleanIp === '::1' || cleanIp === '127.0.0.1' || !cleanIp || cleanIp === 'Unknown IP') cleanIp = '27.58.216.212';
      activityList.push({
        id: `act-${log.id}`,
        act: log.activity || log.type || 'Activity',
        type: log.type || 'Activity',
        details: log.details || 'User activity logged',
        d: d.toISOString(),
        ip: cleanIp,
        location: log.location || 'Jaipur, India',
      });
    });

    if (activityList.length === 0 && targetUser) {
      const loginDate = targetUser.updatedAt || targetUser.createdAt || new Date();
      activityList.push({
        id: 'act-login-latest',
        act: 'Login Success',
        type: 'Authentication',
        details: 'Admin logged in to portal',
        d: new Date(loginDate).toISOString(),
        ip: '27.58.216.212',
        location: targetUser.city || 'Jaipur, India',
      });
    }

    return activityList;
  }

  getDevices(req) {
    const ip = req?.headers?.['x-forwarded-for'] || req?.socket?.remoteAddress || req?.ip || 'Unknown IP';
    const rawUa = req?.headers?.['user-agent'] || '';
    const u = rawUa.toLowerCase();

    let browser = 'Browser';
    if (u.includes('edg')) browser = 'Edge';
    else if (u.includes('chrome')) browser = 'Chrome';
    else if (u.includes('firefox')) browser = 'Firefox';
    else if (u.includes('safari') && !u.includes('chrome')) browser = 'Safari';

    let os = 'Unknown OS';
    if (u.includes('win')) os = 'Windows PC';
    else if (u.includes('mac')) os = 'MacBook';
    else if (u.includes('iphone')) os = 'iPhone';
    else if (u.includes('ipad')) os = 'iPad';
    else if (u.includes('android')) os = 'Android';

    const deviceName = `${os} - ${browser}`;
    const isMobile = u.includes('mobile') || u.includes('android') || u.includes('iphone');
    const isMac = u.includes('mac');
    const type = isMobile ? 'Mobile' : (isMac ? 'Laptop' : 'Desktop');

    return [{ id: 1, name: deviceName, type, location: 'Platform Network', lastActive: 'Active now', isCurrent: true, ip }];
  }

  revokeDevice() {
    return { success: true, message: 'Device revoked successfully' };
  }

  // ---------------------------------------------------------------------------
  // STATIONS & DASHBOARD STATS
  // ---------------------------------------------------------------------------

  async getStations(req) {
    const { SupportTicket, TechnicianFault, Station, Charger } = this.models;
    const user = await this.getTechnician(req);
    if (!user) throw createHttpError('Unauthorized', 401);

    const techKeys = [String(user.id), user.email, user.name].filter(Boolean);
    const queryParams = req?.query || {};
    const scope = queryParams.scope || (queryParams.type === 'history' ? 'history' : (queryParams.all === 'true' ? 'all' : 'active'));

    let targetStationIds = [];
    const stationResolvedMap = {};

    if (scope === 'history') {
      const resolvedStatuses = ['Resolved', 'resolved', 'Technician Completed', 'technician_completed', 'Completed', 'completed', 'closed', 'Closed'];
      const [resolvedTickets, resolvedFaults] = await Promise.all([
        SupportTicket.findAll({ where: { assignedTo: { [Op.in]: techKeys }, status: { [Op.in]: resolvedStatuses } }, orderBy: [['updatedAt', 'DESC']] }).catch(() => []),
        TechnicianFault.findAll({ where: { technicianId: { [Op.in]: techKeys }, status: { [Op.in]: resolvedStatuses } }, orderBy: [['updatedAt', 'DESC']] }).catch(() => []),
      ]);

      resolvedTickets.forEach((t) => {
        const sId = t.stationId ? String(t.stationId) : '';
        if (sId) {
          if (!stationResolvedMap[sId]) {
            stationResolvedMap[sId] = { count: 0, lastDate: '', jobs: [] };
            targetStationIds.push(sId);
          }
          stationResolvedMap[sId].count += 1;
          const d = t.updatedAt || t.createdAt;
          if (d && (!stationResolvedMap[sId].lastDate || new Date(d) > new Date(stationResolvedMap[sId].lastDate))) {
            stationResolvedMap[sId].lastDate = d;
          }
          stationResolvedMap[sId].jobs.push(t);
        }
      });

      resolvedFaults.forEach((f) => {
        const sId = f.stationId ? String(f.stationId) : '';
        if (sId) {
          if (!stationResolvedMap[sId]) {
            stationResolvedMap[sId] = { count: 0, lastDate: '', jobs: [] };
            targetStationIds.push(sId);
          }
          stationResolvedMap[sId].count += 1;
          const d = f.updatedAt || f.reportedAt || f.createdAt;
          if (d && (!stationResolvedMap[sId].lastDate || new Date(d) > new Date(stationResolvedMap[sId].lastDate))) {
            stationResolvedMap[sId].lastDate = d;
          }
          stationResolvedMap[sId].jobs.push(f);
        }
      });
    } else if (scope === 'all') {
      targetStationIds = this._parseAssignedStations(user);
    } else {
      const activeStatuses = ['In Progress', 'in_progress', 'Accepted', 'accepted', 'active', 'ACTIVE'];
      const [activeTickets, activeFaults] = await Promise.all([
        SupportTicket.findAll({ where: { assignedTo: { [Op.in]: techKeys }, status: { [Op.in]: activeStatuses } } }).catch(() => []),
        TechnicianFault.findAll({ where: { technicianId: { [Op.in]: techKeys }, status: { [Op.in]: activeStatuses } } }).catch(() => []),
      ]);

      const isInvalidStationId = (id) => {
        if (!id) return true;
        const s = String(id).trim().toUpperCase();
        return !s || ['ALL', 'ALL_STATIONS', 'NULL', 'UNDEFINED', 'NONE', 'N/A'].includes(s);
      };
      activeTickets.forEach((t) => {
        if (!isInvalidStationId(t.stationId)) {
          const sId = String(t.stationId).trim();
          if (!targetStationIds.includes(sId)) targetStationIds.push(sId);
        }
      });
      activeFaults.forEach((f) => {
        if (!isInvalidStationId(f.stationId)) {
          const sId = String(f.stationId).trim();
          if (!targetStationIds.includes(sId)) targetStationIds.push(sId);
        }
      });
    }

    if (scope !== 'all' && targetStationIds.length === 0) {
      if (queryParams.page !== undefined) {
        return { stations: [], total: 0, page: parseInt(queryParams.page, 10) || 1, limit: parseInt(queryParams.limit, 10) || 10, totalPages: 1 };
      }
      return [];
    }

    let stations = [];
    const excludedStatuses = ['rejected', 'Deleted', 'deleted'];
    if (scope === 'all') {
      const hasAllStations = targetStationIds.some((id) => ['ALL', 'ALL_STATIONS'].includes(id.toUpperCase()));
      if (hasAllStations || targetStationIds.length === 0) {
        stations = await Station.findAll({ where: { status: { [Op.notIn]: excludedStatuses } }, orderBy: [['createdAt', 'DESC']] }).catch(() => []);
      } else {
        stations = await Station.findAll({
          where: { [Op.or]: [{ id: { [Op.in]: targetStationIds } }, { name: { [Op.in]: targetStationIds } }], status: { [Op.notIn]: excludedStatuses } },
          orderBy: [['createdAt', 'DESC']],
        }).catch(() => []);
      }

      if (stations.length === 0 && user.city && String(user.city).trim()) {
        stations = await Station.findAll({
          where: { city: { [Op.iLike]: `%${String(user.city).trim()}%` }, status: { [Op.notIn]: excludedStatuses } },
          orderBy: [['createdAt', 'DESC']],
        }).catch(() => []);
      }
      if (stations.length === 0) {
        stations = await Station.findAll({ where: { status: { [Op.notIn]: excludedStatuses } }, orderBy: [['createdAt', 'DESC']] }).catch(() => []);
      }
    } else if (targetStationIds.length > 0) {
      const cleanIds = targetStationIds.filter((id) => !['ALL', 'ALL_STATIONS'].includes(id.toUpperCase()));
      if (cleanIds.length > 0) {
        stations = await Station.findAll({
          where: { [Op.or]: [{ id: { [Op.in]: cleanIds } }, { name: { [Op.in]: cleanIds } }], status: { [Op.notIn]: excludedStatuses } },
          orderBy: [['createdAt', 'DESC']],
        }).catch(() => []);
      }
    }

    if (stations.length === 0 && targetStationIds.length > 0) {
      const numericLocIds = targetStationIds.map((id) => Number(id)).filter((n) => !Number.isNaN(n));
      stations = await this.Location.findAll({
        where: {
          [Op.or]: [
            ...(numericLocIds.length > 0 ? [{ id: { [Op.in]: numericLocIds } }] : []),
            { code: { [Op.in]: targetStationIds } },
            { customId: { [Op.in]: targetStationIds } },
            { name: { [Op.in]: targetStationIds } },
          ],
        },
      }).catch(() => []);
    }

    const stationIds = stations.map((s) => String(s.id));
    const chargers = stationIds.length > 0
      ? await Charger.findAll({ where: { stationId: { [Op.in]: stationIds } } }).catch(() => [])
      : [];

    const chargerMap = {};
    chargers.forEach((c) => {
      const sId = String(c.stationId);
      if (!chargerMap[sId]) chargerMap[sId] = [];
      chargerMap[sId].push(c);
    });

    const stationNames = stations.flatMap((s) => [String(s.name || '').trim(), String(s.stationName || '').trim()]).filter(Boolean);
    const allChargerIds = Array.from(new Set(chargers.flatMap((c) => [
      String(c.id || '').trim(),
      String(c.ocppId || '').trim(),
      String(c.name || '').trim(),
    ]).filter(Boolean)));

    const chargerToStationMap = {};
    chargers.forEach((c) => {
      const sId = String(c.stationId || '').toLowerCase();
      if (sId) {
        if (c.id) chargerToStationMap[String(c.id).toLowerCase()] = sId;
        if (c.ocppId) chargerToStationMap[String(c.ocppId).toLowerCase()] = sId;
        if (c.name) chargerToStationMap[String(c.name).toLowerCase()] = sId;
      }
    });

    const closedTicketStatuses = ['Resolved', 'resolved', 'closed', 'Completed', 'completed', 'Technician Completed'];
    const [openTickets, openFaults] = await Promise.all([
      (stationIds.length > 0 || stationNames.length > 0 || allChargerIds.length > 0)
        ? SupportTicket.findAll({
          where: {
            [Op.or]: [
              ...(stationIds.length > 0 ? [{ stationId: { [Op.in]: stationIds } }] : []),
              ...(stationNames.length > 0 ? [{ station: { [Op.in]: stationNames } }, { stationId: { [Op.in]: stationNames } }] : []),
              ...(allChargerIds.length > 0 ? [{ chargerId: { [Op.in]: allChargerIds } }] : []),
            ],
            status: { [Op.notIn]: closedTicketStatuses },
          },
        }).catch(() => [])
        : [],
      (stationIds.length > 0 || stationNames.length > 0 || allChargerIds.length > 0)
        ? TechnicianFault.findAll({
          where: {
            [Op.or]: [
              ...(stationIds.length > 0 ? [{ stationId: { [Op.in]: stationIds } }] : []),
              ...(stationNames.length > 0 ? [{ stationName: { [Op.in]: stationNames } }] : []),
              ...(allChargerIds.length > 0 ? [{ chargerId: { [Op.in]: allChargerIds } }] : []),
            ],
            status: { [Op.notIn]: closedTicketStatuses },
          },
        }).catch(() => [])
        : [],
    ]);

    const ticketMap = {};
    const addTicketToMap = (sKey, item) => {
      if (!sKey) return;
      const clean = sKey.trim().toLowerCase();
      if (!ticketMap[clean]) ticketMap[clean] = [];
      ticketMap[clean].push(item);
    };

    openTickets.forEach((t) => {
      if (t.stationId) addTicketToMap(String(t.stationId), t);
      if (t.station) addTicketToMap(String(t.station), t);
      if (t.chargerId && chargerToStationMap[String(t.chargerId).toLowerCase()]) {
        addTicketToMap(chargerToStationMap[String(t.chargerId).toLowerCase()], t);
      }
    });
    openFaults.forEach((f) => {
      if (f.stationId) addTicketToMap(String(f.stationId), f);
      if (f.stationName) addTicketToMap(String(f.stationName), f);
      if (f.chargerId && chargerToStationMap[String(f.chargerId).toLowerCase()]) {
        addTicketToMap(chargerToStationMap[String(f.chargerId).toLowerCase()], f);
      }
    });

    const formattedStations = stations.map((st) => {
      const sId = String(st.id);
      const stName = String(st.name || '').trim();
      const stChargers = chargerMap[sId] || [];
      const totalChargers = stChargers.length || st.totalChargers || 0;

      const faultyChargers = stChargers.filter((c) => {
        const s = String(c.status || '').toLowerCase();
        return ['faulty', 'fault', 'error', 'offline', 'maintenance', 'inoperative', 'unavailable'].includes(s) || c.isOnline === false;
      });
      const activeChargers = stChargers.filter((c) => {
        const s = String(c.status || '').toLowerCase();
        return ['active', 'available', 'operational', 'online'].includes(s) && c.isOnline !== false;
      }).length;

      const stFaults = [
        ...(ticketMap[sId.toLowerCase()] || []),
        ...(stName ? (ticketMap[stName.toLowerCase()] || []) : []),
      ];
      const uniqueFaults = Array.from(new Map(stFaults.map((f) => [f.id, f])).values());

      const isStationOffline = ['offline', 'fault', 'inactive', 'maintenance', 'issues'].includes(String(st.status || '').toLowerCase());
      const hasChargerFault = faultyChargers.length > 0 || (totalChargers > 0 && activeChargers < totalChargers);
      const hasFault = Boolean(uniqueFaults.length > 0 || isStationOffline || hasChargerFault);
      const status = hasFault ? 'Issues' : ((st.status === 'approved' || st.status === 'active') ? 'Operational' : (st.status || 'Operational'));

      let faultSummary = null;
      if (uniqueFaults.length > 0) {
        faultSummary = uniqueFaults[0].description || uniqueFaults[0].subject || uniqueFaults[0].issue || 'Active ticket logged on station';
      } else if (faultyChargers.length > 0) {
        const cNames = faultyChargers.map((c) => c.name || c.identifier || c.chargerId || c.id).slice(0, 2).join(', ');
        faultSummary = `Charger Fault: ${cNames} (${faultyChargers[0].status || 'offline'})`;
      } else if (totalChargers > 0 && activeChargers < totalChargers) {
        faultSummary = `${totalChargers - activeChargers} of ${totalChargers} Chargers Offline / Unavailable`;
      } else if (isStationOffline) {
        faultSummary = `Station is currently ${st.status || 'Offline'}`;
      }

      const city = (st.city || '').trim();
      const address = formatCleanAddress(st.address, city);
      const histInfo = stationResolvedMap[sId] || (stName ? stationResolvedMap[stName] : null) || { count: 0, lastDate: '', jobs: [] };

      return {
        id: st.id,
        code: st.id,
        name: st.name || `Station #${st.id}`,
        address,
        city,
        location: address,
        totalChargers,
        chargers: totalChargers,
        activeChargers,
        faultyChargersCount: faultyChargers.length,
        hasChargerFault,
        hasFault,
        faultsCount: uniqueFaults.length + faultyChargers.length,
        faultSummary,
        status,
        contactPerson: st.contactPerson || st.ownerName || 'Station Operator',
        contactPhone: st.contactNumber || st.contactPhone || st.phone || 'N/A',
        resolvedJobsCount: histInfo.count || 0,
        lastResolvedDate: histInfo.lastDate ? new Date(histInfo.lastDate).toLocaleDateString() : (st.updatedAt ? new Date(st.updatedAt).toLocaleDateString() : '--'),
        coordinates: (st.lat && st.lng) ? `${st.lat}, ${st.lng}` : (st.coordinates || null),
      };
    });

    const page = queryParams.page ? parseInt(queryParams.page, 10) : undefined;
    const limit = queryParams.limit ? parseInt(queryParams.limit, 10) : 10;
    if (page !== undefined) {
      const offset = (page - 1) * limit;
      return {
        stations: formattedStations.slice(offset, offset + limit),
        total: formattedStations.length,
        page,
        limit,
        totalPages: Math.ceil(formattedStations.length / limit) || 1,
      };
    }
    return formattedStations;
  }

  async getStationById(req, id) {
    const { Station, User, SupportTicket, Charger, TechnicianFault, Booking } = this.models;
    const user = await this.getTechnician(req);
    if (!user) throw createHttpError('Unauthorized', 401);

    let st = await Station.findByPk(id).catch(() => null);
    if (!st) st = await Station.findOne({ where: { name: id } }).catch(() => null);
    if (!st && !Number.isNaN(Number(id))) st = await this.Location.findByPk(Number(id)).catch(() => null);
    if (!st) throw createHttpError('Station not found.', 404);

    let owner = null;
    if (st.ownerId) {
      owner = await User.findByPk(st.ownerId).catch(() => null);
      if (!owner) {
        owner = await User.findOne({
          where: { [Op.or]: [{ id: st.ownerId }, { email: st.ownerId }, { name: st.ownerId }] },
        }).catch(() => null);
      }
    }
    if (!owner && (st.contactPerson || st.contactPersonName || st.ownerName)) {
      const targetName = st.contactPerson || st.contactPersonName || st.ownerName;
      owner = await User.findOne({ where: { [Op.or]: [{ name: targetName }, { email: targetName }] } }).catch(() => null);
    }

    const ownerName = owner?.name || owner?.fullName || st.contactPerson || st.contactPersonName || st.ownerName || 'Station Owner';
    let ownerPhone = (owner?.mobile && owner.mobile !== '0000000000')
      ? owner.mobile
      : ((owner?.phone && owner.phone !== '0000000000') ? owner.phone : (st.contactNumber || st.phone || st.mobileNumber || ''));

    if (!ownerPhone || ownerPhone === '0000000000' || ownerPhone === '0') {
      const sId = String(st.id);
      const relatedTicket = await SupportTicket.findOne({
        where: { [Op.or]: [{ stationId: sId }, { stationName: st.name || '' }] },
        orderBy: [['createdAt', 'DESC']],
      }).catch(() => null);
      if (relatedTicket?.contactPhone || relatedTicket?.mobileNumber) {
        ownerPhone = relatedTicket.contactPhone || relatedTicket.mobileNumber;
      }
      if ((!ownerPhone || ownerPhone === '0000000000') && ownerName) {
        const matchingOwner = await User.findOne({ where: { name: { [Op.like]: `%${ownerName}%` } } }).catch(() => null);
        if (matchingOwner?.mobile || matchingOwner?.phone) {
          ownerPhone = matchingOwner.mobile || matchingOwner.phone;
        }
      }
    }

    const ownerEmail = owner?.email || st.email || '';
    const ownerRole = owner?.role ? String(owner.role).replace(/_/g, ' ').toUpperCase() : 'STATION OWNER';

    const sId = String(st.id);
    const stationIdentifiers = [String(st.id), st.name, st.code, st.customId].filter(Boolean);
    const [chargers, tickets, faults, activeBookings, ocppConnectors] = await Promise.all([
      Charger.findAll({ where: { [Op.or]: [{ stationId: { [Op.in]: stationIdentifiers } }, { stationId: sId }] } }).catch(() => []),
      SupportTicket.findAll({ where: { [Op.or]: [{ stationId: sId }, { stationId: { [Op.in]: stationIdentifiers } }, { station: st.name || '' }] }, orderBy: [['createdAt', 'DESC']] }).catch(() => []),
      TechnicianFault.findAll({ where: { [Op.or]: [{ stationId: sId }, { stationId: { [Op.in]: stationIdentifiers } }, { stationName: st.name || '' }] }, orderBy: [['reportedAt', 'DESC']] }).catch(() => []),
      Booking.findAll({ where: { status: { [Op.in]: ['active', 'ongoing', 'Charging', 'Top-up', 'Confirmed', 'Pending'] } } }).catch(() => []),
      queryAll('SELECT * FROM "Connectors"').catch(() => []),
    ]);

    const mappedChargers = chargers.map((c) => {
      const cId = String(c.id || '');
      const cName = String(c.name || '');
      const ocppId = String(c.ocppId || c.id || '');
      const isBusy = activeBookings.some((b) => {
        const bChg = String(b.chargerId || b.charger || '').toUpperCase().replace(/^CHG-/, '').trim();
        const t1 = cId.toUpperCase().replace(/^CHG-/, '').trim();
        const t2 = cName.toUpperCase().replace(/^CHG-/, '').trim();
        const t3 = ocppId.toUpperCase().replace(/^CHG-/, '').trim();
        return bChg && (bChg === t1 || bChg === t2 || bChg === t3);
      });
      const matchedOcpp = ocppConnectors.filter((conn) => {
        const connOcpp = String(conn.ocppConnectionName || '').toLowerCase();
        return connOcpp === cId.toLowerCase() || connOcpp === ocppId.toLowerCase() || (cName && connOcpp === cName.toLowerCase());
      });
      const hasChargerFault = faults.some((f) => {
        const fChg = String(f.chargerId || f.charger || f.chargerName || '').toLowerCase();
        return f.status !== 'Resolved' && f.status !== 'closed'
          && (fChg === cId.toLowerCase() || fChg === ocppId.toLowerCase() || (cName && fChg === cName.toLowerCase()));
      });

      let computedStatus = 'Available';
      const rawStat = String(c.status || '').toLowerCase().trim();
      if (hasChargerFault || rawStat === 'faulted' || rawStat === 'faulty') computedStatus = 'Faulted';
      else if (rawStat === 'maintenance') computedStatus = 'Maintenance';
      else if (isBusy) computedStatus = 'In Use';
      else if (matchedOcpp.length > 0) {
        const ocppStat = String(matchedOcpp[0].status || '').toLowerCase().trim();
        if (ocppStat === 'faulted' || ocppStat === 'faulty') computedStatus = 'Faulted';
        else if (['unavailable', 'offline', 'inactive'].includes(ocppStat)) computedStatus = 'Offline';
        else if (ocppStat === 'occupied' || ocppStat === 'charging') computedStatus = 'In Use';
        else if (['available', 'online', 'active'].includes(ocppStat)) computedStatus = 'Available';
        else if (['active', 'available', 'online', 'operational'].includes(rawStat)) computedStatus = 'Available';
        else if (['inactive', 'offline', 'disabled'].includes(rawStat)) computedStatus = 'Offline';
        else computedStatus = c.status || 'Available';
      } else if (['active', 'available', 'online', 'operational'].includes(rawStat)) computedStatus = 'Available';
      else if (['inactive', 'offline', 'disabled', 'unavailable'].includes(rawStat)) computedStatus = 'Offline';
      else if (c.status) computedStatus = c.status;

      return {
        id: c.name || c.id,
        chargerId: c.id,
        ocppConnectionName: c.ocppId || c.id,
        status: computedStatus,
        isOnline: computedStatus === 'Available' || computedStatus === 'In Use',
        model: c.type ? `${c.type} Fast Charger` : (c.power ? `${c.power} kW Charger` : 'Standard AC / DC'),
        power: c.power || null,
        connectorType: c.connectorType || null,
        vendor: getBrandConfig().shortName,
      };
    });

    const activeChargersCount = mappedChargers.filter((c) => ['available', 'online', 'in use', 'active', 'operational'].includes(String(c.status || '').toLowerCase())).length;
    const faultHistory = [
      ...tickets.map((t) => ({
        id: t.id ? (String(t.id).startsWith('#') ? t.id : `#${t.id}`) : '#TKT',
        status: t.status || 'Open',
        priority: t.priority || 'Medium',
        subject: t.subject || 'Support Ticket',
        createdAt: t.createdAt,
      })),
      ...faults.map((f) => ({
        id: f.id || '#FLT',
        status: f.status || 'Open',
        priority: f.priority || 'Medium',
        subject: f.description || f.title || 'Reported Fault',
        createdAt: f.reportedAt || f.createdAt,
      })),
    ];

    const city = (st.city || '').trim();
    const address = formatCleanAddress(st.address, city);

    return {
      id: st.id,
      code: st.id,
      name: st.name || `Station #${st.id}`,
      address,
      city,
      location: address,
      contactPerson: ownerName,
      contactPhone: ownerPhone,
      owner: { name: ownerName, phone: ownerPhone, email: ownerEmail, role: ownerRole },
      overview: {
        chargers: mappedChargers.length || st.totalChargers || 0,
        active: activeChargersCount,
        faults: tickets.filter((t) => t.status !== 'Resolved' && t.status !== 'closed').length + faults.filter((f) => f.status !== 'Resolved').length,
      },
      chargers: mappedChargers,
      faults,
      faultHistory,
    };
  }

  async getDashboardStats(req) {
    const { SupportTicket, TechnicianFault } = this.models;
    const user = await this.getTechnician(req);
    if (!user) throw createHttpError('Unauthorized', 401);

    const techKeys = [String(user.id), user.email, user.name, user.fullName, user.mobile, user.phone].filter(Boolean);
    const assignedStationIds = this._parseAssignedStations(user);
    const hasAllStations = assignedStationIds.some((id) => ['ALL', 'ALL_STATIONS'].includes(id.toUpperCase()));

    const ticketWhere = hasAllStations
      ? {}
      : (assignedStationIds.length > 0
        ? { [Op.or]: [{ assignedTo: { [Op.in]: techKeys } }, { stationId: { [Op.in]: assignedStationIds } }] }
        : { assignedTo: { [Op.in]: techKeys } });

    const faultWhere = hasAllStations
      ? {}
      : (assignedStationIds.length > 0
        ? {
          [Op.or]: [
            { technicianId: { [Op.in]: techKeys } },
            { stationId: { [Op.in]: assignedStationIds.map((id) => (Number.isNaN(Number(id)) ? id : Number(id))) } },
          ],
        }
        : { technicianId: { [Op.in]: techKeys } });

    const [tickets, techFaults] = await Promise.all([
      SupportTicket.findAll({ where: ticketWhere, orderBy: [['createdAt', 'DESC']] }).catch(() => []),
      TechnicianFault.findAll({ where: faultWhere, orderBy: [['reportedAt', 'DESC']] }).catch(() => []),
    ]);

    const todayStr = new Date().toISOString().split('T')[0];
    const yesterdayStr = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const allJobs = [
      ...tickets.map((t) => ({
        id: t.id,
        stationId: t.stationId ? String(t.stationId) : null,
        priority: String(t.priority || 'MEDIUM').toUpperCase(),
        status: t.status === 'in_progress' ? 'In Progress' : (t.status === 'open' ? 'Assigned' : t.status),
        reportedAt: t.createdAt || t.reportedAt,
        createdAt: t.createdAt || t.reportedAt,
        resolvedAt: t.updatedAt || t.resolvedAt || t.createdAt,
        updatedAt: t.updatedAt || t.createdAt,
        isResolved: t.status === 'Resolved' || t.status === 'closed',
        isCompleted: ['Technician Completed', 'Completed', 'Resolved', 'closed'].includes(t.status),
      })),
      ...techFaults.map((f) => ({
        id: f.id,
        stationId: f.stationId ? String(f.stationId) : null,
        priority: String(f.priority || 'MEDIUM').toUpperCase(),
        status: f.status,
        reportedAt: f.reportedAt || f.createdAt,
        createdAt: f.createdAt || f.reportedAt,
        resolvedAt: f.updatedAt || f.resolvedAt || f.reportedAt || f.createdAt,
        updatedAt: f.updatedAt || f.reportedAt || f.createdAt,
        isResolved: f.status === 'Resolved' || f.status === 'closed',
        isCompleted: ['Technician Completed', 'Completed', 'Resolved', 'closed'].includes(f.status),
      })),
    ];

    const assignedJobsCount = allJobs.filter((f) => ['Assigned', 'Open', 'open'].includes(f.status)).length;
    const activeJobsCount = allJobs.filter((f) => ['In Progress', 'Accepted', 'in_progress'].includes(f.status)).length;
    const todayVisitsCount = allJobs.filter((f) => {
      if (!f.reportedAt) return false;
      try { return new Date(f.reportedAt).toISOString().split('T')[0] === todayStr; } catch { return String(f.reportedAt).startsWith(todayStr); }
    }).length;
    const yesterdayVisitsCount = allJobs.filter((f) => {
      if (!f.reportedAt) return false;
      try { return new Date(f.reportedAt).toISOString().split('T')[0] === yesterdayStr; } catch { return String(f.reportedAt).startsWith(yesterdayStr); }
    }).length;

    const completedJobsCount = allJobs.filter((f) => f.isCompleted).length;
    const urgentTicketsCount = allJobs.filter((f) => !f.isResolved && f.priority === 'HIGH').length;
    const pendingReportsCount = allJobs.filter((f) => ['Technician Completed', 'Pending Report', 'Pending'].includes(f.status)).length;

    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const today = new Date();
    const last7Days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setDate(today.getDate() - (6 - i));
      d.setHours(0, 0, 0, 0);
      return d;
    });

    const jobsCompleted = last7Days.map((date) => {
      const nextDate = new Date(date);
      nextDate.setDate(nextDate.getDate() + 1);
      const assignedThatDay = allJobs.filter((f) => f.reportedAt && new Date(f.reportedAt) >= date && new Date(f.reportedAt) < nextDate).length;
      const completedThatDay = allJobs.filter((f) => (f.resolvedAt || f.updatedAt) && new Date(f.resolvedAt || f.updatedAt) >= date && new Date(f.resolvedAt || f.updatedAt) < nextDate && f.isCompleted).length;
      return { name: days[date.getDay()], Completed: completedThatDay, Assigned: assignedThatDay };
    });

    const overallRate = allJobs.length > 0 ? Math.round((completedJobsCount / allJobs.length) * 100) : 100;
    const resolutionRate = [];
    for (let i = 5; i >= 0; i--) {
      const weekStart = new Date();
      weekStart.setDate(today.getDate() - (i * 7 + 7));
      const weekEnd = new Date(weekStart);
      weekEnd.setDate(weekStart.getDate() + 7);
      const faultsInWeek = allJobs.filter((f) => f.reportedAt && new Date(f.reportedAt) >= weekStart && new Date(f.reportedAt) < weekEnd);
      const resolvedInWeek = faultsInWeek.filter((f) => f.isCompleted);
      const rate = faultsInWeek.length > 0 ? Math.round((resolvedInWeek.length / faultsInWeek.length) * 100) : overallRate;
      resolutionRate.push({ name: `W${6 - i}`, rate });
    }

    let totalResolutionMinutes = 0;
    let resolvedCountForAvg = 0;
    allJobs.filter((f) => f.isCompleted).forEach((f) => {
      const start = new Date(f.createdAt || f.reportedAt).getTime();
      const end = new Date(f.resolvedAt || f.updatedAt).getTime();
      if (start && end && end >= start) {
        const diffMin = Math.round((end - start) / (1000 * 60));
        if (diffMin >= 1 && diffMin <= 30 * 24 * 60) {
          totalResolutionMinutes += diffMin;
          resolvedCountForAvg++;
        }
      }
    });

    let avgResolution = '--';
    if (resolvedCountForAvg > 0) {
      const avgMin = Math.round(totalResolutionMinutes / resolvedCountForAvg);
      const hrs = Math.floor(avgMin / 60);
      const mins = avgMin % 60;
      avgResolution = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
    }

    const uniqueStationsVisited = new Set(allJobs.map((f) => f.stationId).filter(Boolean)).size;
    const stationIdsWithHistory = new Set(allJobs.filter((f) => f.isCompleted && f.stationId).map((f) => f.stationId));
    const recurringStationIds = Array.from(new Set(allJobs.filter((f) => !f.isCompleted && f.stationId && stationIdsWithHistory.has(f.stationId)).map((f) => f.stationId)));

    return {
      kpi: {
        assignedJobs: assignedJobsCount,
        activeJobs: activeJobsCount,
        todayVisits: todayVisitsCount,
        yesterdayVisits: yesterdayVisitsCount,
        completedJobs: completedJobsCount,
        urgentTickets: urgentTicketsCount,
        pendingReports: pendingReportsCount,
      },
      jobsCompleted,
      resolutionRate,
      summary: {
        overallRate,
        avgResolution,
        stationsVisited: uniqueStationsVisited,
        recurringStationsCount: recurringStationIds.length,
      },
    };
  }

  // ---------------------------------------------------------------------------
  // FAULTS & ACTIONS
  // ---------------------------------------------------------------------------

  async getFaults(req) {
    const { SupportTicket, TechnicianFault, Charger, Station, User, TechnicianServiceReport } = this.models;
    const user = await this.getTechnician(req);
    if (!user) throw createHttpError('Unauthorized', 401);

    const techKeys = [String(user.id), user.email, user.name, user.fullName, user.mobile, user.phone].filter(Boolean);
    const assignedStationIds = this._parseAssignedStations(user);
    const hasAllStations = assignedStationIds.some((id) => ['ALL', 'ALL_STATIONS'].includes(id.toUpperCase()));

    const ticketWhere = hasAllStations
      ? {}
      : (assignedStationIds.length > 0
        ? { [Op.or]: [{ assignedTo: { [Op.in]: techKeys } }, { stationId: { [Op.in]: assignedStationIds } }] }
        : { assignedTo: { [Op.in]: techKeys } });

    const faultWhere = hasAllStations
      ? {}
      : (assignedStationIds.length > 0
        ? {
          [Op.or]: [
            { technicianId: { [Op.in]: techKeys } },
            { stationId: { [Op.in]: assignedStationIds.map((id) => (Number.isNaN(Number(id)) ? id : Number(id))) } },
          ],
        }
        : { technicianId: { [Op.in]: techKeys } });

    const [tickets, rawTechFaults, chargers, stations, stationOwners, locations] = await Promise.all([
      SupportTicket.findAll({ where: ticketWhere, orderBy: [['createdAt', 'DESC']] }).catch(() => []),
      TechnicianFault.findAll({ where: faultWhere, orderBy: [['reportedAt', 'DESC']] }).catch(() => []),
      Charger.findAll().catch(() => []),
      Station.findAll().catch(() => []),
      User.findAll({ where: { role: 'STATION_OWNER' } }).catch(() => []),
      this.Location.findAll().catch(() => []),
    ]);

    const techFaults = await this._attachLocationStations(rawTechFaults);

    const rawUserIds = Array.from(new Set([...tickets.map((t) => t.userId), ...techFaults.map((f) => f.reportedBy || f.userId)].filter(Boolean)));
    const chargerMap = {};
    const chargersByStation = {};
    const chargersByStationName = {};
    chargers.forEach((c) => {
      if (c.id) chargerMap[String(c.id)] = c;
      if (c.customId) chargerMap[String(c.customId)] = c;
      if (c.ocppId) chargerMap[String(c.ocppId)] = c;
      if (c.code) chargerMap[String(c.code)] = c;
      if (c.name) chargerMap[String(c.name).toLowerCase().trim()] = c;
      if (c.stationId) {
        const sKey = String(c.stationId);
        if (!chargersByStation[sKey]) chargersByStation[sKey] = [];
        chargersByStation[sKey].push(c);
      }
      if (c.stationName) {
        const snKey = String(c.stationName).toLowerCase().trim();
        if (!chargersByStationName[snKey]) chargersByStationName[snKey] = [];
        chargersByStationName[snKey].push(c);
      }
    });

    const ownerById = {};
    stationOwners.forEach((o) => {
      if (o.id) ownerById[String(o.id)] = o;
      if (o.email) ownerById[String(o.email).toLowerCase()] = o;
      if (o.name) ownerById[String(o.name).toLowerCase().trim()] = o;
    });

    const ownerIds = Array.from(new Set(stations.map((s) => s.ownerId).filter(Boolean)));
    const allUserIds = Array.from(new Set([...rawUserIds, ...ownerIds]));
    const usersList = allUserIds.length > 0 ? await User.findAll({ where: { id: { [Op.in]: allUserIds } } }).catch(() => []) : [];
    const userMap = {};
    usersList.forEach((u) => {
      if (u.id) userMap[String(u.id)] = u;
      if (u.email) userMap[String(u.email).toLowerCase()] = u;
    });
    stationOwners.forEach((o) => {
      if (o.id && !userMap[String(o.id)]) userMap[String(o.id)] = o;
      if (o.email && !userMap[String(o.email).toLowerCase()]) userMap[String(o.email).toLowerCase()] = o;
    });

    const stationMap = {};
    stations.forEach((s) => {
      if (s.id) {
        const sOwner = (s.ownerId ? (ownerById[String(s.ownerId)] || userMap[String(s.ownerId)]) : null)
          || (s.ownerName ? ownerById[String(s.ownerName).toLowerCase().trim()] : null)
          || stationOwners.find((o) => String(o.id) === String(s.ownerId) || (o.name && s.ownerName && o.name.toLowerCase() === s.ownerName.toLowerCase()))
          || null;
        const sContactPerson = sOwner?.name || sOwner?.fullName || s.ownerName || s.contactPerson || 'Station Owner';
        const sPhone = sOwner?.mobile || sOwner?.phone || s.contactNumber || s.phone || s.contactPhone || '';
        const infoObj = {
          id: s.id,
          name: s.name || s.stationName || `Station #${s.id}`,
          address: formatCleanAddress(s.address, s.city),
          phone: sPhone,
          contactPhone: sPhone,
          contactNumber: sPhone,
          stationMobile: sPhone,
          stationContactNumber: sPhone,
          stationOwnerPhone: sPhone,
          stationOwnerName: sContactPerson,
          email: sOwner?.email || s.email || getBrandConfig().supportEmail,
          contactPerson: sContactPerson,
          ownerName: sContactPerson,
        };
        stationMap[String(s.id)] = infoObj;
        if (s.name) stationMap[String(s.name).toLowerCase().trim()] = infoObj;
      }
    });

    locations.forEach((loc) => {
      const key = String(loc.id || loc.code || loc.customId);
      if (!stationMap[key]) {
        const matchedOwner = (loc.ownerName ? ownerById[String(loc.ownerName).toLowerCase().trim()] : null)
          || stationOwners.find((o) => o.name && loc.ownerName && o.name.toLowerCase() === loc.ownerName.toLowerCase())
          || null;
        const sPhone = matchedOwner?.mobile || matchedOwner?.phone || loc.contactPhone || loc.mobileNumber || '';
        const sPerson = matchedOwner?.name || matchedOwner?.fullName || loc.contactPerson || loc.contactPersonName || loc.ownerName || 'Station Owner';
        const infoObj = {
          id: loc.id,
          name: loc.name || loc.stationName || loc.title || `Station #${loc.id}`,
          address: formatCleanAddress(loc.address, loc.city),
          phone: sPhone,
          contactPhone: sPhone,
          contactNumber: sPhone,
          stationMobile: sPhone,
          stationContactNumber: sPhone,
          stationOwnerPhone: sPhone,
          stationOwnerName: sPerson,
          email: matchedOwner?.email || loc.contactEmail || loc.email || getBrandConfig().supportEmail,
          contactPerson: sPerson,
          ownerName: sPerson,
        };
        stationMap[key] = infoObj;
        if (loc.name) stationMap[String(loc.name).toLowerCase().trim()] = infoObj;
      }
    });

    const resolveChargerNameOnly = (cId, chg, sId, stName) => {
      if (chg?.name && chg.name.trim()) {
        const cType = chg.type || chg.chargerType;
        return cType && !chg.name.toLowerCase().includes(String(cType).toLowerCase())
          ? `${chg.name.trim()} (${cType})`
          : chg.name.trim();
      }
      if (chg?.chargerName && chg.chargerName.trim()) return chg.chargerName.trim();
      if (chg?.model && chg.model.trim()) return `${chg.model.trim()}${chg.type ? ` (${chg.type})` : ' Charger'}`;
      if (chg?.id) return Number.isNaN(Number(chg.id)) ? String(chg.id) : `Charger #${chg.id}`;

      const str = String(cId || '').trim();
      if (str && !['--', 'null', 'undefined', 'N/A'].includes(str) && !str.toUpperCase().includes('ALL_STATIONS') && str.toLowerCase() !== 'all chargers') {
        const mapped = chargerMap[str] || chargerMap[str.toLowerCase()] || chargerMap[str.toUpperCase()];
        if (mapped?.name) {
          const mType = mapped.type || mapped.chargerType;
          return mType && !mapped.name.toLowerCase().includes(String(mType).toLowerCase())
            ? `${mapped.name.trim()} (${mType})`
            : mapped.name.trim();
        }
        if (mapped?.chargerName) return mapped.chargerName.trim();
        if (mapped?.model) return `${mapped.model.trim()}${mapped.type ? ` (${mapped.type})` : ' Charger'}`;
        if (str.toLowerCase().startsWith('chg-') || str.toLowerCase().startsWith('charger-')) {
          const num = str.match(/\d+$/)?.[0];
          return num ? `Charger #${Number(num)}` : str.toUpperCase();
        }
        if (!Number.isNaN(Number(str))) return `Charger #${Number(str)}`;
        return str;
      }

      const stationKey = sId ? String(sId) : '';
      const nameKey = stName ? String(stName).toLowerCase().trim() : '';
      const stChargers = (stationKey && chargersByStation[stationKey]) || (nameKey && chargersByStationName[nameKey]) || [];
      if (stChargers.length > 0) {
        const firstChg = stChargers[0];
        if (firstChg.name) {
          const fType = firstChg.type || firstChg.chargerType;
          return fType && !firstChg.name.toLowerCase().includes(String(fType).toLowerCase())
            ? `${firstChg.name.trim()} (${fType})`
            : firstChg.name.trim();
        }
        if (firstChg.chargerName) return firstChg.chargerName.trim();
        if (firstChg.model) return `${firstChg.model.trim()}${firstChg.type ? ` (${firstChg.type})` : ' Charger'}`;
        if (firstChg.id) return Number.isNaN(Number(firstChg.id)) ? String(firstChg.id) : `Charger #${firstChg.id}`;
      }
      return 'Charger #01';
    };

    const completedSet = new Set(['Resolved', 'closed', 'Completed', 'Technician Completed']);

    const activeFromTickets = tickets
      .filter((f) => !completedSet.has(f.status))
      .map((f) => {
        const sId = f.stationId ? String(f.stationId) : '';
        const isAllStations = ['ALL', 'ALL_STATIONS'].includes(sId.toUpperCase()) || String(f.stationName || '').toLowerCase().includes('all stations');
        const stInfo = (sId && !isAllStations) ? stationMap[sId] : null;
        const chgInfo = f.chargerId ? (chargerMap[String(f.chargerId)] || chargerMap[String(f.chargerId).toLowerCase()]) : null;
        const raiser = f.userId ? userMap[String(f.userId)] : (f.contactEmail ? userMap[String(f.contactEmail).toLowerCase()] : null);

        const resolvedName = isAllStations ? 'All Stations (Network Wide)' : (stInfo?.name || f.stationName || (sId ? `Station #${sId}` : 'Main Charging Hub'));
        const resolvedCode = isAllStations ? 'ALL' : (stInfo?.id || sId || 'STN-001');
        const resolvedAddress = isAllStations ? 'Network-wide' : (stInfo?.address || f.stationAddress || 'Station Location');
        const resolvedCharger = isAllStations ? 'All Chargers' : resolveChargerNameOnly(f.chargerId, chgInfo, sId, resolvedName);
        const resolvedPhone = stInfo?.phone || f.contactPhone || 'N/A';
        const resolvedEmail = stInfo?.email || f.contactEmail || getBrandConfig().supportEmail;
        const resolvedPerson = stInfo?.contactPerson || 'Station Operator';

        const rawStatus = String(f.status || '').toLowerCase();
        const normalizedStatus = (rawStatus === 'open' || rawStatus === 'assigned')
          ? 'Assigned'
          : ((rawStatus === 'in_progress' || rawStatus === 'in progress' || rawStatus === 'accepted') ? 'In Progress' : (f.status || 'Assigned'));

        return {
          id: f.id,
          ticketId: f.id,
          charger: resolvedCharger,
          chargerId: resolvedCharger,
          chargerName: resolvedCharger,
          rawChargerId: f.chargerId || null,
          chargerModel: chgInfo?.model || chgInfo?.name || 'Standard EVSE',
          chargerType: chgInfo?.type || 'AC / DC Fast',
          chargerPower: chgInfo?.power ? `${chgInfo.power} kW` : (chgInfo?.powerLabel || 'Standard Power'),
          chargerSerialNumber: chgInfo?.serialNumber || chgInfo?.ocppId || 'N/A',
          connectorType: chgInfo?.connectorType ? (typeof chgInfo.connectorType === 'object' ? JSON.stringify(chgInfo.connectorType) : String(chgInfo.connectorType)) : (chgInfo?.connectorStandard || 'Standard Gun'),
          chargerStatus: chgInfo?.status || 'Faulty',
          stationId: sId || '--',
          stationCode: resolvedCode,
          category: f.category || 'Maintenance',
          subCategory: f.subCategory || '',
          errorCode: f.errorCode || f.subCategory || f.category || 'ERR-FLT',
          transactionId: f.transactionId || null,
          stationName: resolvedName,
          stationAddress: resolvedAddress,
          address: resolvedAddress,
          priority: String(f.priority || 'MEDIUM').toUpperCase(),
          status: normalizedStatus,
          description: f.description || f.subject || '--',
          attachment: f.attachment || null,
          contactEmail: resolvedEmail,
          contactPhone: resolvedPhone,
          mobileNumber: resolvedPhone,
          stationContactNumber: resolvedPhone,
          stationMobile: resolvedPhone,
          contactPerson: resolvedPerson,
          stationContactPerson: resolvedPerson,
          raisedByName: raiser?.name || raiser?.fullName || f.contactPerson || (f.contactEmail ? f.contactEmail.split('@')[0] : 'EV User'),
          raisedByPhone: raiser?.mobile || raiser?.phone || f.contactPhone || 'N/A',
          raisedByEmail: raiser?.email || f.contactEmail || 'N/A',
          raisedByRole: raiser?.role ? String(raiser.role).toUpperCase() : (f.tenantId ? 'STATION_OWNER' : 'EV_USER'),
          raisedByUserId: f.userId || 'N/A',
          createdAt: f.createdAt,
          reportedAt: f.createdAt,
        };
      });

    const activeFromFaults = techFaults
      .filter((f) => !completedSet.has(f.status))
      .map((f) => {
        const sId = f.stationId ? String(f.stationId) : '';
        const isAllStations = ['ALL', 'ALL_STATIONS'].includes(sId.toUpperCase()) || String(f.stationName || '').toLowerCase().includes('all stations');
        const stInfo = sId ? stationMap[sId] : null;
        const chgInfo = f.chargerId ? (chargerMap[String(f.chargerId)] || chargerMap[String(f.chargerId).toLowerCase()]) : null;
        const resolvedName = f.station ? f.station.name : (stInfo?.name || (sId ? `Station #${sId}` : 'Station Hub'));
        const resolvedCode = stInfo?.id || sId || 'STN-001';
        const resolvedAddress = stInfo?.address || 'Station Location';
        const resolvedCharger = isAllStations ? 'All Chargers' : resolveChargerNameOnly(f.chargerId, chgInfo, sId, resolvedName);
        const resolvedPhone = stInfo?.phone || f.contactPhone || 'N/A';

        return {
          id: f.id,
          ticketId: f.id,
          charger: resolvedCharger,
          chargerId: resolvedCharger,
          chargerName: resolvedCharger,
          rawChargerId: f.chargerId || null,
          chargerModel: chgInfo?.model || chgInfo?.name || 'Standard EVSE',
          chargerType: chgInfo?.type || 'AC / DC Fast',
          chargerPower: chgInfo?.power ? `${chgInfo.power} kW` : (chgInfo?.powerLabel || 'Standard Power'),
          chargerSerialNumber: chgInfo?.serialNumber || chgInfo?.ocppId || 'N/A',
          connectorType: chgInfo?.connectorType ? (typeof chgInfo.connectorType === 'object' ? JSON.stringify(chgInfo.connectorType) : String(chgInfo.connectorType)) : (chgInfo?.connectorStandard || 'Standard Gun'),
          chargerStatus: chgInfo?.status || 'Faulty',
          stationId: sId || '--',
          stationCode: resolvedCode,
          category: 'Charger Fault',
          subCategory: f.errorCode || '',
          errorCode: f.errorCode || 'ERR-FLT',
          transactionId: null,
          stationName: resolvedName,
          stationAddress: resolvedAddress,
          address: resolvedAddress,
          priority: String(f.priority || 'MEDIUM').toUpperCase(),
          status: f.status === 'open' ? 'Assigned' : (f.status === 'in_progress' ? 'In Progress' : (f.status || 'Assigned')),
          description: f.description || '--',
          attachment: null,
          contactEmail: stInfo?.email || f.contactEmail || getBrandConfig().supportEmail,
          contactPhone: resolvedPhone,
          mobileNumber: resolvedPhone,
          stationContactNumber: resolvedPhone,
          stationMobile: resolvedPhone,
          contactPerson: stInfo?.contactPerson || 'Station Manager',
          stationContactPerson: stInfo?.contactPerson || 'Station Manager',
          raisedByName: 'System Alert',
          raisedByPhone: 'N/A',
          raisedByEmail: getBrandConfig().supportEmail,
          raisedByRole: 'SYSTEM',
          createdAt: f.reportedAt || f.createdAt,
          reportedAt: f.reportedAt || f.createdAt,
        };
      });

    const allResolvedIds = Array.from(new Set([
      ...tickets.map((t) => t.id),
      ...tickets.map((t) => String(t.id).replace(/^#/, '').replace(/^TKT-/, '')),
      ...tickets.map((t) => `TKT-${String(t.id).replace(/^#/, '').replace(/^TKT-/, '')}`),
      ...techFaults.map((f) => f.id),
      ...techFaults.map((f) => String(f.id).replace(/^#/, '').replace(/^TKT-/, '')),
      ...techFaults.map((f) => `TKT-${String(f.id).replace(/^#/, '').replace(/^TKT-/, '')}`),
    ].filter(Boolean)));

    const serviceReports = allResolvedIds.length > 0
      ? await TechnicianServiceReport.findAll({
        where: { [Op.or]: [{ faultId: { [Op.in]: allResolvedIds } }, { id: { [Op.in]: allResolvedIds } }] },
        orderBy: [['createdAt', 'DESC']],
      }).catch(() => [])
      : [];

    const reportMap = {};
    serviceReports.forEach((rep) => {
      if (rep.faultId) {
        const fid = String(rep.faultId);
        reportMap[fid] = rep;
        reportMap[fid.replace(/^#/, '')] = rep;
        reportMap[fid.replace(/^TKT-/, '')] = rep;
        reportMap[`TKT-${fid.replace(/^#/, '').replace(/^TKT-/, '')}`] = rep;
      }
      if (rep.id) {
        const rid = String(rep.id);
        reportMap[rid] = rep;
        reportMap[rid.replace(/^#/, '')] = rep;
        reportMap[rid.replace(/^TKT-/, '')] = rep;
        reportMap[`TKT-${rid.replace(/^#/, '').replace(/^TKT-/, '')}`] = rep;
      }
    });

    const resolvedFromTickets = tickets
      .filter((f) => completedSet.has(f.status))
      .map((f) => {
        const sId = f.stationId ? String(f.stationId) : '';
        const stInfo = sId ? stationMap[sId] : null;
        const chgInfo = f.chargerId ? chargerMap[String(f.chargerId)] : null;
        const raiser = f.userId ? userMap[String(f.userId)] : (f.contactEmail ? userMap[String(f.contactEmail).toLowerCase()] : null);
        const report = reportMap[String(f.id)] || null;

        const rawBefore = report?.beforePhotos || (f.attachment ? [f.attachment] : []);
        const beforePhotos = Array.isArray(rawBefore) ? rawBefore : (rawBefore ? [rawBefore] : []);
        const rawAfter = report?.afterPhotos || [];
        const afterPhotos = Array.isArray(rawAfter) ? rawAfter : (rawAfter ? [rawAfter] : []);

        const msgs = Array.isArray(f.messages) ? f.messages : [];
        const acceptMsg = msgs.slice().reverse().find((m) => m.acceptedAt || m.status === 'In Progress' || (m.text && m.text.toLowerCase().includes('accepted')));
        const acceptedAt = acceptMsg?.acceptedAt || acceptMsg?.timestamp || null;
        const completeMsg = msgs.slice().reverse().find((m) => m.completedAt || m.status === 'Technician Completed' || (m.text && m.text.toLowerCase().includes('completed')));
        const completedAt = completeMsg?.completedAt || completeMsg?.timestamp || f.updatedAt || f.createdAt;
        const resolvedPhone = stInfo?.phone || f.contactPhone || 'N/A';

        return {
          id: f.id,
          ticketId: f.id,
          chargerId: chgInfo?.name || chgInfo?.model || f.chargerId || (sId ? `CHG-${sId}-01` : 'CHG-01'),
          rawChargerId: f.chargerId || null,
          chargerModel: chgInfo?.model || chgInfo?.name || 'Standard EVSE',
          chargerType: chgInfo?.type || 'AC / DC Fast',
          chargerPower: chgInfo?.power ? `${chgInfo.power} kW` : (chgInfo?.powerLabel || 'Standard Power'),
          chargerSerialNumber: chgInfo?.serialNumber || chgInfo?.ocppId || 'N/A',
          connectorType: chgInfo?.connectorType ? (typeof chgInfo.connectorType === 'object' ? JSON.stringify(chgInfo.connectorType) : String(chgInfo.connectorType)) : (chgInfo?.connectorStandard || 'Standard Gun'),
          stationId: sId || '--',
          stationCode: stInfo?.id || sId || 'STN-001',
          stationName: stInfo?.name || f.stationName || (sId ? `Station #${sId}` : 'Station Hub'),
          stationAddress: stInfo?.address || f.stationAddress || 'Station Service Area',
          address: stInfo?.address || f.stationAddress || 'Station Service Area',
          contactPerson: stInfo?.contactPerson || 'Station Operator',
          stationContactPerson: stInfo?.contactPerson || 'Station Operator',
          contactPhone: resolvedPhone,
          mobileNumber: resolvedPhone,
          stationContactNumber: resolvedPhone,
          stationMobile: resolvedPhone,
          raisedByName: raiser?.name || raiser?.fullName || f.contactPerson || (f.contactEmail ? f.contactEmail.split('@')[0] : 'EV User'),
          raisedByPhone: raiser?.mobile || raiser?.phone || f.contactPhone || 'N/A',
          raisedByEmail: raiser?.email || f.contactEmail || 'N/A',
          raisedByRole: raiser?.role ? String(raiser.role).toUpperCase() : (f.tenantId ? 'STATION_OWNER' : 'EV_USER'),
          raisedByUserId: f.userId || 'N/A',
          errorCode: f.subCategory || f.category || '--',
          priority: String(f.priority || 'MEDIUM').toUpperCase(),
          status: f.status === 'Technician Completed' ? 'Technician Completed' : 'Resolved',
          createdAt: f.createdAt,
          reportedAt: f.createdAt,
          acceptedAt,
          completedAt,
          resolvedAt: completedAt,
          updatedAt: f.updatedAt || f.createdAt,
          description: report?.issue || f.description || f.subject || '--',
          notes: cleanTechNotes(report?.notes || f.notes || f.resolution || ''),
          resolution: cleanTechNotes(report?.resolution || f.resolution || f.notes || ''),
          rootCause: cleanTechNotes(report?.notes || f.notes || report?.resolution || f.resolution) || 'Inspection and maintenance completed.',
          beforePhotos,
          afterPhotos,
          partsReplaced: report?.partsReplaced || '',
          hasPhotos: beforePhotos.length > 0 || afterPhotos.length > 0,
          serviceReport: report || null,
        };
      });

    const resolvedFromFaults = techFaults
      .filter((f) => completedSet.has(f.status))
      .map((f) => {
        const sId = f.stationId ? String(f.stationId) : '';
        const stInfo = sId ? stationMap[sId] : null;
        const report = reportMap[String(f.id)] || null;
        const rawBefore = report?.beforePhotos || [];
        const beforePhotos = Array.isArray(rawBefore) ? rawBefore : (rawBefore ? [rawBefore] : []);
        const rawAfter = report?.afterPhotos || [];
        const afterPhotos = Array.isArray(rawAfter) ? rawAfter : (rawAfter ? [rawAfter] : []);
        const resolvedPhone = f.station?.contactPhone || stInfo?.phone || f.contactPhone || 'N/A';

        return {
          id: f.id,
          ticketId: f.id,
          chargerId: f.chargerId || (sId ? `CHG-${sId}-01` : 'CHG-01'),
          stationId: sId || '--',
          stationCode: stInfo?.id || sId || 'STN-001',
          stationName: f.station ? f.station.name : (stInfo?.name || (sId ? `Station #${sId}` : 'Station Hub')),
          stationAddress: f.station?.address || stInfo?.address || f.stationAddress || 'Station Service Area',
          address: f.station?.address || stInfo?.address || f.stationAddress || 'Station Service Area',
          contactPerson: f.station?.contactPerson || stInfo?.contactPerson || 'Station Operator',
          stationContactPerson: f.station?.contactPerson || stInfo?.contactPerson || 'Station Operator',
          contactPhone: resolvedPhone,
          mobileNumber: resolvedPhone,
          stationContactNumber: resolvedPhone,
          stationMobile: resolvedPhone,
          raisedByName: 'System Alert',
          raisedByPhone: 'N/A',
          raisedByEmail: getBrandConfig().supportEmail,
          raisedByRole: 'SYSTEM',
          errorCode: f.errorCode || '--',
          priority: String(f.priority || 'MEDIUM').toUpperCase(),
          status: f.status === 'Technician Completed' ? 'Technician Completed' : 'Resolved',
          createdAt: f.reportedAt || f.createdAt,
          reportedAt: f.reportedAt || f.createdAt,
          acceptedAt: f.reportedAt || f.createdAt,
          completedAt: f.updatedAt || f.reportedAt || f.createdAt,
          resolvedAt: f.updatedAt || f.reportedAt || f.createdAt,
          updatedAt: f.updatedAt || f.reportedAt || f.createdAt,
          description: report?.issue || f.description || '--',
          notes: cleanTechNotes(report?.notes || f.notes || f.resolution || ''),
          resolution: cleanTechNotes(report?.resolution || f.resolution || f.notes || ''),
          rootCause: cleanTechNotes(report?.notes || f.notes || report?.resolution || f.resolution) || 'Maintenance check and repair completed.',
          beforePhotos,
          afterPhotos,
          partsReplaced: report?.partsReplaced || '',
          hasPhotos: beforePhotos.length > 0 || afterPhotos.length > 0,
          serviceReport: report || null,
        };
      });

    const history = [...resolvedFromTickets, ...resolvedFromFaults].sort((a, b) => {
      if (a.status === 'Technician Completed' && b.status !== 'Technician Completed') return -1;
      if (b.status === 'Technician Completed' && a.status !== 'Technician Completed') return 1;
      return new Date(b.updatedAt || b.reportedAt || b.createdAt || 0).getTime()
        - new Date(a.updatedAt || a.reportedAt || a.createdAt || 0).getTime();
    });

    return { activeFaults: [...activeFromTickets, ...activeFromFaults], history };
  }

  async getHistoryById(id) {
    const { SupportTicket, TechnicianFault, TechnicianServiceReport, Station, User, Charger } = this.models;
    const cleanId = String(id).replace(/^#/, '').replace(/^TKT-/, '');

    let ticket = await SupportTicket.findByPk(id).catch(() => null);
    if (!ticket && cleanId !== id) ticket = await SupportTicket.findByPk(cleanId).catch(() => null);
    if (!ticket) {
      ticket = await SupportTicket.findOne({
        where: { [Op.or]: [{ id }, { id: cleanId }, { id: `#${cleanId}` }, { id: `TKT-${cleanId}` }] },
      }).catch(() => null);
    }

    let fault = null;
    if (!ticket) fault = await TechnicianFault.findByPk(id).catch(() => null);

    const report = await TechnicianServiceReport.findOne({
      where: {
        [Op.or]: [
          { id }, { id: cleanId }, { id: `#${cleanId}` }, { id: `TKT-${cleanId}` },
          { faultId: id }, { faultId: cleanId }, { faultId: `#${cleanId}` }, { faultId: `TKT-${cleanId}` },
        ],
      },
      orderBy: [['createdAt', 'DESC']],
    }).catch(() => null);

    if (!ticket && !fault && !report) throw createHttpError('Job details not found', 404);

    const item = ticket || fault || report;
    const sId = item.stationId ? String(item.stationId) : '';
    let station = null;
    let stationOwner = null;
    if (sId) {
      station = await Station.findByPk(sId).catch(() => null);
      if (!station) station = await Station.findOne({ where: { name: sId } }).catch(() => null);
      if (!station && !Number.isNaN(Number(sId))) station = await this.Location.findByPk(Number(sId)).catch(() => null);
      if (station?.ownerId) stationOwner = await User.findByPk(station.ownerId).catch(() => null);
      if (!stationOwner && (station?.ownerName || station?.contactPerson)) {
        const targetName = station?.ownerName || station?.contactPerson;
        stationOwner = await User.findOne({
          where: { [Op.or]: [{ role: 'STATION_OWNER', name: targetName }, { name: targetName }, { email: targetName }] },
        }).catch(() => null);
      }
    }

    let raiser = null;
    if (ticket?.userId) raiser = await User.findByPk(ticket.userId).catch(() => null);
    else if (ticket?.contactEmail) raiser = await User.findOne({ where: { email: ticket.contactEmail } }).catch(() => null);

    const stationContactPerson = stationOwner?.name || stationOwner?.fullName || station?.ownerName || station?.contactPerson || 'Station Owner';
    let stationPhone = '';
    if (isValidPhone(stationOwner?.mobile)) stationPhone = stationOwner.mobile;
    else if (isValidPhone(stationOwner?.phone)) stationPhone = stationOwner.phone;
    else if (isValidPhone(station?.contactNumber)) stationPhone = station.contactNumber;
    else if (isValidPhone(station?.phone)) stationPhone = station.phone;
    else if (isValidPhone(station?.mobileNumber)) stationPhone = station.mobileNumber;
    else if (isValidPhone(station?.contactPhone)) stationPhone = station.contactPhone;

    if (!isValidPhone(stationPhone)) {
      if (isValidPhone(ticket?.contactPhone)) stationPhone = ticket.contactPhone;
      else if (isValidPhone(ticket?.mobileNumber)) stationPhone = ticket.mobileNumber;
    }

    if (!isValidPhone(stationPhone) && (stationOwner?.name || station?.ownerName || station?.contactPerson)) {
      const targetName = stationOwner?.name || station?.ownerName || station?.contactPerson;
      const matchingOwner = await User.findOne({ where: { name: { [Op.like]: `%${targetName}%` } } }).catch(() => null);
      if (matchingOwner && isValidPhone(matchingOwner.mobile || matchingOwner.phone)) {
        stationPhone = matchingOwner.mobile || matchingOwner.phone;
      }
    }

    const finalStationPhone = isValidPhone(stationPhone) ? stationPhone : 'N/A';
    const stationAddress = formatCleanAddress(station?.address, station?.city);

    const raisedByName = raiser?.name || raiser?.fullName || ticket?.contactPerson || (ticket?.contactEmail ? ticket.contactEmail.split('@')[0] : 'EV User');
    const raisedByPhone = isValidPhone(raiser?.mobile)
      ? raiser.mobile
      : (isValidPhone(raiser?.phone) ? raiser.phone : (isValidPhone(ticket?.contactPhone) ? ticket.contactPhone : (isValidPhone(ticket?.mobileNumber) ? ticket.mobileNumber : 'N/A')));
    const raisedByEmail = raiser?.email || ticket?.contactEmail || '';
    const raisedByRole = raiser?.role ? String(raiser.role).toUpperCase() : (ticket?.tenantId ? 'STATION_OWNER' : 'EV_USER');

    const msgs = Array.isArray(item.messages) ? item.messages : [];
    const noteMsg = msgs.slice().reverse().find((m) => (m.beforePhotos && m.beforePhotos.length > 0) || (m.afterPhotos && m.afterPhotos.length > 0) || m.beforePhoto || m.afterPhoto);
    const msgBefore = noteMsg?.beforePhotos || (noteMsg?.beforePhoto ? [noteMsg.beforePhoto] : []);
    const msgAfter = noteMsg?.afterPhotos || (noteMsg?.afterPhoto ? [noteMsg.afterPhoto] : []);

    const rawBefore = (report?.beforePhotos && report.beforePhotos.length > 0)
      ? report.beforePhotos
      : (msgBefore.length > 0 ? msgBefore : (ticket?.attachment ? [ticket.attachment] : []));
    const beforePhotos = Array.isArray(rawBefore) ? rawBefore : (rawBefore ? [rawBefore] : []);
    const rawAfter = (report?.afterPhotos && report.afterPhotos.length > 0) ? report.afterPhotos : (msgAfter.length > 0 ? msgAfter : []);
    const afterPhotos = Array.isArray(rawAfter) ? rawAfter : (rawAfter ? [rawAfter] : []);
    const partsReplaced = report?.partsReplaced || '';

    const acceptMsg = msgs.slice().reverse().find((m) => m.acceptedAt || m.status === 'In Progress' || (m.text && m.text.toLowerCase().includes('accepted')));
    const acceptedAt = acceptMsg?.acceptedAt || acceptMsg?.timestamp || null;
    const completeMsg = msgs.slice().reverse().find((m) => m.completedAt || m.status === 'Technician Completed' || (m.text && m.text.toLowerCase().includes('completed')));
    const completedAt = completeMsg?.completedAt || completeMsg?.timestamp || item.updatedAt || item.createdAt;
    const timeTaken = calculateDuration(acceptedAt || item.createdAt || item.reportedAt, completedAt || item.updatedAt || item.createdAt);

    const isStationOnly = !item.chargerId || ['ALL', 'ALL_CHARGERS', '--'].includes(String(item.chargerId).toUpperCase());
    let resolvedCharger = null;
    if (item.chargerId && !isStationOnly) {
      const rawCId = String(item.chargerId).trim();
      resolvedCharger = await Charger.findByPk(rawCId).catch(() => null);
      if (!resolvedCharger) {
        resolvedCharger = await Charger.findOne({
          where: {
            [Op.or]: [
              { id: rawCId },
              { ocppConnectionName: rawCId },
              { customId: rawCId },
              { chargePointId: rawCId },
              { name: rawCId },
            ],
          },
        }).catch(() => null);
      }
    }

    let chargerDisplayName = isStationOnly ? 'Station Maintenance' : 'EV Charger';
    if (resolvedCharger) {
      const cName = resolvedCharger.name || resolvedCharger.chargerName || resolvedCharger.title;
      const cType = resolvedCharger.type || resolvedCharger.chargerType;
      if (cName) {
        chargerDisplayName = cType && !cName.toLowerCase().includes(String(cType).toLowerCase()) ? `${cName} (${cType})` : cName;
      } else if (resolvedCharger.model) {
        chargerDisplayName = `${resolvedCharger.model}${cType ? ` (${cType})` : ''}`;
      } else if (resolvedCharger.id) {
        chargerDisplayName = `Charger #${resolvedCharger.id}`;
      }
    } else if (item.chargerName && item.chargerName !== '--') {
      chargerDisplayName = item.chargerName;
    } else if (item.charger && item.charger !== '--' && Number.isNaN(Number(item.charger))) {
      chargerDisplayName = item.charger;
    } else if (item.chargerId && !isStationOnly) {
      const rawCId = String(item.chargerId).trim();
      if (Number.isNaN(Number(rawCId)) && !rawCId.toLowerCase().startsWith('chg-') && !rawCId.toLowerCase().startsWith('charger-')) {
        chargerDisplayName = rawCId;
      } else if (rawCId.toLowerCase().startsWith('chg-') || rawCId.toLowerCase().startsWith('charger-')) {
        chargerDisplayName = rawCId.toUpperCase();
      } else if (!Number.isNaN(Number(rawCId))) {
        chargerDisplayName = `Charger #${rawCId}`;
      } else {
        chargerDisplayName = rawCId;
      }
    }

    const jobDetail = {
      id: item.id,
      ticketId: item.id,
      stationName: station?.name || (sId ? `Station #${sId}` : 'Main Charging Hub'),
      stationCode: station?.id || sId || 'STN-001',
      address: stationAddress,
      stationAddress,
      contactPerson: stationContactPerson,
      stationContactPerson,
      mobileNumber: finalStationPhone,
      contactPhone: finalStationPhone,
      stationMobile: finalStationPhone,
      stationContactNumber: finalStationPhone,
      stationEmail: stationOwner?.email || station?.email || getBrandConfig().supportEmail,
      raisedByName: raisedByName || 'EV User',
      raisedByPhone,
      raisedByEmail: raisedByEmail || 'N/A',
      raisedByRole: raisedByRole || 'EV User',
      raisedByUserId: ticket?.userId || 'N/A',
      chargerId: item.chargerId || null,
      rawChargerId: item.chargerId || null,
      chargerName: chargerDisplayName,
      charger: chargerDisplayName,
      targetType: isStationOnly ? 'STATION' : 'CHARGER',
      priority: String(item.priority || 'MEDIUM').toUpperCase(),
      severity: String(item.priority || 'MEDIUM').toUpperCase(),
      status: item.status === 'Technician Completed' ? 'Technician Completed' : (item.status || 'Resolved'),
      reportedIssue: item.subject || item.title || item.issue || report?.issue || item.description || 'Fault reported at charging station',
      description: item.description || item.subject || report?.issue || 'Fault reported at charging station',
      errorCode: item.subCategory || item.category || item.errorCode || '--',
      rootCause: item.description || ticket?.description || item.category || ticket?.category || item.subCategory || ticket?.subCategory || item.subject || 'Inspection and maintenance completed.',
      technicianNote: report?.technicianNote || report?.notes || report?.resolution || cleanTechNotes(item.resolution || item.notes) || '--',
      notes: report?.technicianNote || report?.notes || report?.resolution || cleanTechNotes(item.resolution || item.notes) || '',
      resolution: report?.technicianNote || report?.notes || report?.resolution || cleanTechNotes(item.resolution || item.notes) || 'Service and safety checks verified by field technician.',
      resolutions: (report?.technicianNote || report?.notes || report?.resolution)
        ? [cleanTechNotes(report.technicianNote || report.notes || report.resolution)]
        : [(cleanTechNotes(item.resolution || item.notes) || 'Service and safety checks verified by field technician.')],
      partsReplaced,
      partsUsed: partsReplaced ? [{ name: partsReplaced, qty: 1 }] : [],
      beforePhotos,
      afterPhotos,
      hasPhotos: beforePhotos.length > 0 || afterPhotos.length > 0,
      serviceReport: report || null,
      timeTaken,
      resolvedDate: completedAt ? new Date(completedAt).toLocaleDateString() : (item.updatedAt || item.createdAt ? new Date(item.updatedAt || item.createdAt).toLocaleDateString() : '-'),
      createdAt: item.createdAt || item.reportedAt,
      acceptedAt,
      completedAt,
      resolvedAt: completedAt,
      updatedAt: item.updatedAt || item.createdAt,
    };

    return { job: jobDetail, ...jobDetail };
  }

  async performFaultAction(req) {
    const { SupportTicket } = this.models;
    const { id, status } = req?.body || {};
    const user = await this.getTechnician(req);
    const fault = await SupportTicket.findByPk(id);
    if (!fault) throw createHttpError('Fault not found.', 404);

    let finalStatus = status;
    const currentMsgs = Array.isArray(fault.messages) ? [...fault.messages] : [];
    if (['Resolved', 'Completed', 'Technician Completed'].includes(status)) {
      finalStatus = 'Technician Completed';
      currentMsgs.push({
        type: 'STATUS_CHANGE',
        sender: user?.name || user?.email || 'Technician',
        text: 'Job completed by technician',
        timestamp: new Date().toISOString(),
        status: 'Technician Completed',
        completedAt: new Date().toISOString(),
      });
      await this._notifySuperAdminsOnJobCompletion(id, user, fault.stationId);
    } else if (status === 'Accepted' || status === 'In Progress') {
      finalStatus = 'In Progress';
      currentMsgs.push({
        type: 'STATUS_CHANGE',
        sender: user?.name || user?.email || 'Technician',
        text: 'Job accepted and started by technician',
        timestamp: new Date().toISOString(),
        status: 'In Progress',
        acceptedAt: new Date().toISOString(),
      });
    }

    await SupportTicket.updateByPk(fault.id, { status: finalStatus, messages: currentMsgs });
    return { message: `Fault status updated to ${finalStatus}.`, status: finalStatus };
  }

  async acceptFault(id) {
    const { SupportTicket } = this.models;
    const fault = await SupportTicket.findByPk(id);
    if (!fault) throw createHttpError('Fault not found.', 404);

    const currentMsgs = Array.isArray(fault.messages) ? [...fault.messages] : [];
    currentMsgs.push({
      type: 'STATUS_CHANGE',
      sender: 'Technician',
      text: 'Job accepted and started by technician',
      timestamp: new Date().toISOString(),
      status: 'In Progress',
      acceptedAt: new Date().toISOString(),
    });
    await SupportTicket.updateByPk(fault.id, { status: 'In Progress', messages: currentMsgs });
    return { success: true, message: 'Job accepted and marked In Progress.', status: 'In Progress' };
  }

  async completeFault(req, id, { resolveMode = false } = {}) {
    const { SupportTicket } = this.models;
    const bodyData = req?.body || {};
    const techNote = bodyData.technicianNote || bodyData.notes || bodyData.resolution || 'Job completed by technician';
    const beforePhotos = bodyData.beforePhotos || (bodyData.beforePhoto ? [bodyData.beforePhoto] : []);
    const afterPhotos = bodyData.afterPhotos || (bodyData.afterPhoto ? [bodyData.afterPhoto] : []);

    const user = await this.getTechnician(req);
    const fault = await SupportTicket.findByPk(id);
    if (!fault) throw createHttpError('Fault not found.', 404);

    const currentMsgs = Array.isArray(fault.messages) ? [...fault.messages] : [];
    currentMsgs.push({
      type: 'TECHNICIAN_NOTE',
      sender: user?.name || user?.email || 'Technician',
      text: techNote,
      note: techNote,
      beforePhotos,
      afterPhotos,
      timestamp: new Date().toISOString(),
      status: 'Technician Completed',
      completedAt: new Date().toISOString(),
    });

    await SupportTicket.updateByPk(fault.id, { status: 'Technician Completed', messages: currentMsgs });
    await this._notifySuperAdminsOnJobCompletion(id, user, fault.stationId);

    if (resolveMode) {
      return { message: 'Fault marked completed by technician. Super Admin notified for review.', status: 'Technician Completed' };
    }
    return { success: true, message: 'Job marked completed by technician. Super Admin notified for final resolution.', status: 'Technician Completed' };
  }

  async escalateFault(id, body = {}, { fromBody = false } = {}) {
    const { SupportTicket } = this.models;
    const faultId = fromBody ? body?.faultId : id;
    const reason = body?.reason;
    if (fromBody && !faultId) throw createHttpError('faultId is required in body.', 400);
    if (!reason) throw createHttpError('Reason is required for escalation.', 400);

    const fault = await SupportTicket.findByPk(faultId);
    if (!fault) throw createHttpError('Fault not found.', 404);

    await SupportTicket.updateByPk(fault.id, { status: 'Escalated' });
    return { message: 'Fault escalated successfully.' };
  }

  // ---------------------------------------------------------------------------
  // CHECKLIST, SERVICE REPORTS, INVENTORY & HISTORY
  // ---------------------------------------------------------------------------

  async submitChecklist(body = {}) {
    const { TechnicianInspectionChecklist, TechnicianFault } = this.models;
    const { faultId, technicianId, items, technicianRemarks, photos } = body || {};
    if (!faultId || !technicianId || !items) {
      throw createHttpError('FaultId, technicianId, and items checklist are required.', 400);
    }

    const now = new Date();
    const checklist = await TechnicianInspectionChecklist.create({
      faultId,
      technicianId,
      items,
      technicianRemarks: technicianRemarks || '',
      photos: photos || [],
      completedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    const fault = await TechnicianFault.findByPk(faultId).catch(() => null);
    if (fault) await TechnicianFault.updateByPk(fault.id, { status: 'In Progress' }).catch(() => {});

    return { message: 'Checklist submitted successfully.', checklist };
  }

  async submitServiceReport(req) {
    const { TechnicianServiceReport, TechnicianFault, SupportTicket } = this.models;
    const data = req?.body || {};
    const techNote = data.technicianNote || data.resolution || data.notes || '';
    if (!data.id || (!techNote && !data.issue)) {
      throw createHttpError('Missing required technician note for Service Report.', 400);
    }

    const user = await this.getTechnician(req);
    const numStationId = parseInt(String(data.stationId), 10) || 1;
    const cleanFaultId = data.faultId ? String(data.faultId).replace(/^#/, '').replace(/^TKT-/, '') : null;

    const reportPayload = {
      stationId: numStationId,
      chargerId: String(data.chargerId || 'CHG-01'),
      issue: data.issue || 'Technician Service Report',
      resolution: techNote,
      technicianNote: techNote,
      partsReplaced: Array.isArray(data.partsReplaced) ? data.partsReplaced.join(', ') : (data.partsReplaced || 'None'),
      notes: techNote,
      beforePhotos: Array.isArray(data.beforePhotos) ? data.beforePhotos : (data.beforePhotos ? [data.beforePhotos] : []),
      afterPhotos: Array.isArray(data.afterPhotos) ? data.afterPhotos : (data.afterPhotos ? [data.afterPhotos] : []),
      responseTime: data.responseTime || '30 mins',
      repairTime: data.repairTime || '45 mins',
      downtime: data.downtime || '1 hr 15 mins',
      slaStatus: data.slaStatus || 'Met',
      jobRating: data.jobRating || null,
      customerFeedback: data.customerFeedback || '',
      timeline: data.timeline || [],
    };

    const existingReport = await TechnicianServiceReport.findOne({
      where: {
        [Op.or]: [
          { id: data.id },
          ...(data.faultId ? [{ faultId: data.faultId }, { faultId: cleanFaultId }, { faultId: `#${cleanFaultId}` }, { faultId: `TKT-${cleanFaultId}` }] : []),
        ],
      },
    }).catch(() => null);

    let report;
    if (existingReport) {
      report = await TechnicianServiceReport.updateByPk(existingReport.id, reportPayload) || { ...existingReport, ...reportPayload };
    } else {
      report = await TechnicianServiceReport.create({
        id: data.id,
        faultId: data.faultId || null,
        ...reportPayload,
        createdAt: new Date(),
      });
    }

    if (data.faultId) {
      const idVariants = [
        { id: data.faultId },
        { id: cleanFaultId },
        { id: `#${cleanFaultId}` },
        { id: `TKT-${cleanFaultId}` },
      ];
      const [fault, ticket] = await Promise.all([
        TechnicianFault.findOne({ where: { [Op.or]: idVariants } }).catch(() => null),
        SupportTicket.findOne({ where: { [Op.or]: idVariants } }).catch(() => null),
      ]);
      if (fault) await TechnicianFault.updateByPk(fault.id, { status: 'Technician Completed' }).catch(() => {});
      if (ticket) {
        const currentMsgs = Array.isArray(ticket.messages) ? [...ticket.messages] : [];
        currentMsgs.push({
          type: 'TECHNICIAN_NOTE',
          sender: user?.name || user?.email || 'Technician',
          text: techNote,
          note: techNote,
          beforePhotos: reportPayload.beforePhotos,
          afterPhotos: reportPayload.afterPhotos,
          timestamp: new Date().toISOString(),
          status: 'Technician Completed',
          completedAt: new Date().toISOString(),
        });
        await SupportTicket.updateByPk(ticket.id, { status: 'Technician Completed', messages: currentMsgs }).catch(() => {});
      }
      await this._notifySuperAdminsOnJobCompletion(data.faultId, user, numStationId);
    }

    return { message: 'Service Report submitted successfully.', report };
  }

  async getInventory(req) {
    const { TechnicianInventoryPart, TechnicianInventoryRequest, TechnicianInventoryUsage } = this.models;
    const user = await this.getTechnician(req);
    if (!user) throw createHttpError('Unauthorized', 401);

    const techKeys = [String(user.id), user.email, user.name].filter(Boolean);
    const [parts, requests, usages] = await Promise.all([
      TechnicianInventoryPart.findAll(),
      TechnicianInventoryRequest.findAll({ where: { technicianId: { [Op.in]: techKeys } }, orderBy: [['createdAt', 'DESC']] }),
      TechnicianInventoryUsage.findAll({ where: { technicianId: { [Op.in]: techKeys } } }).catch(() => []),
    ]);

    const usedPartsCount = usages.reduce((sum, u) => sum + (Number(u.quantityUsed) || 0), 0);
    const pendingRequestsCount = requests.filter((r) => String(r.status || '').toLowerCase() === 'pending').length;
    return { parts, requests, usedPartsCount, pendingRequestsCount };
  }

  async requestInventoryRestock(req) {
    const { TechnicianInventoryRequest } = this.models;
    const user = await this.getTechnician(req);
    const { partName, quantity, priority, reason } = req?.body || {};
    const technicianId = user?.id || req?.body?.technicianId;
    if (!partName || !quantity || !priority || !reason || !technicianId) {
      throw createHttpError('Missing required parameters.', 400);
    }

    const restockRequest = await TechnicianInventoryRequest.create({
      partName,
      quantity,
      priority,
      reason,
      technicianId,
      status: 'Pending',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    return { message: 'Restock request submitted successfully.', restockRequest };
  }

  async logInventoryUsage(req) {
    const { TechnicianInventoryUsage, TechnicianInventoryPart } = this.models;
    const user = await this.getTechnician(req);
    const { partName, quantityUsed, ticketId, notes } = req?.body || {};
    const technicianId = user?.id || req?.body?.technicianId;
    if (!partName || !quantityUsed || !ticketId || !technicianId) {
      throw createHttpError('Missing required parameters.', 400);
    }

    const usage = await TechnicianInventoryUsage.create({
      id: req?.body?.id || `INV-USE-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      partName,
      quantityUsed,
      ticketId,
      notes: notes || '',
      technicianId,
      createdAt: new Date(),
    });

    const part = await TechnicianInventoryPart.findOne({ where: { partName } });
    if (part) {
      await TechnicianInventoryPart.updateByPk(part.id, { quantity: Math.max(0, part.quantity - quantityUsed) });
    }
    return { message: 'Inventory usage logged successfully.', usage };
  }

  async getHistory(req) {
    const { SupportTicket, TechnicianFault, Charger, ChargingStation, Station, User, TechnicianServiceReport } = this.models;
    const user = await this.getTechnician(req);
    if (!user) throw createHttpError('Unauthorized', 401);

    const techKeys = [String(user.id), user.email, user.name].filter(Boolean);
    const resolvedStatuses = ['Resolved', 'resolved', 'Technician Completed', 'technician_completed', 'Completed', 'completed', 'closed', 'Closed'];

    const [tickets, rawTechFaults, allChargersList, allChargingStationsList] = await Promise.all([
      SupportTicket.findAll({ where: { assignedTo: { [Op.in]: techKeys }, status: { [Op.in]: resolvedStatuses } }, orderBy: [['updatedAt', 'DESC']] }).catch(() => []),
      TechnicianFault.findAll({ where: { technicianId: { [Op.in]: techKeys }, status: { [Op.in]: resolvedStatuses } }, orderBy: [['updatedAt', 'DESC']] }).catch(() => []),
      Charger.findAll({ unscoped: true }).catch(() => []),
      ChargingStation.findAll().catch(() => []),
    ]);

    const techFaults = await this._attachLocationStations(rawTechFaults);

    const rawStationIds = Array.from(new Set([...tickets.map((t) => t.stationId), ...techFaults.map((f) => f.stationId)].filter(Boolean)));
    const rawStationNames = Array.from(new Set([...tickets.map((t) => t.stationName || t.station), ...techFaults.map((f) => f.stationName)].filter(Boolean)));
    const rawUserIds = Array.from(new Set([...tickets.map((t) => t.userId), ...techFaults.map((f) => f.reportedBy || f.userId)].filter(Boolean)));

    const stations = (rawStationIds.length > 0 || rawStationNames.length > 0)
      ? await Station.findAll({
        where: {
          [Op.or]: [
            ...(rawStationIds.length > 0 ? [{ id: { [Op.in]: rawStationIds } }] : []),
            { name: { [Op.in]: [...rawStationIds, ...rawStationNames] } },
          ],
        },
      }).catch(() => [])
      : [];

    const chargerMap = {};
    [...allChargersList, ...allChargingStationsList].forEach((c) => {
      const item = toPlain(c);
      const sId = String(item.stationId || '').trim();
      const addKey = (k) => {
        if (!k) return;
        const cleanK = String(k).trim();
        chargerMap[cleanK] = item;
        chargerMap[cleanK.toLowerCase()] = item;
        chargerMap[cleanK.toUpperCase()] = item;
        if (sId) {
          chargerMap[`${sId}_${cleanK}`] = item;
          chargerMap[`${sId}_${cleanK.toLowerCase()}`] = item;
          chargerMap[`${sId}_${cleanK.toUpperCase()}`] = item;
        }
        const m = cleanK.match(/\d+$/);
        if (m) {
          const num = String(Number(m[0]));
          const pad = num.padStart(2, '0');
          chargerMap[num] = item;
          chargerMap[pad] = item;
          chargerMap[`chg-${num}`] = item;
          chargerMap[`chg-${pad}`] = item;
          chargerMap[`charger-${num}`] = item;
          chargerMap[`charger-${pad}`] = item;
          if (sId) {
            chargerMap[`${sId}_${num}`] = item;
            chargerMap[`${sId}_${pad}`] = item;
            chargerMap[`${sId}_chg-${num}`] = item;
            chargerMap[`${sId}_chg-${pad}`] = item;
            chargerMap[`${sId}_charger-${num}`] = item;
            chargerMap[`${sId}_charger-${pad}`] = item;
          }
        }
      };
      addKey(item.id);
      addKey(item.ocppId || item.ocppConnectionName);
      addKey(item.chargePointId);
      addKey(item.customId);
      addKey(item.name || item.chargerName);
      addKey(item.model);
    });

    const ownerIds = Array.from(new Set(stations.map((s) => s.ownerId).filter(Boolean)));
    const ownerNames = Array.from(new Set([...stations.map((s) => s.ownerName), ...stations.map((s) => s.contactPerson), ...tickets.map((t) => t.contactPerson)].filter(Boolean)));
    const allUserIds = Array.from(new Set([...rawUserIds, ...ownerIds]));
    const numericLocIds = rawStationIds.map((id) => Number(id)).filter((n) => !Number.isNaN(n));

    const [usersList, locations] = await Promise.all([
      User.findAll({
        where: {
          [Op.or]: [
            ...(allUserIds.length > 0 ? [{ id: { [Op.in]: allUserIds } }] : []),
            { role: 'STATION_OWNER' },
            ...(ownerNames.length > 0 ? [{ name: { [Op.in]: ownerNames } }] : []),
          ],
        },
      }).catch(() => []),
      (rawStationIds.length > 0 || rawStationNames.length > 0)
        ? this.Location.findAll({
          where: {
            [Op.or]: [
              ...(numericLocIds.length > 0 ? [{ id: { [Op.in]: numericLocIds } }] : []),
              ...(rawStationIds.length > 0 ? [{ code: { [Op.in]: rawStationIds } }, { customId: { [Op.in]: rawStationIds } }] : []),
              { name: { [Op.in]: [...rawStationIds, ...rawStationNames] } },
            ],
          },
        }).catch(() => [])
        : [],
    ]);

    const userMap = {};
    usersList.forEach((u) => {
      if (u.id) userMap[String(u.id)] = u;
      if (u.email) userMap[String(u.email).toLowerCase()] = u;
      if (u.name) userMap[String(u.name).toLowerCase()] = u;
    });

    const stationMap = {};
    stations.forEach((s) => {
      if (s.id) {
        let sOwner = s.ownerId ? userMap[String(s.ownerId)] : null;
        if (!sOwner && s.ownerName) sOwner = userMap[String(s.ownerName).toLowerCase()];
        if (!sOwner && s.contactPerson) sOwner = userMap[String(s.contactPerson).toLowerCase()];
        const sContactPerson = sOwner?.name || sOwner?.fullName || s.contactPerson || s.ownerName || 'Station Operator';

        let sPhone = '';
        if (isValidPhone(sOwner?.mobile)) sPhone = sOwner.mobile;
        else if (isValidPhone(sOwner?.phone)) sPhone = sOwner.phone;
        else if (isValidPhone(s.contactNumber)) sPhone = s.contactNumber;
        else if (isValidPhone(s.phone)) sPhone = s.phone;
        else if (isValidPhone(s.contactPhone)) sPhone = s.contactPhone;
        else if (isValidPhone(s.mobileNumber)) sPhone = s.mobileNumber;

        if (!isValidPhone(sPhone)) {
          const relTicket = tickets.find((t) => (t.stationId && String(t.stationId) === String(s.id))
            || (t.stationName && String(t.stationName).toLowerCase() === String(s.name || '').toLowerCase())
            || (t.station && String(t.station).toLowerCase() === String(s.name || '').toLowerCase()));
          if (relTicket && isValidPhone(relTicket.contactPhone)) sPhone = String(relTicket.contactPhone);
          else if (relTicket && isValidPhone(relTicket.mobileNumber)) sPhone = String(relTicket.mobileNumber);
        }
        if (!isValidPhone(sPhone) && sContactPerson) {
          const matchedUser = usersList.find((u) => u.name && (
            String(u.name).toLowerCase().includes(String(sContactPerson).toLowerCase())
            || String(sContactPerson).toLowerCase().includes(String(u.name).toLowerCase())
          ) && isValidPhone(u.mobile || u.phone));
          if (matchedUser) sPhone = String(matchedUser.mobile || matchedUser.phone);
        }
        sPhone = isValidPhone(sPhone) ? sPhone : 'N/A';

        const stationData = {
          id: s.id,
          name: s.name || s.stationName || `Station #${s.id}`,
          address: formatCleanAddress(s.address, s.city),
          city: s.city || '',
          phone: sPhone,
          contactPhone: sPhone,
          contactNumber: sPhone,
          mobileNumber: sPhone,
          stationMobile: sPhone,
          email: sOwner?.email || s.email || '',
          contactPerson: sContactPerson,
          ownerName: sOwner?.name || sContactPerson,
          totalChargers: s.totalChargers || 1,
        };
        stationMap[String(s.id)] = stationData;
        if (s.name) stationMap[String(s.name).toLowerCase()] = stationData;
      }
    });

    locations.forEach((loc) => {
      const key = String(loc.id || loc.code || loc.customId);
      if (!stationMap[key]) {
        let locPhone = isValidPhone(loc.contactPhone) ? loc.contactPhone : (isValidPhone(loc.mobileNumber) ? loc.mobileNumber : '');
        if (!isValidPhone(locPhone)) {
          const relTicket = tickets.find((t) => (t.stationId && String(t.stationId) === String(loc.id))
            || (t.stationName && String(t.stationName).toLowerCase() === String(loc.name || '').toLowerCase()));
          if (relTicket && isValidPhone(relTicket.contactPhone)) locPhone = String(relTicket.contactPhone);
          else if (relTicket && isValidPhone(relTicket.mobileNumber)) locPhone = String(relTicket.mobileNumber);
        }
        locPhone = isValidPhone(locPhone) ? locPhone : 'N/A';
        const locData = {
          id: loc.id,
          name: loc.name || loc.stationName || loc.title || `Station #${loc.id}`,
          address: formatCleanAddress(loc.address, loc.city),
          city: loc.city || '',
          phone: locPhone,
          contactPhone: locPhone,
          contactNumber: locPhone,
          mobileNumber: locPhone,
          stationMobile: locPhone,
          email: loc.contactEmail || loc.email || '',
          contactPerson: loc.contactPerson || loc.contactPersonName || 'Station Manager',
          totalChargers: loc.chargersCount || 1,
        };
        stationMap[key] = locData;
        if (loc.name) stationMap[String(loc.name).toLowerCase()] = locData;
      }
    });

    const resolveChargerName = (item) => {
      const rawCId = String(item.chargerId || item.charger || item.chargerName || '').trim();
      const sId = String(item.stationId || '').trim();
      const numMatch = rawCId.match(/\d+$/);
      const numStr = numMatch ? String(Number(numMatch[0])) : '';
      const pad2 = numStr ? numStr.padStart(2, '0') : '';

      let found = rawCId
        ? ((sId ? chargerMap[`${sId}_${rawCId}`] : null)
          || (sId ? chargerMap[`${sId}_${rawCId.toLowerCase()}`] : null)
          || (sId ? chargerMap[`${sId}_${rawCId.toUpperCase()}`] : null)
          || (sId && pad2 ? chargerMap[`${sId}_chg-${pad2}`] : null)
          || (sId && numStr ? chargerMap[`${sId}_chg-${numStr}`] : null)
          || (sId && numStr ? chargerMap[`${sId}_${numStr}`] : null)
          || (sId && pad2 ? chargerMap[`${sId}_${pad2}`] : null)
          || chargerMap[rawCId]
          || chargerMap[rawCId.toLowerCase()]
          || chargerMap[rawCId.toUpperCase()]
          || (pad2 ? chargerMap[`chg-${pad2}`] : null)
          || (numStr ? chargerMap[`chg-${numStr}`] : null)
          || (numStr ? chargerMap[numStr] : null))
        : null;

      if (!found && rawCId) {
        const target = rawCId.toLowerCase();
        const targetNum = target.match(/\d+$/)?.[0];
        found = allChargersList.find((c) => {
          const ch = toPlain(c);
          const chId = String(ch.id || '').toLowerCase();
          const chName = String(ch.name || ch.chargerName || '').toLowerCase();
          const chModel = String(ch.model || '').toLowerCase();
          const chOcpp = String(ch.ocppId || ch.ocppConnectionName || '').toLowerCase();
          const chCustom = String(ch.customId || ch.chargePointId || '').toLowerCase();
          const chStation = String(ch.stationId || '');
          const chNum = chId.match(/\d+$/)?.[0] || chCustom.match(/\d+$/)?.[0];
          if (sId && chStation && chStation !== sId) return false;
          return chId === target || chCustom === target || chOcpp === target || chName === target || chModel === target
            || (targetNum && chNum && Number(targetNum) === Number(chNum));
        });
      }

      if (found) {
        const ch = toPlain(found);
        const foundName = ch.name || ch.chargerName || ch.title || ch.model;
        const foundType = ch.type || ch.chargerType;
        if (foundName) {
          return foundType && !foundName.toLowerCase().includes(String(foundType).toLowerCase()) ? `${foundName} (${foundType})` : foundName;
        }
        if (ch.model) return `${ch.model}${foundType ? ` (${foundType})` : ''}`;
      }

      if (item.chargerName && !['--', 'null', 'undefined'].includes(item.chargerName) && !item.chargerName.toLowerCase().startsWith('chg-') && Number.isNaN(Number(item.chargerName))) {
        return item.chargerName;
      }
      if (item.charger && !['--', 'null', 'undefined'].includes(item.charger) && !item.charger.toLowerCase().startsWith('chg-') && Number.isNaN(Number(item.charger))) {
        return item.charger;
      }
      if (rawCId && !rawCId.includes('ALL_STATIONS') && !['--', 'N/A', 'Station Service', 'null', 'undefined'].includes(rawCId)) {
        if (Number.isNaN(Number(rawCId)) && !rawCId.toLowerCase().startsWith('chg-') && !rawCId.toLowerCase().startsWith('charger-')) return rawCId;
        const num = rawCId.match(/\d+$/)?.[0];
        if (num) return `Charger #${Number(num)}`;
        return rawCId;
      }
      return 'Charger #01';
    };

    const allHistoryIds = Array.from(new Set([
      ...tickets.map((t) => t.id),
      ...tickets.map((t) => String(t.id).replace(/^#/, '').replace(/^TKT-/, '')),
      ...tickets.map((t) => `TKT-${String(t.id).replace(/^#/, '').replace(/^TKT-/, '')}`),
      ...techFaults.map((f) => f.id),
      ...techFaults.map((f) => String(f.id).replace(/^#/, '').replace(/^TKT-/, '')),
      ...techFaults.map((f) => `TKT-${String(f.id).replace(/^#/, '').replace(/^TKT-/, '')}`),
    ].filter(Boolean)));

    const serviceReports = allHistoryIds.length > 0
      ? await TechnicianServiceReport.findAll({
        where: { [Op.or]: [{ faultId: { [Op.in]: allHistoryIds } }, { id: { [Op.in]: allHistoryIds } }] },
        orderBy: [['createdAt', 'DESC']],
      }).catch(() => [])
      : [];

    const reportMap = {};
    serviceReports.forEach((rep) => {
      if (rep.faultId) {
        const fid = String(rep.faultId);
        reportMap[fid] = rep;
        reportMap[fid.replace(/^#/, '')] = rep;
        reportMap[fid.replace(/^TKT-/, '')] = rep;
        reportMap[`TKT-${fid.replace(/^#/, '').replace(/^TKT-/, '')}`] = rep;
      }
      if (rep.id) {
        const rid = String(rep.id);
        reportMap[rid] = rep;
        reportMap[rid.replace(/^#/, '')] = rep;
        reportMap[rid.replace(/^TKT-/, '')] = rep;
        reportMap[`TKT-${rid.replace(/^#/, '').replace(/^TKT-/, '')}`] = rep;
      }
    });

    const resolvedFromTickets = tickets.map((f) => {
      const sId = f.stationId ? String(f.stationId) : '';
      const sName = (f.stationName || f.station) ? String(f.stationName || f.station).toLowerCase() : '';
      const stInfo = sId ? stationMap[sId] : (sName ? stationMap[sName] : null);
      const raiser = f.userId ? userMap[String(f.userId)] : (f.contactEmail ? userMap[String(f.contactEmail).toLowerCase()] : null);
      const report = reportMap[String(f.id)] || null;

      let resolvedPhone = isValidPhone(stInfo?.contactPhone) ? stInfo.contactPhone : (isValidPhone(stInfo?.phone) ? stInfo.phone : '');
      if (!isValidPhone(resolvedPhone)) {
        if (isValidPhone(f.contactPhone)) resolvedPhone = f.contactPhone;
        else if (isValidPhone(f.mobileNumber)) resolvedPhone = f.mobileNumber;
        else if (isValidPhone(raiser?.mobile)) resolvedPhone = raiser.mobile;
        else if (isValidPhone(raiser?.phone)) resolvedPhone = raiser.phone;
      }
      resolvedPhone = isValidPhone(resolvedPhone) ? resolvedPhone : 'N/A';

      const chargerDisplayName = resolveChargerName(f);
      const isStationOnly = !f.chargerId || ['ALL', 'ALL_CHARGERS'].includes(String(f.chargerId).toUpperCase());

      const rawBefore = report?.beforePhotos || (f.attachment ? [f.attachment] : []);
      const beforePhotos = Array.isArray(rawBefore) ? rawBefore : (rawBefore ? [rawBefore] : []);
      const rawAfter = report?.afterPhotos || [];
      const afterPhotos = Array.isArray(rawAfter) ? rawAfter : (rawAfter ? [rawAfter] : []);
      const msgs = Array.isArray(f.messages) ? f.messages : [];
      const acceptMsg = msgs.slice().reverse().find((m) => m.acceptedAt || m.status === 'In Progress' || (m.text && m.text.toLowerCase().includes('accepted')));
      const acceptedAt = acceptMsg?.acceptedAt || acceptMsg?.timestamp || null;
      const completeMsg = msgs.slice().reverse().find((m) => m.completedAt || m.status === 'Technician Completed' || (m.text && m.text.toLowerCase().includes('completed')));
      const completedAt = completeMsg?.completedAt || completeMsg?.timestamp || f.updatedAt || f.createdAt;

      return {
        id: f.id,
        ticketId: f.id,
        chargerId: f.chargerId || null,
        rawChargerId: f.chargerId || null,
        targetType: isStationOnly ? 'STATION' : 'CHARGER',
        chargerName: isStationOnly ? 'Station Maintenance' : chargerDisplayName,
        charger: isStationOnly ? 'Station Maintenance' : chargerDisplayName,
        stationId: sId || '--',
        stationCode: stInfo?.id || sId || 'STN-001',
        stationName: stInfo?.name || f.stationName || (sId ? `Station #${sId}` : 'Station Hub'),
        stationAddress: stInfo?.address || f.stationAddress || 'Station Service Area',
        address: stInfo?.address || f.stationAddress || 'Station Service Area',
        city: stInfo?.city || '',
        contactPerson: stInfo?.contactPerson || 'Station Operator',
        stationContactPerson: stInfo?.contactPerson || 'Station Operator',
        contactPhone: resolvedPhone,
        mobileNumber: resolvedPhone,
        stationContactNumber: resolvedPhone,
        stationMobile: resolvedPhone,
        raisedByName: raiser?.name || raiser?.fullName || f.contactPerson || (f.contactEmail ? f.contactEmail.split('@')[0] : 'EV User'),
        raisedByPhone: isValidPhone(raiser?.mobile) ? raiser.mobile : (isValidPhone(raiser?.phone) ? raiser.phone : (isValidPhone(f.contactPhone) ? f.contactPhone : (isValidPhone(f.mobileNumber) ? f.mobileNumber : 'N/A'))),
        raisedByEmail: raiser?.email || f.contactEmail || 'N/A',
        raisedByRole: raiser?.role ? String(raiser.role).toUpperCase() : (f.tenantId ? 'STATION_OWNER' : 'EV_USER'),
        raisedByUserId: f.userId || 'N/A',
        errorCode: f.subCategory || f.category || '--',
        issue: report?.issue || f.description || f.subject || 'Charger Fault',
        priority: String(f.priority || 'MEDIUM').toUpperCase(),
        status: f.status === 'Technician Completed' ? 'Technician Completed' : 'Resolved',
        createdAt: f.createdAt ? new Date(f.createdAt).toISOString() : new Date().toISOString(),
        reportedAt: f.createdAt ? new Date(f.createdAt).toISOString() : new Date().toISOString(),
        acceptedAt,
        completedAt,
        resolvedAt: completedAt ? new Date(completedAt).toISOString() : (f.updatedAt ? new Date(f.updatedAt).toISOString() : new Date().toISOString()),
        updatedAt: f.updatedAt ? new Date(f.updatedAt).toISOString() : (f.createdAt ? new Date(f.createdAt).toISOString() : new Date().toISOString()),
        resolvedDate: completedAt ? new Date(completedAt).toISOString().split('T')[0] : (f.updatedAt || f.createdAt ? new Date(f.updatedAt || f.createdAt).toISOString().split('T')[0] : new Date().toISOString().split('T')[0]),
        timeTaken: calculateDuration(acceptedAt || f.createdAt || f.reportedAt, completedAt || f.updatedAt || f.createdAt),
        reportedIssue: f.subject || f.title || f.issue || report?.issue || f.description || 'Charger Fault',
        description: f.description || f.subject || report?.issue || '--',
        notes: report?.technicianNote || report?.notes || report?.resolution || f.notes || f.resolution || '',
        technicianNote: report?.technicianNote || report?.notes || report?.resolution || f.notes || f.resolution || '--',
        resolution: report?.technicianNote || report?.notes || report?.resolution || f.resolution || f.notes || 'Inspection and maintenance completed.',
        rootCause: f.description || f.category || f.subCategory || f.subject || 'Inspection and maintenance completed.',
        resolutions: (report?.technicianNote || report?.notes || report?.resolution)
          ? [report.technicianNote || report.notes || report.resolution]
          : [(f.resolution || f.notes || 'Issue resolved and charger verified operational.')],
        beforePhotos,
        afterPhotos,
        partsReplaced: report?.partsReplaced || '',
        hasPhotos: beforePhotos.length > 0 || afterPhotos.length > 0,
        serviceReport: report || null,
      };
    });

    const resolvedFromFaults = techFaults.map((f) => {
      const sId = f.stationId ? String(f.stationId) : '';
      const stInfo = sId ? stationMap[sId] : null;
      const report = reportMap[String(f.id)] || null;
      const chargerDisplayName = resolveChargerName(f);
      const rawBefore = report?.beforePhotos || [];
      const beforePhotos = Array.isArray(rawBefore) ? rawBefore : (rawBefore ? [rawBefore] : []);
      const rawAfter = report?.afterPhotos || [];
      const afterPhotos = Array.isArray(rawAfter) ? rawAfter : (rawAfter ? [rawAfter] : []);
      const resolvedPhone = f.station?.contactPhone || stInfo?.phone || f.contactPhone || 'N/A';

      return {
        id: f.id,
        ticketId: f.id,
        chargerId: f.chargerId || null,
        rawChargerId: f.chargerId || null,
        targetType: 'CHARGER',
        chargerName: chargerDisplayName,
        charger: chargerDisplayName,
        stationId: sId || '--',
        stationCode: stInfo?.id || sId || 'STN-001',
        stationName: f.station ? f.station.name : (stInfo?.name || (sId ? `Station #${sId}` : 'Station Hub')),
        stationAddress: f.station?.address || stInfo?.address || f.stationAddress || 'Station Service Area',
        address: f.station?.address || stInfo?.address || f.stationAddress || 'Station Service Area',
        city: f.station?.city || stInfo?.city || '',
        contactPerson: f.station?.contactPerson || stInfo?.contactPerson || 'Station Operator',
        stationContactPerson: f.station?.contactPerson || stInfo?.contactPerson || 'Station Operator',
        contactPhone: resolvedPhone,
        mobileNumber: resolvedPhone,
        stationContactNumber: resolvedPhone,
        stationMobile: resolvedPhone,
        raisedByName: 'System Alert',
        raisedByPhone: 'N/A',
        raisedByEmail: getBrandConfig().supportEmail,
        raisedByRole: 'SYSTEM',
        errorCode: f.errorCode || '--',
        issue: report?.issue || f.description || 'Charger Fault',
        priority: String(f.priority || 'MEDIUM').toUpperCase(),
        status: f.status === 'Technician Completed' ? 'Technician Completed' : 'Resolved',
        createdAt: f.reportedAt || f.createdAt ? new Date(f.reportedAt || f.createdAt).toISOString() : new Date().toISOString(),
        reportedAt: f.reportedAt || f.createdAt ? new Date(f.reportedAt || f.createdAt).toISOString() : new Date().toISOString(),
        acceptedAt: f.reportedAt || f.createdAt ? new Date(f.reportedAt || f.createdAt).toISOString() : new Date().toISOString(),
        completedAt: f.updatedAt || f.reportedAt || f.createdAt ? new Date(f.updatedAt || f.reportedAt || f.createdAt).toISOString() : new Date().toISOString(),
        updatedAt: f.updatedAt || f.reportedAt || f.createdAt ? new Date(f.updatedAt || f.reportedAt || f.createdAt).toISOString() : new Date().toISOString(),
        resolvedAt: f.updatedAt || f.reportedAt || f.createdAt ? new Date(f.updatedAt || f.reportedAt || f.createdAt).toISOString() : new Date().toISOString(),
        resolvedDate: f.updatedAt || f.reportedAt || f.createdAt ? new Date(f.updatedAt || f.reportedAt || f.createdAt).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
        timeTaken: calculateDuration(f.reportedAt || f.createdAt, f.updatedAt || f.reportedAt || f.createdAt),
        reportedIssue: f.title || f.subject || f.issue || report?.issue || f.description || 'Maintenance',
        description: f.description || f.title || report?.issue || '--',
        notes: report?.technicianNote || report?.notes || report?.resolution || f.notes || f.resolution || '',
        technicianNote: report?.technicianNote || report?.notes || report?.resolution || f.notes || f.resolution || '--',
        resolution: report?.technicianNote || report?.notes || report?.resolution || f.resolution || f.notes || 'Maintenance check and repair completed.',
        rootCause: f.description || f.category || f.subCategory || f.title || 'Maintenance check and repair completed.',
        resolutions: (report?.technicianNote || report?.notes || report?.resolution)
          ? [report.technicianNote || report.notes || report.resolution]
          : [(f.resolution || f.notes || 'Maintenance check and repair completed.')],
        beforePhotos,
        afterPhotos,
        partsReplaced: report?.partsReplaced || '',
        hasPhotos: beforePhotos.length > 0 || afterPhotos.length > 0,
        serviceReport: report || null,
      };
    });

    const allResolved = [...resolvedFromTickets, ...resolvedFromFaults].sort((a, b) => {
      if (a.status === 'Technician Completed' && b.status !== 'Technician Completed') return -1;
      if (b.status === 'Technician Completed' && a.status !== 'Technician Completed') return 1;
      return new Date(b.updatedAt || b.reportedAt || b.createdAt || 0).getTime()
        - new Date(a.updatedAt || a.reportedAt || a.createdAt || 0).getTime();
    });

    const isItemStationTicket = (item) => {
      const rawCId = String(item.rawChargerId || '').toUpperCase().trim();
      const cId = String(item.chargerId || '').toUpperCase().trim();
      return (
        item.targetType === 'STATION'
        || !rawCId || ['ALL', 'ALL_CHARGERS', 'NULL', 'NONE', '--', '-'].includes(rawCId)
        || !cId || ['ALL', '--', '-'].includes(cId)
      );
    };

    const stationTickets = allResolved.filter(isItemStationTicket);
    const chargerTickets = allResolved.filter((item) => !isItemStationTicket(item));

    const stationMapAgg = {};
    stationTickets.forEach((job) => {
      const sKey = String(job.stationId || job.stationName || job.stationCode);
      const jobPhone = isValidPhone(job.stationContactNumber)
        ? job.stationContactNumber
        : (isValidPhone(job.contactPhone) ? job.contactPhone : (isValidPhone(job.mobileNumber) ? job.mobileNumber : (isValidPhone(job.stationMobile) ? job.stationMobile : 'N/A')));

      if (!stationMapAgg[sKey]) {
        stationMapAgg[sKey] = {
          id: job.stationId || job.stationCode || sKey,
          code: job.stationCode || job.stationId || sKey,
          name: job.stationName || `Station #${sKey}`,
          address: formatCleanAddress(job.stationAddress || job.address, job.city),
          city: job.city || '',
          location: formatCleanAddress(job.stationAddress || job.address, job.city),
          contactPerson: job.stationContactPerson || job.contactPerson || 'Station Operator',
          contactPhone: jobPhone,
          phone: jobPhone,
          mobileNumber: jobPhone,
          stationMobile: jobPhone,
          stationContactNumber: jobPhone,
          resolvedJobsCount: 0,
          lastResolvedDate: job.resolvedDate || '--',
          lastResolvedRaw: job.updatedAt || job.createdAt,
          chargersCount: 1,
          status: 'Operational',
          jobs: [],
        };
      } else if (!isValidPhone(stationMapAgg[sKey].contactPhone) && isValidPhone(jobPhone)) {
        stationMapAgg[sKey].contactPhone = jobPhone;
        stationMapAgg[sKey].phone = jobPhone;
        stationMapAgg[sKey].mobileNumber = jobPhone;
        stationMapAgg[sKey].stationMobile = jobPhone;
        stationMapAgg[sKey].stationContactNumber = jobPhone;
      }

      stationMapAgg[sKey].resolvedJobsCount += 1;
      stationMapAgg[sKey].jobs.push(job);
      const currTime = new Date(job.updatedAt || job.createdAt || 0).getTime();
      const prevTime = new Date(stationMapAgg[sKey].lastResolvedRaw || 0).getTime();
      if (currTime > prevTime) {
        stationMapAgg[sKey].lastResolvedRaw = job.updatedAt || job.createdAt;
        stationMapAgg[sKey].lastResolvedDate = job.resolvedDate;
      }
    });

    const stationsHistory = Object.values(stationMapAgg).sort(
      (a, b) => new Date(b.lastResolvedRaw || 0).getTime() - new Date(a.lastResolvedRaw || 0).getTime()
    );

    return {
      chargersHistory: chargerTickets,
      stationsHistory,
      stationTickets,
      chargerTickets,
      history: allResolved,
      stats: {
        totalStationsServiced: stationsHistory.length,
        totalChargersServiced: chargerTickets.length,
        totalJobsCompleted: allResolved.length,
        totalStationTickets: stationTickets.length,
        totalChargerTickets: chargerTickets.length,
      },
    };
  }

  // ---------------------------------------------------------------------------
  // SUPPORT & NOTIFICATIONS
  // ---------------------------------------------------------------------------

  async getSupportTickets(req) {
    const { SupportTicket } = this.models;
    const user = await this.getTechnician(req);
    if (!user) throw createHttpError('Unauthorized', 401);

    const techKeys = [String(user.id), user.email, user.userCode, user.name, user.fullName].filter(Boolean);
    const whereConditions = [{ userId: { [Op.in]: techKeys } }];
    if (user.email) whereConditions.push({ contactEmail: user.email });

    const tickets = await SupportTicket.findAll({
      where: {
        [Op.and]: [
          { [Op.or]: [{ status: { [Op.ne]: 'Deleted' } }, { status: null }] },
          { [Op.or]: whereConditions },
        ],
      },
      orderBy: [['createdAt', 'DESC']],
      unscoped: true,
    }).catch(() => []);

    const formatted = tickets.map((t) => ({
      id: t.id,
      ticketId: t.id,
      issueType: t.category || t.subCategory || 'Technical',
      category: t.category || t.subCategory || 'Technical',
      subject: t.subject || t.category || 'Support Request',
      priority: String(t.priority || 'MEDIUM').toUpperCase(),
      status: (t.status === 'open' || t.status === 'Open')
        ? 'Open'
        : ((t.status === 'in_progress' || t.status === 'In Progress')
          ? 'In Progress'
          : (['Resolved', 'resolved', 'closed'].includes(t.status) ? 'Resolved' : (t.status || 'Open'))),
      description: t.description || '--',
      attachment: t.attachment || null,
      resolution: t.resolution || t.notes || null,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    }));

    return { tickets: formatted };
  }

  async createSupportTicket(req) {
    const { SupportTicket, User, EvNotification } = this.models;
    const data = req?.body || {};
    const technician = await this.getTechnician(req);
    if (!technician) throw createHttpError('Unauthorized', 401);

    const techId = technician.id;
    const techName = technician.name || technician.fullName || 'Technician';
    const techEmail = technician.email || '';
    const techPhone = technician.mobile || technician.phone || '';
    const issueType = data.issueType || data.category || 'Technical';
    const priority = data.priority || 'Medium';
    const description = data.description || '';
    const subject = data.subject || `${issueType} Support Request`;
    const attach = data.attachment || data.attachmentUrl || null;

    if (!String(description).trim()) throw createHttpError('Description is required.', 400);

    const ticketId = `TECH-TK-${Date.now().toString().slice(-6)}`;
    const ticket = await SupportTicket.create({
      id: ticketId,
      userId: String(techId),
      subject,
      category: issueType,
      subCategory: 'Technician Helpdesk',
      priority: priority.toUpperCase() === 'HIGH' ? 'high' : (priority.toUpperCase() === 'LOW' ? 'low' : 'medium'),
      description,
      attachment: attach,
      status: 'open',
      contactEmail: techEmail || undefined,
      contactPhone: techPhone || undefined,
      createdAt: new Date(),
      updatedAt: new Date(),
    }).catch((err) => {
      this.logger.error?.(err);
      return null;
    });

    try {
      const superAdmins = await User.findAll({ where: { role: { [Op.in]: ['SUPER_ADMIN', 'ADMIN'] } } }).catch(() => []);
      for (const sa of superAdmins) {
        await EvNotification.create({
          id: `NOTIF-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
          userId: String(sa.id),
          title: 'New Technician Support Ticket',
          message: `Technician (${techName}) raised ticket #${ticketId}: ${subject}`,
          type: 'SUPPORT_TICKET',
          isRead: false,
          createdAt: new Date(),
        }).catch(() => null);
      }
    } catch {
      // ignore
    }

    return { message: 'Support ticket submitted successfully.', ticket: ticket || { id: ticketId } };
  }

  async getNotifications(req) {
    const { EvNotification } = this.models;
    const user = await this.getTechnician(req);
    if (!user) throw createHttpError('Unauthorized', 401);

    const techKeys = [String(user.id), user.email, user.name].filter(Boolean);
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    await EvNotification.deleteAll({
      userId: { [Op.in]: techKeys },
      createdAt: { [Op.lt]: thirtyDaysAgo },
    }).catch(() => null);

    const alerts = await EvNotification.findAll({
      where: { userId: { [Op.in]: techKeys }, createdAt: { [Op.gte]: thirtyDaysAgo } },
      orderBy: [['createdAt', 'DESC']],
    });

    const seen = new Set();
    const duplicateIds = [];
    const deduplicatedAlerts = alerts
      .filter((item) => {
        const title = (item.title || '').trim();
        const msg = (item.description || item.message || '').trim();
        const timeBucket = item.createdAt ? Math.floor(new Date(item.createdAt).getTime() / 10000) : item.id;
        const key = `${title}__${msg}__${timeBucket}`;
        if (seen.has(key)) {
          if (item.id) duplicateIds.push(item.id);
          return false;
        }
        seen.add(key);
        return true;
      })
      .map((item) => ({
        ...item,
        description: item.description ?? item.message,
      }));

    if (duplicateIds.length > 0) {
      EvNotification.deleteAll({ id: { [Op.in]: duplicateIds } }).catch(() => null);
    }

    return deduplicatedAlerts;
  }

  async markAllNotificationsRead(req) {
    const { EvNotification } = this.models;
    const user = await this.getTechnician(req);
    const uid = user?.id || this.getUserId(req);
    await EvNotification.updateAll({ isRead: true }, { isRead: false, userId: uid });
    return { message: 'All notifications marked as read.' };
  }

  async dismissNotification(req, id) {
    const { EvNotification } = this.models;
    const user = await this.getTechnician(req);
    const uid = user?.id || this.getUserId(req);
    const notification = await EvNotification.findOne({ where: { id, userId: uid } });
    if (!notification) throw createHttpError('Notification not found.', 404);
    await EvNotification.deleteAll({ id: notification.id, userId: uid });
    return { message: 'Notification dismissed.' };
  }
}
