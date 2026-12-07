// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table, ForeignKey, BelongsTo } from 'sequelize-typescript';
import { VehicleBrand } from './VehicleBrand.js';

export interface VehicleModelAttributes {
  id?: string;
  brandId: string;
  name: string;
  vehicleType: string;
  evFocus: string;
  status: string;
  description?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

@Table({
  tableName: 'VehicleModels',
  timestamps: true
})
export class VehicleModel extends Model<VehicleModelAttributes, VehicleModelAttributes> implements VehicleModelAttributes {
  static readonly MODEL_NAME: string = 'VehicleModel';

  @PrimaryKey
  @Column({
    type: DataType.UUID,
    defaultValue: DataType.UUIDV4
  })
  declare id: string;

  @ForeignKey(() => VehicleBrand)
  @Column(DataType.UUID)
  declare brandId: string;

  @Column(DataType.STRING)
  declare name: string;

  @Column(DataType.STRING)
  declare vehicleType: string;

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

  @Column(DataType.TEXT)
  declare description?: string;

  @BelongsTo(() => VehicleBrand)
  declare brand?: any;
}
