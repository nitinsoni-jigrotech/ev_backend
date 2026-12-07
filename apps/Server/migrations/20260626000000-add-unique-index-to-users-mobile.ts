// SPDX-FileCopyrightText: 2026 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0
import { QueryInterface } from 'sequelize';

// Inject safe operations globally
const _safeAdd = async (q: any, t: string, c: string, o: any, ...args: any[]) => { try { await q.addColumn(t, c, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('duplicate column')) throw e; } };
const _safeRemove = async (q: any, t: string, c: string, ...args: any[]) => { try { await q.removeColumn(t, c, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeCreate = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.createTable(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists') && !e.message.includes('relation') && !e.message.includes('already')) throw e; } };
const _safeRename = async (q: any, t: string, o: string, n: string, ...args: any[]) => { try { await q.renameColumn(t, o, n, ...args); } catch(e: any) { console.log(e.message); } };
const _safeAddConstraint = async (q: any, t: string, o: any, ...args: any[]) => { try { await q.addConstraint(t, o, ...args); } catch(e: any) { if(!e.message.includes('already exists')) throw e; } };
const _safeRemoveConstraint = async (q: any, t: string, n: string, ...args: any[]) => { try { await q.removeConstraint(t, n, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };
const _safeAddIndex = async (q: any, t: string, f: any, ...args: any[]) => { try { await q.addIndex(t, f, ...args); } catch(e: any) { if(!e.message.includes('already exists')) throw e; } };
const _safeRemoveIndex = async (q: any, t: string, n: string, ...args: any[]) => { try { await q.removeIndex(t, n, ...args); } catch(e: any) { if(!e.message.includes('does not exist')) throw e; } };


export default {
  up: async (queryInterface: QueryInterface) => {
    console.log('Checking if index users_mobile_unique already exists...');
    const [indexes] = await queryInterface.sequelize.query(`
      SELECT indexname 
      FROM pg_indexes 
      WHERE tablename = 'Users' 
      AND indexname = 'users_mobile_unique'
    `);

    if (indexes.length > 0) {
      console.log('Index users_mobile_unique already exists, skipping creation');
      return;
    }

    console.log('Checking for duplicate mobile numbers in Users table...');
    const [duplicates] = await queryInterface.sequelize.query(`
      SELECT "mobile", COUNT(*) as count
      FROM "Users"
      WHERE "mobile" IS NOT NULL AND "mobile" != ''
      GROUP BY "mobile"
      HAVING COUNT(*) > 1
    `);

    if (duplicates.length > 0) {
      console.error('Cannot create unique index on Users(mobile) due to duplicate data:');
      duplicates.forEach((dup: any) => {
        console.error(`  - mobile: "${dup.mobile}", count: ${dup.count}`);
      });
      throw new Error(
        `Migration failed: Found ${duplicates.length} duplicate mobile numbers in the Users table. ` +
        'Please resolve these duplicates before running this migration.'
      );
    }

    console.log('No duplicates found. Creating unique index users_mobile_unique...');
    await _safeAddIndex(queryInterface, 'Users', ['mobile'], {
      unique: true,
      name: 'users_mobile_unique',
    });
    console.log('Successfully created unique index users_mobile_unique on Users(mobile)');
  },

  down: async (queryInterface: QueryInterface) => {
    try {
      await _safeRemoveIndex(queryInterface, 'Users', 'users_mobile_unique');
      console.log('Successfully removed unique index users_mobile_unique');
    } catch (error: any) {
      if (error.message?.includes('does not exist')) {
        console.log('Index users_mobile_unique does not exist, skipping removal');
        return;
      }
      throw error;
    }
  }
};
