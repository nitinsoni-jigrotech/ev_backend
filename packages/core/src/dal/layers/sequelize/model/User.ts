// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Default, Model, PrimaryKey, Table } from 'sequelize-typescript';
import { Op } from 'sequelize';

// Teaching Mode Comparison (Express.js + MongoDB):
// In MongoDB with Mongoose, you would define this as a Schema:
// const UserSchema = new mongoose.Schema({
//   id: { type: String, required: true, unique: true },
//   name: String,
//   email: String,
//   walletBalance: Number,
//   ...
// });
// const User = mongoose.model('User', UserSchema);
// Here, we use Sequelize-TypeScript to map TypeScript classes to PostgreSQL tables.

export interface UserAttributes {
  id: string;
  name: string;
  email?: string; // optional: phone-only signups have no email
  mobile?: string;
  altPhone?: string;
  phone?: string;
  password?: string;
  role: string;
  avatar?: string;
  fcmToken?: string | null;
  status?: string;
  walletBalance?: number;
  address?: string; // full address line shown on the Setting / Edit Profile screen
  city?: string;
  state?: string;
  department?: string;
  defaultRentBasis?: string;
  defaultRentAmount?: number;
  defaultRentCollectionRole?: string;
  businessName?: string;
  vehicles?: number;
  tenantId?: number;
  is2FAEnabled?: boolean;
  otp?: string;
  otpExpiresAt?: Date;
  // ── EV App onboarding (Enter Basic Details screen) ──
  accountType?: string; // 'Individual' | 'Enterprise'
  countryCode?: string; // e.g. '+91'
  referralCode?: string; // Enterprise referral code
  latitude?: number; // captured via "Detect Current Location"
  longitude?: number;
  // ── EV App security (Set M-Pin / Allow Face ID screens) ──
  mpin?: string; // SHA-256 hash of the user's 4-digit M-PIN (never stored in plain text)
  biometricEnabled?: boolean; // whether Face ID / biometric login is enabled
  isMobileVerified?: boolean;
  isEmailVerified?: boolean;
  
  // ── Station Owner Profile & Bank fields ──
  company?: string;
  gstin?: string;
  pan?: string;
  accountHolder?: string;
  bankName?: string;
  accountNumber?: string;
  ifsc?: string;
  bookingEvents?: boolean;
  chargingEvents?: boolean;
  settlementUpdates?: boolean;
  chargerFaults?: boolean;
  customerReviews?: boolean;
  loginAlerts?: boolean;
  sessionTimeout?: number;
  lastLogin?: Date;
  passwordUpdatedAt?: Date;
  currentSessionId?: string | null;
  createdBy?: string | null;
  assignedAdminId?: string | null;
  panCard?: string;
  aadhaarCard?: string;
  addressProof?: string;
  photo?: string;
  identityProof?: string;
  gstCertificate?: string;
  incorporationCertificate?: string;
  tradeLicense?: string;
  cancelledCheque?: string;
  contacts?: any;
  agreementAccepted?: boolean;
  businessType?: string;
  cinNumber?: string;
  industryType?: string;
  pincode?: string;
  accountName?: string;
  micrCode?: string;
  upiId?: string;
  branchName?: string;
  remarks?: string;
}

@Table({
  defaultScope: {
    where: {
      status: {
        [Op.or]: [
          { [Op.notIn]: ['Deleted', 'deleted', 'DELETED'] },
          { [Op.eq]: null }
        ]
      }
    }
  }
})
export class User extends Model<UserAttributes, UserAttributes> implements UserAttributes {
  static readonly MODEL_NAME: string = 'User';

  @PrimaryKey
  @Column({
    type: DataType.STRING,
  })
  declare id: string;

  @Column(DataType.STRING)
  declare name: string;

  @Column({
    type: DataType.STRING,
    unique: true,
  })
  declare email: string;

  @Column({
    type: DataType.STRING,
    unique: true,
  })
  declare mobile?: string;

  @Column({
    type: DataType.STRING,
  })
  declare altPhone?: string;

  @Column({
    type: DataType.STRING,
    allowNull: true,
  })
  declare phone?: string;

  @Column(DataType.STRING)
  declare password?: string;

  @Column(DataType.STRING)
  declare role: string;

  @Column(DataType.TEXT('long'))
  declare avatar?: string;

  @Column(DataType.STRING)
  declare fcmToken?: string | null;

  @Column(DataType.STRING)
  declare status?: string;

  @Default(0)
  @Column(DataType.DECIMAL)
  declare walletBalance?: number;

  @Column(DataType.STRING)
  declare address?: string; // full address line shown on Setting / Edit Profile screen

  @Column(DataType.STRING)
  declare city?: string;

  @Column(DataType.STRING)
  declare state?: string;

  @Column(DataType.STRING)
  declare department?: string;

  // Landowner Default Commercial Terms (Model C)
  @Column({ type: DataType.STRING, defaultValue: 'FIXED_MONTHLY' })
  declare defaultRentBasis?: string;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare defaultRentAmount?: number;

