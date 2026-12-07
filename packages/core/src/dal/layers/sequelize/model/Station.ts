// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table, ForeignKey } from 'sequelize-typescript';
import { Op } from 'sequelize';

@Table({
  defaultScope: {
    where: {
      status: {
        [Op.or]: [
          { [Op.ne]: 'Deleted' },
          { [Op.eq]: null }
        ]
      }
    }
  }
})
export class Station extends Model {
  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string;

  @Column(DataType.STRING)
  declare name: string;

  @Column(DataType.STRING)
  declare ownerId: string;

  @Column(DataType.STRING)
  declare address: string;

  @Column(DataType.STRING)
  declare city: string;

  @Column(DataType.STRING)
  declare state: string;

  @Column(DataType.STRING)
  declare pincode?: string; // e.g. 302001 (shown in station address)

  @Column(DataType.FLOAT)
  declare lat?: number;

  @Column(DataType.FLOAT)
  declare lng?: number;

  @Column({ type: DataType.STRING, defaultValue: 'pending' })
  declare status: string; // pending | approved | rejected

  @Column(DataType.STRING)
  declare facilities?: string; // comma-separated

  // ── Consumer-app display fields (Home "Nearby Charging Stations" cards) ─────
  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare rating: number; // average star rating e.g. 4.9

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare reviewCount: number; // number of ratings

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare pricePerUnit: number; // tariff per unit e.g. 10.98

  @Column({ type: DataType.STRING, defaultValue: 'INR' })
  declare currency: string;

  @Column(DataType.JSONB)
  declare connectorTypes?: any; // previously string, comma-separated e.g. "CCS2,CHAdeMO"

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare maxPower: number; // peak kW supported e.g. 250

  @Column(DataType.TEXT)
  declare image?: string; // station hero image URL

  @Column({ type: DataType.BOOLEAN, defaultValue: false })
  declare isFastCharging: boolean; // for the "Fast Charging" home filter

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare totalChargers: number;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare uptime: number;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare revenue: number;

  @Column(DataType.TEXT)
  declare rejectionReason?: string;

  @Column(DataType.TEXT)
  declare changeRequestNote?: string;

  // ── EV App "Station Details" screen fields ─────────────────────────────────
  @Column(DataType.STRING)
  declare sector?: string; // e.g. "Sector 62"

  @Column(DataType.STRING)
  declare contactNumber?: string; // "Contact Number: +91 9123456789"

  // Pricing details card (per-kWh / per-hour rates shown on the screen).
  @Column({ type: DataType.FLOAT, defaultValue: 18 })
  declare priceDC?: number; // Fast Charging (DC) ₹/kWh

  @Column({ type: DataType.FLOAT, defaultValue: 12 })
  declare priceAC?: number; // AC Charging ₹/kWh

  @Column({ type: DataType.FLOAT, defaultValue: 20 })
  declare parkingFeePerHour?: number; // Parking Charges ₹/hour

  // Charges applied on top of energy cost (Booking Summary "Pricing Summary").
  @Column({ type: DataType.FLOAT, defaultValue: 20 })
  declare sessionFee?: number; // flat session charge

  @Column({ type: DataType.FLOAT, defaultValue: 15 })
  declare convenienceFee?: number; // convenience fee

  @Column({ type: DataType.FLOAT, defaultValue: 18 })
  declare gstPercent?: number; // GST % applied to the bill

  @Column({ type: DataType.FLOAT })
  declare platformCommission?: number; // Platform commission % set during station creation

  @Column({ type: DataType.BOOLEAN, defaultValue: false })
  declare hasCustomCommission?: boolean;

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare customSuperAdminRate?: number;

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare customAdminRate?: number;

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare customGatewayRate?: number;

  @Column({ type: DataType.STRING, allowNull: true })
  declare superAdminCommissionType?: string | null;

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare superAdminPerKwhRate?: number | null;

