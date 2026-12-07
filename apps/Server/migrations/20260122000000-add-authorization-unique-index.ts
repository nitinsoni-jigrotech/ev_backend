// SPDX-FileCopyrightText: 2025 Contributors to the CitrineOS Project
//
// SPDX-License-Identifier: Apache-2.0
'use strict';

/** @type {import('sequelize-cli').Migration} */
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
    // First check if the index already exists
    console.log('Checking if index idToken_type already exists...');
    const [indexes] = await queryInterface.sequelize.query(`
      SELECT indexname 
      FROM pg_indexes 
      WHERE tablename = 'Authorizations' 
      AND indexname = 'idToken_type'
    `);

    if (indexes.length > 0) {
      console.log('Index idToken_type already exists, skipping creation');
      return;
    }

    console.log('Checking for duplicate idToken/idTokenType combinations...');

    // Check for duplicates before creating the index
    const [duplicates] = await queryInterface.sequelize.query(`
      SELECT "idToken", "idTokenType", COUNT(*) as count
      FROM "Authorizations"
      WHERE "idToken" IS NOT NULL
      GROUP BY "idToken", "idTokenType"
      HAVING COUNT(*) > 1
      ORDER BY "idToken", "idTokenType"
    `);

    if (duplicates.length > 0) {
      console.error('Cannot create unique index due to duplicate data:');
      duplicates.forEach((dup: any) => {
        console.error(
          `  - idToken: "${dup.idToken}", idTokenType: "${dup.idTokenType}", count: ${dup.count}`,
        );
      });
      throw new Error(
        `Migration failed: Found ${duplicates.length} duplicate idToken/idTokenType combinations. ` +
          'Please resolve these duplicates before running this migration. ' +
          'You may need t`o` update or remove duplicate records in the Authorizations table.',
      );
    }

    console.log('No duplicates found. Proceeding with index creation...');

    await _safeAddIndex(queryInterface, 'Authorizations', ['idToken', 'idTokenType'], {
      unique: true,
      name: 'idToken_type',
    });
    console.log('Successfully created unique index: idToken_type');
  },

  down: async (queryInterface: QueryInterface) => {
    console.log('Removing unique index on idToken and idTokenType columns...');
    try {
      await _safeRemoveIndex(queryInterface, 'Authorizations', 'idToken_type');
      console.log('Successfully removed unique index: idToken_type');
    } catch (error: any) {
      if (error.message?.includes('does not exist')) {
        console.log('Index idToken_type does not exist, skipping removal');
        return;
      }
      throw error;
    }
  },
};
