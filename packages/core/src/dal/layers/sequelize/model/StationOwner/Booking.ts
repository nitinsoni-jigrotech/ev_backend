// SPDX-License-Identifier: Apache-2.0

import { BelongsTo, Column, DataType, ForeignKey, Model, Table } from 'sequelize-typescript';
import { StationOwnerUser } from './User.js';
import { Location } from '../Location/Location.js';

@Table({
  tableName: 'Bookings',
  timestamps: true,
})
export class Booking extends Model {
  @Column({
    type: DataType.STRING,
    primaryKey: true,
  })
  declare id: string; // BK-90217, etc.

  @ForeignKey(() => StationOwnerUser)
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare ownerId: string;

  @BelongsTo(() => StationOwnerUser, 'ownerId')
  declare owner?: any;

  @ForeignKey(() => Location)
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare stationId: string;

  @BelongsTo(() => Location, 'stationId')
  declare station?: any;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare customerName: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare customerPhone: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare customerEmail: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare vehicleModel: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare vehiclePlate: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare connectorType: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare slotDate: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare slotTime: string;

  @Column({
    type: DataType.INTEGER,
    allowNull: false,
  })
  declare durationMinutes: number;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare chargingType: string; // Fast AC, DC Fast, etc.

  @Column({
    type: DataType.DECIMAL(10, 2),
    allowNull: false,
  })
  declare amount: number;

  @Column({
    type: DataType.STRING,
    allowNull: false,
    defaultValue: 'Upcoming',
  })
  declare status: string; // Upcoming, Active, Completed, Cancelled

  @Column(DataType.STRING)
  declare cancelReason?: string | null;

  @Column(DataType.TEXT)
  declare cancelRemarks?: string | null;

  @Column(DataType.STRING)
  declare transactionId?: string | null;

  @Column(DataType.STRING)
  declare paymentStatus?: string | null;

  @Column(DataType.DECIMAL(10, 4))
  declare currentCost?: number | null;

  @Column(DataType.DECIMAL(10, 2))
  declare actualAmount?: number | null;

  @Column(DataType.DECIMAL(10, 2))
  declare refundedAmount?: number | null;

  @Column(DataType.DECIMAL(10, 4))
  declare energy?: number | null;

  @Column(DataType.DECIMAL(10, 2))
  declare energyCharge?: number | null;

  @Column(DataType.DECIMAL(10, 2))
  declare sessionCharge?: number | null;

  @Column(DataType.DECIMAL(10, 2))
  declare convenienceFee?: number | null;

  @Column(DataType.DECIMAL(10, 2))
  declare gstAmount?: number | null;

  @Column(DataType.STRING)
  declare userId?: string | null;

  @Column(DataType.STRING)
  declare chargerId?: string | null;

  @Column(DataType.STRING)
  declare connectorId?: string | null;
}
