// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


// Tables backing the EV app "Add Money to Wallet" flow:
//   Enter Amount → Select Payment Method → Processing → Success / Pending / Failed
export async function up(queryInterface: QueryInterface): Promise<void> {
  console.log('Creating wallet top-up tables...');

  // ── SavedCards ────────────────────────────────────────────────────────────
  // Saved payment instruments shown under "Saved Cards" on the Select Payment
  // Method screen. We store only the network brand + last 4 digits + a token.
  await _safeCreate(queryInterface, 'SavedCards', {
    id: { type: DataTypes.STRING, primaryKey: true, allowNull: false },
    userId: { type: DataTypes.STRING },
    type: { type: DataTypes.STRING, defaultValue: 'card' }, // card | upi
    brand: { type: DataTypes.STRING }, // Visa | Mastercard | RuPay | Amex
    last4: { type: DataTypes.STRING },
    bankName: { type: DataTypes.STRING }, // HDFC Bank | ICICI Bank
    cardType: { type: DataTypes.STRING }, // Credit | Debit
    holderName: { type: DataTypes.STRING },
    expiryMonth: { type: DataTypes.INTEGER },
    expiryYear: { type: DataTypes.INTEGER },
    token: { type: DataTypes.STRING }, // gateway token (never the raw PAN)
    upiId: { type: DataTypes.STRING },
    isDefault: { type: DataTypes.BOOLEAN, defaultValue: false },
    tenantId: { type: DataTypes.STRING },
    createdAt: { type: DataTypes.DATE, allowNull: false },
    updatedAt: { type: DataTypes.DATE, allowNull: false },
  });

  // ── WalletTopUps ──────────────────────────────────────────────────────────
  // Order/lifecycle record for each top-up attempt.
  await _safeCreate(queryInterface, 'WalletTopUps', {
    id: { type: DataTypes.STRING, primaryKey: true, allowNull: false },
    userId: { type: DataTypes.STRING },
    amount: { type: DataTypes.FLOAT },
    status: { type: DataTypes.STRING, defaultValue: 'processing' }, // processing | success | pending | failed
    paymentMethod: { type: DataTypes.STRING }, // upi | card | netbanking | other_upi
    paymentMethodId: { type: DataTypes.STRING }, // SavedCards.id
    paymentMethodLabel: { type: DataTypes.STRING }, // e.g. "Visa •••• 4242"
    upiId: { type: DataTypes.STRING },
    gatewayRef: { type: DataTypes.STRING },
    failureReason: { type: DataTypes.STRING },
    walletTransactionId: { type: DataTypes.STRING },
    completedAt: { type: DataTypes.DATE },
    tenantId: { type: DataTypes.STRING },
    createdAt: { type: DataTypes.DATE, allowNull: false },
    updatedAt: { type: DataTypes.DATE, allowNull: false },
  });

  console.log('Wallet top-up tables created successfully.');
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  console.log('Dropping wallet top-up tables...');
  await queryInterface.dropTable('WalletTopUps');
  await queryInterface.dropTable('SavedCards');
  console.log('Wallet top-up tables dropped.');
}
