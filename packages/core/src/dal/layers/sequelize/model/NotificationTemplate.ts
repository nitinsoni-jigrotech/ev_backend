// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

export interface NotificationTemplateAttributes {
  id?: string;
  name: string;
  code: string;
  category: string;
  channel: string;
  language: string;
  status: string;
  emailSubject?: string;
  emailContent?: string;
  smsContent?: string;
  pushContent?: string;
  description?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

@Table({
  tableName: 'NotificationTemplates',
  timestamps: true
})
export class NotificationTemplate extends Model<NotificationTemplateAttributes, NotificationTemplateAttributes> implements NotificationTemplateAttributes {
  static readonly MODEL_NAME: string = 'NotificationTemplate';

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
  declare channel: string;

  @Column({
    type: DataType.STRING,
    defaultValue: 'English'
  })
  declare language: string;

  @Column({
    type: DataType.STRING,
    defaultValue: 'Active'
  })
  declare status: string;

  @Column(DataType.STRING)
  declare emailSubject?: string;

  @Column(DataType.TEXT)
  declare emailContent?: string;

  @Column(DataType.TEXT)
  declare smsContent?: string;

  @Column(DataType.TEXT)
  declare pushContent?: string;

  @Column(DataType.TEXT)
  declare description?: string;
}
