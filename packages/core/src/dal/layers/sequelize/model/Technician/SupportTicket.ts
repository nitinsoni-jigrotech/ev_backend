// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import {
  BelongsTo,
  Column,
  DataType,
  ForeignKey,
  Model,
  Table,
} from 'sequelize-typescript';
import { User } from './User.js';

@Table({ tableName: 'SupportTickets' })
export class SupportTicket extends Model {
  @Column({
    field: 'category',
    type: DataType.STRING,
    allowNull: false,
  })
  declare issueType: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare priority: string;

  @Column({
    type: DataType.TEXT,
    allowNull: false,
  })
  declare description: string;

  @Column({ field: 'attachment', type: DataType.TEXT })
  declare attachmentUrl?: string | null;

  @Column({
    type: DataType.STRING,
    allowNull: false,
    defaultValue: 'Open',
  })
  declare status: string; // 'Open' | 'Closed'

  @ForeignKey(() => User)
  @Column({
    field: 'userId',
    type: DataType.STRING,
    allowNull: false,
  })
  declare technicianId: string;

  @BelongsTo(() => User, 'technicianId')
  declare technician?: any;

  @Column({
    type: DataType.DATE,
    allowNull: false,
  })
  declare createdAt: Date;
}
