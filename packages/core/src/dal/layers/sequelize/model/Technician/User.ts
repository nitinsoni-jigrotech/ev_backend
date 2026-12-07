// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import {
  Column,
  DataType,
  Model,
  PrimaryKey,
  Table,
  HasMany,
} from 'sequelize-typescript';
import { Fault } from './Fault.js';
import { InspectionChecklist } from './InspectionChecklist.js';
import { InventoryRequest } from './InventoryRequest.js';
import { InventoryUsage } from './InventoryUsage.js';
import { SupportTicket } from './SupportTicket.js';
import { Notification } from './Notification.js';

@Table({ tableName: 'Users' })
export class User extends Model {
  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
    unique: true,
  })
  declare email: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare password: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare name: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare role: string; // 'TECHNICIAN' | 'SUPERADMIN' | 'ADMIN' | 'STATION_OWNER'

  @Column({
    type: DataType.STRING,
    allowNull: true,
    defaultValue: 'Available',
  })
  declare status?: string | null;

  @Column(DataType.TEXT('long'))
  declare avatar?: string | null;

  @Column(DataType.STRING)
  declare otp?: string | null;

  @Column(DataType.DATE)
  declare otpExpiresAt?: Date | null;

  @HasMany(() => Fault, 'technicianId')
  declare faults?: any[];

  @HasMany(() => InspectionChecklist, 'technicianId')
  declare checklists?: any[];

  @HasMany(() => InventoryRequest, 'technicianId')
  declare inventoryRequests?: any[];

  @HasMany(() => InventoryUsage, 'technicianId')
  declare inventoryUsages?: any[];

  @HasMany(() => SupportTicket, 'technicianId')
  declare supportTickets?: any[];

  @HasMany(() => Notification, 'userId')
  declare notifications?: any[];
}
