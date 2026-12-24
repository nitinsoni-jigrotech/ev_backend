import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { getBrandConfig } from '../../common/config/brandConfig.js';
import { Op, query, queryAll, queryOne } from '../../common/db/index.js';
import { verifyJwtToken } from '../../common/middleware/authMiddleware.js';
import { createAppModels } from '../../common/models/index.js';
import { provisionOcppCoreForApprovedCharger } from '../../common/models/appModels.js';
import { sendEmailCustom, sendPasswordUpdateEmail } from '../../common/integrations/email.js';
import { escapeHtml } from '../../common/utils/escape.js';
import { liveSessionEmitter } from '../../common/utils/validation.js';
import { emitDomainLog, maskEmailValue, setAuditDiff } from '../../common/utils/logger.js';
import { LegacyPortalAuthService } from '../../auth/services/LegacyPortalAuthService.js';
import { calculateSessionFinancials, parseEnergy } from '../../payments/settlement/financialUtils.js';
import { AdminDashboardAuthService } from './AdminDashboardAuthService.js';
import { CronJobsService } from '../../common/cron/CronJobsService.js';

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

const setDeep = (obj, pathTokens, value) => {
  let curr = obj;
  for (let i = 0; i < pathTokens.length - 1; i++) {
    const token = pathTokens[i];
    if (!curr[token] || typeof curr[token] !== 'object') {
      curr[token] = {};
    }
    curr = curr[token];
  }
  if (pathTokens.length > 0) {
    curr[pathTokens[pathTokens.length - 1]] = value;
  }
};

const parseMaybeJson = (val) => {
  if (typeof val === 'string') {
    const t = val.trim();
    if ((t.startsWith('[') && t.endsWith(']')) || (t.startsWith('{') && t.endsWith('}'))) {
      try {
        return JSON.parse(t);
      } catch {
        return val;
      }
    }
  }
  return val;
};

export class PortalCrmSupportService {
  constructor(deps = {}) {
    this.logger = deps.logger || console;
    this.models = deps.models || createAppModels(this.logger);
    this.authService = deps.authService || new AdminDashboardAuthService({ models: this.models, logger: this.logger });
    this.cronService = deps.cronService || new CronJobsService({ models: this.models, logger: this.logger });
    this.portalAuth = deps.portalAuth || new LegacyPortalAuthService({ models: this.models, logger: this.logger });
    this.sendEmailCustomFn = deps.sendEmailCustom || sendEmailCustom;
    this.sendPasswordUpdateEmailFn = deps.sendPasswordUpdateEmail || sendPasswordUpdateEmail;
    this.liveSessionEmitter = deps.liveSessionEmitter || liveSessionEmitter;
  }

  _getFullUrl(req, pathStr) {
    if (!pathStr || typeof pathStr !== 'string') return '';
    const trimmed = pathStr.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('data:')) {
      return trimmed;
    }
    const host = req?.headers?.['x-forwarded-host'] || req?.headers?.host || '';
    const proto = req?.headers?.['x-forwarded-proto'] || req?.protocol || 'http';
    if (!host) return trimmed;
    return trimmed.startsWith('/') ? `${proto}://${host}${trimmed}` : `${proto}://${host}/${trimmed}`;
  }

  _extractUserObj(req) {
    let user = req?.user || null;
    const authHeader = String(req?.headers?.authorization || req?.headers?.Authorization || '');
    if (!user && authHeader.toLowerCase().startsWith('bearer ')) {
      try {
        const token = authHeader.slice(7).trim();
        const decoded = verifyJwtToken(token);
        if (decoded && (decoded.id || decoded.sub || decoded.userId)) {
          user = {
            ...decoded,
            id: decoded.id || decoded.sub || decoded.userId,
            roles: decoded.roles || (decoded.role ? [decoded.role] : []),
            role: decoded.role || decoded.roles?.[0],
            name: decoded.name || decoded.fullName,
          };
        }
      } catch {
        // invalid or expired token
      }
    }
    return user;
  }

  async _extractUserRole(req) {
    const { User } = this.models;
    const directUser = this._extractUserObj(req);
    if (directUser) {
      if (Array.isArray(directUser.roles)) {
        for (const r of directUser.roles) {
          const norm = String(r).toUpperCase().replace(/\s+/g, '_');
          if (norm === 'SUPER_ADMIN' || norm === 'SUPERADMIN' || norm === 'SUPER_ADMINISTRATOR') {
            return 'SUPER_ADMIN';
          }
        }
      }
      if (directUser.role) {
        const norm = String(directUser.role).toUpperCase().replace(/\s+/g, '_');
        if (norm === 'SUPER_ADMIN' || norm === 'SUPERADMIN' || norm === 'SUPER_ADMINISTRATOR') {
          return 'SUPER_ADMIN';
        }
      }
      if (directUser.id === 'SA_001' || directUser.sub === 'SA_001') {
        return 'SUPER_ADMIN';
      }
    }

    const userId = directUser?.id || directUser?.sub;
    const userEmail = directUser?.email;
    if (userId || userEmail) {
      try {
        const dbUser = await User.findOne({
          where: {
            [Op.or]: [
              ...(userId ? [{ id: String(userId) }] : []),
              ...(userEmail ? [{ email: String(userEmail) }] : []),
            ],
          },
          attributes: ['id', 'role'],
        });
        if (dbUser && dbUser.role) {
          const norm = String(dbUser.role).toUpperCase().replace(/\s+/g, '_');
          if (norm === 'SUPER_ADMIN' || norm === 'SUPERADMIN' || norm === 'SUPER_ADMINISTRATOR') {
            return 'SUPER_ADMIN';
          }
          return norm;
        }
      } catch {
        // ignore DB error
      }
    }

    if (directUser?.role) return String(directUser.role).toUpperCase().replace(/\s+/g, '_');
    if (directUser?.roles?.[0]) return String(directUser.roles[0]).toUpperCase().replace(/\s+/g, '_');
    return '';
  }

  _emitSocketNotification(notifPayload) {
    const globalIo = globalThis.__appSocketIo || globalThis.__jakharSocketIo;
    if (globalIo) {
      try { globalIo.emit('new_notification', notifPayload); } catch { /* ignore */ }
      try { globalIo.to('role_SUPER_ADMIN').emit('new_notification', notifPayload); } catch { /* ignore */ }
      try { globalIo.to('superadmin').emit('new_notification', notifPayload); } catch { /* ignore */ }
      try { globalIo.of('/live-sessions')?.emit('new_notification', notifPayload); } catch { /* ignore */ }
      try { globalIo.of('/live-sessions')?.to('superadmin').emit('new_notification', notifPayload); } catch { /* ignore */ }
      try { globalIo.of('/overview')?.emit('new_notification', notifPayload); } catch { /* ignore */ }
    }
    try {
      this.liveSessionEmitter?.emit('new_notification', notifPayload);
    } catch {
      // ignore
    }
  }

  // ---------------------------------------------------------------------------
  // SUPPORT TICKETS
  // ---------------------------------------------------------------------------

  async getSupportTickets(req) {
    const { SupportTicket, User, Station, Charger } = this.models;
    const tenantId = req?.tenantId || req?.query?.tenantId;
    const where = {};
    if (tenantId) where.tenantId = tenantId;
    const tickets = await SupportTicket.findAll({ where, order: [['createdAt', 'DESC']] });

    const userIds = [...new Set(tickets.map((t) => t.userId).filter(Boolean))];
    const userEmails = [...new Set(tickets.map((t) => t.contactEmail || t.userEmail).filter(Boolean).map((e) => String(e).toLowerCase().trim()))];
    const userPhones = [...new Set(tickets.map((t) => t.contactPhone || t.userPhone).filter(Boolean).map((p) => String(p).trim()))];
    const stationIds = [...new Set(tickets.map((t) => t.stationId).filter(Boolean))];
    const chargerIds = [...new Set(tickets.map((t) => t.chargerId).filter(Boolean))];

    const cleanPhones = [];
    userPhones.forEach((p) => {
      if (!p) return;
      cleanPhones.push(p);
      if (p.startsWith('+91')) cleanPhones.push(p.slice(3));
      if (!p.startsWith('+91') && p.length === 10) cleanPhones.push(`+91${p}`);
    });

    const userOrConditions = [];
    if (userIds.length > 0) userOrConditions.push({ id: { [Op.in]: userIds } });
    if (userEmails.length > 0) userOrConditions.push({ email: { [Op.in]: userEmails } });
    if (cleanPhones.length > 0) userOrConditions.push({ mobile: { [Op.in]: cleanPhones } });

    const [users, stations, chargers] = await Promise.all([
      userOrConditions.length > 0
        ? User.findAll({
            where: { [Op.or]: userOrConditions },
            attributes: ['id', 'name', 'email', 'mobile', 'altPhone', 'role', 'avatar', 'photo'],
          }).catch(() => [])
        : [],
      stationIds.length > 0
        ? Station.findAll({ where: { id: { [Op.in]: stationIds } }, attributes: ['id', 'name', 'city', 'address'] }).catch(() => [])
        : [],
      chargerIds.length > 0
        ? Charger.findAll({ where: { id: { [Op.in]: chargerIds } }, attributes: ['id', 'name', 'stationId', ['type', 'chargerType'], 'serialNumber'] }).catch(() => [])
        : [],
    ]);

    const userMap = new Map();
    users.forEach((u) => {
      const uJson = toPlain(u);
      if (uJson.id) userMap.set(String(uJson.id), uJson);
      if (uJson.email) userMap.set(String(uJson.email).toLowerCase().trim(), uJson);
      if (uJson.mobile) {
        const rawMob = String(uJson.mobile).trim();
        userMap.set(rawMob, uJson);
        const norm = rawMob.replace(/^\+91/, '').trim();
        userMap.set(norm, uJson);
        userMap.set(`+91${norm}`, uJson);
      }
    });

    const stationMap = new Map();
    stations.forEach((s) => stationMap.set(String(s.id), toPlain(s)));
    const chargerMap = new Map();
    chargers.forEach((c) => chargerMap.set(String(c.id), toPlain(c)));

    return tickets.map((t) => {
      const plain = toPlain(t);
      const user = (plain.userId ? userMap.get(String(plain.userId)) : null) ||
        (plain.contactEmail ? userMap.get(String(plain.contactEmail).toLowerCase().trim()) : null) ||
        (plain.userEmail ? userMap.get(String(plain.userEmail).toLowerCase().trim()) : null) ||
        (plain.contactPhone ? userMap.get(String(plain.contactPhone).trim()) : null) ||
        (plain.userPhone ? userMap.get(String(plain.userPhone).trim()) : null);
      const station = plain.stationId ? stationMap.get(String(plain.stationId)) : null;
      const charger = plain.chargerId ? chargerMap.get(String(plain.chargerId)) : null;

      const isOwner = String(plain.id || '').startsWith('SO-') || String(plain.userId || '').startsWith('OWN-') || (user?.role && String(user.role).toUpperCase().includes('OWNER'));
      const isTech = String(plain.id || '').startsWith('TECH-') || String(plain.userId || '').startsWith('TEC-') || (user?.role && String(user.role).toUpperCase().includes('TECH'));

      const resolvedName = user?.name || plain.customerName || plain.contactPerson || plain.userName || (isTech ? 'Technician' : isOwner ? 'Station Host' : 'EV User');
      plain.userName = resolvedName;
      plain.userEmail = user?.email || plain.contactEmail || plain.userEmail || '';
      plain.userPhone = user?.mobile || user?.altPhone || plain.contactPhone || plain.userPhone || '';
      plain.userRole = (user?.role === 'TECHNICIAN' || isTech) ? 'Technician' : (isOwner ? 'STATION_OWNER' : (user?.role || plain.userRole || plain.context || 'EV User'));
      plain.context = plain.userRole;

      const rawAvatar = user?.avatar || user?.photo || plain.avatar || plain.userAvatar || plain.photo || null;
      let finalAvatar = '';
      if (rawAvatar && typeof rawAvatar === 'string' && rawAvatar.trim() !== '') {
        const trimmed = rawAvatar.trim();
        if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('/uploads/') || trimmed.startsWith('data:')) {
          finalAvatar = trimmed;
        } else {
          finalAvatar = `/uploads/profile/${trimmed}`;
        }
      } else {
        finalAvatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(resolvedName)}&background=e6f5eb&color=1da039&bold=true`;
      }
      plain.avatar = finalAvatar;
      plain.userAvatar = finalAvatar;
      plain.photo = finalAvatar;

      plain.stationName = station?.name || plain.stationName || (plain.stationId ? `Station #${plain.stationId}` : '');
      plain.stationCity = station?.city || plain.stationCity || '';
      plain.stationAddress = station?.address || station?.location || '';

      plain.chargerName = charger?.name || plain.chargerName || (plain.chargerId ? `Charger #${plain.chargerId}` : '');
      plain.chargerType = charger?.chargerType || '';
      plain.subject = plain.subject || (plain.category ? `${plain.category}${plain.description ? `: ${plain.description.substring(0, 45)}` : ''}` : plain.description) || 'Support Request';

      let techNote = '';
      let techBeforePhotos = [];
      let techAfterPhotos = [];
      if (Array.isArray(plain.messages)) {
        for (let i = plain.messages.length - 1; i >= 0; i--) {
          const msg = plain.messages[i];
          if (msg && (msg.type === 'TECHNICIAN_NOTE' || (msg.sender && String(msg.sender).toLowerCase().includes('technician')))) {
            techNote = msg.note || msg.text || '';
            if (Array.isArray(msg.beforePhotos) && msg.beforePhotos.length > 0) techBeforePhotos = msg.beforePhotos;
            if (Array.isArray(msg.afterPhotos) && msg.afterPhotos.length > 0) techAfterPhotos = msg.afterPhotos;
            break;
          }
        }
      }
      plain.technicianNote = techNote || plain.technicianNote || '';
      plain.techBeforePhotos = techBeforePhotos;
      plain.techAfterPhotos = techAfterPhotos;
      return plain;
    });
  }

  async getSuperadminTickets(req) {
    return this.getSupportTickets(req);
  }

  async reassignSupportTicket(req) {
    const { SupportTicket } = this.models;
    const id = req?.params?.id;
    const body = req?.body || {};
    const newAgent = body.agentName || body.agentId || 'Assigned';
    let ticket = await SupportTicket.findByPk(id);
    if (!ticket) {
      ticket = await SupportTicket.create({
        id,
        subject: 'Support Ticket',
        status: 'Open',
        assignedTo: newAgent,
      }).catch(() => null);
    } else {
      ticket = await SupportTicket.updateByPk(id, { assignedTo: newAgent });
    }
    return { success: true, ticket: ticket || { id, assignedTo: newAgent } };
  }

  async resolveSupportTicket(req) {
    return this.updateAdminSupportTicketStatus(req);
  }

  async replySupportTicket(req) {
    const { SupportTicket, User } = this.models;
    const id = req?.params?.id;
    const body = req?.body || {};
    const messageText = String(body.message || body.text || '');

    let ticket = await SupportTicket.findByPk(id);
    const newMsg = { sender: 'Admin', text: messageText, timestamp: new Date() };

    if (!ticket) {
      ticket = await SupportTicket.create({
        id,
        subject: 'Support Ticket',
        status: 'Awaiting Reply',
        messages: [newMsg],
        contactEmail: body.email || body.to || null,
      }).catch(() => null);
    } else {
      const msgs = Array.isArray(ticket.messages) ? [...ticket.messages] : [];
      msgs.push(newMsg);
      ticket = await SupportTicket.updateByPk(id, {
        messages: msgs,
        status: 'Awaiting Reply',
      });
    }

    let recipientEmail = body.email || body.to || ticket?.contactEmail;
    if (!recipientEmail && ticket?.userId) {
      const userObj = await User.findByPk(ticket.userId).catch(() => null);
      if (userObj?.email) recipientEmail = userObj.email;
    }

    let emailSent = false;
    let emailError = null;

    if (recipientEmail && String(recipientEmail).includes('@')) {
      const htmlContent = `
        <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
          <div style="background-color: #00521D; padding: 18px; border-radius: 8px; text-align: center; margin-bottom: 24px;">
            <h2 style="color: #ffffff; margin: 0; font-size: 20px; font-weight: 700;">${escapeHtml(getBrandConfig().brandName)} Support</h2>
          </div>
          <p style="color: #1e293b; font-size: 15px; font-weight: 600; margin-bottom: 8px;">Hello,</p>
          <p style="color: #475569; font-size: 14px; line-height: 1.6; margin-bottom: 20px;">
            Our support team has posted a reply to your support ticket regarding: <strong>${escapeHtml(ticket?.subject || 'Support Request')}</strong>
          </p>
          <div style="background-color: #f8fafc; border-left: 4px solid #00521D; padding: 16px; border-radius: 6px; margin-bottom: 24px;">
            <p style="color: #0f172a; font-size: 14px; line-height: 1.5; margin: 0; white-space: pre-wrap;">${escapeHtml(messageText)}</p>
          </div>
          <div style="background-color: #f1f5f9; padding: 12px 16px; border-radius: 6px; margin-bottom: 24px;">
            <p style="color: #64748b; font-size: 12px; margin: 0;">
              Ticket ID: <strong>${escapeHtml(ticket?.id || id)}</strong> &middot; Status: <strong>Awaiting Reply</strong>
            </p>
          </div>
          <hr style="border: 0; border-top: 1px solid #e2e8f0; margin-bottom: 16px;" />
          <p style="color: #94a3b8; font-size: 12px; text-align: center; margin: 0;">
            This is an automated support notification from ${escapeHtml(getBrandConfig().brandName)} EV Network.
          </p>
        </div>
      `;

      try {
        await this.sendEmailCustomFn(recipientEmail, `Re: Support Ticket ${ticket?.id || id} - Update`, htmlContent);
        emailSent = true;
      } catch (err) {
        emailError = err?.message || String(err);
        emitDomainLog(this.logger, 'integrations', 'error', `[Support Ticket Reply] Email dispatch failed to ${maskEmailValue(recipientEmail)}: ${emailError}`, {
          error: err instanceof Error ? err : undefined,
        });
      }
    }

    return {
      success: true,
      ticket: ticket || { id, status: 'Awaiting Reply' },
      emailSent,
      recipientEmail: recipientEmail || null,
      emailError,
    };
  }

  async deleteSupportTicket(req) {
    const { SupportTicket } = this.models;
    const id = req?.params?.id;
    const ticket = await SupportTicket.findByPk(id);
    if (ticket) {
      await SupportTicket.deleteAll({ id });
    }
    return { success: true, message: 'Ticket deleted' };
  }

  async getTickets() {
    const { SupportTicket, User } = this.models;
    const tickets = await SupportTicket.findAll({ order: [['createdAt', 'DESC']] });
    const userIds = [...new Set(tickets.map((t) => t.userId).filter(Boolean))];
    const users = userIds.length
      ? await User.findAll({
          where: { id: { [Op.in]: userIds } },
          attributes: ['id', 'name', 'email', 'mobile', 'role', 'avatar', 'photo'],
        }).catch(() => [])
      : [];
    const userMap = new Map();
    users.forEach((u) => userMap.set(String(u.id), toPlain(u)));

    return tickets.map((t) => {
      const plain = toPlain(t);
      const user = plain.userId ? userMap.get(String(plain.userId)) : null;
      const resolvedName = user?.name || plain.userName || 'User';
      plain.userName = resolvedName;
      plain.userEmail = user?.email || plain.contactEmail || '';
      plain.userPhone = user?.mobile || plain.contactPhone || '';
      const rawAvatar = user?.avatar || user?.photo || plain.avatar || null;
      let finalAvatar = '';
      if (rawAvatar && typeof rawAvatar === 'string' && rawAvatar.trim() !== '') {
        const trimmed = rawAvatar.trim();
        finalAvatar = (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('/uploads/') || trimmed.startsWith('data:'))
          ? trimmed
          : `/uploads/profile/${trimmed}`;
      } else {
        finalAvatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(resolvedName)}&background=e6f5eb&color=1da039&bold=true`;
      }
      plain.avatar = finalAvatar;
      plain.userAvatar = finalAvatar;
      plain.photo = finalAvatar;
      return plain;
    });
  }

  async getTicketById(req) {
    const { SupportTicket } = this.models;
    const ticket = await SupportTicket.findByPk(req?.params?.id);
    if (!ticket) throw createHttpError('Ticket not found', 404);
    return ticket;
  }

  async assignTicket(req) {
    const { SupportTicket, User, EvNotification } = this.models;
    const body = req?.body || {};
    const techId = body.technicianId || body.assignedTo || body.techId || body.technician;
    if (!techId) throw createHttpError('technicianId or assignedTo is required', 400);

    const ticketId = req?.params?.id;
    const ticket = await SupportTicket.findByPk(ticketId);
    if (!ticket) throw createHttpError('Ticket not found', 404);

    const technician = await User.findByPk(techId);
    if (!technician) throw createHttpError('Selected technician does not exist', 404);

    const assignedLower = String(ticket.assignedTo || '').toLowerCase().trim();
    const isAssignedToAdminOrNull = !ticket.assignedTo || [
      'null', 'undefined', '', 'unassigned', 'super admin', 'admin', 'superadmin', 'support', 'support team', 'central support', 'operations',
    ].includes(assignedLower);
    const statusLower = String(ticket.status || '').toLowerCase().trim();
    const isTechAssigned = !isAssignedToAdminOrNull &&
      ['assigned', 'technician assigned', 'technician accepted'].includes(statusLower) &&
      ticket.assignedTo !== String(techId);

    if (isTechAssigned) {
      throw createHttpError(`Ticket #${ticket.id} is already assigned to a technician and cannot be assigned again.`, 400);
    }

    const ticketCat = String(ticket.category || '').toLowerCase();
    const ticketSubCat = String(ticket.subCategory || '').toLowerCase();
    if (ticketCat.includes('admin personal') || ticketSubCat.includes('admin personal')) {
      throw createHttpError('Admin personal tickets cannot be assigned to field technicians.', 400);
    }

    const techKeys = [String(techId), technician.email, technician.name].filter(Boolean);
    const existingTickets = await SupportTicket.findAll({
      where: {
        assignedTo: { [Op.in]: techKeys },
        status: { [Op.notIn]: ['Resolved', 'closed'] },
      },
    }).catch(() => []);

    const ticketPriority = String(ticket.priority || body.priority || 'MEDIUM').toUpperCase();
    if (ticketPriority === 'CRITICAL' || ticketPriority === 'HIGH') {
      const highCount = existingTickets.filter((t) => {
        const p = String(t.priority || '').toUpperCase();
        return p === 'CRITICAL' || p === 'HIGH';
      }).length;
      if (highCount >= 2) {
        throw createHttpError(`Technician ${technician.name || 'Selected'} has reached max capacity for High priority tickets (Max 2). Current: ${highCount}`, 400);
      }
    } else if (ticketPriority === 'MEDIUM') {
      const medCount = existingTickets.filter((t) => String(t.priority || '').toUpperCase() === 'MEDIUM').length;
      if (medCount >= 4) {
        throw createHttpError(`Technician ${technician.name || 'Selected'} has reached max capacity for Medium priority tickets (Max 4). Current: ${medCount}`, 400);
      }
    } else {
      const lowCount = existingTickets.filter((t) => {
        const p = String(t.priority || '').toUpperCase();
        return p === 'LOW' || (!p && p !== 'HIGH' && p !== 'CRITICAL' && p !== 'MEDIUM');
      }).length;
      if (lowCount >= 6) {
        throw createHttpError(`Technician ${technician.name || 'Selected'} has reached max capacity for Low priority tickets (Max 6). Current: ${lowCount}`, 400);
      }
    }

    const patch = {
      assignedTo: String(techId),
      status: 'Assigned',
      ...(body.priority ? { priority: String(body.priority).toLowerCase() } : {}),
    };
    const savedTicket = await SupportTicket.updateByPk(ticketId, patch);

    await EvNotification.create({
      id: `NOTIF-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      userId: String(techId),
      type: 'ticket_assigned',
      title: 'New Job Assigned',
      message: `You have received a new ticket assignment: #${savedTicket.id} (${savedTicket.subject || 'Equipment Fault'}) with ${savedTicket.priority || 'Medium'} priority.`,
      actionLabel: 'View Assigned Job',
      actionRef: '/jobs/assigned',
      isRead: false,
    }).catch((err) => this.logger.error('Error creating EvNotification for technician assignment:', err));

    if (technician.email) {
      const emailHtml = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e5e7eb; border-radius: 8px;">
          <h2 style="color: #ea580c; text-align: center;">New Task Assigned</h2>
          <p>Dear ${escapeHtml(technician.firstName || technician.name || 'Technician')},</p>
          <p>A new support ticket has been assigned to you. Please log in to your technician dashboard to accept and start the job.</p>
          <table style="width: 100%; border-collapse: collapse; margin: 20px 0;">
            <tr><td style="padding: 10px; border-bottom: 1px solid #e5e7eb;"><strong>Ticket ID:</strong></td><td style="padding: 10px; border-bottom: 1px solid #e5e7eb; text-align: right;">${escapeHtml(savedTicket.id)}</td></tr>
            <tr><td style="padding: 10px; border-bottom: 1px solid #e5e7eb;"><strong>Subject:</strong></td><td style="padding: 10px; border-bottom: 1px solid #e5e7eb; text-align: right;">${escapeHtml(savedTicket.subject || 'N/A')}</td></tr>
            <tr><td style="padding: 10px; border-bottom: 1px solid #e5e7eb;"><strong>Priority:</strong></td><td style="padding: 10px; border-bottom: 1px solid #e5e7eb; text-align: right;">${escapeHtml(savedTicket.priority || 'Medium')}</td></tr>
            <tr><td style="padding: 10px; border-bottom: 1px solid #e5e7eb;"><strong>Category:</strong></td><td style="padding: 10px; border-bottom: 1px solid #e5e7eb; text-align: right;">${escapeHtml(savedTicket.category || 'N/A')}</td></tr>
          </table>
          <p style="color: #6b7280; font-size: 14px; text-align: center; margin-top: 30px;">Please review and accept this job in your portal.</p>
        </div>
      `;
      this.sendEmailCustomFn(technician.email, `New Ticket Assigned: ${savedTicket.subject || 'Task'}`, emailHtml).catch((err) => {
        this.logger.error('Failed to send technician assignment email:', err);
      });
    }

    return savedTicket;
  }

  async addTicketMessage(req) {
    const { SupportTicket } = this.models;
    const id = req?.params?.id;
    const ticket = await SupportTicket.findByPk(id);
    if (!ticket) throw createHttpError('Ticket not found', 404);
    const { text, sender = 'Admin' } = req?.body || {};
    if (!text) throw createHttpError('Message text is required', 400);

    const newMessage = { sender, text, timestamp: new Date().toISOString() };
    const messages = [...(Array.isArray(ticket.messages) ? ticket.messages : []), newMessage];
    const nextStatus = sender === 'Admin' && ticket.status === 'open' ? 'in_progress' : ticket.status;
    return SupportTicket.updateByPk(id, { messages, status: nextStatus });
  }

  async respondToTicket(req) {
    const { SupportTicket } = this.models;
    const id = req?.params?.id;
    const ticket = await SupportTicket.findByPk(id);
    if (!ticket) throw createHttpError('Ticket not found', 404);
    const messages = Array.isArray(ticket.messages) ? [...ticket.messages] : [];
    messages.push({ sender: 'admin', text: req?.body?.message, timestamp: new Date().toISOString() });
    return SupportTicket.updateByPk(id, { messages });
  }

  async closeTicket(req) {
    const { SupportTicket } = this.models;
    const id = req?.params?.id;
    const ticket = await SupportTicket.findByPk(id);
    if (!ticket) throw createHttpError('Ticket not found', 404);
    return SupportTicket.updateByPk(id, { status: 'closed' });
  }

  async updateTicketStatus(req) {
    const { SupportTicket } = this.models;
    const id = req?.params?.id;
    const { status } = req?.body || {};
    const ticket = await SupportTicket.findByPk(id);
    if (!ticket) throw createHttpError('Ticket not found', 404);
    return SupportTicket.updateByPk(id, { status });
  }

  async getAdminMyTickets(req) {
    const { SupportTicket, User, Station, Charger } = this.models;
    let user = this._extractUserObj(req);
    const q = req?.query || {};
    const queryAdminId = q.adminId || q.userId;
    const queryEmail = q.email;

    const adminIds = [];
    if (user?.id) adminIds.push(String(user.id));
    if (user?.sub && !adminIds.includes(String(user.sub))) adminIds.push(String(user.sub));
    if (user?.userCode && !adminIds.includes(String(user.userCode))) adminIds.push(String(user.userCode));
    if (queryAdminId && !adminIds.includes(String(queryAdminId))) adminIds.push(String(queryAdminId));

    const adminEmails = [];
    if (user?.email) adminEmails.push(String(user.email));
    if (queryEmail && !adminEmails.includes(String(queryEmail))) adminEmails.push(String(queryEmail));

    if (user?.id) {
      const dbUser = await User.findByPk(user.id).catch(() => null);
      if (dbUser) {
        if (dbUser.email && !adminEmails.includes(String(dbUser.email))) adminEmails.push(String(dbUser.email));
        if (dbUser.userCode && !adminIds.includes(String(dbUser.userCode))) adminIds.push(String(dbUser.userCode));
        if (dbUser.name && !user.name) user = { ...user, name: dbUser.name };
      }
    }

    const orConditions = [];
    if (adminIds.length > 0) orConditions.push({ userId: { [Op.in]: adminIds } });
    if (adminEmails.length > 0) {
      orConditions.push({ userId: { [Op.in]: adminEmails } });
      orConditions.push({ contactEmail: { [Op.in]: adminEmails } });
    }
    if (orConditions.length === 0) return [];

    const tickets = await SupportTicket.findAll({
      where: {
        [Op.or]: orConditions,
        id: { [Op.notLike]: 'SO-TK-%' },
      },
      order: [['createdAt', 'DESC']],
    }).catch(() => []);

    const stationIds = [...new Set(tickets.map((t) => t.stationId).filter(Boolean))];
    const chargerIds = [...new Set(tickets.map((t) => t.chargerId).filter(Boolean))];
    const [stations, chargers] = await Promise.all([
      stationIds.length > 0 ? Station.findAll({ where: { id: { [Op.in]: stationIds } }, attributes: ['id', 'name', 'city', 'address'] }).catch(() => []) : [],
      chargerIds.length > 0 ? Charger.findAll({ where: { id: { [Op.in]: chargerIds } }, attributes: ['id', 'name', 'stationId'] }).catch(() => []) : [],
    ]);
    const stationMap = new Map(stations.map((s) => [String(s.id), toPlain(s)]));
    const chargerMap = new Map(chargers.map((c) => [String(c.id), toPlain(c)]));

    return tickets.map((t) => {
      const plain = toPlain(t);
      const station = plain.stationId ? stationMap.get(String(plain.stationId)) : null;
      const charger = plain.chargerId ? chargerMap.get(String(plain.chargerId)) : null;
      plain.context = 'Admin';
      plain.userRole = 'Admin';
      plain.userName = user?.name || plain.userName || 'Admin';
      plain.userEmail = user?.email || plain.contactEmail || '';
      plain.avatar = user?.avatar || user?.photo || plain.avatar || null;
      plain.userAvatar = plain.avatar;
      plain.stationName = station?.name || plain.stationName || (plain.stationId === 'ALL' || plain.stationId === 'ALL_STATIONS' ? 'All Stations' : (plain.stationId ? `Station #${plain.stationId}` : 'General / NA'));
      plain.chargerName = charger?.name || plain.chargerName || (plain.chargerId ? `Charger #${plain.chargerId}` : '--');
      plain.subject = plain.subject || plain.title || 'Operational Support Request';
      return plain;
    });
  }

  async getOperationsTickets(req) {
    const { SupportTicket, Charger, Transaction } = this.models;
    const scope = await this.authService.getAdminScopeIds(req);
    if (scope) {
      const stationIds = scope.stationIds || [];
      const ownerIds = scope.ownerIds || [];
      const adminUserId = scope.adminId;

      const whereConditions = [];
      if (stationIds.length > 0) whereConditions.push({ stationId: { [Op.in]: stationIds } });
      if (ownerIds.length > 0) whereConditions.push({ userId: { [Op.in]: ownerIds } });

      let stationChargerIds = [];
      if (stationIds.length > 0) {
        const chgs = await Charger.findAll({ where: { stationId: { [Op.in]: stationIds } }, attributes: ['id'] }).catch(() => []);
        stationChargerIds = chgs.map((c) => String(c.id)).filter(Boolean);
      }
      if (stationChargerIds.length > 0) whereConditions.push({ chargerId: { [Op.in]: stationChargerIds } });

      let stationTxnIds = [];
      if (stationIds.length > 0) {
        const txns = await Transaction.findAll({
          where: { [Op.or]: [{ stationId: { [Op.in]: stationIds } }, { ocppConnectionName: { [Op.in]: stationIds } }] },
          attributes: ['id', 'transactionId'],
        }).catch(() => []);
        stationTxnIds = txns.map((t) => String(t.transactionId || t.id)).filter(Boolean);
      }
      if (stationTxnIds.length > 0) whereConditions.push({ transactionId: { [Op.in]: stationTxnIds } });

      const adminUser = this._extractUserObj(req);
      const adminKeys = [adminUserId, adminUser?.id, adminUser?.email, adminUser?.userCode, adminUser?.sub].filter(Boolean);
      if (adminKeys.length > 0) whereConditions.push({ adminId: { [Op.in]: adminKeys } });

      if (whereConditions.length > 0) {
        return SupportTicket.findAll({
          where: {
            [Op.and]: [
              { [Op.or]: whereConditions },
              ...(adminKeys.length > 0
                ? [{ [Op.or]: [{ userId: { [Op.notIn]: adminKeys } }, { userId: { [Op.is]: null } }] }]
                : []),
            ],
          },
          order: [['createdAt', 'DESC']],
        }).catch(() => []);
      }
      return [];
    }
    return SupportTicket.findAll({ order: [['createdAt', 'DESC']] }).catch(() => []);
  }

  async getAdminSupportTickets(req) {
    const { User, Station, Charger } = this.models;
    const q = req?.query || {};
    if (q.mine === 'true' || q.onlyAdmin === 'true') {
      return this.getAdminMyTickets(req);
    }
    const tickets = await this.getOperationsTickets(req);

    const userIds = [...new Set(tickets.map((t) => t.userId).filter(Boolean))];
    const userEmails = [...new Set(tickets.map((t) => t.contactEmail || t.userEmail).filter(Boolean).map((e) => String(e).toLowerCase().trim()))];
    const userPhones = [...new Set(tickets.map((t) => t.contactPhone || t.userPhone).filter(Boolean).map((p) => String(p).trim()))];
    const stationIds = [...new Set(tickets.map((t) => t.stationId).filter(Boolean))];
    const chargerIds = [...new Set(tickets.map((t) => t.chargerId).filter(Boolean))];

    const cleanPhones = [];
    userPhones.forEach((p) => {
      if (!p) return;
      cleanPhones.push(p);
      if (p.startsWith('+91')) cleanPhones.push(p.slice(3));
      if (!p.startsWith('+91') && p.length === 10) cleanPhones.push(`+91${p}`);
    });

    const userOrConditions = [];
    if (userIds.length > 0) userOrConditions.push({ id: { [Op.in]: userIds } });
    if (userEmails.length > 0) userOrConditions.push({ email: { [Op.in]: userEmails } });
    if (cleanPhones.length > 0) userOrConditions.push({ mobile: { [Op.in]: cleanPhones } });

    const [users, stations, chargers] = await Promise.all([
      userOrConditions.length > 0
        ? User.findAll({
            where: { [Op.or]: userOrConditions },
            attributes: ['id', 'name', 'email', 'mobile', 'altPhone', 'role', 'avatar', 'photo'],
          }).catch(() => [])
        : [],
      stationIds.length > 0 ? Station.findAll({ where: { id: { [Op.in]: stationIds } }, attributes: ['id', 'name', 'city', 'address'] }).catch(() => []) : [],
      chargerIds.length > 0 ? Charger.findAll({ where: { id: { [Op.in]: chargerIds } }, attributes: ['id', 'name', 'stationId'] }).catch(() => []) : [],
    ]);

    const userMap = new Map();
    users.forEach((u) => {
      const uJson = toPlain(u);
      if (uJson.id) userMap.set(String(uJson.id), uJson);
      if (uJson.email) userMap.set(String(uJson.email).toLowerCase().trim(), uJson);
      if (uJson.mobile) {
        const rawMob = String(uJson.mobile).trim();
        userMap.set(rawMob, uJson);
        const norm = rawMob.replace(/^\+91/, '').trim();
        userMap.set(norm, uJson);
        userMap.set(`+91${norm}`, uJson);
      }
    });
    const stationMap = new Map(stations.map((s) => [String(s.id), toPlain(s)]));
    const chargerMap = new Map(chargers.map((c) => [String(c.id), toPlain(c)]));

    return tickets.map((t) => {
      const plain = toPlain(t);
      const user = (plain.userId ? userMap.get(String(plain.userId)) : null) ||
        (plain.contactEmail ? userMap.get(String(plain.contactEmail).toLowerCase().trim()) : null) ||
        (plain.userEmail ? userMap.get(String(plain.userEmail).toLowerCase().trim()) : null) ||
        (plain.contactPhone ? userMap.get(String(plain.contactPhone).trim()) : null) ||
        (plain.userPhone ? userMap.get(String(plain.userPhone).trim()) : null);
      const station = plain.stationId ? stationMap.get(String(plain.stationId)) : null;
      const charger = plain.chargerId ? chargerMap.get(String(plain.chargerId)) : null;

      const isOwner = String(plain.id || '').startsWith('SO-') || String(plain.userId || '').startsWith('OWN-') || (user?.role && String(user.role).toUpperCase().includes('OWNER'));
      const isTech = String(plain.id || '').startsWith('TECH-') || String(plain.userId || '').startsWith('TEC-') || (user?.role && String(user.role).toUpperCase().includes('TECH'));
      const isAdmin = String(plain.id || '').startsWith('TKT-') && (plain.context === 'Admin' || (user?.role && String(user.role).toUpperCase().includes('ADMIN')));

      const resolvedName = user?.name || plain.customerName || plain.contactPerson || plain.userName || (isTech ? 'Technician' : isOwner ? 'Station Host' : (isAdmin ? 'Admin' : 'EV User'));
      plain.userName = resolvedName;
      plain.userEmail = user?.email || plain.contactEmail || plain.userEmail || '';
      plain.userPhone = user?.mobile || user?.altPhone || plain.contactPhone || plain.userPhone || '';
      plain.userRole = isTech ? 'Technician' : (isOwner ? 'STATION_OWNER' : (isAdmin ? 'ADMIN' : (user?.role || plain.userRole || plain.context || 'EV User')));
      plain.context = plain.userRole;

      const rawAvatar = user?.avatar || user?.photo || plain.avatar || plain.userAvatar || plain.photo || null;
      let finalAvatar = '';
      if (rawAvatar && typeof rawAvatar === 'string' && rawAvatar.trim() !== '') {
        const trimmed = rawAvatar.trim();
        finalAvatar = (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('/uploads/') || trimmed.startsWith('data:'))
          ? trimmed
          : `/uploads/profile/${trimmed}`;
      } else {
        finalAvatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(resolvedName)}&background=e6f5eb&color=1da039&bold=true`;
      }
      plain.avatar = finalAvatar;
      plain.userAvatar = finalAvatar;
      plain.photo = finalAvatar;

      plain.stationName = station?.name || plain.stationName || (plain.stationId ? `Station #${plain.stationId}` : '--');
      plain.stationCity = station?.city || plain.stationCity || '';
      plain.stationAddress = station?.address || '';
      plain.chargerName = charger?.name || plain.chargerName || (plain.chargerId ? `Charger #${plain.chargerId}` : '--');
      plain.chargerType = charger?.chargerType || '';
      plain.subject = plain.subject || (plain.category ? `${plain.category}${plain.description ? `: ${plain.description.substring(0, 45)}` : ''}` : plain.description) || 'Support Request';
      plain.attachment = plain.attachment || plain.attachmentUrl || '';
      plain.description = plain.description || plain.subject || '';

      const rawStatus = String(plain.status || '').toLowerCase().trim();
      if (rawStatus.includes('super') || rawStatus.includes('escalat')) plain.status = 'Requested to Super Admin';
      else if (rawStatus.includes('progress') || rawStatus === 'under_review') plain.status = 'In Progress';
      else if (rawStatus.includes('resolve') || rawStatus.includes('close')) plain.status = 'Resolved';
      else if (rawStatus.includes('awaiting')) plain.status = 'Awaiting Reply';
      else plain.status = 'Open';

      const rawPriority = String(plain.priority || '').toLowerCase().trim();
      if (rawPriority === 'urgent' || rawPriority === 'critical') plain.priority = 'Critical';
      else if (rawPriority === 'high') plain.priority = 'High';
      else if (rawPriority === 'low') plain.priority = 'Low';
      else plain.priority = 'Medium';

      return plain;
    });
  }

  async replyAdminSupportTicket(req) {
    const { SupportTicket, User } = this.models;
    const id = req?.params?.id;
    const body = req?.body || {};
    const messageText = String(body.message || body.text || '');
    const adminUser = this._extractUserObj(req) || {};

    let ticket = await SupportTicket.findByPk(id);
    const newMsg = {
      sender: adminUser.name || 'Admin Support',
      role: 'ADMIN',
      text: messageText,
      timestamp: new Date().toISOString(),
    };

    if (!ticket) {
      ticket = await SupportTicket.create({
        id,
        subject: 'Support Ticket',
        status: 'in_progress',
        messages: [newMsg],
        contactEmail: body.email || body.to || null,
      }).catch(() => null);
    } else {
      const msgs = Array.isArray(ticket.messages) ? [...ticket.messages] : [];
      msgs.push(newMsg);
      ticket = await SupportTicket.updateByPk(id, {
        messages: msgs,
        status: body.status ? String(body.status).toLowerCase() : 'in_progress',
      });
    }

    let recipientEmail = body.email || body.to || ticket?.contactEmail;
    if (!recipientEmail && ticket?.userId) {
      const userObj = await User.findByPk(ticket.userId).catch(() => null);
      if (userObj?.email) recipientEmail = userObj.email;
    }

    if (recipientEmail && String(recipientEmail).includes('@')) {
      const htmlContent = `
        <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
          <div style="background-color: #00521D; padding: 18px; border-radius: 8px; text-align: center; margin-bottom: 24px;">
            <h2 style="color: #ffffff; margin: 0; font-size: 20px; font-weight: 700;">${escapeHtml(getBrandConfig().brandName)} Support</h2>
          </div>
          <p style="color: #1e293b; font-size: 15px; font-weight: 600; margin-bottom: 8px;">Hello,</p>
          <p style="color: #475569; font-size: 14px; line-height: 1.6; margin-bottom: 20px;">
            Our support team has posted a reply to your support ticket regarding: <strong>${escapeHtml(ticket?.subject || 'Support Request')}</strong>
          </p>
          <div style="background-color: #f8fafc; border-left: 4px solid #00521D; padding: 16px; border-radius: 6px; margin-bottom: 24px;">
            <p style="color: #0f172a; font-size: 14px; line-height: 1.5; margin: 0; white-space: pre-wrap;">${escapeHtml(messageText)}</p>
          </div>
          <div style="background-color: #f1f5f9; padding: 12px 16px; border-radius: 6px; margin-bottom: 24px;">
            <p style="color: #64748b; font-size: 12px; margin: 0;">
              Ticket ID: <strong>${escapeHtml(ticket?.id || id)}</strong> &middot; Status: <strong>${escapeHtml(ticket?.status || 'In Progress')}</strong>
            </p>
          </div>
          <hr style="border: 0; border-top: 1px solid #e2e8f0; margin-bottom: 16px;" />
          <p style="color: #94a3b8; font-size: 12px; text-align: center; margin: 0;">
            This is an automated support notification from ${escapeHtml(getBrandConfig().brandName)} EV Network.
          </p>
        </div>
      `;
      await this.sendEmailCustomFn(recipientEmail, `Re: Support Ticket ${ticket?.id || id} - Update`, htmlContent).catch((err) => {
        this.logger.error('[Admin Support Ticket Reply] Email notification error:', err);
      });
    }

    return { success: true, ticket };
  }

  async updateAdminSupportTicketStatus(req) {
    const { SupportTicket, EvNotification } = this.models;
    const id = req?.params?.id;
    const body = req?.body || {};
    const url = String(req?.originalUrl || req?.url || '');
    let newStatus = body.status || 'Resolved';

    if (url.includes('/resolve')) newStatus = 'Resolved';
    if (url.includes('/in-progress')) newStatus = 'In Progress';
    if (url.includes('/request-to-superadmin') || url.includes('/escalate')) newStatus = 'Requested to Super Admin';

    let ticket = await SupportTicket.findByPk(id);
    const adminUser = this._extractUserObj(req) || {};
    const adminName = adminUser.name || adminUser.email || 'Admin';

    if (!ticket) {
      ticket = await SupportTicket.create({
        id,
        subject: 'Support Ticket',
        status: newStatus,
        assignedTo: newStatus === 'Requested to Super Admin' ? 'Super Admin' : undefined,
      }).catch(() => null);
    } else {
      const patch = { status: newStatus };
      if (newStatus === 'Requested to Super Admin') {
        patch.assignedTo = 'Super Admin';
        const msgs = Array.isArray(ticket.messages) ? [...ticket.messages] : [];
        msgs.push({
          sender: adminName,
          role: 'ADMIN',
          text: body.note || `Ticket forwarded/requested to Super Admin by Admin ${adminName}.`,
          timestamp: new Date().toISOString(),
        });
        patch.messages = msgs;
      } else if (newStatus === 'Resolved') {
        const resolutionNotes = String(body.resolutionNotes || body.message || '').trim();
        if (resolutionNotes) {
          const msgs = Array.isArray(ticket.messages) ? [...ticket.messages] : [];
          msgs.push({
            sender: adminName,
            role: 'ADMIN',
            text: resolutionNotes,
            resolutionType: body.resolutionType || null,
            timestamp: new Date().toISOString(),
          });
          patch.messages = msgs;
        }
      }
      ticket = await SupportTicket.updateByPk(id, patch);

      if (ticket && (newStatus === 'Resolved' || newStatus === 'In Progress' || newStatus === 'Closed')) {
        const notifyTargetUserIds = new Set();
        if (ticket.userId && !['Super Admin', 'Admin', 'unknown'].includes(ticket.userId)) notifyTargetUserIds.add(String(ticket.userId));
        if (ticket.contactEmail && String(ticket.contactEmail).includes('@')) notifyTargetUserIds.add(String(ticket.contactEmail));
        if (ticket.assignedTo && !['Super Admin', 'Admin', 'unassigned'].includes(ticket.assignedTo)) notifyTargetUserIds.add(String(ticket.assignedTo));

        const isTechTicket = String(ticket.id || '').startsWith('TECH-') ||
          String(ticket.subCategory || '').toLowerCase().includes('technician') ||
          String(ticket.category || '').toLowerCase() === 'technical';

        const notifTitle = newStatus === 'Resolved'
          ? (isTechTicket ? 'Technician Support Ticket Resolved' : 'Support Ticket Resolved')
          : `Support Ticket ${newStatus}`;
        const notifMsg = isTechTicket
          ? `Your support ticket #${ticket.id} (${ticket.subject || 'Support Request'}) has been resolved and closed by Super Admin.`
          : `Support ticket #${ticket.id} (${ticket.subject || 'Support Request'}) has been marked as ${newStatus} by Support Admin.`;

        for (const targetId of notifyTargetUserIds) {
          await EvNotification.create({
            id: `NOTIF-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
            userId: targetId,
            type: 'SUPPORT_TICKET',
            title: notifTitle,
            message: notifMsg,
            actionLabel: 'View Ticket',
            actionRef: isTechTicket ? '/support' : '/help-support',
            isRead: false,
            createdAt: new Date(),
          }).catch(() => {});
        }
      }
    }
    return { success: true, ticket, status: newStatus };
  }

  async deleteAdminSupportTicket(req) {
    const { SupportTicket } = this.models;
    const id = req?.params?.id;
    const ticket = await SupportTicket.findByPk(id);
    if (ticket) {
      await SupportTicket.deleteAll({ id });
    }
    return { success: true, message: 'Ticket deleted successfully' };
  }

  async createAdminSupportTicket(req) {
    const { SupportTicket } = this.models;
    const body = req?.body || {};
    const adminUser = this._extractUserObj(req) || {};
    const ticketId = `TKT-${Math.floor(100000 + Math.random() * 900000)}`;
    const creatorId = body.userId || adminUser.id || adminUser.userCode || adminUser.email || 'admin';

    const newTicket = await SupportTicket.create({
      id: ticketId,
      userId: creatorId,
      subject: body.subject || body.title || 'Operational Support Request',
      category: body.category || 'General Support',
      subCategory: body.subCategory || null,
      stationId: body.stationId || null,
      chargerId: body.chargerId || null,
      priority: String(body.priority || 'Medium').toLowerCase(),
      description: body.description || '',
      attachment: body.attachment || body.attachmentUrl || null,
      contactEmail: body.contactEmail || adminUser.email || null,
      contactPhone: body.contactPhone || adminUser.mobile || null,
      status: 'open',
      assignedTo: 'Super Admin',
      messages: body.description ? [{ sender: 'Admin', text: body.description, timestamp: new Date().toISOString() }] : [],
    });

    return {
      message: 'Support ticket raised successfully to SuperAdmin',
      ticket: newTicket,
    };
  }

  async createTicket(req) {
    return { message: 'Ticket created', data: req?.body };
  }

  async reassignTicket(req) {
    return { message: `Ticket ${req?.params?.id} reassigned`, to: req?.body?.assigneeId };
  }

  async resolveTicket(req) {
    const { SupportTicket } = this.models;
    const ticketId = req?.params?.id;
    const ticket = await SupportTicket.findByPk(ticketId);
    if (!ticket) throw createHttpError('Ticket not found', 404);
    const updated = await SupportTicket.updateByPk(ticketId, { status: 'resolved' });
    return { success: true, message: `Ticket ${ticketId} resolved`, data: updated };
  }

  async inProgressTicket(req) {
    const { SupportTicket } = this.models;
    const ticketId = req?.params?.id;
    const ticket = await SupportTicket.findByPk(ticketId);
    if (!ticket) throw createHttpError('Ticket not found', 404);
    const updated = await SupportTicket.updateByPk(ticketId, { status: 'in_progress' });
    return { success: true, message: `Ticket ${ticketId} status changed to in progress`, data: updated };
  }

  async softDeleteSupportTicket(req) {
    const { SupportTicket } = this.models;
    const ticketId = req?.params?.id;
    const ticket = await SupportTicket.findByPk(ticketId);
    if (!ticket) throw createHttpError('Ticket not found', 404);
    await SupportTicket.updateByPk(ticketId, { status: 'Deleted' });
    return { success: true, message: `Ticket ${ticketId} soft deleted successfully` };
  }

  // ---------------------------------------------------------------------------
  // OFFERS, NOTIFICATIONS & CAMPAIGNS
  // ---------------------------------------------------------------------------

  async getOffers(req) {
    return this.getMarketingOffers(req);
  }

  async getSuperAdminOffers() {
    const { Offer } = this.models;
    return Offer.findAll({ order: [['createdAt', 'DESC']] });
  }

  async getMarketingOffers(req) {
    const { Offer } = this.models;
    const scope = await this.authService.getAdminScopeIds(req);
    let where = {};
    if (scope) {
      if (scope.stationIds.length === 0 && scope.ownerIds.length === 0) return [];
      const allowedCreators = [scope.adminId, ...scope.ownerIds].filter(Boolean);
      const orConditions = [];
      if (allowedCreators.length > 0) orConditions.push({ createdBy: { [Op.in]: allowedCreators } });
      if (scope.stationIds.length > 0) orConditions.push({ stationId: { [Op.in]: scope.stationIds } });
      if (orConditions.length === 0) return [];
      where = { [Op.or]: orConditions };
    }
    return Offer.findAll({ where, order: [['createdAt', 'DESC']] });
  }

  async createOffer(req) {
    const { Offer } = this.models;
    const data = { ...(req?.body || {}) };

    const now = new Date();
    if (data.schedule?.startDate) {
      const timeStr = data.schedule.startTime || '00:00';
      data.validFrom = new Date(`${data.schedule.startDate}T${timeStr}:00`).toISOString();
    }
    if (data.schedule?.endDate) {
      const timeStr = data.schedule.endTime || '23:59';
      data.validTo = new Date(`${data.schedule.endDate}T${timeStr}:00`).toISOString();
    }

    const startDateTime = data.validFrom ? new Date(data.validFrom) : now;
    const endDateTime = data.validTo ? new Date(data.validTo) : null;

    if (endDateTime && endDateTime <= now) data.status = 'Expired';
    else if (startDateTime > now) data.status = 'Scheduled';
    else data.status = 'Active';

    try {
      if (!data.id) data.id = crypto.randomUUID();
      const offer = await Offer.create(data);
      this.liveSessionEmitter?.emitOfferCreated(offer);

      if (data.status === 'Active') {
        this.cronService.dispatchOfferNotification(offer).catch((err) => this.logger.error('Error dispatching instant offer notification:', err));
      }
      return offer;
    } catch (error) {
      if (error?.code === '23505' || error?.name === 'SequelizeUniqueConstraintError') {
        throw createHttpError('Offer code already exists', 409);
      }
      throw error;
    }
  }

  async updateMarketingOffer(req) {
    const { Offer } = this.models;
    const id = req?.params?.id;
    const offer = await Offer.findByPk(id);
    if (!offer) throw createHttpError('Offer not found', 404);

    const data = { ...(req?.body || {}) };
    const now = new Date();
    if (data.schedule?.startDate) {
      const timeStr = data.schedule.startTime || '00:00';
      data.validFrom = new Date(`${data.schedule.startDate}T${timeStr}:00`).toISOString();
    }
    if (data.schedule?.endDate) {
      const timeStr = data.schedule.endTime || '23:59';
      data.validTo = new Date(`${data.schedule.endDate}T${timeStr}:00`).toISOString();
    }

    const startDateTime = data.validFrom ? new Date(data.validFrom) : (offer.validFrom ? new Date(offer.validFrom) : now);
    const endDateTime = data.validTo ? new Date(data.validTo) : (offer.validTo ? new Date(offer.validTo) : null);

    if (endDateTime && endDateTime <= now) data.status = 'Expired';
    else if (startDateTime > now) data.status = 'Scheduled';
    else data.status = 'Active';

    const updated = await Offer.updateByPk(id, data);
    const sched = offer.schedule || {};
    if (data.status === 'Active' && !sched.notificationSent) {
      this.cronService.dispatchOfferNotification(updated || offer).catch((err) => this.logger.error('Error dispatching offer notification on update:', err));
    }
    return updated || offer;
  }

  async pushOfferNotification(req) {
    const { Offer } = this.models;
    const offer = await Offer.findByPk(req?.params?.id);
    if (!offer) throw createHttpError('Offer not found', 404);
    await this.cronService.dispatchOfferNotification(offer);
    return { success: true, message: `Notification pushed successfully for offer ${offer.code}` };
  }

  async deleteOffer(req) {
    const { Offer } = this.models;
    const id = req?.params?.id;
    const offer = await Offer.findByPk(id);
    if (!offer) throw createHttpError('Offer not found', 404);
    await Offer.deleteAll({ id });
    return { message: 'Offer deleted successfully' };
  }

  async getOfferAnalytics(req) {
    const { Offer, Booking } = this.models;
    try {
      const offerId = req?.params?.id;
      const offer = await Offer.findByPk(offerId);
      if (!offer) return { error: true, message: 'Offer not found' };

      const bookings = await Booking.findAll({
        where: { [Op.or]: [{ offerId }, { offerCode: offer.code }] },
        order: [['createdAt', 'ASC']],
      });

      const totalRedemptions = bookings.length;
      const totalRevenue = bookings.reduce((sum, b) => sum + (Number(b.finalAmount) || Number(b.totalAmount) || 0), 0);
      const totalDiscount = bookings.reduce((sum, b) => sum + (Number(b.discountAmount) || 0), 0);
      const uniqueUsers = new Set(bookings.map((b) => b.userId)).size;

      const dailyMap = {};
      const now = new Date();
      for (let i = 29; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        dailyMap[d.toISOString().split('T')[0]] = { redemptions: 0, revenue: 0 };
      }

      bookings.forEach((b) => {
        const key = new Date(b.createdAt).toISOString().split('T')[0];
        if (dailyMap[key]) {
          dailyMap[key].redemptions++;
          dailyMap[key].revenue += Number(b.finalAmount) || Number(b.totalAmount) || 0;
        }
      });

      const trend = Object.entries(dailyMap).map(([date, v]) => ({ date, ...v }));
      const statusBreakdown = bookings.reduce((acc, b) => {
        const s = b.status || 'unknown';
        acc[s] = (acc[s] || 0) + 1;
        return acc;
      }, {});

      return {
        offer: toPlain(offer),
        summary: {
          totalRedemptions,
          totalRevenue: Math.round(totalRevenue * 100) / 100,
          totalDiscount: Math.round(totalDiscount * 100) / 100,
          uniqueUsers,
          usedCount: offer.usedCount || totalRedemptions,
          maxUses: offer.maxUses || 0,
          utilizationRate: offer.maxUses > 0 ? Math.round((totalRedemptions / offer.maxUses) * 100) : null,
        },
        trend,
        statusBreakdown,
      };
    } catch (error) {
      this.logger.error('Error in getOfferAnalytics:', error);
      return { error: true, message: error.message };
    }
  }

  async getMarketingOffersAnalytics() {
    const { Offer } = this.models;
    const offers = await Offer.findAll();
    return { totalOffers: offers.length, activeOffers: offers.filter((o) => o.status === 'active').length };
  }

  async _getScopedOwnerIds(req) {
    const user = this._extractUserObj(req);
    const roles = Array.isArray(user?.roles)
      ? user.roles.map((r) => String(r).toUpperCase())
      : [String(user?.role || '').toUpperCase()];
    const isSuperAdmin = roles.some((r) => ['SUPER_ADMIN', 'SUPERADMIN', 'SUPER_ADMINISTRATOR'].includes(r)) ||
      user?.id === 'SA_001' || user?.sub === 'SA_001' || String(req?.originalUrl || req?.url || '').includes('superadmin');
    const adminId = user?.id || user?.sub || user?.userCode || user?.email;
    if (isSuperAdmin || !adminId) {
      return { isAdmin: false, ownerIds: null, evUserIds: null };
    }
    const scope = await this.cronService._getScopeForAdminId(adminId);
    return { isAdmin: true, ownerIds: scope.ownerIds, evUserIds: scope.evUserIds };
  }

  async getNotifications(req) {
    return this.getMarketingNotifications(req);
  }

  async getNotificationsReach(req) {
    const { User } = this.models;
    try {
      const q = req?.query || {};
      const audience = q.audience || 'Station Owners';
      const scope = await this._getScopedOwnerIds(req);

      const OWNER_ROLES = ['STATION_OWNER', 'station_owner', 'Station Owner', 'StationOwner', 'STATIONOWNER', 'owner', 'OWNER'];
      const EV_USER_ROLES = [
        'EV_USER', 'ev_user', 'EV User', 'EvUser', 'EVUSER', 'user', 'USER', 'B2C_USER', 'B2B_USER',
        'DRIVER', 'driver', 'Driver', 'ev_driver', 'EV_DRIVER', 'EV_Driver', 'customer', 'CUSTOMER', 'Customer',
      ];
      const ADMIN_ROLES = ['ADMIN', 'admin', 'Admin', 'ADMINISTRATOR', 'administrator', 'scoped_admin', 'SCOPED_ADMIN'];
      const TECH_ROLES = ['TECHNICIAN', 'technician', 'Technician', 'tech', 'TECH'];
      const ALL_SYSTEM_ROLES = [...OWNER_ROLES, ...EV_USER_ROLES, ...ADMIN_ROLES, ...TECH_ROLES];
      const ACTIVE_STATUSES = ['Active', 'active', 'Approved', 'approved', 'Available', 'available', 'ACTIVE', 'APPROVED'];
      const INACTIVE_STATUSES = ['Inactive', 'inactive', 'Suspended', 'suspended', 'Deactivated', 'deactivated', 'Blocked', 'blocked', 'INACTIVE', 'BLOCKED'];

      const activeStatusFilter = {
        [Op.or]: [
          { [Op.in]: ACTIVE_STATUSES },
          { [Op.eq]: null },
          { [Op.eq]: '' },
          { [Op.notIn]: INACTIVE_STATUSES },
        ],
      };

      const userQuery = {};
      const normAudience = String(audience || '').trim().toLowerCase();

      if (normAudience === 'admins' || normAudience === 'admin' || (normAudience.includes('admin') && !normAudience.includes('all users'))) {
        userQuery.role = {
          [Op.and]: [
            { [Op.or]: [{ [Op.in]: ADMIN_ROLES }, { [Op.iLike]: '%admin%' }] },
            { [Op.notIn]: ['SUPER_ADMIN', 'superadmin', 'Super Admin', 'super_admin', 'SUPERADMIN'] },
          ],
        };
      } else if (normAudience === 'technicians' || normAudience === 'technician' || normAudience.includes('tech')) {
        userQuery.role = { [Op.or]: [{ [Op.in]: TECH_ROLES }, { [Op.iLike]: '%tech%' }] };
      } else if (normAudience.includes('active') && (normAudience.includes('ev') || normAudience.includes('mobile') || normAudience.includes('driver') || normAudience.includes('user'))) {
        userQuery.role = { [Op.or]: [{ [Op.in]: EV_USER_ROLES }, { [Op.iLike]: '%user%' }, { [Op.iLike]: '%driver%' }, { [Op.iLike]: '%customer%' }] };
        userQuery.status = activeStatusFilter;
        if (scope.isAdmin) {
          userQuery.id = scope.evUserIds && scope.evUserIds.length > 0 ? { [Op.in]: scope.evUserIds } : 'NO_AUTHORIZED_USERS_FOUND';
        }
      } else if (normAudience.includes('owner') || normAudience.includes('station')) {
        userQuery.role = { [Op.or]: [{ [Op.in]: OWNER_ROLES }, { [Op.iLike]: '%owner%' }] };
        if (scope.isAdmin) {
          userQuery.id = scope.ownerIds && scope.ownerIds.length > 0 ? { [Op.in]: scope.ownerIds } : 'NO_AUTHORIZED_USERS_FOUND';
        }
      } else if (normAudience.includes('driver') || normAudience.includes('ev user') || normAudience.includes('mobile') || normAudience === 'ev users') {
        userQuery.role = { [Op.or]: [{ [Op.in]: EV_USER_ROLES }, { [Op.iLike]: '%user%' }, { [Op.iLike]: '%driver%' }, { [Op.iLike]: '%customer%' }] };
        if (scope.isAdmin) {
          userQuery.id = scope.evUserIds && scope.evUserIds.length > 0 ? { [Op.in]: scope.evUserIds } : 'NO_AUTHORIZED_USERS_FOUND';
        }
      } else if (normAudience.includes('inactive')) {
        userQuery.status = { [Op.in]: INACTIVE_STATUSES };
        if (scope.isAdmin) {
          const allowedIds = [...(scope.ownerIds || []), ...(scope.evUserIds || [])];
          if (allowedIds.length > 0) {
            userQuery.id = { [Op.in]: allowedIds };
            userQuery.role = { [Op.or]: [{ [Op.in]: [...OWNER_ROLES, ...EV_USER_ROLES] }, { [Op.iLike]: '%owner%' }, { [Op.iLike]: '%user%' }] };
          } else {
            userQuery.id = 'NO_AUTHORIZED_USERS_FOUND';
          }
        } else {
          userQuery.role = { [Op.in]: ALL_SYSTEM_ROLES };
        }
      } else if (scope.isAdmin) {
        const allowedIds = [...(scope.ownerIds || []), ...(scope.evUserIds || [])];
        if (allowedIds.length > 0) {
          userQuery.id = { [Op.in]: allowedIds };
          userQuery.role = { [Op.or]: [{ [Op.in]: [...OWNER_ROLES, ...EV_USER_ROLES] }, { [Op.iLike]: '%owner%' }, { [Op.iLike]: '%user%' }] };
        } else {
          userQuery.id = 'NO_AUTHORIZED_USERS_FOUND';
        }
      } else {
        userQuery.role = { [Op.in]: ALL_SYSTEM_ROLES };
      }

      const count = await User.count({ where: userQuery });
      return { recipients: count, cost: 0, status: 'Ready to Send' };
    } catch (err) {
      this.logger.error('[PortalCrmSupportService] Error fetching reach stats:', err);
      return { recipients: 0, cost: 0, status: 'Ready to Send' };
    }
  }

  async sendNotification(req) {
    const { Notification } = this.models;
    const data = req?.body || {};
    const reqUser = this._extractUserObj(req);

    const adminId = String(reqUser?.id || reqUser?.sub || reqUser?.userCode || reqUser?.email || '');
    const roles = Array.isArray(reqUser?.roles)
      ? reqUser.roles.map((r) => String(r).toUpperCase())
      : [String(reqUser?.role || '').toUpperCase()];
    const isSuperAdmin = roles.some((r) => ['SUPER_ADMIN', 'SUPERADMIN', 'SUPER_ADMINISTRATOR'].includes(r)) ||
      adminId === 'SA_001' || adminId === 'superadmin' || String(req?.originalUrl || req?.url || '').includes('superadmin');
    const createdByRole = isSuperAdmin ? 'SUPER_ADMIN' : 'ADMIN';
    const savedAdminId = isSuperAdmin ? (adminId || 'SA_001') : adminId;

    let isScheduled = false;
    if (data.scheduleDate && data.scheduleTime) {
      let dateStr = String(data.scheduleDate).trim();
      const ddmmyyyy = dateStr.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
      if (ddmmyyyy) {
        dateStr = `${ddmmyyyy[3]}-${ddmmyyyy[2].padStart(2, '0')}-${ddmmyyyy[1].padStart(2, '0')}`;
      }
      let timeStr = String(data.scheduleTime).trim();
      const h12 = timeStr.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
      if (h12) {
        let h = parseInt(h12[1], 10);
        if (h12[3].toUpperCase() === 'PM' && h !== 12) h += 12;
        if (h12[3].toUpperCase() === 'AM' && h === 12) h = 0;
        timeStr = `${String(h).padStart(2, '0')}:${h12[2]}`;
      }
      const hasTimezone = timeStr.includes('+') || timeStr.includes('Z');
      const isoStr = hasTimezone ? `${dateStr}T${timeStr}` : `${dateStr}T${timeStr}:00+05:30`;
      const scheduledDateTime = new Date(isoStr);
      if (!Number.isNaN(scheduledDateTime.getTime()) && scheduledDateTime > new Date()) {
        isScheduled = true;
      }
    }

    const createPayload = {
      ...data,
      id: `NOTIF-${Date.now()}`,
      status: isScheduled ? 'scheduled' : 'sent',
      sentAt: isScheduled ? null : new Date(),
      createdByAdminId: savedAdminId,
      createdByRole,
      tenantId: reqUser?.tenant_id || '1',
    };

    let notification;
    try {
      notification = await Notification.create(createPayload);
    } catch {
      await this.cronService.ensureAdminColumns().catch(() => {});
      notification = await Notification.create(createPayload);
    }

    if (!isScheduled) {
      this.cronService.dispatchCampaignNotification(notification).catch((err) => {
        this.logger.error('[PortalCrmSupportService] Error dispatching notification:', err);
      });
    }

    return notification;
  }

  async getMarketingNotifications(req) {
    const { Notification } = this.models;
    try {
      const user = this._extractUserObj(req);
      const roles = Array.isArray(user?.roles)
        ? user.roles.map((r) => String(r).toUpperCase())
        : [String(user?.role || '').toUpperCase()];
      const isSuperAdmin = roles.some((r) => ['SUPER_ADMIN', 'SUPERADMIN', 'SUPER_ADMINISTRATOR'].includes(r)) ||
        user?.id === 'SA_001' || user?.sub === 'SA_001' || String(req?.originalUrl || req?.url || '').includes('superadmin');

      let where = {};
      if (isSuperAdmin) {
        where = {
          [Op.or]: [
            { createdByRole: 'SUPER_ADMIN' },
            {
              createdByRole: null,
              createdByAdminId: { [Op.in]: ['SA_001', 'superadmin', user?.id, user?.sub].filter(Boolean) },
            },
          ],
        };
      } else {
        const adminId = String(user?.id || user?.sub || user?.userCode || '');
        const adminKeys = [adminId];
        if (user?.email) adminKeys.push(String(user.email));
        if (user?.userCode) adminKeys.push(String(user.userCode));
        const validAdminKeys = [...new Set(adminKeys.filter(Boolean))];
        if (validAdminKeys.length === 0) return [];
        where = {
          [Op.or]: [{ createdByRole: 'ADMIN' }, { createdByRole: null }],
          createdByAdminId: { [Op.in]: validAdminKeys },
        };
      }

      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      await Notification.deleteAll({ ...where, createdAt: { [Op.lt]: thirtyDaysAgo } }).catch(() => null);

      return Notification.findAll({
        where: { ...where, createdAt: { [Op.gte]: thirtyDaysAgo } },
        order: [['createdAt', 'DESC']],
      });
    } catch (err) {
      this.logger.error('[PortalCrmSupportService] Error fetching marketing notifications:', err);
      return [];
    }
  }

  async getAdminOperationalNotifications(req) {
    const { Station, User, CrmOnboardingRequest, Charger, SupportTicket, EvNotification } = this.models;
    try {
      const scope = await this.authService.getAdminScopeIds(req);
      const isScopedAdmin = scope !== null;
      const assignedStationIds = scope?.stationIds || [];
      const assignedOwnerIds = scope?.ownerIds || [];
      const notifs = [];

      const stationWhere = { status: { [Op.in]: ['Pending', 'Forwarded', 'pending', 'forwarded'] } };
      if (!isScopedAdmin || assignedStationIds.length > 0) {
        if (isScopedAdmin) stationWhere.id = { [Op.in]: assignedStationIds };
        const pendingStations = await Station.findAll({ where: stationWhere, limit: 10 }).catch(() => []);
        pendingStations.forEach((s) => {
          notifs.push({
            id: `STATION-NOTIF-${s.id}`,
            title: 'Station Approval Request',
            message: `Station "${s.name || s.id}" (${s.city || 'N/A'}) is pending approval.`,
            desc: `Station "${s.name || s.id}" (${s.city || 'N/A'}) is pending approval.`,
            type: 'station_approval',
            createdAt: s.createdAt || s.updatedAt || new Date(),
            isRead: false,
            route: '/network/stations',
          });
        });
      }

      const OWNER_ROLES_OP = { [Op.in]: ['STATION_OWNER', 'station_owner', 'Station Owner', 'StationOwner', 'STATIONOWNER'] };
      if (!isScopedAdmin || assignedOwnerIds.length > 0) {
        const ownerWhere = { role: OWNER_ROLES_OP, status: { [Op.in]: ['Pending', 'pending'] } };
        if (isScopedAdmin) ownerWhere.id = { [Op.in]: assignedOwnerIds };
        const pendingOwners = await User.findAll({ where: ownerWhere, limit: 10 }).catch(() => []);
        pendingOwners.forEach((o) => {
          notifs.push({
            id: `OWNER-NOTIF-${o.id}`,
            title: 'New Station Owner Registration',
            message: `Station Owner "${o.name || o.email}" has registered and requires verification.`,
            desc: `Station Owner "${o.name || o.email}" has registered and requires verification.`,
            type: 'owner_registration',
            createdAt: o.createdAt || new Date(),
            isRead: false,
            route: '/network/owners',
          });
        });
      }

      if (!isScopedAdmin) {
        const pendingCrmRequests = await CrmOnboardingRequest.findAll({
          where: { status: { [Op.in]: ['Pending', 'pending'] } },
          order: [['createdAt', 'DESC']],
          limit: 15,
        }).catch(() => []);
        pendingCrmRequests.forEach((r) => {
          const reqName = r.stationName || r.businessName || r.ownerName || r.id;
          notifs.push({
            id: `NOTIF-CRM-${r.id}`,
            title: 'New CRM Onboarding Request',
            message: `CRM onboarding request received for "${reqName}" (${r.city || 'N/A'}). Pending approval.`,
            desc: `CRM onboarding request received for "${reqName}" (${r.city || 'N/A'}). Pending approval.`,
            type: 'crm_onboarding',
            category: 'crm',
            requestId: r.id,
            createdAt: r.createdAt || new Date(),
            isRead: false,
            route: '/admin/crm-requests',
          });
        });
      }

      const chargerFaultStatuses = ['Faulted', 'Offline', 'faulted', 'offline', 'Maintenance', 'maintenance'];
      if (!isScopedAdmin || assignedStationIds.length > 0) {
        const chWhere = { status: { [Op.in]: chargerFaultStatuses } };
        if (isScopedAdmin) chWhere.stationId = { [Op.in]: assignedStationIds };
        const faultedChargers = await Charger.findAll({ where: chWhere, limit: 10 }).catch(() => []);
        faultedChargers.forEach((c) => {
          notifs.push({
            id: `CHG-NOTIF-${c.id}`,
            title: 'Charger Fault Alert',
            message: `Charger ${c.id} on Station ${c.stationName || c.stationId || 'Unknown'} is currently ${c.status}.`,
            desc: `Charger ${c.id} on Station ${c.stationName || c.stationId || 'Unknown'} is currently ${c.status}.`,
            type: 'charger_fault',
            createdAt: c.updatedAt || c.createdAt || new Date(),
            isRead: false,
            route: '/network/chargers',
          });
        });
      }

      const ticketOpenStatuses = ['Open', 'Pending', 'open', 'pending', 'In Progress', 'in_progress'];
      const adminId = scope?.adminId || null;
      const reqUser = this._extractUserObj(req);

      let openTickets = [];
      if (isScopedAdmin) {
        const ticketWhereConditions = [];
        if (assignedOwnerIds.length > 0) ticketWhereConditions.push({ userId: { [Op.in]: assignedOwnerIds } });
        if (assignedStationIds.length > 0) ticketWhereConditions.push({ stationId: { [Op.in]: assignedStationIds } });
        if (adminId) {
          const adminKeys = [adminId];
          if (reqUser?.email && !adminKeys.includes(String(reqUser.email))) adminKeys.push(String(reqUser.email));
          if (reqUser?.userCode && !adminKeys.includes(String(reqUser.userCode))) adminKeys.push(String(reqUser.userCode));
          ticketWhereConditions.push({ assignedTo: { [Op.in]: adminKeys } });
          ticketWhereConditions.push({ assigned: { [Op.in]: adminKeys } });
        }
        if (ticketWhereConditions.length > 0) {
          openTickets = await SupportTicket.findAll({
            where: { status: { [Op.in]: ticketOpenStatuses }, [Op.or]: ticketWhereConditions },
            order: [['createdAt', 'DESC']],
            limit: 20,
          }).catch(() => []);
        }
      } else {
        openTickets = await SupportTicket.findAll({
          where: { status: { [Op.in]: ticketOpenStatuses } },
          order: [['createdAt', 'DESC']],
          limit: 20,
        }).catch(() => []);
      }

      if (openTickets.length > 0) {
        const tUserIds = [...new Set(openTickets.map((t) => t.userId).filter(Boolean))];
        const users = tUserIds.length > 0
          ? await User.findAll({ where: { id: { [Op.in]: tUserIds } }, attributes: ['id', 'name', 'email', 'role', 'avatar', 'photo'] }).catch(() => [])
          : [];
        const userMap = new Map(users.map((u) => [String(u.id), u]));

        openTickets.forEach((t) => {
          const u = userMap.get(String(t.userId));
          const userName = u?.name || u?.email || t.userName || (isScopedAdmin ? 'Station Owner' : 'User');
          const cleanId = String(t.id || '');
          const isSoTicket = cleanId.startsWith('SO-') || cleanId.startsWith('SO-TK-') || String(u?.role || '').toUpperCase().includes('OWNER');
          notifs.push({
            id: `TCK-NOTIF-${t.id}`,
            title: isSoTicket ? 'Station Owner Support Ticket' : 'Support Ticket Alert',
            message: `Ticket #${cleanId} (${userName}): ${t.subject || t.category || t.description || 'Support issue raised'}`,
            desc: `Ticket #${cleanId} (${userName}): ${t.subject || t.category || t.description || 'Support issue raised'}`,
            type: 'support_ticket',
            createdAt: t.createdAt || new Date(),
            isRead: false,
            route: '/tickets',
          });
        });
      }

      const currentUserId = reqUser?.id || reqUser?.sub;
      const userKeys = [
        currentUserId ? String(currentUserId) : null,
        reqUser?.email ? String(reqUser.email) : null,
        reqUser?.sub ? String(reqUser.sub) : null,
      ].filter(Boolean);

      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      if (userKeys.length > 0) {
        await EvNotification.deleteAll({
          userId: { [Op.in]: userKeys },
          createdAt: { [Op.lt]: thirtyDaysAgo },
        }).catch(() => null);

        const userNotifs = await EvNotification.findAll({
          where: { userId: { [Op.in]: userKeys }, createdAt: { [Op.gte]: thirtyDaysAgo } },
          order: [['createdAt', 'DESC']],
          limit: 20,
        }).catch(() => []);
        userNotifs.forEach((n) => {
          notifs.push({
            id: n.id,
            title: n.title || 'Super Admin Announcement',
            message: n.message || '',
            desc: n.message || '',
            type: n.type || 'info',
            category: n.category || 'campaign',
            isCampaign: true,
            createdAt: n.createdAt || new Date(),
            isRead: n.isRead || false,
            route: '/notifications',
          });
        });
      }

      const filteredNotifs = notifs.filter((n) => {
        if (!n.createdAt) return true;
        const t = new Date(n.createdAt).getTime();
        return Number.isNaN(t) || t >= thirtyDaysAgo.getTime();
      });

      filteredNotifs.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      return filteredNotifs;
    } catch (err) {
      this.logger.error('Failed to fetch admin operational notifications:', err);
      return [];
    }
  }

  async createAdminCampaign(req) {
    const { Notification } = this.models;
    const data = req?.body || {};
    const reqUser = this._extractUserObj(req);

    const adminId = String(reqUser?.id || reqUser?.sub || reqUser?.userCode || reqUser?.email || '');
    const roles = Array.isArray(reqUser?.roles)
      ? reqUser.roles.map((r) => String(r).toUpperCase())
      : [String(reqUser?.role || '').toUpperCase()];
    const isSuperAdmin = roles.some((r) => ['SUPER_ADMIN', 'SUPERADMIN', 'SUPER_ADMINISTRATOR'].includes(r)) ||
      adminId === 'SA_001' || adminId === 'superadmin' || String(req?.originalUrl || req?.url || '').includes('superadmin');
    const createdByRole = isSuperAdmin ? 'SUPER_ADMIN' : 'ADMIN';
    const savedAdminId = isSuperAdmin ? (adminId || 'SA_001') : adminId;

    const hasValidScheduleDate = Boolean(data.scheduleDate && String(data.scheduleDate).trim() !== '');
    const hasValidScheduleTime = Boolean(data.scheduleTime && String(data.scheduleTime).trim() !== '');
    const isScheduled = hasValidScheduleDate && hasValidScheduleTime;
    const isDraft = String(data.status || '').toLowerCase() === 'draft';
    const notifStatus = isDraft ? 'Draft' : (isScheduled ? 'Scheduled' : 'Sent');

    const title = data.title || data.content?.title || data.name || data.campaignName || 'Admin Notification Campaign';
    const message = data.message || data.content?.message || data.text || '';
    const channel = data.channel || data.type || 'Push';
    const audience = data.audience || data.audienceFilters?.status || data.audienceFilters?.type || data.targetRole || 'All Users';

    const notif = await Notification.create({
      id: `NOTIF-CMP-${Date.now()}`,
      title,
      message,
      type: channel,
      audience,
      campaignName: data.name || data.campaignName || title,
      status: notifStatus,
      scheduleDate: isScheduled ? data.scheduleDate : null,
      scheduleTime: isScheduled ? data.scheduleTime : null,
      recipients: data.recipients || '~ 9,842',
      cost: data.cost || '₹1,240',
      sentAt: !isScheduled ? new Date() : null,
      createdByAdminId: savedAdminId,
      createdByRole,
      tenantId: reqUser?.tenant_id || '1',
    });

    if (String(notifStatus).toLowerCase() === 'sent') {
      this.cronService.dispatchCampaignNotification(notif).catch((e) => this.logger.error('Error dispatching immediate campaign notification:', e));
    }
    return notif;
  }

  // ---------------------------------------------------------------------------
  // REPORTS & ANALYTICS
  // ---------------------------------------------------------------------------

  _getDateRangeFilter(dateRangeStr) {
    if (!dateRangeStr || dateRangeStr.toLowerCase() === 'all' || dateRangeStr.toLowerCase() === 'all time') {
      return null;
    }
    const lower = dateRangeStr.toLowerCase().trim();
    const now = new Date();
    if (['last 7 days', '7days', '7 days'].includes(lower)) {
      const d = new Date(); d.setDate(d.getDate() - 7); d.setHours(0, 0, 0, 0);
      return { [Op.gte]: d };
    }
    if (['last 30 days', '30days', '30 days'].includes(lower)) {
      const d = new Date(); d.setDate(d.getDate() - 30); d.setHours(0, 0, 0, 0);
      return { [Op.gte]: d };
    }
    if (['last 90 days', '90days', '90 days'].includes(lower)) {
      const d = new Date(); d.setDate(d.getDate() - 90); d.setHours(0, 0, 0, 0);
      return { [Op.gte]: d };
    }
    if (lower === 'this month') return { [Op.gte]: new Date(now.getFullYear(), now.getMonth(), 1) };
    if (lower === 'this year') return { [Op.gte]: new Date(now.getFullYear(), 0, 1) };
    return null;
  }

  async _resolveAllowedStations(req, cityFilter, stationFilter) {
    const { Station } = this.models;
    const scope = await this.authService.getAdminScopeIds(req);
    let allowedIds = scope ? scope.stationIds : null;

    if (stationFilter && !['all stations', 'all'].includes(stationFilter.toLowerCase()) && stationFilter.trim() !== '') {
      if (allowedIds !== null) {
        if (!allowedIds.includes(stationFilter)) return [];
        allowedIds = [stationFilter];
      } else {
        allowedIds = [stationFilter];
      }
    }

    if (cityFilter && !['all cities', 'all'].includes(cityFilter.toLowerCase()) && cityFilter.trim() !== '') {
      const stationsInCity = await Station.findAll({ where: { city: { [Op.iLike]: cityFilter } }, attributes: ['id'] }).catch(() => []);
      const cityStationIds = stationsInCity.map((s) => String(s.id));
      if (allowedIds !== null) return cityStationIds.filter((id) => allowedIds.includes(id));
      return cityStationIds;
    }

    return allowedIds;
  }

  async getRevenueReport(req) {
    const { Booking, Station, User, Charger, Tenant } = this.models;
    const q = req?.query || {};
    const allowedStations = await this._resolveAllowedStations(req, q.city, q.station);
    if (allowedStations !== null && allowedStations.length === 0) {
      return { type: 'revenue', count: 0, data: [], downloadUrl: null };
    }

    const whereClause = {};
    if (allowedStations !== null) whereClause.stationId = { [Op.in]: allowedStations };
    if (q.status && q.status.toLowerCase() !== 'all' && q.status.trim() !== '') {
      const stLower = q.status.toLowerCase().trim();
      if (stLower === 'completed') whereClause.status = { [Op.in]: ['completed', 'Completed', 'finished', 'Finished'] };
      else if (stLower === 'active') whereClause.status = { [Op.in]: ['active', 'charging', 'Active', 'Charging', 'in-progress'] };
      else if (stLower === 'cancelled') whereClause.status = { [Op.in]: ['cancelled', 'Cancelled', 'refunded', 'Refunded'] };
      else whereClause.status = { [Op.iLike]: q.status };
    }
    const dateFilter = this._getDateRangeFilter(q.dateRange);
    if (dateFilter) whereClause.createdAt = dateFilter;

    const isCommissionReport = q.report === 'commission' || (q.title && String(q.title).toLowerCase().includes('commission'));
    if (isCommissionReport) {
      whereClause.financialStatus = { [Op.or]: [{ [Op.ne]: 'NEEDS_REVIEW' }, null] };
    }

    const bookings = await Booking.findAll({ where: whereClause, order: [['createdAt', 'DESC']] }).catch(() => []);
    const stationIds = [...new Set(bookings.map((b) => b.stationId).filter(Boolean))];
    const userIds = [...new Set(bookings.map((b) => b.userId).filter(Boolean))];
    const chargerIds = [...new Set(bookings.map((b) => b.chargerId).filter(Boolean))];

    const [stations, users, chargers, tenantObj] = await Promise.all([
      stationIds.length > 0 ? Station.findAll({ where: { id: { [Op.in]: stationIds } } }).catch(() => []) : [],
      userIds.length > 0 ? User.findAll({ where: { id: { [Op.in]: userIds } } }).catch(() => []) : [],
      chargerIds.length > 0 ? Charger.findAll({ where: { id: { [Op.in]: chargerIds } } }).catch(() => []) : [],
      Tenant.findOne().catch(() => null),
    ]);
    const stationMap = new Map(stations.map((s) => [String(s.id), s]));
    const userMap = new Map(users.map((u) => [String(u.id), u]));
    const chargerMap = new Map(chargers.map((c) => [String(c.id), c]));

    const superAdminRate = tenantObj?.superAdminCommissionRate != null ? Number(tenantObj.superAdminCommissionRate) : 10.0;
    const adminShareRate = (tenantObj?.adminCommissionRate ?? tenantObj?.commissionRate) != null ? Number(tenantObj.adminCommissionRate ?? tenantObj.commissionRate) : 5.0;
    const ownerShareRate = tenantObj?.ownerShareRate != null ? Number(tenantObj.ownerShareRate) : 79.94;
    const gatewayRate = tenantObj?.paymentGatewayRate != null ? Number(tenantObj.paymentGatewayRate) : 2.0;
    const commissionGstRate = tenantObj?.commissionGstRate != null ? Number(tenantObj.commissionGstRate) : 18.0;

    const data = bookings.map((b) => {
      const st = stationMap.get(String(b.stationId));
      const usr = userMap.get(String(b.userId));
      const chg = chargerMap.get(String(b.chargerId));
      const fin = calculateSessionFinancials(b, {
        superAdminRate, adminShareRate, ownerShareRate, gatewayRate, commissionGstRate, stationOverrides: st,
      });

      if (isCommissionReport) {
        return {
          'Date': b.createdAt ? new Date(b.createdAt).toISOString().replace('T', ' ').slice(0, 16) : '',
          'Booking ID': b.bookingCode || b.id,
          'Station Name': st ? st.name : (b.stationId || 'Unknown Station'),
          'City': st ? (st.city || 'N/A') : 'N/A',
          'Charger': chg ? (chg.name || chg.id) : (b.chargerId || 'Standard Connector'),
          'Energy (kWh)': fin.units.toFixed(2),
          'Gross Collection (₹)': parseFloat(fin.grandTotal.toFixed(2)),
          'GST 18% (₹)': parseFloat(fin.gst.toFixed(2)),
          'Owner Share (₹)': parseFloat(fin.ownerCommission.toFixed(2)),
          'Platform Commission (₹)': parseFloat(fin.adminCommission.toFixed(2)),
          'Net Payout (₹)': parseFloat((fin.grandTotal - fin.adminCommission).toFixed(2)),
          'Payment Status': b.paymentStatus || fin.status,
        };
      }

      return {
        'Date': b.createdAt ? new Date(b.createdAt).toISOString().replace('T', ' ').slice(0, 16) : '',
        'Booking ID': b.bookingCode || b.id,
        'Station Name': st ? st.name : (b.stationId || 'Unknown Station'),
        'City': st ? (st.city || 'N/A') : 'N/A',
        'Charger': chg ? (chg.name || chg.id) : (b.chargerId || 'Standard Connector'),
        'Customer Name': usr ? (usr.name || 'EV Driver') : 'EV Driver',
        'Customer Phone': usr ? (usr.phone || 'N/A') : 'N/A',
        'Energy (kWh)': fin.units.toFixed(2),
        'Gross Amount (₹)': parseFloat(fin.grandTotal.toFixed(2)),
        'GST 18% (₹)': parseFloat(fin.gst.toFixed(2)),
        'Govt Energy Cost (₹)': parseFloat((fin.units * fin.govtRate).toFixed(2)),
        'Super Admin Fee (₹)': parseFloat(fin.superAdminCommission.toFixed(2)),
        'Admin Commission (₹)': parseFloat(fin.adminCommission.toFixed(2)),
        'Station Owner Share (₹)': parseFloat(fin.ownerCommission.toFixed(2)),
        'Gateway Fee (₹)': parseFloat(fin.gatewayFee.toFixed(2)),
        'Net Platform Earnings (₹)': parseFloat(fin.superAdminCommission.toFixed(2)),
        'Payment Status': b.paymentStatus || fin.status,
      };
    });

    return { type: 'revenue', count: data.length, data, downloadUrl: null };
  }

  async getChargingReport(req) {
    const { Booking, Station, User, Charger } = this.models;
    const q = req?.query || {};
    const allowedStations = await this._resolveAllowedStations(req, q.city, q.station);
    if (allowedStations !== null && allowedStations.length === 0) {
      return { type: 'charging', count: 0, data: [], downloadUrl: null };
    }

    const isUtilizationReport = q.type === 'utilization' || (q.title && String(q.title).toLowerCase().includes('utilization'));
    const buildStatusWhere = () => {
      if (q.status && q.status.toLowerCase() !== 'all' && q.status.trim() !== '') {
        const stLower = q.status.toLowerCase().trim();
        if (stLower === 'completed') return { [Op.in]: ['completed', 'Completed', 'finished', 'Finished'] };
        if (stLower === 'active') return { [Op.in]: ['active', 'charging', 'Active', 'Charging', 'in-progress'] };
        if (stLower === 'cancelled') return { [Op.in]: ['cancelled', 'Cancelled', 'refunded', 'Refunded'] };
        return { [Op.iLike]: q.status };
      }
      return null;
    };

    if (isUtilizationReport) {
      const chargerWhere = {};
      if (allowedStations !== null) chargerWhere.stationId = { [Op.in]: allowedStations };
      const chargers = await Charger.findAll({ where: chargerWhere }).catch(() => []);
      const stationIds = [...new Set(chargers.map((c) => c.stationId).filter(Boolean))];
      const stations = stationIds.length > 0 ? await Station.findAll({ where: { id: { [Op.in]: stationIds } } }).catch(() => []) : [];
      const stationMap = new Map(stations.map((s) => [String(s.id), s]));

      const bookingWhere = { status: buildStatusWhere() || { [Op.in]: ['charging', 'Completed', 'completed', 'active', 'finished'] } };
      if (allowedStations !== null) bookingWhere.stationId = { [Op.in]: allowedStations };
      const dateFilter = this._getDateRangeFilter(q.dateRange);
      if (dateFilter) bookingWhere.createdAt = dateFilter;

      const bookings = await Booking.findAll({ where: bookingWhere }).catch(() => []);
      const data = chargers.map((ch) => {
        const st = stationMap.get(String(ch.stationId));
        const chBookings = bookings.filter((b) => String(b.chargerId) === String(ch.id));
        const totalEnergy = chBookings.reduce((sum, b) => sum + parseEnergy(b), 0);
        const totalRevenue = chBookings.reduce((sum, b) => sum + Number((b.actualAmount != null ? b.actualAmount : b.amount) || 0), 0);

        return {
          'Station Name': st ? st.name : ch.stationId,
          'City': st ? (st.city || 'N/A') : 'N/A',
          'Charger Name': ch.name || ch.id,
          'Charger Type': ch.type || 'DC Fast',
          'Power Rating (kW)': ch.power || 60,
          'Total Sessions': chBookings.length,
          'Total Energy Delivered (kWh)': Math.round(totalEnergy * 100) / 100,
          'Total Revenue (₹)': Math.round(totalRevenue),
          'Charger Status': ch.status || 'Active',
          'Uptime Rate': `${ch.uptime || 99}%`,
        };
      });
      return { type: 'charging_utilization', count: data.length, data, downloadUrl: null };
    }

    const whereClause = { status: buildStatusWhere() || { [Op.in]: ['charging', 'Completed', 'completed', 'active', 'finished'] } };
    if (allowedStations !== null) whereClause.stationId = { [Op.in]: allowedStations };
    const dateFilter = this._getDateRangeFilter(q.dateRange);
    if (dateFilter) whereClause.createdAt = dateFilter;
    const isCommissionReport = q.report === 'commission' || (q.title && String(q.title).toLowerCase().includes('commission'));
    if (isCommissionReport) whereClause.financialStatus = { [Op.or]: [{ [Op.ne]: 'NEEDS_REVIEW' }, null] };

    const bookings = await Booking.findAll({ where: whereClause, order: [['createdAt', 'DESC']] }).catch(() => []);
    const stationIds = [...new Set(bookings.map((b) => b.stationId).filter(Boolean))];
    const userIds = [...new Set(bookings.map((b) => b.userId).filter(Boolean))];
    const chargerIds = [...new Set(bookings.map((b) => b.chargerId).filter(Boolean))];

    const [stations, users, chargers] = await Promise.all([
      stationIds.length > 0 ? Station.findAll({ where: { id: { [Op.in]: stationIds } } }).catch(() => []) : [],
      userIds.length > 0 ? User.findAll({ where: { id: { [Op.in]: userIds } } }).catch(() => []) : [],
      chargerIds.length > 0 ? Charger.findAll({ where: { id: { [Op.in]: chargerIds } } }).catch(() => []) : [],
    ]);
    const stationMap = new Map(stations.map((s) => [String(s.id), s]));
    const userMap = new Map(users.map((u) => [String(u.id), u]));
    const chargerMap = new Map(chargers.map((c) => [String(c.id), c]));

    const data = bookings.map((b) => {
      const st = stationMap.get(String(b.stationId));
      const usr = userMap.get(String(b.userId));
      const chg = chargerMap.get(String(b.chargerId));
      const cost = Number((b.actualAmount != null ? b.actualAmount : b.amount) || 0);
      const energyVal = Number(b.energy || (cost * 0.1) || 0).toFixed(2);
      let durationMins = 45;
      if (b.startTime && b.endTime) {
        const diffMs = new Date(b.endTime).getTime() - new Date(b.startTime).getTime();
        if (diffMs > 0) durationMins = Math.round(diffMs / (1000 * 60));
      }
      return {
        'Session Date': b.createdAt ? new Date(b.createdAt).toISOString().replace('T', ' ').slice(0, 16) : '',
        'Booking Code': b.bookingCode || b.id,
        'Station Name': st ? st.name : (b.stationId || 'Unknown Station'),
        'City': st ? (st.city || 'N/A') : 'N/A',
        'Charger Name': chg ? (chg.name || chg.id) : (b.chargerId || 'Standard Connector'),
        'Charger Type': chg ? (chg.type || 'DC Fast') : 'DC Fast',
        'Energy Delivered (kWh)': energyVal,
        'Charging Duration (Mins)': durationMins,
        'Tariff (₹/kWh)': b.ratePerKwh || chg?.pricePerUnit || 15,
        'Total Cost (₹)': cost,
        'Customer Name': usr ? (usr.name || 'EV Driver') : 'EV Driver',
        'Session Status': b.status || 'Completed',
      };
    });

    return { type: 'charging_energy', count: data.length, data, downloadUrl: null };
  }

  async getUsersReport(req) {
    const { Booking, User, Station } = this.models;
    const q = req?.query || {};
    const allowedStations = await this._resolveAllowedStations(req, q.city, q.station);
    if (allowedStations !== null && allowedStations.length === 0) {
      return { type: 'users', totalUsers: 0, data: [] };
    }

    const bookingWhere = {};
    if (allowedStations !== null) bookingWhere.stationId = { [Op.in]: allowedStations };
    if (q.status && q.status.toLowerCase() !== 'all' && q.status.trim() !== '') {
      const stLower = q.status.toLowerCase().trim();
      if (stLower === 'completed') bookingWhere.status = { [Op.in]: ['completed', 'Completed', 'finished', 'Finished'] };
      else if (stLower === 'active') bookingWhere.status = { [Op.in]: ['active', 'charging', 'Active', 'Charging', 'in-progress'] };
      else if (stLower === 'cancelled') bookingWhere.status = { [Op.in]: ['cancelled', 'Cancelled', 'refunded', 'Refunded'] };
    }
    const dateFilter = this._getDateRangeFilter(q.dateRange);
    if (dateFilter) bookingWhere.createdAt = dateFilter;

    const bookings = await Booking.findAll({ where: bookingWhere, order: [['createdAt', 'DESC']] }).catch(() => []);
    const uniqueUserIds = [...new Set(bookings.map((b) => b.userId).filter(Boolean))];
    if (uniqueUserIds.length === 0) return { type: 'users', totalUsers: 0, data: [] };

    const userWhere = { id: { [Op.in]: uniqueUserIds } };
    if (q.status && q.status.toLowerCase() === 'active') {
      userWhere.status = { [Op.in]: ['Active', 'active', 'Available', 'available'] };
    }
    const stationIds = [...new Set(bookings.map((b) => b.stationId).filter(Boolean))];
    const [users, stations] = await Promise.all([
      User.findAll({ where: userWhere }).catch(() => []),
      stationIds.length > 0 ? Station.findAll({ where: { id: { [Op.in]: stationIds } } }).catch(() => []) : [],
    ]);
    const stationMap = new Map(stations.map((s) => [String(s.id), s.name || s.id]));

    const isNewUsersReport = q.report === 'new_users' || (q.title && String(q.title).toLowerCase().includes('new user'));
    if (isNewUsersReport) {
      const newUserData = users.map((u) => {
        const uBookings = bookings.filter((b) => String(b.userId) === String(u.id));
        const dates = uBookings.map((b) => (b.createdAt ? new Date(b.createdAt).getTime() : 0)).filter(Boolean).sort((a, b) => a - b);
        const firstBooking = [...uBookings].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())[0];
        const firstDate = dates.length > 0 ? new Date(dates[0]).toISOString().split('T')[0] : (u.createdAt ? new Date(u.createdAt).toISOString().split('T')[0] : 'N/A');
        const firstStation = firstBooking?.stationId ? (stationMap.get(String(firstBooking.stationId)) || firstBooking.stationId) : 'N/A';
        const firstEnergy = firstBooking ? parseEnergy(firstBooking) : 0;
        const firstSpend = firstBooking ? Number((firstBooking.actualAmount != null ? firstBooking.actualAmount : firstBooking.amount) || 0) : 0;
        const totalSpend = uBookings.reduce((sum, b) => sum + Number((b.actualAmount != null ? b.actualAmount : b.amount) || 0), 0);

        return {
          'User ID': u.id,
          'Customer Name': u.name || 'EV Driver',
          'Phone': u.phone || 'N/A',
          'Email': u.email || 'N/A',
          'Onboarding Date': firstDate,
          'First Station Visited': firstStation,
          'First Session Energy (kWh)': Math.round(firstEnergy * 100) / 100,
          'First Session Spend (₹)': Math.round(firstSpend),
          'Total Lifetime Bookings': uBookings.length,
          'Total Spend (₹)': Math.round(totalSpend),
          'Account Status': u.status || 'Active',
        };
      }).sort((a, b) => (b['Onboarding Date'] > a['Onboarding Date'] ? 1 : -1));
      return { type: 'new_users', totalUsers: newUserData.length, data: newUserData };
    }

    const data = users.map((u) => {
      const uBookings = bookings.filter((b) => String(b.userId) === String(u.id));
      const totalEnergy = uBookings.reduce((sum, b) => sum + parseEnergy(b), 0);
      const totalSpend = uBookings.reduce((sum, b) => sum + Number((b.actualAmount != null ? b.actualAmount : b.amount) || 0), 0);
      const dates = uBookings.map((b) => (b.createdAt ? new Date(b.createdAt).getTime() : 0)).filter(Boolean).sort((a, b) => a - b);
      const firstDate = dates.length > 0 ? new Date(dates[0]).toISOString().split('T')[0] : (u.createdAt ? new Date(u.createdAt).toISOString().split('T')[0] : 'N/A');
      const lastDate = dates.length > 0 ? new Date(dates[dates.length - 1]).toISOString().split('T')[0] : 'N/A';

      const stationFreq = {};
      uBookings.forEach((b) => { if (b.stationId) stationFreq[b.stationId] = (stationFreq[b.stationId] || 0) + 1; });
      const favStationId = Object.keys(stationFreq).sort((a, b) => stationFreq[b] - stationFreq[a])[0];
      const favStationName = favStationId ? (stationMap.get(favStationId) || favStationId) : 'N/A';

      return {
        'User ID': u.id,
        'Customer Name': u.name || 'EV Driver',
        'Phone': u.phone || 'N/A',
        'Email': u.email || 'N/A',
        'Total Bookings at Admin Stations': uBookings.length,
        'Total Energy Charged (kWh)': Math.round(totalEnergy * 100) / 100,
        'Total Spend (₹)': Math.round(totalSpend),
        'First Booking Date': firstDate,
        'Recent Booking Date': lastDate,
        'Preferred Station': favStationName,
        'Account Status': u.status || 'Active',
      };
    }).sort((a, b) => b['Total Spend (₹)'] - a['Total Spend (₹)']);

    return { type: 'users', totalUsers: data.length, data };
  }

  async getCitiesReport(req) {
    const { Station, Charger, Booking } = this.models;
    const q = req?.query || {};
    const allowedStations = await this._resolveAllowedStations(req, q.city, q.station);
    if (allowedStations !== null && allowedStations.length === 0) {
      return { type: 'cities', count: 0, data: [], downloadUrl: null };
    }

    const stationWhere = {};
    if (allowedStations !== null) stationWhere.id = { [Op.in]: allowedStations };
    const stations = await Station.findAll({ where: stationWhere }).catch(() => []);
    if (stations.length === 0) return { type: 'cities', count: 0, data: [], downloadUrl: null };

    const validStationIds = stations.map((s) => String(s.id));
    const stationCityMap = new Map(stations.map((s) => [String(s.id), s.city || 'Other']));

    const bookingWhere = { stationId: { [Op.in]: validStationIds } };
    if (q.status && q.status.toLowerCase() !== 'all' && q.status.trim() !== '') {
      const stLower = q.status.toLowerCase().trim();
      if (stLower === 'completed') bookingWhere.status = { [Op.in]: ['completed', 'Completed', 'finished', 'Finished'] };
      else if (stLower === 'active') bookingWhere.status = { [Op.in]: ['active', 'charging', 'Active', 'Charging', 'in-progress'] };
      else if (stLower === 'cancelled') bookingWhere.status = { [Op.in]: ['cancelled', 'Cancelled', 'refunded', 'Refunded'] };
    }
    const dateFilter = this._getDateRangeFilter(q.dateRange);
    if (dateFilter) bookingWhere.createdAt = dateFilter;

    const [chargers, bookings] = await Promise.all([
      Charger.findAll({ where: { stationId: { [Op.in]: validStationIds } } }).catch(() => []),
      Booking.findAll({ where: bookingWhere }).catch(() => []),
    ]);

    const cityMap = {};
    stations.forEach((s) => {
      const city = s.city || 'Other';
      if (!cityMap[city]) cityMap[city] = { stations: new Set(), chargers: 0, sessions: 0, energy: 0, revenue: 0, drivers: new Set() };
      cityMap[city].stations.add(String(s.id));
    });
    chargers.forEach((c) => {
      const city = stationCityMap.get(String(c.stationId)) || 'Other';
      if (cityMap[city]) cityMap[city].chargers++;
    });
    bookings.forEach((b) => {
      const city = stationCityMap.get(String(b.stationId)) || 'Other';
      if (cityMap[city]) {
        cityMap[city].sessions++;
        cityMap[city].energy += Number(b.energy || (((b.actualAmount != null ? b.actualAmount : b.amount) || 0) * 0.1) || 0);
        cityMap[city].revenue += Number((b.actualAmount != null ? b.actualAmount : b.amount) || 0);
        if (b.userId) cityMap[city].drivers.add(String(b.userId));
      }
    });

    const isSessionsReport = q.report === 'sessions' || (q.title && String(q.title).toLowerCase().includes('session'));
    const data = Object.entries(cityMap)
      .map(([cityName, stats]) => {
        const stationCount = stats.stations.size;
        const totalRev = Math.round(stats.revenue);
        return {
          'City': cityName,
          'Admin Stations': stationCount,
          'Admin Chargers': stats.chargers,
          'Total Charging Sessions': stats.sessions,
          'Energy Delivered (kWh)': Math.round(stats.energy * 100) / 100,
          'Total Revenue (₹)': totalRev,
          'Avg Revenue / Station (₹)': stationCount > 0 ? Math.round(totalRev / stationCount) : 0,
          'Active EV Drivers': stats.drivers.size,
        };
      })
      .sort((a, b) => (isSessionsReport
        ? b['Total Charging Sessions'] - a['Total Charging Sessions'] || b['Admin Stations'] - a['Admin Stations']
        : b['Total Revenue (₹)'] - a['Total Revenue (₹)']));

    return { type: 'cities', count: data.length, data, downloadUrl: null };
  }

  async getUserAnalyticsReport(req) {
    const { Booking, User } = this.models;
    const q = req?.query || {};
    const allowedStations = await this._resolveAllowedStations(req, q.city, q.station);
    if (allowedStations !== null && allowedStations.length === 0) {
      return { type: 'user-analytics', count: 0, data: [], downloadUrl: null };
    }

    const bookingWhere = {};
    if (allowedStations !== null) bookingWhere.stationId = { [Op.in]: allowedStations };
    if (q.status && q.status.toLowerCase() !== 'all' && q.status.trim() !== '') {
      const stLower = q.status.toLowerCase().trim();
      if (stLower === 'completed') bookingWhere.status = { [Op.in]: ['completed', 'Completed', 'finished', 'Finished'] };
      else if (stLower === 'active') bookingWhere.status = { [Op.in]: ['active', 'charging', 'Active', 'Charging', 'in-progress'] };
      else if (stLower === 'cancelled') bookingWhere.status = { [Op.in]: ['cancelled', 'Cancelled', 'refunded', 'Refunded'] };
    }

    const allBookings = await Booking.findAll({ where: bookingWhere, order: [['createdAt', 'DESC']] }).catch(() => []);
    if (allBookings.length === 0) return { type: 'user-analytics', count: 0, data: [], downloadUrl: null };

    const now = new Date();
    let periodDays = 30;
    if (q.dateRange && (q.dateRange.toLowerCase().includes('7') || q.dateRange === '7days')) periodDays = 7;
    if (q.dateRange && (q.dateRange.toLowerCase().includes('90') || q.dateRange === '90days')) periodDays = 90;

    const currentPeriodStart = new Date(now.getTime() - periodDays * 24 * 60 * 60 * 1000);
    const prevPeriodStart = new Date(now.getTime() - periodDays * 2 * 24 * 60 * 60 * 1000);

    const userIds = [...new Set(allBookings.map((b) => b.userId).filter(Boolean))];
    const users = userIds.length > 0 ? await User.findAll({ where: { id: { [Op.in]: userIds } } }).catch(() => []) : [];
    const userMap = new Map(users.map((u) => [String(u.id), u]));

    const isSessionsReport = q.report === 'sessions' || (q.title && String(q.title).toLowerCase().includes('sessions'));
    const data = userIds.map((uid) => {
      const u = userMap.get(uid);
      const userBookings = allBookings.filter((b) => String(b.userId) === uid);
      const currentBookings = userBookings.filter((b) => b.createdAt && new Date(b.createdAt) >= currentPeriodStart);
      const prevBookings = userBookings.filter((b) => b.createdAt && new Date(b.createdAt) >= prevPeriodStart && new Date(b.createdAt) < currentPeriodStart);

      const totalEnergy = userBookings.reduce((sum, b) => sum + parseEnergy(b), 0);
      const totalSpend = userBookings.reduce((sum, b) => sum + Number((b.actualAmount != null ? b.actualAmount : b.amount) || 0), 0);
      const periodSpend = currentBookings.reduce((sum, b) => sum + Number((b.actualAmount != null ? b.actualAmount : b.amount) || 0), 0);

      const dates = userBookings.map((b) => (b.createdAt ? new Date(b.createdAt).getTime() : 0)).filter(Boolean).sort((a, b) => a - b);
      const firstDate = dates.length > 0 ? new Date(dates[0]).toISOString().split('T')[0] : 'N/A';
      const lastDate = dates.length > 0 ? new Date(dates[dates.length - 1]).toISOString().split('T')[0] : 'N/A';

      let growthStatus = 'Retained (Active)';
      let segment = 'Regular Driver';
      const isFirstInPeriod = dates.length > 0 && new Date(dates[0]) >= currentPeriodStart;
      if (isFirstInPeriod) { growthStatus = 'New User (+ Growth)'; segment = 'New Driver'; }
      else if (currentBookings.length === 0 && prevBookings.length > 0) { growthStatus = 'Inactive (Loss / Churn Risk)'; segment = 'At Risk Driver'; }
      else if (currentBookings.length > 4) { growthStatus = 'High Growth (+ Loyalty)'; segment = 'VIP / Frequent Driver'; }
      else if (currentBookings.length > 0) { growthStatus = 'Active (+ Retained)'; segment = 'Regular Driver'; }
      else { growthStatus = 'Dormant (- Loss)'; segment = 'Dormant Driver'; }

      return {
        'User ID': uid,
        'Driver Name': u ? (u.name || 'EV Driver') : 'EV Driver',
        'Phone': u ? (u.phone || 'N/A') : 'N/A',
        'Email': u ? (u.email || 'N/A') : 'N/A',
        'Driver Segment': segment,
        'Growth / Retention Status': growthStatus,
        'Period Sessions': currentBookings.length,
        'Lifetime Sessions at Admin Stations': userBookings.length,
        'Period Spend (₹)': Math.round(periodSpend),
        'Lifetime Spend (₹)': Math.round(totalSpend),
        'Total Energy (kWh)': Math.round(totalEnergy * 100) / 100,
        'First Session Date': firstDate,
        'Last Session Date': lastDate,
      };
    }).sort((a, b) => (isSessionsReport
      ? b['Lifetime Sessions at Admin Stations'] - a['Lifetime Sessions at Admin Stations'] || b['Period Spend (₹)'] - a['Period Spend (₹)']
      : b['Period Spend (₹)'] - a['Period Spend (₹)'] || b['Lifetime Spend (₹)'] - a['Lifetime Spend (₹)']));

    return { type: 'user-analytics', count: data.length, data, downloadUrl: null };
  }

  async getUserAnalytics() {
    const { User, Booking } = this.models;
    const [users, bookings] = await Promise.all([
      User.findAll({ where: { role: { [Op.in]: ['ADMIN', 'EV_USER', 'TECHNICIAN'] } } }),
      Booking.findAll(),
    ]);

    const totalUsers = users.length;
    const totalSessions = bookings.length;
    const avgSessionsPerUser = totalUsers > 0 ? (totalSessions / totalUsers).toFixed(1) : '0';

    let totalEnergy = 0;
    let totalRevenue = 0;
    let promoterCount = 0;
    let detractorCount = 0;
    let totalRatings = 0;

    const userBookingCounts = {};
    users.forEach((u) => { userBookingCounts[u.id] = 0; });

    bookings.forEach((b) => {
      totalEnergy += (b.energy || 0);
      totalRevenue += ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0);
      if (b.userId && userBookingCounts[b.userId] !== undefined) userBookingCounts[b.userId]++;
      if (b.rating) {
        totalRatings++;
        if (b.rating === 5) promoterCount++;
        else if (b.rating <= 3) detractorCount++;
      }
    });

    const avgChargePerSession = totalSessions > 0 ? (totalEnergy / totalSessions).toFixed(1) : '0';
    const ltv12m = totalUsers > 0 ? Math.round(totalRevenue / totalUsers) : 0;
    const nps = totalRatings > 0 ? Math.round(((promoterCount / totalRatings) - (detractorCount / totalRatings)) * 100) : 58;

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const userGrowthMap = {};
    monthNames.forEach((m) => { userGrowthMap[m] = 0; });
    users.forEach((u) => {
      const d = new Date(u.createdAt || new Date());
      userGrowthMap[monthNames[d.getMonth()]]++;
    });

    let cumulativeUsers = 0;
    const currentMonthIdx = new Date().getMonth();
    const elapsedMonths = monthNames.slice(0, currentMonthIdx + 1);
    const userGrowth = elapsedMonths.map((month) => {
      cumulativeUsers += userGrowthMap[month];
      return { month, users: cumulativeUsers };
    });

    const freqCount = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0, '6+': 0 };
    Object.values(userBookingCounts).forEach((count) => {
      if (count === 1) freqCount['1']++;
      else if (count === 2) freqCount['2']++;
      else if (count === 3) freqCount['3']++;
      else if (count === 4) freqCount['4']++;
      else if (count === 5) freqCount['5']++;
      else if (count >= 6) freqCount['6+']++;
    });

    const sessionFrequency = Object.entries(freqCount).map(([frequency, count]) => ({ frequency, count }));
    const cohortMap = {};
    monthNames.forEach((m) => { cohortMap[m] = { total: 0, activeByMonth: [0, 0, 0, 0, 0, 0] }; });

    users.forEach((u) => {
      const joinDate = new Date(u.createdAt || new Date());
      const joinMonthIdx = joinDate.getMonth();
      const cohortMonth = monthNames[joinMonthIdx];
      cohortMap[cohortMonth].total++;
      const uBookings = bookings.filter((b) => b.userId === u.id);
      const activeMonths = new Set();
      uBookings.forEach((b) => {
        const bDate = new Date(b.createdAt || b.startTime || new Date());
        const monthDiff = (bDate.getFullYear() - joinDate.getFullYear()) * 12 + (bDate.getMonth() - joinMonthIdx);
        if (monthDiff >= 0 && monthDiff <= 5) activeMonths.add(monthDiff);
      });
      activeMonths.forEach((mDiff) => { cohortMap[cohortMonth].activeByMonth[mDiff]++; });
    });

    const cohortRetention = elapsedMonths.slice(0, 6).map((month) => {
      const c = cohortMap[month];
      const getPct = (mIdx) => (c.total > 0 ? `${Math.round((c.activeByMonth[mIdx] / c.total) * 100)}%` : '0%');
      return { cohort: month, m0: getPct(0), m1: getPct(1), m2: getPct(2), m3: getPct(3), m4: getPct(4), m5: getPct(5) };
    });

    return {
      overview: {
        avgSessionsPerUser: Number(avgSessionsPerUser),
        avgChargePerSession: Number(avgChargePerSession),
        ltv12m,
        nps,
      },
      userGrowth,
      sessionFrequency,
      cohortRetention,
    };
  }

  async getSuperAdminChargingReport() {
    const { Booking } = this.models;
    const bookings = await Booking.findAll();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const energyMap = {};
    months.forEach((m) => { energyMap[m] = 0; });

    let totalEnergy = 0;
    let totalDurationMinutes = 0;
    let validDurationCount = 0;
    const hourCounts = {};
    for (let h = 0; h < 24; h++) hourCounts[h] = 0;

    const utilizationSlots = [
      { time: '00-04', count: 0 },
      { time: '04-08', count: 0 },
      { time: '08-12', count: 0 },
      { time: '12-16', count: 0 },
      { time: '16-20', count: 0 },
      { time: '20-24', count: 0 },
    ];

    bookings.forEach((b) => {
      const kWh = Number(b.totalKwh) || Number(b.energy) || 0;
      totalEnergy += kWh;
      const date = new Date(b.createdAt);
      const monthLabel = months[date.getMonth()];
      if (energyMap[monthLabel] !== undefined) energyMap[monthLabel] += kWh;
      const hour = date.getHours();
      hourCounts[hour] = (hourCounts[hour] || 0) + 1;
      if (hour >= 0 && hour < 4) utilizationSlots[0].count++;
      else if (hour >= 4 && hour < 8) utilizationSlots[1].count++;
      else if (hour >= 8 && hour < 12) utilizationSlots[2].count++;
      else if (hour >= 12 && hour < 16) utilizationSlots[3].count++;
      else if (hour >= 16 && hour < 20) utilizationSlots[4].count++;
      else if (hour >= 20 && hour < 24) utilizationSlots[5].count++;

      if (b.startTime && b.endTime) {
        const diffMin = Math.floor((new Date(b.endTime).getTime() - new Date(b.startTime).getTime()) / (1000 * 60));
        if (diffMin > 0) {
          totalDurationMinutes += diffMin;
          validDurationCount++;
        }
      }
    });

    const energyData = months.map((m) => ({ name: m, value: Math.round(energyMap[m]) }));
    const totalSlotBookings = utilizationSlots.reduce((acc, s) => acc + s.count, 0) || 1;
    const utilizationData = utilizationSlots.map((s) => ({ time: s.time, value: Math.round((s.count / totalSlotBookings) * 100) }));

    let peakHour = 18;
    let maxCount = 0;
    for (let h = 0; h < 24; h++) {
      if (hourCounts[h] > maxCount) {
        maxCount = hourCounts[h];
        peakHour = h;
      }
    }
    const endPeakHour = (peakHour + 2) % 24;
    const peakWindow = `${String(peakHour).padStart(2, '0')}:00–${String(endPeakHour).padStart(2, '0')}:00`;
    const totalSessions = bookings.length;
    const avgSessionKwh = totalSessions > 0 ? (totalEnergy / totalSessions).toFixed(1) : '0';
    const avgDurationMin = validDurationCount > 0 ? Math.round(totalDurationMinutes / validDurationCount) : '35';

    return {
      type: 'charging_report',
      energy: energyData,
      utilization: utilizationData,
      kpis: {
        energyDelivered: totalEnergy > 0 ? `${(totalEnergy / 1000).toFixed(1)} MWh` : '0 MWh',
        avgSession: `${avgSessionKwh} kWh`,
        avgDuration: `${avgDurationMin} min`,
        peakWindow,
      },
      data: bookings,
    };
  }

  async getSuperAdminRevenueReport() {
    const { Settlement } = this.models;
    const settlements = await Settlement.findAll();
    return { type: 'revenue_report', data: settlements, downloadUrl: null };
  }

  async getSuperAdminUserReport(req) {
    const { User } = this.models;
    const [users, analytics] = await Promise.all([
      User.findAll({ where: { role: { [Op.in]: ['ADMIN', 'EV_USER', 'TECHNICIAN'] } } }),
      this.getUserAnalytics(req),
    ]);
    return { type: 'users_report', totalUsers: users.length, ...analytics, data: users };
  }

  async getCitiesAnalytics() {
    const { Station, User, Booking } = this.models;
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const [stations, users, bookings] = await Promise.all([
      Station.findAll(),
      User.findAll({ where: { createdAt: { [Op.gte]: startOfMonth } } }),
      Booking.findAll({ where: { createdAt: { [Op.gte]: startOfMonth } } }),
    ]);

    const cityMap = {};
    stations.forEach((s) => {
      const city = s.city || 'Unknown';
      if (!cityMap[city]) cityMap[city] = { users: 0, stations: 0, sessions: 0, revenue: 0, lat: s.lat || 0, lng: s.lng || 0 };
      if (s.createdAt && new Date(s.createdAt) >= startOfMonth) cityMap[city].stations++;
      if (s.lat && s.lng) { cityMap[city].lat = s.lat; cityMap[city].lng = s.lng; }
    });
    users.forEach((u) => {
      const city = u.city || 'Unknown';
      if (!cityMap[city]) cityMap[city] = { users: 0, stations: 0, sessions: 0, revenue: 0, lat: 20.5937, lng: 78.9629 };
      cityMap[city].users++;
    });

    const stationCityMap = {};
    stations.forEach((s) => { stationCityMap[s.id] = s.city || 'Unknown'; });
    bookings.forEach((b) => {
      const city = stationCityMap[b.stationId] || 'Unknown';
      if (!cityMap[city]) cityMap[city] = { users: 0, stations: 0, sessions: 0, revenue: 0, lat: 20.5937, lng: 78.9629 };
      cityMap[city].sessions++;
      cityMap[city].revenue += ((b.actualAmount != null ? Number(b.actualAmount) : Number(b.amount)) || 0);
    });

    return Object.keys(cityMap)
      .map((city) => ({ city, ...cityMap[city] }))
      .sort((a, b) => b.revenue - a.revenue);
  }

  async getHelpData() {
    return { faqs: [{ q: 'How to add station?', a: 'Go to stations -> Add' }] };
  }

  // ---------------------------------------------------------------------------
  // SETTINGS, PROFILE & DEVICES
  // ---------------------------------------------------------------------------

  async getAdminProfile(req) {
    const { User } = this.models;
    const reqUser = this._extractUserObj(req);
    const userId = reqUser?.id;
    let user = userId ? await User.findByPk(userId).catch(() => null) : null;
    if (!user) user = await User.findOne({ where: { role: { [Op.iLike]: '%admin%' } } }).catch(() => null);
    if (!user) user = await User.findOne().catch(() => null);

    if (!user) {
      return {
        id: userId || 'admin-1',
        name: 'Super Admin',
        email: 'admin@evcharger.com',
        role: 'Super Admin',
        phone: '+91 9876543210',
        avatar: null,
        joinedOn: '2023-10-15T00:00:00.000Z',
        lastLogin: new Date().toISOString(),
        activeSessions: [
          {
            id: 'current-session',
            device: 'Web Browser (Chrome / Windows)',
            location: 'India',
            ip: '127.0.0.1',
            status: 'Active',
            isCurrent: true,
            date: new Date().toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' }),
            time: new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }),
          },
        ],
      };
    }

    let activeSessions = [];
    let lastLogin = user.lastLogin;
    const joinedOnDate = user.createdAt || user.updatedAt || new Date('2023-10-15T00:00:00.000Z').toISOString();

    try {
      const loginSessionsRaw = await queryAll(
        `SELECT "id", "device", "location", "ipAddress" as "ip", "loginAt" as "date"
         FROM "LoginSessions" WHERE "userId" = $1 ORDER BY "loginAt" DESC LIMIT 5`,
        [user.id],
      ).catch(() => []);

      activeSessions = loginSessionsRaw.map((s, idx) => ({
        id: s.id || String(idx + 1),
        device: s.device || 'Web Browser',
        location: s.location || 'Unknown Location',
        ip: s.ip || 'Unknown IP',
        status: 'Active',
        isCurrent: idx === 0,
        date: s.date ? new Date(s.date).toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' }) : '',
        time: s.date ? new Date(s.date).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }) : '',
      }));

      if (activeSessions.length === 0) {
        activeSessions.push({
          id: 'current-session-fallback',
          device: 'Web Browser',
          location: 'Network Gateway',
          ip: 'Current IP',
          status: 'Active',
          isCurrent: true,
          date: new Date().toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' }),
          time: new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }),
        });
      }
      if (!lastLogin) lastLogin = new Date().toISOString();
    } catch (e) {
      this.logger.error('Failed to fetch login sessions', e);
    }

    let assignedOwners = [];
    let assignedStations = [];
    const scope = await this.authService.getAdminScopeIds(req).catch(() => null);
    if (scope) {
      assignedOwners = scope.ownerIds || [];
      assignedStations = scope.stationIds || [];
    }

    return {
      profile: {
        id: user.id,
        name: user.name || '',
        email: user.email || '',
        phone: user.mobile || user.phone || '',
        altPhone: user.altPhone || '',
        designation: user.designation || user.role || 'Super Admin',
        is2FAEnabled: user.is2FAEnabled || false,
        role: user.role,
        avatar: user.avatar ? this._getFullUrl(req, user.avatar) : '',
        city: user.city || '',
        address: user.address || '',
        sessionTimeout: user.sessionTimeout ?? 1440,
        loginAlerts: user.loginAlerts ?? true,
        createdAt: joinedOnDate,
        joinedOn: joinedOnDate,
        lastLogin,
        activeSessions,
        assignedOwners,
        assignedStations,
        passwordUpdatedAt: user.passwordUpdatedAt || null,
      },
    };
  }

  async getSuperAdminProfile(req) {
    const { User } = this.models;
    const reqUser = this._extractUserObj(req);
    const userId = reqUser?.id || reqUser?.sub;
    const userEmail = reqUser?.email;

    let user = userId ? await User.findByPk(userId).catch(() => null) : null;
    if (!user && userEmail) user = await User.findOne({ where: { email: userEmail } }).catch(() => null);
    if (!user && userId) user = await User.findOne({ where: { [Op.or]: [{ id: userId }, { email: userId }] } }).catch(() => null);
    if (!user) user = await User.findOne({ where: { role: { [Op.iLike]: '%SUPER_ADMIN%' } } }).catch(() => null);
    if (!user) user = await User.findOne({ where: { role: { [Op.iLike]: '%ADMIN%' } } }).catch(() => null);

    return {
      profile: {
        id: user?.id || userId || 'SA_001',
        name: user?.name || reqUser?.preferred_username || reqUser?.name || 'Super Admin',
        email: user?.email || userEmail || getBrandConfig().demoSuperAdminEmail,
        phone: user?.mobile || user?.phone || '',
        city: user?.city || 'Jaipur',
        address: user?.address || '',
        createdAt: user?.createdAt || new Date(),
        updatedAt: user?.updatedAt || new Date(),
        lastLogin: user?.updatedAt || new Date(),
        sessionTimeout: user?.sessionTimeout || '30',
        altPhone: user?.altPhone || '',
        designation: user?.designation || user?.role || 'Super Admin',
        is2FAEnabled: user?.is2FAEnabled || false,
        loginAlerts: user?.loginAlerts || false,
        role: user?.role || 'SUPER_ADMIN',
        avatar: user?.avatar ? this._getFullUrl(req, user.avatar) : '',
        passwordUpdatedAt: user?.passwordUpdatedAt || null,
      },
    };
  }

  async getDevices(req) {
    const userId = this._extractUserObj(req)?.id;
    if (!userId) throw createHttpError('Unauthorized', 401);

    try {
      const loginSessionsRaw = await queryAll(
        `SELECT "id", "device", "location", "ipAddress" as "ip", "loginAt" as "date"
         FROM "LoginSessions" WHERE "userId" = $1 ORDER BY "loginAt" DESC LIMIT 15`,
        [userId],
      );

      return loginSessionsRaw.map((s, idx) => {
        const deviceLower = String(s.device || '').toLowerCase();
        let type = 'Desktop';
        if (deviceLower.includes('mobile') || deviceLower.includes('iphone') || deviceLower.includes('android')) type = 'Mobile';
        else if (deviceLower.includes('mac') || deviceLower.includes('windows') || deviceLower.includes('linux')) type = 'Laptop';

        return {
          id: s.id,
          name: s.device || 'Web Browser',
          type,
          location: s.location || 'Unknown Location',
          ip: s.ip || 'Unknown IP',
          lastActive: s.date
            ? new Date(s.date).toLocaleString('en-US', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
            : 'Unknown',
          isCurrent: idx === 0,
          status: 'Active',
        };
      });
    } catch (e) {
      this.logger.error(`Failed to fetch devices: ${e.message}`);
      return [];
    }
  }

  async deleteDevice(req) {
    const userId = this._extractUserObj(req)?.id;
    if (!userId) throw createHttpError('Unauthorized', 401);
    const { deviceId } = req?.params || {};
    await query('DELETE FROM "LoginSessions" WHERE "id" = $1 AND "userId" = $2', [deviceId, userId]);
    return { success: true, message: 'Device revoked successfully' };
  }

  async updateAdminProfile(req) {
    const { User } = this.models;
    const reqUser = this._extractUserObj(req);
    const userId = reqUser?.id;
    if (!userId) throw createHttpError('Unauthorized', 401);

    const user = await User.findByPk(userId);
    if (!user) throw createHttpError('User not found', 404);

    const body = req?.body || {};
    const data = body.profile || body.data || body;
    const oldEmail = user.email;
    const old2FAEnabled = user.is2FAEnabled;

    const patch = {};
    if (data.name !== undefined) patch.name = data.name;
    if (data.fullName !== undefined) patch.name = data.fullName;
    if (data.email !== undefined) patch.email = data.email;
    if (data.phone !== undefined) { patch.mobile = data.phone; patch.phone = data.phone; }
    if (data.mobile !== undefined) patch.mobile = data.mobile;
    if (data.altPhone !== undefined) patch.altPhone = data.altPhone;
    if (data.designation !== undefined) patch.designation = data.designation;
    if (data.is2FAEnabled !== undefined) patch.is2FAEnabled = data.is2FAEnabled;
    if (data.city !== undefined) patch.city = data.city;
    if (data.address !== undefined) patch.address = data.address;
    if (data.loginAlerts !== undefined) patch.loginAlerts = data.loginAlerts;
    if (data.sessionTimeout !== undefined) patch.sessionTimeout = parseInt(data.sessionTimeout, 10) || data.sessionTimeout;

    const avatar = data.img ?? data.avtar ?? data.avatar ?? data.image ?? data.profileImage ?? data.profile_image ?? data.profilePic ?? data.photo;
    if (avatar !== undefined) patch.avatar = avatar;

    if (process.env.READ_ONLY_DB !== 'true') {
      if (data.loginAlerts !== undefined) {
        await query('ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "loginAlerts" BOOLEAN DEFAULT true').catch(() => {});
      }
      if (data.sessionTimeout !== undefined) {
        await query('ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "sessionTimeout" INTEGER DEFAULT 1440').catch(() => {});
      }
    }

    if (Object.keys(patch).length > 0) {
      await User.updateByPk(userId, patch);
    }

    let activityType = 'Profile Updates';
    let activityLabel = 'Profile Updated';
    let details = 'Account information updated';
    let icon = 'Pencil';
    let iconColor = 'bg-blue-50 text-blue-600';
    if (data.is2FAEnabled !== undefined && data.is2FAEnabled !== old2FAEnabled) {
      activityType = '2FA Settings';
      activityLabel = `2FA ${data.is2FAEnabled ? 'Enabled' : 'Disabled'}`;
      details = `Two-factor authentication ${data.is2FAEnabled ? 'enabled' : 'disabled'}`;
      icon = 'ShieldCheck';
      iconColor = 'bg-emerald-50 text-[#1da039]';
    } else if (data.email && data.email !== oldEmail) {
      activityType = 'Email Change';
      activityLabel = 'Email Changed';
      details = 'Email address updated';
      icon = 'Mail';
      iconColor = 'bg-blue-50 text-blue-600';
    }

    await this.portalAuth.recordActivityLog({
      type: activityType,
      activity: activityLabel,
      details,
      action: activityType,
      description: details,
      module: 'PROFILE',
      userId,
      userEmail: user.email,
      ipAddress: req?.ip,
      icon,
      iconColor,
    }).catch(() => {});

    return { message: 'Profile updated successfully', profile: data };
  }

  async changeAdminPassword(req) {
    const { User } = this.models;
    const { oldPassword, newPassword, currentPassword } = req?.body || {};
    const currentPass = oldPassword || currentPassword;

    if (!newPassword) throw createHttpError('newPassword is required', 400);

    const reqUser = this._extractUserObj(req);
    const userId = reqUser?.id;
    if (!userId) throw createHttpError('Unauthorized', 401);

    const user = await User.findByPk(userId);
    if (!user) throw createHttpError('User not found', 404);

    const isBypass = !currentPass || String(currentPass).includes('•••') || String(currentPass).includes('●●●') || currentPass === 'CURRENT_PASSWORD_AUTOFILL';
    if (!isBypass) {
      const hashedOld = crypto.createHash('sha256').update(String(currentPass)).digest('hex');
      const storedPassword = String(user.password || '');
      const validBcrypt = storedPassword.startsWith('$2') ? await bcrypt.compare(String(currentPass), storedPassword) : false;
      if (!validBcrypt && storedPassword !== currentPass && storedPassword !== hashedOld) {
        throw createHttpError('Current password is incorrect', 400);
      }
    }

    const hashedNew = crypto.createHash('sha256').update(String(newPassword)).digest('hex');
    await User.updateByPk(userId, { password: hashedNew, passwordUpdatedAt: new Date() });

    await this.portalAuth.recordActivityLog({
      action: 'Password Change',
      description: 'Password updated successfully',
      module: 'AUTH',
      userId,
      userEmail: user.email,
      ipAddress: req?.ip,
    }).catch(() => {});

    const recipientEmail = user.email || user.userName;
    if (recipientEmail && String(recipientEmail).includes('@')) {
      this.sendPasswordUpdateEmailFn(String(recipientEmail), user.name || user.fullName).catch((err) => {
        this.logger.error('Failed to send admin password update email notification:', err);
      });
    }

    return { message: 'Password updated successfully' };
  }

  // ---------------------------------------------------------------------------
  // WEBSITE, QUERIES, PARTNER REQUESTS & BLOGS
  // ---------------------------------------------------------------------------

  async getWebsiteQueries() {
    const { WebsiteQuery } = this.models;
    return WebsiteQuery.findAll({ order: [['createdAt', 'DESC']] });
  }

  async resolveWebsiteQuery(req) {
    const { WebsiteQuery } = this.models;
    const id = req?.params?.id;
    const existing = await WebsiteQuery.findByPk(id);
    if (!existing) throw createHttpError('Query not found', 404);
    return WebsiteQuery.updateByPk(id, { status: 'resolved' });
  }

  async deleteWebsiteQuery(req) {
    const { WebsiteQuery } = this.models;
    const id = req?.params?.id;
    const existing = await WebsiteQuery.findByPk(id);
    if (!existing) throw createHttpError('Query not found', 404);
    await WebsiteQuery.deleteAll({ id });
    return { success: true, message: 'Query deleted successfully' };
  }

  async getPublicContactInfo() {
    const { WebsiteContactInfo } = this.models;
    let info = await WebsiteContactInfo.findByPk('1');
    if (!info) {
      info = await WebsiteContactInfo.create({
        id: '1',
        phone: '+1 234 567 8900',
        email: 'support@evcharger.com',
        location: '123 EV Street, Green City, Earth',
      });
    }
    return info;
  }

  async updateWebsiteContactInfo(req) {
    const { WebsiteContactInfo } = this.models;
    const rawBody = req?.body || {};
    const body = {};
    for (const k of ['phone', 'email', 'location', 'termsConditions', 'privacyPolicy', 'refundPolicy']) {
      if (rawBody[k] !== undefined) body[k] = rawBody[k];
    }
    const existing = await WebsiteContactInfo.findByPk('1');
    if (!existing) {
      return WebsiteContactInfo.create({ id: '1', ...body });
    }
    if (Object.keys(body).length === 0) return existing;
    return WebsiteContactInfo.updateByPk('1', body);
  }

  async createPublicQuery(req) {
    const { WebsiteQuery } = this.models;
    if (process.env.READ_ONLY_DB !== 'true') {
      await query('ALTER TABLE "WebsiteQueries" ADD COLUMN IF NOT EXISTS "phone" VARCHAR(255)').catch(() => {});
    }
    const { name, email, phone, contactNumber, subject, message } = req?.body || {};
    if (!name || !email || !subject || !message) {
      throw createHttpError('Missing required fields: name, email, subject, message', 400);
    }
    const userPhone = String(phone || contactNumber || '').trim();
    const record = await WebsiteQuery.create({ id: crypto.randomUUID(), name, email, phone: userPhone, subject, message });

    const safeName = escapeHtml(name || '');
    const safeEmail = escapeHtml(email || '');
    const safePhone = escapeHtml(userPhone);
    const safeSubject = escapeHtml(subject || '');
    const safeMessage = escapeHtml(message || '');

    const adminEmailHtml = `
      <div style="font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 550px; margin: 30px auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background-color: #ffffff;">
        <div style="background-color: #ffffff; padding: 30px 20px; text-align: center; border-bottom: 3px solid #f1f5f9;">
          <p style="color: #64748b; margin: 15px 0 0 0; font-size: 11px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase;">${escapeHtml(getBrandConfig().legalName)} &middot; Admin Notification Portal</p>
        </div>
        <div style="padding: 40px 30px; color: #1e293b; line-height: 1.7; font-size: 15px;">
          <h2 style="color: #1c3d13; margin-top: 0; font-size: 20px; font-weight: 700; border-bottom: 2px solid #f1f5f9; padding-bottom: 15px;">New Website Query</h2>
          <table style="width: 100%; border-collapse: collapse; margin: 25px 0; font-size: 14px;">
            <tr style="background-color: #f8fafc;"><td style="padding: 12px 15px; font-weight: 700; color: #1c3d13; border: 1px solid #e2e8f0;">Name</td><td style="padding: 12px 15px; color: #334155; border: 1px solid #e2e8f0;">${safeName}</td></tr>
            <tr><td style="padding: 12px 15px; font-weight: 700; color: #1c3d13; border: 1px solid #e2e8f0;">Email</td><td style="padding: 12px 15px; border: 1px solid #e2e8f0;">${safeEmail}</td></tr>
            <tr style="background-color: #f8fafc;"><td style="padding: 12px 15px; font-weight: 700; color: #1c3d13; border: 1px solid #e2e8f0;">Contact Number</td><td style="padding: 12px 15px; color: #334155; border: 1px solid #e2e8f0;">${safePhone || 'Not provided'}</td></tr>
            <tr><td style="padding: 12px 15px; font-weight: 700; color: #1c3d13; border: 1px solid #e2e8f0;">Subject</td><td style="padding: 12px 15px; color: #334155; border: 1px solid #e2e8f0;">${safeSubject}</td></tr>
          </table>
          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #1c3d13; padding: 20px; margin-top: 25px; border-radius: 8px;">
            <p style="margin: 0 0 12px 0; font-weight: 700; color: #1c3d13; font-size: 14px;">Message Details</p>
            <p style="margin: 0; color: #334155; white-space: pre-wrap;">${safeMessage}</p>
          </div>
        </div>
      </div>
    `;

    const userEmailHtml = `
      <div style="font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 550px; margin: 30px auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background-color: #ffffff;">
        <div style="padding: 40px 30px; color: #1e293b; line-height: 1.7; font-size: 15px;">
          <h2 style="color: #1c3d13; margin-top: 0; font-size: 20px; font-weight: 700;">Query Received Successfully</h2>
          <p>Dear <strong>${safeName}</strong>,</p>
          <p>Thank you for reaching out to us. We have received your query regarding <strong>"${safeSubject}"</strong>.</p>
          <p><strong>Message:</strong> ${safeMessage}</p>
        </div>
      </div>
    `;

    const brand = getBrandConfig();
    const websiteSenderEmail = process.env.WEBSITE_EMAIL_FROM || brand.supportEmail;
    const recipientEmail = process.env.ADMIN_RECEIVER_EMAIL || brand.supportEmail;
    const emailPromises = [
      this.sendEmailCustomFn(recipientEmail, `New Website Query: ${subject || ''}`, adminEmailHtml, websiteSenderEmail).catch((err) => {
        this.logger.error('Failed to send admin notification email:', err);
      }),
    ];

    const cleanUserEmail = email && typeof email === 'string' ? email.trim() : '';
    if (cleanUserEmail) {
      emailPromises.push(
        this.sendEmailCustomFn(cleanUserEmail, `We have received your query - ${brand.brandName}`, userEmailHtml, websiteSenderEmail).catch((err) => {
          this.logger.error('Failed to send user confirmation email:', err);
        }),
      );
    }

    await Promise.all(emailPromises);
    return record;
  }

  async _ensureWebsitePartnerRequestsTable() {
    if (process.env.READ_ONLY_DB === 'true') return false;
    await query(
      `CREATE TABLE IF NOT EXISTS "WebsitePartnerRequests" (
        "id" UUID PRIMARY KEY,
        "name" VARCHAR(255) NOT NULL,
        "businessName" VARCHAR(255) NOT NULL,
        "city" VARCHAR(255) NOT NULL,
        "contactNumber" VARCHAR(255) NOT NULL,
        "chargers" VARCHAR(255) NOT NULL,
        "businessType" VARCHAR(255) NOT NULL,
        "status" VARCHAR(255) NOT NULL DEFAULT 'open',
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
    );
    return true;
  }

  async createPartnerRequest(req) {
    const { WebsitePartnerRequest } = this.models;
    await this._ensureWebsitePartnerRequestsTable().catch(() => {});
    const { name, businessName, city, contactNumber, chargers, businessType } = req?.body || {};
    if (!name || !businessName || !city || !contactNumber || !businessType) {
      const err = new Error('name, businessName, city, contactNumber, and businessType are required');
      err.statusCode = 400;
      throw err;
    }
    return WebsitePartnerRequest.create({
      id: crypto.randomUUID(),
      name,
      businessName,
      city,
      contactNumber,
      chargers: String(Number.isFinite(parseInt(chargers, 10)) ? parseInt(chargers, 10) : 1),
      businessType,
    });
  }

  async getPartnerRequests() {
    const { WebsitePartnerRequest } = this.models;
    await this._ensureWebsitePartnerRequestsTable().catch(() => {});
    return WebsitePartnerRequest.findAll({ order: [['createdAt', 'DESC']] }).catch((err) => {
      if (err?.code === '42P01') return [];
      throw err;
    });
  }

  async deletePartnerRequest(req) {
    const { WebsitePartnerRequest } = this.models;
    await this._ensureWebsitePartnerRequestsTable().catch(() => {});
    const id = req?.params?.id;
    const existing = await WebsitePartnerRequest.findByPk(id);
    if (!existing) throw createHttpError('Partner request not found', 404);
    await WebsitePartnerRequest.deleteAll({ id });
    return { success: true, message: 'Partner request deleted successfully' };
  }

  async getBlogs() {
    const { WebsiteBlog } = this.models;
    return WebsiteBlog.findAll({ order: [['createdAt', 'DESC']] });
  }

  async getBlogById(req) {
    const { WebsiteBlog } = this.models;
    const blog = await WebsiteBlog.findByPk(req?.params?.id);
    if (!blog) throw createHttpError('Blog not found', 404);
    return blog;
  }

  async getBlogBySlug(req) {
    const { WebsiteBlog } = this.models;
    const blog = await WebsiteBlog.findOne({ where: { slug: req?.params?.slug } });
    if (!blog) throw createHttpError('Blog not found', 404);
    return blog;
  }

  async createBlog(req) {
    const { WebsiteBlog } = this.models;
    return WebsiteBlog.create({ id: crypto.randomUUID(), ...(req?.body || {}) });
  }

  async updateBlog(req) {
    const { WebsiteBlog } = this.models;
    const id = req?.params?.id;
    const blog = await WebsiteBlog.findByPk(id);
    if (!blog) throw createHttpError('Blog not found', 404);
    const patch = { ...(req?.body || {}) };
    delete patch.id;
    return WebsiteBlog.updateByPk(id, patch);
  }

  async deleteBlog(req) {
    const { WebsiteBlog } = this.models;
    const id = req?.params?.id;
    const blog = await WebsiteBlog.findByPk(id);
    if (!blog) throw createHttpError('Blog not found', 404);
    await WebsiteBlog.deleteAll({ id });
    return { message: 'Blog deleted successfully' };
  }

  // ---------------------------------------------------------------------------
  // CRM DOCUMENT HELPERS & ONBOARDING / UPDATE WORKFLOWS
  // ---------------------------------------------------------------------------

  _getUploadRoots(folderName = 'kyc') {
    const isServerCwd = process.cwd().includes(`apps${path.sep}Server`) || process.cwd().endsWith('Server');
    return Array.from(
      new Set([
        isServerCwd ? path.resolve(process.cwd(), 'uploads', folderName) : path.resolve(process.cwd(), 'apps', 'Server', 'uploads', folderName),
        isServerCwd ? path.resolve(process.cwd(), '..', '..', 'uploads', folderName) : path.resolve(process.cwd(), 'uploads', folderName),
      ]),
    );
  }

  _writeUploadedBuffer(buffer, folderName, extWithDot, safePrefix = '') {
    const uploadRoots = this._getUploadRoots(folderName);
    const safeExt = /\.(pdf|png|jpe?g|webp|svg|gif)$/i.test(extWithDot) ? extWithDot.toLowerCase() : '.png';
    const prefixPart = safePrefix ? `${safePrefix}-` : '';
    const uniqueName = `${prefixPart}${Date.now()}-${Math.round(Math.random() * 1e9)}${safeExt}`;

    for (const uploadPath of uploadRoots) {
      try {
        if (!fs.existsSync(uploadPath)) fs.mkdirSync(uploadPath, { recursive: true });
        fs.writeFileSync(path.join(uploadPath, uniqueName), buffer);
      } catch (dirErr) {
        this.logger.warn(`Failed to write file to ${uploadPath}:`, dirErr);
      }
    }
    return `/uploads/${folderName}/${uniqueName}`.replace(/\\/g, '/');
  }

  _saveBase64File(dataUrl, folderName = 'kyc') {
    try {
      if (!dataUrl || typeof dataUrl !== 'string') return null;
      const cleaned = dataUrl.trim().replace(/[\r\n\s]/g, '');
      if (!cleaned || cleaned.length < 15) return null;

      let mimeType = 'image/png';
      let base64Data = cleaned;
      if (cleaned.startsWith('data:')) {
        const commaIdx = cleaned.indexOf(',');
        if (commaIdx === -1) return null;
        const metaPart = cleaned.substring(0, commaIdx);
        base64Data = cleaned.substring(commaIdx + 1);
        const mimeMatch = metaPart.match(/data:([^;]+)/i);
        if (mimeMatch && mimeMatch[1]) mimeType = mimeMatch[1].toLowerCase();
      } else if (base64Data.startsWith('JVBERi0')) mimeType = 'application/pdf';
      else if (base64Data.startsWith('/9j/')) mimeType = 'image/jpeg';
      else if (base64Data.startsWith('iVBORw0KGgo')) mimeType = 'image/png';
      else if (base64Data.startsWith('UklGR')) mimeType = 'image/webp';
      else return null;

      const buffer = Buffer.from(base64Data, 'base64');
      if (!buffer || buffer.length === 0) return null;

      let ext = '.png';
      if (mimeType.includes('pdf')) ext = '.pdf';
      else if (mimeType.includes('jpeg') || mimeType.includes('jpg')) ext = '.jpg';
      else if (mimeType.includes('webp')) ext = '.webp';

      return this._writeUploadedBuffer(buffer, folderName, ext);
    } catch (e) {
      this.logger.warn('Failed to save base64 file:', e);
      return null;
    }
  }

  _normalizeDocKey(rawName, filename) {
    const rawStr = String(rawName || '').trim();
    const fileStr = String(filename || '').trim();
    if (!rawStr && !fileStr) return 'document';

    const unbracketed = rawStr ? rawStr.replace(/^.*\[([^[\]]+)\]$/, '$1').trim() : '';
    const lower = `${unbracketed} ${fileStr}`.toLowerCase().replace(/[-_.\s]/g, '');

    if (lower.includes('pancard') || lower.includes('pandoc') || lower.includes('panproof') || lower.includes('pancardfile') || lower === 'pan' || lower.includes('panfile') || lower.includes('panimage') || lower.includes('panurl')) return 'panCard';
    if (lower.includes('aadhaar') || lower.includes('aadhar')) return 'aadhaarCard';
    if (lower.includes('addressproof') || lower.includes('addressdoc') || lower.includes('addressfile') || lower.includes('addressproofurl') || lower.includes('electricity') || lower.includes('ebill') || lower.includes('lightbill') || lower.includes('utilitybill') || (lower.includes('bill') && !lower.includes('waybill'))) return 'addressProof';
    if (lower.includes('ownerphoto') || lower.includes('profilephoto') || lower.includes('ownerpic') || lower.includes('userphoto') || lower === 'photo' || lower.includes('ownerimage') || lower.includes('ownerphotourl') || lower === 'avatar') return 'ownerPhoto';
    if (lower.includes('gstcertificate') || lower.includes('gstdoc') || lower.includes('gstproof') || lower.includes('gstcertificatefile') || lower === 'gst' || lower.includes('gstin') || lower.includes('gstfile') || lower.includes('gstcertificateurl')) return 'gstCertificate';
    if (lower.includes('incorporation') || lower.includes('cincertificate') || lower.includes('cindoc') || lower === 'cin' || lower.includes('cinfile') || lower.includes('incorporationdoc') || lower.includes('incorporationcertificateurl')) return 'incorporationCertificate';
    if (lower.includes('tradelicense') || lower.includes('license') || lower.includes('tradecertificate') || lower.includes('tradelicencedoc') || lower.includes('tradelicenseurl') || lower.includes('tradedoc')) return 'tradeLicense';
    if (lower.includes('cancelledcheque') || lower.includes('cheque') || lower.includes('bankproof') || lower.includes('bankstatement') || lower.includes('chequedoc') || lower.includes('cancelledchequeurl') || lower.includes('bankdoc')) return 'cancelledCheque';
    if (lower.includes('passbook') || lower.includes('bankpassbook') || lower.includes('passbookurl') || lower.includes('passbookdoc')) return 'passbook';
    if (lower.includes('identityproof') || lower.includes('idproof') || lower.includes('idcard') || lower.includes('identitydoc') || lower.includes('identityproofurl')) return 'identityProof';
    if (lower.includes('stationphoto') || lower.includes('stationimage') || lower.includes('stationpic') || lower.includes('stationdoc') || lower.includes('stationphotourl') || lower === 'station' || lower === 'stationphotos') return 'stationPhoto';
    if (lower.includes('chargerphoto') || lower.includes('chargerimage') || lower.includes('chargerpic') || lower.includes('chargerdoc') || lower.includes('chargerphotourl') || lower === 'charger' || lower === 'chargerphotos') return 'chargerPhoto';

    return unbracketed || rawStr || 'document';
  }

  _processDocValue(val, docKey) {
    if (!val) return null;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed || ['--', 'null', 'undefined', '{}', '[]'].includes(trimmed)) return null;
      if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
        try {
          return this._processDocValue(JSON.parse(trimmed), docKey);
        } catch {
          // ignore
        }
      }
      if (trimmed.startsWith('data:') || (trimmed.length > 200 && (trimmed.startsWith('JVBERi0') || trimmed.startsWith('/9j/') || trimmed.startsWith('iVBORw0KGgo')))) {
        let folder = 'kyc';
        if (docKey === 'cancelledCheque' || docKey === 'passbook') folder = 'bank';
        else if (docKey === 'stationPhoto') folder = 'stations';
        else if (docKey === 'chargerPhoto') folder = 'charger';
        return this._saveBase64File(trimmed, folder);
      }
      const isFileLike = trimmed.startsWith('/') || trimmed.startsWith('http://') || trimmed.startsWith('https://') ||
        trimmed.startsWith('uploads/') || trimmed.includes('/uploads/') || /\.(pdf|png|jpe?g|webp|svg|gif|bmp)($|\?)/i.test(trimmed);
      if (isFileLike) {
        return trimmed.startsWith('uploads/') ? `/${trimmed}` : trimmed;
      }
      return null;
    }
    if (Array.isArray(val) && val.length > 0) {
      for (const item of val) {
        const resolved = this._processDocValue(item, docKey);
        if (resolved) return resolved;
      }
    }
    if (typeof val === 'object') {
      const candidates = [
        val.url, val.path, val.fileUrl, val.filePath, val.documentUrl, val.link,
        val.location, val.uri, val.src, val.file, val.data, val.base64,
        val.response?.url, val.response?.path, val.response?.data?.url,
        val.response?.data?.fileUrl, val.response?.fileUrl,
        val.data?.url, val.data?.path, val.data?.fileUrl, val.originFileObj,
      ];
      for (const c of candidates) {
        if (c) {
          const resolved = this._processDocValue(c, docKey);
          if (resolved) return resolved;
        }
      }
    }
    return null;
  }

  _extractAndSaveDocuments(body, ownerInfo) {
    const docKeys = [
      'panCard', 'aadhaarCard', 'addressProof', 'ownerPhoto',
      'gstCertificate', 'incorporationCertificate', 'tradeLicense',
      'cancelledCheque', 'passbook', 'identityProof',
      'stationPhoto', 'chargerPhoto',
    ];
    const result = {};
    const docContainers = [
      ownerInfo?.documents, ownerInfo?.kyc, ownerInfo?.kycDocuments,
      body?.documents, body?.kyc, body?.kycDocuments, body?.files,
      body?.uploadedFiles, body?.uploadedFilesList, ownerInfo?.uploadedFilesList,
      body?.uploadedDocuments, ownerInfo?.uploadedDocuments,
      body?.stationInfo, body?.chargerInfo, ownerInfo, body,
    ];

    const keyAliasesMap = {
      panCard: ['panCard', 'pan_card', 'pan', 'panDoc', 'pan_doc', 'pancard', 'panCardUrl', 'pan_card_url', 'panPath', 'pan_proof', 'panFile', 'pan_file', 'panUrl', 'pan_url', 'ownerInfo[panCard]', 'ownerInfo[pan_card]', 'ownerInfo[panDoc]', 'documents[panCard]', 'documents[pan_card]', 'documents[panDoc]', 'kyc[panCard]', 'kyc[panDoc]'],
      aadhaarCard: ['aadhaarCard', 'aadhaar_card', 'aadhaar', 'aadhaarDoc', 'aadhaar_doc', 'aadhaarcard', 'aadhaarCardUrl', 'aadhaar_card_url', 'aadhaarPath', 'aadhaar_proof', 'aadharCard', 'aadhar_card', 'aadhar', 'aadharDoc', 'aadhaarFile', 'aadharFile', 'ownerInfo[aadhaarCard]', 'ownerInfo[aadhaar_card]', 'ownerInfo[aadhaarDoc]', 'documents[aadhaarCard]', 'documents[aadhaar_card]', 'documents[aadhaarDoc]', 'kyc[aadhaarCard]', 'kyc[aadhaarDoc]'],
      addressProof: ['addressProof', 'address_proof', 'addressDoc', 'address_doc', 'addressproof', 'addressProofUrl', 'address_proof_url', 'addressPath', 'addressFile', 'address_file', 'electricityBillDoc', 'electricityBill', 'electricity_bill', 'electricity_bill_doc', 'electricityBillUrl', 'electricity_bill_url', 'ebill', 'lightBill', 'utilityBill', 'ownerInfo[addressProof]', 'ownerInfo[address_proof]', 'ownerInfo[electricityBillDoc]', 'ownerInfo[electricityBill]', 'documents[addressProof]', 'documents[electricityBillDoc]', 'documents[electricityBill]'],
      ownerPhoto: ['ownerPhoto', 'owner_photo', 'photo', 'profilePhoto', 'profile_photo', 'ownerphotourl', 'ownerPhotoUrl', 'owner_photo_url', 'ownerPic', 'userPhoto', 'avatar', 'ownerInfo[ownerPhoto]', 'ownerInfo[photo]', 'documents[ownerPhoto]', 'documents[photo]'],
      gstCertificate: ['gstCertificate', 'gst_certificate', 'gst', 'gstDoc', 'gst_doc', 'gstcertificate', 'gstCertificateUrl', 'gst_certificate_url', 'gstin', 'gstinCertificate', 'gstProof', 'gstFile', 'ownerInfo[gstCertificate]', 'ownerInfo[gst_certificate]', 'ownerInfo[gstDoc]', 'documents[gstCertificate]', 'documents[gstDoc]'],
      incorporationCertificate: ['incorporationCertificate', 'incorporation_certificate', 'cin', 'cinCertificate', 'cin_certificate', 'cinDoc', 'cin_doc', 'incorporationDoc', 'incorporationCertificateUrl', 'cinDocUrl', 'ownerInfo[incorporationCertificate]', 'ownerInfo[cinDoc]', 'documents[incorporationCertificate]', 'documents[cinDoc]'],
      tradeLicense: ['tradeLicense', 'trade_license', 'license', 'tradeLicenseUrl', 'trade_license_url', 'tradeDoc', 'licenseDoc', 'licenseFile', 'tradeDocUrl', 'ownerInfo[tradeLicense]', 'ownerInfo[tradeDoc]', 'documents[tradeLicense]', 'documents[tradeDoc]'],
      cancelledCheque: ['cancelledCheque', 'cancelled_cheque', 'cheque', 'cancelledChequeUrl', 'cancelled_cheque_url', 'chequeUrl', 'cheque_url', 'bankProof', 'bank_proof', 'passbook', 'bank_statement', 'chequeDoc', 'chequeFile', 'chequeDocUrl', 'bankPassbook', 'bankDoc', 'ownerInfo[cancelledCheque]', 'ownerInfo[cancelled_cheque]', 'ownerInfo[chequeDoc]', 'ownerInfo[bankProof]', 'documents[cancelledCheque]', 'documents[chequeDoc]'],
      passbook: ['passbook', 'passbookUrl', 'passbook_url', 'bankPassbook', 'bank_passbook', 'passbookDoc', 'passbookFile', 'documents[passbook]'],
      identityProof: ['identityProof', 'identity_proof', 'idProof', 'id_proof', 'identityProofUrl', 'id_proof_url', 'identityDoc', 'idCard', 'ownerInfo[identityProof]', 'documents[identityProof]'],
      stationPhoto: ['stationPhoto', 'station_photo', 'stationPhotos', 'station_photos', 'stationImage', 'station_image', 'stationImages', 'station_images', 'stationPhotoUrl', 'station_photo_url', 'photos', 'images', 'stationInfo[stationPhoto]', 'stationInfo[station_photo]', 'stationInfo[photos]', 'stationInfo[images]'],
      chargerPhoto: ['chargerPhoto', 'charger_photo', 'chargerPhotos', 'charger_photos', 'chargerImage', 'charger_image', 'chargerImages', 'charger_images', 'chargerPhotoUrl', 'charger_photo_url', 'chargerInfo[chargerPhoto]', 'chargerInfo[charger_photo]'],
    };

    for (const container of docContainers) {
      if (!container) continue;
      if (Array.isArray(container)) {
        for (const item of container) {
          if (!item || typeof item !== 'object') continue;
          const rawName = String(item.name || item.key || item.type || item.docType || item.label || '').trim().toLowerCase();
          const val = item.url || item.path || item.link || item.file || item.data || item.base64 || item.fileUrl;
          if (rawName && val) {
            for (const k of docKeys) {
              if (result[k]) continue;
              const aliases = keyAliasesMap[k] || [k];
              if (aliases.some((a) => rawName.includes(a.toLowerCase()) || a.toLowerCase().includes(rawName))) {
                const resolved = this._processDocValue(val, k);
                if (resolved) result[k] = resolved;
              }
            }
          }
        }
        continue;
      }
      if (typeof container !== 'object') continue;

      for (const key of docKeys) {
        if (result[key]) continue;
        const aliases = keyAliasesMap[key] || [key];
        for (const alias of aliases) {
          const resolved = this._processDocValue(container[alias], key);
          if (resolved) {
            result[key] = resolved;
            break;
          }
        }
        if (!result[key]) {
          for (const [cKey, cVal] of Object.entries(container)) {
            const lowerCKey = cKey.toLowerCase().replace(/[-_[\]]/g, '');
            const lowerTarget = key.toLowerCase();
            if (lowerCKey === lowerTarget || lowerCKey.endsWith(lowerTarget)) {
              const resolved = this._processDocValue(cVal, key);
              if (resolved) {
                result[key] = resolved;
                break;
              }
            }
          }
        }
      }
    }

    const uploadedDocs = ownerInfo?.uploadedDocuments || body?.uploadedDocuments;
    if (Array.isArray(uploadedDocs)) {
      for (const item of uploadedDocs) {
        if (item && typeof item === 'object') {
          const name = String(item.name || item.key || item.type || item.docType || '').trim();
          const normKey = this._normalizeDocKey(name);
          const url = String(item.url || item.path || item.link || item.fileUrl || '').trim();
          if (name && url && url !== '--') {
            for (const key of docKeys) {
              if (!result[key] && (name.toLowerCase().includes(key.toLowerCase()) || key.toLowerCase().includes(name.toLowerCase()))) {
                result[key] = url;
              }
            }
          }
          if (normKey && !result[normKey]) {
            const resolved = this._processDocValue(item, normKey);
            if (resolved) result[normKey] = resolved;
          }
        }
      }
    }
    return result;
  }

  _extractContactPerson(ownerInfo, body) {
    const rawCp = ownerInfo?.contactPerson || body?.contactPerson || {};
    const fullName = rawCp.fullName || rawCp.name || ownerInfo?.contactPersonFullName || ownerInfo?.contactPersonName || body?.contactPersonFullName || '';
    const designation = rawCp.designation || ownerInfo?.contactPersonDesignation || body?.contactPersonDesignation || '';
    const department = rawCp.department || ownerInfo?.contactPersonDepartment || body?.contactPersonDepartment || 'Operations';
    const mobile = rawCp.mobile || rawCp.phone || ownerInfo?.contactPersonMobile || ownerInfo?.contactPersonPhone || body?.contactPersonMobile || '';
    const phone = rawCp.phone || rawCp.mobile || ownerInfo?.contactPersonPhone || ownerInfo?.contactPersonMobile || body?.contactPersonPhone || '';
    const email = rawCp.email || ownerInfo?.contactPersonEmail || body?.contactPersonEmail || '';
    const preferredCommunication = rawCp.preferredCommunication || ownerInfo?.preferredCommunication || body?.preferredCommunication || 'Email';
    const primaryContactFlag = rawCp.primaryContactFlag ?? ownerInfo?.primaryContactFlag ?? body?.primaryContactFlag ?? true;

    if (fullName || mobile || email || designation) {
      return { fullName, designation, department, mobile, phone, email, preferredCommunication, primaryContactFlag };
    }
    return typeof ownerInfo?.contactPerson === 'object' && ownerInfo?.contactPerson !== null ? ownerInfo.contactPerson : null;
  }

  async _extractMultipartOrBody(req, options = {}) {
    const uploadedFiles = {};
    let body = {};

    const resolveFolder = (rawFieldName, filename = '') => {
      if (options.fixedFolder) return options.fixedFolder;
      const rawLower = `${rawFieldName} ${filename}`.toLowerCase();
      if (rawLower.includes('station')) return 'stations';
      if (rawLower.includes('charger')) return 'charger';
      if (rawLower.includes('bank') || rawLower.includes('cheque') || rawLower.includes('passbook')) return 'bank';
      return 'kyc';
    };

    const normalizeBodyFields = (rawObj) => {
      const out = {};
      for (const [rawFieldName, rawVal] of Object.entries(rawObj || {})) {
        const val = parseMaybeJson(rawVal);
        out[rawFieldName] = val;
        const tokens = rawFieldName.replace(/\]/g, '').split(/\[|\./).filter(Boolean);
        if (tokens.length > 1) {
          setDeep(out, tokens, val);
        }
      }
      return out;
    };

    if (req?.isMultipart && req.isMultipart()) {
      const parts = req.parts();
      for await (const part of parts) {
        if (part.file) {
          if (!part.filename || String(part.filename).trim() === '') {
            part.file.resume?.();
            continue;
          }
          const rawFieldName = part.fieldname || 'document';
          const folder = resolveFolder(rawFieldName, part.filename);
          let buffer;
          if (typeof part.toBuffer === 'function') {
            buffer = await part.toBuffer();
          } else {
            const chunks = [];
            for await (const chunk of part.file) chunks.push(chunk);
            buffer = Buffer.concat(chunks);
          }
          if (!buffer || buffer.length === 0) continue;
          const safePrefix = String(rawFieldName || 'doc').replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
          const returnUrl = this._writeUploadedBuffer(buffer, folder, path.extname(part.filename || 'file.png'), options.prefixField ? safePrefix : '');
          uploadedFiles[rawFieldName] = returnUrl;
          uploadedFiles[this._normalizeDocKey(rawFieldName, part.filename)] = returnUrl;
        } else {
          const val = parseMaybeJson(part.value);
          const rawFieldName = part.fieldname;
          body[rawFieldName] = val;
          const tokens = rawFieldName.replace(/\]/g, '').split(/\[|\./).filter(Boolean);
          if (tokens.length > 1) setDeep(body, tokens, val);
        }
      }
    } else {
      body = normalizeBodyFields(req?.body || {});
      const incomingFiles = Array.isArray(req?.files)
        ? req.files
        : (req?.files && typeof req.files === 'object' ? Object.values(req.files).flat() : (req?.file ? [req.file] : []));

      for (const file of incomingFiles) {
        if (!file) continue;
        const rawFieldName = file.fieldname || 'document';
        const folder = resolveFolder(rawFieldName, file.originalname || file.filename);
        let returnUrl = '';
        if (file.buffer && file.buffer.length > 0) {
          const safePrefix = String(rawFieldName || 'doc').replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
          returnUrl = this._writeUploadedBuffer(file.buffer, folder, path.extname(file.originalname || 'file.png'), options.prefixField ? safePrefix : '');
        } else if (file.filename) {
          returnUrl = `/uploads/${folder}/${path.basename(file.filename)}`;
        } else if (file.path) {
          returnUrl = `/uploads/${folder}/${path.basename(file.path)}`;
        }
        if (returnUrl) {
          uploadedFiles[rawFieldName] = returnUrl;
          uploadedFiles[this._normalizeDocKey(rawFieldName, file.originalname || file.filename)] = returnUrl;
        }
      }
    }

    return { body, uploadedFiles };
  }

  _formatCrmRequestResponse(crmReq, req) {
    if (!crmReq) return null;
    const raw = toPlain(crmReq);

    const toAbsoluteUrl = (pathOrUrl) => {
      if (!pathOrUrl || typeof pathOrUrl !== 'string') return '';
      const s = pathOrUrl.trim();
      if (!s || ['--', 'null', 'undefined', '{}', '[]'].includes(s)) return '';
      const isFileLike = s.startsWith('/') || s.startsWith('http://') || s.startsWith('https://') ||
        s.startsWith('data:') || s.startsWith('blob:') || s.startsWith('uploads/') ||
        s.includes('/uploads/') || /\.(pdf|png|jpe?g|webp|svg|gif|bmp)($|\?)/i.test(s);
      if (!isFileLike) return '';
      if (s.startsWith('http://') || s.startsWith('https://') || s.startsWith('data:') || s.startsWith('blob:')) return s;
      return this._getFullUrl(req, s.startsWith('/') ? s : `/${s}`) || s;
    };

    const rawOwner = raw.ownerInfo || {};
    const rawStation = raw.stationInfo || {};
    const rawCharger = raw.chargerInfo || {};
    const rawDocs = { ...(rawOwner.documents || raw.documents || raw.kycDocuments || rawOwner.kycDocuments || {}) };

    const rawFilesList = rawOwner.uploadedFilesList || raw.uploadedFilesList || [];
    if (Array.isArray(rawFilesList)) {
      for (const item of rawFilesList) {
        if (item && typeof item === 'object') {
          const k = this._normalizeDocKey(item.key || item.name || '');
          const v = this._processDocValue(item.url || item.path || item.fileUrl || item.documentUrl, k);
          if (k && v && !rawDocs[k]) rawDocs[k] = v;
        }
      }
    }

    const findDoc = (aliases, fallback = '') => {
      for (const a of aliases) {
        const val = this._processDocValue(
          rawDocs[a] || rawOwner[a] || raw[a] || raw.kycDocuments?.[a] || raw.documents?.[a] || rawOwner.documents?.[a] || rawOwner.kycDocuments?.[a],
          a,
        );
        if (val) return val;
      }
      return fallback;
    };

    const docs = {
      panCard: findDoc(['panCard', 'panDoc', 'pan', 'panProof', 'pan_card', 'panCertificate', 'panFile', 'panCardUrl', 'panDocUrl']),
      aadhaarCard: findDoc(['aadhaarCard', 'aadhaarDoc', 'aadhaar', 'aadharCard', 'aadharDoc', 'aadhar', 'aadhaar_card', 'aadhaarProof', 'aadhaarFile', 'aadhaarCardUrl', 'aadhaarDocUrl']),
      addressProof: findDoc(['addressProof', 'electricityBillDoc', 'electricityBill', 'addressDoc', 'address_proof', 'electricity_bill', 'utilityBill', 'addressFile', 'addressProofUrl', 'electricityBillDocUrl', 'electricityBillUrl']),
      ownerPhoto: findDoc(['ownerPhoto', 'photo', 'profilePhoto', 'owner_photo', 'avatar', 'ownerPic', 'userPhoto', 'ownerPhotoUrl', 'photoUrl']),
      gstCertificate: findDoc(['gstCertificate', 'gstDoc', 'gst', 'gstinCertificate', 'gst_certificate', 'gstin', 'gstProof', 'gstFile', 'gstCertificateUrl', 'gstDocUrl']),
      incorporationCertificate: findDoc(['incorporationCertificate', 'cinDoc', 'cinCertificate', 'cin', 'incorporationDoc', 'incorporation_certificate', 'cinFile', 'incorporationCertificateUrl', 'cinDocUrl']),
      tradeLicense: findDoc(['tradeLicense', 'tradeDoc', 'license', 'trade_license', 'tradeLicenseDoc', 'tradeFile', 'tradeLicenseUrl', 'tradeDocUrl']),
      cancelledCheque: findDoc(['cancelledCheque', 'chequeDoc', 'cheque', 'bankProof', 'bankPassbook', 'cancelled_cheque', 'bankDoc', 'cancelledChequeUrl', 'chequeDocUrl']),
      passbook: '',
      identityProof: findDoc(['identityProof', 'idProof', 'identityDoc', 'idCard', 'identity_proof', 'identityProofUrl', 'idProofUrl']),
      stationPhoto: findDoc(['stationPhoto', 'stationPhotos', 'stationImage', 'photos', 'images', 'stationPhotoUrl'], rawStation.stationPhoto || ''),
      chargerPhoto: findDoc(['chargerPhoto', 'chargerPhotos', 'chargerImage', 'chargerPhotoUrl'], rawCharger.chargerPhoto || ''),
    };
    docs.passbook = findDoc(['passbook', 'bankPassbook', 'passbookDoc', 'passbookUrl']) || docs.cancelledCheque;

    const upDocs = (Array.isArray(rawOwner.uploadedDocuments) && rawOwner.uploadedDocuments.length > 0)
      ? rawOwner.uploadedDocuments
      : (Array.isArray(raw.uploadedDocuments) && raw.uploadedDocuments.length > 0 ? raw.uploadedDocuments : []);
    for (const k of upDocs) {
      if (typeof k === 'object' && k) {
        const norm = this._normalizeDocKey(k.name || k.key || k.type || '');
        const val = this._processDocValue(k.url || k.path || k.fileUrl || k.documentUrl, norm);
        if (norm && val && !docs[norm]) docs[norm] = val;
      }
    }

    const formattedDocs = {
      panCard: docs.panCard, panCardUrl: toAbsoluteUrl(docs.panCard), panDoc: docs.panCard, panDocUrl: toAbsoluteUrl(docs.panCard), pan: docs.panCard,
      aadhaarCard: docs.aadhaarCard, aadhaarCardUrl: toAbsoluteUrl(docs.aadhaarCard), aadhaarDoc: docs.aadhaarCard, aadhaarDocUrl: toAbsoluteUrl(docs.aadhaarCard), aadhaar: docs.aadhaarCard, aadharCard: docs.aadhaarCard, aadharDoc: docs.aadhaarCard,
      addressProof: docs.addressProof, addressProofUrl: toAbsoluteUrl(docs.addressProof), electricityBillDoc: docs.addressProof, electricityBillDocUrl: toAbsoluteUrl(docs.addressProof), electricityBill: docs.addressProof, electricityBillUrl: toAbsoluteUrl(docs.addressProof), addressDoc: docs.addressProof, addressDocUrl: toAbsoluteUrl(docs.addressProof),
      ownerPhoto: docs.ownerPhoto, ownerPhotoUrl: toAbsoluteUrl(docs.ownerPhoto), photo: docs.ownerPhoto, photoUrl: toAbsoluteUrl(docs.ownerPhoto), profilePhoto: docs.ownerPhoto,
      gstCertificate: docs.gstCertificate, gstCertificateUrl: toAbsoluteUrl(docs.gstCertificate), gstDoc: docs.gstCertificate, gstDocUrl: toAbsoluteUrl(docs.gstCertificate), gst: docs.gstCertificate,
      incorporationCertificate: docs.incorporationCertificate, incorporationCertificateUrl: toAbsoluteUrl(docs.incorporationCertificate), cinCertificate: docs.incorporationCertificate, cinDoc: docs.incorporationCertificate, cinDocUrl: toAbsoluteUrl(docs.incorporationCertificate), cin: docs.incorporationCertificate,
      tradeLicense: docs.tradeLicense, tradeLicenseUrl: toAbsoluteUrl(docs.tradeLicense), tradeDoc: docs.tradeLicense, tradeDocUrl: toAbsoluteUrl(docs.tradeLicense), license: docs.tradeLicense,
      cancelledCheque: docs.cancelledCheque, cancelledChequeUrl: toAbsoluteUrl(docs.cancelledCheque), chequeDoc: docs.cancelledCheque, chequeDocUrl: toAbsoluteUrl(docs.cancelledCheque), cheque: docs.cancelledCheque, bankProof: docs.cancelledCheque, bankProofUrl: toAbsoluteUrl(docs.cancelledCheque),
      passbook: docs.passbook, passbookUrl: toAbsoluteUrl(docs.passbook),
      identityProof: docs.identityProof, identityProofUrl: toAbsoluteUrl(docs.identityProof), idProof: docs.identityProof, idProofUrl: toAbsoluteUrl(docs.identityProof), identityDoc: docs.identityProof,
      stationPhoto: docs.stationPhoto, stationPhotoUrl: toAbsoluteUrl(docs.stationPhoto),
      chargerPhoto: docs.chargerPhoto, chargerPhotoUrl: toAbsoluteUrl(docs.chargerPhoto),
    };

    for (const [k, v] of Object.entries(rawDocs)) {
      if (!formattedDocs[k] && v) {
        const processed = this._processDocValue(v, k);
        if (processed) {
          formattedDocs[k] = processed;
          formattedDocs[`${k}Url`] = toAbsoluteUrl(processed);
        }
      }
    }

    const stationPhoto = docs.stationPhoto || rawStation.stationPhoto || '';
    const chargerPhoto = docs.chargerPhoto || rawCharger.chargerPhoto || '';

    const rawIdUpper = String(raw.id || '').toUpperCase();
    let requestType = raw.requestType || rawStation.requestType || rawOwner.requestType || '';
    if (!requestType) {
      if (rawIdUpper.startsWith('CRM-CHG-UPD-') || rawIdUpper.startsWith('CRM-CHG-UPDATE-')) requestType = 'UPDATE_CHARGER';
      else if (rawIdUpper.startsWith('CRM-CHG-')) requestType = 'ADD_CHARGER';
      else if (rawIdUpper.startsWith('CRM-STN-UPD-') || rawIdUpper.startsWith('CRM-STN-')) requestType = 'UPDATE_STATION';
      else if (rawIdUpper.startsWith('CRM-OWN-UPD-') || rawIdUpper.startsWith('CRM-OWN-')) requestType = 'UPDATE_OWNER';
      else requestType = 'FULL_ONBOARDING';
    }
    const requestTypeLabels = {
      FULL_ONBOARDING: 'Station Onboarding',
      STATION_ONBOARDING: 'Station Onboarding',
      ADD_CHARGER: 'Add Charger',
      UPDATE_CHARGER: 'Charger Update',
      UPDATE_STATION: 'Station Update',
      UPDATE_OWNER: 'Station Owner Update',
    };
    const requestTypeLabel = requestTypeLabels[requestType] || 'Station Onboarding';

    const formattedStationInfo = {
      ...rawStation,
      stationName: rawStation.stationName || raw.stationName || '',
      name: rawStation.stationName || raw.stationName || '',
      stationType: rawStation.stationType || '',
      businessType: rawStation.businessType || raw.businessType || rawOwner.businessType || '',
      stationContactNumber: rawStation.stationContactNumber || rawStation.contactNumber || '',
      contactNumber: rawStation.stationContactNumber || rawStation.contactNumber || '',
      address: rawStation.address || rawOwner.businessAddress || '',
      street: rawStation.street || '',
      city: rawStation.city || raw.city || rawOwner.city || '',
      state: rawStation.state || raw.state || rawOwner.state || '',
      pincode: rawStation.pincode || rawOwner.pincode || '',
      timeZone: rawStation.timeZone || '',
      openTime: rawStation.openTime || rawStation.openingHours || '',
      closeTime: rawStation.closeTime || rawStation.closingHours || '',
      openingHours: rawStation.openingHours || rawStation.openTime || '',
      closingHours: rawStation.closingHours || rawStation.closeTime || '',
      open24x7: rawStation.open24x7 !== undefined ? Boolean(rawStation.open24x7) : (raw.open24x7 !== undefined ? Boolean(raw.open24x7) : true),
      priceDC: rawStation.priceDC !== undefined && rawStation.priceDC !== null && rawStation.priceDC !== '' ? Number(rawStation.priceDC) : 18,
      priceAC: rawStation.priceAC !== undefined && rawStation.priceAC !== null && rawStation.priceAC !== '' ? Number(rawStation.priceAC) : 12,
      parkingFeePerHour: rawStation.parkingFeePerHour !== undefined && rawStation.parkingFeePerHour !== null && rawStation.parkingFeePerHour !== '' ? Number(rawStation.parkingFeePerHour) : 20,
      sessionFee: rawStation.sessionFee !== undefined && rawStation.sessionFee !== null && rawStation.sessionFee !== '' ? Number(rawStation.sessionFee) : 20,
      convenienceFee: rawStation.convenienceFee !== undefined && rawStation.convenienceFee !== null && rawStation.convenienceFee !== '' ? Number(rawStation.convenienceFee) : 15,
      gstPercent: rawStation.gstPercent !== undefined && rawStation.gstPercent !== null && rawStation.gstPercent !== '' ? Number(rawStation.gstPercent) : 18,
      platformCommission: rawStation.platformCommission !== undefined && rawStation.platformCommission !== null && rawStation.platformCommission !== '' ? Number(rawStation.platformCommission) : null,
      totalSlots: rawStation.totalSlots !== undefined && rawStation.totalSlots !== null && rawStation.totalSlots !== '' ? Number(rawStation.totalSlots) : 20,
      facilities: typeof rawStation.facilities === 'object' && rawStation.facilities !== null
        ? (Array.isArray(rawStation.facilities) ? rawStation.facilities.join(', ') : JSON.stringify(rawStation.facilities))
        : (rawStation.facilities || ''),
      stationPhoto,
      stationPhotoUrl: toAbsoluteUrl(stationPhoto),
      requestType,
      requestTypeLabel,
    };

    const connectors = rawCharger.connectors || [];
    const formattedChargerInfo = {
      ...rawCharger,
      chargerName: rawCharger.chargerName || '',
      serialNumber: rawCharger.serialNumber || '',
      chargerStandard: rawCharger.chargerStandard || 'CCS2',
      outputType: rawCharger.outputType || 'DC',
      maxPowerOutput: rawCharger.maxPowerOutput || 60,
      numberOfConnectors: rawCharger.numberOfConnectors || (connectors.length || 1),
      connectors,
      chargerPhoto,
      chargerPhotoUrl: toAbsoluteUrl(chargerPhoto),
    };

    const contactPerson = rawOwner.contactPerson || null;
    const formattedOwnerInfo = {
      ...rawOwner,
      ownerName: rawOwner.ownerName || raw.ownerName || '',
      name: rawOwner.ownerName || raw.ownerName || '',
      email: rawOwner.email || rawOwner.emailId || raw.email || '',
      mobile: rawOwner.mobile || rawOwner.mobileNumber || raw.mobile || '',
      phone: rawOwner.mobile || rawOwner.mobileNumber || raw.mobile || '',
      businessName: rawOwner.businessName || raw.businessName || rawOwner.company || '',
      company: rawOwner.company || rawOwner.businessName || raw.businessName || '',
      businessType: rawOwner.businessType || rawStation.businessType || raw.businessType || '',
      city: rawOwner.city || rawStation.city || raw.city || '',
      state: rawOwner.state || rawStation.state || raw.state || '',
      panNumber: rawOwner.panNumber || rawOwner.pan || '',
      pan: rawOwner.panNumber || rawOwner.pan || '',
      gstNumber: rawOwner.gstNumber || rawOwner.gstin || '',
      gstin: rawOwner.gstNumber || rawOwner.gstin || '',
      cinNumber: rawOwner.cinNumber || '',
      bankName: rawOwner.bankName || '',
      accountNumber: rawOwner.accountNumber || '',
      ifscCode: rawOwner.ifscCode || rawOwner.ifsc || '',
      ifsc: rawOwner.ifscCode || rawOwner.ifsc || '',
      accountHolderName: rawOwner.accountHolderName || rawOwner.accountHolder || '',
      accountHolder: rawOwner.accountHolderName || rawOwner.accountHolder || '',
      branchName: rawOwner.branchName || '',
      accountType: rawOwner.accountType || 'Current',
      upiId: rawOwner.upiId || '',
      contactPerson,
      ...formattedDocs,
      documents: formattedDocs,
      requestType,
      requestTypeLabel,
    };

    const feedback = raw.rejectionFeedback || raw.rejectionReason || null;
    return {
      ...raw,
      rejectionReason: feedback,
      rejectionFeedback: feedback,
      feedback,
      stationId: formattedStationInfo.stationId || raw.createdStationId || null,
      targetStationId: formattedStationInfo.stationId || raw.createdStationId || null,
      chargerId: formattedChargerInfo.chargerId || raw.createdChargerId || formattedChargerInfo.serialNumber || null,
      targetChargerId: formattedChargerInfo.chargerId || raw.createdChargerId || formattedChargerInfo.serialNumber || null,
      ownerId: formattedOwnerInfo.ownerId || raw.createdOwnerId || null,
      targetOwnerId: formattedOwnerInfo.ownerId || raw.createdOwnerId || null,
      requestType,
      requestTypeLabel,
      stationName: formattedStationInfo.stationName,
      name: formattedStationInfo.stationName,
      stationType: formattedStationInfo.stationType,
      stationContactNumber: formattedStationInfo.stationContactNumber,
      contactNumber: formattedStationInfo.stationContactNumber,
      address: formattedStationInfo.address,
      street: formattedStationInfo.street,
      city: formattedStationInfo.city,
      state: formattedStationInfo.state,
      pincode: formattedStationInfo.pincode,
      timeZone: formattedStationInfo.timeZone,
      latitude: formattedStationInfo.latitude ?? null,
      longitude: formattedStationInfo.longitude ?? null,
      lat: formattedStationInfo.latitude ?? null,
      lng: formattedStationInfo.longitude ?? null,
      operationalStatus: formattedStationInfo.operationalStatus || 'Active',
      open24x7: formattedStationInfo.open24x7 ?? true,
      openingHours: formattedStationInfo.openingHours || formattedStationInfo.openTime || '',
      closingHours: formattedStationInfo.closingHours || formattedStationInfo.closeTime || '',
      openTime: formattedStationInfo.openTime || formattedStationInfo.openingHours || '',
      closeTime: formattedStationInfo.closeTime || formattedStationInfo.closingHours || '',
      totalSlots: formattedStationInfo.totalSlots ?? 20,
      priceDC: formattedStationInfo.priceDC ?? 18,
      priceAC: formattedStationInfo.priceAC ?? 12,
      parkingFeePerHour: formattedStationInfo.parkingFeePerHour ?? 20,
      sessionFee: formattedStationInfo.sessionFee ?? 20,
      convenienceFee: formattedStationInfo.convenienceFee ?? 15,
      gstPercent: formattedStationInfo.gstPercent ?? 18,
      platformCommission: formattedStationInfo.platformCommission ?? null,
      facilities: formattedStationInfo.facilities || '',
      stationPhoto,
      stationPhotoUrl: toAbsoluteUrl(stationPhoto),
      chargerName: formattedChargerInfo.chargerName,
      serialNumber: formattedChargerInfo.serialNumber,
      manufacturer: formattedChargerInfo.manufacturer || '',
      model: formattedChargerInfo.model || '',
      chargerStandard: formattedChargerInfo.chargerStandard,
      outputType: formattedChargerInfo.outputType,
      maxPowerOutput: formattedChargerInfo.maxPowerOutput,
      numberOfConnectors: formattedChargerInfo.numberOfConnectors,
      connectors,
      ipRating: formattedChargerInfo.ipRating || 'IP55',
      ikRating: formattedChargerInfo.ikRating || 'IK10',
      minTemperature: formattedChargerInfo.minTemperature ?? -20,
      maxTemperature: formattedChargerInfo.maxTemperature ?? 55,
      coolingType: formattedChargerInfo.coolingType || 'Liquid Cooled',
      pricingModel: formattedChargerInfo.pricingModel || 'Per kWh',
      baySpot: formattedChargerInfo.baySpot || formattedChargerInfo.bayParkingSpot || '',
      floorLevel: formattedChargerInfo.floorLevel || '',
      chargerPhoto,
      chargerPhotoUrl: toAbsoluteUrl(chargerPhoto),
      ownerName: formattedOwnerInfo.ownerName,
      email: formattedOwnerInfo.email,
      mobile: formattedOwnerInfo.mobile,
      businessName: formattedOwnerInfo.businessName,
      businessType: formattedOwnerInfo.businessType,
      panNumber: formattedOwnerInfo.panNumber,
      gstNumber: formattedOwnerInfo.gstNumber,
      cinNumber: formattedOwnerInfo.cinNumber,
      bankName: formattedOwnerInfo.bankName,
      accountNumber: formattedOwnerInfo.accountNumber,
      ifscCode: formattedOwnerInfo.ifscCode,
      accountHolderName: formattedOwnerInfo.accountHolderName,
      branchName: formattedOwnerInfo.branchName,
      accountType: formattedOwnerInfo.accountType,
      upiId: formattedOwnerInfo.upiId,
      contactPerson,
      contactPersonFullName: contactPerson?.fullName || formattedOwnerInfo.contactPersonFullName || '',
      contactPersonDesignation: contactPerson?.designation || formattedOwnerInfo.contactPersonDesignation || '',
      contactPersonDepartment: contactPerson?.department || formattedOwnerInfo.contactPersonDepartment || '',
      contactPersonMobile: contactPerson?.mobile || formattedOwnerInfo.contactPersonMobile || '',
      contactPersonEmail: contactPerson?.email || formattedOwnerInfo.contactPersonEmail || '',
      ...formattedDocs,
      documents: formattedDocs,
      kycDocuments: formattedDocs,
      uploadedDocuments: Object.keys(docs).filter((k) => Boolean(docs[k])),
      uploadedFilesList: Object.entries(docs)
        .filter(([, v]) => Boolean(v))
        .map(([k, v]) => ({ key: k, name: k, url: toAbsoluteUrl(v), fullUrl: toAbsoluteUrl(v), path: v, fileUrl: toAbsoluteUrl(v) })),
      stationInfo: formattedStationInfo,
      chargerInfo: formattedChargerInfo,
      ownerInfo: {
        ...formattedOwnerInfo,
        documents: formattedDocs,
        kycDocuments: formattedDocs,
        uploadedDocuments: Object.keys(docs).filter((k) => Boolean(docs[k])),
      },
    };
  }

  _buildCrmTypeCounts(allRows) {
    const typeCounts = {
      total: allRows.length,
      onboarding: 0,
      addCharger: 0,
      chargerUpdate: 0,
      stationUpdate: 0,
      ownerUpdate: 0,
      pending: 0,
      approved: 0,
      rejected: 0,
    };
    for (const r of allRows) {
      const st = String(r.status || '').toLowerCase();
      if (st === 'approved') typeCounts.approved++;
      else if (st === 'rejected') typeCounts.rejected++;
      else typeCounts.pending++;

      const rid = String(r.id || '').toUpperCase();
      if (rid.startsWith('CRM-CHG-UPD-')) typeCounts.chargerUpdate++;
      else if (rid.startsWith('CRM-CHG-')) typeCounts.addCharger++;
      else if (rid.startsWith('CRM-STN-UPD-') || rid.startsWith('CRM-STN-')) typeCounts.stationUpdate++;
      else if (rid.startsWith('CRM-OWN-UPD-') || rid.startsWith('CRM-OWN-')) typeCounts.ownerUpdate++;
      else typeCounts.onboarding++;
    }
    return typeCounts;
  }

  async _generateNextChargerId() {
    const { Charger } = this.models;
    const allChargers = await Charger.findAll({ attributes: ['id', 'ocppId'] }).catch(() => []);
    let maxNum = 0;
    allChargers.forEach((c) => {
      const match = String(c.id || c.ocppId || '').match(/CHG-(\d+)/i);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!Number.isNaN(num) && num > maxNum) maxNum = num;
      }
    });
    return `CHG-${String(maxNum + 1).padStart(3, '0')}`;
  }

  async submitCrmOnboardingRequest(req) {
    const { Station, CrmOnboardingRequest } = this.models;
    const { body, uploadedFiles } = await this._extractMultipartOrBody(req, { prefixField: true });

    const stationInfo = { ...(body.stationInfo || {}) };
    const chargerInfo = { ...(body.chargerInfo || {}) };
    const ownerInfo = { ...(body.ownerInfo || {}) };

    const flatStationKeys = [
      'address', 'stationType', 'timeZone', 'stationContactNumber', 'contactNumber', 'street',
      'latitude', 'longitude', 'lat', 'lng', 'pincode', 'open24x7',
      'openingHours', 'closingHours', 'openTime', 'closeTime',
      'stationName', 'name', 'facilities', 'totalSlots',
      'priceDC', 'priceAC', 'sessionFee', 'parkingFeePerHour', 'convenienceFee',
      'gstPercent', 'platformCommission', 'operationalStatus',
    ];
    for (const k of flatStationKeys) {
      if (body[k] !== undefined && (stationInfo[k] === undefined || stationInfo[k] === '')) stationInfo[k] = body[k];
    }
    if (body.businessType && !stationInfo.businessType) stationInfo.businessType = body.businessType;
    if (body.city && !stationInfo.city) stationInfo.city = body.city;
    if (body.state && !stationInfo.state) stationInfo.state = body.state;
    if (stationInfo.openTime && !stationInfo.openingHours) stationInfo.openingHours = stationInfo.openTime;
    if (stationInfo.openingHours && !stationInfo.openTime) stationInfo.openTime = stationInfo.openingHours;
    if (stationInfo.closeTime && !stationInfo.closingHours) stationInfo.closingHours = stationInfo.closeTime;
    if (stationInfo.closingHours && !stationInfo.closeTime) stationInfo.closeTime = stationInfo.closingHours;
    if (stationInfo.contactNumber && !stationInfo.stationContactNumber) stationInfo.stationContactNumber = stationInfo.contactNumber;
    if (stationInfo.stationContactNumber && !stationInfo.contactNumber) stationInfo.contactNumber = stationInfo.stationContactNumber;
    if (stationInfo.lat !== undefined && stationInfo.latitude === undefined) stationInfo.latitude = stationInfo.lat;
    if (stationInfo.lng !== undefined && stationInfo.longitude === undefined) stationInfo.longitude = stationInfo.lng;

    const flatChargerKeys = [
      'chargerId', 'id', 'chargerName', 'name', 'serialNumber', 'manufacturer', 'brand', 'model',
      'chargerStandard', 'connectorStandard', 'maxPowerOutput', 'power', 'outputType',
      'connectors', 'ipRating', 'ikRating', 'minTemperature', 'maxTemperature',
      'coolingType', 'pricingModel', 'pricePerUnit', 'baySpot', 'bayParkingSpot',
      'floorLevel', 'additionalFeatures', 'inputVoltage', 'frequency', 'phaseType',
      'powerFactor', 'powerEfficiency', 'idleFee', 'gracePeriod', 'chargerPhoto',
      'chargerType', 'description', 'numberOfConnectors',
    ];
    for (const k of flatChargerKeys) {
      if (body[k] !== undefined && (chargerInfo[k] === undefined || chargerInfo[k] === '')) chargerInfo[k] = body[k];
    }
    if (body.charger?.id && !chargerInfo.chargerId) chargerInfo.chargerId = body.charger.id;
    if (body.charger?.chargerId && !chargerInfo.chargerId) chargerInfo.chargerId = body.charger.chargerId;
    if (body.charger?.name && !chargerInfo.chargerName) chargerInfo.chargerName = body.charger.name;
    if (chargerInfo.chargerName && !chargerInfo.name) chargerInfo.name = chargerInfo.chargerName;
    if (chargerInfo.name && !chargerInfo.chargerName) chargerInfo.chargerName = chargerInfo.name;
    if (chargerInfo.bayParkingSpot && !chargerInfo.baySpot) chargerInfo.baySpot = chargerInfo.bayParkingSpot;

    const flatOwnerKeys = [
      'ownerName', 'name', 'businessName', 'company', 'email', 'emailId',
      'mobile', 'mobileNumber', 'phone', 'panNumber', 'pan', 'gstNumber',
      'gstin', 'cinNumber', 'bankName', 'accountNumber', 'confirmAccountNumber',
      'ifscCode', 'ifsc', 'accountHolderName', 'accountHolder', 'branchName',
      'accountType', 'upiId', 'businessAddress', 'address', 'pincode', 'industryType', 'micrCode',
    ];
    for (const k of flatOwnerKeys) {
      if (body[k] !== undefined && (ownerInfo[k] === undefined || ownerInfo[k] === '')) ownerInfo[k] = body[k];
    }
    if (ownerInfo.ownerName && !ownerInfo.name) ownerInfo.name = ownerInfo.ownerName;
    if (ownerInfo.name && !ownerInfo.ownerName) ownerInfo.ownerName = ownerInfo.name;
    if (ownerInfo.emailId && !ownerInfo.email) ownerInfo.email = ownerInfo.emailId;
    if (ownerInfo.mobileNumber && !ownerInfo.mobile) ownerInfo.mobile = ownerInfo.mobileNumber;
    if (body.businessType && !ownerInfo.businessType) ownerInfo.businessType = body.businessType;
    if (body.city && !ownerInfo.city) ownerInfo.city = body.city;
    if (body.state && !ownerInfo.state) ownerInfo.state = body.state;

    const reqTypeParam = String(body.requestType || chargerInfo.requestType || '').toUpperCase();
    if (reqTypeParam === 'UPDATE_CHARGER' || body.targetChargerId || (body.chargerId && (reqTypeParam.includes('UPDATE') || reqTypeParam.includes('EDIT')))) {
      return this.submitCrmChargerUpdateRequest({ ...req, body });
    }

    const existingStationId = body.stationId || body.station_id || stationInfo.stationId || stationInfo.id ||
      body.selectedStationId || body.existingStationId || req?.params?.stationId;
    let targetStation = existingStationId ? await Station.findByPk(existingStationId).catch(() => null) : null;
    if (!targetStation && (body.stationName || stationInfo.stationName)) {
      targetStation = await Station.findOne({ where: { name: body.stationName || stationInfo.stationName } }).catch(() => null);
    }

    if (targetStation) {
      stationInfo.stationId = targetStation.id;
      stationInfo.stationName = targetStation.name || stationInfo.stationName || '';
      stationInfo.stationType = stationInfo.stationType || targetStation.stationType || 'Public';
      stationInfo.businessType = stationInfo.businessType || targetStation.businessType || 'Commercial';
      stationInfo.stationContactNumber = stationInfo.stationContactNumber || targetStation.contactNumber || '9999999999';
      stationInfo.address = stationInfo.address || targetStation.address || 'Existing Station Location';
      stationInfo.timeZone = stationInfo.timeZone || targetStation.timeZone || 'Asia/Kolkata';
      stationInfo.city = stationInfo.city || targetStation.city || '';
      stationInfo.state = stationInfo.state || targetStation.state || '';
      stationInfo.requestType = 'ADD_CHARGER';
      if (!ownerInfo.ownerName && targetStation.ownerName) ownerInfo.ownerName = targetStation.ownerName;
      if (!ownerInfo.city && targetStation.city) ownerInfo.city = targetStation.city;
      if (!ownerInfo.state && targetStation.state) ownerInfo.state = targetStation.state;
    }

    if (!stationInfo || Object.keys(stationInfo).length === 0) {
      throw createHttpError('stationInfo is required', 400);
    }
    if (!targetStation && (!stationInfo.stationType || !stationInfo.businessType || !stationInfo.stationContactNumber || !stationInfo.address || !stationInfo.timeZone)) {
      throw createHttpError('Missing mandatory station fields: stationType, businessType, stationContactNumber, address, and timeZone are required (*)', 400);
    }

    const mergedDocs = {};
    for (const [k, v] of Object.entries(uploadedFiles)) {
      const val = this._processDocValue(v, k);
      if (val) mergedDocs[k] = val;
    }
    const docs = this._extractAndSaveDocuments(body, ownerInfo);
    for (const [k, v] of Object.entries(docs)) {
      const val = this._processDocValue(v, k);
      if (val) mergedDocs[k] = val;
    }

    ownerInfo.documents = { ...(ownerInfo.documents || {}), ...mergedDocs };
    for (const [k, v] of Object.entries(mergedDocs)) {
      ownerInfo[k] = v;
      ownerInfo.documents[k] = v;
    }
    if (mergedDocs.stationPhoto) stationInfo.stationPhoto = mergedDocs.stationPhoto;
    if (mergedDocs.chargerPhoto) chargerInfo.chargerPhoto = mergedDocs.chargerPhoto;

    const contactPerson = this._extractContactPerson(ownerInfo, body);
    if (contactPerson) ownerInfo.contactPerson = contactPerson;

    let connectors = chargerInfo?.connectors || [];
    if (!Array.isArray(connectors) || connectors.length === 0) {
      connectors = [{
        connectorNumber: 1,
        connectorName: 'Gun 1 (Default)',
        connectorType: chargerInfo?.chargerStandard || chargerInfo?.connectorType || 'CCS2',
        connectorMaxPower: chargerInfo?.maxPowerOutput || 60,
        connectorCurrentType: chargerInfo?.outputType || 'DC',
      }];
    } else if (connectors.length > 2) {
      throw createHttpError('Validation Error: User can add a maximum of 2 connectors (1 is default).', 400);
    }

    const sanitizedChargerInfo = { ...(chargerInfo || {}), connectors, numberOfConnectors: connectors.length };
    const requestId = targetStation
      ? `CRM-CHG-${Date.now().toString().slice(-4)}${Math.floor(100 + Math.random() * 900)}`
      : `CRM-REQ-${Date.now().toString().slice(-4)}${Math.floor(100 + Math.random() * 900)}`;

    const resolvedStationName = targetStation?.name || stationInfo.stationName || body.stationName ||
      (sanitizedChargerInfo?.chargerName ? `${sanitizedChargerInfo.chargerName} Station` : `${stationInfo.stationType} Station`);
    stationInfo.stationName = resolvedStationName;

    const crmRequest = await CrmOnboardingRequest.create({
      id: requestId,
      status: 'Pending',
      ownerName: ownerInfo?.ownerName || targetStation?.ownerName || body.ownerName || '',
      email: ownerInfo?.email || ownerInfo?.emailId || body.email || '',
      mobile: ownerInfo?.mobile || ownerInfo?.mobileNumber || body.mobile || '',
      businessName: ownerInfo?.businessName || body.businessName || '',
      businessType: ownerInfo?.businessType || stationInfo?.businessType || body.businessType || '',
      stationName: resolvedStationName,
      city: stationInfo?.city || body.city || ownerInfo?.city || '',
      state: stationInfo?.state || body.state || ownerInfo?.state || '',
      stationInfo,
      chargerInfo: sanitizedChargerInfo,
      ownerInfo: ownerInfo || {},
      createdStationId: targetStation ? targetStation.id : null,
      tenantId: 1,
    });

    const isChargerOnly = Boolean(targetStation);
    this._emitSocketNotification({
      id: isChargerOnly ? `NOTIF-CHG-${crmRequest.id}` : `NOTIF-CRM-${crmRequest.id}`,
      title: isChargerOnly ? 'New Charger Addition Request' : 'New CRM Onboarding Request',
      message: isChargerOnly
        ? `Charger addition request received for station "${targetStation.name || targetStation.id}" (Charger: "${sanitizedChargerInfo?.chargerName || 'Charger'}"). Pending Super Admin approval.`
        : `CRM onboarding request received for "${crmRequest.stationName || crmRequest.businessName || crmRequest.ownerName || crmRequest.id}" (${crmRequest.city || 'N/A'}). Pending Super Admin approval.`,
      desc: isChargerOnly
        ? `Charger addition request received for station "${targetStation.name || targetStation.id}" (Charger: "${sanitizedChargerInfo?.chargerName || 'Charger'}"). Pending Super Admin approval.`
        : `CRM onboarding request received for "${crmRequest.stationName || crmRequest.businessName || crmRequest.ownerName || crmRequest.id}" (${crmRequest.city || 'N/A'}). Pending Super Admin approval.`,
      type: isChargerOnly ? 'crm_charger_request' : 'crm_onboarding',
      category: 'crm',
      targetRole: 'SUPER_ADMIN',
      route: isChargerOnly ? '/admin/charger-requests' : '/admin/crm-requests',
      requestId: crmRequest.id,
      stationId: targetStation ? targetStation.id : undefined,
      createdAt: new Date().toISOString(),
      isNew: true,
    });

    return {
      success: true,
      message: 'Onboarding request submitted successfully. It has been routed to Super Admin for approval.',
      requestId: crmRequest.id,
      status: crmRequest.status,
      data: this._formatCrmRequestResponse(crmRequest, req),
    };
  }

  async patchCrmOnboardingRequest(req) {
    const { CrmOnboardingRequest, Notification } = this.models;
    const id = req?.params?.id;
    const { body, uploadedFiles } = await this._extractMultipartOrBody(req);

    const crmReq = await CrmOnboardingRequest.findByPk(id);
    if (!crmReq) throw createHttpError(`CRM onboarding request with ID "${id}" was not found.`, 404);

    const updatedStationInfo = { ...(crmReq.stationInfo || {}), ...(body.stationInfo || {}) };
    const updatedChargerInfo = { ...(crmReq.chargerInfo || {}), ...(body.chargerInfo || {}) };
    const updatedOwnerInfo = { ...(crmReq.ownerInfo || {}), ...(body.ownerInfo || {}) };

    const flatStationKeys = [
      'address', 'stationType', 'businessType', 'timeZone', 'stationContactNumber', 'contactNumber',
      'street', 'latitude', 'longitude', 'lat', 'lng', 'pincode', 'open24x7', 'openingHours', 'closingHours',
      'openTime', 'closeTime', 'stationName', 'name', 'operationalStatus', 'priceDC', 'priceAC',
      'parkingFeePerHour', 'sessionFee', 'convenienceFee', 'gstPercent', 'platformCommission',
      'hasCustomCommission', 'tariffPlanId', 'totalSlots', 'facilities', 'isFastCharging',
    ];
    for (const k of flatStationKeys) if (body[k] !== undefined) updatedStationInfo[k] = body[k];
    if (body.businessType) updatedStationInfo.businessType = body.businessType;
    if (body.city) updatedStationInfo.city = body.city;
    if (body.state) updatedStationInfo.state = body.state;

    const flatChargerKeys = [
      'chargerName', 'name', 'serialNumber', 'manufacturer', 'model', 'chargerStandard',
      'maxPowerOutput', 'power', 'outputType', 'connectors', 'ipRating', 'ikRating',
      'minTemperature', 'maxTemperature', 'coolingType', 'noiseLevel', 'pricingModel',
      'baySpot', 'bayParkingSpot', 'floorLevel', 'additionalFeatures', 'inputVoltage',
      'frequency', 'phaseType', 'powerFactor', 'powerEfficiency', 'idleFee', 'gracePeriod',
      'status', 'installationDate', 'description', 'chargerType',
    ];
    for (const k of flatChargerKeys) if (body[k] !== undefined) updatedChargerInfo[k] = body[k];

    const flatOwnerKeys = [
      'ownerName', 'name', 'businessName', 'company', 'email', 'mobile', 'phone',
      'panNumber', 'pan', 'gstNumber', 'gstin', 'cinNumber', 'industryType',
      'bankName', 'accountNumber', 'ifscCode', 'ifsc', 'accountHolderName',
      'accountHolder', 'accountName', 'branchName', 'accountType', 'upiId', 'pincode', 'address',
    ];
    for (const k of flatOwnerKeys) if (body[k] !== undefined) updatedOwnerInfo[k] = body[k];
    if (body.businessType) updatedOwnerInfo.businessType = body.businessType;
    if (body.city) updatedOwnerInfo.city = body.city;
    if (body.state) updatedOwnerInfo.state = body.state;

    const mergedDocs = {};
    for (const container of [crmReq.ownerInfo?.documents, crmReq.ownerInfo?.kycDocuments, crmReq.ownerInfo, crmReq.stationInfo, crmReq.chargerInfo]) {
      if (!container || typeof container !== 'object') continue;
      for (const [k, v] of Object.entries(container)) {
        if (!v || typeof v !== 'string') continue;
        const val = this._processDocValue(v, k);
        if (val) {
          const normKey = this._normalizeDocKey(k);
          if (!mergedDocs[normKey]) mergedDocs[normKey] = val;
          if (!mergedDocs[k]) mergedDocs[k] = val;
        }
      }
    }
    if (crmReq.stationInfo?.stationPhoto) mergedDocs.stationPhoto = this._processDocValue(crmReq.stationInfo.stationPhoto, 'stationPhoto') || mergedDocs.stationPhoto;
    if (crmReq.chargerInfo?.chargerPhoto) mergedDocs.chargerPhoto = this._processDocValue(crmReq.chargerInfo.chargerPhoto, 'chargerPhoto') || mergedDocs.chargerPhoto;

    if (mergedDocs.panCard) { mergedDocs.panDoc = mergedDocs.panCard; mergedDocs.pan = mergedDocs.panCard; }
    if (mergedDocs.aadhaarCard) { mergedDocs.aadhaarDoc = mergedDocs.aadhaarCard; mergedDocs.aadhaar = mergedDocs.aadhaarCard; mergedDocs.aadharCard = mergedDocs.aadhaarCard; mergedDocs.aadharDoc = mergedDocs.aadhaarCard; }
    if (mergedDocs.addressProof) { mergedDocs.electricityBillDoc = mergedDocs.addressProof; mergedDocs.electricityBill = mergedDocs.addressProof; mergedDocs.addressDoc = mergedDocs.addressProof; }
    if (mergedDocs.cancelledCheque) { mergedDocs.chequeDoc = mergedDocs.cancelledCheque; mergedDocs.cheque = mergedDocs.cancelledCheque; mergedDocs.bankProof = mergedDocs.cancelledCheque; }
    if (mergedDocs.passbook) mergedDocs.passbookDoc = mergedDocs.passbook;
    if (mergedDocs.gstCertificate) { mergedDocs.gstDoc = mergedDocs.gstCertificate; mergedDocs.gst = mergedDocs.gstCertificate; }
    if (mergedDocs.incorporationCertificate) { mergedDocs.cinDoc = mergedDocs.incorporationCertificate; mergedDocs.cin = mergedDocs.incorporationCertificate; mergedDocs.cinCertificate = mergedDocs.incorporationCertificate; }
    if (mergedDocs.tradeLicense) mergedDocs.tradeDoc = mergedDocs.tradeLicense;
    if (mergedDocs.ownerPhoto) { mergedDocs.photo = mergedDocs.ownerPhoto; mergedDocs.profilePhoto = mergedDocs.ownerPhoto; }
    if (mergedDocs.identityProof) { mergedDocs.idProof = mergedDocs.identityProof; mergedDocs.identityDoc = mergedDocs.identityProof; }

    for (const src of [
      this._extractAndSaveDocuments(body, updatedOwnerInfo),
      uploadedFiles,
      { ...(body.documents || {}), ...(body.ownerInfo?.documents || {}), ...(body.kycDocuments || {}), ...(body.uploadedFiles || {}) },
    ]) {
      for (const [k, v] of Object.entries(src)) {
        const val = this._processDocValue(v, k);
        if (val) {
          mergedDocs[k] = val;
          mergedDocs[this._normalizeDocKey(k)] = val;
        }
      }
    }

    updatedOwnerInfo.documents = { ...(crmReq.ownerInfo?.documents || {}), ...mergedDocs };
    for (const [k, v] of Object.entries(mergedDocs)) {
      if (v) {
        updatedOwnerInfo[k] = v;
        updatedOwnerInfo.documents[k] = v;
      }
    }
    if (mergedDocs.stationPhoto) updatedStationInfo.stationPhoto = mergedDocs.stationPhoto;
    if (mergedDocs.chargerPhoto) updatedChargerInfo.chargerPhoto = mergedDocs.chargerPhoto;

    const contactPerson = this._extractContactPerson(updatedOwnerInfo, body);
    if (contactPerson) updatedOwnerInfo.contactPerson = contactPerson;

    if (body.chargerInfo?.connectors || body.connectors) {
      const rawConnectors = body.chargerInfo?.connectors || body.connectors;
      if (!Array.isArray(rawConnectors) || rawConnectors.length > 2) {
        throw createHttpError('Validation Error: User can add a maximum of 2 connectors (1 is default).', 400);
      }
      updatedChargerInfo.connectors = rawConnectors;
      updatedChargerInfo.numberOfConnectors = rawConnectors.length;
    }

    if (body.ownerName) updatedOwnerInfo.ownerName = body.ownerName;
    if (body.businessName) updatedOwnerInfo.businessName = body.businessName;
    if (body.email) updatedOwnerInfo.email = body.email;
    if (body.mobile) updatedOwnerInfo.mobile = body.mobile;
    if (body.city) { updatedOwnerInfo.city = body.city; updatedStationInfo.city = body.city; }
    if (body.state) { updatedOwnerInfo.state = body.state; updatedStationInfo.state = body.state; }
    if (body.stationName) updatedStationInfo.stationName = body.stationName;
    if (body.businessType) { updatedOwnerInfo.businessType = body.businessType; updatedStationInfo.businessType = body.businessType; }

    const ownerName = body.ownerName || updatedOwnerInfo.ownerName || crmReq.ownerName || '';
    const email = body.email || updatedOwnerInfo.email || updatedOwnerInfo.emailId || crmReq.email || '';
    const mobile = body.mobile || updatedOwnerInfo.mobile || updatedOwnerInfo.mobileNumber || crmReq.mobile || '';
    const businessName = body.businessName || updatedOwnerInfo.businessName || crmReq.businessName || '';
    const businessType = body.businessType || updatedOwnerInfo.businessType || updatedStationInfo.businessType || crmReq.businessType || '';
    const stationName = body.stationName || updatedStationInfo.stationName || (updatedChargerInfo?.chargerName ? `${updatedChargerInfo.chargerName} Station` : crmReq.stationName);
    updatedStationInfo.stationName = stationName;
    const city = body.city || updatedOwnerInfo.city || updatedStationInfo.city || crmReq.city || '';
    const state = body.state || updatedOwnerInfo.state || updatedStationInfo.state || crmReq.state || '';

    const isRejected = String(crmReq.status || '').toLowerCase() === 'rejected';
    const isExplicitApproved = String(body.status || '').toLowerCase() === 'approved';
    let newStatus = 'Pending';
    if (isExplicitApproved) newStatus = 'Approved';
    else if (!isRejected && body.status && String(body.status).toLowerCase() !== 'rejected') newStatus = body.status;

    const updateData = {
      stationInfo: updatedStationInfo,
      chargerInfo: updatedChargerInfo,
      ownerInfo: updatedOwnerInfo,
      ownerName,
      email,
      mobile,
      businessName,
      businessType,
      stationName,
      city,
      state,
      status: newStatus,
      ...(newStatus === 'Pending' ? { rejectionReason: null, rejectionFeedback: null, actionAt: null, actionBy: null } : {}),
    };

    const updatedCrmReq = await CrmOnboardingRequest.updateByPk(crmReq.id, updateData);

    const notifPayload = {
      id: `NOTIF-ONB-UPD-${crmReq.id}`,
      title: isRejected ? 'Rejected Onboarding Request Resubmitted' : 'Onboarding Request Form Updated',
      message: isRejected
        ? `Rejected onboarding request "${stationName || crmReq.id}" was updated and resubmitted by CRM. Super Admin review pending.`
        : `Onboarding request "${stationName || crmReq.id}" was updated. Status: ${newStatus}. Super Admin review pending.`,
      desc: isRejected
        ? `Rejected onboarding request "${stationName || crmReq.id}" was updated and resubmitted by CRM. Super Admin review pending.`
        : `Onboarding request "${stationName || crmReq.id}" was updated. Status: ${newStatus}. Super Admin review pending.`,
      type: 'crm_onboarding_update',
      category: 'crm',
      entityType: 'onboarding_update',
      entityId: crmReq.id,
      priority: 'high',
      read: false,
      isRead: false,
      targetAudience: 'SUPER_ADMIN',
    };
    await Notification.create(notifPayload).catch(() => null);
    this._emitSocketNotification(notifPayload);

    const formatted = this._formatCrmRequestResponse(updatedCrmReq || crmReq, req);
    return {
      success: true,
      message: 'CRM onboarding request form updated successfully.',
      requestId: crmReq.id,
      status: (updatedCrmReq || crmReq).status,
      data: formatted,
      ...formatted,
    };
  }

  async getSuperadminCrmRequests(req) {
    const { CrmOnboardingRequest } = this.models;
    const role = await this._extractUserRole(req);
    if (!['SUPER_ADMIN', 'SUPERADMIN'].includes(role)) {
      throw createHttpError('Access restricted: Only Super Admin can view CRM onboarding requests.', 403);
    }

    const q = req?.query || {};
    const where = {};
    if (q.status && q.status !== 'All' && q.status !== 'all') where.status = q.status;
    if (q.city) where.city = { [Op.iLike]: `%${q.city}%` };
    if (q.type || q.requestType) {
      const reqT = String(q.type || q.requestType).toUpperCase();
      if (reqT === 'UPDATE_CHARGER' || reqT === 'CHARGER_UPDATE') where.id = { [Op.iLike]: 'CRM-CHG-UPD-%' };
      else if (reqT === 'ADD_CHARGER') where.id = { [Op.and]: [{ [Op.iLike]: 'CRM-CHG-%' }, { [Op.notILike]: 'CRM-CHG-UPD-%' }] };
      else if (reqT === 'UPDATE_STATION' || reqT === 'STATION_UPDATE') where.id = { [Op.iLike]: 'CRM-STN-UPD-%' };
      else if (reqT === 'UPDATE_OWNER' || reqT === 'OWNER_UPDATE') where.id = { [Op.iLike]: 'CRM-OWN-UPD-%' };
      else if (reqT === 'FULL_ONBOARDING' || reqT === 'STATION_ONBOARDING') where.id = { [Op.iLike]: 'CRM-REQ-%' };
    }
    if (q.search) {
      const s = `%${q.search}%`;
      where[Op.or] = [
        { id: { [Op.iLike]: s } }, { ownerName: { [Op.iLike]: s } }, { businessName: { [Op.iLike]: s } },
        { mobile: { [Op.iLike]: s } }, { email: { [Op.iLike]: s } }, { city: { [Op.iLike]: s } }, { stationName: { [Op.iLike]: s } },
      ];
    }

    const page = Math.max(1, parseInt(q.page || '1', 10));
    const limit = Math.max(1, parseInt(q.limit || '50', 10));
    const offset = (page - 1) * limit;

    const [allRows, { count, rows }] = await Promise.all([
      CrmOnboardingRequest.findAll({ attributes: ['id', 'status'] }).catch(() => []),
      CrmOnboardingRequest.findAndCountAll({ where, order: [['createdAt', 'DESC']], limit, offset }),
    ]);
    const typeCounts = this._buildCrmTypeCounts(allRows);
    return {
      success: true,
      total: count,
      page,
      limit,
      counts: typeCounts,
      typeCounts,
      data: rows.map((r) => this._formatCrmRequestResponse(r, req)),
    };
  }

  async getSuperadminCrmRequestById(req) {
    const { CrmOnboardingRequest } = this.models;
    const role = await this._extractUserRole(req);
    if (!['SUPER_ADMIN', 'SUPERADMIN'].includes(role)) {
      throw createHttpError('Access restricted: Only Super Admin can view CRM onboarding requests.', 403);
    }
    const crmReq = await CrmOnboardingRequest.findByPk(req?.params?.id);
    if (!crmReq) throw createHttpError('CRM request not found', 404);
    const formatted = this._formatCrmRequestResponse(crmReq, req);
    return { success: true, data: formatted, ...formatted };
  }

  async handleSuperadminCrmRequestAction(req) {
    const { CrmOnboardingRequest, Station, User, Charger } = this.models;
    const role = await this._extractUserRole(req);
    if (!['SUPER_ADMIN', 'SUPERADMIN'].includes(role)) {
      throw createHttpError('Access restricted: Only Super Admin can approve or reject CRM requests.', 403);
    }

    const authUser = this._extractUserObj(req);
    const id = req?.params?.id;
    const body = req?.body || {};
    let action = String(body.action || '').toLowerCase();
    if (!action && String(req?.originalUrl || req?.url || '').includes('/reject')) {
      action = 'reject';
    }

    const crmReq = await CrmOnboardingRequest.findByPk(id);
    if (!crmReq) throw createHttpError('CRM request not found', 404);

    if (action === 'approve') {
      const stationInfo = crmReq.stationInfo || {};
      const chargerInfo = crmReq.chargerInfo || {};
      const ownerInfo = crmReq.ownerInfo || {};

      let reqType = stationInfo.requestType || ownerInfo.requestType || chargerInfo.requestType || '';
      const idUpper = String(crmReq.id || '').toUpperCase();
      if (!reqType) {
        if (idUpper.startsWith('CRM-CHG-UPD-') || idUpper.startsWith('CRM-CHG-UPDATE-')) reqType = 'UPDATE_CHARGER';
        else if (idUpper.startsWith('CRM-CHG-')) reqType = 'ADD_CHARGER';
        else if (idUpper.startsWith('CRM-STN-UPD-') || idUpper.startsWith('CRM-STN-')) reqType = 'UPDATE_STATION';
        else if (idUpper.startsWith('CRM-OWN-UPD-') || idUpper.startsWith('CRM-OWN-')) reqType = 'UPDATE_OWNER';
        else reqType = 'FULL_ONBOARDING';
      }

      if (reqType === 'UPDATE_STATION') {
        const targetStationId = crmReq.createdStationId || stationInfo.stationId || stationInfo.id;
        let targetStation = targetStationId ? await Station.findByPk(targetStationId).catch(() => null) : null;
        if (targetStation) {
          const patch = { status: 'approved' };
          if (stationInfo.stationName || stationInfo.name) patch.name = stationInfo.stationName || stationInfo.name;
          if (stationInfo.address) patch.address = stationInfo.address;
          if (stationInfo.city) patch.city = stationInfo.city;
          if (stationInfo.state) patch.state = stationInfo.state;
          if (stationInfo.pincode) patch.pincode = stationInfo.pincode;
          if (stationInfo.stationContactNumber || stationInfo.contactNumber) patch.contactNumber = stationInfo.stationContactNumber || stationInfo.contactNumber;
          if (stationInfo.latitude != null && stationInfo.latitude !== '') patch.lat = Number(stationInfo.latitude);
          if (stationInfo.longitude != null && stationInfo.longitude !== '') patch.lng = Number(stationInfo.longitude);
          if (stationInfo.priceDC !== undefined && stationInfo.priceDC !== '') patch.priceDC = Number(stationInfo.priceDC);
          if (stationInfo.priceAC !== undefined && stationInfo.priceAC !== '') patch.priceAC = Number(stationInfo.priceAC);
          if (stationInfo.parkingFeePerHour !== undefined && stationInfo.parkingFeePerHour !== '') patch.parkingFeePerHour = Number(stationInfo.parkingFeePerHour);
          if (stationInfo.sessionFee !== undefined && stationInfo.sessionFee !== '') patch.sessionFee = Number(stationInfo.sessionFee);
          if (stationInfo.convenienceFee !== undefined && stationInfo.convenienceFee !== '') patch.convenienceFee = Number(stationInfo.convenienceFee);
          if (stationInfo.gstPercent !== undefined && stationInfo.gstPercent !== '') patch.gstPercent = Number(stationInfo.gstPercent);
          if (stationInfo.platformCommission !== undefined && stationInfo.platformCommission !== '') patch.platformCommission = Number(stationInfo.platformCommission);
          if (stationInfo.openingHours || stationInfo.openTime) patch.openTime = stationInfo.openingHours || stationInfo.openTime;
          if (stationInfo.closingHours || stationInfo.closeTime) patch.closeTime = stationInfo.closingHours || stationInfo.closeTime;
          if (stationInfo.totalSlots !== undefined && stationInfo.totalSlots !== '') patch.totalSlots = Number(stationInfo.totalSlots);
          if (stationInfo.facilities) patch.facilities = stationInfo.facilities;
          if (stationInfo.stationPhoto) patch.image = stationInfo.stationPhoto;
          targetStation = await Station.updateByPk(targetStation.id, patch);
        }

        await CrmOnboardingRequest.updateByPk(crmReq.id, {
          status: 'Approved',
          actionBy: authUser?.id || authUser?.name || 'Super Admin',
          actionAt: new Date(),
        });

        return {
          success: true,
          message: `Station "${targetStation?.name || targetStationId}" updated successfully in database.`,
          data: { requestId: crmReq.id, status: 'Approved', requestType: 'UPDATE_STATION', updatedStationId: targetStation?.id },
        };
      }

      if (reqType === 'UPDATE_OWNER') {
        const targetOwnerId = crmReq.createdOwnerId || ownerInfo.ownerId || ownerInfo.id;
        let targetUser = targetOwnerId ? await User.findByPk(targetOwnerId).catch(() => null) : null;
        if (!targetUser && (crmReq.email || ownerInfo.email)) targetUser = await User.findOne({ where: { email: crmReq.email || ownerInfo.email } }).catch(() => null);
        if (!targetUser && (crmReq.mobile || ownerInfo.mobile)) targetUser = await User.findOne({ where: { mobile: crmReq.mobile || ownerInfo.mobile } }).catch(() => null);

        if (targetUser) {
          const patch = {};
          if (ownerInfo.ownerName || ownerInfo.name) patch.name = ownerInfo.ownerName || ownerInfo.name;
          if (ownerInfo.email) patch.email = ownerInfo.email;
          if (ownerInfo.mobile || ownerInfo.phone) patch.mobile = ownerInfo.mobile || ownerInfo.phone;
          if (ownerInfo.businessName || ownerInfo.company) {
            patch.businessName = ownerInfo.businessName || ownerInfo.company;
            patch.company = ownerInfo.company || ownerInfo.businessName;
          }
          if (ownerInfo.businessType) patch.businessType = ownerInfo.businessType;
          if (ownerInfo.city) patch.city = ownerInfo.city;
          if (ownerInfo.state) patch.state = ownerInfo.state;
          if (ownerInfo.address) patch.address = ownerInfo.address;
          if (ownerInfo.pincode) patch.pincode = ownerInfo.pincode;
          if (ownerInfo.cinNumber) patch.cinNumber = ownerInfo.cinNumber;
          if (ownerInfo.industryType) patch.industryType = ownerInfo.industryType;
          if (ownerInfo.gstNumber || ownerInfo.gstin) patch.gstin = ownerInfo.gstNumber || ownerInfo.gstin;
          if (ownerInfo.panNumber || ownerInfo.pan) patch.pan = ownerInfo.panNumber || ownerInfo.pan;
          if (ownerInfo.accountHolderName || ownerInfo.accountHolder) {
            patch.accountHolder = ownerInfo.accountHolderName || ownerInfo.accountHolder;
            patch.accountName = ownerInfo.accountHolderName || ownerInfo.accountHolder;
          }
          if (ownerInfo.bankName) patch.bankName = ownerInfo.bankName;
          if (ownerInfo.accountNumber) patch.accountNumber = ownerInfo.accountNumber;
          if (ownerInfo.ifscCode || ownerInfo.ifsc) patch.ifsc = ownerInfo.ifscCode || ownerInfo.ifsc;
          if (ownerInfo.branchName) patch.branchName = ownerInfo.branchName;
          if (ownerInfo.accountType) patch.accountType = ownerInfo.accountType;
          if (ownerInfo.upiId) patch.upiId = ownerInfo.upiId;
          const docs = ownerInfo.documents || ownerInfo;
          if (docs.panCard || docs.panDoc || docs.pan) patch.panCard = docs.panCard || docs.panDoc || docs.pan;
          if (docs.aadhaarCard || docs.aadhaarDoc || docs.aadhaar || docs.aadharCard) patch.aadhaarCard = docs.aadhaarCard || docs.aadhaarDoc || docs.aadhaar || docs.aadharCard;
          if (docs.addressProof || docs.electricityBillDoc || docs.electricityBill || docs.addressDoc) patch.addressProof = docs.addressProof || docs.electricityBillDoc || docs.electricityBill || docs.addressDoc;
          if (docs.ownerPhoto || docs.photo || docs.profilePhoto) patch.photo = docs.ownerPhoto || docs.photo || docs.profilePhoto;
          if (docs.identityProof || docs.idProof) patch.identityProof = docs.identityProof || docs.idProof;
          if (docs.gstCertificate || docs.gstDoc || docs.gst) patch.gstCertificate = docs.gstCertificate || docs.gstDoc || docs.gst;
          if (docs.incorporationCertificate || docs.cinDoc || docs.cin || docs.cinCertificate) patch.incorporationCertificate = docs.incorporationCertificate || docs.cinDoc || docs.cin || docs.cinCertificate;
          if (docs.tradeLicense || docs.tradeDoc) patch.tradeLicense = docs.tradeLicense || docs.tradeDoc;
          if (docs.cancelledCheque || docs.chequeDoc || docs.cheque || docs.bankProof || docs.passbook) patch.cancelledCheque = docs.cancelledCheque || docs.chequeDoc || docs.cheque || docs.bankProof || docs.passbook;
          if (ownerInfo.contactPerson) patch.contacts = [ownerInfo.contactPerson];

          if (Object.keys(patch).length > 0) targetUser = await User.updateByPk(targetUser.id, patch);
        }

        await CrmOnboardingRequest.updateByPk(crmReq.id, {
          status: 'Approved',
          actionBy: authUser?.id || authUser?.name || 'Super Admin',
          actionAt: new Date(),
          createdOwnerId: targetUser ? targetUser.id : (crmReq.createdOwnerId || null),
        });

        return {
          success: true,
          message: `Station Owner "${targetUser?.name || targetOwnerId}" profile and KYC documents updated successfully in database.`,
          data: { requestId: crmReq.id, status: 'Approved', requestType: 'UPDATE_OWNER', updatedOwnerId: targetUser?.id },
        };
      }

      if (reqType === 'UPDATE_CHARGER') {
        const targetChargerId = crmReq.createdChargerId || chargerInfo.targetChargerId || chargerInfo.chargerId || chargerInfo.id || chargerInfo.serialNumber;
        let targetCharger = null;
        if (targetChargerId) {
          targetCharger = await Charger.findByPk(targetChargerId).catch(() => null);
          if (!targetCharger) {
            targetCharger = await Charger.findOne({ where: { serialNumber: targetChargerId } }).catch(() => null)
              || await Charger.findOne({ where: { ocppId: targetChargerId } }).catch(() => null);
          }
        }
        if (targetCharger) {
          const patch = {};
          if (chargerInfo.chargerName || chargerInfo.name) patch.name = chargerInfo.chargerName || chargerInfo.name;
          if (chargerInfo.manufacturer || chargerInfo.brand) patch.manufacturer = chargerInfo.manufacturer || chargerInfo.brand;
          if (chargerInfo.model) patch.model = chargerInfo.model;
          if (chargerInfo.serialNumber) patch.serialNumber = chargerInfo.serialNumber;
          if (chargerInfo.outputType) patch.outputType = chargerInfo.outputType;
          if (chargerInfo.chargerType || chargerInfo.type) patch.type = chargerInfo.chargerType || chargerInfo.type;
          if (chargerInfo.chargerStandard || chargerInfo.connectorStandard) {
            patch.connectorStandard = chargerInfo.chargerStandard || chargerInfo.connectorStandard;
            patch.connectorType = chargerInfo.chargerStandard || chargerInfo.connectorStandard;
          }
          if (chargerInfo.maxPowerOutput !== undefined && chargerInfo.maxPowerOutput !== '') patch.power = Number(chargerInfo.maxPowerOutput);
          else if (chargerInfo.power !== undefined && chargerInfo.power !== '') patch.power = Number(chargerInfo.power);
          if (chargerInfo.ipRating) patch.ipRating = chargerInfo.ipRating;
          if (chargerInfo.ikRating) patch.ikRating = chargerInfo.ikRating;
          if (chargerInfo.minTemperature !== undefined && chargerInfo.minTemperature !== '') patch.minTemp = Number(chargerInfo.minTemperature);
          if (chargerInfo.maxTemperature !== undefined && chargerInfo.maxTemperature !== '') patch.maxTemp = Number(chargerInfo.maxTemperature);
          if (chargerInfo.efficiency !== undefined && chargerInfo.efficiency !== '') patch.efficiency = Number(chargerInfo.efficiency);
          if (chargerInfo.coolingType) patch.coolingType = chargerInfo.coolingType;
          if (chargerInfo.noiseLevel) patch.noiseLevel = chargerInfo.noiseLevel;
          if (chargerInfo.additionalFeatures) patch.additionalFeatures = chargerInfo.additionalFeatures;
          if (chargerInfo.inputVoltage !== undefined && chargerInfo.inputVoltage !== '') patch.inputVoltage = Number(chargerInfo.inputVoltage);
          if (chargerInfo.frequency !== undefined && chargerInfo.frequency !== '') patch.frequency = Number(chargerInfo.frequency);
          if (chargerInfo.phaseType) patch.phaseType = chargerInfo.phaseType;
          if (chargerInfo.powerFactor !== undefined && chargerInfo.powerFactor !== '') patch.powerFactor = Number(chargerInfo.powerFactor);
          if (chargerInfo.powerEfficiency !== undefined && chargerInfo.powerEfficiency !== '') patch.powerEfficiency = Number(chargerInfo.powerEfficiency);
          if (chargerInfo.baySpot || chargerInfo.bayParkingSpot) patch.baySpot = chargerInfo.baySpot || chargerInfo.bayParkingSpot;
          if (chargerInfo.floorLevel) patch.floorLevel = chargerInfo.floorLevel;
          if (chargerInfo.pricingModel) patch.pricingModel = chargerInfo.pricingModel;
          if (chargerInfo.pricePerUnit !== undefined && chargerInfo.pricePerUnit !== '') patch.pricePerUnit = Number(chargerInfo.pricePerUnit);
          if (chargerInfo.idleFee !== undefined && chargerInfo.idleFee !== '') patch.idleFee = Number(chargerInfo.idleFee);
          if (chargerInfo.gracePeriod !== undefined && chargerInfo.gracePeriod !== '') patch.gracePeriod = Number(chargerInfo.gracePeriod);
          if (Array.isArray(chargerInfo.connectors)) {
            patch.connectors = chargerInfo.connectors;
            patch.numberOfConnectors = chargerInfo.connectors.length;
          }
          if (chargerInfo.chargerPhoto || chargerInfo.image) patch.image = chargerInfo.chargerPhoto || chargerInfo.image;
          if (Object.keys(patch).length > 0) targetCharger = await Charger.updateByPk(targetCharger.id, patch);
        }

        await CrmOnboardingRequest.updateByPk(crmReq.id, {
          status: 'Approved',
          actionBy: authUser?.id || authUser?.name || 'Super Admin',
          actionAt: new Date(),
        });

        return {
          success: true,
          message: `Charger "${targetCharger?.name || targetChargerId}" updated successfully in database.`,
          data: {
            requestId: crmReq.id,
            status: 'Approved',
            requestType: 'UPDATE_CHARGER',
            updatedChargerId: targetCharger?.id,
            stationId: targetCharger?.stationId,
          },
        };
      }

      // Default: FULL_ONBOARDING or ADD_CHARGER
      let ownerUser = null;
      const ownerEmail = ownerInfo.email || ownerInfo.emailId || '';
      const ownerMobile = ownerInfo.mobile || ownerInfo.mobileNumber || '';
      if (ownerEmail) ownerUser = await User.findOne({ where: { email: ownerEmail } }).catch(() => null);
      if (!ownerUser && ownerMobile) ownerUser = await User.findOne({ where: { mobile: ownerMobile } }).catch(() => null);

      if (!ownerUser) {
        const ownerId = `OWN-${Date.now().toString().slice(-4)}${Math.floor(100 + Math.random() * 900)}`;
        ownerUser = await User.create({
          id: ownerId,
          name: ownerInfo.ownerName || 'Station Owner',
          email: ownerEmail || `${ownerId.toLowerCase()}@crm-partner.com`,
          mobile: ownerMobile,
          businessName: ownerInfo.businessName || '',
          businessType: ownerInfo.businessType || stationInfo.businessType || '',
          role: 'STATION_OWNER',
          status: 'Active',
          city: ownerInfo.city || stationInfo.city || '',
          state: ownerInfo.state || stationInfo.state || '',
          address: ownerInfo.businessAddress || stationInfo.address || '',
          pincode: ownerInfo.pincode || stationInfo.pincode || '',
          cinNumber: ownerInfo.cinNumber || '',
          industryType: ownerInfo.industryType || '',
          gstin: ownerInfo.gstNumber || ownerInfo.gstin || '',
          pan: ownerInfo.panNumber || ownerInfo.pan || '',
          panCard: ownerInfo.panCard || '',
          aadhaarCard: ownerInfo.aadhaarCard || '',
          addressProof: ownerInfo.addressProof || '',
          photo: ownerInfo.ownerPhoto || '',
          identityProof: ownerInfo.identityProof || '',
          gstCertificate: ownerInfo.gstCertificate || '',
          incorporationCertificate: ownerInfo.incorporationCertificate || '',
          tradeLicense: ownerInfo.tradeLicense || '',
          accountHolder: ownerInfo.accountHolderName || '',
          accountName: ownerInfo.accountHolderName || '',
          accountType: ownerInfo.accountType || 'Current',
          bankName: ownerInfo.bankName || '',
          branchName: ownerInfo.branchName || '',
          accountNumber: ownerInfo.accountNumber || '',
          ifsc: ownerInfo.ifscCode || '',
          micrCode: ownerInfo.micrCode || '',
          cancelledCheque: ownerInfo.cancelledCheque || '',
          upiId: ownerInfo.upiId || '',
          contacts: ownerInfo.contactPerson ? [ownerInfo.contactPerson] : [],
          tenantId: 1,
        }).catch(() => null);
      }

      let finalStationId = crmReq.createdStationId || crmReq.stationInfo?.stationId || '';
      let targetExistingStation = finalStationId ? await Station.findByPk(finalStationId).catch(() => null) : null;
      let newStation = null;
      if (targetExistingStation) {
        await Station.updateByPk(targetExistingStation.id, {
          totalChargers: (Number(targetExistingStation.totalChargers) || 0) + 1,
        }).catch(() => null);
        newStation = targetExistingStation;
        finalStationId = targetExistingStation.id;
      } else {
        const newStationId = `STN-${Date.now().toString().slice(-4)}${Math.floor(100 + Math.random() * 900)}`;
        const stationName = stationInfo.stationName ||
          (chargerInfo.chargerName ? `${chargerInfo.chargerName} Station` : '') ||
          (stationInfo.stationType ? `${stationInfo.stationType} - ${ownerInfo.city || stationInfo.city || 'Station'}` : 'New EV Station');
        newStation = await Station.create({
          id: newStationId,
          name: stationName,
          ownerId: ownerUser ? ownerUser.id : '',
          ownerName: ownerUser ? (ownerUser.name || ownerUser.businessName) : (ownerInfo.ownerName || ''),
          address: stationInfo.address || ownerInfo.businessAddress || '',
          city: stationInfo.city || ownerInfo.city || 'Gurugram',
          state: stationInfo.state || ownerInfo.state || 'Haryana',
          contactNumber: stationInfo.stationContactNumber || ownerMobile || '',
          status: 'approved',
          totalChargers: 1,
          isOpen: true,
          tenantId: '1',
        }).catch(() => null);
        finalStationId = newStation ? newStation.id : newStationId;
      }

      let newChargerId = chargerInfo.chargerId || chargerInfo.id;
      if (!newChargerId || !String(newChargerId).match(/^CHG-/i)) {
        newChargerId = await this._generateNextChargerId();
      }
      const connectors = chargerInfo.connectors || [];
      const newCharger = await Charger.create({
        id: newChargerId,
        stationId: finalStationId,
        name: chargerInfo.chargerName || 'Charger 1',
        manufacturer: chargerInfo.manufacturer || 'Delta Electronics',
        model: chargerInfo.model || 'DC Fast',
        serialNumber: chargerInfo.serialNumber || newChargerId,
        status: 'active',
        installationDate: chargerInfo.installationDate || new Date().toISOString(),
        description: chargerInfo.description || '',
        outputType: chargerInfo.outputType || 'DC',
        connectorStandard: chargerInfo.chargerStandard || 'CCS2',
        power: chargerInfo.maxPowerOutput || 60,
        ipRating: chargerInfo.ipRating || 'IP55',
        ikRating: chargerInfo.ikRating || 'IK10',
        minTemp: chargerInfo.minTemperature || -20,
        maxTemp: chargerInfo.maxTemperature || 55,
        efficiency: chargerInfo.efficiency || 95,
        coolingType: chargerInfo.coolingType || 'Liquid Cooled',
        noiseLevel: chargerInfo.noiseLevel || '< 65 dB',
        additionalFeatures: chargerInfo.additionalFeatures || '',
        inputVoltage: chargerInfo.inputVoltage || 415,
        frequency: chargerInfo.frequency || 50,
        phaseType: chargerInfo.phaseType || '3-Phase',
        powerFactor: chargerInfo.powerFactor || 0.99,
        powerEfficiency: chargerInfo.powerEfficiency || 96.0,
        baySpot: chargerInfo.baySpot || chargerInfo.bayParkingSpot || '',
        floorLevel: chargerInfo.floorLevel || '',
        pricingModel: chargerInfo.pricingModel || 'Per kWh',
        idleFee: chargerInfo.idleFee || 0,
        gracePeriod: chargerInfo.gracePeriod || 15,
        numberOfConnectors: connectors.length || 1,
        connectors,
        tenantId: '1',
      }).catch(() => null);

      await CrmOnboardingRequest.updateByPk(crmReq.id, {
        status: 'Approved',
        actionBy: authUser?.id || authUser?.name || 'Super Admin',
        actionAt: new Date(),
        createdStationId: newStation ? newStation.id : null,
        createdChargerId: newCharger ? newCharger.id : null,
        createdOwnerId: ownerUser ? ownerUser.id : null,
      });

      return {
        success: true,
        message: 'CRM onboarding request approved successfully. Station, Charger, and Owner have been provisioned.',
        data: {
          requestId: crmReq.id,
          status: 'Approved',
          createdOwnerId: ownerUser?.id,
          createdStationId: newStation?.id,
          createdChargerId: newCharger?.id,
        },
      };
    }

    if (action === 'reject') {
      const reason = String(
        body.rejectionReason || body.rejectionFeedback || body.feedback || body.message || body.reason || '',
      ).trim() || 'Rejected by Super Admin';
      const actionAt = new Date();
      await CrmOnboardingRequest.updateByPk(crmReq.id, {
        status: 'Rejected',
        rejectionReason: reason,
        rejectionFeedback: reason,
        actionBy: authUser?.id || authUser?.name || 'Super Admin',
        actionAt,
      });
      setAuditDiff({
        action: 'reject_crm_charger_request',
        targetId: String(crmReq.id),
        before: { status: crmReq.status },
        after: { status: 'Rejected', reason },
      });

      return {
        success: true,
        message: 'CRM onboarding request rejected successfully.',
        data: {
          requestId: crmReq.id,
          status: 'Rejected',
          rejectionReason: reason,
          rejectionFeedback: reason,
          feedback: reason,
          actionBy: authUser?.id || authUser?.name || 'Super Admin',
          actionAt,
        },
      };
    }

    throw createHttpError('Invalid action. Must be "approve" or "reject".', 400);
  }

  async getCrmOnboardingRejectionFeedback(req) {
    const { CrmOnboardingRequest } = this.models;
    const id = req?.params?.id;
    const crmReq = await CrmOnboardingRequest.findByPk(id);
    if (!crmReq) throw createHttpError(`CRM onboarding request with ID "${id}" was not found.`, 404);

    const feedback = crmReq.rejectionFeedback || crmReq.rejectionReason || null;
    const isRejected = String(crmReq.status || '').toLowerCase() === 'rejected';
    return {
      success: true,
      requestId: crmReq.id,
      status: crmReq.status,
      isRejected,
      rejectionReason: feedback,
      rejectionFeedback: feedback,
      feedback,
      message: feedback || (crmReq.status === 'Approved' ? 'Request was approved' : 'Request is pending review'),
      actionBy: crmReq.actionBy || null,
      actionAt: crmReq.actionAt || null,
      ownerName: crmReq.ownerName || crmReq.ownerInfo?.ownerName || '',
      businessName: crmReq.businessName || crmReq.ownerInfo?.businessName || '',
      stationName: crmReq.stationName || crmReq.stationInfo?.stationName || '',
      city: crmReq.city || crmReq.ownerInfo?.city || '',
      email: crmReq.email || crmReq.ownerInfo?.email || '',
      mobile: crmReq.mobile || crmReq.ownerInfo?.mobile || '',
      submittedAt: crmReq.createdAt,
      updatedAt: crmReq.updatedAt,
    };
  }

  async getCrmOnboardingRequests(req) {
    const { CrmOnboardingRequest } = this.models;
    const q = req?.query || {};
    const where = {};
    if (q.status && q.status !== 'All' && q.status !== 'all') where.status = { [Op.iLike]: q.status };
    if (q.city && q.city !== 'All' && q.city !== 'all') where.city = { [Op.iLike]: `%${q.city}%` };
    if (q.type || q.requestType) {
      const reqT = String(q.type || q.requestType).toUpperCase();
      if (reqT === 'UPDATE_CHARGER' || reqT === 'CHARGER_UPDATE') where.id = { [Op.iLike]: 'CRM-CHG-UPD-%' };
      else if (reqT === 'ADD_CHARGER') where.id = { [Op.and]: [{ [Op.iLike]: 'CRM-CHG-%' }, { [Op.notILike]: 'CRM-CHG-UPD-%' }] };
      else if (reqT === 'UPDATE_STATION' || reqT === 'STATION_UPDATE') where.id = { [Op.iLike]: 'CRM-STN-UPD-%' };
      else if (reqT === 'UPDATE_OWNER' || reqT === 'OWNER_UPDATE') where.id = { [Op.iLike]: 'CRM-OWN-UPD-%' };
      else if (reqT === 'FULL_ONBOARDING' || reqT === 'STATION_ONBOARDING') where.id = { [Op.iLike]: 'CRM-REQ-%' };
    }
    if (q.search) {
      const s = `%${q.search}%`;
      where[Op.or] = [
        { id: { [Op.iLike]: s } }, { ownerName: { [Op.iLike]: s } }, { businessName: { [Op.iLike]: s } },
        { mobile: { [Op.iLike]: s } }, { email: { [Op.iLike]: s } }, { city: { [Op.iLike]: s } }, { stationName: { [Op.iLike]: s } },
      ];
    }

    const page = Math.max(1, parseInt(q.page || '1', 10));
    const limit = Math.max(1, parseInt(q.limit || '50', 10));
    const offset = (page - 1) * limit;

    const [allRecords, { count, rows }] = await Promise.all([
      CrmOnboardingRequest.findAll({ attributes: ['id', 'status'] }),
      CrmOnboardingRequest.findAndCountAll({ where, order: [['createdAt', 'DESC']], limit, offset }),
    ]);
    const typeCounts = this._buildCrmTypeCounts(allRecords);
    return {
      success: true,
      total: count,
      page,
      limit,
      counts: { ...typeCounts },
      typeCounts,
      data: rows.map((r) => this._formatCrmRequestResponse(r, req)),
    };
  }

  async getCrmOnboardingRequestById(req) {
    const { CrmOnboardingRequest } = this.models;
    const id = req?.params?.id;
    const crmReq = await CrmOnboardingRequest.findByPk(id);
    if (!crmReq) throw createHttpError(`CRM onboarding request with ID "${id}" was not found.`, 404);
    const formatted = this._formatCrmRequestResponse(crmReq, req);
    return { success: true, data: formatted, ...formatted };
  }

  async getCrmRejectedRequests(req) {
    const { CrmOnboardingRequest } = this.models;
    const q = req?.query || {};
    const where = { status: { [Op.iLike]: 'rejected' } };
    if (q.city) where.city = { [Op.iLike]: `%${q.city}%` };
    if (q.search) {
      const s = `%${q.search}%`;
      where[Op.or] = [
        { id: { [Op.iLike]: s } }, { ownerName: { [Op.iLike]: s } }, { businessName: { [Op.iLike]: s } },
        { mobile: { [Op.iLike]: s } }, { email: { [Op.iLike]: s } }, { city: { [Op.iLike]: s } },
        { rejectionReason: { [Op.iLike]: s } }, { rejectionFeedback: { [Op.iLike]: s } },
      ];
    }
    const page = Math.max(1, parseInt(q.page || '1', 10));
    const limit = Math.max(1, parseInt(q.limit || '50', 10));
    const offset = (page - 1) * limit;

    const { count, rows } = await CrmOnboardingRequest.findAndCountAll({
      where,
      order: [['actionAt', 'DESC'], ['updatedAt', 'DESC']],
      limit,
      offset,
    });
    return {
      success: true,
      total: count,
      page,
      limit,
      data: rows.map((r) => this._formatCrmRequestResponse(r, req)),
    };
  }

  async getCrmAdminsList() {
    const { User } = this.models;
    try {
      const admins = await User.findAll({
        where: { role: { [Op.in]: ['SUPER_ADMIN', 'ADMIN', 'TECHNICIAN'] } },
        attributes: ['id', 'name', 'email', 'mobile', 'role', 'status', 'city', 'state', 'createdAt'],
      });
      return (admins || []).map(toPlain);
    } catch {
      return [];
    }
  }

  async submitCrmChargerRequest(req) {
    const { Station, Charger, CrmOnboardingRequest } = this.models;
    const { body, uploadedFiles } = await this._extractMultipartOrBody(req, { fixedFolder: 'charger' });

    const stationId = body.stationId || body.station_id || req?.params?.stationId || body.station?.id ||
      body.stationInfo?.stationId || body.stationInfo?.id || body.selectedStationId || body.existingStationId;
    let targetStation = stationId ? await Station.findByPk(stationId) : null;
    if (!targetStation && (body.stationName || body.stationInfo?.stationName)) {
      targetStation = await Station.findOne({ where: { name: body.stationName || body.stationInfo?.stationName } });
    }
    if (!targetStation) {
      throw createHttpError(
        stationId
          ? `Existing station with ID "${stationId}" was not found.`
          : 'stationId is required. Please select an existing station to add this charger to.',
        stationId ? 404 : 400,
      );
    }

    let rawConnectors = parseMaybeJson(body.connectors || body.chargerInfo?.connectors);
    if (!Array.isArray(rawConnectors) || rawConnectors.length === 0) {
      rawConnectors = [{
        connectorNumber: 1,
        connectorName: 'Gun 1 (Default)',
        connectorType: body.chargerStandard || body.connectorType || 'CCS2',
        connectorMaxPower: Number(body.maxPowerOutput || body.power || 60),
        connectorCurrentType: body.outputType || 'DC',
      }];
    } else if (rawConnectors.length > 2) {
      throw createHttpError('Validation Error: User can add a maximum of 2 connectors (1 is default).', 400);
    }

    const connectors = rawConnectors.map((c, idx) => ({
      connectorNumber: Number(c.connectorNumber || idx + 1),
      connectorName: c.connectorName || `Gun ${idx + 1}`,
      connectorType: c.connectorType || body.chargerStandard || 'CCS2',
      connectorMaxPower: Number(c.connectorMaxPower || body.maxPowerOutput || body.power || 60),
      connectorCurrentType: c.connectorCurrentType || body.outputType || 'DC',
    }));

    let chargerPhoto = uploadedFiles.chargerPhoto || uploadedFiles.image || uploadedFiles.file || '';
    if (!chargerPhoto) {
      const rawPhoto = body.chargerPhoto || body.chargerImage || body.image || body.photo || body.chargerInfo?.chargerPhoto || '';
      if (rawPhoto) chargerPhoto = this._processDocValue(rawPhoto, 'chargerPhoto') || '';
    }

    const rawCharger = body.chargerInfo || {};
    const serialNumber = String(body.serialNumber || rawCharger.serialNumber || '').trim();
    const chargerName = String(body.chargerName || rawCharger.chargerName || body.name || rawCharger.name || (serialNumber ? `Charger ${serialNumber}` : 'New Charger')).trim();
    const chargerId = String(body.chargerId || rawCharger.chargerId || body.id || rawCharger.id || serialNumber || '').trim() ||
      `CHG-${Date.now().toString().slice(-4)}${Math.floor(100 + Math.random() * 900)}`;

    if (chargerId || serialNumber) {
      const existingCharger = await Charger.findOne({
        where: {
          [Op.or]: [
            ...(chargerId ? [{ id: chargerId }] : []),
            ...(serialNumber ? [{ serialNumber }] : []),
          ],
        },
      }).catch(() => null);
      if (existingCharger) {
        throw createHttpError(`A charger with ID "${existingCharger.id}" or Serial Number "${existingCharger.serialNumber}" already exists.`, 409);
      }
    }

    const chargerInfo = {
      chargerId,
      chargerName,
      manufacturer: body.manufacturer || rawCharger.manufacturer || '',
      model: body.model || rawCharger.model || body.modelName || rawCharger.modelName || '',
      serialNumber: serialNumber || chargerId,
      status: body.status || rawCharger.status || 'active',
      installationDate: body.installationDate || rawCharger.installationDate || new Date().toISOString(),
      description: body.description || rawCharger.description || '',
      chargerType: body.chargerType || rawCharger.chargerType || (body.outputType === 'AC' || rawCharger.outputType === 'AC' ? 'Level 2 AC' : 'Fast DC'),
      outputType: body.outputType || rawCharger.outputType || 'DC',
      chargerStandard: body.chargerStandard || rawCharger.chargerStandard || body.connectorStandard || rawCharger.connectorStandard || 'CCS2',
      ipRating: body.ipRating || rawCharger.ipRating || 'IP55',
      ikRating: body.ikRating || rawCharger.ikRating || 'IK10',
      minTemperature: body.minTemperature !== undefined && body.minTemperature !== '' ? Number(body.minTemperature) : (rawCharger.minTemperature !== undefined ? Number(rawCharger.minTemperature) : -20),
      maxTemperature: body.maxTemperature !== undefined && body.maxTemperature !== '' ? Number(body.maxTemperature) : (rawCharger.maxTemperature !== undefined ? Number(rawCharger.maxTemperature) : 55),
      efficiency: body.efficiency !== undefined && body.efficiency !== '' ? Number(body.efficiency) : (rawCharger.efficiency !== undefined ? Number(rawCharger.efficiency) : 95),
      coolingType: body.coolingType || rawCharger.coolingType || 'Liquid Cooled',
      noiseLevel: body.noiseLevel || rawCharger.noiseLevel || '< 65 dB',
      additionalFeatures: body.additionalFeatures || rawCharger.additionalFeatures || '',
      numberOfConnectors: connectors.length,
      connectors,
      maxPowerOutput: body.maxPowerOutput !== undefined && body.maxPowerOutput !== '' ? Number(body.maxPowerOutput) : (rawCharger.maxPowerOutput !== undefined ? Number(rawCharger.maxPowerOutput) : (body.power !== undefined ? Number(body.power) : 60)),
      inputVoltage: body.inputVoltage !== undefined && body.inputVoltage !== '' ? Number(body.inputVoltage) : (rawCharger.inputVoltage !== undefined ? Number(rawCharger.inputVoltage) : 415),
      frequency: body.frequency !== undefined && body.frequency !== '' ? Number(body.frequency) : (rawCharger.frequency !== undefined ? Number(rawCharger.frequency) : 50),
      phaseType: body.phaseType || rawCharger.phaseType || '3-Phase',
      powerFactor: body.powerFactor !== undefined && body.powerFactor !== '' ? Number(body.powerFactor) : (rawCharger.powerFactor !== undefined ? Number(rawCharger.powerFactor) : 0.99),
      powerEfficiency: body.powerEfficiency !== undefined && body.powerEfficiency !== '' ? Number(body.powerEfficiency) : (rawCharger.powerEfficiency !== undefined ? Number(rawCharger.powerEfficiency) : 96.0),
      baySpot: body.baySpot || rawCharger.baySpot || body.bayParkingSpot || '',
      floorLevel: body.floorLevel || rawCharger.floorLevel || '',
      pricingModel: body.pricingModel || rawCharger.pricingModel || 'Per kWh',
      idleFee: body.idleFee !== undefined && body.idleFee !== '' ? Number(body.idleFee) : (rawCharger.idleFee !== undefined ? Number(rawCharger.idleFee) : 0),
      gracePeriod: body.gracePeriod !== undefined && body.gracePeriod !== '' ? Number(body.gracePeriod) : (rawCharger.gracePeriod !== undefined ? Number(rawCharger.gracePeriod) : 15),
      chargerPhoto,
    };

    const stationInfo = {
      stationId: targetStation.id,
      stationName: targetStation.name || '',
      address: targetStation.address || '',
      city: targetStation.city || '',
      state: targetStation.state || '',
      contactNumber: targetStation.contactNumber || '',
      requestType: 'ADD_CHARGER',
    };
    const ownerInfo = {
      ownerId: targetStation.ownerId || '',
      ownerName: targetStation.ownerName || '',
      city: targetStation.city || '',
      state: targetStation.state || '',
      documents: { chargerPhoto },
    };

    const requestId = `CRM-CHG-${Date.now().toString().slice(-4)}${Math.floor(100 + Math.random() * 900)}`;
    const crmRequest = await CrmOnboardingRequest.create({
      id: requestId,
      status: 'Pending',
      ownerName: targetStation.ownerName || '',
      stationName: targetStation.name || '',
      city: targetStation.city || '',
      state: targetStation.state || '',
      stationInfo,
      chargerInfo,
      ownerInfo,
      createdStationId: targetStation.id,
      tenantId: 1,
    });

    this._emitSocketNotification({
      id: `NOTIF-CHG-${crmRequest.id}`,
      title: 'New Charger Addition Request',
      message: `Charger addition request received for station "${targetStation.name || targetStation.id}" (Charger: "${chargerName}", Serial: "${chargerInfo.serialNumber}"). Pending Super Admin approval.`,
      desc: `Charger addition request received for station "${targetStation.name || targetStation.id}" (Charger: "${chargerName}", Serial: "${chargerInfo.serialNumber}"). Pending Super Admin approval.`,
      type: 'crm_charger_request',
      category: 'crm',
      targetRole: 'SUPER_ADMIN',
      route: '/admin/charger-requests',
      requestId: crmRequest.id,
      stationId: targetStation.id,
      createdAt: new Date().toISOString(),
      isNew: true,
    });

    return {
      success: true,
      message: 'Charger request submitted successfully and routed to Super Admin for approval.',
      requestId: crmRequest.id,
      status: crmRequest.status,
      data: this._formatCrmRequestResponse(crmRequest, req),
    };
  }

  async getCrmChargerRequests(req) {
    const { CrmOnboardingRequest } = this.models;
    const q = req?.query || {};
    const where = { id: { [Op.iLike]: 'CRM-CHG-%' } };
    if (q.status && q.status !== 'All' && q.status !== 'all') where.status = { [Op.iLike]: q.status };
    if (q.stationId) where.createdStationId = q.stationId;
    if (q.search) {
      const s = `%${q.search}%`;
      where[Op.and] = [{
        [Op.or]: [
          { id: { [Op.iLike]: s } },
          { stationName: { [Op.iLike]: s } },
          { ownerName: { [Op.iLike]: s } },
          { city: { [Op.iLike]: s } },
        ],
      }];
    }

    const page = Math.max(1, parseInt(q.page || '1', 10));
    const limit = Math.max(1, parseInt(q.limit || '50', 10));
    const offset = (page - 1) * limit;

    const [allRecords, { count, rows }] = await Promise.all([
      CrmOnboardingRequest.findAll({ where: { id: { [Op.iLike]: 'CRM-CHG-%' } }, attributes: ['status'] }),
      CrmOnboardingRequest.findAndCountAll({ where, order: [['createdAt', 'DESC']], limit, offset }),
    ]);

    const statusCounts = {
      total: allRecords.length,
      pending: allRecords.filter((r) => String(r.status || '').toLowerCase() === 'pending').length,
      approved: allRecords.filter((r) => String(r.status || '').toLowerCase() === 'approved').length,
      rejected: allRecords.filter((r) => String(r.status || '').toLowerCase() === 'rejected').length,
    };

    return {
      success: true,
      total: count,
      page,
      limit,
      counts: statusCounts,
      data: rows.map((r) => this._formatCrmRequestResponse(r, req)),
    };
  }

  async getCrmChargerRequestById(req) {
    const { CrmOnboardingRequest } = this.models;
    const id = req?.params?.id;
    const crmReq = await CrmOnboardingRequest.findByPk(id);
    if (!crmReq) throw createHttpError(`Charger addition request with ID "${id}" was not found.`, 404);
    return { success: true, data: this._formatCrmRequestResponse(crmReq, req) };
  }

  async getCrmChargerRequestFeedback(req) {
    const { CrmOnboardingRequest } = this.models;
    const id = req?.params?.id;
    const crmReq = await CrmOnboardingRequest.findByPk(id);
    if (!crmReq) throw createHttpError(`Charger addition request with ID "${id}" was not found.`, 404);
    const feedback = crmReq.rejectionFeedback || crmReq.rejectionReason || null;
    const isRejected = String(crmReq.status || '').toLowerCase() === 'rejected';
    return {
      success: true,
      requestId: crmReq.id,
      status: crmReq.status,
      isRejected,
      rejectionReason: feedback,
      rejectionFeedback: feedback,
      feedback,
      message: feedback || (crmReq.status === 'Approved' ? 'Request was approved' : 'Request is pending review'),
      actionBy: crmReq.actionBy || null,
      actionAt: crmReq.actionAt || null,
    };
  }

  async getSuperadminChargerRequests(req) {
    const { CrmOnboardingRequest } = this.models;
    const role = await this._extractUserRole(req);
    if (!['SUPER_ADMIN', 'SUPERADMIN'].includes(role)) {
      throw createHttpError('Access restricted: Only Super Admin can view charger addition requests.', 403);
    }

    const q = req?.query || {};
    const where = { id: { [Op.iLike]: 'CRM-CHG-%' } };
    if (q.status && q.status !== 'All' && q.status !== 'all') where.status = q.status;
    if (q.stationId) where.createdStationId = q.stationId;
    if (q.city) where.city = { [Op.iLike]: `%${q.city}%` };
    if (q.search) {
      const s = `%${q.search}%`;
      where[Op.and] = [{
        [Op.or]: [
          { id: { [Op.iLike]: s } },
          { stationName: { [Op.iLike]: s } },
          { ownerName: { [Op.iLike]: s } },
          { city: { [Op.iLike]: s } },
        ],
      }];
    }

    const page = Math.max(1, parseInt(q.page || '1', 10));
    const limit = Math.max(1, parseInt(q.limit || '50', 10));
    const offset = (page - 1) * limit;

    const { count, rows } = await CrmOnboardingRequest.findAndCountAll({
      where,
      order: [['createdAt', 'DESC']],
      limit,
      offset,
    });
    return {
      success: true,
      total: count,
      page,
      limit,
      data: rows.map((r) => this._formatCrmRequestResponse(r, req)),
    };
  }

  async getSuperadminChargerRequestById(req) {
    const { CrmOnboardingRequest } = this.models;
    const role = await this._extractUserRole(req);
    if (!['SUPER_ADMIN', 'SUPERADMIN'].includes(role)) {
      throw createHttpError('Access restricted: Only Super Admin can view charger addition requests.', 403);
    }
    const id = req?.params?.id;
    const crmReq = await CrmOnboardingRequest.findByPk(id);
    if (!crmReq) throw createHttpError(`Charger addition request with ID "${id}" was not found.`, 404);
    return { success: true, data: this._formatCrmRequestResponse(crmReq, req) };
  }

  async handleSuperadminChargerRequestAction(req) {
    const { CrmOnboardingRequest, Station, Charger } = this.models;
    const role = await this._extractUserRole(req);
    if (!['SUPER_ADMIN', 'SUPERADMIN'].includes(role)) {
      throw createHttpError('Access restricted: Only Super Admin can approve or reject charger requests.', 403);
    }

    const authUser = this._extractUserObj(req);
    const id = req?.params?.id;
    const body = req?.body || {};
    let action = String(body.action || '').toLowerCase();
    if (!action && String(req?.originalUrl || req?.url || '').includes('/reject')) action = 'reject';

    const crmReq = await CrmOnboardingRequest.findByPk(id);
    if (!crmReq) throw createHttpError(`Charger addition request with ID "${id}" was not found.`, 404);

    if (action === 'approve') {
      const chargerInfo = crmReq.chargerInfo || {};
      const stationId = crmReq.createdStationId || crmReq.stationInfo?.stationId || '';
      const targetStation = await Station.findByPk(stationId);
      if (!targetStation) {
        throw createHttpError(`Cannot approve charger: Target station with ID "${stationId}" was not found.`, 404);
      }

      let newChargerId = chargerInfo.chargerId || chargerInfo.id;
      if (!newChargerId || !String(newChargerId).match(/^CHG-/i)) {
        newChargerId = await this._generateNextChargerId();
      }
      const connectors = chargerInfo.connectors || [];
      let newCharger = null;
      try {
        newCharger = await Charger.create({
          id: newChargerId,
          ocppId: newChargerId,
          stationId: targetStation.id,
          name: chargerInfo.chargerName || 'Charger 1',
          manufacturer: chargerInfo.manufacturer || '',
          model: chargerInfo.model || '',
          serialNumber: chargerInfo.serialNumber || newChargerId,
          status: chargerInfo.status || 'active',
          installationDate: chargerInfo.installationDate || new Date().toISOString(),
          description: chargerInfo.description || '',
          outputType: chargerInfo.outputType || 'DC',
          connectorStandard: chargerInfo.chargerStandard || 'CCS2',
          power: chargerInfo.maxPowerOutput || 60,
          ipRating: chargerInfo.ipRating || 'IP55',
          ikRating: chargerInfo.ikRating || 'IK10',
          minTemp: chargerInfo.minTemperature !== undefined ? chargerInfo.minTemperature : -20,
          maxTemp: chargerInfo.maxTemperature !== undefined ? chargerInfo.maxTemperature : 55,
          efficiency: chargerInfo.efficiency !== undefined ? chargerInfo.efficiency : 95,
          coolingType: chargerInfo.coolingType || 'Liquid Cooled',
          noiseLevel: chargerInfo.noiseLevel || '< 65 dB',
          additionalFeatures: chargerInfo.additionalFeatures || '',
          inputVoltage: chargerInfo.inputVoltage !== undefined ? chargerInfo.inputVoltage : 415,
          frequency: chargerInfo.frequency !== undefined ? chargerInfo.frequency : 50,
          phaseType: chargerInfo.phaseType || '3-Phase',
          powerFactor: chargerInfo.powerFactor !== undefined ? chargerInfo.powerFactor : 0.99,
          powerEfficiency: chargerInfo.powerEfficiency !== undefined ? chargerInfo.powerEfficiency : 96.0,
          baySpot: chargerInfo.baySpot || '',
          floorLevel: chargerInfo.floorLevel || '',
          pricingModel: chargerInfo.pricingModel || 'Per kWh',
          idleFee: chargerInfo.idleFee !== undefined ? chargerInfo.idleFee : 0,
          gracePeriod: chargerInfo.gracePeriod !== undefined ? chargerInfo.gracePeriod : 15,
          numberOfConnectors: connectors.length || 1,
          connectors,
          image: chargerInfo.chargerPhoto || '',
          tenantId: '1',
        });
      } catch (chgErr) {
        this.logger.error?.(`[CRM Charger Approval] Failed to create Charger ${newChargerId}:`, chgErr?.message || chgErr);
      }

      await provisionOcppCoreForApprovedCharger({
        chargerId: newCharger ? newCharger.id : newChargerId,
        connectorType: chargerInfo.chargerStandard || connectors[0]?.plugType || 'CCS2',
        numGuns: connectors.length || chargerInfo.numGuns || 1,
        powerKw: chargerInfo.maxPowerOutput || 60,
        logger: this.logger,
      });

      try {
        await Station.updateByPk(targetStation.id, {
          totalChargers: (Number(targetStation.totalChargers) || 0) + 1,
        });
      } catch (stErr) {
        this.logger.error?.(`[CRM Charger Approval] Failed to increment totalChargers for ${targetStation.id}:`, stErr?.message || stErr);
      }

      await CrmOnboardingRequest.updateByPk(crmReq.id, {
        status: 'Approved',
        actionBy: authUser?.id || authUser?.name || 'Super Admin',
        actionAt: new Date(),
        createdChargerId: newCharger ? newCharger.id : newChargerId,
        createdStationId: targetStation.id,
      });
      setAuditDiff({
        action: 'approve_crm_charger_request',
        targetId: String(newCharger ? newCharger.id : newChargerId),
        before: { requestId: crmReq.id, status: crmReq.status },
        after: { status: 'Approved', chargerId: newCharger ? newCharger.id : newChargerId, stationId: targetStation.id },
      });

      return {
        success: true,
        message: `Charger "${chargerInfo.chargerName || newChargerId}" successfully approved and added to station "${targetStation.name}".`,
        data: {
          requestId: crmReq.id,
          status: 'Approved',
          createdChargerId: newCharger ? newCharger.id : newChargerId,
          stationId: targetStation.id,
        },
      };
    }

    if (action === 'reject') {
      const reason = String(
        body.rejectionReason || body.rejectionFeedback || body.feedback || body.message || body.reason || '',
      ).trim() || 'Rejected by Super Admin';
      const actionAt = new Date();
      await CrmOnboardingRequest.updateByPk(crmReq.id, {
        status: 'Rejected',
        rejectionReason: reason,
        rejectionFeedback: reason,
        actionBy: authUser?.id || authUser?.name || 'Super Admin',
        actionAt,
      });
      setAuditDiff({
        action: 'reject_crm_charger_request',
        targetId: String(crmReq.id),
        before: { status: crmReq.status },
        after: { status: 'Rejected', reason },
      });

      return {
        success: true,
        message: 'Charger addition request rejected successfully.',
        data: {
          requestId: crmReq.id,
          status: 'Rejected',
          rejectionReason: reason,
          rejectionFeedback: reason,
          feedback: reason,
          actionBy: authUser?.id || authUser?.name || 'Super Admin',
          actionAt,
        },
      };
    }

    throw createHttpError('Invalid action. Must be "approve" or "reject".', 400);
  }

  async getCrmStationById(req) {
    const { Station, CrmOnboardingRequest } = this.models;
    const stationId = req?.params?.id;
    const station = await Station.findByPk(stationId).catch(() => null);

    if (!station) {
      let crmReq = await CrmOnboardingRequest.findByPk(stationId).catch(() => null);
      if (!crmReq && stationId) {
        crmReq = await CrmOnboardingRequest.findOne({
          where: {
            [Op.or]: [
              { createdStationId: stationId },
              { stationName: stationId },
              { id: { [Op.iLike]: `%${stationId}%` } },
            ],
          },
          order: [['createdAt', 'DESC']],
        }).catch(() => null);
      }

      if (crmReq) {
        const formatted = this._formatCrmRequestResponse(crmReq, req);
        const stInfo = formatted.stationInfo || {};
        const result = {
          id: crmReq.id,
          requestId: crmReq.id,
          stationId: crmReq.createdStationId || crmReq.id,
          ...stInfo,
          status: crmReq.status,
          ownerName: crmReq.ownerName || formatted.ownerInfo?.ownerName || '',
          ownerId: crmReq.createdOwnerId || formatted.ownerInfo?.ownerId || '',
          stationInfo: stInfo,
          ownerInfo: formatted.ownerInfo || {},
          chargerInfo: formatted.chargerInfo || {},
        };
        return { success: true, data: result, ...result };
      }

      throw createHttpError(`Station or onboarding request with ID "${stationId}" was not found.`, 404);
    }

    const existingReq = await CrmOnboardingRequest.findOne({
      where: { [Op.or]: [{ createdStationId: stationId }, { id: stationId }] },
      order: [['createdAt', 'DESC']],
    }).catch(() => null);

    const stRaw = toPlain(station);
    const reqRaw = existingReq ? (existingReq.stationInfo || {}) : {};
    const stationPhoto = reqRaw.stationPhoto || stRaw.image || '';

    const formattedStation = {
      id: stRaw.id,
      stationId: stRaw.id,
      stationName: stRaw.name || reqRaw.stationName || '',
      name: stRaw.name || reqRaw.stationName || '',
      ownerId: stRaw.ownerId || '',
      ownerName: stRaw.ownerName || '',
      address: stRaw.address || reqRaw.address || '',
      street: reqRaw.street || stRaw.address || '',
      city: stRaw.city || reqRaw.city || '',
      state: stRaw.state || reqRaw.state || '',
      pincode: stRaw.pincode || reqRaw.pincode || '',
      stationContactNumber: stRaw.contactNumber || reqRaw.stationContactNumber || '',
      contactNumber: stRaw.contactNumber || reqRaw.stationContactNumber || '',
      stationType: reqRaw.stationType || 'Commercial',
      businessType: reqRaw.businessType || 'Private Limited',
      timeZone: reqRaw.timeZone || 'Asia/Kolkata (IST)',
      latitude: stRaw.lat ?? reqRaw.latitude ?? null,
      longitude: stRaw.lng ?? reqRaw.longitude ?? null,
      lat: stRaw.lat ?? reqRaw.latitude ?? null,
      lng: stRaw.lng ?? reqRaw.longitude ?? null,
      operationalStatus: stRaw.status || reqRaw.operationalStatus || 'Active',
      status: stRaw.status || 'approved',
      open24x7: reqRaw.open24x7 ?? true,
      openingHours: stRaw.openTime || reqRaw.openingHours || '09:00 AM',
      closingHours: stRaw.closeTime || reqRaw.closingHours || '11:00 PM',
      openTime: stRaw.openTime || reqRaw.openingHours || '09:00 AM',
      closeTime: stRaw.closeTime || reqRaw.closingHours || '11:00 PM',
      totalSlots: stRaw.totalSlots ?? 20,
      availableSlots: stRaw.availableSlots ?? 0,
      totalChargers: stRaw.totalChargers ?? 1,
      priceDC: stRaw.priceDC ?? 18,
      priceAC: stRaw.priceAC ?? 12,
      parkingFeePerHour: stRaw.parkingFeePerHour ?? 20,
      sessionFee: stRaw.sessionFee ?? 20,
      convenienceFee: stRaw.convenienceFee ?? 15,
      gstPercent: stRaw.gstPercent ?? 18,
      platformCommission: stRaw.platformCommission ?? null,
      hasCustomCommission: stRaw.hasCustomCommission ?? false,
      facilities: stRaw.facilities || reqRaw.facilities || '',
      isFastCharging: stRaw.isFastCharging ?? false,
      stationPhoto,
      stationPhotoUrl: this._getFullUrl(req, stationPhoto),
      stationInfo: {
        ...reqRaw,
        ...stRaw,
        stationId: stRaw.id,
        stationName: stRaw.name || reqRaw.stationName || '',
        address: stRaw.address || reqRaw.address || '',
        city: stRaw.city || reqRaw.city || '',
        state: stRaw.state || reqRaw.state || '',
        pincode: stRaw.pincode || reqRaw.pincode || '',
        stationContactNumber: stRaw.contactNumber || reqRaw.stationContactNumber || '',
        stationPhoto,
        stationPhotoUrl: this._getFullUrl(req, stationPhoto),
      },
    };

    return { success: true, data: formattedStation, ...formattedStation };
  }

  async submitCrmStationUpdateRequest(req) {
    const { Station, CrmOnboardingRequest, Notification } = this.models;
    const { body, uploadedFiles } = await this._extractMultipartOrBody(req, { fixedFolder: 'stations' });
    const stationId = req?.params?.id || body?.stationId || body?.id;
    const station = stationId ? await Station.findByPk(stationId).catch(() => null) : null;

    let crmReqExisting = null;
    if (!station && stationId) {
      crmReqExisting = await CrmOnboardingRequest.findByPk(stationId).catch(() => null);
      if (!crmReqExisting) {
        crmReqExisting = await CrmOnboardingRequest.findOne({
          where: { [Op.or]: [{ createdStationId: stationId }, { id: { [Op.iLike]: `%${stationId}%` } }] },
          order: [['createdAt', 'DESC']],
        }).catch(() => null);
      }
    }

    if (!station && !crmReqExisting) {
      throw createHttpError(`Station or onboarding request with ID "${stationId}" was not found.`, 404);
    }

    const stJson = station ? toPlain(station) : {};
    const rawStationInfo = body.stationInfo || {};

    let stationPhoto = uploadedFiles.stationPhoto || uploadedFiles.image || body.stationPhoto || body.image || rawStationInfo.stationPhoto || stJson.image || '';
    if (stationPhoto && typeof stationPhoto === 'string' && (stationPhoto.startsWith('data:') || stationPhoto.length > 500)) {
      stationPhoto = this._processDocValue(stationPhoto, 'stationPhoto') || stationPhoto;
    }

    const mergedStationInfo = {
      stationId: station ? station.id : (crmReqExisting?.createdStationId || crmReqExisting?.id || ''),
      stationName: body.stationName || body.name || rawStationInfo.stationName || rawStationInfo.name || stJson.name || crmReqExisting?.stationName || '',
      name: body.stationName || body.name || rawStationInfo.stationName || rawStationInfo.name || stJson.name || crmReqExisting?.stationName || '',
      stationType: body.stationType || rawStationInfo.stationType || 'Commercial',
      businessType: body.businessType || rawStationInfo.businessType || 'Private Limited',
      stationContactNumber: body.stationContactNumber || body.contactNumber || rawStationInfo.stationContactNumber || stJson.contactNumber || '',
      contactNumber: body.stationContactNumber || body.contactNumber || rawStationInfo.stationContactNumber || stJson.contactNumber || '',
      address: body.address || rawStationInfo.address || stJson.address || '',
      street: body.street || rawStationInfo.street || body.address || stJson.address || '',
      city: body.city || rawStationInfo.city || stJson.city || crmReqExisting?.city || '',
      state: body.state || rawStationInfo.state || stJson.state || crmReqExisting?.state || '',
      pincode: body.pincode || rawStationInfo.pincode || stJson.pincode || '',
      timeZone: body.timeZone || rawStationInfo.timeZone || 'Asia/Kolkata (IST)',
      latitude: body.latitude ?? body.lat ?? rawStationInfo.latitude ?? stJson.lat ?? null,
      longitude: body.longitude ?? body.lng ?? rawStationInfo.longitude ?? stJson.lng ?? null,
      lat: body.latitude ?? body.lat ?? rawStationInfo.latitude ?? stJson.lat ?? null,
      lng: body.longitude ?? body.lng ?? rawStationInfo.longitude ?? stJson.lng ?? null,
      open24x7: body.open24x7 ?? rawStationInfo.open24x7 ?? true,
      openingHours: body.openingHours || body.openTime || rawStationInfo.openingHours || stJson.openTime || '09:00 AM',
      closingHours: body.closingHours || body.closeTime || rawStationInfo.closingHours || stJson.closeTime || '11:00 PM',
      openTime: body.openingHours || body.openTime || rawStationInfo.openingHours || stJson.openTime || '09:00 AM',
      closeTime: body.closingHours || body.closeTime || rawStationInfo.closingHours || stJson.closeTime || '11:00 PM',
      totalSlots: body.totalSlots !== undefined && body.totalSlots !== '' ? Number(body.totalSlots) : (stJson.totalSlots ?? 20),
      priceDC: body.priceDC !== undefined && body.priceDC !== '' ? Number(body.priceDC) : (stJson.priceDC ?? 18),
      priceAC: body.priceAC !== undefined && body.priceAC !== '' ? Number(body.priceAC) : (stJson.priceAC ?? 12),
      parkingFeePerHour: body.parkingFeePerHour !== undefined && body.parkingFeePerHour !== '' ? Number(body.parkingFeePerHour) : (stJson.parkingFeePerHour ?? 20),
      sessionFee: body.sessionFee !== undefined && body.sessionFee !== '' ? Number(body.sessionFee) : (stJson.sessionFee ?? 20),
      convenienceFee: body.convenienceFee !== undefined && body.convenienceFee !== '' ? Number(body.convenienceFee) : (stJson.convenienceFee ?? 15),
      gstPercent: body.gstPercent !== undefined && body.gstPercent !== '' ? Number(body.gstPercent) : (stJson.gstPercent ?? 18),
      platformCommission: body.platformCommission !== undefined && body.platformCommission !== '' ? Number(body.platformCommission) : (stJson.platformCommission ?? null),
      facilities: body.facilities || rawStationInfo.facilities || stJson.facilities || '',
      stationPhoto,
      requestType: 'UPDATE_STATION',
    };

    if (crmReqExisting && !station) {
      const updatedStationInfo = { ...(crmReqExisting.stationInfo || {}), ...mergedStationInfo };
      const updated = await CrmOnboardingRequest.updateByPk(crmReqExisting.id, {
        stationInfo: updatedStationInfo,
        stationName: mergedStationInfo.stationName || crmReqExisting.stationName,
        city: mergedStationInfo.city || crmReqExisting.city,
        state: mergedStationInfo.state || crmReqExisting.state,
        status: 'Pending',
        rejectionReason: null,
        rejectionFeedback: null,
      });

      const notifPayload = {
        id: `NOTIF-STN-UPD-${crmReqExisting.id}`,
        title: 'Station Onboarding Update Request',
        message: `Station onboarding update request received for "${mergedStationInfo.stationName || crmReqExisting.id}". Status: Pending. Super Admin review pending.`,
        desc: `Station onboarding update request received for "${mergedStationInfo.stationName || crmReqExisting.id}". Status: Pending. Super Admin review pending.`,
        type: 'crm_station_update',
        category: 'crm',
        entityType: 'station_update',
        entityId: crmReqExisting.id,
        priority: 'high',
        read: false,
        isRead: false,
        targetAudience: 'SUPER_ADMIN',
      };
      await Notification.create(notifPayload).catch(() => null);
      this._emitSocketNotification(notifPayload);

      const formatted = this._formatCrmRequestResponse(updated || crmReqExisting, req);
      return {
        success: true,
        message: 'Station onboarding update request submitted successfully. Pending Super Admin approval.',
        requestId: crmReqExisting.id,
        status: 'Pending',
        data: formatted,
        ...formatted,
      };
    }

    const requestId = `CRM-STN-UPD-${Date.now().toString().slice(-4)}${Math.floor(100 + Math.random() * 900)}`;
    const crmReq = await CrmOnboardingRequest.create({
      id: requestId,
      status: 'Pending',
      stationName: mergedStationInfo.stationName,
      ownerName: stJson.ownerName || '',
      city: mergedStationInfo.city,
      state: mergedStationInfo.state,
      stationInfo: mergedStationInfo,
      chargerInfo: {},
      ownerInfo: { ownerId: stJson.ownerId, ownerName: stJson.ownerName },
      createdStationId: station ? station.id : null,
      createdOwnerId: stJson.ownerId,
      tenantId: 1,
    });

    const notifPayload = {
      id: `NOTIF-STN-UPD-${crmReq.id}`,
      title: 'Station Update Request',
      message: `Station update request received for "${station?.name || mergedStationInfo.stationName}" (${station?.id || crmReq.id}). Pending Super Admin review.`,
      desc: `Station update request received for "${station?.name || mergedStationInfo.stationName}" (${station?.id || crmReq.id}). Pending Super Admin review.`,
      type: 'crm_station_update',
      category: 'crm',
      entityType: 'station_update',
      entityId: crmReq.id,
      priority: 'high',
      read: false,
      isRead: false,
      targetAudience: 'SUPER_ADMIN',
    };
    await Notification.create(notifPayload).catch(() => null);
    this._emitSocketNotification(notifPayload);

    const formatted = this._formatCrmRequestResponse(crmReq, req);
    return {
      success: true,
      message: 'Station update request submitted successfully. Pending Super Admin approval.',
      requestId: crmReq.id,
      status: 'Pending',
      data: formatted,
      ...formatted,
    };
  }

  async getCrmOwnerById(req) {
    const { User, CrmOnboardingRequest } = this.models;
    const ownerId = req?.params?.id;
    const user = ownerId ? await User.findByPk(ownerId).catch(() => null) : null;

    if (!user) {
      let crmReq = await CrmOnboardingRequest.findByPk(ownerId).catch(() => null);
      if (!crmReq && ownerId) {
        crmReq = await CrmOnboardingRequest.findOne({
          where: {
            [Op.or]: [
              { createdOwnerId: ownerId },
              { ownerName: ownerId },
              { email: ownerId },
              { mobile: ownerId },
              { id: { [Op.iLike]: `%${ownerId}%` } },
            ],
          },
          order: [['createdAt', 'DESC']],
        }).catch(() => null);
      }

      if (crmReq) {
        const formatted = this._formatCrmRequestResponse(crmReq, req);
        const ownInfo = formatted.ownerInfo || {};
        const result = {
          id: crmReq.id,
          requestId: crmReq.id,
          ownerId: crmReq.createdOwnerId || crmReq.id,
          ...ownInfo,
          status: crmReq.status,
          stationName: crmReq.stationName || formatted.stationInfo?.stationName || '',
          ownerInfo: ownInfo,
          stationInfo: formatted.stationInfo || {},
          chargerInfo: formatted.chargerInfo || {},
        };
        return { success: true, data: result, ...result };
      }

      throw createHttpError(`Station owner or onboarding request with ID "${ownerId}" was not found.`, 404);
    }

    const userData = toPlain(user);
    const rawUserData = (await queryOne('SELECT * FROM "Users" WHERE id = $1 LIMIT 1', [String(ownerId)]).catch(() => null)) || {};

    const toAbs = (val) => this._getFullUrl(req, val);
    const panCard = rawUserData.panCard || userData.panCard || '';
    const aadhaarCard = rawUserData.aadhaarCard || userData.aadhaarCard || '';
    const addressProof = rawUserData.addressProof || userData.addressProof || '';
    const ownerPhoto = rawUserData.photo || userData.photo || userData.avatar || '';
    const identityProof = rawUserData.identityProof || userData.identityProof || '';
    const gstCertificate = rawUserData.gstCertificate || userData.gstCertificate || '';
    const incorporationCertificate = rawUserData.incorporationCertificate || userData.incorporationCertificate || '';
    const tradeLicense = rawUserData.tradeLicense || userData.tradeLicense || '';
    const cancelledCheque = rawUserData.cancelledCheque || userData.cancelledCheque || '';
    const passbook = rawUserData.passbook || userData.passbook || '';

    const documents = {
      panCard, panCardUrl: toAbs(panCard), panDoc: panCard, panDocUrl: toAbs(panCard), pan: panCard,
      aadhaarCard, aadhaarCardUrl: toAbs(aadhaarCard), aadhaarDoc: aadhaarCard, aadhaarDocUrl: toAbs(aadhaarCard), aadhaar: aadhaarCard, aadharCard: aadhaarCard, aadharDoc: aadhaarCard,
      addressProof, addressProofUrl: toAbs(addressProof), electricityBillDoc: addressProof, electricityBillDocUrl: toAbs(addressProof), electricityBill: addressProof, electricityBillUrl: toAbs(addressProof), addressDoc: addressProof, addressDocUrl: toAbs(addressProof),
      ownerPhoto, ownerPhotoUrl: toAbs(ownerPhoto), photo: ownerPhoto, photoUrl: toAbs(ownerPhoto), profilePhoto: ownerPhoto,
      identityProof, identityProofUrl: toAbs(identityProof), idProof: identityProof, idProofUrl: toAbs(identityProof), identityDoc: identityProof,
      gstCertificate, gstCertificateUrl: toAbs(gstCertificate), gstDoc: gstCertificate, gstDocUrl: toAbs(gstCertificate), gst: gstCertificate,
      incorporationCertificate, incorporationCertificateUrl: toAbs(incorporationCertificate), cinCertificate: incorporationCertificate, cinDoc: incorporationCertificate, cinDocUrl: toAbs(incorporationCertificate), cin: incorporationCertificate,
      tradeLicense, tradeLicenseUrl: toAbs(tradeLicense), tradeDoc: tradeLicense, tradeDocUrl: toAbs(tradeLicense),
      cancelledCheque, cancelledChequeUrl: toAbs(cancelledCheque), chequeDoc: cancelledCheque, chequeDocUrl: toAbs(cancelledCheque), cheque: cancelledCheque, bankProof: cancelledCheque, bankProofUrl: toAbs(cancelledCheque),
      passbook, passbookUrl: toAbs(passbook), passbookDoc: passbook,
    };

    let contactsList = rawUserData.contacts || userData.contacts || [];
    if (typeof contactsList === 'string') contactsList = parseMaybeJson(contactsList);
    const contactPerson = Array.isArray(contactsList) && contactsList.length > 0 ? contactsList[0] : null;

    const formattedOwner = {
      id: userData.id,
      ownerId: userData.id,
      name: userData.name || '',
      ownerName: userData.name || '',
      email: userData.email || '',
      mobile: userData.mobile || userData.phone || '',
      phone: userData.mobile || userData.phone || '',
      businessName: userData.businessName || userData.company || '',
      company: userData.company || userData.businessName || '',
      businessType: userData.businessType || 'Private Limited',
      address: userData.address || '',
      city: userData.city || '',
      state: userData.state || '',
      pincode: userData.pincode || '',
      industryType: userData.industryType || '',
      cinNumber: userData.cinNumber || '',
      gstin: userData.gstin || '',
      gstNumber: userData.gstin || '',
      pan: userData.pan || '',
      panNumber: userData.pan || '',
      accountHolder: userData.accountHolder || userData.accountName || '',
      accountHolderName: userData.accountHolder || userData.accountName || '',
      bankName: userData.bankName || '',
      accountNumber: userData.accountNumber || '',
      ifsc: userData.ifsc || '',
      ifscCode: userData.ifsc || '',
      accountName: userData.accountName || userData.accountHolder || '',
      accountType: userData.accountType || 'Current',
      branchName: userData.branchName || '',
      micrCode: userData.micrCode || '',
      upiId: userData.upiId || '',
      contactPerson,
      contacts: contactsList,
      ...documents,
      documents,
      ownerInfo: {
        ownerId: userData.id,
        ownerName: userData.name || '',
        email: userData.email || '',
        mobile: userData.mobile || '',
        businessName: userData.businessName || userData.company || '',
        businessType: userData.businessType || 'Private Limited',
        address: userData.address || '',
        city: userData.city || '',
        state: userData.state || '',
        pincode: userData.pincode || '',
        panNumber: userData.pan || '',
        gstNumber: userData.gstin || '',
        cinNumber: userData.cinNumber || '',
        industryType: userData.industryType || '',
        bankName: userData.bankName || '',
        accountNumber: userData.accountNumber || '',
        ifscCode: userData.ifsc || '',
        accountHolderName: userData.accountHolder || '',
        branchName: userData.branchName || '',
        accountType: userData.accountType || 'Current',
        upiId: userData.upiId || '',
        contactPerson,
        documents,
      },
    };

    return { success: true, data: formattedOwner, ...formattedOwner };
  }

  async submitCrmOwnerUpdateRequest(req) {
    const { User, CrmOnboardingRequest, Notification } = this.models;
    const { body, uploadedFiles } = await this._extractMultipartOrBody(req);
    const ownerId = req?.params?.id || body?.ownerId || body?.id;
    const user = ownerId ? await User.findByPk(ownerId).catch(() => null) : null;

    let crmReqExisting = null;
    if (ownerId) {
      crmReqExisting = await CrmOnboardingRequest.findByPk(ownerId).catch(() => null);
      if (!crmReqExisting) {
        crmReqExisting = await CrmOnboardingRequest.findOne({
          where: { [Op.or]: [{ createdOwnerId: ownerId }, { id: { [Op.iLike]: `%${ownerId}%` } }] },
          order: [['createdAt', 'DESC']],
        }).catch(() => null);
      }
    }
    if (!crmReqExisting && user) {
      crmReqExisting = await CrmOnboardingRequest.findOne({
        where: {
          [Op.or]: [
            { createdOwnerId: user.id },
            ...(user.email ? [{ email: user.email }] : []),
            ...(user.mobile ? [{ mobile: user.mobile }] : []),
          ],
        },
        order: [['createdAt', 'DESC']],
      }).catch(() => null);
    }

    if (!user && !crmReqExisting) {
      throw createHttpError(`Station owner or onboarding request with ID "${ownerId}" was not found.`, 404);
    }

    const uJson = user ? toPlain(user) : {};
    const rawOwnerInfo = body.ownerInfo || {};
    const existingReqDocs = {
      ...(crmReqExisting?.ownerInfo?.documents || {}),
      ...(crmReqExisting?.ownerInfo?.kycDocuments || {}),
      ...(crmReqExisting?.ownerInfo || {}),
    };

    const existingDocs = {
      panCard: uJson.panCard || existingReqDocs.panCard || existingReqDocs.pan || existingReqDocs.panDoc || '',
      aadhaarCard: uJson.aadhaarCard || existingReqDocs.aadhaarCard || existingReqDocs.aadhaar || existingReqDocs.aadhaarDoc || existingReqDocs.aadharCard || '',
      addressProof: uJson.addressProof || existingReqDocs.addressProof || existingReqDocs.addressDoc || existingReqDocs.electricityBill || existingReqDocs.electricityBillDoc || '',
      ownerPhoto: uJson.photo || existingReqDocs.ownerPhoto || existingReqDocs.photo || existingReqDocs.profilePhoto || '',
      photo: uJson.photo || existingReqDocs.ownerPhoto || existingReqDocs.photo || existingReqDocs.profilePhoto || '',
      gstCertificate: uJson.gstCertificate || existingReqDocs.gstCertificate || existingReqDocs.gstDoc || existingReqDocs.gst || '',
      incorporationCertificate: uJson.incorporationCertificate || existingReqDocs.incorporationCertificate || existingReqDocs.cinDoc || existingReqDocs.cin || '',
      tradeLicense: uJson.tradeLicense || existingReqDocs.tradeLicense || existingReqDocs.tradeDoc || existingReqDocs.license || '',
      cancelledCheque: uJson.cancelledCheque || existingReqDocs.cancelledCheque || existingReqDocs.chequeDoc || existingReqDocs.cheque || existingReqDocs.bankProof || existingReqDocs.passbook || '',
      identityProof: uJson.identityProof || existingReqDocs.identityProof || existingReqDocs.idProof || '',
    };

    const extractedDocs = this._extractAndSaveDocuments(body, rawOwnerInfo);
    const mergedDocs = { ...existingDocs };
    for (const [k, v] of Object.entries(existingReqDocs)) {
      if (v && typeof v === 'string' && v.trim() !== '' && v !== '--' && !mergedDocs[k]) mergedDocs[k] = v;
    }
    for (const src of [rawOwnerInfo.documents, extractedDocs, uploadedFiles]) {
      if (!src || typeof src !== 'object') continue;
      for (const [k, v] of Object.entries(src)) {
        if (v && typeof v === 'string' && v.trim() !== '' && v !== '--') {
          mergedDocs[k] = v;
          mergedDocs[this._normalizeDocKey(k)] = v;
        }
      }
    }

    if (mergedDocs.panCard) { mergedDocs.panDoc = mergedDocs.panCard; mergedDocs.pan = mergedDocs.panCard; }
    if (mergedDocs.aadhaarCard) { mergedDocs.aadhaarDoc = mergedDocs.aadhaarCard; mergedDocs.aadhaar = mergedDocs.aadhaarCard; mergedDocs.aadharCard = mergedDocs.aadhaarCard; mergedDocs.aadhar = mergedDocs.aadhaarCard; }
    if (mergedDocs.addressProof) { mergedDocs.electricityBillDoc = mergedDocs.addressProof; mergedDocs.electricityBill = mergedDocs.addressProof; mergedDocs.addressDoc = mergedDocs.addressProof; }
    if (mergedDocs.cancelledCheque) { mergedDocs.chequeDoc = mergedDocs.cancelledCheque; mergedDocs.cheque = mergedDocs.cancelledCheque; mergedDocs.bankProof = mergedDocs.cancelledCheque; }
    if (mergedDocs.gstCertificate) { mergedDocs.gstDoc = mergedDocs.gstCertificate; mergedDocs.gst = mergedDocs.gstCertificate; }
    if (mergedDocs.incorporationCertificate) { mergedDocs.cinDoc = mergedDocs.incorporationCertificate; mergedDocs.cin = mergedDocs.incorporationCertificate; mergedDocs.cinCertificate = mergedDocs.incorporationCertificate; }
    if (mergedDocs.tradeLicense) mergedDocs.tradeDoc = mergedDocs.tradeLicense;
    if (mergedDocs.ownerPhoto) { mergedDocs.photo = mergedDocs.ownerPhoto; mergedDocs.profilePhoto = mergedDocs.ownerPhoto; }
    if (mergedDocs.identityProof) mergedDocs.idProof = mergedDocs.identityProof;

    const contactPerson = this._extractContactPerson(rawOwnerInfo, body) ||
      (Array.isArray(uJson.contacts) && uJson.contacts.length > 0 ? uJson.contacts[0] : (crmReqExisting?.ownerInfo?.contactPerson || null));

    const mergedOwnerInfo = {
      ownerId: user ? user.id : (crmReqExisting?.createdOwnerId || crmReqExisting?.id || ''),
      ownerName: body.ownerName || body.name || rawOwnerInfo.ownerName || rawOwnerInfo.name || uJson.name || crmReqExisting?.ownerName || '',
      name: body.ownerName || body.name || rawOwnerInfo.ownerName || rawOwnerInfo.name || uJson.name || crmReqExisting?.ownerName || '',
      email: body.email || rawOwnerInfo.email || uJson.email || crmReqExisting?.email || '',
      mobile: body.mobile || body.phone || rawOwnerInfo.mobile || uJson.mobile || crmReqExisting?.mobile || '',
      businessName: body.businessName || body.company || rawOwnerInfo.businessName || uJson.businessName || uJson.company || crmReqExisting?.businessName || '',
      company: body.businessName || body.company || rawOwnerInfo.company || uJson.company || uJson.businessName || crmReqExisting?.businessName || '',
      businessType: body.businessType || rawOwnerInfo.businessType || uJson.businessType || crmReqExisting?.businessType || 'Private Limited',
      address: body.address || rawOwnerInfo.address || uJson.address || crmReqExisting?.ownerInfo?.address || '',
      city: body.city || rawOwnerInfo.city || uJson.city || crmReqExisting?.city || '',
      state: body.state || rawOwnerInfo.state || uJson.state || crmReqExisting?.state || '',
      pincode: body.pincode || rawOwnerInfo.pincode || uJson.pincode || crmReqExisting?.ownerInfo?.pincode || '',
      industryType: body.industryType || rawOwnerInfo.industryType || uJson.industryType || crmReqExisting?.ownerInfo?.industryType || '',
      cinNumber: body.cinNumber || rawOwnerInfo.cinNumber || uJson.cinNumber || crmReqExisting?.ownerInfo?.cinNumber || '',
      panNumber: body.panNumber || body.pan || rawOwnerInfo.panNumber || uJson.pan || crmReqExisting?.ownerInfo?.panNumber || '',
      pan: body.panNumber || body.pan || rawOwnerInfo.panNumber || uJson.pan || crmReqExisting?.ownerInfo?.pan || '',
      gstNumber: body.gstNumber || body.gstin || rawOwnerInfo.gstNumber || uJson.gstin || crmReqExisting?.ownerInfo?.gstNumber || '',
      gstin: body.gstNumber || body.gstin || rawOwnerInfo.gstNumber || uJson.gstin || crmReqExisting?.ownerInfo?.gstin || '',
      accountHolderName: body.accountHolderName || body.accountHolder || rawOwnerInfo.accountHolderName || uJson.accountHolder || crmReqExisting?.ownerInfo?.accountHolderName || '',
      bankName: body.bankName || rawOwnerInfo.bankName || uJson.bankName || crmReqExisting?.ownerInfo?.bankName || '',
      accountNumber: body.accountNumber || rawOwnerInfo.accountNumber || uJson.accountNumber || crmReqExisting?.ownerInfo?.accountNumber || '',
      ifscCode: body.ifscCode || body.ifsc || rawOwnerInfo.ifscCode || uJson.ifsc || crmReqExisting?.ownerInfo?.ifscCode || '',
      accountType: body.accountType || rawOwnerInfo.accountType || uJson.accountType || crmReqExisting?.ownerInfo?.accountType || 'Current',
      branchName: body.branchName || rawOwnerInfo.branchName || uJson.branchName || crmReqExisting?.ownerInfo?.branchName || '',
      upiId: body.upiId || rawOwnerInfo.upiId || uJson.upiId || crmReqExisting?.ownerInfo?.upiId || '',
      contactPerson,
      ...mergedDocs,
      documents: mergedDocs,
      requestType: 'UPDATE_OWNER',
    };

    if (crmReqExisting && !user) {
      const updatedOwnerInfo = { ...(crmReqExisting.ownerInfo || {}), ...mergedOwnerInfo };
      const updated = await CrmOnboardingRequest.updateByPk(crmReqExisting.id, {
        ownerInfo: updatedOwnerInfo,
        ownerName: mergedOwnerInfo.ownerName || crmReqExisting.ownerName,
        email: mergedOwnerInfo.email || crmReqExisting.email,
        mobile: mergedOwnerInfo.mobile || crmReqExisting.mobile,
        businessName: mergedOwnerInfo.businessName || crmReqExisting.businessName,
        businessType: mergedOwnerInfo.businessType || crmReqExisting.businessType,
        city: mergedOwnerInfo.city || crmReqExisting.city,
        state: mergedOwnerInfo.state || crmReqExisting.state,
        status: 'Pending',
        rejectionReason: null,
        rejectionFeedback: null,
      });

      const notifPayload = {
        id: `NOTIF-OWN-UPD-${crmReqExisting.id}`,
        title: 'Station Owner Onboarding Update Request',
        message: `Station owner onboarding update request received for "${mergedOwnerInfo.ownerName || crmReqExisting.id}". Status: Pending. Super Admin review pending.`,
        desc: `Station owner onboarding update request received for "${mergedOwnerInfo.ownerName || crmReqExisting.id}". Status: Pending. Super Admin review pending.`,
        type: 'crm_owner_update',
        category: 'crm',
        entityType: 'owner_update',
        entityId: crmReqExisting.id,
        priority: 'high',
        read: false,
        isRead: false,
        targetAudience: 'SUPER_ADMIN',
      };
      await Notification.create(notifPayload).catch(() => null);
      this._emitSocketNotification(notifPayload);

      const formatted = this._formatCrmRequestResponse(updated || crmReqExisting, req);
      return {
        success: true,
        message: 'Station owner onboarding update request submitted successfully. Pending Super Admin approval.',
        requestId: crmReqExisting.id,
        status: 'Pending',
        data: formatted,
        ...formatted,
      };
    }

    const requestId = `CRM-OWN-UPD-${Date.now().toString().slice(-4)}${Math.floor(100 + Math.random() * 900)}`;
    const crmReq = await CrmOnboardingRequest.create({
      id: requestId,
      status: 'Pending',
      ownerName: mergedOwnerInfo.ownerName,
      email: mergedOwnerInfo.email,
      mobile: mergedOwnerInfo.mobile,
      businessName: mergedOwnerInfo.businessName,
      businessType: mergedOwnerInfo.businessType,
      city: mergedOwnerInfo.city,
      state: mergedOwnerInfo.state,
      ownerInfo: mergedOwnerInfo,
      stationInfo: crmReqExisting?.stationInfo || {},
      chargerInfo: crmReqExisting?.chargerInfo || {},
      stationName: crmReqExisting?.stationName || (crmReqExisting?.stationInfo?.stationName || ''),
      createdOwnerId: user ? user.id : (crmReqExisting?.createdOwnerId || null),
      createdStationId: crmReqExisting?.createdStationId || (crmReqExisting?.stationInfo?.stationId || null),
      createdChargerId: crmReqExisting?.createdChargerId || (crmReqExisting?.chargerInfo?.chargerId || null),
      tenantId: 1,
    });

    const notifPayload = {
      id: `NOTIF-OWN-UPD-${crmReq.id}`,
      title: 'Station Owner Update Request',
      message: `Profile & KYC update request received for owner "${user?.name || mergedOwnerInfo.ownerName}" (${user?.id || crmReq.id}). Pending Super Admin review.`,
      desc: `Profile & KYC update request received for owner "${user?.name || mergedOwnerInfo.ownerName}" (${user?.id || crmReq.id}). Pending Super Admin review.`,
      type: 'crm_owner_update',
      category: 'crm',
      entityType: 'owner_update',
      entityId: crmReq.id,
      priority: 'high',
      read: false,
      isRead: false,
      targetAudience: 'SUPER_ADMIN',
    };
    await Notification.create(notifPayload).catch(() => null);
    this._emitSocketNotification(notifPayload);

    const formatted = this._formatCrmRequestResponse(crmReq, req);
    return {
      success: true,
      message: 'Station owner update request submitted successfully. Pending Super Admin approval.',
      requestId: crmReq.id,
      status: 'Pending',
      data: formatted,
      ...formatted,
    };
  }

  async getCrmChargerById(req) {
    const { Charger, Station, CrmOnboardingRequest } = this.models;
    const chargerId = req?.params?.id;
    let charger = await Charger.findByPk(chargerId).catch(() => null);
    if (!charger && chargerId) {
      charger = await Charger.findOne({ where: { serialNumber: chargerId } }).catch(() => null)
        || await Charger.findOne({ where: { ocppId: chargerId } }).catch(() => null);
    }

    if (!charger) {
      let crmReq = await CrmOnboardingRequest.findByPk(chargerId).catch(() => null);
      if (!crmReq && chargerId) {
        crmReq = await CrmOnboardingRequest.findOne({
          where: { [Op.or]: [{ createdChargerId: chargerId }, { id: { [Op.iLike]: `%${chargerId}%` } }] },
          order: [['createdAt', 'DESC']],
        }).catch(() => null);
      }

      if (crmReq) {
        const formatted = this._formatCrmRequestResponse(crmReq, req);
        const chgInfo = formatted.chargerInfo || {};
        const result = {
          id: crmReq.id,
          requestId: crmReq.id,
          chargerId: crmReq.createdChargerId || crmReq.id,
          ...chgInfo,
          status: crmReq.status,
          stationName: crmReq.stationName || formatted.stationInfo?.stationName || '',
          ownerName: crmReq.ownerName || formatted.ownerInfo?.ownerName || '',
          chargerInfo: chgInfo,
          stationInfo: formatted.stationInfo || {},
          ownerInfo: formatted.ownerInfo || {},
        };
        return { success: true, data: result, ...result };
      }
      throw createHttpError(`Charger or onboarding request with ID "${chargerId}" was not found.`, 404);
    }

    const chgJson = toPlain(charger);
    const [station, priorReq] = await Promise.all([
      chgJson.stationId ? Station.findByPk(chgJson.stationId).catch(() => null) : null,
      CrmOnboardingRequest.findOne({
        where: { [Op.or]: [{ createdChargerId: charger.id }, { id: { [Op.iLike]: `%${charger.id}%` } }] },
        order: [['createdAt', 'DESC']],
      }).catch(() => null),
    ]);
    const stJson = station ? toPlain(station) : {};
    const priorChgInfo = priorReq?.chargerInfo || {};

    const chargerPhoto = chgJson.image || priorChgInfo.chargerPhoto || priorChgInfo.image || '';
    let connectors = parseMaybeJson(chgJson.connectors || priorChgInfo.connectors || []);
    if (!Array.isArray(connectors) || connectors.length === 0) {
      connectors = [{
        connectorNumber: 1,
        connectorName: 'Gun 1 (Default)',
        connectorType: chgJson.connectorStandard || chgJson.connectorType || priorChgInfo.chargerStandard || 'CCS2',
        connectorMaxPower: chgJson.power || priorChgInfo.maxPowerOutput || 60,
        connectorCurrentType: chgJson.outputType || chgJson.type || 'DC',
        status: 'Available',
      }];
    }

    const chargerDetails = {
      chargerId: chgJson.id,
      stationId: chgJson.stationId || '',
      stationName: stJson.name || priorReq?.stationName || '',
      chargerName: chgJson.name || priorChgInfo.chargerName || 'Charger 1',
      serialNumber: chgJson.serialNumber || chgJson.id,
      model: chgJson.model || priorChgInfo.model || 'DC Fast',
      manufacturer: chgJson.manufacturer || priorChgInfo.manufacturer || 'Delta Electronics',
      outputType: chgJson.outputType || (chgJson.type?.includes('AC') ? 'AC' : 'DC') || 'DC',
      chargerStandard: chgJson.connectorStandard || chgJson.connectorType || priorChgInfo.chargerStandard || 'CCS2',
      maxPowerOutput: chgJson.power || priorChgInfo.maxPowerOutput || 60,
      numberOfConnectors: chgJson.numberOfConnectors || connectors.length || 1,
      connectors,
      pricingModel: chgJson.pricingModel || priorChgInfo.pricingModel || 'Per kWh',
      pricePerUnit: chgJson.pricePerUnit != null ? Number(chgJson.pricePerUnit) : (priorChgInfo.pricePerUnit ?? 18),
      idleFee: chgJson.idleFee != null ? Number(chgJson.idleFee) : (priorChgInfo.idleFee ?? 0),
      gracePeriod: chgJson.gracePeriod != null ? Number(chgJson.gracePeriod) : (priorChgInfo.gracePeriod ?? 15),
      ipRating: chgJson.ipRating || priorChgInfo.ipRating || 'IP55',
      ikRating: chgJson.ikRating || priorChgInfo.ikRating || 'IK10',
      minTemperature: chgJson.minTemp ?? priorChgInfo.minTemperature ?? -20,
      maxTemperature: chgJson.maxTemp ?? priorChgInfo.maxTemperature ?? 55,
      coolingType: chgJson.coolingType || priorChgInfo.coolingType || 'Liquid Cooled',
      efficiency: chgJson.efficiency ?? priorChgInfo.efficiency ?? 95,
      noiseLevel: chgJson.noiseLevel || priorChgInfo.noiseLevel || '< 65 dB',
      additionalFeatures: chgJson.additionalFeatures || priorChgInfo.additionalFeatures || '',
      inputVoltage: chgJson.inputVoltage ?? priorChgInfo.inputVoltage ?? 415,
      frequency: chgJson.frequency ?? priorChgInfo.frequency ?? 50,
      phaseType: chgJson.phaseType || priorChgInfo.phaseType || '3-Phase',
      powerFactor: chgJson.powerFactor ?? priorChgInfo.powerFactor ?? 0.99,
      powerEfficiency: chgJson.powerEfficiency ?? priorChgInfo.powerEfficiency ?? 96.0,
      baySpot: chgJson.baySpot || priorChgInfo.baySpot || '',
      floorLevel: chgJson.floorLevel || priorChgInfo.floorLevel || '',
      chargerPhoto,
      chargerPhotoUrl: this._getFullUrl(req, chargerPhoto),
    };

    const formattedCharger = {
      id: chgJson.id,
      ...chargerDetails,
      name: chargerDetails.chargerName,
      brand: chargerDetails.manufacturer,
      chargerType: chgJson.type || chgJson.outputType || priorChgInfo.chargerType || 'DC',
      type: chgJson.type || chgJson.outputType || priorChgInfo.chargerType || 'DC',
      connectorStandard: chargerDetails.chargerStandard,
      power: chargerDetails.maxPowerOutput,
      bayParkingSpot: chargerDetails.baySpot,
      description: chgJson.description || priorChgInfo.description || '',
      installationDate: chgJson.installationDate || priorChgInfo.installationDate || '',
      status: chgJson.status || 'active',
      chargerInfo: chargerDetails,
      stationInfo: {
        stationId: stJson.id || chgJson.stationId,
        stationName: stJson.name || '',
        address: stJson.address || '',
        city: stJson.city || '',
        state: stJson.state || '',
        pincode: stJson.pincode || '',
        contactNumber: stJson.contactNumber || '',
      },
      ownerInfo: {
        ownerId: stJson.ownerId || '',
        ownerName: stJson.ownerName || '',
      },
    };

    return { success: true, data: formattedCharger, ...formattedCharger };
  }

  async submitCrmChargerUpdateRequest(req) {
    const { Charger, Station, CrmOnboardingRequest, Notification } = this.models;
    const { body, uploadedFiles } = await this._extractMultipartOrBody(req, { fixedFolder: 'charger' });

    const chargerId = req?.params?.id || body?.targetChargerId || body?.chargerId || body?.id || body?.serialNumber;
    let charger = chargerId ? await Charger.findByPk(chargerId).catch(() => null) : null;
    if (!charger && chargerId) {
      charger = await Charger.findOne({ where: { serialNumber: chargerId } }).catch(() => null)
        || await Charger.findOne({ where: { ocppId: chargerId } }).catch(() => null);
    }

    let crmReqExisting = null;
    if (!charger && chargerId) {
      crmReqExisting = await CrmOnboardingRequest.findByPk(chargerId).catch(() => null);
      if (!crmReqExisting) {
        crmReqExisting = await CrmOnboardingRequest.findOne({
          where: { [Op.or]: [{ createdChargerId: chargerId }, { id: { [Op.iLike]: `%${chargerId}%` } }] },
          order: [['createdAt', 'DESC']],
        }).catch(() => null);
      }
    }

    if (!charger && !crmReqExisting) {
      throw createHttpError(`Charger or onboarding request with ID "${chargerId}" was not found.`, 404);
    }

    const chgJson = charger ? toPlain(charger) : {};
    const rawChargerInfo = body.chargerInfo || {};
    const station = chgJson.stationId ? await Station.findByPk(chgJson.stationId).catch(() => null) : null;
    const stJson = station ? toPlain(station) : {};

    let chargerPhoto = uploadedFiles.chargerPhoto || uploadedFiles.image || body.chargerPhoto || body.image || rawChargerInfo.chargerPhoto || rawChargerInfo.image || chgJson.image || crmReqExisting?.chargerInfo?.chargerPhoto || '';
    if (chargerPhoto && typeof chargerPhoto === 'string' && (chargerPhoto.startsWith('data:') || chargerPhoto.length > 500)) {
      chargerPhoto = this._processDocValue(chargerPhoto, 'chargerPhoto') || chargerPhoto;
    }

    let connectors = parseMaybeJson(body.connectors || rawChargerInfo.connectors || chgJson.connectors || crmReqExisting?.chargerInfo?.connectors || []);
    if (!Array.isArray(connectors) || connectors.length === 0) {
      connectors = [{
        connectorNumber: 1,
        connectorName: 'Gun 1 (Default)',
        connectorType: body.chargerStandard || rawChargerInfo.chargerStandard || chgJson.connectorStandard || crmReqExisting?.chargerInfo?.chargerStandard || 'CCS2',
        connectorMaxPower: body.maxPowerOutput || rawChargerInfo.maxPowerOutput || chgJson.power || crmReqExisting?.chargerInfo?.maxPowerOutput || 60,
        connectorCurrentType: body.outputType || rawChargerInfo.outputType || chgJson.outputType || crmReqExisting?.chargerInfo?.outputType || 'DC',
        status: 'Available',
      }];
    } else if (connectors.length > 2) {
      throw createHttpError('Validation Error: User can add a maximum of 2 connectors.', 400);
    }

    const maxPwr = body.maxPowerOutput !== undefined && body.maxPowerOutput !== ''
      ? Number(body.maxPowerOutput)
      : (rawChargerInfo.maxPowerOutput !== undefined ? Number(rawChargerInfo.maxPowerOutput) : (chgJson.power ?? crmReqExisting?.chargerInfo?.maxPowerOutput ?? 60));

    const mergedChargerInfo = {
      chargerId: charger ? charger.id : (crmReqExisting?.createdChargerId || crmReqExisting?.id || ''),
      targetChargerId: charger ? charger.id : (crmReqExisting?.createdChargerId || crmReqExisting?.id || ''),
      id: charger ? charger.id : (crmReqExisting?.createdChargerId || crmReqExisting?.id || ''),
      stationId: chgJson.stationId || station?.id || crmReqExisting?.stationInfo?.stationId || '',
      stationName: body.stationName || stJson.name || crmReqExisting?.stationName || '',
      chargerName: body.chargerName || body.name || rawChargerInfo.chargerName || rawChargerInfo.name || chgJson.name || crmReqExisting?.chargerInfo?.chargerName || 'Charger 1',
      name: body.chargerName || body.name || rawChargerInfo.chargerName || rawChargerInfo.name || chgJson.name || crmReqExisting?.chargerInfo?.chargerName || 'Charger 1',
      manufacturer: body.manufacturer || body.brand || rawChargerInfo.manufacturer || rawChargerInfo.brand || chgJson.manufacturer || crmReqExisting?.chargerInfo?.manufacturer || 'Delta Electronics',
      brand: body.manufacturer || body.brand || rawChargerInfo.manufacturer || rawChargerInfo.brand || chgJson.manufacturer || crmReqExisting?.chargerInfo?.manufacturer || 'Delta Electronics',
      model: body.model || rawChargerInfo.model || chgJson.model || crmReqExisting?.chargerInfo?.model || 'DC Fast',
      serialNumber: body.serialNumber || rawChargerInfo.serialNumber || chgJson.serialNumber || charger?.id || crmReqExisting?.chargerInfo?.serialNumber || '',
      outputType: body.outputType || rawChargerInfo.outputType || chgJson.outputType || crmReqExisting?.chargerInfo?.outputType || 'DC',
      chargerType: body.chargerType || body.type || rawChargerInfo.chargerType || chgJson.type || crmReqExisting?.chargerInfo?.chargerType || 'DC',
      chargerStandard: body.chargerStandard || body.connectorStandard || rawChargerInfo.chargerStandard || chgJson.connectorStandard || crmReqExisting?.chargerInfo?.chargerStandard || 'CCS2',
      connectorStandard: body.chargerStandard || body.connectorStandard || rawChargerInfo.chargerStandard || chgJson.connectorStandard || crmReqExisting?.chargerInfo?.chargerStandard || 'CCS2',
      maxPowerOutput: maxPwr,
      power: maxPwr,
      numberOfConnectors: connectors.length,
      connectors,
      pricingModel: body.pricingModel || rawChargerInfo.pricingModel || chgJson.pricingModel || crmReqExisting?.chargerInfo?.pricingModel || 'Per kWh',
      pricePerUnit: body.pricePerUnit !== undefined && body.pricePerUnit !== '' ? Number(body.pricePerUnit) : (rawChargerInfo.pricePerUnit ?? chgJson.pricePerUnit ?? crmReqExisting?.chargerInfo?.pricePerUnit ?? 18),
      idleFee: body.idleFee !== undefined && body.idleFee !== '' ? Number(body.idleFee) : (rawChargerInfo.idleFee ?? chgJson.idleFee ?? crmReqExisting?.chargerInfo?.idleFee ?? 0),
      gracePeriod: body.gracePeriod !== undefined && body.gracePeriod !== '' ? Number(body.gracePeriod) : (rawChargerInfo.gracePeriod ?? chgJson.gracePeriod ?? crmReqExisting?.chargerInfo?.gracePeriod ?? 15),
      ipRating: body.ipRating || rawChargerInfo.ipRating || chgJson.ipRating || crmReqExisting?.chargerInfo?.ipRating || 'IP55',
      ikRating: body.ikRating || rawChargerInfo.ikRating || chgJson.ikRating || crmReqExisting?.chargerInfo?.ikRating || 'IK10',
      minTemperature: body.minTemperature !== undefined && body.minTemperature !== '' ? Number(body.minTemperature) : (rawChargerInfo.minTemperature ?? chgJson.minTemp ?? crmReqExisting?.chargerInfo?.minTemperature ?? -20),
      maxTemperature: body.maxTemperature !== undefined && body.maxTemperature !== '' ? Number(body.maxTemperature) : (rawChargerInfo.maxTemperature ?? chgJson.maxTemp ?? crmReqExisting?.chargerInfo?.maxTemperature ?? 55),
      coolingType: body.coolingType || rawChargerInfo.coolingType || chgJson.coolingType || crmReqExisting?.chargerInfo?.coolingType || 'Liquid Cooled',
      efficiency: body.efficiency !== undefined && body.efficiency !== '' ? Number(body.efficiency) : (rawChargerInfo.efficiency ?? chgJson.efficiency ?? crmReqExisting?.chargerInfo?.efficiency ?? 95),
      noiseLevel: body.noiseLevel || rawChargerInfo.noiseLevel || chgJson.noiseLevel || crmReqExisting?.chargerInfo?.noiseLevel || '< 65 dB',
      additionalFeatures: body.additionalFeatures || rawChargerInfo.additionalFeatures || chgJson.additionalFeatures || crmReqExisting?.chargerInfo?.additionalFeatures || '',
      inputVoltage: body.inputVoltage !== undefined && body.inputVoltage !== '' ? Number(body.inputVoltage) : (rawChargerInfo.inputVoltage ?? chgJson.inputVoltage ?? crmReqExisting?.chargerInfo?.inputVoltage ?? 415),
      frequency: body.frequency !== undefined && body.frequency !== '' ? Number(body.frequency) : (rawChargerInfo.frequency ?? chgJson.frequency ?? crmReqExisting?.chargerInfo?.frequency ?? 50),
      phaseType: body.phaseType || rawChargerInfo.phaseType || chgJson.phaseType || crmReqExisting?.chargerInfo?.phaseType || '3-Phase',
      powerFactor: body.powerFactor !== undefined && body.powerFactor !== '' ? Number(body.powerFactor) : (rawChargerInfo.powerFactor ?? chgJson.powerFactor ?? crmReqExisting?.chargerInfo?.powerFactor ?? 0.99),
      powerEfficiency: body.powerEfficiency !== undefined && body.powerEfficiency !== '' ? Number(body.powerEfficiency) : (rawChargerInfo.powerEfficiency ?? chgJson.powerEfficiency ?? crmReqExisting?.chargerInfo?.powerEfficiency ?? 96.0),
      baySpot: body.baySpot || rawChargerInfo.baySpot || chgJson.baySpot || crmReqExisting?.chargerInfo?.baySpot || '',
      floorLevel: body.floorLevel || rawChargerInfo.floorLevel || chgJson.floorLevel || crmReqExisting?.chargerInfo?.floorLevel || '',
      chargerPhoto,
      requestType: 'UPDATE_CHARGER',
    };

    if (crmReqExisting && !charger) {
      const updatedChargerInfo = { ...(crmReqExisting.chargerInfo || {}), ...mergedChargerInfo };
      const updated = await CrmOnboardingRequest.updateByPk(crmReqExisting.id, {
        chargerInfo: updatedChargerInfo,
        status: 'Pending',
        rejectionReason: null,
        rejectionFeedback: null,
      });

      const notifPayload = {
        id: `NOTIF-CHG-UPD-${crmReqExisting.id}`,
        title: 'Charger Onboarding Update Request',
        message: `Charger onboarding update request received for "${mergedChargerInfo.chargerName || crmReqExisting.id}". Status: Pending. Super Admin review pending.`,
        desc: `Charger onboarding update request received for "${mergedChargerInfo.chargerName || crmReqExisting.id}". Status: Pending. Super Admin review pending.`,
        type: 'crm_charger_update',
        category: 'crm',
        entityType: 'charger_update',
        entityId: crmReqExisting.id,
        priority: 'high',
        read: false,
        isRead: false,
        targetAudience: 'SUPER_ADMIN',
      };
      await Notification.create(notifPayload).catch(() => null);
      this._emitSocketNotification(notifPayload);

      const formatted = this._formatCrmRequestResponse(updated || crmReqExisting, req);
      return {
        success: true,
        message: 'Charger onboarding update request submitted successfully. Pending Super Admin approval.',
        requestId: crmReqExisting.id,
        status: 'Pending',
        data: formatted,
        ...formatted,
      };
    }

    const requestId = `CRM-CHG-UPD-${Date.now().toString().slice(-4)}${Math.floor(100 + Math.random() * 900)}`;
    const crmReq = await CrmOnboardingRequest.create({
      id: requestId,
      status: 'Pending',
      stationName: stJson.name || body.stationName || 'EV Station',
      ownerName: stJson.ownerName || '',
      city: stJson.city || '',
      state: stJson.state || '',
      chargerInfo: mergedChargerInfo,
      stationInfo: {
        stationId: stJson.id || charger?.stationId || '',
        stationName: stJson.name,
        address: stJson.address,
        city: stJson.city,
        state: stJson.state,
        contactNumber: stJson.contactNumber,
      },
      ownerInfo: { ownerId: stJson.ownerId, ownerName: stJson.ownerName },
      createdStationId: station ? station.id : (charger?.stationId || null),
      createdChargerId: charger ? charger.id : null,
      createdOwnerId: stJson.ownerId,
      tenantId: 1,
    });

    const notifPayload = {
      id: `NOTIF-CHG-UPD-${crmReq.id}`,
      title: 'Charger Update Request',
      message: `Charger update request received for "${mergedChargerInfo.chargerName}" (${charger?.id || crmReq.id}) at station "${stJson.name || 'Station'}". Pending Super Admin review.`,
      desc: `Charger update request received for "${mergedChargerInfo.chargerName}" (${charger?.id || crmReq.id}) at station "${stJson.name || 'Station'}". Pending Super Admin review.`,
      type: 'crm_charger_update',
      category: 'crm',
      entityType: 'charger_update',
      entityId: crmReq.id,
      priority: 'high',
      read: false,
      isRead: false,
      targetAudience: 'SUPER_ADMIN',
    };
    await Notification.create(notifPayload).catch(() => null);
    this._emitSocketNotification(notifPayload);

    const formatted = this._formatCrmRequestResponse(crmReq, req);
    return {
      success: true,
      message: 'Charger update request submitted successfully. Pending Super Admin approval.',
      requestId: crmReq.id,
      status: 'Pending',
      data: formatted,
      ...formatted,
    };
  }

  async getSuperadminSupportTicketsList() {
    const { SupportTicket, User } = this.models;
    const [tickets, users] = await Promise.all([
      SupportTicket.findAll({ order: [['createdAt', 'DESC']] }).catch(() => []),
      User.findAll({ attributes: ['id', 'name', 'role', 'avatar', 'photo', 'email', 'mobile'] }).catch(() => []),
    ]);
    const userMap = new Map();
    users.forEach((u) => userMap.set(String(u.id), toPlain(u)));

    return tickets.map((t) => {
      const plain = toPlain(t);
      const user = plain.userId ? userMap.get(String(plain.userId)) : null;
      const resolvedName = user?.name || plain.userName || 'Unknown User';
      plain.userName = resolvedName;
      plain.context = user?.role || plain.context;
      plain.assignedToName = userMap.get(String(plain.assignedTo))?.name || 'Unassigned';
      const rawAvatar = user?.avatar || user?.photo || plain.avatar || null;
      let finalAvatar = '';
      if (rawAvatar && typeof rawAvatar === 'string' && rawAvatar.trim() !== '') {
        const trimmed = rawAvatar.trim();
        if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('/uploads/') || trimmed.startsWith('data:')) {
          finalAvatar = trimmed;
        } else {
          finalAvatar = `/uploads/profile/${trimmed}`;
        }
      } else {
        finalAvatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(resolvedName)}&background=e6f5eb&color=1da039&bold=true`;
      }
      plain.avatar = finalAvatar;
      plain.userAvatar = finalAvatar;
      plain.photo = finalAvatar;
      return plain;
    });
  }

  async getSuperadminProfile(req) {
    const { User } = this.models;
    const reqUser = req?.user;
    const userId = reqUser?.id || reqUser?.sub;
    const userEmail = reqUser?.email;

    let user = null;
    if (userId) user = await User.findByPk(userId).catch(() => null);
    if (!user && userEmail) user = await User.findOne({ where: { email: userEmail } }).catch(() => null);
    if (!user && userId) user = await User.findOne({ where: { [Op.or]: [{ id: userId }, { email: userId }] } }).catch(() => null);
    if (!user) user = await User.findOne({ where: { role: { [Op.iLike]: '%SUPER_ADMIN%' } } }).catch(() => null);
    if (!user) user = await User.findOne({ where: { role: { [Op.iLike]: '%ADMIN%' } } }).catch(() => null);

    const effectiveId = user?.id || userId || 'SA_001';
    const effectiveName = user?.name || reqUser?.preferred_username || reqUser?.name || 'Super Admin';
    const effectiveEmail = user?.email || userEmail || getBrandConfig().demoSuperAdminEmail;

    let avatarUrl = '';
    if (user?.avatar) {
      const s = String(user.avatar);
      if (s.startsWith('http://') || s.startsWith('https://') || s.startsWith('data:')) avatarUrl = s;
      else {
        const clean = s.replace(/\\/g, '/').replace(/^\//, '');
        let baseUrl = process.env.BACKEND_URL || `${req?.headers?.['x-forwarded-proto'] || 'http'}://${req?.headers?.host || 'localhost:9080'}/`;
        if (!baseUrl.endsWith('/')) baseUrl += '/';
        avatarUrl = baseUrl + clean;
      }
    }

    return {
      profile: {
        id: effectiveId,
        name: effectiveName,
        email: effectiveEmail,
        phone: user?.mobile || user?.phone || '',
        city: user?.city || 'Jaipur',
        address: user?.address || '',
        createdAt: user?.createdAt || new Date(),
        updatedAt: user?.updatedAt || new Date(),
        lastLogin: user?.updatedAt || new Date(),
        sessionTimeout: user?.sessionTimeout || '30',
        altPhone: user?.altPhone || '',
        designation: user?.designation || user?.role || 'Super Admin',
        is2FAEnabled: user?.is2FAEnabled || false,
        loginAlerts: user?.loginAlerts || false,
        role: user?.role || 'SUPER_ADMIN',
        avatar: avatarUrl,
        passwordUpdatedAt: user?.passwordUpdatedAt || null,
      },
    };
  }
}
