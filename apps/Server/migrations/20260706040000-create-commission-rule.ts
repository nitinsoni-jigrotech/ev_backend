// SPDX-License-Identifier: Apache-2.0
'use strict';

import { QueryInterface } from 'sequelize';
import { DataType } from 'sequelize-typescript';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };


export default {
  up: async (queryInterface: QueryInterface) => {
    const now = new Date();
    await _safeCreate(queryInterface, 'CommissionRules', {
      id: {
        type: DataType.UUID,
        primaryKey: true,
        defaultValue: DataType.UUIDV4,
        allowNull: false,
      },
      name: {
        type: DataType.STRING,
        allowNull: false,
      },
      appliesTo: {
        type: DataType.STRING,
        allowNull: false,
      },
      type: {
        type: DataType.STRING,
        allowNull: false,
        defaultValue: 'Percentage',
      },
      commission: {
        type: DataType.STRING,
        allowNull: false,
      },
      effective: {
        type: DataType.STRING,
        allowNull: true,
      },
      minAmount: {
        type: DataType.FLOAT,
        allowNull: true,
      },
      maxAmount: {
        type: DataType.FLOAT,
        allowNull: true,
      },
      description: {
        type: DataType.TEXT,
        allowNull: true,
      },
      status: {
        type: DataType.STRING,
        allowNull: false,
        defaultValue: 'Active',
      },
      createdAt: {
        type: DataType.DATE,
        allowNull: false,
        defaultValue: now,
      },
      updatedAt: {
        type: DataType.DATE,
        allowNull: false,
        defaultValue: now,
      },
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable('CommissionRules');
  },
};
