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

    await _safeCreate(queryInterface, 'NotificationTemplates', {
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
      code: {
        type: DataType.STRING,
        allowNull: false,
      },
      category: {
        type: DataType.STRING,
        allowNull: false,
      },
      channel: {
        type: DataType.STRING,
        allowNull: false,
      },
      language: {
        type: DataType.STRING,
        allowNull: false,
        defaultValue: 'English',
      },
      status: {
        type: DataType.STRING,
        allowNull: false,
        defaultValue: 'Active',
      },
      emailSubject: {
        type: DataType.STRING,
        allowNull: true,
      },
      emailContent: {
        type: DataType.TEXT,
        allowNull: true,
      },
      smsContent: {
        type: DataType.TEXT,
        allowNull: true,
      },
      pushContent: {
        type: DataType.TEXT,
        allowNull: true,
      },
      description: {
        type: DataType.TEXT,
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
    await queryInterface.dropTable('NotificationTemplates');
  },
};
