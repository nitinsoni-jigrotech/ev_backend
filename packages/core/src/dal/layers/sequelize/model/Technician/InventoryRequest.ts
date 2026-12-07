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

@Table({ tableName: 'TechnicianInventoryRequests' })
export class InventoryRequest extends Model {
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare partName: string;

  @Column({
    type: DataType.INTEGER,
    allowNull: false,
  })
  declare quantity: number;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare priority: string; // 'Low' | 'Medium' | 'High'

  @Column({
    type: DataType.TEXT,
    allowNull: false,
  })
  declare reason: string;

  @ForeignKey(() => User)
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare technicianId: string;

  @BelongsTo(() => User, 'technicianId')
  declare technician?: any;

  @Column({
    type: DataType.STRING,
    allowNull: false,
    defaultValue: 'Pending',
  })
  declare status: string; // 'Pending' | 'Approved' | 'Rejected'

  @Column({
    type: DataType.DATE,
    allowNull: false,
  })
  declare createdAt: Date;
}
