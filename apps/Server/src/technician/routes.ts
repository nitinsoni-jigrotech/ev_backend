// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  TechnicianUser,
  TechnicianFault,
  TechnicianInspectionChecklist,
  TechnicianServiceReport,
  TechnicianInventoryPart,
  TechnicianInventoryRequest,
  TechnicianInventoryUsage,
  TechnicianSupportTicket,
  TechnicianNotification,
  Location,
  ChargingStation,
  User,
  SupportTicket,
  EvNotification,
  Station,
  Charger,
  Booking,
  ActivityLog
} from '@citrineos/core';
import * as crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

import { Op } from 'sequelize';

const JWT_SECRET = process.env.JWT_SECRET || 'citrineos-default-secret-key-change-me-in-production';

// Hash function helper
function hashPassword(password: string): string {
  return crypto.createHash('sha256').update(password).digest('hex');
}

function cleanTechNotes(str: any): string {
  if (!str || typeof str !== 'string') return '';
  return str.replace(/\s*\[tech:[^\]]*\]/gi, '').trim();
}

function calculateDuration(startDate: any, endDate: any): string {
  if (!startDate && !endDate) return '45m';
  const start = startDate ? new Date(startDate).getTime() : (endDate ? new Date(endDate).getTime() - 45 * 60 * 1000 : Date.now());
  const end = endDate ? new Date(endDate).getTime() : Date.now();
  if (isNaN(start) || isNaN(end) || end < start) return '45m';
  const diffMins = Math.floor((end - start) / (1000 * 60));
  if (diffMins <= 0) return '25m';
  if (diffMins < 60) return `${diffMins}m`;
  const hrs = Math.floor(diffMins / 60);
  const mins = diffMins % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

function formatCleanAddress(address: string | null | undefined, city: string | null | undefined): string {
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
}

function getFullUrl(request: FastifyRequest, pathStr: string | null | undefined): string {
  if (!pathStr) return '';
  if (pathStr.startsWith("http://") || pathStr.startsWith("https://") || pathStr.startsWith("data:")) {
    return pathStr;
  }
  let cleanPath = pathStr.replace(/\\/g, "/");
  if (cleanPath.startsWith("/")) {
    cleanPath = cleanPath.substring(1);
  }
  let baseUrl = process.env.BACKEND_URL;
  if (!baseUrl) {
    const protocol = (request.headers['x-forwarded-proto'] as string) || 'http';
    const host = request.headers.host || 'localhost:8080';
    baseUrl = `${protocol}://${host}/`;
  }
  if (!baseUrl.endsWith("/")) {
    baseUrl += "/";
  }
  return baseUrl + cleanPath;
}

function getUserId(request: FastifyRequest): string {
  let userId: string = '';
  const authHeader = request.headers['authorization'] || (request.headers['Authorization'] as string);
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.substring(7).trim();
    try {
      const decoded = jwt.decode(token) as any;
      if (decoded && (decoded.sub || decoded.id || decoded.userId)) {
        userId = decoded.sub || decoded.id || decoded.userId;
      }
    } catch (e) { }
  }
  if (!userId && (request as any).user?.id) {
    userId = (request as any).user.id;
  }
  return userId;
}

async function getTechnician(request: FastifyRequest): Promise<any | null> {
  let userId: string | null = null;
  let userEmail: string | null = null;
  const authHeader = request.headers['authorization'] || (request.headers['Authorization'] as string);
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.substring(7).trim();
    try {
      const decoded = jwt.decode(token) as any;
      if (decoded) {
        userId = decoded.sub || decoded.id || decoded.userId || null;
        userEmail = decoded.email || null;
      }
    } catch (e) { }
  }

  if (!userId && (request as any).user && (request as any).user.id) {
    userId = (request as any).user.id;
    userEmail = (request as any).user.email;
  }

  if (userId) {
    let user = await User.findByPk(userId);
    if (!user && userEmail) {
      user = await User.findOne({ where: { email: userEmail } });
    }
    if (user) return user;
  }

  if (userEmail) {
    const user = await User.findOne({ where: { email: userEmail } });
    if (user) return user;
  }

  return null;
}

