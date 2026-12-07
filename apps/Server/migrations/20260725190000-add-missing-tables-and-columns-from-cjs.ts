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
    console.log('Running migration: 20260725190000-add-missing-tables-and-columns-from-cjs...');

    // 1. Create RoleConfigs Table if not exists
    try {
      await queryInterface.describeTable('RoleConfigs');
      console.log('  Table "RoleConfigs" already exists.');
    } catch {
      console.log('  Creating table "RoleConfigs"...');
      await _safeCreate(queryInterface, 'RoleConfigs', {
        roleName: {
          type: DataTypes.STRING,
          primaryKey: true,
          allowNull: false,
        },
        is2FAEnabled: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        createdAt: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: new Date(),
        },
        updatedAt: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: new Date(),
        },
      });
    }

    // 2. Create WebsiteQueries Table if not exists
    try {
      await queryInterface.describeTable('WebsiteQueries');
      console.log('  Table "WebsiteQueries" already exists.');
    } catch {
      console.log('  Creating table "WebsiteQueries"...');
      await _safeCreate(queryInterface, 'WebsiteQueries', {
        id: {
          type: DataTypes.UUID,
          primaryKey: true,
          defaultValue: DataTypes.UUIDV4,
        },
        name: {
          type: DataTypes.STRING,
          allowNull: false,
        },
        email: {
          type: DataTypes.STRING,
          allowNull: false,
        },
        subject: {
          type: DataTypes.STRING,
          allowNull: false,
        },
        message: {
          type: DataTypes.TEXT,
          allowNull: false,
        },
        status: {
          type: DataTypes.STRING,
          allowNull: false,
          defaultValue: 'open',
        },
        createdAt: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: new Date(),
        },
        updatedAt: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: new Date(),
        },
      });
    }

    // 3. Create WebsiteContactInfo Table if not exists
    try {
      await queryInterface.describeTable('WebsiteContactInfo');
      console.log('  Table "WebsiteContactInfo" already exists.');
    } catch {
      console.log('  Creating table "WebsiteContactInfo"...');
      await _safeCreate(queryInterface, 'WebsiteContactInfo', {
        id: {
          type: DataTypes.STRING,
          primaryKey: true,
          allowNull: false,
        },
        phone: {
          type: DataTypes.STRING,
          allowNull: true,
        },
        email: {
          type: DataTypes.STRING,
          allowNull: true,
        },
        location: {
          type: DataTypes.STRING,
          allowNull: true,
        },
        termsConditions: {
          type: DataTypes.JSON,
          allowNull: true,
        },
        privacyPolicy: {
          type: DataTypes.JSON,
          allowNull: true,
        },
        refundPolicy: {
          type: DataTypes.JSON,
          allowNull: true,
        },
        createdAt: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: new Date(),
        },
        updatedAt: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: new Date(),
        },
      });
    }

    // 4. Add missing columns to Users (including loginAlerts)
    try {
      const userCols = await queryInterface.describeTable('Users');
      
      if (!userCols.loginAlerts) {
        console.log('  Adding "loginAlerts" column to Users...');
        await _safeAdd(queryInterface, 'Users', 'loginAlerts', {
          type: DataTypes.BOOLEAN,
          allowNull: true,
          defaultValue: true,
        });
      }

      if (!userCols.altPhone) {
        console.log('  Adding "altPhone" column to Users...');
        await _safeAdd(queryInterface, 'Users', 'altPhone', {
          type: DataTypes.STRING,
          allowNull: true,
        });
      }

      if (!userCols.is2FAEnabled) {
        console.log('  Adding "is2FAEnabled" column to Users...');
        await _safeAdd(queryInterface, 'Users', 'is2FAEnabled', {
          type: DataTypes.BOOLEAN,
          allowNull: true,
          defaultValue: false,
        });
      }

      if (!userCols.passwordUpdatedAt) {
        console.log('  Adding "passwordUpdatedAt" column to Users...');
        await _safeAdd(queryInterface, 'Users', 'passwordUpdatedAt', {
          type: DataTypes.DATE,
          allowNull: true,
        });
      }
    } catch (e: any) {
      console.warn('  Could not update Users table:', e.message);
    }

    // 5. Add missing columns to StationOwnerUsers
    try {
      const ownerCols = await queryInterface.describeTable('StationOwnerUsers');
      
      const ownerStringCols = [
        'cinNumber',
        'industryType',
        'panCard',
        'aadhaarCard',
        'addressProof',
        'photo',
        'identityProof',
        'gstCertificate',
        'incorporationCertificate',
        'tradeLicense',
        'micrCode',
        'cancelledCheque',
      ];

      for (const col of ownerStringCols) {
        if (!ownerCols[col]) {
          console.log(`  Adding "${col}" column to StationOwnerUsers...`);
          await _safeAdd(queryInterface, 'StationOwnerUsers', col, {
            type: DataTypes.STRING,
            allowNull: true,
          });
        }
      }

      if (!ownerCols.agreementAccepted) {
        console.log('  Adding "agreementAccepted" column to StationOwnerUsers...');
        await _safeAdd(queryInterface, 'StationOwnerUsers', 'agreementAccepted', {
          type: DataTypes.BOOLEAN,
          allowNull: true,
        });
      }

      if (!ownerCols.contactPersons) {
        console.log('  Adding "contactPersons" column to StationOwnerUsers...');
        await _safeAdd(queryInterface, 'StationOwnerUsers', 'contactPersons', {
          type: DataTypes.JSONB,
          allowNull: true,
        });
      }
    } catch (e: any) {
      console.warn('  Could not update StationOwnerUsers table:', e.message);
    }

    console.log('Migration 20260725190000-add-missing-tables-and-columns-from-cjs completed successfully.');
  },

  down: async (queryInterface: QueryInterface) => {
    // Preserving live data - no destructive drop in down migration
  },
};
