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
    const table = await queryInterface.describeTable('ServerNetworkProfiles');

    if (!table.protocols) {
      await _safeAdd(queryInterface, 'ServerNetworkProfiles', 'protocols', {
        type: DataTypes.ARRAY(DataTypes.STRING),
        allowNull: true,
      });
    }

    // Migrate existing data: wrap the string value of 'protocol' into a single-element array
    if (table.protocol) {
      await queryInterface.sequelize.query(`
        UPDATE "ServerNetworkProfiles"
        SET    "protocols" = ARRAY["protocol"]
        WHERE  "protocol" IS NOT NULL;
      `);

      await _safeRemove(queryInterface, 'ServerNetworkProfiles', 'protocol');
    }
  },

  down: async (queryInterface: QueryInterface) => {
    const table = await queryInterface.describeTable('ServerNetworkProfiles');

    if (!table.protocol) {
      await _safeAdd(queryInterface, 'ServerNetworkProfiles', 'protocol', {
        type: DataTypes.STRING,
        allowNull: true,
      });
    }

    // Migrate back: take the first element of the 'protocols' array
    if (table.protocols) {
      await queryInterface.sequelize.query(`
        UPDATE "ServerNetworkProfiles"
        SET    "protocol" = "protocols"[1]
        WHERE  "protocols" IS NOT NULL
          AND  array_length("protocols", 1) > 0;
      `);

      await _safeRemove(queryInterface, 'ServerNetworkProfiles', 'protocols');
    }
  },
};