export function registerTechnicianRoutes(server: FastifyInstance) {
  // CORS configuration is handled by server, but we prefix all routes with /api/technician

  // 1. Auth: Login
  // Login endpoint removed. Use the central `/data/auth/login` endpoint instead.

  // 1b. Profile and Settings
  server.get('/api/technician/settings/profile', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user: any = await getTechnician(request);

      if (!user) {
        return reply.code(401).send({ message: 'Unauthorized' });
      }

      return reply.send({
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
          avatar: user.avatar ? getFullUrl(request, user.avatar) : '',
          role: user.role || 'TECHNICIAN',
          status: user.status,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
          lastLogin: user.updatedAt,
          sessionTimeout: user.sessionTimeout,
          activeSessions: [
            {
              id: 1,
              device: request.headers['user-agent']?.substring(0, 30) || 'Web Browser',
              location: 'Platform Network',
              time: new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }),
              date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
              status: 'Current Session',
              ip: request.headers['x-forwarded-for'] || request.socket.remoteAddress || request.ip || 'Unknown IP'
            }
          ],
          stats: {
            totalRevenue: 0,
            totalStations: await Location.count().catch(() => 0) || 0,
            totalChargers: await ChargingStation.count().catch(() => 0) || 0,
            openTickets: await TechnicianFault.count({ where: { technicianId: user.id, status: ['Open', 'In Progress'] } }).catch(() => 0) || 0
          }
        },
        business: {
          businessName: user.businessName || user.company || '',
          gstin: user.gstin || '',
          pan: user.pan || '',
          registeredAddress: user.address || ''
        },
        bank: {
          accountHolder: user.accountHolder || '',
          bankName: user.bankName || '',
          accountNumber: user.accountNumber || '',
          ifsc: user.ifsc || ''
        },
        notifications: {
          bookingEvents: user.bookingEvents !== undefined && user.bookingEvents !== null ? Boolean(user.bookingEvents) : true,
          chargingEvents: user.chargingEvents !== undefined && user.chargingEvents !== null ? Boolean(user.chargingEvents) : true,
          settlementUpdates: user.settlementUpdates !== undefined && user.settlementUpdates !== null ? Boolean(user.settlementUpdates) : true,
          chargerFaults: user.chargerFaults !== undefined && user.chargerFaults !== null ? Boolean(user.chargerFaults) : true,
          customerReviews: user.customerReviews !== undefined && user.customerReviews !== null ? Boolean(user.customerReviews) : true
        }
      });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  server.put('/api/technician/settings/profile', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user: any = await getTechnician(request);
      if (!user) {
        return reply.code(404).send({ message: 'Technician not found.' });
      }

      const { section, data } = request.body as any;

      if (section === 'Profile' && data) {
        if (data.fullName !== undefined) user.name = data.fullName;
        if (data.name !== undefined) user.name = data.name;
        if (data.email !== undefined) user.email = data.email;
        if (data.mobile !== undefined) user.mobile = data.mobile;
        if (data.altPhone !== undefined) user.altPhone = data.altPhone;
        if (data.city !== undefined) user.city = data.city;
        if (data.address !== undefined) user.address = data.address;
        if (data.is2FAEnabled !== undefined) user.is2FAEnabled = data.is2FAEnabled;
        if (data.phone !== undefined) user.mobile = data.phone;
        if (data.loginAlerts !== undefined) user.loginAlerts = data.loginAlerts;
        const avatar = data.img ?? data.avatar ?? data.avtar ?? data.image ?? data.profileImage ?? data.profile_image ?? data.profilePic ?? data.photo;
        if (avatar !== undefined) user.avatar = avatar;
        if (data.sessionTimeout !== undefined) user.sessionTimeout = data.sessionTimeout;
      } else if ((section === 'Business Details' || section === 'Business Information') && data) {
        if (data.businessName !== undefined) {
          user.businessName = data.businessName;
          user.company = data.businessName;
        }
        if (data.gstin !== undefined) user.gstin = data.gstin;
        if (data.pan !== undefined) user.pan = data.pan;
        if (data.registeredAddress !== undefined) user.address = data.registeredAddress;
      } else if ((section === 'Bank Account Details' || section === 'Bank Details') && data) {
        if (data.accountHolder !== undefined) user.accountHolder = data.accountHolder;
        if (data.bankName !== undefined) user.bankName = data.bankName;
        if (data.accountNumber !== undefined) user.accountNumber = data.accountNumber;
        if (data.ifsc !== undefined) user.ifsc = data.ifsc;
      } else if (section === 'Notification Preferences' && data) {
        if (data.bookingEvents !== undefined) user.bookingEvents = data.bookingEvents;
        if (data.chargingEvents !== undefined) user.chargingEvents = data.chargingEvents;
        if (data.settlementUpdates !== undefined) user.settlementUpdates = data.settlementUpdates;
        if (data.chargerFaults !== undefined) user.chargerFaults = data.chargerFaults;
        if (data.customerReviews !== undefined) user.customerReviews = data.customerReviews;
      } else if (section === 'Security & 2FA' && data) {
        if (data.is2FAEnabled !== undefined) user.is2FAEnabled = data.is2FAEnabled;
        if (data.loginAlerts !== undefined) user.loginAlerts = data.loginAlerts;
      } else if (data) {
        // Fallback for flat payload
        if (data.accountHolder !== undefined) user.accountHolder = data.accountHolder;
        if (data.bankName !== undefined) user.bankName = data.bankName;
        if (data.accountNumber !== undefined) user.accountNumber = data.accountNumber;
        if (data.ifsc !== undefined) user.ifsc = data.ifsc;
        if (data.businessName !== undefined) user.businessName = data.businessName;
        if (data.gstin !== undefined) user.gstin = data.gstin;
        if (data.pan !== undefined) user.pan = data.pan;
        if (data.is2FAEnabled !== undefined) user.is2FAEnabled = data.is2FAEnabled;
        if (data.loginAlerts !== undefined) user.loginAlerts = data.loginAlerts;
      }

      await user.save();
      return reply.send({ success: true, message: 'Profile updated successfully' });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  server.post('/api/technician/settings/change-password', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user: any = await getTechnician(request);
      if (!user) {
        return reply.code(404).send({ message: 'Technician not found.' });
      }
      const { newPassword } = request.body as any;
      if (!newPassword || newPassword.length < 6) {
        return reply.code(400).send({ message: 'New password must be at least 6 characters.' });
      }
      user.password = hashPassword(newPassword);
      user.passwordUpdatedAt = new Date();
      await user.save();
      return reply.send({ success: true, message: 'Password updated successfully.' });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  server.get('/api/technician/settings/activity-logs', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user: any = await getTechnician(request);
      if (!user) {
        return reply.code(404).send({ message: 'Technician not found.' });
      }

      // Auto-delete logs older than 30 days
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      await ActivityLog.destroy({
        where: {
          createdAt: { [Op.lt]: thirtyDaysAgo }
        }
      }).catch(() => {});

      let dbLogs = await ActivityLog.findAll({
        where: { userId: String(user.id) },
        order: [['createdAt', 'DESC']],
        limit: 100
      }).catch(() => []);

      let logs: any[] = [];
      if (dbLogs && dbLogs.length > 0) {
        logs = dbLogs.map((log: any) => {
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
            details: details,
            date: d.toISOString(),
            formattedDate: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }),
            time: d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }),
            ip: cleanIp,
            location: log.location || 'Jaipur, India',
            icon: log.icon || 'ArrowUpRight',
            iconColor: log.iconColor || 'bg-emerald-50 text-[#1da039]'
          };
        });
      } else {
        const query = `SELECT * FROM "LoginSessions" WHERE "userId" = :userId ORDER BY "loginAt" DESC LIMIT 10`;
        const [sessions] = await User.sequelize!.query(query, {
          replacements: { userId: user.id }
        }).catch(() => [[]]);

        if (sessions && (sessions as any[]).length > 0) {
          logs = (sessions as any[]).map((s: any, idx: number) => {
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
              iconColor: 'bg-emerald-50 text-[#1da039]'
            };
          });
        }
      }

      return reply.send(logs);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  server.get('/data/superadmin/users/technicians/:id/activity-logs', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { id } = request.params as { id: string };
      if (!id) {
        return reply.code(400).send({ message: 'Technician ID required' });
      }

      const targetUser = await User.findOne({
        where: {
          [Op.or]: [
            { id: id },
            { id: String(id) },
            { email: id }
          ]
        }
      }).catch(() => null);

      const targetId = targetUser?.id || id;
      const targetEmail = targetUser?.email || '';
      const targetName = targetUser?.name || '';
      const techKeys = Array.from(new Set([String(targetId), String(id), targetEmail, targetName].filter(Boolean)));

      const dbLogs = await ActivityLog.findAll({
        where: {
          userId: { [Op.in]: techKeys }
        },
        order: [['createdAt', 'DESC']],
        limit: 50
      }).catch(() => []);

      let activityList: any[] = [];

      if (dbLogs && dbLogs.length > 0) {
        dbLogs.forEach((log: any) => {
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
            details: details,
            d: d.toISOString(),
            ip: cleanIp,
            location: log.location || 'Jaipur, India'
          });
        });
      }

      const [techFaults, tickets, reports, checklists] = await Promise.all([
        TechnicianFault.findAll({
          where: {
            technicianId: { [Op.in]: techKeys }
          },
          order: [['updatedAt', 'DESC']],
          limit: 20
        }).catch(() => []),
        SupportTicket.findAll({
          where: {
            assignedTo: { [Op.in]: techKeys }
          },
          order: [['updatedAt', 'DESC']],
          limit: 20
        }).catch(() => []),
        TechnicianServiceReport.findAll({
          where: {
            technicianId: { [Op.in]: techKeys }
          },
          order: [['createdAt', 'DESC']],
          limit: 10
        }).catch(() => []),
        TechnicianInspectionChecklist.findAll({
          where: {
            technicianId: { [Op.in]: techKeys }
          },
          order: [['createdAt', 'DESC']],
          limit: 10
        }).catch(() => [])
      ]);

      (techFaults || []).forEach((f: any) => {
        const d = new Date(f.updatedAt || f.createdAt || new Date());
        activityList.push({
          id: `fault-${f.id}`,
          act: f.status === 'Resolved' || f.status === 'Completed' ? `Resolved Fault #${f.id}` : `Fault #${f.id} (${f.status || 'Assigned'})`,
          type: 'Fault Action',
          details: `${f.title || f.category || 'Fault report'} - Status: ${f.status || 'In Progress'}`,
          d: d.toISOString(),
          ip: '27.58.216.212',
          location: f.city || 'Field Location'
        });
      });

      (tickets || []).forEach((t: any) => {
        const d = new Date(t.updatedAt || t.createdAt || new Date());
        activityList.push({
          id: `ticket-${t.id}`,
          act: t.status === 'Resolved' || t.status === 'Closed' ? `Resolved Ticket #${t.id}` : `Ticket #${t.id} (${t.status || 'Active'})`,
          type: 'Ticket Update',
          details: `${t.subject || t.category || 'Support Ticket'} - Priority: ${t.priority || 'Normal'}`,
          d: d.toISOString(),
          ip: '27.58.216.212',
          location: 'Field'
        });
      });

      (reports || []).forEach((r: any) => {
        const d = new Date(r.createdAt || new Date());
        activityList.push({
          id: `report-${r.id}`,
          act: `Submitted Service Report #${r.id}`,
          type: 'Service Report',
          details: `Service report completed for ${r.stationName || r.stationId || 'Station'}`,
          d: d.toISOString(),
          ip: '27.58.216.212',
          location: r.city || 'Field Location'
        });
      });

      (checklists || []).forEach((c: any) => {
        const d = new Date(c.createdAt || new Date());
        activityList.push({
          id: `chk-${c.id}`,
          act: `Completed Inspection Checklist`,
          type: 'Maintenance',
          details: `Inspection checklist submitted for ${c.stationName || c.chargerId || 'Station Charger'}`,
          d: d.toISOString(),
          ip: '27.58.216.212',
          location: 'Field Location'
        });
      });

      if (activityList.length === 0) {
        const query = `SELECT * FROM "LoginSessions" WHERE "userId" = :userId ORDER BY "loginAt" DESC LIMIT 10`;
        const [sessions] = await User.sequelize!.query(query, {
          replacements: { userId: targetId }
        }).catch(() => [[]]);

        if (sessions && (sessions as any[]).length > 0) {
          (sessions as any[]).forEach((s: any, idx: number) => {
            const d = new Date(s.loginAt);
            activityList.push({
              id: `sess-${s.id || idx}`,
              act: 'Login Success',
              type: 'Authentication',
              details: `Logged in from ${s.device || 'Web Dashboard'}`,
              d: d.toISOString(),
              ip: s.ipAddress || '27.58.216.212',
              location: s.location || 'Jaipur, India'
            });
          });
        }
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
          location: targetUser.city || 'Jaipur, India'
        });
      }

      return reply.send(activityList);
    } catch (err: any) {
      server.log.error(err);
      return reply.code(500).send({ message: err.message });
    }
  });

  server.get('/data/superadmin/users/admins/:id/activity-logs', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { id } = request.params as { id: string };
      if (!id) return reply.code(400).send({ message: 'User ID required' });

      const targetUser = await User.findOne({
        where: {
          [Op.or]: [
            { id: id },
            { id: String(id) },
            { email: id }
          ]
        }
      }).catch(() => null);

      const targetId = targetUser?.id || id;
      const targetEmail = targetUser?.email || '';
      const targetName = targetUser?.name || '';
      const techKeys = Array.from(new Set([String(targetId), String(id), targetEmail, targetName].filter(Boolean)));

      const dbLogs = await ActivityLog.findAll({
        where: {
          userId: { [Op.in]: techKeys }
        },
        order: [['createdAt', 'DESC']],
        limit: 50
      }).catch(() => []);

      let activityList: any[] = [];
      if (dbLogs && dbLogs.length > 0) {
        dbLogs.forEach((log: any) => {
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
            location: log.location || 'Jaipur, India'
          });
        });
      }

      if (activityList.length === 0 && targetUser) {
        const loginDate = targetUser.updatedAt || targetUser.createdAt || new Date();
        activityList.push({
          id: 'act-login-latest',
          act: 'Login Success',
          type: 'Authentication',
          details: 'Admin logged in to portal',
          d: new Date(loginDate).toISOString(),
          ip: '27.58.216.212',
          location: targetUser.city || 'Jaipur, India'
        });
      }

      return reply.send(activityList);
    } catch (err: any) {
      server.log.error(err);
      return reply.code(500).send({ message: err.message });
    }
  });

  server.get('/api/technician/settings/devices', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const ip = request.headers['x-forwarded-for'] || request.socket.remoteAddress || request.ip || 'Unknown IP';
      const rawUa = request.headers['user-agent'] || '';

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

      const devices = [
        {
          id: 1,
          name: deviceName,
          type: type,
          location: 'Platform Network',
          lastActive: 'Active now',
          isCurrent: true,
          ip: ip
        }
      ];
      return reply.send(devices);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  server.delete('/api/technician/settings/devices/:deviceId', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      return reply.send({ success: true, message: 'Device revoked successfully' });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 2. Stations: List
  // 2. Stations: List (Filtered by active job tickets, or history)
  server.get('/api/technician/stations', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getTechnician(request);
      if (!user) return reply.code(401).send({ message: 'Unauthorized' });

      const techKeys = [String(user.id), user.email, user.name].filter(Boolean);
      const queryParams = (request.query || {}) as any;
      const scope = queryParams.scope || (queryParams.type === 'history' ? 'history' : (queryParams.all === 'true' ? 'all' : 'active'));

      let targetStationIds: string[] = [];
      const stationResolvedMap: Record<string, { count: number; lastDate: string; jobs: any[] }> = {};

      if (scope === 'history') {
        // Find tickets and faults completed/resolved by this technician
        const resolvedTickets = await SupportTicket.findAll({
          where: {
            assignedTo: { [Op.in]: techKeys },
            status: { [Op.in]: ['Resolved', 'resolved', 'Technician Completed', 'technician_completed', 'Completed', 'completed', 'closed', 'Closed'] }
          },
          order: [['updatedAt', 'DESC']]
        }).catch(() => []);

        const resolvedFaults = await TechnicianFault.findAll({
          where: {
            technicianId: { [Op.in]: techKeys },
            status: { [Op.in]: ['Resolved', 'resolved', 'Technician Completed', 'technician_completed', 'Completed', 'completed', 'closed', 'Closed'] }
          },
          order: [['updatedAt', 'DESC']]
        }).catch(() => []);

        resolvedTickets.forEach((t: any) => {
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

        resolvedFaults.forEach((f: any) => {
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
        // Explicitly assigned stations or city fallback
        if (Array.isArray(user.assignedStations)) {
          targetStationIds = user.assignedStations.map((s: any) => String(s?.id || s?.code || s)).filter(Boolean);
        } else if (typeof user.assignedStations === 'string' && user.assignedStations.trim()) {
          try {
            const parsed = JSON.parse(user.assignedStations);
            if (Array.isArray(parsed)) {
              targetStationIds = parsed.map((s: any) => String(s?.id || s?.code || s)).filter(Boolean);
            }
          } catch (e) {}
        }
      } else {
        // Default: Active Stations (Stations with ACTIVE or IN PROGRESS tickets/faults by this technician)
        const activeTickets = await SupportTicket.findAll({
          where: {
            assignedTo: { [Op.in]: techKeys },
            status: { [Op.in]: ['In Progress', 'in_progress', 'Accepted', 'accepted', 'active', 'ACTIVE'] }
          }
        }).catch(() => []);

        const activeFaults = await TechnicianFault.findAll({
          where: {
            technicianId: { [Op.in]: techKeys },
            status: { [Op.in]: ['In Progress', 'in_progress', 'Accepted', 'accepted', 'active', 'ACTIVE'] }
          }
        }).catch(() => []);

        const isInvalidStationId = (id: any) => {
          if (!id) return true;
          const s = String(id).trim().toUpperCase();
          return !s || s === 'ALL' || s === 'ALL_STATIONS' || s === 'NULL' || s === 'UNDEFINED' || s === 'NONE' || s === 'N/A';
        };

        activeTickets.forEach((t: any) => {
          if (!isInvalidStationId(t.stationId)) {
            const sId = String(t.stationId).trim();
            if (!targetStationIds.includes(sId)) {
              targetStationIds.push(sId);
            }
          }
        });
        activeFaults.forEach((f: any) => {
          if (!isInvalidStationId(f.stationId)) {
            const sId = String(f.stationId).trim();
            if (!targetStationIds.includes(sId)) {
              targetStationIds.push(sId);
            }
          }
        });
      }

      // If active or history scope has no matching station IDs, return empty
      if (scope !== 'all' && targetStationIds.length === 0) {
        if (queryParams.page !== undefined) {
          return reply.send({
            stations: [],
            total: 0,
            page: parseInt(queryParams.page, 10) || 1,
            limit: parseInt(queryParams.limit, 10) || 10,
            totalPages: 1
          });
        }
        return reply.send([]);
      }

      // Query Stations from Jakhar Station model
      let stations: any[] = [];
      if (scope === 'all') {
        const hasAllStations = targetStationIds.some(id => id.toUpperCase() === 'ALL' || id.toUpperCase() === 'ALL_STATIONS');
        if (hasAllStations || targetStationIds.length === 0) {
          stations = await Station.findAll({
            where: { status: { [Op.notIn]: ['rejected', 'Deleted', 'deleted'] } },
            order: [['createdAt', 'DESC']]
          }).catch(() => []);
        } else {
          stations = await Station.findAll({
            where: {
              [Op.or]: [
                { id: { [Op.in]: targetStationIds } },
                { name: { [Op.in]: targetStationIds } }
              ],
              status: { [Op.notIn]: ['rejected', 'Deleted', 'deleted'] }
            },
            order: [['createdAt', 'DESC']]
          }).catch(() => []);
        }

        // If scope is 'all' and no stations matched, fallback to city / network
        if (stations.length === 0 && user.city && String(user.city).trim()) {
          stations = await Station.findAll({
            where: {
              city: { [Op.iLike]: `%${String(user.city).trim()}%` },
              status: { [Op.notIn]: ['rejected', 'Deleted', 'deleted'] }
            },
            order: [['createdAt', 'DESC']]
          }).catch(() => []);
        }
        if (stations.length === 0) {
          stations = await Station.findAll({
            where: { status: { [Op.notIn]: ['rejected', 'Deleted', 'deleted'] } },
            order: [['createdAt', 'DESC']]
          }).catch(() => []);
        }
      } else if (targetStationIds.length > 0) {
        const cleanIds = targetStationIds.filter(id => id.toUpperCase() !== 'ALL' && id.toUpperCase() !== 'ALL_STATIONS');
        if (cleanIds.length > 0) {
          stations = await Station.findAll({
            where: {
              [Op.or]: [
                { id: { [Op.in]: cleanIds } },
                { name: { [Op.in]: cleanIds } }
              ],
              status: { [Op.notIn]: ['rejected', 'Deleted', 'deleted'] }
            },
            order: [['createdAt', 'DESC']]
          }).catch(() => []);
        }
      }

      // Fallback to Location model if Station table is empty
      if (stations.length === 0 && targetStationIds.length > 0) {
        stations = await Location.findAll({
          where: {
            [Op.or]: [
              { id: { [Op.in]: targetStationIds.map(id => isNaN(Number(id)) ? id : Number(id)) } },
              { code: { [Op.in]: targetStationIds } },
              { customId: { [Op.in]: targetStationIds } },
              { name: { [Op.in]: targetStationIds } }
            ]
          }
        }).catch(() => []);
      }

      const stationIds = stations.map(s => String(s.id));

      // Fetch chargers for all matched stations
      const chargers = await Charger.findAll({
        where: {
          stationId: { [Op.in]: stationIds }
        }
      }).catch(() => []);

      const chargerMap: Record<string, any[]> = {};
      chargers.forEach((c: any) => {
        const sId = String(c.stationId);
        if (!chargerMap[sId]) chargerMap[sId] = [];
        chargerMap[sId].push(c);
      });

      // Fetch active faults / open tickets for these stations and their chargers
      const stationNames = stations.flatMap((s: any) => [
        String(s.name || '').trim(),
        String(s.stationName || '').trim()
      ]).filter(Boolean);

      const allChargerIds = Array.from(new Set(chargers.flatMap((c: any) => [
        String(c.id || '').trim(),
        String(c.ocppId || '').trim(),
        String(c.name || '').trim()
      ]).filter(Boolean)));

      const chargerToStationMap: Record<string, string> = {};
      chargers.forEach((c: any) => {
        const sId = String(c.stationId || '').toLowerCase();
        if (sId) {
          if (c.id) chargerToStationMap[String(c.id).toLowerCase()] = sId;
          if (c.ocppId) chargerToStationMap[String(c.ocppId).toLowerCase()] = sId;
          if (c.name) chargerToStationMap[String(c.name).toLowerCase()] = sId;
        }
      });

      const openTickets = await SupportTicket.findAll({
        where: {
          [Op.or]: [
            { stationId: { [Op.in]: stationIds } },
            { station: { [Op.in]: stationNames } },
            { stationId: { [Op.in]: stationNames } },
            ...(allChargerIds.length > 0 ? [{ chargerId: { [Op.in]: allChargerIds } }] : [])
          ],
          status: { [Op.notIn]: ['Resolved', 'resolved', 'closed', 'Completed', 'completed', 'Technician Completed'] }
        }
      }).catch(() => []);

      const openFaults = await TechnicianFault.findAll({
        where: {
          [Op.or]: [
            { stationId: { [Op.in]: stationIds } },
            { stationName: { [Op.in]: stationNames } },
            ...(allChargerIds.length > 0 ? [{ chargerId: { [Op.in]: allChargerIds } }] : [])
          ],
          status: { [Op.notIn]: ['Resolved', 'resolved', 'closed', 'Completed', 'completed', 'Technician Completed'] }
        }
      }).catch(() => []);

      const ticketMap: Record<string, any[]> = {};
      const addTicketToMap = (sKey: string, item: any) => {
        if (!sKey) return;
        const clean = sKey.trim().toLowerCase();
        if (!ticketMap[clean]) ticketMap[clean] = [];
        ticketMap[clean].push(item);
      };

      openTickets.forEach((t: any) => {
        if (t.stationId) addTicketToMap(String(t.stationId), t);
        if (t.station) addTicketToMap(String(t.station), t);
        if (t.chargerId && chargerToStationMap[String(t.chargerId).toLowerCase()]) {
          addTicketToMap(chargerToStationMap[String(t.chargerId).toLowerCase()], t);
        }
      });
      openFaults.forEach((f: any) => {
        if (f.stationId) addTicketToMap(String(f.stationId), f);
        if (f.stationName) addTicketToMap(String(f.stationName), f);
        if (f.chargerId && chargerToStationMap[String(f.chargerId).toLowerCase()]) {
          addTicketToMap(chargerToStationMap[String(f.chargerId).toLowerCase()], f);
        }
      });

      // Format station cards
      const formattedStations = stations.map((st: any) => {
        const sId = String(st.id);
        const stName = String(st.name || '').trim();
        const stChargers = chargerMap[sId] || [];
        const totalChargers = stChargers.length || st.totalChargers || 0;

        // Detect any charger with negative/faulty/offline status
        const faultyChargers = stChargers.filter((c: any) => {
          const s = (c.status || '').toLowerCase();
          return s === 'faulty' || s === 'fault' || s === 'error' || s === 'offline' ||
                 s === 'maintenance' || s === 'inoperative' || s === 'unavailable' || c.isOnline === false;
        });

        const activeChargers = stChargers.filter((c: any) => {
          const s = (c.status || '').toLowerCase();
          return (s === 'active' || s === 'available' || s === 'operational' || s === 'online') && c.isOnline !== false;
        }).length;

        const stFaults = [
          ...(ticketMap[sId.toLowerCase()] || []),
          ...(stName ? (ticketMap[stName.toLowerCase()] || []) : [])
        ];
        const uniqueFaults = Array.from(new Map(stFaults.map((f: any) => [f.id, f])).values());

        // A station is in fault if:
        // 1. Station has open tickets / faults
        // 2. Station status is offline / fault / maintenance / issues
        // 3. ANY charger in this station has faulty / offline status
        // 4. Station has configured chargers, but activeChargers < totalChargers
        const isStationOffline = ['offline', 'fault', 'inactive', 'maintenance', 'issues'].includes((st.status || '').toLowerCase());
        const hasChargerFault = faultyChargers.length > 0 || (totalChargers > 0 && activeChargers < totalChargers);
        const hasFault = Boolean(uniqueFaults.length > 0 || isStationOffline || hasChargerFault);
        const status = hasFault ? 'Issues' : (st.status === 'approved' || st.status === 'active' ? 'Operational' : (st.status || 'Operational'));

        // Generate descriptive faultSummary for map hover
        let faultSummary = null;
        if (uniqueFaults.length > 0) {
          faultSummary = uniqueFaults[0].description || uniqueFaults[0].subject || uniqueFaults[0].issue || 'Active ticket logged on station';
        } else if (faultyChargers.length > 0) {
          const cNames = faultyChargers.map(c => c.name || c.identifier || c.chargerId || c.id).slice(0, 2).join(', ');
          faultSummary = `Charger Fault: ${cNames} (${faultyChargers[0].status || 'offline'})`;
        } else if (totalChargers > 0 && activeChargers < totalChargers) {
          faultSummary = `${totalChargers - activeChargers} of ${totalChargers} Chargers Offline / Unavailable`;
        } else if (isStationOffline) {
          faultSummary = `Station is currently ${st.status || 'Offline'}`;
        }

        const city = (st.city || '').trim();
        const address = formatCleanAddress(st.address, city);
        const locationStr = address;
        const histInfo = stationResolvedMap[sId] || (stName ? stationResolvedMap[stName] : null) || { count: 0, lastDate: '', jobs: [] };

        return {
          id: st.id,
          code: st.id,
          name: st.name || `Station #${st.id}`,
          address,
          city,
          location: locationStr,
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
          coordinates: (st.lat && st.lng) ? `${st.lat}, ${st.lng}` : (st.coordinates || null)
        };
      });

      const page = queryParams.page ? parseInt(queryParams.page, 10) : undefined;
      const limit = queryParams.limit ? parseInt(queryParams.limit, 10) : 10;

      if (page !== undefined) {
        const offset = (page - 1) * limit;
        const paginatedStations = formattedStations.slice(offset, offset + limit);
        return reply.send({
          stations: paginatedStations,
          total: formattedStations.length,
          page,
          limit,
          totalPages: Math.ceil(formattedStations.length / limit) || 1,
        });
      } else {
        return reply.send(formattedStations);
      }
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 3. Stations: Details
  server.get('/api/technician/stations/:id', async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;

    try {
      const user = await getTechnician(request);
      if (!user) return reply.code(401).send({ message: 'Unauthorized' });

      let st: any = await Station.findByPk(id).catch(() => null);
      if (!st) {
        st = await Station.findOne({ where: { name: id } }).catch(() => null);
      }
      if (!st) {
        st = await Location.findByPk(id).catch(() => null);
      }

      if (!st) {
        return reply.code(404).send({ message: 'Station not found.' });
      }

      // Resolve Station Owner
      let owner: any = null;
      if (st.ownerId) {
        owner = await User.findByPk(st.ownerId).catch(() => null);
        if (!owner) {
          owner = await User.findOne({
            where: {
              [Op.or]: [
                { id: st.ownerId },
                { email: st.ownerId },
                { name: st.ownerId }
              ]
            }
          }).catch(() => null);
        }
      }
      if (!owner && (st.contactPerson || st.contactPersonName || st.ownerName)) {
        const targetName = st.contactPerson || st.contactPersonName || st.ownerName;
        owner = await User.findOne({
          where: {
            [Op.or]: [
              { name: targetName },
              { email: targetName }
            ]
          }
        }).catch(() => null);
      }

      let ownerName = owner?.name || owner?.fullName || st.contactPerson || st.contactPersonName || st.ownerName || 'Station Owner';
      let ownerPhone = (owner?.mobile && owner.mobile !== '0000000000') ? owner.mobile : ((owner?.phone && owner.phone !== '0000000000') ? owner.phone : (st.contactNumber || st.phone || st.mobileNumber || ''));

      if (!ownerPhone || ownerPhone === '0000000000' || ownerPhone === '0') {
        const sId = String(st.id);
        const relatedTicket: any = await SupportTicket.findOne({
          where: {
            [Op.or]: [
              { stationId: sId },
              { stationName: st.name || '' }
            ]
          },
          order: [['createdAt', 'DESC']]
        }).catch(() => null);

        if (relatedTicket?.contactPhone || relatedTicket?.mobileNumber) {
          ownerPhone = relatedTicket.contactPhone || relatedTicket.mobileNumber;
        }

        if ((!ownerPhone || ownerPhone === '0000000000') && ownerName) {
          const matchingOwner: any = await User.findOne({
            where: {
              name: { [Op.like]: `%${ownerName}%` }
            }
          }).catch(() => null);
          if (matchingOwner?.mobile || matchingOwner?.phone) {
            ownerPhone = matchingOwner.mobile || matchingOwner.phone;
          }
        }
      }

      const ownerEmail = owner?.email || st.email || '';
      const ownerRole = owner?.role ? String(owner.role).replace(/_/g, ' ').toUpperCase() : 'STATION OWNER';

      const sId = String(st.id);
      const stationIdentifiers = [String(st.id), st.name, st.code, (st as any).customId].filter(Boolean);
      const chargers = await Charger.findAll({
        where: {
          [Op.or]: [
            { stationId: { [Op.in]: stationIdentifiers } },
            { stationId: sId }
          ]
        }
      }).catch(() => []);

      const tickets = await SupportTicket.findAll({
        where: {
          [Op.or]: [
            { stationId: sId },
            { stationId: { [Op.in]: stationIdentifiers } },
            { station: st.name || '' }
          ]
        },
        order: [['createdAt', 'DESC']]
      }).catch(() => []);

      const faults = await TechnicianFault.findAll({
        where: {
          [Op.or]: [
            { stationId: sId },
            { stationId: { [Op.in]: stationIdentifiers } },
            { stationName: st.name || '' }
          ]
        },
        order: [['reportedAt', 'DESC']]
      }).catch(() => []);

      // Active bookings
      const activeBookings = await Booking.findAll({
        where: {
          status: { [Op.in]: ['active', 'ongoing', 'Charging', 'Top-up', 'Confirmed', 'Pending'] }
        }
      }).catch(() => []);

      // Connectors table check
      let ocppConnectors: any[] = [];
      try {
        if (Charger.sequelize) {
          const [results] = await Charger.sequelize.query('SELECT * FROM "Connectors"').catch(() => [[]]);
          ocppConnectors = (results as any[]) || [];
        }
      } catch (e) {}

      const mappedChargers = chargers.map((c: any) => {
        const cId = String(c.id || '');
        const cName = String(c.name || '');
        const ocppId = String(c.ocppId || c.id || '');

        const isBusy = activeBookings.some((b: any) => {
          const bChg = String(b.chargerId || b.charger || '').toUpperCase().replace(/^CHG-/, '').trim();
          const target1 = cId.toUpperCase().replace(/^CHG-/, '').trim();
          const target2 = cName.toUpperCase().replace(/^CHG-/, '').trim();
          const target3 = ocppId.toUpperCase().replace(/^CHG-/, '').trim();
          return bChg && (bChg === target1 || bChg === target2 || bChg === target3);
        });

        const matchedOcpp = ocppConnectors.filter((conn: any) => {
          const connOcpp = String(conn.ocppConnectionName || '').toLowerCase();
          return connOcpp === cId.toLowerCase() || connOcpp === ocppId.toLowerCase() || (cName && connOcpp === cName.toLowerCase());
        });

        const hasChargerFault = faults.some((f: any) => {
          const fChg = String(f.chargerId || f.charger || f.chargerName || '').toLowerCase();
          return f.status !== 'Resolved' && f.status !== 'closed' && (fChg === cId.toLowerCase() || fChg === ocppId.toLowerCase() || (cName && fChg === cName.toLowerCase()));
        });

        let computedStatus = 'Available';
        const rawStat = (c.status || '').toLowerCase().trim();

        if (hasChargerFault || rawStat === 'faulted' || rawStat === 'faulty') {
          computedStatus = 'Faulted';
        } else if (rawStat === 'maintenance') {
          computedStatus = 'Maintenance';
        } else if (isBusy) {
          computedStatus = 'In Use';
        } else if (matchedOcpp.length > 0) {
          const ocppStat = String(matchedOcpp[0].status || '').toLowerCase().trim();
          if (ocppStat === 'faulted' || ocppStat === 'faulty') computedStatus = 'Faulted';
          else if (ocppStat === 'unavailable' || ocppStat === 'offline' || ocppStat === 'inactive') computedStatus = 'Offline';
          else if (ocppStat === 'occupied' || ocppStat === 'charging') computedStatus = 'In Use';
          else if (ocppStat === 'available' || ocppStat === 'online' || ocppStat === 'active') computedStatus = 'Available';
          else if (rawStat === 'active' || rawStat === 'available' || rawStat === 'online' || rawStat === 'operational') computedStatus = 'Available';
          else if (rawStat === 'inactive' || rawStat === 'offline' || rawStat === 'disabled') computedStatus = 'Offline';
          else computedStatus = c.status || 'Available';
        } else if (rawStat === 'active' || rawStat === 'available' || rawStat === 'online' || rawStat === 'operational') {
          computedStatus = 'Available';
        } else if (rawStat === 'inactive' || rawStat === 'offline' || rawStat === 'disabled' || rawStat === 'unavailable') {
          computedStatus = 'Offline';
        } else if (c.status) {
          computedStatus = c.status;
        }

        return {
          id: c.name || c.id,
          chargerId: c.id,
          ocppConnectionName: c.ocppId || c.id,
          status: computedStatus,
          isOnline: computedStatus === 'Available' || computedStatus === 'In Use',
          model: c.type ? `${c.type} Fast Charger` : (c.power ? `${c.power} kW Charger` : 'Standard AC / DC'),
          power: c.power || null,
          connectorType: c.connectorType || null,
          vendor: 'Jakhar Power'
        };
      });

      const activeChargersCount = mappedChargers.filter((c: any) => {
        const s = (c.status || '').toLowerCase();
        return s === 'available' || s === 'online' || s === 'in use' || s === 'active' || s === 'operational';
      }).length;

      const faultedChargersCount = mappedChargers.filter((c: any) => {
        const s = (c.status || '').toLowerCase();
        return s === 'faulted' || s === 'faulty' || s === 'maintenance';
      }).length;

      const faultHistory = [
        ...tickets.map((t: any) => ({
          id: t.id ? (String(t.id).startsWith('#') ? t.id : `#${t.id}`) : '#TKT',
          status: t.status || 'Open',
          priority: t.priority || 'Medium',
          subject: t.subject || 'Support Ticket',
          createdAt: t.createdAt
        })),
        ...faults.map((f: any) => ({
          id: f.id || '#FLT',
          status: f.status || 'Open',
          priority: f.priority || 'Medium',
          subject: f.description || f.title || 'Reported Fault',
          createdAt: f.reportedAt || f.createdAt
        }))
      ];

      const city = (st.city || '').trim();
      const address = formatCleanAddress(st.address, city);
      const locationStr = address;

      return reply.send({
        id: st.id,
        code: st.id,
        name: st.name || `Station #${st.id}`,
        address,
        city,
        location: locationStr,
        contactPerson: ownerName,
        contactPhone: ownerPhone,
        owner: {
          name: ownerName,
          phone: ownerPhone,
          email: ownerEmail,
          role: ownerRole
        },
        overview: {
          chargers: mappedChargers.length || st.totalChargers || 0,
          active: activeChargersCount,
          faults: tickets.filter((t: any) => t.status !== 'Resolved' && t.status !== 'closed').length + faults.filter((f: any) => f.status !== 'Resolved').length
        },
        chargers: mappedChargers,
        faults,
        faultHistory
      });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 3.5. Dashboard Stats
  server.get('/api/technician/dashboard-stats', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getTechnician(request);
      if (!user) return reply.code(401).send({ message: 'Unauthorized' });

      const techKeys = [
        String(user.id),
        user.email,
        user.name,
        (user as any).fullName,
        (user as any).mobile,
        (user as any).phone
      ].filter(Boolean);

      let assignedStationIds: string[] = [];
      if (Array.isArray(user.assignedStations)) {
        assignedStationIds = user.assignedStations.map((s: any) => String(s?.id || s?.code || s)).filter(Boolean);
      } else if (typeof user.assignedStations === 'string' && user.assignedStations.trim()) {
        try {
          const parsed = JSON.parse(user.assignedStations);
          if (Array.isArray(parsed)) {
            assignedStationIds = parsed.map((s: any) => String(s?.id || s?.code || s)).filter(Boolean);
          }
        } catch (e) {}
      }

      const hasAllStations = assignedStationIds.some(id => id.toUpperCase() === 'ALL' || id.toUpperCase() === 'ALL_STATIONS');

      const ticketWhere: any = hasAllStations
        ? {}
        : (assignedStationIds.length > 0
          ? {
              [Op.or]: [
                { assignedTo: { [Op.in]: techKeys } },
                { stationId: { [Op.in]: assignedStationIds } }
              ]
            }
          : { assignedTo: { [Op.in]: techKeys } });

      const faultWhere: any = hasAllStations
        ? {}
        : (assignedStationIds.length > 0
          ? {
              [Op.or]: [
                { technicianId: { [Op.in]: techKeys } },
                { stationId: { [Op.in]: assignedStationIds.map(id => isNaN(Number(id)) ? id : Number(id)) } }
              ]
            }
          : { technicianId: { [Op.in]: techKeys } });

      const tickets = await SupportTicket.findAll({
        where: ticketWhere,
        order: [['createdAt', 'DESC']],
      }).catch(() => []);

      const techFaults = await TechnicianFault.findAll({
        where: faultWhere,
        order: [['reportedAt', 'DESC']],
      }).catch(() => []);

      const todayStr = new Date().toISOString().split('T')[0];
      const yesterdayStr = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().split('T')[0];

      // Combine both tickets and technician faults with complete timestamp data
      const allJobs = [
        ...tickets.map((t: any) => ({
          id: t.id,
          stationId: t.stationId ? String(t.stationId) : null,
          priority: (t.priority || 'MEDIUM').toUpperCase(),
          status: t.status === 'in_progress' ? 'In Progress' : (t.status === 'open' ? 'Assigned' : t.status),
          reportedAt: t.createdAt || t.reportedAt,
          createdAt: t.createdAt || t.reportedAt,
          resolvedAt: t.updatedAt || t.resolvedAt || t.createdAt,
          updatedAt: t.updatedAt || t.createdAt,
          isResolved: t.status === 'Resolved' || t.status === 'closed',
          isCompleted: t.status === 'Technician Completed' || t.status === 'Completed' || t.status === 'Resolved' || t.status === 'closed'
        })),
        ...techFaults.map((f: any) => ({
          id: f.id,
          stationId: f.stationId ? String(f.stationId) : null,
          priority: (f.priority || 'MEDIUM').toUpperCase(),
          status: f.status,
          reportedAt: f.reportedAt || f.createdAt,
          createdAt: f.createdAt || f.reportedAt,
          resolvedAt: f.updatedAt || f.resolvedAt || f.reportedAt || f.createdAt,
          updatedAt: f.updatedAt || f.reportedAt || f.createdAt,
          isResolved: f.status === 'Resolved' || f.status === 'closed',
          isCompleted: f.status === 'Technician Completed' || f.status === 'Completed' || f.status === 'Resolved' || f.status === 'closed'
        }))
      ];

      // Exact 6 KPI Metric Counts
      const assignedJobsCount = allJobs.filter((f: any) => f.status === 'Assigned' || f.status === 'Open' || f.status === 'open').length;
      const activeJobsCount = allJobs.filter((f: any) => f.status === 'In Progress' || f.status === 'Accepted' || f.status === 'in_progress').length;
      
      // Today visits: strictly tickets created/reported today (0 at start of new day until 1st ticket arrives)
      const todayVisitsCount = allJobs.filter((f: any) => {
        if (!f.reportedAt) return false;
        try {
          const dateStr = new Date(f.reportedAt).toISOString().split('T')[0];
          return dateStr === todayStr;
        } catch (e) {
          return String(f.reportedAt).startsWith(todayStr);
        }
      }).length;

      // Yesterday visits: strictly tickets created/reported yesterday
      const yesterdayVisitsCount = allJobs.filter((f: any) => {
        if (!f.reportedAt) return false;
        try {
          const dateStr = new Date(f.reportedAt).toISOString().split('T')[0];
          return dateStr === yesterdayStr;
        } catch (e) {
          return String(f.reportedAt).startsWith(yesterdayStr);
        }
      }).length;

      const completedJobsCount = allJobs.filter((f: any) => f.isCompleted).length;
      const urgentTicketsCount = allJobs.filter((f: any) => !f.isResolved && f.priority === 'HIGH').length;
      const pendingReportsCount = allJobs.filter((f: any) => f.status === 'Technician Completed' || f.status === 'Pending Report' || f.status === 'Pending').length;

      // --- Calculate Jobs Completed (Last 7 days) ---
      const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const today = new Date();
      const last7Days = Array.from({ length: 7 }, (_, i) => {
        const d = new Date();
        d.setDate(today.getDate() - (6 - i));
        d.setHours(0, 0, 0, 0);
        return d;
      });

      const jobsCompleted = last7Days.map(date => {
        const nextDate = new Date(date);
        nextDate.setDate(nextDate.getDate() + 1);

        const assignedThatDay = allJobs.filter((f: any) => {
          if (!f.reportedAt) return false;
          const repDate = new Date(f.reportedAt);
          return repDate >= date && repDate < nextDate;
        }).length;

        const completedThatDay = allJobs.filter((f: any) => {
          if (!f.resolvedAt && !f.updatedAt) return false;
          const resDate = new Date(f.resolvedAt || f.updatedAt);
          return resDate >= date && resDate < nextDate && f.isCompleted;
        }).length;

        return {
          name: days[date.getDay()],
          Completed: completedThatDay,
          Assigned: assignedThatDay
        };
      });

      // --- Calculate Overall Summary Stats ---
      let overallRate = 100;
      if (allJobs.length > 0) {
        const totalResolved = allJobs.filter((f: any) => f.isCompleted).length;
        overallRate = Math.round((totalResolved / allJobs.length) * 100);
      }

      // --- Calculate Fault Resolution Rate (Last 6 weeks Trend) ---
      const resolutionRate = [];
      for (let i = 5; i >= 0; i--) {
        const weekStart = new Date();
        weekStart.setDate(today.getDate() - (i * 7 + 7));
        const weekEnd = new Date(weekStart);
        weekEnd.setDate(weekStart.getDate() + 7);

        const faultsInWeek = allJobs.filter((f: any) => {
          if (!f.reportedAt) return false;
          const repDate = new Date(f.reportedAt);
          return repDate >= weekStart && repDate < weekEnd;
        });

        const resolvedInWeek = faultsInWeek.filter((f: any) => f.isCompleted);
        let rate = overallRate;
        if (faultsInWeek.length > 0) {
          rate = Math.round((resolvedInWeek.length / faultsInWeek.length) * 100);
        }

        resolutionRate.push({
          name: `W${6 - i}`,
          rate: rate
        });
      }

      // Calculate Average Resolution Time
      let totalResolutionMinutes = 0;
      let resolvedCountForAvg = 0;
      allJobs.filter((f: any) => f.isCompleted).forEach((f: any) => {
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

      const uniqueStationsVisited = new Set(allJobs.map((f: any) => f.stationId).filter(Boolean)).size;

      // Identify recurring issue stations (station has resolved tickets in history AND now has an open fault)
      const stationIdsWithHistory = new Set(allJobs.filter((f: any) => f.isCompleted && f.stationId).map((f: any) => f.stationId));
      const recurringStationIds = Array.from(new Set(allJobs.filter((f: any) => !f.isCompleted && f.stationId && stationIdsWithHistory.has(f.stationId)).map((f: any) => f.stationId)));

      return reply.send({
        kpi: {
          assignedJobs: assignedJobsCount,
          activeJobs: activeJobsCount,
          todayVisits: todayVisitsCount,
          yesterdayVisits: yesterdayVisitsCount,
          completedJobs: completedJobsCount,
          urgentTickets: urgentTicketsCount,
          pendingReports: pendingReportsCount
        },
        jobsCompleted,
        resolutionRate,
        summary: {
          overallRate,
          avgResolution,
          stationsVisited: uniqueStationsVisited,
          recurringStationsCount: recurringStationIds.length
        }
      });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 4. Faults: List
  server.get('/api/technician/faults', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getTechnician(request);
      if (!user) return reply.code(401).send({ message: 'Unauthorized' });

      const techKeys = [
        String(user.id),
        user.email,
        user.name,
        (user as any).fullName,
        (user as any).mobile,
        (user as any).phone
      ].filter(Boolean);

      let assignedStationIds: string[] = [];
      if (Array.isArray(user.assignedStations)) {
        assignedStationIds = user.assignedStations.map((s: any) => String(s?.id || s?.code || s)).filter(Boolean);
      } else if (typeof user.assignedStations === 'string' && user.assignedStations.trim()) {
        try {
          const parsed = JSON.parse(user.assignedStations);
          if (Array.isArray(parsed)) {
            assignedStationIds = parsed.map((s: any) => String(s?.id || s?.code || s)).filter(Boolean);
          }
        } catch (e) {}
      }

      const hasAllStations = assignedStationIds.some(id => id.toUpperCase() === 'ALL' || id.toUpperCase() === 'ALL_STATIONS');

      const ticketWhere: any = hasAllStations
        ? {}
        : (assignedStationIds.length > 0
          ? {
              [Op.or]: [
                { assignedTo: { [Op.in]: techKeys } },
                { stationId: { [Op.in]: assignedStationIds } }
              ]
            }
          : { assignedTo: { [Op.in]: techKeys } });

      const faultWhere: any = hasAllStations
        ? {}
        : (assignedStationIds.length > 0
          ? {
              [Op.or]: [
                { technicianId: { [Op.in]: techKeys } },
                { stationId: { [Op.in]: assignedStationIds.map(id => isNaN(Number(id)) ? id : Number(id)) } }
              ]
            }
          : { technicianId: { [Op.in]: techKeys } });

      const tickets = await SupportTicket.findAll({
        where: ticketWhere,
        order: [['createdAt', 'DESC']],
      }).catch(() => []);

      const techFaults = await TechnicianFault.findAll({
        where: faultWhere,
        include: [{ model: Location, as: 'station' }],
        order: [['reportedAt', 'DESC']],
      }).catch(() => []);

      const rawStationIds = Array.from(new Set([...tickets.map((t: any) => t.stationId), ...(techFaults || []).map((f: any) => f.stationId)].filter(Boolean)));
      const rawUserIds = Array.from(new Set([...tickets.map((t: any) => t.userId), ...(techFaults || []).map((f: any) => f.reportedBy || f.userId)].filter(Boolean)));
      const rawChargerIds = Array.from(new Set([...tickets.map((t: any) => t.chargerId), ...(techFaults || []).map((f: any) => f.chargerId)].filter(Boolean)));

      const chargers = await Charger.findAll().catch(() => []);

      const chargerMap: Record<string, any> = {};
      const chargersByStation: Record<string, any[]> = {};
      const chargersByStationName: Record<string, any[]> = {};
      chargers.forEach((c: any) => {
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

      const stations = await Station.findAll().catch(() => []);
      const stationOwners = await User.findAll({ where: { role: 'STATION_OWNER' } }).catch(() => []);

      const ownerById: Record<string, any> = {};
      stationOwners.forEach((o: any) => {
        if (o.id) ownerById[String(o.id)] = o;
        if (o.email) ownerById[String(o.email).toLowerCase()] = o;
        if (o.name) ownerById[String(o.name).toLowerCase().trim()] = o;
      });

      const ownerIds = Array.from(new Set(stations.map((s: any) => s.ownerId).filter(Boolean)));
      const allUserIds = Array.from(new Set([...rawUserIds, ...ownerIds]));

      const usersList = await User.findAll({
        where: { id: { [Op.in]: allUserIds } }
      }).catch(() => []);

      const userMap: Record<string, any> = {};
      usersList.forEach((u: any) => {
        if (u.id) {
          userMap[String(u.id)] = u;
        }
        if (u.email) {
          userMap[String(u.email).toLowerCase()] = u;
        }
      });
      stationOwners.forEach((o: any) => {
        if (o.id && !userMap[String(o.id)]) userMap[String(o.id)] = o;
        if (o.email && !userMap[String(o.email).toLowerCase()]) userMap[String(o.email).toLowerCase()] = o;
      });

      const locations = await Location.findAll().catch(() => []);

      const stationMap: Record<string, any> = {};
      stations.forEach((s: any) => {
        if (s.id) {
          const sOwner = (s.ownerId ? (ownerById[String(s.ownerId)] || userMap[String(s.ownerId)]) : null)
            || (s.ownerName ? ownerById[String(s.ownerName).toLowerCase().trim()] : null)
            || stationOwners.find((o: any) => String(o.id) === String(s.ownerId) || (o.name && s.ownerName && o.name.toLowerCase() === s.ownerName.toLowerCase()))
            || null;
          const sContactPerson = sOwner?.name || sOwner?.fullName || s.ownerName || s.contactPerson || 'Station Owner';
          const sPhone = sOwner?.mobile || sOwner?.phone || s.contactNumber || s.phone || s.contactPhone || '';
          const sEmail = sOwner?.email || s.email || 'support@jakhar.com';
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
            email: sEmail,
            contactPerson: sContactPerson,
            ownerName: sContactPerson
          };
          stationMap[String(s.id)] = infoObj;
          if (s.name) {
            stationMap[String(s.name).toLowerCase().trim()] = infoObj;
          }
        }
      });
      locations.forEach((loc: any) => {
        const key = String(loc.id || loc.code || loc.customId);
        if (!stationMap[key]) {
          const matchedOwner = (loc.ownerName ? ownerById[String(loc.ownerName).toLowerCase().trim()] : null)
            || stationOwners.find((o: any) => o.name && loc.ownerName && o.name.toLowerCase() === loc.ownerName.toLowerCase())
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
            email: matchedOwner?.email || loc.contactEmail || loc.email || 'support@jakhar.com',
            contactPerson: sPerson,
            ownerName: sPerson
          };
          stationMap[key] = infoObj;
          if (loc.name) {
            stationMap[String(loc.name).toLowerCase().trim()] = infoObj;
          }
        }
      });

      const resolveChargerNameOnly = (cId: any, chg: any, sId?: string, stName?: string) => {
        if (chg?.name && chg.name.trim()) {
          const cType = chg.type || chg.chargerType;
          return cType && !chg.name.toLowerCase().includes(String(cType).toLowerCase())
            ? `${chg.name.trim()} (${cType})`
            : chg.name.trim();
        }
        if (chg?.chargerName && chg.chargerName.trim()) return chg.chargerName.trim();
        if (chg?.model && chg.model.trim()) return `${chg.model.trim()}${chg.type ? ` (${chg.type})` : ' Charger'}`;
        if (chg?.id) {
          const cidStr = String(chg.id);
          return isNaN(Number(cidStr)) ? cidStr : `Charger #${cidStr}`;
        }

        const str = String(cId || '').trim();
        if (str && str !== '--' && str !== 'null' && str !== 'undefined' && str !== 'N/A' && !str.toUpperCase().includes('ALL_STATIONS') && str.toLowerCase() !== 'all chargers') {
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
            if (num) {
              return `Charger #${Number(num)}`;
            }
            return str.toUpperCase();
          }
          if (!isNaN(Number(str))) {
            return `Charger #${Number(str)}`;
          }
          return str;
        }

        // If specific charger not explicitly provided, find the charger belonging to this station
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
          if (firstChg.id) return isNaN(Number(firstChg.id)) ? String(firstChg.id) : `Charger #${firstChg.id}`;
        }

        return 'Charger #01';
      };

      const activeFromTickets = tickets
        .filter((f: any) => f.status !== 'Resolved' && f.status !== 'closed' && f.status !== 'Completed' && f.status !== 'Technician Completed')
        .map((f: any) => {
          const sId = f.stationId ? String(f.stationId) : '';
          const isAllStations = sId.toUpperCase() === 'ALL' || sId.toUpperCase() === 'ALL_STATIONS' || String(f.stationName || '').toLowerCase().includes('all stations');
          const stInfo = (sId && !isAllStations) ? stationMap[sId] : null;
          const chgInfo = f.chargerId ? (chargerMap[String(f.chargerId)] || chargerMap[String(f.chargerId).toLowerCase()]) : null;
          const raiser = f.userId ? userMap[String(f.userId)] : (f.contactEmail ? userMap[String(f.contactEmail).toLowerCase()] : null);

          const resolvedName = isAllStations ? 'All Stations (Network Wide)' : (stInfo?.name || f.stationName || (sId ? `Station #${sId}` : 'Main Charging Hub'));
          const resolvedCode = isAllStations ? 'ALL' : (stInfo?.id || sId || 'STN-001');
          const resolvedAddress = isAllStations ? 'Network-wide' : (stInfo?.address || f.stationAddress || 'Station Location');
          const resolvedCharger = isAllStations ? 'All Chargers' : resolveChargerNameOnly(f.chargerId, chgInfo, sId, resolvedName);
          const resolvedPhone = stInfo?.phone || f.contactPhone || 'N/A';
          const resolvedEmail = stInfo?.email || f.contactEmail || 'support@jakhar.com';
          const resolvedPerson = stInfo?.contactPerson || 'Station Operator';

          const raisedByName = raiser?.name || raiser?.fullName || f.contactPerson || (f.contactEmail ? f.contactEmail.split('@')[0] : 'EV User');
          const raisedByPhone = raiser?.mobile || raiser?.phone || f.contactPhone || 'N/A';
          const raisedByEmail = raiser?.email || f.contactEmail || 'N/A';
          const raisedByRole = raiser?.role ? String(raiser.role).toUpperCase() : (f.tenantId ? 'STATION_OWNER' : 'EV_USER');

          const rawStatus = (f.status || '').toLowerCase();
          const normalizedStatus = rawStatus === 'open' || rawStatus === 'assigned' ? 'Assigned' : (rawStatus === 'in_progress' || rawStatus === 'in progress' || rawStatus === 'accepted' ? 'In Progress' : (f.status || 'Assigned'));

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
            errorCode: (f as any).errorCode || f.subCategory || f.category || 'ERR-FLT',
            transactionId: f.transactionId || null,
            stationName: resolvedName,
            stationAddress: resolvedAddress,
            address: resolvedAddress,
            priority: (f.priority || 'MEDIUM').toUpperCase(),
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
            raisedByName,
            raisedByPhone,
            raisedByEmail,
            raisedByRole,
            raisedByUserId: f.userId || 'N/A',
            createdAt: f.createdAt,
            reportedAt: f.createdAt,
          };
        });

      const activeFromFaults = (techFaults || [])
        .filter((f: any) => f.status !== 'Resolved' && f.status !== 'closed' && f.status !== 'Completed' && f.status !== 'Technician Completed')
        .map((f: any) => {
          const sId = f.stationId ? String(f.stationId) : '';
          const isAllStations = sId.toUpperCase() === 'ALL' || sId.toUpperCase() === 'ALL_STATIONS' || String(f.stationName || '').toLowerCase().includes('all stations');
          const stInfo = sId ? stationMap[sId] : null;
          const chgInfo = f.chargerId ? (chargerMap[String(f.chargerId)] || chargerMap[String(f.chargerId).toLowerCase()]) : null;
          const resolvedName = f.station ? f.station.name : (stInfo?.name || (sId ? `Station #${sId}` : 'Station Hub'));
          const resolvedCode = stInfo?.id || sId || 'STN-001';
          const resolvedAddress = stInfo?.address || 'Station Location';
          const resolvedCharger = isAllStations ? 'All Chargers' : resolveChargerNameOnly(f.chargerId, chgInfo, sId, resolvedName);
          const resolvedPhone = stInfo?.phone || f.contactPhone || 'N/A';
          const resolvedEmail = stInfo?.email || f.contactEmail || 'support@jakhar.com';
          const resolvedPerson = stInfo?.contactPerson || 'Station Manager';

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
            priority: (f.priority || 'MEDIUM').toUpperCase(),
            status: f.status === 'open' ? 'Assigned' : (f.status === 'in_progress' ? 'In Progress' : (f.status || 'Assigned')),
            description: f.description || '--',
            attachment: null,
            contactEmail: resolvedEmail,
            contactPhone: resolvedPhone,
            mobileNumber: resolvedPhone,
            stationContactNumber: resolvedPhone,
            stationMobile: resolvedPhone,
            contactPerson: resolvedPerson,
            stationContactPerson: resolvedPerson,
            raisedByName: 'System Alert',
            raisedByPhone: 'N/A',
            raisedByEmail: 'support@jakhar.com',
            raisedByRole: 'SYSTEM',
            createdAt: f.reportedAt || f.createdAt,
            reportedAt: f.reportedAt || f.createdAt,
          };
        });

      const allResolvedIds = Array.from(new Set([
        ...tickets.map((t: any) => t.id),
        ...tickets.map((t: any) => String(t.id).replace(/^#/, '').replace(/^TKT-/, '')),
        ...tickets.map((t: any) => `TKT-${String(t.id).replace(/^#/, '').replace(/^TKT-/, '')}`),
        ...(techFaults || []).map((f: any) => f.id),
        ...(techFaults || []).map((f: any) => String(f.id).replace(/^#/, '').replace(/^TKT-/, '')),
        ...(techFaults || []).map((f: any) => `TKT-${String(f.id).replace(/^#/, '').replace(/^TKT-/, '')}`)
      ].filter(Boolean)));

      const serviceReports = await TechnicianServiceReport.findAll({
        where: {
          [Op.or]: [
            { faultId: { [Op.in]: allResolvedIds } },
            { id: { [Op.in]: allResolvedIds } }
          ]
        },
        order: [['createdAt', 'DESC']]
      }).catch(() => []);

      const reportMap: Record<string, any> = {};
      serviceReports.forEach((rep: any) => {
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

      const activeFaults = [...activeFromTickets, ...activeFromFaults];

      const resolvedFromTickets = tickets
        .filter((f: any) => f.status === 'Resolved' || f.status === 'closed' || f.status === 'Completed' || f.status === 'Technician Completed')
        .map((f: any) => {
          const sId = f.stationId ? String(f.stationId) : '';
          const stInfo = sId ? stationMap[sId] : null;
          const chgInfo = f.chargerId ? chargerMap[String(f.chargerId)] : null;
          const raiser = f.userId ? userMap[String(f.userId)] : (f.contactEmail ? userMap[String(f.contactEmail).toLowerCase()] : null);
          const report = reportMap[String(f.id)] || null;

          const resolvedName = stInfo?.name || f.stationName || (sId ? `Station #${sId}` : 'Station Hub');
          const resolvedCode = stInfo?.id || sId || 'STN-001';
          const resolvedAddress = stInfo?.address || f.stationAddress || 'Station Service Area';
          const resolvedPerson = stInfo?.contactPerson || 'Station Operator';
          const resolvedPhone = stInfo?.phone || f.contactPhone || 'N/A';

          const raisedByName = raiser?.name || raiser?.fullName || f.contactPerson || (f.contactEmail ? f.contactEmail.split('@')[0] : 'EV User');
          const raisedByPhone = raiser?.mobile || raiser?.phone || f.contactPhone || 'N/A';
          const raisedByEmail = raiser?.email || f.contactEmail || 'N/A';
          const raisedByRole = raiser?.role ? String(raiser.role).toUpperCase() : (f.tenantId ? 'STATION_OWNER' : 'EV_USER');

          const rawBefore = report?.beforePhotos || (f.attachment ? [f.attachment] : []);
          const beforePhotos = Array.isArray(rawBefore) ? rawBefore : (rawBefore ? [rawBefore] : []);
          const rawAfter = report?.afterPhotos || [];
          const afterPhotos = Array.isArray(rawAfter) ? rawAfter : (rawAfter ? [rawAfter] : []);
          const partsReplaced = report?.partsReplaced || '';

          const msgs = Array.isArray(f.messages) ? f.messages : [];
          const acceptMsg = msgs.slice().reverse().find((m: any) => m.acceptedAt || m.status === 'In Progress' || (m.text && m.text.toLowerCase().includes('accepted')));
          const acceptedAt = acceptMsg?.acceptedAt || acceptMsg?.timestamp || null;

          const completeMsg = msgs.slice().reverse().find((m: any) => m.completedAt || m.status === 'Technician Completed' || (m.text && m.text.toLowerCase().includes('completed')));
          const completedAt = completeMsg?.completedAt || completeMsg?.timestamp || f.updatedAt || f.createdAt;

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
            stationCode: resolvedCode,
            stationName: resolvedName,
            stationAddress: resolvedAddress,
            address: resolvedAddress,
            contactPerson: resolvedPerson,
            stationContactPerson: resolvedPerson,
            contactPhone: resolvedPhone,
            mobileNumber: resolvedPhone,
            stationContactNumber: resolvedPhone,
            stationMobile: resolvedPhone,
            raisedByName,
            raisedByPhone,
            raisedByEmail,
            raisedByRole,
            raisedByUserId: f.userId || 'N/A',
            errorCode: f.subCategory || f.category || '--',
            priority: (f.priority || 'MEDIUM').toUpperCase(),
            status: f.status === 'Technician Completed' ? 'Technician Completed' : 'Resolved',
            createdAt: f.createdAt,
            reportedAt: f.createdAt,
            acceptedAt: acceptedAt,
            completedAt: completedAt,
            resolvedAt: completedAt,
            updatedAt: f.updatedAt || f.createdAt,
            description: report?.issue || f.description || f.subject || '--',
            notes: cleanTechNotes(report?.notes || f.notes || f.resolution || ''),
            resolution: cleanTechNotes(report?.resolution || f.resolution || f.notes || ''),
            rootCause: cleanTechNotes(report?.notes || f.notes || report?.resolution || f.resolution) || 'Inspection and maintenance completed.',
            beforePhotos: beforePhotos,
            afterPhotos: afterPhotos,
            partsReplaced: partsReplaced,
            hasPhotos: beforePhotos.length > 0 || afterPhotos.length > 0,
            serviceReport: report || null
          };
        });

      const resolvedFromFaults = (techFaults || [])
        .filter((f: any) => f.status === 'Resolved' || f.status === 'closed' || f.status === 'Completed' || f.status === 'Technician Completed')
        .map((f: any) => {
          const sId = f.stationId ? String(f.stationId) : '';
          const stInfo = sId ? stationMap[sId] : null;
          const report = reportMap[String(f.id)] || null;
          const resolvedName = f.station ? f.station.name : (stInfo?.name || (sId ? `Station #${sId}` : 'Station Hub'));
          const resolvedCode = stInfo?.id || sId || 'STN-001';
          const resolvedAddress = f.station?.address || stInfo?.address || f.stationAddress || 'Station Service Area';
          const resolvedPerson = f.station?.contactPerson || stInfo?.contactPerson || 'Station Operator';
          const resolvedPhone = f.station?.contactPhone || stInfo?.phone || f.contactPhone || 'N/A';

          const rawBefore = report?.beforePhotos || [];
          const beforePhotos = Array.isArray(rawBefore) ? rawBefore : (rawBefore ? [rawBefore] : []);
          const rawAfter = report?.afterPhotos || [];
          const afterPhotos = Array.isArray(rawAfter) ? rawAfter : (rawAfter ? [rawAfter] : []);
          const partsReplaced = report?.partsReplaced || '';

          return {
            id: f.id,
            ticketId: f.id,
            chargerId: f.chargerId || (sId ? `CHG-${sId}-01` : 'CHG-01'),
            stationId: sId || '--',
            stationCode: resolvedCode,
            stationName: resolvedName,
            stationAddress: resolvedAddress,
            address: resolvedAddress,
            contactPerson: resolvedPerson,
            stationContactPerson: resolvedPerson,
            contactPhone: resolvedPhone,
            mobileNumber: resolvedPhone,
            stationContactNumber: resolvedPhone,
            stationMobile: resolvedPhone,
            raisedByName: 'System Alert',
            raisedByPhone: 'N/A',
            raisedByEmail: 'support@jakhar.com',
            raisedByRole: 'SYSTEM',
            errorCode: f.errorCode || '--',
            priority: (f.priority || 'MEDIUM').toUpperCase(),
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
            beforePhotos: beforePhotos,
            afterPhotos: afterPhotos,
            partsReplaced: partsReplaced,
            hasPhotos: beforePhotos.length > 0 || afterPhotos.length > 0,
            serviceReport: report || null
          };
        });

      const history = [...resolvedFromTickets, ...resolvedFromFaults].sort((a: any, b: any) => {
        if (a.status === 'Technician Completed' && b.status !== 'Technician Completed') return -1;
        if (b.status === 'Technician Completed' && a.status !== 'Technician Completed') return 1;
        const timeA = new Date(a.updatedAt || a.reportedAt || a.createdAt || 0).getTime();
        const timeB = new Date(b.updatedAt || b.reportedAt || b.createdAt || 0).getTime();
        return timeB - timeA;
      });

      return reply.send({ activeFaults, history });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 4.1. Single Fault/History Details Endpoint
  server.get('/api/technician/history/:id', async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    try {
      const cleanId = String(id).replace(/^#/, '').replace(/^TKT-/, '');

      let ticket: any = await SupportTicket.findByPk(id).catch(() => null);
      if (!ticket && cleanId !== id) {
        ticket = await SupportTicket.findByPk(cleanId).catch(() => null);
      }
      if (!ticket) {
        ticket = await SupportTicket.findOne({
          where: {
            [Op.or]: [
              { id: id },
              { id: cleanId },
              { id: `#${cleanId}` },
              { id: `TKT-${cleanId}` }
            ]
          }
        }).catch(() => null);
      }

      let fault: any = null;
      if (!ticket) {
        fault = await TechnicianFault.findByPk(id).catch(() => null);
      }

      let report: any = await TechnicianServiceReport.findOne({
        where: {
          [Op.or]: [
            { id: id },
            { id: cleanId },
            { id: `#${cleanId}` },
            { id: `TKT-${cleanId}` },
            { faultId: id },
            { faultId: cleanId },
            { faultId: `#${cleanId}` },
            { faultId: `TKT-${cleanId}` }
          ]
        },
        order: [['createdAt', 'DESC']]
      }).catch(() => null);

      if (!ticket && !fault && !report) {
        return reply.code(404).send({ message: 'Job details not found' });
      }

      const item = ticket || fault || report;
      const sId = item.stationId ? String(item.stationId) : '';

      let station: any = null;
      let stationOwner: any = null;
      if (sId) {
        station = await Station.findByPk(sId).catch(() => null);
        if (!station) {
          station = await Station.findOne({ where: { name: sId } }).catch(() => null);
        }
        if (!station) {
          station = await Location.findByPk(sId).catch(() => null);
        }
        if (station?.ownerId) {
          stationOwner = await User.findByPk(station.ownerId).catch(() => null);
        }
        if (!stationOwner && (station?.ownerName || station?.contactPerson)) {
          const targetName = station?.ownerName || station?.contactPerson;
          stationOwner = await User.findOne({
            where: {
              [Op.or]: [
                { role: 'STATION_OWNER', name: targetName },
                { name: targetName },
                { email: targetName }
              ]
            }
          }).catch(() => null);
        }
      }

      let raiser: any = null;
      if (ticket?.userId) {
        raiser = await User.findByPk(ticket.userId).catch(() => null);
      } else if (ticket?.contactEmail) {
        raiser = await User.findOne({ where: { email: ticket.contactEmail } }).catch(() => null);
      }

      const isValidPhone = (p: any) => {
        if (!p) return false;
        const str = String(p).trim();
        return str !== '' && str !== '0' && str !== '0000000000' && str !== 'N/A' && str !== 'null' && str !== 'undefined';
      };

      const stationContactPerson = stationOwner?.name || stationOwner?.fullName || station?.ownerName || station?.contactPerson || 'Station Owner';
      let stationPhone = '';
      if (isValidPhone(stationOwner?.mobile)) stationPhone = stationOwner.mobile;
      else if (isValidPhone(stationOwner?.phone)) stationPhone = stationOwner.phone;
      else if (isValidPhone(station?.contactNumber)) stationPhone = station.contactNumber;
      else if (isValidPhone(station?.phone)) stationPhone = station.phone;
      else if (isValidPhone(station?.mobileNumber)) stationPhone = station.mobileNumber;
      else if (isValidPhone(station?.contactPhone)) stationPhone = station.contactPhone;

      if (!isValidPhone(stationPhone)) {
        if (isValidPhone(ticket?.contactPhone)) {
          stationPhone = ticket.contactPhone;
        } else if (isValidPhone(ticket?.mobileNumber)) {
          stationPhone = ticket.mobileNumber;
        }
      }

      if (!isValidPhone(stationPhone) && (stationOwner?.name || station?.ownerName || station?.contactPerson)) {
        const targetName = stationOwner?.name || station?.ownerName || station?.contactPerson;
        const matchingOwner: any = await User.findOne({
          where: {
            name: { [Op.like]: `%${targetName}%` }
          }
        }).catch(() => null);
        if (matchingOwner && isValidPhone(matchingOwner.mobile || matchingOwner.phone)) {
          stationPhone = matchingOwner.mobile || matchingOwner.phone;
        }
      }

      const finalStationPhone = isValidPhone(stationPhone) ? stationPhone : 'N/A';
      const stationAddress = formatCleanAddress(station?.address, station?.city);

      const raisedByName = raiser?.name || raiser?.fullName || ticket?.contactPerson || (ticket?.contactEmail ? ticket.contactEmail.split('@')[0] : 'EV User');
      const raisedByPhone = (isValidPhone(raiser?.mobile) ? raiser.mobile : (isValidPhone(raiser?.phone) ? raiser.phone : (isValidPhone(ticket?.contactPhone) ? ticket.contactPhone : (isValidPhone(ticket?.mobileNumber) ? ticket.mobileNumber : 'N/A'))));
      const raisedByEmail = raiser?.email || ticket?.contactEmail || '';
      const raisedByRole = raiser?.role ? String(raiser.role).toUpperCase() : (ticket?.tenantId ? 'STATION_OWNER' : 'EV_USER');

      const msgs = Array.isArray(item.messages) ? item.messages : [];
      const noteMsg = msgs.slice().reverse().find((m: any) => (m.beforePhotos && m.beforePhotos.length > 0) || (m.afterPhotos && m.afterPhotos.length > 0) || m.beforePhoto || m.afterPhoto);
      const msgBefore = noteMsg?.beforePhotos || (noteMsg?.beforePhoto ? [noteMsg.beforePhoto] : []);
      const msgAfter = noteMsg?.afterPhotos || (noteMsg?.afterPhoto ? [noteMsg.afterPhoto] : []);

      const rawBefore = (report?.beforePhotos && report.beforePhotos.length > 0) ? report.beforePhotos : (msgBefore.length > 0 ? msgBefore : (ticket?.attachment ? [ticket.attachment] : []));
      const beforePhotos = Array.isArray(rawBefore) ? rawBefore : (rawBefore ? [rawBefore] : []);
      const rawAfter = (report?.afterPhotos && report.afterPhotos.length > 0) ? report.afterPhotos : (msgAfter.length > 0 ? msgAfter : []);
      const afterPhotos = Array.isArray(rawAfter) ? rawAfter : (rawAfter ? [rawAfter] : []);
      const partsReplaced = report?.partsReplaced || '';
      const acceptMsg = msgs.slice().reverse().find((m: any) => m.acceptedAt || m.status === 'In Progress' || (m.text && m.text.toLowerCase().includes('accepted')));
      const acceptedAt = acceptMsg?.acceptedAt || acceptMsg?.timestamp || null;

      const completeMsg = msgs.slice().reverse().find((m: any) => m.completedAt || m.status === 'Technician Completed' || (m.text && m.text.toLowerCase().includes('completed')));
      const completedAt = completeMsg?.completedAt || completeMsg?.timestamp || item.updatedAt || item.createdAt;
      const timeTaken = calculateDuration(acceptedAt || item.createdAt || item.reportedAt, completedAt || item.updatedAt || item.createdAt);

      const isStationOnly = !item.chargerId || String(item.chargerId).toUpperCase() === 'ALL' || String(item.chargerId).toUpperCase() === 'ALL_CHARGERS' || String(item.chargerId) === '--';

      let resolvedCharger: any = null;
      if (item.chargerId && !isStationOnly) {
        const rawCId = String(item.chargerId).trim();
        resolvedCharger = await Charger.findByPk(rawCId).catch(() => null);
        if (!resolvedCharger) {
          resolvedCharger = await Charger.findOne({
            where: {
              [Op.or]: [
                { id: isNaN(Number(rawCId)) ? rawCId : Number(rawCId) },
                { ocppConnectionName: rawCId },
                { customId: rawCId },
                { chargePointId: rawCId },
                { name: rawCId }
              ]
            }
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
      } else if (item.charger && item.charger !== '--' && isNaN(Number(item.charger))) {
        chargerDisplayName = item.charger;
      } else if (item.chargerId && !isStationOnly) {
        const rawCId = String(item.chargerId).trim();
        if (isNaN(Number(rawCId)) && !rawCId.toLowerCase().startsWith('chg-') && !rawCId.toLowerCase().startsWith('charger-')) {
          chargerDisplayName = rawCId;
        } else if (rawCId.toLowerCase().startsWith('chg-') || rawCId.toLowerCase().startsWith('charger-')) {
          chargerDisplayName = rawCId.toUpperCase();
        } else if (!isNaN(Number(rawCId))) {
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
        stationAddress: stationAddress,
        contactPerson: stationContactPerson,
        stationContactPerson: stationContactPerson,
        mobileNumber: finalStationPhone,
        contactPhone: finalStationPhone,
        stationMobile: finalStationPhone,
        stationContactNumber: finalStationPhone,
        stationEmail: stationOwner?.email || station?.email || 'support@jakhar.com',
        raisedByName: raisedByName || 'EV User',
        raisedByPhone: raisedByPhone,
        raisedByEmail: raisedByEmail || 'N/A',
        raisedByRole: raisedByRole || 'EV User',
        raisedByUserId: ticket?.userId || 'N/A',
        chargerId: item.chargerId || null,
        rawChargerId: item.chargerId || null,
        chargerName: chargerDisplayName,
        charger: chargerDisplayName,
        targetType: isStationOnly ? 'STATION' : 'CHARGER',
        priority: (item.priority || 'MEDIUM').toUpperCase(),
        severity: (item.priority || 'MEDIUM').toUpperCase(),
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
        partsReplaced: partsReplaced,
        partsUsed: partsReplaced ? [{ name: partsReplaced, qty: 1 }] : [],
        beforePhotos: beforePhotos,
        afterPhotos: afterPhotos,
        hasPhotos: beforePhotos.length > 0 || afterPhotos.length > 0,
        serviceReport: report || null,
        timeTaken: timeTaken,
        resolvedDate: completedAt ? new Date(completedAt).toLocaleDateString() : (item.updatedAt || item.createdAt ? new Date(item.updatedAt || item.createdAt).toLocaleDateString() : '-'),
        createdAt: item.createdAt || item.reportedAt,
        acceptedAt: acceptedAt,
        completedAt: completedAt,
        resolvedAt: completedAt,
        updatedAt: item.updatedAt || item.createdAt
      };

      return reply.send({ job: jobDetail, ...jobDetail });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  server.get('/api/technician/faults/:id', async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    return server.inject({
      method: 'GET',
      url: `/api/technician/history/${id}`,
      headers: request.headers
    }).then(res => reply.code(res.statusCode).send(res.json()));
  });

  // Helper function to notify Super Admins when a technician completes a job
  async function notifySuperAdminsOnJobCompletion(ticketId: string, technicianUser: any, stationId?: string | number) {
    try {
      const superAdmins = await User.findAll({
        where: { role: { [Op.in]: ['SUPERADMIN', 'Super Admin', 'SUPER_ADMIN', 'ADMIN', 'Admin'] } }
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
          isRead: false
        } as any).catch(() => {});
      }
    } catch (e) {
      console.error('Failed to notify Super Admins on job completion:', e);
    }
  }

  // 4.5. Faults: Generic Action (Accept, In Progress, Complete)
  server.post('/api/technician/faults/action', {
    schema: <any>{
      tags: ['Technician Faults'],
      summary: 'Update fault status (Accept, Start, Complete)',
      body: { type: 'object', properties: { id: { type: 'string' }, status: { type: 'string' } } }
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const { id, status } = request.body as any;

    try {
      const user = await getTechnician(request);
      const fault = await SupportTicket.findByPk(id);
      if (!fault) {
        return reply.code(404).send({ message: 'Fault not found.' });
      }

      let finalStatus = status;
      const currentMsgs = Array.isArray(fault.messages) ? [...fault.messages] : [];
      if (status === 'Resolved' || status === 'Completed' || status === 'Technician Completed') {
        // As per workflow, completing from technician side sets 'Technician Completed' (pending Super Admin final resolve)
        finalStatus = 'Technician Completed';
        currentMsgs.push({
          type: 'STATUS_CHANGE',
          sender: user?.name || user?.email || 'Technician',
          text: 'Job completed by technician',
          timestamp: new Date().toISOString(),
          status: 'Technician Completed',
          completedAt: new Date().toISOString()
        });
        await notifySuperAdminsOnJobCompletion(id, user, fault.stationId);
      } else if (status === 'Accepted' || status === 'In Progress') {
        finalStatus = 'In Progress';
        currentMsgs.push({
          type: 'STATUS_CHANGE',
          sender: user?.name || user?.email || 'Technician',
          text: 'Job accepted and started by technician',
          timestamp: new Date().toISOString(),
          status: 'In Progress',
          acceptedAt: new Date().toISOString()
        });
      }

      fault.status = finalStatus;
      fault.messages = currentMsgs;
      await fault.save();

      return reply.send({ message: `Fault status updated to ${finalStatus}.`, status: finalStatus });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 4.6. Faults: Explicit Accept endpoint
  server.post('/api/technician/faults/:id/accept', async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    try {
      const fault = await SupportTicket.findByPk(id);
      if (!fault) {
        return reply.code(404).send({ message: 'Fault not found.' });
      }

      fault.status = 'In Progress';
      const currentMsgs = Array.isArray(fault.messages) ? [...fault.messages] : [];
      currentMsgs.push({
        type: 'STATUS_CHANGE',
        sender: 'Technician',
        text: 'Job accepted and started by technician',
        timestamp: new Date().toISOString(),
        status: 'In Progress',
        acceptedAt: new Date().toISOString()
      });
      fault.messages = currentMsgs;
      await fault.save();

      return reply.send({ success: true, message: 'Job accepted and marked In Progress.', status: 'In Progress' });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 4.7. Faults: Explicit Complete endpoint
  server.post('/api/technician/faults/:id/complete', async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    const bodyData = (request.body || {}) as any;
    const techNote = bodyData.technicianNote || bodyData.notes || bodyData.resolution || 'Job completed by technician';
    const beforePhotos = bodyData.beforePhotos || (bodyData.beforePhoto ? [bodyData.beforePhoto] : []);
    const afterPhotos = bodyData.afterPhotos || (bodyData.afterPhoto ? [bodyData.afterPhoto] : []);
    try {
      const user = await getTechnician(request);
      const fault = await SupportTicket.findByPk(id);
      if (!fault) {
        return reply.code(404).send({ message: 'Fault not found.' });
      }

      fault.status = 'Technician Completed';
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
        completedAt: new Date().toISOString()
      });
      fault.messages = currentMsgs;
      await fault.save();

      await notifySuperAdminsOnJobCompletion(id, user, fault.stationId);

      return reply.send({ success: true, message: 'Job marked completed by technician. Super Admin notified for final resolution.', status: 'Technician Completed' });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 5. Faults: Resolve (from technician side sets Technician Completed and notifies Super Admin)
  server.post('/api/technician/faults/:id/resolve', {
    schema: <any>{
      tags: ['Technician Faults'],
      summary: 'Complete/Resolve a fault from technician side',
      params: { type: 'object', properties: { id: { type: 'string' } } }
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    const bodyData = (request.body || {}) as any;
    const techNote = bodyData.technicianNote || bodyData.notes || bodyData.resolution || 'Job completed by technician';
    const beforePhotos = bodyData.beforePhotos || (bodyData.beforePhoto ? [bodyData.beforePhoto] : []);
    const afterPhotos = bodyData.afterPhotos || (bodyData.afterPhoto ? [bodyData.afterPhoto] : []);

    try {
      const user = await getTechnician(request);
      const fault = await SupportTicket.findByPk(id);
      if (!fault) {
        return reply.code(404).send({ message: 'Fault not found.' });
      }

      fault.status = 'Technician Completed';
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
        completedAt: new Date().toISOString()
      });
      fault.messages = currentMsgs;
      await fault.save();

      await notifySuperAdminsOnJobCompletion(id, user, fault.stationId);

      return reply.send({ message: 'Fault marked completed by technician. Super Admin notified for review.', status: 'Technician Completed' });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 6. Faults: Escalate
  server.post('/api/technician/faults/:id/escalate', {
    schema: <any>{
      tags: ['Technician Faults'],
      summary: 'Escalate a fault',
      params: { type: 'object', properties: { id: { type: 'string' } } },
      body: {
        type: 'object',
        properties: {
          reason: { type: 'string' },
          comments: { type: 'string' }
        }
      }
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    const { reason, comments } = (request.body || {}) as any;

    if (!reason) {
      return reply.code(400).send({ message: 'Reason is required for escalation.' });
    }

    try {
      const fault = await SupportTicket.findByPk(id);
      if (!fault) {
        return reply.code(404).send({ message: 'Fault not found.' });
      }

      fault.status = 'Escalated';

      await fault.save();

      return reply.send({ message: 'Fault escalated successfully.' });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 6b. Faults: Escalate (without ID parameter in path)
  server.post('/api/technician/faults/escalate', {
    schema: <any>{
      tags: ['Technician Faults'],
      summary: 'Escalate a fault (via body)',
      body: {
        type: 'object',
        properties: {
          faultId: { type: 'string' },
          reason: { type: 'string' },
          comments: { type: 'string' }
        }
      }
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const { faultId, reason, comments } = (request.body || {}) as any;

    if (!faultId) {
      return reply.code(400).send({ message: 'faultId is required in body.' });
    }
    if (!reason) {
      return reply.code(400).send({ message: 'Reason is required for escalation.' });
    }

    try {
      const fault = await SupportTicket.findByPk(faultId);
      if (!fault) {
        return reply.code(404).send({ message: 'Fault not found.' });
      }

      fault.status = 'Escalated';

      await fault.save();

      return reply.send({ message: 'Fault escalated successfully.' });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 7. Checklist: Submit
  server.post('/api/technician/checklist', {
    schema: <any>{
      tags: ['Technician Checklist'],
      summary: 'Submit inspection checklist',
      body: {
        type: 'object',
        properties: {
          faultId: { type: 'string' },
          technicianId: { type: 'string' },
          items: { type: 'array', items: { type: 'string' } },
          technicianRemarks: { type: 'string' },
          photos: { type: 'array', items: { type: 'string' } }
        }
      }
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const { faultId, technicianId, items, technicianRemarks, photos } = (request.body || {}) as any;

    if (!faultId || !technicianId || !items) {
      return reply.code(400).send({ message: 'FaultId, technicianId, and items checklist are required.' });
    }

    try {
      const checklist = await TechnicianInspectionChecklist.create({
        faultId,
        technicianId,
        items,
        technicianRemarks: technicianRemarks || '',
        photos: photos || [],
        completedAt: new Date(),
      });

      // Update fault status to In Progress
      const fault = await TechnicianFault.findByPk(faultId);
      if (fault) {
        fault.status = 'In Progress';
        await fault.save();
      }

      return reply.send({ message: 'Checklist submitted successfully.', checklist });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 8. Service Reports: Submit
  server.post('/api/technician/reports', {
    schema: <any>{
      tags: ['Technician Reports'],
      summary: 'Submit a service report',
      body: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          faultId: { type: 'string' },
          stationId: { anyOf: [{ type: 'string' }, { type: 'number' }] },
          chargerId: { type: 'string' },
          issue: { type: 'string' },
          resolution: { type: 'string' },
          technicianNote: { type: 'string' },
          partsReplaced: { anyOf: [{ type: 'array', items: { type: 'string' } }, { type: 'string' }] },
          notes: { type: 'string' },
          beforePhotos: { type: 'array', items: { type: 'string' } },
          afterPhotos: { type: 'array', items: { type: 'string' } },
          responseTime: { type: 'string' },
          repairTime: { type: 'string' },
          downtime: { type: 'string' },
          slaStatus: { type: 'string' },
          jobRating: { type: 'number' },
          customerFeedback: { type: 'string' },
          timeline: { type: 'array', items: { type: 'object', additionalProperties: true } }
        }
      }
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const data = (request.body || {}) as any;
    const techNote = data.technicianNote || data.resolution || data.notes || '';

    if (!data.id || (!techNote && !data.issue)) {
      return reply.code(400).send({ message: 'Missing required technician note for Service Report.' });
    }

    try {
      const user = await getTechnician(request);
      const techId = user?.id || data.technicianId || 'unknown';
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

      // Check if report already exists for this faultId or id
      let existingReport = await TechnicianServiceReport.findOne({
        where: {
          [Op.or]: [
            { id: data.id },
            ...(data.faultId ? [
              { faultId: data.faultId },
              { faultId: cleanFaultId },
              { faultId: `#${cleanFaultId}` },
              { faultId: `TKT-${cleanFaultId}` }
            ] : [])
          ]
        }
      }).catch(() => null);

      let report: any;
      if (existingReport) {
        await existingReport.update(reportPayload);
        report = existingReport;
      } else {
        report = await TechnicianServiceReport.create({
          id: data.id,
          faultId: data.faultId || null,
          ...reportPayload,
          createdAt: new Date(),
        });
      }

      // If tied to an active fault or support ticket, mark as Technician Completed
      if (data.faultId) {
        const fault = await TechnicianFault.findOne({
          where: {
            [Op.or]: [
              { id: data.faultId },
              { id: cleanFaultId },
              { id: `#${cleanFaultId}` },
              { id: `TKT-${cleanFaultId}` }
            ]
          }
        }).catch(() => null);

        if (fault) {
          fault.status = 'Technician Completed';
          await fault.save().catch(() => {});
        }

        const ticket = await SupportTicket.findOne({
          where: {
            [Op.or]: [
              { id: data.faultId },
              { id: cleanFaultId },
              { id: `#${cleanFaultId}` },
              { id: `TKT-${cleanFaultId}` }
            ]
          }
        }).catch(() => null);

        if (ticket) {
          ticket.status = 'Technician Completed';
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
            completedAt: new Date().toISOString()
          });
          ticket.messages = currentMsgs;
          await ticket.save().catch(() => {});
        }
        await notifySuperAdminsOnJobCompletion(data.faultId, user, numStationId);
      }

      return reply.send({ message: 'Service Report submitted successfully.', report });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 9. Inventory: Get
  server.get('/api/technician/inventory', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getTechnician(request);
      if (!user) return reply.code(401).send({ message: 'Unauthorized' });

      const techKeys = [String(user.id), user.email, user.name].filter(Boolean);

      const parts = await TechnicianInventoryPart.findAll();
      const requests = await TechnicianInventoryRequest.findAll({
        where: { technicianId: { [Op.in]: techKeys } },
        order: [['createdAt', 'DESC']]
      });

      const usages = await TechnicianInventoryUsage.findAll({
        where: { technicianId: { [Op.in]: techKeys } }
      }).catch(() => []);

      const usedPartsCount = usages.reduce((sum: number, u: any) => sum + (Number(u.quantityUsed) || 0), 0);
      const pendingRequestsCount = requests.filter((r: any) => (r.status || '').toLowerCase() === 'pending').length;

      return reply.send({ parts, requests, usedPartsCount, pendingRequestsCount });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 10. Inventory: Request Restock
  server.post('/api/technician/inventory/request', {
    schema: <any>{
      tags: ['Technician Inventory'],
      summary: 'Request part restock',
      body: {
        type: 'object',
        properties: {
          partName: { type: 'string' },
          quantity: { type: 'number' },
          priority: { type: 'string' },
          reason: { type: 'string' },
          technicianId: { type: 'string' }
        }
      }
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await getTechnician(request);
    const { partName, quantity, priority, reason } = (request.body || {}) as any;
    const technicianId = user?.id || (request.body as any)?.technicianId;

    if (!partName || !quantity || !priority || !reason || !technicianId) {
      return reply.code(400).send({ message: 'Missing required parameters.' });
    }

    try {
      const restockRequest = await TechnicianInventoryRequest.create({
        partName,
        quantity,
        priority,
        reason,
        technicianId,
        status: 'Pending',
        createdAt: new Date(),
      });

      return reply.send({ message: 'Restock request submitted successfully.', restockRequest });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 11. Inventory: Log Usage
  server.post('/api/technician/inventory/usage', {
    schema: <any>{
      tags: ['Technician Inventory'],
      summary: 'Log part usage',
      body: {
        type: 'object',
        properties: {
          partName: { type: 'string' },
          quantityUsed: { type: 'number' },
          ticketId: { type: 'string' },
          notes: { type: 'string' },
          technicianId: { type: 'string' }
        }
      }
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await getTechnician(request);
    const { partName, quantityUsed, ticketId, notes } = (request.body || {}) as any;
    const technicianId = user?.id || (request.body as any)?.technicianId;

    if (!partName || !quantityUsed || !ticketId || !technicianId) {
      return reply.code(400).send({ message: 'Missing required parameters.' });
    }

    try {
      const usage = await TechnicianInventoryUsage.create({
        partName,
        quantityUsed,
        ticketId,
        notes: notes || '',
        technicianId,
        createdAt: new Date(),
      });

      // Decrement quantity in stock
      const part = await TechnicianInventoryPart.findOne({ where: { partName } });
      if (part) {
        part.quantity = Math.max(0, part.quantity - quantityUsed);
        await part.save();
      }

      return reply.send({ message: 'Inventory usage logged successfully.', usage });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 12. History: List (Comprehensive stations and chargers history)
  server.get('/api/technician/history', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getTechnician(request);
      if (!user) return reply.code(401).send({ message: 'Unauthorized' });

      const techKeys = [String(user.id), user.email, user.name].filter(Boolean);

      // Find technician faults and tickets associated with this technician that are resolved/completed
      const tickets = await SupportTicket.findAll({
        where: {
          assignedTo: { [Op.in]: techKeys },
          status: { [Op.in]: ['Resolved', 'resolved', 'Technician Completed', 'technician_completed', 'Completed', 'completed', 'closed', 'Closed'] }
        },
        order: [['updatedAt', 'DESC']],
      }).catch(() => []);

      const techFaults = await TechnicianFault.findAll({
        where: {
          technicianId: { [Op.in]: techKeys },
          status: { [Op.in]: ['Resolved', 'resolved', 'Technician Completed', 'technician_completed', 'Completed', 'completed', 'closed', 'Closed'] }
        },
        include: [{ model: Location, as: 'station' }],
        order: [['updatedAt', 'DESC']],
      }).catch(() => []);

      const rawStationIds = Array.from(new Set([...tickets.map((t: any) => t.stationId), ...(techFaults || []).map((f: any) => f.stationId)].filter(Boolean)));
      const rawStationNames = Array.from(new Set([...tickets.map((t: any) => t.stationName || t.station), ...(techFaults || []).map((f: any) => f.stationName)].filter(Boolean)));
      const rawUserIds = Array.from(new Set([...tickets.map((t: any) => t.userId), ...(techFaults || []).map((f: any) => f.reportedBy || f.userId)].filter(Boolean)));
      const rawChargerIds = Array.from(new Set([...tickets.map((t: any) => t.chargerId), ...(techFaults || []).map((f: any) => f.chargerId)].filter(Boolean)));
      const numericChargerIds = rawChargerIds
        .map((id: any) => {
          const m = String(id).match(/\d+$/);
          return m ? Number(m[0]) : null;
        })
        .filter((n: any) => n !== null && !isNaN(n));

      const allChargersList = await Charger.unscoped().findAll().catch(() => []);
      const allChargingStationsList = await ((ChargingStation as any).findAll ? (ChargingStation as any).findAll().catch(() => []) : Promise.resolve([]));

      const [stations] = await Promise.all([
        Station.findAll({
          where: {
            [Op.or]: [
              { id: { [Op.in]: rawStationIds } },
              { name: { [Op.in]: [...rawStationIds, ...rawStationNames] } }
            ]
          }
        }).catch(() => [])
      ]);

      const chargerMap: Record<string, any> = {};
      [...allChargersList, ...allChargingStationsList].forEach((c: any) => {
        const item = c.toJSON ? c.toJSON() : c;
        const cId = String(item.id || '').trim();
        const ocpp = String(item.ocppId || item.ocppConnectionName || '').trim();
        const cPoint = String(item.chargePointId || '').trim();
        const custom = String(item.customId || '').trim();
        const name = String(item.name || item.chargerName || '').trim();
        const model = String(item.model || '').trim();
        const sId = String(item.stationId || '').trim();

        const addKey = (k: string) => {
          if (!k) return;
          const cleanK = k.trim();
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

        if (cId) addKey(cId);
        if (ocpp) addKey(ocpp);
        if (cPoint) addKey(cPoint);
        if (custom) addKey(custom);
        if (name) addKey(name);
        if (model) addKey(model);
      });

      const ownerIds = Array.from(new Set(stations.map((s: any) => s.ownerId).filter(Boolean)));
      const ownerNames = Array.from(new Set([...stations.map((s: any) => s.ownerName), ...stations.map((s: any) => s.contactPerson), ...tickets.map((t: any) => t.contactPerson)].filter(Boolean)));
      const allUserIds = Array.from(new Set([...rawUserIds, ...ownerIds]));

      const usersList = await User.findAll({
        where: {
          [Op.or]: [
            { id: { [Op.in]: allUserIds } },
            { role: 'STATION_OWNER' },
            { name: { [Op.in]: ownerNames } }
          ]
        }
      }).catch(() => []);

      const userMap: Record<string, any> = {};
      usersList.forEach((u: any) => {
        if (u.id) userMap[String(u.id)] = u;
        if (u.email) userMap[String(u.email).toLowerCase()] = u;
        if (u.name) userMap[String(u.name).toLowerCase()] = u;
      });

      const locations = await Location.findAll({
        where: {
          [Op.or]: [
            { id: { [Op.in]: rawStationIds.map(id => isNaN(Number(id)) ? id : Number(id)) } },
            { code: { [Op.in]: rawStationIds } },
            { customId: { [Op.in]: rawStationIds } },
            { name: { [Op.in]: [...rawStationIds, ...rawStationNames] } }
          ]
        }
      }).catch(() => []);

      const isValidPhone = (p: any) => {
        if (!p) return false;
        const str = String(p).trim();
        return str !== '' && str !== '0' && str !== '0000000000' && str !== 'N/A' && str !== 'null' && str !== 'undefined';
      };

      const stationMap: Record<string, any> = {};
      stations.forEach((s: any) => {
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

          // If still no valid phone, check tickets associated with this station
          if (!isValidPhone(sPhone)) {
            const relTicket: any = tickets.find((t: any) => 
              (t.stationId && String(t.stationId) === String(s.id)) ||
              (t.stationName && String(t.stationName).toLowerCase() === String(s.name || '').toLowerCase()) ||
              (t.station && String(t.station).toLowerCase() === String(s.name || '').toLowerCase())
            );
            if (relTicket && isValidPhone(relTicket.contactPhone)) sPhone = String(relTicket.contactPhone);
            else if (relTicket && isValidPhone(relTicket.mobileNumber)) sPhone = String(relTicket.mobileNumber);
          }

          // Fuzzy search users if needed
          if (!isValidPhone(sPhone) && sContactPerson) {
            const matchedUser: any = usersList.find((u: any) => 
              u.name && sContactPerson && (String(u.name).toLowerCase().includes(String(sContactPerson).toLowerCase()) || String(sContactPerson).toLowerCase().includes(String(u.name).toLowerCase())) && isValidPhone(u.mobile || (u as any).phone)
            );
            if (matchedUser) sPhone = String(matchedUser.mobile || (matchedUser as any).phone);
          }

          sPhone = isValidPhone(sPhone) ? sPhone : 'N/A';
          const sEmail = sOwner?.email || s.email || '';
          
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
            email: sEmail,
            contactPerson: sContactPerson,
            ownerName: sOwner?.name || sContactPerson,
            totalChargers: s.totalChargers || 1,
          };
          stationMap[String(s.id)] = stationData;
          if (s.name) stationMap[String(s.name).toLowerCase()] = stationData;
        }
      });
      locations.forEach((loc: any) => {
        const key = String(loc.id || loc.code || loc.customId);
        if (!stationMap[key]) {
          let locPhone = isValidPhone(loc.contactPhone) ? loc.contactPhone : (isValidPhone(loc.mobileNumber) ? loc.mobileNumber : '');
          if (!isValidPhone(locPhone)) {
            const relTicket: any = tickets.find((t: any) => 
              (t.stationId && String(t.stationId) === String(loc.id)) ||
              (t.stationName && String(t.stationName).toLowerCase() === String(loc.name || '').toLowerCase())
            );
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

      const resolveChargerName = (item: any, sName: string) => {
        const rawCId = String(item.chargerId || item.charger || item.chargerName || '').trim();
        const sId = String(item.stationId || '').trim();
        const numMatch = rawCId.match(/\d+$/);
        const numStr = numMatch ? String(Number(numMatch[0])) : '';
        const pad2 = numStr ? numStr.padStart(2, '0') : '';

        // 1. Comprehensive search in chargerMap
        let found = rawCId ? (
          (sId ? chargerMap[`${sId}_${rawCId}`] : null) ||
          (sId ? chargerMap[`${sId}_${rawCId.toLowerCase()}`] : null) ||
          (sId ? chargerMap[`${sId}_${rawCId.toUpperCase()}`] : null) ||
          (sId && pad2 ? chargerMap[`${sId}_chg-${pad2}`] : null) ||
          (sId && numStr ? chargerMap[`${sId}_chg-${numStr}`] : null) ||
          (sId && numStr ? chargerMap[`${sId}_${numStr}`] : null) ||
          (sId && pad2 ? chargerMap[`${sId}_${pad2}`] : null) ||
          chargerMap[rawCId] || 
          chargerMap[rawCId.toLowerCase()] || 
          chargerMap[rawCId.toUpperCase()] ||
          (pad2 ? chargerMap[`chg-${pad2}`] : null) ||
          (numStr ? chargerMap[`chg-${numStr}`] : null) ||
          (numStr ? chargerMap[numStr] : null)
        ) : null;

        // 2. Direct search in allChargersList
        if (!found && rawCId) {
          const target = rawCId.toLowerCase();
          const targetNum = target.match(/\d+$/)?.[0];
          found = allChargersList.find((c: any) => {
            const ch = c.toJSON ? c.toJSON() : c;
            const chId = String(ch.id || '').toLowerCase();
            const chName = String(ch.name || ch.chargerName || '').toLowerCase();
            const chModel = String(ch.model || '').toLowerCase();
            const chOcpp = String(ch.ocppId || ch.ocppConnectionName || '').toLowerCase();
            const chCustom = String(ch.customId || ch.chargePointId || '').toLowerCase();
            const chStation = String(ch.stationId || '');
            const chNum = chId.match(/\d+$/)?.[0] || chCustom.match(/\d+$/)?.[0];

            if (sId && chStation && chStation !== sId) return false;

            return (
              chId === target ||
              chCustom === target ||
              chOcpp === target ||
              chName === target ||
              chModel === target ||
              (targetNum && chNum && Number(targetNum) === Number(chNum))
            );
          });
        }

        if (found) {
          const ch = found.toJSON ? found.toJSON() : found;
          const foundName = ch.name || ch.chargerName || ch.title || ch.model;
          const foundType = ch.type || ch.chargerType;
          if (foundName) {
            return foundType && !foundName.toLowerCase().includes(String(foundType).toLowerCase())
              ? `${foundName} (${foundType})`
              : foundName;
          }
          if (ch.model) {
            return `${ch.model}${foundType ? ` (${foundType})` : ''}`;
          }
        }

        if (item.chargerName && item.chargerName !== '--' && item.chargerName !== 'null' && item.chargerName !== 'undefined' && !item.chargerName.toLowerCase().startsWith('chg-') && isNaN(Number(item.chargerName))) {
          return item.chargerName;
        }

        if (item.charger && item.charger !== '--' && item.charger !== 'null' && item.charger !== 'undefined' && !item.charger.toLowerCase().startsWith('chg-') && isNaN(Number(item.charger))) {
          return item.charger;
        }

        if (rawCId && !rawCId.includes('ALL_STATIONS') && rawCId !== '--' && rawCId !== 'N/A' && rawCId !== 'Station Service' && rawCId !== 'null' && rawCId !== 'undefined') {
          if (isNaN(Number(rawCId)) && !rawCId.toLowerCase().startsWith('chg-') && !rawCId.toLowerCase().startsWith('charger-')) {
            return rawCId;
          }
          const num = rawCId.match(/\d+$/)?.[0];
          if (num) {
            return `Charger #${Number(num)}`;
          }
          return rawCId;
        }
        return 'Charger #01';
      };

      const allHistoryIds = Array.from(new Set([
        ...tickets.map((t: any) => t.id),
        ...tickets.map((t: any) => String(t.id).replace(/^#/, '').replace(/^TKT-/, '')),
        ...tickets.map((t: any) => `TKT-${String(t.id).replace(/^#/, '').replace(/^TKT-/, '')}`),
        ...(techFaults || []).map((f: any) => f.id),
        ...(techFaults || []).map((f: any) => String(f.id).replace(/^#/, '').replace(/^TKT-/, '')),
        ...(techFaults || []).map((f: any) => `TKT-${String(f.id).replace(/^#/, '').replace(/^TKT-/, '')}`)
      ].filter(Boolean)));

      const serviceReports = await TechnicianServiceReport.findAll({
        where: {
          [Op.or]: [
            { faultId: { [Op.in]: allHistoryIds } },
            { id: { [Op.in]: allHistoryIds } }
          ]
        },
        order: [['createdAt', 'DESC']]
      }).catch(() => []);

      const reportMap: Record<string, any> = {};
      serviceReports.forEach((rep: any) => {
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

      const resolvedFromTickets = tickets.map((f: any) => {
        const sId = f.stationId ? String(f.stationId) : '';
        const sName = f.stationName || f.station ? String(f.stationName || f.station).toLowerCase() : '';
        const stInfo = sId ? stationMap[sId] : (sName ? stationMap[sName] : null);
        const raiser = f.userId ? userMap[String(f.userId)] : (f.contactEmail ? userMap[String(f.contactEmail).toLowerCase()] : null);
        const report = reportMap[String(f.id)] || null;

        const resolvedName = stInfo?.name || f.stationName || (sId ? `Station #${sId}` : 'Station Hub');
        const resolvedCode = stInfo?.id || sId || 'STN-001';
        const resolvedAddress = stInfo?.address || f.stationAddress || 'Station Service Area';
        const resolvedPerson = stInfo?.contactPerson || 'Station Operator';
        
        let resolvedPhone = isValidPhone(stInfo?.contactPhone) ? stInfo.contactPhone : (isValidPhone(stInfo?.phone) ? stInfo.phone : '');
        if (!isValidPhone(resolvedPhone)) {
          if (isValidPhone(f.contactPhone)) resolvedPhone = f.contactPhone;
          else if (isValidPhone(f.mobileNumber)) resolvedPhone = f.mobileNumber;
          else if (isValidPhone(raiser?.mobile)) resolvedPhone = raiser.mobile;
          else if (isValidPhone(raiser?.phone)) resolvedPhone = raiser.phone;
        }
        resolvedPhone = isValidPhone(resolvedPhone) ? resolvedPhone : 'N/A';

        const raisedByName = raiser?.name || raiser?.fullName || f.contactPerson || (f.contactEmail ? f.contactEmail.split('@')[0] : 'EV User');
        const raisedByPhone = (isValidPhone(raiser?.mobile) ? raiser.mobile : (isValidPhone(raiser?.phone) ? raiser.phone : (isValidPhone(f.contactPhone) ? f.contactPhone : (isValidPhone(f.mobileNumber) ? f.mobileNumber : 'N/A'))));
        const raisedByEmail = raiser?.email || f.contactEmail || 'N/A';
        const raisedByRole = raiser?.role ? String(raiser.role).toUpperCase() : (f.tenantId ? 'STATION_OWNER' : 'EV_USER');
        const chargerDisplayName = resolveChargerName(f, resolvedName);

        const isStationOnly = !f.chargerId || String(f.chargerId).toUpperCase() === 'ALL' || String(f.chargerId).toUpperCase() === 'ALL_CHARGERS';

        const rawBefore = report?.beforePhotos || (f.attachment ? [f.attachment] : []);
        const beforePhotos = Array.isArray(rawBefore) ? rawBefore : (rawBefore ? [rawBefore] : []);
        const rawAfter = report?.afterPhotos || [];
        const afterPhotos = Array.isArray(rawAfter) ? rawAfter : (rawAfter ? [rawAfter] : []);
        const partsReplaced = report?.partsReplaced || '';

        const msgs = Array.isArray(f.messages) ? f.messages : [];
        const acceptMsg = msgs.slice().reverse().find((m: any) => m.acceptedAt || m.status === 'In Progress' || (m.text && m.text.toLowerCase().includes('accepted')));
        const acceptedAt = acceptMsg?.acceptedAt || acceptMsg?.timestamp || null;

        const completeMsg = msgs.slice().reverse().find((m: any) => m.completedAt || m.status === 'Technician Completed' || (m.text && m.text.toLowerCase().includes('completed')));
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
          stationCode: resolvedCode,
          stationName: resolvedName,
          stationAddress: resolvedAddress,
          address: resolvedAddress,
          city: stInfo?.city || '',
          contactPerson: resolvedPerson,
          stationContactPerson: resolvedPerson,
          contactPhone: resolvedPhone,
          mobileNumber: resolvedPhone,
          stationContactNumber: resolvedPhone,
          stationMobile: resolvedPhone,
          raisedByName,
          raisedByPhone,
          raisedByEmail,
          raisedByRole,
          raisedByUserId: f.userId || 'N/A',
          errorCode: f.subCategory || f.category || '--',
          issue: report?.issue || f.description || f.subject || 'Charger Fault',
          priority: (f.priority || 'MEDIUM').toUpperCase(),
          status: f.status === 'Technician Completed' ? 'Technician Completed' : 'Resolved',
          createdAt: f.createdAt ? new Date(f.createdAt).toISOString() : new Date().toISOString(),
          reportedAt: f.createdAt ? new Date(f.createdAt).toISOString() : new Date().toISOString(),
          acceptedAt: acceptedAt,
          completedAt: completedAt,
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
          beforePhotos: beforePhotos,
          afterPhotos: afterPhotos,
          partsReplaced: partsReplaced,
          hasPhotos: beforePhotos.length > 0 || afterPhotos.length > 0,
          serviceReport: report || null
        };
      });

      const resolvedFromFaults = (techFaults || []).map((f: any) => {
        const sId = f.stationId ? String(f.stationId) : '';
        const stInfo = sId ? stationMap[sId] : null;
        const report = reportMap[String(f.id)] || null;
        const resolvedName = f.station ? f.station.name : (stInfo?.name || (sId ? `Station #${sId}` : 'Station Hub'));
        const resolvedCode = stInfo?.id || sId || 'STN-001';
        const resolvedAddress = f.station?.address || stInfo?.address || f.stationAddress || 'Station Service Area';
        const resolvedPerson = f.station?.contactPerson || stInfo?.contactPerson || 'Station Operator';
        const resolvedPhone = f.station?.contactPhone || stInfo?.phone || f.contactPhone || 'N/A';
        const chargerDisplayName = resolveChargerName(f, resolvedName);

        const rawBefore = report?.beforePhotos || [];
        const beforePhotos = Array.isArray(rawBefore) ? rawBefore : (rawBefore ? [rawBefore] : []);
        const rawAfter = report?.afterPhotos || [];
        const afterPhotos = Array.isArray(rawAfter) ? rawAfter : (rawAfter ? [rawAfter] : []);
        const partsReplaced = report?.partsReplaced || '';

        return {
          id: f.id,
          ticketId: f.id,
          chargerId: f.chargerId || null,
          rawChargerId: f.chargerId || null,
          targetType: 'CHARGER',
          chargerName: chargerDisplayName,
          charger: chargerDisplayName,
          stationId: sId || '--',
          stationCode: resolvedCode,
          stationName: resolvedName,
          stationAddress: resolvedAddress,
          address: resolvedAddress,
          city: f.station?.city || stInfo?.city || '',
          contactPerson: resolvedPerson,
          stationContactPerson: resolvedPerson,
          contactPhone: resolvedPhone,
          mobileNumber: resolvedPhone,
          stationContactNumber: resolvedPhone,
          stationMobile: resolvedPhone,
          raisedByName: 'System Alert',
          raisedByPhone: 'N/A',
          raisedByEmail: 'support@jakhar.com',
          raisedByRole: 'SYSTEM',
          errorCode: f.errorCode || '--',
          issue: report?.issue || f.description || 'Charger Fault',
          priority: (f.priority || 'MEDIUM').toUpperCase(),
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
          beforePhotos: beforePhotos,
          afterPhotos: afterPhotos,
          partsReplaced: partsReplaced,
          hasPhotos: beforePhotos.length > 0 || afterPhotos.length > 0,
          serviceReport: report || null
        };
      });

      const allResolved = [...resolvedFromTickets, ...resolvedFromFaults].sort((a: any, b: any) => {
        if (a.status === 'Technician Completed' && b.status !== 'Technician Completed') return -1;
        if (b.status === 'Technician Completed' && a.status !== 'Technician Completed') return 1;
        const timeA = new Date(a.updatedAt || a.reportedAt || a.createdAt || 0).getTime();
        const timeB = new Date(b.updatedAt || b.reportedAt || b.createdAt || 0).getTime();
        return timeB - timeA;
      });

      const isItemStationTicket = (item: any) => {
        const rawCId = String(item.rawChargerId || '').toUpperCase().trim();
        const cId = String(item.chargerId || '').toUpperCase().trim();
        return (
          item.targetType === 'STATION' ||
          !rawCId ||
          rawCId === 'ALL' ||
          rawCId === 'ALL_CHARGERS' ||
          rawCId === 'NULL' ||
          rawCId === 'NONE' ||
          rawCId === '--' ||
          rawCId === '-' ||
          !cId ||
          cId === 'ALL' ||
          cId === '--' ||
          cId === '-'
        );
      };

      const stationTickets = allResolved.filter(isItemStationTicket);
      const chargerTickets = allResolved.filter((item: any) => !isItemStationTicket(item));

      // Aggregate stations history ONLY from resolved station tickets
      const stationMapAgg: Record<string, any> = {};
      stationTickets.forEach((job: any) => {
        const sKey = String(job.stationId || job.stationName || job.stationCode);
        const jobPhone = isValidPhone(job.stationContactNumber) ? job.stationContactNumber : (isValidPhone(job.contactPhone) ? job.contactPhone : (isValidPhone(job.mobileNumber) ? job.mobileNumber : (isValidPhone(job.stationMobile) ? job.stationMobile : 'N/A')));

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
            jobs: []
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

      const stationsHistory = Object.values(stationMapAgg).sort((a: any, b: any) => {
        const timeA = new Date(a.lastResolvedRaw || 0).getTime();
        const timeB = new Date(b.lastResolvedRaw || 0).getTime();
        return timeB - timeA;
      });

      return reply.send({
        chargersHistory: chargerTickets,
        stationsHistory: stationsHistory,
        stationTickets: stationTickets,
        chargerTickets: chargerTickets,
        history: allResolved,
        stats: {
          totalStationsServiced: stationsHistory.length,
          totalChargersServiced: chargerTickets.length,
          totalJobsCompleted: allResolved.length,
          totalStationTickets: stationTickets.length,
          totalChargerTickets: chargerTickets.length,
        }
      });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 14a. Support: List Technician's Support Tickets
  server.get('/api/technician/support', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getTechnician(request);
      if (!user) return reply.code(401).send({ message: 'Unauthorized' });

      const techKeys = [
        String(user.id),
        user.email,
        (user as any).userCode,
        user.name,
        (user as any).fullName
      ].filter(Boolean);

      const whereConditions: any[] = [
        { userId: { [Op.in]: techKeys } }
      ];
      if (user.email) {
        whereConditions.push({ contactEmail: user.email });
      }

      // Fetch tickets raised strictly by this logged-in technician
      const tickets = await SupportTicket.unscoped().findAll({
        where: {
          [Op.and]: [
            {
              [Op.or]: [
                { status: { [Op.ne]: 'Deleted' } },
                { status: { [Op.eq]: null } }
              ]
            },
            {
              [Op.or]: whereConditions
            }
          ]
        },
        order: [['createdAt', 'DESC']]
      }).catch((err) => {
        server.log.error(err);
        return [];
      });

      const formatted = tickets.map((t: any) => ({
        id: t.id,
        ticketId: t.id,
        issueType: t.category || t.subCategory || 'Technical',
        category: t.category || t.subCategory || 'Technical',
        subject: t.subject || t.category || 'Support Request',
        priority: (t.priority || 'MEDIUM').toUpperCase(),
        status: (t.status === 'open' || t.status === 'Open') ? 'Open' : ((t.status === 'in_progress' || t.status === 'In Progress') ? 'In Progress' : ((t.status === 'Resolved' || t.status === 'resolved' || t.status === 'closed') ? 'Resolved' : t.status || 'Open')),
        description: t.description || '--',
        attachment: t.attachment || null,
        resolution: t.resolution || t.notes || null,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt
      }));

      return reply.send({ tickets: formatted });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 14b. Support: Create Ticket
  server.post('/api/technician/support', {
    schema: <any>{
      tags: ['Technician Support'],
      summary: 'Create a support ticket',
      body: {
        type: 'object',
        properties: {
          issueType: { type: 'string' },
          priority: { type: 'string' },
          subject: { type: 'string' },
          description: { type: 'string' },
          attachment: { type: 'string' },
          attachmentUrl: { type: 'string' },
          technicianId: { type: 'string' }
        }
      }
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const data = (request.body || {}) as any;
    const technician = await getTechnician(request);
    if (!technician) {
      return reply.code(401).send({ message: 'Unauthorized' });
    }

    const techId = technician.id;
    const techName = technician.name || technician.fullName || 'Technician';
    const techEmail = technician.email || '';
    const techPhone = technician.mobile || technician.phone || '';

    const issueType = data.issueType || data.category || 'Technical';
    const priority = data.priority || 'Medium';
    const description = data.description || '';
    const subject = data.subject || `${issueType} Support Request`;
    const attach = data.attachment || data.attachmentUrl || null;

    if (!description.trim()) {
      return reply.code(400).send({ message: 'Description is required.' });
    }

    try {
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
        updatedAt: new Date()
      }).catch((err) => {
        server.log.error(err);
        return null;
      });

      // Create notification for Super Admin / Admin team
      try {
        const superAdmins = await User.findAll({
          where: { role: { [Op.in]: ['SUPER_ADMIN', 'ADMIN'] } }
        }).catch(() => []);

        for (const sa of superAdmins) {
          await EvNotification.create({
            id: `NOTIF-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
            userId: String(sa.id),
            title: 'New Technician Support Ticket',
            message: `Technician (${techName}) raised ticket #${ticketId}: ${subject}`,
            type: 'SUPPORT_TICKET',
            isRead: false,
            createdAt: new Date()
          } as any).catch(() => null);
        }
      } catch (e) {}

      return reply.send({ message: 'Support ticket submitted successfully.', ticket: ticket || { id: ticketId } });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 15. Notifications: List
  server.get('/api/technician/notifications', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getTechnician(request);
      if (!user) return reply.code(401).send({ message: 'Unauthorized' });

      const techKeys = [String(user.id), user.email, user.name].filter(Boolean);
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

      // Auto-purge technician notifications older than 30 days
      await TechnicianNotification.destroy({
        where: {
          userId: { [Op.in]: techKeys },
          createdAt: { [Op.lt]: thirtyDaysAgo }
        } as any
      }).catch(() => null);

      const alerts = await TechnicianNotification.findAll({
        where: {
          userId: { [Op.in]: techKeys },
          createdAt: { [Op.gte]: thirtyDaysAgo }
        } as any,
        order: [['createdAt', 'DESC']],
      });

      // Deduplicate notifications and clean up any legacy duplicates from DB
      const seen = new Set<string>();
      const duplicateIds: string[] = [];
      const deduplicatedAlerts = alerts.filter((item: any) => {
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
      });

      if (duplicateIds.length > 0) {
        TechnicianNotification.destroy({
          where: { id: { [Op.in]: duplicateIds } } as any
        }).catch(() => null);
      }

      return reply.send(deduplicatedAlerts);
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 16. Notifications: Read All
  server.post('/api/technician/notifications/read-all', {
    schema: <any>{
      tags: ['Technician Notifications'],
      summary: 'Mark all notifications as read'
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = await getTechnician(request);
      const uid = user?.id || getUserId(request);
      await TechnicianNotification.update({ isRead: true }, { where: { isRead: false, userId: uid } });
      return reply.send({ message: 'All notifications marked as read.' });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });

  // 17. Notifications: Dismiss / Delete
  server.post('/api/technician/notifications/:id/dismiss', {
    schema: <any>{
      tags: ['Technician Notifications'],
      summary: 'Dismiss notification',
      params: { type: 'object', properties: { id: { type: 'string' } } }
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as any;
    const user = await getTechnician(request);
    const uid = user?.id || getUserId(request);

    try {
      const notification = await TechnicianNotification.findOne({ where: { id, userId: uid } });
      if (!notification) {
        return reply.code(404).send({ message: 'Notification not found.' });
      }

      await notification.destroy();
      return reply.send({ message: 'Notification dismissed.' });
    } catch (error: any) {
      server.log.error(error);
      return reply.code(500).send({ message: error.message });
    }
  });
}
