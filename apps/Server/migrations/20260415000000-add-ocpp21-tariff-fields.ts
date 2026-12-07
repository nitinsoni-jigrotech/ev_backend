// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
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
    await _safeAdd(queryInterface, 'Tariffs', 'tariffId', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Tariffs', 'validFrom', {
      type: DataTypes.DATE,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Tariffs', 'description', {
      type: DataTypes.JSONB,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Tariffs', 'energy', {
      type: DataTypes.JSONB,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Tariffs', 'chargingTime', {
      type: DataTypes.JSONB,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Tariffs', 'idleTime', {
      type: DataTypes.JSONB,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Tariffs', 'fixedFee', {
      type: DataTypes.JSONB,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Tariffs', 'reservationTime', {
      type: DataTypes.JSONB,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Tariffs', 'reservationFixed', {
      type: DataTypes.JSONB,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Tariffs', 'minCost', {
      type: DataTypes.JSONB,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Tariffs', 'maxCost', {
      type: DataTypes.JSONB,
      allowNull: true,
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await _safeRemove(queryInterface, 'Tariffs', 'tariffId');
    await _safeRemove(queryInterface, 'Tariffs', 'validFrom');
    await _safeRemove(queryInterface, 'Tariffs', 'description');
    await _safeRemove(queryInterface, 'Tariffs', 'energy');
    await _safeRemove(queryInterface, 'Tariffs', 'chargingTime');
    await _safeRemove(queryInterface, 'Tariffs', 'idleTime');
    await _safeRemove(queryInterface, 'Tariffs', 'fixedFee');
    await _safeRemove(queryInterface, 'Tariffs', 'reservationTime');
    await _safeRemove(queryInterface, 'Tariffs', 'reservationFixed');
    await _safeRemove(queryInterface, 'Tariffs', 'minCost');
    await _safeRemove(queryInterface, 'Tariffs', 'maxCost');
  },
};
