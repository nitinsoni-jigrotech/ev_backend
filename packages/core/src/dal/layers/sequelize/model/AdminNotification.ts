// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

@Table
export class Notification extends Model {
  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string;

  @Column(DataType.STRING)
  declare type: string; // push | sms | email

  @Column(DataType.STRING)
  declare title: string;

  @Column(DataType.TEXT)
  declare message: string;

  @Column(DataType.STRING)
  declare targetRole?: string; // EV_USER | STATION_OWNER | all

  @Column({ type: DataType.STRING, defaultValue: 'sent' })
  declare status: string; // sent | scheduled

  @Column(DataType.DATE)
  declare sentAt?: Date;

  @Column(DataType.STRING)
  declare campaignName?: string;

  @Column(DataType.STRING)
  declare audience?: string;

  @Column(DataType.STRING)
  declare scheduleDate?: string;

  @Column(DataType.STRING)
  declare scheduleTime?: string;

  @Column(DataType.STRING)
  declare createdByAdminId?: string;

  @Column(DataType.STRING)
  declare createdByRole?: string;

  @Column(DataType.STRING)
  declare tenantId?: string;

  @Column(DataType.STRING)
  declare subject?: string;

  @Column(DataType.STRING)
  declare preheader?: string;

  @Column(DataType.STRING)
  declare templateStyle?: string;
}
