// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

// Backs the EV app's Booking / Live Charging / Session Details / Invoice screens.
@Table
export class Booking extends Model {
  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string;

  @Column(DataType.STRING)
  declare userId: string;

  @Column(DataType.STRING)
  declare stationId: string;

  @Column(DataType.STRING)
  declare chargerId: string;

  // Selected vehicle for this booking (Session Details "Selected Vehicle" + Rebook "Select Vehicle").
  @Column(DataType.STRING)
  declare vehicleId?: string;

  @Column(DataType.DATE)
  declare startTime?: Date;

  @Column(DataType.DATE)
  declare endTime?: Date;

  // upcoming | confirmed | active | completed | cancelled
  // "active" => currently live charging (Home / Live Booking "Current" tab).
  @Column({ type: DataType.STRING, defaultValue: 'upcoming' })
  declare status: string;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare amount: number;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare energy: number; // kWh (energy delivered)

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare limitAmount?: number; // hardware auto-stop limit

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare limitKwh?: number; // hardware auto-stop limit

  // ── Human-friendly booking reference ("Booking ID  #EV-2020-X1") ───────────
  @Column(DataType.STRING)
  declare bookingCode?: string;

  // ── Booking Summary "Pricing Summary" breakdown ────────────────────────────
  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare energyCharge?: number; // energy cost (rate × units)

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare sessionCharge?: number; // flat session fee

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare convenienceFee?: number; // convenience fee

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare ratePerKwh?: number; // tariff used for this booking (₹/kWh)

  // Slot-hold countdown shown on Booking Summary ("reserved for 09:45 mins").
  @Column(DataType.DATE)
  declare reservedUntil?: Date;

  // Running cost during a live session ("Current Cost").
  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare currentCost?: number;

  // ── Connector / power info shown on booking cards ──────────────────────────
  @Column(DataType.STRING)
  declare connectorId?: string;

  @Column(DataType.JSONB)
  declare connectorType?: any; // e.g. CCS2

  @Column(DataType.STRING)
  declare connectorName?: string; // e.g. A1

  @Column(DataType.FLOAT)
  declare power?: number; // kW (e.g. 150)

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare currentPower?: number; // kW output delivered in real-time (from MeterValues)

  // ── Live charging state (Home + Live Booking widgets) ──────────────────────
  @Column({ type: DataType.INTEGER, defaultValue: 0 })
  declare chargePercent?: number; // current battery % during live charging

  @Column({ type: DataType.BOOLEAN, defaultValue: false })
  declare isLive?: boolean; // true while actively charging

  @Column({ type: DataType.BOOLEAN, defaultValue: false })
  declare isPaused?: boolean; // user paused the live session

  // ── Session details (Session Details screen) ───────────────────────────────
  @Column(DataType.INTEGER)
  declare initialBattery?: number; // %

  @Column(DataType.INTEGER)
  declare finalBattery?: number; // %

  @Column(DataType.FLOAT)
  declare avgPower?: number; // kW

  @Column(DataType.FLOAT)
  declare maxPower?: number; // kW

  @Column(DataType.INTEGER)
  declare durationMinutes?: number; // charging duration in minutes

  @Column(DataType.INTEGER)
  declare efficiency?: number; // %

  // ── Payment breakdown (Session Details "Payment Details") ──────────────────
  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare amountReserved?: number; // estimated amount reserved

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare actualAmount?: number; // actual amount charged

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare refundedAmount?: number; // refunded to wallet

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare gstAmount?: number; // GST value

  @Column({ type: DataType.FLOAT, defaultValue: 18 })
  declare gstPercent?: number; // GST %

  @Column({ type: DataType.STRING, defaultValue: 'wallet' })
  declare paidFrom?: string; // wallet | card | upi

  @Column({ type: DataType.STRING, defaultValue: 'pending' })
  declare paymentStatus?: string; // pending | completed | refunded | failed

  // ── Rebooking / scheduling ─────────────────────────────────────────────────
  @Column(DataType.FLOAT)
  declare estimatedStayMinutes?: number; // 30 | 60 | 90 | 120

  @Column(DataType.DATE)
  declare confirmedAt?: Date;

  // Rating the user gave for this completed session (1-5), mirrors Rating row.
  @Column(DataType.INTEGER)
  declare rating?: number;

  @Column(DataType.STRING)
  declare tenantId?: string;

  // ── Station Owner Bookings fields ──
  @Column(DataType.STRING)
  declare ownerId?: string;

  // ── Commission Snapshot fields ──
  @Column(DataType.STRING)
  declare adminId?: string;

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare adminCommissionAmount?: number;

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare ownerCommissionAmount?: number;

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare adminCommissionRate?: number;

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare ownerCommissionRate?: number;

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare superAdminCommissionAmount?: number;

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare superAdminCommissionRate?: number;

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare gatewayFeeAmount?: number;

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare gatewayRate?: number;

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare commissionGstRate?: number;

  @Column({ type: DataType.FLOAT, allowNull: true })
  declare landOwnerCommissionAmount?: number;

  @Column({ type: DataType.TEXT, allowNull: true })
  declare financialSnapshot?: string;

  @Column({ type: DataType.STRING(50), defaultValue: 'SETTLED' })
  declare financialStatus?: string;

  @Column(DataType.STRING)
  declare cancelReason?: string;

  @Column(DataType.TEXT)
  declare cancelRemarks?: string;

  @Column(DataType.STRING)
  declare transactionId?: string;

  @Column(DataType.STRING)
  declare paymentMethod?: string;

  @Column(DataType.STRING)
  declare slotDate?: string;

  @Column(DataType.STRING)
  declare slotTime?: string;

  @Column(DataType.STRING)
  declare chargingType?: string;

  @Column(DataType.STRING)
  declare customerName?: string;

  @Column(DataType.STRING)
  declare customerPhone?: string;

  @Column(DataType.STRING)
  declare customerEmail?: string;

  @Column(DataType.STRING)
  declare vehicleModel?: string;

  @Column(DataType.STRING)
  declare vehiclePlate?: string;

  // ── Finalization binding & idempotency guards ──────────────────────────────

  /**
   * Internal DB primary-key (integer) of the Transaction row that this booking
   * is bound to. Set at StartTransaction time so StopTransaction finalization
   * can do a direct lookup instead of a station-level FIFO query.
   * Null for bookings created before this field was introduced.
   */
  @Column({ type: DataType.INTEGER, allowNull: true })
  declare linkedTxDbId?: number | null;

  /**
   * Set to true once the confirmed hardware final meter reading has been applied
   * and wallet operations completed. Any subsequent StopTransaction or replay
   * for the same session MUST be rejected (idempotency guard).
   * Do NOT use status/paymentStatus for this — those can be set provisionally
   * (timeout, no-show, network-drop) before the real final reading arrives.
   */
  @Column({ type: DataType.BOOLEAN, defaultValue: false })
  declare finalMeterReceived?: boolean;

  /**
   * Set to true by the one-time backfill/reversal script after it has credited
   * back the wrongly-debited amount. Prevents the script from double-crediting
   * on a second run (idempotency marker for backfill operations).
   */
  @Column({ type: DataType.BOOLEAN, defaultValue: false })
  declare reversed?: boolean;
}
