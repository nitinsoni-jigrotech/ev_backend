// SPDX-License-Identifier: Apache-2.0

import { BelongsTo, Column, DataType, ForeignKey, Model, Table } from 'sequelize-typescript';
import { User } from '../User.js';
import { Location } from '../Location/Location.js';

@Table({
  tableName: 'StationOwnerChargerRequests',
  timestamps: true,
})
export class ChargerRequest extends Model {
  @ForeignKey(() => User)
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare ownerId: string;

  @BelongsTo(() => User, 'ownerId')
  declare owner?: any;

  @ForeignKey(() => Location)
  @Column({
    type: DataType.INTEGER,
    allowNull: true,
  })
  declare stationId?: number | null;

  @BelongsTo(() => Location, 'stationId')
  declare station?: any;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare chargerType: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare connectorType: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare manufacturer: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare modelName: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare serialNumber: string;

  @Column({
    type: DataType.INTEGER,
    allowNull: false,
    defaultValue: 1,
  })
  declare numGuns: number;

  @Column(DataType.STRING)
  declare installationDate?: string | null;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare capacity: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare maxCurrent: string;

  @Column(DataType.STRING)
  declare firmwareVersion?: string | null;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare connectivityType: string;

  @Column(DataType.TEXT)
  declare additionalNotes?: string | null;

  @Column({
    type: DataType.STRING,
    allowNull: false,
    defaultValue: 'Pending',
  })
  declare status: string;
}