  @Column({ type: DataType.STRING, allowNull: true })
  declare adminCommissionType?: string | null;

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare adminPerKwhRate?: number | null;

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare stationOwnerShare?: number;

  @Column({ type: DataType.STRING, defaultValue: 'fixed' })
  declare sessionFeeType?: string;

  @Column({ type: DataType.STRING, defaultValue: 'fixed' })
  declare convenienceFeeType?: string;

  @Column({ type: DataType.BOOLEAN, defaultValue: false })
  declare hasCustomSessionFee?: boolean;

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare customSessionFee?: number | null;

  @Column({ type: DataType.STRING, defaultValue: 'fixed' })
  declare customSessionFeeType?: string;

  @Column({ type: DataType.STRING, allowNull: true, defaultValue: 'superadmin' })
  declare customSessionFeeBeneficiary?: string | null;

  @Column({ type: DataType.BOOLEAN, defaultValue: false })
  declare hasCustomConvenienceFee?: boolean;

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare customConvenienceFee?: number | null;

  @Column({ type: DataType.STRING, defaultValue: 'fixed' })
  declare customConvenienceFeeType?: string;

  @Column({ type: DataType.STRING, allowNull: true, defaultValue: 'superadmin' })
  declare customConvenienceFeeBeneficiary?: string | null;

  // Opening hours / availability badge ("Open · Closes at 11:00 PM").
  @Column({ type: DataType.BOOLEAN, defaultValue: true })
  declare isOpen?: boolean;

  @Column(DataType.STRING)
  declare openTime?: string; // e.g. "09:00 AM"

  @Column(DataType.STRING)
  declare closeTime?: string; // e.g. "11:00 PM"

  // Slot capacity ("12/20 Slots Available").
  @Column({ type: DataType.FLOAT, defaultValue: 20 })
  declare totalSlots?: number;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare availableSlots?: number;

  @Column(DataType.STRING)
  declare tenantId?: string;

  @Column(DataType.STRING)
  declare adminId?: string | null; // The admin this station is assigned to (via station owner assignment)

  @Column({ type: DataType.STRING, allowNull: true })
  declare tariffPlanId?: string;

  // ── Ownership Setup & Business Models (BRD Model A, B, C) ──
  @Column({ type: DataType.STRING, defaultValue: 'JAKHAR' })
  declare stationOwnerType?: string; // 'JAKHAR' | 'FRANCHISEE'

  @Column({ type: DataType.STRING, defaultValue: 'JAKHAR' })
  declare landOwnerType?: string; // 'JAKHAR' | 'FRANCHISEE' | 'THIRD_PARTY'

  @Column({ type: DataType.STRING, allowNull: true })
  declare landOwnerId?: string | null; // References User.id of Land Owner

  @Column({ type: DataType.STRING, defaultValue: 'MODEL_A' })
  declare ownershipModel?: string; // 'MODEL_A' | 'MODEL_B' | 'MODEL_C'

  @Column({ type: DataType.STRING, allowNull: true })
  declare agreementReference?: string | null;

  @Column({ type: DataType.STRING, defaultValue: '998714' })
  declare sacCode?: string; // Default requested in BRD FR-05

  // Model B: CMS Commission Rate (BRD Section 5.2, FR-08)
  @Column({ type: DataType.FLOAT, defaultValue: 5.00 })
  declare cmsCommissionRate?: number; // ₹5 per unit default

  // Model C: Land Rent Details (BRD Section 5.3, FR-10)
  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare landRentAmount?: number;

  @Column({ type: DataType.STRING, defaultValue: 'FIXED_MONTHLY' })
  declare landRentBasis?: string; // 'FIXED_MONTHLY' | 'PER_UNIT'

  @Column({ type: DataType.STRING, defaultValue: 'AGENT' })
  declare landRentCollectionRole?: string; // 'AGENT' | 'PRINCIPAL'
}

