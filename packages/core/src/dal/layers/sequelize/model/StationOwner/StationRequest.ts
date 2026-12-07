// SPDX-License-Identifier: Apache-2.0

import { BelongsTo, Column, DataType, ForeignKey, Model, Table } from 'sequelize-typescript';
import { User } from '../User.js';

@Table({
  tableName: 'StationOwnerRequests',
  timestamps: true,
})
export class StationRequest extends Model {
  @ForeignKey(() => User)
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare ownerId: string;

  @BelongsTo(() => User, 'ownerId')
  declare owner?: any;

  // Step 1: Basic Details
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare name: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare stationType: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare businessType: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare ownershipType: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare contactPersonName: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare mobileNumber: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare emailAddress: string;

  @Column(DataType.STRING)
  declare alternateContactNumber?: string | null;

  @Column(DataType.TEXT)
  declare description?: string | null;

  // Step 2: Location & Infrastructure
  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare addressLine1: string;

  @Column(DataType.STRING)
  declare addressLine2?: string | null;

  @Column(DataType.STRING)
  declare landmark?: string | null;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare city: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare state: string;

  @Column({
    type: DataType.STRING,
    allowNull: false,
  })
  declare pinCode: string;

  @Column(DataType.STRING)
  declare latitude?: string | null;

  @Column(DataType.STRING)
  declare longitude?: string | null;

  @Column(DataType.STRING)
  declare availableSpace?: string | null;

  @Column(DataType.STRING)
  declare powerAvailability?: string | null;

  @Column(DataType.STRING)
  declare powerConnectionType?: string | null;

  @Column(DataType.STRING)
  declare gridDistance?: string | null;

  @Column(DataType.STRING)
  declare backupAvailability?: string | null;

  @Column({
    type: DataType.JSONB,
    allowNull: false,
    defaultValue: '[]',
  })
  declare amenities: string[];

  // Step 3: Documents
  @Column(DataType.STRING)
  declare gstNumber?: string | null;

  @Column(DataType.STRING)
  declare panNumber?: string | null;

  @Column({
    type: DataType.JSONB,
    allowNull: false,
    defaultValue: '{}',
  })
  declare documents: any;

  // Step 4: Bank Details
  @Column(DataType.STRING)
  declare accountHolderName?: string | null;

  @Column(DataType.STRING)
  declare bankName?: string | null;

  @Column(DataType.STRING)
  declare accountNumber?: string | null;

  @Column(DataType.STRING)
  declare ifscCode?: string | null;

  @Column(DataType.STRING)
  declare branchName?: string | null;

  @Column(DataType.STRING)
  declare upiId?: string | null;

  // Status
  @Column({
    type: DataType.STRING,
    allowNull: false,
    defaultValue: 'Pending',
  })
  declare status: string;
}
