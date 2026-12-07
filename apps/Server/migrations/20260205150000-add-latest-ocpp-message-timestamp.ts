// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0

import { QueryInterface, DataTypes } from 'sequelize';

const _safeAddIndex = async (q: any, t: string, f: any, ...args: any[]) => { try { await q.addIndex(t, f, ...args); } catch(e: any) { if(!e.message.includes('already exists')) throw e; } };
const _safeRemoveIndex = async (q: any, t: string, n: string, ...args: any[]) => { try { await q.removeIndex(t, n, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };


// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


/**
 * Migration to add latestOcppMessageTimestamp.
 */
export async function up(queryInterface: QueryInterface): Promise<void> {
  // Add new latestOcppMessageTimestamp column
  await _safeAdd(queryInterface, 'ChargingStations', 'latestOcppMessageTimestamp', {
    type: DataTypes.DATE,
    allowNull: true,
  });

  // Add index on latestOcppMessageTimestamp for efficient staleness queries
  await _safeAddIndex(queryInterface, 'ChargingStations', ['latestOcppMessageTimestamp'], {
    name: 'idx_charging_stations_latest_ocpp_message_timestamp',
  });
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  // Remove index
  await _safeRemoveIndex(queryInterface, 
    'ChargingStations',
    'idx_charging_stations_latest_ocpp_message_timestamp',
  );

  // Remove latestOcppMessageTimestamp column
  await _safeRemove(queryInterface, 'ChargingStations', 'latestOcppMessageTimestamp');
}
