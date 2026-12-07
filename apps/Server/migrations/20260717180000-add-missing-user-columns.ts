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
    console.log('Adding missing columns (altPhone, is2FAEnabled) to Users table...');
    try {
      const table = await queryInterface.describeTable('Users');

      if (!table.altPhone) {
        console.log('Adding "altPhone" column to Users...');
        await _safeAdd(queryInterface, 'Users', 'altPhone', {
          type: DataTypes.STRING,
          allowNull: true,
        });
      } else {
        console.log('"altPhone" column already exists — skipping.');
      }

      if (!table.is2FAEnabled) {
        console.log('Adding "is2FAEnabled" column to Users...');
        await _safeAdd(queryInterface, 'Users', 'is2FAEnabled', {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        });
      } else {
        console.log('"is2FAEnabled" column already exists — skipping.');
      }
    } catch (e: any) {
      console.warn('Could not update Users table:', e.message);
    }
  },

  down: async (queryInterface: QueryInterface) => {
    console.log('Reverting altPhone and is2FAEnabled columns from Users table...');
    try {
      await _safeRemove(queryInterface, 'Users', 'altPhone');
      await _safeRemove(queryInterface, 'Users', 'is2FAEnabled');
    } catch (e: any) {
      console.warn('Could not revert Users table columns:', e.message);
    }
  },
};
