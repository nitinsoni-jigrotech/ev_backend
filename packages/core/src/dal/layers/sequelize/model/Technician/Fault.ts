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
  HasMany,
  HasOne,
} from 'sequelize-typescript';
import { Location } from '../Location/Location.js';
import { User } from './User.js';
import { InspectionChecklist } from './InspectionChecklist.js';
import { ServiceReport } from './ServiceReport.js';

@Table({ tableName: 'TechnicianFaults' })
export class Fault extends Model {
  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare chargerId: string; // ocppConnectionName of ChargingStation

  @ForeignKey(() => Location)
  @Column({
    type: DataType.INTEGER,
    allowNull: false,
  })
  declare stationId: number;

  @BelongsTo(() => Location, 'stationId')
  declare station?: Location;

  @ForeignKey(() => User)
  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare technicianId?: string | null;

  @BelongsTo(() => User, 'technicianId')
  declare technician?: any | null;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare errorCode: string; // E-204 OVER_TEMP, etc.

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare priority: string; // 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW'

  @Column({
    type: DataType.STRING,
    allowNull: false,
    defaultValue: 'Open',
  })
  declare status: string; // 'Open' | 'In Progress' | 'Escalated' | 'Resolved'

  @Column({
    type: DataType.DATE,
    allowNull: false,
  })
  declare reportedAt: Date;

  @Column({
    type: DataType.TEXT,
    allowNull: false,
  })
  declare description: string;

  @Column(DataType.STRING)
  declare escalationReason?: string | null;

  @Column(DataType.TEXT)
  declare escalationComments?: string | null;

  @HasOne(() => InspectionChecklist, 'faultId')
  declare checklist?: any;

  @HasOne(() => ServiceReport, 'faultId')
  declare serviceReport?: any;
}
