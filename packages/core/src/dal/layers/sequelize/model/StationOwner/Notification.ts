// SPDX-License-Identifier: Apache-2.0

import { BelongsTo, Column, DataType, ForeignKey, Model, Table } from 'sequelize-typescript';
import { StationOwnerUser } from './User.js';

@Table({
  tableName: 'EvNotifications',
  timestamps: true,
})
export class StationOwnerNotification extends Model {
  @ForeignKey(() => StationOwnerUser)
  @Column({
    field: 'userId',
    type: DataType.STRING,
    allowNull: false,
  })
  declare ownerId: string;

  @BelongsTo(() => StationOwnerUser, 'ownerId')
  declare owner?: any;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare title: string;

  @Column({
    field: 'message',
    type: DataType.TEXT,
    allowNull: false,
  })
  declare description: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
    defaultValue: 'info',
  })
  declare type: string; // critical, warning, success, info

  @Column({
    type: DataType.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  })
  declare isRead: boolean;
}
