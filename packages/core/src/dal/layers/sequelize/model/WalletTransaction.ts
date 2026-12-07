// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

@Table
export class WalletTransaction extends Model {
  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string;

  @Column(DataType.STRING)
  declare userId: string;

  @Column(DataType.STRING)
  declare type: string; // credit | debit

  @Column(DataType.FLOAT)
  declare amount: number;

  // Short label shown in the Wallet / Wallet History lists.
  // e.g. "Fast Charge - Sector 62", "Wallet top-Up".
  @Column(DataType.STRING)
  declare title?: string;

  // Groups a transaction for icon/colour treatment in the UI.
  // charge | topup | refund | booking
  @Column({ type: DataType.STRING, defaultValue: 'topup' })
  declare category?: string;

  // Drives the Success / Pending / Failed badges and the
  // Wallet History filter tabs.
  @Column({ type: DataType.STRING, defaultValue: 'Success' })
  declare status?: string; // Success | Pending | Failed

  @Column(DataType.STRING)
  declare description?: string;

  @Column(DataType.STRING)
  declare reference?: string; // booking ID, refund ID, etc.

  @Column(DataType.STRING)
  declare paymentMode?: string;

  @Column(DataType.STRING)
  declare tenantId?: string;
}
