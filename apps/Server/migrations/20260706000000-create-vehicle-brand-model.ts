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

    // 1. Create VehicleBrands Table
    await _safeCreate(queryInterface, 'VehicleBrands', {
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
      logo: {
        type: DataType.TEXT,
        allowNull: true, // stores image base64 or path
      },
      evFocus: {
        type: DataType.STRING,
        allowNull: false, // EV Only | EV + ICE | ICE Only
        defaultValue: 'EV Only',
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

    // 2. Create VehicleModels Table
    await _safeCreate(queryInterface, 'VehicleModels', {
      id: {
        type: DataType.UUID,
        primaryKey: true,
        defaultValue: DataType.UUIDV4,
        allowNull: false,
      },
      brandId: {
        type: DataType.UUID,
        allowNull: false,
        references: {
          model: 'VehicleBrands',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      name: {
        type: DataType.STRING,
        allowNull: false,
      },
      vehicleType: {
        type: DataType.STRING,
        allowNull: false, // Sedan | SUV | Hatchback etc.
      },
      evFocus: {
        type: DataType.STRING,
        allowNull: false, // EV Only | EV + ICE | ICE Only
        defaultValue: 'EV Only',
      },
      status: {
        type: DataType.STRING,
        allowNull: false,
        defaultValue: 'Active',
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
    await queryInterface.dropTable('VehicleModels');
    await queryInterface.dropTable('VehicleBrands');
  },
};
