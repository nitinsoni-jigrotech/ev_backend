// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';

// Backs the EV app "Download Invoice" screen. One invoice per completed booking/session.
@Table
export class Invoice extends Model {
  @PrimaryKey
  @Column(DataType.STRING)
  declare id: string;

  @Column({ type: DataType.STRING, unique: true })
  declare invoiceNumber: string; // e.g. INV-2025-000123

  @Column(DataType.STRING)
  declare bookingId: string;

  @Column(DataType.STRING)
  declare userId: string;

  @Column(DataType.STRING)
  declare stationId?: string;

  // Header details rendered on the invoice document.
  @Column(DataType.STRING)
  declare businessName?: string; // issuer / "Business Name"

  @Column(DataType.STRING)
  declare clientName?: string; // "Client Name"

  @Column(DataType.STRING)
  declare companyLogo?: string; // logo URL

  // Line items: [{ description, qty, unitPrice, amount }]
  @Column(DataType.JSON)
  declare items?: any;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare subTotal: number; // energy/charging charges before tax

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare gstAmount: number;

  @Column({ type: DataType.FLOAT, defaultValue: 18 })
  declare gstPercent: number;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare totalAmount: number; // balance due / grand total

  @Column({ type: DataType.STRING, defaultValue: 'INR' })
  declare currency: string;

  @Column({ type: DataType.STRING, defaultValue: 'issued' })
  declare status: string; // issued | paid | refunded

  @Column(DataType.DATE)
  declare issuedAt?: Date;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare refundAmount?: number;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare chargingQuantity?: number;

  @Column(DataType.STRING)
  declare tenantId?: string;

  // ── Supplier & Customer Statutory Fields (BRD FR-03, FR-04) ──
  @Column(DataType.STRING)
  declare supplierLegalName?: string;

  @Column(DataType.STRING)
  declare supplierGstin?: string;

  @Column(DataType.STRING)
  declare supplierAddress?: string;

  @Column(DataType.STRING)
  declare supplierState?: string;

  @Column(DataType.STRING)
  declare customerGstin?: string;

  @Column(DataType.STRING)
  declare placeOfSupply?: string;

  // ── SAC Code & Tax Breakup (BRD FR-05, FR-06) ──
  @Column({ type: DataType.STRING, defaultValue: '998714' })
  declare sacCode?: string;

  @Column({ type: DataType.BOOLEAN, defaultValue: false })
  declare isInterState?: boolean;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare cgstAmount?: number;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare sgstAmount?: number;

  @Column({ type: DataType.FLOAT, defaultValue: 0 })
  declare igstAmount?: number;

  // ── Narration & Model Context (BRD Section 7.2 & FR-07) ──
  @Column(DataType.TEXT)
  declare narration?: string;

  @Column({ type: DataType.STRING, defaultValue: 'MODEL_A' })
  declare ownershipModel?: string;

  @Column({ type: DataType.STRING, defaultValue: 'CHARGING_INVOICE' })
  declare invoiceType?: string; // CHARGING_INVOICE | CMS_COMMISSION | LAND_RENT
}

