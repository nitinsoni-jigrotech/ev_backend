// SPDX-License-Identifier: Apache-2.0

import { BelongsTo, Column, DataType, ForeignKey, Model, Table } from 'sequelize-typescript';
import { StationOwnerUser } from './User.js';
import { Location } from '../Location/Location.js';

@Table({
  tableName: 'Settlements',
  timestamps: true,
})
export class Settlement extends Model {
  @Column({
    type: DataType.STRING,
    primaryKey: true,
  })
  declare id: string; // SET-001, etc.

  @ForeignKey(() => StationOwnerUser)
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare ownerId: string;

  @BelongsTo(() => StationOwnerUser, 'ownerId')
  declare owner?: any;

  @ForeignKey(() => Location)
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare stationId: string;

  @BelongsTo(() => Location, 'stationId')
  declare station?: any;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare period: string; // e.g. "01 Jun - 07 Jun 2026"

  @Column({
    type: DataType.DECIMAL(10, 2),
    allowNull: false,
  })
  declare grossRevenue: number;

  @Column({
    type: DataType.DECIMAL(10, 2),
    allowNull: false,
  })
  declare platformCommission: number;

  @Column({
    type: DataType.DECIMAL(10, 2),
    allowNull: false,
  })
  declare netPayable: number;

  @Column({
    type: DataType.STRING,
    allowNull: false,
    defaultValue: '10%',
  })
  declare commissionRate: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
    defaultValue: 'Pending',
  })
  declare status: string; // Pending, Paid

  @Column(DataType.STRING)
  declare utrNumber?: string | null;

  @Column(DataType.DATE)
  declare paidAt?: Date | null;

  @Column({
    type: DataType.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  })
  declare issueRaised: boolean;

  @Column(DataType.TEXT)
  declare issueDescription?: string | null;
}
