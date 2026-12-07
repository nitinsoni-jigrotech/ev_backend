// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

export interface DocumentTypeAttributes {
  id?: string;
  name: string;
  code: string;
  category: string;
  applicableFor: string;
  mandatory: string;
  status: string;
  description?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

@Table({
  tableName: 'DocumentTypes',
  timestamps: true
})
export class DocumentType extends Model<DocumentTypeAttributes, DocumentTypeAttributes> implements DocumentTypeAttributes {
  static readonly MODEL_NAME: string = 'DocumentType';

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

  @Column(DataType.STRING)
  declare category: string;

  @Column(DataType.STRING)
  declare applicableFor: string;

  @Column({
    type: DataType.STRING,
    defaultValue: 'No'
  })
  declare mandatory: string;

  @Column({
    type: DataType.STRING,
    defaultValue: 'Active'
  })
  declare status: string;

  @Column(DataType.TEXT)
  declare description?: string;
}
