// SPDX-License-Identifier: Apache-2.0
import { Column, DataType, Model, PrimaryKey, Table, Default } from 'sequelize-typescript';

@Table
export class LocationMaster extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column(DataType.UUID)
  declare id: string;

  @Column(DataType.STRING)
  declare type: string; // state | city | area | zone

  @Column(DataType.STRING)
  declare stateName?: string;

  @Column(DataType.STRING)
  declare stateCode?: string;

  @Column(DataType.STRING)
  declare cityName?: string;

  @Column(DataType.STRING)
  declare cityCode?: string;

  @Column(DataType.STRING)
  declare areaName?: string;

  @Column(DataType.STRING)
  declare pincode?: string;

  @Column(DataType.STRING)
  declare zoneName?: string;

  @Column({ type: DataType.STRING, defaultValue: 'Active' })
  declare status: string;
}
