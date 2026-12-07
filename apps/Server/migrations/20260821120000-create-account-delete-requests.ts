// SPDX-License-Identifier: Apache-2.0
'use strict';

import { QueryInterface } from 'sequelize';
import { DataType } from 'sequelize-typescript';

// Inject safe operations globally
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };

export default {
  up: async (queryInterface: QueryInterface) => {
    const now = new Date();

    await _safeCreate(queryInterface, 'AccountDeleteRequests', {
      id: {
        type: DataType.UUID,
        primaryKey: true,
        allowNull: false,
        defaultValue: DataType.UUIDV4,
      },
      requestId: {
        type: DataType.STRING,
        allowNull: false,
      },
      email: {
        type: DataType.STRING,
        allowNull: false,
      },
      phone: {
        type: DataType.STRING,
        allowNull: true,
      },
      reason: {
        type: DataType.TEXT,
        allowNull: true,
      },
      userId: {
        type: DataType.STRING,
        allowNull: true,
      },
      status: {
        type: DataType.STRING,
        allowNull: false,
        defaultValue: 'Pending',
      },
      ipAddress: {
        type: DataType.STRING,
        allowNull: true,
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
    await queryInterface.dropTable('AccountDeleteRequests');
  },
};
