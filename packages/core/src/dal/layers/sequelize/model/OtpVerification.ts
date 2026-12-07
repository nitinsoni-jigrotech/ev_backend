// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Default, Model, Table, IsUUID } from 'sequelize-typescript';
import { v4 as uuidv4 } from 'uuid';

export interface OtpVerificationAttributes {
  id?: string;
  type: string;
  value: string;
  hash: string;
  expiresAt: Date;
  attempts?: number;
  isVerified?: boolean;
  isUsed?: boolean;
  lastSentAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

@Table({
  tableName: 'OtpVerifications',
  timestamps: true,
})
export class OtpVerification extends Model<OtpVerificationAttributes, OtpVerificationAttributes> implements OtpVerificationAttributes {
  public static readonly MODEL_NAME = 'OtpVerification';

  @IsUUID(4)
  @Default(uuidv4)
  @Column({
    type: DataType.STRING,
    primaryKey: true,
  })
  declare id: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare type: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare value: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare hash: string;

  @Column({
    type: DataType.DATE,
    allowNull: false,
  })
  declare expiresAt: Date;

  @Default(0)
  @Column({
    type: DataType.INTEGER,
    allowNull: false,
  })
  declare attempts: number;

  @Default(false)
  @Column({
    type: DataType.BOOLEAN,
    allowNull: false,
  })
  declare isVerified: boolean;

  @Default(false)
  @Column({
    type: DataType.BOOLEAN,
    allowNull: false,
  })
  declare isUsed: boolean;

  @Column({
    type: DataType.DATE,
    allowNull: true,
  })
  declare lastSentAt?: Date;

  declare createdAt?: Date;
  declare updatedAt?: Date;
}
