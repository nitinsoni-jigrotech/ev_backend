// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, Table, Default, PrimaryKey } from 'sequelize-typescript';

export interface CrmOnboardingRequestAttributes {
  id: string;
  status: string;
  ownerName?: string;
  email?: string;
  mobile?: string;
  businessName?: string;
  businessType?: string;
  stationName?: string;
  city?: string;
  state?: string;
  stationInfo?: any;
  chargerInfo?: any;
  ownerInfo?: any;
  rejectionReason?: string | null;
  rejectionFeedback?: string | null;
  actionBy?: string | null;
  actionAt?: Date | null;
  createdStationId?: string | null;
  createdChargerId?: string | null;
  createdOwnerId?: string | null;
  tenantId?: number;
}

@Table({ tableName: 'CrmOnboardingRequests', timestamps: true })
export class CrmOnboardingRequest extends Model<CrmOnboardingRequestAttributes, Partial<CrmOnboardingRequestAttributes>> implements CrmOnboardingRequestAttributes {
  @PrimaryKey
  @Column({
    type: DataType.STRING,
  })
  declare id: string;

  @Default('Pending')
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare status: string;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare ownerName?: string;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare email?: string;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare mobile?: string;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare businessName?: string;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare businessType?: string;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare stationName?: string;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare city?: string;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare state?: string;

  @Column({
    type: DataType.JSONB,
    allowNull: true,
  })
  declare stationInfo?: any;

  @Column({
    type: DataType.JSONB,
    allowNull: true,
  })
  declare chargerInfo?: any;

  @Column({
    type: DataType.JSONB,
    allowNull: true,
  })
  declare ownerInfo?: any;

  @Column({
    type: DataType.TEXT,
    allowNull: true,
  })
  declare rejectionReason?: string | null;

  @Column({
    type: DataType.TEXT,
    allowNull: true,
  })
  declare rejectionFeedback?: string | null;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare actionBy?: string | null;

  @Column({
    type: DataType.DATE,
    allowNull: true,
  })
  declare actionAt?: Date | null;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare createdStationId?: string | null;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare createdChargerId?: string | null;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare createdOwnerId?: string | null;

  @Default(1)
  @Column({
    type: DataType.INTEGER,
    allowNull: true,
  })
  declare tenantId?: number;
}
