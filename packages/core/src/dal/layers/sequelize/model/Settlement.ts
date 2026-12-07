// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

@Table
export class Settlement extends Model {
  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string;

  @Column(DataType.STRING)
  declare stationId: string;

  @Column(DataType.STRING)
  declare ownerId: string;

  @Column(DataType.FLOAT)
  declare amount: number;

  @Column(DataType.STRING)
  declare period: string; // e.g. "June 2026"

  @Column({ type: DataType.STRING, defaultValue: 'pending' })
  declare status: string; // pending | verified | paid | forwarded

  @Column(DataType.STRING)
  declare tenantId?: string;

  // ── Station Owner Settlements fields ──
  @Column(DataType.DECIMAL(10, 2))
  declare grossRevenue?: number;

  @Column(DataType.DECIMAL(10, 2))
  declare platformCommission?: number;

  @Column(DataType.DECIMAL(10, 2))
  declare netPayable?: number;

  @Column({ type: DataType.STRING, defaultValue: '10%' })
  declare commissionRate?: string;

  @Column(DataType.STRING)
  declare utrNumber?: string;

  @Column(DataType.DATE)
  declare paidAt?: Date;

  @Column({ type: DataType.BOOLEAN, defaultValue: false })
  declare issueRaised?: boolean;

  @Column(DataType.TEXT)
  declare issueDescription?: string;

  // ── Ownership Model & Deductions (BRD FR-08, FR-10, FR-12) ──
  @Column({ type: DataType.STRING, defaultValue: 'STATION_OWNER' })
  declare settlementType?: string; // 'STATION_OWNER' | 'LAND_OWNER'

  @Column(DataType.STRING)
  declare landOwnerId?: string;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare totalChargingUnits?: number; // kWh settled

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare cmsCommissionAmount?: number; // units × ₹5

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare landRentDeduction?: number;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare operatingExpenseDeduction?: number;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare taxDeduction?: number;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare payoutGatewayFee?: number;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare payoutGatewayFeeGst?: number;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare payoutGatewayFeeTotal?: number;

  @Column(DataType.STRING)
  declare adminId?: string;

  @Column({ type: DataType.STRING, defaultValue: 'BANK_TRANSFER' })
  declare payoutMethod?: string;

  @Column(DataType.DATE)
  declare periodStart?: Date;

  @Column(DataType.DATE)
  declare periodEnd?: Date;

  @Column(DataType.TEXT)
  declare rejectionReason?: string;

  @Column(DataType.STRING)
  declare approvedBy?: string;

  @Column(DataType.DATE)
  declare approvedAt?: Date;

  @Column(DataType.STRING)
  declare payoutReference?: string;

  @Column(DataType.TEXT)
  declare notes?: string;
}

