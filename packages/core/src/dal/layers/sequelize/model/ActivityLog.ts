// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Table, Column, Model, DataType } from 'sequelize-typescript';

interface ActivityLogCreationAttributes {
  userId?: string;
  type?: string;
  activity?: string;
  details?: string;
  device?: string;
  ipAddress?: string;
  ip?: string;
  location?: string;
  icon?: string;
  iconColor?: string;
}

@Table({ tableName: 'ActivityLogs' })
export class ActivityLog extends Model<ActivityLog, ActivityLogCreationAttributes> {
  @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
  declare id: number;

  @Column(DataType.STRING)
  declare userId: string;

  @Column(DataType.STRING)
  declare type: string;

  @Column(DataType.STRING)
  declare activity: string;

  @Column(DataType.STRING)
  declare details: string;

  @Column(DataType.STRING)
  declare device: string;

  @Column(DataType.STRING)
  declare ipAddress: string;

  @Column(DataType.STRING)
  declare ip: string;

  @Column(DataType.STRING)
  declare location: string;

  @Column(DataType.STRING)
  declare icon: string;

  @Column(DataType.STRING)
  declare iconColor: string;
}
