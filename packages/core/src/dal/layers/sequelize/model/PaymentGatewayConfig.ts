// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Table, Column, Model, DataType } from 'sequelize-typescript';

export interface PaymentGatewayConfigAttributes {
  id: string; // e.g. 'payu', 'razorpay', 'phonepe', 'jigropay'
  displayName: string; // e.g. 'PayU', 'Razorpay', 'JigroPay'
  isEnabled: boolean;
  displayOrder: number;
  mode?: string | null; // 'test' | 'production'
  iconUrl?: string | null;
  description?: string | null;
  supportedMethods?: string[] | null;
  credentials?: Record<string, any> | null;
  testCredentials?: Record<string, any> | null;
  productionCredentials?: Record<string, any> | null;
  modeConfig?: any;
}

@Table({ tableName: 'PaymentGatewayConfigs', timestamps: true })
export class PaymentGatewayConfig
  extends Model<PaymentGatewayConfigAttributes, PaymentGatewayConfigAttributes>
  implements PaymentGatewayConfigAttributes
{
  static readonly MODEL_NAME: string = 'PaymentGatewayConfig';

  @Column({ type: DataType.STRING, primaryKey: true })
  declare id: string;

  @Column({ type: DataType.STRING, allowNull: false })
  declare displayName: string;

  @Column({ type: DataType.BOOLEAN, defaultValue: true, allowNull: false })
  declare isEnabled: boolean;

  @Column({ type: DataType.INTEGER, defaultValue: 0, allowNull: false })
  declare displayOrder: number;

  @Column({ type: DataType.STRING, defaultValue: 'test', allowNull: false })
  declare mode?: string | null;

  @Column({ type: DataType.STRING, allowNull: true })
  declare iconUrl?: string | null;

  @Column({ type: DataType.STRING, allowNull: true })
  declare description?: string | null;

  @Column({ type: DataType.JSONB, allowNull: true })
  declare supportedMethods?: string[] | null;

  @Column({ type: DataType.JSONB, allowNull: true })
  declare credentials?: Record<string, any> | null;

  @Column({ type: DataType.JSONB, allowNull: true })
  declare testCredentials?: Record<string, any> | null;

  @Column({ type: DataType.JSONB, allowNull: true })
  declare productionCredentials?: Record<string, any> | null;

  @Column({ type: DataType.JSONB, allowNull: true })
  declare modeConfig?: any;
}
