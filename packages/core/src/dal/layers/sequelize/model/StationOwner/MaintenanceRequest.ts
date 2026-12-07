// SPDX-License-Identifier: Apache-2.0

import { BelongsTo, Column, DataType, ForeignKey, Model, Table } from 'sequelize-typescript';
import { User } from '../User.js';
import { Charger } from '../Charger.js';

@Table({
  tableName: 'StationOwnerMaintenanceRequests',
  timestamps: true,
})
export class MaintenanceRequest extends Model {
  @ForeignKey(() => User)
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare ownerId: string;

  @BelongsTo(() => User, 'ownerId')
  declare owner?: any;

  @ForeignKey(() => Charger)
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare chargerId: string;

  @BelongsTo(() => Charger, 'chargerId')
  declare charger?: any;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare maintenanceType: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare priority: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare issueCategory: string;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare preferredDate?: string | null;

  @Column({
    type: DataType.TEXT,
    allowNull: false,
  })
  declare description: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
    defaultValue: 'Pending',
  })
  declare status: string;
}
