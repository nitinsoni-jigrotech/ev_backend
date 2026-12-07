// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, Table, PrimaryKey, Default } from 'sequelize-typescript';

@Table({
  tableName: 'orphaned_telemetry',
  timestamps: true, // Will automatically add createdAt and updatedAt
})
export class OrphanedTelemetry extends Model {
  @PrimaryKey
  @Default(DataType.UUIDV4)
  @Column(DataType.UUID)
  declare id: string;

  @Column({ type: DataType.STRING, allowNull: false })
  declare stationId: string;

  @Column(DataType.INTEGER)
  declare connectorId?: number;

  @Column(DataType.INTEGER)
  declare reportedTransactionId?: number;

  @Column({ type: DataType.STRING, allowNull: false })
  declare reason: string;

  @Column({ type: DataType.JSONB, allowNull: false })
  declare rawPayload: any;
}