  @Column({ type: DataType.STRING, defaultValue: 'JAKHAR_COLLECTS' })
  declare defaultRentCollectionRole?: string;

  @Column(DataType.STRING)
  declare businessName?: string;

  @Column(DataType.INTEGER)
  declare vehicles?: number;

  @Column({
    type: DataType.INTEGER,
  })
  declare tenantId?: number;

  @Column({
    type: DataType.BOOLEAN,
    defaultValue: false,
  })
  declare is2FAEnabled: boolean;

  @Column({
    type: DataType.BOOLEAN,
    defaultValue: true,
  })
  declare loginAlerts: boolean;

  @Column({
    type: DataType.INTEGER,
    defaultValue: 1440,
  })
  declare sessionTimeout: number;

  @Column({
    type: DataType.STRING,
  })
  declare otp?: string;

  @Column(DataType.DATE)
  declare otpExpiresAt?: Date;

  // ── EV App onboarding (Enter Basic Details screen) ──

  @Column(DataType.STRING)
  declare accountType?: string; // 'Individual' | 'Enterprise'

  @Column(DataType.STRING)
  declare countryCode?: string; // e.g. '+91'

  @Column(DataType.STRING)
  declare referralCode?: string; // Enterprise referral code

  @Column(DataType.FLOAT)
  declare latitude?: number; // captured via "Detect Current Location"

  @Column(DataType.FLOAT)
  declare longitude?: number;

  // ── EV App security (Set M-Pin / Allow Face ID screens) ──

  @Column(DataType.STRING)
  declare mpin?: string; // SHA-256 hash of the 4-digit M-PIN (never stored in plain text)

  @Column({ type: DataType.BOOLEAN, defaultValue: false })
  declare biometricEnabled?: boolean; // whether Face ID / biometric login is enabled

  @Column({ type: DataType.BOOLEAN, defaultValue: false })
  declare isMobileVerified?: boolean;

  @Column({ type: DataType.BOOLEAN, defaultValue: false })
  declare isEmailVerified?: boolean;

  @Column(DataType.JSONB)
  declare permissionsMatrix?: any[];

  // ── Station Owner Profile & Bank fields ──
  @Column(DataType.STRING)
  declare company?: string;

  @Column(DataType.STRING)
  declare gstin?: string;

  @Column(DataType.STRING)
  declare pan?: string;

  @Column(DataType.STRING)
  declare accountHolder?: string;

  @Column(DataType.STRING)
  declare bankName?: string;

  @Column(DataType.STRING)
  declare accountNumber?: string;

  @Column(DataType.STRING)
  declare ifsc?: string;

  @Column({ type: DataType.BOOLEAN, defaultValue: true })
  declare bookingEvents?: boolean;

  @Column({ type: DataType.BOOLEAN, defaultValue: true })
  declare chargingEvents?: boolean;

  @Column({ type: DataType.BOOLEAN, defaultValue: true })
  declare settlementUpdates?: boolean;

  @Column({ type: DataType.BOOLEAN, defaultValue: true })
  declare chargerFaults?: boolean;

  @Column({ type: DataType.BOOLEAN, defaultValue: true })
  declare customerReviews?: boolean;

  @Column(DataType.DATE)
  declare lastLogin?: Date;

  @Column(DataType.DATE)
  declare passwordUpdatedAt?: Date;

  @Column(DataType.STRING)
  declare currentSessionId?: string | null;

  @Column(DataType.STRING)
  declare createdBy?: string | null;

  @Column(DataType.STRING)
  declare assignedAdminId?: string | null;

  // ── KYC Documents & Business Details ──
  @Column(DataType.TEXT)
  declare panCard?: string;

  @Column(DataType.TEXT)
  declare aadhaarCard?: string;

  @Column(DataType.TEXT)
  declare addressProof?: string;

  @Column(DataType.TEXT)
  declare photo?: string;

  @Column(DataType.TEXT)
  declare identityProof?: string;

  @Column(DataType.TEXT)
  declare gstCertificate?: string;

  @Column(DataType.TEXT)
  declare incorporationCertificate?: string;

  @Column(DataType.TEXT)
  declare tradeLicense?: string;

  @Column(DataType.TEXT)
  declare cancelledCheque?: string;

  @Column(DataType.JSONB)
  declare contacts?: any;

  @Column({ type: DataType.BOOLEAN, defaultValue: false })
  declare agreementAccepted?: boolean;

  @Column(DataType.STRING)
  declare businessType?: string;

  @Column(DataType.STRING)
  declare cinNumber?: string;

  @Column(DataType.STRING)
  declare industryType?: string;

  @Column(DataType.STRING)
  declare pincode?: string;

  @Column(DataType.STRING)
  declare accountName?: string;

  @Column(DataType.STRING)
  declare micrCode?: string;

  @Column(DataType.STRING)
  declare upiId?: string;

  @Column(DataType.STRING)
  declare branchName?: string;

  @Column(DataType.TEXT)
  declare remarks?: string;
}
