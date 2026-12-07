// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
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
    const tableDescription = await queryInterface.describeTable('Tenants');
    if (!tableDescription['isUserTenant']) {
      await _safeAdd(queryInterface, 'Tenants', 'isUserTenant', {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        comment: 'Indicates if this tenant is a user tenant',
      });
    }

    // Make url, partyId, countryCode optional
    await queryInterface.changeColumn('Tenants', 'url', {
      type: DataTypes.STRING,
      allowNull: true,
    });

    await queryInterface.changeColumn('Tenants', 'partyId', {
      type: DataTypes.STRING,
      allowNull: true,
    });

    await queryInterface.changeColumn('Tenants', 'countryCode', {
      type: DataTypes.STRING,
      allowNull: true,
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await _safeRemove(queryInterface, 'Tenants', 'isUserTenant');

    await queryInterface.changeColumn('Tenants', 'url', {
      type: DataTypes.STRING,
      allowNull: false,
    });

    await queryInterface.changeColumn('Tenants', 'partyId', {
      type: DataTypes.STRING,
      allowNull: false,
    });

    await queryInterface.changeColumn('Tenants', 'countryCode', {
      type: DataTypes.STRING,
      allowNull: false,
    });
  },
};
