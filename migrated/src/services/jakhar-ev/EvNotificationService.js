import crypto from 'node:crypto';
import { query, queryAll, queryOne } from '../../common/db/index.js';
import { createAppModels } from '../../common/models/index.js';

export const EV_NOTIFICATION_TYPES = [
  'booking_confirmation',
  'charging_start',
  'charging_complete',
  'payment_success',
  'booking_reminder',
  'special_offer',
  'general',
];

const TYPE_DEFAULTS = {
  booking_confirmation: { title: 'Booking Confirmation', actionLabel: 'View Details' },
  charging_start: { title: 'Charging Start Alert' },
  charging_complete: { title: 'Charging Complete Alert', actionLabel: 'View Summary' },
  payment_success: { title: 'Payment Success', actionLabel: 'View Invoice' },
  booking_reminder: { title: 'Booking Reminder' },
  special_offer: { title: 'Special Offer' },
  general: { title: 'Notification' },
};

export class NotificationError extends Error {
  constructor(message, statusCode = 400, code = 'NOTIFICATION_ERROR') {
    super(message);
    this.name = 'NotificationError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class EvNotificationService {
  constructor(deps = {}) {
    this.models = deps.models || createAppModels(deps.logger || console);
    this.logger = deps.logger || console;
  }

  static dateGroup(date) {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfYesterday = new Date(startOfToday);
    startOfYesterday.setDate(startOfYesterday.getDate() - 1);

    if (date >= startOfToday) return 'Today';
    if (date >= startOfYesterday) return 'Yesterday';
    return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  static present(row) {
    const created = row.createdAt ? new Date(row.createdAt) : new Date();
    const time = created.toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
    });
    return {
      ...row,
      dateGroup: EvNotificationService.dateGroup(created),
      time,
    };
  }

  async listNotifications(userId, q = {}) {
    const limit = q.limit ? Number(q.limit) : undefined;
    const page = q.page ? Number(q.page) : undefined;
    const offset = q.offset !== undefined ? Number(q.offset) : (page && limit ? (page - 1) * limit : undefined);

    const conditions = [`"userId" = $1`];
    const params = [userId];

    if (q.filter === 'unread') {
      conditions.push(`"isRead" = false`);
    }
    if (q.type) {
      params.push(q.type);
      conditions.push(`"type" = $${params.length}`);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const countRow = await queryOne(`SELECT COUNT(*)::int AS total FROM "EvNotifications" ${whereClause}`, params);
    const unreadRow = await queryOne(
      `SELECT COUNT(*)::int AS unread FROM "EvNotifications" WHERE "userId" = $1 AND "isRead" = false`,
      [userId],
    );

    const listParams = [...params];
    let limitClause = '';
    if (limit && !Number.isNaN(limit)) {
      listParams.push(limit);
      limitClause += ` LIMIT $${listParams.length}`;
    }
    if (offset !== undefined && !Number.isNaN(offset)) {
      listParams.push(offset);
      limitClause += ` OFFSET $${listParams.length}`;
    }

    const rows = await queryAll(
      `SELECT * FROM "EvNotifications" ${whereClause} ORDER BY "createdAt" DESC${limitClause}`,
      listParams,
    );

    const count = Number(countRow?.total ?? rows.length);
    const unreadCount = Number(unreadRow?.unread ?? 0);
    const notifications = rows.map((r) => EvNotificationService.present(r));

    const groups = [];
    for (const n of notifications) {
      let group = groups.find((g) => g.label === n.dateGroup);
      if (!group) {
        group = { label: n.dateGroup, items: [] };
        groups.push(group);
      }
      group.items.push(n);
    }

    const totalPages = limit ? Math.ceil(count / limit) : 1;
    return {
      unreadCount,
      total: count,
      totalPages,
      currentPage: page || 1,
      limit: limit || count,
      notifications,
      groups,
    };
  }

  async getUnreadCount(userId) {
    const row = await queryOne(
      `SELECT COUNT(*)::int AS count FROM "EvNotifications" WHERE "userId" = $1 AND "isRead" = false`,
      [userId],
    );
    return { unreadCount: Number(row?.count ?? 0) };
  }

  async markAllRead(userId, notificationIds) {
    let res;
    if (Array.isArray(notificationIds) && notificationIds.length > 0) {
      res = await query(
        `UPDATE "EvNotifications" SET "isRead" = true, "updatedAt" = NOW()
         WHERE "userId" = $1 AND "isRead" = false AND "id" = ANY($2::text[])`,
        [userId, notificationIds],
      );
      return {
        message: `${res.rowCount || 0} selected notifications marked read`,
        updated: res.rowCount || 0,
      };
    }
    res = await query(
      `UPDATE "EvNotifications" SET "isRead" = true, "updatedAt" = NOW()
       WHERE "userId" = $1 AND "isRead" = false`,
      [userId],
    );
    return { message: 'All notifications marked read', updated: res.rowCount || 0 };
  }

  async deleteMultipleNotifications(userId, notificationIds) {
    let res;
    if (Array.isArray(notificationIds) && notificationIds.length > 0) {
      res = await query(
        `DELETE FROM "EvNotifications" WHERE "userId" = $1 AND "id" = ANY($2::text[])`,
        [userId, notificationIds],
      );
      return {
        message: `${res.rowCount || 0} selected notifications deleted`,
        deletedCount: res.rowCount || 0,
      };
    }
    res = await query(`DELETE FROM "EvNotifications" WHERE "userId" = $1`, [userId]);
    return { message: 'All notifications deleted', deletedCount: res.rowCount || 0 };
  }

  async markRead(id) {
    const notification = await this.models.EvNotification.findByPk(id);
    if (!notification) throw new NotificationError('Notification not found', 404, 'NOT_FOUND');
    const updated = await this.models.EvNotification.updateByPk(id, { isRead: true, updatedAt: new Date() });
    return { notification: updated || { ...notification, isRead: true } };
  }

  async deleteNotification(id) {
    const notification = await this.models.EvNotification.findByPk(id);
    if (!notification) throw new NotificationError('Notification not found', 404, 'NOT_FOUND');
    await this.models.EvNotification.deleteAll({ id });
    return { deleted: true };
  }

  async createNotification(body = {}) {
    if (!body.userId) throw new NotificationError('userId is required', 400, 'MISSING_USER');
    const defaults = TYPE_DEFAULTS[body.type] || TYPE_DEFAULTS.general;
    const notification = await this.models.EvNotification.create({
      id: crypto.randomUUID(),
      userId: body.userId,
      type: body.type || 'general',
      title: body.title || defaults.title,
      message: body.message || '',
      isRead: false,
      actionLabel: body.actionLabel ?? defaults.actionLabel ?? null,
      actionRef: body.actionRef ?? null,
    });
    return { notification };
  }
}

export default EvNotificationService;
