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
    console.log('Running final missing columns check...');

    // 1. Tenants.commissionRate
    try {
      const table = await queryInterface.describeTable('Tenants');
      if (!table.commissionRate) {
        console.log('Adding commissionRate to Tenants...');
        await _safeAdd(queryInterface, 'Tenants', 'commissionRate', {
          type: DataTypes.DOUBLE,
          allowNull: true,
          defaultValue: 10,
        });
      }
    } catch (e: any) {
      console.warn('Could not update Tenants table:', e.message);
    }

    // 2. AsyncJobStatuses.tenantId
    try {
      const table = await queryInterface.describeTable('AsyncJobStatuses');
      if (!table.tenantId) {
        console.log('Adding tenantId to AsyncJobStatuses...');
        await _safeAdd(queryInterface, 'AsyncJobStatuses', 'tenantId', {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 1,
          references: {
            model: 'Tenants',
            key: 'id',
          },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        });
      }
    } catch (e: any) {
      console.warn('Could not update AsyncJobStatuses table:', e.message);
    }

    // 3. Authorizations.note
    try {
      const table = await queryInterface.describeTable('Authorizations');
      if (!table.note) {
        console.log('Adding note to Authorizations...');
        await _safeAdd(queryInterface, 'Authorizations', 'note', {
          type: DataTypes.STRING,
          allowNull: true,
        });
      }
    } catch (e: any) {
      console.warn('Could not update Authorizations table:', e.message);
    }

    // 4. ChargingSchedules.salesTariffId
    try {
      const table = await queryInterface.describeTable('ChargingSchedules');
      if (!table.salesTariffId) {
        console.log('Adding salesTariffId to ChargingSchedules...');
        await _safeAdd(queryInterface, 'ChargingSchedules', 'salesTariffId', {
          type: DataTypes.INTEGER,
          allowNull: true,
          references: {
            model: 'SalesTariffs',
            key: 'databaseId',
          },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
        });
      }
    } catch (e: any) {
      console.warn('Could not update ChargingSchedules table:', e.message);
    }

    // 5. Tariffs.deletedAt
    try {
      const table = await queryInterface.describeTable('Tariffs');
      if (!table.deletedAt) {
        console.log('Adding deletedAt to Tariffs...');
        await _safeAdd(queryInterface, 'Tariffs', 'deletedAt', {
          type: DataTypes.DATE,
          allowNull: true,
          defaultValue: null,
        });
      }
    } catch (e: any) {
      console.warn('Could not update Tariffs table:', e.message);
    }

    // 6. TechnicianUsers.status
    try {
      const table = await queryInterface.describeTable('TechnicianUsers');
      if (!table.status) {
        console.log('Adding status to TechnicianUsers...');
        await _safeAdd(queryInterface, 'TechnicianUsers', 'status', {
          type: DataTypes.STRING,
          allowNull: true,
          defaultValue: 'Available',
        });
      }
    } catch (e: any) {
      console.warn('Could not update TechnicianUsers table:', e.message);
    }

    console.log('Final missing columns check completed.');
  },

  down: async (queryInterface: QueryInterface) => {
    // No-op down migration to preserve live data safety
  },
};
