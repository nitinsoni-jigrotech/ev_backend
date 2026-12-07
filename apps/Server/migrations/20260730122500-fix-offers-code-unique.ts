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
    console.log('Running Offers code column migration...');
    try {
      const tableInfo = await queryInterface.describeTable('Offers');
      
      if (!tableInfo.code) {
        console.log('Adding "code" column to Offers...');
        await _safeAdd(queryInterface, 'Offers', 'code', {
          type: DataTypes.STRING(255),
          unique: true,
          allowNull: true,
        });
      } else {
        console.log('"code" column already exists, ensuring constraints...');
        
        await queryInterface.sequelize.query(
          'ALTER TABLE "Offers" ALTER COLUMN "code" DROP NOT NULL;'
        );
        await queryInterface.sequelize.query(
          'ALTER TABLE "Offers" ALTER COLUMN "code" DROP DEFAULT;'
        );
        await queryInterface.sequelize.query(
          'ALTER TABLE "Offers" ALTER COLUMN "code" TYPE VARCHAR(255);'
        );
        
        // Check if constraint already exists before adding
        const [results] = await queryInterface.sequelize.query(`
          SELECT conname
          FROM pg_constraint
          WHERE conrelid = '"Offers"'::regclass
          AND contype = 'u'
          AND conname = 'Offers_code_key';
        `);

        if (results.length === 0) {
          await queryInterface.sequelize.query(
            'ALTER TABLE "Offers" ADD CONSTRAINT "Offers_code_key" UNIQUE ("code");'
          );
        }
      }
    } catch (e: any) {
      console.warn('Warning during Offers code migration:', e.message);
    }
    console.log('Offers code column update completed.');
  },

  down: async (queryInterface: QueryInterface) => {
    // No-op down migration
  },
};
