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

@Table({ tableName: 'TechnicianInventoryUsages' })
export class InventoryUsage extends Model {
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare partName: string;

  @Column({
    type: DataType.INTEGER,
    allowNull: false,
  })
  declare quantityUsed: number;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare ticketId: string; // TKT-10421, etc.

  @Column(DataType.TEXT)
  declare notes?: string | null;

  @ForeignKey(() => User)
  @Column({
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
