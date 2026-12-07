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
import { Fault } from './Fault.js';
import { User } from './User.js';

@Table({ tableName: 'TechnicianInspectionChecklists' })
export class InspectionChecklist extends Model {
  @ForeignKey(() => Fault)
  @Column({
    type: DataType.STRING,
    allowNull: false,
    unique: true,
  })
  declare faultId: string;

  @BelongsTo(() => Fault, 'faultId')
  declare fault?: any;

  @ForeignKey(() => User)
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare technicianId: string;

  @BelongsTo(() => User, 'technicianId')
  declare technician?: any;

  @Column({
    type: DataType.JSONB,
    allowNull: false,
  })
  declare items: any; // [{ task_name: string, checked: boolean, remark: string }]

  @Column(DataType.TEXT)
  declare technicianRemarks?: string | null;

  @Column({
    type: DataType.JSONB,
    defaultValue: [],
  })
  declare photos: string[]; // URLs array

  @Column({
    type: DataType.DATE,
    allowNull: false,
  })
  declare completedAt: Date;
}
