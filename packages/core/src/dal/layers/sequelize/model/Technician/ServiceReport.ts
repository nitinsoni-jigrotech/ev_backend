// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import {
  BelongsTo,
  Column,
  DataType,
  ForeignKey,
  Model,
  PrimaryKey,
  Table,
} from 'sequelize-typescript';
import { Location } from '../Location/Location.js';
import { Fault } from './Fault.js';

@Table({ tableName: 'TechnicianServiceReports' })
export class ServiceReport extends Model {
  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string; // TKT-10410, etc.

  @ForeignKey(() => Fault)
  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare faultId?: string | null;

  @BelongsTo(() => Fault, 'faultId')
  declare fault?: any | null;

  @ForeignKey(() => Location)
  @Column({
    type: DataType.INTEGER,
    allowNull: false,
  })
  declare stationId: number;

  @BelongsTo(() => Location, 'stationId')
  declare station?: Location;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare chargerId: string; // e.g. cp001

  @Column({
    type: DataType.TEXT,
    allowNull: false,
  })
  declare issue: string;

  @Column({
    type: DataType.TEXT,
    allowNull: false,
  })
  declare resolution: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare partsReplaced: string;

  @Column(DataType.TEXT)
  declare notes?: string | null;

  @Column({
    type: DataType.JSONB,
    defaultValue: [],
  })
  declare beforePhotos: string[];

  @Column({
    type: DataType.JSONB,
    defaultValue: [],
  })
  declare afterPhotos: string[];

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare responseTime: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare repairTime: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare downtime: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare slaStatus: string; // 'Met' | 'Missed'

  @Column(DataType.INTEGER)
  declare jobRating?: number | null;

  @Column(DataType.TEXT)
  declare customerFeedback?: string | null;

  @Column({
    type: DataType.JSONB,
    defaultValue: [],
  })
  declare timeline: any[]; // [{ time: string, title: string, detail: string }]

  @Column({
    type: DataType.DATE,
    allowNull: false,
  })
  declare createdAt: Date;
}
