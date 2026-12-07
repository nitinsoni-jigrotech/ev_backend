// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
// SPDX-License-Identifier: Apache-2.0
//
// Adds the EV-app security columns to Users:
//   - mpin            : SHA-256 hash of the 4-digit M-PIN ("Set 4 Digit M-Pin" screen)
//   - biometricEnabled: whether Face ID / biometric login is enabled ("Allow Face ID" screen)

import { DataTypes, QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export async function up(queryInterface: QueryInterface): Promise<void> {
  console.log('Adding mpin / biometricEnabled columns to Users...');
  const columns = await queryInterface.describeTable('Users');

  if (!columns['mpin']) {
    await _safeAdd(queryInterface, 'Users', 'mpin', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    console.log('  Added "mpin" column to Users.');
  }

  if (!columns['biometricEnabled']) {
    await _safeAdd(queryInterface, 'Users', 'biometricEnabled', {
      type: DataTypes.BOOLEAN,
      allowNull: true,
      defaultValue: false,
    });
    console.log('  Added "biometricEnabled" column to Users.');
  }

  console.log('Users security columns migration completed.');
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  try {
    await _safeRemove(queryInterface, 'Users', 'biometricEnabled');
  } catch (e) {
    /* ignore */
  }
  try {
    await _safeRemove(queryInterface, 'Users', 'mpin');
  } catch (e) {
    /* ignore */
  }
}
