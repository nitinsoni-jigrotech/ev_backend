// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0
'use strict';

/** @type {import('sequelize-cli').Migration} */
import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export default {
  up: async (queryInterface: QueryInterface) => {
    // Check if columns already exist
    const table = await queryInterface.describeTable('ServerNetworkProfiles');

    // Add dynamicTenantResolution column if it doesn't exist
    if (!table.dynamicTenantResolution) {
      await _safeAdd(queryInterface, 'ServerNetworkProfiles', 'dynamicTenantResolution', {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        comment: 'Enable dynamic tenant resolution at WebSocket upgrade time',
      });
    }

    // Add maxConnectionsPerTenant column if it doesn't exist
    if (!table.maxConnectionsPerTenant) {
      await _safeAdd(queryInterface, 'ServerNetworkProfiles', 'maxConnectionsPerTenant', {
        type: DataTypes.INTEGER,
        allowNull: true,
        comment: 'Maximum number of concurrent connections allowed per tenant',
      });
    }
  },

  down: async (queryInterface: QueryInterface) => {
    // Rollback: remove the columns
    await _safeRemove(queryInterface, 'ServerNetworkProfiles', 'dynamicTenantResolution');
    await _safeRemove(queryInterface, 'ServerNetworkProfiles', 'maxConnectionsPerTenant');
  },
};
