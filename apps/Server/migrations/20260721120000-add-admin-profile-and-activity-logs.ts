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
    // ── 1. Add missing profile columns to Users ──
    console.log('Adding admin profile columns (designation, department, language, timeZone) to Users table...');
    try {
      const table = await queryInterface.describeTable('Users');

      if (!table.designation) {
        console.log('Adding "designation" column to Users...');
        await _safeAdd(queryInterface, 'Users', 'designation', {
          type: DataTypes.STRING,
          allowNull: true,
        });
      } else {
        console.log('"designation" column already exists — skipping.');
      }

      if (!table.department) {
        console.log('Adding "department" column to Users...');
        await _safeAdd(queryInterface, 'Users', 'department', {
          type: DataTypes.STRING,
          allowNull: true,
        });
      } else {
        console.log('"department" column already exists — skipping.');
      }

      if (!table.language) {
        console.log('Adding "language" column to Users...');
        await _safeAdd(queryInterface, 'Users', 'language', {
          type: DataTypes.STRING,
          allowNull: true,
        });
      } else {
        console.log('"language" column already exists — skipping.');
      }

      if (!table.timeZone) {
        console.log('Adding "timeZone" column to Users...');
        await _safeAdd(queryInterface, 'Users', 'timeZone', {
          type: DataTypes.STRING,
          allowNull: true,
        });
      } else {
        console.log('"timeZone" column already exists — skipping.');
      }
    } catch (e: any) {
      console.warn('Could not update Users table:', e.message);
    }

    // ── 2. Create ActivityLogs table ──
    console.log('Creating ActivityLogs table...');
    try {
      await _safeCreate(queryInterface, 'ActivityLogs', {
        id: {
          type: DataTypes.INTEGER,
          autoIncrement: true,
          primaryKey: true,
        },
        userId: {
          type: DataTypes.STRING,
          allowNull: false,
        },
        type: {
          type: DataTypes.STRING,
          allowNull: true,
        },
        activity: {
          type: DataTypes.STRING,
          allowNull: true,
        },
        details: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
        device: {
          type: DataTypes.STRING,
          allowNull: true,
        },
        ipAddress: {
          type: DataTypes.STRING,
          allowNull: true,
        },
        ip: {
          type: DataTypes.STRING,
          allowNull: true,
        },
        location: {
          type: DataTypes.STRING,
          allowNull: true,
        },
        icon: {
          type: DataTypes.STRING,
          allowNull: true,
        },
        iconColor: {
          type: DataTypes.STRING,
          allowNull: true,
        },
        createdAt: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: DataTypes.NOW,
        },
        updatedAt: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: DataTypes.NOW,
        },
      });
      console.log('ActivityLogs table created successfully.');
    } catch (e: any) {
      if (e.message && e.message.includes('already exists')) {
        console.log('ActivityLogs table already exists — skipping.');
      } else {
        console.warn('Could not create ActivityLogs table:', e.message);
      }
    }
  },

  down: async (queryInterface: QueryInterface) => {
    console.log('Reverting admin profile columns and ActivityLogs table...');
    try {
      await _safeRemove(queryInterface, 'Users', 'designation');
      await _safeRemove(queryInterface, 'Users', 'department');
      await _safeRemove(queryInterface, 'Users', 'language');
      await _safeRemove(queryInterface, 'Users', 'timeZone');
    } catch (e: any) {
      console.warn('Could not revert Users table columns:', e.message);
    }
    try {
      await queryInterface.dropTable('ActivityLogs');
    } catch (e: any) {
      console.warn('Could not drop ActivityLogs table:', e.message);
    }
  },
};
