// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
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
    console.log('Adding missing columns to Users...');
    const columns = await queryInterface.describeTable('Users');

    if (!columns['accountType']) {
      await _safeAdd(queryInterface, 'Users', 'accountType', {
        type: DataTypes.STRING,
        allowNull: true,
      });
      console.log('  Added "accountType" column to Users.');
    }
    if (!columns['countryCode']) {
      await _safeAdd(queryInterface, 'Users', 'countryCode', {
        type: DataTypes.STRING,
        allowNull: true,
      });
      console.log('  Added "countryCode" column to Users.');
    }
    if (!columns['referralCode']) {
      await _safeAdd(queryInterface, 'Users', 'referralCode', {
        type: DataTypes.STRING,
        allowNull: true,
      });
      console.log('  Added "referralCode" column to Users.');
    }
    if (!columns['latitude']) {
      await _safeAdd(queryInterface, 'Users', 'latitude', {
        type: DataTypes.FLOAT,
        allowNull: true,
      });
      console.log('  Added "latitude" column to Users.');
    }
    if (!columns['longitude']) {
      await _safeAdd(queryInterface, 'Users', 'longitude', {
        type: DataTypes.FLOAT,
        allowNull: true,
      });
      console.log('  Added "longitude" column to Users.');
    }
  },

  down: async (queryInterface: QueryInterface) => {
    await _safeRemove(queryInterface, 'Users', 'accountType');
    await _safeRemove(queryInterface, 'Users', 'countryCode');
    await _safeRemove(queryInterface, 'Users', 'referralCode');
    await _safeRemove(queryInterface, 'Users', 'latitude');
    await _safeRemove(queryInterface, 'Users', 'longitude');
  },
};
