// SPDX-License-Identifier: Apache-2.0

import { BelongsTo, Column, DataType, ForeignKey, Model, Table } from 'sequelize-typescript';
import { StationOwnerUser } from './User.js';
import { Location } from '../Location/Location.js';

@Table({
  tableName: 'SupportTickets',
  timestamps: true,
})
export class Ticket extends Model {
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
  declare category: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare priority: string;

  @ForeignKey(() => Location)
  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare stationId?: string | null;

  @BelongsTo(() => Location, 'stationId')
  declare station?: any;

  @Column({
    type: DataType.TEXT,
    allowNull: false,
  })
  declare description: string;

  @Column({ field: 'attachment', type: DataType.STRING })
  declare attachmentUrl?: string | null;

  @Column({
    type: DataType.STRING,
    allowNull: false,
    defaultValue: 'Open',
  })
  declare status: string; // Open, Resolved, Closed
}
