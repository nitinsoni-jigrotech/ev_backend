// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

export interface OfferCategoryAttributes {
  id?: string;
  name: string;
  code: string;
  description?: string;
  order: number;
  status: string;
  createdAt?: Date;
  updatedAt?: Date;
}

@Table({
  tableName: 'OfferCategories',
  timestamps: true
})
export class OfferCategory extends Model<OfferCategoryAttributes, OfferCategoryAttributes> implements OfferCategoryAttributes {
  static readonly MODEL_NAME: string = 'OfferCategory';

  @PrimaryKey
  @Column({
    type: DataType.UUID,
    defaultValue: DataType.UUIDV4
  })
  declare id: string;

  @Column(DataType.STRING)
  declare name: string;

  @Column(DataType.STRING)
  declare code: string;

  @Column(DataType.TEXT)
  declare description?: string;

  @Column({
    type: DataType.INTEGER,
    defaultValue: 1
  })
  declare order: number;

  @Column({
    type: DataType.STRING,
    defaultValue: 'Active'
  })
  declare status: string;
}
