// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

// Backs the EV app "Select Payment Method" screen → "Saved Cards" section.
// One row per card a user has tokenised (we never store the full PAN, only the
// network brand + last 4 digits, mirroring how the UI renders "Visa •••• 4242").
// Also stores UPI handles ("type": "upi", "upiId": "user@upi").
export interface SavedCardAttributes {
  id: string;
  userId: string;
  type?: string; // "card" | "upi" — distinguishes card vs UPI handle
  brand?: string; // "Visa" | "Mastercard" | "Rupay" | "Amex" (card only)
  last4?: string; // last 4 digits, rendered as "•••• 4242" (card only)
  bankName?: string; // e.g. "HDFC Bank" | "ICICI Bank" (card only)
  cardType?: string; // "Credit" | "Debit" (card only)
  holderName?: string;
  expiryMonth?: string; // "08"
  expiryYear?: string; // "27"
  token?: string; // payment-gateway token
  upiId?: string; // UPI handle e.g. "user@hdfc" (upi type only)
  isDefault?: boolean;
  tenantId?: string;
}

@Table
export class SavedCard extends Model<SavedCardAttributes, SavedCardAttributes> implements SavedCardAttributes {
  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string;

  @Column(DataType.STRING)
  declare userId: string;

  // "card" | "upi" — determines which display fields are relevant.
  @Column(DataType.STRING)
  declare type?: string;

  // Card network shown with the card icon, e.g. "Visa" | "Mastercard" | "Rupay" | "Amex".
  @Column(DataType.STRING)
  declare brand?: string;

  // Last 4 digits rendered as "•••• 4242". Never store the full card number.
  @Column(DataType.STRING)
  declare last4?: string;

  // Issuing bank name shown on the card row, e.g. "HDFC Bank".
  @Column(DataType.STRING)
  declare bankName?: string;

  // "Credit" | "Debit" — shown as a badge on the card row.
  @Column(DataType.STRING)
  declare cardType?: string;

  @Column(DataType.STRING)
  declare holderName?: string;

  @Column(DataType.STRING)
  declare expiryMonth?: string; // "08"

  @Column(DataType.STRING)
  declare expiryYear?: string; // "27"

  // Payment-gateway token (the only reference we actually charge against).
  @Column(DataType.STRING)
  declare token?: string;

  // UPI handle, e.g. "user@hdfc" — used when type = "upi".
  @Column(DataType.STRING)
  declare upiId?: string;

  // Marks the card pre-selected on the payment screen.
  @Column({ type: DataType.BOOLEAN, defaultValue: false })
  declare isDefault: boolean;

  @Column(DataType.STRING)
  declare tenantId?: string;
}
