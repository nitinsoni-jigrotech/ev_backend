// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0
import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export default {
  up: async (queryInterface: QueryInterface) => {
    const tableDescription = await queryInterface.describeTable('Tenants');
    if (!tableDescription['partyId']) {
      await _safeAdd(queryInterface, 'Tenants', 'partyId', {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: 'default',
      });
    }
    if (!tableDescription['countryCode']) {
      await _safeAdd(queryInterface, 'Tenants', 'countryCode', {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: 'US',
      });
    }
    if (!tableDescription['url']) {
      await _safeAdd(queryInterface, 'Tenants', 'url', {
        type: DataTypes.STRING,
        allowNull: true,
      });
    }
    if (!tableDescription['serverProfileOCPI']) {
      await _safeAdd(queryInterface, 'Tenants', 'serverProfileOCPI', {
        type: DataTypes.JSONB,
        allowNull: true,
      });
    }
  },

  down: async (queryInterface: QueryInterface) => {
    await _safeRemove(queryInterface, 'Tenants', 'partyId');
    await _safeRemove(queryInterface, 'Tenants', 'countryCode');
    await _safeRemove(queryInterface, 'Tenants', 'url');
    await _safeRemove(queryInterface, 'Tenants', 'serverProfileOCPI');
  },
};
