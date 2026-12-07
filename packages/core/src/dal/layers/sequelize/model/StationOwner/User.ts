// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, HasMany, Model, Table } from 'sequelize-typescript';
import { StationRequest } from './StationRequest.js';
import { ChargerRequest } from './ChargerRequest.js';
import { Booking } from './Booking.js';
import { Settlement } from './Settlement.js';
import { Ticket } from './Ticket.js';
import { StationOwnerNotification } from './Notification.js';

@Table({
  tableName: 'Users',
  timestamps: true,
})
export class StationOwnerUser extends Model {
  @Column({
    type: DataType.STRING,
    primaryKey: true,
  })
  declare id: string;

  @Column({
    type: DataType.STRING,
    unique: true,
    allowNull: true,
  })
  declare userId?: string | null;

  @Column({
    type: DataType.STRING,
    allowNull: false,
    unique: true,
  })
  declare email: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare password: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare name: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
    defaultValue: 'STATION_OWNER',
  })
  declare role: string;

  @Column(DataType.TEXT('long'))
  declare avatar?: string | null;

  @Column(DataType.STRING)
  declare otp?: string | null;

  @Column(DataType.DATE)
  declare otpExpiresAt?: Date | null;

  @Column({ field: 'mobile', type: DataType.STRING })
  declare phone?: string | null;

  @Column(DataType.STRING)
  declare company?: string | null;

  @Column({
    type: DataType.STRING,
    allowNull: false,
    defaultValue: 'Active',
  })
  declare status: string;

  @Column(DataType.STRING)
  declare businessName?: string | null;

  @Column(DataType.STRING)
  declare gstin?: string | null;

  @Column(DataType.STRING)
  declare pan?: string | null;

  @Column({ field: 'address', type: DataType.STRING })
  declare registeredAddress?: string | null;

  @Column(DataType.STRING)
  declare accountHolder?: string | null;

  @Column(DataType.STRING)
  declare bankName?: string | null;

  @Column(DataType.STRING)
  declare accountNumber?: string | null;

  @Column(DataType.STRING)
  declare ifsc?: string | null;

  @Column(DataType.STRING)
  declare stationId?: string | null;

  @Column(DataType.STRING)
  declare businessType?: string | null;

  @Column(DataType.STRING)
  declare cinNumber?: string | null;

  @Column(DataType.STRING)
  declare industryType?: string | null;

  @Column(DataType.STRING)
  declare pincode?: string | null;

  @Column(DataType.STRING)
  declare state?: string | null;

  @Column(DataType.STRING)
  declare city?: string | null;

  @Column(DataType.BOOLEAN)
  declare agreementAccepted?: boolean | null;

  @Column(DataType.TEXT)
  declare panCard?: string | null;

  @Column(DataType.TEXT)
  declare aadhaarCard?: string | null;

  @Column(DataType.TEXT)
  declare addressProof?: string | null;

  @Column(DataType.TEXT)
  declare photo?: string | null;

  @Column(DataType.TEXT)
  declare identityProof?: string | null;

  @Column(DataType.TEXT)
  declare gstCertificate?: string | null;

  @Column(DataType.TEXT)
  declare incorporationCertificate?: string | null;

  @Column(DataType.TEXT)
  declare tradeLicense?: string | null;

  @Column(DataType.JSONB)
  declare contactPersons?: any[] | null;

  @Column(DataType.STRING)
  declare accountType?: string | null;

  @Column(DataType.STRING)
  declare branchName?: string | null;

  @Column(DataType.STRING)
  declare micrCode?: string | null;

  @Column(DataType.TEXT)
  declare cancelledCheque?: string | null;

  @Column(DataType.STRING)
  declare upiId?: string | null;

  @Column({
    type: DataType.BOOLEAN,
    allowNull: false,
    defaultValue: true,
  })
  declare bookingEvents: boolean;

  @Column({
    type: DataType.BOOLEAN,
    allowNull: false,
    defaultValue: true,
  })
  declare chargingEvents: boolean;

  @Column({
    type: DataType.BOOLEAN,
    allowNull: false,
    defaultValue: true,
  })
  declare settlementUpdates: boolean;

  @Column({
    type: DataType.BOOLEAN,
    allowNull: false,
    defaultValue: true,
  })
  declare chargerFaults: boolean;

  @Column({
    type: DataType.BOOLEAN,
    allowNull: false,
    defaultValue: true,
  })
  declare customerReviews: boolean;

  @HasMany(() => StationRequest, 'ownerId')
  declare stationRequests?: any[];

  @HasMany(() => ChargerRequest, 'ownerId')
  declare chargerRequests?: any[];

  @HasMany(() => Booking, 'ownerId')
  declare bookings?: any[];

  @HasMany(() => Settlement, 'ownerId')
  declare settlements?: any[];

  @HasMany(() => Ticket, 'ownerId')
  declare tickets?: any[];

  @HasMany(() => StationOwnerNotification, 'ownerId')
  declare notifications?: any[];
}
