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
    console.log('Adding fcmToken and other missing columns to Users...');
    const columns = await queryInterface.describeTable('Users');

    const missingStringColumns = [
      'fcmToken',
      'mobile',
      'password',
      'avatar',
      'status',
      'address',
      'city',
      'state',
      'businessName',
      'otp',
      'mpin',
    ];

    for (const col of missingStringColumns) {
      if (!columns[col]) {
        await _safeAdd(queryInterface, 'Users', col, {
          type: DataTypes.STRING,
          allowNull: true,
        });
        console.log(`  Added "${col}" column to Users.`);
      }
    }

    if (!columns['walletBalance']) {
      await _safeAdd(queryInterface, 'Users', 'walletBalance', {
        type: DataTypes.DOUBLE,
        allowNull: true,
        defaultValue: 0,
      });
      console.log('  Added "walletBalance" column to Users.');
    }

    if (!columns['vehicles']) {
      await _safeAdd(queryInterface, 'Users', 'vehicles', {
        type: DataTypes.INTEGER,
        allowNull: true,
        defaultValue: 0,
      });
      console.log('  Added "vehicles" column to Users.');
    }

    if (!columns['tenantId']) {
      await _safeAdd(queryInterface, 'Users', 'tenantId', {
        type: DataTypes.INTEGER,
        allowNull: true,
      });
      console.log('  Added "tenantId" column to Users.');
    }

    if (!columns['otpExpiresAt']) {
      await _safeAdd(queryInterface, 'Users', 'otpExpiresAt', {
        type: DataTypes.DATE,
        allowNull: true,
      });
      console.log('  Added "otpExpiresAt" column to Users.');
    }

    if (!columns['biometricEnabled']) {
      await _safeAdd(queryInterface, 'Users', 'biometricEnabled', {
        type: DataTypes.BOOLEAN,
        allowNull: true,
        defaultValue: false,
      });
      console.log('  Added "biometricEnabled" column to Users.');
    }
  },

  down: async (queryInterface: QueryInterface) => {
    const columnsToRemove = [
      'fcmToken',
      'mobile',
      'password',
      'avatar',
      'status',
      'address',
      'city',
      'state',
      'businessName',
      'otp',
      'mpin',
      'walletBalance',
      'vehicles',
      'tenantId',
      'otpExpiresAt',
      'biometricEnabled',
    ];
    for (const col of columnsToRemove) {
      try {
        await _safeRemove(queryInterface, 'Users', col);
      } catch (e) {
        // ignore if not present
      }
    }
  },
};
