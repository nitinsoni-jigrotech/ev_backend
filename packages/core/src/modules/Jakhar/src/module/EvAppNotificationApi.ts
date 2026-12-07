// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { ILogObj } from 'tslog';
import { Logger } from 'tslog';
import crypto from 'crypto';
import { AbstractModuleApi, HttpMethod, Namespace, AsDataEndpoint } from '@citrineos/base';
import { JakharModule } from './module.js';
import type { IJakharModuleApi } from './interface.js';
import { EvNotification } from '../../../../dal/layers/sequelize/model/EvNotification.js';
import { Op } from 'sequelize';
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../../../../util/authorization/provider/OIDCAuthProvider.js';
import { GlobalResponse } from '../util/GlobalResponse.js';

// ─── Schemas ────────────────────────────────────────────────────────────────

// Notification "type" values used by the EV app Notification screen. Each maps to
// a default title and (optional) call-to-action link shown on the card.
const EV_NOTIFICATION_TYPES = [
  'booking_confirmation', // "Booking Confirmation"   → View Details
  'charging_start', // "Charging Start Alert"
  'charging_complete', // "Charging Complete Alert" → View Summary
  'payment_success', // "Payment Success"         → View Invoice
  'booking_reminder', // "Booking Reminder"
  'special_offer', // "Special Offer"
  'general', // catch-all
];

const CreateEvNotificationSchema = {
  $id: 'CreateEvNotificationSchema',
  type: 'object',
  required: ['userId', 'type'],
  properties: {
    userId: { type: 'string', minLength: 1 },
    type: { type: 'string', enum: EV_NOTIFICATION_TYPES },
    title: { type: 'string' }, // optional — derived from `type` when omitted
    message: { type: 'string' },
    actionLabel: { type: 'string' }, // "View Details" / "View Summary" / "View Invoice"
    actionRef: { type: 'string' }, // bookingId / transactionId / offerCode the action targets
  },
};

// ─── API Class ───────────────────────────────────────────────────────────────

/**
 * EV app "Notification" screen API.
 *
 * Lives in its own AbstractModuleApi (the Jakhar module already hosts several:
 * JakharDataApi, AdminDataApi, EvAppDataApi) so the notification routes are
 * self-contained. All routes are prefixed `/data/ev/notifications/...`.
 */
