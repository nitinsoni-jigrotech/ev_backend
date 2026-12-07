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
    // Add tariffId FK to Connectors so each connector can reference at most one reusable tariff
    await _safeAdd(queryInterface, 'Connectors', 'tariffId', {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: { model: 'Tariffs', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    });

    // Migrate existing data: for Tariffs that had a connectorId set, populate
    // Connectors.tariffId with that tariff's id before dropping the old columns.
    await queryInterface.sequelize.query(`
      UPDATE "Connectors" c
      SET    "tariffId" = t.id
      FROM   "Tariffs" t
      WHERE  t."connectorId" = c.id;
    `);

    // Drop the old FK constraint and station/connector columns from Tariffs
    await queryInterface.sequelize.query(
      'ALTER TABLE "Tariffs" DROP CONSTRAINT IF EXISTS "Tariffs_connectorId_fkey";',
    );
    await _safeRemove(queryInterface, 'Tariffs', 'connectorId');
    await _safeRemove(queryInterface, 'Tariffs', 'stationId');
  },

  down: async (queryInterface: QueryInterface) => {
    // Restore stationId and connectorId columns on Tariffs
    await _safeAdd(queryInterface, 'Tariffs', 'stationId', {
      type: DataTypes.STRING,
      allowNull: true,
    });
    await _safeAdd(queryInterface, 'Tariffs', 'connectorId', {
      type: DataTypes.INTEGER,
      allowNull: true,
    });
    await queryInterface.sequelize.query(
      'ALTER TABLE "Tariffs" ADD CONSTRAINT "Tariffs_connectorId_fkey" FOREIGN KEY ("connectorId") REFERENCES "Connectors" (id) ON UPDATE CASCADE ON DELETE SET NULL;',
    );

    // Remove tariffId from Connectors
    await _safeRemove(queryInterface, 'Connectors', 'tariffId');
  },
};
