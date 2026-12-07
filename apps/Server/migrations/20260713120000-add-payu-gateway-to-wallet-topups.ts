// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0

/**
 * Migration: Add paymentGateway column to WalletTopUps table
 *
 * This allows tracking which payment gateway was used for each top-up:
 *   - "payu"   → PayU Hosted Checkout
 *   - "mock"   → Internal mock/manual top-up (existing behaviour)
 *   - null     → Legacy records before this migration
 *
 * PaymentGateway is intentionally kept separate from paymentMethod so that
 * paymentMethod can continue to describe the instrument type (upi, card, netbanking)
 * while paymentGateway identifies the provider that processed it.
 */

import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export async function up(queryInterface: QueryInterface): Promise<void> {
  console.log('Adding paymentGateway column to WalletTopUps...');

  // Check if column already exists (idempotent)
  const tableDescription = await queryInterface.describeTable('WalletTopUps');

  if (!(tableDescription as any).paymentGateway) {
    await _safeAdd(queryInterface, 'WalletTopUps', 'paymentGateway', {
      type: DataTypes.STRING,
      allowNull: true,
      defaultValue: null,
      comment: 'Payment gateway provider: payu | mock | null (legacy)',
    });
    console.log('paymentGateway column added to WalletTopUps.');
  } else {
    console.log('paymentGateway column already exists — skipping.');
  }
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  console.log('Removing paymentGateway column from WalletTopUps...');
  await _safeRemove(queryInterface, 'WalletTopUps', 'paymentGateway');
  console.log('paymentGateway column removed from WalletTopUps.');
}
