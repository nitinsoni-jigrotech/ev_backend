// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table, HasMany } from 'sequelize-typescript';
import { VehicleModel } from './VehicleModel.js';

export interface VehicleBrandAttributes {
  id?: string;
  name: string;
  logo?: string;
  evFocus: string;
  status: string;
  createdAt?: Date;
  updatedAt?: Date;
}

@Table({
  tableName: 'VehicleBrands',
  timestamps: true
})
export class VehicleBrand extends Model<VehicleBrandAttributes, VehicleBrandAttributes> implements VehicleBrandAttributes {
  static readonly MODEL_NAME: string = 'VehicleBrand';

  @PrimaryKey
  @Column({
    type: DataType.UUID,
    defaultValue: DataType.UUIDV4
  })
  declare id: string;

  @Column(DataType.STRING)
  declare name: string;

  @Column(DataType.TEXT)
  declare logo?: string;

  @Column({
    type: DataType.STRING,
    defaultValue: 'EV Only'
  })
  declare evFocus: string;

  @Column({
    type: DataType.STRING,
    defaultValue: 'Active'
  })
  declare status: string;

  @HasMany(() => VehicleModel)
  declare models?: any[];
}
