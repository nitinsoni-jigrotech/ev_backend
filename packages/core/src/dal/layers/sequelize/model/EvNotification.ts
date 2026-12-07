// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

// Teaching Mode Comparison (Express.js + MongoDB):
// In Mongoose this would be an EvNotificationSchema referencing the owning User via `userId`.
// Here we back the EV app "Notification" screen, which shows a per-user feed grouped by date
// with an "All / Unread" filter. Unlike the global admin `Notification` model (broadcast only),
// every row here belongs to a single user and tracks read state.

export interface EvNotificationAttributes {
  id: string;
  userId: string; // owning EV app user
  // booking_confirmation | charging_start | charging_complete |
  // payment_success | booking_reminder | special_offer | general
  type: string;
  title: string; // e.g. "Booking Confirmation"
  message: string; // body copy shown under the title
  isRead?: boolean; // drives the "Unread" filter + badge count
  // Optional call-to-action shown as a link (e.g. "View Details", "View Summary", "View Invoice").
  actionLabel?: string;
  actionRef?: string; // id/route the action points at (bookingId, transactionId, offerCode, ...)
  tenantId?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

@Table
export class EvNotification
  extends Model<EvNotificationAttributes, EvNotificationAttributes>
  implements EvNotificationAttributes
{
  static readonly MODEL_NAME: string = 'EvNotification';

  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string;

  @Column(DataType.STRING)
  declare userId: string;

  @Column(DataType.STRING)
  declare type: string;

  @Column(DataType.STRING)
  declare title: string;

  @Column(DataType.TEXT)
  declare message: string;

  @Column({ type: DataType.BOOLEAN, defaultValue: false })
  declare isRead?: boolean;

  @Column(DataType.STRING)
  declare actionLabel?: string;

  @Column(DataType.STRING)
  declare actionRef?: string;

  @Column(DataType.STRING)
  declare tenantId?: string;
}
