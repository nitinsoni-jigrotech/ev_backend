// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
//
// Adds the "Raise a Ticket" form fields to the SupportTickets table so the
// support API matches the EV-app UI (sub category, location/station, charger,
// transaction id, description, attachment and preferred contact method).

import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


const NEW_COLUMNS: Record<string, any> = {
  subCategory: { type: DataTypes.STRING, allowNull: true },
  stationId: { type: DataTypes.STRING, allowNull: true },
  chargerId: { type: DataTypes.STRING, allowNull: true },
  transactionId: { type: DataTypes.STRING, allowNull: true },
  description: { type: DataTypes.TEXT, allowNull: true },
  attachment: { type: DataTypes.STRING, allowNull: true },
  contactEmail: { type: DataTypes.STRING, allowNull: true },
  contactPhone: { type: DataTypes.STRING, allowNull: true },
};

export async function up(queryInterface: QueryInterface): Promise<void> {
  console.log('Adding "Raise a Ticket" form fields to SupportTickets...');

  let existing: Record<string, any>;
  try {
    existing = await queryInterface.describeTable('SupportTickets');
  } catch (e) {
    console.log('  SupportTickets table not found, skipping.');
    return;
  }

  for (const [name, definition] of Object.entries(NEW_COLUMNS)) {
    if (!existing[name]) {
      await _safeAdd(queryInterface, 'SupportTickets', name, definition);
      console.log(`  Added "${name}" column to SupportTickets.`);
    }
  }

  console.log('SupportTickets form-field migration completed.');
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  for (const name of Object.keys(NEW_COLUMNS)) {
    try {
      await _safeRemove(queryInterface, 'SupportTickets', name);
    } catch (e) {
      /* ignore */
    }
  }
}
