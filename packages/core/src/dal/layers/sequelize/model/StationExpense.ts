// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

export interface StationExpenseAttributes {
  id?: string;
  stationId: string;
  category: string;
  amount: number;
  expenseDate: Date;
  responsibleParty: string; // 'JAKHAR' | 'FRANCHISEE' | 'STATION_OWNER'
  paidByParty: string;      // 'JAKHAR' | 'STATION_OWNER'
  receiptUrl?: string;
  remarks?: string;
  status?: string;           // 'RECORDED' | 'SETTLED' | 'DISPUTED'
  tenantId?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

@Table({
  tableName: 'StationExpenses',
  timestamps: true
})
export class StationExpense extends Model<StationExpenseAttributes, StationExpenseAttributes> implements StationExpenseAttributes {
  static readonly MODEL_NAME: string = 'StationExpense';

  @PrimaryKey
  @Column({
    type: DataType.STRING,
    defaultValue: DataType.UUIDV4
  })
  declare id: string;

  @Column(DataType.STRING)
  declare stationId: string;

  @Column(DataType.STRING)
  declare category: string; // 'ELECTRICITY' | 'MAINTENANCE' | 'INTERNET' | 'CLEANING' | 'SECURITY' | 'OTHER'

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare amount: number;

  @Column(DataType.DATE)
  declare expenseDate: Date;

  @Column({ type: DataType.STRING, defaultValue: 'JAKHAR' })
  declare responsibleParty: string;

  @Column({ type: DataType.STRING, defaultValue: 'JAKHAR' })
  declare paidByParty: string;

  @Column(DataType.STRING)
  declare receiptUrl?: string;

  @Column(DataType.TEXT)
  declare remarks?: string;

  @Column({ type: DataType.STRING, defaultValue: 'RECORDED' })
  declare status: string;

  @Column(DataType.STRING)
  declare tenantId?: string;
}
