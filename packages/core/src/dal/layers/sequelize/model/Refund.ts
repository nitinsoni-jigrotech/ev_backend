// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

@Table
export class Refund extends Model {
  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string;

  @Column(DataType.STRING)
  declare bookingId: string;

  @Column(DataType.STRING)
  declare userId: string;

  @Column(DataType.FLOAT)
  declare amount: number;

  @Column(DataType.TEXT)
  declare reason: string;

  @Column({ type: DataType.STRING, defaultValue: 'pending' })
  declare status: string; // pending | approved | rejected | forwarded

  @Column(DataType.TEXT)
  declare notes?: string;

  @Column(DataType.STRING)
  declare tenantId?: string;
}