export class EvAppNotificationApi
  extends AbstractModuleApi<JakharModule>
  implements IJakharModuleApi
{
  // Per-type presentation defaults (title + call-to-action) mirroring the UI.
  private static readonly TYPE_DEFAULTS: Record<string, { title: string; actionLabel?: string }> = {
    booking_confirmation: { title: 'Booking Confirmation', actionLabel: 'View Details' },
    charging_start: { title: 'Charging Start Alert' },
    charging_complete: { title: 'Charging Complete Alert', actionLabel: 'View Summary' },
    payment_success: { title: 'Payment Success', actionLabel: 'View Invoice' },
    booking_reminder: { title: 'Booking Reminder' },
    special_offer: { title: 'Special Offer' },
    general: { title: 'Notification' },
  };

  constructor(jakharModule: JakharModule, server: FastifyInstance, logger?: Logger<ILogObj>) {
    super(jakharModule, server, null, logger);
  }

  protected registerSystemConfigRoutes(_module: JakharModule) {
    /* skip — this API only exposes data endpoints */
  }

  /** Extract user ID from the Auth token if present, falling back to request.user.id */
  protected getUserId(request: FastifyRequest): string {
    const authHeader = request.headers['authorization'];
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      try {
        const decoded = jwt.verify(token, JWT_SECRET) as any;
        if (decoded && decoded.sub) {
          return decoded.sub;
        }
      } catch (e) {
        // Fallback if token is invalid
      }
    }
    return request.user?.id as string;
  }

  // ── Helpers ─────────────────────────────────────────────────────────────

  /** Buckets a timestamp into the date groups the UI renders (Today / Yesterday / date). */
  private static dateGroup(date: Date): string {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfYesterday = new Date(startOfToday);
    startOfYesterday.setDate(startOfYesterday.getDate() - 1);

    if (date >= startOfToday) return 'Today';
    if (date >= startOfYesterday) return 'Yesterday';
    return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  /** Shapes a row for the client and tags it with its date bucket. */
  private static present(row: any): any {
    const json = typeof row.toJSON === 'function' ? row.toJSON() : row;
    const created = json.createdAt ? new Date(json.createdAt) : new Date();
    
    // Format time, e.g., '10:30 AM' in IST
    const time = created.toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata'
    });

    return { 
      ...json, 
      dateGroup: EvAppNotificationApi.dateGroup(created),
      time 
    };
  }

  // ── Endpoints ─────────────────────────────────────────────────────────────

  /**
   * GET /data/ev/notifications/:userId?filter=all|unread&type=...
   * The Notification screen list. Supports the "All / Unread" tab via `filter`,
   * returns newest-first, and also groups rows by date (Today / Yesterday / date)
   * for convenient rendering.
   */
  @AsDataEndpoint('notifications' as unknown as Namespace, HttpMethod.Get)
  async listNotifications(
    request: FastifyRequest<{ Querystring: { filter?: string; type?: string; limit?: string; offset?: string; page?: string } }>,
  ): Promise<any> {
    const userId = this.getUserId(request) as string;
    const { filter, type } = request.query as any;
    const q = request.query as any;

    const limit = q.limit ? Number(q.limit) : undefined;
    const page = q.page ? Number(q.page) : undefined;
    const offset = q.offset !== undefined ? Number(q.offset) : (page && limit ? (page - 1) * limit : undefined);

    const where: any = { userId };
    if (filter === 'unread') where.isRead = false;
    if (type) where.type = type;

    const queryOptions: any = { where, order: [['createdAt', 'DESC']] };
    if (limit && !Number.isNaN(limit)) queryOptions.limit = limit;
    if (offset !== undefined && !Number.isNaN(offset)) queryOptions.offset = offset;

    const { rows, count } = await EvNotification.findAndCountAll(queryOptions);
    const unreadCount = await EvNotification.count({ where: { userId, isRead: false } });

    const notifications = rows.map((r: any) => EvAppNotificationApi.present(r));

    // Pre-grouped view for the UI's date sections, preserving newest-first order.
    const groups: Array<{ label: string; items: any[] }> = [];
    for (const n of notifications) {
      let group = groups.find((g) => g.label === n.dateGroup);
      if (!group) {
        group = { label: n.dateGroup, items: [] };
        groups.push(group);
      }
      group.items.push(n);
    }

    const totalPages = limit ? Math.ceil(count / limit) : 1;

    return GlobalResponse.success('Notifications fetched successfully', {
      unreadCount, 
      total: count, 
      totalPages,
      currentPage: page || 1,
      limit: limit || count,
      notifications, 
      groups 
    });
  }

  /** GET /data/ev/notifications/:userId/unread-count — badge count for the bell icon. */
  @AsDataEndpoint('notifications/unread-count' as unknown as Namespace, HttpMethod.Get)
  async getUnreadCount(request: FastifyRequest, reply: FastifyReply): Promise<any> {
    const userId = this.getUserId(request) as string;
    const count = await EvNotification.count({ where: { userId, isRead: false } });
    return GlobalResponse.success('Unread count fetched', { unreadCount: count });
  }

  /** PUT /data/ev/notifications/read-all — mark every or selected notifications read. */
  @AsDataEndpoint('notifications/read-all' as unknown as Namespace, HttpMethod.Put)
  async markAllRead(request: FastifyRequest<{ Body: { notificationIds?: string[] } }>, reply: FastifyReply): Promise<any> {
    const userId = this.getUserId(request) as string;
    const ids = request.body?.notificationIds;
    
    const whereClause: any = { userId, isRead: false };
    
    if (ids && Array.isArray(ids) && ids.length > 0) {
      whereClause.id = { [Op.in]: ids };
    }

    const [updated] = await EvNotification.update(
      { isRead: true },
      { where: whereClause },
    );
    
    const message = ids && ids.length > 0 ? `${updated} selected notifications marked read` : 'All notifications marked read';
    return GlobalResponse.success(message, { updated });
  }

  /** DELETE /data/ev/notifications/delete-all — delete all or selected notifications. */
  @AsDataEndpoint('notifications/delete-all' as unknown as Namespace, HttpMethod.Delete)
  async deleteMultipleNotifications(request: FastifyRequest<{ Body: { notificationIds?: string[] } }>, reply: FastifyReply): Promise<any> {
    const userId = this.getUserId(request) as string;
    const ids = request.body?.notificationIds;

    const whereClause: any = { userId };
    
    if (ids && Array.isArray(ids) && ids.length > 0) {
      whereClause.id = { [Op.in]: ids };
    }

    const deletedCount = await EvNotification.destroy({ where: whereClause });
    
    const message = ids && ids.length > 0 ? `${deletedCount} selected notifications deleted` : 'All notifications deleted';
    return GlobalResponse.success(message, { deletedCount });
  }

  /** PUT /data/ev/notifications/item/:id/read — mark a single notification read. */
  @AsDataEndpoint('notifications/item/:id/read' as unknown as Namespace, HttpMethod.Put)
  async markRead(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply): Promise<any> {
    const notification = await EvNotification.findByPk((request.params as any).id);
    if (!notification) {
      return reply.code(404).send(GlobalResponse.error('Notification not found', 404));
    }
    await notification.update({ isRead: true });
    return GlobalResponse.success('Notification marked read', { notification  });
  }

  /** DELETE /data/ev/notifications/item/:id — remove a single notification. */
  @AsDataEndpoint('notifications/item/:id' as unknown as Namespace, HttpMethod.Delete)
  async deleteNotification(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply): Promise<any> {
    const notification = await EvNotification.findByPk((request.params as any).id);
    if (!notification) {
      return reply.code(404).send(GlobalResponse.error('Notification not found', 404));
    }
    await notification.destroy();
    return GlobalResponse.success('Notification deleted');
  }

  /**
   * POST /data/ev/notifications — create a notification for a user.
   * Used by server-side triggers (booking confirmed, charging started/finished,
   * payment success, reminders, offers). `title`/`actionLabel` default from `type`.
   */
  @AsDataEndpoint('notifications' as unknown as Namespace, HttpMethod.Post, undefined, CreateEvNotificationSchema)
  async createNotification(request: FastifyRequest<{ Body: any }>, reply: FastifyReply): Promise<any> {
    const body = request.body as any;
    const defaults = EvAppNotificationApi.TYPE_DEFAULTS[body.type] || EvAppNotificationApi.TYPE_DEFAULTS.general;

    const notification = await EvNotification.create({
      id: crypto.randomUUID(),
      userId: body.userId,
      type: body.type,
      title: body.title || defaults.title,
      message: body.message || '',
      isRead: false,
      actionLabel: body.actionLabel ?? defaults.actionLabel,
      actionRef: body.actionRef,
    });
    return GlobalResponse.success('Notification created', { notification  });
  }

  // ─── path prefix ───────────────────────────────────────────────────────────

  protected _toDataPath(input: any): string {
    return super._toDataPath(input, '/ev');
  }
}
