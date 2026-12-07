// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

// Backs the EV app "Add Money to Wallet" payment flow:
//   Enter Amount → Select Payment Method → Processing → Success / Pending / Failed
//
// A WalletTopUp is the order/lifecycle record for a single top-up attempt. The
// existing WalletTransaction ledger entry is only created once a top-up reaches
// the `success` state (so the balance reflects settled money only).

// Lifecycle states mirror the four result screens in the UI.
export const WalletTopUpStatus = {
  Processing: 'processing', // "Processing Payment — Securing your transaction..."
  Success: 'success', // "Top-Up Successful!"
  Pending: 'pending', // "Payment Pending"
  Failed: 'failed', // "Payment Failed!"
} as const;
export type WalletTopUpStatus = (typeof WalletTopUpStatus)[keyof typeof WalletTopUpStatus];

// Payment method chosen on the "Select Payment Method" screen.
export const TopUpPaymentMethod = {
  Upi: 'upi', // "UPI — Pay using any UPI app"
  Card: 'card', // a saved card (Visa / Mastercard ...)
  NetBanking: 'netbanking', // "Net Banking — Pay using your bank account"
  OtherUpi: 'other_upi', // "Other UPI Apps — PhonePe, Paytm & more"
} as const;
export type TopUpPaymentMethod = (typeof TopUpPaymentMethod)[keyof typeof TopUpPaymentMethod];

export interface WalletTopUpAttributes {
  id: string;
  userId: string;
  amount: number; // amount entered on "Enter Amount" screen (₹)
  status: string; // see WalletTopUpStatus
  paymentMethod: string; // see TopUpPaymentMethod
  paymentMethodId?: string; // SavedCard.id when paying with a saved instrument
  paymentMethodLabel?: string; // display snapshot, e.g. "Visa •••• 4242"
  upiId?: string; // captured UPI handle for upi/other_upi payments
  gatewayRef?: string; // payment-gateway transaction reference
  failureReason?: string; // populated when status = failed
  walletTransactionId?: string; // linked ledger entry once credited
  completedAt?: Date; // when the top-up reached a terminal state
  tenantId?: string;
  paymentGateway?: string;
}

@Table
export class WalletTopUp
  extends Model<WalletTopUpAttributes, WalletTopUpAttributes>
  implements WalletTopUpAttributes
{
  static readonly MODEL_NAME: string = 'WalletTopUp';

  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string;

  @Column(DataType.STRING)
  declare userId: string;

  @Column(DataType.FLOAT)
  declare amount: number;

  @Column({ type: DataType.STRING, defaultValue: WalletTopUpStatus.Processing })
  declare status: string;

  @Column(DataType.STRING)
  declare paymentMethod: string;

  @Column(DataType.STRING)
  declare paymentMethodId?: string;

  @Column(DataType.STRING)
  declare paymentMethodLabel?: string;

  @Column(DataType.STRING)
  declare upiId?: string;

  @Column(DataType.STRING)
  declare gatewayRef?: string;

  @Column(DataType.STRING)
  declare failureReason?: string;

  @Column(DataType.STRING)
  declare walletTransactionId?: string;

  @Column(DataType.DATE)
  declare completedAt?: Date;

  @Column(DataType.STRING)
  declare tenantId?: string;

  @Column(DataType.STRING)
  declare paymentGateway?: string;
}
