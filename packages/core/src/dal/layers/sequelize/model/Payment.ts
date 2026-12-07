// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

// Backs the EV charging payment lifecycle:
//   Select Payment Method → Processing Payment → Payment Successful / Failed
//
// A Payment is the order/lifecycle record for a single charging-booking payment
// attempt. It stores the chosen instrument, full pricing breakdown, and gateway
// response for audit and reconciliation. This model complements Booking
// (holds reservation state) and WalletTransaction (ledger entry for wallet pays).

// Payment lifecycle states (mirrors UI payment result screens).
export const PaymentStatus = {
  Processing: 'processing', // "Processing Payment — Securing your transaction..."
  Success: 'success', // "Payment Successful!"
  Pending: 'pending', // gateway accepted, awaiting settlement
  Failed: 'failed', // "Payment Failed"
  Refunded: 'refunded', // refunded back to the user
} as const;
export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

// Payment method types (Select Payment Method screen options).
export const PaymentMethodType = {
  Upi: 'upi', // "UPI — Pay using your UPI app"
  Card: 'card', // a saved card (Visa / Mastercard ...)
  NetBanking: 'netbanking', // "Net Banking — Pay using your bank account"
  OtherUpi: 'other_upi', // "Other UPI Apps — PhonePe, Paytm & more"
  Wallet: 'wallet', // pay from the in-app wallet balance
} as const;
export type PaymentMethodType = (typeof PaymentMethodType)[keyof typeof PaymentMethodType];

export interface PaymentAttributes {
  id: string;
  userId: string;
  bookingId?: string; // booking this payment settles
  stationId?: string;
  amount: number; // grand total charged (₹)
  status: string; // see PaymentStatus
  method: string; // see PaymentMethodType
  methodId?: string; // SavedCard.id when paying with a saved card
  methodLabel?: string; // display snapshot, e.g. "Visa •••• 4242 / HDFC Bank"
  upiId?: string; // captured UPI handle for upi/other_upi payments

  // ── Pricing breakdown (Booking Summary "Pricing Summary") ──
  // Stored as JSON for flexible structure and audit trail.
  breakdown?: string; // JSON: { energyCharge, sessionCharge, convenienceCost, gstAmount, discount, ... }

  gatewayRef?: string; // payment-gateway transaction reference
  failureReason?: string; // populated when status = failed
  invoiceId?: string; // linked invoice once the payment succeeds
  walletTransactionId?: string; // linked wallet ledger entry
  completedAt?: Date; // when the payment reached a terminal state (success/failed/refunded)
  tenantId?: string;
}

@Table
export class Payment
  extends Model<PaymentAttributes, PaymentAttributes>
  implements PaymentAttributes
{
  static readonly MODEL_NAME: string = 'Payment';

  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string;

  @Column(DataType.STRING)
  declare userId: string;

  @Column(DataType.STRING)
  declare bookingId?: string;

  @Column(DataType.STRING)
  declare stationId?: string;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare amount: number;

  @Column({ type: DataType.STRING, defaultValue: PaymentStatus.Processing })
  declare status: string;

  @Column(DataType.STRING)
  declare method: string;

  @Column(DataType.STRING)
  declare methodId?: string;

  @Column(DataType.STRING)
  declare methodLabel?: string;

  @Column(DataType.STRING)
  declare upiId?: string;

  @Column(DataType.TEXT)
  declare breakdown?: string;

  @Column(DataType.STRING)
  declare gatewayRef?: string;

  @Column(DataType.STRING)
  declare failureReason?: string;

  @Column(DataType.STRING)
  declare invoiceId?: string;

  @Column(DataType.STRING)
  declare walletTransactionId?: string;

  @Column(DataType.DATE)
  declare completedAt?: Date;

  @Column(DataType.STRING)
  declare tenantId?: string;
}
