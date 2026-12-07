// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import { DataTypes, QueryInterface } from 'sequelize';

const _safeAddIndex = async (q: any, t: string, f: any, ...args: any[]) => { try { await q.addIndex(t, f, ...args); } catch(e: any) { if(!e.message.includes('already exists')) throw e; } };
const _safeRemoveIndex = async (q: any, t: string, n: string, ...args: any[]) => { try { await q.removeIndex(t, n, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };


// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


/**
 * Migration to add state and requestMessageId self-referencing foreign key to OCPPMessages table.
 * This enables linking response messages to their corresponding request messages.
 */
export async function up(queryInterface: QueryInterface): Promise<void> {
  // Add new state column
  await _safeAdd(queryInterface, 'OCPPMessages', 'state', {
    type: DataTypes.STRING,
    allowNull: true,
  });

  // Add new requestMessageId column
  await _safeAdd(queryInterface, 'OCPPMessages', 'requestMessageId', {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'OCPPMessages',
      key: 'id',
    },
    onUpdate: 'CASCADE',
    onDelete: 'SET NULL',
  });

  // Add index on requestMessageId for efficient queries
  await _safeAddIndex(queryInterface, 'OCPPMessages', ['requestMessageId'], {
    name: 'idx_ocpp_messages_request_message_id',
  });
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  // Remove index
  await _safeRemoveIndex(queryInterface, 'OCPPMessages', 'idx_ocpp_messages_request_message_id');

  // Remove requestMessageId column
  await _safeRemove(queryInterface, 'OCPPMessages', 'requestMessageId');

  // Remove state column
  await _safeRemove(queryInterface, 'OCPPMessages', 'state');
}
