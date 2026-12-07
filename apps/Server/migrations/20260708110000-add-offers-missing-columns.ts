// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export default {
  up: async (queryInterface: QueryInterface) => {
    console.log('Running missing columns check for Offers...');

    try {
      const table = await queryInterface.describeTable('Offers');
      
      if (!table.basicInfo) {
        console.log('Adding basicInfo to Offers...');
        await _safeAdd(queryInterface, 'Offers', 'basicInfo', {
          type: DataTypes.JSONB,
          allowNull: true,
          defaultValue: {},
        });
      }

      if (!table.discount) {
        console.log('Adding discount to Offers...');
        await _safeAdd(queryInterface, 'Offers', 'discount', {
          type: DataTypes.JSONB,
          allowNull: true,
          defaultValue: {},
        });
      }

      if (!table.eligibility) {
        console.log('Adding eligibility to Offers...');
        await _safeAdd(queryInterface, 'Offers', 'eligibility', {
          type: DataTypes.JSONB,
          allowNull: true,
          defaultValue: {},
        });
      }

      if (!table.schedule) {
        console.log('Adding schedule to Offers...');
        await _safeAdd(queryInterface, 'Offers', 'schedule', {
          type: DataTypes.JSONB,
          allowNull: true,
          defaultValue: {},
        });
      }
    } catch (e: any) {
      console.warn('Could not update Offers table:', e.message);
    }

    console.log('Missing columns check for Offers completed.');
  },

  down: async (queryInterface: QueryInterface) => {
    // No-op down migration to preserve live data safety
  },
};
