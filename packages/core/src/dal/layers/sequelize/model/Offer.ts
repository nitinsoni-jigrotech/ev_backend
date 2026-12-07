// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

@Table
export class Offer extends Model {
  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string;

  @Column({ type: DataType.STRING, unique: true })
  declare code: string;

  @Column(DataType.STRING)
  declare title: string;

  @Column(DataType.STRING)
  declare discountType: string; // percentage | fixed

  @Column(DataType.FLOAT)
  declare value: number;

  @Column({ type: DataType.INTEGER, defaultValue: 0 })
  declare maxUses: number;

  @Column({ type: DataType.INTEGER, defaultValue: 0 })
  declare usedCount: number;

  @Column(DataType.DATE)
  declare validFrom: Date;

  @Column(DataType.DATE)
  declare validTo: Date;

  @Column({ type: DataType.STRING, defaultValue: 'active' })
  declare status: string; // active | expired | disabled

  @Column(DataType.STRING)
  declare tenantId?: string;

  @Column(DataType.JSON)
  declare basicInfo?: object;

  @Column(DataType.JSON)
  declare discount?: object;

  @Column(DataType.JSON)
  declare eligibility?: object;

  @Column(DataType.JSON)
  declare schedule?: object;
}
