// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

export interface CommissionRuleAttributes {
  id?: string;
  name: string;
  appliesTo: string;
  type: string;
  commission: string;
  effective?: string;
  minAmount?: number;
  maxAmount?: number;
  description?: string;
  status: string;
  createdAt?: Date;
  updatedAt?: Date;
}

@Table({
  tableName: 'CommissionRules',
  timestamps: true
})
export class CommissionRule extends Model<CommissionRuleAttributes, CommissionRuleAttributes> implements CommissionRuleAttributes {
  static readonly MODEL_NAME: string = 'CommissionRule';

  @PrimaryKey
  @Column({
    type: DataType.UUID,
    defaultValue: DataType.UUIDV4
  })
  declare id: string;

  @Column(DataType.STRING)
  declare name: string;

  @Column(DataType.STRING)
  declare appliesTo: string;

  @Column({
    type: DataType.STRING,
    defaultValue: 'Percentage'
  })
  declare type: string;

  @Column(DataType.STRING)
  declare commission: string;

  @Column(DataType.STRING)
  declare effective?: string;

  @Column(DataType.FLOAT)
  declare minAmount?: number;

  @Column(DataType.FLOAT)
  declare maxAmount?: number;

  @Column(DataType.TEXT)
  declare description?: string;

  @Column({
    type: DataType.STRING,
    defaultValue: 'Active'
  })
  declare status: string;
}
